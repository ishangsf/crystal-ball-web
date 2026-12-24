import { sampleDistribution } from './distributions';
import { Pcg32 } from './random';
import { prepareCorrelation, SAMPLING_VERSION } from './samplingPlan';
import { sampleCorrelatedAssumptions, sampleLatinHypercube } from './sampling';
import { addOnlineStatistics, buildHistogram, createOnlineStatistics, summarizeOnline } from './statistics';
import type { OnlineStatistics } from './statistics';
import type { CrystalBallContext, PercentileDirection, RuntimeCorrelationDefinition, RuntimeModel, SamplingMethod, SimulationResult, SimulationSeries, SummaryStatistics } from './types';
import { extractForecastStatisticBindings, type ForecastStatisticBinding } from '../import/oracleCbReader';
import { expandDefinedNamesInFormula, extractFormulaDependencies, normalizeCellAddress, recalculateWorkbookCells } from '../model/formulaEngine';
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
  forecastWritebackApplied: boolean;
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
    model: model.sourceIdentity ? { ...model, sourceIdentity: structuredClone(model.sourceIdentity) } : model,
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
    forecastWritebackApplied: false,
  };
}

function normalizeQualifiedDependency(rawReference: string, currentSheet: string): string | null {
  const bang = rawReference.lastIndexOf('!');
  if (bang >= 0) {
    const rawSheet = rawReference.slice(0, bang).trim();
    const sheet = rawSheet.startsWith("'") && rawSheet.endsWith("'")
      ? rawSheet.slice(1, -1).replace(/''/g, "'")
      : rawSheet;
    const address = normalizeCellAddress(rawReference.slice(bang + 1));
    return address ? `${sheet}\u0000${address}` : null;
  }
  const address = normalizeCellAddress(rawReference);
  return address ? `${currentSheet}\u0000${address}` : null;
}

function forecastStatisticForRun(run: SimulationRun, sheet: string | undefined, address: string, index: number): number | undefined {
  const resolvedSheet = sheet ?? run.model.sourceIdentity?.activeSheet;
  const normalizedAddress = normalizeCellAddress(address) ?? address.toUpperCase();
  if (!resolvedSheet) return undefined;
  const forecast = run.model.forecasts.find((item) => (
    (normalizeCellAddress(item.address) ?? item.address.toUpperCase()) === normalizedAddress
      && (item.sheet ?? run.model.sourceIdentity?.activeSheet) === resolvedSheet
  ));
  if (!forecast) return undefined;
  const state = run.forecastStatistics[forecast.id];
  if (!state) return undefined;
  if (index === 1) return state.count;
  if (!state.count) return undefined;
  if (index === 2) return state.mean;
  if (index === 14) {
    const base = run.model.sourceIdentity?.sheetCells[resolvedSheet]?.[normalizedAddress]?.value;
    return typeof base === 'number' ? base : undefined;
  }
  const stats = summarizeOnline(state, index === 3 || index === 4 ? run.forecastValues[forecast.id] : [], run.percentileDirection);
  return [
    stats.median,
    stats.mode,
    stats.standardDeviation,
    stats.variance,
    stats.skewness,
    stats.kurtosis,
    stats.coefficientOfVariation,
    stats.minimum,
    stats.maximum,
    stats.range,
    stats.meanStandardError,
  ][index - 3];
}

function buildCrystalBallContext(run: SimulationRun, stopOnError = false): CrystalBallContext {
  return {
    nextProbability: () => run.random.nextOpen(),
    runPreferences: {
      1: run.requestedTrials,
      2: stopOnError,
      4: run.useSameRandomNumbers,
      7: run.samplingMethod === 'latin-hypercube',
      31: run.seed,
      10: !run.correlation,
      47: run.percentileDirection === 'above',
      49: true,
    },
    // Only completed, successful trials are visible during recalculation.
    forecastStatistic: (sheet, address, index) => forecastStatisticForRun(run, sheet, address, index),
  };
}

export function applyForecastStatisticWritebacks(run: SimulationRun, stopOnError = false): void {
  if (run.forecastWritebackApplied || !run.model.sourceIdentity) return;
  const source = run.model.sourceIdentity as typeof run.model.sourceIdentity & {
    forecastStatisticBindings?: ForecastStatisticBinding[];
  };
  const bindings = source.forecastStatisticBindings?.length
    ? source.forecastStatisticBindings
    : extractForecastStatisticBindings(source.sheetCells, source.definedNames ?? []);
  if (!bindings.length) {
    run.forecastWritebackApplied = true;
    return;
  }

  const autoExtractSeedKeys = new Set<string>();
  const seedKeys = new Set<string>();
  const sourceKeys = new Set<string>();
  for (const binding of bindings) {
    const targetKey = `${binding.targetSheet}\u0000${normalizeCellAddress(binding.targetAddress) ?? binding.targetAddress.toUpperCase()}`;
    const sourceKey = `${binding.forecastSheet}\u0000${normalizeCellAddress(binding.forecastAddress) ?? binding.forecastAddress.toUpperCase()}`;
    sourceKeys.add(sourceKey);
    const cell = source.sheetCells[binding.targetSheet]?.[binding.targetAddress];
    if (!cell) continue;
    if (binding.source === 'formula' || /GetForeStatFN/i.test(cell.formula ?? '')) {
      seedKeys.add(targetKey);
      continue;
    }
    const value = forecastStatisticForRun(run, binding.forecastSheet, binding.forecastAddress, binding.statisticIndex);
    if (value !== undefined && Number.isFinite(value)) {
      source.sheetCells[binding.targetSheet][binding.targetAddress] = { ...cell, value };
      seedKeys.add(targetKey);
      autoExtractSeedKeys.add(targetKey);
    }
  }

  if (!seedKeys.size) {
    run.forecastWritebackApplied = true;
    return;
  }

  // Filter out Crystal Ball internal CB_* / CBCR_* hidden names that Excel formulas never reference.
  const formulaDefinedNames = (source.definedNames ?? []).filter(
    (item) => !/^(?:CB_|CBCR_|CBx_|CBWorkbook)/i.test(item.name),
  );

  // Build exact transitive downstream dependency graph via extractFormulaDependencies.
  const dependents = new Map<string, Set<string>>();
  for (const [sheet, sheetCells] of Object.entries(source.sheetCells)) {
    for (const [address, cell] of Object.entries(sheetCells)) {
      if (!cell.formula?.trim().startsWith('=')) continue;
      const cellAddress = normalizeCellAddress(address) ?? address.toUpperCase();
      const cellKey = `${sheet}\u0000${cellAddress}`;
      try {
        const expanded = formulaDefinedNames.length
          ? expandDefinedNamesInFormula(cell.formula, sheet, formulaDefinedNames)
          : cell.formula;
        for (const rawDependency of extractFormulaDependencies(expanded)) {
          const dependencyKey = normalizeQualifiedDependency(rawDependency, sheet);
          if (!dependencyKey) continue;
          let list = dependents.get(dependencyKey);
          if (!list) {
            list = new Set<string>();
            dependents.set(dependencyKey, list);
          }
          list.add(cellKey);
        }
      } catch {
        // Ignore unparseable unrelated formulas outside the affected subgraph.
      }
    }
  }

  const affectedKeys = new Set<string>(seedKeys);
  const queue = [...seedKeys];
  while (queue.length) {
    const current = queue.shift()!;
    for (const dependent of dependents.get(current) ?? []) {
      if (affectedKeys.has(dependent)) continue;
      affectedKeys.add(dependent);
      queue.push(dependent);
    }
  }

  // Only re-evaluate the affected formula subgraph; untouched cells retain their cached/current values.
  const subgraphSheetCells: typeof source.sheetCells = {};
  for (const [sheet, sheetCells] of Object.entries(source.sheetCells)) {
    const nextSheet: Record<string, typeof sheetCells[string]> = {};
    for (const [address, cell] of Object.entries(sheetCells)) {
      const normalized = normalizeCellAddress(address) ?? address.toUpperCase();
      const key = `${sheet}\u0000${normalized}`;
      nextSheet[address] = affectedKeys.has(key) ? { ...cell } : { ...cell, formula: undefined };
    }
    subgraphSheetCells[sheet] = nextSheet;
  }

  const recalculated = recalculateWorkbookCells(subgraphSheetCells, {
    definedNames: formulaDefinedNames,
    preserveValuesOnEvaluationError: true,
    crystalBall: buildCrystalBallContext(run, stopOnError),
    iterativeCalculation: source.calculation?.iterative ? {
      maximumIterations: source.calculation.maximumIterations,
      maximumChange: source.calculation.maximumChange,
      initialValues: 'cached',
    } : undefined,
  });

  const failedKeys = new Set(recalculated.diagnostics.map((item) => `${item.sheet}\u0000${normalizeCellAddress(item.address) ?? item.address.toUpperCase()}`));
  for (const key of affectedKeys) {
    if (failedKeys.has(key)) continue;
    const [sheet, address] = key.split('\u0000');
    const updated = recalculated.sheetCells[sheet]?.[address];
    if (!updated) continue;
    if (typeof updated.value === 'number' && !Number.isFinite(updated.value)) continue;
    source.sheetCells[sheet] ??= {};
    const original = source.sheetCells[sheet][address];
    source.sheetCells[sheet][address] = original ? { ...original, value: updated.value } : updated;
  }

  const autoExtractAffectedKeys = new Set<string>(autoExtractSeedKeys);
  const autoQueue = [...autoExtractSeedKeys];
  while (autoQueue.length) {
    const current = autoQueue.shift()!;
    for (const dependent of dependents.get(current) ?? []) {
      if (autoExtractAffectedKeys.has(dependent)) continue;
      autoExtractAffectedKeys.add(dependent);
      autoQueue.push(dependent);
    }
  }

  for (const forecast of run.model.forecasts) {
    const sheet = forecast.sheet ?? source.activeSheet;
    const address = normalizeCellAddress(forecast.address) ?? forecast.address.toUpperCase();
    const key = `${sheet}\u0000${address}`;
    const cell = source.sheetCells[sheet]?.[address];
    if (!cell || typeof cell.value !== 'number' || !Number.isFinite(cell.value)) continue;
    if (/GetForeStatFN/i.test(cell.formula ?? '')) continue;
    if (!autoExtractAffectedKeys.has(key) || sourceKeys.has(key)) continue;
    const values = run.forecastValues[forecast.id];
    if (!values?.length) continue;
    run.forecastValues[forecast.id] = values.map(() => cell.value as number);
    const statistics = createOnlineStatistics();
    run.forecastValues[forecast.id].forEach((value) => addOnlineStatistics(statistics, value));
    run.forecastStatistics[forecast.id] = statistics;
  }

  run.forecastWritebackApplied = true;
}

export function advanceSimulation(run: SimulationRun, batchSize: number, stopOnError = false): SimulationRun {
  const iterations = Math.min(Math.max(0, Math.floor(batchSize)), run.requestedTrials - run.completedTrials);
  const context = buildCrystalBallContext(run, stopOnError);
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
  if (run.completedTrials >= run.requestedTrials) applyForecastStatisticWritebacks(run, stopOnError);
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
