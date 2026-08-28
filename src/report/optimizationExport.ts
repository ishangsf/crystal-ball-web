import {
  OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION,
  OPTIMIZATION_GRID_ALGORITHM_VERSION,
  createAdaptivePolicy,
  OPTIMIZATION_RESULT_VERSION,
  validateOptimizationDefinition,
  type OptimizationConstraint,
  type OptimizationEvaluation,
  type OptimizationObjective,
  type OptimizationResult,
} from '../engine/optimization';

export type OptimizationExportInput = {
  result: OptimizationResult;
  workbookName: string;
};

export type OptimizationExport = {
  baseName: string;
  csvFileName: string;
  htmlFileName: string;
  csv: string;
  html: string;
};

type Row = [section: string, object: string, field: string, value: string];

/**
 * Builds a product-owned deterministic grid/adaptive audit export. This module
 * never labels the result as Oracle or OptQuest output.
 */
export function generateOptimizationExport(input: OptimizationExportInput): OptimizationExport {
  assertCompletedOptimizationResult(input.result);
  const workbookName = requireText(input.workbookName, '来源工作簿名称不能为空。');
  const rows = buildRows(input.result, workbookName);
  const baseName = safeOptimizationExportBaseName(workbookName, input.result.optimizationRunId);
  return {
    baseName,
    csvFileName: `${baseName}.csv`,
    htmlFileName: `${baseName}.html`,
    csv: `\uFEFF${rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}\r\n`,
    html: buildHtml(input.result, workbookName, rows),
  };
}

/** Stable, filesystem-safe base name derived only from the declared source and run id. */
export function safeOptimizationExportBaseName(workbookName: string, optimizationRunId: string): string {
  const workbook = safeSegment(workbookName, '工作簿');
  const run = safeSegment(optimizationRunId, 'optimization-run');
  return `${workbook}-自主优化审计-${run}`.slice(0, 160);
}

/** Throws Chinese diagnostics rather than exporting a partial or incoherent optimization result. */
export function assertCompletedOptimizationResult(result: OptimizationResult): void {
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('优化结果必须是对象。');
  if (result.resultVersion !== OPTIMIZATION_RESULT_VERSION) throw new Error(`优化结果版本必须为 ${OPTIMIZATION_RESULT_VERSION}。`);
  requireText(result.optimizationRunId, '优化运行标识不能为空。');
  requireText(result.sourceModelId, '优化结果缺少来源模型标识。');
  requireText(result.sourceModelName, '优化结果缺少来源模型名称。');
  requireText(result.modelHash, '优化结果缺少模型哈希。');
  if (!/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash)) throw new Error('优化结果模型哈希格式无效。');
  if (!/^optimization-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(result.optimizationRunId)) throw new Error('优化运行标识格式无效。');
  requireText(result.engineVersion, '优化结果缺少引擎版本。');
  if (typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))) throw new Error('优化结果生成时间无效。');
  if (result.randomness !== 'none') throw new Error('优化导出仅接受无随机性的自主确定性结果。');
  if (result.stopped) throw new Error('优化已取消或停止，不能导出为完成结果。');
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((item) => typeof item !== 'string')) throw new Error('优化诊断必须是文本数组。');

  const configuration = result.configuration;
  const adaptive = configuration?.algorithm === 'deterministic-adaptive';
  try {
    validateOptimizationDefinition(result.definition, adaptive ? 'deterministic-adaptive' : 'deterministic-grid');
  } catch (error) {
    throw Object.assign(new Error(`优化定义无效：${error instanceof Error ? error.message : '未知错误。'}`), { cause: error });
  }
  const variableIds = result.definition.variables.map((item) => item.id);
  const objectives = effectiveObjectives(result);
  const expectedTotal = countDefinitionCombinations(result, adaptive);
  const hasContinuous = result.definition.variables.some((variable) => variable.range && variable.range.step === undefined);
  if (!configuration || (configuration.algorithm !== 'deterministic-grid' && configuration.algorithm !== 'deterministic-adaptive')) throw new Error('优化结果算法无效。');
  const expectedAlgorithmVersion = adaptive ? OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION : OPTIMIZATION_GRID_ALGORITHM_VERSION;
  const expectedOrder = adaptive ? 'deterministic-anchor-low-discrepancy-refinement' : 'cartesian-model-order';
  if (configuration.algorithmVersion !== expectedAlgorithmVersion || configuration.evaluationOrder !== expectedOrder) throw new Error('优化结果算法版本或评估顺序不一致。');
  if (adaptive) assertAdaptivePolicy(configuration.adaptivePolicy, configuration.maximumEvaluations, result.definition.variables.length);
  else if (configuration.adaptivePolicy !== undefined) throw new Error('网格结果不得携带 adaptivePolicy。');
  if (result.searchSpaceSize !== (adaptive && hasContinuous ? null : expectedTotal)) throw new Error('优化结果 searchSpaceSize 不一致。');
  if (result.exhaustive !== !adaptive) throw new Error('优化结果 exhaustive 声明不一致。');
  const successfulTermination = adaptive
    ? result.terminationReason === 'evaluation-budget-reached' || result.terminationReason === 'converged' || result.terminationReason === 'exhausted-search-space'
    : result.terminationReason === 'exhausted-search-space';
  if (!successfulTermination) throw new Error('取消、错误或非法终态不能导出为成功结果。');
  if (result.terminationReason === 'evaluation-budget-reached' && result.evaluatedCombinations !== configuration.maximumEvaluations) throw new Error('预算终态的已评估数量必须等于 maximumEvaluations。');
  if (result.terminationReason === 'exhausted-search-space' && (result.searchSpaceSize === null || result.evaluatedCombinations !== result.searchSpaceSize)) throw new Error('优化尚未完成全部组合评估；空间耗尽终态的已评估数量必须等于有限搜索空间规模。');
  if (result.terminationReason === 'converged' && (!adaptive || result.evaluatedCombinations >= configuration.maximumEvaluations)) throw new Error('收敛终态必须来自 adaptive 且尚未达到评估预算。');
  if (!Number.isSafeInteger(result.totalCombinations) || result.totalCombinations !== (expectedTotal ?? configuration.maximumEvaluations)) {
    throw new Error('优化组合总数与决策变量配置不一致。');
  }
  if (!Number.isSafeInteger(result.evaluatedCombinations) || result.evaluatedCombinations < 0 || result.evaluatedCombinations > result.totalCombinations || (!adaptive && result.evaluatedCombinations !== result.totalCombinations)) {
    throw new Error('优化尚未完成全部组合评估，不能导出。');
  }
  if (!Array.isArray(result.evaluations) || result.evaluations.length !== result.evaluatedCombinations) {
    throw new Error('优化评估明细数量与已评估组合数不一致。');
  }
  if (!Number.isSafeInteger(configuration.maximumEvaluations) || configuration.maximumEvaluations < result.evaluatedCombinations) {
    throw new Error('优化最大评估次数与结果组合数不一致。');
  }
  if (!Array.isArray(configuration.variableOrder) || configuration.variableOrder.length !== variableIds.length || configuration.variableOrder.some((id, index) => id !== variableIds[index])) {
    throw new Error('优化变量顺序与定义不一致。');
  }
  if (!Number.isSafeInteger(configuration.objectiveCount) || configuration.objectiveCount !== objectives.length) {
    throw new Error('优化目标数量与定义不一致。');
  }

  let feasibleCount = 0;
  const evaluationKeys = new Set<string>();
  for (let index = 0; index < result.evaluations.length; index += 1) {
    const evaluation = result.evaluations[index]!;
    assertEvaluation(evaluation, variableIds, objectives.length, `第 ${index + 1} 组评估`, result.definition.constraints, adaptive, index);
    const key = evaluationKey(evaluation);
    if (evaluationKeys.has(key)) throw new Error(`第 ${index + 1} 组评估与另一组评估重复，无法确认审计来源。`);
    evaluationKeys.add(key);
    if (evaluation.feasible) feasibleCount += 1;
  }
  if (!Number.isSafeInteger(result.feasibleCombinations) || result.feasibleCombinations !== feasibleCount) {
    throw new Error('可行组合数与评估明细不一致。');
  }
  if (feasibleCount === 0) {
    if (result.best !== null || result.paretoFrontier.length !== 0) throw new Error('无可行组合时不得提供最优解或 Pareto 前沿。');
    return;
  }
  if (!result.best) throw new Error('存在可行组合但缺少最优解。');
  assertEvaluation(result.best, variableIds, objectives.length, '最优解', result.definition.constraints, adaptive);
  const bestSource = Number.isSafeInteger(result.best.evaluationIndex) ? result.evaluations[result.best.evaluationIndex as number] : undefined;
  if (!result.best.feasible || !evaluationKeys.has(evaluationKey(result.best)) || !bestSource || evaluationKey(bestSource) !== evaluationKey(result.best)) throw new Error('最优解不是同一运行中的可行评估。');
  if (!Array.isArray(result.paretoFrontier) || result.paretoFrontier.length === 0) throw new Error('存在可行组合但缺少 Pareto 前沿。');
  const frontierKeys = new Set<string>();
  const frontierIndexes = new Set<number>();
  for (let index = 0; index < result.paretoFrontier.length; index += 1) {
    const evaluation = result.paretoFrontier[index]!;
    assertEvaluation(evaluation, variableIds, objectives.length, `Pareto 前沿第 ${index + 1} 组`, result.definition.constraints, adaptive);
    const key = evaluationKey(evaluation);
    const source = Number.isSafeInteger(evaluation.evaluationIndex) ? result.evaluations[evaluation.evaluationIndex as number] : undefined;
    if (!evaluation.feasible || !evaluationKeys.has(key) || !source || evaluationKey(source) !== key || frontierIndexes.has(evaluation.evaluationIndex as number)) throw new Error('Pareto 前沿包含非同源或不可行评估。');
    if (frontierKeys.has(key)) throw new Error('Pareto 前沿包含重复评估。');
    frontierKeys.add(key);
    if (Number.isSafeInteger(evaluation.evaluationIndex)) frontierIndexes.add(evaluation.evaluationIndex as number);
  }
}

function buildRows(result: OptimizationResult, workbookName: string): Row[] {
  const adaptive = result.configuration.algorithm === 'deterministic-adaptive';
  const rows: Row[] = [
    ['优化运行', '自主优化结果', '结果说明', adaptive ? '产品自主确定性 adaptive 搜索审计结果；非穷举、非全局最优，不是 Oracle 或 OptQuest 结果。' : '产品自主确定性网格搜索审计结果，不是 Oracle 或 OptQuest 结果。'],
    ['优化运行', '来源', '工作簿名称', workbookName],
    ['优化运行', '来源', '模型标识', result.sourceModelId],
    ['优化运行', '来源', '模型名称', result.sourceModelName],
    ['优化运行', '来源', '模型哈希', result.modelHash],
    ['优化运行', '谱系', '优化运行标识', result.optimizationRunId],
    ['优化运行', '谱系', '结果版本', result.resultVersion],
    ['优化运行', '谱系', '引擎版本', result.engineVersion],
    ['优化运行', '谱系', '生成时间', result.createdAt],
    ['优化运行', '算法', '算法', result.configuration.algorithm],
    ['优化运行', '算法', '随机性', '无随机性'],
    ['优化运行', '算法', '评估顺序', result.configuration.evaluationOrder],
    ['优化运行', '算法', '算法版本', result.configuration.algorithmVersion],
    ['优化运行', '算法', 'adaptive policy', result.configuration.adaptivePolicy ? JSON.stringify(result.configuration.adaptivePolicy) : '不适用'],
    ['优化运行', '终态', '停止原因', result.terminationReason],
    ['优化运行', '终态', '搜索空间规模', result.searchSpaceSize === null ? '非有限连续空间' : String(result.searchSpaceSize)],
    ['优化运行', '终态', '是否穷举', result.exhaustive ? '是' : '否（非穷举）'],
    ['优化运行', '配置', '最大评估次数', String(result.configuration.maximumEvaluations)],
    ['优化运行', '配置', '变量顺序', result.configuration.variableOrder.join(' → ')],
    ['优化运行', '配置', '目标数量', String(result.configuration.objectiveCount)],
    ['优化运行', '计数', '组合总数', String(result.totalCombinations)],
    ['优化运行', '计数', '已评估组合数', String(result.evaluatedCombinations)],
    ['优化运行', '计数', '可行组合数', String(result.feasibleCombinations)],
  ];
  for (const diagnostic of result.diagnostics) rows.push(['优化诊断', '运行诊断', '诊断', diagnostic]);
  for (const variable of result.definition.variables) {
    rows.push(['优化配置', variable.name, '变量标识', variable.id]);
    if (variable.values) rows.push(['优化配置', variable.name, '离散取值', variable.values.join(' | ')]);
    if (variable.range) rows.push(['优化配置', variable.name, '范围', variable.range.step === undefined ? `${variable.range.lower} 至 ${variable.range.upper}（连续）` : `${variable.range.lower} 至 ${variable.range.upper}，步长 ${variable.range.step}`]);
  }
  for (const [index, objective] of effectiveObjectives(result).entries()) {
    rows.push(['优化配置', `目标 ${index + 1}`, '预测标识', objective.forecastId]);
    rows.push(['优化配置', `目标 ${index + 1}`, '方向', objective.direction]);
    if (objective.targetValue !== undefined) rows.push(['优化配置', `目标 ${index + 1}`, '目标值', String(objective.targetValue)]);
  }
  for (const [index, constraint] of result.definition.constraints.entries()) {
    rows.push(['优化配置', `约束 ${index + 1}`, '预测标识', constraint.forecastId]);
    rows.push(['优化配置', `约束 ${index + 1}`, '运算符', constraint.operator]);
    rows.push(['优化配置', `约束 ${index + 1}`, '下限或限制值', String(constraint.value)]);
    if (constraint.upperValue !== undefined) rows.push(['优化配置', `约束 ${index + 1}`, '上限', String(constraint.upperValue)]);
  }
  for (const [index, evaluation] of result.evaluations.entries()) appendEvaluationRows(rows, '评估明细', `第 ${index + 1} 组`, evaluation);
  if (result.best) appendEvaluationRows(rows, '最优解', '最优可行组合', result.best);
  else rows.push(['最优解', '最优可行组合', '状态', '无可行组合；未生成最优解。']);
  if (result.paretoFrontier.length) {
    for (const [index, evaluation] of result.paretoFrontier.entries()) appendEvaluationRows(rows, 'Pareto 前沿', `第 ${index + 1} 组`, evaluation);
  } else {
    rows.push(['Pareto 前沿', 'Pareto 前沿', '状态', '无可行组合；未生成 Pareto 前沿。']);
  }
  return rows;
}

function appendEvaluationRows(rows: Row[], section: string, name: string, evaluation: OptimizationEvaluation) {
  rows.push(['评估来源', `${section} / ${name}`, 'evaluationIndex', String(evaluation.evaluationIndex)]);
  rows.push(['评估来源', `${section} / ${name}`, '评估阶段', evaluation.phase ?? '未知']);
  if (evaluation.totalViolation !== undefined) rows.push(['评估来源', `${section} / ${name}`, 'totalViolation', String(evaluation.totalViolation)]);
  rows.push([section, name, '可行', evaluation.feasible ? '是' : '否']);
  rows.push([section, name, '主目标值', String(evaluation.objectiveValue)]);
  evaluation.objectiveValues.forEach((value, index) => rows.push([section, name, `目标值 ${index + 1}`, String(value)]));
  Object.entries(evaluation.values).sort(([left], [right]) => left.localeCompare(right, 'en-US')).forEach(([id, value]) => rows.push([section, name, `决策变量 ${id}`, String(value)]));
  Object.entries(evaluation.forecasts).sort(([left], [right]) => left.localeCompare(right, 'en-US')).forEach(([id, value]) => rows.push([section, name, `预测 ${id}`, String(value)]));
  if (evaluation.violations.length) evaluation.violations.forEach((value, index) => rows.push([section, name, `约束诊断 ${index + 1}`, value]));
}

function buildHtml(result: OptimizationResult, workbookName: string, rows: Row[]) {
  const title = `${workbookName} - 自主优化审计报告`;
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
  const notice = result.configuration.algorithm === 'deterministic-adaptive' ? '本报告仅包含产品自主确定性 adaptive 搜索的已完成审计数据；非穷举、非全局最优，不是 Oracle 或 OptQuest 结果。' : '本报告仅包含产品自主确定性网格搜索的已完成审计数据，不是 Oracle 或 OptQuest 结果。';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:14px/1.5 Arial,sans-serif;color:#1f2933;margin:28px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:6px 8px;vertical-align:top;text-align:left}th{background:#edf2f7}.notice{padding:10px 12px;background:#fff7ed;border-left:4px solid #d97706}</style></head><body><h1>${escapeHtml(title)}</h1><p class="notice">${escapeHtml(notice)}</p><p><strong>优化运行标识：</strong>${escapeHtml(result.optimizationRunId)}<br><strong>模型来源/哈希：</strong>${escapeHtml(result.sourceModelName)} (${escapeHtml(result.sourceModelId)}) / ${escapeHtml(result.modelHash)}<br><strong>引擎/结果版本：</strong>${escapeHtml(result.engineVersion)} / ${escapeHtml(result.resultVersion)}<br><strong>生成时间：</strong>${escapeHtml(result.createdAt)}<br><strong>算法/随机性：</strong>${escapeHtml(result.configuration.algorithm)} / 无随机性</p><table><thead><tr><th>章节</th><th>对象</th><th>字段</th><th>值</th></tr></thead><tbody>${body}</tbody></table></body></html>`;
}

function assertEvaluation(evaluation: OptimizationEvaluation, variableIds: readonly string[], objectiveCount: number, label: string, constraints: OptimizationConstraint[], adaptive: boolean, expectedIndex?: number) {
  if (!evaluation || typeof evaluation !== 'object' || Array.isArray(evaluation)) throw new Error(`${label}不是对象。`);
  if (typeof evaluation.feasible !== 'boolean') throw new Error(`${label}的可行状态无效。`);
  if (!Number.isFinite(evaluation.objectiveValue)) throw new Error(`${label}的主目标值必须是有限数值。`);
  if (!Array.isArray(evaluation.objectiveValues) || evaluation.objectiveValues.length !== objectiveCount || evaluation.objectiveValues.some((value) => !Number.isFinite(value))) throw new Error(`${label}的目标值不完整或包含非有限数值。`);
  if (evaluation.objectiveValues[0] !== evaluation.objectiveValue) throw new Error(`${label}的主目标值与第一个目标值不一致。`);
  assertFiniteRecord(evaluation.values, `${label}的决策变量`);
  assertFiniteRecord(evaluation.forecasts, `${label}的预测`);
  const valueIds = Object.keys(evaluation.values).sort();
  if (valueIds.length !== variableIds.length || valueIds.some((id, index) => id !== [...variableIds].sort()[index])) throw new Error(`${label}的决策变量集合与定义不一致。`);
  if (!Array.isArray(evaluation.violations) || evaluation.violations.some((item) => typeof item !== 'string')) throw new Error(`${label}的约束诊断无效。`);
  if (evaluation.feasible && evaluation.violations.length) throw new Error(`${label}标记为可行但仍包含约束诊断。`);
  if (!Number.isSafeInteger(evaluation.evaluationIndex) || (expectedIndex !== undefined && evaluation.evaluationIndex !== expectedIndex)) throw new Error(`${label}的 evaluationIndex 无效。`);
  if (!['anchor', 'exploration', 'refinement', 'exhaustive-fill'].includes(evaluation.phase ?? '') || (!adaptive && evaluation.phase !== 'exhaustive-fill')) throw new Error(`${label}的评估阶段无效。`);
  if (!Array.isArray(evaluation.constraintDetails) || evaluation.constraintDetails.length !== constraints.length) throw new Error(`${label}的约束明细不完整。`);
  let totalViolation = 0;
  evaluation.constraintDetails.forEach((detail, index) => {
    const constraint = constraints[index]!;
    if (detail.forecastId !== constraint.forecastId || detail.operator !== constraint.operator || detail.value !== constraint.value || detail.upperValue !== constraint.upperValue) throw new Error(`${label}的约束明细与定义不一致。`);
    const expected = buildConstraintDetail(constraint, evaluation.forecasts);
    if (detail.actualValue !== expected.actualValue || detail.satisfied !== expected.satisfied || detail.violation !== expected.violation) throw new Error(`${label}的约束明细计算不一致。`);
    totalViolation = Math.min(Number.MAX_VALUE, totalViolation + detail.violation);
  });
  if (!Number.isFinite(evaluation.totalViolation) || evaluation.totalViolation !== totalViolation) throw new Error(`${label}的 totalViolation 无效。`);
}

function assertAdaptivePolicy(policy: OptimizationResult['configuration']['adaptivePolicy'], maximumEvaluations: number, dimensionCount: number): void {
  if (!policy || !Number.isFinite(policy.explorationQuota) || policy.explorationQuota <= 0 || policy.explorationQuota > 1 || !Number.isSafeInteger(policy.startCount) || policy.startCount < 1 || !Number.isFinite(policy.initialRefinementScale) || policy.initialRefinementScale <= 0 || !Number.isFinite(policy.shrinkFactor) || policy.shrinkFactor <= 0 || policy.shrinkFactor >= 1 || !Number.isFinite(policy.minimumScale) || policy.minimumScale <= 0 || policy.minimumScale > policy.initialRefinementScale || !Number.isFinite(policy.improvementTolerance) || policy.improvementTolerance < 0) throw new Error('adaptivePolicy 无效。');
  const expected = createAdaptivePolicy(maximumEvaluations, dimensionCount);
  if (Object.keys(expected).some((key) => policy[key as keyof typeof expected] !== expected[key as keyof typeof expected])) throw new Error('adaptivePolicy 版本策略不一致。');
}

function buildConstraintDetail(constraint: OptimizationConstraint, forecasts: Record<string, number>) {
  const actual = forecasts[constraint.forecastId];
  const actualValue = Number.isFinite(actual) ? actual : null;
  const violation = actualValue === null ? Number.MAX_VALUE : constraintViolationAmount(constraint, actualValue);
  return { forecastId: constraint.forecastId, operator: constraint.operator, actualValue, value: constraint.value, ...(constraint.upperValue === undefined ? {} : { upperValue: constraint.upperValue }), satisfied: violation <= 1e-10, violation };
}

function constraintViolationAmount(constraint: OptimizationConstraint, value: number): number {
  if (constraint.operator === 'less-than-or-equal') return Math.max(0, value - constraint.value);
  if (constraint.operator === 'greater-than-or-equal') return Math.max(0, constraint.value - value);
  if (constraint.operator === 'equal') return Math.abs(value - constraint.value);
  return Math.max(0, constraint.value - value, value - Number(constraint.upperValue));
}

function assertFiniteRecord(value: unknown, label: string): asserts value is Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.entries(value).some(([key, entry]) => !key.trim() || !Number.isFinite(entry))) {
    throw new Error(`${label}必须是键名非空且值为有限数值的对象。`);
  }
}

function effectiveObjectives(result: OptimizationResult): OptimizationObjective[] {
  const objectives = [result.definition.objective];
  for (const candidate of result.definition.objectives ?? []) {
    if (!objectives.some((item) => item.forecastId === candidate.forecastId && item.direction === candidate.direction && item.targetValue === candidate.targetValue)) objectives.push(candidate);
  }
  return objectives;
}

function countDefinitionCombinations(result: OptimizationResult, adaptive: boolean) {
  let total = 1;
  for (const variable of result.definition.variables) {
    if (!variable.values && variable.range?.step === undefined) {
      if (adaptive) return null;
      throw new Error('网格结果不能包含无步长连续范围。');
    }
    const count = variable.values ? variable.values.length : rangeCount(variable.range!.lower, variable.range!.upper, variable.range!.step!);
    if (!Number.isSafeInteger(count) || count < 1 || total > Math.floor(Number.MAX_SAFE_INTEGER / count)) throw new Error('优化变量组合数超过安全整数范围。');
    total *= count;
  }
  return total;
}

function rangeCount(lower: number, upper: number, step: number) {
  const scale = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(step));
  const rawStepCount = (upper / scale - lower / scale) / (step / scale);
  const rounded = Math.round(rawStepCount);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(rawStepCount)) * 32;
  return (Math.abs(rawStepCount - rounded) <= tolerance ? rounded : Math.floor(rawStepCount)) + 1;
}

function evaluationKey(evaluation: OptimizationEvaluation) {
  return JSON.stringify({ values: stableRecord(evaluation.values), forecasts: stableRecord(evaluation.forecasts), objectiveValue: evaluation.objectiveValue, objectiveValues: evaluation.objectiveValues, feasible: evaluation.feasible, violations: evaluation.violations });
}

function stableRecord(record: Record<string, number>) {
  return Object.fromEntries(Object.entries(record).sort(([left], [right]) => left.localeCompare(right, 'en-US')));
}

function requireText(value: unknown, message: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(message);
  return value.trim();
}

function safeSegment(value: string, fallback: string) {
  const normalized = value.normalize('NFKC')
    .split('')
    .map((character) => character < ' ' || /[<>:"/\\|?*]/.test(character) ? '-' : character)
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  return (normalized || fallback).slice(0, 80);
}

function escapeCsv(value: string) {
  const guarded = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
