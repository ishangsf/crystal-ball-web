/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => cleanup());

const bootstrapUiModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'bootstrap-ui-contract',
    name: 'Bootstrap UI 合同',
    createdAt: '2026-08-21T00:00:00.000Z',
    updatedAt: '2026-08-21T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: 'Bootstrap UI 合同.cbw.json',
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 4, kind: 'assumption' },
        B1: { value: 8, formula: '=A1*2', kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'bootstrap-input', name: '离散输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'bootstrap-output', name: '两倍输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'bootstrap-input': { type: 'discrete-uniform', minimum: 1, maximum: 8, step: 1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
};

async function openBootstrapWithoutResult() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '自助法' }));
  return { user, tools };
}

async function openBootstrapWithCompletedResult() {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(bootstrapUiModel)], 'Bootstrap UI 合同.cbw.json', { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(bootstrapUiModel.metadata.id));

  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '30');
  await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
  const seed = within(preferences).getByRole('spinbutton', { name: '随机种子' });
  await user.clear(seed);
  await user.type(seed, '20260821');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));

  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '自助法' }));
  return { user, tools };
}

function expectNoBootstrapOutput(tools: HTMLElement) {
  expect(within(tools).queryByTestId('bootstrap-result')).not.toBeInTheDocument();
  expect(within(tools).queryByRole('img', { name: 'Bootstrap 统计分布图' })).not.toBeInTheDocument();
  expect(tools.querySelector('svg.bootstrap-chart')).toBeNull();
}

describe('Bootstrap 前端真实结果合同', () => {
  it('没有完成且可追溯的仿真结果时阻断入口且不生成伪结果', async () => {
    const { tools } = await openBootstrapWithoutResult();

    expect(within(tools).getByText('来源不可用')).toBeInTheDocument();
    expect(within(tools).getByRole('alert')).toHaveTextContent('请先完成一次无错误且谱系完整的仿真运行');
    expect(within(tools).getByRole('button', { name: '运行自助法' })).toBeDisabled();
    expect(within(tools).getByRole('heading', { name: '尚未运行自助法' })).toBeInTheDocument();
    expectNoBootstrapOutput(tools);
  });

  it('从当前真实 Forecast 运行显示有限统计、18 箱 SVG 和双重谱系 data-*', async () => {
    const { user, tools } = await openBootstrapWithCompletedResult();
    const resamples = within(tools).getByRole('spinbutton', { name: '重采样次数' });
    const sampleSize = within(tools).getByRole('spinbutton', { name: /^每次样本量/ });
    const seed = within(tools).getByRole('spinbutton', { name: '随机种子' });
    await user.clear(resamples);
    await user.type(resamples, '40');
    await user.clear(sampleSize);
    await user.type(sampleSize, '10');
    await user.clear(seed);
    await user.type(seed, '271828');
    await user.click(within(tools).getByRole('button', { name: '运行自助法' }));

    const result = await within(tools).findByTestId('bootstrap-result');
    const chart = within(result).getByRole('img', { name: 'Bootstrap 统计分布图' });
    const bootstrapRunId = result.getAttribute('data-bootstrap-run-id');
    const sourceRunId = result.getAttribute('data-source-run-id');
    expect(bootstrapRunId).toMatch(/^run-.*-bootstrap$/);
    expect(sourceRunId).toMatch(/^run-/);
    expect(bootstrapRunId).not.toBe(sourceRunId);
    expect(result).toHaveAttribute('data-model-hash', expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/));
    expect(result).toHaveAttribute('data-result-version', 'bootstrap-1.0.0');
    expect(result).toHaveAttribute('data-source-result-version', '1.1.0');
    expect(result).toHaveAttribute('data-engine-version', '0.2.0');
    expect(result).toHaveAttribute('data-source-seed', '20260821');
    expect(result).toHaveAttribute('data-source-requested-trials', '30');
    expect(result).toHaveAttribute('data-source-completed-trials', '30');
    expect(result).toHaveAttribute('data-source-kind', 'forecast');
    expect(result).toHaveAttribute('data-source-id', 'bootstrap-output');
    expect(result).toHaveAttribute('data-source-trial-index-status', 'provided');
    expect(result).toHaveAttribute('data-source-trial-index-count', '30');
    expect(result).toHaveAttribute('data-bootstrap-seed', '271828');
    expect(result).toHaveAttribute('data-sample-size', '10');
    expect(result).toHaveAttribute('data-confidence-level', '0.95');
    expect(result).toHaveAttribute('data-statistic', 'mean');
    expect(result).toHaveAttribute('data-completed-resamples', '40');
    expect(result).toHaveAttribute('data-requested-resamples', '40');
    expect(result).toHaveAttribute('data-failed-resamples', '0');
    expect(result).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(within(result).getByRole('region', { name: 'Bootstrap 运行谱系' })).toBeInTheDocument();
    expect(chart).toHaveAttribute('data-result-origin', 'bootstrap');
    expect(chart).toHaveAttribute('data-bootstrap-run-id', bootstrapRunId);
    expect(chart).toHaveAttribute('data-source-run-id', sourceRunId);
    expect(chart).toHaveAttribute('data-source-seed', '20260821');
    expect(chart).toHaveAttribute('data-source-requested-trials', '30');
    expect(chart).toHaveAttribute('data-source-completed-trials', '30');
    expect(chart).toHaveAttribute('data-source-kind', 'forecast');
    expect(chart).toHaveAttribute('data-source-id', 'bootstrap-output');
    expect(chart).toHaveAttribute('data-source-trial-index-status', 'provided');
    expect(chart).toHaveAttribute('data-source-trial-index-count', '30');
    expect(chart).toHaveAttribute('data-bootstrap-seed', '271828');
    expect(chart).toHaveAttribute('data-sample-size', '10');
    expect(chart).toHaveAttribute('data-confidence-level', '0.95');
    expect(chart).toHaveAttribute('data-statistic', 'mean');
    expect(chart).toHaveAttribute('data-completed-resamples', '40');
    expect(chart).toHaveAttribute('data-failed-resamples', '0');
    expect(chart).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(chart).toHaveAttribute('data-bin-count', '18');
    expect(chart).toHaveAttribute('data-rendered-bin-count', '18');
    expect(chart).toHaveAttribute('data-requested-resamples', '40');
    const bars = chart.querySelectorAll('rect.chart-bar');
    expect(bars).toHaveLength(18);
    expect(Array.from(bars).reduce((total, bar) => total + Number(bar.getAttribute('data-bin-count')), 0)).toBe(40);
    expect(Array.from(bars).every((bar) => ['x', 'y', 'width', 'height'].every((name) => {
      const value = Number(bar.getAttribute(name));
      return Number.isFinite(value) && value >= 0;
    }))).toBe(true);
    expect(result.textContent).not.toMatch(/NaN|Infinity/);
    expect(within(result).getByText(/未采集 Oracle Bootstrap RNG、统计口径或图形黄金，不声明 Oracle 一致/)).toBeInTheDocument();
  });

  it('配置变化立即使旧结果失效，直到基于新配置重新运行', async () => {
    const { user, tools } = await openBootstrapWithCompletedResult();
    const resamples = within(tools).getByRole('spinbutton', { name: '重采样次数' });
    await user.clear(resamples);
    await user.type(resamples, '20');
    await user.click(within(tools).getByRole('button', { name: '运行自助法' }));
    expect(await within(tools).findByTestId('bootstrap-result')).toHaveAttribute('data-completed-resamples', '20');

    const seed = within(tools).getByRole('spinbutton', { name: '随机种子' });
    await user.clear(seed);
    await user.type(seed, '12345');

    expect(within(tools).getByRole('heading', { name: '尚未运行自助法' })).toBeInTheDocument();
    expectNoBootstrapOutput(tools);
  });
});
