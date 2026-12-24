import { describe, expect, it, vi } from 'vitest';
import {
  PostgresTaskRepository,
  TaskApplicationService,
  type QueueJob,
  type QueueLease,
  type SqlDatabaseTransactionPort,
  type SqlQueryPort,
  type SqlQueryResult,
  type TaskQueuePort,
  type TaskServicePrincipal,
} from '../src/platform';
import type { SimulationTask } from '../src/platform/task';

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

class RecordingTransactions implements SqlDatabaseTransactionPort {
  commits = 0;
  rollbacks = 0;

  constructor(private readonly database: SqlQueryPort) {}

  async runInTransaction<T>(operation: (database: SqlQueryPort) => Promise<T>): Promise<T> {
    try {
      const result = await operation(this.database);
      this.commits += 1;
      return result;
    } catch (error) {
      this.rollbacks += 1;
      throw error;
    }
  }
}

const now = '2026-08-11T11:00:00.000Z';
const analyst: TaskServicePrincipal = { id: 'analyst-db', roles: ['analyst'], displayName: '数据库分析人员' };
const worker: TaskServicePrincipal = { id: 'worker-db', roles: ['system_administrator'], displayName: '数据库工作节点' };

function makeTask(overrides: Partial<SimulationTask> = {}): SimulationTask {
  return {
    id: 'task-db',
    lineage: { rootTaskId: 'task-db', attempt: 1 },
    project: { id: 'project-db', version: '1' },
    model: { id: 'model-db', version: '1.3.0' },
    status: 'queued',
    randomSeed: 20260811,
    requestedTrials: 10,
    completedTrials: 0,
    errorCount: 0,
    metadata: { _access: { ownerId: analyst.id, organizationId: null, memberIds: [] } },
    timestamps: { createdAt: now, queuedAt: now, updatedAt: now },
    ...overrides,
  };
}

function taskRow(task: SimulationTask, revision = 0) {
  return {
    task_id: task.id,
    revision,
    created_at: task.timestamps.createdAt,
    updated_at: task.timestamps.updatedAt,
    task_record: structuredClone(task),
  };
}

function queueRow(status: QueueJob['status'], taskId = 'task-db') {
  return {
    task_id: taskId,
    status,
    enqueued_at: now,
    available_at: now,
    lease_worker_id: status === 'leased' ? 'worker-db' : null,
    lease_token: status === 'leased' ? 'lease-db' : null,
    lease_acquired_at: status === 'leased' ? now : null,
    lease_expires_at: status === 'leased' ? '2026-08-11T11:01:00.000Z' : null,
    completed_at: status === 'completed' ? '2026-08-11T11:00:30.000Z' : null,
    cancelled_at: status === 'cancelled' ? '2026-08-11T11:00:20.000Z' : null,
  };
}

function unusedExternalQueue() {
  const enqueue = vi.fn();
  const cancel = vi.fn();
  const queue = {
    enqueue,
    cancel,
    acquire: vi.fn(),
    heartbeat: vi.fn(),
    complete: vi.fn(),
    release: vi.fn(),
    get: vi.fn(),
  } as unknown as TaskQueuePort;
  return { queue, enqueue, cancel };
}

function repositoryFixture(steps: ScriptStep[]) {
  let identifier = 0;
  const database = new ScriptedDatabase(steps);
  const transactions = new RecordingTransactions(database);
  const repository = new PostgresTaskRepository(database, transactions, {
    idGenerator: (kind) => `${kind}-db-${++identifier}`,
  });
  return { database, transactions, repository };
}

const lease: QueueLease = {
  taskId: 'task-db',
  workerId: 'worker-db',
  token: 'lease-db',
  acquiredAt: now,
  expiresAt: '2026-08-11T11:01:00.000Z',
};

describe('PostgreSQL/openGauss 原子任务仓库', () => {
  it('在一个事务中创建任务、写入调用方审计并入队，应用服务不重复入队', async () => {
    const fixture = repositoryFixture([
      { match: /FROM cbw_tasks ORDER BY/, rows: [] },
      { match: /LOCK TABLE cbw_tasks/ },
      { match: /SELECT SUM\(CASE/, rows: [{ user_count: 0, project_count: 0 }] },
      { match: /SELECT 1 AS present FROM cbw_tasks/, rows: [] },
      { match: /SELECT CURRENT_TIMESTAMP AS current_time/, rows: [{ current_time: now }] },
      { match: /INSERT INTO cbw_tasks/ },
      { match: /SELECT 1 AS present FROM cbw_task_audit/, rows: [] },
      { match: /INSERT INTO cbw_task_audit/ },
      { match: /INSERT INTO cbw_task_queue/, rows: [queueRow('queued')] },
    ]);
    const external = unusedExternalQueue();
    const service = new TaskApplicationService(fixture.repository, external.queue);

    const task = await service.create(analyst, {
      id: 'task-db',
      project: { id: 'project-db', version: '1' },
      model: { id: 'model-db', version: '1.3.0' },
      randomSeed: 20260811,
      requestedTrials: 10,
    });

    expect(task).toMatchObject({ id: 'task-db', status: 'queued', lineage: { attempt: 1 } });
    expect(fixture.transactions).toMatchObject({ commits: 1, rollbacks: 0 });
    expect(external.enqueue).not.toHaveBeenCalled();
    const auditInsert = fixture.database.calls.find((call) => call.sql.includes('INSERT INTO cbw_task_audit'));
    expect(JSON.parse(auditInsert?.values[7] as string)).toMatchObject({
      action: 'task.created', actor: { id: 'analyst-db', displayName: '数据库分析人员', roles: ['analyst'] },
    });
    fixture.database.assertConsumed();
  });

  it('在一个事务中取消任务、写入取消审计并撤销队列，应用服务不重复撤销', async () => {
    const queued = makeTask();
    const fixture = repositoryFixture([
      { match: /FROM cbw_tasks WHERE task_id = \$1$/, rows: [taskRow(queued)] },
      { match: /FROM cbw_tasks WHERE task_id = \$1 FOR UPDATE/, rows: [taskRow(queued)] },
      { match: /SELECT CURRENT_TIMESTAMP AS current_time/, rows: [{ current_time: now }] },
      { match: /FROM cbw_tasks WHERE task_id = \$1$/, rows: [taskRow(queued)] },
      { match: /UPDATE cbw_tasks/, rows: [{ revision: 1 }] },
      { match: /SELECT 1 AS present FROM cbw_task_audit/, rows: [] },
      { match: /INSERT INTO cbw_task_audit/ },
      { match: /UPDATE cbw_task_queue SET status = 'cancelled'/, rows: [queueRow('cancelled')] },
    ]);
    const external = unusedExternalQueue();
    const service = new TaskApplicationService(fixture.repository, external.queue);

    const task = await service.cancel(analyst, 'task-db', { reason: '用户终止数据库任务。' });

    expect(task).toMatchObject({
      status: 'cancelled',
      cancellation: { reason: '用户终止数据库任务。', requestedBy: 'analyst-db' },
    });
    expect(fixture.transactions.commits).toBe(1);
    expect(external.cancel).not.toHaveBeenCalled();
    fixture.database.assertConsumed();
  });

  it('成功确认在同一事务更新任务、审计和带 token 的队列租约', async () => {
    const running = makeTask({ status: 'running', completedTrials: 10, timestamps: { ...makeTask().timestamps, startedAt: now } });
    const fixture = repositoryFixture([
      { match: /FROM cbw_tasks WHERE task_id = \$1 FOR UPDATE/, rows: [taskRow(running, 2)] },
      { match: /SELECT CURRENT_TIMESTAMP AS current_time/, rows: [{ current_time: now }] },
      { match: /FROM cbw_tasks WHERE task_id = \$1$/, rows: [taskRow(running, 2)] },
      { match: /UPDATE cbw_tasks/, rows: [{ revision: 3 }] },
      { match: /SELECT 1 AS present FROM cbw_task_audit/, rows: [] },
      { match: /INSERT INTO cbw_task_audit/ },
      { match: /UPDATE cbw_task_queue SET status = 'completed'/, rows: [queueRow('completed')] },
    ]);
    const external = unusedExternalQueue();
    const service = new TaskApplicationService(fixture.repository, external.queue);

    const task = await service.completeLeasedExecution(worker, 'task-db', lease);

    expect(task).toMatchObject({ status: 'succeeded', completedTrials: 10 });
    const queueUpdate = fixture.database.calls.at(-1);
    expect(queueUpdate?.values).toEqual(['task-db', 'worker-db', 'lease-db']);
    expect(queueUpdate?.sql).toContain('lease_expires_at > CURRENT_TIMESTAMP');
    expect(fixture.transactions).toMatchObject({ commits: 1, rollbacks: 0 });
    fixture.database.assertConsumed();
  });

  it('租约确认失败时回滚包含任务和审计的整个事务', async () => {
    const running = makeTask({ status: 'running', completedTrials: 10, timestamps: { ...makeTask().timestamps, startedAt: now } });
    const fixture = repositoryFixture([
      { match: /FROM cbw_tasks WHERE task_id = \$1 FOR UPDATE/, rows: [taskRow(running)] },
      { match: /SELECT CURRENT_TIMESTAMP AS current_time/, rows: [{ current_time: now }] },
      { match: /FROM cbw_tasks WHERE task_id = \$1$/, rows: [taskRow(running)] },
      { match: /UPDATE cbw_tasks/, rows: [{ revision: 1 }] },
      { match: /SELECT 1 AS present FROM cbw_task_audit/, rows: [] },
      { match: /INSERT INTO cbw_task_audit/ },
      { match: /UPDATE cbw_task_queue SET status = 'completed'/, rows: [] },
      {
        match: /lease_expires_at IS NOT NULL AND lease_expires_at <= CURRENT_TIMESTAMP/,
        rows: [{ status: 'leased', lease_worker_id: 'worker-db', lease_token: 'lease-db', lease_expired: true }],
      },
    ]);

    await expect(fixture.repository.completeLeasedExecution('task-db', lease, { actor: { id: 'worker-db' } }))
      .rejects.toMatchObject({ code: 'QUEUE_LEASE_EXPIRED' });
    expect(fixture.transactions).toMatchObject({ commits: 0, rollbacks: 1 });
    expect(fixture.database.calls.some((call) => call.sql.includes('UPDATE cbw_tasks'))).toBe(true);
    fixture.database.assertConsumed();
  });

  it('串行锁定根任务并原子创建带递增 attempt 的重试任务和双审计', async () => {
    const cancelled = makeTask({
      status: 'cancelled',
      cancellation: { code: 'CANCELLED', reason: '重试前取消', requestedAt: now },
      timestamps: { ...makeTask().timestamps, cancelledAt: now, finishedAt: now },
    });
    const retriedQueue = queueRow('queued', 'task-retry');
    const fixture = repositoryFixture([
      { match: /LOCK TABLE cbw_tasks/ },
      { match: /FROM cbw_tasks WHERE task_id = \$1$/, rows: [taskRow(cancelled)] },
      { match: /FROM cbw_tasks WHERE task_id = \$1 FOR UPDATE/, rows: [taskRow(cancelled)] },
      { match: /FROM cbw_tasks WHERE task_id = \$1$/, rows: [taskRow(cancelled)] },
      { match: /SELECT 1 AS present FROM cbw_tasks/, rows: [] },
      { match: /SELECT SUM\(CASE/, rows: [{ user_count: 0, project_count: 0 }] },
      { match: /SELECT COALESCE\(MAX\(attempt\), 0\)/, rows: [{ highest_attempt: '1' }] },
      { match: /SELECT CURRENT_TIMESTAMP AS current_time/, rows: [{ current_time: now }] },
      { match: /INSERT INTO cbw_tasks/ },
      { match: /SELECT 1 AS present FROM cbw_task_audit/, rows: [] },
      { match: /INSERT INTO cbw_task_audit/ },
      { match: /SELECT 1 AS present FROM cbw_task_audit/, rows: [] },
      { match: /INSERT INTO cbw_task_audit/ },
      { match: /INSERT INTO cbw_task_queue/, rows: [retriedQueue] },
    ]);

    const task = await fixture.repository.retry('task-db', { id: 'task-retry', actor: { id: 'analyst-db', roles: ['analyst'] } });

    expect(task).toMatchObject({
      id: 'task-retry', status: 'queued',
      lineage: { rootTaskId: 'task-db', parentTaskId: 'task-db', attempt: 2 },
    });
    const insertedAudits = fixture.database.calls
      .filter((call) => call.sql.includes('INSERT INTO cbw_task_audit'))
      .map((call) => JSON.parse(call.values[7] as string));
    expect(insertedAudits.map((event) => event.action)).toEqual(['task.retry-created', 'task.created']);
    expect(fixture.transactions.commits).toBe(1);
    fixture.database.assertConsumed();
  });

  it('任务与租约标识不一致时在打开事务前失败', async () => {
    const fixture = repositoryFixture([]);
    await expect(fixture.repository.completeLeasedExecution('other-task', lease))
      .rejects.toMatchObject({ code: 'QUEUE_LEASE_MISMATCH' });
    expect(fixture.transactions).toMatchObject({ commits: 0, rollbacks: 0 });
    fixture.database.assertConsumed();
  });

  it('项目版本外键不存在时返回明确中文诊断并回滚', async () => {
    const fixture = repositoryFixture([
      { match: /SELECT 1 AS present FROM cbw_tasks/, rows: [] },
      { match: /SELECT CURRENT_TIMESTAMP AS current_time/, rows: [{ current_time: now }] },
      {
        match: /INSERT INTO cbw_tasks/,
        error: { code: '23503', constraint: 'cbw_tasks_project_version_fk' },
      },
    ]);

    await expect(fixture.repository.create({
      id: 'task-db',
      project: { id: 'missing-project', version: '7' },
      model: { id: 'model-db', version: '1.3.0' },
      randomSeed: 1,
      requestedTrials: 10,
    })).rejects.toMatchObject({
      code: 'INVALID_TASK_INPUT',
      message: '任务引用的项目版本“missing-project@7”不存在。',
    });
    expect(fixture.transactions).toMatchObject({ commits: 0, rollbacks: 1 });
    fixture.database.assertConsumed();
  });
});
