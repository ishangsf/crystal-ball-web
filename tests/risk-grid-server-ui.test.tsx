// @vitest-environment jsdom
import './setup';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ServerLibrary from '../src/components/ServerLibrary';
import { RiskGridPanel } from '../src/components/RiskGridPanel';
import { hashModelDocument, hashRuntimeModel } from '../src/engine/lineage';
import { analyzeRiskGrid, type RiskGridConfig } from '../src/engine/riskGrid';
import { ENGINE_VERSION } from '../src/engine/simulation';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { TaskApiClient } from '../src/platform/client/taskApi';
import { riskInputHash } from '../src/platform/riskGridContract';
import type { WorkbookModel } from '../src/types';

afterEach(cleanup);
const book: WorkbookModel = {
  id: 'schedule', name: '进度', category: '测试', file: '进度.cbw.json', description: '', sheets: ['计划'], activeSheet: '计划',
  cells: { A1: { value: 0.5 }, B1: { value: 0.1 }, C1: { value: 0.4, formula: '=A1-B1' }, D1: { value: 450, formula: '=449.5+A1' } },
  objects: [
    { id: 'x', sheet: '计划', address: 'A1', kind: 'assumption', name: '输入' },
    { id: 'buffer', sheet: '计划', address: 'B1', kind: 'decision', name: '缓冲率', decisionDomain: { lower: 0, upper: 1 } },
    { id: 'delay', sheet: '计划', address: 'C1', kind: 'forecast', name: '延误', unit: '天' },
    { id: 'finish', sheet: '计划', address: 'D1', kind: 'forecast', name: '工期', unit: '天' },
  ],
};
const assumptions = { x: { type: 'uniform', minimum: 0, maximum: 1 } } as const;
const doc = createOpenModelDocument(book, { objects: book.objects, sheetCells: { 计划: book.cells }, assumptionDistributions: assumptions });
const build = (values: Record<string, number>) => buildRuntimeModel(book, book.cells, assumptions, values);
const modelHash = hashRuntimeModel(build({}));
const inputHash = riskInputHash(modelHash, undefined);
const config: RiskGridConfig = {
  definition: { id: 'grid', name: '方案', targetForecastId: 'delay', variables: [{ id: 'buffer', name: '缓冲率', values: [0.1, 0.1 + 0.05, 0.2] }] },
  seed: 999, reviewSeed: 20261215, trials: 1000, minimumAttainment: 0, objective: 'attainment', direction: 'maximize',
  events: [{ forecastId: 'finish', operator: '<=', threshold: 450 }],
};
const project = { id: 'project', version: '1' }, model = { id: book.id, version: '1' };
const task = { id: 'task_schedule', project, model, randomSeed: config.seed, requestedTrials: 6000, completedTrials: 6000, errorCount: 0,
  status: 'succeeded', metadata: { computation: { apiVersion: 'v1', kind: 'risk-grid', config, inputHash } } };

async function makeApi() {
  const output = await analyzeRiskGrid(config, build);
  const payload = { ...output!, model, inputHash, taskId: task.id, engineVersion: ENGINE_VERSION, createdAt: new Date().toISOString(), runId: 'run-schedule' };
  return {
    listTasks: vi.fn().mockResolvedValue([task, { ...task, status: 'cancelled', id: 'task_cancelled' }, { ...task, id: 'ordinary', metadata: {} }]),
    getTask: vi.fn().mockResolvedValue(task),
    getModelVersion: vi.fn().mockResolvedValue({ entity: model, project, data: { document: doc } }),
    getRiskGridResult: vi.fn().mockResolvedValue({ result: { ...payload, payloadHash: hashModelDocument(payload) } }),
  } as unknown as TaskApiClient;
}

it('从任务列表只读核对结果，不切换模型、不调用普通仿真，区分预测与联合条件', async () => {
  const api = await makeApi();
  const onModel = vi.fn(), onTask = vi.fn();
  render(<ServerLibrary api={api} modelId="another" onModel={onModel} onTask={onTask} />);
  fireEvent.click(screen.getByText('查询历史任务'));
  const select = await screen.findByText(/随机决策 · task_schedule/);
  expect(screen.getByText(/随机决策 · task_cancelled/)).toBeDisabled();
  expect(screen.getAllByText(/查看业务结果/)).toHaveLength(1);
  fireEvent.click(select);
  const view = await screen.findByRole('region', { name: '随机决策两轮结果' });
  expect(view).toHaveTextContent('最大化联合达标率');
  expect(view).toHaveTextContent('均值与 P90 对应「延误 天」');
  expect(view).toHaveTextContent('工期 天 ≤ 450');
  expect(view).toHaveTextContent('目标区间重叠或相接');
  expect(screen.getAllByText('缓冲率=0.15')).toHaveLength(2);
  expect(view).not.toHaveTextContent('0.15000000000000002');
  expect(onTask).not.toHaveBeenCalled();
  expect(onModel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('返回任务列表'));
  expect(screen.getByLabelText('服务端模型标识')).toHaveValue('another');
  expect(screen.queryByRole('table')).toBeNull();
});

it('本地随机决策不提供远程任务恢复入口', () => {
  render(<RiskGridPanel decisions={[book.objects[1]]} forecasts={book.objects.slice(2)} target="delay"
    buildModel={vi.fn()} ranges={{ buffer: { lower: '0.1', upper: '0.2', step: '0.05' } }} />);
  expect(screen.queryByLabelText('服务端任务编号')).toBeNull();
  expect(screen.queryByText('读取历史结果')).toBeNull();
  expect(screen.getByLabelText('初算种子')).toBeEnabled();
});
