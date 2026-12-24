import { seedTask } from './fixtures/legacy/archive';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture, type TaskRuntime } from './fixtures/legacy/archive';
import { analyzeData } from '../src/engine/dataAnalysis';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument } from '../src/model/openModel';
import { extractAnalysisRangeTable } from '../src/model/rangeData';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createTaskApiClient } from '../src/platform/client/taskApi';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';
import { InMemorySimulationResultStore, InMemoryTaskQueue, InMemoryTaskRepository, TaskApplicationService, TaskWorkerApplicationService } from './fixtures/legacy';

const computation = { apiVersion: 'v1', kind: 'data-analysis', sourceWorkbookId: 'm', sourceWorkbookName: 'Book.xlsx', sheet: '数据', range: '数据!A1:B4', sourceHash: 'fnv1a64:0123456789abcdef', hasHeader: true, binCount: 10, outlierFenceMultiplier: 1.5 } as const;

describe('数据分析任务 HTTP/API 合同', () => {
  it('只接受 exact metadata、requestedTrials=1、seed=0 和确定性来源配置', () => {
    expect(parseTaskComputationMetadata(computation, { requestedTrials: 1, randomSeed: 0 })).toEqual(computation);
    for (const candidate of [
      { ...computation, extra: true }, { ...computation, sourceHash: 'bad' }, { ...computation, binCount: 201 },
      { ...computation, outlierFenceMultiplier: Number.NaN }, { ...computation, range: '' },
    ]) expect(() => parseTaskComputationMetadata(candidate, { requestedTrials: 1, randomSeed: 0 })).toThrow();
    expect(() => parseTaskComputationMetadata(computation, { requestedTrials: 2, randomSeed: 0 })).toThrow(/requestedTrials=1/);
    expect(() => parseTaskComputationMetadata(computation, { requestedTrials: 1, randomSeed: 999 })).toThrow(/randomSeed=0/);
  });

  it('client keeps ordinary/2D/bootstrap/data-analysis getters isolated', async () => {
    const result = analyzeData({ sourceWorkbookId: 'm', sourceWorkbookName: 'Book.xlsx', sheet: '数据', range: '数据!A1:A3', hasHeader: true, rowNumbers: [2, 3], columns: [{ id: 'a', name: 'A', address: '数据!A2:A3', values: [1, 2] }] });
    const model = { id: 'm', version: '1' };
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe('GET');
      return json({ apiVersion: 'v1', result: { contractVersion: 'v1', taskId: 'd', model, createdAt: result.createdAt, computationKind: 'data-analysis', result } });
    });
    const client = createTaskApiClient({ fetchImpl });
    expect(client).not.toHaveProperty('createDataAnalysisTask');
    await expect(client.getDataAnalysisResult('d')).resolves.toMatchObject({ computationKind: 'data-analysis' });
    await expect(client.getResult('d')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    await expect(client.getBootstrapResult('d')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    await expect(client.getTwoDimensionalResult('d')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
  });
});

const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];
afterEach(async () => Promise.all(opened.splice(0).map((item) => closeAppServer(item.server, item.runtime))));

describe('数据分析 executor/worker/store/result 集成', () => {
  async function setup() {
    const runtime = await createArchiveFixture({ CBW_WORKER_BATCH_SIZE: '1' });
    const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); opened.push({ server, runtime });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification')!; const engine = buildRuntimeModel(workbook, workbook.cells);
    const document = createOpenModelDocument(workbook, { sheetCells: workbook.sheetCells!, objects: workbook.objects, assumptionDistributions: Object.fromEntries(engine.assumptions.map((item) => [item.id, item.distribution])) }, new Date('2026-08-30T00:00:00.000Z'));
    const project = { id: 'data-analysis-project', version: '1' }; const model = { id: 'data-analysis-model', version: '1' }; const designer = { 'content-type': 'application/json', 'x-principal-id': 'designer', 'x-principal-roles': 'model_designer' }; const analyst = { 'content-type': 'application/json', 'x-principal-id': 'analyst', 'x-principal-roles': 'analyst' };
    await fetch(`${base}/api/v1/projects/${project.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","worker"] }, apiVersion: 'v1', version: project.version, data: {} }) });
    await fetch(`${base}/api/v1/models/${model.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer","worker"] }, apiVersion: 'v1', version: model.version, project, data: { document } }) });
    const range = '项目策划模拟!C5:C11'; const table = extractAnalysisRangeTable(workbook.sheetCells!, range, false)!;
    const expected = analyzeData({ sourceWorkbookId: model.id, sourceWorkbookName: workbook.name, sheet: table.sheet, range: table.range, hasHeader: false, rowNumbers: table.rowNumbers, columns: table.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })) }, { binCount: 5, outlierFenceMultiplier: 1.5 });
    const create = (id: string, sourceHash = expected.sourceHash) => seedTask(runtime, analyst, { apiVersion: 'v1', id, project, model, randomSeed: 0, requestedTrials: 1, metadata: { computation: { apiVersion: 'v1', kind: 'data-analysis', sourceWorkbookId: model.id, sourceWorkbookName: workbook.name, sheet: table.sheet, range, sourceHash, hasHeader: false, binCount: 5, outlierFenceMultiplier: 1.5 } } });
    return { runtime, base, model, analyst, expected, forecastId: engine.forecasts[0]!.id, create };
  }

  it('真实 executor/worker 持久化完整 randomness=none 结果，并拒绝 scenario/sensitivity', async () => {
    const app = await setup(); expect((await app.create('analysis-ok')).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('analysis-worker')).resolves.toMatchObject({ status: 'completed', task: { id: 'analysis-ok', completedTrials: 1, errorCount: 0 } });
    const response = await fetch(`${app.base}/api/v1/tasks/analysis-ok/result`, { headers: app.analyst }); expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: { computationKind: 'data-analysis', taskId: 'analysis-ok', model: app.model, result: { sourceHash: app.expected.sourceHash, randomness: 'none', resultVersion: 'data-analysis-1.0.0' } } });
    const scenario = await fetch(`${app.base}/api/v1/tasks/analysis-ok/scenarios`, { method: 'POST', headers: app.analyst, body: JSON.stringify({ apiVersion: 'v1', definition: { id: 's', name: 's', targetForecastId: app.forecastId, conditions: [{ seriesId: 'source', operator: 'greater-than-or-equal', value: 0 }] } }) });
    const sensitivity = await fetch(`${app.base}/api/v1/tasks/analysis-ok/sensitivities`, { method: 'POST', headers: app.analyst, body: JSON.stringify({ apiVersion: 'v1', targetForecastId: app.forecastId }) });
    expect([scenario.status, sensitivity.status]).toEqual([405, 405]);
  });

  it('sourceHash/区域谱系错配 fail-closed，不保存部分结果；failed retry 使用新任务身份', async () => {
    const app = await setup(); await app.create('analysis-bad', 'fnv1a64:0000000000000000');
    await expect(app.runtime.runWorkerOnce('bad-worker')).resolves.toMatchObject({ status: 'failed', task: { id: 'analysis-bad', error: { code: 'INVALID_TASK_INPUT', retryable: false } } });
    await expect(app.runtime.results.get('analysis-bad')).resolves.toBeUndefined();
    const retry = await app.runtime.service.retry({ id: 'analyst', roles: ['analyst'] }, 'analysis-bad'); expect(retry.id).not.toBe('analysis-bad'); expect(retry.lineage.attempt).toBe(2);
    await expect(app.runtime.runWorkerOnce('retry-worker')).resolves.toMatchObject({ status: 'failed', task: { id: retry.id } }); await expect(app.runtime.results.get(retry.id)).resolves.toBeUndefined();
  });

  it('首个进度后取消时任务 cancelled 且 result store 无部分数据分析结果', async () => {
    const queue = new InMemoryTaskQueue(); const repository = new InMemoryTaskRepository(); const results = new InMemorySimulationResultStore();
    const service = new TaskApplicationService(repository, queue, undefined, results); const analyst = { id: 'analyst', roles: ['analyst'] as const }; const workerPrincipal = { id: 'worker', roles: ['system_administrator'] as const };
    const created = await service.create(analyst, { id: 'cancel-data-analysis', project: { id: 'p', version: '1' }, model: { id: 'm', version: '1' }, randomSeed: 0, requestedTrials: 1, metadata: { computation } });
    const worker = new TaskWorkerApplicationService(service, queue, { execute: async (context) => { await context.reportProgress({ completedTrials: 0, errorCount: 0 }); await service.cancel(analyst, context.task.id, { reason: 'cancel after analysis progress' }); } }, { principal: workerPrincipal, resultStore: results });
    await expect(worker.runOnce('data-analysis-cancel-worker')).resolves.toMatchObject({ status: 'cancelled', task: { id: created.id, status: 'cancelled' } });
    await expect(results.get(created.id)).resolves.toBeUndefined();
  });
});
