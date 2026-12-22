import { createSimulationRunId, hashRuntimeModel, hasCompleteSimulationLineage } from './lineage';
import { expectedDistributionValue } from './distributions';
import { inverseSample } from './sampling';
import type { DistributionDefinition, RuntimeModel, SimulationResult, SimulationRunConfiguration, SimulationSeries } from './types';

export const TORNADO_RESULT_VERSION = 'tornado-1.0.0' as const;
export const TORNADO_CANCELLED_RESULT_VERSION = 'tornado-1.1.0' as const;

/**
 * Crystal Ball `OcbManager.TornadoRangeTypes`：
 * - `percentile`：低/高桶为输入取值排序后的前/后 lowPercentile·N、highPercentile·N 个子集（默认 90%/10%）；
 * - `pct-deviation`：输入取值按 `baseValue · (1 + pct)` 构造（`TornadoInputVar.CalculatePercentile` /
 *   `CalculatePctDeviationValue`），baseValue 为基准值（默认取假设均值/期望值）。
 */
export type TornadoRangeMode = 'percentile' | 'pct-deviation';
export type TornadoBaseCaseType = 'mean' | 'median';

export type TornadoAnalysisOptions = {
  lowPercentile?: number;
  highPercentile?: number;
  targetForecastId: string;
  /** 默认 `percentile`，与原实现及既有合同一致。 */
  rangeMode?: TornadoRangeMode;
  /** `pct-deviation` 模式下的基准值口径，默认 `mean`。 */
  baseCaseType?: TornadoBaseCaseType;
};

export type TornadoTerminationReason = 'completed' | 'cancelled';

export type TornadoAsyncProgress = {
  completedItems: number;
  totalItems: number;
  phase: 'validating' | 'items' | 'completed' | 'cancelled';
  percent: number;
};

export type TornadoAsyncOptions = {
  yieldEvery?: number;
  onProgress?: (progress: TornadoAsyncProgress) => void | Promise<void>;
  shouldCancel?: () => boolean | Promise<boolean>;
};

export type TornadoTrialPair = {
  retainedPosition: number;
  globalTrialIndex: number;
};

export type TornadoItem = {
  assumptionId: string;
  assumptionName: string;
  assumptionAddress: string;
  modelOrder: number;
  lowValue: number;
  highValue: number;
  lowTargetMean: number;
  highTargetMean: number;
  lowDelta: number;
  highDelta: number;
  impact: number;
  lowTrialCount: number;
  highTrialCount: number;
  lowTrials: TornadoTrialPair[];
  highTrials: TornadoTrialPair[];
  diagnostic: string | null;
};

export type TornadoAnalysisResult = {
  resultVersion: typeof TORNADO_RESULT_VERSION | typeof TORNADO_CANCELLED_RESULT_VERSION;
  analysisRunId: string;
  sourceRunId: string;
  modelHash: string;
  createdAt: string;
  engineVersion: string;
  sourceResultVersion: string;
  sourceRunConfiguration: SimulationRunConfiguration;
  target: { id: string; name: string; address: string; unit?: string };
  configuration: {
    targetForecastId: string;
    lowPercentile: number;
    highPercentile: number;
    rangeMode?: TornadoRangeMode;
  };
  lowPercentile: number;
  highPercentile: number;
  totalTrials: number;
  retainedTrials: number;
  calculationErrors: number;
  baselineTargetMean: number;
  trialIndexes: number[];
  items: TornadoItem[];
  diagnostics: string[];
  stopped?: boolean;
  terminationReason?: TornadoTerminationReason;
  processedItems?: number;
  totalItems?: number;
};

export function analyzeTornado(result: SimulationResult, options: TornadoAnalysisOptions): TornadoAnalysisResult {
  const prepared = prepareTornadoAnalysis(result, options);
  const { target, alignment, baselineTargetMean } = prepared;
  const items = sortTornadoItems(prepared.assumptions.map((assumption, modelOrder) => buildTornadoItem(assumption, modelOrder, prepared)));

  const createdAt = new Date().toISOString();
  const modelHash = result.modelHash!;
  return {
    resultVersion: TORNADO_RESULT_VERSION,
    analysisRunId: `${createSimulationRunId(modelHash, createdAt, result.seed, result.completedTrials, 'tornado')}-tornado`,
    sourceRunId: result.runId!,
    modelHash,
    createdAt,
    engineVersion: result.engineVersion,
    sourceResultVersion: result.resultVersion!,
    sourceRunConfiguration: { ...result.runConfiguration! },
    target: {
      id: target.id,
      name: target.name,
      address: target.address,
      ...(target.unit === undefined ? {} : { unit: target.unit }),
    },
    configuration: { targetForecastId: options.targetForecastId, lowPercentile: prepared.lowPercentile, highPercentile: prepared.highPercentile, ...(prepared.rangeMode === 'percentile' ? {} : { rangeMode: prepared.rangeMode }) },
    lowPercentile: prepared.lowPercentile,
    highPercentile: prepared.highPercentile,
    totalTrials: result.completedTrials,
    retainedTrials: alignment.retainedTrials,
    calculationErrors: result.calculationErrors,
    baselineTargetMean,
    trialIndexes: [...alignment.trialIndexes],
    items,
    diagnostics: [
      '当前结果为产品自主分位子集影响分析；未采集 Oracle 分位口径、逐试验输入、Chart Bins 或 SVG 黄金，不声明 Oracle 一致。',
    ],
    stopped: false,
    terminationReason: 'completed',
    processedItems: items.length,
    totalItems: prepared.assumptions.length,
  };
}

type PreparedTornadoAnalysis = {
  target: SimulationSeries;
  assumptions: SimulationSeries[];
  lowPercentile: number;
  highPercentile: number;
  rangeMode: TornadoRangeMode;
  baseCaseType: TornadoBaseCaseType;
  lowCount: number;
  highStart: number;
  alignment: { retainedTrials: number; trialIndexes: number[] };
  baselineTargetMean: number;
};

function prepareTornadoAnalysis(result: SimulationResult, options: TornadoAnalysisOptions): PreparedTornadoAnalysis {
  validateSourceResult(result);
  if (!options || typeof options !== 'object') throw new Error('龙卷风分析配置必须是对象。');
  const lowPercentile = options.lowPercentile ?? 0.1;
  const highPercentile = options.highPercentile ?? 0.9;
  if (!Number.isFinite(lowPercentile) || !Number.isFinite(highPercentile)
    || !(lowPercentile >= 0 && lowPercentile < highPercentile && highPercentile <= 1)) {
    throw new Error('龙卷风分析分位数必须满足 0 ≤ 低分位 < 高分位 ≤ 1，且均为有限数值。');
  }
  const rangeMode = options.rangeMode ?? 'percentile';
  if (rangeMode !== 'percentile' && rangeMode !== 'pct-deviation') throw new Error('龙卷风分析取值范围类型无效。');
  const baseCaseType = options.baseCaseType ?? 'mean';
  if (baseCaseType !== 'mean' && baseCaseType !== 'median') throw new Error('龙卷风分析基准值类型无效。');
  if (typeof options.targetForecastId !== 'string' || !options.targetForecastId.trim()) throw new Error('龙卷风分析目标预测不能为空。');
  const target = result.forecasts[options.targetForecastId];
  if (!target) throw new Error('龙卷风分析目标预测不存在。');
  if (target.id !== options.targetForecastId) throw new Error('龙卷风分析目标预测标识与来源映射不一致。');
  // Preserve the source object's insertion order as the model order.  The
  // series id is audited below, but it is intentionally not required to equal
  // the dictionary key: callers may have renamed a result series while
  // retaining the source map for lineage inspection.
  const assumptions = Object.values(result.assumptions);
  if (!assumptions.length) throw new Error('龙卷风分析至少需要一个假设序列。');
  const alignment = validateAlignedSeries(result, [target, ...assumptions]);
  if (alignment.retainedTrials < 3) throw new Error('龙卷风分析至少需要 3 次同时有效的完整试验。');
  const baselineTargetMean = requireFiniteMean(target.values, '目标预测基准均值');
  return { target, assumptions, lowPercentile, highPercentile, rangeMode, baseCaseType, lowCount: Math.max(1, Math.ceil(alignment.retainedTrials * lowPercentile)), highStart: Math.min(alignment.retainedTrials - 1, Math.floor(alignment.retainedTrials * highPercentile)), alignment, baselineTargetMean };
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort(compareFiniteNumbers);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * Crystal Ball `TornadoInputVar.CalculatePctDeviationValue`（IL 已确认）：
 *   pctDeviationValue(p) = baseValue + sign(baseValue) * p * baseValue，sign(base<0) = -1，否则 +1。
 * 即 base>0 时测试点为 base·(1+p)，base<0 时测试点为 base·(1-p)；p 为百分位（如 0.1 表示 10%）。
 * 百分位化简：CalculatePercentile(value) 在 base>0 时 = (value-base)/base，在 base<0 时 = (base-value)/(-base)。
 * 该模式下输入子集与分位模式一致（按假设值排序取低/高子集估计目标响应），但渲染端给出的低/高测试点
 * 按上述公式构造，并记录为诊断说明（未逐点重算模型）。
 */
function buildPctDeviationTornadoItem(assumption: SimulationSeries, modelOrder: number, prepared: PreparedTornadoAnalysis): TornadoItem {
  const { target, alignment, baselineTargetMean, lowPercentile, highPercentile, baseCaseType } = prepared;
  const base = baseCaseType === 'median' ? medianOf(assumption.values) : requireFiniteMean(assumption.values, `${assumption.name}基准均值`);
  const sign = base < 0 ? -1 : 1;
  const testPoint = (pct: number) => (sign > 0 ? base + pct * base : base - pct * base);
  // 带符号百分偏差：负 pct 向数值较小方向、正 pct 向数值较大方向（base 正负号由 testPoint 处理）。
  const lowValueInPct = testPoint(-lowPercentile);
  const highValueInPct = testPoint(highPercentile);
  const all = Array.from({ length: alignment.retainedTrials }, (_, position) => position)
    .sort((left, right) => compareFiniteNumbers(assumption.values[left]!, assumption.values[right]!)
      || compareFiniteNumbers(alignment.trialIndexes[left]!, alignment.trialIndexes[right]!));
  const isConstant = assumption.values.every((value) => Object.is(value, assumption.values[0]) || value === assumption.values[0]);
  if (isConstant) {
    return {
      assumptionId: assumption.id, assumptionName: assumption.name, assumptionAddress: assumption.address, modelOrder,
      lowValue: assumption.values[0]!, highValue: assumption.values[0]!, lowTargetMean: baselineTargetMean, highTargetMean: baselineTargetMean,
      lowDelta: 0, highDelta: 0, impact: 0, lowTrialCount: alignment.retainedTrials, highTrialCount: alignment.retainedTrials,
      lowTrials: toTrialPairs(all, alignment.trialIndexes), highTrials: toTrialPairs(all, alignment.trialIndexes),
      diagnostic: '假设序列为常量，无法形成独立的低/高分位子集，影响按 0 处理。',
    } satisfies TornadoItem;
  }
  // base>0：低测试点（小 pct）对应较小取值，取最小子集为 low；base<0：低 pct 测试点更接近 0（较大值），
  // 因此最小取值子集对应高 pct 端。
  const lowCount = Math.max(1, Math.ceil(alignment.retainedTrials * lowPercentile));
  const highStart = Math.min(alignment.retainedTrials - 1, Math.floor(alignment.retainedTrials * highPercentile));
  const lowPositions = all.slice(0, lowCount);
  const highPositions = all.slice(highStart);
  const lowTargetMean = requireFiniteMean(lowPositions.map((position) => target.values[position]!), `${assumption.name}低分位目标均值`);
  const highTargetMean = requireFiniteMean(highPositions.map((position) => target.values[position]!), `${assumption.name}高分位目标均值`);
  const lowDelta = lowTargetMean - baselineTargetMean;
  const highDelta = highTargetMean - baselineTargetMean;
  const impact = highTargetMean - lowTargetMean;
  if (![lowDelta, highDelta, impact].every(Number.isFinite)) throw new Error(`假设“${assumption.name}”的龙卷风影响超出有限数值范围。`);
  return {
    assumptionId: assumption.id, assumptionName: assumption.name, assumptionAddress: assumption.address, modelOrder,
    lowValue: lowValueInPct, highValue: highValueInPct, lowTargetMean, highTargetMean, lowDelta, highDelta, impact,
    lowTrialCount: lowPositions.length, highTrialCount: highPositions.length,
    lowTrials: toTrialPairs(lowPositions, alignment.trialIndexes), highTrials: toTrialPairs(highPositions, alignment.trialIndexes),
    diagnostic: null,
  } satisfies TornadoItem;
}

function buildTornadoItem(assumption: SimulationSeries, modelOrder: number, prepared: PreparedTornadoAnalysis): TornadoItem {
  if (prepared.rangeMode === 'pct-deviation') return buildPctDeviationTornadoItem(assumption, modelOrder, prepared);
  const { target, alignment, baselineTargetMean, lowCount, highStart } = prepared;
  const order = Array.from({ length: alignment.retainedTrials }, (_, retainedPosition) => retainedPosition)
    .sort((left, right) => {
      const difference = compareFiniteNumbers(assumption.values[left]!, assumption.values[right]!);
      return difference || compareFiniteNumbers(alignment.trialIndexes[left]!, alignment.trialIndexes[right]!);
    });
  const isConstant = assumption.values.every((value) => Object.is(value, assumption.values[0]) || value === assumption.values[0]);
  if (isConstant) {
    const allPositions = Array.from({ length: alignment.retainedTrials }, (_, position) => position);
    return {
      assumptionId: assumption.id, assumptionName: assumption.name, assumptionAddress: assumption.address, modelOrder,
      lowValue: assumption.values[0]!, highValue: assumption.values[0]!, lowTargetMean: baselineTargetMean, highTargetMean: baselineTargetMean,
      lowDelta: 0, highDelta: 0, impact: 0, lowTrialCount: alignment.retainedTrials, highTrialCount: alignment.retainedTrials,
      lowTrials: toTrialPairs(allPositions, alignment.trialIndexes), highTrials: toTrialPairs(allPositions, alignment.trialIndexes),
      diagnostic: '假设序列为常量，无法形成独立的低/高分位子集，影响按 0 处理。',
    } satisfies TornadoItem;
  }
  const lowPositions = order.slice(0, lowCount);
  const highPositions = order.slice(highStart);
  const lowValue = requireFiniteMean(lowPositions.map((position) => assumption.values[position]!), `${assumption.name}低分位假设均值`);
  const highValue = requireFiniteMean(highPositions.map((position) => assumption.values[position]!), `${assumption.name}高分位假设均值`);
  const lowTargetMean = requireFiniteMean(lowPositions.map((position) => target.values[position]!), `${assumption.name}低分位目标均值`);
  const highTargetMean = requireFiniteMean(highPositions.map((position) => target.values[position]!), `${assumption.name}高分位目标均值`);
  const lowDelta = lowTargetMean - baselineTargetMean;
  const highDelta = highTargetMean - baselineTargetMean;
  const impact = highTargetMean - lowTargetMean;
  if (![lowDelta, highDelta, impact].every(Number.isFinite)) throw new Error(`假设“${assumption.name}”的龙卷风影响超出有限数值范围。`);
  return {
    assumptionId: assumption.id, assumptionName: assumption.name, assumptionAddress: assumption.address, modelOrder,
    lowValue, highValue, lowTargetMean, highTargetMean, lowDelta, highDelta, impact,
    lowTrialCount: lowPositions.length, highTrialCount: highPositions.length,
    lowTrials: toTrialPairs(lowPositions, alignment.trialIndexes), highTrials: toTrialPairs(highPositions, alignment.trialIndexes), diagnostic: null,
  } satisfies TornadoItem;
}

function sortTornadoItems(items: TornadoItem[]): TornadoItem[] {
  return items.sort((left, right) => {
    const leftMagnitude = Math.abs(left.impact);
    const rightMagnitude = Math.abs(right.impact);
    if (leftMagnitude > rightMagnitude) return -1;
    if (leftMagnitude < rightMagnitude) return 1;
    if (left.modelOrder !== right.modelOrder) return left.modelOrder - right.modelOrder;
    return left.assumptionId.localeCompare(right.assumptionId, 'en-US');
  });
}

type TornadoMessageChannel = {
  port1: { onmessage: ((event: unknown) => void) | null; close: () => void };
  port2: { postMessage: (value: unknown) => void; close: () => void };
};

function yieldTornadoMacroTask(): Promise<void> {
  const MessageChannelConstructor = (globalThis as typeof globalThis & { MessageChannel?: new () => TornadoMessageChannel }).MessageChannel;
  if (MessageChannelConstructor) return new Promise<void>((resolve) => {
    const channel = new MessageChannelConstructor();
    channel.port1.onmessage = () => { channel.port1.onmessage = null; channel.port1.close(); channel.port2.close(); resolve(); };
    channel.port2.postMessage(undefined);
  });
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
}

export async function analyzeTornadoAsync(
  result: SimulationResult,
  options: TornadoAnalysisOptions,
  asyncOptions: TornadoAsyncOptions = {},
): Promise<TornadoAnalysisResult> {
  const yieldEvery = asyncOptions.yieldEvery ?? 1;
  if (!Number.isSafeInteger(yieldEvery) || yieldEvery < 1) throw new Error('龙卷风异步分析 yieldEvery 必须是大于 0 的安全整数。');
  const prepared = prepareTornadoAnalysis(result, options);
  const totalItems = prepared.assumptions.length;
  await asyncOptions.onProgress?.({ completedItems: 0, totalItems, phase: 'validating', percent: 0 });
  const modelHash = result.modelHash!;
  const createdAt = new Date().toISOString();
  const analysisRunId = `${createSimulationRunId(modelHash, createdAt, result.seed, result.completedTrials, 'tornado')}-tornado`;
  const items: TornadoItem[] = [];
  let stopped = false;
  for (let modelOrder = 0; modelOrder < prepared.assumptions.length; modelOrder += 1) {
    if (await asyncOptions.shouldCancel?.()) { stopped = true; break; }
    items.push(buildTornadoItem(prepared.assumptions[modelOrder]!, modelOrder, prepared));
    if (items.length % yieldEvery === 0) await asyncOptions.onProgress?.({ completedItems: items.length, totalItems, phase: 'items', percent: items.length / totalItems * 100 });
    if (items.length % yieldEvery === 0) await yieldTornadoMacroTask();
  }
  // A cancellation request arriving after the final item cannot turn a fully
  // computed analysis into a partial result.  Only a request that leaves work
  // unprocessed is a cancellation boundary.
  if (!stopped && items.length < totalItems && await asyncOptions.shouldCancel?.()) stopped = true;
  const sortedItems = sortTornadoItems(items);
  const response: TornadoAnalysisResult = {
    resultVersion: stopped ? TORNADO_CANCELLED_RESULT_VERSION : TORNADO_RESULT_VERSION,
    analysisRunId,
    sourceRunId: result.runId!,
    modelHash,
    createdAt,
    engineVersion: result.engineVersion,
    sourceResultVersion: result.resultVersion!,
    sourceRunConfiguration: { ...result.runConfiguration! },
    target: { id: prepared.target.id, name: prepared.target.name, address: prepared.target.address, ...(prepared.target.unit === undefined ? {} : { unit: prepared.target.unit }) },
    configuration: { targetForecastId: options.targetForecastId, lowPercentile: prepared.lowPercentile, highPercentile: prepared.highPercentile, ...(prepared.rangeMode === 'percentile' ? {} : { rangeMode: prepared.rangeMode }) },
    lowPercentile: prepared.lowPercentile,
    highPercentile: prepared.highPercentile,
    totalTrials: result.completedTrials,
    retainedTrials: prepared.alignment.retainedTrials,
    calculationErrors: result.calculationErrors,
    baselineTargetMean: prepared.baselineTargetMean,
    trialIndexes: [...prepared.alignment.trialIndexes],
    items: sortedItems,
    diagnostics: [
      '当前结果为产品自主分位子集影响分析；未采集 Oracle 分位口径、逐试验输入、Chart Bins 或 SVG 黄金，不声明 Oracle 一致。',
      ...(stopped ? ['异步龙卷风分析已取消；仅保留已处理假设明细，不得作为完成结果、图表或导出依据。'] : []),
    ],
    stopped,
    terminationReason: stopped ? 'cancelled' : 'completed',
    processedItems: items.length,
    totalItems,
  };
  await asyncOptions.onProgress?.({ completedItems: items.length, totalItems, phase: stopped ? 'cancelled' : 'completed', percent: totalItems ? items.length / totalItems * 100 : 100 });
  return response;
}

function validateSourceResult(result: SimulationResult): void {
  if (!hasCompleteSimulationLineage(result)) throw new Error('龙卷风分析要求当前仿真结果具有完整且一致的运行谱系。');
  const configuration = result.runConfiguration;
  const percentileDirection = result.percentileDirection ?? 'below';
  if (!configuration
    || !Number.isSafeInteger(result.seed)
    || !Number.isSafeInteger(configuration.seed)
    || configuration.seed !== result.seed
    || (result.samplingMethod !== 'monte-carlo' && result.samplingMethod !== 'latin-hypercube')
    || configuration.samplingMethod !== result.samplingMethod
    || typeof configuration.useSameRandomNumbers !== 'boolean'
    || (percentileDirection !== 'below' && percentileDirection !== 'above')
    || configuration.percentileDirection !== percentileDirection) {
    throw new Error('龙卷风分析要求当前仿真结果具有完整且一致的运行谱系。');
  }
  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 1
    || !Number.isSafeInteger(result.completedTrials) || result.completedTrials !== result.requestedTrials) {
    throw new Error('龙卷风分析只能读取已完成全部请求试验的当前仿真结果。');
  }
  if (!Number.isSafeInteger(result.calculationErrors)
    || result.calculationErrors < 0
    || result.calculationErrors > result.completedTrials) {
    throw new Error('龙卷风分析来源的计算错误数无效。');
  }
  if (!result.assumptions || typeof result.assumptions !== 'object' || Array.isArray(result.assumptions)
    || !result.forecasts || typeof result.forecasts !== 'object' || Array.isArray(result.forecasts)) {
    throw new Error('龙卷风分析来源缺少有效的假设或预测序列。');
  }
  if (typeof result.engineVersion !== 'string' || !result.engineVersion.trim()) {
    throw new Error('龙卷风分析来源结果缺少引擎版本。');
  }
}

function validateAlignedSeries(result: SimulationResult, series: SimulationSeries[]): { retainedTrials: number; trialIndexes: number[] } {
  const successfulTrials = result.completedTrials - result.calculationErrors;
  const retainedTrials = series[0]?.values.length ?? 0;
  if (retainedTrials !== successfulTrials) {
    throw new Error(`龙卷风分析序列包含 ${retainedTrials} 个值，与 ${result.completedTrials} 次已完成试验及 ${result.calculationErrors} 个计算错误不一致。`);
  }
  let referenceIndexes: number[] | undefined;
  const seriesIds = new Set<string>();
  for (const item of series) {
    if (!item || typeof item !== 'object' || !Array.isArray(item.values) || item.values.length !== retainedTrials) {
      throw new Error('龙卷风分析引用的结果序列长度不一致，无法按试验索引对齐。');
    }
    if (!nonBlankText(item.id) || !nonBlankText(item.name) || !nonBlankText(item.address)
      || (item.unit !== undefined && typeof item.unit !== 'string')) {
      throw new Error('龙卷风分析引用的结果序列身份字段无效。');
    }
    if (seriesIds.has(item.id)) throw new Error('龙卷风分析引用的结果序列标识重复。');
    seriesIds.add(item.id);
    if (item.values.some((value) => !Number.isFinite(value))) {
      throw new Error(`龙卷风分析序列“${item.name}”包含非有限值。`);
    }
    if (!Array.isArray(item.trialIndexes) || item.trialIndexes.length !== retainedTrials) {
      throw new Error('龙卷风分析引用的结果序列缺少与值等长的全局试验索引映射。');
    }
    for (let position = 0; position < item.trialIndexes.length; position += 1) {
      const index = item.trialIndexes[position]!;
      if (!Number.isSafeInteger(index) || index < 0 || index >= result.completedTrials
        || (position > 0 && index <= item.trialIndexes[position - 1]!)) {
        throw new Error('龙卷风分析结果序列包含无效的全局试验索引映射，必须位于已完成试验范围内且严格递增。');
      }
    }
    if (referenceIndexes && item.trialIndexes.some((index, position) => index !== referenceIndexes![position])) {
      throw new Error('龙卷风分析结果序列的全局试验索引不一致，无法按试验索引对齐。');
    }
    referenceIndexes ??= item.trialIndexes;
  }
  return { retainedTrials, trialIndexes: [...referenceIndexes!] };
}

function nonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Compare finite values without subtracting them (which can overflow). */
function compareFiniteNumbers(left: number, right: number): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function toTrialPairs(positions: number[], trialIndexes: number[]): TornadoTrialPair[] {
  return positions.map((retainedPosition) => ({ retainedPosition, globalTrialIndex: trialIndexes[retainedPosition]! }));
}

function requireFiniteMean(values: readonly number[], label: string): number {
  let mean = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    const delta = value - mean;
    mean = Number.isFinite(delta)
      ? mean + delta / (index + 1)
      : mean * (index / (index + 1)) + value / (index + 1);
  }
  if (!values.length || !Number.isFinite(mean)) throw new Error(`${label}未生成有限数值。`);
  return mean;
}

// ---------------------------------------------------------------------------
// Crystal Ball Tornado 测试点逐点重算（TornadoAsmVar / TornadoDecVar / TornadoValueVar）
// ---------------------------------------------------------------------------

export const TORNADO_TEST_POINT_RESULT_VERSION = 'tornado-oracle-test-point-1.0.0' as const;

/** 对应 `TornadoInputTypes` 的 ASM_VAR / DEC_VAR / VALUE_VAR。 */
export type CrystalBallTornadoInputType = 'assumption' | 'decision' | 'value';

export type CrystalBallTornadoInput =
  | {
      id: string;
      name?: string;
      address?: string;
      type: 'assumption';
      distribution: DistributionDefinition;
    }
  | {
      id: string;
      name?: string;
      address?: string;
      type: 'decision';
      minimum: number;
      maximum: number;
    }
  | {
      id: string;
      name?: string;
      address?: string;
      type: 'value';
      /** 可选；缺省时按 pct-deviation 由 baseValue 与 low/high percentile 推导。 */
      minimum?: number;
      maximum?: number;
    };

export type CrystalBallTornadoOptions = {
  targetForecastId: string;
  inputs: readonly CrystalBallTornadoInput[];
  /** 基准值覆盖；缺省时假设取分布期望值（`expectedDistributionValue`），决策/值变量必须提供。 */
  baseCaseValues?: Record<string, number>;
  lowPercentile?: number;
  highPercentile?: number;
  /** `percentile`：假设使用 `CutInvCDF(p)`；`pct-deviation`：`base + sign(base)·pct·base`。 */
  rangeMode?: TornadoRangeMode;
  /** 对应 `TornadoParms.TestPointCount`：每个输入沿低→高均匀取 `testPointCount` 个测试点（默认 2，范围 2..100）。 */
  testPointCount?: number;
};

export type CrystalBallTornadoTestPoint = {
  index: number;
  /** 在 [lowPercentile, highPercentile] 内的测试分位（或百分偏差模式下的带符号比例映射）。 */
  percentile: number;
  value: number;
  target: number;
};

export type CrystalBallTornadoTestPointItem = {
  inputId: string;
  inputName: string;
  inputAddress: string;
  inputType: CrystalBallTornadoInputType;
  modelOrder: number;
  baseValue: number;
  lowValue: number;
  highValue: number;
  lowTarget: number;
  highTarget: number;
  lowDelta: number;
  highDelta: number;
  impact: number;
  /** 全部测试点（index 0 为低点、last 为高点；含中间点）。 */
  testPoints: CrystalBallTornadoTestPoint[];
};

export type CrystalBallTornadoTestPointResult = {
  resultVersion: typeof TORNADO_TEST_POINT_RESULT_VERSION;
  modelId: string;
  modelName: string;
  modelHash: string;
  targetForecastId: string;
  rangeMode: TornadoRangeMode;
  lowPercentile: number;
  highPercentile: number;
  testPointCount: number;
  baseline: number;
  items: CrystalBallTornadoTestPointItem[];
  diagnostics: string[];
};

function pctDeviationPoint(base: number, pct: number): number {
  const sign = base < 0 ? -1 : 1;
  // 对齐 TornadoInputVar.CalculatePctDeviationValue：base + sign(base)·pct·base
  return sign > 0 ? base + pct * base : base - pct * base;
}

function resolveTestPointAt(
  input: CrystalBallTornadoInput,
  base: number,
  rangeMode: TornadoRangeMode,
  fraction: number,
  percentile: number,
): number {
  if (rangeMode === 'percentile' && input.type === 'assumption') {
    // TornadoAsmVar.CalculatePercentile → Asm.Dst.CutInvCDF(percentile)
    return inverseSample(input.distribution, percentile);
  }
  if (input.type === 'decision') {
    const lo = Math.min(input.minimum, input.maximum);
    const hi = Math.max(input.minimum, input.maximum);
    return lo + (hi - lo) * fraction;
  }
  if (input.type === 'value' && input.minimum !== undefined && input.maximum !== undefined) {
    const lo = Math.min(input.minimum, input.maximum);
    const hi = Math.max(input.minimum, input.maximum);
    return lo + (hi - lo) * fraction;
  }
  // assumption(pct-deviation) / 无显式边界的 value：带符号百分偏差在 [−lowPercentile, +highPercentile] 间插值。
  return pctDeviationPoint(base, percentile);
}

/**
 * Crystal Ball 龙卷风测试点语义：固定其他输入为基准值，逐个把单个输入设为低/高测试点并重算目标预测
 * （对应 `TornadoAsmVar/DecVar/ValueVar.CalculateTestPointValue` + `TornadoResults.AddVarResultValue`）。
 * 该实现基于开放 `RuntimeModel.evaluate`，不读取 Oracle 私有数据、不声明与 Oracle 逐值一致。
 */
export function analyzeCrystalBallTornado(
  model: RuntimeModel,
  options: CrystalBallTornadoOptions,
): CrystalBallTornadoTestPointResult {
  if (!model || typeof model !== 'object' || typeof model.evaluate !== 'function') throw new Error('龙卷风测试点分析需要有效的开放模型。');
  if (!options || typeof options !== 'object') throw new Error('龙卷风测试点分析配置必须是对象。');
  if (typeof options.targetForecastId !== 'string' || !options.targetForecastId.trim()) throw new Error('龙卷风分析目标预测不能为空。');
  if (!model.forecasts.some((forecast) => forecast.id === options.targetForecastId)) throw new Error('龙卷风分析目标预测不存在。');
  if (!Array.isArray(options.inputs) || options.inputs.length === 0) throw new Error('龙卷风分析至少需要一个输入变量。');
  const lowPercentile = options.lowPercentile ?? 0.1;
  const highPercentile = options.highPercentile ?? 0.9;
  if (!Number.isFinite(lowPercentile) || !Number.isFinite(highPercentile)
    || !(lowPercentile >= 0 && lowPercentile < highPercentile && highPercentile <= 1)) {
    throw new Error('龙卷风分析分位数必须满足 0 ≤ 低分位 < 高分位 ≤ 1，且均为有限数值。');
  }
  const rangeMode = options.rangeMode ?? 'percentile';
  if (rangeMode !== 'percentile' && rangeMode !== 'pct-deviation') throw new Error('龙卷风分析取值范围类型无效。');
  const testPointCount = options.testPointCount ?? 2;
  if (!Number.isSafeInteger(testPointCount) || testPointCount < 2 || testPointCount > 100) {
    throw new Error('龙卷风分析测试点数量必须是 2 至 100 的整数。');
  }
  const ids = new Set<string>();
  for (const input of options.inputs) {
    if (typeof input.id !== 'string' || !input.id.trim()) throw new Error('龙卷风分析输入变量标识不能为空。');
    if (ids.has(input.id)) throw new Error('龙卷风分析输入变量标识不能重复：' + input.id);
    ids.add(input.id);
  }
  const baseValues: Record<string, number> = {};
  for (const assumption of model.assumptions) baseValues[assumption.id] = expectedDistributionValue(assumption.distribution);
  for (const input of options.inputs) {
    if (input.type === 'assumption' && !(input.id in baseValues)) baseValues[input.id] = expectedDistributionValue(input.distribution);
  }
  for (const [key, value] of Object.entries(options.baseCaseValues ?? {})) {
    if (!Number.isFinite(value)) throw new Error(`基准值“${key}”必须是有限数值。`);
    baseValues[key] = value;
  }
  for (const input of options.inputs) {
    if (!(input.id in baseValues) || !Number.isFinite(baseValues[input.id])) {
      throw new Error(`输入变量“${input.name ?? input.id}”缺少有限基准值。`);
    }
    if (!Number.isFinite(baseValues[input.id]!)) throw new Error(`输入变量“${input.name ?? input.id}”基准值不是有限数值。`);
  }
  const evaluate = (values: Record<string, number>) => {
    const result = model.evaluate({ ...values });
    const target = result?.[options.targetForecastId];
    if (typeof target !== 'number' || !Number.isFinite(target)) {
      throw new Error('龙卷风测试点目标预测未返回有限数值。');
    }
    return target;
  };
  const baseline = evaluate(baseValues);
  const items: CrystalBallTornadoTestPointItem[] = [];
  options.inputs.forEach((input, modelOrder) => {
    const base = baseValues[input.id]!;
    // 对齐 TornadoInputVar.CalculateTestPointPercentile(index)：
    // percentile = MinPercentile + (index/(TestPointCount−1))·(MaxPercentile−MinPercentile)。
    const testPoints: CrystalBallTornadoTestPoint[] = [];
    for (let index = 0; index < testPointCount; index += 1) {
      const fraction = index / (testPointCount - 1);
      const rawPercentile = rangeMode === 'percentile' && input.type === 'assumption'
        ? lowPercentile + fraction * (highPercentile - lowPercentile)
        : -lowPercentile + fraction * (highPercentile + lowPercentile);
      // 对齐 IL：CalculateTestPointPercentile/CalculateTestPointRangePercentile 末尾 Math.Round(value, 15)。
      const percentile = Math.round(rawPercentile * 1e15) / 1e15;
      const value = resolveTestPointAt(input, base, rangeMode, fraction, percentile);
      if (!Number.isFinite(value)) throw new Error(`输入变量“${input.name ?? input.id}”的测试点不是有限数值。`);
      const target = evaluate({ ...baseValues, [input.id]: value });
      testPoints.push({ index, percentile, value, target });
    }
    const first = testPoints[0]!;
    const last = testPoints[testPoints.length - 1]!;
    const lowTarget = first.target;
    const highTarget = last.target;
    const lowDelta = lowTarget - baseline;
    const highDelta = highTarget - baseline;
    const impact = highTarget - lowTarget;
    if (![lowDelta, highDelta, impact].every(Number.isFinite)) throw new Error(`输入变量“${input.name ?? input.id}”的龙卷风影响超出有限数值范围。`);
    items.push({
      inputId: input.id,
      inputName: input.name ?? input.id,
      inputAddress: input.address ?? '',
      inputType: input.type,
      modelOrder,
      baseValue: base,
      lowValue: first.value,
      highValue: last.value,
      lowTarget,
      highTarget,
      lowDelta,
      highDelta,
      impact,
      testPoints,
    });
  });
  items.sort((left, right) => {
    const leftMagnitude = Math.abs(left.impact);
    const rightMagnitude = Math.abs(right.impact);
    if (leftMagnitude > rightMagnitude) return -1;
    if (leftMagnitude < rightMagnitude) return 1;
    if (left.modelOrder !== right.modelOrder) return left.modelOrder - right.modelOrder;
    return left.inputId.localeCompare(right.inputId, 'en-US');
  });
  return {
    resultVersion: TORNADO_TEST_POINT_RESULT_VERSION,
    modelId: model.id,
    modelName: model.name,
    modelHash: hashRuntimeModel(model),
    targetForecastId: options.targetForecastId,
    rangeMode,
    lowPercentile,
    highPercentile,
    testPointCount,
    baseline,
    items,
    diagnostics: [
      '当前结果为产品自主确定性测试点龙卷风分析：按 Crystal Ball TornadoAsmVar/DecVar/ValueVar 测试点语义（假设走分位逆 CDF / 百分偏差，其余固定为基准值）逐点重算开放模型；未采集 Oracle 测试点、结果值或图形黄金，不声明 Oracle 一致。',
    ],
  };
}
