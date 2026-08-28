import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRangeTable } from '../src/model/rangeData';

type Gate = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  parityStatus: string;
  example: string;
  safety: Record<string, boolean>;
  source: {
    workbook: { path: string; sha256: string; byteLength: number; sheet: string; inputContractRange: string; valuesRange: string; observations: number; columns: number; cadence: string };
    publicApi: { product: string; assemblyPath: string; assemblySha256: string; assemblyVersion: string; executionMode: string };
    publicGuide: { path: string; sha256: string; documentedBestMethod: string; documentedHorizon: number; documentedInterval: string };
  };
  configuration: { seriesName: string; observations: number; horizon: number; errorMeasure: string; forecastTechnique: string; confidenceLevel: string; methodSelectionMode: string; customArimaOrder: { p: number; d: number; q: number }; seasonalArimaOrder: null };
  publicApiOutput: { evidence: string; runCount: number; exactConfigurationMatch: boolean; exactResultMatch: boolean; normalizedResultSha256: string; fittedValues: { length: number; nullCount: number; finiteCount: number }; residuals: { length: number; nullCount: number; finiteCount: number }; metrics: { mad: number; mape: number; rmse: number }; futureForecasts: { count: number; firstPeriod: number; lastPeriod: number; interval: string } };
  productBaseline: { evidence: string; status: string; baselineKind: string; productResultsAreOracleGoldenResults: boolean; productRunIdAssigned: boolean; comparisonAllowed: string };
  oracleGoldGaps: string[];
  recoveryConditions: string[];
};

type PublicApiEvidence = {
  status: string;
  parityStatus: string;
  source: { workbook: { path: string; sha256: string; byteLength: number; inputContractRange: string; valuesRange: string; observations: number; sourceReadOnly: boolean; workbookWritten: boolean; macrosExecuted: boolean; externalLinksUpdated: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean }; publicApi: { assemblyPath: string; assemblySha256: string; assemblyVersion: string; publicGuide: { path: string; sha256: string } } };
  configuration: { observations: number; horizon: number; errorMeasure: string; forecastTechnique: string; confidenceLevel: string; methodSelectionMode: string; customArimaOrder: { p: number; d: number; q: number } };
  oraclePublicApiRuns: Array<{ configuration: { bestMethod: string; bestMethodType: string; arimaModel: { nonSeasonalAROrder: number; nonSeasonalDifference: number; nonSeasonalMAOrder: number; seasonalAROrder: number; seasonalDifference: number; seasonalMAOrder: number; seasonality: number } }; result: { fittedValues: Array<number | null>; residuals: Array<number | null>; metrics: { mad: number; mape: number; rmse: number }; forecasts: Array<{ period: number; value: number; lower: number; upper: number }> }; normalizedResultSha256: string }>;
  repeatVerification: { runCount: number; normalizedResultSha256Match: boolean; exactConfigurationMatch: boolean; exactResultMatch: boolean; exactConfigurationAndResultMatch: boolean };
  blockers: Array<{ id: string; category: string; message: string }>;
  recoveryConditions: string[];
};

const gatePath = fileURLToPath(new URL('../artifacts/ana-005-shampoo-public-api-release-gate.json', import.meta.url));
const publicEvidencePath = fileURLToPath(new URL('../artifacts/predictor-shampoo-public-api-evidence.json', import.meta.url));
const inputBaselinePath = fileURLToPath(new URL('../artifacts/predictor-examples-input-contract.json', import.meta.url));

function load<T>(path: string): T {
  expect(existsSync(path), path).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

describe('ANA-005 Shampoo Sales 公开 Predictor API 字段级门禁', () => {
  it('真实文件和可见输入区域哈希/形状与公开 API 证据一致', () => {
    const gate = load<Gate>(gatePath);
    const evidence = load<PublicApiEvidence>(publicEvidencePath);
    const workbook = new Uint8Array(readFileSync(gate.source.workbook.path));
    const parsed = importXlsxForCompatibilityValidation(workbook);
    const table = extractNumericRangeTable(parsed.sheetCells, gate.source.workbook.inputContractRange, true);

    expect(gate).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'ana-005-shampoo-public-api-release-gate',
      status: 'captured-partial-not-oracle-ui-parity',
      parityStatus: 'oracle-public-api-numeric-captured-ui-report-trend-render-gold-missing',
      example: 'Shampoo Sales.xlsx',
    });
    expect(sha256(gate.source.workbook.path)).toBe(gate.source.workbook.sha256);
    expect(workbook.byteLength).toBe(gate.source.workbook.byteLength);
    expect(parsed.sheets).toContain(gate.source.workbook.sheet);
    expect(parsed.sheetCells.CB_DATA_).toBeUndefined();
    expect(parsed.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');
    expect(table).toMatchObject({ rowCount: 39 });
    expect(table?.columns).toHaveLength(2);
    expect(table?.columns.flatMap((column) => column.values).every(Number.isFinite)).toBe(true);
    expect(evidence.source.workbook).toMatchObject({
      path: gate.source.workbook.path,
      sha256: gate.source.workbook.sha256,
      byteLength: gate.source.workbook.byteLength,
      inputContractRange: gate.source.workbook.inputContractRange,
      valuesRange: gate.source.workbook.valuesRange,
      observations: 39,
      sourceReadOnly: true,
      workbookWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      privatePayloadRead: false,
      privatePayloadInterpreted: false,
    });
    expect(sha256(gate.source.publicApi.assemblyPath)).toBe(gate.source.publicApi.assemblySha256);
    expect(sha256(gate.source.publicGuide.path)).toBe(gate.source.publicGuide.sha256);
    expect(evidence.source.publicApi).toMatchObject({ assemblyPath: gate.source.publicApi.assemblyPath, assemblySha256: gate.source.publicApi.assemblySha256, assemblyVersion: gate.source.publicApi.assemblyVersion, publicGuide: { path: gate.source.publicGuide.path, sha256: gate.source.publicGuide.sha256 } });
  });

  it('两次公开 Predictor API 运行逐字段复现，并锁定方法/参数/指标/预测长度', () => {
    const gate = load<Gate>(gatePath);
    const evidence = load<PublicApiEvidence>(publicEvidencePath);
    expect(evidence).toMatchObject({ status: 'captured-partial-ui-report-parity', parityStatus: gate.parityStatus, configuration: { seriesName: gate.configuration.seriesName, observations: gate.configuration.observations, horizon: gate.configuration.horizon, errorMeasure: gate.configuration.errorMeasure, forecastTechnique: gate.configuration.forecastTechnique, confidenceLevel: gate.configuration.confidenceLevel, methodSelectionMode: gate.configuration.methodSelectionMode, customArimaOrder: gate.configuration.customArimaOrder } });
    expect(evidence.oraclePublicApiRuns).toHaveLength(gate.publicApiOutput.runCount);
    expect(evidence.repeatVerification).toMatchObject({ runCount: 2, normalizedResultSha256Match: true, exactConfigurationMatch: true, exactResultMatch: true, exactConfigurationAndResultMatch: true });
    const first = evidence.oraclePublicApiRuns[0]!;
    const second = evidence.oraclePublicApiRuns[1]!;
    expect(first.configuration).toEqual(second.configuration);
    expect(first.result).toEqual(second.result);
    expect(first.normalizedResultSha256).toBe(gate.publicApiOutput.normalizedResultSha256);
    expect(first).toMatchObject({ configuration: { bestMethod: 'ARIMA(1,1,2)', bestMethodType: 'CustomARIMA', arimaModel: { nonSeasonalAROrder: 1, nonSeasonalDifference: 1, nonSeasonalMAOrder: 2, seasonalAROrder: 0, seasonalDifference: 0, seasonalMAOrder: 0, seasonality: 1 } } });
    expect(first.result.fittedValues).toHaveLength(gate.publicApiOutput.fittedValues.length);
    expect(first.result.residuals).toHaveLength(gate.publicApiOutput.residuals.length);
    expect(first.result.fittedValues.filter((value): value is number => Number.isFinite(value))).toHaveLength(gate.publicApiOutput.fittedValues.finiteCount);
    expect(first.result.residuals.filter((value): value is number => Number.isFinite(value))).toHaveLength(gate.publicApiOutput.residuals.finiteCount);
    expect(first.result.fittedValues.filter((value) => value === null)).toHaveLength(gate.publicApiOutput.fittedValues.nullCount);
    expect(first.result.residuals.filter((value) => value === null)).toHaveLength(gate.publicApiOutput.residuals.nullCount);
    expect(first.result.metrics).toMatchObject(gate.publicApiOutput.metrics);
    expect(first.result.forecasts).toHaveLength(gate.publicApiOutput.futureForecasts.count);
    expect(first.result.forecasts[0]?.period).toBe(gate.publicApiOutput.futureForecasts.firstPeriod);
    expect(first.result.forecasts.at(-1)?.period).toBe(gate.publicApiOutput.futureForecasts.lastPeriod);
    expect(first.result.forecasts.every((point) => [point.period, point.value, point.lower, point.upper].every(Number.isFinite) && point.lower <= point.value && point.value <= point.upper)).toBe(true);
  });

  it('明确分离公开数值 API、产品自主 baseline 与 Oracle UI/报告/图形黄金缺口', () => {
    const gate = load<Gate>(gatePath);
    const evidence = load<PublicApiEvidence>(publicEvidencePath);
    const baseline = load<{ status: string; scope: { productResultsAreOracleGoldenResults: boolean; productRunIdAssigned: boolean } }>(inputBaselinePath);

    expect(gate.safety).toEqual({ sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, macrosExecuted: false, externalLinksUpdated: false, privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false, workbookOpenedByPublicApi: false });
    expect(gate.productBaseline).toMatchObject({ status: 'partial-not-oracle-parity', baselineKind: 'autonomous-product-baseline-not-oracle-gold', productResultsAreOracleGoldenResults: false, productRunIdAssigned: true });
    expect(baseline).toMatchObject({ status: 'partial-not-oracle-parity', scope: { productResultsAreOracleGoldenResults: false, productRunIdAssigned: true } });
    expect(evidence.blockers.map(({ id }) => id)).toEqual(expect.arrayContaining(['PREDICTOR-UI-001', 'PREDICTOR-RENDER-001', 'PREDICTOR-REPORT-001']));
    expect(gate.oracleGoldGaps).toEqual(expect.arrayContaining(['Oracle Predictor UI 自动方法排序与 BEST 方法选择黄金', 'Predictor Results UI 的历史/拟合/预测/区间带 SVG 或快照黄金', 'Create Report 生成的 Oracle Predictor 报告工作簿及字段黄金']));
    expect(gate.recoveryConditions.join('\n')).toMatch(/自动方法排名|BEST 方法/);
    expect(gate.recoveryConditions.join('\n')).toMatch(/SVG|快照/);
    expect(gate.recoveryConditions.join('\n')).toMatch(/runId|模型哈希/);
    expect(evidence.recoveryConditions.join('\n')).toMatch(/两次|逐字段/);
    expect(gate.parityStatus).not.toMatch(/complete|passed|已通过/i);
  });
});
