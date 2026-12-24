// @vitest-environment jsdom
import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument } from '../src/model/openModel';
import { runSimulation } from '../src/engine/simulation';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const api = vi.hoisted(() => ({ getReadiness: vi.fn(async () => ({ status: 'ready' })), getProjectVersion: vi.fn(), listModelVersions: vi.fn(), getModelVersion: vi.fn(), listTasks: vi.fn(), ensureProjectVersion: vi.fn(), ensureModelVersion: vi.fn(), createTask: vi.fn(), watchTask: vi.fn(), getResult: vi.fn(), cancelTask: vi.fn() }));
vi.mock('../src/platform/client/taskApi', async (load) => ({ ...await load<typeof import('../src/platform/client/taskApi')>(), createTaskApiClient: () => api }));
afterEach(() => { cleanup(); vi.clearAllMocks(); delete window.cbwHost; });

describe('审查 F09 已发布模型运行入口', () => {
  it('宿主业务上下文下直接本地运行，不自动发布模型或提交任务', async () => {
    const book = workbooks[0]; const forecast = book.objects.find((item) => item.kind === 'forecast')!;
    const context = { schemaVersion: '1.0' as const, project: { id: 'host-project', version: 'approved-1' }, stage: { id: 'planning', name: '项目策划' }, baseline: { id: 'measures', version: '3' }, indicators: [{ id: 'metric', name: '目标', forecastId: forecast.id, unit: '工时', target: { operator: 'lte' as const, value: 20 } }], sourceRecords: [] };
    window.cbwHost = { workspaceScope: 'org:user', getAccessToken: () => 'token', businessContext: context };
    const user = userEvent.setup(); render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型', exact: true }));
    await user.click(screen.getByRole('button', { name: '开始，蒙特卡洛计算' }));
    await waitFor(() => expect(screen.getAllByText('计算完成').length).toBeGreaterThan(0), { timeout: 8000 });
    for (const fn of Object.values(api)) expect(fn).not.toHaveBeenCalled();
  });

  it('分析人员从库中打开授权版本并完成运行，不尝试写项目或模型版本', async () => {
    const book = workbooks[0];
    const runtime = buildRuntimeModel(book, book.cells);
    const document = createOpenModelDocument(book, { sheetCells: Object.fromEntries(book.sheets.map((sheet) => [sheet, sheet === book.activeSheet ? book.cells : {}])), objects: book.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) }, new Date(0));
    const model = { id: book.id, version: 'approved-1' };
    const project = { id: 'host-project', version: 'baseline-1' };
    api.listModelVersions.mockResolvedValue([{ entity: model, project, data: { document } }]);
    const user = userEvent.setup(); render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型', exact: true }));
    await user.click(screen.getByRole('button', { name: '服务端模型与历史任务' }));
    await user.click(screen.getByRole('button', { name: '查询模型版本' }));
    await user.click(await screen.findByRole('button', { name: '打开版本 approved-1' }));
    await user.click(screen.getByRole('button', { name: '运行偏好，运行设置' }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials); await user.type(trials, '4');
    await user.click(within(preferences).getByRole('button', { name: '确定', exact: true }));
    await user.click(screen.getByRole('button', { name: '开始，蒙特卡洛计算' }));
    await waitFor(() => expect(screen.getAllByText('计算完成').length).toBeGreaterThan(0), { timeout: 8000 });
    expect(api.listModelVersions).toHaveBeenCalledOnce();
    expect(api.createTask).not.toHaveBeenCalled();
    expect(api.getReadiness).not.toHaveBeenCalled();
    expect(api.ensureProjectVersion).not.toHaveBeenCalled();
    expect(api.ensureModelVersion).not.toHaveBeenCalled();
  });

  it.each([false, true])('恢复历史仿真时逐项校验模型和样本，模型哈希冲突 %s', async (tampered) => {
    const book = workbooks[0];
    const runtime = buildRuntimeModel(book, book.cells);
    const document = createOpenModelDocument(book, {
      sheetCells: Object.fromEntries(book.sheets.map(sheet => [sheet, sheet === book.activeSheet ? book.cells : {}])),
      objects: book.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map(item => [item.id, item.distribution])),
    }, new Date(0));
    const model = { id: book.id, version: '1' };
    const project = { id: 'host-project', version: '1' };
    const result = runSimulation(runtime, 4, 999);
    const task = {
      id: 'historical-run', model, project, status: 'succeeded', requestedTrials: 4, completedTrials: 4,
      errorCount: 0, randomSeed: 999, metadata: tampered ? { modelHash: 'mismatch' } : {},
    };
    api.listTasks.mockResolvedValue([task]);
    api.getModelVersion.mockResolvedValue({ entity: model, project, data: { document } });
    api.getResult.mockResolvedValue({ taskId: task.id, model, result });
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: '服务端模型与历史任务' }));
    await user.click(screen.getByRole('button', { name: '查询历史任务' }));
    await user.click(await screen.findByRole('button', { name: /^historical-run/ }));
    expect(await screen.findByText(tampered ? /历史结果与该任务记录不一致/ : /已恢复仿真结果快照/)).toBeInTheDocument();
    expect(api.getResult).toHaveBeenCalledWith(task.id);
    expect(api.createTask).not.toHaveBeenCalled();
    expect(api.ensureModelVersion).not.toHaveBeenCalled();
  });
});
