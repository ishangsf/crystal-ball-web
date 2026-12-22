import {
  assertValidTaskAuditEvent,
  queryAuditEvents,
  type AuditEventQuery,
  type TaskAuditEvent,
} from './audit';
import { PlatformDomainError } from './errors';
import {
  createInMemoryPersistenceHealth,
  isModelPersistenceRecord,
  isPersistenceIdempotencyKey,
  isProjectPersistenceRecord,
  isTaskPersistenceRecord,
  PERSISTENCE_CONTRACT_VERSION,
  type AuditAppendPersistencePort,
  type IdempotencyPersistencePort,
  type IdempotencyRecord,
  type ModelPersistencePort,
  type ModelPersistenceRecord,
  type PersistenceHealthPort,
  type PersistenceIdempotencyKey,
  type PersistenceReadContext,
  type PersistenceTransaction,
  type PersistenceTransactionOptions,
  type PersistenceTransactionPort,
  type PersistenceWriteContext,
  type PersistenceWriteResult,
  type PlatformPersistencePorts,
  type ProjectPersistencePort,
  type ProjectPersistenceRecord,
  type TaskPersistencePort,
  type TaskPersistenceQuery,
  type TaskPersistenceRecord,
  type VersionedEntityQuery,
} from './persistence';
import { cloneSerializable, type JsonObject } from './serialization';
import { isTaskStatus, type IsoTimestamp, type VersionedEntityReference } from './task';

export type InMemoryPersistenceOptions = {
  clock?: () => IsoTimestamp;
  transactionIdGenerator?: () => string;
};

type StoredWriteReplay = {
  operation: string;
  identity: string;
  request: unknown;
  record: unknown;
};

type PersistenceState = {
  projects: Map<string, ProjectPersistenceRecord>;
  models: Map<string, ModelPersistenceRecord>;
  tasks: Map<string, TaskPersistenceRecord>;
  auditEvents: TaskAuditEvent[];
  auditIds: Set<string>;
  idempotency: Map<string, IdempotencyRecord>;
  writeReplays: Map<string, StoredWriteReplay>;
  generation: number;
};

type ActiveTransaction = {
  transaction: PersistenceTransaction;
  state: PersistenceState;
  baseGeneration: number;
};

/**
 * Dependency-free adapter implementing every persistence port. Transaction
 * writes are staged in a private snapshot and atomically installed on commit.
 */
export class InMemoryPlatformPersistence implements PlatformPersistencePorts {
  private state: PersistenceState = createEmptyState();
  private readonly activeTransactions = new Map<string, ActiveTransaction>();
  private readonly issuedTransactionIds = new Set<string>();
  private readonly clock: () => IsoTimestamp;
  private readonly transactionIdGenerator: () => string;

  readonly transactions: PersistenceTransactionPort;
  readonly projects: ProjectPersistencePort;
  readonly models: ModelPersistencePort;
  readonly tasks: TaskPersistencePort;
  readonly audit: AuditAppendPersistencePort;
  readonly idempotency: IdempotencyPersistencePort;
  readonly health: PersistenceHealthPort;

  constructor(options: InMemoryPersistenceOptions = {}) {
    this.clock = options.clock ?? (() => new Date().toISOString());
    this.transactionIdGenerator = options.transactionIdGenerator ?? createDefaultTransactionIdGenerator();

    this.transactions = { runInTransaction: (transactionOptions, operation) => this.runInTransaction(transactionOptions, operation) };
    this.projects = {
      get: (reference, context) => this.getProject(reference, context),
      listVersions: (query, context) => this.listProjectVersions(query, context),
      createVersion: (record, context) => this.createProjectVersion(record, context),
    };
    this.models = {
      get: (reference, context) => this.getModel(reference, context),
      listVersions: (query, context) => this.listModelVersions(query, context),
      createVersion: (record, context) => this.createModelVersion(record, context),
    };
    this.tasks = {
      get: (taskId, context) => this.getTask(taskId, context),
      query: (query, context) => this.queryTasks(query, context),
      insert: (record, context) => this.insertTask(record, context),
      replace: (record, context) => this.replaceTask(record, context),
    };
    this.audit = {
      append: (event, context) => this.appendAuditEvent(event, context),
      query: (query, context) => this.queryAudit(query, context),
    };
    this.idempotency = {
      get: (key, context) => this.getIdempotency(key, context),
      reserve: (key, context) => this.reserveIdempotency(key, context),
      complete: (key, result, context) => this.completeIdempotency(key, result, context),
    };
    this.health = { getHealth: () => this.getHealth() };
  }

  private async runInTransaction<T>(
    options: PersistenceTransactionOptions,
    operation: (transaction: PersistenceTransaction) => Promise<T>,
  ): Promise<T> {
    assertTransactionOptions(options);
    const id = this.nextTransactionId();
    const transaction: PersistenceTransaction = {
      id,
      startedAt: this.now(),
      isolation: options.isolation ?? 'serializable',
      ...(options.readOnly === undefined ? {} : { readOnly: options.readOnly }),
    };
    const active: ActiveTransaction = {
      transaction,
      state: cloneState(this.state),
      baseGeneration: this.state.generation,
    };
    this.activeTransactions.set(id, active);

    try {
      if (options.idempotencyKey !== undefined) {
        await this.reserveIdempotency(options.idempotencyKey, { transaction });
      }
      const result = await operation(cloneSerializable(transaction));
      if (!transaction.readOnly && active.state.generation !== active.baseGeneration) {
        if (this.state.generation !== active.baseGeneration) {
          throw persistenceError('事务提交失败：持久化状态已被其他写入修改。');
        }
        this.state = cloneState(active.state);
      }
      return result;
    } finally {
      this.activeTransactions.delete(id);
    }
  }

  private async getProject(
    reference: VersionedEntityReference,
    context?: PersistenceReadContext,
  ): Promise<ProjectPersistenceRecord | undefined> {
    assertVersionedReference(reference, 'project');
    const record = this.readState(context).projects.get(versionedKey(reference));
    return record === undefined ? undefined : cloneSerializable(record);
  }

  private async listProjectVersions(
    query: VersionedEntityQuery,
    context?: PersistenceReadContext,
  ): Promise<ProjectPersistenceRecord[]> {
    assertVersionedEntityQuery(query);
    const records = [...this.readState(context).projects.values()].filter((record) => record.entity.id === query.id);
    return finishList(records, query).map((record) => cloneSerializable(record));
  }

  private async createProjectVersion(
    record: ProjectPersistenceRecord,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<ProjectPersistenceRecord>> {
    if (!isProjectPersistenceRecord(record)) throw persistenceError('项目持久化记录无效。');
    assertCreateRevision(record.revision, context);
    const state = this.writeState(context);
    const identity = versionedKey(record.entity);
    return this.executeIdempotentWrite(state, context, 'project', 'project.create-version', identity, record, () => {
      if (state.projects.has(identity)) throw persistenceError(`项目版本“${identity}”已存在且不可修改。`);
      if (context?.expectedProjectHead !== undefined) {
        const head = finishList([...state.projects.values()].filter((entry) => entry.entity.id === record.entity.id), { newestFirst: true, limit: 1 })[0];
        if ((head?.entity.version ?? null) !== (context.expectedProjectHead?.version ?? null)
          || (context.expectedProjectHead && context.expectedProjectHead.id !== record.entity.id)) throw persistenceError('项目版本已被并发更新，请重新读取成员权限后再发布。');
      }
      const stored = cloneSerializable(record);
      state.projects.set(identity, stored);
      return { disposition: 'created', record: stored };
    });
  }

  private async getModel(
    reference: VersionedEntityReference,
    context?: PersistenceReadContext,
  ): Promise<ModelPersistenceRecord | undefined> {
    assertVersionedReference(reference, 'model');
    const record = this.readState(context).models.get(versionedKey(reference));
    return record === undefined ? undefined : cloneSerializable(record);
  }

  private async listModelVersions(
    query: VersionedEntityQuery,
    context?: PersistenceReadContext,
  ): Promise<ModelPersistenceRecord[]> {
    assertVersionedEntityQuery(query);
    const records = [...this.readState(context).models.values()].filter((record) => record.entity.id === query.id);
    return finishList(records, query).map((record) => cloneSerializable(record));
  }

  private async createModelVersion(
    record: ModelPersistenceRecord,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<ModelPersistenceRecord>> {
    if (!isModelPersistenceRecord(record)) throw persistenceError('模型持久化记录无效。');
    assertCreateRevision(record.revision, context);
    const state = this.writeState(context);
    const identity = versionedKey(record.entity);
    return this.executeIdempotentWrite(state, context, 'model', 'model.create-version', identity, record, () => {
      if (state.models.has(identity)) throw persistenceError(`模型版本“${identity}”已存在且不可修改。`);
      if (context?.expectedModelProjectId !== undefined && (context.expectedModelProjectId !== record.project.id
        || [...state.models.values()].some((entry) => entry.entity.id === record.entity.id && entry.project.id !== context.expectedModelProjectId))) throw new PlatformDomainError('PERMISSION_DENIED', '模型标识不能跨项目复用。');
      const stored = cloneSerializable(record);
      state.models.set(identity, stored);
      return { disposition: 'created', record: stored };
    });
  }

  private async getTask(
    taskId: string,
    context?: PersistenceReadContext,
  ): Promise<TaskPersistenceRecord | undefined> {
    assertNonBlankText(taskId, 'taskId');
    const record = this.readState(context).tasks.get(taskId);
    return record === undefined ? undefined : cloneSerializable(record);
  }

  private async queryTasks(
    query: TaskPersistenceQuery = {},
    context?: PersistenceReadContext,
  ): Promise<TaskPersistenceRecord[]> {
    assertTaskQuery(query);
    const statuses = query.statuses === undefined ? undefined : new Set(query.statuses);
    const records = [...this.readState(context).tasks.values()].filter((record) => {
      if (query.rootTaskId !== undefined && record.task.lineage.rootTaskId !== query.rootTaskId) return false;
      if (query.projectId !== undefined && record.task.project.id !== query.projectId) return false;
      if (query.modelId !== undefined && record.task.model.id !== query.modelId) return false;
      return statuses === undefined || statuses.has(record.task.status);
    });
    return finishList(records, query).map((record) => cloneSerializable(record));
  }

  private async insertTask(
    record: TaskPersistenceRecord,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<TaskPersistenceRecord>> {
    if (!isTaskPersistenceRecord(record)) throw persistenceError('任务持久化记录无效。');
    assertCreateRevision(record.revision, context);
    const state = this.writeState(context);
    return this.executeIdempotentWrite(state, context, 'task', 'task.insert', record.taskId, record, () => {
      if (state.tasks.has(record.taskId)) throw persistenceError(`任务“${record.taskId}”已存在。`);
      const stored = cloneSerializable(record);
      state.tasks.set(record.taskId, stored);
      return { disposition: 'created', record: stored };
    });
  }

  private async replaceTask(
    record: TaskPersistenceRecord,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<TaskPersistenceRecord>> {
    if (!isTaskPersistenceRecord(record)) throw persistenceError('任务持久化记录无效。');
    const state = this.writeState(context);
    return this.executeIdempotentWrite(state, context, 'task', 'task.replace', record.taskId, record, () => {
      const current = state.tasks.get(record.taskId);
      if (current === undefined) throw persistenceError(`任务“${record.taskId}”不存在，无法替换。`);
      assertExpectedRevision(current.revision, context);
      if (record.revision !== current.revision + 1) {
        throw persistenceError(`任务“${record.taskId}”的新 revision 必须为 ${current.revision + 1}。`);
      }
      assertStableTaskIdentity(current, record);
      const stored = cloneSerializable(record);
      state.tasks.set(record.taskId, stored);
      return { disposition: 'updated', record: stored };
    });
  }

  private async appendAuditEvent(
    event: TaskAuditEvent,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<TaskAuditEvent>> {
    assertValidTaskAuditEvent(event);
    if (context?.expectedRevision !== undefined) {
      throw persistenceError('只追加审计不支持 expectedRevision。');
    }
    const state = this.writeState(context);
    return this.executeIdempotentWrite(state, context, 'audit', 'audit.append', event.id, event, () => {
      if (state.auditIds.has(event.id)) {
        throw new PlatformDomainError('DUPLICATE_AUDIT_EVENT', `审计事件“${event.id}”已存在。`);
      }
      const stored = cloneSerializable(event);
      state.auditEvents.push(stored);
      state.auditIds.add(stored.id);
      return { disposition: 'created', record: stored };
    });
  }

  private async queryAudit(
    query: AuditEventQuery = {},
    context?: PersistenceReadContext,
  ): Promise<TaskAuditEvent[]> {
    return queryAuditEvents(this.readState(context).auditEvents, query);
  }

  private async getIdempotency(
    key: PersistenceIdempotencyKey,
    context?: PersistenceReadContext,
  ): Promise<IdempotencyRecord | undefined> {
    assertIdempotencyKey(key);
    const record = this.readState(context).idempotency.get(idempotencyKey(key));
    return record === undefined ? undefined : cloneSerializable(record);
  }

  private async reserveIdempotency(
    key: PersistenceIdempotencyKey,
    context?: PersistenceWriteContext,
  ): Promise<IdempotencyRecord> {
    assertIdempotencyKey(key);
    assertIdempotencyContext(key, context);
    const state = this.writeState(context);
    const storageKey = idempotencyKey(key);
    const existing = state.idempotency.get(storageKey);
    if (existing !== undefined) return cloneSerializable(existing);
    const record: IdempotencyRecord = {
      contractVersion: PERSISTENCE_CONTRACT_VERSION,
      key: cloneSerializable(key),
      state: 'reserved',
      createdAt: this.now(),
    };
    state.idempotency.set(storageKey, record);
    state.generation += 1;
    return cloneSerializable(record);
  }

  private async completeIdempotency(
    key: PersistenceIdempotencyKey,
    result: JsonObject,
    context?: PersistenceWriteContext,
  ): Promise<IdempotencyRecord> {
    assertIdempotencyKey(key);
    assertIdempotencyContext(key, context);
    const clonedResult = cloneSerializable(result);
    const state = this.writeState(context);
    const storageKey = idempotencyKey(key);
    const existing = state.idempotency.get(storageKey);
    if (existing === undefined) throw persistenceError(`幂等键“${key.value}”尚未预留。`);
    if (existing.state === 'completed') {
      if (!jsonEquals(existing.result, clonedResult)) throw persistenceError(`幂等键“${key.value}”已使用不同结果完成。`);
      return cloneSerializable(existing);
    }
    const completed: IdempotencyRecord = {
      ...cloneSerializable(existing),
      state: 'completed',
      completedAt: this.now(),
      result: clonedResult,
    };
    state.idempotency.set(storageKey, completed);
    state.generation += 1;
    return cloneSerializable(completed);
  }

  private async getHealth() {
    const checkedAt = this.now();
    return createInMemoryPersistenceHealth(checkedAt, {
      projects: this.state.projects.size,
      models: this.state.models.size,
      tasks: this.state.tasks.size,
      auditEvents: this.state.auditEvents.length,
      idempotencyKeys: this.state.idempotency.size,
      activeTransactions: this.activeTransactions.size,
    });
  }

  private executeIdempotentWrite<T>(
    state: PersistenceState,
    context: PersistenceWriteContext | undefined,
    expectedScope: PersistenceIdempotencyKey['scope'],
    operation: string,
    identity: string,
    request: unknown,
    write: () => PersistenceWriteResult<T>,
  ): PersistenceWriteResult<T> {
    const key = context?.idempotencyKey;
    const requestSnapshot = cloneSerializable(request);
    let replayStorageKey: string | undefined;
    let idempotencyCreatedAt: IsoTimestamp | undefined;
    if (key !== undefined) {
      assertIdempotencyKey(key);
      if (key.scope !== expectedScope) {
        throw persistenceError(`幂等键 scope 必须为“${expectedScope}”。`);
      }
      replayStorageKey = idempotencyKey(key);
      const replay = state.writeReplays.get(replayStorageKey);
      if (replay !== undefined) {
        if (replay.operation !== operation || replay.identity !== identity) {
          throw persistenceError(`幂等键“${key.value}”已用于其他持久化操作。`);
        }
        if (!jsonEquals(replay.request, requestSnapshot)) {
          throw persistenceError(`幂等键“${key.value}”已绑定不同的请求内容。`);
        }
        return { disposition: 'replayed', record: cloneSerializable(replay.record as T) };
      }
      if (!state.idempotency.has(replayStorageKey)) idempotencyCreatedAt = this.now();
    }

    const result = write();
    state.generation += 1;
    if (key !== undefined && replayStorageKey !== undefined) {
      if (!state.idempotency.has(replayStorageKey)) {
        state.idempotency.set(replayStorageKey, {
          contractVersion: PERSISTENCE_CONTRACT_VERSION,
          key: cloneSerializable(key),
          state: 'reserved',
          createdAt: idempotencyCreatedAt as IsoTimestamp,
        });
      }
      state.writeReplays.set(replayStorageKey, {
        operation,
        identity,
        request: requestSnapshot,
        record: cloneSerializable(result.record),
      });
    }
    return { disposition: result.disposition, record: cloneSerializable(result.record) };
  }

  private readState(context?: PersistenceReadContext): PersistenceState {
    if (context?.transaction === undefined) return this.state;
    return this.requireTransaction(context.transaction).state;
  }

  private writeState(context?: PersistenceWriteContext): PersistenceState {
    if (context?.transaction === undefined) return this.state;
    const active = this.requireTransaction(context.transaction);
    if (active.transaction.readOnly) throw persistenceError('只读事务不能执行写入。');
    return active.state;
  }

  private requireTransaction(transaction: PersistenceTransaction): ActiveTransaction {
    const active = this.activeTransactions.get(transaction.id);
    if (active === undefined) throw persistenceError(`事务“${transaction.id}”不存在或已结束。`);
    if (!transactionEquals(active.transaction, transaction)) throw persistenceError(`事务“${transaction.id}”上下文无效。`);
    return active;
  }

  private now(): IsoTimestamp {
    const timestamp = this.clock();
    if (!isIsoTimestamp(timestamp)) throw persistenceError('持久化时钟必须返回有效的 ISO 时间戳。');
    return timestamp;
  }

  private nextTransactionId(): string {
    for (let attempts = 0; attempts < 100; attempts += 1) {
      const id = this.transactionIdGenerator();
      if (typeof id === 'string' && id.trim() && !this.issuedTransactionIds.has(id)) {
        this.issuedTransactionIds.add(id);
        return id;
      }
    }
    throw new PlatformDomainError('IDENTIFIER_GENERATION_FAILED', '无法生成唯一事务标识。');
  }
}

export function createInMemoryPlatformPersistence(options: InMemoryPersistenceOptions = {}): InMemoryPlatformPersistence {
  return new InMemoryPlatformPersistence(options);
}

function createEmptyState(): PersistenceState {
  return {
    projects: new Map(),
    models: new Map(),
    tasks: new Map(),
    auditEvents: [],
    auditIds: new Set(),
    idempotency: new Map(),
    writeReplays: new Map(),
    generation: 0,
  };
}

function cloneState(state: PersistenceState): PersistenceState {
  return {
    projects: cloneMap(state.projects),
    models: cloneMap(state.models),
    tasks: cloneMap(state.tasks),
    auditEvents: state.auditEvents.map((event) => cloneSerializable(event)),
    auditIds: new Set(state.auditIds),
    idempotency: cloneMap(state.idempotency),
    writeReplays: cloneMap(state.writeReplays),
    generation: state.generation,
  };
}

function cloneMap<T>(map: ReadonlyMap<string, T>): Map<string, T> {
  return new Map([...map].map(([key, value]) => [key, cloneSerializable(value)]));
}

function finishList<T>(records: T[], query: { newestFirst?: boolean; limit?: number }): T[] {
  if (query.newestFirst) records.reverse();
  return query.limit === undefined ? records : records.slice(0, query.limit);
}

function assertTransactionOptions(options: PersistenceTransactionOptions): void {
  if (!options || typeof options !== 'object') throw persistenceError('事务选项必须是对象。');
  const isolation = options.isolation;
  if (isolation !== undefined && isolation !== 'read-committed' && isolation !== 'repeatable-read' && isolation !== 'serializable') {
    throw persistenceError('事务隔离级别无效。');
  }
  if (options.readOnly !== undefined && typeof options.readOnly !== 'boolean') throw persistenceError('事务 readOnly 必须是布尔值。');
  if (options.idempotencyKey !== undefined) assertIdempotencyKey(options.idempotencyKey);
}

function assertVersionedEntityQuery(query: VersionedEntityQuery): void {
  if (!query || typeof query !== 'object') throw persistenceError('版本查询必须是对象。');
  assertNonBlankText(query.id, 'query.id');
  assertListLimit(query.limit);
}

function assertTaskQuery(query: TaskPersistenceQuery): void {
  if (!query || typeof query !== 'object') throw persistenceError('任务查询必须是对象。');
  if (query.rootTaskId !== undefined) assertNonBlankText(query.rootTaskId, 'query.rootTaskId');
  if (query.projectId !== undefined) assertNonBlankText(query.projectId, 'query.projectId');
  if (query.modelId !== undefined) assertNonBlankText(query.modelId, 'query.modelId');
  if (query.statuses?.some((status) => !isTaskStatus(status))) throw persistenceError('任务查询包含不支持的状态。');
  assertListLimit(query.limit);
}

function assertListLimit(limit: number | undefined): void {
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw persistenceError('查询 limit 必须是大于 0 的安全整数。');
}

function assertCreateRevision(revision: number, context?: PersistenceWriteContext): void {
  if (revision !== 0) throw persistenceError('新持久化记录的 revision 必须为 0。');
  if (context?.expectedRevision !== undefined && context.expectedRevision !== 0) {
    throw persistenceError('新持久化记录的 expectedRevision 必须为 0。');
  }
}

function assertExpectedRevision(currentRevision: number, context?: PersistenceWriteContext): void {
  if (context?.expectedRevision !== undefined && context.expectedRevision !== currentRevision) {
    throw persistenceError(`revision 冲突：期望 ${context.expectedRevision}，当前为 ${currentRevision}。`);
  }
}

function assertStableTaskIdentity(current: TaskPersistenceRecord, next: TaskPersistenceRecord): void {
  const stableCurrent = {
    taskId: current.taskId,
    createdAt: current.createdAt,
    lineage: current.task.lineage,
    project: current.task.project,
    model: current.task.model,
    randomSeed: current.task.randomSeed,
    requestedTrials: current.task.requestedTrials,
  };
  const stableNext = {
    taskId: next.taskId,
    createdAt: next.createdAt,
    lineage: next.task.lineage,
    project: next.task.project,
    model: next.task.model,
    randomSeed: next.task.randomSeed,
    requestedTrials: next.task.requestedTrials,
  };
  if (!jsonEquals(stableCurrent, stableNext)) throw persistenceError(`任务“${current.taskId}”的固定运行合同不可修改。`);
}

function assertVersionedReference(reference: VersionedEntityReference, fieldName: string): void {
  if (!reference || typeof reference !== 'object') throw persistenceError(`${fieldName} 必须包含 id 和 version。`);
  assertNonBlankText(reference.id, `${fieldName}.id`);
  assertNonBlankText(reference.version, `${fieldName}.version`);
}

function assertIdempotencyKey(key: PersistenceIdempotencyKey): void {
  if (!isPersistenceIdempotencyKey(key)) throw persistenceError('幂等键必须包含有效的 scope 和非空 value。');
}

function assertIdempotencyContext(key: PersistenceIdempotencyKey, context?: PersistenceWriteContext): void {
  if (context?.idempotencyKey !== undefined && idempotencyKey(context.idempotencyKey) !== idempotencyKey(key)) {
    throw persistenceError('写入上下文的幂等键与操作幂等键不一致。');
  }
}

function assertNonBlankText(value: string, fieldName: string): void {
  if (typeof value !== 'string' || !value.trim()) throw persistenceError(`${fieldName} 不能为空。`);
}

function versionedKey(reference: VersionedEntityReference): string {
  return `${reference.id}\u0000${reference.version}`;
}

function idempotencyKey(key: PersistenceIdempotencyKey): string {
  return `${key.scope}\u0000${key.value}`;
}

function transactionEquals(left: PersistenceTransaction, right: PersistenceTransaction): boolean {
  return left.id === right.id
    && left.startedAt === right.startedAt
    && left.isolation === right.isolation
    && left.readOnly === right.readOnly;
}

function jsonEquals(left: unknown, right: unknown): boolean {
  return JSON.stringify(sortJson(left)) === JSON.stringify(sortJson(right));
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => [key, sortJson(entry)]));
  }
  return value;
}

function isIsoTimestamp(value: unknown): value is IsoTimestamp {
  return typeof value === 'string' && Boolean(value.trim()) && !Number.isNaN(Date.parse(value));
}

function persistenceError(message: string): PlatformDomainError {
  return new PlatformDomainError('INVALID_TASK_INPUT', message);
}

function createDefaultTransactionIdGenerator(): () => string {
  let sequence = 0;
  return () => {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return `transaction_${uuid}`;
    sequence += 1;
    return `transaction_${Date.now().toString(36)}_${sequence.toString(36)}`;
  };
}
