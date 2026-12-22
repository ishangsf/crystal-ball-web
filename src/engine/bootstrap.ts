import { createSimulationRunId, hasCompleteSimulationLineage } from './lineage';
import { Pcg32 } from './random';
import { buildHistogram, crystalBallPercentile, summarize } from './statistics';
import type { HistogramBin, SimulationResult, SimulationRunConfiguration, SimulationSeries, SummaryStatistics } from './types';

export const BOOTSTRAP_RESULT_VERSION = 'bootstrap-1.0.0' as const;
export const MAXIMUM_BOOTSTRAP_RESAMPLES = 100_000;
export const MAXIMUM_BOOTSTRAP_SAMPLE_SIZE = 100_000;
export const MAXIMUM_BOOTSTRAP_TOTAL_DRAWS = 5_000_000;
const BOOTSTRAP_DIAGNOSTIC = '当前结果为产品自主有放回重采样证据；未采集 Oracle Bootstrap RNG、统计口径或图形黄金，不声明 Oracle 一致。';

export type BootstrapStatistic = 'mean' | 'median' | 'standard-deviation' | 'percentile';
export type BootstrapSourceKind = 'forecast' | 'assumption';

export type BootstrapOptions = {
  sourceKind: BootstrapSourceKind;
  sourceSeriesId: string;
  seed: number;
  resamples: number;
  sampleSize?: number;
  statistic: BootstrapStatistic;
  percentile?: number;
  confidenceLevel?: number;
};

export type BootstrapResult = {
  resultVersion: typeof BOOTSTRAP_RESULT_VERSION;
  bootstrapRunId: string;
  sourceRunId: string;
  modelHash: string;
  createdAt: string;
  engineVersion: string;
  sourceResultVersion: string;
  sourceRunConfiguration: SimulationRunConfiguration;
  sourceCompletedTrials: number;
  source: {
    kind: BootstrapSourceKind;
    id: string;
    name: string;
    address: string;
    unit?: string;
    trialIndexes: number[];
  };
  configuration: {
    seed: number;
    requestedResamples: number;
    sampleSize: number;
    statistic: BootstrapStatistic;
    percentile?: number;
    confidenceLevel: number;
    confidenceIntervalMethod: 'percentile';
  };
  completedResamples: number;
  failedResamples: number;
  observedStatistic: number;
  bootstrapMean: number;
  bias: number;
  standardError: number;
  confidenceInterval: {
    level: number;
    method: 'percentile';
    lower: number;
    upper: number;
  };
  values: number[];
  statistics: SummaryStatistics;
  histogram: HistogramBin[];
  diagnostics: string[];
};

export type BootstrapIncrementalOptions = {
  batchSize: number;
  isCancellationRequested?: () => Promise<boolean> | boolean;
  onProgress?: (completedResamples: number) => Promise<void> | void;
};

/**
 * Executes the same deterministic kernel as runBootstrap, but exposes bounded
 * cancellation/progress points for the server worker. It intentionally never
 * returns a partial result: callers must discard it when cancellation is
 * observed.
 */
export async function runBootstrapIncremental(
  result: SimulationResult,
  options: BootstrapOptions,
  incremental: BootstrapIncrementalOptions,
): Promise<BootstrapResult | undefined> {
  if (!Number.isSafeInteger(incremental.batchSize) || incremental.batchSize < 1) {
    throw new Error('Bootstrap 批大小必须是大于 0 的安全整数。');
  }
  const prepared = prepareBootstrap(result, options);
  await incremental.onProgress?.(0);
  while (prepared.completedResamples < prepared.configuration.requestedResamples) {
    if (await incremental.isCancellationRequested?.()) return undefined;
    const end = Math.min(prepared.configuration.requestedResamples, prepared.completedResamples + incremental.batchSize);
    advanceBootstrap(prepared, end);
    await incremental.onProgress?.(prepared.completedResamples);
    if (prepared.completedResamples < prepared.configuration.requestedResamples) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  if (await incremental.isCancellationRequested?.()) return undefined;
  return finalizeBootstrap(result, options, prepared, new Date().toISOString());
}

export function runBootstrap(result: SimulationResult, options: BootstrapOptions): BootstrapResult {
  const payload = computeBootstrapPayload(result, options);
  const createdAt = new Date().toISOString();
  return buildBootstrapResult(result, options, payload, createdAt);
}

function buildBootstrapResult(result: SimulationResult, options: BootstrapOptions, payload: ReturnType<typeof computeBootstrapPayload>, createdAt: string): BootstrapResult {
  const modelHash = result.modelHash!;
  return {
    resultVersion: BOOTSTRAP_RESULT_VERSION,
    bootstrapRunId: `${createSimulationRunId(modelHash, createdAt, options.seed, payload.configuration.requestedResamples, 'bootstrap')}-bootstrap`,
    sourceRunId: result.runId!,
    modelHash,
    createdAt,
    engineVersion: result.engineVersion,
    sourceResultVersion: result.resultVersion!,
    sourceRunConfiguration: { ...result.runConfiguration! },
    sourceCompletedTrials: result.completedTrials,
    ...payload,
    diagnostics: [BOOTSTRAP_DIAGNOSTIC],
  };
}

/**
 * Recomputes every deterministic Bootstrap field without creating a new
 * lineage identity. Snapshot/report consumers use this to detect coherent
 * tampering (values and all derived statistics changed together).
 */
export function auditBootstrapDeterministicPayload(result: BootstrapResult, source: SimulationResult): string[] {
  try {
    if (result.sourceRunId !== source.runId || result.modelHash !== source.modelHash
      || result.sourceResultVersion !== source.resultVersion || result.sourceCompletedTrials !== source.completedTrials
      || result.engineVersion !== source.engineVersion
      || JSON.stringify(result.sourceRunConfiguration) !== JSON.stringify(source.runConfiguration)) {
      return ['Bootstrap 结果来源谱系与当前仿真不一致，无法执行同源重算。'];
    }
    if (!result.source || (result.source.kind !== 'forecast' && result.source.kind !== 'assumption')) {
      return ['Bootstrap 结果来源定义无效，无法执行同源重算。'];
    }
    const configuration = result.configuration;
    if (!configuration || typeof configuration !== 'object') return ['Bootstrap 结果缺少可重算的配置。'];
    const options: BootstrapOptions = {
      sourceKind: result.source.kind,
      sourceSeriesId: result.source.id,
      seed: configuration.seed,
      resamples: configuration.requestedResamples,
      sampleSize: configuration.sampleSize,
      statistic: configuration.statistic,
      ...(configuration.percentile === undefined ? {} : { percentile: configuration.percentile }),
      confidenceLevel: configuration.confidenceLevel,
    };
    const expected = computeBootstrapPayload(source, options);
    const issues: string[] = [];
    if (JSON.stringify(result.configuration) !== JSON.stringify(expected.configuration)) issues.push('Bootstrap configuration 与固定配置重算结果不一致。');
    if (JSON.stringify(result.source) !== JSON.stringify(expected.source)) issues.push('Bootstrap 来源字段与当前序列重算结果不一致。');
    if (!sameNumberArray(result.values, expected.values)) issues.push('Bootstrap values 与固定种子重算结果不一致。');
    if (result.completedResamples !== expected.completedResamples || result.failedResamples !== expected.failedResamples) issues.push('Bootstrap 完成/失败重采样计数与重算结果不一致。');
    if (result.observedStatistic !== expected.observedStatistic) issues.push('Bootstrap observedStatistic 与重算结果不一致。');
    if (result.bootstrapMean !== expected.bootstrapMean) issues.push('Bootstrap 均值与重算结果不一致。');
    if (result.bias !== expected.bias) issues.push('Bootstrap 偏差与重算结果不一致。');
    if (result.standardError !== expected.standardError) issues.push('Bootstrap 标准误与重算结果不一致。');
    if (JSON.stringify(result.confidenceInterval) !== JSON.stringify(expected.confidenceInterval)) issues.push('Bootstrap 置信区间与重算结果不一致。');
    if (JSON.stringify(result.statistics) !== JSON.stringify(expected.statistics)) issues.push('Bootstrap 统计摘要与重算结果不一致。');
    if (JSON.stringify(result.histogram) !== JSON.stringify(expected.histogram)) issues.push('Bootstrap 直方图与重算结果不一致。');
    if (JSON.stringify(result.diagnostics) !== JSON.stringify([BOOTSTRAP_DIAGNOSTIC])) issues.push('Bootstrap 诊断与重算结果不一致。');
    return issues;
  } catch (error) {
    return [`Bootstrap 结果无法按固定来源和配置重算：${error instanceof Error ? error.message : '未知错误'}。`];
  }
}

function sameNumberArray(left: readonly number[] | undefined, right: readonly number[] | undefined): boolean {
  return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => value === right[index]);
}

function computeBootstrapPayload(result: SimulationResult, options: BootstrapOptions) {
  validateSourceRun(result);
  const sourceSeries = resolveSource(result, options.sourceKind, options.sourceSeriesId);
  validateSourceSeries(sourceSeries, result.completedTrials);

  const resamples = normalizePositiveInteger(options.resamples, '自助法重采样次数', MAXIMUM_BOOTSTRAP_RESAMPLES);
  const sampleSize = normalizePositiveInteger(options.sampleSize ?? sourceSeries.values.length, '自助法每次样本量', MAXIMUM_BOOTSTRAP_SAMPLE_SIZE);
  if (sampleSize > sourceSeries.values.length) {
    throw new Error(`自助法每次样本量不能超过来源序列的 ${sourceSeries.values.length.toLocaleString('zh-CN')} 个有效试验。`);
  }
  if (!Number.isSafeInteger(resamples * sampleSize) || resamples * sampleSize > MAXIMUM_BOOTSTRAP_TOTAL_DRAWS) {
    throw new Error(`自助法总抽样次数不能超过 ${MAXIMUM_BOOTSTRAP_TOTAL_DRAWS.toLocaleString('zh-CN')} 次。请减少重采样次数或每次样本量。`);
  }
  if (!Number.isSafeInteger(options.seed)) throw new Error('自助法随机种子必须是安全整数。');
  const confidenceLevel = options.confidenceLevel ?? 0.95;
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) {
    throw new Error('自助法置信水平必须是 0 与 1 之间的有限数值。');
  }
  const percentile = options.statistic === 'percentile' ? options.percentile : undefined;
  if (options.statistic === 'percentile' && (!Number.isFinite(percentile) || percentile! < 0 || percentile! > 1)) {
    throw new Error('自助法百分位必须是 0 到 1 之间的有限数值。');
  }
  if (!['mean', 'median', 'standard-deviation', 'percentile'].includes(options.statistic)) {
    throw new Error('自助法统计量不受支持。');
  }
  if (options.statistic === 'standard-deviation' && sampleSize < 2) {
    throw new Error('计算样本标准差时，自助法每次样本量至少为 2。');
  }
  if (resamples < 2) throw new Error('计算 Bootstrap 标准误和置信区间时，重采样次数至少为 2。');

  const random = new Pcg32(options.seed);
  const sample = new Array<number>(sampleSize);
  const values = new Array<number>(resamples);
  for (let resampleIndex = 0; resampleIndex < resamples; resampleIndex += 1) {
    for (let sampleIndex = 0; sampleIndex < sampleSize; sampleIndex += 1) {
      sample[sampleIndex] = sourceSeries.values[Math.floor(random.next() * sourceSeries.values.length)]!;
    }
    const statistic = evaluateStatistic(sample, options.statistic, percentile);
    if (!Number.isFinite(statistic)) {
      throw new Error(`自助法第 ${resampleIndex + 1} 次重采样未生成有限统计量，运行已停止。`);
    }
    values[resampleIndex] = statistic;
  }

  const observedStatistic = evaluateStatistic(sourceSeries.values, options.statistic, percentile);
  const statistics = summarize(values);
  const bootstrapMean = statistics.mean;
  const standardError = statistics.standardDeviation ?? Number.NaN;
  if (![observedStatistic, bootstrapMean, standardError].every(Number.isFinite)) {
    throw new Error('自助法汇总未生成有限的观测统计量、均值或标准误。');
  }
  const sorted = [...values].sort((left, right) => left - right);
  const tail = (1 - confidenceLevel) / 2;
  const lower = crystalBallPercentile(sorted, tail);
  const upper = crystalBallPercentile(sorted, 1 - tail);
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) {
    throw new Error('自助法百分位法置信区间无效。');
  }

  return {
    source: {
      kind: options.sourceKind,
      id: sourceSeries.id,
      name: sourceSeries.name,
      address: sourceSeries.address,
      ...(sourceSeries.unit === undefined ? {} : { unit: sourceSeries.unit }),
      trialIndexes: [...sourceSeries.trialIndexes!],
    },
    configuration: {
      seed: options.seed,
      requestedResamples: resamples,
      sampleSize,
      statistic: options.statistic,
      ...(percentile === undefined ? {} : { percentile }),
      confidenceLevel,
      confidenceIntervalMethod: 'percentile' as const,
    },
    completedResamples: resamples,
    failedResamples: 0,
    observedStatistic,
    bootstrapMean,
    bias: bootstrapMean - observedStatistic,
    standardError,
    confidenceInterval: { level: confidenceLevel, method: 'percentile' as const, lower, upper },
    values,
    statistics,
    histogram: buildHistogram(values, 18),
  };
}

type PreparedBootstrap = {
  source: SimulationSeries;
  configuration: {
    seed: number;
    requestedResamples: number;
    sampleSize: number;
    statistic: BootstrapStatistic;
    percentile?: number;
    confidenceLevel: number;
    confidenceIntervalMethod: 'percentile';
  };
  random: Pcg32;
  sample: number[];
  values: number[];
  completedResamples: number;
};

function prepareBootstrap(result: SimulationResult, options: BootstrapOptions): PreparedBootstrap {
  validateSourceRun(result);
  const source = resolveSource(result, options.sourceKind, options.sourceSeriesId);
  validateSourceSeries(source, result.completedTrials);
  const resamples = normalizePositiveInteger(options.resamples, '自助法重采样次数', MAXIMUM_BOOTSTRAP_RESAMPLES);
  const sampleSize = normalizePositiveInteger(options.sampleSize ?? source.values.length, '自助法每次样本量', MAXIMUM_BOOTSTRAP_SAMPLE_SIZE);
  if (sampleSize > source.values.length) throw new Error(`自助法每次样本量不能超过来源序列的 ${source.values.length.toLocaleString('zh-CN')} 个有效试验。`);
  if (!Number.isSafeInteger(resamples * sampleSize) || resamples * sampleSize > MAXIMUM_BOOTSTRAP_TOTAL_DRAWS) throw new Error(`自助法总抽样次数不能超过 ${MAXIMUM_BOOTSTRAP_TOTAL_DRAWS.toLocaleString('zh-CN')} 次。请减少重采样次数或每次样本量。`);
  if (!Number.isSafeInteger(options.seed)) throw new Error('自助法随机种子必须是安全整数。');
  const confidenceLevel = options.confidenceLevel ?? 0.95;
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) throw new Error('自助法置信水平必须是 0 与 1 之间的有限数值。');
  const percentile = options.statistic === 'percentile' ? options.percentile : undefined;
  if (options.statistic === 'percentile' && (!Number.isFinite(percentile) || percentile! < 0 || percentile! > 1)) throw new Error('自助法百分位必须是 0 到 1 之间的有限数值。');
  if (!['mean', 'median', 'standard-deviation', 'percentile'].includes(options.statistic)) throw new Error('自助法统计量不受支持。');
  if (options.statistic === 'standard-deviation' && sampleSize < 2) throw new Error('计算样本标准差时，自助法每次样本量至少为 2。');
  if (resamples < 2) throw new Error('计算 Bootstrap 标准误和置信区间时，重采样次数至少为 2。');
  return {
    source,
    configuration: { seed: options.seed, requestedResamples: resamples, sampleSize, statistic: options.statistic, ...(percentile === undefined ? {} : { percentile }), confidenceLevel, confidenceIntervalMethod: 'percentile' },
    random: new Pcg32(options.seed),
    sample: new Array<number>(sampleSize),
    values: new Array<number>(resamples),
    completedResamples: 0,
  };
}

function advanceBootstrap(prepared: PreparedBootstrap, end: number): void {
  while (prepared.completedResamples < end) {
    for (let sampleIndex = 0; sampleIndex < prepared.configuration.sampleSize; sampleIndex += 1) {
      prepared.sample[sampleIndex] = prepared.source.values[Math.floor(prepared.random.next() * prepared.source.values.length)]!;
    }
    const statistic = evaluateStatistic(prepared.sample, prepared.configuration.statistic, prepared.configuration.percentile);
    if (!Number.isFinite(statistic)) throw new Error(`自助法第 ${prepared.completedResamples + 1} 次重采样未生成有限统计量，运行已停止。`);
    prepared.values[prepared.completedResamples] = statistic;
    prepared.completedResamples += 1;
  }
}

function finalizeBootstrap(result: SimulationResult, options: BootstrapOptions, prepared: PreparedBootstrap, createdAt: string): BootstrapResult {
  const observedStatistic = evaluateStatistic(prepared.source.values, prepared.configuration.statistic, prepared.configuration.percentile);
  const statistics = summarize(prepared.values);
  const bootstrapMean = statistics.mean;
  const standardError = statistics.standardDeviation ?? Number.NaN;
  if (![observedStatistic, bootstrapMean, standardError].every(Number.isFinite)) throw new Error('自助法汇总未生成有限的观测统计量、均值或标准误。');
  const sorted = [...prepared.values].sort((left, right) => left - right);
  const tail = (1 - prepared.configuration.confidenceLevel) / 2;
  const lower = crystalBallPercentile(sorted, tail);
  const upper = crystalBallPercentile(sorted, 1 - tail);
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) throw new Error('自助法百分位法置信区间无效。');
  const payload = {
    source: { kind: options.sourceKind, id: prepared.source.id, name: prepared.source.name, address: prepared.source.address, ...(prepared.source.unit === undefined ? {} : { unit: prepared.source.unit }), trialIndexes: [...prepared.source.trialIndexes!] },
    configuration: prepared.configuration,
    completedResamples: prepared.completedResamples,
    failedResamples: 0,
    observedStatistic,
    bootstrapMean,
    bias: bootstrapMean - observedStatistic,
    standardError,
    confidenceInterval: { level: prepared.configuration.confidenceLevel, method: 'percentile' as const, lower, upper },
    values: prepared.values,
    statistics,
    histogram: buildHistogram(prepared.values, 18),
  };
  return buildBootstrapResult(result, options, payload, createdAt);
}

function validateSourceRun(result: SimulationResult): void {
  if (!hasCompleteSimulationLineage(result)) throw new Error('自助法要求当前仿真结果具有完整且一致的运行谱系。');
  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 1
    || !Number.isSafeInteger(result.completedTrials) || result.completedTrials !== result.requestedTrials) {
    throw new Error('自助法只能读取已完成全部请求试验的当前仿真结果。');
  }
  if (!Number.isSafeInteger(result.calculationErrors) || result.calculationErrors !== 0) {
    throw new Error('当前仿真存在计算错误，不能启动自助法。');
  }
  if (typeof result.engineVersion !== 'string' || !result.engineVersion.trim()) {
    throw new Error('自助法来源结果缺少引擎版本。');
  }
}

function resolveSource(result: SimulationResult, kind: BootstrapSourceKind, id: string): SimulationSeries {
  if (kind !== 'forecast' && kind !== 'assumption') throw new Error('自助法来源类型不受支持。');
  if (typeof id !== 'string' || !id.trim()) throw new Error('自助法来源序列不能为空。');
  const source = kind === 'forecast' ? result.forecasts[id] : result.assumptions[id];
  if (!source) throw new Error(`自助法来源${kind === 'forecast' ? '预测' : '假设'}不存在。`);
  return source;
}

function validateSourceSeries(source: SimulationSeries, completedTrials: number): void {
  if (!Array.isArray(source.values) || source.values.length < 2 || source.values.length !== completedTrials) {
    throw new Error('自助法来源序列必须包含与已完成试验数一致的至少 2 个值。');
  }
  if (!source.values.every(Number.isFinite)) throw new Error('自助法来源序列包含非有限值。');
  if (!Array.isArray(source.trialIndexes)
    || source.trialIndexes.length !== source.values.length
    || source.trialIndexes.some((index, position) => !Number.isSafeInteger(index)
      || index < 0
      || index >= completedTrials
      || (position > 0 && index <= source.trialIndexes![position - 1]!))) {
    throw new Error('自助法来源 trialIndexes 必须与 values 等长、0-based、严格递增且不越过已完成试验数。');
  }
}

function normalizePositiveInteger(value: number, label: string, maximum: number): number {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value) || value < 1) throw new Error(`${label}必须是大于 0 的安全整数。`);
  if (value > maximum) throw new Error(`${label}不能超过 ${maximum.toLocaleString('zh-CN')}。`);
  return value;
}

function evaluateStatistic(values: readonly number[], statistic: BootstrapStatistic, percentile?: number): number {
  if (statistic === 'mean') return stableMean(values);
  if (statistic === 'standard-deviation') return summarize([...values]).standardDeviation ?? Number.NaN;
  const sorted = [...values].sort((left, right) => left - right);
  if (statistic === 'median') return sorted.length % 2
    ? sorted[Math.floor(sorted.length / 2)]!
    : stableMean([sorted[sorted.length / 2 - 1]!, sorted[sorted.length / 2]!]);
  return crystalBallPercentile(sorted, percentile!);
}

function stableMean(values: readonly number[]): number {
  let mean = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    const delta = value - mean;
    mean = Number.isFinite(delta)
      ? mean + delta / (index + 1)
      : mean * (index / (index + 1)) + value / (index + 1);
  }
  return mean;
}
