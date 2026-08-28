import { createSimulationRunId, hasCompleteSimulationLineage } from './lineage';
import type { SimulationResult, SimulationRunConfiguration, SimulationSeries } from './types';

export const TORNADO_RESULT_VERSION = 'tornado-1.0.0' as const;
export const TORNADO_CANCELLED_RESULT_VERSION = 'tornado-1.1.0' as const;

export type TornadoAnalysisOptions = {
  lowPercentile?: number;
  highPercentile?: number;
  targetForecastId: string;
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
  onProgress?: (progress: TornadoAsyncProgress) => void;
  shouldCancel?: () => boolean;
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
    configuration: { targetForecastId: options.targetForecastId, lowPercentile: prepared.lowPercentile, highPercentile: prepared.highPercentile },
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
  return { target, assumptions, lowPercentile, highPercentile, lowCount: Math.max(1, Math.ceil(alignment.retainedTrials * lowPercentile)), highStart: Math.min(alignment.retainedTrials - 1, Math.floor(alignment.retainedTrials * highPercentile)), alignment, baselineTargetMean };
}

function buildTornadoItem(assumption: SimulationSeries, modelOrder: number, prepared: PreparedTornadoAnalysis): TornadoItem {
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
  asyncOptions.onProgress?.({ completedItems: 0, totalItems, phase: 'validating', percent: 0 });
  const modelHash = result.modelHash!;
  const createdAt = new Date().toISOString();
  const analysisRunId = `${createSimulationRunId(modelHash, createdAt, result.seed, result.completedTrials, 'tornado')}-tornado`;
  const items: TornadoItem[] = [];
  let stopped = false;
  for (let modelOrder = 0; modelOrder < prepared.assumptions.length; modelOrder += 1) {
    if (asyncOptions.shouldCancel?.()) { stopped = true; break; }
    items.push(buildTornadoItem(prepared.assumptions[modelOrder]!, modelOrder, prepared));
    if (items.length % yieldEvery === 0) asyncOptions.onProgress?.({ completedItems: items.length, totalItems, phase: 'items', percent: items.length / totalItems * 100 });
    if (items.length % yieldEvery === 0) await yieldTornadoMacroTask();
  }
  // A cancellation request arriving after the final item cannot turn a fully
  // computed analysis into a partial result.  Only a request that leaves work
  // unprocessed is a cancellation boundary.
  if (!stopped && items.length < totalItems && asyncOptions.shouldCancel?.()) stopped = true;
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
    configuration: { targetForecastId: options.targetForecastId, lowPercentile: prepared.lowPercentile, highPercentile: prepared.highPercentile },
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
  asyncOptions.onProgress?.({ completedItems: items.length, totalItems, phase: stopped ? 'cancelled' : 'completed', percent: totalItems ? items.length / totalItems * 100 : 100 });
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
