import { describe, expect, it } from 'vitest';
import {
  PERSISTENCE_CONTRACT_VERSION,
  PostgresVersionPersistence,
  type ProjectPersistenceRecord,
  type ModelPersistenceRecord,
  type SqlQueryPort,
  type SqlQueryResult,
} from '../src/platform';

type ScriptStep = {
  match: RegExp;
  rows?: Array<Record<string, unknown>>;
  error?: unknown;
};

class ScriptedDatabase implements SqlQueryPort {
  readonly calls: Array<{ sql: string; values: unknown[] }> = [];

  constructor(private readonly steps: ScriptStep[]) {}

  async query<TRow extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<SqlQueryResult<TRow>> {
    const sql = text.replace(/\s+/g, ' ').trim();
    this.calls.push({ sql, values: structuredClone(values) });
    const step = this.steps.shift();
    if (!step) throw new Error(`数据库调用超出脚本范围：${sql}`);
    if (!step.match.test(sql)) throw new Error(`数据库调用顺序不符：${sql}，期望 ${step.match}`);
    if (step.error !== undefined) throw step.error;
    const rows = step.rows ?? [];
    return { rows: rows.map((row) => structuredClone(row)) as TRow[], rowCount: rows.length };
  }

  assertConsumed() {
    expect(this.steps).toHaveLength(0);
  }
}

const createdAt = '2026-08-12T04:00:00.000Z';

const projectRecord: ProjectPersistenceRecord = {
  contractVersion: PERSISTENCE_CONTRACT_VERSION,
  entityType: 'project',
  entity: { id: 'project-db', version: '1' },
  revision: 0,
  createdAt,
  updatedAt: createdAt,
  data: { name: '数据库项目', nested: { enabled: true } },
};

const modelRecord: ModelPersistenceRecord = {
  contractVersion: PERSISTENCE_CONTRACT_VERSION,
  entityType: 'model',
  entity: { id: 'model-db', version: '2' },
  project: { id: 'project-db', version: '1' },
  revision: 0,
  createdAt,
  updatedAt: createdAt,
  data: { format: '.cbw.json' },
};

function projectRow(overrides: Record<string, unknown> = {}) {
  return {
    project_id: 'project-db', project_version: '1', revision: 0,
    created_at: createdAt, updated_at: createdAt,
    document: { name: '数据库项目', nested: { enabled: true } },
    ...overrides,
  };
}

function modelRow(overrides: Record<string, unknown> = {}) {
  return {
    model_id: 'model-db', model_version: '2',
    project_id: 'project-db', project_version: '1', revision: '0',
    created_at: new Date(createdAt), updated_at: createdAt,
    document: JSON.stringify({ format: '.cbw.json' }),
    ...overrides,
  };
}

describe('PostgreSQL/openGauss 项目与模型版本适配器', () => {
  it('并发模型首次发布在事务锁内校验全局归属，冲突不写入', async () => {
    const database = new ScriptedDatabase([
      { match: /LOCK TABLE cbw_model_versions/ },
      { match: /SELECT project_id FROM cbw_model_versions WHERE model_id = \$1 AND project_id <> \$2/, rows: [{ project_id: 'other' }] },
    ]);
    const persistence = new PostgresVersionPersistence(database, { runInTransaction: (operation) => operation(database) });
    await expect(persistence.models.createVersion(modelRecord, { expectedModelProjectId: modelRecord.project.id })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    database.assertConsumed();
  });

  it('事务锁内比较项目发布头，并发权限版本冲突时不写入', async () => {
    const database = new ScriptedDatabase([
      { match: /LOCK TABLE cbw_project_versions IN SHARE ROW EXCLUSIVE MODE/ },
      { match: /ORDER BY created_at DESC, project_version DESC LIMIT 1/, rows: [projectRow()] },
      { match: /INSERT INTO cbw_project_versions/, rows: [projectRow({ project_version: '2' })] },
      { match: /LOCK TABLE cbw_project_versions IN SHARE ROW EXCLUSIVE MODE/ },
      { match: /ORDER BY created_at DESC, project_version DESC LIMIT 1/, rows: [projectRow({ project_version: '2' })] },
    ]);
    let transactions = 0;
    const persistence = new PostgresVersionPersistence(database, { runInTransaction: async (operation) => { transactions += 1; return operation(database); } });
    await expect(persistence.projects.createVersion({ ...projectRecord, entity: { id: 'project-db', version: '2' } }, { expectedProjectHead: projectRecord.entity })).resolves.toMatchObject({ record: { entity: { version: '2' } } });
    await expect(persistence.projects.createVersion({ ...projectRecord, entity: { id: 'project-db', version: '3' } }, { expectedProjectHead: projectRecord.entity })).rejects.toMatchObject({ message: expect.stringContaining('并发更新') });
    expect(transactions).toBe(2);
    database.assertConsumed();
  });

  it('按复合版本键读取并将数据库行映射为隔离的持久化记录', async () => {
    const database = new ScriptedDatabase([
      { match: /FROM cbw_project_versions WHERE project_id = \$1 AND project_version = \$2/, rows: [projectRow()] },
      { match: /FROM cbw_model_versions WHERE model_id = \$1 AND model_version = \$2/, rows: [modelRow()] },
    ]);
    const persistence = new PostgresVersionPersistence(database);

    const project = await persistence.projects.get({ id: 'project-db', version: '1' });
    const model = await persistence.models.get({ id: 'model-db', version: '2' });

    expect(project).toEqual(projectRecord);
    expect(model).toEqual(modelRecord);
    expect(database.calls.map((call) => call.values)).toEqual([
      ['project-db', '1'], ['model-db', '2'],
    ]);
    (project!.data.nested as { enabled: boolean }).enabled = false;
    expect(projectRecord.data).toEqual({ name: '数据库项目', nested: { enabled: true } });
    database.assertConsumed();
  });

  it('版本列表使用确定性顺序、参数化限制并接受空结果', async () => {
    const database = new ScriptedDatabase([
      { match: /ORDER BY created_at DESC, project_version DESC LIMIT \$2/, rows: [projectRow()] },
      { match: /ORDER BY created_at ASC, model_version ASC$/, rows: [] },
    ]);
    const persistence = new PostgresVersionPersistence(database);

    await expect(persistence.projects.listVersions({ id: 'project-db', newestFirst: true, limit: 5 }))
      .resolves.toEqual([projectRecord]);
    await expect(persistence.models.listVersions({ id: 'model-db' })).resolves.toEqual([]);
    expect(database.calls.map((call) => call.values)).toEqual([['project-db', 5], ['model-db']]);
    database.assertConsumed();
  });

  it('以参数化 JSONB 写入不可变项目和模型版本', async () => {
    const database = new ScriptedDatabase([
      { match: /INSERT INTO cbw_project_versions.*\$5::jsonb/, rows: [projectRow()] },
      { match: /INSERT INTO cbw_model_versions.*\$7::jsonb/, rows: [modelRow()] },
    ]);
    const persistence = new PostgresVersionPersistence(database);

    await expect(persistence.projects.createVersion(projectRecord)).resolves.toEqual({
      disposition: 'created', record: projectRecord,
    });
    await expect(persistence.models.createVersion(modelRecord)).resolves.toEqual({
      disposition: 'created', record: modelRecord,
    });
    expect(database.calls[0].values).toEqual([
      'project-db', '1', createdAt, createdAt, JSON.stringify(projectRecord.data),
    ]);
    expect(database.calls[1].values).toEqual([
      'model-db', '2', 'project-db', '1', createdAt, createdAt, JSON.stringify(modelRecord.data),
    ]);
    database.assertConsumed();
  });

  it('稳定映射唯一键与外键冲突，并拒绝无效输入和数据库行', async () => {
    const duplicate = new PostgresVersionPersistence(new ScriptedDatabase([
      { match: /INSERT INTO cbw_project_versions/, error: { code: '23505' } },
    ]));
    await expect(duplicate.projects.createVersion(projectRecord)).rejects.toMatchObject({
      code: 'TASK_ALREADY_EXISTS', message: '项目版本“project-db@1”已存在。',
    });

    const missingProject = new PostgresVersionPersistence(new ScriptedDatabase([
      { match: /INSERT INTO cbw_model_versions/, error: { code: '23503' } },
    ]));
    await expect(missingProject.models.createVersion(modelRecord)).rejects.toMatchObject({
      code: 'INVALID_TASK_INPUT', message: '模型引用的项目版本“project-db@1”不存在。',
    });

    const invalidRow = new PostgresVersionPersistence(new ScriptedDatabase([
      { match: /FROM cbw_project_versions/, rows: [projectRow({ revision: -1 })] },
    ]));
    await expect(invalidRow.projects.get({ id: 'project-db', version: '1' })).rejects.toMatchObject({
      code: 'INVALID_TASK_INPUT', message: '数据库 revision 必须是非负安全整数。',
    });
    await expect(new PostgresVersionPersistence(new ScriptedDatabase([])).projects.listVersions({ id: ' ', limit: 0 }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_INPUT' });
  });
});
