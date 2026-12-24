import { describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, type OpenModelDocument } from '../src/model/openModel';
import {
InMemoryTaskQueue,
InMemoryTaskRepository,
OpenModelTaskExecutor,
TaskApplicationService,
TaskExecutionFailure,
TaskWorkerApplicationService,
VersionApplicationService,
createInMemoryPlatformPersistence,
InMemorySimulationResultStore,
type JsonObject,
type TaskServicePrincipal,
} from './fixtures/legacy';
import { workbooks } from '../src/fixtures';

const designer: TaskServicePrincipal = { id: 'designer-executor', roles: ['model_designer'] };
const analyst: TaskServicePrincipal = { id: 'analyst-executor', roles: ['analyst'] };
const workerPrincipal: TaskServicePrincipal = { id: 'worker-executor', roles: ['system_administrator'] };

async function createFixture(document: OpenModelDocument = createDocument()) {
  const persistence = createInMemoryPlatformPersistence();
  const versions = new VersionApplicationService(persistence.projects, persistence.models);
  await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-executor","analyst-executor","worker-executor"] },
    entity: { id: 'project-executor', version: '1' },
    data: { name: '执行器回归项目' },
  });
  await versions.createModelVersion(designer, {
    entity: { id: 'model-executor', version: '1' },
    project: { id: 'project-executor', version: '1' },
    data: JSON.parse(JSON.stringify(document)) as JsonObject,
  });
  const queue = new InMemoryTaskQueue();
  const repository = new InMemoryTaskRepository();
  const tasks = new TaskApplicationService(repository, queue, versions);
  const results = new InMemorySimulationResultStore();
  const executor = new OpenModelTaskExecutor(versions, workerPrincipal, { batchSize: 2, heartbeatEveryTrials: 2 });
  const worker = new TaskWorkerApplicationService(tasks, queue, executor, {
    principal: workerPrincipal,
    resultStore: results,
    leaseDurationMs: 30_000,
  });
  return { tasks, worker, versions, queue, results };
}

function createDocument(): OpenModelDocument {
  const workbook = workbooks[0];
  const runtime = buildRuntimeModel(workbook, workbook.cells);
  return createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
  }, new Date('2026-08-12T00:00:00.000Z'));
}

async function createTask(tasks: TaskApplicationService, id: string, requestedTrials = 5) {
  return await tasks.create(analyst, {
    id,
    project: { id: 'project-executor', version: '1' },
    model: { id: 'model-executor', version: '1' },
    randomSeed: 20260812,
    requestedTrials,
  });
}

describe('开放模型任务执行器', () => {
  it('读取版本化 .cbw.json，执行全部试验并由 Worker 确认成功', async () => {
    const fixture = await createFixture();
    await createTask(fixture.tasks, 'task-open-model');

    const result = await fixture.worker.runOnce('worker-executor');
    expect(result).toMatchObject({
      status: 'completed',
      task: { id: 'task-open-model', status: 'succeeded', requestedTrials: 5, completedTrials: 5, errorCount: 0 },
    });
    await expect(fixture.results.get('task-open-model')).resolves.toMatchObject({
      taskId: 'task-open-model',
      result: {
        modelId: 'model-executor',
        requestedTrials: 5,
        completedTrials: 5,
        calculationErrors: 0,
      },
    });
  });

  it('任务取消后停止执行，不会伪造成功状态', async () => {
    const fixture = await createFixture();
    await createTask(fixture.tasks, 'task-cancel-open-model', 20);
    const realExecutor = new OpenModelTaskExecutor(fixture.versions, workerPrincipal, { batchSize: 2 });
    const cancellingExecutor = {
      execute: async (context: Parameters<typeof realExecutor.execute>[0]) => {
        await fixture.tasks.cancel(analyst, context.task.id, { reason: '用户取消计算。' });
        await realExecutor.execute(context);
      },
    };
    const worker = new TaskWorkerApplicationService(
      fixture.tasks,
      fixture.queue,
      cancellingExecutor,
      { principal: workerPrincipal, leaseDurationMs: 30_000 },
    );

    const result = await worker.runOnce('worker-executor');

    expect(result).toMatchObject({ status: 'cancelled', task: { status: 'cancelled', completedTrials: 0 } });
  });

  it('模型包含 Oracle 私有函数时返回结构化不可重试诊断', async () => {
    const document = createDocument();
    const cells = document.workbook.sheetCells.需求影响模型;
    cells.C10 = { ...cells.C10, formula: '=CB.NORMAL(0,1)' };
    const fixture = await createFixture(document);
    await createTask(fixture.tasks, 'task-private-function');

    const result = await fixture.worker.runOnce('worker-executor');

    expect(result).toMatchObject({
      status: 'failed',
      task: {
        status: 'failed',
        error: {
          code: 'MODEL_PRIVATE_FUNCTION_UNSUPPORTED',
          retryable: false,
          details: { functionName: 'CB.NORMAL', address: 'C10', sheet: '需求影响模型' },
        },
      },
    });
  });

  it('公式批次失败前先提交本批进度，随后失败且不持久化部分结果', async () => {
    const document = createDocument();
    const cells = document.workbook.sheetCells.需求影响模型;
    cells.C10 = { ...cells.C10, formula: '=C7/0' };
    const fixture = await createFixture(document);
    await createTask(fixture.tasks, 'task-formula-progress-before-failure', 5);

    const run = await fixture.worker.runOnce('worker-executor');

    expect(run).toMatchObject({
      status: 'failed',
      task: {
        status: 'failed',
        completedTrials: 2,
        errorCount: 2,
        error: { code: 'MODEL_FORMULA_EVALUATION_FAILED', retryable: false },
      },
    });
    await expect(fixture.results.get('task-formula-progress-before-failure')).resolves.toBeUndefined();
  });

  it('缺少模型版本时执行器提供结构化诊断', async () => {
    const fixture = await createFixture();
    const executor = new OpenModelTaskExecutor(fixture.versions, workerPrincipal);
    await expect(executor.execute({
      task: {
        ...(await createTask(fixture.tasks, 'task-missing-model')),
        model: { id: 'missing', version: '1' },
      },
      reportProgress: async () => undefined,
      heartbeat: async () => undefined,
      isCancellationRequested: async () => false,
    })).rejects.toMatchObject({
      diagnostic: { code: 'MODEL_VERSION_NOT_FOUND', retryable: false },
    } satisfies Partial<TaskExecutionFailure>);
  });
});
