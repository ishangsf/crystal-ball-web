import { PlatformDomainError } from '../errors';
import {
  PERSISTENCE_CONTRACT_VERSION,
  type ModelPersistencePort,
  type ModelPersistenceRecord,
  type ProjectPersistencePort,
  type ProjectPersistenceRecord,
  type VersionedEntityQuery,
} from '../persistence';
import { requirePermission, type TaskServicePrincipal } from './taskService';
import { cloneSerializable, type JsonObject } from '../serialization';
import type { VersionedEntityReference } from '../task';

export type CreateProjectVersionCommand = {
  entity: VersionedEntityReference;
  data: JsonObject;
};

export type CreateModelVersionCommand = {
  entity: VersionedEntityReference;
  project: VersionedEntityReference;
  data: JsonObject;
};

export interface VersionReferenceValidator {
  assertTaskReferences(project: VersionedEntityReference, model: VersionedEntityReference): Promise<void>;
}

export class VersionApplicationService implements VersionReferenceValidator {
  constructor(
    private readonly projects: ProjectPersistencePort,
    private readonly models: ModelPersistencePort,
    private readonly clock: () => string = () => new Date().toISOString(),
  ) {}

  async createProjectVersion(principal: TaskServicePrincipal, command: CreateProjectVersionCommand): Promise<ProjectPersistenceRecord> {
    requirePermission(principal, 'project:write');
    assertReference(command.entity, 'project');
    assertData(command.data);
    const timestamp = this.now();
    const record: ProjectPersistenceRecord = {
      contractVersion: PERSISTENCE_CONTRACT_VERSION,
      entityType: 'project',
      entity: cloneSerializable(command.entity),
      revision: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      data: cloneSerializable(command.data),
    };
    try {
      return (await this.projects.createVersion(record)).record;
    } catch (error) {
      throw mapVersionWriteError(error, '项目', command.entity);
    }
  }

  async getProjectVersion(principal: TaskServicePrincipal, reference: VersionedEntityReference): Promise<ProjectPersistenceRecord | undefined> {
    requirePermission(principal, 'project:read');
    assertReference(reference, 'project');
    return await this.projects.get(reference);
  }

  async listProjectVersions(principal: TaskServicePrincipal, query: VersionedEntityQuery): Promise<ProjectPersistenceRecord[]> {
    requirePermission(principal, 'project:read');
    assertVersionQuery(query);
    return await this.projects.listVersions(query);
  }

  async createModelVersion(principal: TaskServicePrincipal, command: CreateModelVersionCommand): Promise<ModelPersistenceRecord> {
    requirePermission(principal, 'model:write');
    assertReference(command.entity, 'model');
    assertReference(command.project, 'project');
    assertData(command.data);
    if (!await this.projects.get(command.project)) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `模型引用的项目版本“${formatReference(command.project)}”不存在。`);
    }
    const timestamp = this.now();
    const record: ModelPersistenceRecord = {
      contractVersion: PERSISTENCE_CONTRACT_VERSION,
      entityType: 'model',
      entity: cloneSerializable(command.entity),
      project: cloneSerializable(command.project),
      revision: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      data: cloneSerializable(command.data),
    };
    try {
      return (await this.models.createVersion(record)).record;
    } catch (error) {
      throw mapVersionWriteError(error, '模型', command.entity);
    }
  }

  async getModelVersion(principal: TaskServicePrincipal, reference: VersionedEntityReference): Promise<ModelPersistenceRecord | undefined> {
    requirePermission(principal, 'model:read');
    assertReference(reference, 'model');
    return await this.models.get(reference);
  }

  async listModelVersions(principal: TaskServicePrincipal, query: VersionedEntityQuery): Promise<ModelPersistenceRecord[]> {
    requirePermission(principal, 'model:read');
    assertVersionQuery(query);
    return await this.models.listVersions(query);
  }

  async assertTaskReferences(project: VersionedEntityReference, model: VersionedEntityReference): Promise<void> {
    assertReference(project, 'project');
    assertReference(model, 'model');
    if (!await this.projects.get(project)) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `任务引用的项目版本“${formatReference(project)}”不存在。`);
    }
    const modelRecord = await this.models.get(model);
    if (!modelRecord) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `任务引用的模型版本“${formatReference(model)}”不存在。`);
    }
    if (modelRecord.project.id !== project.id || modelRecord.project.version !== project.version) {
      throw new PlatformDomainError(
        'INVALID_TASK_INPUT',
        `模型版本“${formatReference(model)}”不属于项目版本“${formatReference(project)}”。`,
      );
    }
  }

  private now(): string {
    const timestamp = this.clock();
    if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', '版本服务时钟必须返回有效的 ISO 时间戳。');
    }
    return new Date(timestamp).toISOString();
  }
}

function assertReference(reference: VersionedEntityReference, field: string): void {
  if (!reference || typeof reference !== 'object' || typeof reference.id !== 'string' || !reference.id.trim()
    || typeof reference.version !== 'string' || !reference.version.trim()) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${field} 必须包含非空 id 和 version。`);
  }
  if (reference.id.length > 200 || reference.version.length > 100) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${field} 的 id 或 version 超过长度限制。`);
  }
}

function assertData(data: JsonObject): void {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '版本 data 必须是 JSON 对象。');
  }
  try {
    cloneSerializable(data);
  } catch {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '版本 data 必须可以安全 JSON 序列化。');
  }
}

function assertVersionQuery(query: VersionedEntityQuery): void {
  if (!query || typeof query !== 'object' || typeof query.id !== 'string' || !query.id.trim()) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '版本查询 id 不能为空。');
  }
  if (query.newestFirst !== undefined && typeof query.newestFirst !== 'boolean') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '版本查询 newestFirst 必须是布尔值。');
  }
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit < 1)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '版本查询 limit 必须是大于 0 的安全整数。');
  }
}

function mapVersionWriteError(error: unknown, label: string, reference: VersionedEntityReference): Error {
  if (error instanceof PlatformDomainError) {
    if (error.message.includes('已存在')) {
      return new PlatformDomainError('TASK_ALREADY_EXISTS', `${label}版本“${formatReference(reference)}”已存在。`);
    }
    return error;
  }
  return error instanceof Error ? error : new PlatformDomainError('INVALID_TASK_INPUT', `${label}版本写入失败。`);
}

function formatReference(reference: VersionedEntityReference): string {
  return `${reference.id}@${reference.version}`;
}
