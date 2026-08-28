/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App, { PredictorTrendWorkspace } from '../src/App';
import { exportStandardXlsx } from '../src/io/standardXlsx';
import { forecastTimeSeries, type PredictorResult } from '../src/engine/timeSeries';

afterEach(() => {
  cleanup();
});

async function openPredictorWithPeriods(title: string, periods: Array<string | number>, values: number[]) {
  const user = userEvent.setup();
  render(createElement(App));
  const cells: Record<string, { value: string | number }> = {};
  periods.forEach((period, index) => {
    cells[`A${index + 2}`] = { value: period };
    cells[`B${index + 2}`] = { value: values[index] };
  });
  const bytes = exportStandardXlsx({ title, sheets: ['数据'], activeSheet: '数据', sheetCells: { 数据: cells } });
  const file = new File([new Uint8Array(bytes)], `${title}.xlsx`, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
  await screen.findByRole('grid', { name: `${title} 数据` });
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const predictor = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(predictor).getByRole('tab', { name: /输入数据/ }));
  await user.clear(within(predictor).getByRole('textbox', { name: /历史数据区域/ }));
  await user.type(within(predictor).getByRole('textbox', { name: /历史数据区域/ }), `数据!B2:B${periods.length + 1}`);
  await user.type(within(predictor).getByRole('textbox', { name: /期间标签区域/ }), `数据!A2:A${periods.length + 1}`);
  await within(predictor).findByText(new RegExp(`已识别 ${periods.length} 个标签`));
  await user.click(within(predictor).getByRole('tab', { name: /方法/ }));
  const season = within(predictor).getByRole('spinbutton', { name: /季节周期/ });
  await user.clear(season);
  await user.type(season, '2');
  await user.click(within(predictor).getByRole('button', { name: '开始预测' }));
  await within(predictor).findByText('预测结果');
  await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  return { user, chart };
}

function createTrendResult(overrides: Partial<PredictorResult> = {}): PredictorResult {
  const result = forecastTimeSeries({
    id: 'contract-series',
    name: '契约测试',
    values: [10, 12, 15, 18, 21, 25],
    horizon: 3,
    method: 'linear-trend',
    confidenceLevel: 0.95,
    source: { seriesId: 'contract-series', periodLabels: ['2020', '2021', '2022', '2023', '2024', '2025'] },
  });
  return { ...result, ...overrides } as PredictorResult;
}

function renderTrendResult(result: PredictorResult) {
  render(createElement(PredictorTrendWorkspace, { type: 'Trend', setType: vi.fn(), result }));
  return document.querySelector<HTMLElement>('.chart-workspace')!;
}

describe('Predictor 趋势期间合同', () => {
  it('数字等距期间标签可推导未来期间并渲染真实趋势带', async () => {
    const { chart } = await openPredictorWithPeriods('等距期间', [2020, 2021, 2022, 2023, 2024, 2025], [10, 12, 15, 18, 21, 25]);
    const trend = within(chart).getByRole('img', { name: '趋势计算结果' });
    expect(trend.querySelector('polygon.trend-band')).toBeInTheDocument();
    expect(trend.querySelector('polyline.trend-median')).toBeInTheDocument();
    expect(Array.from(trend.querySelectorAll('.trend-period-label')).map((item) => item.textContent)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027', '2028', '2029', '2030', '2031', '2032', '2033', '2034', '2035', '2036', '2037']);
    expect(trend.getAttribute('data-run-id')).toMatch(/^predictor-/);
    expect(within(chart).queryByRole('status')).not.toBeInTheDocument();
  });

  it('文本期间标签无法可靠推导未来期时显示中文诊断且不渲染伪图', async () => {
    const { chart } = await openPredictorWithPeriods('文本期间', ['一月', '二月', '三月', '四月', '五月', '六月'], [10, 12, 15, 18, 21, 25]);
    expect(within(chart).getByRole('status')).toHaveTextContent('期间标签为文本或非等距数值，无法可靠推导未来期间');
    expect(within(chart).queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
  });

  it('非等距数字期间标签显示中文诊断并拒绝伪趋势', async () => {
    const { chart } = await openPredictorWithPeriods('非等距期间', [1, 2, 4, 7, 11, 16], [10, 12, 15, 18, 21, 25]);
    expect(within(chart).getByRole('status')).toHaveTextContent('期间标签为文本或非等距数值，无法可靠推导未来期间');
    expect(within(chart).queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
  });

  it('谱系不完整时显示诊断且不渲染 SVG', () => {
    const workspace = renderTrendResult(createTrendResult({ runId: '' }));
    expect(screen.getByRole('status')).toHaveTextContent('预测结果谱系不完整');
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(workspace.querySelector('.chart-legend')).not.toBeInTheDocument();
  });

  it('历史拟合值长度不一致时拒绝绘图', () => {
    renderTrendResult(createTrendResult({ fittedValues: [10] }));
    expect(screen.getByRole('status')).toHaveTextContent('历史拟合值缺失或与历史实际值长度不一致');
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
  });

  it('预测区间非法时拒绝绘图', () => {
    const result = createTrendResult({ forecasts: [{ period: 7, value: 20, lower: 30, upper: 10 }] });
    renderTrendResult(result);
    expect(screen.getByRole('status')).toHaveTextContent('预测结果缺少有效的期间、预测值或上下区间');
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
  });

  it('期间标签数量不一致时拒绝绘图', () => {
    const result = createTrendResult({ source: { seriesId: 'contract-series', periodLabels: ['2020'] } });
    renderTrendResult(result);
    expect(screen.getByRole('status')).toHaveTextContent('预测结果的期间标签无效或与历史实际值数量不一致');
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
  });

  it('有效 Predictor SVG 标记来源与图表契约', () => {
    renderTrendResult(createTrendResult());
    const trend = screen.getByRole('img', { name: '趋势计算结果' });
    expect(trend).toHaveAttribute('data-result-origin', 'predictor');
    expect(trend).toHaveAttribute('data-chart-contract', 'predictor-trend');
    expect(trend).toHaveAttribute('data-run-id', expect.stringMatching(/^predictor-/));
  });

  it('Oracle 报告兼容配置使用原生画布、日期刻度、数值轴与逐期区间线', () => {
    const values = [
      15405, 12872, 22852, 15629, 11850, 13376, 19059, 15909, 15671, 16651,
      22208, 24070, 47546, 47714, 44845, 25148, 34960, 34400, 36178, 31586,
      41119, 36598, 44996, 26099, 30495, 37227, 30187, 41903, 50777, 46956,
      51015, 33840, 45262, 49783, 50721, 39621, 62190, 51687, 42225,
    ];
    const result = forecastTimeSeries({
      id: 'shampoo-render-contract',
      name: 'Unit Sales',
      values,
      horizon: 12,
      method: 'auto',
      confidenceLevel: 0.95,
      source: { seriesId: 'C', periodLabels: values.map((_, index) => String(42005 + index * 7)) },
    });
    renderTrendResult(result);
    const trend = screen.getByRole('img', { name: '趋势计算结果' });
    expect(trend).toHaveAttribute('viewBox', '0 0 546 326');
    expect(trend).toHaveAttribute('data-render-contract', 'oracle-predictor-report-compatible-1.1.0');
    expect(trend).toHaveAttribute('data-y-axis-minimum', '10000');
    expect(trend).toHaveAttribute('data-y-axis-maximum', '90000');
    expect(trend).toHaveAttribute('data-y-axis-tick-step', '10000');
    expect(Array.from(trend.querySelectorAll('.trend-period-label')).map((item) => item.textContent)).toEqual([
      '5-Feb', '19-Mar', '30-Apr', '11-Jun', '23-Jul', '3-Sep', '15-Oct', '26-Nov',
    ]);
    expect(trend.querySelectorAll('.predictor-interval-bars line')).toHaveLength(12);
    expect(trend.querySelector('.predictor-chart-native-title')).toHaveTextContent('Unit Sales');
  });
});
