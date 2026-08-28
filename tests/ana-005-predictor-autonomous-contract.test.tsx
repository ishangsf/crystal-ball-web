/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App, { PredictorTrendWorkspace } from '../src/App';
import {
  forecastMultipleLinearRegression,
  forecastTimeSeries,
  type PredictorResult,
  type TimeSeriesResult,
} from '../src/engine/timeSeries';
import { auditPredictorResult } from '../src/report/predictorResultContract';

afterEach(() => cleanup());

const historicalValues = [100, 108, 115, 123, 131, 140, 148, 157, 165, 174, 182, 191];
const historicalPeriods = historicalValues.map((_, index) => String(2020 + index));

function timeSeriesResult(overrides: Partial<TimeSeriesResult> = {}): TimeSeriesResult {
  const result = forecastTimeSeries({
    id: 'ana-005-contract-series',
    name: '自主 Predictor 契约序列',
    values: historicalValues,
    horizon: 3,
    method: 'linear-trend',
    confidenceLevel: 0.95,
    source: {
      workbookId: 'ana-005-workbook',
      sheet: 'Sales',
      range: 'Sales!B2:B13',
      seriesId: 'sales-series',
      unit: '件',
      periodLabels: historicalPeriods,
    },
  });
  return { ...result, ...overrides } as TimeSeriesResult;
}

function expectFiniteOrderedIntervals(result: PredictorResult) {
  const historyLength = result.selectedMethod === 'multiple-linear-regression'
    ? result.definition.dependent.values.length
    : result.definition.values.length;
  expect(result.forecasts).toHaveLength(result.definition.horizon);
  expect(result.forecasts.every((point, index) => (
    point.period === historyLength + index + 1
      && Number.isFinite(point.value)
      && Number.isFinite(point.lower)
      && Number.isFinite(point.upper)
      && point.lower < point.value
      && point.value < point.upper
      && Number.isFinite(point.upper - point.lower)
      && point.upper - point.lower > 0
  ))).toBe(true);
}

describe('ANA-005 Predictor 自主结果契约', () => {
  it('保留显式方法/参数、单位/期间配置，并生成独立可复验谱系', () => {
    const values = Array.from({ length: 24 }, (_, index) => 100 + (index % 4) * 12 + Math.floor(index / 4) * 3);
    const result = forecastTimeSeries({
      id: 'ana-005-sarima-contract',
      name: '季节配置契约',
      values,
      horizon: 4,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 4 },
      confidenceLevel: 0.9,
      source: {
        workbookId: 'ana-005-workbook',
        sheet: 'Monthly',
        range: 'Monthly!C2:C25',
        seriesId: 'monthly-sales',
        unit: '千件',
        periodLabels: values.map((_, index) => `M${index + 1}`),
      },
    });

    expect(result.definition).toMatchObject({
      method: 'seasonal-arima',
      horizon: 4,
      confidenceLevel: 0.9,
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 4 },
    });
    expect(result.selectedMethod).toBe('seasonal-arima');
    expect(result.confidenceLevel).toBe(0.9);
    expect(result.source).toMatchObject({ workbookId: 'ana-005-workbook', sheet: 'Monthly', range: 'Monthly!C2:C25', seriesId: 'monthly-sales', unit: '千件' });
    expect(result.source.periodLabels).toEqual(values.map((_, index) => `M${index + 1}`));
    expectFiniteOrderedIntervals(result);
    expect(result.runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(result.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(result.resultVersion).toBe('1.0.0');
    expect(result.engineVersion).toBe('0.2.0');
    expect(Number.isNaN(Date.parse(result.createdAt))).toBe(false);
    expect(auditPredictorResult(result)).toMatchObject({ status: 'current' });
  });

  it('自动选择记录实际方法且重复配置保持结果确定、运行标识独立', () => {
    const definition = {
      id: 'ana-005-auto-contract',
      name: '自动选择契约',
      values: [10, 20, 11, 21, 10, 20, 11, 21],
      horizon: 4,
      method: 'auto' as const,
      seasonLength: 4,
      confidenceLevel: 0.95,
      source: { workbookId: 'ana-005-workbook', sheet: 'Seasonal', range: 'Seasonal!B2:B9', seriesId: 'seasonal-series', unit: '件' },
    };
    const first = forecastTimeSeries(definition);
    const second = forecastTimeSeries(definition);

    expect(first.definition.method).toBe('auto');
    expect(first.selectedMethod).toBe('seasonal-naive');
    expect(first.forecasts.map((point) => point.value)).toEqual([10, 20, 11, 21]);
    expect(second.selectedMethod).toBe(first.selectedMethod);
    expect(second.definition).toEqual(first.definition);
    expect(second.fittedValues).toEqual(first.fittedValues);
    expect(second.residuals).toEqual(first.residuals);
    expect(second.metrics).toEqual(first.metrics);
    expect(second.forecasts).toEqual(first.forecasts);
    expect(second.runId).not.toBe(first.runId);
    expect(second.modelHash).toBe(first.modelHash);
    expectFiniteOrderedIntervals(first);
  });

  it('趋势 SVG 绑定真实期间、未来标签、单位、区间带和 Predictor 谱系', () => {
    const result = timeSeriesResult();
    render(<PredictorTrendWorkspace type="Trend" setType={() => undefined} result={result} />);

    const chart = screen.getByRole('img', { name: '趋势计算结果' });
    expect(chart).toMatchObject({
      dataset: expect.objectContaining({
        resultOrigin: 'predictor',
        chartContract: 'predictor-trend',
        unit: '件',
        historyCount: '12',
        fittedCount: '12',
        forecastCount: '3',
      }),
    });
    expect(JSON.parse(chart.getAttribute('data-history-period-labels') ?? '[]')).toEqual(historicalPeriods);
    expect(JSON.parse(chart.getAttribute('data-forecast-period-labels') ?? '[]')).toEqual(['2032', '2033', '2034']);
    expect(chart.querySelector('polygon.trend-band')).toBeInTheDocument();
    expect(chart.querySelector('polyline.trend-median')).toBeInTheDocument();
    expect(chart.querySelector('polyline.predictor-actual')).toBeInTheDocument();
    expect(chart.querySelector('polyline.predictor-fitted')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '预测运行谱系' })).getByText(result.runId)).toBeInTheDocument();
    const detailRows = screen.getAllByRole('row').filter((row) => row.getAttribute('data-forecast-order'));
    expect(detailRows).toHaveLength(result.forecasts.length);
    expect(detailRows.every((row) => row.getAttribute('data-unit') === '件' && Number(row.getAttribute('data-bandwidth'))! > 0)).toBe(true);
  });

  it.each([
    ['缺失期间标签', ['', ...historicalPeriods.slice(1)]],
    ['文本期间标签', ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']],
    ['非等距数值标签', ['1', '2', '4', '7', '11', '16', '22', '29', '37', '46', '56', '67']],
  ])('%s时显示中文诊断且不生成伪趋势 SVG', (_label, periodLabels) => {
    const result = timeSeriesResult({ source: { ...timeSeriesResult().source, periodLabels } });
    render(<PredictorTrendWorkspace type="Trend" setType={() => undefined} result={result} />);

    expect(screen.getByRole('status')).toHaveTextContent(
      periodLabels[0] === ''
        ? '预测结果的期间标签无效或与历史实际值数量不一致'
        : '期间标签为文本或非等距数值，无法可靠推导未来期间',
    );
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('预测运行谱系')).not.toBeInTheDocument();
  });

  it.each([
    ['非有限区间', { value: Number.NaN }, '预测结果缺少有效的期间、预测值或上下区间'],
    ['上下界反序', { lower: 999, upper: -999 }, '预测结果缺少有效的期间、预测值或上下区间'],
    ['未来期间错位', { period: 99 }, '预测期间不是严格递增且连续的结果序列，不能生成可核验的趋势图'],
  ])('%s结果通过审计和趋势渲染门禁，不输出统计图形', (_label, patch, diagnostic) => {
    const valid = timeSeriesResult();
    const forecasts = valid.forecasts.map((point, index) => index === 0 ? { ...point, ...patch } : point);
    const invalid = { ...valid, forecasts } as TimeSeriesResult;
    expect(auditPredictorResult(invalid).status).toBe('invalid');

    render(<PredictorTrendWorkspace type="Trend" setType={() => undefined} result={invalid} />);
    expect(screen.getByRole('status')).toHaveTextContent(diagnostic);
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
  });

  it('没有 Predictor 结果时结果页显示空状态，不显示谱系、区间或图形', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /结果/ }));

    expect(within(dialog).getByRole('heading', { name: '尚未生成预测' })).toBeInTheDocument();
    expect(within(dialog).getByText('完成数据源、方法和选项配置后点击“开始预测”。')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('预测运行谱系')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Oracle parity/)).not.toBeInTheDocument();
  });

  it('多元回归保存提供值与自主驱动预测的配置来源，并保持有限有序区间', () => {
    const first = [1, 2, 3, 4, 5, 6, 7, 8];
    const second = [2, 0, 1, 3, 2, 5, 4, 1];
    const result = forecastMultipleLinearRegression({
      id: 'ana-005-regression-contract',
      name: '回归配置契约',
      dependent: { id: 'target', name: '目标', values: first.map((value, index) => 5 + 2 * value - 3 * second[index]!) },
      predictors: [
        { id: 'provided', name: '提供驱动', values: first, futureValues: [9, 10] },
        { id: 'forecasted', name: '自主驱动', values: second, method: 'linear-trend' },
      ],
      horizon: 2,
      confidenceLevel: 0.95,
      source: { workbookId: 'ana-005-workbook', sheet: 'Regression', range: 'Regression!A1:C8', seriesId: 'target', unit: '件', periodLabels: first.map((_, index) => `M${index + 1}`) },
    });

    expect(result.selectedMethod).toBe('multiple-linear-regression');
    expect(result.predictorMethods).toEqual({
      provided: { source: 'provided' },
      forecasted: { source: 'forecast', selectedMethod: 'linear-trend' },
    });
    expect(result.predictorForecasts.provided?.map((point) => point.value)).toEqual([9, 10]);
    expect(result.predictorForecasts.forecasted?.every((point) => Number.isFinite(point.value) && point.lower <= point.value && point.value <= point.upper)).toBe(true);
    expectFiniteOrderedIntervals(result);
    expect(result.source).toMatchObject({ seriesId: 'target', unit: '件', periodLabels: first.map((_, index) => `M${index + 1}`) });
    expect(auditPredictorResult(result)).toMatchObject({ status: 'current' });
  });
});
