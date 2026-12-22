import {
  TASK_AUDIT_ACTIONS,
  assertValidAuditActor,
  assertValidTaskAuditEvent,
  type AuditActor,
  type AuditEventQuery,
  type TaskAuditAction,
  type TaskAuditEvent,
} from './audit';
import { PlatformDomainError } from './errors';
import { assertDatabaseTaskBudget, lockTaskAdmission, taskOwner } from './taskBudget';
import type {
  AtomicTaskQueueRepository,
  CancelTaskCommand,
  CreateTaskCommand,
  PlatformIdGenerator,
  RetryTaskCommand,
  TaskMutationContext,
  TaskProgressCommand,
  TaskQuery,
  TaskStatusTransitionCommand,
} from './inMemoryTaskRepository';
import { isTaskPersistenceRecord, PERSISTENCE_CONTRACT_VERSION, type TaskPersistenceRecord } from './persistence';
import { PostgresTaskQueue, type SqlQueryPort } from './postgresTaskQueue';
import type { QueueLease } from './queue';
import { cloneSerializable, type JsonObject } from './serialization';
import {
  assertNonBlankText,
  assertTaskProgress,
  assertValidTaskCancellationInput,
  assertValidTaskCreateInput,
  assertValidTaskErrorDiagnosticInput,
  canTransitionTaskStatus,
  isTaskStatus,
  isTerminalTaskStatus,
  type IsoTimestamp,
  type SimulationTask,
  type TaskCancellation,
  type TaskCancellationInput,
  type TaskErrorDiagnostic,
  type TaskErrorDiagnosticInput,
  type TaskId,
  type TaskStatus,
} from './task';

export interface SqlDatabaseTransactionPort {
  runInTransaction<T>(operation: (database: SqlQueryPort) => Promise<T>): Promise<T>;
}

export type PostgresTaskRepositoryOptions = {
  idGenerator?: PlatformIdGenerator;
};

type TaskRow = {
  task_id: unknown;
  revision: unknown;
  created_at: unknown;
  updated_at: unknown;
  task_record: unknown;
};

type AuditRow = {
  event_record: unknown;
};

const TASK_COLUMNS = 'task_id, revision, created_at, updated_at, task_record';

/**
 * PostgreSQL/openGauss task repository. Every lifecycle mutation uses the
 * injected transaction port; queue operations receive that same transaction
 * client so task, audit and queue writes commit or roll back together.
 */
export class PostgresTaskRepository implements AtomicTaskQueueRepository {
  readonly managesQueueLifecycleAtomically = true as const;
  private readonly idGenerator: PlatformIdGenerator;

  constructor(
    private readonly database: SqlQueryPort,
    private readonly transactions: SqlDatabaseTransactionPort,
    options: PostgresTaskRepositoryOptions = {},
  ) {
    this.idGenerator = options.idGenerator ?? createDefaultIdGenerator();
  }

  async create(command: CreateTaskCommand): Promise<SimulationTask> {
    assertValidTaskCreateInput(command);
    assertValidMutationContext(command);
    try {
      return await this.transactions.runInTransaction(async (database) => {
        if (taskOwner(command.metadata)) {
          await lockTaskAdmission(database);
          await assertDatabaseTaskBudget(database, command.project.id, taskOwner(command.metadata));
        }
        const taskId = command.id ?? await this.nextAvailableId(database, 'task');
        assertNonBlankText(taskId, 'task.id');
        if (await taskExists(database, taskId)) {
          throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${taskId}”已存在。`);
        }
        const occurredAt = await databaseNow(database);
        const task = createInitialTask(command, taskId, occurredAt);
        await insertTask(database, task);
        await this.appendAudit(database, task, {
          action: 'task.created', occurredAt, actor: command.actor, status: task.status,
        });
        await new PostgresTaskQueue(database).enqueue(task.id);
        return cloneTask(task);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'cbw_tasks')) {
        throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${command.id ?? '自动生成标识'}”已存在。`);
      }
      if (isConstraintViolation(error, '23503', 'cbw_tasks_project_version_fk')) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `任务引用的项目版本“${command.project.id}@${command.project.version}”不存在。`);
      }
      if (isConstraintViolation(error, '23503', 'cbw_tasks_model_version_fk')) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `任务引用的模型版本“${command.model.id}@${command.model.version}”不存在。`);
      }
      throw error;
    }
  }

  async get(taskId: TaskId): Promise<SimulationTask | undefined> {
    assertNonBlankText(taskId, 'taskId');
    const result = await this.database.query<TaskRow>(`
      SELECT ${TASK_COLUMNS} FROM cbw_tasks WHERE task_id = $1
    `, [taskId]);
    return result.rows[0] ? mapTaskRow(result.rows[0]).task : undefined;
  }

  async list(query: TaskQuery = {}): Promise<SimulationTask[]> {
    assertValidTaskQuery(query);
    const { sql, values } = buildTaskListQuery(query);
    const result = await this.database.query<TaskRow>(sql, values);
    return result.rows.map((row) => mapTaskRow(row).task);
  }

  async transition(taskId: TaskId, command: TaskStatusTransitionCommand): Promise<SimulationTask> {
    assertNonBlankText(taskId, 'taskId');
    assertValidMutationContext(command);
    return await this.transactions.runInTransaction(async (database) => {
      const current = await requireTaskForUpdate(database, taskId);
      const occurredAt = await databaseNow(database);
      const next = await this.transitionWithinTransaction(database, current, command, occurredAt);
      if (command.toStatus === 'cancelled') await new PostgresTaskQueue(database).cancel(taskId);
      else if (command.toStatus === 'succeeded' || command.toStatus === 'failed') {
        await completeQueueWithoutLease(database, taskId);
      }
      return cloneTask(next);
    });
  }

  async recordProgress(taskId: TaskId, command: TaskProgressCommand): Promise<SimulationTask> {
    assertNonBlankText(taskId, 'taskId');
    assertValidMutationContext(command);
    return await this.transactions.runInTransaction(async (database) => {
      const record = await requireTaskRecordForUpdate(database, taskId);
      const current = record.task;
      if (current.status !== 'running') {
        throw new PlatformDomainError('INVALID_TASK_PROGRESS', '只有 running 状态的任务可以记录进度。');
      }
      assertTaskProgress(command.completedTrials, command.errorCount, current);
      if (command.completedTrials === current.completedTrials && command.errorCount === current.errorCount) {
        return cloneTask(current);
      }
      const occurredAt = await databaseNow(database);
      const next = cloneTask(current);
      next.completedTrials = command.completedTrials;
      next.errorCount = command.errorCount;
      next.timestamps.updatedAt = occurredAt;
      await replaceTask(database, next, record.revision);
      await this.appendAudit(database, next, {
        action: 'task.progress-recorded',
        occurredAt,
        actor: command.actor,
        previousStatus: current.status,
        status: next.status,
        data: { completedTrials: next.completedTrials, errorCount: next.errorCount },
      });
      return cloneTask(next);
    });
  }

  async cancel(taskId: TaskId, command: CancelTaskCommand): Promise<SimulationTask> {
    assertValidTaskCancellationInput(command);
    assertValidMutationContext(command);
    return await this.transactions.runInTransaction(async (database) => {
      const current = await requireTaskForUpdate(database, taskId);
      const occurredAt = await databaseNow(database);
      const next = await this.transitionWithinTransaction(database, current, {
        toStatus: 'cancelled',
        cancellation: {
          code: command.code,
          reason: command.reason,
          requestedBy: command.requestedBy,
          details: command.details,
        },
        actor: command.actor,
      }, occurredAt);
      await new PostgresTaskQueue(database).cancel(taskId);
      return cloneTask(next);
    });
  }

  async retry(taskId: TaskId, command: RetryTaskCommand = {}): Promise<SimulationTask> {
    assertNonBlankText(taskId, 'taskId');
    assertValidMutationContext(command);
    try {
      return await this.transactions.runInTransaction(async (database) => {
        await lockTaskAdmission(database);
        const initialSource = await requireTaskRecord(database, taskId);
        await requireTaskRecordForUpdate(database, initialSource.task.lineage.rootTaskId);
        const sourceRecord = taskId === initialSource.task.lineage.rootTaskId
          ? await requireTaskRecord(database, taskId)
          : await requireTaskRecordForUpdate(database, taskId);
        const source = sourceRecord.task;
        if (!isTerminalTaskStatus(source.status)) {
          throw new PlatformDomainError('RETRY_NOT_ALLOWED', '仅已终结的任务可以重试。');
        }

        const retryId = command.id ?? await this.nextAvailableId(database, 'task');
        if (await taskExists(database, retryId)) {
          throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${retryId}”已存在。`);
        }
        const requestedTrials = command.requestedTrials ?? source.requestedTrials;
        const randomSeed = command.randomSeed ?? source.randomSeed;
        const metadata = command.metadata ?? source.metadata;
        await assertDatabaseTaskBudget(database, source.project.id, taskOwner(metadata));
        assertValidTaskCreateInput({
          id: retryId,
          project: source.project,
          model: source.model,
          randomSeed,
          requestedTrials,
          ...(metadata === undefined ? {} : { metadata }),
        });
        const attempt = await nextAttemptNumber(database, source.lineage.rootTaskId);
        const occurredAt = await databaseNow(database);
        const task = createRetryTask(source, retryId, attempt, randomSeed, requestedTrials, metadata, occurredAt);
        await insertTask(database, task);
        await this.appendAudit(database, source, {
          action: 'task.retry-created',
          occurredAt,
          actor: command.actor,
          previousStatus: source.status,
          status: source.status,
          data: { retryTaskId: task.id },
        });
        await this.appendAudit(database, task, {
          action: 'task.created',
          occurredAt,
          actor: command.actor,
          status: task.status,
          data: { retryOfTaskId: source.id },
        });
        await new PostgresTaskQueue(database).enqueue(task.id);
        return cloneTask(task);
      });
    } catch (error) {
      if (isUniqueViolation(error, 'cbw_tasks')) {
        throw new PlatformDomainError('TASK_ALREADY_EXISTS', `重试任务“${command.id ?? '自动生成标识'}”已存在。`);
      }
      throw error;
    }
  }

  async listAuditEvents(query: AuditEventQuery = {}): Promise<TaskAuditEvent[]> {
    assertValidAuditQuery(query);
    const { sql, values } = buildAuditListQuery(query);
    const result = await this.database.query<AuditRow>(sql, values);
    return result.rows.map(mapAuditRow);
  }

  async getAuditTrail(taskId: TaskId): Promise<TaskAuditEvent[]> {
    const task = await this.get(taskId);
    if (!task) throw new PlatformDomainError('TASK_NOT_FOUND', `任务“${taskId}”不存在。`);
    return await this.listAuditEvents({ rootTaskId: task.lineage.rootTaskId });
  }

  async completeLeasedExecution(
    taskId: TaskId,
    lease: QueueLease,
    context: TaskMutationContext = {},
  ): Promise<SimulationTask> {
    assertLeaseTask(taskId, lease);
    assertValidMutationContext(context);
    return await this.transactions.runInTransaction(async (database) => {
      const current = await requireTaskForUpdate(database, taskId);
      const occurredAt = await databaseNow(database);
      const next = await this.transitionWithinTransaction(database, current, {
        toStatus: 'succeeded', actor: context.actor,
      }, occurredAt);
      await new PostgresTaskQueue(database).complete(lease);
      return cloneTask(next);
    });
  }

  async failLeasedExecution(
    taskId: TaskId,
    lease: QueueLease,
    error: TaskErrorDiagnosticInput,
    context: TaskMutationContext = {},
  ): Promise<SimulationTask> {
    assertLeaseTask(taskId, lease);
    assertValidTaskErrorDiagnosticInput(error);
    assertValidMutationContext(context);
    return await this.transactions.runInTransaction(async (database) => {
      const current = await requireTaskForUpdate(database, taskId);
      const occurredAt = await databaseNow(database);
      const next = await this.transitionWithinTransaction(database, current, {
        toStatus: 'failed', error, actor: context.actor,
      }, occurredAt);
      await new PostgresTaskQueue(database).complete(lease);
      return cloneTask(next);
    });
  }

  private async transitionWithinTransaction(
    database: SqlQueryPort,
    current: SimulationTask,
    command: TaskStatusTransitionCommand,
    occurredAt: IsoTimestamp,
  ): Promise<SimulationTask> {
    const record = await requireTaskRecord(database, current.id);
    const materialized = materializeTransition(current, command, occurredAt);
    await replaceTask(database, materialized.task, record.revision);
    await this.appendAudit(database, materialized.task, {
      ...materialized.audit,
      occurredAt,
      actor: command.actor,
    });
    return materialized.task;
  }

  private async appendAudit(
    database: SqlQueryPort,
    task: SimulationTask,
    input: {
      action: TaskAuditAction;
      occurredAt: IsoTimestamp;
      actor?: AuditActor;
      previousStatus?: TaskStatus;
      status?: TaskStatus;
      data?: JsonObject;
    },
  ): Promise<TaskAuditEvent> {
    const event: TaskAuditEvent = {
      id: await this.nextAvailableId(database, 'audit'),
      taskId: task.id,
      rootTaskId: task.lineage.rootTaskId,
      attempt: task.lineage.attempt,
      ...input,
    };
    assertValidTaskAuditEvent(event);
    try {
      await database.query(`
        INSERT INTO cbw_task_audit(
          event_id, task_id, root_task_id, attempt, action, occurred_at, actor_id, event_record
        ) VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7, $8::jsonb)
      `, [
        event.id,
        event.taskId,
        event.rootTaskId,
        event.attempt,
        event.action,
        event.occurredAt,
        event.actor?.id ?? null,
        JSON.stringify(event),
      ]);
    } catch (error) {
      if (isUniqueViolation(error, 'cbw_task_audit')) {
        throw new PlatformDomainError('DUPLICATE_AUDIT_EVENT', `审计事件“${event.id}”已存在。`);
      }
      throw error;
    }
    return cloneSerializable(event);
  }

  private async nextAvailableId(database: SqlQueryPort, kind: 'task' | 'audit'): Promise<string> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const id = this.idGenerator(kind);
      if (typeof id !== 'string' || !id.trim()) continue;
      const exists = kind === 'task' ? await taskExists(database, id) : await auditExists(database, id);
      if (!exists) return id;
    }
    throw new PlatformDomainError('IDENTIFIER_GENERATION_FAILED', `无法为 ${kind} 生成唯一标识。`);
  }
}

function createInitialTask(command: CreateTaskCommand, taskId: TaskId, occurredAt: IsoTimestamp): SimulationTask {
  return {
    id: taskId,
    lineage: { rootTaskId: taskId, attempt: 1 },
    project: cloneSerializable(command.project),
    model: cloneSerializable(command.model),
    status: 'queued',
    randomSeed: command.randomSeed,
    requestedTrials: command.requestedTrials,
    completedTrials: 0,
    errorCount: 0,
    timestamps: { createdAt: occurredAt, queuedAt: occurredAt, updatedAt: occurredAt },
    ...(command.metadata === undefined ? {} : { metadata: cloneSerializable(command.metadata) }),
  };
}

function createRetryTask(
  source: SimulationTask,
  retryId: TaskId,
  attempt: number,
  randomSeed: number,
  requestedTrials: number,
  metadata: JsonObject | undefined,
  occurredAt: IsoTimestamp,
): SimulationTask {
  return {
    id: retryId,
    lineage: { rootTaskId: source.lineage.rootTaskId, parentTaskId: source.id, attempt },
    project: cloneSerializable(source.project),
    model: cloneSerializable(source.model),
    status: 'queued',
    randomSeed,
    requestedTrials,
    completedTrials: 0,
    errorCount: 0,
    timestamps: { createdAt: occurredAt, queuedAt: occurredAt, updatedAt: occurredAt },
    ...(metadata === undefined ? {} : { metadata: cloneSerializable(metadata) }),
  };
}

function materializeTransition(
  current: SimulationTask,
  command: TaskStatusTransitionCommand,
  occurredAt: IsoTimestamp,
): {
  task: SimulationTask;
  audit: Pick<TaskAuditEvent, 'action' | 'previousStatus' | 'status' | 'data'>;
} {
  if (!canTransitionTaskStatus(current.status, command.toStatus)) {
    throw new PlatformDomainError('INVALID_TASK_TRANSITION', `任务“${current.id}”不能从“${current.status}”迁移到“${command.toStatus}”。`);
  }
  if (command.toStatus === 'cancelled') {
    if (!command.cancellation) throw new PlatformDomainError('INVALID_TASK_TRANSITION', '取消任务时必须提供 cancellation.reason。');
    assertValidTaskCancellationInput(command.cancellation);
  } else if (command.cancellation !== undefined) {
    throw new PlatformDomainError('INVALID_TASK_TRANSITION', '只有 cancelled 状态可以附带 cancellation。');
  }
  if (command.toStatus === 'failed') {
    if (!command.error) throw new PlatformDomainError('INVALID_TASK_TRANSITION', '失败任务时必须提供 error 诊断。');
    assertValidTaskErrorDiagnosticInput(command.error);
  } else if (command.error !== undefined) {
    throw new PlatformDomainError('INVALID_TASK_TRANSITION', '只有 failed 状态可以附带 error 诊断。');
  }
  if (command.toStatus === 'succeeded' && current.completedTrials !== current.requestedTrials) {
    throw new PlatformDomainError('INVALID_TASK_TRANSITION', '仅在所有请求试验完成后才能将任务标记为 succeeded。');
  }

  const next = cloneTask(current);
  next.status = command.toStatus;
  next.timestamps.updatedAt = occurredAt;
  if (command.toStatus === 'running' && next.timestamps.startedAt === undefined) next.timestamps.startedAt = occurredAt;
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

  const action: TaskAuditAction = command.toStatus === 'cancelled' ? 'task.cancelled' : 'task.status-changed';
  const data: JsonObject | undefined = command.toStatus === 'cancelled'
    ? { cancellation: toJsonObject(next.cancellation as TaskCancellation) }
    : command.toStatus === 'failed'
      ? { error: toJsonObject(next.error as TaskErrorDiagnostic) }
      : undefined;
  return {
    task: next,
    audit: {
      action,
      previousStatus: current.status,
      status: next.status,
      ...(data === undefined ? {} : { data }),
    },
  };
}

async function insertTask(database: SqlQueryPort, task: SimulationTask): Promise<void> {
  await database.query(`
    INSERT INTO cbw_tasks(
      task_id, root_task_id, parent_task_id, attempt,
      project_id, project_version, model_id, model_version,
      status, random_seed, requested_trials, completed_trials, error_count,
      revision, created_at, updated_at, task_record
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, $11, $12, $13, 0, $14::timestamptz, $15::timestamptz, $16::jsonb
    )
  `, [
    task.id,
    task.lineage.rootTaskId,
    task.lineage.parentTaskId ?? null,
    task.lineage.attempt,
    task.project.id,
    task.project.version,
    task.model.id,
    task.model.version,
    task.status,
    task.randomSeed,
    task.requestedTrials,
    task.completedTrials,
    task.errorCount,
    task.timestamps.createdAt,
    task.timestamps.updatedAt,
    JSON.stringify(task),
  ]);
}

async function replaceTask(database: SqlQueryPort, task: SimulationTask, expectedRevision: number): Promise<void> {
  const result = await database.query<{ revision: unknown }>(`
    UPDATE cbw_tasks
    SET status = $3, completed_trials = $4, error_count = $5,
        revision = revision + 1, updated_at = $6::timestamptz, task_record = $7::jsonb
    WHERE task_id = $1 AND revision = $2
    RETURNING revision
  `, [
    task.id,
    expectedRevision,
    task.status,
    task.completedTrials,
    task.errorCount,
    task.timestamps.updatedAt,
    JSON.stringify(task),
  ]);
  if (!result.rows[0]) {
    throw new PlatformDomainError('INVALID_TASK_TRANSITION', `任务“${task.id}”发生 revision 冲突。`);
  }
}

async function completeQueueWithoutLease(database: SqlQueryPort, taskId: TaskId): Promise<void> {
  const result = await database.query<{ task_id: unknown }>(`
    UPDATE cbw_task_queue
    SET status = 'completed', completed_at = CURRENT_TIMESTAMP,
        lease_worker_id = NULL, lease_token = NULL,
        lease_acquired_at = NULL, lease_expires_at = NULL
    WHERE task_id = $1 AND status = 'queued'
    RETURNING task_id
  `, [taskId]);
  if (!result.rows[0]) {
    throw new PlatformDomainError('INVALID_QUEUE_JOB_STATE', `任务“${taskId}”的队列状态不能由普通迁移确认完成；已领取任务必须提供有效租约。`);
  }
}

async function requireTaskForUpdate(database: SqlQueryPort, taskId: TaskId): Promise<SimulationTask> {
  return (await requireTaskRecordForUpdate(database, taskId)).task;
}

async function requireTaskRecordForUpdate(database: SqlQueryPort, taskId: TaskId): Promise<TaskPersistenceRecord> {
  const result = await database.query<TaskRow>(`
    SELECT ${TASK_COLUMNS} FROM cbw_tasks WHERE task_id = $1 FOR UPDATE
  `, [taskId]);
  if (!result.rows[0]) throw new PlatformDomainError('TASK_NOT_FOUND', `任务“${taskId}”不存在。`);
  return mapTaskRow(result.rows[0]);
}

async function requireTaskRecord(database: SqlQueryPort, taskId: TaskId): Promise<TaskPersistenceRecord> {
  const result = await database.query<TaskRow>(`
    SELECT ${TASK_COLUMNS} FROM cbw_tasks WHERE task_id = $1
  `, [taskId]);
  if (!result.rows[0]) throw new PlatformDomainError('TASK_NOT_FOUND', `任务“${taskId}”不存在。`);
  return mapTaskRow(result.rows[0]);
}

async function taskExists(database: SqlQueryPort, taskId: TaskId): Promise<boolean> {
  const result = await database.query<{ present: unknown }>('SELECT 1 AS present FROM cbw_tasks WHERE task_id = $1', [taskId]);
  return Boolean(result.rows[0]);
}

async function auditExists(database: SqlQueryPort, eventId: string): Promise<boolean> {
  const result = await database.query<{ present: unknown }>('SELECT 1 AS present FROM cbw_task_audit WHERE event_id = $1', [eventId]);
  return Boolean(result.rows[0]);
}

async function nextAttemptNumber(database: SqlQueryPort, rootTaskId: TaskId): Promise<number> {
  const result = await database.query<{ highest_attempt: unknown }>(`
    SELECT COALESCE(MAX(attempt), 0) AS highest_attempt FROM cbw_tasks WHERE root_task_id = $1
  `, [rootTaskId]);
  const highest = readNonNegativeInteger(result.rows[0]?.highest_attempt ?? 0, 'highest_attempt');
  return highest + 1;
}

async function databaseNow(database: SqlQueryPort): Promise<IsoTimestamp> {
  const result = await database.query<{ current_time: unknown }>('SELECT CURRENT_TIMESTAMP AS current_time');
  return readTimestamp(result.rows[0]?.current_time, 'current_time');
}

function mapTaskRow(row: TaskRow): TaskPersistenceRecord {
  const taskId = readText(row.task_id, 'task_id');
  const revision = readNonNegativeInteger(row.revision, 'revision');
  const createdAt = readTimestamp(row.created_at, 'created_at');
  const updatedAt = readTimestamp(row.updated_at, 'updated_at');
  const task = parseJsonObject(row.task_record, 'task_record') as unknown as SimulationTask;
  const record: TaskPersistenceRecord = {
    contractVersion: PERSISTENCE_CONTRACT_VERSION,
    entityType: 'task',
    taskId,
    revision,
    createdAt,
    updatedAt,
    task,
  };
  if (!isTaskPersistenceRecord(record)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库任务“${taskId}”不符合持久化合同。`);
  }
  return cloneSerializable(record);
}

function mapAuditRow(row: AuditRow): TaskAuditEvent {
  const event = parseJsonObject(row.event_record, 'event_record') as unknown as TaskAuditEvent;
  assertValidTaskAuditEvent(event);
  return cloneSerializable(event);
}

function buildTaskListQuery(query: TaskQuery): { sql: string; values: unknown[] } {
  const values: unknown[] = [];
  const conditions: string[] = [];
  const add = (condition: string, value: unknown) => {
    values.push(value);
    conditions.push(condition.replace('?', `$${values.length}`));
  };
  if (query.rootTaskId !== undefined) add('root_task_id = ?', query.rootTaskId);
  if (query.projectId !== undefined) add('project_id = ?', query.projectId);
  if (query.modelId !== undefined) add('model_id = ?', query.modelId);
  if (query.statuses?.length) {
    const placeholders = query.statuses.map((status) => {
      values.push(status);
      return `$${values.length}`;
    });
    conditions.push(`status IN (${placeholders.join(', ')})`);
  }
  let limit = '';
  if (query.limit !== undefined) {
    values.push(query.limit);
    limit = ` LIMIT $${values.length}`;
  }
  return {
    sql: `SELECT ${TASK_COLUMNS} FROM cbw_tasks${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY created_at ${query.newestFirst ? 'DESC' : 'ASC'}, task_id ${query.newestFirst ? 'DESC' : 'ASC'}${limit}`,
    values,
  };
}

function buildAuditListQuery(query: AuditEventQuery): { sql: string; values: unknown[] } {
  const values: unknown[] = [];
  const conditions: string[] = [];
  const add = (condition: string, value: unknown) => {
    values.push(value);
    conditions.push(condition.replace('?', `$${values.length}`));
  };
  if (query.taskId !== undefined) add('task_id = ?', query.taskId);
  if (query.rootTaskId !== undefined) add('root_task_id = ?', query.rootTaskId);
  if (query.actorId !== undefined) add('actor_id = ?', query.actorId);
  if (query.actions?.length) {
    const placeholders = query.actions.map((action) => {
      values.push(action);
      return `$${values.length}`;
    });
    conditions.push(`action IN (${placeholders.join(', ')})`);
  }
  if (query.statuses?.length) {
    const placeholders = query.statuses.map((status) => {
      values.push(status);
      return `$${values.length}`;
    });
    conditions.push(`COALESCE(event_record->>'status', event_record->>'previousStatus', 'queued') IN (${placeholders.join(', ')})`);
  }
  let limit = '';
  if (query.limit !== undefined) {
    values.push(query.limit);
    limit = ` LIMIT $${values.length}`;
  }
  return {
    sql: `SELECT event_record FROM cbw_task_audit${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY occurred_at ${query.newestFirst ? 'DESC' : 'ASC'}, event_id ${query.newestFirst ? 'DESC' : 'ASC'}${limit}`,
    values,
  };
}

function assertValidTaskQuery(query: TaskQuery): void {
  if (!query || typeof query !== 'object') throw new PlatformDomainError('INVALID_TASK_INPUT', '任务查询必须是对象。');
  for (const [value, field] of [[query.rootTaskId, 'rootTaskId'], [query.projectId, 'projectId'], [query.modelId, 'modelId']] as const) {
    if (value !== undefined) assertNonBlankText(value, `query.${field}`);
  }
  if (query.statuses !== undefined && (!Array.isArray(query.statuses) || query.statuses.some((status) => !isTaskStatus(status)))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '任务查询包含不支持的状态。');
  }
  if (query.newestFirst !== undefined && typeof query.newestFirst !== 'boolean') {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '任务查询的 newestFirst 必须是布尔值。');
  }
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit < 1)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '任务查询的 limit 必须是大于 0 的安全整数。');
  }
}

function assertValidAuditQuery(query: AuditEventQuery): void {
  if (!query || typeof query !== 'object') throw new PlatformDomainError('INVALID_AUDIT_QUERY', '审计查询必须是对象。');
  for (const [value, field] of [[query.taskId, 'taskId'], [query.rootTaskId, 'rootTaskId'], [query.actorId, 'actorId']] as const) {
    if (value !== undefined && (typeof value !== 'string' || !value.trim())) {
      throw new PlatformDomainError('INVALID_AUDIT_QUERY', `审计查询的 ${field} 不能为空。`);
    }
  }
  if (query.actions !== undefined && (!Array.isArray(query.actions)
    || query.actions.some((action) => !(TASK_AUDIT_ACTIONS as readonly string[]).includes(action)))) {
    throw new PlatformDomainError('INVALID_AUDIT_QUERY', '审计查询包含不支持的 action。');
  }
  if (query.statuses !== undefined && (!Array.isArray(query.statuses) || query.statuses.some((status) => !isTaskStatus(status)))) {
    throw new PlatformDomainError('INVALID_AUDIT_QUERY', '审计查询包含不支持的状态。');
  }
  if (query.newestFirst !== undefined && typeof query.newestFirst !== 'boolean') {
    throw new PlatformDomainError('INVALID_AUDIT_QUERY', '审计查询的 newestFirst 必须是布尔值。');
  }
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit < 1)) {
    throw new PlatformDomainError('INVALID_AUDIT_QUERY', '审计查询的 limit 必须是大于 0 的安全整数。');
  }
}

function assertValidMutationContext(context: TaskMutationContext): void {
  if (context.actor !== undefined) assertValidAuditActor(context.actor);
}

function assertLeaseTask(taskId: TaskId, lease: QueueLease): void {
  assertNonBlankText(taskId, 'taskId');
  if (!lease || typeof lease !== 'object' || lease.taskId !== taskId) {
    throw new PlatformDomainError('QUEUE_LEASE_MISMATCH', `任务“${taskId}”与队列租约不匹配。`);
  }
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

function parseJsonObject(value: unknown, field: string): JsonObject {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 不是有效 JSON。`);
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 必须是 JSON 对象。`);
  }
  return cloneSerializable(parsed as JsonObject);
}

function readText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 不能为空。`);
  return value;
}

function readTimestamp(value: unknown, field: string): IsoTimestamp {
  const timestamp = value instanceof Date ? value.toISOString() : value;
  if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 必须是有效时间戳。`);
  }
  return new Date(timestamp).toISOString();
}

function readNonNegativeInteger(value: unknown, field: string): number {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 必须是非负安全整数。`);
  }
  return number;
}

function cloneTask(task: SimulationTask): SimulationTask {
  return cloneSerializable(task);
}

function toJsonObject(value: TaskCancellation | TaskErrorDiagnostic): JsonObject {
  return cloneSerializable(value) as unknown as JsonObject;
}

function isUniqueViolation(error: unknown, relation: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; constraint?: unknown; table?: unknown };
  return record.code === '23505'
    && (record.table === relation || (typeof record.constraint === 'string' && record.constraint.includes(relation)));
}

function isConstraintViolation(error: unknown, code: string, constraint: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { code?: unknown; constraint?: unknown };
  return record.code === code && record.constraint === constraint;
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
