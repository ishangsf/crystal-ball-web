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

/**
 * Runs Crystal Ball-style 2D simulation: uncertainty assumptions are sampled
 * once per outer trial, while variability assumptions are resampled for each
 * inner trial. The flattened inner sequence keeps a global trial index so
 * charts and reports can trace values back to the exact outer/inner pair.
 */
export function runTwoDimensionalSimulation(
  model: RuntimeModel,
  options: TwoDimensionalSimulationOptions,
): TwoDimensionalSimulationResult {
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
  const partition = validatePartition(model, options);
  const createdAt = new Date().toISOString();
  const modelHash = hashRuntimeModel(model);
  const random = new Pcg32(options.seed);
  const forecastValues: Record<string, number[]> = Object.fromEntries(model.forecasts.map((item) => [item.id, []]));
  const forecastIndexes: Record<string, number[]> = Object.fromEntries(model.forecasts.map((item) => [item.id, []]));
  const forecastStatistics: Record<string, OnlineStatistics> = Object.fromEntries(model.forecasts.map((item) => [item.id, createOnlineStatistics()]));
  const outerValues: Record<string, number[]> = Object.fromEntries(model.forecasts.map((item) => [item.id, []]));
  const outerIndexes: Record<string, number[]> = Object.fromEntries(model.forecasts.map((item) => [item.id, []]));
  const outerStatistics: Record<string, OnlineStatistics> = Object.fromEntries(model.forecasts.map((item) => [item.id, createOnlineStatistics()]));
  const perOuter: TwoDimensionalOuterTrialRecord[] = [];
  const diagnostics: string[] = [];
  let completedOuterTrials = 0;
  let completedInnerTrials = 0;
  let calculationErrors = 0;
  let stopped = false;

  for (let outerIndex = 0; outerIndex < outerTrials && !stopped; outerIndex += 1) {
    const outerRecord: TwoDimensionalOuterTrialRecord = {
      outerTrialIndex: outerIndex,
      uncertaintyValues: {},
      successfulInnerTrials: 0,
      calculationErrors: 0,
      forecasts: Object.fromEntries(model.forecasts.map((forecast) => [forecast.id, {
        values: [],
        trialIndexes: [],
        statistics: summarizeOnline(createOnlineStatistics(), []),
        histogram: [],
      }])),
    };
    let uncertainty: Record<string, number>;
    try {
      uncertainty = sampleAssumptions(partition.uncertainty, random);
      outerRecord.uncertaintyValues = { ...uncertainty };
    } catch (error) {
      const diagnostic = error instanceof Error ? error.message : '外层不确定性抽样失败。';
      diagnostics.push(diagnostic);
      calculationErrors += innerTrials;
      outerRecord.calculationErrors = innerTrials;
      completedInnerTrials += innerTrials;
      completedOuterTrials += 1;
      perOuter.push(outerRecord);
      if (options.stopOnError) break;
      continue;
    }
    const outerTrialStatistics: Record<string, OnlineStatistics> = Object.fromEntries(
      model.forecasts.map((item) => [item.id, createOnlineStatistics()]),
    );
    for (let innerIndex = 0; innerIndex < innerTrials; innerIndex += 1) {
      const globalTrialIndex = outerIndex * innerTrials + innerIndex;
      completedInnerTrials += 1;
      try {
        const assumptions = { ...uncertainty, ...sampleAssumptions(partition.variability, random) };
        const values = model.evaluate(assumptions);
        if (model.forecasts.some((forecast) => !Number.isFinite(values[forecast.id]))) throw new Error('预测计算返回了非有限数值。');
        for (const forecast of model.forecasts) {
          const value = values[forecast.id];
          forecastValues[forecast.id].push(value);
          forecastIndexes[forecast.id].push(globalTrialIndex);
          addOnlineStatistics(forecastStatistics[forecast.id], value);
          addOnlineStatistics(outerTrialStatistics[forecast.id], value);
          const outerForecast = outerRecord.forecasts[forecast.id]!;
          outerForecast.values.push(value);
          outerForecast.trialIndexes.push(globalTrialIndex);
        }
        outerRecord.successfulInnerTrials += 1;
      } catch (error) {
        calculationErrors += 1;
        outerRecord.calculationErrors += 1;
        if (diagnostics.length < 20) diagnostics.push(error instanceof Error ? error.message : '内层仿真计算失败。');
        if (options.stopOnError) {
          stopped = true;
          break;
        }
      }
    }
    for (const forecast of model.forecasts) {
      const outerForecast = outerRecord.forecasts[forecast.id]!;
      outerForecast.statistics = summarizeOnline(outerTrialStatistics[forecast.id], outerForecast.values);
      outerForecast.histogram = buildHistogram(outerForecast.values);
      if (outerTrialStatistics[forecast.id].count > 0) {
        const mean = outerTrialStatistics[forecast.id].mean;
        outerValues[forecast.id].push(mean);
        outerIndexes[forecast.id].push(outerIndex);
        addOnlineStatistics(outerStatistics[forecast.id], mean);
      }
    }
    completedOuterTrials += 1;
    perOuter.push(outerRecord);
  }

  const forecasts = Object.fromEntries(model.forecasts.map((forecast) => [forecast.id, toSeries(
    forecast,
    forecastValues[forecast.id],
    forecastIndexes[forecast.id],
    forecastStatistics[forecast.id],
    outerValues[forecast.id],
    outerIndexes[forecast.id],
    outerStatistics[forecast.id],
  )]));
  return {
    resultVersion: TWO_DIMENSIONAL_RESULT_VERSION,
    runId: `${createSimulationRunId(modelHash, createdAt, options.seed, requestedTrials, 'monte-carlo')}-2d-${outerTrials}x${innerTrials}`,
    modelHash,
    createdAt,
    engineVersion: '0.2.0',
    seed: options.seed,
    requestedOuterTrials: outerTrials,
    requestedInnerTrials: innerTrials,
    completedOuterTrials,
    completedInnerTrials,
    requestedTrials,
    completedTrials: completedInnerTrials,
    calculationErrors,
    uncertaintyAssumptionIds: partition.uncertainty.map((item) => item.id),
    variabilityAssumptionIds: partition.variability.map((item) => item.id),
    diagnostics: [...new Set(diagnostics)],
    forecasts,
    perOuter,
  };
}
