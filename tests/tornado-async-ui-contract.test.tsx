/** @vitest-environment jsdom */

import './setup';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TornadoAnalysisOptions, TornadoAnalysisResult, TornadoAsyncOptions } from '../src/engine/tornado';
import type { SimulationResult } from '../src/engine/types';
import type { OpenModelDocument } from '../src/model/openModel';

const tornadoHarness = vi.hoisted(() => ({ analyzeAsync: vi.fn() }));

vi.mock('../src/engine/tornado', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/tornado')>();
  return { ...actual, analyzeTornadoAsync: tornadoHarness.analyzeAsync };
});

import App from '../src/App';
import { analyzeTornado } from '../src/engine/tornado';

afterEach(() => cleanup());
beforeEach(() => {
  tornadoHarness.analyzeAsync.mockReset();
});

const tornadoModel: OpenModelDocument = {
  format: 'cbw', schemaVersion: '1.3.0',
  metadata: { id: 'tornado-async-ui', name: '龙卷风异步 UI', createdAt: '2026-08-24T00:00:00.000Z', updatedAt: '2026-08-24T00:00:00.000Z', source: 'native' },
  workbook: {
    fileName: '龙卷风异步 UI.cbw.json', sheets: ['模型'], activeSheet: '模型',
    sheetCells: { 模型: {
      A1: { value: 0.5, kind: 'assumption' },
      A2: { value: 0.5, kind: 'assumption' },
      B1: { value: 0, formula: '=A1-A2', kind: 'forecast' },
    } },
    definedNames: [], mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'positive-input', name: '正向输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'negative-input', name: '反向输入', address: 'A2', kind: 'assumption', sheet: '模型' },
      { id: 'target-output', name: '目标输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'positive-input': { type: 'uniform', minimum: 0, maximum: 1 },
      'negative-input': { type: 'uniform', minimum: 0, maximum: 1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
};

type PendingAnalysis = {
  source: SimulationResult;
  options: TornadoAnalysisOptions;
  asyncOptions: TornadoAsyncOptions;
  resolve: (result: TornadoAnalysisResult) => void;
};

function installDeferredAnalysis(): { pending: () => PendingAnalysis } {
  let current: PendingAnalysis | undefined;
  tornadoHarness.analyzeAsync.mockImplementation((source: SimulationResult, options: TornadoAnalysisOptions, asyncOptions: TornadoAsyncOptions = {}) => new Promise<TornadoAnalysisResult>((resolve) => {
    current = { source, options, asyncOptions, resolve };
    asyncOptions.onProgress?.({ completedItems: 0, totalItems: Object.keys(source.assumptions).length, phase: 'validating', percent: 0 });
  }));
  return {
    pending: () => {
      if (!current) throw new Error('异步龙卷风分析尚未启动。');
      return current;
    },
  };
}

async function completeSimulation() {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([JSON.stringify(tornadoModel)], '龙卷风异步 UI.cbw.json', { type: 'application/json' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(tornadoModel.metadata.id));
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '30');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  return user;
}

async function openTornadoDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
  await user.click(within(tools).getByRole('button', { name: '配置龙卷风图' }));
  return screen.getByRole('dialog', { name: '龙卷风图' });
}

function completedResult(pending: PendingAnalysis) {
  return analyzeTornado(pending.source, pending.options);
}

function cancelledResult(pending: PendingAnalysis): TornadoAnalysisResult {
  const completed = completedResult(pending);
  return {
    ...completed,
    resultVersion: 'tornado-1.1.0',
    items: completed.items.filter((item) => item.modelOrder === 0),
    stopped: true,
    terminationReason: 'cancelled',
    processedItems: 1,
    totalItems: Object.keys(pending.source.assumptions).length,
    diagnostics: [...completed.diagnostics, '异步龙卷风分析已取消；仅保留已处理假设明细，不得作为完成结果、图表或导出依据。'],
  };
}

function expectNoCompletedOutput(scope: HTMLElement | Document = document) {
  expect(within(scope).queryByTestId('tornado-result')).not.toBeInTheDocument();
  expect(within(scope).queryByRole('img', { name: '龙卷风双向影响图' })).not.toBeInTheDocument();
  expect(within(scope).queryByRole('table', { name: '龙卷风影响明细' })).not.toBeInTheDocument();
  expect(scope.querySelector('svg.tornado-chart')).toBeNull();
}

describe('ANA-010 异步龙卷风 UI 合同', () => {
  it('显示真实结构化进度，取消按钮请求假设边界停止并仅保留取消审计', async () => {
    const deferred = installDeferredAnalysis();
    const user = await completeSimulation();
    const dialog = await openTornadoDialog(user);
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));
    await waitFor(() => expect(tornadoHarness.analyzeAsync).toHaveBeenCalledTimes(1));
    const pending = deferred.pending();

    let progress = within(dialog).getByRole('progressbar', { name: '龙卷风分析进度' });
    const state = progress.closest<HTMLElement>('.tornado-state')!;
    expect(state).toHaveAttribute('data-tornado-status', 'running');
    expect(state).toHaveAttribute('data-progress-phase', 'validating');
    expect(state).toHaveAttribute('data-completed-items', '0');
    expect(state).toHaveAttribute('data-total-items', '2');
    expectNoCompletedOutput(dialog);

    act(() => pending.asyncOptions.onProgress?.({ completedItems: 1, totalItems: 2, phase: 'items', percent: 50 }));
    progress = within(dialog).getByRole('progressbar', { name: '龙卷风分析进度' });
    expect(progress).toHaveAttribute('aria-valuenow', '50');
    expect(progress).toHaveAttribute('aria-valuetext', '已处理假设 1 / 2');
    expect(progress.closest('.tornado-state')).toHaveAttribute('data-progress-phase', 'items');

    await user.click(within(dialog).getByRole('button', { name: '取消分析' }));
    expect(pending.asyncOptions.shouldCancel?.()).toBe(true);
    expect(within(dialog).getByText('正在取消龙卷风分析')).toBeInTheDocument();
    act(() => pending.resolve(cancelledResult(pending)));

    const audit = await within(dialog).findByTestId('tornado-cancelled-audit');
    expect(audit).toHaveAttribute('data-tornado-status', 'cancelled');
    expect(audit).toHaveAttribute('data-termination-reason', 'cancelled');
    expect(audit).toHaveAttribute('data-processed-items', '1');
    expect(audit).toHaveAttribute('data-total-items', '2');
    expect(audit.getAttribute('data-analysis-run-id')).toMatch(/^run-.*-tornado$/);
    expect(within(audit).getByRole('region', { name: '已取消龙卷风分析审计' })).toHaveTextContent('1 / 2');
    expectNoCompletedOutput(dialog);
  }, 15_000);

  it('运行中修改分位配置会取消并使旧完成结果失效，禁止陈旧回写', async () => {
    const deferred = installDeferredAnalysis();
    const user = await completeSimulation();
    const dialog = await openTornadoDialog(user);
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));
    await waitFor(() => expect(tornadoHarness.analyzeAsync).toHaveBeenCalledTimes(1));
    const pending = deferred.pending();

    const low = within(dialog).getByRole('spinbutton', { name: '低分位（%）' });
    await user.clear(low);
    await user.type(low, '20');
    expect(pending.asyncOptions.shouldCancel?.()).toBe(true);
    act(() => pending.resolve(completedResult(pending)));
    await act(async () => { await Promise.resolve(); });

    expect(within(dialog).getByRole('heading', { name: '分析说明' })).toBeInTheDocument();
    expect(within(dialog).queryByTestId('tornado-cancelled-audit')).not.toBeInTheDocument();
    expectNoCompletedOutput(dialog);
  }, 15_000);

  it('关闭窗口会取消在途分析，旧 Promise 完成后重新打开也不回写结果', async () => {
    const deferred = installDeferredAnalysis();
    const user = await completeSimulation();
    let dialog = await openTornadoDialog(user);
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));
    await waitFor(() => expect(tornadoHarness.analyzeAsync).toHaveBeenCalledTimes(1));
    const pending = deferred.pending();

    await user.click(within(dialog).getByRole('button', { name: '关闭' }));
    expect(pending.asyncOptions.shouldCancel?.()).toBe(true);
    act(() => pending.resolve(completedResult(pending)));
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('dialog', { name: '龙卷风图' })).not.toBeInTheDocument();

    dialog = await openTornadoDialog(user);
    expect(within(dialog).getByRole('heading', { name: '分析说明' })).toBeInTheDocument();
    expectNoCompletedOutput(dialog);
  }, 15_000);
});
