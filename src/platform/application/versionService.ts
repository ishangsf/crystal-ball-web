import { bindRiskGrid, type RiskRequest } from '../riskGridContract';
import { prepareCorrelation, correlationFromPairs } from '../../engine/samplingPlan';
import { assertWorkbookBusinessInputs } from '../../model/businessValidation';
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
import { canAccessResource, createResourceAccess, publicData, requireResourceAccess } from '../resourceAccess';
import { assertSimulationBudget } from '../../engine/resourceBudget';
import { parseOpenModelDocument } from '../../model/openModel';
import { validateBusinessMapping } from '../businessIntegration';

export type CreateProjectVersionCommand = {
  entity: VersionedEntityReference;
  data: JsonObject;
  access?: { memberIds: string[] };
};

export type CreateModelVersionCommand = {
  entity: VersionedEntityReference;
  project: VersionedEntityReference;
  data: JsonObject;
};

export interface VersionReferenceValidator {
  assertTaskReferences(project: VersionedEntityReference, model: VersionedEntityReference): Promise<void>;
  assertProjectAccess?(principal: TaskServicePrincipal, project: VersionedEntityReference): Promise<void>;
  assertRiskGrid?(model: VersionedEntityReference, request: RiskRequest): Promise<void>;
  assertSimulationBudget?(model: VersionedEntityReference, trials: number): Promise<void>;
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
    const previous = await this.currentProject(command.entity.id);
    if (previous) requireResourceAccess(principal, previous.data._access);
    const requestedAccess = command.access;
    if (previous && requestedAccess && (previous.data._access as { ownerId?: string } | undefined)?.ownerId !== principal.id && !principal.roles.includes('system_administrator')) throw new PlatformDomainError('PERMISSION_DENIED', '只有项目所有者或管理员可以设置项目成员。');
    const validatedAccess = requestedAccess ? createResourceAccess(principal, requestedAccess.memberIds) : undefined;
    const access = validatedAccess
      ? { ...(previous?.data._access as JsonObject ?? validatedAccess), memberIds: validatedAccess.memberIds }
      : previous?.data._access ?? createResourceAccess(principal);
    // The server clock may repeat or move backwards; publication order must not depend on version labels.
    const timestamp = new Date(Math.max(Date.parse(this.now()), previous ? Date.parse(previous.createdAt) + 1 : 0)).toISOString();
    const record: ProjectPersistenceRecord = {
      contractVersion: PERSISTENCE_CONTRACT_VERSION,
      entityType: 'project',
      entity: cloneSerializable(command.entity),
      revision: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      data: { ...cloneSerializable(publicData(command.data)), _access: access },
    };
    try {
      const created = (await this.projects.createVersion(record, { expectedProjectHead: previous?.entity ?? null })).record;
      return { ...created, data: publicData(created.data) };
    } catch (error) {
      throw mapVersionWriteError(error, '项目', command.entity);
    }
  }

  async getProjectVersion(principal: TaskServicePrincipal, reference: VersionedEntityReference): Promise<ProjectPersistenceRecord | undefined> {
    requirePermission(principal, 'project:read');
    assertReference(reference, 'project');
    const record = await this.projects.get(reference);
    if (record) await this.assertProjectAccess(principal, reference);
    return record && { ...record, data: publicData(record.data) };
  }

  async listProjectVersions(principal: TaskServicePrincipal, query: VersionedEntityQuery): Promise<ProjectPersistenceRecord[]> {
    requirePermission(principal, 'project:read');
    assertVersionQuery(query);
    const records = await this.projects.listVersions({ ...query, limit: undefined });
    const head = await this.currentProject(query.id);
    if (!head || !canAccessResource(principal, head.data._access)) return [];
    return records.slice(0, query.limit).map((record) => ({ ...record, data: publicData(record.data) }));
  }

  async createModelVersion(principal: TaskServicePrincipal, command: CreateModelVersionCommand): Promise<ModelPersistenceRecord> {
    requirePermission(principal, 'model:write');
    assertReference(command.entity, 'model');
    assertReference(command.project, 'project');
    assertData(command.data);
    if (command.data.businessContext !== undefined) {
      let document;
      try { document = parseOpenModelDocument(JSON.stringify(command.data.document)); }
      catch (error) { throw new PlatformDomainError('INVALID_TASK_INPUT', `业务映射需要有效的开放模型：${error instanceof Error ? error.message : '文档无效。'}`); }
      validateBusinessMapping(command.data.businessContext, command.project, document);
    }
    if (!await this.projects.get(command.project)) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `模型引用的项目版本“${formatReference(command.project)}”不存在。`);
    }
    await this.assertProjectAccess(principal, command.project);
    const previous = (await this.models.listVersions({ id: command.entity.id, limit: 1 }))[0];
    if (previous) {
      await this.assertProjectAccess(principal, previous.project);
      if (previous.project.id !== command.project.id) throw new PlatformDomainError('PERMISSION_DENIED', '模型标识不能跨项目复用。');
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
      return (await this.models.createVersion(record, { expectedModelProjectId: command.project.id })).record;
    } catch (error) {
      throw mapVersionWriteError(error, '模型', command.entity);
    }
  }

  async getModelVersion(principal: TaskServicePrincipal, reference: VersionedEntityReference): Promise<ModelPersistenceRecord | undefined> {
    requirePermission(principal, 'model:read');
    assertReference(reference, 'model');
    const record = await this.models.get(reference);
    if (record) await this.assertProjectAccess(principal, record.project);
    return record;
  }

  async listModelVersions(principal: TaskServicePrincipal, query: VersionedEntityQuery): Promise<ModelPersistenceRecord[]> {
    requirePermission(principal, 'model:read');
    assertVersionQuery(query);
    const records = await this.models.listVersions({ ...query, limit: undefined });
    const visible: ModelPersistenceRecord[] = [];
    for (const record of records) {
      const project = await this.currentProject(record.project.id);
      if (project && canAccessResource(principal, project.data._access)) visible.push(record);
    }
    return visible.slice(0, query.limit);
  }

  async assertProjectAccess(principal: TaskServicePrincipal, reference: VersionedEntityReference): Promise<void> {
    const project = await this.projects.get(reference);
    if (!project) throw new PlatformDomainError('INVALID_TASK_INPUT', '项目版本不存在。');
    const head = await this.currentProject(reference.id);
    requireResourceAccess(principal, head?.data._access);
  }

  private async currentProject(id: string): Promise<ProjectPersistenceRecord | undefined> {
    return (await this.projects.listVersions({ id, newestFirst: true, limit: 1 }))[0];
  }

  async assertRiskGrid(reference: VersionedEntityReference, request: RiskRequest): Promise<void> {
    const record = await this.models.get(reference);
    try {
      if (!record) throw new Error('随机决策模型版本不存在。');
      const document = parseOpenModelDocument(JSON.stringify(record.data.document ?? record.data.openModel ?? record.data));
      bindRiskGrid(document, reference.id, request);
    } catch (error) { throw new PlatformDomainError('INVALID_TASK_INPUT', (error as Error).message); }
  }

  async assertSimulationBudget(reference: VersionedEntityReference, trials: number): Promise<void> {
    const record = await this.models.get(reference);
    const raw = record?.data.document ?? record?.data.openModel ?? record?.data;
    try {
      const candidate = raw as Partial<import('../../model/openModel').OpenModelDocument> | undefined;
      const objects = candidate?.model?.objects;
      assertSimulationBudget(trials, objects?.filter(o=>o?.kind !== 'decision').length ?? 1);
      if (candidate?.schemaVersion && objects && candidate.workbook?.sheetCells) {
        const document = parseOpenModelDocument(JSON.stringify(candidate));
        const assumptions = objects.filter(o=>o.kind === 'assumption').map(o => ({
          id:o.id, distribution: document.model.assumptionDistributions[o.id],
        }));
        assertWorkbookBusinessInputs({id:document.metadata.id,objects},document.workbook.sheetCells);
        prepareCorrelation(assumptions,correlationFromPairs(document.model.correlations));
      }
    }
    catch (error) { throw new PlatformDomainError('INVALID_TASK_INPUT', (error as Error).message); }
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
