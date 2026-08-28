import { describe, expect, it } from 'vitest';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';
import { SIMULATION_RESULT_VERSION } from '../src/engine/lineage';
import {
  InMemorySimulationResultStore,
  InMemoryTaskQueue,
  InMemoryTaskRepository,
  TaskApplicationService,
  TaskWorkerApplicationService,
  type TaskExecutionPort,
  type TaskServicePrincipal,
} from '../src/platform';

const analyst: TaskServicePrincipal = { id: 'gfx-005-analyst', roles: ['analyst'] };
const workerPrincipal: TaskServicePrincipal = { id: 'gfx-005-worker', roles: ['system_administrator'] };

function series(id: string, values: number[], trialIndexes: number[]): SimulationSeries {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    id,
    name: id,
    address: `Model!${id === 'input' ? 'A1' : 'B1'}`,
    values,
    trialIndexes,
    statistics: {
      count: values.length,
      mean,
      median: values[Math.floor(values.length / 2)] ?? Number.NaN,
      minimum: Math.min(...values),
      maximum: Math.max(...values),
      percentiles: {},
    },
    histogram: [],
  };
}

function completeResult(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    resultVersion: SIMULATION_RESULT_VERSION,
    runId: 'run-gfx-005-worker-0001',
    modelHash: 'fnv1a64:0123456789abcdef',
    createdAt: '2026-08-20T00:00:00.000Z',
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    percentileDirection: 'below',
    runConfiguration: {
      requestedTrials: 4,
      seed: 123,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    },
    modelId: 'model-gfx-005-worker',
    modelName: 'GFX-005 Worker 谱系模型',
    seed: 123,
    requestedTrials: 4,
    completedTrials: 4,
    calculationErrors: 1,
    durationMs: 1,
    assumptions: { input: series('input', [10, 20, 40], [0, 1, 3]) },
    forecasts: { output: series('output', [100, 200, 400], [0, 1, 3]) },
    ...overrides,
  };
}

function createFixture(executor: TaskExecutionPort) {
  let milliseconds = Date.parse('2026-08-20T00:00:00.000Z');
  const clock = () => new Date(milliseconds++).toISOString();
  const repository = new InMemoryTaskRepository({ clock });
  const queue = new InMemoryTaskQueue({ clock });
  const tasks = new TaskApplicationService(repository, queue);
  const results = new InMemorySimulationResultStore();
  const worker = new TaskWorkerApplicationService(tasks, queue, executor, {
    principal: workerPrincipal,
    resultStore: results,
    clock,
  });
  return { tasks, results, worker };
}

async function createTask(tasks: TaskApplicationService, id: string) {
  return await tasks.create(analyst, {
    id,
    project: { id: 'project-gfx-005', version: '1' },
    model: { id: 'model-gfx-005-worker', version: '1' },
    randomSeed: 123,
    requestedTrials: 4,
    metadata: {
      sampling: {
        method: 'monte-carlo',
        percentileDirection: 'below',
        useSameRandomNumbers: true,
      },
    },
  });
}

describe('GFX-005 Worker 结果谱系门禁', () => {
  it('完整当前运行谱系和压缩试验映射可由 Worker 持久化为合法结果', async () => {
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 4, errorCount: 1 });
        await saveResult?.(completeResult());
      },
    });
    await createTask(fixture.tasks, 'gfx-005-valid');

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'completed',
      task: { id: 'gfx-005-valid', status: 'succeeded', completedTrials: 4, errorCount: 1 },
    });

    const stored = await fixture.results.get('gfx-005-valid');
    expect(stored).toMatchObject({
      contractVersion: 'v1',
      taskId: 'gfx-005-valid',
      model: { id: 'model-gfx-005-worker', version: '1' },
      result: {
        resultVersion: SIMULATION_RESULT_VERSION,
        runId: 'run-gfx-005-worker-0001',
        modelHash: 'fnv1a64:0123456789abcdef',
        createdAt: '2026-08-20T00:00:00.000Z',
        engineVersion: '0.2.0',
        requestedTrials: 4,
        completedTrials: 4,
        calculationErrors: 1,
        runConfiguration: {
          requestedTrials: 4,
          seed: 123,
          samplingMethod: 'monte-carlo',
          useSameRandomNumbers: true,
          percentileDirection: 'below',
        },
        assumptions: { input: { trialIndexes: [0, 1, 3] } },
        forecasts: { output: { trialIndexes: [0, 1, 3] } },
      },
    });
  });

  it.each([
    ['runId', (result: SimulationResult) => { delete result.runId; }],
    ['resultVersion', (result: SimulationResult) => { delete result.resultVersion; }],
    ['modelHash', (result: SimulationResult) => { result.modelHash = 'not-a-model-hash'; }],
    ['engineVersion', (result: SimulationResult) => { result.engineVersion = ''; }],
    ['createdAt', (result: SimulationResult) => { result.createdAt = 'not-a-timestamp'; }],
    ['runConfiguration', (result: SimulationResult) => { delete result.runConfiguration; }],
  ] as const)('缺失或无效 %s 时 Worker 拒绝写入结果并标记任务失败', async (field, mutate) => {
    const taskId = `gfx-005-invalid-${field}`;
    const invalid = completeResult();
    mutate(invalid);
    const fixture = createFixture({
      execute: async ({ reportProgress, saveResult }) => {
        await reportProgress({ completedTrials: 4, errorCount: 1 });
        await saveResult?.(invalid);
      },
    });
    await createTask(fixture.tasks, taskId);

    await expect(fixture.worker.runOnce('worker-1')).resolves.toMatchObject({
      status: 'failed',
      task: {
        id: taskId,
        status: 'failed',
        error: {
          code: 'INVALID_TASK_INPUT',
          retryable: false,
          message: expect.stringContaining(field),
        },
      },
    });
    await expect(fixture.results.get(taskId)).resolves.toBeUndefined();
  });
});
