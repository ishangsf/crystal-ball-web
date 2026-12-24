import { describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import { workbooks } from '../src/fixtures';
import { createInMemoryPlatformPersistence, InMemorySimulationResultStore, InMemoryTaskQueue, InMemoryTaskRepository, OpenModelTaskExecutor, TaskApplicationService, TaskWorkerApplicationService, VersionApplicationService, type JsonObject, type TaskExecutionPort, type TaskServicePrincipal } from './fixtures/legacy';

const designer: TaskServicePrincipal = { id: 'optimization-designer', roles: ['model_designer'] };
const analyst: TaskServicePrincipal = { id: 'optimization-analyst', roles: ['analyst'] };
const system: TaskServicePrincipal = { id: 'optimization-worker', roles: ['system_administrator'] };

async function fixture(options: { overflowingExpectation?: boolean } = {}) {
  const workbook = workbooks[0]!; const runtime = buildRuntimeModel(workbook, workbook.cells);
  const document = createOpenModelDocument(workbook, { sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])), objects: workbook.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) }, new Date('2026-08-30T00:00:00.000Z'));
  if (options.overflowingExpectation) document.model.assumptionDistributions['gjb-rc-a1'] = { type: 'lognormal', location: 0, logMean: 1, logStandardDeviation: 100 };
  const persistence = createInMemoryPlatformPersistence(); const versions = new VersionApplicationService(persistence.projects, persistence.models);
  await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","optimization-designer","optimization-analyst","optimization-worker"] }, entity: { id: 'optimization-project', version: '1' }, data: { name: 'Optimization' } });
  await versions.createModelVersion(designer, { entity: { id: 'optimization-model', version: '1' }, project: { id: 'optimization-project', version: '1' }, data: JSON.parse(JSON.stringify(document)) as JsonObject });
  const queue = new InMemoryTaskQueue(); const repository = new InMemoryTaskRepository(); const tasks = new TaskApplicationService(repository, queue, versions); const results = new InMemorySimulationResultStore();
  const executor = new OpenModelTaskExecutor(versions, system, { batchSize: 1 });
  const worker = (port: TaskExecutionPort = executor) => new TaskWorkerApplicationService(tasks, queue, port, { principal: system, resultStore: results, versions });
  const create = (id: string, algorithm: 'deterministic-grid' | 'deterministic-adaptive', maximumEvaluations: number) => tasks.create(analyst, { id, project: { id: 'optimization-project', version: '1' }, model: { id: 'optimization-model', version: '1' }, randomSeed: 0, requestedTrials: algorithm === 'deterministic-grid' ? 3 : maximumEvaluations, metadata: { computation: { apiVersion: 'v1', kind: 'optimization', algorithm, maximumEvaluations, definition: { id: 'optimization-definition', name: '覆盖率优化', variables: [{ id: 'gjb-rc-d1', name: '覆盖率', values: [0.8, 0.85, 0.9] }], objective: { forecastId: 'gjb-rc-f1', direction: 'minimize' }, constraints: [{ forecastId: 'gjb-rc-f2', operator: 'less-than-or-equal', value: 10 }] } } } });
  return { tasks, results, executor, worker, create };
}

describe('Optimization OpenModel executor/worker contract', () => {
  it.each([['deterministic-grid', 3], ['deterministic-adaptive', 20]] as const)('runs %s against workbook decisions/formulas with honest work-unit progress', async (algorithm, maximumEvaluations) => {
    const f = await fixture(); await f.create(`optimization-${algorithm}`, algorithm, maximumEvaluations);
    await expect(f.worker().runOnce('worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded', completedTrials: maximumEvaluations } });
    const record = await f.results.get(`optimization-${algorithm}`); expect(record).toMatchObject({ computationKind: 'optimization', result: { resultVersion: 'optimization-2.0.0', configuration: { algorithm, maximumEvaluations }, stopped: false } });
    expect(record?.result.evaluatedCombinations).toBe(3); expect(record?.result.evaluations).toHaveLength(3); expect(record?.result.best).not.toBeNull();
  });

  it('cancels after progress and persists no partial best/Pareto result', async () => {
    const f = await fixture(); await f.create('optimization-cancel', 'deterministic-grid', 3); let reports = 0;
    const cancelling: TaskExecutionPort = { execute: async (context) => f.executor.execute({ ...context, reportProgress: async (progress) => { await context.reportProgress(progress); if (++reports === 1) await f.tasks.cancel(analyst, context.task.id, { reason: '用户取消优化。' }); } }) };
    await expect(f.worker(cancelling).runOnce('worker')).resolves.toMatchObject({ status: 'cancelled', task: { status: 'cancelled' } });
    await expect(f.results.get('optimization-cancel')).resolves.toBeUndefined();
  });

  it('failed attempt saves no result and retry uses a new task identity', async () => {
    const f = await fixture(); await f.create('optimization-fail', 'deterministic-grid', 3);
    await expect(f.worker({ execute: async () => { throw new Error('transient'); } }).runOnce('worker')).resolves.toMatchObject({ status: 'failed' });
    await expect(f.results.get('optimization-fail')).resolves.toBeUndefined(); const retry = await f.tasks.retry(analyst, 'optimization-fail');
    expect(retry).toMatchObject({ status: 'queued', lineage: { rootTaskId: 'optimization-fail', attempt: 2 } }); expect(retry.id).not.toBe('optimization-fail');
    await expect(f.worker().runOnce('worker-retry')).resolves.toMatchObject({ status: 'completed', task: { id: retry.id, status: 'succeeded' } });
  });

  it('fails closed when a valid lognormal assumption has a non-finite deterministic expectation', async () => {
    const f = await fixture({ overflowingExpectation: true }); await f.create('optimization-overflow', 'deterministic-grid', 3);
    await expect(f.worker().runOnce('worker-overflow')).resolves.toMatchObject({ status: 'failed', task: { status: 'failed', error: { code: 'MODEL_EXECUTION_FAILED', message: expect.stringContaining('分布期望值不是有限数值'), retryable: false } } });
    await expect(f.results.get('optimization-overflow')).resolves.toBeUndefined();
  });
});
