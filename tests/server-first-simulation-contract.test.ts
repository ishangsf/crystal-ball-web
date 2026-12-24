import { seedTask } from './fixtures/legacy/archive';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, type OpenModelDocument } from '../src/model/openModel';
import { workbooks } from '../src/fixtures';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture, type TaskRuntime } from './fixtures/legacy/archive';
import { readTaskSseSnapshot } from './fixtures/legacy/taskSse';
import type { SimulationResult } from '../src/engine/types';

const projectReference = { id: 'server-first-project', version: '2026.08' };
const modelReference = { id: 'server-first-model', version: '1.4.0' };
const designerHeaders = {
  'content-type': 'application/json',
  'x-principal-id': 'server-first-designer',
  'x-principal-roles': 'model_designer',
};
const analystHeaders = {
  'content-type': 'application/json',
  'x-principal-id': 'server-first-analyst',
  'x-principal-roles': 'analyst',
};
const workerPrincipal = { id: 'cbw-worker', roles: ['system_administrator'] as const };

const openServers: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];

afterEach(async () => {
  await Promise.all(openServers.splice(0).map(({ server, runtime }) => closeAppServer(server, runtime)));
});

async function startServer() {
  const runtime = await createArchiveFixture({});
  const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  openServers.push({ server, runtime });
  return { runtime, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

function createDocument(formulaOverride?: string): OpenModelDocument {
  const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
  if (!workbook) throw new Error('缺少 GJB 5000B 缺陷密度量化内置模型。');
  const runtime = buildRuntimeModel(workbook, workbook.cells);
  const sheetCells = Object.fromEntries(workbook.sheets.map((sheet) => [
    sheet,
    sheet === workbook.activeSheet ? structuredClone(workbook.cells) : {},
  ]));
  if (formulaOverride) {
    const activeCells = sheetCells[workbook.activeSheet];
    if (!activeCells?.C13) throw new Error('缺少 GJB 预测单元格 C13。');
    activeCells.C13 = { ...activeCells.C13, value: 0, formula: formulaOverride };
  }
  return createOpenModelDocument(workbook, {
    sheetCells,
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
  }, new Date('2026-08-30T00:00:00.000Z'));
}

async function installVersions(baseUrl: string, document = createDocument()) {
  const project = await fetch(`${baseUrl}/api/v1/projects/${projectReference.id}/versions`, {
    method: 'POST', headers: designerHeaders,
    body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","server-first-designer","server-first-analyst","cbw-worker"] }, apiVersion: 'v1', version: projectReference.version, data: { name: '服务端优先项目' } }),
  });
  expect(project.status).toBe(201);
  const model = await fetch(`${baseUrl}/api/v1/models/${modelReference.id}/versions`, {
    method: 'POST', headers: designerHeaders,
    body: JSON.stringify({
      apiVersion: 'v1', version: modelReference.version, project: projectReference,
      data: { document },
    }),
  });
  expect(model.status).toBe(201);
}

async function createTask(runtime: TaskRuntime, id: string, metadata: Record<string, unknown> = {}) {
  return seedTask(runtime, analystHeaders, {
      apiVersion: 'v1', id, project: projectReference, model: modelReference,
      randomSeed: 999, requestedTrials: 4,
      metadata: {
        sampling: {
          method: 'latin-hypercube',
          percentileDirection: 'above',
          useSameRandomNumbers: false,
        },
        ...metadata,
      },
  });
}

function asRecord(value: unknown): Record<string, any> {
  expect(value).toBeTruthy();
  expect(typeof value).toBe('object');
  expect(Array.isArray(value)).toBe(false);
  return value as Record<string, any>;
}

describe('服务端优先仿真闭环', () => {
  it('按项目版本—模型版本—任务—Worker—结果完成真实闭环并保留完整谱系', async () => {
    const app = await startServer();
    await installVersions(app.baseUrl);
    const taskResponse = await createTask(app.runtime, 'server-success');
    expect(taskResponse.ok).toBe(true);
    const taskBody = asRecord(taskResponse);
    expect(taskBody.task).toMatchObject({
      id: 'server-success', status: 'queued', project: projectReference, model: modelReference,
      randomSeed: 999, requestedTrials: 4, completedTrials: 0, errorCount: 0,
      metadata: { sampling: { method: 'latin-hypercube', percentileDirection: 'above', useSameRandomNumbers: false } },
    });

    await expect(app.runtime.runWorkerOnce('server-first-worker')).resolves.toMatchObject({
      status: 'completed', task: { id: 'server-success', status: 'succeeded', completedTrials: 4, errorCount: 0 },
    });

    const resultResponse = await fetch(`${app.baseUrl}/api/v1/tasks/server-success/result`, { headers: analystHeaders });
    expect(resultResponse.status).toBe(200);
    const resultBody = asRecord(await resultResponse.json());
    const record = asRecord(resultBody.result);
    const result = record.result as SimulationResult;
    expect(record).toMatchObject({ taskId: 'server-success', model: modelReference });
    expect(result).toMatchObject({
      samplingVersion: 'pcg32-copula-2',
      resultVersion: '1.1.0',
      runId: expect.stringMatching(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/),
      modelHash: expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/),
      engineVersion: '0.2.0',
      modelId: modelReference.id,
      seed: 999,
      requestedTrials: 4,
      completedTrials: 4,
      calculationErrors: 0,
      samplingMethod: 'latin-hypercube',
      percentileDirection: 'above',
      runConfiguration: {
        requestedTrials: 4,
        seed: 999,
        samplingMethod: 'latin-hypercube',
        useSameRandomNumbers: false,
        percentileDirection: 'above',
      },
    });
    for (const series of Object.values(result.forecasts)) {
      expect(series.values).toHaveLength(4);
      expect(series.trialIndexes).toEqual([0, 1, 2, 3]);
    }

    const targetForecastId = Object.keys(result.forecasts)[0];
    const conditionSeriesId = Object.keys(result.assumptions)[0];
    expect(targetForecastId).toBeTruthy();
    expect(conditionSeriesId).toBeTruthy();
    const definition = {
      id: 'server-success-scenario',
      name: '服务端成功情景',
      targetForecastId: targetForecastId!,
      conditions: [{ seriesId: conditionSeriesId!, operator: 'greater-than-or-equal', value: 0 }],
    } as const;
    const scenarioResponse = await fetch(`${app.baseUrl}/api/v1/tasks/server-success/scenarios`, {
      method: 'POST', headers: analystHeaders,
      body: JSON.stringify({ apiVersion: 'v1', definition }),
    });
    expect(scenarioResponse.status).toBe(405);
    const tasksAfterScenario = await app.runtime.service.list({ id: analystHeaders['x-principal-id']!, roles: ['analyst'] });
    expect(tasksAfterScenario).toHaveLength(1);
    expect(tasksAfterScenario[0]?.id).toBe('server-success');
  });

  it('SSE 游标在断线后只返回新事件，并在终态收敛到最新状态', async () => {
    const app = await startServer();
    await installVersions(app.baseUrl);
    const task = await app.runtime.service.create({ id: analystHeaders['x-principal-id'], roles: ['analyst'] }, {
      id: 'server-sse-reconnect', project: projectReference, model: modelReference, randomSeed: 999, requestedTrials: 4,
    });
    const initial = await readTaskSseSnapshot(app.runtime.service, { id: analystHeaders['x-principal-id'], roles: ['analyst'] }, task.id);
    expect(initial?.event).toMatchObject({ eventType: 'task.snapshot', task: { status: 'queued', completedTrials: 0 } });
    await app.runtime.service.transition(workerPrincipal, task.id, { toStatus: 'running' });
    await app.runtime.service.recordProgress(workerPrincipal, task.id, { completedTrials: 1, errorCount: 0 });
    const disconnected = await readTaskSseSnapshot(app.runtime.service, { id: analystHeaders['x-principal-id'], roles: ['analyst'] }, task.id, initial?.event?.eventId);
    expect(disconnected?.event).toMatchObject({ eventType: 'task.progress', task: { status: 'running', completedTrials: 1 } });
    await app.runtime.service.recordProgress(workerPrincipal, task.id, { completedTrials: 4, errorCount: 0 });
    await app.runtime.service.transition(workerPrincipal, task.id, { toStatus: 'succeeded' });
    const resumed = await readTaskSseSnapshot(app.runtime.service, { id: analystHeaders['x-principal-id'], roles: ['analyst'] }, task.id, disconnected?.event?.eventId);
    expect(resumed).toMatchObject({ terminal: true, event: { eventType: 'task.snapshot', task: { status: 'succeeded', completedTrials: 4 } } });
  });

  it('取消任务后 Worker 不执行且结果端点不提供部分结果', async () => {
    const app = await startServer();
    await installVersions(app.baseUrl);
    const created = await createTask(app.runtime, 'server-cancelled');
    expect(created.ok).toBe(true);
    await app.runtime.service.cancel({ id: analystHeaders['x-principal-id'], roles: ['analyst'] }, 'server-cancelled', { reason: '历史已取消' });
    await expect(app.runtime.runWorkerOnce('server-first-worker')).resolves.toMatchObject({ status: 'idle' });
    const result = await fetch(`${app.baseUrl}/api/v1/tasks/server-cancelled/result`, { headers: analystHeaders });
    expect(result.status).toBe(404);
    await expect(result.json()).resolves.toMatchObject({ error: { message: '任务尚未成功完成，结果不可用。' } });
  });

  it('不能通过 retry 重新执行历史任务', async () => {
    const app = await startServer();
    await installVersions(app.baseUrl, createDocument('=CB.NORMAL(0,1)'));
    expect((await createTask(app.runtime, 'server-failed')).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('server-first-worker')).resolves.toMatchObject({
      status: 'failed', task: { id: 'server-failed', status: 'failed', error: { retryable: false } },
    });
    const retry = await fetch(`${app.baseUrl}/api/v1/tasks/server-failed/retry`, {
      method: 'POST', headers: analystHeaders, body: JSON.stringify({ apiVersion: 'v1', id: 'server-failed-retry' }),
    });
    expect(retry.status).toBe(405);
  });

  it('服务端任务完整传递 stopOnError，首个公式错误后停止而不继续消耗试验', async () => {
    const app = await startServer();
    await installVersions(app.baseUrl, createDocument('=C5/0'));
    expect((await createTask(app.runtime, 'server-stop-on-error', { stopOnError: true })).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('server-first-worker')).resolves.toMatchObject({
      status: 'failed', task: { id: 'server-stop-on-error', status: 'failed', completedTrials: 1, errorCount: 1 },
    });
  });

  it('拒绝未通过 OpenModel 合同校验的模型上传，而不是先持久化再由 Worker 失败', async () => {
    const app = await startServer();
    const project = await fetch(`${app.baseUrl}/api/v1/projects/${projectReference.id}/versions`, {
      method: 'POST', headers: designerHeaders,
      body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","server-first-designer","server-first-analyst","cbw-worker"] }, apiVersion: 'v1', version: projectReference.version, data: { name: '服务端优先项目' } }),
    });
    expect(project.status).toBe(201);
    const invalid = await fetch(`${app.baseUrl}/api/v1/models/${modelReference.id}/versions`, {
      method: 'POST', headers: designerHeaders,
      body: JSON.stringify({ apiVersion: 'v1', version: modelReference.version, project: projectReference, data: { notAnOpenModel: true } }),
    });
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toMatchObject({ error: { message: expect.stringMatching(/模型|OpenModel|cbw/i) } });
  });

  it.each([
    ['modelHash', { modelHash: 'fnv1a64:0000000000000000' }],
    ['resultVersion', { resultVersion: 'legacy-result' }],
    ['engineVersion', { engineVersion: 'legacy-engine' }],
    ['runConfiguration', { runConfiguration: { requestedTrials: 4, seed: 1, samplingMethod: 'latin-hypercube', useSameRandomNumbers: false, percentileDirection: 'above' } }],
  ])('结果端点拒绝篡改的 %s 谱系', async (_field, mutation) => {
    const app = await startServer();
    await installVersions(app.baseUrl);
    expect((await createTask(app.runtime, `server-tamper-${_field}`)).ok).toBe(true);
    await expect(app.runtime.runWorkerOnce('server-first-worker')).resolves.toMatchObject({ status: 'completed' });
    const taskId = `server-tamper-${_field}`;
    const stored = await app.runtime.results.get(taskId);
    expect(stored).toBeDefined();
    await app.runtime.results.delete(taskId);
    await app.runtime.results.put({
      ...stored!,
      result: { ...stored!.result, ...mutation } as SimulationResult,
    });
    const response = await fetch(`${app.baseUrl}/api/v1/tasks/${taskId}/result`, { headers: analystHeaders });
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: { message: '任务结果与当前任务谱系不一致，结果不可用。' } });

    const forecastId = Object.keys(stored!.result.forecasts)[0];
    const assumptionId = Object.keys(stored!.result.assumptions)[0];
    const scenarioResponse = await fetch(`${app.baseUrl}/api/v1/tasks/${taskId}/scenarios`, {
      method: 'POST', headers: analystHeaders,
      body: JSON.stringify({
        apiVersion: 'v1',
        definition: {
          id: `scenario-tamper-${_field}`,
          name: '篡改结果情景',
          targetForecastId: forecastId,
          conditions: [{ seriesId: assumptionId, operator: 'greater-than-or-equal', value: 0 }],
        },
      }),
    });
    expect(scenarioResponse.status).toBe(405);
  });
});
