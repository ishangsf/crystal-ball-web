import { PlatformDomainError } from './errors';
import {
  PERSISTENCE_CONTRACT_VERSION,
  isModelPersistenceRecord,
  isProjectPersistenceRecord,
  type ModelPersistencePort,
  type ModelPersistenceRecord,
  type ProjectPersistencePort,
  type ProjectPersistenceRecord,
  type VersionedEntityQuery,
  type PersistenceWriteContext,
} from './persistence';
import type { SqlDatabaseTransactionPort } from './postgresTaskRepository';
import type { SqlQueryPort } from './postgresTaskQueue';
import { cloneSerializable, type JsonObject } from './serialization';
import type { VersionedEntityReference } from './task';

type ProjectRow = {
  project_id: unknown;
  project_version: unknown;
  revision: unknown;
  created_at: unknown;
  updated_at: unknown;
  document: unknown;
};

type ModelRow = {
  model_id: unknown;
  model_version: unknown;
  project_id: unknown;
  project_version: unknown;
  revision: unknown;
  created_at: unknown;
  updated_at: unknown;
  document: unknown;
};

export class PostgresVersionPersistence {
  readonly projects: ProjectPersistencePort;
  readonly models: ModelPersistencePort;

  constructor(private readonly database: SqlQueryPort, private readonly transactions?: SqlDatabaseTransactionPort) {
    this.projects = {
      get: (reference) => this.getProject(reference),
      listVersions: (query) => this.listProjectVersions(query),
      createVersion: (record, context) => this.createProjectVersion(record, context),
    };
    this.models = {
      get: (reference) => this.getModel(reference),
      listVersions: (query) => this.listModelVersions(query),
      createVersion: (record, context) => this.createModelVersion(record, context),
    };
  }

  private async getProject(reference: VersionedEntityReference): Promise<ProjectPersistenceRecord | undefined> {
    assertReference(reference, 'project');
    const result = await this.database.query<ProjectRow>(`
      SELECT project_id, project_version, revision, created_at, updated_at, document
      FROM cbw_project_versions
      WHERE project_id = $1 AND project_version = $2
    `, [reference.id, reference.version]);
    return result.rows[0] ? mapProject(result.rows[0]) : undefined;
  }

  private async listProjectVersions(query: VersionedEntityQuery): Promise<ProjectPersistenceRecord[]> {
    assertQuery(query);
    const values: unknown[] = [query.id];
    const limit = query.limit === undefined ? '' : ` LIMIT $${values.push(query.limit)}`;
    const result = await this.database.query<ProjectRow>(`
      SELECT project_id, project_version, revision, created_at, updated_at, document
      FROM cbw_project_versions
      WHERE project_id = $1
      ORDER BY created_at ${query.newestFirst ? 'DESC' : 'ASC'}, project_version ${query.newestFirst ? 'DESC' : 'ASC'}${limit}
    `, values);
    return result.rows.map(mapProject);
  }

  private async createProjectVersion(record: ProjectPersistenceRecord, context?: PersistenceWriteContext, database = this.database): Promise<{ disposition: 'created'; record: ProjectPersistenceRecord }> {
    if (!isProjectPersistenceRecord(record)) throw invalidVersion('项目持久化记录无效。');
    if (record.revision !== 0) throw invalidVersion('新项目版本的 revision 必须为 0。');
    if (context?.expectedProjectHead !== undefined) {
      if (!this.transactions) throw invalidVersion('项目权限发布必须配置事务适配器。');
      return this.transactions.runInTransaction(async (transaction) => {
        await transaction.query('LOCK TABLE cbw_project_versions IN SHARE ROW EXCLUSIVE MODE');
        const latest = await transaction.query<ProjectRow>('SELECT project_id, project_version, revision, created_at, updated_at, document FROM cbw_project_versions WHERE project_id = $1 ORDER BY created_at DESC, project_version DESC LIMIT 1', [record.entity.id]);
        if (latest.rows[0]?.project_version === record.entity.version) throw new PlatformDomainError('TASK_ALREADY_EXISTS', `项目版本“${formatReference(record.entity)}”已存在。`);
        if ((latest.rows[0]?.project_version ?? null) !== (context.expectedProjectHead?.version ?? null)
          || (context.expectedProjectHead && context.expectedProjectHead.id !== record.entity.id)) throw invalidVersion('项目版本已被并发更新，请重新读取成员权限后再发布。');
        return this.createProjectVersion(record, undefined, transaction);
      });
    }
    try {
      const result = await database.query<ProjectRow>(`
        INSERT INTO cbw_project_versions(
          project_id, project_version, revision, created_at, updated_at, document
        ) VALUES ($1, $2, 0, $3::timestamptz, $4::timestamptz, $5::jsonb)
        RETURNING project_id, project_version, revision, created_at, updated_at, document
      `, [record.entity.id, record.entity.version, record.createdAt, record.updatedAt, JSON.stringify(record.data)]);
      if (!result.rows[0]) throw invalidVersion('数据库未返回新建项目版本。');
      return { disposition: 'created' as const, record: mapProject(result.rows[0]) };
    } catch (error) {
      if (isUniqueViolation(error)) throw new PlatformDomainError('TASK_ALREADY_EXISTS', `项目版本“${formatReference(record.entity)}”已存在。`);
      throw error;
    }
  }

  private async getModel(reference: VersionedEntityReference): Promise<ModelPersistenceRecord | undefined> {
    assertReference(reference, 'model');
    const result = await this.database.query<ModelRow>(`
      SELECT model_id, model_version, project_id, project_version, revision, created_at, updated_at, document
      FROM cbw_model_versions
      WHERE model_id = $1 AND model_version = $2
    `, [reference.id, reference.version]);
    return result.rows[0] ? mapModel(result.rows[0]) : undefined;
  }

  private async listModelVersions(query: VersionedEntityQuery): Promise<ModelPersistenceRecord[]> {
    assertQuery(query);
    const values: unknown[] = [query.id];
    const limit = query.limit === undefined ? '' : ` LIMIT $${values.push(query.limit)}`;
    const result = await this.database.query<ModelRow>(`
      SELECT model_id, model_version, project_id, project_version, revision, created_at, updated_at, document
      FROM cbw_model_versions
      WHERE model_id = $1
      ORDER BY created_at ${query.newestFirst ? 'DESC' : 'ASC'}, model_version ${query.newestFirst ? 'DESC' : 'ASC'}${limit}
    `, values);
    return result.rows.map(mapModel);
  }

  private async createModelVersion(record: ModelPersistenceRecord, context?: PersistenceWriteContext, database = this.database): Promise<{ disposition: 'created'; record: ModelPersistenceRecord }> {
    if (!isModelPersistenceRecord(record)) throw invalidVersion('模型持久化记录无效。');
    if (record.revision !== 0) throw invalidVersion('新模型版本的 revision 必须为 0。');
    if (context?.expectedModelProjectId !== undefined) {
      if (!this.transactions) throw invalidVersion('模型归属发布必须配置事务适配器。');
      return this.transactions.runInTransaction(async (transaction) => {
        await transaction.query('LOCK TABLE cbw_model_versions IN SHARE ROW EXCLUSIVE MODE');
        const existing = await transaction.query<{ project_id: unknown }>('SELECT project_id FROM cbw_model_versions WHERE model_id = $1 AND project_id <> $2 LIMIT 1', [record.entity.id, context.expectedModelProjectId]);
        if (record.project.id !== context.expectedModelProjectId || existing.rows.length) throw new PlatformDomainError('PERMISSION_DENIED', '模型标识不能跨项目复用。');
        return this.createModelVersion(record, undefined, transaction);
      });
    }
    try {
      const result = await database.query<ModelRow>(`
        INSERT INTO cbw_model_versions(
          model_id, model_version, project_id, project_version,
          revision, created_at, updated_at, document
        ) VALUES ($1, $2, $3, $4, 0, $5::timestamptz, $6::timestamptz, $7::jsonb)
        RETURNING model_id, model_version, project_id, project_version, revision, created_at, updated_at, document
      `, [
        record.entity.id, record.entity.version, record.project.id, record.project.version,
        record.createdAt, record.updatedAt, JSON.stringify(record.data),
      ]);
      if (!result.rows[0]) throw invalidVersion('数据库未返回新建模型版本。');
      return { disposition: 'created' as const, record: mapModel(result.rows[0]) };
    } catch (error) {
      if (isUniqueViolation(error)) throw new PlatformDomainError('TASK_ALREADY_EXISTS', `模型版本“${formatReference(record.entity)}”已存在。`);
      if (isForeignKeyViolation(error)) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `模型引用的项目版本“${formatReference(record.project)}”不存在。`);
      }
      throw error;
    }
  }
}

function mapProject(row: ProjectRow): ProjectPersistenceRecord {
  const record: ProjectPersistenceRecord = {
    contractVersion: PERSISTENCE_CONTRACT_VERSION,
    entityType: 'project',
    entity: { id: readText(row.project_id, 'project_id'), version: readText(row.project_version, 'project_version') },
    revision: readRevision(row.revision),
    createdAt: readTime(row.created_at, 'created_at'),
    updatedAt: readTime(row.updated_at, 'updated_at'),
    data: readJson(row.document, 'document'),
  };
  if (!isProjectPersistenceRecord(record)) throw invalidVersion('数据库项目版本不符合持久化合同。');
  return cloneSerializable(record);
}

function mapModel(row: ModelRow): ModelPersistenceRecord {
  const record: ModelPersistenceRecord = {
    contractVersion: PERSISTENCE_CONTRACT_VERSION,
    entityType: 'model',
    entity: { id: readText(row.model_id, 'model_id'), version: readText(row.model_version, 'model_version') },
    project: { id: readText(row.project_id, 'project_id'), version: readText(row.project_version, 'project_version') },
    revision: readRevision(row.revision),
    createdAt: readTime(row.created_at, 'created_at'),
    updatedAt: readTime(row.updated_at, 'updated_at'),
    data: readJson(row.document, 'document'),
  };
  if (!isModelPersistenceRecord(record)) throw invalidVersion('数据库模型版本不符合持久化合同。');
  return cloneSerializable(record);
}

function readJson(value: unknown, field: string): JsonObject {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { throw invalidVersion(`数据库字段 ${field} 不是有效 JSON。`); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalidVersion(`数据库字段 ${field} 必须是 JSON 对象。`);
  return cloneSerializable(parsed as JsonObject);
}

function readText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw invalidVersion(`数据库字段 ${field} 不能为空。`);
  return value;
}

function readTime(value: unknown, field: string): string {
  const text = value instanceof Date ? value.toISOString() : value;
  if (typeof text !== 'string' || Number.isNaN(Date.parse(text))) throw invalidVersion(`数据库字段 ${field} 必须是有效时间戳。`);
  return new Date(text).toISOString();
}

function readRevision(value: unknown): number {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0) throw invalidVersion('数据库 revision 必须是非负安全整数。');
  return number;
}

function assertReference(reference: VersionedEntityReference, field: string): void {
  if (!reference || typeof reference.id !== 'string' || !reference.id.trim() || typeof reference.version !== 'string' || !reference.version.trim()) {
    throw invalidVersion(`${field} 必须包含非空 id 和 version。`);
  }
}

function assertQuery(query: VersionedEntityQuery): void {
  if (!query || typeof query.id !== 'string' || !query.id.trim()) throw invalidVersion('版本查询 id 不能为空。');
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit < 1)) throw invalidVersion('版本查询 limit 必须是大于 0 的安全整数。');
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === '23505');
}

function isForeignKeyViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === '23503');
}

function formatReference(reference: VersionedEntityReference): string {
  return `${reference.id}@${reference.version}`;
}

function invalidVersion(message: string): PlatformDomainError {
  return new PlatformDomainError('INVALID_TASK_INPUT', message);
}
