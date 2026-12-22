import type { AuditEventQuery, TaskAuditEvent } from './audit';
import { cloneSerializable, isJsonValue, type JsonObject } from './serialization';
import { isTaskStatus, type IsoTimestamp, type SimulationTask, type TaskId, type TaskStatus, type VersionedEntityReference } from './task';

/** Version for database-adapter contracts, independent from project/model versions. */
export const PERSISTENCE_CONTRACT_VERSION = 'v1' as const;
export type PersistenceContractVersion = typeof PERSISTENCE_CONTRACT_VERSION;

export type PersistenceEntityType = 'project' | 'model' | 'task' | 'audit';
export type PersistenceBackendKind = 'memory' | 'postgresql' | 'opengauss' | 'unknown';
export type PersistenceHealthStatus = 'healthy' | 'degraded' | 'unavailable';

/**
 * A project/model version is immutable; `revision` is for optimistic
 * concurrency when an adapter needs to maintain its storage envelope.
 */
export type VersionedPersistenceDocument<TData extends JsonObject> = {
  contractVersion: PersistenceContractVersion;
  entity: VersionedEntityReference;
  revision: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  data: TData;
};

export type ProjectPersistenceRecord = VersionedPersistenceDocument<JsonObject> & {
  entityType: 'project';
};

export type ModelPersistenceRecord = VersionedPersistenceDocument<JsonObject> & {
  entityType: 'model';
  project: VersionedEntityReference;
};

/** A task record persists the existing domain task verbatim, not a result. */
export type TaskPersistenceRecord = {
  contractVersion: PersistenceContractVersion;
  entityType: 'task';
  taskId: TaskId;
  revision: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  task: SimulationTask;
};

export type VersionedEntityQuery = {
  id: string;
  newestFirst?: boolean;
  limit?: number;
};

export type TaskPersistenceQuery = {
  rootTaskId?: TaskId;
  projectId?: string;
  modelId?: string;
  statuses?: readonly TaskStatus[];
  newestFirst?: boolean;
  limit?: number;
};

/** Idempotency keys are scoped so different operations may safely reuse a value. */
export type PersistenceIdempotencyKey = {
  scope: PersistenceEntityType;
  value: string;
};

export type IdempotencyRecord = {
  contractVersion: PersistenceContractVersion;
  key: PersistenceIdempotencyKey;
  state: 'reserved' | 'completed';
  createdAt: IsoTimestamp;
  completedAt?: IsoTimestamp;
  result?: JsonObject;
};

/** Opaque transaction metadata passed to one adapter's atomic operations. */
export type PersistenceTransaction = {
  id: string;
  startedAt: IsoTimestamp;
  isolation: 'read-committed' | 'repeatable-read' | 'serializable';
  readOnly?: boolean;
};

export type PersistenceTransactionOptions = {
  isolation?: PersistenceTransaction['isolation'];
  readOnly?: boolean;
  idempotencyKey?: PersistenceIdempotencyKey;
};

export type PersistenceReadContext = {
  transaction?: PersistenceTransaction;
};

export type PersistenceWriteContext = PersistenceReadContext & {
  expectedRevision?: number;
  /** Project publication CAS: null means the project must not exist yet. */
  expectedProjectHead?: VersionedEntityReference | null;
  /** Enforce the global model ID's project binding atomically at publication. */
  expectedModelProjectId?: string;
  idempotencyKey?: PersistenceIdempotencyKey;
};

export type PersistenceWriteDisposition = 'created' | 'updated' | 'replayed';

/** `replayed` denotes that the adapter honored an existing idempotency key. */
export type PersistenceWriteResult<T> = {
  disposition: PersistenceWriteDisposition;
  record: T;
};

/** Database adapters own commit/rollback and must not leak partial work on rejection. */
export interface PersistenceTransactionPort {
  runInTransaction<T>(
    options: PersistenceTransactionOptions,
    operation: (transaction: PersistenceTransaction) => Promise<T>,
  ): Promise<T>;
}

export interface ProjectPersistencePort {
  get(reference: VersionedEntityReference, context?: PersistenceReadContext): Promise<ProjectPersistenceRecord | undefined>;
  listVersions(query: VersionedEntityQuery, context?: PersistenceReadContext): Promise<ProjectPersistenceRecord[]>;
  createVersion(
    record: ProjectPersistenceRecord,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<ProjectPersistenceRecord>>;
}

export interface ModelPersistencePort {
  get(reference: VersionedEntityReference, context?: PersistenceReadContext): Promise<ModelPersistenceRecord | undefined>;
  listVersions(query: VersionedEntityQuery, context?: PersistenceReadContext): Promise<ModelPersistenceRecord[]>;
  createVersion(
    record: ModelPersistenceRecord,
    context?: PersistenceWriteContext,
  ): Promise<PersistenceWriteResult<ModelPersistenceRecord>>;
}

export interface TaskPersistencePort {
  get(taskId: TaskId, context?: PersistenceReadContext): Promise<TaskPersistenceRecord | undefined>;
  query(query?: TaskPersistenceQuery, context?: PersistenceReadContext): Promise<TaskPersistenceRecord[]>;
  insert(record: TaskPersistenceRecord, context?: PersistenceWriteContext): Promise<PersistenceWriteResult<TaskPersistenceRecord>>;
  replace(record: TaskPersistenceRecord, context?: PersistenceWriteContext): Promise<PersistenceWriteResult<TaskPersistenceRecord>>;
}

/** Append-only audit port: no update/delete operation is part of this contract. */
export interface AuditAppendPersistencePort {
  append(event: TaskAuditEvent, context?: PersistenceWriteContext): Promise<PersistenceWriteResult<TaskAuditEvent>>;
  query(query?: AuditEventQuery, context?: PersistenceReadContext): Promise<TaskAuditEvent[]>;
}

export interface IdempotencyPersistencePort {
  get(key: PersistenceIdempotencyKey, context?: PersistenceReadContext): Promise<IdempotencyRecord | undefined>;
  reserve(key: PersistenceIdempotencyKey, context?: PersistenceWriteContext): Promise<IdempotencyRecord>;
  complete(
    key: PersistenceIdempotencyKey,
    result: JsonObject,
    context?: PersistenceWriteContext,
  ): Promise<IdempotencyRecord>;
}

export type PersistenceHealth = {
  contractVersion: PersistenceContractVersion;
  backend: PersistenceBackendKind;
  status: PersistenceHealthStatus;
  checkedAt: IsoTimestamp;
  latencyMs?: number;
  details?: JsonObject;
};

export interface PersistenceHealthPort {
  getHealth(): Promise<PersistenceHealth>;
}

/** A future PostgreSQL/openGauss adapter can expose all ports under one value. */
export type PlatformPersistencePorts = {
  transactions: PersistenceTransactionPort;
  projects: ProjectPersistencePort;
  models: ModelPersistencePort;
  tasks: TaskPersistencePort;
  audit: AuditAppendPersistencePort;
  idempotency: IdempotencyPersistencePort;
  health: PersistenceHealthPort;
};

/** Pure process-local health helper for an in-memory adapter or unit test. */
export function createInMemoryPersistenceHealth(
  checkedAt: IsoTimestamp,
  details: JsonObject = {},
): PersistenceHealth {
  return {
    contractVersion: PERSISTENCE_CONTRACT_VERSION,
    backend: 'memory',
    status: 'healthy',
    checkedAt,
    details: cloneSerializable(details),
  };
}

export function isPersistenceIdempotencyKey(value: unknown): value is PersistenceIdempotencyKey {
  if (!isRecord(value)) return false;
  return isPersistenceEntityType(value.scope) && isNonBlankText(value.value);
}

export function isPersistenceHealth(value: unknown): value is PersistenceHealth {
  if (!isRecord(value)) return false;
  if (value.contractVersion !== PERSISTENCE_CONTRACT_VERSION) return false;
  if (!isPersistenceBackendKind(value.backend) || !isPersistenceHealthStatus(value.status)) return false;
  if (!isIsoTimestamp(value.checkedAt)) return false;
  if (value.latencyMs !== undefined && (typeof value.latencyMs !== 'number' || !Number.isFinite(value.latencyMs) || value.latencyMs < 0)) return false;
  return value.details === undefined || isJsonObject(value.details);
}

export function isProjectPersistenceRecord(value: unknown): value is ProjectPersistenceRecord {
  return isVersionedPersistenceDocument(value) && value.entityType === 'project';
}

export function isModelPersistenceRecord(value: unknown): value is ModelPersistenceRecord {
  return isVersionedPersistenceDocument(value)
    && value.entityType === 'model'
    && isVersionedEntityReference(value.project);
}

export function isTaskPersistenceRecord(value: unknown): value is TaskPersistenceRecord {
  if (!isRecord(value)) return false;
  if (value.contractVersion !== PERSISTENCE_CONTRACT_VERSION || value.entityType !== 'task') return false;
  if (!isNonBlankText(value.taskId) || !isNonNegativeSafeInteger(value.revision)) return false;
  if (!isIsoTimestamp(value.createdAt) || !isIsoTimestamp(value.updatedAt)) return false;
  return isSimulationTask(value.task) && value.task.id === value.taskId;
}

function isVersionedPersistenceDocument(value: unknown): value is VersionedPersistenceDocument<JsonObject> & { entityType?: unknown; project?: unknown } {
  if (!isRecord(value)) return false;
  if (value.contractVersion !== PERSISTENCE_CONTRACT_VERSION) return false;
  if (!isVersionedEntityReference(value.entity) || !isNonNegativeSafeInteger(value.revision)) return false;
  if (!isIsoTimestamp(value.createdAt) || !isIsoTimestamp(value.updatedAt)) return false;
  return isJsonObject(value.data);
}

function isVersionedEntityReference(value: unknown): value is VersionedEntityReference {
  return isRecord(value) && isNonBlankText(value.id) && isNonBlankText(value.version);
}

function isSimulationTask(value: unknown): value is SimulationTask {
  if (!isRecord(value)) return false;
  if (!isNonBlankText(value.id) || !isTaskLineage(value.lineage)) return false;
  if (!isVersionedEntityReference(value.project) || !isVersionedEntityReference(value.model) || !isTaskStatus(value.status)) return false;
  if (!Number.isSafeInteger(value.randomSeed) || !isNonNegativeSafeInteger(value.completedTrials) || !isNonNegativeSafeInteger(value.errorCount)) return false;
  if (!isPositiveSafeInteger(value.requestedTrials) || value.completedTrials > value.requestedTrials || value.errorCount > value.completedTrials) return false;
  if (!isTaskTimestamps(value.timestamps)) return false;
  if (value.cancellation !== undefined && !isTaskCancellation(value.cancellation)) return false;
  if (value.error !== undefined && !isTaskErrorDiagnostic(value.error)) return false;
  return value.metadata === undefined || isJsonObject(value.metadata);
}

function isTaskLineage(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return isNonBlankText(value.rootTaskId)
    && (value.parentTaskId === undefined || isNonBlankText(value.parentTaskId))
    && isPositiveSafeInteger(value.attempt);
}

function isTaskTimestamps(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isIsoTimestamp(value.createdAt) || !isIsoTimestamp(value.queuedAt) || !isIsoTimestamp(value.updatedAt)) return false;
  return ['startedAt', 'pausedAt', 'cancelledAt', 'finishedAt'].every(
    (field) => value[field] === undefined || isIsoTimestamp(value[field]),
  );
}

function isTaskCancellation(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isNonBlankText(value.code) || !isNonBlankText(value.reason) || !isIsoTimestamp(value.requestedAt)) return false;
  if (value.requestedBy !== undefined && !isNonBlankText(value.requestedBy)) return false;
  return value.details === undefined || isJsonObject(value.details);
}

function isTaskErrorDiagnostic(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isNonBlankText(value.code) || !isNonBlankText(value.message) || !isIsoTimestamp(value.occurredAt)) return false;
  if (value.retryable !== undefined && typeof value.retryable !== 'boolean') return false;
  return value.details === undefined || isJsonObject(value.details);
}

function isPersistenceEntityType(value: unknown): value is PersistenceEntityType {
  return value === 'project' || value === 'model' || value === 'task' || value === 'audit';
}

function isPersistenceBackendKind(value: unknown): value is PersistenceBackendKind {
  return value === 'memory' || value === 'postgresql' || value === 'opengauss' || value === 'unknown';
}

function isPersistenceHealthStatus(value: unknown): value is PersistenceHealthStatus {
  return value === 'healthy' || value === 'degraded' || value === 'unavailable';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isJsonObject(value: unknown): value is JsonObject {
  return isJsonValue(value) && value !== null && !Array.isArray(value);
}

function isIsoTimestamp(value: unknown): value is IsoTimestamp {
  return typeof value === 'string' && Boolean(value.trim()) && !Number.isNaN(Date.parse(value));
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return isNonNegativeSafeInteger(value) && value > 0;
}
