import { describe, expect, it, vi } from 'vitest';
import { startWorkerLoop } from './fixtures/legacy/workerLoop';
import type { StructuredLogRecord } from '../server/observability';

function loggerFixture() {
  const records: StructuredLogRecord[] = [];
  return { records, logger: { write(record: StructuredLogRecord) { records.push(record); } } };
}

describe('后台 Worker 轮询', () => {
  it('处理队列周期并在停止时等待当前周期结束', async () => {
    const { records, logger } = loggerFixture();
    let signal: (() => void) | undefined;
    const firstCycle = new Promise<void>((resolve) => { signal = resolve; });
    const runOnce = vi.fn(async () => {
      signal?.();
      return { status: 'completed', workerId: 'worker-1', task: {} as never };
    });
    const loop = startWorkerLoop({
      workerId: 'worker-1',
      pollIntervalMs: 1,
      runOnce,
      logger,
    });

    await firstCycle;
    await loop.stop();
    const countAfterStop = runOnce.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 3));

    expect(countAfterStop).toBeGreaterThan(0);
    expect(runOnce.mock.calls.length).toBe(countAfterStop);
    expect(records.map((record) => record.event)).toContain('worker.started');
    expect(records.map((record) => record.event)).toContain('worker.cycle.completed');
  });

  it('隔离轮询异常并在下一轮继续运行', async () => {
    const { records, logger } = loggerFixture();
    let calls = 0;
    let signal: (() => void) | undefined;
    const secondCycle = new Promise<void>((resolve) => { signal = resolve; });
    const runOnce = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error('数据库连接细节不应暴露');
      signal?.();
      return { status: 'idle', workerId: 'worker-1' } as const;
    });
    const loop = startWorkerLoop({ workerId: 'worker-1', pollIntervalMs: 1, runOnce, logger });

    await secondCycle;
    await loop.stop();

    expect(calls).toBeGreaterThanOrEqual(2);
    expect(records.find((record) => record.event === 'worker.cycle.failed')).toMatchObject({
      level: '警告', errorCode: 'WORKER_CYCLE_FAILED', message: '计算工作节点轮询失败，将在下一轮重试。',
    });
    expect(JSON.stringify(records)).not.toContain('数据库连接细节');
  });
});
