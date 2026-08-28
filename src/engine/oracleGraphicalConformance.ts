import type { HistogramBin, SimulationSeries, SummaryStatistics } from './types';

/** Versioned browser-side contract for native Oracle chart evidence. */
export const ORACLE_GRAPHICAL_CONFORMANCE_VERSION = '1.0.0' as const;
export const ORACLE_GRAPHICAL_EXECUTION_MODE = 'external-sequence' as const;
export const ORACLE_GRAPHICAL_BIN_COUNT = 50 as const;
export const ORACLE_GRAPHICAL_TRIAL_COUNT = 1000 as const;

type UnknownRecord = Record<string, unknown>;

export type OracleGraphicalLineage = {
  modelHash: string;
  runId: string;
  sourceHash: string;
  resultVersion: string;
  executionMode: typeof ORACLE_GRAPHICAL_EXECUTION_MODE;
  requestedTrials?: number;
  completedTrials?: number;
};

export type OracleGraphicalGoldenBin = {
  lower?: number;
  upper?: number;
  minimum?: number;
  maximum?: number;
  count: number;
  probability: number;
  cumulative?: number;
  cumulativeCount?: number;
  cumulativeProbability?: number;
  reverseCumulative?: number;
  reverseCumulativeCount?: number;
  reverseCumulativeProbability?: number;
};

export type OracleGraphicalGolden = {
  version?: string;
  schemaVersion?: string;
  conformanceVersion?: string;
  resultVersion?: string;
  status?: string;
  executionMode?: string;
  chartBins?: number;
  trialCount?: number;
  modelHash?: string;
  runId?: string;
  sourceHash?: string;
  lineage?: Partial<OracleGraphicalLineage>;
  replay?: Partial<OracleGraphicalLineage>;
  bins?: readonly OracleGraphicalGoldenBin[];
  histogram?: readonly OracleGraphicalGoldenBin[];
  statistics?: Partial<SummaryStatistics> & UnknownRecord;
  percentiles?: Record<string, number> | readonly { level: number; value: number }[];
  acceptance?: OracleGraphicalAcceptance;
  graphicalAcceptance?: OracleGraphicalAcceptance;
};

/**
 * Native graphical evidence is separate from numeric chart-bin evidence.
 * All three gates are required before the result can be called strict parity.
 */
export type OracleGraphicalAcceptance = {
  oracleDisplayedBinGoldenAvailable?: boolean;
  oracleSvgGoldenAvailable?: boolean;
  strictPixelParity?: boolean;
  /** Short aliases accepted for normalized evidence adapters. */
  displayedBinGoldenAvailable?: boolean;
  svgGoldenAvailable?: boolean;
};

export type OracleGraphicalConformanceInput = {
  golden?: OracleGraphicalGolden;
  /** Alias for callers that use the evidence vocabulary. */
  oracle?: OracleGraphicalGolden;
  product?: SimulationSeries;
  /** Alias for callers that keep the series separate from lineage. */
  productSeries?: SimulationSeries;
  /** Lineage for the product series' external-sequence replay. */
  productLineage?: Partial<OracleGraphicalLineage>;
  /** Alias retained for callers that use the generic conformance vocabulary. */
  lineage?: Partial<OracleGraphicalLineage>;
};

export type OracleGraphicalDifferenceScope = 'lineage' | 'bin' | 'statistics' | 'percentile';

export type OracleGraphicalDifference = {
  scope: OracleGraphicalDifferenceScope;
  index?: number;
  field: string;
  expected: unknown;
  actual: unknown;
};

export type OracleGraphicalExactValueFlags = {
  lineage: boolean;
  bins: boolean;
  statistics: boolean;
  percentiles: boolean;
  all: boolean;
};

export type OracleGraphicalConformanceStatus = 'parity' | 'mismatch' | 'unavailable';

export type OracleGraphicalConformanceResult = {
  conformanceVersion: typeof ORACLE_GRAPHICAL_CONFORMANCE_VERSION;
  executionMode: typeof ORACLE_GRAPHICAL_EXECUTION_MODE;
  status: OracleGraphicalConformanceStatus;
  available: boolean;
  oracleParity: boolean;
  matched: boolean;
  strictOracleParity: boolean;
  strictValueParity: boolean;
  exactValueFlags: OracleGraphicalExactValueFlags;
  exactValues: OracleGraphicalExactValueFlags;
  firstDifference: OracleGraphicalDifference | null;
  firstDifferingBin: number | null;
  firstDifferingField: string | null;
  compared: {
    binCount: number;
    totalCount: number;
    statisticsFields: string[];
    percentileFields: string[];
  } | null;
  diagnostics: string[];
};

type NormalizedBin = {
  lower: number;
  upper: number;
  count: number;
  probability: number;
  cumulativeCount: number;
  cumulativeProbability: number;
  reverseCumulativeCount: number;
  reverseCumulativeProbability: number;
};

type LineageField = keyof OracleGraphicalLineage;
type NormalizedLineage = Partial<Record<LineageField, unknown>>;

const BIN_FIELDS: readonly (keyof NormalizedBin)[] = [
  'lower', 'upper', 'count', 'probability',
  'cumulativeCount', 'cumulativeProbability',
  'reverseCumulativeCount', 'reverseCumulativeProbability',
];

const STATISTIC_FIELDS: readonly (keyof SummaryStatistics)[] = [
  'count', 'mean', 'median', 'mode', 'variance', 'standardDeviation',
  'coefficientOfVariation', 'range', 'skewness', 'kurtosis',
  'meanStandardError', 'minimum', 'maximum',
];

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function firstDefined(record: UnknownRecord, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined) return record[key];
  }
  return undefined;
}

function readVersion(golden: OracleGraphicalGolden): string | undefined {
  return golden.conformanceVersion ?? golden.schemaVersion ?? golden.version ?? golden.resultVersion;
}

function normalizeLineage(value: unknown): NormalizedLineage {
  if (!isRecord(value)) return {};
  const candidates: UnknownRecord[] = [];
  for (const candidate of [value.lineage, value.replay, value, value.trialMatrix, value.source, value.sourceArtifact]) {
    if (isRecord(candidate)) candidates.push(candidate);
    if (isRecord(candidate) && isRecord(candidate.source)) candidates.push(candidate.source);
  }
  const normalized: NormalizedLineage = {};
  const aliases: Record<LineageField, readonly string[]> = {
    modelHash: ['modelHash', 'runtimeModelHash'],
    runId: ['runId', 'analysisRunId'],
    sourceHash: ['sourceHash', 'sourceSha256', 'sha256', 'workbookSha256', 'sourceWorkbookSha256', 'sourceArtifactHash'],
    resultVersion: ['simulationResultVersion', 'resultVersion'],
    executionMode: ['executionMode'],
    requestedTrials: ['requestedTrials', 'trials'],
    completedTrials: ['completedTrials'],
  };
  for (const field of Object.keys(aliases) as LineageField[]) {
    for (const candidate of candidates) {
      const item = firstDefined(candidate, aliases[field]);
      if (item !== undefined) {
        normalized[field] = item;
        break;
      }
    }
  }
  return normalized;
}

function normalizeBins(value: unknown): NormalizedBin[] | null {
  if (!Array.isArray(value)) return null;
  const normalized: NormalizedBin[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const lower = firstDefined(item, ['lower', 'minimum']);
    const upper = firstDefined(item, ['upper', 'maximum']);
    const count = item.count;
    const probability = item.probability;
    const cumulativeCount = firstDefined(item, ['cumulativeCount']);
    const cumulativeProbability = firstDefined(item, ['cumulativeProbability', 'cumulative']);
    const reverseCumulativeCount = firstDefined(item, ['reverseCumulativeCount']);
    const reverseCumulativeProbability = firstDefined(item, ['reverseCumulativeProbability', 'reverseCumulative']);
    if (!isFiniteNumber(lower) || !isFiniteNumber(upper) || !isFiniteNumber(count)
      || !isFiniteNumber(probability) || !isFiniteNumber(cumulativeCount)
      || !isFiniteNumber(cumulativeProbability) || !isFiniteNumber(reverseCumulativeCount)
      || !isFiniteNumber(reverseCumulativeProbability)) return null;
    normalized.push({
      lower, upper, count, probability, cumulativeCount, cumulativeProbability,
      reverseCumulativeCount, reverseCumulativeProbability,
    });
  }
  return normalized;
}

function normalizePercentiles(value: unknown): Record<string, number> | null {
  if (Array.isArray(value)) {
    const normalized: Record<string, number> = {};
    for (const item of value) {
      if (!isRecord(item) || !isFiniteNumber(item.level) || !isFiniteNumber(item.value)) return null;
      const key = `p${item.level}`;
      if (normalized[key] !== undefined) return null;
      normalized[key] = item.value;
    }
    return normalized;
  }
  if (!isRecord(value)) return null;
  const normalized: Record<string, number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!isFiniteNumber(item)) return null;
    normalized[key.startsWith('p') ? key : `p${key}`] = item;
  }
  return normalized;
}

function normalizeStatistics(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) return null;
  const normalized: Record<string, number> = {};
  const aliases: Record<string, readonly string[]> = {
    count: ['count', 'trials', 'sampleCount'],
    mean: ['mean'],
    median: ['median'],
    mode: ['mode'],
    variance: ['variance'],
    standardDeviation: ['standardDeviation'],
    coefficientOfVariation: ['coefficientOfVariation'],
    range: ['range'],
    skewness: ['skewness'],
    kurtosis: ['kurtosis'],
    meanStandardError: ['meanStandardError'],
    minimum: ['minimum'],
    maximum: ['maximum'],
  };
  for (const field of STATISTIC_FIELDS) {
    const item = firstDefined(value, aliases[field]);
    if (item !== undefined) {
      // Oracle's native Statistics export uses "---" for an undefined mode
      // (continuous forecasts generally have no unique mode). It is an
      // unavailable optional field, not a non-finite statistic.
      if ((item === '---' || item === '#NUM!') && field === 'mode') continue;
      if (!isFiniteNumber(item)) return null;
      normalized[field] = item;
    }
  }
  return Object.keys(normalized).length ? normalized : null;
}

function firstDifference(
  scope: OracleGraphicalDifferenceScope,
  field: string,
  expected: unknown,
  actual: unknown,
  index?: number,
): OracleGraphicalDifference | null {
  return Object.is(expected, actual) ? null : { scope, ...(index === undefined ? {} : { index }), field, expected, actual };
}

function invalidResult(diagnostics: string[]): OracleGraphicalConformanceResult {
  const exactValueFlags = { lineage: false, bins: false, statistics: false, percentiles: false, all: false } as const;
  return {
    conformanceVersion: ORACLE_GRAPHICAL_CONFORMANCE_VERSION,
    executionMode: ORACLE_GRAPHICAL_EXECUTION_MODE,
    status: 'unavailable',
    available: false,
    oracleParity: false,
    matched: false,
    strictOracleParity: false,
    strictValueParity: false,
    exactValueFlags,
    exactValues: exactValueFlags,
    firstDifference: null,
    firstDifferingBin: null,
    firstDifferingField: null,
    compared: null,
    diagnostics,
  };
}

function validateGraphicalAcceptance(golden: OracleGraphicalGolden): { available: boolean; diagnostics: string[] } {
  const value = golden.acceptance ?? golden.graphicalAcceptance;
  if (!isRecord(value)) return {
    available: false,
    diagnostics: ['Oracle 图形 acceptance 缺失；未取得 displayed-bin、SVG 和 strict pixel golden，不能宣称 parity。'],
  };
  const displayedBins = firstDefined(value, ['oracleDisplayedBinGoldenAvailable', 'displayedBinGoldenAvailable']);
  const svg = firstDefined(value, ['oracleSvgGoldenAvailable', 'svgGoldenAvailable']);
  const pixels = value.strictPixelParity;
  const diagnostics: string[] = [];
  if (typeof displayedBins !== 'boolean') diagnostics.push('Oracle displayed-bin golden availability 缺失或无效。');
  else if (!displayedBins) diagnostics.push('Oracle displayed-bin golden 不可用。');
  if (typeof svg !== 'boolean') diagnostics.push('Oracle SVG golden availability 缺失或无效。');
  else if (!svg) diagnostics.push('Oracle SVG golden 不可用。');
  if (typeof pixels !== 'boolean') diagnostics.push('Oracle strict pixel parity 标志缺失或无效。');
  else if (!pixels) diagnostics.push('Oracle strict pixel parity 不可用。');
  return { available: diagnostics.length === 0, diagnostics };
}

function validateLineage(lineage: NormalizedLineage, label: string): string[] {
  const diagnostics: string[] = [];
  if (!isNonBlankString(lineage.modelHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(lineage.modelHash)) diagnostics.push(`${label}缺少有效 modelHash。`);
  if (!isNonBlankString(lineage.runId)) diagnostics.push(`${label}缺少有效 runId。`);
  if (!isNonBlankString(lineage.sourceHash)) diagnostics.push(`${label}缺少有效 sourceHash。`);
  if (!isNonBlankString(lineage.resultVersion)) diagnostics.push(`${label}缺少有效 resultVersion。`);
  if (lineage.executionMode !== ORACLE_GRAPHICAL_EXECUTION_MODE) diagnostics.push(`${label} executionMode 必须为 external-sequence。`);
  if (lineage.requestedTrials !== undefined && lineage.requestedTrials !== ORACLE_GRAPHICAL_TRIAL_COUNT) diagnostics.push(`${label} requestedTrials 必须为 1000。`);
  if (lineage.completedTrials !== undefined && lineage.completedTrials !== ORACLE_GRAPHICAL_TRIAL_COUNT) diagnostics.push(`${label} completedTrials 必须为 1000。`);
  return diagnostics;
}

function validateBins(bins: readonly NormalizedBin[], label: string): string[] {
  const diagnostics: string[] = [];
  if (bins.length !== ORACLE_GRAPHICAL_BIN_COUNT) diagnostics.push(`${label} 必须包含恰好 50 个分箱。`);
  let countTotal = 0;
  let probabilityTotal = 0;
  let previousUpper: number | undefined;
  let cumulativeCount = 0;
  for (const [index, bin] of bins.entries()) {
    if (bin.lower > bin.upper) diagnostics.push(`${label} 第 ${index + 1} 个分箱边界无效。`);
    if (previousUpper !== undefined && bin.lower !== previousUpper) diagnostics.push(`${label} 分箱边界不连续。`);
    previousUpper = bin.upper;
    if (!Number.isInteger(bin.count) || bin.count < 0) diagnostics.push(`${label} 第 ${index + 1} 个分箱 count 无效。`);
    if (bin.probability < 0 || bin.probability > 1 || bin.cumulativeProbability < 0 || bin.cumulativeProbability > 1
      || bin.reverseCumulativeProbability < 0 || bin.reverseCumulativeProbability > 1) diagnostics.push(`${label} 第 ${index + 1} 个分箱概率超出 [0,1]。`);
    if (!Number.isInteger(bin.cumulativeCount) || bin.cumulativeCount < 0 || bin.cumulativeCount > ORACLE_GRAPHICAL_TRIAL_COUNT
      || !Number.isInteger(bin.reverseCumulativeCount) || bin.reverseCumulativeCount < 0 || bin.reverseCumulativeCount > ORACLE_GRAPHICAL_TRIAL_COUNT) diagnostics.push(`${label} 第 ${index + 1} 个累计 count 无效。`);
    cumulativeCount += bin.count;
    if (bin.cumulativeCount !== cumulativeCount || bin.reverseCumulativeCount !== ORACLE_GRAPHICAL_TRIAL_COUNT - cumulativeCount + bin.count) diagnostics.push(`${label} 第 ${index + 1} 个累计 count 与分箱 count 不一致。`);
    if (Math.abs(bin.cumulativeProbability - bin.cumulativeCount / ORACLE_GRAPHICAL_TRIAL_COUNT) > 1e-12
      || Math.abs(bin.reverseCumulativeProbability - bin.reverseCumulativeCount / ORACLE_GRAPHICAL_TRIAL_COUNT) > 1e-12) diagnostics.push(`${label} 第 ${index + 1} 个累计 probability 与 count 不一致。`);
    countTotal += bin.count;
    probabilityTotal += bin.probability;
  }
  if (countTotal !== ORACLE_GRAPHICAL_TRIAL_COUNT) diagnostics.push(`${label} count 总和必须为 1000。`);
  if (Math.abs(probabilityTotal - 1) > 1e-9) diagnostics.push(`${label} probability 总和必须为 1。`);
  return diagnostics;
}

function getGoldenBins(golden: OracleGraphicalGolden): NormalizedBin[] | null {
  return normalizeBins(golden.bins ?? golden.histogram);
}

function compareLineage(expected: NormalizedLineage, actual: NormalizedLineage): OracleGraphicalDifference | null {
  for (const field of ['modelHash', 'runId', 'sourceHash', 'resultVersion', 'executionMode'] as LineageField[]) {
    const difference = firstDifference('lineage', field, expected[field], actual[field]);
    if (difference) return difference;
  }
  return null;
}

/**
 * Compare a product histogram and statistics against versioned native Oracle
 * chart evidence. The function is deliberately pure and browser-safe: it
 * consumes already-normalized evidence and never reads files or invokes Oracle.
 */
export function compareOracleGraphicalConformance(input: OracleGraphicalConformanceInput): OracleGraphicalConformanceResult {
  if (!isRecord(input)) return invalidResult(['Oracle 图形证据输入缺失，无法验证。']);
  const golden = input.golden ?? input.oracle;
  const product = input.product ?? input.productSeries;
  if (!isRecord(golden) || !isRecord(product)) return invalidResult(['Oracle 图形证据输入缺失，无法验证。']);
  const version = readVersion(golden);
  if (version !== ORACLE_GRAPHICAL_CONFORMANCE_VERSION && version !== '1.0' && version !== 'v1') return invalidResult(['Oracle 图形证据版本缺失或不受支持。']);
  if (golden.status !== undefined && !['completed', 'matched', 'identical'].includes(golden.status)) return invalidResult(['Oracle 图形证据不可用；缺失字段不能宣称 parity。']);
  if (golden.executionMode !== undefined && golden.executionMode !== ORACLE_GRAPHICAL_EXECUTION_MODE) return invalidResult(['Oracle 图形证据 executionMode 不是 external-sequence。']);

  const expectedLineage = normalizeLineage(golden);
  const actualLineage = normalizeLineage(input.productLineage ?? input.lineage ?? product);
  const lineageDiagnostics = [...validateLineage(expectedLineage, 'Oracle 证据'), ...validateLineage(actualLineage, '产品回放')];
  if (lineageDiagnostics.length) return invalidResult(lineageDiagnostics);

  const expectedBins = getGoldenBins(golden);
  const actualBins = normalizeBins(product.histogram);
  const expectedStatistics = normalizeStatistics(golden.statistics);
  const actualStatistics = normalizeStatistics(product.statistics);
  const expectedPercentiles = normalizePercentiles(golden.percentiles);
  const actualPercentiles = normalizePercentiles(product.statistics.percentiles);
  if (!expectedBins || !expectedStatistics || !expectedPercentiles) return invalidResult(['Oracle 图形证据缺少完整分箱、统计值或百分位字段。']);
  if (!actualBins || !actualStatistics || !actualPercentiles) return invalidResult(['产品图形数据缺少完整分箱、统计值或百分位字段。']);
  const binDiagnostics = [...validateBins(expectedBins, 'Oracle 分箱'), ...validateBins(actualBins, '产品分箱')];
  if (golden.chartBins !== undefined && golden.chartBins !== ORACLE_GRAPHICAL_BIN_COUNT) binDiagnostics.push('Oracle chartBins 必须为 50。');
  if (golden.trialCount !== undefined && golden.trialCount !== ORACLE_GRAPHICAL_TRIAL_COUNT) binDiagnostics.push('Oracle trialCount 必须为 1000。');
  if (product.values.length !== ORACLE_GRAPHICAL_TRIAL_COUNT) binDiagnostics.push('产品值序列长度必须为 1000。');
  if (!product.values.every(Number.isFinite)) binDiagnostics.push('产品值序列必须全部为有限数。');
  if (!product.trialIndexes || product.trialIndexes.length !== ORACLE_GRAPHICAL_TRIAL_COUNT
    || product.trialIndexes.some((value, index) => value !== index)) binDiagnostics.push('产品 trialIndexes 必须是 0 至 999 的完整 external-sequence 顺序。');
  if (product.statistics.count !== ORACLE_GRAPHICAL_TRIAL_COUNT) binDiagnostics.push('产品统计 count 必须为 1000。');
  if (binDiagnostics.length) return invalidResult(binDiagnostics);

  const acceptance = validateGraphicalAcceptance(golden);
  const lineageDifference = compareLineage(expectedLineage, actualLineage);
  if (lineageDifference) return {
    ...invalidResult([
      ...(acceptance.available ? [] : acceptance.diagnostics),
      'Oracle 与产品谱系不一致。',
    ]),
    status: acceptance.available ? 'mismatch' : 'unavailable', available: acceptance.available,
    matched: false, strictOracleParity: false,
    strictValueParity: false,
    firstDifferingBin: null, firstDifferingField: lineageDifference.field,
    firstDifference: lineageDifference,
  };
  let difference: OracleGraphicalDifference | null = null;
  for (let index = 0; index < expectedBins.length && !difference; index += 1) {
    for (const field of BIN_FIELDS) {
      difference = firstDifference('bin', field, expectedBins[index]![field], actualBins[index]![field], index);
      if (difference) break;
    }
  }
  const statisticsFields = Object.keys(expectedStatistics);
  for (const field of statisticsFields) {
    if (difference) break;
    difference = firstDifference('statistics', field, expectedStatistics[field], actualStatistics[field]);
  }
  const percentileFields = Object.keys(expectedPercentiles);
  for (const field of percentileFields) {
    if (difference) break;
    difference = firstDifference('percentile', field, expectedPercentiles[field], actualPercentiles[field]);
  }
  const binsExact = expectedBins.every((expected, index) => BIN_FIELDS.every((field) => Object.is(expected[field], actualBins[index]![field])));
  const statisticsExact = statisticsFields.every((field) => Object.is(expectedStatistics[field], actualStatistics[field]));
  const percentilesExact = percentileFields.every((field) => Object.is(expectedPercentiles[field], actualPercentiles[field]));
  const exactValueFlags: OracleGraphicalExactValueFlags = {
    lineage: true, bins: binsExact, statistics: statisticsExact, percentiles: percentilesExact,
    all: binsExact && statisticsExact && percentilesExact,
  };
  const firstDifferingBin = difference?.scope === 'bin' ? difference.index ?? null : null;
  const firstDifferingField = difference?.field ?? null;
  const numericParity = exactValueFlags.all;
  const strictParity = acceptance.available && numericParity;
  const diagnostics = acceptance.available
    ? (numericParity
      ? ['Oracle 图形分箱、统计值、百分位字段及 displayed-bin/SVG/pixel acceptance 与 external-sequence 产品回放一致。']
      : ['Oracle 图形 golden 可用，但至少一个分箱、统计值或百分位字段不一致。'])
    : [
      ...acceptance.diagnostics,
      ...(numericParity
        ? ['产品数值分箱、统计值和百分位字段完全相等，但缺少可宣称 strict graphical parity 的 Oracle 显示黄金。']
        : ['Oracle 显示黄金不可用；同时保留数值字段差异供诊断，不能宣称 strict graphical parity。']),
    ];
  return {
    conformanceVersion: ORACLE_GRAPHICAL_CONFORMANCE_VERSION,
    executionMode: ORACLE_GRAPHICAL_EXECUTION_MODE,
    status: strictParity ? 'parity' : acceptance.available ? 'mismatch' : 'unavailable',
    available: acceptance.available,
    oracleParity: strictParity,
    matched: strictParity,
    strictOracleParity: strictParity,
    strictValueParity: numericParity,
    exactValueFlags,
    exactValues: exactValueFlags,
    firstDifference: difference,
    firstDifferingBin,
    firstDifferingField,
    compared: { binCount: expectedBins.length, totalCount: ORACLE_GRAPHICAL_TRIAL_COUNT, statisticsFields, percentileFields },
    diagnostics,
  };
}

export const auditOracleGraphicalConformance = compareOracleGraphicalConformance;
export const validateOracleGraphicalConformance = compareOracleGraphicalConformance;
export const runOracleGraphicalConformance = compareOracleGraphicalConformance;

/** Keep the product type visible to consumers that build a golden adapter. */
export type OracleGraphicalProductSeries = SimulationSeries;
export type OracleGraphicalHistogramBin = HistogramBin;
