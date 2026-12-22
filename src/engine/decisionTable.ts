export type DecisionTableVariable = {
  id: string;
  name: string;
  values: number[];
};

export type DecisionTableDefinition = {
  id: string;
  name: string;
  targetForecastId: string;
  variables: DecisionTableVariable[];
};

export type DecisionTableRow = {
  values: Record<string, number>;
  forecasts: Record<string, number>;
  targetValue: number;
};

export type DecisionTableResult = {
  definition: DecisionTableDefinition;
  rows: DecisionTableRow[];
  totalCombinations: number;
};

/** Stable result identity for a completed, deterministic decision-table run. */
export const DECISION_TABLE_RESULT_VERSION = 'decision-table-1.0.0' as const;
export const DECISION_TABLE_ENGINE_VERSION = '0.2.0' as const;

/** Result lineage persisted by the task platform and open-model snapshots. */
export type DecisionTableRunResult = DecisionTableResult & {
  resultVersion: typeof DECISION_TABLE_RESULT_VERSION;
  runId: string;
  modelHash: string;
  sourceModelId: string;
  sourceModelVersion: string;
  createdAt: string;
  engineVersion: typeof DECISION_TABLE_ENGINE_VERSION;
};

export type DecisionTableEvaluator = (values: Record<string, number>) => Record<string, number>;

export type DecisionTableAsyncProgress = {
  completedCombinations: number;
  totalCombinations: number;
  phase: 'validating' | 'combinations' | 'completed' | 'cancelled';
};

export type DecisionTableAsyncOptions = {
  maximumCombinations?: number;
  yieldEvery?: number;
  shouldCancel?: () => boolean | Promise<boolean>;
  onProgress?: (progress: DecisionTableAsyncProgress) => void | Promise<void>;
};

/** Generate the inclusive values represented by a decision variable range. */
export function generateDecisionValues(lower: number, upper: number, step: number): number[] {
  if (!Number.isFinite(lower) || !Number.isFinite(upper)) throw new Error('决策变量上下限必须是有限数值。');
  if (lower > upper) throw new Error('决策变量下限不能大于上限。');
  if (!Number.isFinite(step) || step <= 0) throw new Error('决策变量步长必须是大于 0 的有限数值。');
  const span = upper - lower;
  const intervals = span / step;
  const nearest = Math.round(intervals);
  // Tolerate arithmetic roundoff at an integral step count, not a fixed
  // absolute distance in the decision variable's units.
  const reachesUpper = nearest > 0 && Math.abs(intervals - nearest) <= 4 * Number.EPSILON * Math.abs(intervals);
  const count = Math.floor(reachesUpper ? nearest : intervals) + 1;
  if (!Number.isSafeInteger(count) || count > 10_000) throw new Error('决策变量取值数量超过 10,000。');
  const values: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const value = reachesUpper && index === count - 1 ? upper : lower + index * step;
    if (!Number.isFinite(value) || value > upper || (index > 0 && value <= values[index - 1])) {
      throw new Error('决策变量步长超出当前范围的数值精度，无法生成不同的有限取值。');
    }
    values.push(value === 0 ? 0 : value);
  }
  return values;
}

export function analyzeDecisionTable(
  definition: DecisionTableDefinition,
  evaluate: DecisionTableEvaluator,
  options: { maximumCombinations?: number } = {},
): DecisionTableResult {
  validateDefinition(definition);
  const maximumCombinations = options.maximumCombinations ?? 10_000;
  const totalCombinations = validateCombinationBudget(definition, maximumCombinations);

  const rows: DecisionTableRow[] = [];
  for (const values of cartesianProduct(definition.variables)) {
    let forecasts: Record<string, number>;
    try {
      forecasts = evaluate(values);
    } catch (error) {
      throw Object.assign(new Error(error instanceof Error ? `决策表第 ${rows.length + 1} 组计算失败：${error.message}` : `决策表第 ${rows.length + 1} 组计算失败。`), { cause: error });
    }
    const targetValue = forecasts[definition.targetForecastId];
    if (!Number.isFinite(targetValue)) throw new Error(`决策表第 ${rows.length + 1} 组未返回目标预测的有限数值。`);
    rows.push({ values: { ...values }, forecasts: { ...forecasts }, targetValue });
  }
  return { definition: structuredClone(definition), rows, totalCombinations };
}

/**
 * Runs the same evaluator as analyzeDecisionTable while yielding between
 * combinations so a task worker can observe progress and cancellation. A
 * cancellation returns no result; callers must never persist the partial rows.
 */
export async function analyzeDecisionTableAsync(
  definition: DecisionTableDefinition,
  evaluate: DecisionTableEvaluator,
  options: DecisionTableAsyncOptions = {},
): Promise<{ result?: DecisionTableResult; cancelled: boolean }> {
  validateDefinition(definition);
  const maximumCombinations = options.maximumCombinations ?? 10_000;
  const totalCombinations = validateCombinationBudget(definition, maximumCombinations);
  const yieldEvery = options.yieldEvery ?? 1;
  if (!Number.isSafeInteger(yieldEvery) || yieldEvery < 1) throw new Error('决策表 yieldEvery 必须是大于 0 的安全整数。');

  await options.onProgress?.({ completedCombinations: 0, totalCombinations, phase: 'validating' });
  const rows: DecisionTableRow[] = [];
  let cancelled = false;
  for (const values of cartesianProduct(definition.variables)) {
    if (await options.shouldCancel?.()) {
      cancelled = true;
      break;
    }
    let forecasts: Record<string, number>;
    try {
      forecasts = evaluate(values);
    } catch (error) {
      throw Object.assign(new Error(error instanceof Error ? `决策表第 ${rows.length + 1} 组计算失败：${error.message}` : `决策表第 ${rows.length + 1} 组计算失败。`), { cause: error });
    }
    const targetValue = forecasts[definition.targetForecastId];
    if (!Number.isFinite(targetValue)) throw new Error(`决策表第 ${rows.length + 1} 组未返回目标预测的有限数值。`);
    rows.push({ values: { ...values }, forecasts: { ...forecasts }, targetValue });
    if (rows.length % yieldEvery === 0) {
      await options.onProgress?.({ completedCombinations: rows.length, totalCombinations, phase: 'combinations' });
      await yieldDecisionTableMacroTask();
    }
  }

  // Observe cancellation after the final progress callback as well. The
  // worker checks this boundary before staging the completed payload, so a
  // caller that requests cancellation during the last yield still receives
  // no result to persist.
  if (!cancelled && await options.shouldCancel?.()) cancelled = true;
  await options.onProgress?.({ completedCombinations: rows.length, totalCombinations, phase: cancelled ? 'cancelled' : 'completed' });
  if (cancelled) return { cancelled: true };
  return { cancelled: false, result: { definition: structuredClone(definition), rows, totalCombinations } };
}

/** Semantic alias used by task executors that describe the cooperative API. */
export const analyzeDecisionTableCooperatively = analyzeDecisionTableAsync;

export function validateDefinition(definition: DecisionTableDefinition): void {
  if (!definition || typeof definition !== 'object') throw new Error('决策表定义必须是对象。');
  if (typeof definition.id !== 'string' || !definition.id.trim()) throw new Error('决策表标识不能为空。');
  if (typeof definition.name !== 'string' || !definition.name.trim()) throw new Error('决策表名称不能为空。');
  if (typeof definition.targetForecastId !== 'string' || !definition.targetForecastId.trim()) throw new Error('决策表目标预测不能为空。');
  if (!Array.isArray(definition.variables) || definition.variables.length < 1) throw new Error('决策表至少需要一个决策变量。');
  const ids = new Set<string>();
  for (const variable of definition.variables) {
    if (typeof variable.id !== 'string' || !variable.id.trim() || ids.has(variable.id)) throw new Error('决策表变量标识不能为空且不能重复。');
    ids.add(variable.id);
    if (typeof variable.name !== 'string' || !variable.name.trim()) throw new Error(`决策变量“${variable.id}”名称不能为空。`);
    if (!Array.isArray(variable.values) || variable.values.length < 1 || variable.values.some((value) => !Number.isFinite(value))) {
      throw new Error(`决策变量“${variable.name}”必须包含至少一个有限数值。`);
    }
    const unique = new Set(variable.values);
    if (unique.size !== variable.values.length) throw new Error(`决策变量“${variable.name}”的取值不能重复。`);
  }
}

export function validateCombinationBudget(definition: DecisionTableDefinition, maximumCombinations: number): number {
  if (!Number.isSafeInteger(maximumCombinations) || maximumCombinations < 1) throw new Error('决策表最大组合数必须是大于 0 的安全整数。');
  let totalCombinations = 1;
  for (const variable of definition.variables) {
    if (!Number.isSafeInteger(totalCombinations) || totalCombinations > Math.floor(Number.MAX_SAFE_INTEGER / variable.values.length)) {
      throw new Error('决策表组合数超过安全整数范围。');
    }
    totalCombinations *= variable.values.length;
  }
  if (totalCombinations > maximumCombinations) {
    throw new Error(`决策表组合数为 ${totalCombinations.toLocaleString('zh-CN')}，超过上限 ${maximumCombinations.toLocaleString('zh-CN')}。`);
  }
  return totalCombinations;
}

function yieldDecisionTableMacroTask(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export function cartesianProduct(variables: readonly DecisionTableVariable[]): Array<Record<string, number>> {
  return variables.reduce<Array<Record<string, number>>>((rows, variable) => rows.length
    ? rows.flatMap((row) => variable.values.map((value) => ({ ...row, [variable.id]: value })))
    : variable.values.map((value) => ({ [variable.id]: value })), []);
}
