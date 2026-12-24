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
import { InMemorySimulationResultStore, InMemoryTaskQueue, InMemoryTaskRepository, TaskApplicationService, TaskWorkerApplicationService, type SimulationResultRecord } from './fixtures/legacy';

const project = { id: 'bootstrap-integration-project', version: '1' };
const model = { id: 'bootstrap-integration-model', version: '1' };
const designer = { 'content-type': 'application/json', 'x-principal-id': 'designer', 'x-principal-roles': 'model_designer' };
const analyst = { 'content-type': 'application/json', 'x-principal-id': 'analyst', 'x-principal-roles': 'analyst' };
const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];
afterEach(async () => Promise.all(opened.splice(0).map((item) => closeAppServer(item.server, item.runtime))));

async function setup() {
  const runtime = await createArchiveFixture({ CBW_WORKER_BATCH_SIZE: '2' });
  const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); opened.push({ server, runtime });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification')!;
  const engine = buildRuntimeModel(workbook, workbook.cells);
  const document = createOpenModelDocument(workbook, { sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])), objects: workbook.objects, assumptionDistributions: Object.fromEntries(engine.assumptions.map((item) => [item.id, item.distribution])) }, new Date('2026-08-30T00:00:00.000Z'));
  await fetch(`${base}/api/v1/projects/${project.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","worker-control","worker"] }, apiVersion: 'v1', version: project.version, data: { name: 'p' } }) });
  await fetch(`${base}/api/v1/models/${model.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","worker-control","worker"] }, apiVersion: 'v1', version: model.version, project, data: { document } }) });
  return { runtime, base, forecastId: engine.forecasts[0]!.id, engine };
}
async function create(runtime: TaskRuntime, body: Record<string, unknown>) { return seedTask(runtime, analyst, { apiVersion: 'v1', project, model, ...body }); }

describe('Bootstrap worker/router integration', () => {
  it('uses a persisted succeeded ordinary source, saves complete Bootstrap, and rejects scenario/sensitivity consumers', async () => {
    const app = await setup();
    expect((await create(app.runtime, { id: 'ordinary-source', randomSeed: 999, requestedTrials: 4 })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('w-source')).resolves.toMatchObject({ status: 'completed', task: { id: 'ordinary-source', status: 'succeeded' } });
    const computation = { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId: 'ordinary-source', sourceKind: 'forecast', sourceId: app.forecastId, requestedResamples: 6, sampleSize: 4, seed: 7, statistic: 'mean', confidenceLevel: 0.95, method: 'percentile' };
    expect((await create(app.runtime, { id: 'bootstrap-task', randomSeed: 7, requestedTrials: 6, metadata: { computation } })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('w-bootstrap')).resolves.toMatchObject({ status: 'completed', task: { id: 'bootstrap-task', completedTrials: 6, errorCount: 0 } });
    const response = await fetch(`${app.base}/api/v1/tasks/bootstrap-task/result`, { headers: analyst }); expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { computationKind: 'bootstrap', taskId: 'bootstrap-task', result: { resultVersion: 'bootstrap-1.0.0', completedResamples: 6, failedResamples: 0, sourceRunId: expect.any(String) } } });
    const scenario = await fetch(`${app.base}/api/v1/tasks/bootstrap-task/scenarios`, { method: 'POST', headers: analyst, body: JSON.stringify({ apiVersion: 'v1', definition: { id: 's', name: 's', targetForecastId: app.forecastId, conditions: [{ seriesId: 'source', operator: 'greater-than-or-equal', value: 0 }] } }) });
    const sensitivity = await fetch(`${app.base}/api/v1/tasks/bootstrap-task/sensitivities`, { method: 'POST', headers: analyst, body: JSON.stringify({ apiVersion: 'v1', targetForecastId: app.forecastId }) });
    expect([scenario.status, sensitivity.status]).toEqual([405, 405]);
  });

  it('rejects self-reference and missing/non-succeeded sources without persistence', async () => {
    const app = await setup();
    for (const [id, sourceTaskId] of [['bootstrap-self', 'bootstrap-self'], ['bootstrap-missing', 'missing']] as const) {
      const computation = { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId, sourceKind: 'forecast', sourceId: app.forecastId, requestedResamples: 4, sampleSize: 4, seed: 7, statistic: 'mean', confidenceLevel: 0.95, method: 'percentile' };
      expect((await create(app.runtime, { id, randomSeed: 7, requestedTrials: 4, metadata: { computation } })).ok).toBe(true);
      await expect(app.runtime.runWorkerOnce(`w-${id}`)).resolves.toMatchObject({ status: 'failed', task: { id, error: { code: 'INVALID_TASK_INPUT', retryable: false } } });
      await expect(app.runtime.results.get(id)).resolves.toBeUndefined();
    }
  });

  it('failed Bootstrap retry creates attempt 2/new id and can bind a valid source', async () => {
    const app = await setup();
    const bad = { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId: 'later-source', sourceKind: 'forecast', sourceId: app.forecastId, requestedResamples: 4, sampleSize: 4, seed: 7, statistic: 'mean', confidenceLevel: 0.95, method: 'percentile' };
    await create(app.runtime, { id: 'bootstrap-retry', randomSeed: 7, requestedTrials: 4, metadata: { computation: bad } });
    await app.runtime.runWorkerOnce('w-fail');
    await create(app.runtime, { id: 'later-source', randomSeed: 999, requestedTrials: 4 }); await app.runtime.runWorkerOnce('w-source');
    const retried = await app.runtime.service.retry({ id: 'analyst', roles: ['analyst'] }, 'bootstrap-retry'); expect(retried).toMatchObject({ status: 'queued', lineage: { rootTaskId: 'bootstrap-retry', attempt: 2 } }); expect(retried.id).not.toBe('bootstrap-retry');
    await expect(app.runtime.runWorkerOnce('w-retry')).resolves.toMatchObject({ status: 'completed', task: { id: retried.id } });
  });

  it.each(['two-dimensional', 'bootstrap'] as const)('rejects persisted succeeded %s source kind without saving target', async (kind) => {
    const app = await setup();
    const control = { id: 'worker-control', roles: ['system_administrator'] as const };
    const sourceTask = await app.runtime.service.create({ id: 'analyst', roles: ['analyst'] }, { id: `source-${kind}`, project, model, randomSeed: 999, requestedTrials: 4 });
    await app.runtime.service.transition(control, sourceTask.id, { toStatus: 'running' });
    await app.runtime.service.recordProgress(control, sourceTask.id, { completedTrials: 4, errorCount: 0 });
    await app.runtime.service.transition(control, sourceTask.id, { toStatus: 'succeeded' });
    const ordinary = runSimulation(app.engine, 4, 999);
    const payload = kind === 'two-dimensional'
      ? runTwoDimensionalSimulation(app.engine, { outerTrials: 2, innerTrials: 2, seed: 999, uncertaintyAssumptionIds: [app.engine.assumptions[0]!.id], variabilityAssumptionIds: app.engine.assumptions.slice(1).map((item) => item.id) })
      : runBootstrap(ordinary, { sourceKind: 'forecast', sourceSeriesId: app.forecastId, seed: 7, resamples: 4, sampleSize: 4, statistic: 'mean' });
    await app.runtime.results.put({ contractVersion: 'v1', taskId: sourceTask.id, model, createdAt: '2026-08-30T00:00:00.000Z', computationKind: kind === 'two-dimensional' ? 'two-dimensional-simulation' : 'bootstrap', result: payload } as SimulationResultRecord);
    await expect(app.runtime.runWorkerOnce(`drain-source-${kind}`)).resolves.toMatchObject({ status: 'skipped', taskId: sourceTask.id, reason: 'terminal-task' });
    const computation = { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId: sourceTask.id, sourceKind: 'forecast', sourceId: app.forecastId, requestedResamples: 4, sampleSize: 4, seed: 7, statistic: 'mean', confidenceLevel: 0.95, method: 'percentile' };
    await create(app.runtime, { id: `target-${kind}`, randomSeed: 7, requestedTrials: 4, metadata: { computation } });
    await expect(app.runtime.runWorkerOnce(`w-${kind}`)).resolves.toMatchObject({ status: 'failed', task: { error: { code: 'INVALID_TASK_INPUT' } } });
    await expect(app.runtime.results.get(`target-${kind}`)).resolves.toBeUndefined();
  });

  it.each([
    ['record-model', { recordModel: { id: 'other', version: '1' } }],
    ['count', { trials: 3 }],
    ['seed', { resultSeed: 998 }],
  ] as const)('rejects persisted ordinary source %s mismatch', async (label, mutation) => {
    const app = await setup(); const control = { id: 'worker-control', roles: ['system_administrator'] as const };
    const sourceTask = await app.runtime.service.create({ id: 'analyst', roles: ['analyst'] }, { id: `source-${label}`, project, model, randomSeed: 999, requestedTrials: 4 });
    await app.runtime.service.transition(control, sourceTask.id, { toStatus: 'running' }); await app.runtime.service.recordProgress(control, sourceTask.id, { completedTrials: 4, errorCount: 0 }); await app.runtime.service.transition(control, sourceTask.id, { toStatus: 'succeeded' });
    const trials = 'trials' in mutation ? mutation.trials : 4;
    const resultSeed = 'resultSeed' in mutation ? mutation.resultSeed : 999;
    const recordModel = 'recordModel' in mutation ? mutation.recordModel : model;
    const simulation = runSimulation(app.engine, trials, resultSeed);
    await app.runtime.results.put({ contractVersion: 'v1', taskId: sourceTask.id, model: recordModel, createdAt: '2026-08-30T00:00:00.000Z', result: simulation });
    await expect(app.runtime.runWorkerOnce(`drain-source-${label}`)).resolves.toMatchObject({ status: 'skipped', taskId: sourceTask.id, reason: 'terminal-task' });
    const computation = { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId: sourceTask.id, sourceKind: 'forecast', sourceId: app.forecastId, requestedResamples: 4, sampleSize: 4, seed: 7, statistic: 'mean', confidenceLevel: 0.95, method: 'percentile' };
    await create(app.runtime, { id: `target-${label}`, randomSeed: 7, requestedTrials: 4, metadata: { computation } });
    await expect(app.runtime.runWorkerOnce(`w-${label}`)).resolves.toMatchObject({ status: 'failed', task: { error: { code: 'INVALID_TASK_INPUT' } } });
    await expect(app.runtime.results.get(`target-${label}`)).resolves.toBeUndefined();
  });

  it('TaskWorker cancellation after first progress deletes staged/partial bootstrap result', async () => {
    const queue = new InMemoryTaskQueue(); const repository = new InMemoryTaskRepository(); const results = new InMemorySimulationResultStore();
    const service = new TaskApplicationService(repository, queue, undefined, results); const analystPrincipal = { id: 'analyst', roles: ['analyst'] as const }; const control = { id: 'worker', roles: ['system_administrator'] as const };
    const created = await service.create(analystPrincipal, { id: 'cancel-bootstrap-worker', project, model, randomSeed: 7, requestedTrials: 4, metadata: { computation: { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId: 'ordinary-source', sourceKind: 'forecast', sourceId: 'forecast', requestedResamples: 4, sampleSize: 4, seed: 7, statistic: 'mean', confidenceLevel: 0.95, method: 'percentile' } } });
    const worker = new TaskWorkerApplicationService(service, queue, { execute: async (context) => { await context.reportProgress({ completedTrials: 1, errorCount: 0 }); await service.cancel(analystPrincipal, context.task.id, { reason: 'cancel after first batch' }); } }, { principal: control, resultStore: results });
    await expect(worker.runOnce('cancel-worker')).resolves.toMatchObject({ status: 'cancelled', task: { id: created.id, completedTrials: 1 } });
    await expect(results.get(created.id)).resolves.toBeUndefined();
  });
});
