import { seedTask } from './fixtures/legacy/archive';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { workbooks } from '../src/fixtures';
import { buildDistributionFittingSeries, distributionFittingSourceHash, fitDistributionsBatch, type DistributionFittingResult } from '../src/engine/fitting';
import { extractAnalysisRangeTable } from '../src/model/rangeData';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture, type TaskRuntime } from './fixtures/legacy/archive';
import { InMemorySimulationResultStore, InMemoryTaskQueue, InMemoryTaskRepository, TaskApplicationService, TaskWorkerApplicationService } from './fixtures/legacy';
import { auditDistributionFittingDeterministicPayload } from '../src/platform/results';

const project = { id: 'fit-project', version: '1' }; const model = { id: workbooks[0]!.id, version: '1' };
const designer = { 'content-type': 'application/json', 'x-principal-id': 'designer', 'x-principal-roles': 'model_designer' }; const analyst = { 'content-type': 'application/json', 'x-principal-id': 'analyst', 'x-principal-roles': 'analyst' };
const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = []; afterEach(async () => Promise.all(opened.splice(0).map((item) => closeAppServer(item.server, item.runtime))));
async function setup(counts?: number[]) {
  const runtime = await createArchiveFixture({ CBW_WORKER_BATCH_SIZE: '2' }); const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); opened.push({ server, runtime }); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const workbook = workbooks[0]!; const sheetCells = Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])); if (counts) {
    sheetCells[workbook.activeSheet] = { ...workbook.cells, Z4: { value: '计数' },
      ...Object.fromEntries(counts.map((value, index) => ['Z' + (index + 5), { value }])) };
  }
  const engine = buildRuntimeModel(workbook, workbook.cells); const document = createOpenModelDocument(workbook, { sheetCells, objects: workbook.objects, assumptionDistributions: Object.fromEntries(engine.assumptions.map((item) => [item.id, item.distribution])) }, new Date('2026-08-30T00:00:00.000Z'));
  await fetch(`${base}/api/v1/projects/${project.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","worker"] }, apiVersion: 'v1', version: project.version, data: { name: 'p' } }) }); await fetch(`${base}/api/v1/models/${model.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","worker"] }, apiVersion: 'v1', version: model.version, project, data: { document } }) });
  const range = counts ? workbook.activeSheet + '!Z4:Z11' : `${workbook.activeSheet}!B4:C11`; const table = extractAnalysisRangeTable(sheetCells, range, false)!; const identity = { workbookId: workbook.id, workbookName: workbook.name, sheet: table.sheet, range: table.range, hasHeader: true }; const series = buildDistributionFittingSeries(table, '列', identity); const sourceHash = distributionFittingSourceHash({ ...identity, orientation: '列' }, series, table);
  return { runtime, base, workbook, range, series, sourceHash };
}
const create = (runtime: TaskRuntime, body: Record<string, unknown>) => seedTask(runtime, analyst, { apiVersion: 'v1', project, model, ...body });

describe('Distribution fitting executor/worker/HTTP', () => {
  it('reconstructs immutable model-version sheetCells, reports per-series progress, persists and isolates result consumers', async () => {
    const app = await setup(); const computation = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: app.workbook.name, sheet: app.workbook.activeSheet, range: app.range, orientation: '列', hasHeader: true, sourceHash: app.sourceHash, candidates: ['normal', 'uniform'], excludeOutliers: false, confidenceLevel: 0.95 };
    expect((await create(app.runtime, { id: 'fit-task', randomSeed: 0, requestedTrials: app.series.length, metadata: { computation } })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('fit-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded', completedTrials: app.series.length, errorCount: 0 } });
    const stored = (await app.runtime.results.get('fit-task'))!; expect(auditDistributionFittingDeterministicPayload(stored.result as never, app.series, computation as never)).toEqual([]);
    const resultResponse = await fetch(`${app.base}/api/v1/tasks/fit-task/result`, { headers: analyst }); expect(resultResponse.status).toBe(200); expect(await resultResponse.json()).toMatchObject({ result: { computationKind: 'distribution-fitting', result: { resultVersion: 'distribution-fitting-1.0.0', source: { sourceHash: app.sourceHash, orientation: '列', seriesCount: app.series.length }, completedSeries: app.series.length, totalSeries: app.series.length, calculationErrors: 0, randomness: 'none' } } });
    const scenario = await fetch(`${app.base}/api/v1/tasks/fit-task/scenarios`, { method: 'POST', headers: analyst, body: JSON.stringify({ apiVersion: 'v1', definition: { id: 'scenario', name: 'scenario', targetForecastId: 'forecast', conditions: [{ seriesId: 'assumption', operator: 'greater-than-or-equal', value: 0 }] } }) });
    const sensitivity = await fetch(`${app.base}/api/v1/tasks/fit-task/sensitivities`, { method: 'POST', headers: analyst, body: JSON.stringify({ apiVersion: 'v1', targetForecastId: 'forecast' }) });
    expect([scenario.status, sensitivity.status]).toEqual([405, 405]);
  });

  it('五种新增分布通过正式 HTTP 工作进程计算，修改参数后复核失败', async () => {
    const app = await setup([1, 2, 2, 2, 3, 3, 10]);
    const computation = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: app.workbook.name,
      sheet: app.workbook.activeSheet, range: app.range, orientation: '列', hasHeader: true, sourceHash: app.sourceHash,
      candidates: ['gamma', 'beta-pert', 'negative-binomial', 'student-t', 'logistic'], excludeOutliers: false, confidenceLevel: 0.95 };
    expect((await create(app.runtime, { id: 'continuous-fit', randomSeed: 0, requestedTrials: 1, metadata: { computation } })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('fit-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded' } });
    const response = await fetch(app.base + '/api/v1/tasks/continuous-fit/result', { headers: analyst });
    expect(response.status).toBe(200);
    const result: DistributionFittingResult = (await response.json()).result.result;
    expect(result.engineVersion).toBe('0.2.4');
    expect(result.series[0].results.map(fit => fit.id).sort()).toEqual(['beta-pert', 'gamma', 'logistic', 'negative-binomial', 'student-t']);
    expect(auditDistributionFittingDeterministicPayload(result, app.series, result.configuration)).toEqual([]);
    result.series[0].results[0].parameters[1] += 0.1;
    expect(auditDistributionFittingDeterministicPayload(result, app.series, result.configuration)).not.toEqual([]);
  });

  it('正式服务端固定超几何抽样设计，拒绝多余字段、缺失参数和结果篡改', async () => {
    const app = await setup([1, 2, 3, 4, 1, 2, 3]);
    const candidates = ['geometric', 'hypergeometric', 'pareto', 'maximum-extreme', 'minimum-extreme'];
    const input = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: app.workbook.name,
      sheet: app.workbook.activeSheet, range: app.range, orientation: '列', hasHeader: true, sourceHash: app.sourceHash,
      candidates, excludeOutliers: false, confidenceLevel: 0.95 };
    const submit = (id: string, options: object) => create(app.runtime, { id, randomSeed: 0, requestedTrials: 1, metadata: { computation: { ...input, ...options } } });
    const hypergeometric = { trials: 5, population: 20 };
    const invalid = [{}, { hypergeometric: null }, { hypergeometric: { trials: 5, population: 5 } },
      { hypergeometric: { ...hypergeometric, successes: 3 } }, { candidates: ['geometric'], hypergeometric }];
    for (const [i, options] of invalid.entries()) expect((await submit('bad-design-' + i, options)).ok).toBe(false);
    expect((await submit('standard-fit', { hypergeometric })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('fit-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded' } });
    const response = await fetch(app.base + '/api/v1/tasks/standard-fit/result', { headers: analyst });
    expect(response.status).toBe(200);
    const result: DistributionFittingResult = (await response.json()).result.result;
    expect(result.configuration.hypergeometric).toEqual(hypergeometric);
    expect(result.series[0].results.map(fit => fit.id).sort()).toEqual([...candidates].sort());
    expect(auditDistributionFittingDeterministicPayload(result, app.series, result.configuration)).toEqual([]);
    result.series[0].results.find(fit => fit.id === 'hypergeometric')!.parameters[2] = 21;
    expect(auditDistributionFittingDeterministicPayload(result, app.series, result.configuration)).not.toEqual([]);
  });

  it('二项拟合经 HTTP 校验配置和源数据，保留异常值剔除计数及复核参数', async () => {
    const app = await setup([1, 2, 2, 2, 3, 3, 10]);
    const input = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: app.workbook.name,
      sheet: app.workbook.activeSheet, range: app.range, orientation: '列', hasHeader: true, sourceHash: app.sourceHash,
      candidates: ['binomial'], excludeOutliers: true, confidenceLevel: 0.95 };
    const submit = (id: string, config: object) => create(app.runtime, { id, randomSeed: 0, requestedTrials: 1, metadata: { computation: { ...input, ...config } } });
    for (const [index, config] of [{}, { binomialTrials: null }, { binomialTrials: 2.5 }, { binomialTrials: 100001 }, { candidates: ['normal'], binomialTrials: 10 }].entries()) {
      expect((await submit('invalid-fit-' + index, config)).ok).toBe(false);
    }
    expect((await submit('fit-binomial', { binomialTrials: 10 })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('fit-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded' } });
    const response = await fetch(app.base + '/api/v1/tasks/fit-binomial/result', { headers: analyst });
    expect(response.status).toBe(200);
    const result: DistributionFittingResult = (await response.json()).result.result;
    expect(result.configuration.binomialTrials).toBe(10);
    expect(result.series[0].results[0]).toMatchObject({ id: 'binomial', parameters: [10, 13 / 60], sampleCount: 6, excludedCount: 1 });
    expect(auditDistributionFittingDeterministicPayload(result, app.series, result.configuration)).toEqual([]);
    expect(auditDistributionFittingDeterministicPayload(result, app.series, { ...result.configuration, binomialTrials: 20 })).not.toEqual([]);
  });

  it('wrong raw source hash fails closed and retry creates a distinct attempt without partial result', async () => {
    const app = await setup(); const computation = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: app.workbook.name, sheet: app.workbook.activeSheet, range: app.range, orientation: '列', hasHeader: true, sourceHash: 'fnv1a64:0000000000000000', candidates: ['normal'], excludeOutliers: false, confidenceLevel: 0.95 };
    await create(app.runtime, { id: 'fit-bad', randomSeed: 0, requestedTrials: app.series.length, metadata: { computation } }); await expect(app.runtime.runWorkerOnce('fit-bad-worker')).resolves.toMatchObject({ status: 'failed', task: { error: { code: 'INVALID_TASK_INPUT' } } }); await expect(app.runtime.results.get('fit-bad')).resolves.toBeUndefined();
    const retried = await app.runtime.service.retry({ id: 'analyst', roles: ['analyst'] }, 'fit-bad'); expect(retried).toMatchObject({ lineage: { rootTaskId: 'fit-bad', attempt: 2 }, status: 'queued' }); expect(retried.id).not.toBe('fit-bad');
  });

  it('worker cancellation after first series persists no partial fitting result', async () => {
    const queue = new InMemoryTaskQueue(); const repository = new InMemoryTaskRepository(); const results = new InMemorySimulationResultStore(); const service = new TaskApplicationService(repository, queue, undefined, results); const analystPrincipal = { id: 'analyst', roles: ['analyst'] as const }; const control = { id: 'worker', roles: ['system_administrator'] as const };
    const created = await service.create(analystPrincipal, { id: 'cancel-fit', project, model, randomSeed: 0, requestedTrials: 2, metadata: { computation: { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: 'Book.xlsx', sheet: 'S', range: 'S!A1:B4', orientation: '列', hasHeader: true, sourceHash: 'fnv1a64:0123456789abcdef', candidates: ['normal'], excludeOutliers: false, confidenceLevel: 0.95 } } });
    const worker = new TaskWorkerApplicationService(service, queue, { execute: async (context) => { await context.reportProgress({ completedTrials: 1, errorCount: 0 }); await service.cancel(analystPrincipal, context.task.id, { reason: 'cancel after first series' }); } }, { principal: control, resultStore: results }); await expect(worker.runOnce('cancel-worker')).resolves.toMatchObject({ status: 'cancelled', task: { id: created.id, completedTrials: 1 } }); await expect(results.get(created.id)).resolves.toBeUndefined();
  });

  it('worker without versions port rejects even a structurally valid fitting payload and saves no partial result', async () => {
    const queue = new InMemoryTaskQueue(); const repository = new InMemoryTaskRepository(); const results = new InMemorySimulationResultStore(); const service = new TaskApplicationService(repository, queue, undefined, results); const analystPrincipal = { id: 'analyst', roles: ['analyst'] as const }; const control = { id: 'worker', roles: ['system_administrator'] as const };
    const sourceHash = 'fnv1a64:0123456789abcdef'; const computation = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: model.id, sourceWorkbookName: 'Book.xlsx', sheet: 'S', range: 'S!A1:A4', orientation: '列', hasHeader: true, sourceHash, candidates: ['normal'], excludeOutliers: false, confidenceLevel: 0.95 } as const;
    const created = await service.create(analystPrincipal, { id: 'fit-no-versions', project, model, randomSeed: 0, requestedTrials: 1, metadata: { computation } });
    const series = [{ id: 'fit-column-A', name: 'A', values: [1, 2, 3], source: { workbookId: model.id, sheet: 'S', range: 'S!A1:A4', seriesId: 'column-A' } }];
    const payload: DistributionFittingResult = { resultVersion: 'distribution-fitting-1.0.0', fittingRunId: 'run-0123456789abcdef-0001-fit', modelId: model.id, modelVersion: model.version!, source: { workbookId: model.id, workbookName: 'Book.xlsx', sheet: 'S', range: 'S!A1:A4', orientation: '列', hasHeader: true, sourceHash, seriesCount: 1 }, configuration: { candidates: ['normal'], excludeOutliers: false, confidenceLevel: 0.95 }, createdAt: '2026-08-30T00:00:00.000Z', engineVersion: '0.2.0', randomness: 'none', completedSeries: 1, totalSeries: 1, calculationErrors: 0, series: fitDistributionsBatch(series, ['normal'], false, 0.95), diagnostics: ['自主拟合'] };
    const worker = new TaskWorkerApplicationService(service, queue, { execute: async (context) => { await context.reportProgress({ completedTrials: 1, errorCount: 0 }); await context.saveResult?.(payload); } }, { principal: control, resultStore: results });
    await expect(worker.runOnce('no-version-worker')).resolves.toMatchObject({ status: 'failed', task: { id: created.id, error: { code: 'INVALID_TASK_INPUT' } } }); await expect(results.get(created.id)).resolves.toBeUndefined();
  });
});
