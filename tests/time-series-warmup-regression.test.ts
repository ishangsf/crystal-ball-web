import { describe, expect, it } from 'vitest';
import {
  forecastMultipleLinearRegression,
  forecastTimeSeries,
  type MultipleLinearRegressionResult,
  type PredictorResult,
  type TimeSeriesDefinition,
  type TimeSeriesResult,
} from '../src/engine/timeSeries';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { auditPredictorResult } from '../src/report/predictorResultContract';
import type { CellData, ModelObject, SheetCellMap, WorkbookModel } from '../src/types';

type TimeSeriesCase = {
  label: string;
  values: number[];
  warmup: number;
  zeroResidualWarmup?: boolean;
  definition: Omit<TimeSeriesDefinition, 'id' | 'name' | 'values' | 'source'>;
};

const movingAverageValues = [10, 10, 10, 20, 20, 20, 30, 30, 30];
const seasonalNaiveValues = [100, 100, 10, 10, 10, 10, 10, 10];
const arimaValues = [10, 20, 11, 19, 12, 18, 13, 17, 14, 16, 15, 15];
const differencedValues = [100, 103, 108, 111, 117, 119, 126, 130, 136, 141, 145, 151];
const arima112Values = [100, 103, 108, 111, 117, 119, 126, 130, 136, 141, 145, 151, 158, 161];
const seasonalValues = [100, 105, 110, 100, 105, 110, 160, 165, 170, 160, 165, 170];

const timeSeriesCases: TimeSeriesCase[] = [
  {
    label: 'moving-average',
    values: movingAverageValues,
    warmup: 3,
    zeroResidualWarmup: true,
    definition: { method: 'moving-average', movingWindow: 3, horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'seasonal-naive',
    values: seasonalNaiveValues,
    warmup: 2,
    zeroResidualWarmup: true,
    definition: { method: 'seasonal-naive', seasonLength: 2, horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'arima-100',
    values: arimaValues,
    warmup: 1,
    zeroResidualWarmup: true,
    definition: { method: 'arima', arimaOrder: { p: 1, d: 0, q: 0 }, horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'arima-011',
    values: differencedValues,
    warmup: 1,
    zeroResidualWarmup: true,
    definition: { method: 'arima', arimaOrder: { p: 0, d: 1, q: 1 }, horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'arima-112',
    values: arima112Values,
    warmup: 2,
    definition: { method: 'arima', arimaOrder: { p: 1, d: 1, q: 2 }, horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'sarima-100-100',
    values: seasonalValues,
    warmup: 4,
    zeroResidualWarmup: true,
    definition: {
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 3 },
      horizon: 2,
      confidenceLevel: 0.95,
    },
  },
  {
    label: 'sarima-100-110',
    values: seasonalValues,
    warmup: 7,
    zeroResidualWarmup: true,
    definition: {
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 1, seasonalQ: 0, seasonLength: 3, includeConstant: true },
      horizon: 2,
      confidenceLevel: 0.95,
    },
  },
  {
    label: 'naive',
    values: [10, 12, 15, 18, 21, 25, 27, 31],
    warmup: 1,
    zeroResidualWarmup: true,
    definition: { method: 'naive', horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'linear-trend',
    values: [10, 12, 15, 18, 21, 25, 27, 31],
    warmup: 1,
    definition: { method: 'linear-trend', horizon: 2, confidenceLevel: 0.95 },
  },
  {
    label: 'holt',
    values: [10, 12, 15, 18, 21, 25, 27, 31],
    warmup: 1,
    definition: { method: 'holt', horizon: 2, confidenceLevel: 0.95 },
  },
];

const regressionDriverOne = Array.from({ length: 10 }, (_, index) => index + 1);
const regressionDriverTwo = [2, 1, 3, 2, 4, 3, 5, 4, 6, 5];
const regressionNoise = [0.2, -0.1, 0.3, -0.2, 0.1, -0.3, 0.15, -0.05, 0.25, -0.15];
const regressionTarget = regressionDriverOne.map((value, index) => 10 + 2 * value - 1.5 * regressionDriverTwo[index]! + regressionNoise[index]!);

function sourceForSeries(values: readonly number[]) {
  return {
    workbookId: 'warmup-workbook',
    sheet: 'Data',
    range: `Data!B2:B${values.length + 1}`,
    seriesId: 'forecast-series',
  };
}

function makeTimeSeriesResult(testCase: TimeSeriesCase): TimeSeriesResult {
  const definition: TimeSeriesDefinition = {
    id: `warmup-${testCase.label}`,
    name: testCase.label,
    values: [...testCase.values],
    ...testCase.definition,
    source: sourceForSeries(testCase.values),
  };
  return forecastTimeSeries(definition);
}

function makeRegressionResult(): MultipleLinearRegressionResult {
  return forecastMultipleLinearRegression({
    id: 'warmup-regression',
    name: '热身回归',
    dependent: { id: 'B', name: '目标值', values: regressionTarget },
    predictors: [
      { id: 'C', name: '驱动一', values: regressionDriverOne, futureValues: [11, 12] },
      { id: 'D', name: '驱动二', values: regressionDriverTwo, futureValues: [6, 7] },
    ],
    horizon: 2,
    confidenceLevel: 0.95,
    source: { workbookId: 'warmup-workbook', sheet: 'Regression', range: 'Regression!A1:D11', seriesId: 'regression-target' },
  });
}

function expectedMetrics(values: readonly number[], fittedValues: readonly number[], warmup: number) {
  const errors = values.slice(warmup).map((value, index) => value - fittedValues[index + warmup]!);
  const absolute = errors.map(Math.abs);
  const squared = errors.map((value) => value ** 2);
  const percentages = values.slice(warmup).map((value, index) => Math.abs(value) < Number.EPSILON ? 0 : Math.abs(errors[index]! / value));
  return {
    mae: absolute.reduce((sum, value) => sum + value, 0) / errors.length,
    rmse: Math.sqrt(squared.reduce((sum, value) => sum + value, 0) / errors.length),
    mape: percentages.reduce((sum, value) => sum + value, 0) / errors.length * 100,
    observations: errors.length,
  };
}

function cell(value: string | number): CellData {
  return { value };
}

function persistenceWorkbook(result: PredictorResult): { workbook: WorkbookModel; sheetCells: SheetCellMap } {
  const dataValues = result.selectedMethod === 'multiple-linear-regression' ? movingAverageValues : result.definition.values;
  const dataCells = Object.fromEntries(dataValues.map((value, index) => [`B${index + 2}`, cell(value)]));
  const regressionCells: Record<string, CellData> = {
    A1: cell('期间'), B1: cell('目标值'), C1: cell('驱动一'), D1: cell('驱动二'),
  };
  regressionTarget.forEach((value, index) => {
    regressionCells[`A${index + 2}`] = cell(index + 1);
    regressionCells[`B${index + 2}`] = cell(value);
    regressionCells[`C${index + 2}`] = cell(regressionDriverOne[index]!);
    regressionCells[`D${index + 2}`] = cell(regressionDriverTwo[index]!);
  });
  const objects: ModelObject[] = [
    { id: 'forecast-series', address: 'B2', name: '预测序列', kind: 'forecast', sheet: 'Data' },
    { id: 'regression-target', address: 'B2', name: '回归目标', kind: 'forecast', sheet: 'Regression' },
  ];
  const sheetCells = { Data: dataCells, Regression: regressionCells };
  return {
    sheetCells,
    workbook: {
      id: 'warmup-workbook',
      name: '热身回归工作簿',
      file: 'warmup.xlsx',
      category: '测试',
      description: '时间序列热身回归测试工作簿。',
      sheets: ['Data', 'Regression'],
      activeSheet: 'Data',
      cells: {},
      objects,
    },
  };
}

function observationCount(result: PredictorResult): number {
  return result.selectedMethod === 'multiple-linear-regression'
    ? result.definition.dependent.values.length
    : result.definition.values.length;
}

describe('Predictor 时间序列 warmup 合同', () => {
  it.each(timeSeriesCases)('$label 指标排除 warmup、保留完整拟合/残差并生成有限区间', (testCase) => {
    const result = makeTimeSeriesResult(testCase);
    const expected = expectedMetrics(testCase.values, result.fittedValues, testCase.warmup);

    expect(result.metrics).toEqual({
      mae: expect.closeTo(expected.mae, 10),
      rmse: expect.closeTo(expected.rmse, 10),
      mape: expect.closeTo(expected.mape, 10),
      observations: testCase.values.length - testCase.warmup,
    });
    expect(result.fittedValues).toHaveLength(testCase.values.length);
    expect(result.residuals).toHaveLength(testCase.values.length);
    expect(result.residuals.slice(0, testCase.warmup).every(Number.isFinite)).toBe(true);
    if (testCase.zeroResidualWarmup) {
      expect(result.residuals.slice(0, testCase.warmup).every((value) => Math.abs(value) < 1e-12)).toBe(true);
    }
    expect(result.forecasts).toHaveLength(2);
    expect(result.forecasts.every((point) => Number.isFinite(point.value)
      && Number.isFinite(point.lower)
      && Number.isFinite(point.upper)
      && point.lower < point.value
      && point.value < point.upper
      && Number.isFinite(point.upper - point.lower)
      && point.upper - point.lower > 0)).toBe(true);
  });

  it('固定移动平均数据不把 warmup 的零残差混入 MAE/RMSE', () => {
    const result = makeTimeSeriesResult(timeSeriesCases[0]!);
    expect(result.metrics.observations).toBe(6);
    expect(result.metrics.mae).toBeCloseTo(6.666666666666667, 12);
    expect(result.metrics.rmse).toBeCloseTo(7.200822998230955, 12);
    expect(result.metrics.mae).not.toBeCloseTo(5, 12);
  });

  it('固定季节性朴素数据不把 warmup 的零残差混入 MAE/RMSE', () => {
    const result = makeTimeSeriesResult(timeSeriesCases[1]!);
    expect(result.metrics.observations).toBe(6);
    expect(result.metrics.mae).toBeCloseTo(30, 12);
    expect(result.metrics.rmse).toBeCloseTo(Math.sqrt(2700), 12);
    expect(result.metrics.mae).not.toBeCloseTo(22.5, 12);
  });

  it('自动选择在固定输入上稳定，并保留实际选定方法', () => {
    const definition: TimeSeriesDefinition = {
      id: 'warmup-auto',
      name: '稳定自动选择',
      values: [10, 20, 11, 21, 10, 20, 11, 21],
      horizon: 2,
      method: 'auto',
      seasonLength: 4,
      confidenceLevel: 0.95,
      source: sourceForSeries([10, 20, 11, 21, 10, 20, 11, 21]),
    };
    const first = forecastTimeSeries(definition);
    const second = forecastTimeSeries(definition);

    expect(first.selectedMethod).toBe('seasonal-naive');
    expect(second.selectedMethod).toBe(first.selectedMethod);
    expect(second.definition).toEqual(first.definition);
    expect(second.fittedValues).toEqual(first.fittedValues);
    expect(second.residuals).toEqual(first.residuals);
    expect(second.metrics).toEqual(first.metrics);
    expect(second.forecasts).toEqual(first.forecasts);
  });

  it('多元线性回归不使用时间序列 warmup，指标覆盖全部观测且区间有限', () => {
    const result = makeRegressionResult();
    const expected = expectedMetrics(regressionTarget, result.fittedValues, 0);

    expect(result.metrics).toEqual({
      mae: expect.closeTo(expected.mae, 10),
      rmse: expect.closeTo(expected.rmse, 10),
      mape: expect.closeTo(expected.mape, 10),
      observations: regressionTarget.length,
    });
    expect(result.fittedValues).toHaveLength(regressionTarget.length);
    expect(result.residuals).toHaveLength(regressionTarget.length);
    expect(result.forecasts.every((point) => Number.isFinite(point.value)
      && Number.isFinite(point.lower)
      && Number.isFinite(point.upper)
      && point.lower < point.value
      && point.value < point.upper
      && point.upper - point.lower > 0)).toBe(true);
  });

  it('序列化和 cbw 持久化保留完整 fittedValues/residuals，而不是仅保留指标有效样本', () => {
    const results = [makeTimeSeriesResult(timeSeriesCases[0]!), makeTimeSeriesResult(timeSeriesCases[2]!), makeRegressionResult()];

    for (const result of results) {
      const { workbook, sheetCells } = persistenceWorkbook(result);
      const jsonRoundTrip = JSON.parse(JSON.stringify(result)) as typeof result;
      expect(jsonRoundTrip.fittedValues).toEqual(result.fittedValues);
      expect(jsonRoundTrip.residuals).toEqual(result.residuals);
      expect(jsonRoundTrip.fittedValues).toHaveLength(observationCount(result));
      expect(jsonRoundTrip.residuals).toHaveLength(observationCount(result));

      const document = createOpenModelDocument(workbook, {
        sheetCells,
        objects: workbook.objects,
        assumptionDistributions: {},
        correlations: [],
        predictorResult: result,
      }, new Date('2026-08-21T00:00:00.000Z'));
      const restored = parseOpenModelDocument(JSON.stringify(document)).results.predictor;
      expect(restored?.fittedValues).toEqual(result.fittedValues);
      expect(restored?.residuals).toEqual(result.residuals);
    }
  });

  it('报告 Predictor 合同接受 warmup 后的有效 observations，并保留完整结果', () => {
    const result = makeTimeSeriesResult(timeSeriesCases[0]!);
    const audit = auditPredictorResult(result);
    expect(audit.status, audit.diagnostic).toBe('current');
    expect(audit.result?.fittedValues).toHaveLength(result.definition.values.length);
    expect(audit.result?.residuals).toHaveLength(result.definition.values.length);
  });
});
