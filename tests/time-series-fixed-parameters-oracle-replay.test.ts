import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forecastTimeSeries, type ArimaParameterSet, type TimeSeriesResult } from '../src/engine/timeSeries';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import type { WorkbookModel } from '../src/types';

const evidencePath = resolve(process.cwd(), 'artifacts/ana-005-bakery-fixed-parameter-replay.json');
const values = Array.from({ length: 32 }, (_, index) => 100 + index * 1.4 + Math.sin(index / 3) * 4);
const parameters: ArimaParameterSet = {
  intercept: 0,
  nonSeasonalAr: [0.35],
  nonSeasonalMa: [-0.2],
  seasonalAr: [],
  seasonalMa: [],
};

function fixedResult(parameterSet: ArimaParameterSet = parameters): TimeSeriesResult {
  return forecastTimeSeries({
    id: 'fixed-arima-replay', name: '固定参数复放', values, horizon: 4, method: 'arima',
    arimaOrder: { p: 1, d: 1, q: 1, includeConstant: false, parameters: parameterSet },
    confidenceLevel: 0.95,
    source: { workbookId: 'fixed-parameter-workbook', sheet: 'Forecasts', range: 'Forecasts!B2:B33', seriesId: 'fixed-series' },
  });
}

describe('ANA-005 固定 ARIMA/SARIMA 参数自主复放', () => {
  it('固定参数跳过优化、保留深拷贝，普通参数路径仍标记 estimated', () => {
    const supplied = structuredClone(parameters);
    const fixed = fixedResult(supplied);
    const diagnostics = fixed.methodComparisons?.find(({ selected }) => selected)?.arimaModel;
    expect(diagnostics).toMatchObject({ parameterSource: 'fixed', includeConstant: false, intercept: 0 });
    expect(fixed.definition.arimaOrder?.parameters).toEqual(parameters);
    expect(fixed.definition.arimaOrder?.parameters).not.toBe(supplied);
    supplied.nonSeasonalAr[0] = 0.1;
    expect(fixed.definition.arimaOrder?.parameters).toEqual(parameters);

    const estimated = forecastTimeSeries({
      id: 'estimated-arima', name: '自主估计', values, horizon: 2, method: 'arima',
      arimaOrder: { p: 1, d: 1, q: 1, includeConstant: false },
    });
    expect(estimated.methodComparisons?.find(({ selected }) => selected)?.arimaModel?.parameterSource).toBe('estimated');
  });

  it('拒绝长度、有限性、常数、平稳/可逆边界及非显式方法中的固定参数', () => {
    const definition = (overrides: Record<string, unknown>) => ({
      id: 'invalid-fixed', name: '非法固定参数', values, horizon: 2, method: 'arima' as const,
      arimaOrder: { p: 1, d: 1, q: 1, includeConstant: false, parameters, ...overrides },
    });
    expect(() => forecastTimeSeries(definition({ parameters: { ...parameters, nonSeasonalAr: [] } }))).toThrow(/必须包含 1 个有限数值/);
    expect(() => forecastTimeSeries(definition({ parameters: { ...parameters, nonSeasonalMa: [Number.NaN] } }))).toThrow(/有限数值/);
    expect(() => forecastTimeSeries(definition({ parameters: { ...parameters, intercept: 1 } }))).toThrow(/关闭常数项时.*固定 ARIMA 常数必须为 0/);
    expect(() => forecastTimeSeries(definition({ parameters: { ...parameters, nonSeasonalAr: [1] } }))).toThrow(/平稳性边界/);
    expect(() => forecastTimeSeries(definition({ parameters: { ...parameters, nonSeasonalMa: [1] } }))).toThrow(/可逆性边界/);
    expect(() => forecastTimeSeries({ ...definition({}), method: 'auto' })).toThrow(/固定非季节 ARIMA 参数只能用于显式 ARIMA 方法/);
    expect(() => forecastTimeSeries({
      id: 'invalid-fixed-seasonal', name: '非法季节固定参数', values, horizon: 2, method: 'arima',
      seasonalArimaOrder: {
        p: 0, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 4,
        includeConstant: false,
        parameters: { intercept: 0, nonSeasonalAr: [], nonSeasonalMa: [0.2], seasonalAr: [0.3], seasonalMa: [] },
      },
    })).toThrow(/固定季节 ARIMA 参数只能用于显式季节 ARIMA 方法/);
  });

  it('三条 Bakery 固定参数复放均在1e-9内对齐，且五位95%临界值为1.95996', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as {
      status: string;
      safety: Record<string, boolean>;
      contract: { parameterMode: string; estimationSkipped: boolean; intervalCriticalValue: string; binary64Tolerance: number; automaticParameterEstimationParity: boolean };
      series: Array<{ name: string; product: { parameterSource: string }; oracle: { forecasts: Array<{ standardDeviation: number; lower: number; upper: number }> }; differences: Record<string, number>; alignedWithinBinary64Tolerance: boolean }>;
      releaseGate: Record<string, string>;
    };
    expect(evidence).toMatchObject({
      status: 'aligned-with-oracle-public-fixed-parameters',
      safety: { oracleRuntimeLoadedByProduct: false, oracleServiceCalledByProduct: false, oraclePrivatePayloadRead: false, publicParameterEvidenceOnly: true },
      contract: { parameterMode: 'fixed', estimationSkipped: true, intervalCriticalValue: 'normal-quantile-rounded-to-five-decimals', binary64Tolerance: 1e-9, automaticParameterEstimationParity: false },
    });
    expect(evidence.series.map(({ name }) => name)).toEqual(['French Bread', 'Italian Bread', 'Pizza']);
    for (const series of evidence.series) {
      expect(series.product.parameterSource).toBe('fixed');
      expect(series.alignedWithinBinary64Tolerance).toBe(true);
      expect(Object.values(series.differences).every((difference) => Number.isFinite(difference) && difference <= evidence.contract.binary64Tolerance)).toBe(true);
      expect(series.oracle.forecasts).toHaveLength(12);
      for (const point of series.oracle.forecasts) {
        expect((point.upper - point.lower) / 2 / point.standardDeviation).toBeCloseTo(1.95996, 10);
      }
    }
    expect(evidence.releaseGate).toMatchObject({ fixedParameterNumericReplay: 'matched', automaticParameterEstimation: expect.stringContaining('blocked'), rasterParity: expect.stringContaining('not-evaluated') });
  });

  it('参数变化改变模型身份，并可经 openModel 深拷贝恢复；参数或结果篡改必须拒绝', () => {
    const first = fixedResult();
    const second = fixedResult({ ...parameters, nonSeasonalAr: [0.36] });
    expect(second.modelHash).not.toBe(first.modelHash);
    expect(second.runId).not.toBe(first.runId);

    const workbook: WorkbookModel = {
      id: 'fixed-parameter-workbook', name: '固定参数工作簿', file: 'fixed.cbw.json', category: '测试', description: '固定参数持久化',
      sheets: ['Forecasts'], activeSheet: 'Forecasts', cells: {},
      objects: [{ id: 'fixed-series', address: 'B2', name: '固定参数序列', kind: 'forecast', sheet: 'Forecasts' }],
    };
    const sheetCells = { Forecasts: Object.fromEntries(values.map((value, index) => [`B${index + 2}`, { value }])) };
    const document = createOpenModelDocument(workbook, { sheetCells, objects: workbook.objects, assumptionDistributions: {}, correlations: [], predictorResult: first }, new Date('2026-08-27T00:00:00.000Z'));
    const restored = parseOpenModelDocument(JSON.stringify(document));
    expect(restored.results.predictor).toEqual(first);
    expect((restored.results.predictor as TimeSeriesResult).definition.arimaOrder?.parameters).not.toBe(first.definition.arimaOrder?.parameters);

    const parameterTamper = structuredClone(document);
    ((parameterTamper.results.predictor as TimeSeriesResult).definition.arimaOrder!.parameters!.nonSeasonalAr)[0] = 0.37;
    expect(() => parseOpenModelDocument(JSON.stringify(parameterTamper))).toThrow(/预测结果|参数|自主重算|无效/);
    const resultTamper = structuredClone(document);
    (resultTamper.results.predictor as TimeSeriesResult).forecasts[0]!.value += 1;
    expect(() => parseOpenModelDocument(JSON.stringify(resultTamper))).toThrow(/预测结果|自主重算|无效/);
  });
});
