import { standardNormalQuantile } from './normal';
import { fitDampedTrend, fitDoubleMovingAverage, fitHoltWinters, fitSingleExponentialSmoothing } from './classicForecasting';
export type TimeSeriesMethod = 'auto' | 'naive' | 'moving-average' | 'linear-trend' | 'holt' | 'seasonal-naive' | 'arima' | 'seasonal-arima' | 'single-exponential' | 'double-moving-average' | 'holt-winters-additive' | 'holt-winters-multiplicative' | 'damped-trend';

/** 可移植的固定 ARIMA/SARIMA 参数；用于公开参数复放，不依赖外部预测运行时。 */
export type ArimaParameterSet = {
  intercept: number;
  nonSeasonalAr: number[];
  nonSeasonalMa: number[];
  seasonalAr: number[];
  seasonalMa: number[];
};

/** 自主实现支持 p/q 为 0..2、d 为 0..1 的非季节性 ARIMA。 */
export type ArimaOrder = {
  p: number;
  d: number;
  q: number;
  /** 是否估计差分序列的常数项；Oracle Predictor 的 Custom ARIMA 可显式关闭。 */
  includeConstant?: boolean;
  /** 留空时自主估计；提供时按原值复放并跳过参数寻优。 */
  parameters?: ArimaParameterSet;
};

/** 自主实现支持非季节和季节 p/q/P/Q 为 0..2、d/D 为 0..1 的 SARIMA。 */
export type SeasonalArimaOrder = {
  p: number;
  d: number;
  q: number;
  seasonalP: number;
  seasonalD: number;
  seasonalQ: number;
  seasonLength: number;
  /** 是否估计差分序列的常数项；未指定时遵循 Oracle AutoSelect：存在 d/D 差分则不包含。 */
  includeConstant?: boolean;
  /** 留空时自主估计；提供时按原值复放并跳过参数寻优。 */
  parameters?: ArimaParameterSet;
};

export type TimeSeriesDefinition = {
  id: string;
  name: string;
  values: number[];
  horizon: number;
  method: TimeSeriesMethod;
  seasonLength?: number;
  confidenceLevel?: number;
  movingWindow?: number;
  /** Optional explicit Holt parameters for reproducible public-parameter replay. */
  holtParameters?: HoltParameterSet;
  arimaOrder?: ArimaOrder;
  seasonalArimaOrder?: SeasonalArimaOrder;
  source?: {
    workbookId?: string;
    sheet?: string;
    range?: string;
    seriesId?: string;
    unit?: string;
    periodLabels?: string[];
  };
};

export type HoltParameterSet = {
  alpha: number;
  beta: number;
};

export type TimeSeriesMetrics = {
  mae: number;
  rmse: number;
  mape: number;
  observations: number;
};

export type TimeSeriesPoint = {
  period: number;
  value: number;
  lower: number;
  upper: number;
};

/**
 * Predictor 方法库中的一次真实回测候选。
 *
 * 该结构只记录当前定义实际尝试过的候选；无法拟合的候选保留中文诊断，
 * 不以缺失行或静态默认值冒充可比较结果。
 */
export type TimeSeriesMethodComparison = {
  method: Exclude<TimeSeriesMethod, 'auto'>;
  arimaOrder?: ArimaOrder;
  seasonalArimaOrder?: SeasonalArimaOrder;
  status: 'available' | 'unavailable';
  selected: boolean;
  metrics?: TimeSeriesMetrics;
  selectionMetric?: 'in-sample-rmse';
  selectionRmse?: number;
  /** Automatic ARIMA 先按 BIC 选出家族代表，再与非 ARIMA 方法比较 RMSE。 */
  arimaFamilySelected?: boolean;
  arimaFamilySelectionMetric?: 'BIC';
  arimaFamilySelectionDelta?: number;
  arimaModel?: TimeSeriesArimaModelDiagnostics;
  holtModel?: HoltModelDiagnostics;
  diagnostic?: string;
};

export type HoltModelDiagnostics = {
  alpha: number;
  beta: number;
  parameterSource: 'fixed' | 'estimated';
  estimation: 'fixed-parameters' | 'least-squares';
};

export type TimeSeriesArimaModelDiagnostics = {
  estimation: 'conditional-sum-of-squares' | 'unconditional-least-squares';
  residualInitialization: 'zero-presample' | 'one-pass-full-length-backcast';
  informationCriterion: 'BIC';
  parameterSource: 'estimated' | 'fixed';
  includeConstant: boolean;
  parameterCount: number;
  effectiveObservations: number;
  residualSumOfSquares: number;
  /** Box-Jenkins 回推残差（含样本前残差）的无条件平方和。 */
  unconditionalSumOfSquares?: number;
  /** 无条件最小二乘使用的样本前回推长度。 */
  backcastCount?: number;
  aic: number;
  aicc: number;
  bic: number;
  intercept: number;
  nonSeasonalAr: number[];
  nonSeasonalMa: number[];
  seasonalAr: number[];
  seasonalMa: number[];
};

export type PredictorRunLineage = {
  runId: string;
  modelHash: string;
  resultVersion: '1.0.0';
  engineVersion: '0.2.0';
  createdAt: string;
};

export type TimeSeriesResult = PredictorRunLineage & {
  definition: TimeSeriesDefinition;
  /** Stable source identity used when attaching predictor periods to a result view. */
  source: {
    workbookId?: string;
    sheet?: string;
    range?: string;
    seriesId?: string;
    unit?: string;
    periodLabels?: string[];
  };
  seriesId?: string;
  selectedMethod: Exclude<TimeSeriesMethod, 'auto'>;
  /** 自动/指定方法的真实回测候选，供 Predictor 方法表和报告消费。 */
  methodComparisons?: TimeSeriesMethodComparison[];
  fittedValues: number[];
  residuals: number[];
  metrics: TimeSeriesMetrics;
  forecasts: TimeSeriesPoint[];
  confidenceLevel: number;
  seasonalDetected: boolean;
  /** Present when Holt is selected; identifies fixed versus estimated parameters. */
  holtModel?: HoltModelDiagnostics;
};

export type RegressionPredictorSeries = {
  id: string;
  name: string;
  values: number[];
  futureValues?: number[];
  method?: TimeSeriesMethod;
  seasonLength?: number;
  movingWindow?: number;
  arimaOrder?: ArimaOrder;
};

export type MultipleLinearRegressionDefinition = {
  id: string;
  name: string;
  dependent: {
    id: string;
    name: string;
    values: number[];
  };
  predictors: RegressionPredictorSeries[];
  horizon: number;
  includeIntercept?: boolean;
  confidenceLevel?: number;
  source?: TimeSeriesDefinition['source'];
};

export type RegressionCoefficient = {
  predictorId: string;
  predictorName: string;
  value: number;
  standardError: number;
  tStatistic: number;
};

export type MultipleLinearRegressionResult = PredictorRunLineage & {
  definition: MultipleLinearRegressionDefinition;
  source: NonNullable<TimeSeriesDefinition['source']>;
  seriesId?: string;
  selectedMethod: 'multiple-linear-regression';
  coefficients: RegressionCoefficient[];
  fittedValues: number[];
  residuals: number[];
  metrics: TimeSeriesMetrics;
  rSquared: number;
  adjustedRSquared: number;
  residualStandardError: number;
  degreesOfFreedom: number;
  forecasts: TimeSeriesPoint[];
  predictorForecasts: Record<string, TimeSeriesPoint[]>;
  predictorMethods: Record<string, { source: 'provided' | 'forecast'; selectedMethod?: Exclude<TimeSeriesMethod, 'auto'> }>;
  confidenceLevel: number;
  seasonalDetected: false;
};

export type PredictorResult = TimeSeriesResult | MultipleLinearRegressionResult;

const DEFAULT_ALPHA = 0.3;
const DEFAULT_BETA = 0.1;
const PREDICTOR_RESULT_VERSION = '1.0.0' as const;
const PREDICTOR_ENGINE_VERSION = '0.2.0' as const;
/** Stable automatic-candidate work-unit count used by server tasks. */
export const PREDICTOR_AUTO_WORK_UNITS = 10 as const;
let predictorRunSequence = 0;

export type PredictorCooperativeControl = {
  signal?: AbortSignal;
  shouldCancel?: () => boolean | Promise<boolean>;
  onProgress?: (progress: PredictorWorkProgress) => void | Promise<void>;
  yieldControl?: () => void | Promise<void>;
};

export type PredictorWorkProgress = {
  completedWorkUnits: number;
  totalWorkUnits: number;
  completedUnit: {
    kind: 'time-series-candidate' | 'explicit-time-series' | 'regression-predictor' | 'regression-ols';
    index: number;
    status: 'available' | 'unavailable' | 'completed';
  };
};

export class PredictorCancellationObserved extends Error {
  readonly code = 'TASK_CANCELLED' as const;

  constructor() {
    super('Predictor 任务已取消。');
    this.name = 'PredictorCancellationObserved';
  }
}

type CandidateSpec = {
  method: Exclude<TimeSeriesMethod, 'auto'>;
  arimaOrder?: ArimaOrder;
  seasonalArimaOrder?: SeasonalArimaOrder;
  automaticDiagnostic?: string;
};

type CandidateFit = {
  fittedValues: number[];
  residuals: number[];
  metrics: TimeSeriesMetrics;
  forecasts: number[];
  forecastErrorScales?: number[];
  forecastErrorStandardDeviations?: number[];
  metricWarmup: number;
  holtModel?: HoltModelDiagnostics;
};

type FittedCandidate = CandidateFit & {
  method: Exclude<TimeSeriesMethod, 'auto'>;
  arimaOrder?: ArimaOrder;
  seasonalArimaOrder?: SeasonalArimaOrder;
  selectionRmse: number;
  arimaModel?: TimeSeriesArimaModelDiagnostics;
};

type PredictorForecastMap = Record<string, TimeSeriesPoint[]>;
type PredictorMethodMap = MultipleLinearRegressionResult['predictorMethods'];

function defaultPredictorYield(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function throwIfPredictorCancelled(control: PredictorCooperativeControl): Promise<void> {
  if (control.signal?.aborted || await control.shouldCancel?.()) throw new PredictorCancellationObserved();
}

async function completePredictorWorkUnit(control: PredictorCooperativeControl, progress: PredictorWorkProgress): Promise<void> {
  await (control.yieldControl ?? defaultPredictorYield)();
  await throwIfPredictorCancelled(control);
  await control.onProgress?.(progress);
  await throwIfPredictorCancelled(control);
}

function buildCandidateSpecs(definition: TimeSeriesDefinition, values: number[], seasonLength: number): CandidateSpec[] {
  return definition.method === 'auto'
    ? [
      { method: 'naive', automaticDiagnostic: '朴素法可显式选择，但不属于当前 Oracle Predictor 标准自动候选集。' },
      { method: 'moving-average' },
      { method: 'holt' },
      { method: 'arima', arimaOrder: { p: 0, d: 1, q: 1, includeConstant: false } },
      values.length >= 60
        ? { method: 'arima', arimaOrder: { p: 2, d: 1, q: 1, includeConstant: false } }
        : { method: 'arima', arimaOrder: { p: 2, d: 1, q: 1, includeConstant: false }, automaticDiagnostic: 'ARIMA(2,1,1) 自动比较至少需要 60 个观测值；仍可由用户显式选择。' },
      { method: 'linear-trend', automaticDiagnostic: '线性趋势可显式选择，但不属于当前 Oracle Predictor 标准自动候选集。' },
      seasonLength > 1
        ? { method: 'seasonal-naive' }
        : { method: 'seasonal-naive', automaticDiagnostic: '未配置有效季节周期，季节性朴素法不参与自动比较。' },
      { method: 'arima', arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false }, automaticDiagnostic: 'ARIMA(1,1,2) 保留为公开指南固定规格，不参与当前 UI 自动 BEST 排名。' },
      ...(definition.seasonalArimaOrder
        ? [
          { method: 'seasonal-arima' as const, seasonalArimaOrder: definition.seasonalArimaOrder },
          { method: 'seasonal-arima' as const, automaticDiagnostic: '已提供显式季节 ARIMA 规格，第二个季节候选不参与本次自动比较。' },
        ]
        : seasonLength > 1
          ? [
            { method: 'seasonal-arima' as const, seasonalArimaOrder: { p: 0, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength, includeConstant: false } },
            { method: 'seasonal-arima' as const, seasonalArimaOrder: { p: 1, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength, includeConstant: false } },
          ]
          : [
            { method: 'seasonal-arima' as const, automaticDiagnostic: '未检测到有效季节周期，季节 ARIMA(0,1,1)(1,0,0) 不参与自动比较。' },
            { method: 'seasonal-arima' as const, automaticDiagnostic: '未检测到有效季节周期，季节 ARIMA(1,1,1)(1,0,1) 不参与自动比较。' },
          ]),
    ]
    : [{ method: definition.method, arimaOrder: definition.arimaOrder, seasonalArimaOrder: definition.seasonalArimaOrder }];
}

function fitCandidate(values: number[], definition: TimeSeriesDefinition, seasonLength: number, spec: CandidateSpec): FittedCandidate {
  const fit = fitMethod(values, spec.method, seasonLength, definition.movingWindow, definition.horizon, spec.arimaOrder, spec.seasonalArimaOrder, spec.method === 'holt' && definition.method === 'holt' ? definition.holtParameters : undefined);
  return {
    method: spec.method,
    arimaOrder: spec.arimaOrder,
    seasonalArimaOrder: spec.seasonalArimaOrder,
    ...fit,
    selectionRmse: fit.metrics.rmse,
    arimaModel: describeArimaModel(values, spec.method, spec.arimaOrder, spec.seasonalArimaOrder),
  };
}

export function forecastTimeSeries(definition: TimeSeriesDefinition): TimeSeriesResult {
  validateTimeSeriesDefinition(definition);
  const values = [...definition.values];
  const confidenceLevel = definition.confidenceLevel ?? 0.95;
  const automaticallyDetectedSeasonLength = definition.method === 'auto' && definition.seasonLength === undefined
    ? detectAutomaticSeasonLength(values)
    : undefined;
  const seasonLength = definition.seasonLength ?? automaticallyDetectedSeasonLength ?? 1;
  const candidateSpecs = buildCandidateSpecs(definition, values, seasonLength);
  const methodComparisons: TimeSeriesMethodComparison[] = [];
  const candidates: FittedCandidate[] = [];
  for (const spec of candidateSpecs) {
    const { method, arimaOrder, seasonalArimaOrder, automaticDiagnostic } = spec;
    if (automaticDiagnostic) {
      methodComparisons.push({ method, arimaOrder, seasonalArimaOrder, status: 'unavailable', selected: false, diagnostic: automaticDiagnostic });
      continue;
    }
    try {
      const fit = fitCandidate(values, definition, seasonLength, spec);
      const { selectionRmse, arimaModel } = fit;
      candidates.push(fit);
      methodComparisons.push({
        method,
        arimaOrder,
        seasonalArimaOrder,
        status: 'available',
        selected: false,
        metrics: fit.metrics,
        selectionMetric: 'in-sample-rmse',
        selectionRmse,
        arimaModel,
        holtModel: fit.holtModel,
      });
    } catch (error) {
      // 自动比较应跳过当前输入无法估计的候选方法；显式选择时仍返回诊断。
      methodComparisons.push({
        method,
        arimaOrder,
        seasonalArimaOrder,
        status: 'unavailable',
        selected: false,
        diagnostic: error instanceof Error ? error.message : '候选方法无法拟合。',
      });
      if (definition.method === 'auto') continue;
      throw error;
    }
  }
  return assembleTimeSeriesResult(definition, values, confidenceLevel, seasonLength, methodComparisons, candidates);
}

function assembleTimeSeriesResult(
  definition: TimeSeriesDefinition,
  values: number[],
  confidenceLevel: number,
  seasonLength: number,
  methodComparisons: TimeSeriesMethodComparison[],
  candidates: FittedCandidate[],
): TimeSeriesResult {
  if (candidates.length === 0) throw new Error('没有可用于当前时间序列的预测方法。');
  const automaticArimaRepresentative = definition.method === 'auto'
    ? selectAutomaticArimaFamilyCandidate(candidates)
    : undefined;
  if (automaticArimaRepresentative) {
    const bestBic = automaticArimaRepresentative.arimaModel!.bic;
    for (const comparison of methodComparisons) {
      if (comparison.status !== 'available' || !comparison.arimaModel) continue;
      comparison.arimaFamilySelected = comparison.method === automaticArimaRepresentative.method
        && JSON.stringify(comparison.arimaOrder) === JSON.stringify(automaticArimaRepresentative.arimaOrder)
        && JSON.stringify(comparison.seasonalArimaOrder) === JSON.stringify(automaticArimaRepresentative.seasonalArimaOrder);
      comparison.arimaFamilySelectionMetric = 'BIC';
      comparison.arimaFamilySelectionDelta = (comparison.arimaModel.bic - bestBic)
        * Math.min(comparison.arimaModel.effectiveObservations, automaticArimaRepresentative.arimaModel!.effectiveObservations);
    }
  }
  const automaticEligibleCandidates = definition.method === 'auto'
    ? candidates.filter((candidate) => candidate.method !== 'arima' && candidate.method !== 'seasonal-arima')
      .concat(automaticArimaRepresentative ? [automaticArimaRepresentative] : [])
    : candidates;
  const selected = definition.method === 'auto'
    ? selectAutomaticCandidate(automaticEligibleCandidates)
    : candidates[0];
  const selectedDefinition = definition.method === 'auto'
    ? selected.method === 'arima' && selected.arimaOrder
      ? { ...definition, arimaOrder: selected.arimaOrder }
      : selected.method === 'seasonal-arima' && selected.seasonalArimaOrder
        ? { ...definition, seasonLength: selected.seasonalArimaOrder.seasonLength, seasonalArimaOrder: selected.seasonalArimaOrder }
        : definition
    : definition;
  const selectedComparison = methodComparisons.find((comparison) => comparison.status === 'available'
    && comparison.method === selected.method
    && JSON.stringify(comparison.arimaOrder) === JSON.stringify(selected.arimaOrder)
    && JSON.stringify(comparison.seasonalArimaOrder) === JSON.stringify(selected.seasonalArimaOrder));
  if (selectedComparison) selectedComparison.selected = true;
  const normalResidualMethod = selected.method === 'arima' || selected.method === 'seasonal-arima' || selected.method === 'holt'
    || selected.method === 'single-exponential' || selected.method === 'double-moving-average'
    || selected.method === 'holt-winters-additive' || selected.method === 'holt-winters-multiplicative'
    || selected.method === 'damped-trend';
  const residualScale = normalResidualMethod
    ? selected.metrics.rmse
    : standardDeviation(selected.residuals.slice(selected.metricWarmup));
  const residualStandardDeviation = Math.max(residualScale, 1e-9);
  const effectiveResidualCount = Math.max(0, selected.residuals.length - selected.metricWarmup);
  const degreesOfFreedom = Math.max(1, effectiveResidualCount - 1);
  const tailProbability = Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, (1 + confidenceLevel) / 2));
  const criticalValue = normalResidualMethod
    ? Number(standardNormalQuantile(tailProbability).toFixed(5))
    : studentTQuantile(tailProbability, degreesOfFreedom);
  const forecasts = selected.forecasts.map((value, index) => {
    const errorScale = selected.forecastErrorScales?.[index] ?? Math.sqrt(1 + (index + 1) / Math.max(1, values.length));
    const margin = criticalValue * (selected.forecastErrorStandardDeviations?.[index] ?? residualStandardDeviation * errorScale);
    const interval = createPredictionInterval(value, margin);
    return { period: values.length + index + 1, value, ...interval };
  });
  return {
    ...createPredictorLineage(selectedDefinition),
    definition: structuredClone(selectedDefinition),
    source: { ...definition.source, range: definition.source?.range ?? definition.id },
    seriesId: definition.source?.seriesId,
    selectedMethod: selected.method,
    methodComparisons,
    fittedValues: selected.fittedValues,
    residuals: selected.residuals,
    metrics: selected.metrics,
    forecasts,
    confidenceLevel,
    seasonalDetected: seasonLength > 1 && detectSeasonality(values, seasonLength),
    ...(selected.method === 'holt' && selected.holtModel !== undefined ? { holtModel: selected.holtModel } : {}),
  };
}

export async function forecastTimeSeriesCooperatively(
  definition: TimeSeriesDefinition,
  control: PredictorCooperativeControl = {},
): Promise<TimeSeriesResult> {
  validateTimeSeriesDefinition(definition);
  await throwIfPredictorCancelled(control);
  const values = [...definition.values];
  const confidenceLevel = definition.confidenceLevel ?? 0.95;
  const automaticallyDetectedSeasonLength = definition.method === 'auto' && definition.seasonLength === undefined
    ? detectAutomaticSeasonLength(values)
    : undefined;
  const seasonLength = definition.seasonLength ?? automaticallyDetectedSeasonLength ?? 1;
  const candidateSpecs = buildCandidateSpecs(definition, values, seasonLength);
  const methodComparisons: TimeSeriesMethodComparison[] = [];
  const candidates: FittedCandidate[] = [];
  const totalWorkUnits = definition.method === 'auto' ? PREDICTOR_AUTO_WORK_UNITS : 1;
  if (candidateSpecs.length !== totalWorkUnits) throw new Error('Predictor 自动候选计划工作单元数量不一致。');
  for (let index = 0; index < candidateSpecs.length; index += 1) {
    await throwIfPredictorCancelled(control);
    const spec = candidateSpecs[index]!;
    const { method, arimaOrder, seasonalArimaOrder, automaticDiagnostic } = spec;
    let status: PredictorWorkProgress['completedUnit']['status'] = 'available';
    if (automaticDiagnostic) {
      methodComparisons.push({ method, arimaOrder, seasonalArimaOrder, status: 'unavailable', selected: false, diagnostic: automaticDiagnostic });
      status = 'unavailable';
    } else {
      try {
        const fit = fitCandidate(values, definition, seasonLength, spec);
        candidates.push(fit);
        methodComparisons.push({
          method,
          arimaOrder,
          seasonalArimaOrder,
          status: 'available',
          selected: false,
          metrics: fit.metrics,
          selectionMetric: 'in-sample-rmse',
          selectionRmse: fit.selectionRmse,
          arimaModel: fit.arimaModel,
          holtModel: fit.holtModel,
        });
      } catch (error) {
        methodComparisons.push({
          method,
          arimaOrder,
          seasonalArimaOrder,
          status: 'unavailable',
          selected: false,
          diagnostic: error instanceof Error ? error.message : '候选方法无法拟合。',
        });
        status = 'unavailable';
        if (definition.method !== 'auto') throw error;
      }
    }
    if (definition.method === 'auto') {
      await completePredictorWorkUnit(control, {
        completedWorkUnits: index + 1,
        totalWorkUnits,
        completedUnit: { kind: 'time-series-candidate', index, status },
      });
    }
  }
  await throwIfPredictorCancelled(control);
  const result = assembleTimeSeriesResult(definition, values, confidenceLevel, seasonLength, methodComparisons, candidates);
  if (definition.method !== 'auto') {
    await completePredictorWorkUnit(control, {
      completedWorkUnits: 1,
      totalWorkUnits: 1,
      completedUnit: { kind: 'explicit-time-series', index: 0, status: 'completed' },
    });
  }
  return result;
}

export function forecastMultipleLinearRegression(definition: MultipleLinearRegressionDefinition): MultipleLinearRegressionResult {
  return buildMultipleLinearRegressionResult(definition);
}

function buildMultipleLinearRegressionResult(
  definition: MultipleLinearRegressionDefinition,
  predictorForecastsOverride?: PredictorForecastMap,
  predictorMethodsOverride?: PredictorMethodMap,
): MultipleLinearRegressionResult {
  validateMultipleLinearRegressionDefinition(definition);
  const includeIntercept = definition.includeIntercept !== false;
  const confidenceLevel = definition.confidenceLevel ?? 0.95;
  const observationCount = definition.dependent.values.length;
  const design = Array.from({ length: observationCount }, (_, row) => [
    ...(includeIntercept ? [1] : []),
    ...definition.predictors.map((predictor) => predictor.values[row]),
  ]);
  const response = [...definition.dependent.values];
  const normalMatrix = multiplyTransposeByMatrix(design);
  const inverseNormalMatrix = invertMatrix(normalMatrix);
  const coefficients = multiplyMatrixVector(inverseNormalMatrix, multiplyTransposeByVector(design, response));
  const fittedValues = design.map((row) => dot(row, coefficients));
  const residuals = response.map((value, index) => value - fittedValues[index]);
  const parameterCount = coefficients.length;
  const degreesOfFreedom = observationCount - parameterCount;
  const sumSquaredErrors = residuals.reduce((sum, residual) => sum + residual ** 2, 0);
  const responseMean = mean(response);
  const totalSumSquares = response.reduce((sum, value) => sum + (value - responseMean) ** 2, 0);
  const residualVariance = sumSquaredErrors / degreesOfFreedom;
  const residualStandardError = Math.sqrt(residualVariance);
  const rSquared = totalSumSquares <= Number.EPSILON ? (sumSquaredErrors <= Number.EPSILON ? 1 : 0) : 1 - sumSquaredErrors / totalSumSquares;
  const adjustedRSquared = observationCount > parameterCount
    ? 1 - (1 - rSquared) * (observationCount - (includeIntercept ? 1 : 0)) / degreesOfFreedom
    : rSquared;
  const coefficientMetadata = coefficients.map((value, index) => {
    const standardError = Math.sqrt(Math.max(0, residualVariance * inverseNormalMatrix[index][index]));
    const predictor = includeIntercept ? definition.predictors[index - 1] : definition.predictors[index];
    // An exact fit has zero residual variance, so a non-zero coefficient's
    // mathematical t statistic is infinite. Predictor results must remain
    // finite and JSON-safe for snapshot persistence; retain its sign while
    // saturating the unrepresentable magnitude at the largest finite value.
    const tStatistic = standardError <= Number.EPSILON
      ? (Math.abs(value) <= Number.EPSILON ? 0 : Math.sign(value) * Number.MAX_VALUE)
      : value / standardError;
    return {
      predictorId: predictor?.id ?? 'intercept',
      predictorName: predictor?.name ?? '截距',
      value,
      standardError,
      tStatistic,
    };
  });
  const predictorMethods: PredictorMethodMap = predictorMethodsOverride ?? {};
  const predictorForecasts: PredictorForecastMap = predictorForecastsOverride ?? Object.fromEntries(definition.predictors.map((predictor) => {
    if (predictor.futureValues) {
      predictorMethods[predictor.id] = { source: 'provided' };
      return [predictor.id, predictor.futureValues.map((value, index) => ({ period: observationCount + index + 1, value, lower: value, upper: value }))];
    }
    const forecast = forecastTimeSeries({
      id: `${definition.id}-${predictor.id}`,
      name: predictor.name,
      values: predictor.values,
      horizon: definition.horizon,
      method: predictor.method ?? 'auto',
      seasonLength: predictor.seasonLength,
      movingWindow: predictor.movingWindow,
      arimaOrder: predictor.arimaOrder,
      confidenceLevel,
      source: { seriesId: predictor.id },
    });
    predictorMethods[predictor.id] = { source: 'forecast', selectedMethod: forecast.selectedMethod };
    return [predictor.id, forecast.forecasts];
  })) as PredictorForecastMap;
  // Predictor.Net StandardMethod reports 95% forecast bands with its rounded
  // normal critical value, while coefficient diagnostics retain regression df.
  const criticalValue = Number(standardNormalQuantile((1 + confidenceLevel) / 2).toFixed(5));
  const intervalError = Math.max(residualStandardError, 1e-9);
  const forecasts = Array.from({ length: definition.horizon }, (_, index) => {
    const row = [
      ...(includeIntercept ? [1] : []),
      ...definition.predictors.map((predictor) => predictorForecasts[predictor.id][index].value),
    ];
    const value = dot(row, coefficients);
    const leverage = dot(row, multiplyMatrixVector(inverseNormalMatrix, row));
    const margin = criticalValue * intervalError * Math.sqrt(Math.max(0, 1 + leverage));
    const interval = createPredictionInterval(value, margin);
    return { period: observationCount + index + 1, value, ...interval };
  });
  const metrics = calculateMetrics(response, fittedValues, 0);
  const finiteRegressionResult = [
    ...coefficientMetadata.flatMap(({ value, standardError, tStatistic }) => [value, standardError, tStatistic]),
    ...fittedValues,
    ...residuals,
    metrics.mae,
    metrics.rmse,
    metrics.mape,
    rSquared,
    adjustedRSquared,
    residualStandardError,
    ...forecasts.flatMap(({ value, lower, upper }) => [value, lower, upper]),
    ...Object.values(predictorForecasts).flatMap((points) => points.flatMap(({ value, lower, upper }) => [value, lower, upper])),
  ].every(Number.isFinite);
  if (!finiteRegressionResult) throw new Error('多元线性回归无法生成有限的系数、拟合值、指标或预测区间。');
  return {
    ...createPredictorLineage(definition),
    definition: structuredClone(definition),
    source: {
      ...definition.source,
      range: definition.source?.range ?? definition.id,
    },
    seriesId: definition.source?.seriesId,
    selectedMethod: 'multiple-linear-regression',
    coefficients: coefficientMetadata,
    fittedValues,
    residuals,
    metrics,
    rSquared,
    adjustedRSquared,
    residualStandardError,
    degreesOfFreedom,
    forecasts,
    predictorForecasts,
    predictorMethods,
    confidenceLevel,
    seasonalDetected: false,
  };
}

export async function forecastMultipleLinearRegressionCooperatively(
  definition: MultipleLinearRegressionDefinition,
  control: PredictorCooperativeControl = {},
): Promise<MultipleLinearRegressionResult> {
  validateMultipleLinearRegressionDefinition(definition);
  await throwIfPredictorCancelled(control);
  const observationCount = definition.dependent.values.length;
  const confidenceLevel = definition.confidenceLevel ?? 0.95;
  const predictorForecasts: PredictorForecastMap = {};
  const predictorMethods: PredictorMethodMap = {};
  const totalWorkUnits = definition.predictors.length + 1;
  for (let index = 0; index < definition.predictors.length; index += 1) {
    await throwIfPredictorCancelled(control);
    const predictor = definition.predictors[index]!;
    if (predictor.futureValues) {
      predictorMethods[predictor.id] = { source: 'provided' };
      predictorForecasts[predictor.id] = predictor.futureValues.map((value, valueIndex) => ({ period: observationCount + valueIndex + 1, value, lower: value, upper: value }));
    } else {
      const forecast = await forecastTimeSeriesCooperatively({
        id: `${definition.id}-${predictor.id}`,
        name: predictor.name,
        values: predictor.values,
        horizon: definition.horizon,
        method: predictor.method ?? 'auto',
        seasonLength: predictor.seasonLength,
        movingWindow: predictor.movingWindow,
        arimaOrder: predictor.arimaOrder,
        confidenceLevel,
        source: { seriesId: predictor.id },
      }, {
        signal: control.signal,
        shouldCancel: control.shouldCancel,
        yieldControl: control.yieldControl,
      });
      predictorMethods[predictor.id] = { source: 'forecast', selectedMethod: forecast.selectedMethod };
      predictorForecasts[predictor.id] = forecast.forecasts;
    }
    await completePredictorWorkUnit(control, {
      completedWorkUnits: index + 1,
      totalWorkUnits,
      completedUnit: { kind: 'regression-predictor', index, status: 'completed' },
    });
  }
  await throwIfPredictorCancelled(control);
  const result = buildMultipleLinearRegressionResult(definition, predictorForecasts, predictorMethods);
  await completePredictorWorkUnit(control, {
    completedWorkUnits: totalWorkUnits,
    totalWorkUnits,
    completedUnit: { kind: 'regression-ols', index: definition.predictors.length, status: 'completed' },
  });
  return result;
}

export function validateTimeSeriesDefinition(definition: TimeSeriesDefinition): void {
  if (!definition || typeof definition !== 'object') throw new Error('时间序列定义必须是对象。');
  if (typeof definition.id !== 'string' || !definition.id.trim()) throw new Error('时间序列标识不能为空。');
  if (typeof definition.name !== 'string' || !definition.name.trim()) throw new Error('时间序列名称不能为空。');
  if (!Array.isArray(definition.values) || definition.values.length < 3 || definition.values.some((value) => !Number.isFinite(value))) throw new Error('时间序列至少需要 3 个有限数值。');
  if (definition.source?.periodLabels !== undefined && (!Array.isArray(definition.source.periodLabels) || definition.source.periodLabels.length !== definition.values.length || definition.source.periodLabels.some((label) => typeof label !== 'string' || !label.trim()))) throw new Error('期间标签必须与历史数值一一对应且不能为空。');
  if (!Number.isSafeInteger(definition.horizon) || definition.horizon < 1 || definition.horizon > 1000) throw new Error('预测周期必须是 1 到 1,000 之间的整数。');
  if (!['auto', 'naive', 'moving-average', 'linear-trend', 'holt', 'seasonal-naive', 'arima', 'seasonal-arima', 'single-exponential', 'double-moving-average', 'holt-winters-additive', 'holt-winters-multiplicative', 'damped-trend'].includes(definition.method)) throw new Error('时间序列方法无效。');
  const confidenceLevel = definition.confidenceLevel ?? 0.95;
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) throw new Error('置信水平必须介于 0 与 1 之间。');
  if (definition.movingWindow !== undefined && (!Number.isSafeInteger(definition.movingWindow) || definition.movingWindow < 1 || definition.movingWindow >= definition.values.length)) throw new Error('移动平均窗口必须小于样本数且为正整数。');
  if (definition.seasonLength !== undefined && (!Number.isSafeInteger(definition.seasonLength) || definition.seasonLength < 2 || definition.seasonLength > Math.floor(definition.values.length / 2))) throw new Error('季节周期必须至少为 2 且不超过样本数的一半。');
  if (definition.method === 'seasonal-naive' && !definition.seasonLength) throw new Error('季节性朴素法必须指定季节周期。');
  if ((definition.method === 'holt-winters-additive' || definition.method === 'holt-winters-multiplicative') && !definition.seasonLength) throw new Error('Holt-Winters 方法必须指定季节周期。');
  if (definition.method === 'double-moving-average' && definition.movingWindow !== undefined && definition.movingWindow < 2) throw new Error('双重移动平均窗口必须至少为 2。');
  if (definition.holtParameters !== undefined) {
    if (definition.method !== 'holt') throw new Error('固定 Holt 参数只能用于显式 Holt 方法；auto 不得携带固定参数。');
    if (!Number.isFinite(definition.holtParameters.alpha) || !Number.isFinite(definition.holtParameters.beta)
      || definition.holtParameters.alpha < 0 || definition.holtParameters.alpha > 1
      || definition.holtParameters.beta < 0 || definition.holtParameters.beta > 1) throw new Error('固定 Holt 参数 alpha/beta 必须是 0 到 1 之间的有限数值。');
  }
  if (definition.arimaOrder?.parameters && definition.method !== 'arima') throw new Error('固定非季节 ARIMA 参数只能用于显式 ARIMA 方法。');
  if (definition.seasonalArimaOrder?.parameters && definition.method !== 'seasonal-arima') throw new Error('固定季节 ARIMA 参数只能用于显式季节 ARIMA 方法。');
  if (definition.arimaOrder) validateArimaOrder(definition.arimaOrder);
  if (definition.method === 'arima') {
    const order = definition.arimaOrder ?? { p: 1, d: 0, q: 0 };
    validateArimaOrder(order);
    const minimumSamples = minimumArimaSamples(order);
    if (definition.values.length < minimumSamples) throw new Error(`ARIMA(${order.p},${order.d},${order.q}) 至少需要 ${minimumSamples} 个有限数值。`);
  }
  if (definition.seasonalArimaOrder) validateSeasonalArimaOrder(definition.seasonalArimaOrder, definition.values.length);
  if (definition.method === 'seasonal-arima') {
    const order = definition.seasonalArimaOrder;
    if (!order) throw new Error('季节性 ARIMA 必须指定季节性阶数和周期。');
    validateSeasonalArimaOrder(order, definition.values.length);
  }
}

export function validateMultipleLinearRegressionDefinition(definition: MultipleLinearRegressionDefinition): void {
  if (!definition || typeof definition !== 'object') throw new Error('多元线性回归定义必须是对象。');
  if (typeof definition.id !== 'string' || !definition.id.trim()) throw new Error('多元线性回归标识不能为空。');
  if (typeof definition.name !== 'string' || !definition.name.trim()) throw new Error('多元线性回归名称不能为空。');
  if (!definition.dependent || typeof definition.dependent.id !== 'string' || !definition.dependent.id.trim() || typeof definition.dependent.name !== 'string' || !definition.dependent.name.trim()) throw new Error('因变量定义不完整。');
  const values = definition.dependent.values;
  if (!Array.isArray(values) || values.some((value) => !Number.isFinite(value))) throw new Error('因变量必须全部为有限数值。');
  if (definition.source?.periodLabels !== undefined && (!Array.isArray(definition.source.periodLabels) || definition.source.periodLabels.length !== values.length || definition.source.periodLabels.some((label) => typeof label !== 'string' || !label.trim()))) throw new Error('回归期间标签必须与观测值一一对应且不能为空。');
  if (!Array.isArray(definition.predictors) || definition.predictors.length < 1) throw new Error('至少需要一个自变量。');
  if (!Number.isSafeInteger(definition.horizon) || definition.horizon < 1 || definition.horizon > 1000) throw new Error('预测周期必须是 1 到 1,000 之间的整数。');
  const confidenceLevel = definition.confidenceLevel ?? 0.95;
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) throw new Error('置信水平必须介于 0 与 1 之间。');
  const ids = new Set<string>();
  for (const predictor of definition.predictors) {
    if (!predictor || typeof predictor.id !== 'string' || !predictor.id.trim() || typeof predictor.name !== 'string' || !predictor.name.trim()) throw new Error('自变量定义不完整。');
    if (ids.has(predictor.id)) throw new Error(`自变量标识重复：${predictor.id}。`);
    ids.add(predictor.id);
    if (!Array.isArray(predictor.values) || predictor.values.length !== values.length || predictor.values.some((value) => !Number.isFinite(value))) throw new Error(`自变量“${predictor.name}”必须与因变量具有相同数量的有限观测值。`);
    if (predictor.futureValues !== undefined && (predictor.futureValues.length !== definition.horizon || predictor.futureValues.some((value) => !Number.isFinite(value)))) throw new Error(`自变量“${predictor.name}”的未来值数量必须等于预测周期且全部为有限数值。`);
    if (!predictor.futureValues) {
      validateTimeSeriesDefinition({
        id: predictor.id,
        name: predictor.name,
        values: predictor.values,
        horizon: definition.horizon,
        method: predictor.method ?? 'auto',
        seasonLength: predictor.seasonLength,
        movingWindow: predictor.movingWindow,
        arimaOrder: predictor.arimaOrder,
        confidenceLevel,
      });
    }
  }
  const parameterCount = definition.predictors.length + (definition.includeIntercept === false ? 0 : 1);
  if (values.length <= parameterCount) throw new Error(`多元线性回归至少需要 ${parameterCount + 1} 行完整观测值。`);
}

function fitMethod(values: number[], method: Exclude<TimeSeriesMethod, 'auto'>, seasonLength: number, movingWindow = Math.min(3, values.length - 1), horizon: number, arimaOrder?: ArimaOrder, seasonalArimaOrder?: SeasonalArimaOrder, holtParameters?: HoltParameterSet) {
  const metricWarmup = method === 'moving-average' || method === 'double-moving-average'
    ? movingWindow
    : method === 'seasonal-naive' || method === 'holt-winters-additive' || method === 'holt-winters-multiplicative'
      ? seasonLength
      : method === 'seasonal-arima'
        ? isLegacySeasonalArimaOrder(seasonalArimaOrder!)
          ? seasonalArimaOrder!.seasonalD === 1 ? seasonalArimaOrder!.seasonLength * 2 + 1 : seasonalArimaOrder!.seasonLength + 1
          : seasonalArimaMetricWarmup(seasonalArimaOrder!)
        : method === 'arima'
          ? isLegacyArimaOrder(arimaOrder)
            ? arimaOrder?.d === 1
              ? arimaOrder.includeConstant === false ? 1 : arimaOrder.p === 0 ? 1 : 2
              : arimaOrder?.p === 2 ? 2 : 1
            : arimaMetricWarmup(arimaOrder)
          : 1;
  const holtFit = method === 'holt' ? holtParameters === undefined ? fitHolt(values) : holtPass(values, holtParameters.alpha, holtParameters.beta) : undefined;
  const holtModel = method === 'holt' && holtFit !== undefined ? {
    alpha: holtFit.alpha,
    beta: holtFit.beta,
    parameterSource: holtParameters === undefined ? 'estimated' as const : 'fixed' as const,
    estimation: holtParameters === undefined ? 'least-squares' as const : 'fixed-parameters' as const,
  } : undefined;
  // Crystal Ball Predictor 经典方法（ClassicMethods）参考实现。
  const singleExponentialFit = method === 'single-exponential' ? fitSingleExponentialSmoothing(values, horizon) : undefined;
  const doubleMovingAverageFit = method === 'double-moving-average' ? fitDoubleMovingAverage(values, movingWindow, horizon) : undefined;
  const holtWintersFit = method === 'holt-winters-additive'
    ? fitHoltWinters(values, seasonLength, 'additive', horizon)
    : method === 'holt-winters-multiplicative'
      ? fitHoltWinters(values, seasonLength, 'multiplicative', horizon)
      : undefined;
  const dampedTrendFit = method === 'damped-trend' ? fitDampedTrend(values, horizon) : undefined;
  const fittedValues = method === 'naive'
    ? naiveFitted(values)
    : method === 'moving-average'
      ? movingAverageFitted(values, movingWindow)
      : method === 'linear-trend'
        ? linearTrendFitted(values)
        : method === 'holt'
          ? holtFit!.fittedValues
          : method === 'single-exponential'
            ? singleExponentialFit!.fitted
            : method === 'double-moving-average'
              ? doubleMovingAverageFit!.fitted
              : method === 'holt-winters-additive' || method === 'holt-winters-multiplicative'
                ? holtWintersFit!.fitted
                : method === 'damped-trend'
                  ? dampedTrendFit!.fitted
                  : method === 'seasonal-naive'
                    ? seasonalNaiveFitted(values, seasonLength)
                    : method === 'seasonal-arima'
                      ? seasonalArimaFitted(values, seasonalArimaOrder!)
                      : arimaFitted(values, arimaOrder);
  const residuals = values.map((value, index) => value - fittedValues[index]).filter((value) => Number.isFinite(value));
  const metrics = calculateMetrics(values, fittedValues, metricWarmup);
  const forecasts = method === 'naive'
    ? Array.from({ length: horizon }, () => values[values.length - 1])
    : method === 'moving-average'
      ? movingAverageForecast(values, movingWindow, horizon)
      : method === 'linear-trend'
        ? linearTrendForecast(values, horizon)
        : method === 'holt'
          ? holtForecast(holtFit!, horizon)
          : method === 'single-exponential'
            ? singleExponentialFit!.forecast
            : method === 'double-moving-average'
              ? doubleMovingAverageFit!.forecast
              : method === 'holt-winters-additive' || method === 'holt-winters-multiplicative'
                ? holtWintersFit!.forecast
                : method === 'damped-trend'
                  ? dampedTrendFit!.forecast
                  : method === 'seasonal-naive'
                    ? seasonalNaiveForecast(values, seasonLength, horizon)
                    : method === 'seasonal-arima'
                      ? seasonalArimaForecast(values, horizon, seasonalArimaOrder!)
                      : arimaForecast(values, horizon, arimaOrder);
  const forecastErrorStandardDeviations = method === 'holt'
    ? holtForecastErrorScales(values, holtFit!, horizon, metrics.rmse)
    : undefined;
  const forecastErrorScales = method === 'arima'
    ? arimaForecastErrorScales(values, horizon, arimaOrder)
    : method === 'seasonal-arima'
      ? seasonalArimaForecastErrorScales(values, horizon, seasonalArimaOrder!)
      : method === 'holt'
      ? forecastErrorStandardDeviations!.map((scale) => metrics.rmse > 0 ? scale / metrics.rmse : 1)
      : undefined;
  const finite = [
    ...fittedValues,
    ...residuals,
    ...forecasts,
    metrics.mae,
    metrics.rmse,
    metrics.mape,
    ...(forecastErrorScales ?? []),
    ...(forecastErrorStandardDeviations ?? []),
  ].every(Number.isFinite);
  if (!finite) throw new Error(`时间序列方法“${method}”无法生成有限的拟合值、指标或预测值。`);
  return { fittedValues, residuals, metrics, forecasts, forecastErrorScales, forecastErrorStandardDeviations, metricWarmup, holtModel };
}

function selectAutomaticCandidate<T extends { selectionRmse: number; metrics: TimeSeriesMetrics }>(candidates: readonly T[]): T {
  return candidates.reduce((best, current) => current.metrics.rmse < best.metrics.rmse ? current : best);
}

function selectAutomaticArimaFamilyCandidate<T extends {
  method: Exclude<TimeSeriesMethod, 'auto'>;
  arimaModel?: TimeSeriesArimaModelDiagnostics;
}>(candidates: readonly T[]): T | undefined {
  const arimaCandidates = candidates.filter((candidate) => (candidate.method === 'arima' || candidate.method === 'seasonal-arima') && candidate.arimaModel);
  if (arimaCandidates.length === 0) return undefined;
  const minimumBic = arimaCandidates.reduce((best, candidate) => Math.min(best, candidate.arimaModel!.bic), Number.POSITIVE_INFINITY);
  const minimumEffectiveObservations = arimaCandidates.reduce((best, candidate) => Math.min(best, candidate.arimaModel!.effectiveObservations), Number.POSITIVE_INFINITY);
  // With the autonomous CSS/zero-presample estimator, a raw ΔBIC <= 2 is
  // weak evidence. Prefer the lower-dimensional model in that uncertainty
  // band; otherwise take the strict BIC minimum. This is a generic
  // parsimony rule, not a workbook-specific order override.
  const indistinguishable = arimaCandidates.filter((candidate) => (candidate.arimaModel!.bic - minimumBic) * minimumEffectiveObservations <= 2 + 1e-12);
  return indistinguishable.reduce((best, current) => {
    if (current.arimaModel!.parameterCount !== best.arimaModel!.parameterCount) {
      return current.arimaModel!.parameterCount < best.arimaModel!.parameterCount ? current : best;
    }
    return current.arimaModel!.bic < best.arimaModel!.bic ? current : best;
  });
}

function naiveFitted(values: number[]) { return values.map((value, index) => index === 0 ? value : values[index - 1]); }
function movingAverageFitted(values: number[], window: number) { return values.map((value, index) => index < window ? value : mean(values.slice(index - window, index))); }
function linearTrendFitted(values: number[]) { const { intercept, slope } = linearTrendParameters(values); return values.map((_, index) => intercept + slope * index); }
type HoltFit = { alpha: number; beta: number; fittedValues: number[]; level: number; trend: number };

function holtPass(values: number[], alpha: number, beta: number): HoltFit {
  let level = values[0]!;
  // A zero initial trend is the finite-sample level/trend initialization
  // supported by the captured standard Double Exponential result. Starting
  // with y[1]-y[0] lets the first noisy jump dominate every later forecast.
  let trend = 0;
  const fittedValues = values.map((value, index) => {
    if (index === 0) return value;
    const previousLevel = level;
    const fitted = previousLevel + trend;
    level = alpha * value + (1 - alpha) * fitted;
    trend = beta * (level - previousLevel) + (1 - beta) * trend;
    return fitted;
  });
  return { alpha, beta, fittedValues, level, trend };
}

function fitHolt(values: number[]): HoltFit {
  let best = holtPass(values, DEFAULT_ALPHA, DEFAULT_BETA);
  let bestScore = holtScore(values, best);
  // Deterministic bounded coordinate refinement is generic and avoids
  // claiming Oracle optimizer parity while reaching binary64-stable values.
  const refinementSteps = [0.25, 0.1, 0.05, 0.025, 0.0125, 0.00625, 0.003125, 0.0015625, 0.00078125, 0.000390625, 0.0001953125, 0.00009765625, 0.000048828125, 0.0000244140625, 0.00001220703125, 0.000006103515625, 0.0000030517578125, 0.00000152587890625, 0.000000762939453125, 0.0000003814697265625, 0.00000019073486328125, 0.000000095367431640625];
  for (let step = refinementSteps[refinementSteps.length - 1]! / 2; step >= 1e-12; step /= 2) refinementSteps.push(step);
  for (const step of refinementSteps) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const coordinate of ['alpha', 'beta'] as const) {
        for (const direction of [-1, 1]) {
          const alpha = coordinate === 'alpha' ? best.alpha + direction * step : best.alpha;
          const beta = coordinate === 'beta' ? best.beta + direction * step : best.beta;
          // PredictorMath bounds DES parameters to [0.001, 0.999].
          if (alpha < 0.001 || alpha > 0.999 || beta < 0.001 || beta > 0.999) continue;
          const candidate = holtPass(values, alpha, beta);
          const score = holtScore(values, candidate);
          if (Number.isFinite(score) && score < bestScore) {
            best = candidate;
            bestScore = score;
            improved = true;
          }
        }
      }
    }
  }
  // The SSE surface can be very flat near its minimum. A final deterministic
  // parabolic interpolation removes the last grid-step quantization without
  // importing a numerical optimizer or relying on dataset-specific constants.
  for (let step = 1e-4; step >= 1e-12; step /= 2) {
    for (const coordinate of ['alpha', 'beta'] as const) {
      const center = coordinate === 'alpha' ? best.alpha : best.beta;
      const lower = Math.max(0.001, center - step);
      const upper = Math.min(0.999, center + step);
      if (upper <= lower) continue;
      const lowerFit = coordinate === 'alpha' ? holtPass(values, lower, best.beta) : holtPass(values, best.alpha, lower);
      const upperFit = coordinate === 'alpha' ? holtPass(values, upper, best.beta) : holtPass(values, best.alpha, upper);
      const lowerScore = holtScore(values, lowerFit);
      const upperScore = holtScore(values, upperFit);
      const denominator = lowerScore - 2 * bestScore + upperScore;
      if (!(denominator > 0) || !Number.isFinite(denominator)) continue;
      const vertex = Math.min(0.999, Math.max(0.001, center + (lowerScore - upperScore) * (upper - lower) / (2 * denominator)));
      const candidate = coordinate === 'alpha' ? holtPass(values, vertex, best.beta) : holtPass(values, best.alpha, vertex);
      const score = holtScore(values, candidate);
      if (Number.isFinite(score) && score < bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
  }
  if (!Number.isFinite(bestScore) || !best.fittedValues.every(Number.isFinite)) throw new Error('Holt 双指数无法拟合：参数优化未生成有限结果。');
  return best;
}

function holtScore(values: number[], fit: HoltFit): number {
  // Compensated summation matters for long, high-magnitude series: near the
  // optimum, adjacent alpha/beta candidates differ by only a few ulps of the
  // total SSE. Plain reduce rounding can otherwise freeze the coordinate
  // search one or more parameter steps away from the reproducible minimum.
  let sum = 0;
  let compensation = 0;
  for (let index = 1; index < fit.fittedValues.length; index += 1) {
    const term = (values[index]! - fit.fittedValues[index]!) ** 2;
    const corrected = term - compensation;
    const next = sum + corrected;
    compensation = (next - sum) - corrected;
    sum = next;
  }
  return sum;
}

function seasonalNaiveFitted(values: number[], seasonLength: number) { return values.map((value, index) => index < seasonLength ? value : values[index - seasonLength]); }

function movingAverageForecast(values: number[], window: number, horizon: number) { const history = [...values]; return Array.from({ length: horizon }, () => { const value = mean(history.slice(-window)); history.push(value); return value; }); }
function linearTrendForecast(values: number[], horizon: number) { const { intercept, slope } = linearTrendParameters(values); return Array.from({ length: horizon }, (_, index) => intercept + slope * (values.length + index)); }
function holtForecast(fit: HoltFit, horizon: number) { return Array.from({ length: horizon }, (_, index) => fit.level + (index + 1) * fit.trend); }

function holtForecastErrorScales(values: number[], fit: HoltFit, horizon: number, oneStepRmse: number) {
  if (!(oneStepRmse > 0) || !Number.isFinite(oneStepRmse)) return Array.from({ length: horizon }, () => 1);
  const states: Array<{ level: number; trend: number }> = [];
  let level = values[0]!;
  let trend = 0;
  states.push({ level, trend });
  for (let index = 1; index < values.length; index += 1) {
    const previousLevel = level;
    const fitted = previousLevel + trend;
    level = fit.alpha * values[index]! + (1 - fit.alpha) * fitted;
    trend = fit.beta * (level - previousLevel) + (1 - fit.beta) * trend;
    states.push({ level, trend });
  }
  // Predictor Standard Forecast estimates each horizon's uncertainty from
  // historical h-step forecast errors. This is intentionally not the smooth
  // sqrt(1+h/n) fallback used when a method has no horizon-specific evidence.
  return Array.from({ length: horizon }, (_, horizonIndex) => {
    const step = horizonIndex + 1;
    let squaredErrorSum = 0;
    let count = 0;
    for (let index = 0; index + step < values.length; index += 1) {
      const state = states[index]!;
      const error = values[index + step]! - (state.level + step * state.trend);
      squaredErrorSum += error ** 2;
      count += 1;
    }
    const rmse = count > 0 ? Math.sqrt(squaredErrorSum / count) : oneStepRmse;
    return Number.isFinite(rmse) && rmse >= 0 ? rmse : oneStepRmse;
  });
}
function seasonalNaiveForecast(values: number[], seasonLength: number, horizon: number) { return Array.from({ length: horizon }, (_, index) => values[values.length - seasonLength + (index % seasonLength)]); }

type SeasonalArimaFit = { intercept: number; phi: number; seasonalPhi: number; seasonalTheta: number; innovations: number[]; residualStandardDeviation: number };

function validateSeasonalArimaOrder(order: SeasonalArimaOrder, sampleCount: number): void {
  if (!order
    || !Number.isSafeInteger(order.p) || !Number.isSafeInteger(order.d) || !Number.isSafeInteger(order.q)
    || !Number.isSafeInteger(order.seasonalP) || !Number.isSafeInteger(order.seasonalD) || !Number.isSafeInteger(order.seasonalQ)
    || order.p < 0 || order.d < 0 || order.q < 0 || order.seasonalP < 0 || order.seasonalD < 0 || order.seasonalQ < 0
    || order.p > 2 || order.d > 1 || order.q > 2 || order.seasonalP > 2 || order.seasonalD > 1 || order.seasonalQ > 2) {
    throw new Error('当前仅支持 SARIMA 的自主实现阶数：p、q、P、Q 为 0..2 且 d、D 为 0..1。');
  }
  if (order.includeConstant !== undefined && typeof order.includeConstant !== 'boolean') throw new Error('季节性 ARIMA 常数项选项必须是布尔值。');
  if (order.parameters) validateFixedArimaParameters(order.parameters, order, true);
  const effectiveSamples = sampleCount - order.d - order.seasonalD * order.seasonLength;
  if (!Number.isSafeInteger(order.seasonLength) || order.seasonLength < 2 || order.seasonLength > Math.floor((effectiveSamples - 1) / 2)) throw new Error('季节性 ARIMA 周期必须至少为 2，且季节差分后样本至少包含两个完整季节。');
  const maximumLag = Math.max(1, order.p, order.q, order.seasonalP * order.seasonLength, order.seasonalQ * order.seasonLength);
  if (effectiveSamples <= maximumLag + 5) throw new Error('季节性 ARIMA 需要更多季节差分后有限样本才能估计当前阶数。');
}

function isLegacySeasonalArimaOrder(order: SeasonalArimaOrder): boolean {
  return !order.parameters && order.p === 1 && order.d === 0 && order.q === 0
    && order.seasonalP === 1 && [0, 1].includes(order.seasonalD) && order.seasonalQ <= 1
    && (order.includeConstant ?? (order.d === 0 && order.seasonalD === 0));
}

function seasonalArimaMetricWarmup(order: SeasonalArimaOrder): number {
  return order.d + order.seasonalD * order.seasonLength;
}

function createGenericSeasonalSpecification(order: SeasonalArimaOrder): GenericArimaSpecification {
  return {
    p: order.p,
    d: order.d,
    q: order.q,
    seasonalP: order.seasonalP,
    seasonalD: order.seasonalD,
    seasonalQ: order.seasonalQ,
    seasonLength: order.seasonLength,
    includeConstant: order.includeConstant ?? (order.d === 0 && order.seasonalD === 0),
    fixedParameters: order.parameters,
  };
}

function genericSeasonalArimaFitted(values: number[], order: SeasonalArimaOrder): number[] {
  return genericArimaFitted(values, fitGenericArima(values, createGenericSeasonalSpecification(order)));
}

function genericSeasonalArimaForecast(values: number[], horizon: number, order: SeasonalArimaOrder): number[] {
  return genericArimaForecast(values, horizon, fitGenericArima(values, createGenericSeasonalSpecification(order)));
}

function genericSeasonalArimaForecastErrorScales(values: number[], horizon: number, order: SeasonalArimaOrder): number[] {
  return genericArimaForecastErrorScales(horizon, fitGenericArima(values, createGenericSeasonalSpecification(order)));
}

function seasonalArimaFit(values: number[], order: SeasonalArimaOrder): SeasonalArimaFit {
  validateSeasonalArimaOrder(order, values.length);
  const season = order.seasonLength;
  const fittingValues = order.seasonalD === 1 ? values.slice(season).map((value, index) => value - values[index]!) : values;
  if (fittingValues.length < season * 2 + 1 || fittingValues.some((value) => !Number.isFinite(value))) throw new Error('季节性 ARIMA 季节差分后有效样本不足。');
  let phi = 0;
  let seasonalPhi = 0;
  let seasonalTheta = 0;
  let intercept = seasonalArimaIntercept(fittingValues, season, phi, seasonalPhi, seasonalTheta);
  let score = seasonalArimaScore(fittingValues, season, intercept, phi, seasonalPhi, seasonalTheta);
  for (const step of [0.4, 0.1, 0.025, 0.00625, 0.0015625]) {
    let improved = true;
    while (improved) {
      improved = false;
      const targets: Array<'phi' | 'seasonalPhi' | 'seasonalTheta'> = order.seasonalQ === 1
        ? ['phi', 'seasonalPhi', 'seasonalTheta']
        : ['phi', 'seasonalPhi'];
      for (const target of targets) {
        for (const direction of [-1, 1]) {
          const candidatePhi = target === 'phi' ? phi + direction * step : phi;
          const candidateSeasonalPhi = target === 'seasonalPhi' ? seasonalPhi + direction * step : seasonalPhi;
          const candidateSeasonalTheta = target === 'seasonalTheta' ? seasonalTheta + direction * step : seasonalTheta;
          if (Math.abs(candidatePhi) >= 0.98 || Math.abs(candidateSeasonalPhi) >= 0.98 || Math.abs(candidateSeasonalTheta) >= 0.98) continue;
          const candidateIntercept = seasonalArimaIntercept(fittingValues, season, candidatePhi, candidateSeasonalPhi, candidateSeasonalTheta);
          const candidateScore = seasonalArimaScore(fittingValues, season, candidateIntercept, candidatePhi, candidateSeasonalPhi, candidateSeasonalTheta);
          if (candidateScore + 1e-12 < score) {
            phi = candidatePhi;
            seasonalPhi = candidateSeasonalPhi;
            seasonalTheta = candidateSeasonalTheta;
            intercept = candidateIntercept;
            score = candidateScore;
            improved = true;
          }
        }
      }
    }
  }
  const innovations = seasonalArimaInnovations(fittingValues, season, intercept, phi, seasonalPhi, seasonalTheta);
  const residuals = innovations.slice(season + 1);
  const residualStandardDeviation = standardDeviation(residuals);
  if (!Number.isFinite(score) || !Number.isFinite(intercept) || !Number.isFinite(residualStandardDeviation)) throw new Error('季节性 ARIMA 无法拟合：条件最小二乘优化未收敛。');
  return { intercept, phi, seasonalPhi, seasonalTheta, innovations, residualStandardDeviation };
}

function seasonalArimaFitted(values: number[], order: SeasonalArimaOrder): number[] {
  if (!isLegacySeasonalArimaOrder(order)) return genericSeasonalArimaFitted(values, order);
  const fit = seasonalArimaFit(values, order);
  const season = order.seasonLength;
  if (order.seasonalD === 0) return values.map((value, index) => index <= season ? value : seasonalArimaPrediction(values, index, season, fit, fit.innovations));
  const differences = values.slice(season).map((value, index) => value - values[index]!);
  const fittedDifferences = differences.map((value, index) => index <= season ? value : seasonalArimaPrediction(differences, index, season, fit, fit.innovations));
  return values.map((value, index) => index < season * 2 + 1 ? value : values[index - season]! + fittedDifferences[index - season]!);
}

function seasonalArimaForecast(values: number[], horizon: number, order: SeasonalArimaOrder): number[] {
  if (!isLegacySeasonalArimaOrder(order)) return genericSeasonalArimaForecast(values, horizon, order);
  const fit = seasonalArimaFit(values, order);
  const season = order.seasonLength;
  if (order.seasonalD === 1) {
    const differences = values.slice(season).map((value, index) => value - values[index]!);
    const history = [...differences];
    const levels = [...values];
    const innovations = [...fit.innovations];
    return Array.from({ length: horizon }, () => {
      const index = history.length;
      const predictedDifference = seasonalArimaPrediction(history, index, season, fit, innovations);
      const level = levels[levels.length - season] ?? levels[levels.length - 1]!;
      const forecast = level + predictedDifference;
      history.push(predictedDifference);
      innovations.push(0);
      levels.push(forecast);
      return forecast;
    });
  }
  const history = [...values];
  const innovations = [...fit.innovations];
  return Array.from({ length: horizon }, () => {
    const index = history.length;
    const forecast = seasonalArimaPrediction(history, index, season, fit, innovations);
    history.push(forecast);
    innovations.push(0);
    return forecast;
  });
}

function seasonalArimaPrediction(values: readonly number[], index: number, season: number, fit: SeasonalArimaFit, innovations: readonly number[]): number {
  // (1 - phi B)(1 - Phi B^s)y_t = c + (1 + Theta B^s)e_t.
  return fit.intercept + fit.phi * values[index - 1] + fit.seasonalPhi * values[index - season] - fit.phi * fit.seasonalPhi * values[index - season - 1] + fit.seasonalTheta * (innovations[index - season] ?? 0);
}

function seasonalArimaIntercept(values: readonly number[], season: number, phi: number, seasonalPhi: number, seasonalTheta: number): number {
  let intercept = seasonalArimaBaseIntercept(values, season, phi, seasonalPhi);
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const innovations = seasonalArimaInnovations(values, season, intercept, phi, seasonalPhi, seasonalTheta);
    intercept = mean(values.slice(season + 1).map((value, offset) => value - phi * values[offset + season] - seasonalPhi * values[offset + 1] + phi * seasonalPhi * values[offset] - seasonalTheta * (innovations[offset + 1] ?? 0)));
  }
  return intercept;
}

function seasonalArimaBaseIntercept(values: readonly number[], season: number, phi: number, seasonalPhi: number): number {
  return mean(values.slice(season + 1).map((value, offset) => value - phi * values[offset + season] - seasonalPhi * values[offset + 1] + phi * seasonalPhi * values[offset]));
}

function seasonalArimaInnovations(values: readonly number[], season: number, intercept: number, phi: number, seasonalPhi: number, seasonalTheta: number): number[] {
  const innovations = values.map(() => 0);
  const fit: SeasonalArimaFit = { intercept, phi, seasonalPhi, seasonalTheta, innovations, residualStandardDeviation: 0 };
  for (let index = season + 1; index < values.length; index += 1) innovations[index] = values[index] - seasonalArimaPrediction(values, index, season, fit, innovations);
  return innovations;
}

function seasonalArimaScore(values: readonly number[], season: number, intercept: number, phi: number, seasonalPhi: number, seasonalTheta: number): number {
  return seasonalArimaInnovations(values, season, intercept, phi, seasonalPhi, seasonalTheta).slice(season + 1).reduce((sum, residual) => sum + residual ** 2, 0);
}

function seasonalArimaForecastErrorScales(values: number[], horizon: number, order: SeasonalArimaOrder): number[] {
  if (!isLegacySeasonalArimaOrder(order)) return genericSeasonalArimaForecastErrorScales(values, horizon, order);
  const fit = seasonalArimaFit(values, order);
  const season = order.seasonLength;
  const impulse: number[] = [];
  for (let lag = 0; lag < horizon; lag += 1) {
    let response = lag === 0 ? 1 : 0;
    if (lag >= 1) response += fit.phi * impulse[lag - 1]!;
    if (lag >= season) response += fit.seasonalPhi * impulse[lag - season]!;
    if (lag >= season + 1) response -= fit.phi * fit.seasonalPhi * impulse[lag - season - 1]!;
    if (order.seasonalQ === 1 && lag === season) response += fit.seasonalTheta;
    impulse.push(response);
  }
  const levelImpulse = [...impulse];
  if (order.seasonalD === 1) {
    for (let index = season; index < levelImpulse.length; index += 1) levelImpulse[index] += levelImpulse[index - season]!;
  }
  return levelImpulse.map((_, index) => Math.sqrt(levelImpulse.slice(0, index + 1).reduce((sum, response) => sum + response ** 2, 0)));
}

type GenericArimaSpecification = {
  p: number;
  d: number;
  q: number;
  seasonalP: number;
  seasonalD: number;
  seasonalQ: number;
  seasonLength: number;
  includeConstant: boolean;
  fixedParameters?: ArimaParameterSet;
};

type GenericLagCoefficient = { lag: number; coefficient: number };

type GenericArimaFit = {
  specification: GenericArimaSpecification;
  transformedValues: number[];
  intercept: number;
  arCoefficients: number[];
  seasonalArCoefficients: number[];
  maCoefficients: number[];
  seasonalMaCoefficients: number[];
  arLags: GenericLagCoefficient[];
  maLags: GenericLagCoefficient[];
  innovations: number[];
  unconditionalSumOfSquares: number;
  backcastCount: number;
  warmup: number;
  parameterSource: 'estimated' | 'fixed';
};

type ArimaFit = {
  intercept: number;
  phi: number;
  includeConstant?: boolean;
  phi2?: number;
  theta1?: number;
  theta2?: number;
  differenced?: boolean;
  model?: 'arima-011' | 'arima-112' | 'arima-200' | 'generic';
  innovations?: number[];
  generic?: GenericArimaFit;
};

const genericArimaFitCache = new WeakMap<number[], Map<string, GenericArimaFit>>();

function validateFixedArimaParameters(
  parameters: ArimaParameterSet,
  order: ArimaOrder | SeasonalArimaOrder,
  seasonal: boolean,
): void {
  if (!parameters || typeof parameters !== 'object') throw new Error('固定 ARIMA 参数必须是对象。');
  const seasonalOrder = seasonal ? order as SeasonalArimaOrder : undefined;
  const expectedLengths = {
    nonSeasonalAr: order.p,
    nonSeasonalMa: order.q,
    seasonalAr: seasonalOrder?.seasonalP ?? 0,
    seasonalMa: seasonalOrder?.seasonalQ ?? 0,
  };
  if (!Number.isFinite(parameters.intercept)) throw new Error('固定 ARIMA 常数项必须是有限数值。');
  for (const [name, expectedLength] of Object.entries(expectedLengths) as Array<[keyof Omit<ArimaParameterSet, 'intercept'>, number]>) {
    const values = parameters[name];
    if (!Array.isArray(values) || values.length !== expectedLength || values.some((value) => !Number.isFinite(value))) {
      throw new Error(`固定 ARIMA 参数 ${name} 必须包含 ${expectedLength} 个有限数值。`);
    }
  }
  if ((order.includeConstant ?? (order.d === 0 && (!seasonalOrder || seasonalOrder.seasonalD === 0))) === false && parameters.intercept !== 0) {
    throw new Error('关闭常数项时，固定 ARIMA 常数必须为 0。');
  }
  if (!isStableCoefficientVector(parameters.nonSeasonalAr) || !isStableCoefficientVector(parameters.seasonalAr)) {
    throw new Error('固定 ARIMA 的 AR 参数不满足当前平稳性边界。');
  }
  if (!isInvertibleCoefficientVector(parameters.nonSeasonalMa) || !isInvertibleCoefficientVector(parameters.seasonalMa)) {
    throw new Error('固定 ARIMA 的 MA 参数不满足当前可逆性边界。');
  }
}

function validateArimaOrder(order: ArimaOrder): void {
  if (!order || !Number.isSafeInteger(order.p) || !Number.isSafeInteger(order.d) || !Number.isSafeInteger(order.q) || order.p < 0 || order.d < 0 || order.q < 0) throw new Error('ARIMA 阶数 p、d、q 必须为非负整数。');
  if (order.includeConstant !== undefined && typeof order.includeConstant !== 'boolean') throw new Error('ARIMA 常数项选项必须是布尔值。');
  if (order.p > 2 || order.d > 1 || order.q > 2) throw new Error('当前自主实现仅支持非季节性 ARIMA 的 p、q 为 0..2 且 d 为 0..1。');
  if (order.parameters) validateFixedArimaParameters(order.parameters, order, false);
}

/** 采用条件最小二乘拟合当前支持的 ARIMA 规格。 */
function arimaParameters(values: number[], order?: ArimaOrder): ArimaFit {
  const selectedOrder = order ?? { p: 1, d: 0, q: 0 };
  validateArimaOrder(selectedOrder);
  if (!isLegacyArimaOrder(selectedOrder)) {
    const specification = createGenericArimaSpecification(selectedOrder);
    return { intercept: 0, phi: 0, model: 'generic', generic: fitGenericArima(values, specification) };
  }
  if (selectedOrder.p === 0 && selectedOrder.d === 1 && selectedOrder.q === 1) return arima011Parameters(values, selectedOrder.includeConstant ?? false);
  if (selectedOrder.d === 1) {
    const includeConstant = selectedOrder.includeConstant ?? false;
    return selectedOrder.p === 0 && selectedOrder.q === 1
      ? arima011Parameters(values, includeConstant)
      : arima112Parameters(values, includeConstant);
  }
  if (selectedOrder.p === 2) return arima200Parameters(values);
  const previous = values.slice(0, -1);
  const current = values.slice(1);
  const previousMean = mean(previous);
  const currentMean = mean(current);
  const denominator = previous.reduce((sum, value) => sum + (value - previousMean) ** 2, 0);
  if (denominator <= 1e-12) throw new Error('ARIMA(1,0,0) 无法拟合：历史序列缺少可估计的变化。');
  const phi = current.reduce((sum, value, index) => sum + (previous[index] - previousMean) * (value - currentMean), 0) / denominator;
  if (!Number.isFinite(phi) || Math.abs(phi) >= 1) throw new Error('ARIMA(1,0,0) 无法拟合：估计结果不满足平稳性条件。');
  return { intercept: currentMean - phi * previousMean, phi };
}

function arimaFitted(values: number[], order?: ArimaOrder): number[] {
  const fit = arimaParameters(values, order);
  if (fit.model === 'generic' && fit.generic) return genericArimaFitted(values, fit.generic);
  if (fit.model === 'arima-011') return arima011Fitted(values, fit);
  if (fit.differenced) return arima112Fitted(values, fit);
  if (fit.model === 'arima-200') return arima200Fitted(values, fit);
  const { intercept, phi } = fit;
  return values.map((value, index) => index === 0 ? value : intercept + phi * values[index - 1]);
}

function arimaForecast(values: number[], horizon: number, order?: ArimaOrder): number[] {
  const fit = arimaParameters(values, order);
  if (fit.model === 'generic' && fit.generic) return genericArimaForecast(values, horizon, fit.generic);
  if (fit.model === 'arima-011') return arima011Forecast(values, horizon, fit);
  if (fit.differenced) return arima112Forecast(values, horizon, fit);
  if (fit.model === 'arima-200') return arima200Forecast(values, horizon, fit);
  const { intercept, phi } = fit;
  const forecasts: number[] = [];
  let previous = values[values.length - 1];
  for (let index = 0; index < horizon; index += 1) {
    previous = intercept + phi * previous;
    forecasts.push(previous);
  }
  return forecasts;
}

function arimaForecastErrorScales(values: number[], horizon: number, order?: ArimaOrder): number[] {
  const fit = arimaParameters(values, order);
  if (fit.model === 'generic' && fit.generic) return genericArimaForecastErrorScales(horizon, fit.generic);
  if (fit.model === 'arima-011') return arima011ForecastErrorScales(horizon, fit);
  if (fit.differenced) return arima112ForecastErrorScales(horizon, fit);
  if (fit.model === 'arima-200') return arima200ForecastErrorScales(horizon, fit);
  const { phi } = fit;
  return Array.from({ length: horizon }, (_, index) => Math.sqrt(Array.from({ length: index + 1 }, (_, lag) => phi ** (2 * lag)).reduce((sum, value) => sum + value, 0)));
}

function isLegacyArimaOrder(order?: ArimaOrder): boolean {
  const selected = order ?? { p: 1, d: 0, q: 0 };
  return !selected.parameters && ((selected.p === 1 && selected.d === 0 && selected.q === 0)
    || (selected.p === 2 && selected.d === 0 && selected.q === 0)
    || (selected.p === 0 && selected.d === 1 && selected.q === 1)
    || (selected.p === 1 && selected.d === 1 && selected.q === 2 && selected.includeConstant !== false));
}

function minimumArimaSamples(order: ArimaOrder): number {
  if (isLegacyArimaOrder(order)) return order.d === 1 ? 12 : order.p === 2 ? 8 : 6;
  if (order.p === 1 && order.d === 1 && order.q === 2) return 12;
  return Math.max(7, order.d + Math.max(1, order.p, order.q) + 7 + order.p + order.q);
}

function arimaMetricWarmup(order?: ArimaOrder): number {
  const selected = order ?? { p: 1, d: 0, q: 0 };
  return selected.d;
}

function createGenericArimaSpecification(order: ArimaOrder): GenericArimaSpecification {
  return {
    p: order.p,
    d: order.d,
    q: order.q,
    seasonalP: 0,
    seasonalD: 0,
    seasonalQ: 0,
    seasonLength: 1,
    includeConstant: order.includeConstant ?? order.d === 0,
    fixedParameters: order.parameters,
  };
}

function fitGenericArima(values: number[], specification: GenericArimaSpecification): GenericArimaFit {
  const cacheKey = JSON.stringify(specification);
  const cached = genericArimaFitCache.get(values)?.get(cacheKey);
  if (cached) return cached;
  const transformedValues = differenceSeries(values, specification.d, specification.seasonalD, specification.seasonLength);
  const requiredLag = genericArimaWarmup(specification);
  if (transformedValues.length <= requiredLag + 5 || transformedValues.some((value) => !Number.isFinite(value))) {
    throw new Error('ARIMA 通用阶数拟合失败：差分后有效样本不足。');
  }

  if (specification.fixedParameters) {
    const fixed = specification.fixedParameters;
    const encoded = [
      fixed.intercept,
      ...fixed.nonSeasonalAr,
      ...fixed.seasonalAr,
      ...fixed.nonSeasonalMa,
      ...fixed.seasonalMa,
    ];
    if (!isValidGenericParameters(encoded, specification)) throw new Error('固定 ARIMA 参数不满足有限性、平稳性或可逆性边界。');
    const decoded = decodeGenericParameters(encoded, specification);
    const backcast = genericArimaUnconditionalBackcast(transformedValues, decoded);
    if (backcast.innovations.length < 6 || !backcast.innovations.every(Number.isFinite)) throw new Error('固定 ARIMA 参数无法生成足够的有限残差。');
    const result: GenericArimaFit = {
      specification,
      transformedValues,
      ...decoded,
      innovations: backcast.innovations,
      unconditionalSumOfSquares: backcast.unconditionalSumOfSquares,
      backcastCount: backcast.backcastCount,
      warmup: 0,
      parameterSource: 'fixed',
    };
    const cache = genericArimaFitCache.get(values) ?? new Map<string, GenericArimaFit>();
    cache.set(cacheKey, result);
    genericArimaFitCache.set(values, cache);
    return result;
  }

  const parameterCount = 1 + specification.p + specification.seasonalP + specification.q + specification.seasonalQ;
  const dynamicParameterCount = specification.p + specification.seasonalP + specification.q + specification.seasonalQ;
  const activeIndices: number[] = [];
  if (specification.includeConstant) activeIndices.push(0);
  for (let index = 1; index < parameterCount; index += 1) activeIndices.push(index);

  // Aligns with Predictor.Net ParamEstimator + SharedMath NLOptimizer (Nelder-Mead)
  // over ARMAParamObjective's Box-Jenkins unconditional least squares with consecutive
  // backcast convergence tolerance 0.005 and Yule-Walker AR/SAR initialization.
  const ywStart = initialYuleWalkerGenericStart(transformedValues, specification, parameterCount);
  const scale = Math.max(standardDeviation(transformedValues), Math.abs(mean(transformedValues)), 1);
  const pack = (full: readonly number[]) => activeIndices.map((index) => full[index]!);
  const unpack = (reduced: readonly number[]) => {
    const full = Array.from({ length: parameterCount }, () => 0);
    activeIndices.forEach((index, pos) => { full[index] = reduced[pos]!; });
    return full;
  };
  const evalReduced = (reduced: readonly number[]) => {
    const full = unpack(reduced);
    if (!isValidGenericParameters(full, specification)) return 1e300;
    const decoded = decodeGenericParameters(full, specification);
    const score = genericArimaUnconditionalBackcast(transformedValues, decoded, { earlyStopTolerance: 0.005 }).unconditionalSumOfSquares;
    return Number.isFinite(score) ? score : 1e300;
  };
  const nelderMead = (
    startReduced: readonly number[],
    stepSizes: readonly number[],
    tolerance: number,
    coordTolerance: number,
    maxIterations: number,
  ): { point: number[]; score: number } => {
    const dim = startReduced.length;
    if (dim === 0) return { point: [], score: evalReduced([]) };
    let simplex: number[][] = [[...startReduced]];
    for (let i = 0; i < dim; i += 1) {
      const vertex = [...startReduced];
      const delta = stepSizes[i]!;
      vertex[i] = vertex[i]! + delta;
      if (evalReduced(vertex) >= 1e299) {
        vertex[i] = startReduced[i]! - delta;
      }
      if (evalReduced(vertex) >= 1e299) {
        vertex[i] = startReduced[i]! + delta * 0.25;
      }
      simplex.push(vertex);
    }
    let scores = simplex.map((vertex) => evalReduced(vertex));
    const centroid = new Array<number>(dim);
    for (let iter = 0; iter < maxIterations; iter += 1) {
      const order = Array.from({ length: dim + 1 }, (_, i) => i).sort((a, b) => scores[a]! - scores[b]!);
      simplex = order.map((idx) => simplex[idx]!);
      scores = order.map((idx) => scores[idx]!);
      const bestScore = scores[0]!;
      const worstScore = scores[dim]!;
      let maxCoordSpan = 0;
      for (let j = 0; j < dim; j += 1) {
        const span = Math.abs(simplex[dim]![j]! - simplex[0]![j]!);
        if (span > maxCoordSpan) maxCoordSpan = span;
      }
      if (worstScore - bestScore <= tolerance && maxCoordSpan <= coordTolerance) break;
      for (let j = 0; j < dim; j += 1) {
        let sum = 0;
        for (let k = 0; k < dim; k += 1) sum += simplex[k]![j]!;
        centroid[j] = sum / dim;
      }
      const worst = simplex[dim]!;
      const reflected = centroid.map((c, j) => c + (c - worst[j]!));
      const reflectedScore = evalReduced(reflected);
      if (reflectedScore >= bestScore && reflectedScore < scores[dim - 1]!) {
        simplex[dim] = reflected;
        scores[dim] = reflectedScore;
        continue;
      }
      if (reflectedScore < bestScore) {
        const expanded = centroid.map((c, j) => c + 2 * (reflected[j]! - c));
        const expandedScore = evalReduced(expanded);
        if (expandedScore < reflectedScore) {
          simplex[dim] = expanded;
          scores[dim] = expandedScore;
        } else {
          simplex[dim] = reflected;
          scores[dim] = reflectedScore;
        }
        continue;
      }
      if (reflectedScore < worstScore) {
        const contracted = centroid.map((c, j) => c + 0.5 * (reflected[j]! - c));
        const contractedScore = evalReduced(contracted);
        if (contractedScore <= reflectedScore) {
          simplex[dim] = contracted;
          scores[dim] = contractedScore;
          continue;
        }
      } else {
        const contracted = centroid.map((c, j) => c + 0.5 * (worst[j]! - c));
        const contractedScore = evalReduced(contracted);
        if (contractedScore < worstScore) {
          simplex[dim] = contracted;
          scores[dim] = contractedScore;
          continue;
        }
      }
      const bestVertex = simplex[0]!;
      for (let k = 1; k <= dim; k += 1) {
        simplex[k] = simplex[k]!.map((value, j) => bestVertex[j]! + 0.5 * (value - bestVertex[j]!));
        scores[k] = evalReduced(simplex[k]!);
      }
    }
    const finalOrder = Array.from({ length: dim + 1 }, (_, i) => i).sort((a, b) => scores[a]! - scores[b]!);
    return { point: simplex[finalOrder[0]!]!, score: scores[finalOrder[0]!]! };
  };

  let best: number[] = ywStart;
  let bestScore = Number.POSITIVE_INFINITY;
  const usePredictorNelderMead = !specification.includeConstant && dynamicParameterCount > 0 && dynamicParameterCount <= 4;
  if (usePredictorNelderMead) {
    const startReduced = pack(ywStart);
    const primarySteps = activeIndices.map((idx) => (idx === 0 ? -0.1 * scale : -0.1));
    const coarseSteps = activeIndices.map((idx) => (idx === 0 ? 1e-3 * scale : 1e-3));
    const fineSteps = activeIndices.map((idx) => (idx === 0 ? 1e-6 * scale : 1e-6));
    const pass1 = nelderMead(startReduced, primarySteps, 1e-12, 1e-11, 1500);
    const pass2 = nelderMead(pass1.point, coarseSteps, 1e-14, 1e-11, 1000);
    const pass3 = nelderMead(pass2.point, fineSteps, 1e-15, 1e-11, 800);
    // Final coordinate polish along each active axis (step down to 1e-11) eliminates
    // simplex stagnation along sharp backcast-threshold ridges without altering the basin.
    let polished = [...pass3.point];
    let polishedScore = pass3.score;
    for (const step of [1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10]) {
      let improved = true;
      let sweep = 0;
      while (improved && sweep < 32) {
        improved = false;
        sweep += 1;
        for (let j = 0; j < polished.length; j += 1) {
          const delta = activeIndices[j] === 0 ? step * scale : step;
          for (const dir of [-1, 1]) {
            const cand = [...polished];
            cand[j] = cand[j]! + dir * delta;
            const sc = evalReduced(cand);
            if (sc + 1e-15 < polishedScore) {
              polished = cand;
              polishedScore = sc;
              improved = true;
            }
          }
        }
      }
    }
    if (polishedScore < 1e299) {
      best = unpack(polished);
      bestScore = polishedScore;
    }
  }

  if (!Number.isFinite(bestScore) || !isValidGenericParameters(best, specification)) {
    const zeroInnovationStart = Array.from({ length: parameterCount }, () => 0);
    if (specification.includeConstant) zeroInnovationStart[0] = mean(transformedValues);
    const regressionStart = initialGenericArParameters(transformedValues, specification, parameterCount);
    const starts = createGenericArimaStarts(
      [ywStart, zeroInnovationStart, regressionStart].filter((parameters): parameters is number[] => parameters !== null),
      specification,
      mean(transformedValues),
    );
    const scoredStarts = starts
      .map((parameters) => ({ parameters, score: genericArimaConditionalScore(transformedValues, specification, parameters, requiredLag) }))
      .filter(({ score }) => Number.isFinite(score))
      .sort((left, right) => left.score - right.score);
    const promisingStarts = scoredStarts.slice(0, 12).map(({ parameters }) => parameters);
    best = promisingStarts[0] ?? starts[0] ?? zeroInnovationStart;
    bestScore = genericArimaScore(transformedValues, specification, best);
    for (const start of promisingStarts.slice(1)) {
      const score = genericArimaScore(transformedValues, specification, start);
      if (score < bestScore) {
        best = start;
        bestScore = score;
      }
    }
    const allCoefficientSteps = [0.5, 0.1, 0.02, 0.004, 0.0008, 0.00016, 0.000032, 0.0000064, 0.00000128];
    const interceptSteps = allCoefficientSteps.map((step) => scale * step);
    for (let stage = 0; stage < allCoefficientSteps.length; stage += 1) {
      let improved = true;
      let sweep = 0;
      while (improved && sweep < 24) {
        improved = false;
        sweep += 1;
        for (let index = specification.includeConstant ? 0 : 1; index < parameterCount; index += 1) {
          const step = index === 0 ? interceptSteps[stage]! : allCoefficientSteps[stage]!;
          for (const direction of [-1, 1]) {
            const candidate = [...best];
            candidate[index] = candidate[index]! + direction * step;
            if (!isValidGenericParameters(candidate, specification)) continue;
            const score = genericArimaScore(transformedValues, specification, candidate);
            if (score + 1e-12 < bestScore) {
              best = candidate;
              bestScore = score;
              improved = true;
            }
          }
        }
      }
    }
  }
  if (!Number.isFinite(bestScore) || !isValidGenericParameters(best, specification)) {
    throw new Error('ARIMA 通用阶数无法拟合：条件最小二乘优化未收敛。');
  }
  const decoded = decodeGenericParameters(best, specification);
  const backcast = genericArimaUnconditionalBackcast(transformedValues, decoded);
  if (backcast.innovations.length < 6 || !backcast.innovations.every(Number.isFinite)) throw new Error('ARIMA 通用阶数无法拟合：有效残差不足。');
  const result: GenericArimaFit = {
    specification,
    transformedValues,
    ...decoded,
    innovations: backcast.innovations,
    unconditionalSumOfSquares: backcast.unconditionalSumOfSquares,
    backcastCount: backcast.backcastCount,
    warmup: 0,
    parameterSource: 'estimated',
  };
  const cache = genericArimaFitCache.get(values) ?? new Map<string, GenericArimaFit>();
  cache.set(cacheKey, result);
  genericArimaFitCache.set(values, cache);
  return result;
}

function describeArimaModel(
  values: number[],
  method: Exclude<TimeSeriesMethod, 'auto'>,
  arimaOrder?: ArimaOrder,
  seasonalArimaOrder?: SeasonalArimaOrder,
): TimeSeriesArimaModelDiagnostics | undefined {
  if (method === 'arima' && arimaOrder) {
    const arimaFit = arimaParameters(values, arimaOrder);
    if (arimaFit.generic) return describeGenericArimaFit(arimaFit.generic);
    const fitted = arimaFitted(values, arimaOrder);
    const residuals = arimaFit.innovations
      ? [...arimaFit.innovations]
      : values.map((value, index) => value - fitted[index]!).slice(arimaMetricWarmup(arimaOrder));
    const includeConstant = arimaFit.includeConstant ?? arimaOrder.includeConstant ?? arimaOrder.d === 0;
    const nonSeasonalAr = arimaOrder.p === 0
      ? []
      : [arimaFit.phi, ...(arimaOrder.p === 2 ? [arimaFit.phi2 ?? 0] : [])];
    // Legacy routines use (1 + theta B)e internally; diagnostics expose the
    // Oracle/public (1 - theta B)e coefficient convention.
    const nonSeasonalMa = arimaOrder.q === 0
      ? []
      : [-(arimaFit.theta1 ?? 0), ...(arimaOrder.q === 2 ? [-(arimaFit.theta2 ?? 0)] : [])];
    return createArimaDiagnostics({
      includeConstant,
      intercept: arimaFit.intercept,
      nonSeasonalAr,
      nonSeasonalMa,
      seasonalAr: [],
      seasonalMa: [],
      residuals,
    });
  }
  if (method !== 'seasonal-arima' || !seasonalArimaOrder || isLegacySeasonalArimaOrder(seasonalArimaOrder)) return undefined;
  return describeGenericArimaFit(fitGenericArima(values, createGenericSeasonalSpecification(seasonalArimaOrder)));
}

function describeGenericArimaFit(fit: GenericArimaFit): TimeSeriesArimaModelDiagnostics {
  return createArimaDiagnostics({
    estimation: 'unconditional-least-squares',
    residualInitialization: 'one-pass-full-length-backcast',
    parameterSource: fit.parameterSource,
    includeConstant: fit.specification.includeConstant,
    intercept: fit.intercept,
    nonSeasonalAr: fit.arCoefficients,
    nonSeasonalMa: fit.maCoefficients,
    seasonalAr: fit.seasonalArCoefficients,
    seasonalMa: fit.seasonalMaCoefficients,
    residuals: fit.innovations,
    unconditionalSumOfSquares: fit.unconditionalSumOfSquares,
    backcastCount: fit.backcastCount,
  });
}

function createArimaDiagnostics(input: {
  estimation?: TimeSeriesArimaModelDiagnostics['estimation'];
  residualInitialization?: TimeSeriesArimaModelDiagnostics['residualInitialization'];
  parameterSource?: TimeSeriesArimaModelDiagnostics['parameterSource'];
  includeConstant: boolean;
  intercept: number;
  nonSeasonalAr: readonly number[];
  nonSeasonalMa: readonly number[];
  seasonalAr: readonly number[];
  seasonalMa: readonly number[];
  residuals: readonly number[];
  unconditionalSumOfSquares?: number;
  backcastCount?: number;
}): TimeSeriesArimaModelDiagnostics {
  const residualSumOfSquares = input.residuals.reduce((sum, value) => sum + value ** 2, 0);
  const effectiveObservations = input.residuals.length;
  const parameterCount = input.nonSeasonalAr.length + input.seasonalAr.length + input.nonSeasonalMa.length + input.seasonalMa.length + (input.includeConstant ? 1 : 0);
  if (effectiveObservations <= parameterCount + 1 || !Number.isFinite(residualSumOfSquares) || residualSumOfSquares <= 0) {
    throw new Error('ARIMA 信息准则无法计算：有效残差或参数数量无效。');
  }
  const meanSquaredError = residualSumOfSquares / effectiveObservations;
  const logMeanSquaredError = Math.log(meanSquaredError);
  const aic = logMeanSquaredError + 2 * parameterCount / effectiveObservations;
  const aicc = aic + 2 * parameterCount * (parameterCount + 1) / Math.max(1, effectiveObservations * (effectiveObservations - parameterCount - 1));
  const bic = logMeanSquaredError + parameterCount * Math.log(effectiveObservations) / effectiveObservations;
  return {
    estimation: input.estimation ?? 'conditional-sum-of-squares',
    residualInitialization: input.residualInitialization ?? 'zero-presample',
    informationCriterion: 'BIC',
    parameterSource: input.parameterSource ?? 'estimated',
    includeConstant: input.includeConstant,
    parameterCount,
    effectiveObservations,
    residualSumOfSquares,
    ...(input.unconditionalSumOfSquares === undefined ? {} : { unconditionalSumOfSquares: input.unconditionalSumOfSquares }),
    ...(input.backcastCount === undefined ? {} : { backcastCount: input.backcastCount }),
    aic,
    aicc,
    bic,
    intercept: input.intercept,
    nonSeasonalAr: [...input.nonSeasonalAr],
    nonSeasonalMa: [...input.nonSeasonalMa],
    seasonalAr: [...input.seasonalAr],
    seasonalMa: [...input.seasonalMa],
  };
}

function createGenericArimaStarts(baseStarts: readonly number[][], specification: GenericArimaSpecification, transformedCenter: number): number[][] {
  const maOffset = 1 + specification.p + specification.seasonalP;
  const maCount = specification.q + specification.seasonalQ;
  const dynamicParameterCount = specification.p + specification.seasonalP + maCount;
  const starts: number[][] = [];
  const seen = new Set<string>();
  const append = (parameters: number[]) => {
    if (!isValidGenericParameters(parameters, specification)) return;
    const key = parameters.map((value) => value.toFixed(12)).join('|');
    if (seen.has(key)) return;
    seen.add(key);
    starts.push(parameters);
  };
  const appendMaGrid = (base: readonly number[], position: number, current: number[]) => {
    if (position >= maCount) {
      append(current);
      return;
    }
    // Conditional sums of squares can have a flat or locally adverse path
    // between theta=0 and a boundary solution. Oracle's public Bakery
    // examples include MA coefficients near +/-1, so seed every supported
    // MA dimension on both sides of the basin before deterministic descent.
    for (const value of [-0.9, 0, 0.9]) {
      const candidate = [...current];
      candidate[maOffset + position] = value;
      appendMaGrid(base, position + 1, candidate);
    }
  };
  for (const base of baseStarts) {
    append([...base]);
    if (maCount > 0) appendMaGrid(base, 0, [...base]);
  }
  if (dynamicParameterCount <= 2
    || (specification.p === 2 && specification.seasonalP === 0 && maCount <= 1)
    || (dynamicParameterCount === 4 && (specification.seasonalP > 0 || specification.seasonalQ > 0))) {
    const gridBase = Array.from({ length: 1 + dynamicParameterCount }, () => 0);
    const appendCoefficientGrid = (position: number, current: number[]) => {
      if (position >= dynamicParameterCount) {
        if (specification.includeConstant) {
          const decoded = decodeGenericParameters(current, specification);
          const longRunCoefficient = decoded.arLags.reduce((sum, item) => sum + item.coefficient, 0);
          current[0] = Number.isFinite(longRunCoefficient) ? transformedCenter * (1 - longRunCoefficient) : 0;
        }
        append(current);
        return;
      }
      const isFirstOfSecondOrderAr = (position === 0 && specification.p === 2)
        || (position === specification.p && specification.seasonalP === 2);
      const isSecondOfSecondOrderAr = (position === 1 && specification.p === 2)
        || (position === specification.p + 1 && specification.seasonalP === 2);
      const values = isFirstOfSecondOrderAr
        ? Array.from({ length: 31 }, (_, index) => -1.5 + index * 0.1)
        : isSecondOfSecondOrderAr
          ? Array.from({ length: 20 }, (_, index) => -0.95 + index * 0.1)
          : [-0.95, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 0.95];
      for (const value of values) {
        const candidate = [...current];
        candidate[position + 1] = value;
        appendCoefficientGrid(position + 1, candidate);
      }
    };
    appendCoefficientGrid(0, gridBase);
  } else if (dynamicParameterCount <= 4) {
    // A full Cartesian grid becomes pathological at ARIMA(2,0,2): the
    // previous 31*20*9*9 expansion created more than 50,000 starts before a
    // single unconditional fit. A fixed Halton lattice covers every supported
    // coefficient dimension deterministically with bounded work and without a
    // random or data-specific shortcut.
    const gridBase = Array.from({ length: 1 + dynamicParameterCount }, () => 0);
    const bases = [2, 3, 5, 7];
    for (let sample = 1; sample <= 256; sample += 1) {
      const candidate = [...gridBase];
      for (let position = 0; position < dynamicParameterCount; position += 1) {
        const unit = halton(sample, bases[position]!);
        const isFirstOfSecondOrderAr = (position === 0 && specification.p === 2)
          || (position === specification.p && specification.seasonalP === 2);
        candidate[position + 1] = isFirstOfSecondOrderAr
          ? -1.5 + unit * 3
          : -0.95 + unit * 1.9;
      }
      if (specification.includeConstant) {
        const decoded = decodeGenericParameters(candidate, specification);
        const longRunCoefficient = decoded.arLags.reduce((sum, item) => sum + item.coefficient, 0);
        candidate[0] = Number.isFinite(longRunCoefficient) ? transformedCenter * (1 - longRunCoefficient) : 0;
      }
      append(candidate);
    }
  }
  if (specification.p === 2 && specification.seasonalP === 0 && maCount <= 2) {
    const appendNearUnitRootMaGrid = (base: number[], position: number) => {
      if (position >= maCount) {
        append(base);
        return;
      }
      for (const value of [-0.95, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 0.95]) {
        const candidate = [...base];
        candidate[maOffset + position] = value;
        appendNearUnitRootMaGrid(candidate, position + 1);
      }
    };
    for (let phi1 = -1.5; phi1 <= 1.500001; phi1 += 0.1) {
      for (const persistence of [0.9, 0.97, 0.995]) {
        const candidate = Array.from({ length: 1 + dynamicParameterCount }, () => 0);
        candidate[1] = phi1;
        candidate[2] = persistence - phi1;
        if (specification.includeConstant) candidate[0] = transformedCenter * (1 - persistence);
        appendNearUnitRootMaGrid(candidate, 0);
      }
    }
  }
  return starts;
}

function halton(index: number, base: number): number {
  let fraction = 1;
  let result = 0;
  let remaining = index;
  while (remaining > 0) {
    fraction /= base;
    result += fraction * (remaining % base);
    remaining = Math.floor(remaining / base);
  }
  return result;
}

function yuleWalkerEstimates(values: readonly number[], order: number, lagStep: number): number[] {
  if (order <= 0) return [];
  const n = values.length;
  const avg = mean(values as number[]);
  let denom = 0;
  for (let i = 0; i < n; i += 1) {
    const diff = values[i]! - avg;
    denom += diff * diff;
  }
  if (denom <= 1e-18) return Array.from({ length: order }, () => 0);
  const acf = (lag: number) => {
    if (lag >= n) return 0;
    let sum = 0;
    for (let i = lag; i < n; i += 1) sum += (values[i]! - avg) * (values[i - lag]! - avg);
    return sum / denom;
  };
  if (order === 1) {
    const r1 = acf(lagStep);
    return [Math.max(-0.95, Math.min(0.95, r1))];
  }
  if (order === 2) {
    const r1 = acf(lagStep);
    const r2 = acf(2 * lagStep);
    const det = 1 - r1 * r1;
    if (Math.abs(det) <= 1e-12) return [0, 0];
    const phi1 = (r1 - r1 * r2) / det;
    const phi2 = (r2 - r1 * r1) / det;
    return isStationaryArima200(phi1, phi2) ? [phi1, phi2] : [0, 0];
  }
  return Array.from({ length: order }, () => 0);
}

function initialYuleWalkerGenericStart(
  values: readonly number[],
  specification: GenericArimaSpecification,
  parameterCount: number,
): number[] {
  const parameters = Array.from({ length: parameterCount }, () => 0);
  const ar = yuleWalkerEstimates(values, specification.p, 1);
  const sar = yuleWalkerEstimates(values, specification.seasonalP, specification.seasonLength);
  let offset = 1;
  for (const coef of ar) parameters[offset++] = coef;
  for (const coef of sar) parameters[offset++] = coef;
  if (specification.includeConstant) {
    const decoded = decodeGenericParameters(parameters, specification);
    const longRun = decoded.arLags.reduce((sum, item) => sum + item.coefficient, 0);
    parameters[0] = Number.isFinite(longRun) ? mean(values as number[]) * (1 - longRun) : 0;
  }
  return isValidGenericParameters(parameters, specification) ? parameters : Array.from({ length: parameterCount }, () => 0);
}

function initialGenericArParameters(values: readonly number[], specification: GenericArimaSpecification, parameterCount: number): number[] | null {
  const maximumLag = Math.max(1, specification.p, specification.seasonalP * specification.seasonLength);
  const design: number[][] = [];
  const response: number[] = [];
  for (let index = maximumLag; index < values.length; index += 1) {
    const row = specification.includeConstant ? [1] : [];
    for (let lag = 1; lag <= specification.p; lag += 1) row.push(values[index - lag]!);
    for (let lag = 1; lag <= specification.seasonalP; lag += 1) row.push(values[index - lag * specification.seasonLength]!);
    design.push(row);
    response.push(values[index]!);
  }
  if (design.length <= design[0]!.length + 2) return null;
  try {
    const coefficients = multiplyMatrixVector(invertMatrix(multiplyTransposeByMatrix(design)), multiplyTransposeByVector(design, response));
    const parameters = Array.from({ length: parameterCount }, () => 0);
    parameters[0] = specification.includeConstant ? coefficients[0]! : 0;
    const arOffset = specification.includeConstant ? 1 : 0;
    for (let index = 0; index < specification.p + specification.seasonalP; index += 1) {
      parameters[index + 1] = coefficients[index + arOffset]!;
    }
    return parameters.every(Number.isFinite) ? parameters : null;
  } catch {
    return null;
  }
}

function genericArimaWarmup(specification: GenericArimaSpecification): number {
  return Math.max(
    1,
    specification.p,
    specification.q,
    specification.seasonalP * specification.seasonLength,
    specification.seasonalQ * specification.seasonLength,
  );
}

function decodeGenericParameters(parameters: readonly number[], specification: GenericArimaSpecification): Omit<GenericArimaFit, 'specification' | 'transformedValues' | 'innovations' | 'unconditionalSumOfSquares' | 'backcastCount' | 'warmup' | 'parameterSource'> {
  let offset = 0;
  const intercept = parameters[offset++] ?? 0;
  const arCoefficients = parameters.slice(offset, offset + specification.p);
  offset += specification.p;
  const seasonalArCoefficients = parameters.slice(offset, offset + specification.seasonalP);
  offset += specification.seasonalP;
  const maCoefficients = parameters.slice(offset, offset + specification.q);
  offset += specification.q;
  const seasonalMaCoefficients = parameters.slice(offset, offset + specification.seasonalQ);
  const arLags = combineLagCoefficients(arCoefficients, seasonalArCoefficients, specification.seasonLength, -1);
  // Oracle Predictor reports MA coefficients using the conventional
  // (1 - theta B)(1 - Theta B^s) innovation polynomial. Predictions
  // therefore subtract the individual MA innovations and add their
  // multiplicative cross term. Keeping the public coefficients positive
  // while negating the lag inputs preserves that contract:
  //   -theta e[t-1] - Theta e[t-s] + theta*Theta e[t-s-1].
  // The former implementation added both individual innovation terms,
  // which made valid Oracle ARIMA/SARIMA parameters numerically diverge.
  const maLags = combineLagCoefficients(
    maCoefficients.map((coefficient) => -coefficient),
    seasonalMaCoefficients.map((coefficient) => -coefficient),
    specification.seasonLength,
    1,
  );
  return { intercept, arCoefficients, seasonalArCoefficients, maCoefficients, seasonalMaCoefficients, arLags, maLags };
}

function combineLagCoefficients(nonSeasonal: readonly number[], seasonal: readonly number[], seasonLength: number, crossSign: number): GenericLagCoefficient[] {
  const coefficients = new Map<number, number>();
  const add = (lag: number, coefficient: number) => coefficients.set(lag, (coefficients.get(lag) ?? 0) + coefficient);
  nonSeasonal.forEach((coefficient, index) => add(index + 1, coefficient));
  seasonal.forEach((coefficient, index) => add((index + 1) * seasonLength, coefficient));
  nonSeasonal.forEach((nonSeasonalCoefficient, nonSeasonalIndex) => seasonal.forEach((seasonalCoefficient, seasonalIndex) => {
    add((nonSeasonalIndex + 1) + (seasonalIndex + 1) * seasonLength, crossSign * nonSeasonalCoefficient * seasonalCoefficient);
  }));
  return [...coefficients.entries()]
    .filter(([, coefficient]) => Number.isFinite(coefficient) && Math.abs(coefficient) > 1e-12)
    .map(([lag, coefficient]) => ({ lag, coefficient }))
    .sort((left, right) => left.lag - right.lag);
}

function isValidGenericParameters(parameters: readonly number[], specification: GenericArimaSpecification): boolean {
  const decoded = decodeGenericParameters(parameters, specification);
  return [decoded.intercept, ...decoded.arCoefficients, ...decoded.seasonalArCoefficients, ...decoded.maCoefficients, ...decoded.seasonalMaCoefficients].every(Number.isFinite)
    && isStableCoefficientVector(decoded.arCoefficients)
    && isStableCoefficientVector(decoded.seasonalArCoefficients)
    && isInvertibleCoefficientVector(decoded.maCoefficients)
    && isInvertibleCoefficientVector(decoded.seasonalMaCoefficients);
}

function isStableCoefficientVector(coefficients: readonly number[]): boolean {
  if (coefficients.length < 2) return coefficients.every((coefficient) => Math.abs(coefficient) < 0.999);
  // 二阶 AR 的单个系数可以超过 1，但联合特征根仍处于单位圆外。
  // Oracle Bakery/French Bread 的 ARIMA(2,1,1) 即属于这种合法情形；
  // 逐系数裁剪会把真实最优点排除在搜索空间之外。
  return coefficients.length === 2 && isStationaryArima200(coefficients[0]!, coefficients[1]!);
}

function isInvertibleCoefficientVector(coefficients: readonly number[]): boolean {
  if (coefficients.length < 2) return coefficients.every((coefficient) => Math.abs(coefficient) < 0.999);
  const [theta1, theta2] = coefficients;
  return theta2 > -0.999 && theta2 < 0.999 && theta1 + theta2 < 0.999 && theta2 - theta1 < 0.999;
}

function genericArimaScore(values: readonly number[], specification: GenericArimaSpecification, parameters: readonly number[]): number {
  if (!isValidGenericParameters(parameters, specification)) return Number.POSITIVE_INFINITY;
  const decoded = decodeGenericParameters(parameters, specification);
  const score = genericArimaUnconditionalBackcast(values, decoded).unconditionalSumOfSquares;
  return Number.isFinite(score) ? score : Number.POSITIVE_INFINITY;
}

function genericArimaConditionalScore(values: readonly number[], specification: GenericArimaSpecification, parameters: readonly number[], warmup: number): number {
  if (!isValidGenericParameters(parameters, specification)) return Number.POSITIVE_INFINITY;
  const decoded = decodeGenericParameters(parameters, specification);
  const innovations: number[] = [];
  for (let index = 0; index < values.length; index += 1) {
    let prediction = decoded.intercept;
    for (const { lag, coefficient } of decoded.arLags) if (index >= lag) prediction += coefficient * values[index - lag]!;
    for (const { lag, coefficient } of decoded.maLags) if (index >= lag) prediction += coefficient * (innovations[index - lag] ?? 0);
    innovations.push(values[index]! - prediction);
  }
  const score = innovations.slice(warmup).reduce((sum, innovation) => sum + innovation ** 2, 0);
  return Number.isFinite(score) ? score : Number.POSITIVE_INFINITY;
}

/**
 * Box-Jenkins 无条件最小二乘的一次完整回推。
 *
 * Oracle Predictor 的公开说明指定该估计方式。公开 Bakery 参数黄金进一步确认：
 * 对差分后的 n 个样本使用 Q=n 个样本前回推值，并在第一次完整回推后计算
 * 样本残差，可以逐值复现其 fitted/residual、RMSE 与 Unconditional Sum of
 * Squares。这里直接实现公开的正向/反向 ARMA 递推，不读取或依赖 Oracle 代码。
 */
function genericArimaUnconditionalBackcast(
  values: readonly number[],
  fit: Pick<GenericArimaFit, 'intercept' | 'arLags' | 'maLags'>,
  options?: { earlyStopTolerance?: number },
): { innovations: number[]; unconditionalSumOfSquares: number; backcastCount: number } {
  const n = values.length;
  const backcastCap = options?.earlyStopTolerance !== undefined ? Math.max(n, 100) : n;
  if (n < 1) return { innovations: [], unconditionalSumOfSquares: 0, backcastCount: 0 };

  const arTotal = fit.arLags.reduce((sum, item) => sum + item.coefficient, 0);
  const centerDenominator = 1 - arTotal;
  const center = Math.abs(centerDenominator) > 1e-12 ? fit.intercept / centerDenominator : 0;
  if (!Number.isFinite(center)) return { innovations: [], unconditionalSumOfSquares: Number.POSITIVE_INFINITY, backcastCount: n };

  // The public MA coefficients are represented by theta while maLags stores
  // the signed prediction inputs (-theta, -Theta, +theta*Theta).
  const thetaLags = fit.maLags.map(({ lag, coefficient }) => ({ lag, coefficient: -coefficient }));
  const earlyStopTolerance = options?.earlyStopTolerance;
  const minimumTimeCap = 1 - backcastCap;
  const offset = backcastCap - 1;
  const size = n + backcastCap;
  const centered = new Float64Array(size);
  const backwardInnovations = new Float64Array(n + 1);
  const forwardInnovations = new Float64Array(size);
  values.forEach((value, index) => { centered[index + 1 + offset] = value - center; });

  // Reverse-time recursion: future innovations outside the sample are zero.
  for (let time = n; time >= 1; time -= 1) {
    let innovation = centered[time + offset]!;
    for (const { lag, coefficient } of fit.arLags) {
      if (time + lag <= n) innovation -= coefficient * centered[time + lag + offset]!;
    }
    for (const { lag, coefficient } of thetaLags) {
      if (time + lag <= n) innovation += coefficient * backwardInnovations[time + lag]!;
    }
    if (!Number.isFinite(innovation)) return { innovations: [], unconditionalSumOfSquares: Number.POSITIVE_INFINITY, backcastCount: n };
    backwardInnovations[time] = innovation;
  }

  // Backforecast unavailable observations before the sample (with optional
  // Predictor.Net consecutive convergence cutoff |z[t] - z[t+1]| <= tol).
  let actualBackcastCount = backcastCap;
  for (let k = 0; k < backcastCap; k += 1) {
    const time = -k;
    let value = 0;
    for (const { lag, coefficient } of fit.arLags) {
      const target = time + lag;
      if (target <= n) value += coefficient * centered[target + offset]!;
    }
    for (const { lag, coefficient } of thetaLags) {
      const target = time + lag;
      if (target >= 1 && target <= n) value -= coefficient * backwardInnovations[target]!;
    }
    if (!Number.isFinite(value)) return { innovations: [], unconditionalSumOfSquares: Number.POSITIVE_INFINITY, backcastCount: n };
    centered[time + offset] = value;
    if (earlyStopTolerance !== undefined && k > 0 && Math.abs(value - centered[time + 1 + offset]!) <= earlyStopTolerance) {
      actualBackcastCount = k + 1;
      break;
    }
  }

  // Original-time recursion over backcasts and observed values.
  const startTime = Math.max(minimumTimeCap, 1 - actualBackcastCount);
  let unconditionalSumOfSquares = 0;
  for (let time = startTime; time <= n; time += 1) {
    let innovation = centered[time + offset]!;
    for (const { lag, coefficient } of fit.arLags) {
      if (time - lag >= startTime) innovation -= coefficient * centered[time - lag + offset]!;
    }
    for (const { lag, coefficient } of thetaLags) {
      if (time - lag >= startTime) innovation += coefficient * forwardInnovations[time - lag + offset]!;
    }
    if (!Number.isFinite(innovation)) return { innovations: [], unconditionalSumOfSquares: Number.POSITIVE_INFINITY, backcastCount: n };
    forwardInnovations[time + offset] = innovation;
    unconditionalSumOfSquares += innovation ** 2;
  }
  const innovations = Array.from({ length: n }, (_, index) => forwardInnovations[index + 1 + offset]!);
  return {
    innovations,
    unconditionalSumOfSquares: Number.isFinite(unconditionalSumOfSquares) ? unconditionalSumOfSquares : Number.POSITIVE_INFINITY,
    backcastCount: n,
  };
}

function genericArimaPrediction(values: readonly number[], index: number, fit: Pick<GenericArimaFit, 'intercept' | 'arLags' | 'maLags'>, innovations: readonly number[]): number {
  let prediction = fit.intercept;
  for (const { lag, coefficient } of fit.arLags) if (index >= lag) prediction += coefficient * values[index - lag]!;
  for (const { lag, coefficient } of fit.maLags) if (index >= lag) prediction += coefficient * (innovations[index - lag] ?? 0);
  return prediction;
}

function genericArimaFitted(values: number[], fit: GenericArimaFit): number[] {
  const predictions = fit.transformedValues.map((value, index) => value - fit.innovations[index]!);
  return inverseFittedDifferencing(predictions, values, fit.specification);
}

function genericArimaForecast(values: number[], horizon: number, fit: GenericArimaFit): number[] {
  const transformedHistory = [...fit.transformedValues];
  const innovationHistory = [...fit.innovations];
  const future: number[] = [];
  for (let index = 0; index < horizon; index += 1) {
    const prediction = genericArimaPrediction(transformedHistory, transformedHistory.length, fit, innovationHistory);
    if (!Number.isFinite(prediction)) throw new Error('ARIMA 通用阶数无法生成有限预测。');
    future.push(prediction);
    transformedHistory.push(prediction);
    innovationHistory.push(0);
  }
  const reconstructed = inverseDifferencing([...fit.transformedValues, ...future], values, fit.specification);
  return reconstructed.slice(values.length);
}

function genericArimaForecastErrorScales(horizon: number, fit: GenericArimaFit): number[] {
  const impulse: number[] = [];
  for (let index = 0; index < horizon; index += 1) {
    let value = index === 0 ? 1 : 0;
    for (const { lag, coefficient } of fit.maLags) if (index === lag) value += coefficient;
    for (const { lag, coefficient } of fit.arLags) if (index >= lag) value += coefficient * impulse[index - lag]!;
    impulse.push(value);
  }
  const levelImpulse = integrateImpulse(impulse, fit.specification);
  return Array.from({ length: horizon }, (_, index) => {
    const variance = levelImpulse.slice(0, index + 1).reduce((sum, value) => sum + value ** 2, 0);
    return Math.sqrt(Math.max(variance, Number.EPSILON));
  });
}

function differenceSeries(values: readonly number[], d: number, seasonalD: number, seasonLength: number): number[] {
  let result = [...values];
  for (let index = 0; index < d; index += 1) result = result.slice(1).map((value, position) => value - result[position]!);
  for (let index = 0; index < seasonalD; index += 1) result = result.slice(seasonLength).map((value, position) => value - result[position]!);
  return result;
}

function inverseDifferencing(transformed: readonly number[], original: readonly number[], specification: GenericArimaSpecification): number[] {
  const afterNonSeasonal = specification.d === 1 ? differenceSeries(original, 1, 0, specification.seasonLength) : [...original];
  const afterSeasonal = specification.seasonalD === 1
    ? inverseSeasonalDifference(afterNonSeasonal, transformed, specification.seasonLength)
    : [...transformed];
  return specification.d === 1 ? inverseFirstDifference(original, afterSeasonal) : afterSeasonal;
}

function inverseFittedDifferencing(transformedPredictions: readonly number[], original: readonly number[], specification: GenericArimaSpecification): number[] {
  if (specification.d === 0 && specification.seasonalD === 0) return [...transformedPredictions];
  const fitted = [...original];
  if (specification.d === 1 && specification.seasonalD === 0) {
    for (let index = 0; index < transformedPredictions.length; index += 1) {
      fitted[index + 1] = original[index]! + transformedPredictions[index]!;
    }
    return fitted;
  }
  if (specification.d === 0 && specification.seasonalD === 1) {
    for (let index = 0; index < transformedPredictions.length; index += 1) {
      fitted[index + specification.seasonLength] = original[index]! + transformedPredictions[index]!;
    }
    return fitted;
  }
  const firstDifferences = differenceSeries(original, 1, 0, specification.seasonLength);
  for (let index = 0; index < transformedPredictions.length; index += 1) {
    const differencePosition = index + specification.seasonLength;
    const predictedDifference = firstDifferences[index]! + transformedPredictions[index]!;
    fitted[differencePosition + 1] = original[differencePosition]! + predictedDifference;
  }
  return fitted;
}

function inverseFirstDifference(seedValues: readonly number[], differences: readonly number[]): number[] {
  const result = [seedValues[0]!];
  for (const difference of differences) result.push(result[result.length - 1]! + difference);
  return result;
}

function inverseSeasonalDifference(seedValues: readonly number[], differences: readonly number[], seasonLength: number): number[] {
  const result = seedValues.slice(0, seasonLength);
  for (let index = 0; index < differences.length; index += 1) result.push(result[index]! + differences[index]!);
  return result;
}

function integrateImpulse(impulse: readonly number[], specification: GenericArimaSpecification): number[] {
  let result = [...impulse];
  for (let index = 0; index < specification.d; index += 1) result = result.map((_, position) => result.slice(0, position + 1).reduce((sum, value) => sum + value, 0));
  for (let index = 0; index < specification.seasonalD; index += 1) result = result.map((value, position) => value + (position >= specification.seasonLength ? result[position - specification.seasonLength]! : 0));
  return result;
}

function arima200Parameters(values: number[]): ArimaFit {
  const design = values.slice(2).map((_, index) => [1, values[index + 1]!, values[index]!]);
  const response = values.slice(2);
  let coefficients: number[];
  try {
    const normalMatrix = multiplyTransposeByMatrix(design);
    const inverseNormalMatrix = invertMatrix(normalMatrix);
    coefficients = multiplyMatrixVector(inverseNormalMatrix, multiplyTransposeByVector(design, response));
  } catch {
    throw new Error('ARIMA(2,0,0) 无法拟合：历史序列缺少可估计的变化。');
  }
  const [intercept, phi, phi2] = coefficients;
  if (![intercept, phi, phi2].every(Number.isFinite)
    || !isStationaryArima200(phi, phi2)) {
    throw new Error('ARIMA(2,0,0) 无法拟合：估计结果不满足平稳性或有限性条件。');
  }
  return { intercept, phi, phi2, model: 'arima-200' };
}

function isStationaryArima200(phi: number, phi2: number): boolean {
  // Use the actual second-order stationarity triangle. A 0.98 guard band
  // incorrectly rejects slow but strictly stationary processes such as the
  // public Oracle Bakery ARIMA(2,1,1), whose phi1 + phi2 is about 0.99735.
  const unitRootBoundary = 1 - 1e-9;
  return Math.abs(phi2) < unitRootBoundary
    && phi + phi2 < unitRootBoundary
    && phi2 - phi < unitRootBoundary;
}

function arima200Fitted(values: number[], fit: ArimaFit): number[] {
  const phi2 = fit.phi2 ?? 0;
  return values.map((value, index) => index < 2 ? value : fit.intercept + fit.phi * values[index - 1]! + phi2 * values[index - 2]!);
}

function arima200Forecast(values: number[], horizon: number, fit: ArimaFit): number[] {
  const history = [...values];
  const phi2 = fit.phi2 ?? 0;
  return Array.from({ length: horizon }, () => {
    const index = history.length;
    const forecast = fit.intercept + fit.phi * history[index - 1]! + phi2 * history[index - 2]!;
    history.push(forecast);
    return forecast;
  });
}

function arima200ForecastErrorScales(horizon: number, fit: ArimaFit): number[] {
  const phi2 = fit.phi2 ?? 0;
  const impulse: number[] = [];
  for (let index = 0; index < horizon; index += 1) {
    impulse.push(index === 0 ? 1 : index === 1 ? fit.phi : fit.phi * impulse[index - 1]! + phi2 * impulse[index - 2]!);
  }
  return impulse.map((_, index) => Math.sqrt(impulse.slice(0, index + 1).reduce((sum, value) => sum + value ** 2, 0)));
}

function arima112Parameters(values: number[], includeConstant = true): ArimaFit {
  const differences = values.slice(1).map((value, index) => value - values[index]);
  const initialIntercept = includeConstant ? mean(differences) : 0;
  const initial = [initialIntercept, 0, 0, 0] as const;
  const optimized = optimizeArima112(differences, initial, includeConstant, includeConstant ? 3 : 0);
  const [intercept, phi, theta1, theta2] = optimized;
  const innovations = arima112Innovations(differences, intercept, phi, theta1, theta2);
  const usableInnovations = innovations.slice(3);
  if (!usableInnovations.every(Number.isFinite) || usableInnovations.length < 8) throw new Error('ARIMA(1,1,2) 无法拟合：有效残差不足。');
  return { intercept, phi, includeConstant, theta1, theta2, differenced: true, innovations };
}

function arima011Parameters(values: number[], includeConstant = true): ArimaFit {
  const differences = values.slice(1).map((value, index) => value - values[index]);
  if (differences.length < 7) throw new Error('ARIMA(0,1,1) 无法拟合：有效差分样本不足。');
  const initialIntercept = includeConstant ? mean(differences) : 0;
  const optimized = optimizeArima011(differences, [initialIntercept, 0], includeConstant);
  const [intercept, theta1] = optimized;
  const innovations = arima011Innovations(differences, intercept, theta1);
  const usableInnovations = innovations.slice(2);
  if (!usableInnovations.every(Number.isFinite) || usableInnovations.length < 6) throw new Error('ARIMA(0,1,1) 无法拟合：有效残差不足。');
  return { intercept, phi: 0, theta1, theta2: 0, differenced: true, model: 'arima-011', innovations };
}

function arima011Fitted(values: number[], fit: ArimaFit): number[] {
  const differences = values.slice(1).map((value, index) => value - values[index]);
  const innovations = fit.innovations ?? arima011Innovations(differences, fit.intercept, fit.theta1 ?? 0);
  return values.map((value, index) => {
    if (index === 0) return value;
    // differences[k] represents y[k + 1] - y[k], so the one-step forecast
    // for level index t may only consume innovation[t - 2].  Using
    // innovation[t - 1] leaks the current observed difference into its own
    // fitted value and makes RMSE/BIC spuriously optimistic.
    const differenceForecast = fit.intercept + (fit.theta1 ?? 0) * (innovations[index - 2] ?? 0);
    return values[index - 1] + differenceForecast;
  });
}

function arima011Forecast(values: number[], horizon: number, fit: ArimaFit): number[] {
  const differences = values.slice(1).map((value, index) => value - values[index]);
  const innovations = [...(fit.innovations ?? arima011Innovations(differences, fit.intercept, fit.theta1 ?? 0))];
  const forecasts: number[] = [];
  let level = values[values.length - 1];
  for (let index = 0; index < horizon; index += 1) {
    const differenceForecast = fit.intercept + (fit.theta1 ?? 0) * (innovations[innovations.length - 1] ?? 0);
    level += differenceForecast;
    forecasts.push(level);
    innovations.push(0);
  }
  return forecasts;
}

function arima011ForecastErrorScales(horizon: number, fit: ArimaFit): number[] {
  const theta = fit.theta1 ?? 0;
  const psi: number[] = [];
  // For (1 + theta B)e_t, MA(1) contributes only at lags 0 and 1;
  // theta^index would incorrectly turn the MA term into an AR tail.
  for (let index = 0; index < horizon; index += 1) psi.push(index === 0 ? 1 : index === 1 ? theta : 0);
  const levelImpulse: number[] = [];
  for (let index = 0; index < horizon; index += 1) levelImpulse.push(psi.slice(0, index + 1).reduce((sum, value) => sum + value, 0));
  return levelImpulse.map((_, index) => Math.sqrt(levelImpulse.slice(0, index + 1).reduce((sum, value) => sum + value ** 2, 0)));
}

function optimizeArima011(differences: number[], initial: readonly [number, number], includeConstant = true): [number, number] {
  const scale = Math.max(standardDeviation(differences), Math.abs(mean(differences)), 1);
  let best: [number, number] = [...initial];
  let bestScore = arima011Score(differences, best);
  for (const step of [scale * 0.5, scale * 0.1, scale * 0.02, scale * 0.004, scale * 0.0008]) {
    let improved = true;
    while (improved) {
      improved = false;
      for (let index = includeConstant ? 0 : 1; index < 2; index += 1) {
        for (const direction of [-1, 1]) {
          const candidate: [number, number] = [...best];
          candidate[index] += direction * step;
          if (Math.abs(candidate[1]) >= 0.98) continue;
          const score = arima011Score(differences, candidate);
          if (score + 1e-12 < bestScore) {
            best = candidate;
            bestScore = score;
            improved = true;
          }
        }
      }
    }
  }
  if (!Number.isFinite(bestScore) || Math.abs(best[1]) >= 0.98) throw new Error('ARIMA(0,1,1) 无法拟合：条件最小二乘优化未收敛。');
  return best;
}

function arima011Score(differences: number[], parameters: readonly [number, number]): number {
  return arima011Innovations(differences, ...parameters).slice(1).reduce((sum, innovation) => sum + innovation ** 2, 0);
}

function arima011Innovations(differences: number[], intercept: number, theta1: number): number[] {
  const innovations: number[] = [];
  for (let index = 0; index < differences.length; index += 1) {
    innovations.push(differences[index] - intercept - (index > 0 ? theta1 * innovations[index - 1] : 0));
  }
  return innovations;
}

/**
 * 固定初值与固定步长的有界坐标搜索，避免随机优化带来的运行不可复现。
 * MA 参数必须满足二阶可逆多项式的 Schur 条件。
 */
function optimizeArima112(differences: number[], initial: readonly [number, number, number, number], includeConstant = true, scoreWarmup = 3): [number, number, number, number] {
  const scale = Math.max(standardDeviation(differences), Math.abs(mean(differences)), 1);
  let best: [number, number, number, number] = [...initial];
  let bestScore = arima112Score(differences, best, scoreWarmup);
  // 截距使用数据尺度，AR/MA 系数是无量纲参数，必须使用独立的有界步长。
  // 如果所有坐标共用差分值尺度，大数序列（例如 Shampoo Sales）会让每个
  // 系数候选一次跨过稳定/可逆边界，优化器永远停在 phi=theta=0 的退化解。
  const interceptSteps = [scale * 0.5, scale * 0.1, scale * 0.02, scale * 0.004, scale * 0.0008, scale * 0.00016, scale * 0.000032];
  const coefficientSteps = [0.5, 0.1, 0.02, 0.004, 0.0008, 0.00016, 0.000032];
  for (let stage = 0; stage < interceptSteps.length; stage += 1) {
    const interceptStep = interceptSteps[stage]!;
    const coefficientStep = coefficientSteps[stage]!;
    let improved = true;
    while (improved) {
      improved = false;
      for (let index = includeConstant ? 0 : 1; index < 4; index += 1) {
        const step = index === 0 ? interceptStep : coefficientStep;
        for (const direction of [-1, 1]) {
          const candidate: [number, number, number, number] = [...best];
          candidate[index] += direction * step;
          if (!isValidArima112(candidate)) continue;
          const score = arima112Score(differences, candidate, scoreWarmup);
          if (score + 1e-12 < bestScore) {
            best = candidate;
            bestScore = score;
            improved = true;
          }
        }
      }
    }
  }
  if (!isValidArima112(best) || !Number.isFinite(bestScore)) throw new Error('ARIMA(1,1,2) 无法拟合：条件最小二乘优化未收敛。');
  return best;
}

function isValidArima112([, phi, theta1, theta2]: readonly number[]): boolean {
  return Math.abs(phi) < 0.98 && theta2 > -0.98 && theta2 < 0.98 && theta1 + theta2 > -0.98 && theta2 - theta1 > -0.98;
}

function arima112Score(differences: number[], parameters: readonly [number, number, number, number], warmup = 3): number {
  const innovations = arima112Innovations(differences, ...parameters);
  return innovations.slice(warmup).reduce((sum, innovation) => sum + innovation ** 2, 0);
}

function arima112Innovations(differences: number[], intercept: number, phi: number, theta1: number, theta2: number): number[] {
  const innovations: number[] = [];
  for (let index = 0; index < differences.length; index += 1) {
    innovations.push(differences[index] - intercept - (index > 0 ? phi * differences[index - 1] : 0) - (index > 0 ? theta1 * innovations[index - 1] : 0) - (index > 1 ? theta2 * innovations[index - 2] : 0));
  }
  return innovations;
}

function arima112Fitted(values: number[], fit: ArimaFit): number[] {
  const differences = values.slice(1).map((value, index) => value - values[index]);
  const innovations = fit.innovations ?? arima112Innovations(differences, fit.intercept, fit.phi, fit.theta1 ?? 0, fit.theta2 ?? 0);
  return values.map((value, index) => {
    if (index === 0) return value;
    // With no drift/constant, the first differenced observation has no
    // historical AR/MA state. Reusing y[1] here is data leakage (a zero
    // residual), so use the conditional baseline y[0] + c instead.
    if (index === 1) return fit.includeConstant === false ? values[0]! + fit.intercept : value;
    const differenceForecast = fit.intercept + fit.phi * differences[index - 2] + (fit.theta1 ?? 0) * innovations[index - 2] + (fit.theta2 ?? 0) * (innovations[index - 3] ?? 0);
    return values[index - 1] + differenceForecast;
  });
}

function arima112Forecast(values: number[], horizon: number, fit: ArimaFit): number[] {
  const differences = values.slice(1).map((value, index) => value - values[index]);
  const innovationHistory = [...(fit.innovations ?? arima112Innovations(differences, fit.intercept, fit.phi, fit.theta1 ?? 0, fit.theta2 ?? 0))];
  const differenceHistory = [...differences];
  const forecasts: number[] = [];
  let level = values[values.length - 1];
  for (let index = 0; index < horizon; index += 1) {
    const nextDifference = fit.intercept + fit.phi * differenceHistory[differenceHistory.length - 1] + (fit.theta1 ?? 0) * innovationHistory[innovationHistory.length - 1] + (fit.theta2 ?? 0) * (innovationHistory[innovationHistory.length - 2] ?? 0);
    differenceHistory.push(nextDifference);
    innovationHistory.push(0);
    level += nextDifference;
    forecasts.push(level);
  }
  return forecasts;
}

function arima112ForecastErrorScales(horizon: number, fit: ArimaFit): number[] {
  const theta1 = fit.theta1 ?? 0;
  const theta2 = fit.theta2 ?? 0;
  const psi: number[] = [];
  for (let index = 0; index < horizon; index += 1) {
    // For (1 - phi B) w_t = (1 + theta1 B + theta2 B^2)e_t,
    // theta1/theta2 enter only at lags 1/2.  After lag 2 the impulse
    // response is propagated by the AR term alone; multiplying theta2 by
    // psi[index - 2] would incorrectly turn the MA(2) into an infinite MA.
    const value = index === 0
      ? 1
      : fit.phi * psi[index - 1]! + (index === 1 ? theta1 : index === 2 ? theta2 : 0);
    psi.push(value);
  }
  const levelImpulse = psi.map((_, index) => psi.slice(0, index + 1).reduce((sum, value) => sum + value, 0));
  return levelImpulse.map((_, index) => Math.sqrt(levelImpulse.slice(0, index + 1).reduce((sum, value) => sum + value ** 2, 0)));
}

function createPredictorLineage(definition: TimeSeriesDefinition | MultipleLinearRegressionDefinition): PredictorRunLineage {
  const createdAt = new Date().toISOString();
  const modelHash = `fnv1a64:${fnv1a64(stableSerialize(definition))}`;
  predictorRunSequence += 1;
  const sequence = predictorRunSequence.toString(36).padStart(4, '0');
  const entropy = fnv1a64(`${modelHash}\u0000${createdAt}\u0000${sequence}`);
  return {
    runId: `predictor-${entropy}-${sequence}`,
    modelHash,
    resultVersion: PREDICTOR_RESULT_VERSION,
    engineVersion: PREDICTOR_ENGINE_VERSION,
    createdAt,
  };
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right, 'en-US'));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(',')}}`;
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const encoded = codePoint <= 0x7f ? [codePoint] : new TextEncoder().encode(character);
    for (const byte of encoded) {
      hash ^= BigInt(byte);
      hash = BigInt.asUintN(64, hash * 0x100000001b3n);
    }
  }
  return hash.toString(16).padStart(16, '0');
}

function linearTrendParameters(values: number[]) { const xMean = (values.length - 1) / 2; const yMean = mean(values); const denominator = values.reduce((sum, _, index) => sum + (index - xMean) ** 2, 0); const slope = denominator === 0 ? 0 : values.reduce((sum, value, index) => sum + (index - xMean) * (value - yMean), 0) / denominator; return { slope, intercept: yMean - slope * xMean }; }
function calculateMetrics(values: number[], fitted: number[], warmup = 1): TimeSeriesMetrics {
  const offset = Math.min(values.length, Math.max(0, Math.floor(warmup)));
  const errors = values.slice(offset).map((value, index) => value - fitted[index + offset]);
  const absolute = errors.map(Math.abs);
  const squared = errors.map((value) => value ** 2);
  const percentage = values.slice(offset).map((value, index) => Math.abs(value) < Number.EPSILON ? 0 : Math.abs(errors[index] / value));
  return { mae: mean(absolute), rmse: Math.sqrt(mean(squared)), mape: mean(percentage) * 100, observations: errors.length };
}
function mean(values: number[]) { return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0; }
function standardDeviation(values: number[]) { if (values.length < 2) return 0; const center = mean(values); return Math.sqrt(values.reduce((sum, value) => sum + (value - center) ** 2, 0) / (values.length - 1)); }
function detectSeasonality(values: number[], seasonLength: number) { if (values.length < seasonLength * 2) return false; const first = values.slice(0, -seasonLength); const second = values.slice(seasonLength); const firstMean = mean(first); const secondMean = mean(second); const numerator = first.reduce((sum, value, index) => sum + (value - firstMean) * (second[index] - secondMean), 0); const denominator = Math.sqrt(first.reduce((sum, value) => sum + (value - firstMean) ** 2, 0) * second.reduce((sum, value) => sum + (value - secondMean) ** 2, 0)); return denominator > 0 && numerator / denominator >= 0.6; }

function detectAutomaticSeasonLength(values: number[]): number | undefined {
  const { slope, intercept } = linearTrendParameters(values);
  const detrended = values.map((value, index) => value - (intercept + slope * index));
  const candidates = [4, 12, 52]
    .filter((period) => values.length >= Math.ceil(period * 2.5))
    .map((period) => ({ period, correlation: lagCorrelation(detrended, period) }))
    .filter(({ correlation }) => Number.isFinite(correlation) && correlation >= 0.75)
    .sort((left, right) => right.correlation - left.correlation || right.period - left.period);
  return candidates[0]?.period;
}

function lagCorrelation(values: readonly number[], lag: number): number {
  if (lag < 1 || values.length <= lag) return Number.NaN;
  const left = values.slice(0, -lag);
  const right = values.slice(lag);
  const leftMean = mean(left);
  const rightMean = mean(right);
  const numerator = left.reduce((sum, value, index) => sum + (value - leftMean) * (right[index]! - rightMean), 0);
  const denominator = Math.sqrt(
    left.reduce((sum, value) => sum + (value - leftMean) ** 2, 0)
    * right.reduce((sum, value) => sum + (value - rightMean) ** 2, 0),
  );
  return denominator > 0 ? numerator / denominator : Number.NaN;
}

function studentTQuantile(probability: number, degreesOfFreedom: number) {
  // The closed-form expansion is intentionally bounded because the UI accepts
  // confidence levels close to either endpoint and tiny residual samples.
  const boundedProbability = Number.isFinite(probability)
    ? Math.min(1 - Number.EPSILON, Math.max(Number.EPSILON, probability))
    : 0.975;
  const boundedDegreesOfFreedom = Number.isFinite(degreesOfFreedom)
    ? Math.max(1, degreesOfFreedom)
    : 1;
  const z = standardNormalQuantile(boundedProbability);
  const inverseDf = 1 / boundedDegreesOfFreedom;
  const z2 = z * z;
  const first = (z * (z2 + 1)) * inverseDf / 4;
  const second = (z * (5 * z2 * z2 + 16 * z2 + 3)) * inverseDf ** 2 / 96;
  const third = (z * (3 * z2 ** 3 + 19 * z2 * z2 + 17 * z2 - 15)) * inverseDf ** 3 / 384;
  const result = z + first + second + third;
  if (!Number.isFinite(result)) return z >= 0 ? Number.MAX_VALUE : Number.MIN_VALUE;
  // 调用方传入的是双侧置信水平，分位点应为正；极端舍入时仍保持正的有限值。
  return Math.max(Number.MIN_VALUE, result);
}

function createPredictionInterval(value: number, margin: number) {
  if (!Number.isFinite(value) || !Number.isFinite(margin) || margin < 0) {
    throw new Error('预测区间无法计算：预测值和误差尺度必须为有限数值。');
  }
  const lower = value - margin;
  const upper = value + margin;
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) {
    throw new Error('预测区间无法计算：数值溢出或上下界无序。');
  }
  return { lower, upper };
}

function dot(left: number[], right: number[]) {
  return left.reduce((sum, value, index) => sum + value * right[index], 0);
}

function multiplyTransposeByMatrix(matrix: number[][]) {
  const width = matrix[0].length;
  return Array.from({ length: width }, (_, row) => Array.from({ length: width }, (_, column) => matrix.reduce((sum, values) => sum + values[row] * values[column], 0)));
}

function multiplyTransposeByVector(matrix: number[][], vector: number[]) {
  return Array.from({ length: matrix[0].length }, (_, column) => matrix.reduce((sum, row, index) => sum + row[column] * vector[index], 0));
}

function multiplyMatrixVector(matrix: number[][], vector: number[]) {
  return matrix.map((row) => dot(row, vector));
}

function invertMatrix(matrix: number[][]) {
  const size = matrix.length;
  const augmented = matrix.map((row, index) => [
    ...row,
    ...Array.from({ length: size }, (_, column) => column === index ? 1 : 0),
  ]);
  for (let pivot = 0; pivot < size; pivot += 1) {
    let pivotRow = pivot;
    for (let row = pivot + 1; row < size; row += 1) {
      if (Math.abs(augmented[row][pivot]) > Math.abs(augmented[pivotRow][pivot])) pivotRow = row;
    }
    const scale = augmented[pivotRow][pivot];
    if (!Number.isFinite(scale) || Math.abs(scale) <= 1e-12) throw new Error('多元线性回归无法求解：自变量矩阵存在完全共线或数值奇异。');
    [augmented[pivot], augmented[pivotRow]] = [augmented[pivotRow], augmented[pivot]];
    for (let column = 0; column < size * 2; column += 1) augmented[pivot][column] /= scale;
    for (let row = 0; row < size; row += 1) {
      if (row === pivot) continue;
      const factor = augmented[row][pivot];
      for (let column = 0; column < size * 2; column += 1) augmented[row][column] -= factor * augmented[pivot][column];
    }
  }
  return augmented.map((row) => row.slice(size));
}
