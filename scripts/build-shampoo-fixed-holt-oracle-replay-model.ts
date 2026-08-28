import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { forecastTimeSeries, type TimeSeriesResult } from '../src/engine/timeSeries';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import type { ModelObject, WorkbookModel } from '../src/types';

const INPUT_PATH = resolve('artifacts/Shampoo-Sales-visible-input-only.xlsx');
const EVIDENCE_PATH = resolve('artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json');
const OUTPUT_PATH = resolve(process.argv[2] ?? 'artifacts/shampoo-sales-oracle-fixed-holt-replay.cbw.json');
const INPUT_SHA256 = '402CFE30E6575055DA2BA05E78E5B1C29DDE01ACC2C1EAEE45C85E712F0705E1';
const ORACLE_SOURCE_SHA256 = '3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD';
const CAPTURED_AT = '2026-08-26T23:54:00+08:00';
const ALPHA = 0.4369104502259221;
const BETA = 0.015059409770449159;
const HORIZON = 12;

type OracleForecast = { dateLabel: string; value: number; lower: number; upper: number };
type OracleEvidence = {
  schemaVersion: string;
  capturedAt: string;
  status: string;
  scope: {
    oracleProduct: string;
    sourceWorkbookReadOnly: boolean;
    sourceWorkbookWritten: boolean;
    sourceWorkbookMacrosExecuted: boolean;
    sourceWorkbookExternalLinksUpdated: boolean;
    oraclePrivatePayloadRead: boolean;
    oraclePrivatePayloadInterpreted: boolean;
    autonomousRuntimeDependencyOnOracle: boolean;
  };
  source: {
    fileName: string;
    sha256: string;
    sheet: string;
    visibleInputRange: string;
    seriesRange: string;
    seriesName: string;
    observations: number;
    cadence: string;
  };
  wizardConfiguration: {
    horizon: number;
    detectedSeasonality: string;
    forecastTechnique: string;
    errorMeasure: string;
    confidenceInterval: { lowerPercentile: number; upperPercentile: number };
  };
  oracleResult: {
    bestMethod: {
      canonicalMethod: string;
      rmse: number;
      parameters: { alpha: number; beta: number };
    };
    forecasts: OracleForecast[];
  };
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertFinite(value: unknown, message: string): asserts value is number {
  assert(typeof value === 'number' && Number.isFinite(value), message);
}

function validateEvidence(evidence: OracleEvidence): void {
  assert(evidence.schemaVersion === '1.0.0', 'Shampoo Oracle 自动证据版本不受支持。');
  assert(evidence.status === 'oracle-ui-auto-numeric-raster-and-exact-repeat-captured', 'Shampoo Oracle 自动证据未完成。');
  assert(evidence.capturedAt === CAPTURED_AT, 'Shampoo Oracle 证据时间未绑定已审计输入。');
  assert(evidence.scope.oracleProduct === 'Oracle Crystal Ball Predictor', 'Shampoo 证据产品来源不符合公开 Predictor 合同。');
  assert(evidence.scope.sourceWorkbookReadOnly && !evidence.scope.sourceWorkbookWritten && !evidence.scope.sourceWorkbookMacrosExecuted && !evidence.scope.sourceWorkbookExternalLinksUpdated && !evidence.scope.oraclePrivatePayloadRead && !evidence.scope.oraclePrivatePayloadInterpreted && !evidence.scope.autonomousRuntimeDependencyOnOracle, 'Shampoo 证据不满足只读、禁宏、禁外链、无私有载荷和无运行时依赖门禁。');
  assert(evidence.source.fileName === 'Shampoo Sales.xlsx' && evidence.source.sha256 === ORACLE_SOURCE_SHA256, 'Shampoo Oracle 原始来源 SHA 不符合已绑定公开证据。');
  assert(evidence.source.sheet === 'Model' && evidence.source.visibleInputRange === 'Model!B3:C42' && evidence.source.seriesRange === '$C$4:$C$42' && evidence.source.seriesName === 'Unit Sales' && evidence.source.observations === 39 && evidence.source.cadence === 'week', 'Shampoo Oracle 可见来源区域不符合已绑定合同。');
  assert(evidence.wizardConfiguration.horizon === HORIZON && evidence.wizardConfiguration.detectedSeasonality === 'nonseasonal' && evidence.wizardConfiguration.forecastTechnique === 'standard' && evidence.wizardConfiguration.errorMeasure === 'rmse' && evidence.wizardConfiguration.confidenceInterval.lowerPercentile === 2.5 && evidence.wizardConfiguration.confidenceInterval.upperPercentile === 97.5, 'Shampoo Oracle Predictor 配置不符合固定 Holt 回放合同。');
  assert(evidence.oracleResult.bestMethod.canonicalMethod === 'double-exponential-smoothing', 'Shampoo Oracle 最佳方法不是已确认的二次指数平滑法。');
  assert(Object.is(evidence.oracleResult.bestMethod.parameters.alpha, ALPHA) && Object.is(evidence.oracleResult.bestMethod.parameters.beta, BETA), 'Shampoo Oracle Holt 参数不是已确认的公开参数。');
  assert(Number.isFinite(evidence.oracleResult.bestMethod.rmse) && evidence.oracleResult.forecasts.length === HORIZON, 'Shampoo Oracle RMSE 或预测期数无效。');
  for (const point of evidence.oracleResult.forecasts) {
    assertFinite(point.value, 'Shampoo Oracle 预测值必须有限。');
    assertFinite(point.lower, 'Shampoo Oracle 预测下界必须有限。');
    assertFinite(point.upper, 'Shampoo Oracle 预测上界必须有限。');
  }
}

function validateInput(inputBytes: Uint8Array) {
  assert(sha256(inputBytes) === INPUT_SHA256, 'Shampoo 可见输入工作簿 SHA 不符合已绑定公开输入。');
  const parsed = importXlsxForCompatibilityValidation(inputBytes);
  assert(parsed.sheets.length === 1 && parsed.sheets[0] === 'Model' && parsed.activeSheet === 'Model', 'Shampoo 可见输入工作簿必须只包含活动 Model 表。');
  const cells = parsed.sheetCells.Model ?? {};
  assert(cells.B3?.value === 'Week' && cells.C3?.value === 'Unit Sales', 'Shampoo 可见输入表头不符合 Model!B3:C42 合同。');
  const periodSerials: number[] = [];
  const values: number[] = [];
  for (let row = 4; row <= 42; row += 1) {
    const period = cells[`B${row}`]?.value;
    assert(typeof period === 'number' && Number.isFinite(period) && Number.isSafeInteger(period), `Shampoo 可见输入 Model!B${row} 必须是有限 Excel 日期序列。`);
    periodSerials.push(period);
    const value = cells[`C${row}`]?.value;
    assertFinite(value, `Shampoo 可见输入 Model!C${row} 必须是有限数值。`);
    values.push(value);
  }
  assert(values.length === 39, 'Shampoo 可见输入观测数必须为 39。');
  assert(periodSerials[0] === 42005 && periodSerials.at(-1) === 42271 && periodSerials.every((period, index) => index === 0 || period - periodSerials[index - 1]! === 7), 'Shampoo 可见输入期间必须是从 42005 到 42271 的等距周序列。');
  return { parsed, values, periodSerials };
}

function excelSerialLabel(serial: number): string {
  const date = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date.getUTCDate()}-${months[date.getUTCMonth()]}`;
}

function compareReplay(result: TimeSeriesResult, evidence: OracleEvidence): void {
  assert(Object.is(result.metrics.rmse, evidence.oracleResult.bestMethod.rmse), `固定 Holt RMSE 未逐位一致：${result.metrics.rmse} != ${evidence.oracleResult.bestMethod.rmse}`);
  assert(result.forecasts.length === HORIZON, '固定 Holt 回放预测期数不一致。');
  for (const [index, actual] of result.forecasts.entries()) {
    const expected = evidence.oracleResult.forecasts[index];
    assert(expected !== undefined && Object.is(actual.value, expected.value) && Object.is(actual.lower, expected.lower) && Object.is(actual.upper, expected.upper), `固定 Holt 第 ${index + 1} 期预测/区间未逐位一致。`);
  }
}

const inputBytes = new Uint8Array(readFileSync(INPUT_PATH));
const evidence = JSON.parse(readFileSync(EVIDENCE_PATH, 'utf8')) as OracleEvidence;
validateEvidence(evidence);
const { parsed, values, periodSerials } = validateInput(inputBytes);
const periodLabels = periodSerials.map(String);
const futurePeriodLabels = Array.from({ length: HORIZON }, (_, index) => excelSerialLabel(periodSerials.at(-1)! + 7 * (index + 1)));
assert(futurePeriodLabels.every((label, index) => label === evidence.oracleResult.forecasts[index]?.dateLabel), 'Shampoo Oracle 未来期间标签无法由可见周序列确定性推导。');
const workbookId = 'shampoo-sales-visible-input-only';
const definition = {
  id: 'shampoo-sales-fixed-holt',
  name: 'Unit Sales',
  values,
  horizon: HORIZON,
  method: 'holt' as const,
  confidenceLevel: 0.95,
  holtParameters: { alpha: ALPHA, beta: BETA },
  source: { workbookId, sheet: 'Model', range: 'Model!C4:C42', seriesId: 'Unit Sales', unit: 'units', periodLabels, periodLabelRange: 'Model!B4:B42' },
};
const computed = forecastTimeSeries(definition);
compareReplay(computed, evidence);
const result: TimeSeriesResult = {
  ...computed,
  runId: `predictor-${computed.modelHash.slice('fnv1a64:'.length)}-fixed1`,
  createdAt: CAPTURED_AT,
};
const objects: ModelObject[] = [{ id: 'shampoo-sales-forecast-Model-C3', address: 'C3', name: 'Unit Sales', kind: 'forecast', sheet: 'Model' }];
const workbook: WorkbookModel = {
  id: workbookId,
  name: 'Shampoo Sales（固定公开 Holt 参数回放）',
  file: 'Shampoo-Sales-visible-input-only.xlsx',
  category: 'Oracle 公开参数固定回放',
  description: '仅使用可见输入和公开 Holt 参数的确定性数值回放；不代表自动优化器或像素一致性。',
  sheets: [...parsed.sheets],
  activeSheet: parsed.activeSheet,
  cells: structuredClone(parsed.sheetCells.Model ?? {}),
  sheetCells: structuredClone(parsed.sheetCells),
  definedNames: structuredClone(parsed.definedNames),
  mergedRanges: structuredClone(parsed.mergedRanges),
  objects,
};
const document = createOpenModelDocument(workbook, {
  sheetCells: workbook.sheetCells!,
  objects,
  assumptionDistributions: {},
  correlations: [],
  predictorResult: result,
}, new Date(CAPTURED_AT));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
const reparsed = parseOpenModelDocument(outputText);
const reparsedPredictor = reparsed.results.predictor;
assert(reparsedPredictor !== undefined && reparsedPredictor.runId === result.runId && reparsedPredictor.createdAt === CAPTURED_AT, '固定 Holt 回放开放模型往返解析未保留确定性谱系。');
assert(reparsedPredictor.selectedMethod === 'holt' && reparsedPredictor.holtModel?.parameterSource === 'fixed' && Object.is(reparsedPredictor.holtModel.alpha, ALPHA) && Object.is(reparsedPredictor.holtModel.beta, BETA), '开放模型未保留固定 Holt 参数诊断。');
compareReplay(reparsedPredictor as TimeSeriesResult, evidence);
writeFileSync(OUTPUT_PATH, outputText);
process.stdout.write(`${JSON.stringify({
  outputPath: OUTPUT_PATH,
  status: 'fixed-public-parameter-numeric-replay',
  inputWorkbookSha256: sha256(inputBytes),
  oracleEvidenceSourceSha256: evidence.source.sha256,
  oracleEvidenceCapturedAt: evidence.capturedAt,
  modelHash: result.modelHash,
  runId: result.runId,
  method: result.selectedMethod,
  parameterSource: result.holtModel?.parameterSource,
  alpha: ALPHA,
  beta: BETA,
  rmseObjectIsExact: true,
  forecastObjectIsExact: true,
  automaticOptimizerParity: false,
  rasterPixelParity: false,
  oracleRuntimeDependency: false,
  outputSha256: sha256(new TextEncoder().encode(outputText)),
}, null, 2)}\n`);
