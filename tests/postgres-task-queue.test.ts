import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PostgresTaskQueue,
  type SqlQueryPort,
  type SqlQueryResult,
} from '../src/platform';

type ScriptStep = { rows: Array<Record<string, unknown>>; rowCount?: number };

class ScriptedDatabase implements SqlQueryPort {
  readonly calls: Array<{ text: string; values: unknown[] }> = [];

  constructor(private readonly steps: ScriptStep[]) {}

  async query<TRow extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<SqlQueryResult<TRow>> {
    this.calls.push({ text, values: structuredClone(values) });
    const step = this.steps.shift();
    if (!step) throw new Error(`数据库调用超出脚本范围：${text}`);
    return { rows: step.rows.map((row) => structuredClone(row)) as TRow[], rowCount: step.rowCount ?? step.rows.length };
  }
}

const baseTime = '2026-08-11T10:00:00.000Z';

function queueRow(
  status: 'queued' | 'leased' | 'completed' | 'cancelled',
  overrides: Record<string, unknown> = {},
) {
  return {
    task_id: 'task-db',
    status,
    enqueued_at: baseTime,
    available_at: baseTime,
    lease_worker_id: status === 'leased' ? 'worker-db' : null,
    lease_token: status === 'leased' ? 'lease-db' : null,
    lease_acquired_at: status === 'leased' ? baseTime : null,
    lease_expires_at: status === 'leased' ? '2026-08-11T10:01:00.000Z' : null,
    completed_at: status === 'completed' ? '2026-08-11T10:00:30.000Z' : null,
    cancelled_at: status === 'cancelled' ? '2026-08-11T10:00:20.000Z' : null,
    ...overrides,
  };
}

const lease = {
  taskId: 'task-db',
  workerId: 'worker-db',
  token: 'lease-db',
  acquiredAt: baseTime,
  expiresAt: '2026-08-11T10:01:00.000Z',
};

describe('PostgreSQL/openGauss 任务队列适配器', () => {
  it('幂等入队并在并发冲突后读取已存在队列项', async () => {
    const insertedDatabase = new ScriptedDatabase([{ rows: [queueRow('queued')] }]);
    const insertedQueue = new PostgresTaskQueue(insertedDatabase);

    await expect(insertedQueue.enqueue('task-db')).resolves.toMatchObject({ taskId: 'task-db', status: 'queued' });
    expect(insertedDatabase.calls[0].text).toContain('ON CONFLICT (task_id) DO NOTHING');
    expect(insertedDatabase.calls[0].values).toEqual(['task-db', null]);

    const replayDatabase = new ScriptedDatabase([{ rows: [] }, { rows: [queueRow('queued')] }]);
    const replayQueue = new PostgresTaskQueue(replayDatabase);
    await expect(replayQueue.enqueue('task-db', { availableAt: baseTime })).resolves.toMatchObject({ status: 'queued' });
    expect(replayDatabase.calls).toHaveLength(2);
  });

  it('使用 FOR UPDATE SKIP LOCKED 原子领取并恢复过期租约候选', async () => {
    const database = new ScriptedDatabase([{ rows: [queueRow('leased')] }]);
    const queue = new PostgresTaskQueue(database, { leaseTokenGenerator: () => 'lease-db' });

    await expect(queue.acquire('worker-db', 60_000)).resolves.toEqual(lease);

    expect(database.calls[0].text).toContain('FOR UPDATE SKIP LOCKED');
    expect(database.calls[0].text).toContain("status = 'leased' AND lease_expires_at <= CURRENT_TIMESTAMP");
    expect(database.calls[0].text).toContain("INTERVAL '1 millisecond'");
    expect(database.calls[0].values).toEqual(['worker-db', 'lease-db', 60_000]);
  });

  it('没有可领取任务时返回 undefined', async () => {
    const database = new ScriptedDatabase([{ rows: [] }]);
    const queue = new PostgresTaskQueue(database, { leaseTokenGenerator: () => 'unused-token' });
    await expect(queue.acquire('worker-db', 1_000)).resolves.toBeUndefined();
  });

  it('续租、释放和完成均以 worker/token 条件更新并映射数据库时间', async () => {
    const heartbeatRow = queueRow('leased', { lease_expires_at: new Date('2026-08-11T10:02:00.000Z') });
    const database = new ScriptedDatabase([
      { rows: [heartbeatRow] },
      { rows: [queueRow('queued', { available_at: '2026-08-11T10:03:00.000Z' })] },
      { rows: [queueRow('completed')] },
    ]);
    const queue = new PostgresTaskQueue(database);

    await expect(queue.heartbeat(lease, 120_000)).resolves.toMatchObject({ expiresAt: '2026-08-11T10:02:00.000Z' });
    await expect(queue.release(lease, { availableAt: '2026-08-11T10:03:00.000Z' })).resolves.toMatchObject({
      status: 'queued', availableAt: '2026-08-11T10:03:00.000Z',
    });
    await expect(queue.complete(lease)).resolves.toMatchObject({ status: 'completed', completedAt: '2026-08-11T10:00:30.000Z' });

    for (const call of database.calls) {
      expect(call.text).toContain('lease_worker_id = $2');
      expect(call.text).toContain('lease_token = $3');
    }
  });

  it('由数据库时钟区分租约过期与租约不匹配', async () => {
    const expiredDatabase = new ScriptedDatabase([
      { rows: [] },
      { rows: [{ status: 'leased', lease_worker_id: 'worker-db', lease_token: 'lease-db', lease_expired: true }] },
    ]);
    await expect(new PostgresTaskQueue(expiredDatabase).heartbeat(lease, 1_000))
      .rejects.toMatchObject({ code: 'QUEUE_LEASE_EXPIRED' });
    expect(expiredDatabase.calls[1].text).toContain('lease_expires_at <= CURRENT_TIMESTAMP');

    const mismatchDatabase = new ScriptedDatabase([
      { rows: [] },
      { rows: [{ status: 'leased', lease_worker_id: 'other-worker', lease_token: 'other-token', lease_expired: false }] },
    ]);
    await expect(new PostgresTaskQueue(mismatchDatabase).complete(lease))
      .rejects.toMatchObject({ code: 'QUEUE_LEASE_MISMATCH' });
  });

  it('拒绝取消已完成任务，并为不存在任务返回稳定错误码', async () => {
    const completedDatabase = new ScriptedDatabase([{ rows: [] }, { rows: [queueRow('completed')] }]);
    await expect(new PostgresTaskQueue(completedDatabase).cancel('task-db'))
      .rejects.toMatchObject({ code: 'INVALID_QUEUE_JOB_STATE' });

    const missingDatabase = new ScriptedDatabase([{ rows: [] }, { rows: [] }]);
    await expect(new PostgresTaskQueue(missingDatabase).cancel('missing-task'))
      .rejects.toMatchObject({ code: 'QUEUE_JOB_NOT_FOUND' });
  });

  it('在访问数据库前拒绝无效任务、时间、租约和租期', async () => {
    const database = new ScriptedDatabase([]);
    const queue = new PostgresTaskQueue(database);

    await expect(queue.enqueue('')).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    await expect(queue.enqueue('task-db', { availableAt: 'invalid' })).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    await expect(queue.acquire('', 1)).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    await expect(queue.acquire('worker-db', 0)).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    await expect(queue.complete({ ...lease, token: '' })).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    expect(database.calls).toHaveLength(0);
  });
});

describe('平台数据库迁移合同', () => {
  const migration = readFileSync(new URL('../server/db/migrations/001_platform.sql', import.meta.url), 'utf8');

  it('在一个迁移事务内定义版本、任务、审计、队列和幂等表', () => {
    expect(migration.trimStart()).toMatch(/^BEGIN;/);
    expect(migration.trimEnd()).toMatch(/COMMIT;$/);
    for (const table of [
      'cbw_project_versions', 'cbw_model_versions', 'cbw_tasks',
      'cbw_task_audit', 'cbw_task_queue', 'cbw_idempotency',
    ]) expect(migration).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
  });

  it('声明版本外键、进度约束、租约完整性和只追加权限边界', () => {
    expect(migration).toContain('completed_trials <= requested_trials');
    expect(migration).toContain('error_count <= completed_trials');
    expect(migration).toContain("status = 'leased' AND lease_worker_id IS NOT NULL");
    expect(migration).toContain('REFERENCES cbw_project_versions');
    expect(migration).toContain('REFERENCES cbw_model_versions');
    expect(migration).toContain('CONSTRAINT cbw_tasks_project_version_fk');
    expect(migration).toContain('CONSTRAINT cbw_tasks_model_version_fk');
    expect(migration).toContain('REVOKE UPDATE, DELETE ON cbw_project_versions, cbw_model_versions, cbw_task_audit FROM PUBLIC');
  });
});
