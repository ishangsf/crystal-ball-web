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

export type DecisionTableEvaluator = (values: Record<string, number>) => Record<string, number>;

/** Generate the inclusive values represented by a decision variable range. */
export function generateDecisionValues(lower: number, upper: number, step: number): number[] {
  if (!Number.isFinite(lower) || !Number.isFinite(upper)) throw new Error('决策变量上下限必须是有限数值。');
  if (lower > upper) throw new Error('决策变量下限不能大于上限。');
  if (!Number.isFinite(step) || step <= 0) throw new Error('决策变量步长必须是大于 0 的有限数值。');
  const span = upper - lower;
  const count = Math.floor(span / step + 1e-10) + 1;
  if (!Number.isSafeInteger(count) || count > 10_000) throw new Error('决策变量取值数量超过 10,000。');
  const values = Array.from({ length: count }, (_, index) => {
    const value = lower + index * step;
    return Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(14));
  });
  if (values.length === 0) return [lower];
  const last = values[values.length - 1];
  if (Math.abs(last - upper) <= Math.max(1, Math.abs(upper)) * 1e-10) values[values.length - 1] = upper;
  return values;
}

export function analyzeDecisionTable(
  definition: DecisionTableDefinition,
  evaluate: DecisionTableEvaluator,
  options: { maximumCombinations?: number } = {},
): DecisionTableResult {
  validateDefinition(definition);
  const maximumCombinations = options.maximumCombinations ?? 10_000;
  if (!Number.isSafeInteger(maximumCombinations) || maximumCombinations < 1) throw new Error('决策表最大组合数必须是大于 0 的安全整数。');
  const totalCombinations = definition.variables.reduce((total, variable) => total * variable.values.length, 1);
  if (!Number.isSafeInteger(totalCombinations) || totalCombinations > maximumCombinations) {
    throw new Error(`决策表组合数为 ${totalCombinations.toLocaleString('zh-CN')}，超过上限 ${maximumCombinations.toLocaleString('zh-CN')}。`);
  }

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

function cartesianProduct(variables: readonly DecisionTableVariable[]): Array<Record<string, number>> {
  return variables.reduce<Array<Record<string, number>>>((rows, variable) => rows.length
    ? rows.flatMap((row) => variable.values.map((value) => ({ ...row, [variable.id]: value })))
    : variable.values.map((value) => ({ [variable.id]: value })), []);
}
