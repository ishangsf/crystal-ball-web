import { seedTask } from './fixtures/legacy/archive';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import { workbooks } from '../src/fixtures';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture, type TaskRuntime } from './fixtures/legacy/archive';
import { runSimulation } from '../src/engine/simulation';
import { runTwoDimensionalSimulation } from '../src/engine/twoDimensional';
import { runBootstrap } from '../src/engine/bootstrap';
import { analyzeData } from '../src/engine/dataAnalysis';
import { analyzeTornado } from '../src/engine/tornado';
import { InMemorySimulationResultStore, InMemoryTaskQueue, InMemoryTaskRepository, TaskApplicationService, TaskWorkerApplicationService, type SimulationResultRecord } from './fixtures/legacy';

const project = { id: 'tornado-project', version: '1' };
const model = { id: 'tornado-model', version: '1' };
const designer = { 'content-type': 'application/json', 'x-principal-id': 'designer', 'x-principal-roles': 'model_designer' };
const analyst = { 'content-type': 'application/json', 'x-principal-id': 'analyst', 'x-principal-roles': 'analyst' };
const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];
afterEach(async () => Promise.all(opened.splice(0).map((item) => closeAppServer(item.server, item.runtime))));

async function setup() {
  const runtime = await createArchiveFixture({ CBW_WORKER_BATCH_SIZE: '2' });
  const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); opened.push({ server, runtime });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification')!;
  const engine = buildRuntimeModel(workbook, workbook.cells);
  const document = createOpenModelDocument(workbook, { sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])), objects: workbook.objects, assumptionDistributions: Object.fromEntries(engine.assumptions.map((item) => [item.id, item.distribution])) }, new Date('2026-08-30T00:00:00.000Z'));
  await fetch(`${base}/api/v1/projects/${project.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","control","worker"] }, apiVersion: 'v1', version: project.version, data: { name: 'p' } }) });
  await fetch(`${base}/api/v1/models/${model.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","control","worker"] }, apiVersion: 'v1', version: model.version, project, data: { document } }) });
  return { runtime, base, engine };
}
const create = (runtime: TaskRuntime, body: Record<string, unknown>) => seedTask(runtime, analyst, { apiVersion: 'v1', project, model, ...body });

describe('Tornado executor/worker/router integration', () => {
  it('uses only a persisted succeeded ordinary source and saves a complete deterministic result', async () => {
    const app = await setup();
    await create(app.runtime, { id: 'ordinary-source', randomSeed: 999, requestedTrials: 40 });
    await expect(app.runtime.runWorkerOnce('source-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded', completedTrials: 40 } });
    const computation = { apiVersion: 'v1', kind: 'tornado', sourceTaskId: 'ordinary-source', targetForecastId: app.engine.forecasts[0]!.id, lowPercentile: 0.1, highPercentile: 0.9 };
    await create(app.runtime, { id: 'tornado-task', randomSeed: 0, requestedTrials: app.engine.assumptions.length, metadata: { computation } });
    await expect(app.runtime.runWorkerOnce('tornado-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded', completedTrials: app.engine.assumptions.length, errorCount: 0 } });
    const response = await fetch(`${app.base}/api/v1/tasks/tornado-task/result`, { headers: analyst });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { computationKind: 'tornado', taskId: 'tornado-task', result: { resultVersion: expect.stringMatching(/^tornado-/), sourceRunId: expect.any(String), stopped: false, terminationReason: 'completed', processedItems: app.engine.assumptions.length, totalItems: app.engine.assumptions.length } } });
  });

  it.each([['self', 'target-self'], ['missing', 'does-not-exist']] as const)('rejects %s source and persists no result', async (_label, sourceTaskId) => {
    const app = await setup();
    const id = sourceTaskId === 'target-self' ? sourceTaskId : 'target-missing';
    const computation = { apiVersion: 'v1', kind: 'tornado', sourceTaskId, targetForecastId: app.engine.forecasts[0]!.id, lowPercentile: 0.1, highPercentile: 0.9 };
    await create(app.runtime, { id, randomSeed: 0, requestedTrials: app.engine.assumptions.length, metadata: { computation } });
    await expect(app.runtime.runWorkerOnce(`worker-${id}`)).resolves.toMatchObject({ status: 'failed', task: { error: { code: 'INVALID_TASK_INPUT', retryable: false } } });
    await expect(app.runtime.results.get(id)).resolves.toBeUndefined();
  });

  it('retries a failed task under a new identity and succeeds once its ordinary source exists', async () => {
    const app = await setup();
    const computation = { apiVersion: 'v1', kind: 'tornado', sourceTaskId: 'later-source', targetForecastId: app.engine.forecasts[0]!.id, lowPercentile: 0.1, highPercentile: 0.9 };
    await create(app.runtime, { id: 'tornado-retry', randomSeed: 0, requestedTrials: app.engine.assumptions.length, metadata: { computation } });
    await app.runtime.runWorkerOnce('fail-worker');
    await create(app.runtime, { id: 'later-source', randomSeed: 999, requestedTrials: 40 }); await app.runtime.runWorkerOnce('source-worker');
    const retried = await app.runtime.service.retry({ id: 'analyst', roles: ['analyst'] }, 'tornado-retry');
    expect(retried).toMatchObject({ lineage: { rootTaskId: 'tornado-retry', attempt: 2 }, status: 'queued' }); expect(retried.id).not.toBe('tornado-retry');
    await expect(app.runtime.runWorkerOnce('retry-worker')).resolves.toMatchObject({ status: 'completed', task: { id: retried.id, status: 'succeeded' } });
  });

  it.each(['two-dimensional-simulation', 'bootstrap', 'data-analysis', 'tornado'] as const)('rejects persisted succeeded %s source and saves no target', async (kind) => {
    const app = await setup(); const control = { id: 'control', roles: ['system_administrator'] as const };
    const sourceTask = await app.runtime.service.create({ id: 'analyst', roles: ['analyst'] }, { id: `source-${kind}`, project, model, randomSeed: 999, requestedTrials: 4 });
    await app.runtime.service.transition(control, sourceTask.id, { toStatus: 'running' }); await app.runtime.service.recordProgress(control, sourceTask.id, { completedTrials: 4, errorCount: 0 }); await app.runtime.service.transition(control, sourceTask.id, { toStatus: 'succeeded' });
    const ordinary = runSimulation(app.engine, 4, 999); const first = app.engine.assumptions[0]!.id; const rest = app.engine.assumptions.slice(1).map((item) => item.id);
    const payload = kind === 'two-dimensional-simulation'
      ? runTwoDimensionalSimulation(app.engine, { outerTrials: 2, innerTrials: 2, seed: 999, uncertaintyAssumptionIds: [first], variabilityAssumptionIds: rest })
      : kind === 'bootstrap' ? runBootstrap(ordinary, { sourceKind: 'forecast', sourceSeriesId: app.engine.forecasts[0]!.id, resamples: 4, sampleSize: 4, seed: 999, statistic: 'mean' })
        : kind === 'data-analysis' ? analyzeData({ sourceWorkbookId: 'm', sourceWorkbookName: 'm.xlsx', sheet: 'S', range: 'S!A1:A4', hasHeader: false, rowNumbers: [1, 2, 3, 4], columns: [{ id: 'a', name: 'a', address: 'S!A1:A4', values: [1, 2, 3, 4] }] }, { binCount: 2, outlierFenceMultiplier: 1.5 })
          : analyzeTornado(ordinary, { targetForecastId: app.engine.forecasts[0]!.id });
    await app.runtime.results.put({ contractVersion: 'v1', taskId: sourceTask.id, model, createdAt: '2026-08-30T00:00:00.000Z', computationKind: kind, result: payload } as SimulationResultRecord);
    await app.runtime.runWorkerOnce(`drain-${kind}`);
    const computation = { apiVersion: 'v1', kind: 'tornado', sourceTaskId: sourceTask.id, targetForecastId: app.engine.forecasts[0]!.id, lowPercentile: 0.1, highPercentile: 0.9 };
    await create(app.runtime, { id: `target-${kind}`, randomSeed: 0, requestedTrials: app.engine.assumptions.length, metadata: { computation } });
    await expect(app.runtime.runWorkerOnce(`target-worker-${kind}`)).resolves.toMatchObject({ status: 'failed', task: { error: { code: 'INVALID_TASK_INPUT' } } });
    await expect(app.runtime.results.get(`target-${kind}`)).resolves.toBeUndefined();
  });

  it('worker cancellation after first progress persists no staged Tornado result', async () => {
    const queue = new InMemoryTaskQueue(); const repository = new InMemoryTaskRepository(); const results = new InMemorySimulationResultStore();
    const service = new TaskApplicationService(repository, queue, undefined, results); const analystPrincipal = { id: 'analyst', roles: ['analyst'] as const }; const control = { id: 'worker', roles: ['system_administrator'] as const };
    const created = await service.create(analystPrincipal, { id: 'cancel-tornado', project, model, randomSeed: 0, requestedTrials: 3, metadata: { computation: { apiVersion: 'v1', kind: 'tornado', sourceTaskId: 'ordinary', targetForecastId: 'f', lowPercentile: 0.1, highPercentile: 0.9 } } });
    const worker = new TaskWorkerApplicationService(service, queue, { execute: async (context) => { await context.reportProgress({ completedTrials: 1, errorCount: 0 }); await service.cancel(analystPrincipal, context.task.id, { reason: 'cancel after first item' }); } }, { principal: control, resultStore: results });
    await expect(worker.runOnce('cancel-worker')).resolves.toMatchObject({ status: 'cancelled', task: { id: created.id, completedTrials: 1 } });
    await expect(results.get(created.id)).resolves.toBeUndefined();
  });

  it('HTTP GET re-audits the current persisted ordinary source after Tornado persistence', async () => {
    const app = await setup(); await create(app.runtime, { id: 'source-reaudit', randomSeed: 999, requestedTrials: 40 }); await app.runtime.runWorkerOnce('source-worker');
    const computation = { apiVersion: 'v1', kind: 'tornado', sourceTaskId: 'source-reaudit', targetForecastId: app.engine.forecasts[0]!.id, lowPercentile: 0.1, highPercentile: 0.9 };
    await create(app.runtime, { id: 'tornado-reaudit', randomSeed: 0, requestedTrials: app.engine.assumptions.length, metadata: { computation } }); await app.runtime.runWorkerOnce('tornado-worker');
    expect((await fetch(`${app.base}/api/v1/tasks/tornado-reaudit/result`, { headers: analyst })).status).toBe(200);
    const sourceRecord = (await app.runtime.results.get('source-reaudit'))!; const changed = structuredClone(sourceRecord);
    const forecastId = app.engine.forecasts[0]!.id; (changed.result as ReturnType<typeof runSimulation>).forecasts[forecastId]!.values[0]! += 1;
    await app.runtime.results.delete('source-reaudit'); await app.runtime.results.put(changed);
    expect((await fetch(`${app.base}/api/v1/tasks/tornado-reaudit/result`, { headers: analyst })).status).toBe(404);
  });
});
