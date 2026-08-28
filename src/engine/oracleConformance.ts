import { hashRuntimeModel } from './lineage';
import { advanceSimulation, createSimulationRun, snapshotSimulation } from './simulation';
import type { OracleChartContract, PercentileDirection, RuntimeModel, SimulationResult } from './types';

/** Version of the browser-side external-sequence conformance contract. */
export const ORACLE_CONFORMANCE_VERSION = '1.0.0' as const;
export const ORACLE_CONFORMANCE_RESULT_VERSION = ORACLE_CONFORMANCE_VERSION;

/** Canonical schema identifier for a v1 external Trial Matrix. */
export const ORACLE_TRIAL_MATRIX_SCHEMA_VERSION = 'oracle-trial-matrix/v1' as const;
export const ORACLE_CONFORMANCE_SCHEMA_VERSION = ORACLE_TRIAL_MATRIX_SCHEMA_VERSION;
export const ORACLE_TRIAL_MATRIX_VERSION = ORACLE_TRIAL_MATRIX_SCHEMA_VERSION;

export const ORACLE_EXTERNAL_SEQUENCE_EXECUTION_MODE = 'external-sequence' as const;

export type OracleExternalSequence = {
  /** 0-based global trial positions in the exported sequence. */
  trialIndexes?: readonly number[];
  /** Values in the same order as trialIndexes. */
  values: readonly number[];
};

/** Array form is useful when an export preserves a row identifier with each stream. */
export type OracleExternalSequenceEntry = OracleExternalSequence & {
  id: string;
};

/** Flat arrays are accepted by the legacy evidence format and are expanded using matrix.trialIndexes. */
export type OracleExternalSequenceValue = OracleExternalSequence | readonly number[];

export type OracleExternalSequenceCollection =
  | Record<string, OracleExternalSequenceValue>
  | readonly OracleExternalSequenceEntry[];

export type OracleTrialMatrixSource = {
  product: 'Oracle Crystal Ball';
  productVersion: string;
  workbookSha256: string;
  capturedAt: string;
};

export type OracleTrialMatrixModelIdentity = {
  modelId: string;
  runtimeModelHash: string;
};

export type OracleTrialMatrixRunConfiguration = {
  requestedTrials: number;
  samplingMethod: 'monte-carlo';
  /** The external sequence is authoritative; seed is retained for lineage when supplied. */
  seed?: number;
  useSameRandomNumbers?: boolean;
  percentileDirection?: PercentileDirection;
};

/**
 * Versioned serializable Trial Matrix. The flat fields retain compatibility
 * with evidence captured before the nested v1 envelope was introduced. New
 * producers should populate schemaVersion/source/modelIdentity/runConfiguration.
 */
export type OracleTrialMatrix = {
  /** Flat v1 evidence fields. */
  modelId?: string;
  modelHash?: string;
  runtimeModelHash?: string;
  sha256?: string;
  sourceSha256?: string;
  workbookSha256?: string;
  capturedAt?: string;
  samplingMethod?: string;
  seed?: number;
  requestedTrials?: number;
  trialIndexes: readonly number[];
  useSameRandomNumbers?: boolean;
  percentileDirection?: PercentileDirection;

  /** Nested v1 envelope fields. */
  schemaVersion?: string;
  source?: OracleTrialMatrixSource;
  modelIdentity?: OracleTrialMatrixModelIdentity;
  runConfiguration?: OracleTrialMatrixRunConfiguration;

  assumptions: OracleExternalSequenceCollection;
  /** Runtime validation treats this as optional; delete is allowed for unavailable evidence. */
  expectedForecasts?: OracleExternalSequenceCollection;
  assumptionSequences?: OracleExternalSequenceCollection;
  forecastSequences?: OracleExternalSequenceCollection;
};

export type OracleSequenceMappingValue = string | {
  externalId?: string;
  sequenceId?: string;
  id?: string;
};

export type OracleSequenceMappingEntry = {
  modelId: string;
  externalId?: string;
  sequenceId?: string;
  id?: string;
};

/** Maps every model assumption/forecast to exactly one external stream. */
export type OracleConformanceMapping = {
  /** Either model-id -> external-id or external-id -> model-id is accepted. */
  assumptions: Record<string, OracleSequenceMappingValue> | readonly OracleSequenceMappingEntry[];
  forecasts: Record<string, OracleSequenceMappingValue> | readonly OracleSequenceMappingEntry[];
  assumptionMap?: Record<string, OracleSequenceMappingValue> | readonly OracleSequenceMappingEntry[];
  forecastMap?: Record<string, OracleSequenceMappingValue> | readonly OracleSequenceMappingEntry[];
};

export type OracleExternalSequenceMapping = OracleConformanceMapping;

export type OracleConformanceResultStatus = 'identical' | 'different' | 'unavailable';
export type OracleForecastComparisonStatus = OracleConformanceResultStatus;

export type OracleForecastSequenceComparison = {
  forecastId: string;
  externalId: string;
  status: OracleForecastComparisonStatus;
  expectedAvailable: boolean;
  exactMatches: number;
  /** 1-based trial number; null when unavailable or no difference exists. */
  firstDifferentTrial: number | null;
  maxAbsoluteDifference: number | null;
  /** Null is reserved for an unavailable expected sequence in per-forecast detail. */
  sequenceIdentical: boolean | null;
};

export type OracleForecastComparison = OracleForecastSequenceComparison;

export type OracleReplaySimulationResult = SimulationResult & {
  executionMode: typeof ORACLE_EXTERNAL_SEQUENCE_EXECUTION_MODE;
  source: OracleTrialMatrixSource;
  mapping: OracleConformanceMapping;
  oracleChartContract?: OracleChartContract;
};

export type OracleConformanceReplayResult = {
  conformanceVersion: typeof ORACLE_CONFORMANCE_RESULT_VERSION;
  resultVersion: typeof ORACLE_CONFORMANCE_RESULT_VERSION;
  executionMode: typeof ORACLE_EXTERNAL_SEQUENCE_EXECUTION_MODE;
  status: OracleConformanceResultStatus;
  exactMatches: number;
  sequenceIdentical: boolean;
  strictValueParity: boolean;
  firstDifferentTrial: number | null;
  maxAbsoluteDifference: number | null;
  diagnostics: string[];
  source?: OracleTrialMatrixSource;
  mapping?: OracleConformanceMapping;
  forecastComparisons?: Record<string, OracleForecastSequenceComparison>;
  comparisons?: Record<string, OracleForecastSequenceComparison>;
  /** Present only after successful validation and a zero-error replay. */
  simulation?: OracleReplaySimulationResult;
  replay?: OracleReplaySimulationResult;
  simulationResult?: OracleReplaySimulationResult;
  result?: OracleReplaySimulationResult;
};

export type OracleReplayResult = OracleConformanceReplayResult;
export type OracleConformanceComparison = OracleForecastSequenceComparison;
export type OracleExternalTrialMatrix = OracleTrialMatrix;
export type ExternalTrialMatrix = OracleTrialMatrix;
export type ExternalTrialSequence = OracleExternalSequence;
export type OracleTrialSequence = OracleExternalSequence;

type UnknownRecord = Record<string, unknown>;

type NormalizedSequence = {
  trialIndexes: number[];
  values: number[];
};

type NormalizedMapping = {
  assumptions: Record<string, string>;
  forecasts: Record<string, string>;
};

type NormalizedEnvelope = {
  source: OracleTrialMatrixSource;
  modelHash: string;
  requestedTrials: number;
  trialIndexes: number[];
  seed: number;
  samplingMethod: 'monte-carlo';
  useSameRandomNumbers: boolean;
  percentileDirection: PercentileDirection;
  assumptions: Record<string, NormalizedSequence>;
  expectedForecasts?: Record<string, NormalizedSequence>;
  mapping: NormalizedMapping;
};

function fail(message: string): never {
  throw new Error(`Oracle external-sequence replay invalid: ${message}`);
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function supportedSchemaVersion(value: unknown): boolean {
  return value === ORACLE_TRIAL_MATRIX_SCHEMA_VERSION
    || value === 'oracle-trial-matrix/1'
    || value === 'v1'
    || value === '1'
    || value === '1.0'
    || value === '1.0.0';
}

function cloneSource(source: OracleTrialMatrixSource): OracleTrialMatrixSource {
  return { ...source };
}

function cloneMapping(mapping: NormalizedMapping): OracleConformanceMapping {
  return {
    assumptions: { ...mapping.assumptions },
    forecasts: { ...mapping.forecasts },
  };
}

function readExternalId(value: unknown, label: string): string {
  if (isNonBlankString(value)) return value;
  if (!isRecord(value)) fail(`${label} 必须是非空外部序列标识。`);
  const candidate = value.externalId ?? value.sequenceId ?? value.id;
  if (!isNonBlankString(candidate)) fail(`${label} 必须包含非空 externalId。`);
  return candidate;
}

function normalizeMappingCollection(value: unknown, label: string): Record<string, string> {
  if (Array.isArray(value)) {
    const normalized: Record<string, string> = {};
    for (const [index, entry] of value.entries()) {
      if (!isRecord(entry) || !isNonBlankString(entry.modelId)) fail(`${label}[${index}] 必须包含非空 modelId。`);
      if (Object.prototype.hasOwnProperty.call(normalized, entry.modelId)) fail(`${label} 包含重复模型标识“${entry.modelId}”。`);
      normalized[entry.modelId] = readExternalId(entry, `${label}[${index}]`);
    }
    return normalized;
  }
  if (!isRecord(value)) fail(`${label} 必须是对象映射或映射数组。`);
  const normalized: Record<string, string> = {};
  for (const [key, mapped] of Object.entries(value)) {
    if (!isNonBlankString(key)) fail(`${label} 包含空模型或外部标识。`);
    normalized[key] = readExternalId(mapped, `${label}.${key}`);
  }
  return normalized;
}

function resolveMappingCollection(mapping: OracleConformanceMapping, category: 'assumptions' | 'forecasts'): unknown {
  const primary = mapping[category];
  const alias = category === 'assumptions' ? mapping.assumptionMap : mapping.forecastMap;
  if (primary !== undefined) return primary;
  if (alias !== undefined) return alias;
  fail(`mapping.${category} 缺失。`);
}

function exactSet(left: readonly string[], right: readonly string[]): boolean {
  const rightSet = new Set(right);
  return left.length === rightSet.size && left.every((item) => rightSet.has(item));
}

/** Normalize either model-id -> external-id or external-id -> model-id evidence. */
function normalizeMappingDirection(raw: Record<string, string>, modelIds: readonly string[], label: string): Record<string, string> {
  const keys = Object.keys(raw);
  const values = Object.values(raw);
  if (exactSet(keys, modelIds)) return { ...raw };
  if (exactSet(values, modelIds)) {
    const normalized: Record<string, string> = {};
    for (const [externalId, modelId] of Object.entries(raw)) {
      if (normalized[modelId] !== undefined) fail(`${label} 的外部序列映射不得重复。`);
      normalized[modelId] = externalId;
    }
    return normalized;
  }
  fail(`${label} 必须完整覆盖模型对象，且每个模型对象只能映射一次。`);
}

function normalizeMapping(model: RuntimeModel, mapping: OracleConformanceMapping): NormalizedMapping {
  if (!isRecord(mapping)) fail('mapping 必须是对象。');
  const assumptionsRaw = normalizeMappingCollection(resolveMappingCollection(mapping, 'assumptions'), 'mapping.assumptions');
  const forecastsRaw = normalizeMappingCollection(resolveMappingCollection(mapping, 'forecasts'), 'mapping.forecasts');
  const assumptionIds = model.assumptions.map((item) => item.id);
  const forecastIds = model.forecasts.map((item) => item.id);
  if (new Set(assumptionIds).size !== assumptionIds.length) fail('模型假设标识重复。');
  if (new Set(forecastIds).size !== forecastIds.length) fail('模型预测标识重复。');
  const assumptions = normalizeMappingDirection(assumptionsRaw, assumptionIds, 'mapping.assumptions');
  const forecasts = normalizeMappingDirection(forecastsRaw, forecastIds, 'mapping.forecasts');
  if (new Set(Object.values(assumptions)).size !== Object.values(assumptions).length) fail('mapping.assumptions 的外部映射不得重复。');
  if (new Set(Object.values(forecasts)).size !== Object.values(forecasts).length) fail('mapping.forecasts 的外部映射不得重复。');
  return { assumptions, forecasts };
}

function readSequence(value: unknown, fallbackIndexes: readonly number[] | undefined, label: string): NormalizedSequence {
  if (Array.isArray(value)) {
    if (!fallbackIndexes) fail(`${label} 缺少 trialIndexes。`);
    return { trialIndexes: [...fallbackIndexes], values: [...value] as number[] };
  }
  if (!isRecord(value)) fail(`${label} 必须是对象或数值数组。`);
  const indexes = value.trialIndexes ?? value.trialIndices ?? fallbackIndexes;
  if (!Array.isArray(indexes)) fail(`${label}.trialIndexes 必须是数组。`);
  if (!Array.isArray(value.values)) fail(`${label}.values 必须是数组。`);
  return { trialIndexes: [...indexes] as number[], values: [...value.values] as number[] };
}

function normalizeSequenceCollection(value: unknown, fallbackIndexes: readonly number[] | undefined, label: string): Record<string, NormalizedSequence> {
  if (Array.isArray(value)) {
    const normalized: Record<string, NormalizedSequence> = {};
    for (const [index, entry] of value.entries()) {
      if (!isRecord(entry)) fail(`${label}[${index}] 必须是对象。`);
      const id = readExternalId(entry.id ?? entry.externalId ?? entry.sequenceId, `${label}[${index}]`);
      if (Object.prototype.hasOwnProperty.call(normalized, id)) fail(`${label} 包含重复外部序列标识“${id}”。`);
      normalized[id] = readSequence(entry, fallbackIndexes, `${label}[${index}]`);
    }
    return normalized;
  }
  if (!isRecord(value)) fail(`${label} 必须是对象映射或序列数组。`);
  const normalized: Record<string, NormalizedSequence> = {};
  for (const [id, sequence] of Object.entries(value)) {
    if (!isNonBlankString(id)) fail(`${label} 包含空外部序列标识。`);
    normalized[id] = readSequence(sequence, fallbackIndexes, `${label}.${id}`);
  }
  return normalized;
}

function validateTrialIndexes(indexes: readonly number[], requestedTrials: number, label: string): number[] {
  if (indexes.length !== requestedTrials) fail(`${label} 长度必须等于 requestedTrials=${requestedTrials}。`);
  const normalized = [...indexes];
  for (let index = 0; index < requestedTrials; index += 1) {
    if (!Number.isSafeInteger(normalized[index]) || normalized[index] !== index) fail(`${label} 必须严格连续为 0..${requestedTrials - 1}。`);
  }
  return normalized;
}

function validateSequence(sequence: NormalizedSequence, requestedTrials: number, label: string): void {
  validateTrialIndexes(sequence.trialIndexes, requestedTrials, `${label}.trialIndexes`);
  if (sequence.values.length !== requestedTrials) fail(`${label}.values 长度必须等于 requestedTrials=${requestedTrials}。`);
  if (sequence.values.some((value) => !Number.isFinite(value))) fail(`${label}.values 必须全部为有限数值。`);
}

function validateBoundSequenceIds(sequences: Record<string, NormalizedSequence>, mappedIds: readonly string[], label: string, allowMissing: boolean): void {
  const mapped = new Set(mappedIds);
  for (const id of Object.keys(sequences)) if (!mapped.has(id)) fail(`${label} 包含未映射的外部序列“${id}”。`);
  if (!allowMissing && (Object.keys(sequences).length !== mapped.size || mappedIds.some((id) => !Object.prototype.hasOwnProperty.call(sequences, id)))) fail(`${label} 必须完整覆盖映射的外部序列。`);
}

function validateSource(source: unknown): OracleTrialMatrixSource {
  if (!isRecord(source)) fail('source 缺失。');
  if (source.product !== 'Oracle Crystal Ball') fail('source.product 必须是 Oracle Crystal Ball。');
  if (!isNonBlankString(source.productVersion)) fail('source.productVersion 必须是非空文本。');
  if (!isNonBlankString(source.workbookSha256) || !/^[0-9a-f]{64}$/i.test(source.workbookSha256)) fail('source.workbookSha256 必须是 64 位十六进制 SHA-256。');
  if (!isNonBlankString(source.capturedAt) || Number.isNaN(Date.parse(source.capturedAt))) fail('source.capturedAt 必须是有效时间。');
  return { ...source, product: 'Oracle Crystal Ball', productVersion: source.productVersion, workbookSha256: source.workbookSha256, capturedAt: source.capturedAt };
}

function validateHash(model: RuntimeModel, value: unknown, label: string): string {
  if (!isNonBlankString(value) || !/^fnv1a64:[0-9a-f]{16}$/i.test(value)) fail(`${label} 格式无效。`);
  const expected = hashRuntimeModel(model);
  if (value.toLowerCase() !== expected.toLowerCase()) fail(`${label} 与当前模型不一致。`);
  return value;
}

function validateRunConfiguration(configuration: unknown): {
  requestedTrials: number;
  seed: number;
  samplingMethod: 'monte-carlo';
  useSameRandomNumbers: boolean;
  percentileDirection: PercentileDirection;
} {
  if (!isRecord(configuration)) fail('runConfiguration 缺失。');
  if (configuration.samplingMethod !== 'monte-carlo') fail('samplingMethod 在 v1 中只能是 monte-carlo。');
  const requestedTrials = configuration.requestedTrials;
  if (typeof requestedTrials !== 'number' || !Number.isSafeInteger(requestedTrials) || requestedTrials < 1) fail('requestedTrials 必须是正安全整数。');
  const seedCandidate = configuration.seed === undefined ? 0 : configuration.seed;
  if (typeof seedCandidate !== 'number' || !Number.isSafeInteger(seedCandidate)) fail('seed 必须是安全整数。');
  const seed = seedCandidate;
  const useSameRandomNumbers = configuration.useSameRandomNumbers ?? true;
  if (typeof useSameRandomNumbers !== 'boolean') fail('useSameRandomNumbers 必须是布尔值。');
  const percentileDirection = configuration.percentileDirection ?? 'below';
  if (percentileDirection !== 'below' && percentileDirection !== 'above') fail('percentileDirection 无效。');
  return { requestedTrials, seed, samplingMethod: 'monte-carlo' as const, useSameRandomNumbers, percentileDirection };
}

function validateLegacyConfiguration(matrix: OracleTrialMatrix, model: RuntimeModel) {
  if (!isNonBlankString(matrix.modelId) || matrix.modelId !== model.id) fail('模型 id 与当前模型不一致。');
  const modelHash = validateHash(model, matrix.modelHash ?? matrix.runtimeModelHash, '模型 hash');
  const requestedTrials = matrix.requestedTrials;
  if (typeof requestedTrials !== 'number' || !Number.isSafeInteger(requestedTrials) || requestedTrials < 1) fail('requestedTrials 必须是正安全整数。');
  const trialIndexes = validateTrialIndexes(matrix.trialIndexes ?? [], requestedTrials, 'trialIndexes');
  if (matrix.samplingMethod !== 'monte-carlo') fail('samplingMethod 在 v1 中只能是 monte-carlo。');
  const seed = matrix.seed === undefined ? 0 : matrix.seed;
  if (!Number.isSafeInteger(seed)) fail('seed 必须是安全整数。');
  const useSameRandomNumbers = matrix.useSameRandomNumbers ?? true;
  if (typeof useSameRandomNumbers !== 'boolean') fail('useSameRandomNumbers 必须是布尔值。');
  const percentileDirection = matrix.percentileDirection ?? 'below';
  if (percentileDirection !== 'below' && percentileDirection !== 'above') fail('percentileDirection 无效。');
  const workbookSha256 = matrix.sourceSha256 ?? matrix.sha256 ?? matrix.workbookSha256;
  if (!isNonBlankString(workbookSha256) || !/^[0-9a-f]{64}$/i.test(workbookSha256)) fail('SHA-256 摘要格式无效。');
  if (matrix.sha256 !== undefined && matrix.sourceSha256 !== undefined && matrix.sha256 !== matrix.sourceSha256) fail('SHA 摘要与 sourceSha256 不一致。');
  if (!isNonBlankString(matrix.capturedAt) || Number.isNaN(Date.parse(matrix.capturedAt))) fail('capturedAt 时间无效。');
  return { source: { product: 'Oracle Crystal Ball' as const, productVersion: 'unspecified', workbookSha256, capturedAt: matrix.capturedAt }, modelHash, requestedTrials, trialIndexes, seed, samplingMethod: 'monte-carlo' as const, useSameRandomNumbers, percentileDirection };
}

function validateNestedConfiguration(matrix: OracleTrialMatrix, model: RuntimeModel) {
  if (!supportedSchemaVersion(matrix.schemaVersion)) fail('schemaVersion 不是受支持的 v1 版本。');
  const source = validateSource(matrix.source);
  if (!isRecord(matrix.modelIdentity)) fail('modelIdentity 缺失。');
  if (matrix.modelIdentity.modelId !== model.id) fail('modelIdentity.modelId 与当前模型不一致。');
  const modelHash = validateHash(model, matrix.modelIdentity.runtimeModelHash, '模型 hash');
  const configuration = validateRunConfiguration(matrix.runConfiguration);
  const indexes = matrix.trialIndexes?.length ? matrix.trialIndexes : Array.from({ length: configuration.requestedTrials }, (_, index) => index);
  const trialIndexes = validateTrialIndexes(indexes, configuration.requestedTrials, 'trialIndexes');
  return { source, modelHash, requestedTrials: configuration.requestedTrials, trialIndexes, seed: configuration.seed, samplingMethod: configuration.samplingMethod, useSameRandomNumbers: configuration.useSameRandomNumbers, percentileDirection: configuration.percentileDirection };
}

function validateEnvelope(model: RuntimeModel, matrix: OracleTrialMatrix, mapping: OracleConformanceMapping): NormalizedEnvelope {
  if (!isRecord(matrix)) fail('trial matrix 必须是对象。');
  const nested = matrix.source !== undefined || matrix.modelIdentity !== undefined || matrix.runConfiguration !== undefined || matrix.schemaVersion !== undefined;
  const configuration = nested ? validateNestedConfiguration(matrix, model) : validateLegacyConfiguration(matrix, model);
  const normalizedMapping = normalizeMapping(model, mapping);
  const assumptions = normalizeSequenceCollection(matrix.assumptions ?? matrix.assumptionSequences, configuration.trialIndexes, 'assumptions');
  validateBoundSequenceIds(assumptions, Object.values(normalizedMapping.assumptions), 'assumptions', false);
  for (const [id, sequence] of Object.entries(assumptions)) validateSequence(sequence, configuration.requestedTrials, `assumptions.${id}`);
  const expectedRaw = matrix.expectedForecasts ?? matrix.forecastSequences;
  let expectedForecasts: Record<string, NormalizedSequence> | undefined;
  if (expectedRaw !== undefined) {
    expectedForecasts = normalizeSequenceCollection(expectedRaw, configuration.trialIndexes, 'expectedForecasts');
    validateBoundSequenceIds(expectedForecasts, Object.values(normalizedMapping.forecasts), 'expectedForecasts', true);
    for (const [id, sequence] of Object.entries(expectedForecasts)) validateSequence(sequence, configuration.requestedTrials, `expectedForecasts.${id}`);
  }
  return { ...configuration, assumptions, expectedForecasts, mapping: normalizedMapping };
}

function compareForecastSequence(forecastId: string, externalId: string, actual: readonly number[], expected: NormalizedSequence | undefined): OracleForecastSequenceComparison {
  if (!expected) return { forecastId, externalId, status: 'unavailable', expectedAvailable: false, exactMatches: 0, firstDifferentTrial: null, maxAbsoluteDifference: null, sequenceIdentical: null };
  let exactMatches = 0;
  let firstDifferentTrial: number | null = null;
  let maxAbsoluteDifference = 0;
  for (let index = 0; index < actual.length; index += 1) {
    const difference = Math.abs(actual[index] - expected.values[index]);
    if (actual[index] === expected.values[index]) exactMatches += 1;
    if (firstDifferentTrial === null && actual[index] !== expected.values[index]) firstDifferentTrial = index + 1;
    if (difference > maxAbsoluteDifference) maxAbsoluteDifference = difference;
  }
  const sequenceIdentical = actual.length === expected.values.length && exactMatches === actual.length;
  return { forecastId, externalId, status: sequenceIdentical ? 'identical' : 'different', expectedAvailable: true, exactMatches, firstDifferentTrial, maxAbsoluteDifference, sequenceIdentical };
}

function aggregateComparisons(model: RuntimeModel, comparisons: Record<string, OracleForecastSequenceComparison>): Pick<OracleConformanceReplayResult, 'status' | 'exactMatches' | 'sequenceIdentical' | 'strictValueParity' | 'firstDifferentTrial' | 'maxAbsoluteDifference' | 'diagnostics'> {
  const values = Object.values(comparisons);
  if (values.some((item) => item.status === 'different')) {
    const firstDifferentTrial = values.reduce<number | null>((first, item) => first === null ? item.firstDifferentTrial : item.firstDifferentTrial === null ? first : Math.min(first, item.firstDifferentTrial), null);
    const maxAbsoluteDifference = Math.max(...values.map((item) => item.maxAbsoluteDifference ?? 0));
    return { status: 'different', exactMatches: Math.min(...values.map((item) => item.exactMatches)), sequenceIdentical: false, strictValueParity: false, firstDifferentTrial, maxAbsoluteDifference, diagnostics: [`第 ${firstDifferentTrial ?? '?'} 次试验的 expected forecast 与回放预测不一致，最大绝对差值为 ${maxAbsoluteDifference}。`] };
  }
  if (values.some((item) => item.status === 'unavailable')) return { status: 'unavailable', exactMatches: 0, sequenceIdentical: false, strictValueParity: false, firstDifferentTrial: null, maxAbsoluteDifference: null, diagnostics: ['缺少 expected forecast 序列；无法验证 Oracle 与回放预测的逐试验一致性。'] };
  const trialCount = values[0]?.exactMatches ?? 0;
  const allIdentical = values.every((item) => item.sequenceIdentical === true);
  return { status: allIdentical ? 'identical' : 'different', exactMatches: allIdentical ? trialCount : Math.min(...values.map((item) => item.exactMatches)), sequenceIdentical: allIdentical, strictValueParity: allIdentical, firstDifferentTrial: allIdentical ? null : values.reduce<number | null>((first, item) => first === null ? item.firstDifferentTrial : item.firstDifferentTrial === null ? first : Math.min(first, item.firstDifferentTrial), null), maxAbsoluteDifference: Math.max(...values.map((item) => item.maxAbsoluteDifference ?? 0)), diagnostics: allIdentical ? [] : ['expected forecast 序列与回放预测不一致。'] };
}

/** Replays an Oracle assumption matrix through the normal evaluator. */
export function runOracleConformanceReplay(model: RuntimeModel, matrix: OracleTrialMatrix, mapping: OracleConformanceMapping): OracleConformanceReplayResult {
  const envelope = validateEnvelope(model, matrix, mapping);
    const plannedAssumptionValues = Object.fromEntries(model.assumptions.map((assumption) => [assumption.id, [...envelope.assumptions[envelope.mapping.assumptions[assumption.id]].values]]));
    const run = createSimulationRun(model, envelope.requestedTrials, envelope.seed, envelope.samplingMethod, undefined, envelope.percentileDirection, envelope.useSameRandomNumbers);
    run.plannedAssumptionValues = plannedAssumptionValues;
    for (let trial = 0; trial < envelope.requestedTrials; trial += 1) {
      advanceSimulation(run, 1, true);
      if (run.calculationErrors !== 0) fail(`第 ${trial + 1} 次试验计算失败；回放已 fail-closed。`);
    }
    if (run.completedTrials !== envelope.requestedTrials || run.calculationErrors !== 0) fail('回放未完成且未生成可比较结果。');
    const simulation = snapshotSimulation(run);
    const comparisons: Record<string, OracleForecastSequenceComparison> = {};
    for (const forecast of model.forecasts) {
      const externalId = envelope.mapping.forecasts[forecast.id];
      comparisons[forecast.id] = compareForecastSequence(forecast.id, externalId, simulation.forecasts[forecast.id]?.values ?? [], envelope.expectedForecasts?.[externalId]);
    }
    const aggregate = aggregateComparisons(model, comparisons);
    const source = cloneSource(envelope.source);
    const retainedMapping = cloneMapping(envelope.mapping);
    const replay = { ...simulation, executionMode: ORACLE_EXTERNAL_SEQUENCE_EXECUTION_MODE, source, mapping: retainedMapping } as OracleReplaySimulationResult;
  return { conformanceVersion: ORACLE_CONFORMANCE_RESULT_VERSION, resultVersion: ORACLE_CONFORMANCE_RESULT_VERSION, executionMode: ORACLE_EXTERNAL_SEQUENCE_EXECUTION_MODE, ...aggregate, source, mapping: retainedMapping, forecastComparisons: comparisons, comparisons, simulation: replay, replay, simulationResult: replay, result: replay };
}
