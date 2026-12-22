import {
  forecastMultipleLinearRegression,
  forecastTimeSeries,
  type MultipleLinearRegressionResult,
  type PredictorResult,
  type TimeSeriesDefinition,
  type TimeSeriesResult,
} from '../engine/timeSeries';
import { parseCellRange } from '../model/rangeData';

export type PredictorAudit = {
  status: 'current' | 'invalid';
  diagnostic: string;
  result?: PredictorResult;
};

const TIME_SERIES_METHODS = new Set(['naive', 'moving-average', 'linear-trend', 'holt', 'seasonal-naive', 'arima', 'seasonal-arima', 'single-exponential', 'double-moving-average', 'holt-winters-additive', 'holt-winters-multiplicative', 'damped-trend']);

export function auditPredictorResult(value: unknown): PredictorAudit {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid('预测结果不是有效的 PredictorResult 对象。');
  if (!isJsonSafeFinite(value)) errors.push('结果包含 NaN、Infinity 或其他非 JSON 安全值。');
  const result = value as Partial<PredictorResult>;
  validateLineage(result, errors);
  if (!result.definition || typeof result.definition !== 'object' || Array.isArray(result.definition)) errors.push('缺少有效的预测定义。');
  if (!result.source || typeof result.source !== 'object' || Array.isArray(result.source)) errors.push('缺少有效的来源身份。');
  if (result.definition && result.source && typeof result.definition === 'object' && typeof result.source === 'object') {
    validateSource(result.source, result.definition, errors);
  }

  const isRegression = result.selectedMethod === 'multiple-linear-regression'
    || isMultipleLinearRegressionDefinition(result.definition);
  if (isRegression) validateRegression(result, errors);
  else validateTimeSeries(result, errors);
  if (errors.length) return invalid(`预测结果无效或已失效：${errors.join('；')}`);

  try {
    const expected = recompute(result);
    if (expected.modelHash !== result.modelHash) errors.push('modelHash 与预测定义重算结果不一致。');
    errors.push(...compareResults(result, expected));
  } catch (error) {
    errors.push(`预测结果无法由定义重算：${error instanceof Error ? error.message : '未知错误。'}`);
  }
  return errors.length ? invalid(`预测结果无效或已失效：${errors.join('；')}`) : { status: 'current', diagnostic: 'Predictor 结果结构、来源身份、谱系和自主算法重算均通过审计。', result: result as PredictorResult };
}

function invalid(diagnostic: string): PredictorAudit {
  return { status: 'invalid', diagnostic };
}

function validateLineage(result: Partial<PredictorResult>, errors: string[]): void {
  if (!isNonBlankText(result.runId) || !/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(result.runId ?? '')) errors.push('runId 格式无效。');
  if (!isNonBlankText(result.modelHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash ?? '')) errors.push('modelHash 格式无效。');
  if (result.resultVersion !== '1.0.0') errors.push('resultVersion 必须为 1.0.0。');
  if (result.engineVersion !== '0.2.0') errors.push('engineVersion 必须为 0.2.0。');
  if (!isNonBlankText(result.createdAt) || Number.isNaN(Date.parse(result.createdAt ?? ''))) errors.push('createdAt 必须是有效时间戳。');
}

function validateSource(sourceValue: unknown, definitionValue: unknown, errors: string[]): void {
  const source = sourceValue as NonNullable<TimeSeriesResult['source']>;
  const definition = definitionValue as Partial<TimeSeriesResult['definition'] & MultipleLinearRegressionResult['definition']>;
  if (!isNonBlankText(source.workbookId)) errors.push('来源 workbookId 缺失。');
  if (!isNonBlankText(source.sheet)) errors.push('来源工作表缺失。');
  if (!isNonBlankText(source.range)) errors.push('来源区域缺失。');
  if (!isNonBlankText(source.seriesId)) errors.push('来源 seriesId 缺失。');
  const parsed = parseCellRange(source.range ?? '');
  if (!parsed || parsed.sheet !== source.sheet) errors.push('来源区域格式无效或与工作表不一致。');
  if (source.unit !== undefined && !isNonBlankText(source.unit)) errors.push('来源 unit 无效。');
  if (source.periodLabels !== undefined && (!Array.isArray(source.periodLabels) || source.periodLabels.some((label) => !isNonBlankText(label)))) errors.push('来源 periodLabels 必须是非空文本数组。');
  const definitionSource = definition.source;
  if (!definitionSource || !sameSourceFields(definitionSource, source)) errors.push('definition.source 与结果 source 不一致。');
  if (source.periodLabels !== undefined && Array.isArray(source.periodLabels)) {
    const observationCount = isMultipleLinearRegressionDefinition(definition)
      ? definition.dependent?.values?.length
      : definition.values?.length;
    if (observationCount !== undefined && source.periodLabels.length !== observationCount) errors.push('来源 periodLabels 与观测数量不一致。');
  }
}

function validateTimeSeries(result: Partial<PredictorResult>, errors: string[]): void {
  if (!result.definition || !isTimeSeriesDefinition(result.definition)) {
    errors.push('时间序列定义无效。');
    return;
  }
  const definition = result.definition;
  validateHoltDefinition(definition, errors);
  if (!isNonBlankText(definition.id) || !isNonBlankText(definition.name)) errors.push('时间序列定义标识或名称缺失。');
  if (!Array.isArray(definition.values) || definition.values.length < 3 || definition.values.some((value) => !Number.isFinite(value))) errors.push('历史观测必须至少包含 3 个有限数值。');
  if (!Number.isSafeInteger(definition.horizon) || definition.horizon < 1 || definition.horizon > 1000) errors.push('预测周期无效。');
  if (!TIME_SERIES_METHODS.has(result.selectedMethod ?? '')) errors.push('选定预测方法无效。');
  if (!Number.isFinite(result.confidenceLevel) || (result.confidenceLevel ?? 0) <= 0 || (result.confidenceLevel ?? 1) >= 1 || result.confidenceLevel !== (definition.confidenceLevel ?? 0.95)) errors.push('置信水平与定义不一致。');
  const observations = definition.values.length;
  if (!Array.isArray(result.fittedValues) || result.fittedValues.length !== observations || result.fittedValues.some((value) => !Number.isFinite(value))) errors.push('fittedValues 缺失、长度不一致或包含非有限值。');
  if (!Array.isArray(result.residuals) || result.residuals.length !== observations || result.residuals.some((value) => !Number.isFinite(value))) errors.push('residuals 缺失、长度不一致或包含非有限值。');
  // 时间序列回测会按模型热身期缩短有效观测数；具体值由自主重算结果校验。
  validateMetrics(result.metrics, observations, errors, false);
  validateForecasts(result.forecasts, observations, definition.horizon, errors, '未来预测');
  if (typeof result.seasonalDetected !== 'boolean') errors.push('seasonalDetected 必须是布尔值。');
  if (result.seriesId !== undefined && result.seriesId !== result.source?.seriesId) errors.push('顶层 seriesId 与来源 seriesId 不一致。');
  validateHoltModel(result as Partial<TimeSeriesResult>, errors);
}

function validateHoltDefinition(definition: TimeSeriesDefinition, errors: string[]): void {
  if (definition.holtParameters === undefined) return;
  if (definition.method !== 'holt') errors.push('固定 Holt 参数只能用于显式 Holt 方法；auto 不得携带固定参数。');
  else if (!Number.isFinite(definition.holtParameters.alpha) || !Number.isFinite(definition.holtParameters.beta)
    || definition.holtParameters.alpha < 0 || definition.holtParameters.alpha > 1
    || definition.holtParameters.beta < 0 || definition.holtParameters.beta > 1) errors.push('固定 Holt 参数 alpha/beta 必须是 0 到 1 之间的有限数值。');
}

function validateHoltModel(result: Partial<TimeSeriesResult>, errors: string[]): void {
  const model = result.holtModel;
  if (result.selectedMethod !== 'holt') {
    if (model !== undefined) errors.push('非 Holt 结果不得携带 holtModel。');
    return;
  }
  if (!model || !Number.isFinite(model.alpha) || !Number.isFinite(model.beta)
    || model.alpha < 0 || model.alpha > 1 || model.beta < 0 || model.beta > 1
    || (model.parameterSource !== 'fixed' && model.parameterSource !== 'estimated')
    || (model.estimation !== 'fixed-parameters' && model.estimation !== 'least-squares')) {
    errors.push('Holt 结果必须包含有效的 alpha、beta、parameterSource 和 estimation。');
    return;
  }
  const fixed = result.definition?.holtParameters;
  if ((fixed !== undefined) !== (model.parameterSource === 'fixed')) errors.push('Holt parameterSource 与定义中的固定参数不一致。');
  if (fixed !== undefined && (model.alpha !== fixed.alpha || model.beta !== fixed.beta || model.estimation !== 'fixed-parameters')) errors.push('Holt 固定参数诊断与定义不一致。');
  if (fixed === undefined && model.estimation !== 'least-squares') errors.push('Holt 自主估计必须标记 estimation=least-squares。');
}

function validateRegression(result: Partial<PredictorResult>, errors: string[]): void {
  if (!result.definition || !isMultipleLinearRegressionDefinition(result.definition)) {
    errors.push('多元回归定义无效。');
    return;
  }
  const definition = result.definition;
  const observations = definition.dependent.values.length;
  const parameterCount = definition.predictors.length + (definition.includeIntercept === false ? 0 : 1);
  if (!isNonBlankText(definition.id) || !isNonBlankText(definition.name)) errors.push('回归定义标识或名称缺失。');
  if (!Number.isSafeInteger(definition.horizon) || definition.horizon < 1 || definition.horizon > 1000) errors.push('预测周期无效。');
  if (observations <= parameterCount) errors.push('回归观测数必须大于参数数量。');
  if (!Array.isArray(definition.dependent.values) || definition.dependent.values.some((value) => !Number.isFinite(value))) errors.push('回归因变量必须全部为有限值。');
  const ids = new Set<string>();
  for (const predictor of definition.predictors) {
    if (!isNonBlankText(predictor.id) || !isNonBlankText(predictor.name) || ids.has(predictor.id)) errors.push('回归自变量标识、名称缺失或重复。');
    ids.add(predictor.id);
    if (!Array.isArray(predictor.values) || predictor.values.length !== observations || predictor.values.some((value) => !Number.isFinite(value))) errors.push(`回归自变量“${predictor.id}”观测值无效。`);
    if (predictor.futureValues !== undefined && (!Array.isArray(predictor.futureValues) || predictor.futureValues.length !== definition.horizon || predictor.futureValues.some((value) => !Number.isFinite(value)))) errors.push(`回归自变量“${predictor.id}”未来值无效。`);
  }
  if (result.seriesId !== undefined && result.seriesId !== result.source?.seriesId) errors.push('顶层 seriesId 与来源 seriesId 不一致。');
  if (!Number.isFinite(result.confidenceLevel) || (result.confidenceLevel ?? 0) <= 0 || (result.confidenceLevel ?? 1) >= 1 || result.confidenceLevel !== (definition.confidenceLevel ?? 0.95)) errors.push('回归置信水平与定义不一致。');
  const regression = result as Partial<MultipleLinearRegressionResult>;
  if (!Array.isArray(regression.coefficients) || regression.coefficients.length !== parameterCount) errors.push('回归系数数量无效。');
  else for (const coefficient of regression.coefficients) {
    if (!isNonBlankText(coefficient.predictorId) || !isNonBlankText(coefficient.predictorName) || !Number.isFinite(coefficient.value) || !Number.isFinite(coefficient.standardError) || !Number.isFinite(coefficient.tStatistic)) errors.push('回归系数包含无效值。');
  }
  if (!Array.isArray(regression.fittedValues) || regression.fittedValues.length !== observations || regression.fittedValues.some((value) => !Number.isFinite(value))) errors.push('回归 fittedValues 缺失、长度不一致或包含非有限值。');
  if (!Array.isArray(regression.residuals) || regression.residuals.length !== observations || regression.residuals.some((value) => !Number.isFinite(value))) errors.push('回归 residuals 缺失、长度不一致或包含非有限值。');
  validateMetrics(regression.metrics, observations, errors);
  for (const field of ['rSquared', 'adjustedRSquared', 'residualStandardError'] as const) if (!Number.isFinite(regression[field])) errors.push(`回归 ${field} 必须是有限值。`);
  if (!Number.isSafeInteger(regression.degreesOfFreedom) || (regression.degreesOfFreedom ?? 0) < 1) errors.push('回归 degreesOfFreedom 无效。');
  validateForecasts(regression.forecasts, observations, definition.horizon, errors, '因变量未来预测');
  if (!regression.predictorForecasts || typeof regression.predictorForecasts !== 'object' || Array.isArray(regression.predictorForecasts)) errors.push('predictorForecasts 无效。');
  else for (const predictor of definition.predictors) validateForecasts(regression.predictorForecasts[predictor.id], observations, definition.horizon, errors, `自变量“${predictor.id}”未来预测`);
  if (!regression.predictorMethods || typeof regression.predictorMethods !== 'object' || Array.isArray(regression.predictorMethods)) errors.push('predictorMethods 无效。');
  else for (const predictor of definition.predictors) {
    const method = regression.predictorMethods[predictor.id];
    if (!method || (method.source !== 'provided' && method.source !== 'forecast') || (method.source === 'forecast' && !isNonBlankText(method.selectedMethod))) errors.push(`自变量“${predictor.id}”预测方法无效。`);
  }
  if (result.seasonalDetected !== false) errors.push('回归 seasonalDetected 必须为 false。');
}

function validateMetrics(value: unknown, observations: number, errors: string[], exactObservations = true): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push('metrics 无效。');
    return;
  }
  const metrics = value as { mae?: unknown; rmse?: unknown; mape?: unknown; observations?: unknown };
  const observationCountValid = exactObservations
    ? metrics.observations === observations
    : typeof metrics.observations === 'number' && metrics.observations >= 1 && metrics.observations <= observations;
  if (!Number.isFinite(metrics.mae) || !Number.isFinite(metrics.rmse) || !Number.isFinite(metrics.mape) || !Number.isSafeInteger(metrics.observations) || !observationCountValid) errors.push('metrics 缺失、非有限或观测数量不一致。');
}

function validateForecasts(value: unknown, observations: number, horizon: number, errors: string[], label: string): void {
  if (!Array.isArray(value) || value.length !== horizon) {
    errors.push(`${label}数量与预测周期不一致。`);
    return;
  }
  for (const [index, point] of value.entries()) {
    if (!point || typeof point !== 'object' || !Number.isSafeInteger(point.period) || point.period !== observations + index + 1 || !Number.isFinite(point.value) || !Number.isFinite(point.lower) || !Number.isFinite(point.upper) || point.lower > point.value || point.value > point.upper) errors.push(`${label}期间、数值或区间无效。`);
  }
}

function recompute(result: Partial<PredictorResult>): PredictorResult {
  if (result.selectedMethod === 'multiple-linear-regression' && isMultipleLinearRegressionDefinition(result.definition)) return forecastMultipleLinearRegression(result.definition);
  if (isTimeSeriesDefinition(result.definition)) {
    // Auto results persist the selected ARIMA/SARIMA order for lineage. It is
    // an output of Automatic ARIMA, not a request to collapse the next audit
    // run to one candidate; clear it before rebuilding the full method table.
    return forecastTimeSeries(result.definition.method === 'auto'
      ? { ...result.definition, arimaOrder: undefined, seasonalArimaOrder: undefined }
      : result.definition);
  }
  throw new Error('无法识别预测定义类型。');
}

function compareResults(actual: Partial<PredictorResult>, expected: PredictorResult): string[] {
  const errors: string[] = [];
  if (actual.selectedMethod !== expected.selectedMethod || stableJson(actual.definition) !== stableJson(expected.definition) || !sameSourceFields(actual.source, expected.source) || actual.seriesId !== expected.seriesId || actual.confidenceLevel !== expected.confidenceLevel || actual.seasonalDetected !== expected.seasonalDetected) errors.push('定义、来源或主结果字段与自主重算结果不一致。');
  if (stableJson((actual as Partial<TimeSeriesResult>).holtModel) !== stableJson((expected as Partial<TimeSeriesResult>).holtModel)) errors.push('Holt 参数诊断与自主重算结果不一致。');
  if (!sameNumberArray(actual.fittedValues, expected.fittedValues) || !sameNumberArray(actual.residuals, expected.residuals) || stableJson(actual.metrics) !== stableJson(expected.metrics) || stableJson(actual.forecasts) !== stableJson(expected.forecasts)) errors.push('拟合值、残差、误差指标或未来预测区间与自主重算结果不一致。');
  if (expected.selectedMethod !== 'multiple-linear-regression' && actual.selectedMethod !== 'multiple-linear-regression'
    && stableJson((actual as Partial<TimeSeriesResult>).methodComparisons) !== stableJson(expected.methodComparisons)) {
    errors.push('方法比较、BIC 家族选择或 ARIMA 参数诊断与自主重算结果不一致。');
  }
  if (expected.selectedMethod === 'multiple-linear-regression' && actual.selectedMethod === 'multiple-linear-regression') {
    if (stableJson(actual.coefficients) !== stableJson(expected.coefficients) || actual.rSquared !== expected.rSquared || actual.adjustedRSquared !== expected.adjustedRSquared || actual.residualStandardError !== expected.residualStandardError || actual.degreesOfFreedom !== expected.degreesOfFreedom || stableJson(actual.predictorForecasts) !== stableJson(expected.predictorForecasts) || stableJson(actual.predictorMethods) !== stableJson(expected.predictorMethods)) errors.push('回归系数、拟合指标或自变量预测与自主重算结果不一致。');
  }
  return errors;
}

function sameSourceFields(left: unknown, right: unknown): boolean {
  if (!left || typeof left !== 'object' || Array.isArray(left) || !right || typeof right !== 'object' || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  return ['workbookId', 'sheet', 'range', 'seriesId', 'unit', 'periodLabels'].every((field) => {
    return stableJson(a[field]) === stableJson(b[field]);
  });
}

function sameNumberArray(left: unknown, right: readonly number[]): boolean {
  return Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
}

function isTimeSeriesDefinition(value: unknown): value is TimeSeriesResult['definition'] {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'values' in value && 'method' in value && !('dependent' in value));
}

function isMultipleLinearRegressionDefinition(value: unknown): value is MultipleLinearRegressionResult['definition'] {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'dependent' in value && 'predictors' in value);
}

function isJsonSafeFinite(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || value === undefined) return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonSafeFinite);
  return typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Object.values(value as Record<string, unknown>).every(isJsonSafeFinite);
}

function stableJson(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b, 'en-US')).map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(',')}}`;
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
