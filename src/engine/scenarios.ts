import { percentileForDirection, summarize } from './statistics';
import type { PercentileDirection, SimulationResult, SimulationSeries } from './types';

export type ScenarioOperator = 'greater-than' | 'greater-than-or-equal' | 'less-than' | 'less-than-or-equal' | 'equal' | 'between';

export type ScenarioCondition = {
  seriesId: string;
  operator: ScenarioOperator;
  value: number;
  upperValue?: number;
};

export type ScenarioDefinition = {
  id: string;
  name: string;
  targetForecastId: string;
  conditions: ScenarioCondition[];
};

export type ScenarioTrialPair = {
  /** Position in the retained (possibly error-compressed) value arrays. */
  retainedPosition: number;
  /** Global completed-trial index, or null when the source has no mapping. */
  globalTrialIndex: number | null;
};

export type ScenarioAnalysisResult = {
  definition: ScenarioDefinition;
  totalTrials: number;
  matchedTrials: number;
  probability: number;
  forecast: {
    id: string;
    name: string;
    values: number[];
    statistics: ReturnType<typeof summarize>;
  };
  matchingTrialIndexes: number[];
  /** False for legacy results without an explicit global trial-index mapping. */
  matchingTrialIndexesAreGlobal: boolean;
  /** Auditable retained-position to global-index mapping for each match. */
  matchingTrialPairs: ScenarioTrialPair[];
};

const scenarioOperators = new Set<ScenarioOperator>([
  'greater-than',
  'greater-than-or-equal',
  'less-than',
  'less-than-or-equal',
  'equal',
  'between',
]);

export function analyzeScenario(result: SimulationResult, definition: ScenarioDefinition): ScenarioAnalysisResult {
  validateScenarioDefinition(result, definition);
  const series = resolveForecast(result, definition.targetForecastId);
  const conditionSeries = definition.conditions.map((condition) => resolveSeries(result, condition.seriesId));
  const alignment = assertAlignedScenarioSeries(result, [series, ...conditionSeries]);
  const retainedTrials = alignment.retainedTrials;
  const totalTrials = result.completedTrials;
  if (totalTrials < 1) throw new Error('情景分析没有可用的完整试验序列。');

  const matchingTrialIndexes: number[] = [];
  const matchingTrialPairs: ScenarioTrialPair[] = [];
  const matchingValues: number[] = [];
  for (let index = 0; index < retainedTrials; index += 1) {
    // Calculation failures may be absent from the retained value arrays, but
    // they remain in totalTrials so the scenario probability keeps the full
    // completed-trial denominator.
    if (Number.isFinite(series.values[index])
      && definition.conditions.every((condition, conditionIndex) => matchesCondition(conditionSeries[conditionIndex].values[index], condition))) {
      const globalTrialIndex = alignment.hasExplicitMapping ? alignment.trialIndexes[index]! : null;
      // Read all values by retained position. The explicit mapping is only
      // lineage metadata; it must never index into a compressed value array.
      matchingTrialIndexes.push(globalTrialIndex ?? index);
      matchingTrialPairs.push({ retainedPosition: index, globalTrialIndex });
      matchingValues.push(series.values[index]!);
    }
  }
  const statistics = summarize(matchingValues);
  if (result.percentileDirection === 'above' && matchingValues.length) {
    const sorted = [...matchingValues].sort((left, right) => left - right);
    statistics.percentiles = {
      p10: percentileForDirection(sorted, 0.1, 'above'),
      p25: percentileForDirection(sorted, 0.25, 'above'),
      p50: percentileForDirection(sorted, 0.5, 'above'),
      p75: percentileForDirection(sorted, 0.75, 'above'),
      p90: percentileForDirection(sorted, 0.9, 'above'),
    };
  }
  return {
    definition: structuredClone(definition),
    totalTrials,
    matchedTrials: matchingValues.length,
    probability: matchingValues.length / totalTrials,
    forecast: { id: series.id, name: series.name, values: matchingValues, statistics },
    matchingTrialIndexes,
    matchingTrialIndexesAreGlobal: alignment.hasExplicitMapping,
    matchingTrialPairs,
  };
}

export function validateScenarioDefinition(result: SimulationResult, definition: ScenarioDefinition): void {
  validateScenarioResult(result);
  if (!definition || typeof definition !== 'object') throw new Error('情景定义必须是对象。');
  if (typeof definition.id !== 'string' || !definition.id.trim()) throw new Error('情景标识不能为空。');
  if (typeof definition.name !== 'string' || !definition.name.trim()) throw new Error('情景名称不能为空。');
  if (typeof definition.targetForecastId !== 'string' || !definition.targetForecastId.trim()) throw new Error('目标预测不能为空。');
  const target = resolveForecastOptional(result, definition.targetForecastId);
  if (!target) throw new Error('目标预测不存在。');
  if (!Array.isArray(definition.conditions) || definition.conditions.length < 1) throw new Error('至少需要一个情景条件。');
  const conditionKeys = new Set<string>();
  const conditionSeries: SimulationSeries[] = [];
  for (const condition of definition.conditions) {
    if (!condition || typeof condition !== 'object') throw new Error('情景条件必须是对象。');
    if (typeof condition.seriesId !== 'string' || !condition.seriesId.trim()) throw new Error('情景条件序列标识不能为空。');
    if (!scenarioOperators.has(condition.operator)) throw new Error(`不支持的情景条件运算符：${String(condition.operator)}。`);
    const resolvedSeries = resolveSeriesOptional(result, condition.seriesId);
    if (!resolvedSeries) throw new Error(`情景条件引用的序列“${condition.seriesId}”不存在。`);
    conditionSeries.push(resolvedSeries);
    if (!Number.isFinite(condition.value)) throw new Error('情景条件阈值必须是有限数值。');
    if (condition.operator === 'between' && (!Number.isFinite(condition.upperValue) || condition.upperValue! < condition.value)) {
      throw new Error('区间条件必须提供不小于下限的上限。');
    }
    const key = `${condition.seriesId}\u0000${condition.operator}\u0000${condition.value}\u0000${condition.operator === 'between' ? condition.upperValue : ''}`;
    if (conditionKeys.has(key)) throw new Error('情景条件不能重复。');
    conditionKeys.add(key);
  }
  assertAlignedScenarioSeries(result, [target, ...conditionSeries]);
}

function validateScenarioResult(result: SimulationResult): void {
  if (!result || typeof result !== 'object') throw new Error('情景分析结果来源必须是有效的仿真结果。');
  if (!result.assumptions || typeof result.assumptions !== 'object' || Array.isArray(result.assumptions)) {
    throw new Error('仿真结果缺少有效的假设序列。');
  }
  if (!result.forecasts || typeof result.forecasts !== 'object' || Array.isArray(result.forecasts)) {
    throw new Error('仿真结果缺少有效的预测序列。');
  }
  if (!Number.isSafeInteger(result.completedTrials) || result.completedTrials < 0) {
    throw new Error('仿真结果的已完成试验数必须是非负安全整数。');
  }
  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 1) {
    throw new Error('仿真结果的请求试验数必须是正安全整数。');
  }
  if (result.completedTrials > result.requestedTrials) {
    throw new Error('仿真结果的已完成试验数不能超过请求试验数。');
  }
  if (!Number.isSafeInteger(result.calculationErrors)
    || result.calculationErrors < 0
    || result.calculationErrors > result.completedTrials) {
    throw new Error('仿真结果的计算错误数必须是有效的非负安全整数。');
  }
  if (result.percentileDirection !== undefined
    && result.percentileDirection !== 'below'
    && result.percentileDirection !== 'above') {
    throw new Error('仿真结果的百分位方向无效。');
  }
}

function assertAlignedScenarioSeries(result: SimulationResult, series: SimulationSeries[]): { retainedTrials: number; trialIndexes: number[]; hasExplicitMapping: boolean } {
  const lengths = new Set<number>();
  for (const item of series) {
    if (!item || typeof item !== 'object' || !Array.isArray(item.values)) {
      throw new Error('情景分析引用的结果序列无效。');
    }
    lengths.add(item.values.length);
  }
  if (lengths.size !== 1) throw new Error('情景分析引用的结果序列长度不一致，无法按试验索引对齐。');
  const retainedTrials = lengths.values().next().value ?? 0;
  const mappings = series.map((item) => item.trialIndexes);
  const hasExplicitMapping = mappings.some((mapping) => mapping !== undefined);
  const trialIndexes = hasExplicitMapping
    ? validateScenarioTrialIndexes(result, mappings)
    : Array.from({ length: retainedTrials }, (_, index) => index);
  const successfulTrials = result.completedTrials - result.calculationErrors;
  if (retainedTrials !== result.completedTrials && retainedTrials !== successfulTrials) {
    throw new Error(`情景分析序列包含 ${retainedTrials} 个值，与 ${result.completedTrials} 次已完成试验及 ${result.calculationErrors} 个计算错误不一致。`);
  }
  return { retainedTrials, trialIndexes, hasExplicitMapping };
}

function validateScenarioTrialIndexes(result: SimulationResult, mappings: Array<number[] | undefined>): number[] {
  if (mappings.some((mapping) => !Array.isArray(mapping))) {
    throw new Error('情景分析引用的结果序列缺少统一的全局试验索引映射。');
  }
  const first = mappings[0]!;
  for (const mapping of mappings) {
    if (mapping!.length !== first.length || mapping!.some((index, position) => index !== first[position])) {
      throw new Error('情景分析结果序列的全局试验索引不一致，无法按试验索引对齐。');
    }
    for (let position = 0; position < mapping!.length; position += 1) {
      const index = mapping![position]!;
      if (!Number.isSafeInteger(index) || index < 0 || index >= result.completedTrials
        || (position > 0 && index <= mapping![position - 1]!)) {
        throw new Error('情景分析结果序列包含无效的全局试验索引映射，必须位于请求试验范围内且严格递增。');
      }
    }
  }
  return [...first];
}

function resolveSeries(result: SimulationResult, id: string): SimulationSeries {
  const series = resolveSeriesOptional(result, id);
  if (!series) throw new Error(`找不到结果序列“${id}”。`);
  return series;
}

function resolveSeriesOptional(result: SimulationResult, id: string | undefined): SimulationSeries | undefined {
  if (!id || typeof id !== 'string') return undefined;
  const forecast = result.forecasts[id];
  const assumption = result.assumptions[id];
  if (forecast && assumption) throw new Error(`结果序列标识“${id}”同时属于假设和预测，无法唯一解析。`);
  return forecast ?? assumption;
}

function resolveForecast(result: SimulationResult, id: string): SimulationSeries {
  const series = resolveForecastOptional(result, id);
  if (!series) throw new Error(`找不到目标预测“${id}”。`);
  return series;
}

function resolveForecastOptional(result: SimulationResult, id: string | undefined): SimulationSeries | undefined {
  if (!id || typeof id !== 'string') return undefined;
  return result.forecasts[id];
}

function matchesCondition(value: number, condition: ScenarioCondition): boolean {
  if (!Number.isFinite(value)) return false;
  switch (condition.operator) {
    case 'greater-than': return value > condition.value;
    case 'greater-than-or-equal': return value >= condition.value;
    case 'less-than': return value < condition.value;
    case 'less-than-or-equal': return value <= condition.value;
    case 'equal': return Object.is(value, condition.value) || Math.abs(value - condition.value) <= Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(condition.value));
    case 'between': return value >= condition.value && value <= condition.upperValue!;
    default: return false;
  }
}

export function scenarioPercentiles(values: readonly number[], direction: PercentileDirection = 'below'): Record<string, number> {
  if (direction !== 'below' && direction !== 'above') throw new Error('情景百分位方向无效。');
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  return {
    p10: percentileForDirection(sorted, 0.1, direction),
    p50: percentileForDirection(sorted, 0.5, direction),
    p90: percentileForDirection(sorted, 0.9, direction),
  };
}
