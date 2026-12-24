import { sampleDistribution } from './distributions';
import { Pcg32 } from './random';
import { prepareCorrelation, SAMPLING_VERSION } from './samplingPlan';
import { sampleCorrelatedAssumptions, sampleLatinHypercube } from './sampling';
import { addOnlineStatistics, buildHistogram, createOnlineStatistics, summarizeOnline } from './statistics';
import type { OnlineStatistics } from './statistics';
import type { CrystalBallContext, PercentileDirection, RuntimeCorrelationDefinition, RuntimeModel, SamplingMethod, SimulationResult, SimulationSeries, SummaryStatistics } from './types';
import { createSimulationRunId, hashRuntimeModel, SIMULATION_RESULT_VERSION } from './lineage';
import { assertSimulationBudget } from './resourceBudget';

export const ENGINE_VERSION = '0.2.0';

export type SimulationRun = {
  model: RuntimeModel;
  runId: string;
  modelHash: string;
  createdAt: string;
  seed: number;
  requestedTrials: number;
  completedTrials: number;
  calculationErrors: number;
  startedAt: number;
  random: Pcg32;
  samplingMethod: SamplingMethod;
  percentileDirection: PercentileDirection;
  useSameRandomNumbers: boolean;
  correlation?: RuntimeCorrelationDefinition & { effectiveMatrix: number[][]; repaired: boolean };
  samplingOrder: RuntimeModel['assumptions'];
  plannedAssumptionValues?: Record<string, number[]>;
  assumptionValues: Record<string, number[]>;
  forecastValues: Record<string, number[]>;
  successfulTrialIndexes: number[];
  assumptionStatistics: Record<string, OnlineStatistics>;
  forecastStatistics: Record<string, OnlineStatistics>;
};

function normalizeSimulationTrialCount(requestedTrials: number): number {
  if (!Number.isFinite(requestedTrials)) throw new Error('试验次数必须是有限数值。');
  const trials = Math.max(1, Math.floor(requestedTrials));
  if (!Number.isSafeInteger(trials)) throw new Error('试验次数必须能归一为安全整数。');
  return trials;
}

export function createSimulationRun(
  model: RuntimeModel,
  requestedTrials: number,
  seed: number,
  samplingMethod: SamplingMethod = 'monte-carlo',
  correlation?: RuntimeCorrelationDefinition,
  percentileDirection: PercentileDirection = 'below',
  useSameRandomNumbers = true,
): SimulationRun {
  if (!model || !Array.isArray(model.forecasts) || model.forecasts.length === 0) {
    throw new Error('模型至少需要一个预测变量，才能启动仿真计算。');
  }
  const trials = normalizeSimulationTrialCount(requestedTrials);
  assertSimulationBudget(trials, model.assumptions.length + model.forecasts.length);
  const createdAt = new Date().toISOString();
  const modelHash = hashRuntimeModel(model);
  const samplingOrder = [...model.assumptions].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const factorization = prepareCorrelation(samplingOrder, correlation);
  const plannedAssumptionValues = correlation && factorization
    ? sampleCorrelatedAssumptions(samplingOrder, trials, seed, samplingMethod, correlation)
    : samplingMethod === 'latin-hypercube'
      ? sampleLatinHypercube(samplingOrder, trials, seed)
      : undefined;
  return {
    model,
    modelHash,
    createdAt,
    runId: createSimulationRunId(modelHash, createdAt, Math.trunc(seed), trials, samplingMethod),
    seed: Math.trunc(seed),
    requestedTrials: trials,
    completedTrials: 0,
    calculationErrors: 0,
    startedAt: performance.now(),
    random: new Pcg32(seed),
    samplingMethod,
    percentileDirection,
    useSameRandomNumbers,
    correlation: correlation && factorization ? {
      ...correlation,
      matrix: correlation.matrix.map((row) => [...row]),
      effectiveMatrix: factorization.matrix,
      repaired: factorization.repaired,
    } : undefined,
    samplingOrder,
    plannedAssumptionValues,
    assumptionValues: Object.fromEntries(model.assumptions.map((item) => [item.id, []])),
    forecastValues: Object.fromEntries(model.forecasts.map((item) => [item.id, []])),
    successfulTrialIndexes: [],
    assumptionStatistics: Object.fromEntries(model.assumptions.map((item) => [item.id, createOnlineStatistics()])),
    forecastStatistics: Object.fromEntries(model.forecasts.map((item) => [item.id, createOnlineStatistics()])),
  };
}

export function advanceSimulation(run: SimulationRun, batchSize: number, stopOnError = false): SimulationRun {
  const iterations = Math.min(Math.max(0, Math.floor(batchSize)), run.requestedTrials - run.completedTrials);
  const context: CrystalBallContext = {
    nextProbability: () => run.random.nextOpen(),
    runPreferences: {
      1: run.requestedTrials, 2: stopOnError, 4: run.useSameRandomNumbers,
      7: run.samplingMethod === 'latin-hypercube', 31: run.seed,
      10: !run.correlation, 47: run.percentileDirection === 'above', 49: true,
    },
    // Only completed, successful trials are visible during recalculation.
    forecastStatistic: (sheet, address, index) => {
      const forecast = run.model.forecasts.find(item => item.address === address && item.sheet === sheet);
      if (!forecast) return undefined;
      const state = run.forecastStatistics[forecast.id];
      if (index === 1) return state.count;
      if (!state.count) return undefined;
      if (index === 2) return state.mean;
      if (index === 14) {
        const base = run.model.sourceIdentity?.sheetCells[sheet]?.[address]?.value;
        return typeof base === 'number' ? base : undefined;
      }
      const stats = summarizeOnline(state, index === 3 || index === 4 ? run.forecastValues[forecast.id] : []);
      return [stats.median, stats.mode, stats.standardDeviation, stats.variance, stats.skewness,
        stats.kurtosis, stats.coefficientOfVariation, stats.minimum, stats.maximum, stats.range,
        stats.meanStandardError][index - 3];
    },
  };
  for (let index = 0; index < iterations; index += 1) {
    try {
      const sampled: Record<string, number> = Object.fromEntries(run.samplingOrder.map((item) => {
        const planned = run.plannedAssumptionValues?.[item.id]?.[run.completedTrials];
        return [item.id, run.plannedAssumptionValues ? planned ?? Number.NaN : sampleDistribution(item.distribution, run.random)];
      }));
      if (run.model.assumptions.some((item) => !Number.isFinite(sampled[item.id]))) {
        throw new Error('假设抽样返回了非有限数值。');
      }
      const forecastValues = run.model.evaluate(sampled, context);
      if (run.model.forecasts.some((item) => !Number.isFinite(forecastValues[item.id]))) {
        throw new Error('预测计算返回了非有限数值。');
      }
      for (const item of run.model.assumptions) {
        run.assumptionValues[item.id].push(sampled[item.id]);
        addOnlineStatistics(run.assumptionStatistics[item.id], sampled[item.id]);
      }
      for (const item of run.model.forecasts) {
        run.forecastValues[item.id].push(forecastValues[item.id]);
        addOnlineStatistics(run.forecastStatistics[item.id], forecastValues[item.id]);
      }
      run.successfulTrialIndexes.push(run.completedTrials);
    } catch {
      run.calculationErrors += 1;
      run.completedTrials += 1;
      if (stopOnError) break;
      continue;
    }
    run.completedTrials += 1;
  }
  return run;
}

function toSeries(
  definition: { id: string; name: string; address: string; unit?: string },
  values: number[],
  trialIndexes: number[],
  onlineStatistics: OnlineStatistics,
  percentileDirection: PercentileDirection,
): SimulationSeries {
  return {
    ...definition,
    values: [...values],
    trialIndexes: [...trialIndexes],
    statistics: values.length ? summarizeOnline(onlineStatistics, values, percentileDirection) : emptyStatistics(),
    histogram: buildHistogram(values),
  };
}

/**
 * Empty failed runs remain inspectable through count/error fields while
 * avoiding NaN values that cannot cross the JSON persistence boundary.
 */
function emptyStatistics(): SummaryStatistics {
  return { count: 0, mean: 0, median: 0, minimum: 0, maximum: 0, percentiles: {} };
}

export function snapshotSimulation(run: SimulationRun): SimulationResult {
  return {
    resultVersion: SIMULATION_RESULT_VERSION,
    samplingVersion: SAMPLING_VERSION,
    assumptionOrder: run.samplingOrder.map(a => a.id),
    percentileDirection: run.percentileDirection,
    runId: run.runId,
    modelHash: run.modelHash,
    createdAt: run.createdAt,
    engineVersion: ENGINE_VERSION,
    samplingMethod: run.samplingMethod,
    runConfiguration: {
      requestedTrials: run.requestedTrials,
      seed: run.seed,
      samplingMethod: run.samplingMethod,
      useSameRandomNumbers: run.useSameRandomNumbers,
      percentileDirection: run.percentileDirection,
    },
    correlation: run.correlation ? {
      ids: [...run.correlation.ids],
      metric: run.correlation.metric ?? 'latent',
      requestedMatrix: run.correlation.matrix.map(row => [...row]),
      matrix: run.correlation.effectiveMatrix.map((row) => [...row]),
      repaired: run.correlation.repaired,
    } : undefined,
    modelId: run.model.id,
    modelName: run.model.name,
    seed: run.seed,
    requestedTrials: run.requestedTrials,
    completedTrials: run.completedTrials,
    calculationErrors: run.calculationErrors,
    durationMs: Math.max(0, performance.now() - run.startedAt),
    assumptions: Object.fromEntries(
      run.model.assumptions.map((item) => [item.id, toSeries(item, run.assumptionValues[item.id], run.successfulTrialIndexes, run.assumptionStatistics[item.id], run.percentileDirection)]),
    ),
    forecasts: Object.fromEntries(
      run.model.forecasts.map((item) => [item.id, toSeries(item, run.forecastValues[item.id], run.successfulTrialIndexes, run.forecastStatistics[item.id], run.percentileDirection)]),
    ),
  };
}

export function runSimulation(
  model: RuntimeModel,
  requestedTrials: number,
  seed: number,
  samplingMethod: SamplingMethod = 'monte-carlo',
  correlation?: RuntimeCorrelationDefinition,
  percentileDirection: PercentileDirection = 'below',
  useSameRandomNumbers = true,
): SimulationResult {
  const run = createSimulationRun(model, requestedTrials, seed, samplingMethod, correlation, percentileDirection, useSameRandomNumbers);
  advanceSimulation(run, run.requestedTrials);
  return snapshotSimulation(run);
}
