import { PlatformDomainError } from './errors';
import { MAX_SIMULATION_TRIALS } from '../engine/resourceBudget';
import { assertJsonObject, type JsonObject } from './serialization';

export const TASK_STATUSES = ['queued', 'running', 'paused', 'cancelled', 'succeeded', 'failed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TERMINAL_TASK_STATUSES = ['cancelled', 'succeeded', 'failed'] as const;
export type TerminalTaskStatus = (typeof TERMINAL_TASK_STATUSES)[number];

/** The only lifecycle transitions supported by the domain contract. */
export const ALLOWED_TASK_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  queued: ['running', 'cancelled', 'failed'],
  running: ['paused', 'cancelled', 'succeeded', 'failed'],
  paused: ['running', 'cancelled', 'failed'],
  cancelled: [],
  succeeded: [],
  failed: [],
};

export type TaskId = string;
export type IsoTimestamp = string;

/** A stable project or model identity pinned to the version used for a run. */
export type VersionedEntityReference = {
  id: string;
  version: string;
};

/** Links retries without mutating or discarding the prior run attempt. */
export type TaskLineage = {
  rootTaskId: TaskId;
  parentTaskId?: TaskId;
  attempt: number;
};

export type TaskTimestamps = {
  createdAt: IsoTimestamp;
  queuedAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  startedAt?: IsoTimestamp;
  pausedAt?: IsoTimestamp;
  cancelledAt?: IsoTimestamp;
  finishedAt?: IsoTimestamp;
};

/** A cancellation reason may contain Chinese text and structured details. */
export type TaskCancellation = {
  code: string;
  reason: string;
  requestedAt: IsoTimestamp;
  requestedBy?: string;
  details?: JsonObject;
};

/** A failure diagnostic may contain Chinese text and JSON-safe detail data. */
export type TaskErrorDiagnostic = {
  code: string;
  message: string;
  occurredAt: IsoTimestamp;
  retryable?: boolean;
  details?: JsonObject;
};

/**
 * The persisted task record. It deliberately contains progress and lifecycle
 * metadata only; it does not contain a simulated result.
 */
export type SimulationTask = {
  id: TaskId;
  lineage: TaskLineage;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  status: TaskStatus;
  randomSeed: number;
  requestedTrials: number;
  completedTrials: number;
  errorCount: number;
  timestamps: TaskTimestamps;
  cancellation?: TaskCancellation;
  error?: TaskErrorDiagnostic;
  metadata?: JsonObject;
};

/** Input used to enqueue a first task attempt. */
export type TaskCreateInput = {
  id?: TaskId;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  randomSeed: number;
  requestedTrials: number;
  metadata?: JsonObject;
};

export type TaskCancellationInput = {
  code?: string;
  reason: string;
  requestedBy?: string;
  details?: JsonObject;
};

export type TaskErrorDiagnosticInput = {
  code: string;
  message: string;
  retryable?: boolean;
  details?: JsonObject;
};

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}

export function isTerminalTaskStatus(status: TaskStatus): status is TerminalTaskStatus {
  return (TERMINAL_TASK_STATUSES as readonly TaskStatus[]).includes(status);
}

export function canTransitionTaskStatus(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TASK_TRANSITIONS[from].includes(to);
}

export function assertValidTaskCreateInput(input: TaskCreateInput): void {
  if (!input || typeof input !== 'object') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '任务创建请求必须是对象。');
  }
  assertOptionalTaskId(input.id);
  assertVersionedEntityReference(input.project, 'project');
  assertVersionedEntityReference(input.model, 'model');
  assertSafeInteger(input.randomSeed, 'randomSeed', 'INVALID_TASK_INPUT');
  assertPositiveSafeInteger(input.requestedTrials, 'requestedTrials', 'INVALID_TASK_INPUT');
  if (input.requestedTrials > MAX_SIMULATION_TRIALS) throw new PlatformDomainError('INVALID_TASK_INPUT', '任务工作量不能超过 1,000,000。');
  if (input.metadata !== undefined) assertJsonObject(input.metadata, 'metadata');
}

export function assertValidTaskCancellationInput(input: TaskCancellationInput): void {
  if (!input || typeof input !== 'object') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '取消请求必须是对象。');
  }
  assertNonBlankText(input.reason, 'cancellation.reason', 'INVALID_TASK_INPUT');
  if (input.code !== undefined) assertNonBlankText(input.code, 'cancellation.code', 'INVALID_TASK_INPUT');
  if (input.requestedBy !== undefined) assertNonBlankText(input.requestedBy, 'cancellation.requestedBy', 'INVALID_TASK_INPUT');
  if (input.details !== undefined) assertJsonObject(input.details, 'cancellation.details');
}

export function assertValidTaskErrorDiagnosticInput(input: TaskErrorDiagnosticInput): void {
  if (!input || typeof input !== 'object') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '错误诊断必须是对象。');
  }
  assertNonBlankText(input.code, 'error.code', 'INVALID_TASK_INPUT');
  assertNonBlankText(input.message, 'error.message', 'INVALID_TASK_INPUT');
  if (input.retryable !== undefined && typeof input.retryable !== 'boolean') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'error.retryable 必须是布尔值。');
  }
  if (input.details !== undefined) assertJsonObject(input.details, 'error.details');
}

export function assertTaskProgress(completedTrials: number, errorCount: number, task: SimulationTask): void {
  assertSafeInteger(completedTrials, 'completedTrials', 'INVALID_TASK_PROGRESS');
  assertSafeInteger(errorCount, 'errorCount', 'INVALID_TASK_PROGRESS');
  if (completedTrials < task.completedTrials) {
    throw new PlatformDomainError('INVALID_TASK_PROGRESS', 'completedTrials 不能小于已记录的完成试验数。');
  }
  if (errorCount < task.errorCount) {
    throw new PlatformDomainError('INVALID_TASK_PROGRESS', 'errorCount 不能小于已记录的错误数。');
  }
  if (completedTrials > task.requestedTrials) {
    throw new PlatformDomainError('INVALID_TASK_PROGRESS', 'completedTrials 不能超过 requestedTrials。');
  }
  if (errorCount > completedTrials) {
    throw new PlatformDomainError('INVALID_TASK_PROGRESS', 'errorCount 不能超过 completedTrials。');
  }
}

export function assertIsoTimestamp(value: string, fieldName: string): void {
  if (typeof value !== 'string' || !value.trim() || Number.isNaN(Date.parse(value))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${fieldName} 必须是有效的 ISO 时间戳。`);
  }
}

export function assertNonBlankText(value: string, fieldName: string, code: 'INVALID_TASK_INPUT' | 'INVALID_TASK_PROGRESS' = 'INVALID_TASK_INPUT'): void {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PlatformDomainError(code, `${fieldName} 不能为空。`);
  }
}

function assertOptionalTaskId(value: TaskId | undefined): void {
  if (value !== undefined) assertNonBlankText(value, 'id');
}

function assertVersionedEntityReference(value: VersionedEntityReference, fieldName: string): void {
  if (!value || typeof value !== 'object') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${fieldName} 必须包含 id 和 version。`);
  }
  assertNonBlankText(value.id, `${fieldName}.id`);
  assertNonBlankText(value.version, `${fieldName}.version`);
}

function assertSafeInteger(value: number, fieldName: string, code: 'INVALID_TASK_INPUT' | 'INVALID_TASK_PROGRESS'): void {
  if (!Number.isSafeInteger(value)) {
    throw new PlatformDomainError(code, `${fieldName} 必须是安全整数。`);
  }
}

function assertPositiveSafeInteger(value: number, fieldName: string, code: 'INVALID_TASK_INPUT' | 'INVALID_TASK_PROGRESS'): void {
  assertSafeInteger(value, fieldName, code);
  if (value < 1) {
    throw new PlatformDomainError(code, `${fieldName} 必须大于 0。`);
  }
}
