/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => {
  cleanup();
});

const formulaErrorModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'chart-gate-formula-error',
    name: '图表门禁公式错误模型',
    createdAt: '2026-08-14T00:00:00.000Z',
    updatedAt: '2026-08-14T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: '图表门禁公式错误模型.cbw.json',
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 1, kind: 'assumption' },
        B1: { value: 0, formula: '=1/0', kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'formula-error-input', name: '输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'formula-error-output', name: '错误预测', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'formula-error-input': { type: 'normal', mean: 1, standardDeviation: 0.1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
};

async function openBuiltInModel() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  return user;
}

async function openCompletedChart(direction: 'Above a value' | 'Below a value') {
  const user = await openBuiltInModel();
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '12');
  await user.click(within(preferences).getByRole('tab', { name: /统计/ }));
  await user.click(within(preferences).getByRole('radio', { name: direction === 'Above a value' ? /高于某一值的概率/ : /低于某一值的概率/ }));
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));

  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

async function showStatisticsView(user: ReturnType<typeof userEvent.setup>, chart: HTMLElement) {
  await user.click(within(chart).getByRole('button', { name: '统计量' }));
}

function expectNoPseudoStatistics(chart: HTMLElement) {
  expect(within(chart).queryByRole('table', { name: /统计量表$/ })).not.toBeInTheDocument();
  for (const label of ['有效试验数', '总试验数', '均值', '中位数', '标准差', '方差', '偏度', '峰度']) {
    expect(within(chart).queryByText(label, { exact: true }), `错误状态不应渲染伪统计字段：${label}`).not.toBeInTheDocument();
  }
}

describe('真实结果图表门禁', () => {
  it('尚无计算结果时只显示空状态，不渲染伪统计字段', async () => {
    const user = await openBuiltInModel();
    await user.click(screen.getByRole('button', { name: /查看图表/ }));

    const chart = screen.getByRole('dialog', { name: '图表' });
    expect(within(chart).getByText('尚无计算结果')).toBeInTheDocument();
    expectNoPseudoStatistics(chart);
    expect(chart.querySelector('svg.result-chart')).toBeNull();
  });

  it('单步产生的未完成真实结果只显示继续运行诊断，不渲染数值图或统计表', async () => {
    const user = await openBuiltInModel();
    await user.click(screen.getByRole('button', { name: /单步/ }));

    const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
    expect(within(control).getByRole('region', { name: '运行状态面板' })).toHaveTextContent('1 / 5,000');
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));

    const chart = screen.getByRole('dialog', { name: '图表' });
    await showStatisticsView(user, chart);

    expect(within(chart).getByRole('status')).toHaveTextContent('结果图形数据不可用');
    expect(within(chart).getByText(/当前运行仅完成 1 \/ 5,000 次试验，不能展示数值图形。/)).toBeInTheDocument();
    expect(within(chart).getByText(/请在控制面板中继续运行，或重置后重新启动计算。/)).toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expectNoPseudoStatistics(chart);
  });

  it('真实公式计算错误阻断数值图和统计表，并保留错误运行的中文诊断', async () => {
    const user = userEvent.setup();
    render(<App />);
    const file = new File([JSON.stringify(formulaErrorModel)], '图表门禁公式错误模型.cbw.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('导入开放模型'), file);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('chart-gate-formula-error'));
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '1');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));

    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(within(control).getByRole('status')).toHaveTextContent('失败'), { timeout: 8_000 });
    expect(within(control).getByRole('region', { name: '运行状态面板' })).toHaveTextContent('计算错误1');
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    expect(screen.getByText('运行失败')).toBeInTheDocument();
    expect(document.querySelector('.statusbar')).toHaveTextContent('计算失败');
    expect(screen.queryByText('计算结果可用')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /查看图表/ }));

    const chart = screen.getByRole('dialog', { name: '图表' });
    await showStatisticsView(user, chart);

    expect(within(chart).getByRole('status')).toHaveTextContent('结果图形数据不可用');
    expect(within(chart).getByText(/当前运行出现 1 个计算错误，不能展示数值图形。/)).toBeInTheDocument();
    expect(within(chart).getByText(/请在控制面板中重置后重新启动计算。/)).toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expectNoPseudoStatistics(chart);
  });

  it('启用计算错误时停止后，在批量运行的第一条错误处终止', async () => {
    const user = userEvent.setup();
    render(<App />);
    const file = new File([JSON.stringify(formulaErrorModel)], '批量停止错误模型.cbw.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('导入开放模型'), file);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('chart-gate-formula-error'));
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '25');
    expect(within(preferences).getByRole('checkbox', { name: /出现计算错误时停止/ })).toBeChecked();
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));

    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(within(control).getByRole('status')).toHaveTextContent('失败'), { timeout: 8_000 });
    const status = within(control).getByRole('region', { name: '运行状态面板' });
    expect(within(status).getByRole('progressbar', { name: '试验进度 4%，1 / 25' })).toBeInTheDocument();
    expect(within(status).getByText('计算错误').parentElement).toHaveTextContent('1');
  });
});

describe('真实结果百分位方向', () => {
  it.each([
    ['Above a value', 'above', '高于某个值', (p10: number, p90: number) => expect(p10).toBeGreaterThan(p90)],
    ['Below a value', 'below', '低于某个值', (p10: number, p90: number) => expect(p10).toBeLessThan(p90)],
  ] as const)('%s 配置驱动当前图表的标签、谱系字段与百分位值顺序', async (preference, direction, label, assertOrder) => {
    const { user, chart } = await openCompletedChart(preference);
    const svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(svg).toHaveAttribute('data-result-origin', 'simulation');
    expect(svg).toHaveAttribute('data-chart-contract', 'simulation-forecast');
    expect(svg).toHaveAttribute('data-percentile-direction', direction);
    if (direction === 'above') {
      expect(within(chart).getByText(/高于方向 P10 阈值为.*P90 阈值为/)).toBeInTheDocument();
    } else {
      expect(within(chart).getByText(/第 10 至第 90 百分位区间/)).toBeInTheDocument();
    }

    await user.click(within(chart).getByRole('button', { name: '百分位数' }));
    const table = within(chart).getByRole('table', { name: /百分位数表$/ });
    const p10Row = within(table).getByRole('row', { name: new RegExp(`P10（${label}）`) });
    const p90Row = within(table).getByRole('row', { name: new RegExp(`P90（${label}）`) });
    const p10 = Number(within(p10Row).getByRole('cell').textContent?.replace(/,/g, ''));
    const p90 = Number(within(p90Row).getByRole('cell').textContent?.replace(/,/g, ''));

    expect(Number.isFinite(p10)).toBe(true);
    expect(Number.isFinite(p90)).toBe(true);
    assertOrder(p10, p90);
  });
});
