import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';

const artifactPath = resolve(process.cwd(), 'artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json');
const comparisonPath = resolve(process.cwd(), 'artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json');
const rasterComparisonPath = resolve(process.cwd(), 'artifacts/ana-005-shampoo-oracle-ui-auto-raster-comparison.json');
const repeatEvidencePath = resolve(process.cwd(), 'artifacts/ana-005-shampoo-oracle-ui-auto-repeat-evidence.json');

const shampooValues = [
  15405, 12872, 22852, 15629, 11850, 13376, 19059, 15909, 15671, 16651,
  22208, 24070, 47546, 47714, 44845, 25148, 34960, 34400, 36178, 31586,
  41119, 36598, 44996, 26099, 30495, 37227, 30187, 41903, 50777, 46956,
  51015, 33840, 45262, 49783, 50721, 39621, 62190, 51687, 42225,
];

type ForecastRow = { dateLabel: string; lower: number; value: number; upper: number };
type Evidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  parityStatus: string;
  scope: Record<string, boolean | string>;
  source: { sha256: string; byteLength: number; sheet: string; visibleInputRange: string; seriesRange: string; observations: number; cadence: string };
  wizardConfiguration: { horizon: number; fillMissingValues: boolean; adjustOutliers: boolean; detectedSeasonality: string; methodFamilies: string[]; nonseasonalMethods: string[]; forecastTechnique: string; errorMeasure: string; confidenceInterval: { lowerPercentile: number; upperPercentile: number } };
  oracleResult: {
    bestMethod: { canonicalMethod: string; rank: number; rmse: number; theilsU: number; durbinWatson: number; parameters: { alpha: number; beta: number } };
    rankedMethods: Array<{ rank: number; canonicalMethod: string; rmse: number; arimaOrder?: { p: number; d: number; q: number } }>;
    forecasts: ForecastRow[];
  };
  nativeReport: { path: string; sha256: string; byteLength: number; sheet: string; usedRange: string; embeddedChartEntry: string };
  oracleChartRaster: { path: string; sha256: string; byteLength: number; width: number; height: number; productDerived: boolean; oracleRasterGold: boolean };
  repeatVerification: {
    artifact: string; status: string; sameSourceHash: boolean; sameWizardConfiguration: boolean;
    sameBestMethodAtDisplayedPrecision: boolean; sameStatisticsAtDisplayedPrecision: boolean;
    sameParameterValuesAtDisplayedPrecision: boolean; exactSecondNativeReportAvailable: boolean;
    sameReportValuesExcludingCreationTimestamp: boolean; exactBinary64RepeatClaimed: boolean;
    sameEmbeddedChartBytes: boolean; pixelRepeatClaimed: boolean;
    nativeReport: { path: string; sha256: string; byteLength: number; sheet: string; usedRange: string };
    oracleChartRaster: { path: string; sha256: string; byteLength: number; width: number; height: number };
    screenshot: { path: string; sha256: string; byteLength: number; width: number; height: number };
  };
  separationFromPublicGuideBaseline: { publicGuideMethod: string; publicGuideHorizon: number; mustNotReplaceOrRelabel: boolean };
  autonomousBaselineAtCapture: { selectedMethod: string; rmse: number; forecastHorizon: number; parityWithOracleUiAutomatic: boolean };
  releaseGate: Record<string, string | string[]>;
};

function loadEvidence(): Evidence {
  return JSON.parse(readFileSync(artifactPath, 'utf8')) as Evidence;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(resolve(process.cwd(), path))).digest('hex').toUpperCase();
}

describe('ANA-005/GFX-004 Shampoo Oracle UI 自动预测原生证据', () => {
  it('绑定只读来源、自动向导配置、原生报告和原生图表的精确哈希', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'oracle-predictor-ui-automatic-native-report-and-chart',
      status: 'oracle-ui-auto-numeric-raster-and-exact-repeat-captured', parityStatus: 'engineering-numeric-aligned-exact-oracle-repeat-confirmed-product-pixel-different',
      scope: {
        sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, sourceWorkbookMacrosExecuted: false,
        sourceWorkbookExternalLinksUpdated: false, oraclePrivatePayloadRead: false,
        oraclePrivatePayloadInterpreted: false, autonomousRuntimeDependencyOnOracle: false,
      },
      source: { sheet: 'Model', visibleInputRange: 'Model!B3:C42', seriesRange: '$C$4:$C$42', observations: 39, cadence: 'week' },
      wizardConfiguration: {
        horizon: 12, fillMissingValues: true, adjustOutliers: false, detectedSeasonality: 'nonseasonal',
        methodFamilies: ['nonseasonal', 'arima'], forecastTechnique: 'standard', errorMeasure: 'rmse',
        confidenceInterval: { lowerPercentile: 2.5, upperPercentile: 97.5 },
      },
    });
    expect(evidence.wizardConfiguration.nonseasonalMethods).toContain('double-exponential-smoothing');
    expect(evidence.nativeReport).toMatchObject({ sha256: 'A72DA451FA068315E31F6C661FD5820E8ED6F6F6331B755F0D5DF152C442083D', byteLength: 31567, sheet: '报表', usedRange: 'A1:J91', embeddedChartEntry: 'xl/media/image1.png' });
    expect(evidence.oracleChartRaster).toMatchObject({ sha256: '485806AE2DCE331D6A3D2F30E78A8819F6098C78F5D9A8DF572D5AAE81661DDB', byteLength: 16642, width: 546, height: 326, productDerived: false, oracleRasterGold: true });
    expect(sha256(evidence.nativeReport.path)).toBe(evidence.nativeReport.sha256);
    expect(sha256(evidence.oracleChartRaster.path)).toBe(evidence.oracleChartRaster.sha256);
    expect(readFileSync(resolve(process.cwd(), evidence.nativeReport.path))).toHaveLength(evidence.nativeReport.byteLength);
    expect(readFileSync(resolve(process.cwd(), evidence.oracleChartRaster.path))).toHaveLength(evidence.oracleChartRaster.byteLength);
  });

  it('锁定最佳方法、前三名排序和12期有限有序预测数值', () => {
    const evidence = loadEvidence();
    expect(evidence.oracleResult.bestMethod).toEqual({
      displayName: '二次指数平滑法', canonicalMethod: 'double-exponential-smoothing', rank: 1,
      rmse: 8738.807257320806, theilsU: 0.9247610685642486, durbinWatson: 1.7973170445531228,
      parameters: { alpha: 0.4369104502259221, beta: 0.015059409770449159 },
    });
    expect(evidence.oracleResult.rankedMethods.slice(0, 3)).toMatchObject([
      { rank: 1, canonicalMethod: 'double-exponential-smoothing', rmse: 8738.807257320806 },
      { rank: 2, canonicalMethod: 'arima', arimaOrder: { p: 0, d: 1, q: 1 }, rmse: 8755.148895967252 },
      { rank: 3, canonicalMethod: 'single-exponential-smoothing', rmse: 8755.374837396135 },
    ]);
    expect(evidence.oracleResult.forecasts).toHaveLength(12);
    expect(evidence.oracleResult.forecasts.map(({ dateLabel }) => dateLabel)).toEqual(['1-Oct', '8-Oct', '15-Oct', '22-Oct', '29-Oct', '5-Nov', '12-Nov', '19-Nov', '26-Nov', '3-Dec', '10-Dec', '17-Dec']);
    expect(evidence.oracleResult.forecasts.every(({ lower, value, upper }) => [lower, value, upper].every(Number.isFinite) && lower <= value && value <= upper)).toBe(true);
    expect(evidence.oracleResult.forecasts[0]).toEqual({ dateLabel: '1-Oct', lower: 31480.584868437712, value: 48608.2975404962, upper: 65736.01021255468 });
    expect(evidence.oracleResult.forecasts[11]).toEqual({ dateLabel: '17-Dec', lower: 19072.756631960438, value: 52663.49953023967, upper: 86254.2424285189 });
  });

  it('与公开指南 Custom ARIMA(1,1,2)/14期证据严格隔离，产品派生结果不得冒充 Oracle gold', () => {
    const evidence = loadEvidence();
    expect(evidence.separationFromPublicGuideBaseline).toMatchObject({ publicGuideMethod: 'ARIMA(1,1,2)', publicGuideHorizon: 14, mustNotReplaceOrRelabel: true });
    expect(evidence.oracleChartRaster.productDerived).toBe(false);
    expect(evidence.autonomousBaselineAtCapture).toMatchObject({ selectedMethod: 'linear-trend', rmse: 8069.043954506237, forecastHorizon: 12, parityWithOracleUiAutomatic: false });
    expect(evidence.releaseGate).toMatchObject({
      numericParity: 'matched-within-engineering-tolerance-not-bitwise',
      methodSelectionParity: 'matched-double-exponential-selected',
      chartParity: 'different-not-pixel-identical',
      repeatability: 'oracle-binary64-values-and-chart-bytes-exact-repeat-confirmed',
    });
  });

  it('绑定第二次独立 Oracle UI 原生报告并关闭 Oracle 自身 binary64/图表字节重复门禁', () => {
    const evidence = loadEvidence();
    const repeat = JSON.parse(readFileSync(repeatEvidencePath, 'utf8')) as {
      status: string;
      source: { sha256: string; sourceWorkbookReadOnly: boolean; sourceWorkbookWritten: boolean };
      displayedResult: Record<string, unknown>;
      screenshot: { path: string; sha256: string; byteLength: number; width: number; height: number; productDerived: boolean; oracleUiEvidence: boolean };
      nativeReport: { path: string; sha256: string; byteLength: number; sheet: string; usedRange: string; embeddedChartEntry: string; sourceWorkbookWritten: boolean };
      oracleChartRaster: { path: string; sha256: string; byteLength: number; width: number; height: number; exactByteMatchWithFirstRun: boolean; productDerived: boolean; oracleUiEvidence: boolean };
      comparisonToFirstRun: Record<string, unknown>;
    };
    expect(evidence.repeatVerification).toMatchObject({
      artifact: 'artifacts/ana-005-shampoo-oracle-ui-auto-repeat-evidence.json',
      status: 'matched-at-oracle-binary64-and-chart-byte-level',
      sameSourceHash: true,
      sameWizardConfiguration: true,
      sameBestMethodAtDisplayedPrecision: true,
      sameStatisticsAtDisplayedPrecision: true,
      sameParameterValuesAtDisplayedPrecision: true,
      exactSecondNativeReportAvailable: true,
      sameReportValuesExcludingCreationTimestamp: true,
      exactBinary64RepeatClaimed: true,
      sameEmbeddedChartBytes: true,
      pixelRepeatClaimed: true,
    });
    expect(repeat).toMatchObject({
      status: 'matched-at-oracle-binary64-and-chart-byte-level',
      source: { sha256: evidence.source.sha256, sourceWorkbookReadOnly: true, sourceWorkbookWritten: false },
      displayedResult: {
        bestMethod: '二次指数平滑法', rmse: '8,739', theilsU: '0.9248', durbinWatson: '1.80',
        alpha: '0.4369', beta: '0.0151', historyCount: 39, screenedValues: 0,
        repeatMatchesFirstRunAtDisplayedPrecision: true,
      },
      comparisonToFirstRun: {
        sameSourceHash: true, sameWizardConfiguration: true, sameBestMethodAtDisplayedPrecision: true,
        sameStatisticsAtDisplayedPrecision: true, sameParameterValuesAtDisplayedPrecision: true,
        exactSecondNativeReportAvailable: true, sameReportValuesExcludingCreationTimestamp: true,
        exactBinary64RepeatClaimed: true, sameEmbeddedChartBytes: true, pixelRepeatClaimed: true,
      },
    });
    expect(repeat.screenshot).toMatchObject({ width: 836, height: 534, byteLength: 76653, productDerived: false, oracleUiEvidence: true });
    expect(sha256(repeat.screenshot.path)).toBe(repeat.screenshot.sha256);
    expect(readFileSync(resolve(process.cwd(), repeat.screenshot.path))).toHaveLength(repeat.screenshot.byteLength);
    expect(sha256(evidence.repeatVerification.screenshot.path)).toBe(evidence.repeatVerification.screenshot.sha256);
    expect(repeat.nativeReport).toMatchObject({
      sha256: '7907A5DA0A4B975AAD4AF00F336D6C397CFDD648D7486555C0BA85E46078DE2F',
      byteLength: 31568, sheet: '报表', usedRange: 'A1:J91', embeddedChartEntry: 'xl/media/image1.png', sourceWorkbookWritten: false,
    });
    expect(repeat.oracleChartRaster).toMatchObject({
      sha256: evidence.oracleChartRaster.sha256, byteLength: 16642, width: 546, height: 326,
      exactByteMatchWithFirstRun: true, productDerived: false, oracleUiEvidence: true,
    });
    expect(sha256(repeat.nativeReport.path)).toBe(repeat.nativeReport.sha256);
    expect(readFileSync(resolve(process.cwd(), repeat.nativeReport.path))).toHaveLength(repeat.nativeReport.byteLength);
    expect(sha256(repeat.oracleChartRaster.path)).toBe(repeat.oracleChartRaster.sha256);
    expect(readFileSync(resolve(process.cwd(), repeat.oracleChartRaster.path))).toEqual(
      readFileSync(resolve(process.cwd(), evidence.oracleChartRaster.path)),
    );
    expect(evidence.repeatVerification.nativeReport).toMatchObject({
      path: repeat.nativeReport.path, sha256: repeat.nativeReport.sha256, byteLength: repeat.nativeReport.byteLength,
      sheet: repeat.nativeReport.sheet, usedRange: repeat.nativeReport.usedRange,
    });
    expect(evidence.repeatVerification.oracleChartRaster).toMatchObject({
      path: repeat.oracleChartRaster.path, sha256: repeat.oracleChartRaster.sha256,
      byteLength: repeat.oracleChartRaster.byteLength, width: repeat.oracleChartRaster.width, height: repeat.oracleChartRaster.height,
    });
  });

  it('产品相同输入自动选择对齐 Oracle double exponential，并将二进制末位差异与严格一致分开记录', () => {
    const oracle = loadEvidence().oracleResult;
    const product = forecastTimeSeries({ id: 'shampoo-oracle-ui-auto-contract', name: 'Unit Sales', values: shampooValues, horizon: 12, method: 'auto', confidenceLevel: 0.95, source: { sheet: 'Model', range: 'Model!C4:C42', seriesId: 'C' } });
    expect(product.selectedMethod).toBe('holt');
    expect(Math.abs(product.metrics.rmse - oracle.bestMethod.rmse)).toBeLessThanOrEqual(1e-9);
    const maximumDifference = (field: 'value' | 'lower' | 'upper') => product.forecasts.reduce((maximum, row, index) => (
      Math.max(maximum, Math.abs(row[field] - oracle.forecasts[index]![field]))
    ), 0);
    expect(maximumDifference('value')).toBeLessThanOrEqual(1e-3);
    expect(maximumDifference('lower')).toBeLessThanOrEqual(1e-3);
    expect(maximumDifference('upper')).toBeLessThanOrEqual(1e-3);
    // Oracle and the autonomous optimizer choose different binary64 points on
    // a numerically flat optimum. Do not relabel engineering parity as a
    // bit-for-bit vendor-runtime clone.
    expect(maximumDifference('value')).toBeGreaterThan(0);
  });

  it('绑定产品 546x326 栅格、差异图与非逐像素一致结论', () => {
    const comparison = JSON.parse(readFileSync(comparisonPath, 'utf8')) as {
      comparison: { status: string; engineeringToleranceMatch: boolean; exactNumericMatch: boolean };
      graphComparison: {
        productRasterAvailable: boolean;
        exactPixelMatch: boolean;
        pixelComparisonStatus: string;
        numericGeometryAligned: boolean;
        pixelParityClaimed: boolean;
        productRaster: { path: string; sha256: string; width: number; height: number };
        metrics: { differenceRaster: string; differentPixelCount: number; differentPixelRatio: number; meanAbsoluteChannelError: number; rootMeanSquaredChannelError: number; luminanceCorrelation: number };
      };
    };
    const raster = JSON.parse(readFileSync(rasterComparisonPath, 'utf8')) as {
      product: { path: string; sha256: string; width: number; height: number };
      comparison: { status: string; exactPixelMatch: boolean; differenceRaster: string };
      interpretation: { numericGeometryAligned: boolean; pixelParityClaimed: boolean; autonomousRuntimeDependencyOnOracle: boolean };
    };
    expect(comparison.comparison).toMatchObject({ status: 'matched-within-engineering-tolerance', engineeringToleranceMatch: true, exactNumericMatch: false });
    expect(comparison.graphComparison).toMatchObject({
      productRasterAvailable: true,
      exactPixelMatch: false,
      pixelComparisonStatus: 'different-not-pixel-identical',
      numericGeometryAligned: true,
      pixelParityClaimed: false,
    });
    expect(comparison.graphComparison.productRaster).toMatchObject({ width: 546, height: 326 });
    expect(sha256(comparison.graphComparison.productRaster.path)).toBe(comparison.graphComparison.productRaster.sha256);
    expect(sha256(raster.product.path)).toBe(raster.product.sha256);
    expect(raster.comparison).toMatchObject({ status: 'different-not-pixel-identical', exactPixelMatch: false });
    expect(resolve(process.cwd(), raster.comparison.differenceRaster)).toBe(resolve(process.cwd(), comparison.graphComparison.metrics.differenceRaster));
    expect(readFileSync(resolve(process.cwd(), raster.comparison.differenceRaster)).byteLength).toBeGreaterThan(0);
    for (const metric of ['differentPixelCount', 'differentPixelRatio', 'meanAbsoluteChannelError', 'rootMeanSquaredChannelError', 'luminanceCorrelation'] as const) {
      expect(Number.isFinite(comparison.graphComparison.metrics[metric])).toBe(true);
    }
    expect(raster.interpretation).toMatchObject({ numericGeometryAligned: true, pixelParityClaimed: false, autonomousRuntimeDependencyOnOracle: false });
  });
});
