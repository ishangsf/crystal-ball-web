import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryTaskQueue,
  InMemoryTaskRepository,
  TaskApplicationService,
  TaskExecutionFailure,
  TaskWorkerApplicationService,
  type TaskExecutionPort,
  type TaskServicePrincipal,
} from '../src/platform';

const analyst: TaskServicePrincipal = { id: 'analyst-1', roles: ['analyst'], displayName: '分析人员' };
const workerPrincipal: TaskServicePrincipal = {
  id: 'worker-service',
  roles: ['system_administrator'],
  displayName: '计算工作节点',
};

function createFixture(executor: TaskExecutionPort, options: { now?: string; leaseDurationMs?: number } = {}) {
  let nowMs = Date.parse(options.now ?? '2026-08-11T08:00:00.000Z');
  let leaseSequence = 0;
  let auditSequence = 0;
  const clock = () => new Date(nowMs).toISOString();
  const repository = new InMemoryTaskRepository({
    clock,
    idGenerator: (kind) => `${kind}-${++auditSequence}`,
  });
  const queue = new InMemoryTaskQueue({
    clock,
    leaseTokenGenerator: () => `lease-${++leaseSequence}`,
  });
  const tasks = new TaskApplicationService(repository, queue);
  const worker = new TaskWorkerApplicationService(tasks, queue, executor, {
    principal: workerPrincipal,
    leaseDurationMs: options.leaseDurationMs ?? 1_000,
    pausedRetryDelayMs: 500,
    clock,
  });
  return {
    repository,
    queue,
    tasks,
    worker,
    advance(milliseconds: number) { nowMs += milliseconds; },
  };
}

async function createTask(tasks: TaskApplicationService, id = 'task-1', requestedTrials = 4) {
  return await tasks.create(analyst, {
    id,
    project: { id: 'project-1', version: '7' },
    model: { id: 'model-1', version: '12' },
    randomSeed: 20260811,
    requestedTrials,
  });
}

describe('任务 Worker 应用服务', () => {
  it('队列为空时返回 idle，且不调用执行器', async () => {
    const execute = vi.fn<TaskExecutionPort['execute']>();
    const fixture = createFixture({ execute });

    await expect(fixture.worker.runOnce('worker-1')).resolves.toEqual({ status: 'idle', workerId: 'worker-1' });
    expect(execute).not.toHaveBeenCalled();
  });

  it('领取任务、记录真实执行器进度、续租并确认成功', async () => {
    const execute = vi.fn<TaskExecutionPort['execute']>(async ({ task, reportProgress, heartbeat }) => {
      expect(task).toMatchObject({ id: 'task-success', status: 'running', requestedTrials: 4 });
      await heartbeat();
      await reportProgress({ completedTrials: 2, errorCount: 0 });
      await reportProgress({ completedTrials: 4, errorCount: 1 });
    });
    const fixture = createFixture({ execute });
    await createTask(fixture.tasks, 'task-success');

    const result = await fixture.worker.runOnce('worker-1');

    expect(result).toMatchObject({
      status: 'completed',
      workerId: 'worker-1',
      task: { id: 'task-success', status: 'succeeded', completedTrials: 4, errorCount: 1 },
    });
    await expect(fixture.queue.get('task-success')).resolves.toMatchObject({ status: 'completed' });
    const audit = await fixture.repository.getAuditTrail('task-success');
    expect(audit.map((event) => event.action)).toEqual([
      'task.created',
      'task.status-changed',
      'task.progress-recorded',
      'task.progress-recorded',
      'task.status-changed',
    ]);
    expect(audit.every((event) => event.actor?.id === (event.action === 'task.created' ? analyst.id : workerPrincipal.id))).toBe(true);
  });

  it('执行器提前返回时将任务明确标记为失败，不制造缺失试验', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress }) => {
        await reportProgress({ completedTrials: 2, errorCount: 0 });
      },
    });
    await createTask(fixture.tasks, 'task-incomplete', 5);

    const result = await fixture.worker.runOnce('worker-1');

    expect(result).toMatchObject({
      status: 'failed',
      task: {
        status: 'failed',
        completedTrials: 2,
        error: {
          code: 'WORKER_EXECUTION_INCOMPLETE',
          message: '执行器提前结束：任务要求 5 次试验，实际仅完成 2 次。',
          retryable: false,
        },
      },
    });
    await expect(fixture.queue.get('task-incomplete')).resolves.toMatchObject({ status: 'completed' });
  });

  it('保留执行器主动提供的结构化中文诊断', async () => {
    const fixture = createFixture({
      execute: async () => {
        throw new TaskExecutionFailure({
          code: 'MODEL_FORMULA_UNSUPPORTED',
          message: '模型包含不受支持的公式函数。',
          retryable: false,
          details: { address: '预算!C9', functionName: 'CUBESET' },
        });
      },
    });
    await createTask(fixture.tasks, 'task-diagnostic');

    const result = await fixture.worker.runOnce('worker-1');

    expect(result).toMatchObject({
      status: 'failed',
      task: {
        error: {
          code: 'MODEL_FORMULA_UNSUPPORTED',
          message: '模型包含不受支持的公式函数。',
          retryable: false,
          details: { address: '预算!C9', functionName: 'CUBESET' },
        },
      },
    });
  });

  it('未分类执行器异常只写入安全中文诊断，不泄露原始异常文本', async () => {
    const fixture = createFixture({ execute: async () => { throw new Error('secret connection string'); } });
    await createTask(fixture.tasks, 'task-unknown-error');

    const result = await fixture.worker.runOnce('worker-1');

    expect(result).toMatchObject({
      status: 'failed',
      task: {
        error: {
          code: 'WORKER_EXECUTION_FAILED',
          message: '计算执行失败：执行器返回了未分类错误，请查看受控服务日志。',
          retryable: true,
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain('secret connection string');
  });

  it('租约过期后不再写入成功或失败状态，交由后续 Worker 恢复', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress }) => {
        await reportProgress({ completedTrials: 2, errorCount: 0 });
        fixture.advance(1_001);
      },
    });
    await createTask(fixture.tasks, 'task-expired');

    const result = await fixture.worker.runOnce('worker-1');

    expect(result).toMatchObject({ status: 'lease-lost', taskId: 'task-expired' });
    await expect(fixture.tasks.get(workerPrincipal, 'task-expired')).resolves.toMatchObject({
      status: 'running',
      completedTrials: 2,
    });
    await expect(fixture.queue.get('task-expired')).resolves.toMatchObject({ status: 'queued' });
  });

  it('执行期间取消任务时返回 cancelled，且不覆盖取消诊断', async () => {
    const fixture = createFixture({
      execute: async ({ task, isCancellationRequested }) => {
        await fixture.tasks.cancel(analyst, task.id, { reason: '用户停止了当前计算。' });
        await expect(isCancellationRequested()).resolves.toBe(true);
      },
    });
    await createTask(fixture.tasks, 'task-cancelled');

    const result = await fixture.worker.runOnce('worker-1');

    expect(result).toMatchObject({
      status: 'cancelled',
      task: { status: 'cancelled', cancellation: { reason: '用户停止了当前计算。', requestedBy: analyst.id } },
    });
    await expect(fixture.queue.get('task-cancelled')).resolves.toMatchObject({ status: 'cancelled' });
  });

  it('确定性清理缺失记录、终态和暂停任务的队列项', async () => {
    const fixture = createFixture({ execute: async () => { throw new Error('不应执行'); } });

    await fixture.queue.enqueue('orphan-task');
    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'skipped',
      taskId: 'orphan-task',
      reason: 'task-not-found',
    });
    await expect(fixture.queue.get('orphan-task')).resolves.toMatchObject({ status: 'completed' });

    await createTask(fixture.tasks, 'terminal-task', 1);
    await fixture.tasks.transition(workerPrincipal, 'terminal-task', { toStatus: 'running' });
    await fixture.tasks.recordProgress(workerPrincipal, 'terminal-task', { completedTrials: 1, errorCount: 0 });
    await fixture.tasks.transition(workerPrincipal, 'terminal-task', { toStatus: 'succeeded' });
    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'skipped',
      taskId: 'terminal-task',
      reason: 'terminal-task',
    });

    await createTask(fixture.tasks, 'paused-task');
    await fixture.tasks.transition(workerPrincipal, 'paused-task', { toStatus: 'running' });
    await fixture.tasks.transition(workerPrincipal, 'paused-task', { toStatus: 'paused' });
    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'skipped',
      taskId: 'paused-task',
      reason: 'paused-task',
    });
    await expect(fixture.queue.get('paused-task')).resolves.toMatchObject({
      status: 'queued',
      availableAt: '2026-08-11T08:00:00.500Z',
    });
  });

  it('在领取队列前校验 Worker 服务身份权限', () => {
    const repository = new InMemoryTaskRepository();
    const queue = new InMemoryTaskQueue();
    const tasks = new TaskApplicationService(repository, queue);

    expect(() => new TaskWorkerApplicationService(tasks, queue, { execute: async () => undefined }, {
      principal: { id: 'auditor-1', roles: ['auditor'] },
    })).toThrow('调用方“auditor-1”缺少权限“task:control”。');
  });
});
