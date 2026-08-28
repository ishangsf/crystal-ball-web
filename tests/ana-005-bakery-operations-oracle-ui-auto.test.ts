import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';

const evidencePath = resolve(process.cwd(), 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json');

type SeriesEvidence = {
  name: string;
  sourceRange: string;
  observations: number;
  oracle: { bestMethod: string; rmse: number; seasonality: string; forecasts: Array<{ period: number; lower: number; value: number; upper: number }> };
  product: {
    selectedMethod: string;
    methodLabel: string;
    definition: { values: number[]; seasonLength?: number };
    seasonalDetected: boolean;
    methodComparisons: Array<{ status: string; selected: boolean; selectionMetric?: string; selectionRmse?: number; arimaFamilySelected?: boolean; arimaFamilySelectionMetric?: string }>;
    metrics: { rmse: number };
    forecasts: Array<{ period: number; lower: number; value: number; upper: number }>;
    productDerived: boolean;
    oracleGoldenResult: boolean;
  };
  comparison: { methodMatched: boolean; exactNumericMatch: boolean; status: string; differences: Record<string, number> };
  oracleChartRaster: { path: string; sha256: string; byteLength: number; width: number; height: number; productDerived: boolean; oracleRasterGold: boolean };
};

type Evidence = {
  status: string;
  parityStatus: string;
  safety: Record<string, boolean>;
  source: { sha256: string; byteLength: number; sheet: string; selectedRange: string; seriesCount: number; observationsPerSeries: number };
  wizardConfiguration: { cadence: string; horizon: number; fillMissingValues: boolean; adjustOutliers: boolean; seasonalityMode: string; methodFamilies: string[]; forecastTechnique: string; errorMeasure: string; confidenceInterval: { lowerPercentile: number; upperPercentile: number } };
  nativeReport: { path: string; sha256: string; byteLength: number; sheet: string; usedRange: string; embeddedChartEntries: string[] };
  series: SeriesEvidence[];
  releaseGate: { methodSelectionParity: string; numericParity: string; chartGoldenCaptured: boolean; productPixelParity: string; recoveryConditions: string[] };
};

function loadEvidence() {
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
}

function sha256(path: string) {
  return createHash('sha256').update(readFileSync(resolve(process.cwd(), path))).digest('hex').toUpperCase();
}

describe('ANA-005/GFX-004 Bakery Operations Oracle UI 自动预测黄金', () => {
  it('绑定只读来源、三序列自动向导和原生 A1:J299 报告', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      status: 'matched-method-selection-numeric-results-different',
      parityStatus: 'oracle-method-selection-aligned-numeric-and-raster-not-aligned',
      safety: {
        sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, sourceWorkbookMacrosExecuted: false,
        externalLinksUpdated: false, oraclePrivatePayloadRead: false, oraclePrivatePayloadInterpreted: false,
        autonomousRuntimeDependencyOnOracle: false,
      },
      source: {
        sha256: 'C81DA7B73E9D70EDB73E8AB05DD02101A0A2CD1C111376770792677A42F4EDB2',
        byteLength: 482261, sheet: 'Operations', selectedRange: 'Operations!B40:E213', seriesCount: 3, observationsPerSeries: 173,
      },
      wizardConfiguration: {
        cadence: 'week', horizon: 12, fillMissingValues: true, adjustOutliers: false,
        seasonalityMode: 'automatic', methodFamilies: ['nonseasonal', 'seasonal', 'arima'],
        forecastTechnique: 'standard', errorMeasure: 'rmse', confidenceInterval: { lowerPercentile: 2.5, upperPercentile: 97.5 },
      },
      nativeReport: {
        sha256: '3BF09649CC67C63D2EC0C1D8C06CE16E3FB49FC2495AD11789609693833481C0',
        byteLength: 102689, sheet: '报表', usedRange: 'A1:J299',
        embeddedChartEntries: ['xl/media/image1.png', 'xl/media/image2.png', 'xl/media/image3.png'],
      },
    });
    expect(sha256(evidence.nativeReport.path)).toBe(evidence.nativeReport.sha256);
    expect(readFileSync(resolve(process.cwd(), evidence.nativeReport.path))).toHaveLength(evidence.nativeReport.byteLength);
  });

  it('锁定 Oracle 三序列方法、RMSE、季节识别和12期有序区间', () => {
    const evidence = loadEvidence();
    expect(evidence.series.map(({ name, sourceRange, observations, oracle }) => ({ name, sourceRange, observations, bestMethod: oracle.bestMethod, rmse: oracle.rmse, seasonality: oracle.seasonality }))).toEqual([
      { name: 'French Bread', sourceRange: 'Operations!C41:C213', observations: 173, bestMethod: 'ARIMA(2,1,1)', rmse: 175.13719384715628, seasonality: '非季节性' },
      { name: 'Italian Bread', sourceRange: 'Operations!D41:D213', observations: 173, bestMethod: 'SARIMA(0,1,1)(1,0,0)', rmse: 356.0221600460748, seasonality: '52' },
      { name: 'Pizza', sourceRange: 'Operations!E41:E213', observations: 173, bestMethod: 'SARIMA(1,1,1)(1,0,1)', rmse: 1.7762867103209052, seasonality: '52' },
    ]);
    for (const series of evidence.series) {
      expect(series.oracle.forecasts).toHaveLength(12);
      expect(series.oracle.forecasts.map(({ period }) => period)).toEqual(Array.from({ length: 12 }, (_, index) => 174 + index));
      expect(series.oracle.forecasts.every(({ lower, value, upper }) => [lower, value, upper].every(Number.isFinite) && lower <= value && value <= upper)).toBe(true);
    }
  });

  it('绑定三张 Oracle 546×326 原生图形，且不将其误标为产品图', () => {
    const evidence = loadEvidence();
    expect(evidence.series.map(({ oracleChartRaster }) => oracleChartRaster.sha256)).toEqual([
      'CD7673A6A233B62145C0AFF421EB6BC4F2C0B71FC0DAF7F34C2B85181981B4FB',
      '87CE302507E38EC4DB2EA50E22D137098774D6C5407697C33CD6AA4AEB3CF159',
      'B25C7416EB620E4EFF5CEE564BC6F0C9EAAE5B6F05C322642D12F6D602CE3181',
    ]);
    for (const series of evidence.series) {
      expect(series.oracleChartRaster).toMatchObject({ width: 546, height: 326, productDerived: false, oracleRasterGold: true });
      expect(series.oracleChartRaster).not.toHaveProperty('productChartRaster');
      expect(sha256(series.oracleChartRaster.path)).toBe(series.oracleChartRaster.sha256);
      expect(readFileSync(resolve(process.cwd(), series.oracleChartRaster.path))).toHaveLength(series.oracleChartRaster.byteLength);
    }
    expect(evidence.releaseGate.productPixelParity).toBe('not-evaluated-until-numeric-geometry-aligns');
    expect(JSON.stringify(evidence)).not.toMatch(/product(?:Chart|Browser|Raster).*\.png/i);
  });

  it('自动季节识别与三条方法选择已对齐，同时保留数值和图形发布门禁', () => {
    const evidence = loadEvidence();
    expect(evidence.series.map(({ product }) => product.methodLabel)).toEqual([
      'ARIMA(2,1,1)',
      'SARIMA(0,1,1)(1,0,0)',
      'SARIMA(1,1,1)(1,0,1)',
    ]);
    expect(evidence.series.map(({ product }) => ({ selectedMethod: product.selectedMethod, seasonalDetected: product.seasonalDetected, seasonLength: product.definition.seasonLength }))).toEqual([
      { selectedMethod: 'arima', seasonalDetected: false, seasonLength: undefined },
      { selectedMethod: 'seasonal-arima', seasonalDetected: true, seasonLength: 52 },
      { selectedMethod: 'seasonal-arima', seasonalDetected: true, seasonLength: 52 },
    ]);
    for (const [index, series] of evidence.series.entries()) {
      expect(series.product).toMatchObject({ productDerived: true, oracleGoldenResult: false });
      expect(series.product.methodComparisons.find(({ selected }) => selected)).toMatchObject({
        status: 'available', selectionMetric: 'in-sample-rmse', arimaFamilySelected: true,
        arimaFamilySelectionMetric: 'BIC',
      });
      const firstForecast = series.product.forecasts[0]!;
      expect((firstForecast.upper - firstForecast.lower) / 2 / series.product.metrics.rmse).toBeCloseTo(1.95996, 10);
      expect(series.comparison).toMatchObject({
        methodMatched: true,
        exactNumericMatch: false,
        status: index === 1 ? 'matched-within-engineering-tolerance' : 'different',
      });
      expect(Object.values(series.comparison.differences).every(Number.isFinite)).toBe(true);
    }
    expect(evidence.releaseGate).toMatchObject({
      methodSelectionParity: 'matched', numericParity: 'different', chartGoldenCaptured: true,
      productPixelParity: 'not-evaluated-until-numeric-geometry-aligns',
    });
    expect(evidence.releaseGate.recoveryConditions).toHaveLength(3);
  });

  it('ARIMA(2,1,1) 允许联合平稳但单系数超过 1 的合法搜索区域', () => {
    const french = loadEvidence().series[0]!;
    const result = forecastTimeSeries({
      id: 'bakery-french-arima-211-stability-regression',
      name: french.name,
      values: french.product.definition.values,
      horizon: 12,
      method: 'arima',
      arimaOrder: { p: 2, d: 1, q: 1 },
      confidenceLevel: 0.95,
      source: { sheet: 'Operations', range: french.sourceRange },
    });
    expect(result.metrics.rmse).toBeLessThan(180);
    expect(result.forecasts).toHaveLength(12);
    expect(result.forecasts.every(({ lower, value, upper }) => [lower, value, upper].every(Number.isFinite) && lower <= value && value <= upper)).toBe(true);
    // 该回归证明搜索与一步拟合重构已进入 Oracle 数值邻域，但仍不冒充逐值一致。
    expect(Math.abs(result.metrics.rmse - french.oracle.rmse)).toBeLessThan(3);
    expect(result.metrics.rmse).not.toBe(french.oracle.rmse);
  });
});
