import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture } from './fixtures/legacy/archive';
import { analyzeRiskGrid, gridBudget, type RiskGridConfig } from '../src/engine/riskGrid';
import { hashModelDocument, hashRuntimeModel } from '../src/engine/lineage';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createTaskApiClient } from '../src/platform/client/taskApi';
import { readRiskHistory } from '../src/platform/client/riskGridTask';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';
import { PostgresSimulationResultStore } from '../src/platform/postgresResultStore';
import { assertResultRecord } from '../src/platform/results';
import { riskInputHash } from '../src/platform/riskGridContract';
import type { WorkbookModel } from '../src/types';

const book: WorkbookModel = {
  id: 'loss', name: '方案损失', category: '测试', file: 'ab.cbw.json', description: '', sheets: ['输入', '结果'], activeSheet: '输入',
  cells: { A1: { value: 0.5 }, B1: { value: 0 }, C1: { value: 1 } },
  objects: [
    { id: 'x', sheet: '输入', address: 'A1', kind: 'assumption', name: 'X' },
    { id: 'y', sheet: '输入', address: 'C1', kind: 'assumption', name: 'Y' },
    { id: 'choice', sheet: '输入', address: 'B1', kind: 'decision', name: '方案', decisionDomain: { lower: 0, upper: 1, step: 1 } },
    { id: 'loss', sheet: '结果', address: 'A1', kind: 'forecast', name: '损失' },
    { id: 'cost', sheet: '结果', address: 'B1', kind: 'forecast', name: '成本' },
  ],
};
const sheetCells = book.sheetCells = { 输入: book.cells, 结果: {
  A1: { formula: "=IF('输入'!B1=0,'输入'!A1^2,0.3)", value: 0.25 },
  B1: { formula: "='输入'!C1*2", value: 2 },
} };
const assumptionDistributions = { x: { type: 'uniform', minimum: 0, maximum: 1 }, y: { type: 'uniform', minimum: 0, maximum: 2 } } as const;
const document = createOpenModelDocument(book, { sheetCells, objects: book.objects, assumptionDistributions,
  correlations: [{ assumptionIds: ['x', 'y'], metric: 'spearman', coefficient: 0.5 }] });
const build = (values: Record<string, number>) => buildRuntimeModel(book, book.cells, assumptionDistributions, values);
const correlation = { ids: ['x', 'y'], matrix: [[1, 0.5], [0.5, 1]], metric: 'spearman' as const, repair: false };
const modelHash = hashRuntimeModel(build({}));
const inputHash = riskInputHash(modelHash, correlation);
const config: Omit<RiskGridConfig, 'correlation'> = {
  definition: { id: 'grid', name: '测试', variables: [{ id: 'choice', name: '方案', values: [0, 1] }], targetForecastId: 'loss' },
  events: [{ forecastId: 'loss', operator: '<=', threshold: 0.35 }, { forecastId: 'cost', operator: '<=', threshold: 3 }],
  seed: 999, reviewSeed: 20261215, trials: 1000, minimumAttainment: 0, objective: 'attainment', direction: 'maximize',
};
const project = { id: 'risk-project', version: '1' }, model = { id: book.id, version: '1' };
const computation = { kind: 'risk-grid', apiVersion: 'v1', config, inputHash };
let close: (() => Promise<void>) | undefined;
afterEach(async () => { vi.restoreAllMocks(); await close?.(); close = undefined; });

async function setup() {
  const runtime = await createArchiveFixture({});
  const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  close = () => closeAppServer(server, runtime);
  const baseUrl = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/v1';
  const api = createTaskApiClient({ baseUrl, getAuthHeaders: () => ({
    'x-principal-id': 'risk-designer', 'x-principal-roles': 'system_administrator',
  }) });
  await api.createProjectVersion(project, { name: 'project' });
  await api.createModelVersion(model, project, { document: JSON.parse(JSON.stringify(document)) });
  const principal = { id: 'risk-designer', roles: ['system_administrator'] as const };
  const seedRisk = (request: { config: typeof config; inputHash: string }) => runtime.service.create(principal, {
    project, model, randomSeed: request.config.seed, requestedTrials: gridBudget(request.config).totalTrials,
    metadata: { computation: JSON.parse(JSON.stringify({ ...computation, ...request })) },
  });
  return { api, runtime, seedRisk, principal };
}

it('入队前拒绝预算、重复种子、非法条件和客户端覆盖矩阵', () => {
  for (const overrides of [{ correlation }, { seed: 5 }, { reviewSeed: config.seed }, { trials: 2000 }, { events: [{}] },
    { events: [null] }, { events: [{ ...config.events[0], extra: true }] }, { objective: 'other' }]) {
    expect(() => parseTaskComputationMetadata({ ...computation, config: { ...config, ...overrides } }, { requestedTrials: 4000, randomSeed: 999 })).toThrow();
  }
});
it('真实 HTTP 双轮结果和离线相同，按任务编号恢复，拒绝串用、伪造和替换版本', async () => {
  const { api, runtime, seedRisk } = await setup();
  const archived = await seedRisk({ config, inputHash });
  expect(await runtime.runWorkerOnce()).toMatchObject({ status: 'completed' });
  const output = (await api.getRiskGridResult(archived.id)).result;
  expect(output?.recommendation).toBe(1);
  const offline = await analyzeRiskGrid({ ...config, correlation }, build);
  expect(output?.search).toEqual(offline?.search);
  expect(output?.review).toEqual(offline?.review);
  const id = output!.taskId;
  const selected = await api.getTask(id);
  expect((await readRiskHistory(api, selected)).result).toEqual(output);
  await expect(readRiskHistory(api, { ...selected, project: { ...project, version: 'wrong' } })).rejects.toThrow('版本');
  await expect(api.getDecisionTableResult(id)).rejects.toThrow();
  await expect(api.getResult(id)).rejects.toThrow();
  await expect(api.getBusinessResult(id)).rejects.toThrow();
  const record = await api.getRiskGridResult(id);
  const db = new PostgresSimulationResultStore({ query: vi.fn().mockResolvedValue({ rows: [{
    task_id: id, model_id: model.id, model_version: model.version, created_at: record.createdAt,
    result_record: JSON.parse(JSON.stringify(output)),
  }] }) });
  expect(await db.get(id)).toEqual(record);
  const bad = structuredClone(record);
  bad.result.recommendation = 0;
  const { payloadHash, ...payload } = bad.result;
  expect(payloadHash).toBeTruthy();
  bad.result.payloadHash = hashModelDocument(payload);
  expect(() => assertResultRecord(bad)).toThrow('推荐');
  vi.spyOn(runtime.results, 'get').mockResolvedValue(bad);
  await expect(api.getRiskGridResult(id)).rejects.toThrow();
}, 30000);
it('锁定版本拒绝越界、步长、未知预测及错误哈希', async () => {
  const { seedRisk } = await setup();
  const request = { inputHash, config };
  await expect(seedRisk({ ...request, inputHash: 'fnv1a64:1111111111111111' })).rejects.toThrow();
  await expect(seedRisk({ ...request, config: { ...config, events: [{ ...config.events[0], forecastId: 'fake' }] } })).rejects.toThrow();
  for (const values of [[0, 2], [0, 0.5]]) {
    const definition = { ...config.definition, variables: [{ ...config.definition.variables[0], values }] };
    await expect(seedRisk({ ...request, config: { ...config, definition } })).rejects.toThrow();
  }
});
it('真实运行中取消，结果仓库没有部分推荐，重试重新验证种子', async () => {
  const { api, runtime, principal, seedRisk } = await setup();
  const task = await seedRisk({ config, inputHash });
  const worker = runtime.runWorkerOnce();
  await vi.waitFor(async () => expect((await api.getTask(task.id)).completedTrials).toBeGreaterThan(0), { interval: 10, timeout: 5000 });
  await runtime.service.cancel(principal, task.id, { reason: '取消回归' });
  expect((await worker).status).toBe('cancelled');
  expect(await runtime.results.get(task.id)).toBeUndefined();
  await expect(api.getRiskGridResult(task.id)).rejects.toThrow();
  await expect(runtime.service.retry(principal, task.id, { randomSeed: 42 })).rejects.toThrow();
  const retry = await runtime.service.retry(principal, task.id);
  expect(retry.id).not.toBe(task.id);
  expect(retry.requestedTrials).toBe(4000);
});

it.each(['p90', 'mean', 'attainment'] as const)('拒绝篡改 %s 优势区间后重算校验值的结果', async objective => {
  const { runtime, seedRisk, api } = await setup();
  const task = await seedRisk({ inputHash, config: { ...config, objective, direction: objective === 'attainment' ? 'maximize' : 'minimize' } });
  expect((await runtime.runWorkerOnce()).status).toBe('completed');
  const record = await api.getRiskGridResult(task.id);
  const comparison = record.result.search.comparisons[0];
  comparison.advantage[1] += 1;
  const { payloadHash, ...payload } = record.result;
  record.result.payloadHash = hashModelDocument(payload);
  expect(record.result.payloadHash).not.toBe(payloadHash);
  expect(() => assertResultRecord(record)).toThrow('区间');
}, 15000);

it('客户端只提供随机决策历史读取', async () => {
  const { api } = await setup();
  expect(api).not.toHaveProperty('createRiskGridTask');
  expect(typeof api.getRiskGridResult).toBe('function');
  expect(await api.listTasks()).toEqual([]);
});
