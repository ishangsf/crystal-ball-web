import { describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import { workbooks } from '../src/fixtures';
import {
createInMemoryPlatformPersistence,InMemorySimulationResultStore,InMemoryTaskQueue,InMemoryTaskRepository,
OpenModelTaskExecutor,TaskApplicationService,TaskWorkerApplicationService,VersionApplicationService,
type JsonObject,type TaskExecutionPort,type TaskServicePrincipal,
} from './fixtures/legacy';

const designer: TaskServicePrincipal = { id: 'designer-2d', roles: ['model_designer'] };
const analyst: TaskServicePrincipal = { id: 'analyst-2d', roles: ['analyst'] };
const workerPrincipal: TaskServicePrincipal = { id: 'worker-2d', roles: ['system_administrator'] };

async function fixture() {
  const workbook = workbooks[0];
  const runtime = buildRuntimeModel(workbook, workbook.cells);
  const document = createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
  }, new Date('2026-08-30T00:00:00.000Z'));
  const persistence = createInMemoryPlatformPersistence();
  const versions = new VersionApplicationService(persistence.projects, persistence.models);
  await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-2d","analyst-2d","worker-2d"] }, entity: { id: 'p2d', version: '1' }, data: { name: 'p' } });
  await versions.createModelVersion(designer, { entity: { id: 'm2d', version: '1' }, project: { id: 'p2d', version: '1' }, data: JSON.parse(JSON.stringify(document)) as JsonObject });
  const queue = new InMemoryTaskQueue();
  const repository = new InMemoryTaskRepository();
  const tasks = new TaskApplicationService(repository, queue, versions);
  const results = new InMemorySimulationResultStore();
  const ids = runtime.assumptions.map((item) => item.id);
  const create = (id: string) => tasks.create(analyst, {
    id, project: { id: 'p2d', version: '1' }, model: { id: 'm2d', version: '1' }, randomSeed: 999, requestedTrials: 6,
    metadata: { computation: { apiVersion: 'v1', kind: 'two-dimensional-simulation', outerTrials: 2, innerTrials: 3, seed: 999, uncertaintyAssumptionIds: [ids[0]!], variabilityAssumptionIds: ids.slice(1), stopOnError: false } },
  });
  const executor = new OpenModelTaskExecutor(versions, workerPrincipal, { batchSize: 1 });
  const worker = (current: TaskExecutionPort = executor) => new TaskWorkerApplicationService(tasks, queue, current, { principal: workerPrincipal, resultStore: results });
  return { tasks, results, create, executor, worker };
}

describe('二维排队 executor/worker', () => {
  it('批次间取消后不持久化部分二维结果', async () => {
    const f = await fixture();
    await f.create('cancel-2d');
    let progressReports = 0;
    const cancelling = { execute: async (context: Parameters<typeof f.executor.execute>[0]) => f.executor.execute({
      ...context,
      reportProgress: async (progress) => {
        await context.reportProgress(progress);
        if (++progressReports === 1) await f.tasks.cancel(analyst, context.task.id, { reason: '用户取消二维任务。' });
      },
    }) };
    await expect(f.worker(cancelling).runOnce('w1')).resolves.toMatchObject({ status: 'cancelled', task: { completedTrials: 1 } });
    await expect(f.results.get('cancel-2d')).resolves.toBeUndefined();
  });

  it('可重试失败重新排队后由真实二维 executor 完整保存，kind 不降级', async () => {
    const f = await fixture();
    await f.create('retry-2d');
    await expect(f.worker({ execute: async () => { throw new Error('transient'); } }).runOnce('w1')).resolves.toMatchObject({ status: 'failed', task: { error: { retryable: true } } });
    const retried = await f.tasks.retry(analyst, 'retry-2d');
    expect(retried).toMatchObject({ status: 'queued', completedTrials: 0, errorCount: 0, lineage: { rootTaskId: 'retry-2d', attempt: 2 } });
    const completed = await f.worker().runOnce('w2');
    expect(completed).toMatchObject({ status: 'completed', task: { id: retried.id, status: 'succeeded', completedTrials: 6 } });
    await expect(f.results.get(retried.id)).resolves.toMatchObject({ computationKind: 'two-dimensional-simulation', result: { resultVersion: '2d-1.0.0', requestedOuterTrials: 2, requestedInnerTrials: 3 } });
  });
});
