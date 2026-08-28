import { PlatformDomainError } from './errors';
import type { QueueJob, QueueLease, TaskQueuePort } from './queue';
import type { IsoTimestamp, TaskId } from './task';

export type SqlQueryResult<TRow extends Record<string, unknown>> = {
  rows: TRow[];
  rowCount?: number | null;
};

/** Structurally compatible with a wrapped PostgreSQL/openGauss pool or client. */
export interface SqlQueryPort {
  query<TRow extends Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<SqlQueryResult<TRow>>;
}

export type PostgresTaskQueueOptions = {
  leaseTokenGenerator?: () => string;
};

type QueueRow = {
  task_id: unknown;
  status: unknown;
  enqueued_at: unknown;
  available_at: unknown;
  lease_worker_id: unknown;
  lease_token: unknown;
  lease_acquired_at: unknown;
  lease_expires_at: unknown;
  completed_at: unknown;
  cancelled_at: unknown;
};

const RETURNING_QUEUE_COLUMNS = `
  task_id, status, enqueued_at, available_at,
  lease_worker_id, lease_token, lease_acquired_at, lease_expires_at,
  completed_at, cancelled_at`;

const QUALIFIED_QUEUE_COLUMNS = `
  queue.task_id, queue.status, queue.enqueued_at, queue.available_at,
  queue.lease_worker_id, queue.lease_token, queue.lease_acquired_at, queue.lease_expires_at,
  queue.completed_at, queue.cancelled_at`;

/**
 * PostgreSQL/openGauss queue adapter. Atomic task/audit/enqueue operations must
 * pass a transaction-scoped SqlQueryPort backed by the same database client.
 */
export class PostgresTaskQueue implements TaskQueuePort {
  private readonly leaseTokenGenerator: () => string;

  constructor(private readonly database: SqlQueryPort, options: PostgresTaskQueueOptions = {}) {
    this.leaseTokenGenerator = options.leaseTokenGenerator ?? (() => crypto.randomUUID());
  }

  async enqueue(taskId: TaskId, options: { availableAt?: IsoTimestamp } = {}): Promise<QueueJob> {
    assertText(taskId, 'taskId');
    if (options.availableAt !== undefined) assertTimestamp(options.availableAt, 'availableAt');
    const inserted = await this.database.query<QueueRow>(`
      INSERT INTO cbw_task_queue(task_id, status, enqueued_at, available_at)
      VALUES ($1, 'queued', CURRENT_TIMESTAMP, COALESCE($2::timestamptz, CURRENT_TIMESTAMP))
      ON CONFLICT (task_id) DO NOTHING
      RETURNING ${RETURNING_QUEUE_COLUMNS}
    `, [taskId, options.availableAt ?? null]);
    if (inserted.rows[0]) return mapQueueRow(inserted.rows[0]);
    const existing = await this.get(taskId);
    if (!existing) throw new PlatformDomainError('QUEUE_JOB_NOT_FOUND', `队列任务“${taskId}”并发入队后不可见。`);
    return existing;
  }

  async acquire(workerId: string, leaseDurationMs: number): Promise<QueueLease | undefined> {
    assertText(workerId, 'workerId');
    assertLeaseDuration(leaseDurationMs);
    const token = this.nextLeaseToken();
    const result = await this.database.query<QueueRow>(`
      WITH candidate AS (
        SELECT task_id
        FROM cbw_task_queue
        WHERE (status = 'queued' AND available_at <= CURRENT_TIMESTAMP)
           OR (status = 'leased' AND lease_expires_at <= CURRENT_TIMESTAMP)
        ORDER BY available_at, enqueued_at, task_id
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      UPDATE cbw_task_queue AS queue
      SET status = 'leased',
          lease_worker_id = $1,
          lease_token = $2,
          lease_acquired_at = CURRENT_TIMESTAMP,
          lease_expires_at = CURRENT_TIMESTAMP + ($3 * INTERVAL '1 millisecond'),
          completed_at = NULL,
          cancelled_at = NULL
      FROM candidate
      WHERE queue.task_id = candidate.task_id
      RETURNING ${QUALIFIED_QUEUE_COLUMNS}
    `, [workerId, token, leaseDurationMs]);
    return result.rows[0] ? leaseFromJob(mapQueueRow(result.rows[0])) : undefined;
  }

  async heartbeat(lease: QueueLease, leaseDurationMs: number): Promise<QueueLease> {
    assertLease(lease);
    assertLeaseDuration(leaseDurationMs);
    const result = await this.database.query<QueueRow>(`
      UPDATE cbw_task_queue
      SET lease_expires_at = CURRENT_TIMESTAMP + ($4 * INTERVAL '1 millisecond')
      WHERE task_id = $1 AND status = 'leased'
        AND lease_worker_id = $2 AND lease_token = $3
        AND lease_expires_at > CURRENT_TIMESTAMP
      RETURNING ${RETURNING_QUEUE_COLUMNS}
    `, [lease.taskId, lease.workerId, lease.token, leaseDurationMs]);
    if (result.rows[0]) return leaseFromJob(mapQueueRow(result.rows[0]));
    throw await this.leaseFailure(lease);
  }

  async complete(lease: QueueLease): Promise<QueueJob> {
    assertLease(lease);
    const result = await this.database.query<QueueRow>(`
      UPDATE cbw_task_queue
      SET status = 'completed', completed_at = CURRENT_TIMESTAMP,
          lease_worker_id = NULL, lease_token = NULL,
          lease_acquired_at = NULL, lease_expires_at = NULL
      WHERE task_id = $1 AND status = 'leased'
        AND lease_worker_id = $2 AND lease_token = $3
        AND lease_expires_at > CURRENT_TIMESTAMP
      RETURNING ${RETURNING_QUEUE_COLUMNS}
    `, [lease.taskId, lease.workerId, lease.token]);
    if (result.rows[0]) return mapQueueRow(result.rows[0]);
    throw await this.leaseFailure(lease);
  }

  async release(lease: QueueLease, options: { availableAt?: IsoTimestamp } = {}): Promise<QueueJob> {
    assertLease(lease);
    if (options.availableAt !== undefined) assertTimestamp(options.availableAt, 'availableAt');
    const result = await this.database.query<QueueRow>(`
      UPDATE cbw_task_queue
      SET status = 'queued', available_at = COALESCE($4::timestamptz, CURRENT_TIMESTAMP),
          lease_worker_id = NULL, lease_token = NULL,
          lease_acquired_at = NULL, lease_expires_at = NULL
      WHERE task_id = $1 AND status = 'leased'
        AND lease_worker_id = $2 AND lease_token = $3
      RETURNING ${RETURNING_QUEUE_COLUMNS}
    `, [lease.taskId, lease.workerId, lease.token, options.availableAt ?? null]);
    if (result.rows[0]) return mapQueueRow(result.rows[0]);
    throw await this.leaseFailure(lease);
  }

  async cancel(taskId: TaskId): Promise<QueueJob> {
    assertText(taskId, 'taskId');
    const result = await this.database.query<QueueRow>(`
      UPDATE cbw_task_queue
      SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP,
          lease_worker_id = NULL, lease_token = NULL,
          lease_acquired_at = NULL, lease_expires_at = NULL
      WHERE task_id = $1 AND status <> 'completed'
      RETURNING ${RETURNING_QUEUE_COLUMNS}
    `, [taskId]);
    if (result.rows[0]) return mapQueueRow(result.rows[0]);
    const existing = await this.get(taskId);
    if (!existing) throw new PlatformDomainError('QUEUE_JOB_NOT_FOUND', `队列任务“${taskId}”不存在。`);
    throw new PlatformDomainError('INVALID_QUEUE_JOB_STATE', '已完成的队列任务不能取消。');
  }

  async get(taskId: TaskId): Promise<QueueJob | undefined> {
    assertText(taskId, 'taskId');
    const result = await this.database.query<QueueRow>(`
      SELECT ${RETURNING_QUEUE_COLUMNS}
      FROM cbw_task_queue
      WHERE task_id = $1
    `, [taskId]);
    return result.rows[0] ? mapQueueRow(result.rows[0]) : undefined;
  }

  private async leaseFailure(lease: QueueLease): Promise<PlatformDomainError> {
    const result = await this.database.query<{
      status: unknown;
      lease_worker_id: unknown;
      lease_token: unknown;
      lease_expired: unknown;
    }>(`
      SELECT status, lease_worker_id, lease_token,
        (lease_expires_at IS NOT NULL AND lease_expires_at <= CURRENT_TIMESTAMP) AS lease_expired
      FROM cbw_task_queue
      WHERE task_id = $1
    `, [lease.taskId]);
    const row = result.rows[0];
    if (!row) return new PlatformDomainError('QUEUE_JOB_NOT_FOUND', `队列任务“${lease.taskId}”不存在。`);
    if (row.status === 'leased' && row.lease_worker_id === lease.workerId && row.lease_token === lease.token
      && row.lease_expired === true) {
      return new PlatformDomainError('QUEUE_LEASE_EXPIRED', `任务“${lease.taskId}”的队列租约已过期。`);
    }
    return new PlatformDomainError('QUEUE_LEASE_MISMATCH', `任务“${lease.taskId}”的队列租约不匹配。`);
  }

  private nextLeaseToken(): string {
    const token = this.leaseTokenGenerator();
    assertText(token, 'leaseToken');
    return token;
  }
}

function mapQueueRow(row: QueueRow): QueueJob {
  const taskId = readText(row.task_id, 'task_id');
  const status = readStatus(row.status);
  const job: QueueJob = {
    taskId,
    status,
    enqueuedAt: readTimestamp(row.enqueued_at, 'enqueued_at'),
    availableAt: readTimestamp(row.available_at, 'available_at'),
  };
  if (status === 'leased') {
    job.lease = {
      workerId: readText(row.lease_worker_id, 'lease_worker_id'),
      token: readText(row.lease_token, 'lease_token'),
      acquiredAt: readTimestamp(row.lease_acquired_at, 'lease_acquired_at'),
      expiresAt: readTimestamp(row.lease_expires_at, 'lease_expires_at'),
    };
  }
  if (row.completed_at !== null && row.completed_at !== undefined) job.completedAt = readTimestamp(row.completed_at, 'completed_at');
  if (row.cancelled_at !== null && row.cancelled_at !== undefined) job.cancelledAt = readTimestamp(row.cancelled_at, 'cancelled_at');
  return job;
}

function leaseFromJob(job: QueueJob): QueueLease {
  if (job.status !== 'leased' || !job.lease) throw new PlatformDomainError('INVALID_QUEUE_JOB_STATE', '数据库未返回有效的 leased 队列任务。');
  return { taskId: job.taskId, ...job.lease };
}

function readStatus(value: unknown): QueueJob['status'] {
  if (value === 'queued' || value === 'leased' || value === 'completed' || value === 'cancelled') return value;
  throw new PlatformDomainError('INVALID_QUEUE_INPUT', '数据库队列状态无效。');
}

function readText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_QUEUE_INPUT', `数据库字段 ${field} 不能为空。`);
  return value;
}

function readTimestamp(value: unknown, field: string): IsoTimestamp {
  const timestamp = value instanceof Date ? value.toISOString() : value;
  if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) {
    throw new PlatformDomainError('INVALID_QUEUE_INPUT', `数据库字段 ${field} 必须是有效时间戳。`);
  }
  return new Date(timestamp).toISOString();
}

function assertText(value: string, field: string): void {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_QUEUE_INPUT', `${field} 不能为空。`);
}

function assertTimestamp(value: string, field: string): void {
  if (!value.trim() || Number.isNaN(Date.parse(value))) throw new PlatformDomainError('INVALID_QUEUE_INPUT', `${field} 必须是有效的 ISO 时间戳。`);
}

function assertLeaseDuration(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new PlatformDomainError('INVALID_QUEUE_INPUT', 'leaseDurationMs 必须是大于 0 的安全整数。');
}

function assertLease(lease: QueueLease): void {
  if (!lease || typeof lease !== 'object') throw new PlatformDomainError('INVALID_QUEUE_INPUT', '队列租约必须是对象。');
  assertText(lease.taskId, 'lease.taskId');
  assertText(lease.workerId, 'lease.workerId');
  assertText(lease.token, 'lease.token');
  assertTimestamp(lease.acquiredAt, 'lease.acquiredAt');
  assertTimestamp(lease.expiresAt, 'lease.expiresAt');
}
