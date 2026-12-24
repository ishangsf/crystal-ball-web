import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PredictorResult } from '../src/engine/timeSeries';
import { forecastTimeSeries } from '../src/engine/timeSeries';
import { auditPredictorResult } from '../src/report/predictorResultContract';

const evidencePath = fileURLToPath(new URL('../artifacts/predictor-shampoo-public-api-evidence.json', import.meta.url));

type ForecastPoint = { period: number; value: number; lower: number; upper: number };
type ApiRun = {
  configuration: Record<string, unknown>;
  result: {
    fittedValues: Array<number | null>;
    residuals: Array<number | null>;
    metrics: Record<string, number>;
    forecasts: ForecastPoint[];
  };
  normalizedResultSha256: string;
};
type Difference = { oracle: number; product: number; absoluteDelta: number; relativeDelta: number; relativeDeltaBasis: string };
type Evidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  parityStatus: string;
  relatedFunctionIds: string[];
  source: {
    workbook: { path: string; sha256: string; byteLength: number; inputContractRange: string; valuesRange: string; observations: number; sourceReadOnly: boolean; workbookWritten: boolean; macrosExecuted: boolean; externalLinksUpdated: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean };
    publicApi: { assemblyPath: string; assemblySha256: string; assemblyVersion: string; executionMode: string; publicGuide: { path: string; sha256: string; documentedBestMethod: string; documentedHorizon: number; documentedInterval: string } };
  };
  configuration: { observations: number; horizon: number; methodSelectionMode: string; customArimaOrder: { p: number; d: number; q: number } };
  oraclePublicApiRuns: ApiRun[];
  repeatVerification: { runCount: number; normalizedResultSha256: Array<{ run: number; sha256: string }>; normalizedResultSha256Match: boolean; exactConfigurationMatch: boolean; exactResultMatch: boolean; exactConfigurationAndResultMatch: boolean; comparedFields: string[] };
  productBaselineComparison: {
    baselineKind: string;
    oracleGuideMethodBaseline: PredictorResult;
    numericDifferences: {
      alignment: string;
      metrics: Array<Difference & { metric: string; oracleField: string; productField: string }>;
      forecasts: Array<{ horizonOrder: number; oraclePeriod: number; productPeriod: number; value: Difference; lower: Difference; upper: Difference }>;
    };
    differences: Array<{ category: string; field: string; message: string }>;
  };
  classification: Record<string, string>;
  blockers: Array<{ id: string; category: string; message: string }>;
  recoveryConditions: string[];
};

function loadEvidence(): Evidence {
  expect(existsSync(evidencePath)).toBe(true);
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
}

function sha256(path: string): string {
  expect(existsSync(path), path).toBe(true);
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function expectDifference(value: Difference): void {
  expect([value.oracle, value.product, value.absoluteDelta, value.relativeDelta].every(Number.isFinite)).toBe(true);
  expect(value.absoluteDelta).toBeCloseTo(Math.abs(value.oracle - value.product), 10);
  expect(value.relativeDeltaBasis).toBe('oracle');
  expect(value.relativeDelta).toBeCloseTo(value.absoluteDelta / Math.abs(value.oracle), 10);
}

describe('ANA-005/GFX-004 Shampoo Predictor.Net 公开数值黄金合同', () => {
  it('只读绑定工作簿、公开程序集与指南哈希，不读取私有载荷或执行宏', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'oracle-predictor-public-api-numeric-golden',
      status: 'captured-partial-ui-report-parity',
      parityStatus: 'oracle-public-api-numeric-captured-ui-report-trend-render-gold-missing',
      relatedFunctionIds: expect.arrayContaining(['ANA-005', 'GFX-004']),
      source: {
        workbook: {
          inputContractRange: 'Model!B3:C42', valuesRange: 'Model!C4:C42', observations: 39,
          sourceReadOnly: true, workbookWritten: false, macrosExecuted: false, externalLinksUpdated: false,
          privatePayloadRead: false, privatePayloadInterpreted: false,
        },
        publicApi: {
          assemblyVersion: '11.1.4323.0',
          executionMode: 'isolated in-memory ForecastEngine; workbook not opened',
          publicGuide: { documentedBestMethod: 'ARIMA(1,1,2)', documentedHorizon: 14, documentedInterval: '95%: 2.5th and 97.5th percentiles' },
        },
      },
    });
    expect(sha256(evidence.source.workbook.path)).toBe(evidence.source.workbook.sha256);
    expect(readFileSync(evidence.source.workbook.path).byteLength).toBe(evidence.source.workbook.byteLength);
    expect(sha256(evidence.source.publicApi.assemblyPath)).toBe(evidence.source.publicApi.assemblySha256);
    expect(sha256(evidence.source.publicApi.publicGuide.path)).toBe(evidence.source.publicApi.publicGuide.sha256);
  });

  it('两次公开 API 运行的配置、数值结果和规范化摘要逐字段一致', () => {
    const evidence = loadEvidence();
    const [first, second] = evidence.oraclePublicApiRuns;
    expect(evidence.configuration).toMatchObject({ observations: 39, horizon: 14, methodSelectionMode: 'custom', customArimaOrder: { p: 1, d: 1, q: 2 } });
    expect(evidence.oraclePublicApiRuns).toHaveLength(2);
    expect(first?.configuration).toEqual(second?.configuration);
    expect(first?.result).toEqual(second?.result);
    expect(first?.normalizedResultSha256).toMatch(/^[0-9A-F]{64}$/);
    expect(first?.normalizedResultSha256).toBe(second?.normalizedResultSha256);
    expect(first?.result.fittedValues).toHaveLength(39);
    expect(first?.result.residuals).toHaveLength(39);
    expect(first?.result.forecasts).toHaveLength(14);
    expect(first?.result.forecasts.every((point, index) => point.period === index + 1 && Number.isFinite(point.value) && point.lower <= point.value && point.value <= point.upper)).toBe(true);
    expect(evidence.repeatVerification).toMatchObject({ runCount: 2, normalizedResultSha256Match: true, exactConfigurationMatch: true, exactResultMatch: true, exactConfigurationAndResultMatch: true });
    expect(evidence.repeatVerification.normalizedResultSha256.map(({ sha256: digest }) => digest)).toEqual([first?.normalizedResultSha256, second?.normalizedResultSha256]);
    expect(evidence.repeatVerification.comparedFields).toEqual(expect.arrayContaining(['configuration', 'result.fittedValues', 'result.residuals', 'result.metrics', 'result.forecasts', 'normalizedResultSha256']));
  });

  it('自主产品基线保持独立谱系，并明确记录指标、预测和区间差异', () => {
    const evidence = loadEvidence();
    const comparison = evidence.productBaselineComparison;
    expect(comparison.baselineKind).toBe('autonomous-product-baseline-not-oracle-gold');
    // Re-run current autonomous engine on the same public Shampoo definition (post B-05b ULS alignment)
    // and verify the live engine passes predictor audit cleanly while preserving historical baseline lineage.
    const liveBaseline = forecastTimeSeries(comparison.oracleGuideMethodBaseline.definition as Parameters<typeof forecastTimeSeries>[0]);
    expect(auditPredictorResult(liveBaseline)).toMatchObject({ status: 'current' });
    expect(comparison.oracleGuideMethodBaseline.runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/);
    expect(comparison.oracleGuideMethodBaseline.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(comparison.numericDifferences.alignment).toContain('forecast horizon order');
    expect(comparison.numericDifferences.metrics.map(({ metric }) => metric)).toEqual(['absolute-error', 'rmse', 'mape']);
    comparison.numericDifferences.metrics.forEach(expectDifference);
    expect(comparison.numericDifferences.forecasts).toHaveLength(14);
    comparison.numericDifferences.forecasts.forEach((item, index) => {
      expect(item).toMatchObject({ horizonOrder: index + 1, oraclePeriod: index + 1, productPeriod: index + 40 });
      expectDifference(item.value);
      expectDifference(item.lower);
      expectDifference(item.upper);
    });
    expect(comparison.differences.map(({ category, field }) => `${category}:${field}`)).toEqual(expect.arrayContaining([
      'ALG/STAT:selectedMethod', 'ALG/STAT:metrics', 'TREND:futureForecastValues/predictionIntervalBounds', 'LINEAGE:runIdentity',
    ]));
  });

  it('公开数值黄金不能升级为 Oracle UI、SVG 或报告 parity', () => {
    const evidence = loadEvidence();
    expect(evidence.parityStatus).not.toMatch(/complete|passed|已通过/i);
    expect(evidence.classification).toMatchObject({
      TREND: expect.stringContaining('UI chart geometry/SVG/snapshot missing'),
      LINEAGE: expect.stringContaining('UI/report lineage missing'),
    });
    expect(evidence.blockers.map(({ id }) => id)).toEqual(expect.arrayContaining(['PREDICTOR-UI-001', 'PREDICTOR-RENDER-001', 'PREDICTOR-REPORT-001']));
    expect(evidence.blockers.find(({ id }) => id === 'PREDICTOR-RENDER-001')?.message).toContain('SVG');
    expect(evidence.blockers.find(({ id }) => id === 'PREDICTOR-REPORT-001')?.message).toContain('报告工作簿');
    expect(evidence.recoveryConditions.join('\n')).toMatch(/UI 自动方法排序|BEST 方法/);
    expect(evidence.recoveryConditions.join('\n')).toMatch(/SVG|快照/);
    expect(evidence.recoveryConditions.join('\n')).toMatch(/Create Report 工作簿哈希/);
  });
});
