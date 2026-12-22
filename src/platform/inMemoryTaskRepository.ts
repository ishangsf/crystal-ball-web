import {
  InMemoryAuditEventRepository,
  type AuditActor,
  type AuditEventQuery,
  type TaskAuditAction,
  type TaskAuditEvent,
  assertValidAuditActor,
} from './audit';
import { PlatformDomainError } from './errors';
import { assertPendingTaskBudget, taskOwner } from './taskBudget';
import type { QueueLease } from './queue';
import { cloneSerializable, type JsonObject } from './serialization';
import {
  assertIsoTimestamp,
  assertNonBlankText,
  assertTaskProgress,
  assertValidTaskCancellationInput,
  assertValidTaskCreateInput,
  assertValidTaskErrorDiagnosticInput,
  canTransitionTaskStatus,
  isTerminalTaskStatus,
  type IsoTimestamp,
  type SimulationTask,
  type TaskCancellation,
  type TaskCancellationInput,
  type TaskCreateInput,
  type TaskErrorDiagnostic,
  type TaskErrorDiagnosticInput,
  type TaskId,
  type TaskStatus,
} from './task';

export type PlatformIdentifierKind = 'task' | 'audit';
export type PlatformIdGenerator = (kind: PlatformIdentifierKind) => string;
export type PlatformClock = () => IsoTimestamp;

export type TaskMutationContext = {
  actor?: AuditActor;
};

export type CreateTaskCommand = TaskCreateInput & TaskMutationContext;

export type TaskStatusTransitionCommand = TaskMutationContext & {
  toStatus: TaskStatus;
  cancellation?: TaskCancellationInput;
  error?: TaskErrorDiagnosticInput;
};

/** Progress values are absolute cumulative totals, never increments. */
export type TaskProgressCommand = TaskMutationContext & {
  completedTrials: number;
  errorCount: number;
};

export type CancelTaskCommand = TaskMutationContext & TaskCancellationInput;

/** Retry keeps the pinned project/model version; optional values replace run settings. */
export type RetryTaskCommand = TaskMutationContext & {
  id?: TaskId;
  randomSeed?: number;
  requestedTrials?: number;
  metadata?: JsonObject;
};

export type TaskQuery = {
  rootTaskId?: TaskId;
  projectId?: string;
  modelId?: string;
  statuses?: readonly TaskStatus[];
  newestFirst?: boolean;
  limit?: number;
};

/**
 * Async by design so PostgreSQL/openGauss implementations can replace this
 * in-memory implementation without changing HTTP or worker callers.
 */
export interface TaskRepository {
  create(command: CreateTaskCommand): Promise<SimulationTask>;
  get(taskId: TaskId): Promise<SimulationTask | undefined>;
  list(query?: TaskQuery): Promise<SimulationTask[]>;
  transition(taskId: TaskId, command: TaskStatusTransitionCommand): Promise<SimulationTask>;
  recordProgress(taskId: TaskId, command: TaskProgressCommand): Promise<SimulationTask>;
  cancel(taskId: TaskId, command: CancelTaskCommand): Promise<SimulationTask>;
  retry(taskId: TaskId, command?: RetryTaskCommand): Promise<SimulationTask>;
  listAuditEvents(query?: AuditEventQuery): Promise<TaskAuditEvent[]>;
  getAuditTrail(taskId: TaskId): Promise<TaskAuditEvent[]>;
}

/**
 * A database repository may own queue mutations in the same transaction as
 * task and audit writes. Application services use this capability explicitly
 * instead of performing a second cross-store write.
 */
export interface AtomicTaskQueueRepository extends TaskRepository {
  readonly managesQueueLifecycleAtomically: true;
  completeLeasedExecution(taskId: TaskId, lease: QueueLease, context?: TaskMutationContext): Promise<SimulationTask>;
  failLeasedExecution(
    taskId: TaskId,
    lease: QueueLease,
    error: TaskErrorDiagnosticInput,
    context?: TaskMutationContext,
  ): Promise<SimulationTask>;
}

export function isAtomicTaskQueueRepository(repository: TaskRepository): repository is AtomicTaskQueueRepository {
  return (repository as Partial<AtomicTaskQueueRepository>).managesQueueLifecycleAtomically === true;
}

export type InMemoryTaskRepositoryOptions = {
  clock?: PlatformClock;
  idGenerator?: PlatformIdGenerator;
};

/**
 * A process-local repository for development, tests, and adapters. It stores
 * no simulation output and never executes a simulation.
 */
export class InMemoryTaskRepository implements TaskRepository {
  private readonly tasks = new Map<TaskId, SimulationTask>();
  private readonly audit = new InMemoryAuditEventRepository();
  private readonly auditIds = new Set<string>();
  private readonly clock: PlatformClock;
  private readonly idGenerator: PlatformIdGenerator;

  constructor(options: InMemoryTaskRepositoryOptions = {}) {
    this.clock = options.clock ?? (() => new Date().toISOString());
    this.idGenerator = options.idGenerator ?? createDefaultIdGenerator();
  }

  async create(command: CreateTaskCommand): Promise<SimulationTask> {
    assertValidTaskCreateInput(command);
    assertValidMutationContext(command);
    const taskId = command.id ?? this.nextAvailableTaskId();
    assertNonBlankText(taskId, 'task.id');
    if (this.tasks.has(taskId)) {
      throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${taskId}”已存在。`);
    }
    assertPendingTaskBudget(this.tasks.values(), command.project.id, taskOwner(command.metadata));

    const occurredAt = this.now();
    const task: SimulationTask = {
      id: taskId,
      lineage: { rootTaskId: taskId, attempt: 1 },
      project: cloneSerializable(command.project),
      model: cloneSerializable(command.model),
      status: 'queued',
      randomSeed: command.randomSeed,
      requestedTrials: command.requestedTrials,
      completedTrials: 0,
      errorCount: 0,
      timestamps: {
        createdAt: occurredAt,
        queuedAt: occurredAt,
        updatedAt: occurredAt,
      },
      ...(command.metadata === undefined ? {} : { metadata: cloneSerializable(command.metadata) }),
    };

    this.tasks.set(task.id, task);
    await this.appendTaskAuditEvent(task, {
      action: 'task.created',
      occurredAt,
      actor: command.actor,
      status: task.status,
    });
    return cloneTask(task);
  }

  async get(taskId: TaskId): Promise<SimulationTask | undefined> {
    const task = this.tasks.get(taskId);
    return task === undefined ? undefined : cloneTask(task);
  }

  async list(query: TaskQuery = {}): Promise<SimulationTask[]> {
    assertValidTaskQuery(query);
    const statuses = query.statuses === undefined ? undefined : new Set(query.statuses);
    const matched = [...this.tasks.values()].filter((task) => {
      if (query.rootTaskId !== undefined && task.lineage.rootTaskId !== query.rootTaskId) return false;
      if (query.projectId !== undefined && task.project.id !== query.projectId) return false;
      if (query.modelId !== undefined && task.model.id !== query.modelId) return false;
      if (statuses !== undefined && !statuses.has(task.status)) return false;
      return true;
    });
    if (query.newestFirst) matched.reverse();
    const limited = query.limit === undefined ? matched : matched.slice(0, query.limit);
    return limited.map(cloneTask);
  }

  async transition(taskId: TaskId, command: TaskStatusTransitionCommand): Promise<SimulationTask> {
    const task = this.requireTask(taskId);
    assertValidMutationContext(command);
    if (!canTransitionTaskStatus(task.status, command.toStatus)) {
      throw new PlatformDomainError(
        'INVALID_TASK_TRANSITION',
        `任务“${taskId}”不能从“${task.status}”迁移到“${command.toStatus}”。`,
      );
    }
    if (command.toStatus === 'cancelled') {
      if (command.cancellation === undefined) {
        throw new PlatformDomainError('INVALID_TASK_TRANSITION', '取消任务时必须提供 cancellation.reason。');
      }
      assertValidTaskCancellationInput(command.cancellation);
    } else if (command.cancellation !== undefined) {
      throw new PlatformDomainError('INVALID_TASK_TRANSITION', '只有 cancelled 状态可以附带 cancellation。');
    }
    if (command.toStatus === 'failed') {
      if (command.error === undefined) {
        throw new PlatformDomainError('INVALID_TASK_TRANSITION', '失败任务时必须提供 error 诊断。');
      }
      assertValidTaskErrorDiagnosticInput(command.error);
    } else if (command.error !== undefined) {
      throw new PlatformDomainError('INVALID_TASK_TRANSITION', '只有 failed 状态可以附带 error 诊断。');
    }
    if (command.toStatus === 'succeeded' && task.completedTrials !== task.requestedTrials) {
      throw new PlatformDomainError('INVALID_TASK_TRANSITION', '仅在所有请求试验完成后才能将任务标记为 succeeded。');
    }

    const occurredAt = this.now();
    const next = cloneTask(task);
    next.status = command.toStatus;
    next.timestamps.updatedAt = occurredAt;
    if (command.toStatus === 'running' && next.timestamps.startedAt === undefined) {
      next.timestamps.startedAt = occurredAt;
    }
    if (command.toStatus === 'paused') next.timestamps.pausedAt = occurredAt;
    if (command.toStatus === 'cancelled') {
      next.cancellation = materializeCancellation(command.cancellation as TaskCancellationInput, occurredAt);
      next.timestamps.cancelledAt = occurredAt;
      next.timestamps.finishedAt = occurredAt;
    }
    if (command.toStatus === 'failed') {
      next.error = materializeDiagnostic(command.error as TaskErrorDiagnosticInput, occurredAt);
      next.timestamps.finishedAt = occurredAt;
    }
    if (command.toStatus === 'succeeded') next.timestamps.finishedAt = occurredAt;

    this.tasks.set(taskId, next);
    const action: TaskAuditAction = command.toStatus === 'cancelled' ? 'task.cancelled' : 'task.status-changed';
    const data: JsonObject | undefined = command.toStatus === 'cancelled'
      ? { cancellation: toJsonObject(next.cancellation as TaskCancellation) }
      : command.toStatus === 'failed'
        ? { error: toJsonObject(next.error as TaskErrorDiagnostic) }
        : undefined;
    await this.appendTaskAuditEvent(next, {
      action,
      occurredAt,
      actor: command.actor,
      previousStatus: task.status,
      status: next.status,
      ...(data === undefined ? {} : { data }),
    });
    return cloneTask(next);
  }

  async recordProgress(taskId: TaskId, command: TaskProgressCommand): Promise<SimulationTask> {
    const task = this.requireTask(taskId);
    assertValidMutationContext(command);
    if (task.status !== 'running') {
      throw new PlatformDomainError('INVALID_TASK_PROGRESS', '只有 running 状态的任务可以记录进度。');
    }
    assertTaskProgress(command.completedTrials, command.errorCount, task);
    if (command.completedTrials === task.completedTrials && command.errorCount === task.errorCount) {
      return cloneTask(task);
    }

    const occurredAt = this.now();
    const next = cloneTask(task);
    next.completedTrials = command.completedTrials;
    next.errorCount = command.errorCount;
    next.timestamps.updatedAt = occurredAt;
    this.tasks.set(taskId, next);
    await this.appendTaskAuditEvent(next, {
      action: 'task.progress-recorded',
      occurredAt,
      actor: command.actor,
      previousStatus: task.status,
      status: next.status,
      data: { completedTrials: next.completedTrials, errorCount: next.errorCount },
    });
    return cloneTask(next);
  }

  async cancel(taskId: TaskId, command: CancelTaskCommand): Promise<SimulationTask> {
    return this.transition(taskId, {
      toStatus: 'cancelled',
      cancellation: {
        code: command.code,
        reason: command.reason,
        requestedBy: command.requestedBy,
        details: command.details,
      },
      actor: command.actor,
    });
  }

  async retry(taskId: TaskId, command: RetryTaskCommand = {}): Promise<SimulationTask> {
    const source = this.requireTask(taskId);
    assertValidMutationContext(command);
    if (!isTerminalTaskStatus(source.status)) {
      throw new PlatformDomainError('RETRY_NOT_ALLOWED', '仅已终结的任务可以重试。');
    }

    const requestedTrials = command.requestedTrials ?? source.requestedTrials;
    const randomSeed = command.randomSeed ?? source.randomSeed;
    const metadata = command.metadata ?? source.metadata;
    assertPendingTaskBudget(this.tasks.values(), source.project.id, taskOwner(metadata));
    const retryId = command.id ?? this.nextAvailableTaskId();
    assertValidTaskCreateInput({
      id: retryId,
      project: source.project,
      model: source.model,
      randomSeed,
      requestedTrials,
      ...(metadata === undefined ? {} : { metadata }),
    });
    if (this.tasks.has(retryId)) {
      throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${retryId}”已存在。`);
    }

    const occurredAt = this.now();
    const task: SimulationTask = {
      id: retryId,
      lineage: {
        rootTaskId: source.lineage.rootTaskId,
        parentTaskId: source.id,
        attempt: this.nextAttemptNumber(source.lineage.rootTaskId),
      },
      project: cloneSerializable(source.project),
      model: cloneSerializable(source.model),
      status: 'queued',
      randomSeed,
      requestedTrials,
      completedTrials: 0,
      errorCount: 0,
      timestamps: {
        createdAt: occurredAt,
        queuedAt: occurredAt,
        updatedAt: occurredAt,
      },
      ...(metadata === undefined ? {} : { metadata: cloneSerializable(metadata) }),
    };

    this.tasks.set(task.id, task);
    await this.appendTaskAuditEvent(source, {
      action: 'task.retry-created',
      occurredAt,
      actor: command.actor,
      previousStatus: source.status,
      status: source.status,
      data: { retryTaskId: task.id },
    });
    await this.appendTaskAuditEvent(task, {
      action: 'task.created',
      occurredAt,
      actor: command.actor,
      status: task.status,
      data: { retryOfTaskId: source.id },
    });
    return cloneTask(task);
  }

  async listAuditEvents(query: AuditEventQuery = {}): Promise<TaskAuditEvent[]> {
    return this.audit.query(query);
  }

  async getAuditTrail(taskId: TaskId): Promise<TaskAuditEvent[]> {
    const task = this.requireTask(taskId);
    return this.audit.query({ rootTaskId: task.lineage.rootTaskId });
  }

  private requireTask(taskId: TaskId): SimulationTask {
    const task = this.tasks.get(taskId);
    if (task === undefined) throw new PlatformDomainError('TASK_NOT_FOUND', `任务“${taskId}”不存在。`);
    return task;
  }

  private nextAvailableTaskId(): TaskId {
    return this.nextGeneratedIdentifier('task', (id) => this.tasks.has(id));
  }

  private nextAvailableAuditId(): string {
    return this.nextGeneratedIdentifier('audit', (id) => this.auditIds.has(id));
  }

  private nextGeneratedIdentifier(kind: PlatformIdentifierKind, exists: (id: string) => boolean): string {
    for (let attempts = 0; attempts < 100; attempts += 1) {
      const id = this.idGenerator(kind);
      if (typeof id === 'string' && id.trim() && !exists(id)) return id;
    }
    throw new PlatformDomainError('IDENTIFIER_GENERATION_FAILED', `无法为 ${kind} 生成唯一标识。`);
  }

  private nextAttemptNumber(rootTaskId: TaskId): number {
    let highestAttempt = 0;
    for (const task of this.tasks.values()) {
      if (task.lineage.rootTaskId === rootTaskId) highestAttempt = Math.max(highestAttempt, task.lineage.attempt);
    }
    return highestAttempt + 1;
  }

  private now(): IsoTimestamp {
    const timestamp = this.clock();
    assertIsoTimestamp(timestamp, 'clock()');
    return timestamp;
  }

  private async appendTaskAuditEvent(
    task: SimulationTask,
    input: {
      action: TaskAuditAction;
      occurredAt: IsoTimestamp;
      actor?: AuditActor;
      previousStatus?: TaskStatus;
      status?: TaskStatus;
      data?: JsonObject;
    },
  ): Promise<void> {
    const event: TaskAuditEvent = {
      id: this.nextAvailableAuditId(),
      taskId: task.id,
      rootTaskId: task.lineage.rootTaskId,
      attempt: task.lineage.attempt,
      ...input,
    };
    await this.audit.append(event);
    this.auditIds.add(event.id);
  }
}

export function createInMemoryTaskRepository(options: InMemoryTaskRepositoryOptions = {}): InMemoryTaskRepository {
  return new InMemoryTaskRepository(options);
}

function materializeCancellation(input: TaskCancellationInput, occurredAt: IsoTimestamp): TaskCancellation {
  return {
    code: input.code ?? 'CANCELLED',
    reason: input.reason,
    requestedAt: occurredAt,
    ...(input.requestedBy === undefined ? {} : { requestedBy: input.requestedBy }),
    ...(input.details === undefined ? {} : { details: cloneSerializable(input.details) }),
  };
}

function materializeDiagnostic(input: TaskErrorDiagnosticInput, occurredAt: IsoTimestamp): TaskErrorDiagnostic {
  return {
    code: input.code,
    message: input.message,
    occurredAt,
    ...(input.retryable === undefined ? {} : { retryable: input.retryable }),
    ...(input.details === undefined ? {} : { details: cloneSerializable(input.details) }),
  };
}

function cloneTask(task: SimulationTask): SimulationTask {
  return cloneSerializable(task);
}

function toJsonObject(value: TaskCancellation | TaskErrorDiagnostic): JsonObject {
  return cloneSerializable(value) as unknown as JsonObject;
}

function assertValidTaskQuery(query: TaskQuery): void {
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit < 1)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '任务查询的 limit 必须是大于 0 的安全整数。');
  }
}

function assertValidMutationContext(context: TaskMutationContext): void {
  if (context.actor !== undefined) assertValidAuditActor(context.actor);
}

function createDefaultIdGenerator(): PlatformIdGenerator {
  let sequence = 0;
  return (kind) => {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid) return `${kind}_${uuid}`;
    sequence += 1;
    return `${kind}_${Date.now().toString(36)}_${sequence.toString(36)}`;
  };
}
