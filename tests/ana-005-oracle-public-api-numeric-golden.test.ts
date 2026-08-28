import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const evidencePath = fileURLToPath(new URL('../artifacts/predictor-shampoo-public-api-evidence.json', import.meta.url));
const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples\\Shampoo Sales.xlsx';

type NumericEvidence = {
  status: string;
  parityStatus: string;
  source: { workbook: { path: string; sha256: string; inputContractRange: string; valuesRange: string; observations: number; sourceReadOnly: boolean; workbookWritten: boolean; macrosExecuted: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean }; publicApi: { assemblyVersion: string; assemblySha256: string } };
  configuration: { observations: number; horizon: number; errorMeasure: string; forecastTechnique: string; confidenceLevel: string; methodSelectionMode: string; customArimaOrder: { p: number; d: number; q: number } };
  oraclePublicApiRuns: Array<{ configuration: { bestMethod: string; bestMethodType: string; arimaModel: { nonSeasonalAROrder: number; nonSeasonalDifference: number; nonSeasonalMAOrder: number } }; result: { fittedValues: Array<number | null>; residuals: Array<number | null>; metrics: { mad: number; mape: number; rmse: number }; forecasts: Array<{ period: number; value: number; lower: number; upper: number }> }; normalizedResultSha256: string; resultAvailability: { fittedValues: { length: number; unavailableCount: number; finiteCount: number }; residuals: { length: number; unavailableCount: number; finiteCount: number } } }>;
  repeatVerification: { runCount: number; normalizedResultSha256Match: boolean; exactConfigurationMatch: boolean; exactConfigurationAndResultMatch: boolean };
  productBaselineComparison: {
    baselineKind: string;
    oracleGuideMethodBaseline: {
      runId: string;
      modelHash: string;
      forecasts: Array<{ period: number; value: number; lower: number; upper: number }>;
    };
    numericDifferences: {
      metrics: Array<{ metric: string; oracle: number; product: number; absoluteDelta: number; relativeDelta: number }>;
      forecasts: Array<{
        horizonOrder: number;
        oraclePeriod: number;
        productPeriod: number;
        value: { oracle: number; product: number; absoluteDelta: number; relativeDelta: number };
        lower: { oracle: number; product: number; absoluteDelta: number; relativeDelta: number };
        upper: { oracle: number; product: number; absoluteDelta: number; relativeDelta: number };
      }>;
    };
    differences: Array<{ category: string; field: string; message: string }>;
  };
  classification: Record<string, string>;
  blockers: Array<{ id: string; category: string }>;
};

function loadEvidence() {
  expect(existsSync(evidencePath)).toBe(true);
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as NumericEvidence;
}

function sha256File(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

describe('ANA-005 Oracle Predictor 公开 API 数值黄金门禁', () => {
  it('绑定 Shampoo 可见输入、公开程序集和固定配置，双次结果可复现', () => {
    const evidence = loadEvidence();
    expect(evidence.status).toBe('captured-partial-ui-report-parity');
    expect(evidence.parityStatus).toBe('oracle-public-api-numeric-captured-ui-report-trend-render-gold-missing');
    expect(evidence.source.workbook.path).toBe(workbookPath);
    expect(sha256File(workbookPath)).toBe(evidence.source.workbook.sha256);
    expect(evidence.source.workbook).toMatchObject({ inputContractRange: 'Model!B3:C42', valuesRange: 'Model!C4:C42', observations: 39, sourceReadOnly: true, workbookWritten: false, macrosExecuted: false, privatePayloadRead: false, privatePayloadInterpreted: false });
    expect(evidence.configuration).toMatchObject({ observations: 39, horizon: 14, errorMeasure: 'RMSE', forecastTechnique: 'STANDARD', confidenceLevel: 'CI_95', methodSelectionMode: 'custom', customArimaOrder: { p: 1, d: 1, q: 2 } });
    expect(evidence.oraclePublicApiRuns).toHaveLength(2);
    expect(evidence.repeatVerification).toMatchObject({ runCount: 2, normalizedResultSha256Match: true, exactConfigurationMatch: true, exactConfigurationAndResultMatch: true });
    for (const run of evidence.oraclePublicApiRuns) {
      expect(run.configuration).toMatchObject({ bestMethodType: 'CustomARIMA', bestMethod: 'ARIMA(1,1,2)', arimaModel: { nonSeasonalAROrder: 1, nonSeasonalDifference: 1, nonSeasonalMAOrder: 2 } });
      expect(run.result.fittedValues).toHaveLength(39);
      expect(run.result.residuals).toHaveLength(39);
      expect(run.result.fittedValues.filter((value): value is number => Number.isFinite(value))).toHaveLength(38);
      expect(run.result.residuals.filter((value): value is number => Number.isFinite(value))).toHaveLength(38);
      expect(run.result.fittedValues[0]).toBeNull();
      expect(run.result.residuals[0]).toBeNull();
      expect(run.result.forecasts).toHaveLength(14);
      expect(run.result.metrics).toMatchObject({ rmse: 8689.858376016226, mad: 6660.969846115954, mape: 19.986844411272997 });
      expect(run.result.forecasts.every((point) => Number.isFinite(point.value) && Number.isFinite(point.lower) && Number.isFinite(point.upper) && point.lower <= point.value && point.value <= point.upper)).toBe(true);
      expect(run.resultAvailability).toMatchObject({ fittedValues: { length: 39, first: 'unavailable', firstValue: null, nullCount: 1, finiteCount: 38 }, residuals: { length: 39, first: 'unavailable', firstValue: null, nullCount: 1, finiteCount: 38 } });
    }
  });

  it('保留产品差异、数值差异和 UI/SVG/BEST 阻塞，不宣称 Oracle parity', () => {
    const evidence = loadEvidence();
    expect(evidence.productBaselineComparison.baselineKind).toBe('autonomous-product-baseline-not-oracle-gold');
    const metrics = evidence.productBaselineComparison.numericDifferences.metrics;
    const forecasts = evidence.productBaselineComparison.numericDifferences.forecasts;
    expect(metrics.map((item) => item.metric)).toEqual(['absolute-error', 'rmse', 'mape']);
    for (const item of metrics) {
      expect([item.oracle, item.product, item.absoluteDelta, item.relativeDelta].every(Number.isFinite), item.metric).toBe(true);
      expect(item.absoluteDelta, item.metric).toBeCloseTo(Math.abs(item.product - item.oracle), 12);
      expect(item.absoluteDelta, item.metric).toBeGreaterThan(0);
      expect(item.relativeDelta, item.metric).toBeGreaterThan(0);
    }

    expect(forecasts).toHaveLength(14);
    expect(forecasts.every((item) => item.oraclePeriod === item.horizonOrder && item.productPeriod === item.horizonOrder + 39)).toBe(true);
    for (const item of forecasts) {
      for (const [field, difference] of Object.entries({ value: item.value, lower: item.lower, upper: item.upper })) {
        expect(
          [difference.oracle, difference.product, difference.absoluteDelta, difference.relativeDelta].every(Number.isFinite),
          `horizon ${item.horizonOrder} ${field}`,
        ).toBe(true);
        expect(difference.absoluteDelta, `horizon ${item.horizonOrder} ${field}`).toBeCloseTo(
          Math.abs(difference.product - difference.oracle),
          12,
        );
        expect(difference.absoluteDelta, `horizon ${item.horizonOrder} ${field}`).toBeGreaterThan(0);
      }
    }

    expect(evidence.productBaselineComparison.differences).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: 'ALG/STAT', field: 'selectedMethod' }),
      expect.objectContaining({ category: 'ALG/STAT', field: 'metrics' }),
      expect.objectContaining({ category: 'TREND', field: 'futureForecastValues/predictionIntervalBounds' }),
      expect.objectContaining({ category: 'LINEAGE', field: 'runIdentity' }),
    ]));
    expect(evidence.classification).toMatchObject({
      ALG: expect.stringContaining('public Predictor.Net API'),
      STAT: expect.stringContaining('fitted values'),
      TREND: expect.stringContaining('UI chart geometry/SVG/snapshot missing'),
      LINEAGE: expect.stringContaining('UI/report lineage missing'),
    });
    expect(evidence.blockers.map((item) => item.id)).toEqual(expect.arrayContaining(['PREDICTOR-UI-001', 'PREDICTOR-RENDER-001', 'PREDICTOR-REPORT-001']));
    expect(evidence.parityStatus).not.toContain('parity-complete');
  });

  it('Oracle 与产品的 14 期预测保持各自单调收敛趋势，区间逐期扩张但仍属于 TREND 差异', () => {
    const evidence = loadEvidence();
    const oracle = evidence.oraclePublicApiRuns[0].result.forecasts;
    const product = evidence.productBaselineComparison.oracleGuideMethodBaseline.forecasts;
    expect(oracle).toHaveLength(14);
    expect(product).toHaveLength(14);

    for (const [label, points] of [['oracle', oracle], ['product', product]] as const) {
      const increments = points.slice(1).map((point, index) => point.value - points[index].value);
      expect(increments.every((value) => Number.isFinite(value) && value > 0), `${label} forecast increments`).toBe(true);
      for (let index = 1; index < increments.length; index += 1) {
        expect(increments[index], `${label} convergence at horizon ${index + 2}`).toBeLessThan(increments[index - 1]);
      }
      for (let index = 1; index < points.length; index += 1) {
        expect(points[index].lower, `${label} lower bound at horizon ${index + 1}`).toBeLessThan(points[index - 1].lower);
        expect(points[index].upper, `${label} upper bound at horizon ${index + 1}`).toBeGreaterThan(points[index - 1].upper);
      }
    }

    const valueDeltas = evidence.productBaselineComparison.numericDifferences.forecasts.map((item) => item.value.absoluteDelta);
    for (let index = 2; index < valueDeltas.length; index += 1) {
      expect(valueDeltas[index], `value delta at horizon ${index + 1}`).toBeLessThan(valueDeltas[index - 1]);
    }
    expect(evidence.productBaselineComparison.differences.find((item) => item.category === 'TREND')).toBeDefined();
    expect(evidence.parityStatus).not.toContain('parity-complete');
  });

  it('两次公开 API 黄金必须逐字段相同，不能只依赖摘要哈希标记', () => {
    const evidence = loadEvidence();
    const [first, second] = evidence.oraclePublicApiRuns;
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(first?.configuration).toEqual(second?.configuration);
    expect(first?.result.fittedValues).toEqual(second?.result.fittedValues);
    expect(first?.result.residuals).toEqual(second?.result.residuals);
    expect(first?.result.metrics).toEqual(second?.result.metrics);
    expect(first?.result.forecasts).toEqual(second?.result.forecasts);
    expect(first?.normalizedResultSha256).toBe(second?.normalizedResultSha256);
    expect(evidence.repeatVerification.exactConfigurationAndResultMatch).toBe(true);
  });
});
