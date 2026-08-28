import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  binary64FromHex,
  buildOracleCompatibilityBins,
  compareBinary64,
  ORACLE_COMPATIBILITY_RULES,
  ORACLE_COMPATIBILITY_VERSION,
  summarizeOracleCompatibility,
} from '../src/engine/oracleCompatibility';

type JsonArtifact<T> = { path: string; text: string; value: T };
type NumericEncoding = {
  version?: string;
  fields?: Record<string, string>;
};
type EncodedForecast = {
  statistics?: Record<string, string>;
  percentiles?: Array<{ level: number; valueHex: string }>;
  trialValues?: string[];
};
type OracleForecast = {
  name: string;
  reference: string;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  numericEncoding?: EncodedForecast;
};
type OracleRun = {
  status: string;
  source: { crystalBallVersion: string; workbookSha256: string; sourceWorkbookModified: boolean; sourceWorkbookVbaExecuted: boolean; privatePayloadPersisted: boolean };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; percentileDirection: 'below' | 'above' };
  numericEncoding?: NumericEncoding;
  forecasts: Record<string, OracleForecast>;
};
type Sequence = { values: number[]; trialIndexes?: number[] };
type Conformance = {
  status: string;
  trialMatrix: { source: { workbookSha256: string }; runConfiguration: { requestedTrials: number; seed?: number; samplingMethod: string; percentileDirection?: string } };
  replay: { executionMode: string; forecasts: Record<string, Sequence> };
};
type ExtractedRow = { rowOffset: number; values: unknown[] };
type EncodedRow = { rowOffset: number; values: Array<string | null> };
type GfxWorksheet = { name: string; rowCount: number; columnCount: number; rows: ExtractedRow[]; numericEncoding?: { rows?: EncodedRow[] } };
type GfxRun = {
  status: string;
  source?: { workbookSha256: string; sourceWorkbookModified: boolean; sourceWorkbookVbaExecuted: boolean };
  graphicalAnalysis: { status: string; chartBins: number; worksheets: GfxWorksheet[]; numericEncoding?: NumericEncoding };
};

const inputOraclePath = resolve(process.argv[2] ?? 'artifacts/gjb5000b-oracle-run.json');
const inputConformancePath = resolve(process.argv[3] ?? 'artifacts/gjb5000b-oracle-conformance.json');
const inputGraphicsPath = resolve(process.argv[4] ?? 'artifacts/gjb5000b-oracle-gfx-run.json');
const outputPath = resolve(process.argv[5] ?? 'artifacts/gjb5000b-oracle-numeric-conformance.json');

function readArtifact<T>(path: string): JsonArtifact<T> {
  const text = readFileSync(path, 'utf8');
  return { path, text, value: JSON.parse(text) as T };
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function finiteNumber(value: unknown, path: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`数值证据非有限：${path}。`);
  return number;
}

const statisticFields = [
  'mean', 'median', 'variance', 'standardDeviation', 'skewness', 'kurtosis',
  'coefficientOfVariation', 'minimum', 'maximum', 'range', 'meanStandardError',
] as const;

const mappings = [
  { productId: 'gjb-dd-f1', reference: '项目策划模拟!C13' },
  { productId: 'gjb-dd-f2', reference: '项目策划模拟!C14' },
  { productId: 'gjb-dd-f3', reference: '项目策划模拟!C15' },
] as const;

function encodedStatsAvailable(forecast: OracleForecast): boolean {
  return statisticFields.every((field) => typeof forecast.numericEncoding?.statistics?.[field] === 'string');
}

function encodedPercentilesAvailable(forecast: OracleForecast): boolean {
  return [10, 25, 50, 75, 90].every((level) => {
    const entry = forecast.numericEncoding?.percentiles?.find((item) => item.level === level);
    return typeof entry?.valueHex === 'string';
  });
}

function encodedTrialValuesAvailable(forecast: OracleForecast, count: number): boolean {
  return Array.isArray(forecast.numericEncoding?.trialValues) && forecast.numericEncoding!.trialValues!.length === count;
}

function rowMap(rows: readonly ExtractedRow[]): Map<number, ExtractedRow> {
  return new Map(rows.map((row) => [row.rowOffset, row]));
}

function encodedRowMap(rows: readonly EncodedRow[] | undefined): Map<number, EncodedRow> {
  return new Map((rows ?? []).map((row) => [row.rowOffset, row]));
}

function readOracleBins(graphics: GfxRun): {
  references: string[];
  bins: Record<string, Array<{ minimum: number; maximum: number; count: number; minimumHex: string | null; maximumHex: string | null }> >;
  boundariesAvailable: boolean;
} {
  const worksheet = graphics.graphicalAnalysis.worksheets.find((item) => item.name === 'OracleGfx') ?? graphics.graphicalAnalysis.worksheets[0];
  if (!worksheet || worksheet.rows.length < 82) throw new Error('Oracle Chart Bins 工作表缺失或维度不足。');
  const rows = rowMap(worksheet.rows);
  const encodedRows = encodedRowMap(worksheet.numericEncoding?.rows);
  const header = rows.get(29)?.values ?? [];
  const references = [1, 4, 7].map((column) => String(header[column] ?? ''));
  if (references.some((reference) => !reference)) throw new Error('Oracle Chart Bins 预测表头缺失。');
  const bins: Record<string, Array<{ minimum: number; maximum: number; count: number; minimumHex: string | null; maximumHex: string | null }>> = {};
  let boundariesAvailable = true;
  for (let group = 0; group < references.length; group += 1) {
    const reference = references[group]!;
    const baseColumn = 1 + group * 3;
    bins[reference] = [];
    for (let index = 0; index < 50; index += 1) {
      const row = rows.get(32 + index);
      if (!row) throw new Error(`Oracle Chart Bins 缺少分箱行：${reference}/${index}。`);
      const encoded = encodedRows.get(32 + index);
      const minimumHex = typeof encoded?.values[baseColumn] === 'string' ? encoded.values[baseColumn] : null;
      const maximumHex = typeof encoded?.values[baseColumn + 1] === 'string' ? encoded.values[baseColumn + 1] : null;
      boundariesAvailable = boundariesAvailable && minimumHex !== null && maximumHex !== null;
      const count = finiteNumber(row.values[baseColumn + 2], `${reference}.bins[${index}].count`);
      if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Oracle Chart Bins 频数无效：${reference}/${index}。`);
      bins[reference].push({
        minimum: finiteNumber(row.values[baseColumn], `${reference}.bins[${index}].minimum`),
        maximum: finiteNumber(row.values[baseColumn + 1], `${reference}.bins[${index}].maximum`),
        count,
        minimumHex,
        maximumHex,
      });
    }
  }
  return { references, bins, boundariesAvailable };
}

const oracleArtifact = readArtifact<OracleRun>(inputOraclePath);
const conformanceArtifact = readArtifact<Conformance>(inputConformancePath);
const graphicsArtifact = readArtifact<GfxRun>(inputGraphicsPath);
const diagnostics: string[] = [];

if (oracleArtifact.value.status !== 'completed') diagnostics.push('Oracle Forecast 数值运行未完成。');
if (conformanceArtifact.value.status !== 'matched' || conformanceArtifact.value.replay.executionMode !== 'external-sequence') {
  diagnostics.push('external-sequence conformance 未完成，不能建立严格数值对照。');
}
if (oracleArtifact.value.source.workbookSha256 !== conformanceArtifact.value.trialMatrix.source.workbookSha256
  || graphicsArtifact.value.source?.workbookSha256 !== conformanceArtifact.value.trialMatrix.source.workbookSha256) {
  diagnostics.push('Oracle 数值、图形和 external sequence 未绑定到同一工作簿 SHA-256。');
}
if (oracleArtifact.value.source.sourceWorkbookModified || oracleArtifact.value.source.sourceWorkbookVbaExecuted || oracleArtifact.value.source.privatePayloadPersisted
  || graphicsArtifact.value.source?.sourceWorkbookModified || graphicsArtifact.value.source?.sourceWorkbookVbaExecuted) {
  diagnostics.push('Oracle 证据违反源工作簿只读/不执行 VBA/不持久化私有载荷合同。');
}

let oracleBins: ReturnType<typeof readOracleBins> | null = null;
try {
  if (graphicsArtifact.value.status === 'completed' && graphicsArtifact.value.graphicalAnalysis.status === 'completed') oracleBins = readOracleBins(graphicsArtifact.value);
} catch (error) {
  diagnostics.push(error instanceof Error ? error.message : String(error));
}

const numericEncodingAvailable = oracleArtifact.value.numericEncoding?.version === 'binary64-hex-v1'
  && mappings.every(({ reference }) => {
    const forecast = oracleArtifact.value.forecasts[reference];
    return Boolean(forecast && encodedStatsAvailable(forecast) && encodedPercentilesAvailable(forecast)
      && encodedTrialValuesAvailable(forecast, conformanceArtifact.value.trialMatrix.runConfiguration.requestedTrials));
  })
  && Boolean(oracleBins?.boundariesAvailable);
if (!numericEncodingAvailable) diagnostics.push('缺少完整 binary64-hex-v1 Oracle 数值/分箱边界编码；严格 parity fail-closed。');

const forecasts = mappings.map(({ productId, reference }) => {
  const oracleForecast = oracleArtifact.value.forecasts[reference];
  const productForecast = conformanceArtifact.value.replay.forecasts[productId];
  if (!oracleForecast || !productForecast) {
    diagnostics.push(`缺少预测序列：${productId}/${reference}。`);
    return { productId, reference, status: 'unavailable', diagnostics: ['预测序列缺失。'] };
  }
  let candidateStatistics;
  try {
    candidateStatistics = summarizeOracleCompatibility(productForecast.values, conformanceArtifact.value.trialMatrix.runConfiguration.percentileDirection as 'below' | 'above' | undefined);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.push(message);
    return { productId, reference, status: 'unavailable', diagnostics: [message] };
  }
  const statisticComparisons = Object.fromEntries(statisticFields.map((field) => {
    const encoded = oracleForecast.numericEncoding?.statistics?.[field];
    const oracleValue = Number(oracleForecast.statistics[field]);
    const actual = Number(candidateStatistics[field]);
    if (!encoded) return [field, { available: false, oracleValue, actual, bitExact: false, ulpDistance: null }];
    const expected = binary64FromHex(encoded);
    return [field, { available: true, oracleValue, actual, ...compareBinary64(expected, actual) }];
  }));
  const percentileComparisons = [10, 25, 50, 75, 90].map((level) => {
    const expectedEntry = oracleForecast.numericEncoding?.percentiles?.find((item) => item.level === level);
    const oracleValue = oracleForecast.percentiles.find((item) => item.level === level)?.value ?? Number.NaN;
    const actual = candidateStatistics.percentiles[`p${level}`]!;
    if (!expectedEntry) return { level, available: false, oracleValue, actual, bitExact: false, ulpDistance: null };
    const expected = binary64FromHex(expectedEntry.valueHex);
    return { level, available: true, oracleValue, actual, ...compareBinary64(expected, actual) };
  });
  const expectedTrialHex = oracleForecast.numericEncoding?.trialValues;
  const trialComparisons = expectedTrialHex?.length === productForecast.values.length
    ? productForecast.values.map((actual, index) => compareBinary64(binary64FromHex(expectedTrialHex[index]!), actual))
    : [];
  const productBins = buildOracleCompatibilityBins(productForecast.values, 50);
  const oracleBinValues = oracleBins?.bins[reference] ?? [];
  const binComparisons = productBins.map((actual, index) => {
    const expected = oracleBinValues[index];
    if (!expected) return { index, available: false, bitExact: false };
    const minimum = expected.minimumHex ? compareBinary64(binary64FromHex(expected.minimumHex), actual.minimum) : null;
    const maximum = expected.maximumHex ? compareBinary64(binary64FromHex(expected.maximumHex), actual.maximum) : null;
    const countsExact = expected.count === actual.count;
    return {
      index,
      available: minimum !== null && maximum !== null,
      minimum,
      maximum,
      countsExact,
      bitExact: Boolean(minimum?.bitExact && maximum?.bitExact && countsExact),
    };
  });
  const statsExact = statisticComparisons && Object.values(statisticComparisons).every((item) => item.available && item.bitExact);
  const percentilesExact = percentileComparisons.every((item) => item.available && item.bitExact);
  const trialsExact = trialComparisons.length === productForecast.values.length && trialComparisons.every((item) => item.bitExact);
  const binsExact = binComparisons.length === 50 && binComparisons.every((item) => item.available && item.bitExact);
  const strictParity = numericEncodingAvailable && statsExact && percentilesExact && trialsExact && binsExact;
  return {
    productId,
    reference,
    status: strictParity ? 'matched' : numericEncodingAvailable ? 'different' : 'unavailable',
    candidateStatistics,
    statistics: { bitExact: statsExact, fields: statisticComparisons },
    percentiles: { bitExact: percentilesExact, fields: percentileComparisons },
    trialValues: { available: trialComparisons.length === productForecast.values.length, bitExact: trialsExact, exactMatches: trialComparisons.filter((item) => item.bitExact).length },
    chartBins: { available: binComparisons.every((item) => item.available), bitExact: binsExact, comparisons: binComparisons },
    diagnostic: strictParity ? '显式 11.1 兼容核与 binary64 Oracle 编码逐项一致。' : '候选规则/证据仍存在差异或缺少精确编码；不得宣称 parity。',
  };
});

const strictParity = numericEncodingAvailable && forecasts.length === mappings.length && forecasts.every((item) => item.status === 'matched');
const evidence = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-oracle-numeric-conformance',
  status: strictParity ? 'matched' : numericEncodingAvailable ? 'different' : 'unavailable',
  generatedAt: new Date().toISOString(),
  sources: {
    oracleRun: { path: oracleArtifact.path, sha256: sha256(oracleArtifact.text) },
    externalSequenceConformance: { path: conformanceArtifact.path, sha256: sha256(conformanceArtifact.text) },
    graphicalEvidence: { path: graphicsArtifact.path, sha256: sha256(graphicsArtifact.text) },
  },
  modelIdentity: { workbookSha256: conformanceArtifact.value.trialMatrix.source.workbookSha256 },
  runConfiguration: conformanceArtifact.value.trialMatrix.runConfiguration,
  executionMode: 'external-sequence',
  compatibilityKernel: { version: ORACLE_COMPATIBILITY_VERSION, rules: ORACLE_COMPATIBILITY_RULES },
  numericEncoding: { version: 'binary64-hex-v1', available: numericEncodingAvailable, strictValueComparison: 'Object.is on decoded IEEE-754 binary64; missing encoding is unavailable' },
  acceptance: {
    oracleNumericEncodingAvailable: numericEncodingAvailable,
    strictOracleNumericParity: strictParity,
    statisticsBitExact: forecasts.every((item) => item.statistics?.bitExact === true),
    percentilesBitExact: forecasts.every((item) => item.percentiles?.bitExact === true),
    trialValuesBitExact: forecasts.every((item) => item.trialValues?.bitExact === true),
    chartBinBoundariesBitExact: forecasts.every((item) => item.chartBins?.bitExact === true),
  },
  forecasts,
  diagnostics,
  runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateGoldenEvidence: true },
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, acceptance: evidence.acceptance }, null, 2)}\n`);
