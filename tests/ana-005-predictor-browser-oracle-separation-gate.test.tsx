/** @vitest-environment jsdom */

import './setup';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App, { PredictorTrendWorkspace } from '../src/App';
import { exportStandardXlsx, importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { forecastTimeSeries, type PredictorResult } from '../src/engine/timeSeries';

afterEach(() => cleanup());

const evidencePath = resolve(process.cwd(), 'artifacts/predictor-shampoo-public-api-evidence.json');
const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples\\Shampoo Sales.xlsx';

type NumericEvidence = {
  status: string;
  parityStatus: string;
  source: { workbook: { path: string; sha256: string; inputContractRange: string; valuesRange: string; observations: number; cadence: string; sourceReadOnly: boolean; workbookWritten: boolean; macrosExecuted: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean } };
  configuration: { observations: number; horizon: number; errorMeasure: string; forecastTechnique: string; confidenceLevel: string; methodSelectionMode: string; customArimaOrder: { p: number; d: number; q: number } };
  oraclePublicApiRuns: Array<{
    configuration: { bestMethod: string; bestMethodType: string; arimaModel: { nonSeasonalAROrder: number; nonSeasonalDifference: number; nonSeasonalMAOrder: number } };
    result: { fittedValues: Array<number | null>; residuals: Array<number | null>; metrics: { mad: number; mape: number; rmse: number }; forecasts: Array<{ period: number; value: number; lower: number; upper: number }> };
    normalizedResultSha256: string;
    resultAvailability: { fittedValues: { length: number; first: string; firstValue: number | null; nullCount: number; finiteCount: number }; residuals: { length: number; first: string; firstValue: number | null; nullCount: number; finiteCount: number } };
  }>;
  repeatVerification: { runCount: number; normalizedResultSha256Match: boolean; exactConfigurationMatch: boolean; exactConfigurationAndResultMatch: boolean };
  productBaselineComparison: { baselineKind: string; numericDifferences: { metrics: Array<{ metric: string; oracle: number; product: number; absoluteDelta: number }>; forecasts: Array<{ horizonOrder: number; oraclePeriod: number; productPeriod: number; value: { oracle: number; product: number; absoluteDelta: number } }> } };
  blockers: Array<{ id: string; category: string }>;
};

function loadEvidence(): NumericEvidence {
  expect(existsSync(evidencePath)).toBe(true);
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as NumericEvidence;
}

function sha256File(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function finitePoints(attribute: string | null): Array<[number, number]> {
  return (attribute ?? '').split(/\s+/).filter(Boolean).map((pair) => pair.split(',').map(Number) as [number, number]);
}

function jsonNumbers(attribute: string | null): number[] {
  return (JSON.parse(attribute ?? '[]') as unknown[]).map(Number);
}

async function launchShampooPredictor() {
  const source = importXlsxForCompatibilityValidation(new Uint8Array(readFileSync(workbookPath)));
  const model = source.sheetCells.Model ?? {};
  const values = Array.from({ length: 39 }, (_, index) => Number(model[`C${index + 4}`]?.value));
  const periods = Array.from({ length: 39 }, (_, index) => Number(model[`B${index + 4}`]?.value));
  expect(values.every(Number.isFinite)).toBe(true);
  expect(periods.every(Number.isFinite)).toBe(true);
  const cells: Record<string, { value: number | string }> = {};
  values.forEach((value, index) => {
    cells[`C${index + 4}`] = { value };
    cells[`B${index + 4}`] = { value: periods[index]! };
  });
  cells.B3 = { value: 'Week' };
  cells.C3 = { value: 'Unit Sales' };
  const bytes = exportStandardXlsx({ title: 'Shampoo Sales browser separation', sheets: ['Model'], activeSheet: 'Model', sheetCells: { Model: cells } });
  const user = userEvent.setup();
  render(createElement(App));
  await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), new File([new Uint8Array(bytes)], 'Shampoo Sales browser separation.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  await screen.findByRole('grid', { name: 'Shampoo Sales browser separation Model' });
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const predictor = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(predictor).getByRole('tab', { name: /输入数据/ }));
  const range = within(predictor).getByRole('textbox', { name: /历史数据区域/ });
  await user.clear(range);
  await user.type(range, 'Model!C4:C42');
  const periodRange = within(predictor).getByRole('textbox', { name: /期间标签区域/ });
  await user.clear(periodRange);
  await user.type(periodRange, 'Model!B4:B42');
  await within(predictor).findByText('已识别 39 个数值');
  await user.click(within(predictor).getByRole('tab', { name: /方法/ }));
  await user.selectOptions(within(predictor).getByRole('combobox', { name: '预测方法' }), 'arima');
  await user.selectOptions(within(predictor).getByRole('combobox', { name: 'ARIMA 阶数' }), '1,1,2');
  await user.click(within(predictor).getByRole('tab', { name: /选项/ }));
  const horizon = within(predictor).getByRole('spinbutton', { name: '预测周期数' });
  await user.clear(horizon);
  await user.type(horizon, '14');
  const confidence = within(predictor).getByRole('spinbutton', { name: /置信水平/ });
  await user.clear(confidence);
  await user.type(confidence, '0.95');
  // Predictor execution is synchronous in the current UI: before this click
  // the Results tab is empty; after it, the rendered result is fully usable.
  await user.click(within(predictor).getByRole('button', { name: '开始预测' }));
  await within(predictor).findByRole('heading', { name: /^ARIMA\(1,1,2\)(?:\s|$)/ });
  return { user, predictor, values, periods };
}

describe('ANA-005/GFX-004 Oracle 公开 API 与浏览器产品结果隔离门禁', () => {
  it('严格绑定 Shampoo 公开 API 双次数值证据，并保留 UI/SVG/报告阻塞', () => {
    const evidence = loadEvidence();
    expect(evidence.status).toBe('captured-partial-ui-report-parity');
    expect(evidence.parityStatus).toBe('oracle-public-api-numeric-captured-ui-report-trend-render-gold-missing');
    expect(evidence.source.workbook.path).toBe(workbookPath);
    expect(sha256File(workbookPath)).toBe(evidence.source.workbook.sha256);
    expect(evidence.source.workbook).toMatchObject({ inputContractRange: 'Model!B3:C42', valuesRange: 'Model!C4:C42', observations: 39, cadence: 'week', sourceReadOnly: true, workbookWritten: false, macrosExecuted: false, privatePayloadRead: false, privatePayloadInterpreted: false });
    expect(evidence.configuration).toMatchObject({ observations: 39, horizon: 14, errorMeasure: 'RMSE', forecastTechnique: 'STANDARD', confidenceLevel: 'CI_95', methodSelectionMode: 'custom', customArimaOrder: { p: 1, d: 1, q: 2 } });
    expect(evidence.oraclePublicApiRuns).toHaveLength(2);
    expect(evidence.repeatVerification).toMatchObject({ runCount: 2, normalizedResultSha256Match: true, exactConfigurationMatch: true, exactConfigurationAndResultMatch: true });
    for (const run of evidence.oraclePublicApiRuns) {
      expect(run.configuration).toMatchObject({ bestMethodType: 'CustomARIMA', bestMethod: 'ARIMA(1,1,2)', arimaModel: { nonSeasonalAROrder: 1, nonSeasonalDifference: 1, nonSeasonalMAOrder: 2 } });
      expect(run.result.fittedValues).toHaveLength(39);
      expect(run.result.residuals).toHaveLength(39);
      expect(run.result.fittedValues[0]).toBeNull();
      expect(run.result.residuals[0]).toBeNull();
      expect(run.result.fittedValues.slice(1).every((value) => value !== null && Number.isFinite(value))).toBe(true);
      expect(run.result.residuals.slice(1).every((value) => value !== null && Number.isFinite(value))).toBe(true);
      expect(run.result.forecasts).toHaveLength(14);
      expect(run.result.metrics).toMatchObject({ rmse: 8689.858376016226, mad: 6660.969846115954, mape: 19.986844411272997 });
      expect(run.result.forecasts.every((point, index) => point.period === index + 1 && Number.isFinite(point.value) && Number.isFinite(point.lower) && Number.isFinite(point.upper) && point.lower <= point.value && point.value <= point.upper)).toBe(true);
      expect(run.resultAvailability).toMatchObject({ fittedValues: { length: 39, first: 'unavailable', firstValue: null, nullCount: 1, finiteCount: 38 }, residuals: { length: 39, first: 'unavailable', firstValue: null, firstValue: null, nullCount: 1, finiteCount: 38 } });
    }
    expect(evidence.productBaselineComparison.baselineKind).toBe('autonomous-product-baseline-not-oracle-gold');
    expect(evidence.productBaselineComparison.numericDifferences.metrics.find((item) => item.metric === 'rmse')?.absoluteDelta).not.toBe(0);
    expect(evidence.blockers.map((item) => item.id)).toEqual(expect.arrayContaining(['PREDICTOR-UI-001', 'PREDICTOR-RENDER-001', 'PREDICTOR-REPORT-001']));
    expect(evidence.parityStatus).not.toContain('parity-complete');
  });

  it('真实产品运行生成 39/39/14 的连续趋势、区间带和一致谱系，但明确标记 autonomous', async () => {
    const { user, predictor, values, periods } = await launchShampooPredictor();
    expect(within(predictor).getByRole('heading', { name: /^ARIMA\(1,1,2\)(?:\s|$)/ })).toBeInTheDocument();
    const lineage = within(predictor).getByRole('region', { name: '预测运行谱系' });
    const runId = lineage.getAttribute('data-run-id');
    const modelHash = lineage.getAttribute('data-model-hash');
    expect(runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/);
    expect(modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(lineage).toMatchObject({ dataset: expect.anything() });
    expect(lineage).toHaveAttribute('data-result-version', '1.0.0');
    expect(lineage).toHaveAttribute('data-engine-version', '0.2.0');
    await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    const svg = within(chart).getByRole('img', { name: '趋势计算结果' });
    expect(svg).toHaveAttribute('data-result-origin', 'predictor');
    expect(svg).toHaveAttribute('data-chart-contract', 'predictor-trend');
    expect(svg).toHaveAttribute('data-run-id', runId);
    expect(svg).toHaveAttribute('data-model-hash', modelHash);
    expect(svg).toHaveAttribute('data-result-version', '1.0.0');
    expect(svg).toHaveAttribute('data-engine-version', '0.2.0');
    expect(svg).toHaveAttribute('data-source-sheet', 'Model');
    expect(svg).toHaveAttribute('data-source-range', 'Model!C4:C42');
    expect(svg).toHaveAttribute('data-history-count', '39');
    expect(svg).toHaveAttribute('data-fitted-count', '39');
    expect(svg).toHaveAttribute('data-forecast-count', '14');
    expect(Number(svg.getAttribute('data-forecast-boundary-x'))).toBeGreaterThan(0);
    const historyLabels = jsonNumbers(svg.getAttribute('data-history-period-labels'));
    const futureLabels = jsonNumbers(svg.getAttribute('data-forecast-period-labels'));
    expect(historyLabels).toEqual(periods);
    expect(futureLabels).toHaveLength(14);
    expect(futureLabels.every((value, index) => value === periods[periods.length - 1]! + 7 * (index + 1))).toBe(true);
    const medians = jsonNumbers(svg.getAttribute('data-forecast-medians'));
    const lowers = jsonNumbers(svg.getAttribute('data-forecast-lower-bounds'));
    const uppers = jsonNumbers(svg.getAttribute('data-forecast-upper-bounds'));
    const bandwidths = jsonNumbers(svg.getAttribute('data-forecast-bandwidths'));
    expect([medians, lowers, uppers, bandwidths].every((series) => series.length === 14 && series.every(Number.isFinite))).toBe(true);
    expect(medians.every((value, index) => lowers[index]! <= value && value <= uppers[index]!)).toBe(true);
    expect(bandwidths.every((value, index) => value > 0 && value === uppers[index]! - lowers[index]!)).toBe(true);
    const geometry = [...svg.querySelectorAll<SVGGeometryElement>('polyline, polygon')].flatMap((element) => finitePoints(element.getAttribute('points')));
    expect(geometry.length).toBeGreaterThan(39 + 39 + 14 + 14);
    expect(geometry.flat().every(Number.isFinite)).toBe(true);
    const rows = Array.from(within(chart).getByRole('table', { name: 'Predictor 未来期间明细' }).querySelectorAll<HTMLTableRowElement>('tbody tr'));
    expect(rows).toHaveLength(14);
    rows.forEach((row, index) => {
      expect(Number(row.dataset.median)).toBe(medians[index]);
      expect(row.dataset.periodLabel).toBe(String(futureLabels[index]));
    });
    const chartLineage = within(chart).getByRole('region', { name: '预测运行谱系' });
    expect(chartLineage).toHaveAttribute('data-run-id', runId);
    expect(chartLineage).toHaveAttribute('data-model-hash', modelHash);
    expect(within(predictor).queryByText(/Oracle parity|Oracle 黄金/)).not.toBeInTheDocument();
    const oracle = loadEvidence().oraclePublicApiRuns[0]!;
    expect(Number(rows[0]!.dataset.median)).not.toBe(oracle.result.forecasts[0]!.value);
    expect(values).toHaveLength(39);
  });

  it('无效 Predictor 谱系、有限性、区间顺序或连续期间时拒绝 SVG 与未来表', () => {
    const base = forecastTimeSeries({ id: 'separation-contract', name: '隔离契约', values: [10, 12, 15, 18, 21, 25], horizon: 3, method: 'linear-trend', confidenceLevel: 0.95, source: { seriesId: 'separation-contract', periodLabels: ['2020', '2021', '2022', '2023', '2024', '2025'] } });
    const cases: Array<[string, Partial<PredictorResult>, string]> = [
      ['missing lineage', { modelHash: '' }, '预测结果谱系不完整'],
      ['invalid forecast', { forecasts: [{ period: 7, value: Number.NaN, lower: 1, upper: 2 }] }, '预测结果缺少有效的期间、预测值或上下区间'],
      ['reversed interval', { forecasts: [{ period: 7, value: 2, lower: 3, upper: 1 }] }, '预测结果缺少有效的期间、预测值或上下区间'],
      ['non-contiguous period', { forecasts: [{ period: 9, value: 20, lower: 10, upper: 30 }, ...base.forecasts.slice(1)] }, '预测期间不是严格递增且连续的结果序列'],
      ['fitted mismatch', { fittedValues: [1] }, '历史拟合值缺失或与历史实际值长度不一致'],
      ['invalid dates', { createdAt: 'not-a-date' }, '预测结果谱系不完整'],
    ];
    for (const [name, overrides, diagnostic] of cases) {
      cleanup();
      const result = { ...base, ...overrides } as PredictorResult;
      render(createElement(PredictorTrendWorkspace, { type: 'Trend', setType: vi.fn(), result }));
      expect(screen.getByRole('status'), name).toHaveTextContent(diagnostic);
      expect(screen.queryByRole('img', { name: '趋势计算结果' }), name).not.toBeInTheDocument();
      expect(document.querySelector('table[aria-label="Predictor 未来期间明细"]'), name).toBeNull();
    }
  });
});
