import { sampleDistribution } from './distributions';
import { buildHistogram, createOnlineStatistics, addOnlineStatistics, summarizeOnline, type OnlineStatistics } from './statistics';
import { createSimulationRunId, hashRuntimeModel } from './lineage';
import { Pcg32 } from './random';
import type { RuntimeAssumption, RuntimeForecast, RuntimeModel, SimulationSeries, SummaryStatistics } from './types';

export const TWO_DIMENSIONAL_RESULT_VERSION = '2d-1.0.0' as const;

// Keep the public 2D example (100 outer × 1,000 inner) well within the
// bounded in-memory audit representation while preventing accidental browser
// OOMs from unbounded configuration values.
export const MAX_OUTER_TRIALS = 1_000;
export const MAX_INNER_TRIALS = 100_000;
export const MAX_TOTAL_TRIALS = 1_000_000;

export type TwoDimensionalSimulationOptions = {
  outerTrials: number;
  innerTrials: number;
  seed: number;
  uncertaintyAssumptionIds: readonly string[];
  variabilityAssumptionIds: readonly string[];
  stopOnError?: boolean;
};

export type TwoDimensionalForecastSeries = SimulationSeries & {
  /** One value per completed outer trial: the mean of successful inner trials. */
  outerValues: number[];
  outerTrialIndexes: number[];
  outerStatistics: SummaryStatistics;
  outerHistogram: ReturnType<typeof buildHistogram>;
};

/**
 * The complete audit record for one outer (uncertainty) simulation.  The
 * nested values retain their global inner trial indexes so consumers can
 * reconstruct each cumulative risk curve without guessing from a flattened
 * array, while the summary fields provide the same per-outer statistics that
 * Crystal Ball shows in its 2D results table.
 */
export type TwoDimensionalOuterTrialRecord = {
  outerTrialIndex: number;
  uncertaintyValues: Record<string, number>;
  successfulInnerTrials: number;
  calculationErrors: number;
  forecasts: Record<string, {
    values: number[];
    trialIndexes: number[];
    statistics: SummaryStatistics;
    histogram: ReturnType<typeof buildHistogram>;
  }>;
};

export type TwoDimensionalSimulationResult = {
  resultVersion: typeof TWO_DIMENSIONAL_RESULT_VERSION;
  runId: string;
  modelHash: string;
  createdAt: string;
  engineVersion: string;
  seed: number;
  requestedOuterTrials: number;
  requestedInnerTrials: number;
  completedOuterTrials: number;
  completedInnerTrials: number;
  requestedTrials: number;
  completedTrials: number;
  calculationErrors: number;
  uncertaintyAssumptionIds: string[];
  variabilityAssumptionIds: string[];
  diagnostics: string[];
  forecasts: Record<string, TwoDimensionalForecastSeries>;
  /** Additive 2D audit data; legacy persisted results may omit this field. */
  perOuter?: TwoDimensionalOuterTrialRecord[];
};

function normalizeTrialCount(value: number, label: string) {
  if (!Number.isFinite(value)) throw new Error(`${label}必须是有限数值。`);
  const count = Math.floor(value);
  if (!Number.isSafeInteger(count) || count < 1) throw new Error(`${label}必须是大于 0 的安全整数。`);
  return count;
}

function validatePartition(model: RuntimeModel, options: TwoDimensionalSimulationOptions) {
  const modelAssumptionIds = model.assumptions.map((item) => item.id);
  if (new Set(modelAssumptionIds).size !== modelAssumptionIds.length) {
    throw new Error('二维仿真模型中的假设标识必须唯一。');
  }
  const assumptions = new Map(model.assumptions.map((item) => [item.id, item]));
  if (new Set(options.uncertaintyAssumptionIds).size !== options.uncertaintyAssumptionIds.length) {
    throw new Error('外层不确定性假设不能重复。');
  }
  if (new Set(options.variabilityAssumptionIds).size !== options.variabilityAssumptionIds.length) {
    throw new Error('内层变异性假设不能重复。');
  }
  const uncertainty = [...new Set(options.uncertaintyAssumptionIds)];
  const variability = [...new Set(options.variabilityAssumptionIds)];
  if (!uncertainty.length) throw new Error('二维仿真至少需要一个外层不确定性假设。');
  if (!variability.length) throw new Error('二维仿真至少需要一个内层变异性假设。');
  const seen = new Set<string>();
  for (const [label, ids] of [['不确定性', uncertainty], ['变异性', variability]] as const) {
    for (const id of ids) {
      if (!assumptions.has(id)) throw new Error(`${label}假设“${id}”不存在。`);
      if (seen.has(id)) throw new Error(`假设“${id}”不能同时属于不确定性和变异性。`);
      seen.add(id);
    }
  }
  if (seen.size !== model.assumptions.length) {
    const missing = model.assumptions.filter((item) => !seen.has(item.id)).map((item) => item.id);
    throw new Error(`二维仿真必须明确划分全部假设；未分组：${missing.join('、')}。`);
  }
  return {
    uncertainty: uncertainty.map((id) => assumptions.get(id)!),
    variability: variability.map((id) => assumptions.get(id)!),
  };
}

function sampleAssumptions(assumptions: readonly RuntimeAssumption[], random: Pcg32) {
  const values: Record<string, number> = {};
  for (const assumption of assumptions) values[assumption.id] = sampleDistribution(assumption.distribution, random);
  return values;
}

function toSeries(
  forecast: RuntimeForecast,
  values: number[],
  trialIndexes: number[],
  statistics: OnlineStatistics,
  outerValues: number[],
  outerTrialIndexes: number[],
  outerStatistics: OnlineStatistics,
) : TwoDimensionalForecastSeries {
  return {
    ...forecast,
    values: [...values],
    trialIndexes: [...trialIndexes],
    statistics: summarizeOnline(statistics, values),
    histogram: buildHistogram(values),
    outerValues: [...outerValues],
    outerTrialIndexes: [...outerTrialIndexes],
    outerStatistics: summarizeOnline(outerStatistics, outerValues),
    outerHistogram: buildHistogram(outerValues),
  };
}

type ActiveOuterTrial = {
  record: TwoDimensionalOuterTrialRecord;
  uncertainty?: Record<string, number>;
  statistics: Record<string, OnlineStatistics>;
  nextInnerIndex: number;
  failedOuterRemaining: number;
};

/** Mutable, process-local state for a bounded two-dimensional run. */
export type TwoDimensionalRun = {
  model: RuntimeModel;
  options: Required<TwoDimensionalSimulationOptions>;
  outerTrials: number;
  innerTrials: number;
  requestedTrials: number;
  partition: ReturnType<typeof validatePartition>;
  createdAt: string;
  modelHash: string;
  random: Pcg32;
  forecastValues: Record<string, number[]>;
  forecastIndexes: Record<string, number[]>;
  forecastStatistics: Record<string, OnlineStatistics>;
  outerValues: Record<string, number[]>;
  outerIndexes: Record<string, number[]>;
  outerStatistics: Record<string, OnlineStatistics>;
  perOuter: TwoDimensionalOuterTrialRecord[];
  diagnostics: string[];
  completedOuterTrials: number;
  completedInnerTrials: number;
  calculationErrors: number;
  stopped: boolean;
  activeOuter?: ActiveOuterTrial;
};

export function createTwoDimensionalRun(model: RuntimeModel, options: TwoDimensionalSimulationOptions): TwoDimensionalRun {
  if (!model || !Array.isArray(model.forecasts) || model.forecasts.length === 0) {
    throw new Error('二维仿真模型至少需要一个预测变量。');
  }
  const outerTrials = normalizeTrialCount(options.outerTrials, '外层仿真次数');
  const innerTrials = normalizeTrialCount(options.innerTrials, '内层仿真次数');
  const requestedTrials = outerTrials * innerTrials;
  if (!Number.isSafeInteger(requestedTrials)) {
    throw new Error('外层与内层仿真次数的乘积必须是安全整数。');
  }
  if (outerTrials > MAX_OUTER_TRIALS) {
    throw new Error(`外层仿真次数不能超过 ${MAX_OUTER_TRIALS}。`);
  }
  if (innerTrials > MAX_INNER_TRIALS) {
    throw new Error(`内层仿真次数不能超过 ${MAX_INNER_TRIALS}。`);
  }
  if (requestedTrials > MAX_TOTAL_TRIALS) {
    throw new Error(`二维仿真总试验数不能超过 ${MAX_TOTAL_TRIALS}。`);
  }
  if (!Number.isSafeInteger(options.seed)) throw new Error('随机种子必须是安全整数。');
  const forecastIds = model.forecasts.map((item) => item.id);
  if (new Set(forecastIds).size !== forecastIds.length) {
    throw new Error('二维仿真模型中的预测标识必须唯一。');
  }
  const normalizedOptions = { ...options, outerTrials, innerTrials, stopOnError: options.stopOnError ?? false };
  const partition = validatePartition(model, normalizedOptions);
  const createdAt = new Date().toISOString();
  const modelHash = hashRuntimeModel(model);
  return {
    model,
    options: normalizedOptions,
    outerTrials,
    innerTrials,
    requestedTrials,
    partition,
    createdAt,
    modelHash,
    random: new Pcg32(options.seed),
    forecastValues: Object.fromEntries(model.forecasts.map((item) => [item.id, []])),
    forecastIndexes: Object.fromEntries(model.forecasts.map((item) => [item.id, []])),
    forecastStatistics: Object.fromEntries(model.forecasts.map((item) => [item.id, createOnlineStatistics()])),
    outerValues: Object.fromEntries(model.forecasts.map((item) => [item.id, []])),
    outerIndexes: Object.fromEntries(model.forecasts.map((item) => [item.id, []])),
    outerStatistics: Object.fromEntries(model.forecasts.map((item) => [item.id, createOnlineStatistics()])),
    perOuter: [],
    diagnostics: [],
    completedOuterTrials: 0,
    completedInnerTrials: 0,
    calculationErrors: 0,
    stopped: false,
  };
}

function beginOuterTrial(run: TwoDimensionalRun): void {
  const outerIndex = run.completedOuterTrials;
    const outerRecord: TwoDimensionalOuterTrialRecord = {
      outerTrialIndex: outerIndex,
      uncertaintyValues: {},
      successfulInnerTrials: 0,
      calculationErrors: 0,
      forecasts: Object.fromEntries(run.model.forecasts.map((forecast) => [forecast.id, {
        values: [],
        trialIndexes: [],
        statistics: summarizeOnline(createOnlineStatistics(), []),
        histogram: [],
      }])),
    };
    const active: ActiveOuterTrial = {
      record: outerRecord,
      statistics: Object.fromEntries(run.model.forecasts.map((item) => [item.id, createOnlineStatistics()])),
      nextInnerIndex: 0,
      failedOuterRemaining: 0,
    };
    try {
      active.uncertainty = sampleAssumptions(run.partition.uncertainty, run.random);
      outerRecord.uncertaintyValues = { ...active.uncertainty };
    } catch (error) {
      const diagnostic = error instanceof Error ? error.message : '外层不确定性抽样失败。';
      run.diagnostics.push(diagnostic);
      active.failedOuterRemaining = run.innerTrials;
    }
    run.activeOuter = active;
}

function finalizeOuterTrial(run: TwoDimensionalRun): void {
  const active = run.activeOuter;
  if (!active) return;
  const outerIndex = active.record.outerTrialIndex;
  for (const forecast of run.model.forecasts) {
    const outerForecast = active.record.forecasts[forecast.id]!;
    outerForecast.statistics = summarizeOnline(active.statistics[forecast.id], outerForecast.values);
    outerForecast.histogram = buildHistogram(outerForecast.values);
    if (active.statistics[forecast.id].count > 0) {
      const mean = active.statistics[forecast.id].mean;
      run.outerValues[forecast.id].push(mean);
      run.outerIndexes[forecast.id].push(outerIndex);
      addOnlineStatistics(run.outerStatistics[forecast.id], mean);
    }
  }
  run.completedOuterTrials += 1;
  run.perOuter.push(active.record);
  run.activeOuter = undefined;
}

/** Advances no more than `maximumInnerAttempts`, then returns control. */
export function advanceTwoDimensionalRun(run: TwoDimensionalRun, maximumInnerAttempts: number): number {
  if (!Number.isSafeInteger(maximumInnerAttempts) || maximumInnerAttempts < 1) throw new Error('二维仿真批量推进次数必须是大于 0 的安全整数。');
  let advanced = 0;
  while (advanced < maximumInnerAttempts && !run.stopped && run.completedOuterTrials < run.outerTrials) {
    if (!run.activeOuter) beginOuterTrial(run);
    const active = run.activeOuter!;
    if (active.failedOuterRemaining > 0) {
      const count = Math.min(maximumInnerAttempts - advanced, active.failedOuterRemaining);
      active.failedOuterRemaining -= count;
      active.nextInnerIndex += count;
      active.record.calculationErrors += count;
      run.calculationErrors += count;
      run.completedInnerTrials += count;
      advanced += count;
      if (active.failedOuterRemaining === 0) {
        finalizeOuterTrial(run);
        if (run.options.stopOnError) run.stopped = true;
      }
      continue;
    }
    const outerIndex = active.record.outerTrialIndex;
    const innerIndex = active.nextInnerIndex;
    const globalTrialIndex = outerIndex * run.innerTrials + innerIndex;
    active.nextInnerIndex += 1;
    run.completedInnerTrials += 1;
    advanced += 1;
      try {
        const assumptions = { ...active.uncertainty!, ...sampleAssumptions(run.partition.variability, run.random) };
        const values = run.model.evaluate(assumptions);
        if (run.model.forecasts.some((forecast) => !Number.isFinite(values[forecast.id]))) throw new Error('预测计算返回了非有限数值。');
        for (const forecast of run.model.forecasts) {
          const value = values[forecast.id];
          run.forecastValues[forecast.id].push(value);
          run.forecastIndexes[forecast.id].push(globalTrialIndex);
          addOnlineStatistics(run.forecastStatistics[forecast.id], value);
          addOnlineStatistics(active.statistics[forecast.id], value);
          const outerForecast = active.record.forecasts[forecast.id]!;
          outerForecast.values.push(value);
          outerForecast.trialIndexes.push(globalTrialIndex);
        }
        active.record.successfulInnerTrials += 1;
      } catch (error) {
        run.calculationErrors += 1;
        active.record.calculationErrors += 1;
        if (run.diagnostics.length < 20) run.diagnostics.push(error instanceof Error ? error.message : '内层仿真计算失败。');
        if (run.options.stopOnError) {
          run.stopped = true;
        }
      }
    if (active.nextInnerIndex === run.innerTrials || run.stopped) finalizeOuterTrial(run);
    }
  return advanced;
}

export function snapshotTwoDimensionalRun(run: TwoDimensionalRun): TwoDimensionalSimulationResult {
  const forecasts = Object.fromEntries(run.model.forecasts.map((forecast) => [forecast.id, toSeries(
    forecast,
    run.forecastValues[forecast.id],
    run.forecastIndexes[forecast.id],
    run.forecastStatistics[forecast.id],
    run.outerValues[forecast.id],
    run.outerIndexes[forecast.id],
    run.outerStatistics[forecast.id],
  )]));
  return {
    resultVersion: TWO_DIMENSIONAL_RESULT_VERSION,
    runId: `${createSimulationRunId(run.modelHash, run.createdAt, run.options.seed, run.requestedTrials, 'monte-carlo')}-2d-${run.outerTrials}x${run.innerTrials}`,
    modelHash: run.modelHash,
    createdAt: run.createdAt,
    engineVersion: '0.2.0',
    seed: run.options.seed,
    requestedOuterTrials: run.outerTrials,
    requestedInnerTrials: run.innerTrials,
    completedOuterTrials: run.completedOuterTrials,
    completedInnerTrials: run.completedInnerTrials,
    requestedTrials: run.requestedTrials,
    completedTrials: run.completedInnerTrials,
    calculationErrors: run.calculationErrors,
    uncertaintyAssumptionIds: run.partition.uncertainty.map((item) => item.id),
    variabilityAssumptionIds: run.partition.variability.map((item) => item.id),
    diagnostics: [...new Set(run.diagnostics)],
    forecasts,
    perOuter: structuredClone(run.perOuter),
  };
}

/** Synchronous compatibility wrapper implemented by the same bounded state machine. */
export function runTwoDimensionalSimulation(model: RuntimeModel, options: TwoDimensionalSimulationOptions): TwoDimensionalSimulationResult {
  const run = createTwoDimensionalRun(model, options);
  while (!run.stopped && run.completedOuterTrials < run.outerTrials) advanceTwoDimensionalRun(run, run.requestedTrials);
  return snapshotTwoDimensionalRun(run);
}
