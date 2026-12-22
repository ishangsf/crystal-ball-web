export type OptimizationVariable = {
  id: string;
  name: string;
  /** Explicit discrete values. Either this or range must be supplied. */
  values?: number[];
  /** A stepped range is discrete for grid; adaptive also permits no step (continuous). */
  range?: { lower: number; upper: number; step?: number };
  /** Optional deterministic adaptive starting point. */
  initialValue?: number;
};

export type AdaptiveOptimizationVariable = Omit<OptimizationVariable, 'range'> & {
  range?: { lower: number; upper: number; step?: number };
};

export type OptimizationObjective = {
  forecastId: string;
  direction: 'maximize' | 'minimize' | 'target';
  targetValue?: number;
};

export type OptimizationConstraintOperator = 'less-than-or-equal' | 'greater-than-or-equal' | 'equal' | 'between';

export type OptimizationConstraint = {
  forecastId: string;
  operator: OptimizationConstraintOperator;
  value: number;
  upperValue?: number;
};

export type OptimizationDefinition = {
  id: string;
  name: string;
  variables: OptimizationVariable[];
  objective: OptimizationObjective;
  /** Optional additional objectives; objective remains the primary objective for compatibility. */
  objectives?: OptimizationObjective[];
  constraints: OptimizationConstraint[];
};

export type AdaptiveOptimizationDefinition = Omit<OptimizationDefinition, 'variables'> & {
  variables: AdaptiveOptimizationVariable[];
};

export type OptimizationEvaluation = {
  values: Record<string, number>;
  forecasts: Record<string, number>;
  objectiveValue: number;
  objectiveValues: number[];
  feasible: boolean;
  violations: string[];
  /** Adaptive audit metadata; absent on legacy grid records for compatibility. */
  evaluationIndex?: number;
  phase?: 'anchor' | 'exploration' | 'refinement' | 'exhaustive-fill';
  startId?: number;
  parentEvaluationIndex?: number;
  constraintDetails?: OptimizationConstraintEvaluation[];
  totalViolation?: number;
};

export type OptimizationConstraintEvaluation = {
  forecastId: string;
  operator: OptimizationConstraintOperator;
  actualValue: number | null;
  value: number;
  upperValue?: number;
  satisfied: boolean;
  violation: number;
};

export type OptimizationAdaptivePolicy = {
  explorationQuota: number;
  startCount: number;
  initialRefinementScale: number;
  shrinkFactor: number;
  minimumScale: number;
  improvementTolerance: number;
};

export type OptimizationTerminationReason =
  | 'exhausted-search-space'
  | 'evaluation-budget-reached'
  | 'converged'
  | 'cancelled'
  | 'evaluator-error'
  | 'invalid-configuration';

export type OptimizationResult = {
  resultVersion: typeof OPTIMIZATION_RESULT_VERSION;
  optimizationRunId: string;
  sourceModelId: string;
  sourceModelName: string;
  modelHash: string;
  createdAt: string;
  engineVersion: string;
  randomness: 'none';
  configuration: {
    maximumEvaluations: number;
    algorithm: 'deterministic-grid' | 'deterministic-adaptive';
    algorithmVersion: string;
    evaluationOrder: 'cartesian-model-order' | 'deterministic-anchor-low-discrepancy-refinement';
    adaptivePolicy?: OptimizationAdaptivePolicy;
    variableOrder: string[];
    objectiveCount: number;
  };
  /** Grid definitions are stepped; adaptive definitions may contain continuous ranges. */
  definition: OptimizationDefinition | AdaptiveOptimizationDefinition;
  /** Null when cancelled: partial evaluations are audit evidence, not an optimum. */
  best: OptimizationEvaluation | null;
  /** Retained after cancellation so evaluated progress remains auditable. */
  evaluations: OptimizationEvaluation[];
  totalCombinations: number;
  evaluatedCombinations: number;
  feasibleCombinations: number;
  searchSpaceSize: number | null;
  exhaustive: boolean;
  terminationReason: OptimizationTerminationReason;
  /** Empty when cancelled: a partial frontier must not be consumed as final. */
  paretoFrontier: OptimizationEvaluation[];
  stopped: boolean;
  diagnostics: string[];
};

export type OptimizationEvaluator = (values: Record<string, number>) => Record<string, number>;

export type OptimizationOptions = {
  maximumEvaluations?: number;
  algorithm?: 'deterministic-grid' | 'deterministic-adaptive';
  /** Async runner yield cadence; ignored by the synchronous API. */
  yieldEvery?: number;
  onAsyncProgress?: (progress: OptimizationAsyncProgress) => void | Promise<void>;
  shouldCancel?: () => boolean;
  onProgress?: (completed: number, total: number) => void;
  lineage?: {
    sourceModelId: string;
    sourceModelName: string;
    modelHash: string;
    engineVersion: string;
  };
};

export type OptimizationAsyncProgress = {
  evaluatedCount: number;
  feasibleCount: number;
  phase: OptimizationEvaluation['phase'] | 'unknown';
  maximumEvaluations: number;
  totalCombinations: number;
  percent: number;
};

export type OptimizationAsyncEvaluator = (values: Record<string, number>) => Record<string, number> | Promise<Record<string, number>>;

/**
 * Yields a real macro-task between evaluation chunks.
 *
 * MessageChannel is attractive for browser scheduling, but in Node/jsdom its
 * message queue may resume before an already queued timer callback. That makes
 * the handoff invisible to consumers that use a timer to observe UI
 * responsiveness. A zero-delay timer is deliberately used here so the yield
 * is observable in both browser and server-side runtimes.
 */
function yieldOptimizationMacroTask(): Promise<void> {
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
}

export const OPTIMIZATION_RESULT_VERSION = 'optimization-2.0.0' as const;
export const OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION = 'adaptive-1.0.0' as const;
export const OPTIMIZATION_GRID_ALGORITHM_VERSION = 'grid-1.0.0' as const;

let optimizationRunSequence = 0;

export function analyzeOptimization(
  definition: OptimizationDefinition,
  evaluate: OptimizationEvaluator,
  options?: OptimizationOptions,
): OptimizationResult;
export function analyzeOptimization(
  definition: AdaptiveOptimizationDefinition,
  evaluate: OptimizationEvaluator,
  options?: OptimizationOptions,
): OptimizationResult;
export function analyzeOptimization(
  definition: OptimizationDefinition | AdaptiveOptimizationDefinition,
  evaluate: OptimizationEvaluator,
  options: OptimizationOptions = {},
): OptimizationResult {
  const algorithm = options.algorithm ?? 'deterministic-grid';
  if (algorithm !== 'deterministic-grid' && algorithm !== 'deterministic-adaptive') throw new Error('优化算法无效。');
  validateOptimizationDefinition(definition, algorithm);
  if (algorithm === 'deterministic-adaptive') return analyzeOptimizationAdaptive(definition, evaluate, options);
  const maximumEvaluations = options.maximumEvaluations ?? 100_000;
  if (!Number.isSafeInteger(maximumEvaluations) || maximumEvaluations < 1) throw new Error('优化最大评估次数必须是大于 0 的安全整数。');
  const gridDefinition = definition as OptimizationDefinition;
  const variableValues = gridDefinition.variables.map((variable) => resolveVariableValues(variable));
  const objectives = effectiveObjectives(gridDefinition);
  const lineage = normalizeOptimizationLineage(gridDefinition, options.lineage);
  const totalCombinations = countCombinations(variableValues);
  if (totalCombinations > maximumEvaluations) {
    throw new Error(`优化组合数为 ${totalCombinations.toLocaleString('zh-CN')}，超过最大评估次数 ${maximumEvaluations.toLocaleString('zh-CN')}。`);
  }

  const evaluations: OptimizationEvaluation[] = [];
  let best: OptimizationEvaluation | null = null;
  let feasibleCombinations = 0;
  let stopped = false;
  const variableIds = gridDefinition.variables.map((variable) => variable.id);
  for (const values of cartesianProduct(gridDefinition.variables, variableValues)) {
    if (options.shouldCancel?.()) {
      stopped = true;
      break;
    }
    let forecasts: Record<string, number>;
    const candidateValues = { ...values };
    try {
      forecasts = evaluate({ ...candidateValues });
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知计算错误。';
      throw Object.assign(new Error(`优化第 ${evaluations.length + 1} 组计算失败：${message}`), { cause: error });
    }
    if (!forecasts || typeof forecasts !== 'object' || Array.isArray(forecasts)) {
      throw new Error(`优化第 ${evaluations.length + 1} 组计算结果必须是预测对象。`);
    }
    const objectiveValues = objectives.map((objective) => forecasts[objective.forecastId]);
    const invalidObjectiveIndex = objectiveValues.findIndex((value) => !Number.isFinite(value));
    if (invalidObjectiveIndex >= 0) throw new Error(`优化第 ${evaluations.length + 1} 组未返回第 ${invalidObjectiveIndex + 1} 个目标预测的有限数值。`);
    if (Object.values(forecasts).some((value) => !Number.isFinite(value))) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果包含非有限预测值。`);
    const objectiveValue = objectiveValues[0]!;
    const violations = gridDefinition.constraints.flatMap((constraint) => constraintViolation(constraint, forecasts[constraint.forecastId]));
    const current: OptimizationEvaluation = {
      values: candidateValues,
      forecasts: { ...forecasts },
      objectiveValue,
      objectiveValues,
      feasible: violations.length === 0,
      violations,
      evaluationIndex: evaluations.length,
      phase: 'exhaustive-fill',
      constraintDetails: gridDefinition.constraints.map((constraint) => constraintEvaluation(constraint, forecasts[constraint.forecastId])),
      totalViolation: gridDefinition.constraints.reduce((sum, constraint) => Math.min(Number.MAX_VALUE, sum + constraintEvaluation(constraint, forecasts[constraint.forecastId]).violation), 0),
    };
    evaluations.push(current);
    if (current.feasible) {
      feasibleCombinations += 1;
      if (!best || isBetter(current, best, gridDefinition.objective, variableIds)) best = current;
    }
    options.onProgress?.(evaluations.length, totalCombinations);
  }
  const createdAt = new Date().toISOString();
  optimizationRunSequence += 1;
  const sequence = optimizationRunSequence.toString(36).padStart(4, '0');
  const runEntropy = fnv1a64(`${lineage.modelHash}\u0000${createdAt}\u0000${maximumEvaluations}\u0000${sequence}`);
  return {
    resultVersion: OPTIMIZATION_RESULT_VERSION,
    optimizationRunId: `optimization-${runEntropy}-${sequence}`,
    sourceModelId: lineage.sourceModelId,
    sourceModelName: lineage.sourceModelName,
    modelHash: lineage.modelHash,
    createdAt,
    engineVersion: lineage.engineVersion,
    randomness: 'none',
    configuration: {
      maximumEvaluations,
      algorithm: 'deterministic-grid',
      algorithmVersion: OPTIMIZATION_GRID_ALGORITHM_VERSION,
      evaluationOrder: 'cartesian-model-order',
      variableOrder: [...variableIds],
      objectiveCount: objectives.length,
    },
    definition: structuredClone(gridDefinition),
    best: stopped || !best ? null : structuredClone(best),
    evaluations,
    totalCombinations,
    evaluatedCombinations: evaluations.length,
    feasibleCombinations,
    searchSpaceSize: totalCombinations,
    exhaustive: !stopped,
    terminationReason: stopped ? 'cancelled' : 'exhausted-search-space',
    paretoFrontier: stopped ? [] : buildParetoFrontier(evaluations, objectives, variableIds),
    stopped,
    diagnostics: ['当前结果为产品自主确定性网格搜索证据；未采集 Oracle OptQuest 搜索策略、停止条件或 Pareto 图形黄金，不声明 Oracle 一致。'],
  };
}

/**
 * Runs the deterministic optimizer without monopolizing the event loop.
 * The synchronous and asynchronous kernels share candidate construction and
 * ordering rules; evaluation is awaited only at candidate boundaries.
 */
export async function analyzeOptimizationAsync(
  definition: OptimizationDefinition | AdaptiveOptimizationDefinition,
  evaluate: OptimizationAsyncEvaluator,
  options: OptimizationOptions = {},
): Promise<OptimizationResult> {
  const yieldEvery = options.yieldEvery ?? 8;
  if (!Number.isSafeInteger(yieldEvery) || yieldEvery < 1) throw new Error('异步优化 yieldEvery 必须是大于 0 的安全整数。');
  validateOptimizationDefinition(definition, options.algorithm ?? 'deterministic-grid');
  if ((options.algorithm ?? 'deterministic-grid') === 'deterministic-adaptive') {
    return analyzeOptimizationAdaptiveAsync(definition, evaluate, options, yieldEvery);
  }
  return analyzeOptimizationGridAsync(definition as OptimizationDefinition, evaluate, options, yieldEvery);
}

async function analyzeOptimizationGridAsync(
  definition: OptimizationDefinition,
  evaluate: OptimizationAsyncEvaluator,
  options: OptimizationOptions,
  yieldEvery: number,
): Promise<OptimizationResult> {
  const maximumEvaluations = options.maximumEvaluations ?? 100_000;
  if (!Number.isSafeInteger(maximumEvaluations) || maximumEvaluations < 1) throw new Error('优化最大评估次数必须是大于 0 的安全整数。');
  const variableValues = definition.variables.map((variable) => resolveVariableValues(variable));
  const objectives = effectiveObjectives(definition);
  const lineage = normalizeOptimizationLineage(definition, options.lineage);
  const totalCombinations = countCombinations(variableValues);
  if (totalCombinations > maximumEvaluations) throw new Error(`优化组合数为 ${totalCombinations.toLocaleString('zh-CN')}，超过最大评估次数 ${maximumEvaluations.toLocaleString('zh-CN')}。`);
  const evaluations: OptimizationEvaluation[] = [];
  const variableIds = definition.variables.map((variable) => variable.id);
  let feasibleCombinations = 0;
  let stopped = false;
  let lastAsyncProgressCount = 0;
  for (const values of cartesianProduct(definition.variables, variableValues)) {
    if (options.shouldCancel?.()) { stopped = true; break; }
    const candidateValues = { ...values };
    let forecasts: Record<string, number>;
    try { forecasts = await evaluate({ ...candidateValues }); }
    catch (error) { const message = error instanceof Error ? error.message : '未知计算错误。'; throw Object.assign(new Error(`优化第 ${evaluations.length + 1} 组计算失败：${message}`), { cause: error }); }
    if (!forecasts || typeof forecasts !== 'object' || Array.isArray(forecasts)) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果必须是预测对象。`);
    const objectiveValues = objectives.map((objective) => forecasts[objective.forecastId]);
    const invalidObjectiveIndex = objectiveValues.findIndex((value) => !Number.isFinite(value));
    if (invalidObjectiveIndex >= 0) throw new Error(`优化第 ${evaluations.length + 1} 组未返回第 ${invalidObjectiveIndex + 1} 个目标预测的有限数值。`);
    if (Object.values(forecasts).some((value) => !Number.isFinite(value))) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果包含非有限预测值。`);
    const details = definition.constraints.map((constraint) => constraintEvaluation(constraint, forecasts[constraint.forecastId]));
    const violations = definition.constraints.flatMap((constraint, index) => details[index]!.satisfied ? [] : [constraintViolation(constraint, details[index]!.actualValue ?? undefined)[0]!]);
    const current: OptimizationEvaluation = { values: candidateValues, forecasts: { ...forecasts }, objectiveValue: objectiveValues[0]!, objectiveValues, feasible: violations.length === 0, violations, evaluationIndex: evaluations.length, phase: 'exhaustive-fill', constraintDetails: details, totalViolation: details.reduce((sum, detail) => Math.min(Number.MAX_VALUE, sum + detail.violation), 0) };
    evaluations.push(current);
    if (current.feasible) feasibleCombinations += 1;
    options.onProgress?.(evaluations.length, totalCombinations);
    if (evaluations.length - lastAsyncProgressCount >= yieldEvery) {
      lastAsyncProgressCount = evaluations.length;
      await options.onAsyncProgress?.({ evaluatedCount: evaluations.length, feasibleCount: feasibleCombinations, phase: 'exhaustive-fill', maximumEvaluations, totalCombinations, percent: Math.min(100, evaluations.length / totalCombinations * 100) });
    }
    if (evaluations.length % yieldEvery === 0) await yieldOptimizationMacroTask();
  }
  if (!stopped && options.shouldCancel?.()) stopped = true;
  const best = stopped ? null : evaluations.filter((evaluation) => evaluation.feasible).reduce<OptimizationEvaluation | null>((current, candidate) => !current || isBetter(candidate, current, definition.objective, variableIds) ? candidate : current, null);
  if (lastAsyncProgressCount !== evaluations.length) await options.onAsyncProgress?.({ evaluatedCount: evaluations.length, feasibleCount: feasibleCombinations, phase: evaluations.length ? evaluations[evaluations.length - 1]!.phase ?? 'unknown' : 'unknown', maximumEvaluations, totalCombinations, percent: totalCombinations > 0 ? Math.min(100, evaluations.length / totalCombinations * 100) : 0 });
  const createdAt = new Date().toISOString(); optimizationRunSequence += 1; const sequence = optimizationRunSequence.toString(36).padStart(4, '0'); const runEntropy = fnv1a64(`${lineage.modelHash}\u0000${createdAt}\u0000${maximumEvaluations}\u0000${sequence}`);
  return { resultVersion: OPTIMIZATION_RESULT_VERSION, optimizationRunId: `optimization-${runEntropy}-${sequence}`, sourceModelId: lineage.sourceModelId, sourceModelName: lineage.sourceModelName, modelHash: lineage.modelHash, createdAt, engineVersion: lineage.engineVersion, randomness: 'none', configuration: { maximumEvaluations, algorithm: 'deterministic-grid', algorithmVersion: OPTIMIZATION_GRID_ALGORITHM_VERSION, evaluationOrder: 'cartesian-model-order', variableOrder: [...variableIds], objectiveCount: objectives.length }, definition: structuredClone(definition), best: stopped || !best ? null : structuredClone(best), evaluations, totalCombinations, evaluatedCombinations: evaluations.length, feasibleCombinations, searchSpaceSize: totalCombinations, exhaustive: !stopped, terminationReason: stopped ? 'cancelled' : 'exhausted-search-space', paretoFrontier: stopped ? [] : buildParetoFrontier(evaluations, objectives, variableIds), stopped, diagnostics: ['当前结果为产品自主确定性网格搜索证据；未采集 Oracle OptQuest 搜索策略、停止条件或 Pareto 图形黄金，不声明 Oracle 一致。'] };
}

async function analyzeOptimizationAdaptiveAsync(
  definition: OptimizationDefinition | AdaptiveOptimizationDefinition,
  evaluate: OptimizationAsyncEvaluator,
  options: OptimizationOptions,
  yieldEvery: number,
): Promise<OptimizationResult> {
  const maximumEvaluations = options.maximumEvaluations ?? 100_000;
  if (!Number.isSafeInteger(maximumEvaluations) || maximumEvaluations < 1) throw new Error('优化最大评估次数必须是大于 0 的安全整数。');
  const domains = definition.variables.map(resolveAdaptiveVariableDomain);
  const objectives = effectiveObjectives(definition as OptimizationDefinition);
  const lineage = normalizeOptimizationLineage(definition as OptimizationDefinition, options.lineage);
  const variableIds = definition.variables.map((variable) => variable.id);
  const hasContinuous = domains.some((domain) => domain.kind === 'continuous');
  const searchSpaceSize = hasContinuous ? null : countCombinations(domains.map((domain) => domain.values!));
  const totalCombinations = searchSpaceSize ?? maximumEvaluations;
  const policy = createAdaptivePolicy(maximumEvaluations, definition.variables.length);
  const evaluations: OptimizationEvaluation[] = [];
  const pending: AdaptiveCandidate[] = [];
  const pendingKeys = new Set<string>();
  const evaluatedKeys = new Set<string>();
  let cancellationRequested = false;
  let feasibleCombinations = 0;
  let lastAsyncProgressCount = 0;
  let lastYield = 0;
  const emit = async (force = false): Promise<void> => {
    if (!force && evaluations.length - lastAsyncProgressCount < yieldEvery) return;
    const phase = evaluations.length ? evaluations[evaluations.length - 1]?.phase ?? 'unknown' : 'unknown';
    lastAsyncProgressCount = evaluations.length;
    await options.onAsyncProgress?.({ evaluatedCount: evaluations.length, feasibleCount: feasibleCombinations, phase, maximumEvaluations, totalCombinations, percent: totalCombinations > 0 ? Math.min(100, evaluations.length / totalCombinations * 100) : 0 });
  };
  const enqueue = (candidate: AdaptiveCandidate): void => {
    if (variableIds.some((id) => !Number.isFinite(candidate.values[id]))) throw new Error('优化候选点必须由有限数值组成。');
    const key = optimizationCandidateKey(candidate.values, variableIds);
    if (evaluatedKeys.has(key) || pendingKeys.has(key)) return;
    pending.push({ ...candidate, values: normalizeCandidateValues(candidate.values, variableIds) });
    pendingKeys.add(key);
  };
  const center = domains.map((domain) => domainCenter(domain));
  const lower = domains.map((domain) => domain.lower);
  const upper = domains.map((domain) => domain.upper);
  const initial = domains.map((domain, index) => snapAdaptiveInitialValue(domain, definition.variables[index]!.initialValue ?? center[index]!));
  enqueue({ values: toDecisionRecord(variableIds, initial), phase: 'anchor' });
  enqueue({ values: toDecisionRecord(variableIds, center), phase: 'anchor' });
  enqueue({ values: toDecisionRecord(variableIds, lower), phase: 'anchor' });
  enqueue({ values: toDecisionRecord(variableIds, upper), phase: 'anchor' });
  domains.forEach((domain, index) => { const low = [...center]; const high = [...center]; low[index] = domain.lower; high[index] = domain.upper; enqueue({ values: toDecisionRecord(variableIds, low), phase: 'anchor' }); enqueue({ values: toDecisionRecord(variableIds, high), phase: 'anchor' }); });
  const explorationTarget = Math.max(1, Math.min(maximumEvaluations, Math.ceil(maximumEvaluations * policy.explorationQuota)));
  let explorationSequence = 1;
  while (pending.length < explorationTarget && explorationSequence <= maximumEvaluations * 4) {
    const point = domains.map((domain, dimension) => { const fraction = halton(explorationSequence, haltonBase(dimension)); return domain.kind === 'discrete' ? domain.values![Math.min(domain.values!.length - 1, Math.floor(fraction * domain.values!.length))]! : finiteInterpolation(domain.lower, domain.upper, fraction); });
    enqueue({ values: toDecisionRecord(variableIds, point), phase: 'exploration' });
    explorationSequence += 1;
  }
  const evaluateCandidate = async (candidate: AdaptiveCandidate): Promise<void> => {
    const candidateKey = optimizationCandidateKey(candidate.values, variableIds);
    pendingKeys.delete(candidateKey);
    let forecasts: Record<string, number>;
    try { forecasts = await evaluate({ ...candidate.values }); }
    catch (error) { const message = error instanceof Error ? error.message : '未知计算错误。'; throw Object.assign(new Error(`优化第 ${evaluations.length + 1} 组计算失败：${message}`), { cause: error }); }
    if (!forecasts || typeof forecasts !== 'object' || Array.isArray(forecasts)) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果必须是预测对象。`);
    const objectiveValues = objectives.map((objective) => forecasts[objective.forecastId]);
    const invalidObjectiveIndex = objectiveValues.findIndex((value) => !Number.isFinite(value));
    if (invalidObjectiveIndex >= 0) throw new Error(`优化第 ${evaluations.length + 1} 组未返回第 ${invalidObjectiveIndex + 1} 个目标预测的有限数值。`);
    if (Object.values(forecasts).some((value) => !Number.isFinite(value))) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果包含非有限预测值。`);
    const constraintDetails = definition.constraints.map((constraint) => constraintEvaluation(constraint, forecasts[constraint.forecastId]));
    const violations = constraintDetails.flatMap((detail, index) => detail.satisfied ? [] : [constraintViolation(definition.constraints[index]!, detail.actualValue ?? undefined)[0]!]);
    const totalViolation = constraintDetails.reduce((sum, detail) => Math.min(Number.MAX_VALUE, sum + detail.violation), 0);
    evaluations.push({ values: { ...candidate.values }, forecasts: { ...forecasts }, objectiveValue: objectiveValues[0]!, objectiveValues, feasible: violations.length === 0, violations, evaluationIndex: evaluations.length, phase: candidate.phase, startId: candidate.startId, parentEvaluationIndex: candidate.parentEvaluationIndex, constraintDetails, totalViolation });
    evaluatedKeys.add(candidateKey);
    if (evaluations[evaluations.length - 1]!.feasible) feasibleCombinations += 1;
    options.onProgress?.(evaluations.length, totalCombinations);
    await emit();
    lastYield += 1;
    if (lastYield >= yieldEvery) { lastYield = 0; await yieldOptimizationMacroTask(); }
  };
  const consumePending = async (limit: number): Promise<void> => {
    while (evaluations.length < limit && pending.length) {
      if (options.shouldCancel?.()) { cancellationRequested = true; return; }
      await evaluateCandidate(pending.shift()!);
    }
  };
  await consumePending(explorationTarget);
  let converged = false;
  if (!cancellationRequested && evaluations.length < maximumEvaluations) {
    let starts = [...evaluations].sort((left, right) => adaptiveEvaluationCompare(left, right, definition.objective, variableIds)).slice(0, policy.startCount);
    let scale = policy.initialRefinementScale;
    let refinementRound = 0;
    while (!cancellationRequested && evaluations.length < maximumEvaluations && scale >= policy.minimumScale) {
      const before = evaluations.length;
      starts.forEach((start, startId) => domains.forEach((domain, dimension) => {
        const base = start.values[variableIds[dimension]!]!;
        if (domain.kind === 'discrete') {
          const values = domain.values!; const index = values.findIndex((value) => value === base);
          if (index >= 0) for (const neighbor of [values[index - 1], values[index + 1]]) if (neighbor !== undefined) enqueue({ values: { ...start.values, [variableIds[dimension]!]: neighbor }, phase: 'refinement', startId, parentEvaluationIndex: start.evaluationIndex });
        } else {
          const step = Math.max((domain.upper - domain.lower) * scale, Number.EPSILON * Math.max(1, Math.abs(domain.lower), Math.abs(domain.upper)));
          for (const direction of [-1, 1]) { const next = base + direction * step; if (next >= domain.lower && next <= domain.upper && Number.isFinite(next)) enqueue({ values: { ...start.values, [variableIds[dimension]!]: next }, phase: 'refinement', startId, parentEvaluationIndex: start.evaluationIndex }); }
        }
      }));
      await consumePending(maximumEvaluations);
      if (cancellationRequested || evaluations.length >= maximumEvaluations) break;
      if (evaluations.length === before) scale *= policy.shrinkFactor;
      else {
        const previousBest = starts[0];
        const refreshed = [...evaluations].sort((left, right) => adaptiveEvaluationCompare(left, right, definition.objective, variableIds)).slice(0, policy.startCount);
        const improved = refreshed[0] !== undefined && (previousBest === undefined || adaptiveEvaluationImproved(refreshed[0], previousBest, definition.objective, policy.improvementTolerance));
        starts = refreshed;
        if (!improved && refinementRound > 0) scale *= policy.shrinkFactor;
      }
      refinementRound += 1;
      if (refinementRound >= 32) break;
    }
    converged = !cancellationRequested && evaluations.length < maximumEvaluations;
  }
  if (!cancellationRequested && evaluations.length < maximumEvaluations && !hasContinuous && searchSpaceSize !== null && evaluations.length < searchSpaceSize) {
    for (const point of permutedDiscreteProduct(domains.map((domain) => domain.values!))) {
      if (evaluations.length >= maximumEvaluations || cancellationRequested) break;
      if (options.shouldCancel?.()) { cancellationRequested = true; break; }
      enqueue({ values: toDecisionRecord(variableIds, point), phase: 'exhaustive-fill' });
      await consumePending(maximumEvaluations);
    }
  }
  if (!cancellationRequested && options.shouldCancel?.()) cancellationRequested = true;
  const terminationReason: OptimizationTerminationReason = cancellationRequested ? 'cancelled' : !hasContinuous && searchSpaceSize !== null && evaluations.length >= searchSpaceSize ? 'exhausted-search-space' : evaluations.length >= maximumEvaluations ? 'evaluation-budget-reached' : converged ? 'converged' : 'exhausted-search-space';
  const feasible = evaluations.filter((evaluation) => evaluation.feasible);
  const best = cancellationRequested ? null : feasible.reduce<OptimizationEvaluation | null>((current, candidate) => !current || isBetter(candidate, current, definition.objective, variableIds) ? candidate : current, null);
  const createdAt = new Date().toISOString(); optimizationRunSequence += 1; const sequence = optimizationRunSequence.toString(36).padStart(4, '0'); const runEntropy = fnv1a64(`${lineage.modelHash}\u0000${createdAt}\u0000${maximumEvaluations}\u0000adaptive\u0000${sequence}`);
  const diagnostics = ['当前结果为产品自主确定性 adaptive 搜索证据；使用锚点、低差异探索和局部细化，不声明全局最优或 Oracle OptQuest 一致。'];
  if (!best && !cancellationRequested) diagnostics.push('本次预算内没有已评估的可行组合；不生成 best 或 Pareto 前沿。');
  await emit(true);
  return { resultVersion: OPTIMIZATION_RESULT_VERSION, optimizationRunId: `optimization-${runEntropy}-${sequence}`, sourceModelId: lineage.sourceModelId, sourceModelName: lineage.sourceModelName, modelHash: lineage.modelHash, createdAt, engineVersion: lineage.engineVersion, randomness: 'none', configuration: { maximumEvaluations, algorithm: 'deterministic-adaptive', algorithmVersion: OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION, evaluationOrder: 'deterministic-anchor-low-discrepancy-refinement', adaptivePolicy: policy, variableOrder: [...variableIds], objectiveCount: objectives.length }, definition: structuredClone(definition), best: cancellationRequested ? null : best ? structuredClone(best) : null, evaluations, totalCombinations, evaluatedCombinations: evaluations.length, feasibleCombinations, searchSpaceSize, exhaustive: false, terminationReason, paretoFrontier: cancellationRequested ? [] : buildParetoFrontier(evaluations, objectives, variableIds), stopped: cancellationRequested, diagnostics };
}

type AdaptiveCandidate = {
  values: Record<string, number>;
  phase: NonNullable<OptimizationEvaluation['phase']>;
  startId?: number;
  parentEvaluationIndex?: number;
};

function analyzeOptimizationAdaptive(
  definition: OptimizationDefinition | AdaptiveOptimizationDefinition,
  evaluate: OptimizationEvaluator,
  options: OptimizationOptions,
): OptimizationResult {
  const maximumEvaluations = options.maximumEvaluations ?? 100_000;
  if (!Number.isSafeInteger(maximumEvaluations) || maximumEvaluations < 1) throw new Error('优化最大评估次数必须是大于 0 的安全整数。');
  const domains = definition.variables.map(resolveAdaptiveVariableDomain);
  const objectives = effectiveObjectives(definition as OptimizationDefinition);
  const lineage = normalizeOptimizationLineage(definition as OptimizationDefinition, options.lineage);
  const variableIds = definition.variables.map((variable) => variable.id);
  const hasContinuous = domains.some((domain) => domain.kind === 'continuous');
  const searchSpaceSize = hasContinuous ? null : countCombinations(domains.map((domain) => domain.values!));
  const totalCombinations = searchSpaceSize ?? maximumEvaluations;
  const policy = createAdaptivePolicy(maximumEvaluations, definition.variables.length);
  const evaluations: OptimizationEvaluation[] = [];
  const pending: AdaptiveCandidate[] = [];
  const pendingKeys = new Set<string>();
  const evaluatedKeys = new Set<string>();
  let cancellationRequested = false;

  const enqueue = (candidate: AdaptiveCandidate): void => {
    if (variableIds.some((id) => !Number.isFinite(candidate.values[id]))) throw new Error('优化候选点必须由有限数值组成。');
    const key = optimizationCandidateKey(candidate.values, variableIds);
    if (evaluatedKeys.has(key) || pendingKeys.has(key)) return;
    pending.push({ ...candidate, values: normalizeCandidateValues(candidate.values, variableIds) });
    pendingKeys.add(key);
  };
  const center = domains.map((domain) => domainCenter(domain));
  const lower = domains.map((domain) => domain.lower);
  const upper = domains.map((domain) => domain.upper);
  const initial = domains.map((domain, index) => snapAdaptiveInitialValue(domain, definition.variables[index]!.initialValue ?? center[index]!));
  enqueue({ values: toDecisionRecord(variableIds, initial), phase: 'anchor' });
  enqueue({ values: toDecisionRecord(variableIds, center), phase: 'anchor' });
  enqueue({ values: toDecisionRecord(variableIds, lower), phase: 'anchor' });
  enqueue({ values: toDecisionRecord(variableIds, upper), phase: 'anchor' });
  domains.forEach((domain, index) => {
    const low = [...center];
    const high = [...center];
    low[index] = domain.lower;
    high[index] = domain.upper;
    enqueue({ values: toDecisionRecord(variableIds, low), phase: 'anchor' });
    enqueue({ values: toDecisionRecord(variableIds, high), phase: 'anchor' });
  });

  const explorationTarget = Math.max(1, Math.min(maximumEvaluations, Math.ceil(maximumEvaluations * policy.explorationQuota)));
  let explorationSequence = 1;
  while (pending.length < explorationTarget && explorationSequence <= maximumEvaluations * 4) {
    const point = domains.map((domain, dimension) => {
      const fraction = halton(explorationSequence, haltonBase(dimension));
      if (domain.kind === 'discrete') return domain.values![Math.min(domain.values!.length - 1, Math.floor(fraction * domain.values!.length))]!;
      return finiteInterpolation(domain.lower, domain.upper, fraction);
    });
    enqueue({ values: toDecisionRecord(variableIds, point), phase: 'exploration' });
    explorationSequence += 1;
  }

  const evaluateCandidate = (candidate: AdaptiveCandidate): void => {
    const candidateKey = optimizationCandidateKey(candidate.values, variableIds);
    pendingKeys.delete(candidateKey);
    let forecasts: Record<string, number>;
    try {
      forecasts = evaluate({ ...candidate.values });
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知计算错误。';
      throw Object.assign(new Error(`优化第 ${evaluations.length + 1} 组计算失败：${message}`), { cause: error });
    }
    if (!forecasts || typeof forecasts !== 'object' || Array.isArray(forecasts)) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果必须是预测对象。`);
    const objectiveValues = objectives.map((objective) => forecasts[objective.forecastId]);
    const invalidObjectiveIndex = objectiveValues.findIndex((value) => !Number.isFinite(value));
    if (invalidObjectiveIndex >= 0) throw new Error(`优化第 ${evaluations.length + 1} 组未返回第 ${invalidObjectiveIndex + 1} 个目标预测的有限数值。`);
    if (Object.values(forecasts).some((value) => !Number.isFinite(value))) throw new Error(`优化第 ${evaluations.length + 1} 组计算结果包含非有限预测值。`);
    const constraintDetails = definition.constraints.map((constraint) => constraintEvaluation(constraint, forecasts[constraint.forecastId]));
    const violations = constraintDetails.flatMap((detail, index) => detail.satisfied ? [] : [constraintViolation(definition.constraints[index]!, detail.actualValue ?? undefined)[0]!]);
    const totalViolation = constraintDetails.reduce((sum, detail) => Math.min(Number.MAX_VALUE, sum + detail.violation), 0);
    const current: OptimizationEvaluation = {
      values: { ...candidate.values },
      forecasts: { ...forecasts },
      objectiveValue: objectiveValues[0]!,
      objectiveValues,
      feasible: violations.length === 0,
      violations,
      evaluationIndex: evaluations.length,
      phase: candidate.phase,
      startId: candidate.startId,
      parentEvaluationIndex: candidate.parentEvaluationIndex,
      constraintDetails,
      totalViolation,
    };
    evaluations.push(current);
    evaluatedKeys.add(candidateKey);
    options.onProgress?.(evaluations.length, totalCombinations);
  };

  const consumePending = (limit: number): boolean => {
    while (evaluations.length < limit && pending.length) {
      if (options.shouldCancel?.()) {
        cancellationRequested = true;
        return false;
      }
      evaluateCandidate(pending.shift()!);
    }
    return evaluations.length < limit;
  };

  consumePending(explorationTarget);
  let converged = false;
  if (!cancellationRequested && evaluations.length < maximumEvaluations) {
    const starts = [...evaluations]
      .sort((left, right) => adaptiveEvaluationCompare(left, right, definition.objective, variableIds))
      .slice(0, policy.startCount);
    let scale = policy.initialRefinementScale;
    let refinementRound = 0;
    while (!cancellationRequested && evaluations.length < maximumEvaluations && scale >= policy.minimumScale) {
      const before = evaluations.length;
      starts.forEach((start, startId) => {
        domains.forEach((domain, dimension) => {
          const base = start.values[variableIds[dimension]!]!;
          if (domain.kind === 'discrete') {
            const values = domain.values!;
            const index = values.findIndex((value) => value === base);
            if (index >= 0) {
              for (const neighbor of [values[index - 1], values[index + 1]]) if (neighbor !== undefined) {
                const point = { ...start.values, [variableIds[dimension]!]: neighbor };
                enqueue({ values: point, phase: 'refinement', startId, parentEvaluationIndex: start.evaluationIndex });
              }
            }
          } else {
            const step = Math.max((domain.upper - domain.lower) * scale, Number.EPSILON * Math.max(1, Math.abs(domain.lower), Math.abs(domain.upper)));
            for (const direction of [-1, 1]) {
              const next = base + direction * step;
              if (next >= domain.lower && next <= domain.upper && Number.isFinite(next)) {
                enqueue({ values: { ...start.values, [variableIds[dimension]!]: next }, phase: 'refinement', startId, parentEvaluationIndex: start.evaluationIndex });
              }
            }
          }
        });
      });
      consumePending(maximumEvaluations);
      if (cancellationRequested || evaluations.length >= maximumEvaluations) break;
      if (evaluations.length === before) {
        scale *= policy.shrinkFactor;
        refinementRound += 1;
      } else {
        const previousBest = starts[0];
        const refreshed = [...evaluations]
          .sort((left, right) => adaptiveEvaluationCompare(left, right, definition.objective, variableIds))
          .slice(0, policy.startCount);
        const improved = refreshed[0] !== undefined && (previousBest === undefined
          || adaptiveEvaluationImproved(refreshed[0], previousBest, definition.objective, policy.improvementTolerance));
        starts.splice(0, starts.length, ...refreshed);
        if (!improved && refinementRound > 0) scale *= policy.shrinkFactor;
        refinementRound += 1;
      }
      if (refinementRound >= 32) break;
    }
    converged = !cancellationRequested && evaluations.length < maximumEvaluations;
  }

  if (!cancellationRequested && evaluations.length < maximumEvaluations && !hasContinuous && searchSpaceSize !== null && evaluations.length < searchSpaceSize) {
    for (const point of permutedDiscreteProduct(domains.map((domain) => domain.values!))) {
      if (evaluations.length >= maximumEvaluations || cancellationRequested) break;
      if (options.shouldCancel?.()) {
        cancellationRequested = true;
        break;
      }
      enqueue({ values: toDecisionRecord(variableIds, point), phase: 'exhaustive-fill' });
      consumePending(maximumEvaluations);
    }
  }

  const terminationReason: OptimizationTerminationReason = cancellationRequested
    ? 'cancelled'
    : !hasContinuous && searchSpaceSize !== null && evaluations.length >= searchSpaceSize
      ? 'exhausted-search-space'
      : evaluations.length >= maximumEvaluations
        ? 'evaluation-budget-reached'
        : converged ? 'converged' : 'exhausted-search-space';
  const feasible = evaluations.filter((evaluation) => evaluation.feasible);
  const best = cancellationRequested ? null : feasible.reduce<OptimizationEvaluation | null>((current, candidate) => (
    !current || isBetter(candidate, current, definition.objective, variableIds) ? candidate : current
  ), null);
  const createdAt = new Date().toISOString();
  optimizationRunSequence += 1;
  const sequence = optimizationRunSequence.toString(36).padStart(4, '0');
  const runEntropy = fnv1a64(`${lineage.modelHash}\u0000${createdAt}\u0000${maximumEvaluations}\u0000adaptive\u0000${sequence}`);
  const diagnostics = ['当前结果为产品自主确定性 adaptive 搜索证据；使用锚点、低差异探索和局部细化，不声明全局最优或 Oracle OptQuest 一致。'];
  if (!best && !cancellationRequested) diagnostics.push('本次预算内没有已评估的可行组合；不生成 best 或 Pareto 前沿。');
  return {
    resultVersion: OPTIMIZATION_RESULT_VERSION,
    optimizationRunId: `optimization-${runEntropy}-${sequence}`,
    sourceModelId: lineage.sourceModelId,
    sourceModelName: lineage.sourceModelName,
    modelHash: lineage.modelHash,
    createdAt,
    engineVersion: lineage.engineVersion,
    randomness: 'none',
    configuration: {
      maximumEvaluations,
      algorithm: 'deterministic-adaptive',
      algorithmVersion: OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION,
      evaluationOrder: 'deterministic-anchor-low-discrepancy-refinement',
      adaptivePolicy: policy,
      variableOrder: [...variableIds],
      objectiveCount: objectives.length,
    },
    definition: structuredClone(definition) as OptimizationDefinition,
    best: cancellationRequested ? null : best ? structuredClone(best) : null,
    evaluations,
    totalCombinations,
    evaluatedCombinations: evaluations.length,
    feasibleCombinations: feasible.length,
    searchSpaceSize,
    exhaustive: false,
    terminationReason,
    paretoFrontier: cancellationRequested ? [] : buildParetoFrontier(evaluations, objectives, variableIds),
    stopped: cancellationRequested,
    diagnostics,
  };
}

export function createAdaptivePolicy(maximumEvaluations: number, dimensionCount: number): OptimizationAdaptivePolicy {
  return {
    explorationQuota: 0.6,
    startCount: Math.max(1, Math.min(4, dimensionCount + 1, maximumEvaluations)),
    initialRefinementScale: 0.25,
    shrinkFactor: 0.5,
    minimumScale: 1 / 1024,
    improvementTolerance: 1e-10,
  };
}

function constraintEvaluation(constraint: OptimizationConstraint, value: number | undefined): OptimizationConstraintEvaluation {
  const actualValue = Number.isFinite(value) ? Number(value) : null;
  const violation = actualValue === null ? Number.MAX_VALUE : constraintViolationAmount(constraint, actualValue);
  return {
    forecastId: constraint.forecastId,
    operator: constraint.operator,
    actualValue,
    value: constraint.value,
    ...(constraint.upperValue === undefined ? {} : { upperValue: constraint.upperValue }),
    satisfied: violation <= 1e-10,
    violation,
  };
}

function constraintViolationAmount(constraint: OptimizationConstraint, value: number): number {
  if (constraint.operator === 'less-than-or-equal') return Math.max(0, value - constraint.value);
  if (constraint.operator === 'greater-than-or-equal') return Math.max(0, constraint.value - value);
  if (constraint.operator === 'equal') return Math.abs(value - constraint.value);
  return Math.max(0, constraint.value - value, value - Number(constraint.upperValue));
}

function adaptiveEvaluationCompare(left: OptimizationEvaluation, right: OptimizationEvaluation, objective: OptimizationObjective, variableIds: readonly string[]): number {
  if (left.feasible !== right.feasible) return left.feasible ? -1 : 1;
  if (!left.feasible && !right.feasible && left.totalViolation !== right.totalViolation) return (left.totalViolation ?? Number.MAX_VALUE) < (right.totalViolation ?? Number.MAX_VALUE) ? -1 : 1;
  if (isBetter(left, right, objective, variableIds)) return -1;
  if (isBetter(right, left, objective, variableIds)) return 1;
  return (left.evaluationIndex ?? Number.MAX_SAFE_INTEGER) - (right.evaluationIndex ?? Number.MAX_SAFE_INTEGER);
}

function adaptiveEvaluationImproved(left: OptimizationEvaluation, right: OptimizationEvaluation, objective: OptimizationObjective, tolerance: number): boolean {
  if (left.feasible !== right.feasible) return left.feasible;
  if (!left.feasible) return (right.totalViolation ?? Number.MAX_VALUE) - (left.totalViolation ?? Number.MAX_VALUE) > tolerance;
  const scoreDelta = objectiveScore(left.objectiveValue, objective) - objectiveScore(right.objectiveValue, objective);
  return Number.isFinite(scoreDelta) ? scoreDelta > tolerance : adaptiveEvaluationCompare(left, right, objective, Object.keys(left.values)) < 0;
}

function domainCenter(domain: AdaptiveVariableDomain): number {
  if (domain.kind === 'discrete') return domain.values![Math.floor((domain.values!.length - 1) / 2)]!;
  return domain.lower / 2 + domain.upper / 2;
}

function snapAdaptiveInitialValue(domain: AdaptiveVariableDomain, value: number): number {
  if (domain.kind !== 'discrete') return value;
  const nearest = domain.values!.reduce((best, candidate) => Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best, domain.values![0]!);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(nearest)) * 64;
  return Math.abs(nearest - value) <= tolerance ? nearest : value;
}

function finiteInterpolation(lower: number, upper: number, fraction: number): number {
  const value = lower / 2 + upper / 2 + (upper / 2 - lower / 2) * (fraction * 2 - 1);
  if (Number.isFinite(value)) return value;
  return lower + (upper - lower) * fraction;
}

function halton(index: number, base: number): number {
  let value = 0;
  let factor = 1 / base;
  let remainder = index;
  while (remainder > 0) {
    value += factor * (remainder % base);
    remainder = Math.floor(remainder / base);
    factor /= base;
  }
  return value;
}

function haltonBase(dimension: number): number {
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47];
  if (dimension < primes.length) return primes[dimension]!;
  let candidate = primes[primes.length - 1]! + 2;
  let found = primes.length;
  while (found <= dimension) {
    if (isPrime(candidate)) {
      found += 1;
      if (found > dimension) return candidate;
    }
    candidate += 2;
  }
  return candidate;
}

function isPrime(value: number): boolean {
  for (let divisor = 3; divisor * divisor <= value; divisor += 2) if (value % divisor === 0) return false;
  return true;
}

function toDecisionRecord(variableIds: readonly string[], values: readonly number[]): Record<string, number> {
  return Object.fromEntries(variableIds.map((id, index) => [id, values[index]!])) as Record<string, number>;
}

function normalizeCandidateValues(values: Record<string, number>, variableIds: readonly string[]): Record<string, number> {
  return toDecisionRecord(variableIds, variableIds.map((id) => values[id]!));
}

function optimizationCandidateKey(values: Record<string, number>, variableIds: readonly string[]): string {
  return JSON.stringify(variableIds.map((id) => values[id] === 0 ? 0 : values[id]));
}

function* permutedDiscreteProduct(domains: readonly number[][]): Generator<number[]> {
  const orders = domains.map((domain) => {
    const values: number[] = [];
    let low = 0;
    let high = domain.length - 1;
    while (low <= high) {
      values.push(low);
      if (low !== high) values.push(high);
      low += 1;
      high -= 1;
    }
    return values;
  });
  const indexes = Array.from({ length: domains.length }, () => 0);
  while (true) {
    yield domains.map((domain, index) => domain[orders[index]![indexes[index]!]!]!);
    let cursor = indexes.length - 1;
    while (cursor >= 0) {
      indexes[cursor]! += 1;
      if (indexes[cursor]! < orders[cursor]!.length) break;
      indexes[cursor] = 0;
      cursor -= 1;
    }
    if (cursor < 0) return;
  }
}

export function validateOptimizationDefinition(definition: OptimizationDefinition | AdaptiveOptimizationDefinition, algorithm: OptimizationOptions['algorithm'] = 'deterministic-grid'): void {
  if (!definition || typeof definition !== 'object') throw new Error('优化定义必须是对象。');
  if (typeof definition.id !== 'string' || !definition.id.trim()) throw new Error('优化标识不能为空。');
  if (typeof definition.name !== 'string' || !definition.name.trim()) throw new Error('优化名称不能为空。');
  if (!Array.isArray(definition.variables) || definition.variables.length < 1) throw new Error('优化至少需要一个决策变量。');
  const ids = new Set<string>();
  for (const variable of definition.variables) {
    if (typeof variable.id !== 'string' || !variable.id.trim() || ids.has(variable.id)) throw new Error('优化变量标识不能为空且不能重复。');
    ids.add(variable.id);
    if (typeof variable.name !== 'string' || !variable.name.trim()) throw new Error(`优化变量“${variable.id}”名称不能为空。`);
    const values = algorithm === 'deterministic-adaptive'
      ? resolveAdaptiveVariableDomain(variable).values
      : resolveVariableValues(variable as OptimizationVariable);
    if (values && new Set(values).size !== values.length) throw new Error(`优化变量“${variable.name}”的取值不能重复。`);
    validateInitialValue(variable, algorithm);
  }
  if (!definition.objective || typeof definition.objective.forecastId !== 'string' || !definition.objective.forecastId.trim()) throw new Error('优化目标预测不能为空。');
  if (!['maximize', 'minimize', 'target'].includes(definition.objective.direction)) throw new Error('优化目标方向无效。');
  if (definition.objective.direction === 'target' && !Number.isFinite(definition.objective.targetValue)) throw new Error('目标值方向必须提供有限目标值。');
  if (definition.objectives !== undefined) {
    if (!Array.isArray(definition.objectives) || definition.objectives.length < 1) throw new Error('多目标列表至少需要一个目标。');
    for (const objective of definition.objectives) validateOptimizationObjective(objective);
  }
  if (!Array.isArray(definition.constraints)) throw new Error('优化约束必须是数组。');
  for (const constraint of definition.constraints) {
    if (!constraint || typeof constraint.forecastId !== 'string' || !constraint.forecastId.trim()) throw new Error('优化约束必须指定预测对象。');
    if (!['less-than-or-equal', 'greater-than-or-equal', 'equal', 'between'].includes(constraint.operator)) throw new Error('优化约束运算符无效。');
    if (!Number.isFinite(constraint.value)) throw new Error('优化约束值必须是有限数值。');
    if (constraint.upperValue !== undefined && !Number.isFinite(constraint.upperValue)) {
      throw new Error('优化约束上限必须是有限数值。');
    }
    if (constraint.operator === 'between' && (constraint.upperValue === undefined || constraint.upperValue < constraint.value)) {
      throw new Error('区间约束上限必须不小于下限。');
    }
  }
}

function constraintViolation(constraint: OptimizationConstraint, value: number | undefined): string[] {
  if (!Number.isFinite(value)) return [`预测“${constraint.forecastId}”未返回有限数值。`];
  const numericValue = Number(value);
  const epsilon = 1e-10;
  const violated = constraint.operator === 'less-than-or-equal'
    ? numericValue > constraint.value + epsilon
    : constraint.operator === 'greater-than-or-equal'
      ? numericValue < constraint.value - epsilon
      : constraint.operator === 'equal'
        ? Math.abs(numericValue - constraint.value) > epsilon
        : numericValue < constraint.value - epsilon || numericValue > Number(constraint.upperValue) + epsilon;
  return violated ? [`预测“${constraint.forecastId}”不满足约束。`] : [];
}

function isBetter(
  left: OptimizationEvaluation,
  right: OptimizationEvaluation,
  objective: OptimizationObjective,
  variableIds: readonly string[],
): boolean {
  const leftScore = objectiveScore(left.objectiveValue, objective);
  const rightScore = objectiveScore(right.objectiveValue, objective);
  if (leftScore !== rightScore) return leftScore > rightScore;
  return compareDecisionValues(left, right, variableIds) < 0;
}

function validateOptimizationObjective(objective: OptimizationObjective | undefined): void {
  if (!objective || typeof objective.forecastId !== 'string' || !objective.forecastId.trim()) throw new Error('优化目标预测不能为空。');
  if (!['maximize', 'minimize', 'target'].includes(objective.direction)) throw new Error('优化目标方向无效。');
  if (objective.direction === 'target' && !Number.isFinite(objective.targetValue)) throw new Error('目标值方向必须提供有限目标值。');
}

function effectiveObjectives(definition: OptimizationDefinition): OptimizationObjective[] {
  const objectives = [definition.objective];
  for (const candidate of definition.objectives ?? []) {
    if (!objectives.some((existing) => sameObjective(existing, candidate))) objectives.push(candidate);
  }
  return objectives;
}

function sameObjective(left: OptimizationObjective, right: OptimizationObjective): boolean {
  return left.forecastId === right.forecastId
    && left.direction === right.direction
    && (left.direction !== 'target' || left.targetValue === right.targetValue);
}

function objectiveScore(value: number, objective: OptimizationObjective): number {
  if (objective.direction === 'maximize') return value;
  if (objective.direction === 'minimize') return -value;
  return -stableLogAbsoluteDifference(value, Number(objective.targetValue));
}

/** Log-distance keeps target objectives ordered when subtraction overflows. */
function stableLogAbsoluteDifference(value: number, target: number): number {
  const direct = Math.abs(value - target);
  if (Number.isFinite(direct)) return Math.log1p(direct);
  const scale = Math.max(Math.abs(value), Math.abs(target));
  if (!(scale > 0) || !Number.isFinite(scale)) return Number.POSITIVE_INFINITY;
  const normalized = Math.abs(value / scale - target / scale);
  return normalized > 0 && Number.isFinite(normalized)
    ? Math.log(scale) + Math.log(normalized)
    : Number.NEGATIVE_INFINITY;
}

/** Returns true when left is no worse in every objective and strictly better in one. */
function dominates(left: OptimizationEvaluation, right: OptimizationEvaluation, objectives: readonly OptimizationObjective[]): boolean {
  let strictlyBetter = false;
  for (let index = 0; index < objectives.length; index += 1) {
    const leftScore = objectiveScore(left.objectiveValues[index]!, objectives[index]!);
    const rightScore = objectiveScore(right.objectiveValues[index]!, objectives[index]!);
    if (leftScore < rightScore - 1e-12) return false;
    if (leftScore > rightScore + 1e-12) strictlyBetter = true;
  }
  return strictlyBetter;
}

/**
 * Maintains a nondominated set incrementally. This avoids the unconditional
 * O(n^2) all-pairs scan for ordinary single-objective and small-frontier runs.
 */
function buildParetoFrontier(
  evaluations: readonly OptimizationEvaluation[],
  objectives: readonly OptimizationObjective[],
  variableIds: readonly string[],
): OptimizationEvaluation[] {
  if (objectives.length === 2) return buildTwoObjectiveParetoFrontier(evaluations, objectives, variableIds);
  const frontier: OptimizationEvaluation[] = [];
  for (const candidate of evaluations) {
    if (!candidate.feasible) continue;
    if (frontier.some((existing) => dominates(existing, candidate, objectives))) continue;
    for (let index = frontier.length - 1; index >= 0; index -= 1) {
      if (dominates(candidate, frontier[index]!, objectives)) frontier.splice(index, 1);
    }
    frontier.push(candidate);
  }
  return frontier
    .sort((left, right) => compareDecisionValues(left, right, variableIds))
    .map((evaluation) => structuredClone(evaluation));
}

function buildTwoObjectiveParetoFrontier(
  evaluations: readonly OptimizationEvaluation[],
  objectives: readonly OptimizationObjective[],
  variableIds: readonly string[],
): OptimizationEvaluation[] {
  const tolerance = 1e-12;
  const candidates = evaluations.filter((evaluation) => evaluation.feasible).map((evaluation) => ({ evaluation, first: objectiveScore(evaluation.objectiveValues[0]!, objectives[0]!), second: objectiveScore(evaluation.objectiveValues[1]!, objectives[1]!) })).sort((left, right) => right.first - left.first || (left.evaluation.evaluationIndex ?? 0) - (right.evaluation.evaluationIndex ?? 0));
  const frontier: OptimizationEvaluation[] = [];
  let maximumSecond = Number.NEGATIVE_INFINITY;
  let maximumSecondFirst = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    const dominated = maximumSecond >= candidate.second - tolerance
      && (maximumSecondFirst > candidate.first + tolerance || maximumSecond > candidate.second + tolerance);
    if (!dominated) frontier.push(candidate.evaluation);
    if (candidate.second > maximumSecond + tolerance) {
      maximumSecond = candidate.second;
      maximumSecondFirst = candidate.first;
    }
  }
  return frontier.sort((left, right) => compareDecisionValues(left, right, variableIds)).map((evaluation) => structuredClone(evaluation));
}

function compareDecisionValues(
  left: OptimizationEvaluation,
  right: OptimizationEvaluation,
  variableIds: readonly string[],
): number {
  for (const id of variableIds) {
    const leftValue = left.values[id]!;
    const rightValue = right.values[id]!;
    if (leftValue < rightValue) return -1;
    if (leftValue > rightValue) return 1;
  }
  return 0;
}

function resolveVariableValues(variable: OptimizationVariable): number[] {
  const hasValues = Array.isArray(variable.values);
  const hasRange = variable.range !== undefined;
  if (hasValues === hasRange) {
    throw new Error(`优化变量“${variable.name}”必须且只能提供离散值或范围步长。`);
  }
  if (hasValues) {
    const values = variable.values!;
    if (values.length < 1 || values.some((value) => !Number.isFinite(value))) {
      throw new Error(`优化变量“${variable.name}”必须包含至少一个有限数值。`);
    }
    return [...values];
  }

  const range = variable.range!;
  if (range.step === undefined) throw new Error(`优化变量“${variable.name}”的连续范围必须使用 deterministic-adaptive；网格算法需要范围步长。`);
  if (![range.lower, range.upper, range.step].every(Number.isFinite)) {
    throw new Error(`优化变量“${variable.name}”的范围上下限和步长必须是有限数值。`);
  }
  if (range.lower > range.upper) throw new Error(`优化变量“${variable.name}”的范围下限不能大于上限。`);
  if (!(range.step > 0)) throw new Error(`优化变量“${variable.name}”的步长必须大于 0。`);
  const scale = Math.max(Math.abs(range.lower), Math.abs(range.upper), Math.abs(range.step));
  const normalizedSpan = range.upper / scale - range.lower / scale;
  const normalizedStep = range.step / scale;
  const rawStepCount = normalizedSpan / normalizedStep;
  if (!Number.isFinite(rawStepCount)) {
    throw new Error(`优化变量“${variable.name}”的范围跨度无法安全展开。`);
  }
  const roundedStepCount = Math.round(rawStepCount);
  const quotientTolerance = Number.EPSILON * Math.max(1, Math.abs(rawStepCount)) * 32;
  const stepCount = Math.abs(rawStepCount - roundedStepCount) <= quotientTolerance
    ? roundedStepCount
    : Math.floor(rawStepCount);
  const estimatedCount = stepCount + 1;
  if (!Number.isSafeInteger(estimatedCount) || estimatedCount < 1 || estimatedCount > 1_000_000) {
    throw new Error(`优化变量“${variable.name}”的范围展开数量必须在 1 到 1,000,000 之间。`);
  }
  const values = Array.from({ length: estimatedCount }, (_, index) => {
    const normalizedValue = range.lower / scale + index * normalizedStep;
    if (Math.abs(normalizedValue) > Number.MAX_VALUE / scale) return Number.NaN;
    return normalizedValue * scale;
  });
  if (values.some((value) => !Number.isFinite(value))) {
    throw new Error(`优化变量“${variable.name}”的范围展开产生了非有限数值。`);
  }
  // Snap only representational drift. A finite upper bound that is materially
  // off-grid is not an extra candidate.
  const tolerance = Number.EPSILON
    * Math.max(1, Math.abs(range.lower), Math.abs(range.upper), Math.abs(range.step)) * 8;
  if (Math.abs(values[values.length - 1]! - range.upper) <= tolerance) values[values.length - 1] = range.upper;
  return values;
}

type AdaptiveVariableDomain = {
  kind: 'discrete' | 'continuous';
  values?: number[];
  lower: number;
  upper: number;
};

function resolveAdaptiveVariableDomain(variable: OptimizationVariable | AdaptiveOptimizationVariable): AdaptiveVariableDomain {
  const hasValues = Array.isArray(variable.values);
  const hasRange = variable.range !== undefined;
  if (hasValues === hasRange) throw new Error(`优化变量“${variable.name}”必须且只能提供离散值或范围。`);
  if (hasValues) {
    const values = variable.values!;
    if (values.length < 1 || values.some((value) => !Number.isFinite(value))) throw new Error(`优化变量“${variable.name}”必须包含至少一个有限数值。`);
    let lower = values[0]!;
    let upper = values[0]!;
    for (const value of values) {
      if (value < lower) lower = value;
      if (value > upper) upper = value;
    }
    return { kind: 'discrete', values: [...values], lower, upper };
  }
  const range = variable.range!;
  if (![range.lower, range.upper].every(Number.isFinite)) throw new Error(`优化变量“${variable.name}”的范围上下限必须是有限数值。`);
  if (range.lower > range.upper) throw new Error(`优化变量“${variable.name}”的范围下限不能大于上限。`);
  if (range.step !== undefined) return { kind: 'discrete', values: resolveVariableValues(variable as OptimizationVariable), lower: range.lower, upper: range.upper };
  return { kind: 'continuous', lower: range.lower, upper: range.upper };
}

function validateInitialValue(variable: OptimizationVariable | AdaptiveOptimizationVariable, algorithm: OptimizationOptions['algorithm']): void {
  if (variable.initialValue === undefined) return;
  if (!Number.isFinite(variable.initialValue)) throw new Error(`优化变量“${variable.name}”初始值必须是有限数值。`);
  const domain = algorithm === 'deterministic-adaptive'
    ? resolveAdaptiveVariableDomain(variable)
    : { kind: 'discrete' as const, values: resolveVariableValues(variable as OptimizationVariable), lower: 0, upper: 0 };
  if (domain.kind === 'discrete') {
    const nearest = domain.values!.reduce((best, value) => Math.abs(value - variable.initialValue!) < Math.abs(best - variable.initialValue!) ? value : best, domain.values![0]!);
    const tolerance = Number.EPSILON * Math.max(1, Math.abs(nearest), Math.abs(variable.initialValue)) * 64;
    if (Math.abs(nearest - variable.initialValue) > tolerance) throw new Error(`优化变量“${variable.name}”初始值必须属于离散定义域。`);
    return;
  }
  if (variable.initialValue < domain.lower || variable.initialValue > domain.upper) throw new Error(`优化变量“${variable.name}”初始值必须位于连续范围内。`);
}

function countCombinations(variableValues: readonly number[][]): number {
  let total = 1;
  for (const values of variableValues) {
    if (total > Math.floor(Number.MAX_SAFE_INTEGER / values.length)) {
      throw new Error('优化组合数超过安全整数范围。');
    }
    total *= values.length;
  }
  return total;
}

function* cartesianProduct(
  variables: readonly OptimizationVariable[],
  variableValues: readonly number[][],
): Generator<Record<string, number>> {
  const indexes = Array.from({ length: variables.length }, () => 0);
  while (true) {
    yield Object.fromEntries(variables.map((variable, index) => [
      variable.id,
      variableValues[index]![indexes[index]!]!,
    ]));
    let cursor = indexes.length - 1;
    while (cursor >= 0) {
      indexes[cursor]! += 1;
      if (indexes[cursor]! < variableValues[cursor]!.length) break;
      indexes[cursor] = 0;
      cursor -= 1;
    }
    if (cursor < 0) return;
  }
}

function normalizeOptimizationLineage(
  definition: OptimizationDefinition,
  lineage: OptimizationOptions['lineage'],
): NonNullable<OptimizationOptions['lineage']> {
  if (lineage === undefined) {
    return {
      sourceModelId: definition.id,
      sourceModelName: definition.name,
      modelHash: `fnv1a64:${fnv1a64(stableSerialize(definition))}`,
      engineVersion: '0.2.0',
    };
  }
  if (!lineage || typeof lineage !== 'object'
    || typeof lineage.sourceModelId !== 'string' || !lineage.sourceModelId.trim()
    || typeof lineage.sourceModelName !== 'string' || !lineage.sourceModelName.trim()) {
    throw new Error('优化来源模型标识和名称不能为空。');
  }
  if (typeof lineage.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/.test(lineage.modelHash)) {
    throw new Error('优化来源模型哈希必须是有效的 fnv1a64 标识。');
  }
  if (typeof lineage.engineVersion !== 'string' || !lineage.engineVersion.trim()) {
    throw new Error('优化来源引擎版本不能为空。');
  }
  return { ...lineage };
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right, 'en-US'));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(',')}}`;
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const bytes = codePoint <= 0x7f ? [codePoint] : new TextEncoder().encode(character);
    for (const byte of bytes) {
      hash ^= BigInt(byte);
      hash = BigInt.asUintN(64, hash * 0x100000001b3n);
    }
  }
  return hash.toString(16).padStart(16, '0');
}
