import type { TaskAuditAction, TaskAuditEvent } from './audit';
import { assertResultRecord, type SimulationResultRecord } from './results';
import { PlatformDomainError, type PlatformDomainErrorCode } from './errors';
import type { RetryTaskCommand, TaskQuery } from './inMemoryTaskRepository';
import { cloneSerializable, isJsonValue, type JsonObject } from './serialization';
import {
  assertValidTaskCancellationInput,
  assertValidTaskCreateInput,
  type IsoTimestamp,
  type SimulationTask,
  type TaskCancellationInput,
  type TaskCreateInput,
  type TaskStatus,
  type VersionedEntityReference,
} from './task';

/** Version marker carried by every transport DTO in this module. */
export const PLATFORM_HTTP_API_VERSION = 'v1' as const;
export type PlatformHttpApiVersion = typeof PLATFORM_HTTP_API_VERSION;

export type VersionedApiRequest = {
  apiVersion: PlatformHttpApiVersion;
};

/** HTTP body for creating a task. Authentication is intentionally out-of-band. */
export type TaskCreateRequestDto = VersionedApiRequest & TaskCreateInput;

/** HTTP body for cancelling the task identified by the request path. */
export type TaskCancelRequestDto = VersionedApiRequest & Omit<TaskCancellationInput, 'requestedBy'>;

/** HTTP body for retrying the task identified by the request path. */
export type TaskRetryRequestDto = VersionedApiRequest & Omit<RetryTaskCommand, 'actor'>;

/** Response returned by a task-detail query. Audit data is optional by endpoint policy. */
export type TaskQueryResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  task: SimulationTask;
  auditTrail?: TaskAuditEvent[];
};

export type TaskListQueryDto = TaskQuery;

export type TaskListResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  tasks: SimulationTask[];
};

export type TaskResultResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  result: SimulationResultRecord;
};

export type TaskProgressSnapshotDto = Pick<
  SimulationTask,
  'id' | 'lineage' | 'requestedTrials' | 'completedTrials' | 'errorCount'
> & {
  status: TaskStatus;
};

/** SSE/WebSocket-neutral progress DTO derived from an appended progress audit event. */
export type TaskProgressEventDto = {
  apiVersion: PlatformHttpApiVersion;
  eventType: 'task.progress';
  eventId: string;
  occurredAt: IsoTimestamp;
  task: TaskProgressSnapshotDto;
};

export type TaskSnapshotEventDto = {
  apiVersion: PlatformHttpApiVersion;
  eventType: 'task.snapshot';
  eventId: string;
  occurredAt: IsoTimestamp;
  cause: TaskAuditAction;
  task: TaskProgressSnapshotDto;
};

export type TaskStreamEventDto = TaskProgressEventDto | TaskSnapshotEventDto;

export type ApiFieldErrorCode = '字段必填' | '字段类型错误' | '字段格式错误' | '字段范围错误' | '版本不支持';

/** Field-level errors are Chinese-ready and safe to display directly in a UI. */
export type ApiFieldError = {
  field: string;
  code: ApiFieldErrorCode;
  message: string;
};

export type PlatformApiErrorCode =
  | PlatformDomainErrorCode
  | 'UNSUPPORTED_API_VERSION'
  | 'REQUEST_VALIDATION_FAILED'
  | 'INVALID_PROGRESS_EVENT'
  | 'INTERNAL_CONTRACT_ERROR';

export type ChineseApiErrorCode =
  | '任务输入无效'
  | '任务进度无效'
  | '任务状态迁移无效'
  | '任务不存在'
  | '任务已存在'
  | '任务不允许重试'
  | '审计事件无效'
  | '审计事件重复'
  | '审计查询无效'
  | '标识生成失败'
  | '权限不足'
  | '队列输入无效'
  | '队列任务不存在'
  | '队列租约不匹配'
  | '队列租约已过期'
  | '队列任务状态无效'
  | 'API版本不支持'
  | '请求字段校验失败'
  | '任务进度事件无效'
  | '平台合同错误';

export type ApiErrorEnvelope = {
  apiVersion: PlatformHttpApiVersion;
  error: {
    code: PlatformApiErrorCode;
    chineseCode: ChineseApiErrorCode;
    message: string;
    fieldErrors?: ApiFieldError[];
  };
};

export type ApiValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ApiErrorEnvelope };

const API_ERROR_DETAILS: Readonly<Record<PlatformApiErrorCode, { chineseCode: ChineseApiErrorCode; message: string }>> = {
  INVALID_TASK_INPUT: { chineseCode: '任务输入无效', message: '任务输入无效。' },
  INVALID_TASK_PROGRESS: { chineseCode: '任务进度无效', message: '任务进度无效。' },
  INVALID_TASK_TRANSITION: { chineseCode: '任务状态迁移无效', message: '任务状态迁移无效。' },
  TASK_NOT_FOUND: { chineseCode: '任务不存在', message: '未找到指定任务。' },
  TASK_ALREADY_EXISTS: { chineseCode: '任务已存在', message: '任务标识已存在。' },
  RETRY_NOT_ALLOWED: { chineseCode: '任务不允许重试', message: '当前任务状态不允许重试。' },
  INVALID_AUDIT_EVENT: { chineseCode: '审计事件无效', message: '审计事件无效。' },
  DUPLICATE_AUDIT_EVENT: { chineseCode: '审计事件重复', message: '审计事件标识重复。' },
  INVALID_AUDIT_QUERY: { chineseCode: '审计查询无效', message: '审计查询参数无效。' },
  IDENTIFIER_GENERATION_FAILED: { chineseCode: '标识生成失败', message: '无法生成唯一标识。' },
  PERMISSION_DENIED: { chineseCode: '权限不足', message: '当前身份没有执行该操作的权限。' },
  INVALID_QUEUE_INPUT: { chineseCode: '队列输入无效', message: '队列输入无效。' },
  QUEUE_JOB_NOT_FOUND: { chineseCode: '队列任务不存在', message: '未找到指定队列任务。' },
  QUEUE_LEASE_MISMATCH: { chineseCode: '队列租约不匹配', message: '队列租约与当前任务不匹配。' },
  QUEUE_LEASE_EXPIRED: { chineseCode: '队列租约已过期', message: '队列租约已过期。' },
  INVALID_QUEUE_JOB_STATE: { chineseCode: '队列任务状态无效', message: '队列任务状态不允许该操作。' },
  UNSUPPORTED_API_VERSION: { chineseCode: 'API版本不支持', message: '不支持该 API 版本。' },
  REQUEST_VALIDATION_FAILED: { chineseCode: '请求字段校验失败', message: '请求字段校验失败。' },
  INVALID_PROGRESS_EVENT: { chineseCode: '任务进度事件无效', message: '任务进度事件与任务记录不匹配。' },
  INTERNAL_CONTRACT_ERROR: { chineseCode: '平台合同错误', message: '平台合同处理失败。' },
};

export function createApiErrorEnvelope(
  code: PlatformApiErrorCode,
  options: { message?: string; fieldErrors?: readonly ApiFieldError[] } = {},
): ApiErrorEnvelope {
  const detail = API_ERROR_DETAILS[code];
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    error: {
      code,
      chineseCode: detail.chineseCode,
      message: options.message ?? detail.message,
      ...(options.fieldErrors?.length ? { fieldErrors: cloneSerializable([...options.fieldErrors]) } : {}),
    },
  };
}

/** Converts a domain error into the common API envelope without leaking unknown errors. */
export function toApiErrorEnvelope(error: unknown): ApiErrorEnvelope {
  if (error instanceof PlatformDomainError) {
    return createApiErrorEnvelope(error.code, { message: error.message });
  }
  return createApiErrorEnvelope('INTERNAL_CONTRACT_ERROR');
}

/** Validates and normalizes an untrusted task-create request body. */
export function validateTaskCreateRequest(value: unknown): ApiValidationResult<TaskCreateRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;

  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  const id = readOptionalText(record.value.id, 'id', errors);
  const project = readVersionedEntityReference(record.value.project, 'project', errors);
  const model = readVersionedEntityReference(record.value.model, 'model', errors);
  const randomSeed = readSafeInteger(record.value.randomSeed, 'randomSeed', errors);
  const requestedTrials = readPositiveSafeInteger(record.value.requestedTrials, 'requestedTrials', errors);
  const metadata = readOptionalJsonObject(record.value.metadata, 'metadata', errors);

  if (errors.length || project === undefined || model === undefined || randomSeed === undefined || requestedTrials === undefined) {
    return validationFailure(errors);
  }

  const request: TaskCreateRequestDto = {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    ...(id === undefined ? {} : { id }),
    project,
    model,
    randomSeed,
    requestedTrials,
    ...(metadata === undefined ? {} : { metadata }),
  };
  try {
    assertValidTaskCreateInput(request);
    return { ok: true, value: request };
  } catch (error) {
    return { ok: false, error: toApiErrorEnvelope(error) };
  }
}

/** Validates and normalizes an untrusted task-cancel request body. */
export function validateTaskCancelRequest(value: unknown): ApiValidationResult<TaskCancelRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;

  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  const code = readOptionalText(record.value.code, 'code', errors);
  const reason = readRequiredText(record.value.reason, 'reason', errors);
  const details = readOptionalJsonObject(record.value.details, 'details', errors);
  if (errors.length || reason === undefined) return validationFailure(errors);

  const request: TaskCancelRequestDto = {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    ...(code === undefined ? {} : { code }),
    reason,
    ...(details === undefined ? {} : { details }),
  };
  try {
    assertValidTaskCancellationInput(request);
    return { ok: true, value: request };
  } catch (error) {
    return { ok: false, error: toApiErrorEnvelope(error) };
  }
}

/** Validates and normalizes an untrusted task-retry request body. */
export function validateTaskRetryRequest(value: unknown): ApiValidationResult<TaskRetryRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;

  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  const id = readOptionalText(record.value.id, 'id', errors);
  const randomSeed = readOptionalSafeInteger(record.value.randomSeed, 'randomSeed', errors);
  const requestedTrials = readOptionalPositiveSafeInteger(record.value.requestedTrials, 'requestedTrials', errors);
  const metadata = readOptionalJsonObject(record.value.metadata, 'metadata', errors);
  if (errors.length) return validationFailure(errors);

  return {
    ok: true,
    value: {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      ...(id === undefined ? {} : { id }),
      ...(randomSeed === undefined ? {} : { randomSeed }),
      ...(requestedTrials === undefined ? {} : { requestedTrials }),
      ...(metadata === undefined ? {} : { metadata }),
    },
  };
}

/** Validates task-list URL query values collected by an HTTP adapter. */
export function validateTaskListQuery(value: unknown): ApiValidationResult<TaskListQueryDto> {
  if (value === undefined) return { ok: true, value: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return validationFailure([fieldError('$query', '字段类型错误', '任务列表查询参数必须是对象。')]);
  }
  const record = value as Record<string, unknown>;
  const errors: ApiFieldError[] = [];
  const allowedFields = new Set(['rootTaskId', 'projectId', 'modelId', 'status', 'newestFirst', 'limit']);
  for (const key of Object.keys(record)) {
    if (!allowedFields.has(key)) errors.push(fieldError(key, '字段格式错误', `不支持查询参数“${key}”。`));
  }

  const rootTaskId = readOptionalQueryText(record.rootTaskId, 'rootTaskId', errors);
  const projectId = readOptionalQueryText(record.projectId, 'projectId', errors);
  const modelId = readOptionalQueryText(record.modelId, 'modelId', errors);
  const statuses = readTaskStatuses(record.status, errors);
  const newestFirst = readOptionalQueryBoolean(record.newestFirst, 'newestFirst', errors);
  const limit = readOptionalQueryPositiveInteger(record.limit, 'limit', errors);
  if (errors.length) return validationFailure(errors);

  return {
    ok: true,
    value: {
      ...(rootTaskId === undefined ? {} : { rootTaskId }),
      ...(projectId === undefined ? {} : { projectId }),
      ...(modelId === undefined ? {} : { modelId }),
      ...(statuses === undefined ? {} : { statuses }),
      ...(newestFirst === undefined ? {} : { newestFirst }),
      ...(limit === undefined ? {} : { limit }),
    },
  };
}

/** Removes transport versioning before calling the task repository. */
export function toTaskCreateInput(request: TaskCreateRequestDto): TaskCreateInput {
  return {
    ...(request.id === undefined ? {} : { id: request.id }),
    project: cloneSerializable(request.project),
    model: cloneSerializable(request.model),
    randomSeed: request.randomSeed,
    requestedTrials: request.requestedTrials,
    ...(request.metadata === undefined ? {} : { metadata: cloneSerializable(request.metadata) }),
  };
}

/** Removes transport versioning before calling the task repository. */
export function toTaskCancellationInput(request: TaskCancelRequestDto): Omit<TaskCancellationInput, 'requestedBy'> {
  return {
    ...(request.code === undefined ? {} : { code: request.code }),
    reason: request.reason,
    ...(request.details === undefined ? {} : { details: cloneSerializable(request.details) }),
  };
}

/** Removes transport versioning before calling the task repository. */
export function toTaskRetryCommand(request: TaskRetryRequestDto): Omit<RetryTaskCommand, 'actor'> {
  return {
    ...(request.id === undefined ? {} : { id: request.id }),
    ...(request.randomSeed === undefined ? {} : { randomSeed: request.randomSeed }),
    ...(request.requestedTrials === undefined ? {} : { requestedTrials: request.requestedTrials }),
    ...(request.metadata === undefined ? {} : { metadata: cloneSerializable(request.metadata) }),
  };
}

/** Produces an ownership-safe DTO for a task detail endpoint. */
export function createTaskQueryResponse(task: SimulationTask, auditTrail?: readonly TaskAuditEvent[]): TaskQueryResponseDto {
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    task: cloneSerializable(task),
    ...(auditTrail === undefined ? {} : { auditTrail: auditTrail.map((event) => cloneSerializable(event)) }),
  };
}

export function createTaskListResponse(tasks: readonly SimulationTask[]): TaskListResponseDto {
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    tasks: tasks.map((task) => cloneSerializable(task)),
  };
}

/** Produces a validated, ownership-safe result response without repairing legacy data. */
export function createTaskResultResponse(record: SimulationResultRecord): TaskResultResponseDto {
  assertResultRecord(record);
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    result: cloneSerializable(record),
  };
}

/**
 * Projects an existing progress audit event to a transport-neutral event. It
 * does not calculate or infer any simulation result.
 */
export function createTaskProgressEvent(
  task: SimulationTask,
  auditEvent: Pick<TaskAuditEvent, 'id' | 'occurredAt' | 'action' | 'taskId' | 'rootTaskId' | 'attempt' | 'status' | 'data'>,
): ApiValidationResult<TaskProgressEventDto> {
  const errors: ApiFieldError[] = [];
  if (auditEvent.action !== 'task.progress-recorded') {
    errors.push(fieldError('auditEvent.action', '字段格式错误', '审计事件必须是 task.progress-recorded。'));
  }
  if (auditEvent.taskId !== task.id) {
    errors.push(fieldError('auditEvent.taskId', '字段格式错误', '审计事件 taskId 必须与任务 id 一致。'));
  }
  if (auditEvent.rootTaskId !== task.lineage.rootTaskId) {
    errors.push(fieldError('auditEvent.rootTaskId', '字段格式错误', '审计事件 rootTaskId 必须与任务谱系一致。'));
  }
  if (auditEvent.attempt !== task.lineage.attempt) {
    errors.push(fieldError('auditEvent.attempt', '字段格式错误', '审计事件 attempt 必须与任务尝试次数一致。'));
  }
  if (!isNonBlankText(auditEvent.id)) {
    errors.push(fieldError('auditEvent.id', '字段必填', '审计事件 id 不能为空。'));
  }
  if (!isIsoTimestamp(auditEvent.occurredAt)) {
    errors.push(fieldError('auditEvent.occurredAt', '字段格式错误', '审计事件 occurredAt 必须是有效 ISO 时间戳。'));
  }
  const auditProgress = readAuditProgress(auditEvent.data, task, errors);
  if (errors.length) {
    return {
      ok: false,
      error: createApiErrorEnvelope('INVALID_PROGRESS_EVENT', { fieldErrors: errors }),
    };
  }

  return {
    ok: true,
    value: {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      eventType: 'task.progress',
      eventId: auditEvent.id,
      occurredAt: auditEvent.occurredAt,
      task: {
        id: task.id,
        lineage: cloneSerializable(task.lineage),
        status: auditEvent.status ?? task.status,
        requestedTrials: task.requestedTrials,
        completedTrials: auditProgress.completedTrials,
        errorCount: auditProgress.errorCount,
      },
    },
  };
}

/** Produces a convergent SSE event from the newest persisted task and audit record. */
export function createTaskStreamEvent(
  task: SimulationTask,
  auditEvent: Pick<TaskAuditEvent, 'id' | 'occurredAt' | 'action' | 'taskId' | 'rootTaskId' | 'attempt' | 'status' | 'data'>,
): ApiValidationResult<TaskStreamEventDto> {
  if (auditEvent.action === 'task.progress-recorded') return createTaskProgressEvent(task, auditEvent);
  const errors = validateAuditIdentity(task, auditEvent);
  if (errors.length) {
    return { ok: false, error: createApiErrorEnvelope('INVALID_PROGRESS_EVENT', { fieldErrors: errors }) };
  }
  return {
    ok: true,
    value: {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      eventType: 'task.snapshot',
      eventId: auditEvent.id,
      occurredAt: auditEvent.occurredAt,
      cause: auditEvent.action,
      task: toProgressSnapshot(task),
    },
  };
}

function requireRequestRecord(value: unknown): { value: Record<string, unknown> } | { error: ApiValidationResult<never> } {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return { value: value as Record<string, unknown> };
  }
  return {
    error: validationFailure([fieldError('$', '字段类型错误', '请求体必须是 JSON 对象。')]),
  };
}

function validateApiVersion(value: unknown, errors: ApiFieldError[]): void {
  if (value !== PLATFORM_HTTP_API_VERSION) {
    errors.push(fieldError('apiVersion', '版本不支持', `仅支持 API 版本 ${PLATFORM_HTTP_API_VERSION}。`));
  }
}

function readVersionedEntityReference(value: unknown, field: string, errors: ApiFieldError[]): VersionedEntityReference | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须包含 id 和 version。`));
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const id = readRequiredText(record.id, `${field}.id`, errors);
  const version = readRequiredText(record.version, `${field}.version`, errors);
  return id === undefined || version === undefined ? undefined : { id, version };
}

function readRequiredText(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (value === undefined || value === null || value === '') {
    errors.push(fieldError(field, '字段必填', `${field} 不能为空。`));
    return undefined;
  }
  if (!isNonBlankText(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是非空字符串。`));
    return undefined;
  }
  return value;
}

function readOptionalText(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (value === undefined) return undefined;
  if (!isNonBlankText(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是非空字符串。`));
    return undefined;
  }
  return value;
}

function readOptionalQueryText(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (value === undefined) return undefined;
  const normalized = normalizeSingleQueryValue(value, field, errors);
  if (normalized === undefined) return undefined;
  if (!normalized.trim()) {
    errors.push(fieldError(field, '字段必填', `${field} 不能为空。`));
    return undefined;
  }
  return normalized;
}

function readTaskStatuses(value: unknown, errors: ApiFieldError[]): TaskStatus[] | undefined {
  if (value === undefined) return undefined;
  const values = Array.isArray(value) ? value : [value];
  const statuses = values.flatMap((entry) => typeof entry === 'string' ? entry.split(',') : []).map((entry) => entry.trim());
  if (values.some((entry) => typeof entry !== 'string') || statuses.some((entry) => !entry)) {
    errors.push(fieldError('status', '字段类型错误', 'status 必须是非空任务状态字符串。'));
    return undefined;
  }
  const invalid = statuses.filter((status) => !isTaskStatusValue(status));
  if (invalid.length) {
    errors.push(fieldError('status', '字段格式错误', `不支持任务状态：${invalid.join('、')}。`));
    return undefined;
  }
  return [...new Set(statuses)] as TaskStatus[];
}

function readOptionalQueryBoolean(value: unknown, field: string, errors: ApiFieldError[]): boolean | undefined {
  if (value === undefined) return undefined;
  const normalized = normalizeSingleQueryValue(value, field, errors);
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  if (normalized !== undefined) errors.push(fieldError(field, '字段格式错误', `${field} 只能是 true 或 false。`));
  return undefined;
}

function readOptionalQueryPositiveInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  if (value === undefined) return undefined;
  const normalized = normalizeSingleQueryValue(value, field, errors);
  if (normalized === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(normalized)) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须是大于 0 的安全整数。`));
    return undefined;
  }
  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed)) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须是大于 0 的安全整数。`));
    return undefined;
  }
  return parsed;
}

function normalizeSingleQueryValue(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') return value[0];
  errors.push(fieldError(field, '字段类型错误', `${field} 只能提供一个字符串值。`));
  return undefined;
}

function isTaskStatusValue(value: string): value is TaskStatus {
  return value === 'queued' || value === 'running' || value === 'paused'
    || value === 'cancelled' || value === 'succeeded' || value === 'failed';
}

function readSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  if (value === undefined || value === null) {
    errors.push(fieldError(field, '字段必填', `${field} 不能为空。`));
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是安全整数。`));
    return undefined;
  }
  return value;
}

function readPositiveSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  const number = readSafeInteger(value, field, errors);
  if (number !== undefined && number < 1) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须大于 0。`));
    return undefined;
  }
  return number;
}

function readOptionalSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是安全整数。`));
    return undefined;
  }
  return value;
}

function readOptionalPositiveSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  const number = readOptionalSafeInteger(value, field, errors);
  if (number !== undefined && number < 1) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须大于 0。`));
    return undefined;
  }
  return number;
}

function readOptionalJsonObject(value: unknown, field: string, errors: ApiFieldError[]): JsonObject | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是可 JSON 序列化的对象。`));
    return undefined;
  }
  return cloneSerializable(value);
}

function validationFailure<T>(fieldErrors: ApiFieldError[]): ApiValidationResult<T> {
  return {
    ok: false,
    error: createApiErrorEnvelope('REQUEST_VALIDATION_FAILED', { fieldErrors }),
  };
}

function fieldError(field: string, code: ApiFieldErrorCode, message: string): ApiFieldError {
  return { field, code, message };
}

function isJsonObject(value: unknown): value is JsonObject {
  return isJsonValue(value) && value !== null && !Array.isArray(value);
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function isIsoTimestamp(value: unknown): value is IsoTimestamp {
  return typeof value === 'string' && Boolean(value.trim()) && !Number.isNaN(Date.parse(value));
}

function validateAuditIdentity(
  task: SimulationTask,
  auditEvent: Pick<TaskAuditEvent, 'id' | 'occurredAt' | 'taskId' | 'rootTaskId' | 'attempt'>,
): ApiFieldError[] {
  const errors: ApiFieldError[] = [];
  if (auditEvent.taskId !== task.id) errors.push(fieldError('auditEvent.taskId', '字段格式错误', '审计事件 taskId 必须与任务 id 一致。'));
  if (auditEvent.rootTaskId !== task.lineage.rootTaskId) errors.push(fieldError('auditEvent.rootTaskId', '字段格式错误', '审计事件 rootTaskId 必须与任务谱系一致。'));
  if (auditEvent.attempt !== task.lineage.attempt) errors.push(fieldError('auditEvent.attempt', '字段格式错误', '审计事件 attempt 必须与任务尝试次数一致。'));
  if (!isNonBlankText(auditEvent.id)) errors.push(fieldError('auditEvent.id', '字段必填', '审计事件 id 不能为空。'));
  if (!isIsoTimestamp(auditEvent.occurredAt)) errors.push(fieldError('auditEvent.occurredAt', '字段格式错误', '审计事件 occurredAt 必须是有效 ISO 时间戳。'));
  return errors;
}

function readAuditProgress(
  data: TaskAuditEvent['data'],
  task: SimulationTask,
  errors: ApiFieldError[],
): Pick<TaskProgressSnapshotDto, 'completedTrials' | 'errorCount'> {
  if (data === undefined) return { completedTrials: task.completedTrials, errorCount: task.errorCount };
  const completedTrials = data.completedTrials;
  const errorCount = data.errorCount;
  if (!Number.isSafeInteger(completedTrials) || (completedTrials as number) < 0 || (completedTrials as number) > task.requestedTrials) {
    errors.push(fieldError('auditEvent.data.completedTrials', '字段范围错误', '进度审计的 completedTrials 无效。'));
  }
  if (!Number.isSafeInteger(errorCount) || (errorCount as number) < 0 || (errorCount as number) > (completedTrials as number)) {
    errors.push(fieldError('auditEvent.data.errorCount', '字段范围错误', '进度审计的 errorCount 无效。'));
  }
  return Number.isSafeInteger(completedTrials) && Number.isSafeInteger(errorCount)
    ? { completedTrials: completedTrials as number, errorCount: errorCount as number }
    : { completedTrials: task.completedTrials, errorCount: task.errorCount };
}

function toProgressSnapshot(task: SimulationTask): TaskProgressSnapshotDto {
  return {
    id: task.id,
    lineage: cloneSerializable(task.lineage),
    status: task.status,
    requestedTrials: task.requestedTrials,
    completedTrials: task.completedTrials,
    errorCount: task.errorCount,
  };
}
