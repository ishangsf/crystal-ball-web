import { seedTask } from './fixtures/legacy/archive';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture, type TaskRuntime } from './fixtures/legacy/archive';
import { DECISION_TABLE_RESULT_VERSION, type DecisionTableDefinition } from '../src/engine/decisionTable';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import {
createInMemoryPlatformPersistence,
InMemorySimulationResultStore,
InMemoryTaskQueue,
InMemoryTaskRepository,
OpenModelTaskExecutor,
TaskApplicationService,
TaskWorkerApplicationService,
VersionApplicationService,
type JsonObject,
type TaskExecutionContext,
type TaskExecutionPort,
type TaskServicePrincipal,
} from './fixtures/legacy';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';
import type { WorkbookModel } from '../src/types';

const timestamp = '2026-09-08T00:00:00.000Z';
const project = { id: 'decision-table-project', version: '1' } as const;
const designerHeaders = {
  'content-type': 'application/json',
  'x-principal-id': 'decision-table-designer',
  'x-principal-roles': 'model_designer',
};
const analystHeaders = {
  'content-type': 'application/json',
  'x-principal-id': 'decision-table-analyst',
  'x-principal-roles': 'analyst',
};
const definition: DecisionTableDefinition = {
  id: 'decision-table-definition',
  name: '覆盖率决策表',
  targetForecastId: 'gjb-rc-f1',
  variables: [{ id: 'gjb-rc-d1', name: '变更控制覆盖率', values: [0.8, 0.9] }],
};
const computation = {
  apiVersion: 'v1' as const,
  kind: 'decision-table' as const,
  definition,
  maximumCombinations: 2,
};

const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((item) => closeAppServer(item.server, item.runtime)));
});

describe('决策表服务端 metadata 合同', () => {
  it('接受 seed=0、完整离散积和最大 10,000 组预算', () => {
    expect(parseTaskComputationMetadata(computation, { requestedTrials: 2, randomSeed: 0 })).toEqual(computation);

    const fourCombination = {
      ...computation,
      maximumCombinations: 4,
      definition: {
        ...definition,
        variables: [
          definition.variables[0]!,
          { id: 'gjb-rc-d2', name: '第二决策变量', values: [1, 2] },
        ],
      },
    } as const;
    expect(parseTaskComputationMetadata(fourCombination, { requestedTrials: 4, randomSeed: 0 })).toEqual(fourCombination);
    expect(() => parseTaskComputationMetadata(fourCombination, { requestedTrials: 3, randomSeed: 0 })).toThrow(/requestedTrials/);

    const capped = {
      ...computation,
      maximumCombinations: 20_000,
      definition: { ...definition, variables: [{ ...definition.variables[0]!, values: Array.from({ length: 10_001 }, (_, index) => index) }] },
    };
    expect(() => parseTaskComputationMetadata(capped, { requestedTrials: 10_001, randomSeed: 0 })).toThrow(/上限|10,000/);
  });

  it('拒绝未知键、递归未知键、重复/非有限值、非法计数和非零 seed', () => {
    const invalid: unknown[] = [
      { ...computation, extra: true },
      { ...computation, definition: { ...definition, extra: true } },
      { ...computation, definition: { ...definition, variables: [{ ...definition.variables[0]!, extra: true }] } },
      { ...computation, definition: { ...definition, variables: [{ ...definition.variables[0]!, values: [1, 1] }] } },
      { ...computation, definition: { ...definition, variables: [{ ...definition.variables[0]!, values: [Number.NaN] }] } },
      { ...computation, definition: { ...definition, variables: [{ ...definition.variables[0]!, values: [Number.POSITIVE_INFINITY] }] } },
      { ...computation, maximumCombinations: 0 },
      { ...computation, maximumCombinations: 1.5 },
      { ...computation, maximumCombinations: Number.NaN },
      { ...computation, maximumCombinations: Number.POSITIVE_INFINITY },
    ];
    invalid.forEach((candidate) => expect(() => parseTaskComputationMetadata(candidate, { requestedTrials: 2, randomSeed: 0 })).toThrow());
    expect(() => parseTaskComputationMetadata(computation, { requestedTrials: 2, randomSeed: 1 })).toThrow(/randomSeed/);
  });
});

function modelDocument(workbook: WorkbookModel) {
  const engine = buildRuntimeModel(workbook, workbook.cells);
  const sheetCells = workbook.sheetCells ?? Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}]));
  return createOpenModelDocument(workbook, {
    sheetCells,
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(engine.assumptions.map((item) => [item.id, item.distribution])),
  }, new Date(timestamp));
}

async function setup(workbook: WorkbookModel) {
  const runtime = await createArchiveFixture({ CBW_WORKER_BATCH_SIZE: '1' });
  const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  opened.push({ server, runtime });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const model = { id: workbook.id, version: '1' };
  const projectResponse = await fetch(`${base}/api/v1/projects/${project.id}/versions`, {
    method: 'POST', headers: designerHeaders,
    body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","decision-table-designer","decision-table-analyst","decision-table-worker"] }, apiVersion: 'v1', version: project.version, data: { name: 'Decision Table Regression' } }),
  });
  expect(projectResponse.status).toBe(201);
  const modelResponse = await fetch(`${base}/api/v1/models/${model.id}/versions`, {
    method: 'POST', headers: designerHeaders,
    body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","decision-table-designer","decision-table-analyst","decision-table-worker"] }, apiVersion: 'v1', version: model.version, project, data: { document: modelDocument(workbook) } }),
  });
  expect(modelResponse.status).toBe(201);
  return { runtime, base, model };
}

async function createDecisionTask(runtime: TaskRuntime, model: { id: string; version: string }, id: string, taskDefinition = definition) {
  return await seedTask(runtime, analystHeaders, {
      apiVersion: 'v1', id, project, model, randomSeed: 0,
      requestedTrials: taskDefinition.variables.reduce((total, variable) => total * variable.values.length, 1),
      metadata: { computation: { ...computation, definition: taskDefinition } },
    });
}

function crossSheetWorkbook(formula = "='输入'!B1*3"): WorkbookModel {
  const multiplier = formula.endsWith('*4') ? 4 : 3;
  const value = 2 * multiplier;
  const resultCell = { value, formula, kind: 'forecast' as const };
  return {
    id: `decision-cross-sheet-${multiplier}`,
    name: '跨工作表决策模型', file: 'cross-sheet.xlsx', category: '测试', description: '',
    sheets: ['输入', '结果'], activeSheet: '结果',
    cells: { B1: resultCell },
    sheetCells: { 输入: { B1: { value: 2, kind: 'decision' } }, 结果: { B1: resultCell } },
    objects: [
      { id: 'cross-decision', name: '输入值', kind: 'decision', sheet: '输入', address: 'B1' },
      { id: 'cross-forecast', name: '结果', kind: 'forecast', sheet: '结果', address: 'B1' },
    ],
  };
}

function editedGjbWorkbook(): WorkbookModel {
  const source = workbooks[0]!;
  return {
    ...source,
    name: 'GJB 5000B 编辑公式回归',
    cells: { ...source.cells, C10: { ...source.cells.C10!, value: 80, formula: '=C7*100', kind: 'forecast' }, C11: { ...source.cells.C11!, value: 4, formula: '=C10/20', kind: 'forecast' } },
  };
}

describe('决策表真实 HTTP executor/worker/result 合同', () => {
  it('创建→worker→GET 使用当前 evaluator，并绑定完整运行谱系', async () => {
    const app = await setup(workbooks[0]!);
    const response = await createDecisionTask(app.runtime, app.model, 'decision-table-http');
    expect(response.ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('decision-table-worker')).resolves.toMatchObject({
      status: 'completed', task: { id: 'decision-table-http', status: 'succeeded', requestedTrials: 2, completedTrials: 2, errorCount: 0 },
    });

    const resultResponse = await fetch(`${app.base}/api/v1/tasks/decision-table-http/result`, { headers: analystHeaders });
    expect(resultResponse.status).toBe(200);
    const body = await resultResponse.json() as { result: { computationKind: string; taskId: string; model: unknown; result: Record<string, unknown> } };
    expect(body.result).toMatchObject({ computationKind: 'decision-table', taskId: 'decision-table-http', model: app.model, result: {
      resultVersion: DECISION_TABLE_RESULT_VERSION,
      sourceModelId: app.model.id,
      sourceModelVersion: app.model.version,
      engineVersion: '0.2.0',
      definition,
      totalCombinations: 2,
    } });
    const rows = body.result.result.rows as Array<{ values: Record<string, number>; forecasts: Record<string, number>; targetValue: number }>;
    expect(rows.map((row) => row.values['gjb-rc-d1'])).toEqual([0.8, 0.9]);
    expect(rows[0]!.targetValue).toBeCloseTo(101.76, 8);
    expect(rows[1]!.targetValue).toBeCloseTo(50.88, 8);
    expect(rows.map((row) => row.forecasts['gjb-rc-f1'])).toEqual(rows.map((row) => row.targetValue));
  });

  it('决策对象在非 active sheet 且预测与其同址时仍按所属 sheet 重算', async () => {
    const workbook = crossSheetWorkbook();
    const app = await setup(workbook);
    const crossDefinition: DecisionTableDefinition = {
      id: 'cross-sheet-definition', name: '跨表决策', targetForecastId: 'cross-forecast',
      variables: [{ id: 'cross-decision', name: '输入值', values: [2, 4] }],
    };
    expect((await createDecisionTask(app.runtime, app.model, 'decision-cross-sheet', crossDefinition)).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('cross-sheet-worker')).resolves.toMatchObject({ status: 'completed' });
    const result = await fetch(`${app.base}/api/v1/tasks/decision-cross-sheet/result`, { headers: analystHeaders });
    const body = await result.json() as { result: { result: { rows: Array<{ targetValue: number }> } } };
    expect(body.result.result.rows.map((row) => row.targetValue)).toEqual([6, 12]);
  });

  it('编辑 GJB 预测公式后结果随公式变化，不使用固定模型专用结果', async () => {
    const workbook = editedGjbWorkbook();
    const app = await setup(workbook);
    const editedDefinition: DecisionTableDefinition = { ...definition, id: 'edited-gjb-definition' };
    expect((await createDecisionTask(app.runtime, app.model, 'decision-gjb-edited', editedDefinition)).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('edited-gjb-worker')).resolves.toMatchObject({ status: 'completed' });
    const response = await fetch(`${app.base}/api/v1/tasks/decision-gjb-edited/result`, { headers: analystHeaders });
    const body = await response.json() as { result: { result: { rows: Array<{ targetValue: number }> } } };
    expect(body.result.result.rows.map((row) => row.targetValue)).toEqual([80, 90]);
    expect(body.result.result.rows.map((row) => row.targetValue)).not.toEqual([69.12, 34.56]);
  });

  it.each([
    ['unknown decision object', { ...definition, variables: [{ ...definition.variables[0]!, id: 'missing-decision' }] }],
    ['unknown forecast object', { ...definition, targetForecastId: 'missing-forecast' }],
  ] as const)('unknown model objects fail closed and save no result: %s', async (_label, invalidDefinition) => {
    const app = await setup(workbooks[0]!);
    const response = await createDecisionTask(app.runtime, app.model, `decision-table-${_label.replaceAll(' ', '-')}`, invalidDefinition);
    expect(response.ok).toBe(true);
    const taskId = `decision-table-${_label.replaceAll(' ', '-')}`;
    await expect(app.runtime.runWorkerOnce(`unknown-${_label}`)).resolves.toMatchObject({ status: 'failed', task: { id: taskId, status: 'failed', error: { code: 'INVALID_TASK_INPUT' } } });
    await expect(app.runtime.results.get(taskId)).resolves.toBeUndefined();
  });

  it('首个组合进度后取消时不保存部分决策表结果', async () => {
    const workbook = workbooks[0]!;
    const document = modelDocument(workbook);
    const persistence = createInMemoryPlatformPersistence();
    const versions = new VersionApplicationService(persistence.projects, persistence.models);
    const designer: TaskServicePrincipal = { id: 'decision-table-designer', roles: ['model_designer'] };
    const analyst: TaskServicePrincipal = { id: 'decision-table-analyst', roles: ['analyst'] };
    const workerPrincipal: TaskServicePrincipal = { id: 'decision-table-worker', roles: ['system_administrator'] };
    const model = { id: 'decision-cancel-model', version: '1' };
    const cancelProject = { id: 'decision-cancel-project', version: '1' };
    await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","decision-table-designer","decision-table-analyst","decision-table-worker"] }, entity: cancelProject, data: { name: 'cancel' } });
    await versions.createModelVersion(designer, { entity: model, project: cancelProject, data: { document: JSON.parse(JSON.stringify(document)) as JsonObject } });
    const queue = new InMemoryTaskQueue();
    const repository = new InMemoryTaskRepository();
    const results = new InMemorySimulationResultStore();
    const service = new TaskApplicationService(repository, queue, versions, results);
    const executor = new OpenModelTaskExecutor(versions, workerPrincipal, { batchSize: 1 });
    await service.create(analyst, { id: 'decision-table-cancel', project: cancelProject, model, randomSeed: 0, requestedTrials: 2, metadata: { computation: { ...computation, definition } } });
    let cancelled = false;
    const cancellingExecutor: TaskExecutionPort = {
      execute: async (context: TaskExecutionContext) => executor.execute({
        ...context,
        reportProgress: async (progress) => {
          await context.reportProgress(progress);
          if (!cancelled && progress.completedTrials === 1) {
            cancelled = true;
            await service.cancel(analyst, context.task.id, { reason: '测试取消决策表' });
          }
        },
      }),
    };
    const worker = new TaskWorkerApplicationService(service, queue, cancellingExecutor, { principal: workerPrincipal, resultStore: results, versions });
    await expect(worker.runOnce('decision-table-cancel-worker')).resolves.toMatchObject({ status: 'cancelled', task: { id: 'decision-table-cancel', status: 'cancelled' } });
    await expect(results.get('decision-table-cancel')).resolves.toBeUndefined();
  });

  it.each([
    ['tampered row', (record: Record<string, unknown>) => { const result = record.result as Record<string, unknown>; const rows = result.rows as Array<Record<string, unknown>>; const row = rows[0]!; row.targetValue = Number(row.targetValue) + 1; (row.forecasts as Record<string, unknown>)['gjb-rc-f1'] = row.targetValue; }],
    ['tampered lineage', (record: Record<string, unknown>) => { (record.result as Record<string, unknown>).sourceModelVersion = 'other-version'; }],
  ] as const)('GET rejects stored %s without repairing it', async (_label, mutate) => {
    const app = await setup(workbooks[0]!);
    expect((await createDecisionTask(app.runtime, app.model, `decision-tamper-${_label.replaceAll(' ', '-')}`)).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce(`tamper-${_label}`)).resolves.toMatchObject({ status: 'completed' });
    const store = app.runtime.results as unknown as { records: Map<string, Record<string, unknown>> };
    const original = structuredClone(store.records.get(`decision-tamper-${_label.replaceAll(' ', '-')}`)!);
    mutate(store.records.get(`decision-tamper-${_label.replaceAll(' ', '-')}`)!);
    const response = await fetch(`${app.base}/api/v1/tasks/decision-tamper-${_label.replaceAll(' ', '-')}/result`, { headers: analystHeaders });
    expect(response.status).toBe(404);
    store.records.set(`decision-tamper-${_label.replaceAll(' ', '-')}`, original);
  });

  it('decision-table task is isolated from ordinary scenario analysis endpoints', async () => {
    const app = await setup(workbooks[0]!);
    expect((await createDecisionTask(app.runtime, app.model, 'decision-isolated')).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('isolation-worker')).resolves.toMatchObject({ status: 'completed' });
    const scenario = await fetch(`${app.base}/api/v1/tasks/decision-isolated/scenarios`, {
      method: 'POST', headers: analystHeaders,
      body: JSON.stringify({ apiVersion: 'v1', definition: {
        id: 'ordinary-scenario', name: 'ordinary', targetForecastId: definition.targetForecastId,
        conditions: [{ seriesId: 'gjb-rc-d1', operator: 'greater-than-or-equal', value: 0 }],
      } }),
    });
    expect(scenario.status).toBe(405);
    await expect(scenario.json()).resolves.toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
  });
});
