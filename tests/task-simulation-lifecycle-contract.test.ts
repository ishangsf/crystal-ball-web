import { describe, expect, it } from 'vitest';
import type { SimulationResult } from '../src/engine/types';
import { SIMULATION_RESULT_VERSION } from '../src/engine/lineage';
import {
  InMemorySimulationResultStore,
  InMemoryTaskQueue,
  InMemoryTaskRepository,
  TaskApplicationService,
  TaskExecutionFailure,
  TaskWorkerApplicationService,
  type TaskExecutionPort,
  type TaskServicePrincipal,
  type SimulationResultStore,
} from '../src/platform';
import { readTaskSseSnapshot } from '../server/taskSse';

const analyst: TaskServicePrincipal = { id: 'lifecycle-analyst', roles: ['analyst'] };
const workerPrincipal: TaskServicePrincipal = { id: 'lifecycle-worker', roles: ['system_administrator'] };

function result(completedTrials: number, calculationErrors = 0): SimulationResult {
  return {
    resultVersion: SIMULATION_RESULT_VERSION,
    runId: 'run-lifecycle-contract-0001',
    modelHash: 'fnv1a64:0123456789abcdef',
    createdAt: '2026-08-20T00:00:00.000Z',
    engineVersion: '0.1.0',
    samplingMethod: 'monte-carlo',
    percentileDirection: 'below',
    runConfiguration: {
      requestedTrials: 5,
      seed: 99,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    },
    modelId: 'model-lifecycle',
    modelName: '生命周期测试模型',
    seed: 99,
    requestedTrials: 5,
    completedTrials,
    calculationErrors,
    durationMs: 1,
    assumptions: {},
    forecasts: {},
  };
}

function createFixture(executor: TaskExecutionPort, resultStore: SimulationResultStore = new InMemorySimulationResultStore()) {
  let milliseconds = Date.parse('2026-08-20T00:00:00.000Z');
  const clock = () => new Date(milliseconds++).toISOString();
  const repository = new InMemoryTaskRepository({ clock });
  const queue = new InMemoryTaskQueue({ clock });
  const tasks = new TaskApplicationService(repository, queue);
  const worker = new TaskWorkerApplicationService(tasks, queue, executor, {
    principal: workerPrincipal,
    resultStore,
    clock,
  });
  return { repository, queue, tasks, results: resultStore, worker };
}

async function createTask(tasks: TaskApplicationService, id: string) {
  return await tasks.create(analyst, {
    id,
    project: { id: 'project-lifecycle', version: '3' },
    model: { id: 'model-lifecycle', version: '7' },
    randomSeed: 99,
    requestedTrials: 5,
  });
}

describe('CAL-005 task simulation lifecycle contract', () => {
  it('does not execute or persist a result when cancellation happens before lease acquisition', async () => {
    let executeCount = 0;
    const fixture = createFixture({ execute: async () => { executeCount += 1; } });
    await createTask(fixture.tasks, 'cancel-before-run');
    await fixture.tasks.cancel(analyst, 'cancel-before-run', { reason: '用户在计算开始前取消。' });

    await expect(fixture.worker.runOnce('worker-1')).resolves.toEqual({ status: 'idle', workerId: 'worker-1' });
    expect(executeCount).toBe(0);
    await expect(fixture.tasks.cancel(analyst, 'cancel-before-run', { reason: '重复取消不得覆盖原原因。' }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_TRANSITION' });
    await expect(fixture.results.get('cancel-before-run')).resolves.toBeUndefined();
    const snapshot = await readTaskSseSnapshot(fixture.tasks, analyst, 'cancel-before-run');
    expect(snapshot).toMatchObject({ terminal: true, event: { task: { status: 'cancelled', completedTrials: 0 } } });
  });

  it('keeps partial progress observable but never marks or persists a cancelled execution as success', async () => {
    const fixture = createFixture({
      execute: async ({ task, reportProgress, isCancellationRequested }) => {
        await reportProgress({ completedTrials: 2, errorCount: 0 });
        await fixture.tasks.cancel(analyst, task.id, { reason: '用户在第 2 次试验后取消。' });
        await expect(isCancellationRequested()).resolves.toBe(true);
      },
    });
    await createTask(fixture.tasks, 'cancel-during-run');

    const run = await fixture.worker.runOnce('worker-1');

    expect(run).toMatchObject({
      status: 'cancelled',
      task: {
        status: 'cancelled',
        completedTrials: 2,
        cancellation: { reason: '用户在第 2 次试验后取消。', requestedBy: analyst.id },
      },
    });
    await expect(fixture.results.get('cancel-during-run')).resolves.toBeUndefined();
    await expect(fixture.queue.get('cancel-during-run')).resolves.toMatchObject({ status: 'cancelled' });
  });

  it('rejects regressive progress while a task remains running', async () => {
    const fixture = createFixture({ execute: async () => undefined });
    await createTask(fixture.tasks, 'monotonic-progress');
    await fixture.tasks.transition(workerPrincipal, 'monotonic-progress', { toStatus: 'running' });
    await fixture.tasks.recordProgress(workerPrincipal, 'monotonic-progress', { completedTrials: 3, errorCount: 1 });

    await expect(fixture.tasks.recordProgress(workerPrincipal, 'monotonic-progress', { completedTrials: 2, errorCount: 1 }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_PROGRESS' });
    await expect(fixture.tasks.recordProgress(workerPrincipal, 'monotonic-progress', { completedTrials: 3, errorCount: 0 }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_PROGRESS' });
    await expect(fixture.tasks.get(analyst, 'monotonic-progress')).resolves.toMatchObject({
      status: 'running', completedTrials: 3, errorCount: 1,
    });
  });

  it('records monotonic progress and persists a fully completed result with the task model lineage', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 2, errorCount: 0 });
        await reportProgress({ completedTrials: 4, errorCount: 1 });
        await reportProgress({ completedTrials: 5, errorCount: 1 });
        await saveResult?.(result(5, 1));
      },
    });
    await createTask(fixture.tasks, 'successful-run');

    const run = await fixture.worker.runOnce('worker-1');

    expect(run).toMatchObject({ status: 'completed', task: { status: 'succeeded', completedTrials: 5, errorCount: 1 } });
    const progress = (await fixture.repository.listAuditEvents({
      taskId: 'successful-run', actions: ['task.progress-recorded'], newestFirst: false,
    })).map((event) => Number(event.data?.completedTrials));
    expect(progress).toEqual([2, 4, 5]);
    await expect(fixture.results.get('successful-run')).resolves.toMatchObject({
      taskId: 'successful-run',
      contractVersion: 'v1',
      model: { id: 'model-lifecycle', version: '7' },
      result: { requestedTrials: 5, completedTrials: 5, calculationErrors: 1 },
    });
    await expect(fixture.tasks.recordProgress(workerPrincipal, 'successful-run', { completedTrials: 4, errorCount: 1 }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_PROGRESS' });
  });

  it('fails with WORKER_RESULT_INVALID when result error totals disagree with recorded task progress', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 5, errorCount: 1 });
        await saveResult?.(result(5, 0));
      },
    });
    await createTask(fixture.tasks, 'invalid-result-errors');

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'failed',
      task: {
        status: 'failed',
        error: {
          code: 'WORKER_RESULT_INVALID',
          message: expect.stringContaining('calculationErrors'),
          retryable: false,
        },
      },
    });
    await expect(fixture.results.get('invalid-result-errors')).resolves.toBeUndefined();
  });

  it('rejects a current result that omits lineage and never persists it', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 5, errorCount: 0 });
        const incomplete = result(5);
        delete incomplete.runId;
        delete incomplete.runConfiguration;
        await saveResult?.(incomplete);
      },
    });
    await createTask(fixture.tasks, 'missing-result-lineage');

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'failed',
      task: {
        status: 'failed',
        error: {
          code: 'INVALID_TASK_INPUT',
          retryable: false,
          message: expect.stringContaining('runId'),
        },
      },
    });
    await expect(fixture.results.get('missing-result-lineage')).resolves.toBeUndefined();
  });

  it('rejects a current result bound to a different model identity', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 5, errorCount: 0 });
        await saveResult?.({ ...result(5), modelId: 'different-model' });
      },
    });
    await createTask(fixture.tasks, 'wrong-result-model');

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'failed',
      task: {
        status: 'failed',
        error: {
          code: 'INVALID_TASK_INPUT',
          retryable: false,
          message: expect.stringContaining('modelId'),
        },
      },
    });
    await expect(fixture.results.get('wrong-result-model')).resolves.toBeUndefined();
  });

  it('deletes a staged result when cancellation wins after the result-store write', async () => {
    const backingStore = new InMemorySimulationResultStore();
    const control: { tasks?: TaskApplicationService } = {};
    const results: SimulationResultStore = {
      get: async (taskId) => await backingStore.get(taskId),
      delete: async (taskId) => await backingStore.delete(taskId),
      put: async (record) => {
        const stored = await backingStore.put(record);
        await control.tasks!.cancel(analyst, record.taskId, { reason: '结果写入时用户取消。' });
        return stored;
      },
    };
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 5, errorCount: 0 });
        await saveResult?.(result(5));
      },
    }, results);
    control.tasks = fixture.tasks;
    await createTask(fixture.tasks, 'cancel-after-result-write');

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'cancelled', task: { status: 'cancelled', completedTrials: 5 },
    });
    await expect(backingStore.get('cancel-after-result-write')).resolves.toBeUndefined();
  });

  it('deletes a staged result when a failure wins after the result-store write', async () => {
    const backingStore = new InMemorySimulationResultStore();
    const control: { tasks?: TaskApplicationService } = {};
    const results: SimulationResultStore = {
      get: async (taskId) => await backingStore.get(taskId),
      delete: async (taskId) => await backingStore.delete(taskId),
      put: async (record) => {
        const stored = await backingStore.put(record);
        await control.tasks!.transition(workerPrincipal, record.taskId, {
          toStatus: 'failed',
          error: { code: 'MODEL_FORMULA_EVALUATION_FAILED', message: '计算结果写入后公式失败。', retryable: false },
        });
        return stored;
      },
    };
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 5, errorCount: 0 });
        await saveResult?.(result(5));
      },
    }, results);
    control.tasks = fixture.tasks;
    await createTask(fixture.tasks, 'failure-after-result-write');

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'skipped', reason: 'terminal-task', task: { status: 'failed' },
    });
    await expect(backingStore.get('failure-after-result-write')).resolves.toBeUndefined();
  });

  it('propagates structured failures and creates distinct retry attempts without mutating the failed task', async () => {
    const fixture = createFixture({
      execute: async () => {
        throw new TaskExecutionFailure({
          code: 'MODEL_FORMULA_EVALUATION_FAILED',
          message: '预测单元格计算失败。',
          retryable: false,
          details: { address: 'Model!D15' },
        });
      },
    });
    await createTask(fixture.tasks, 'failed-run');

    const failed = await fixture.worker.runOnce('worker-1');
    expect(failed).toMatchObject({
      status: 'failed',
      task: { status: 'failed', completedTrials: 0, error: { code: 'MODEL_FORMULA_EVALUATION_FAILED', retryable: false } },
    });
    await expect(fixture.results.get('failed-run')).resolves.toBeUndefined();

    const firstRetry = await fixture.tasks.retry(analyst, 'failed-run', { id: 'failed-run-retry-1' });
    const secondRetry = await fixture.tasks.retry(analyst, 'failed-run', { id: 'failed-run-retry-2' });
    expect(firstRetry).toMatchObject({
      status: 'queued', completedTrials: 0, errorCount: 0,
      lineage: { rootTaskId: 'failed-run', parentTaskId: 'failed-run', attempt: 2 },
    });
    expect(secondRetry.lineage).toMatchObject({ rootTaskId: 'failed-run', parentTaskId: 'failed-run', attempt: 3 });
    await expect(fixture.tasks.get(analyst, 'failed-run')).resolves.toMatchObject({
      status: 'failed', lineage: { rootTaskId: 'failed-run', attempt: 1 },
    });
  });
});
