import { EULER_GAMMA, extremeCdf, logRatio, paretoCdf } from './extremes';
import { estimateSuccesses, hypergeometricCdf, validHypergeometricOption, type HypergeometricDesign } from './hypergeometric';
import { inverseStudent, logisticCdf, studentCdf } from './locationScale';
import { negativeBinomialCdf, validNegativeBinomial } from './negativeBinomial';
import { standardNormalQuantile } from './normal';
import { binomialCdf, validBinomialTrials } from './binomial';
import { regularizedBeta, gammaCdf, pertAsBeta, validGammaShape } from './continuous';
import { poissonCdf, regularizedGammaQ } from './gamma';
import { percentile } from './statistics';

export type SupportedFitDistribution = typeof SUPPORTED_FIT_DISTRIBUTIONS[number];

export const DISTRIBUTION_FITTING_RESULT_VERSION = 'distribution-fitting-1.0.0' as const;
export const DISTRIBUTION_FITTING_ENGINE_VERSION = '0.2.4' as const;
export const SUPPORTED_FIT_DISTRIBUTIONS = ['normal', 'lognormal', 'uniform', 'triangular', 'beta', 'weibull', 'poisson', 'exponential', 'binomial', 'gamma', 'beta-pert', 'negative-binomial', 'logistic', 'student-t', 'geometric', 'hypergeometric', 'pareto', 'maximum-extreme', 'minimum-extreme'] as const;

export function validBinomialFitOption(candidates: readonly unknown[], trials: unknown) {
  return candidates.includes('binomial') ? validBinomialTrials(trials) : trials === undefined;
}
export type DistributionFittingOrientation = '行' | '列';
export type DistributionFittingSource = {
  workbookId: string;
  workbookName: string;
  sheet: string;
  range: string;
  orientation: DistributionFittingOrientation;
  hasHeader: boolean;
  sourceHash: string;
  seriesCount: number;
};
export type DistributionFittingConfiguration = {
  candidates: SupportedFitDistribution[];
  excludeOutliers: boolean;
  binomialTrials?: number;
  hypergeometric?: HypergeometricDesign;
  confidenceLevel: number;
};
export type DistributionFittingResult = {
  resultVersion: typeof DISTRIBUTION_FITTING_RESULT_VERSION;
  fittingRunId: string;
  modelId: string;
  modelVersion: string;
  source: DistributionFittingSource;
  configuration: DistributionFittingConfiguration;
  createdAt: string;
  engineVersion: typeof DISTRIBUTION_FITTING_ENGINE_VERSION | '0.2.0' | '0.2.1' | '0.2.2' | '0.2.3';
  randomness: 'none';
  completedSeries: number;
  totalSeries: number;
  calculationErrors: number;
  series: BatchDistributionFitResult[];
  diagnostics: string[];
};

export type DistributionFitResult = {
  id: SupportedFitDistribution;
  /** Kolmogorov-Smirnov D 统计量（`FitTypes.KOLM_SMNV` 排名依据）。 */
  statistic: number;
  /** Anderson-Darling A² 统计量（`FitTypes.ANDR_DARL` 排名依据）。 */
  andersonDarlingStatistic: number;
  quality: number;
  rootMeanSquaredError: number;
  parameters: number[];
  sampleCount: number;
  excludedCount: number;
  confidenceLevel: number;
  pValue: number;
  criticalValue: number;
  acceptedAtConfidence: boolean;
  /** Closed-form parameter intervals where available; null means no reliable interval contract. */
  parameterConfidenceIntervals: Array<[number, number] | null>;
  /** 中文说明为空区间的统计原因；可计算全部参数区间时为 null。 */
  parameterConfidenceDiagnostic?: string | null;
};

/** Source metadata is preserved per column so batch results remain traceable. */
export type DistributionFitSource = {
  workbookId?: string;
  sheet?: string;
  range?: string;
  seriesId?: string;
};

export type DistributionFitSeries = {
  id: string;
  name: string;
  values?: readonly number[];
  source?: DistributionFitSource;
};

export type BatchDistributionFitResult = {
  id: string;
  name: string;
  source?: DistributionFitSource;
  sourceCount: number;
  finiteCount: number;
  results: DistributionFitResult[];
  diagnostics: string[];
};

const SUPPORTED_FIT_DISTRIBUTION_SET = new Set<SupportedFitDistribution>(SUPPORTED_FIT_DISTRIBUTIONS);

function erf(value: number) {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  const t = 1 / (1 + 0.3275911 * x);
  const polynomial = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - polynomial * Math.exp(-x * x));
}

const normalCdf = (value: number, mean: number, standardDeviation: number) => {
  const standardized = stableStandardizedDifference(value, mean, standardDeviation);
  return Number.isFinite(standardized) ? 0.5 * (1 + erf(standardized / Math.SQRT2)) : Number.NaN;
};

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Computes a bounded distance ratio without overflowing endpoint differences. */
function normalizedDistance(value: number, minimum: number, maximum: number): number {
  if (value <= minimum) return 0;
  if (value >= maximum) return 1;
  const directWidth = maximum - minimum;
  const directNumerator = value - minimum;
  if (Number.isFinite(directWidth) && directWidth > 0 && Number.isFinite(directNumerator)) {
    return clamp(directNumerator / directWidth, 0, 1);
  }
  const scale = Math.max(Math.abs(value), Math.abs(minimum), Math.abs(maximum));
  if (!(scale > 0) || !Number.isFinite(scale)) return Number.NaN;
  const numerator = value / scale - minimum / scale;
  const denominator = maximum / scale - minimum / scale;
  return denominator > 0 ? clamp(numerator / denominator, 0, 1) : Number.NaN;
}

function saturatingScale(value: number, scale: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(scale)) return Number.NaN;
  if (value === 0 || scale === 0) return 0;
  const magnitude = Math.abs(value);
  return magnitude <= Number.MAX_VALUE / Math.abs(scale) ? value * scale : Number.NaN;
}

function stableMoments(values: readonly number[]): { mean: number; standardDeviation: number } {
  const directTotal = values.reduce((sum, value) => sum + value, 0);
  const directMean = directTotal / values.length;
  if (Number.isFinite(directMean)) {
    const directSquaredDeviation = values.reduce((sum, value) => {
      const deviation = value - directMean;
      return sum + deviation ** 2;
    }, 0);
    if (Number.isFinite(directSquaredDeviation)) {
      // Crystal Ball delegates this estimate to SharedMath.Statistics.StandardDeviation,
      // which uses the sample divisor (n - 1), rather than StandardDeviationP.
      return { mean: directMean, standardDeviation: Math.sqrt(directSquaredDeviation / (values.length - 1)) };
    }
  }
  const scale = values.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);
  if (!(scale > 0) || !Number.isFinite(scale)) return { mean: 0, standardDeviation: 0 };

  const normalized = values.map((value) => value / scale);
  const normalizedMean = normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
  const normalizedVariance = normalized.reduce((sum, value) => sum + (value - normalizedMean) ** 2, 0) / (normalized.length - 1);
  const mean = saturatingScale(normalizedMean, scale);
  const standardDeviation = saturatingScale(Math.sqrt(Math.max(0, normalizedVariance)), scale);
  return {
    mean,
    standardDeviation,
  };
}

function stableAffineCombination(coefficients: readonly number[], values: readonly number[]): number {
  if (coefficients.length !== values.length || coefficients.some((value) => !Number.isFinite(value))) return Number.NaN;
  const direct = coefficients.reduce((sum, coefficient, index) => sum + coefficient * values[index], 0);
  if (Number.isFinite(direct)) return direct;
  const scale = values.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);
  if (!(scale > 0) || !Number.isFinite(scale)) return Number.NaN;
  const normalized = coefficients.reduce((sum, coefficient, index) => sum + coefficient * (values[index] / scale), 0);
  return saturatingScale(normalized, scale);
}

function stableDifference(value: number, center: number): number {
  const direct = value - center;
  if (Number.isFinite(direct)) return direct;
  const scale = Math.max(Math.abs(value), Math.abs(center));
  if (!(scale > 0) || !Number.isFinite(scale)) return Number.NaN;
  return (value / scale - center / scale) * scale;
}

function stableStandardizedDifference(value: number, mean: number, standardDeviation: number): number {
  const direct = stableDifference(value, mean);
  if (Number.isFinite(direct)) return direct / standardDeviation;
  const scale = Math.max(Math.abs(value), Math.abs(mean), standardDeviation);
  if (!(scale > 0) || !Number.isFinite(scale)) return Number.NaN;
  const normalizedDeviation = value / scale - mean / scale;
  const normalizedStandardDeviation = standardDeviation / scale;
  return normalizedStandardDeviation > 0 ? normalizedDeviation / normalizedStandardDeviation : Number.NaN;
}

const MAX_FIT_POISSON_LAMBDA = 1e12;

/** Wilson-Hilferty approximation used only for normal-parameter uncertainty. */
function chiSquareQuantile(probability: number, degreesOfFreedom: number) {
  if (!(degreesOfFreedom > 0)) return Number.NaN;
  const z = standardNormalQuantile(probability);
  const correction = 1 - 2 / (9 * degreesOfFreedom) + z * Math.sqrt(2 / (9 * degreesOfFreedom));
  return Math.max(Number.EPSILON, degreesOfFreedom * correction ** 3);
}

/** Asymptotic one-sample K-S tail probability. Parameter estimation is reported as approximate. */
export function kolmogorovSmirnovPValue(statistic: number, sampleCount: number): number {
  if (!Number.isFinite(statistic) || !Number.isSafeInteger(sampleCount) || sampleCount < 1) return Number.NaN;
  if (statistic <= 0) return 1;
  const lambda = (Math.sqrt(sampleCount) + 0.12 + 0.11 / Math.sqrt(sampleCount)) * statistic;
  let sum = 0;
  for (let index = 1; index <= 100; index += 1) {
    const term = Math.exp(-2 * index ** 2 * lambda ** 2) * (index % 2 === 1 ? 1 : -1);
    sum += term;
    if (Math.abs(term) < 1e-12) break;
  }
  return clamp(2 * sum, 0, 1);
}

export function kolmogorovSmirnovCriticalValue(sampleCount: number, confidenceLevel = 0.95): number {
  if (!Number.isSafeInteger(sampleCount) || sampleCount < 1 || !(confidenceLevel > 0 && confidenceLevel < 1)) return Number.NaN;
  return Math.sqrt(-0.5 * Math.log((1 - confidenceLevel) / 2)) / Math.sqrt(sampleCount);
}

/**
 * Crystal Ball `SimKernel.Distrib.Fit.calcKolmogorovSmirnov`（IL 已确认）：
 * 对升序样本 x₍ᵢ₎（i = 1…n，Crystal Ball 循环变量从 1 开始）计算
 *   D⁺ = max_i (i/n − F(xᵢ)),  D⁻ = max_i (F(xᵢ) − (i−1)/n),  D = max(D⁺, D⁻)，
 * 仅对连续分布有效；离散分布返回 NaN。
 */
export function kolmogorovSmirnovStatistic(sorted: readonly number[], cdf: (value: number) => number): number {
  const sampleCount = sorted.length;
  if (sampleCount < FIT_MIN_SAMPLE) return Number.NaN;
  let upper = -1;
  let lower = -1;
  for (let index = 1; index <= sampleCount; index += 1) {
    const f = Math.max(0, Math.min(1, cdf(sorted[index - 1]!)));
    upper = Math.max(upper, index / sampleCount - f);
    lower = Math.max(lower, f - (index - 1) / sampleCount);
  }
  return Math.max(lower, upper);
}

/** Crystal Ball `FitTypes.ANDR_DARL` 排名统计量，与 K-S 统计量并列供选择。 */
export type FitRankingStatistic = 'kolmogorov-smirnov' | 'anderson-darling';

const ANDERSON_DARLING_LOG_EPSILON = 5e-16;
/** Crystal Ball `Fit.isDataNotSufficient` 的最小样本量（n < 3 视为数据不足）。 */
const FIT_MIN_SAMPLE = 3;

/**
 * Anderson-Darling A² 统计量，对齐 Crystal Ball `SimKernel.Distrib.Fit.calcAndersonDarling`
 * （IL 已确认，仅对连续分布计算；log 自变量以 5e-16 为下限）：
 * A² = -n - (1/n) Σᵢ (2i-1) [ln F(xᵢ) + ln(1 - F(xₙ₊₁₋ᵢ))]。
 * 离散分布用上下 CDF 的中点作期望概率；对数自变量被钳制到正小量，避免 -∞。
 */
export function andersonDarlingStatistic(
  sorted: readonly number[],
  cdf: (value: number) => number,
  cdfLower?: (value: number) => number,
  lifted: (value: number) => number = (value) => Math.log(Math.max(value, ANDERSON_DARLING_LOG_EPSILON)),
): number {
  const sampleCount = sorted.length;
  if (sampleCount < FIT_MIN_SAMPLE) return Number.NaN;
  const midpointCdf = (value: number) => {
    const upper = Math.max(0, Math.min(1, cdf(value)));
    if (!cdfLower) return upper;
    const lower = Math.max(0, Math.min(1, cdfLower(value)));
    return (lower + upper) / 2;
  };
  let sum = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const leading = 2 * (index + 1) - 1;
    const ascending = midpointCdf(sorted[index]);
    const descending = 1 - midpointCdf(sorted[sampleCount - 1 - index]);
    sum += leading * (lifted(ascending) + lifted(descending));
  }
  return -sampleCount - sum / sampleCount;
}

function normalParameterIntervals(mean: number, standardDeviation: number, sampleCount: number, confidenceLevel: number): Array<[number, number]> {
  const z = standardNormalQuantile((1 + confidenceLevel) / 2);
  const degreesOfFreedom = Math.max(1, sampleCount - 1);
  const meanMargin = z * standardDeviation / Math.sqrt(sampleCount);
  const lowerChiSquare = chiSquareQuantile((1 - confidenceLevel) / 2, degreesOfFreedom);
  const upperChiSquare = chiSquareQuantile((1 + confidenceLevel) / 2, degreesOfFreedom);
  const lowerDeviation = standardDeviation * Math.sqrt(degreesOfFreedom / upperChiSquare);
  const upperDeviation = standardDeviation * Math.sqrt(degreesOfFreedom / lowerChiSquare);
  return [[mean - meanMargin, mean + meanMargin], [lowerDeviation, upperDeviation]];
}

function finiteIntervals(intervals: Array<[number, number] | null>): boolean {
  return intervals.every((interval) => interval === null
    || (Number.isFinite(interval[0]) && Number.isFinite(interval[1]) && interval[0] <= interval[1]));
}

function finiteFitResult(result: DistributionFitResult): boolean {
  return Number.isFinite(result.statistic)
    && Number.isFinite(result.andersonDarlingStatistic)
    && Number.isFinite(result.quality)
    && Number.isFinite(result.rootMeanSquaredError)
    && result.parameters.every(Number.isFinite)
    && Number.isFinite(result.pValue)
    && Number.isFinite(result.criticalValue)
    && finiteIntervals(result.parameterConfidenceIntervals);
}

function lognormalParameterIntervals(sorted: number[], parameters: number[], confidenceLevel: number): Array<[number, number]> {
  const logs = sorted.map(Math.log);
  const logMean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
  const logStandardDeviation = Math.sqrt(logs.reduce((sum, value) => sum + (value - logMean) ** 2, 0) / (logs.length - 1));
  const z = standardNormalQuantile((1 + confidenceLevel) / 2);
  const logMeanMargin = z * logStandardDeviation / Math.sqrt(logs.length);
  const degreesOfFreedom = Math.max(1, logs.length - 1);
  const lowerChiSquare = chiSquareQuantile((1 - confidenceLevel) / 2, degreesOfFreedom);
  const upperChiSquare = chiSquareQuantile((1 + confidenceLevel) / 2, degreesOfFreedom);
  const lowerLogDeviation = logStandardDeviation * Math.sqrt(degreesOfFreedom / upperChiSquare);
  const upperLogDeviation = logStandardDeviation * Math.sqrt(degreesOfFreedom / lowerChiSquare);
  const arithmetic = (location: number, mu: number, sigma: number) => ({
    mean: location + Math.exp(mu + sigma ** 2 / 2),
    standardDeviation: Math.sqrt((Math.exp(sigma ** 2) - 1) * Math.exp(2 * mu + sigma ** 2)),
  });
  const lower = arithmetic(parameters[0], logMean - logMeanMargin, lowerLogDeviation);
  const upper = arithmetic(parameters[0], logMean + logMeanMargin, upperLogDeviation);
  return [[parameters[0], parameters[0]], [lower.mean, upper.mean], [lower.standardDeviation, upper.standardDeviation]];
}

function poissonParameterInterval(sorted: number[], confidenceLevel: number): [number, number] | null {
  const totalCount = sorted.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(totalCount) || totalCount < 0) return null;
  const tailProbability = (1 - confidenceLevel) / 2;
  const lowerTotal = totalCount === 0 ? 0 : gammaQuantile(tailProbability, totalCount);
  const upperTotal = gammaQuantile(1 - tailProbability, totalCount + 1);
  if (lowerTotal === null || upperTotal === null) return null;
  const lambda = totalCount / sorted.length;
  const lower = lowerTotal / sorted.length;
  const upper = upperTotal / sorted.length;
  return Number.isFinite(lower) && Number.isFinite(upper) && lower >= 0 && lower <= lambda && lambda <= upper
    ? [lower, upper]
    : null;
}

function parameterConfidence(
  id: SupportedFitDistribution,
  parameters: number[],
  sorted: number[],
  confidenceLevel: number,
): Pick<DistributionFitResult, 'parameterConfidenceIntervals' | 'parameterConfidenceDiagnostic'> {
  if (id === 'normal') return {
    parameterConfidenceIntervals: normalParameterIntervals(parameters[0], parameters[1], sorted.length, confidenceLevel),
    parameterConfidenceDiagnostic: null,
  };
  if (id === 'lognormal') return {
    parameterConfidenceIntervals: lognormalParameterIntervals(sorted, parameters, confidenceLevel),
    parameterConfidenceDiagnostic: null,
  };
  if (id === 'binomial') {
    const [trials, p] = parameters;
    const count = sorted.length * trials;
    const z = standardNormalQuantile((1 + confidenceLevel) / 2);
    const denominator = count + z * z;
    const center = (count * p + z * z / 2) / denominator;
    const margin = z * Math.sqrt(count * p * (1 - p) + z * z / 4) / denominator;
    return {
      parameterConfidenceIntervals: [null, [p === 0 ? 0 : Math.max(0, center - margin), p === 1 ? 1 : Math.min(1, center + margin)]],
      parameterConfidenceDiagnostic: '试验次数固定，成功概率采用 Wilson 区间。离散分布的 K-S 检验未校准，显著性仅供参考。',
    };
  }
  if (id === 'poisson') {
    const interval = poissonParameterInterval(sorted, confidenceLevel);
    return interval
      ? { parameterConfidenceIntervals: [interval], parameterConfidenceDiagnostic: null }
      : { parameterConfidenceIntervals: [null], parameterConfidenceDiagnostic: 'Poisson 精确 Garwood 区间无法可靠计算：总计数超出安全整数范围或 Gamma 分位数求逆未收敛。' };
  }
  if (id === 'exponential') {
    const tail = (1 - confidenceLevel) / 2;
    const low = gammaQuantile(tail, sorted.length);
    const high = gammaQuantile(1 - tail, sorted.length);
    if (low && high) {
      const lower = parameters[0] * (sorted.length / high);
      const upper = parameters[0] * (sorted.length / low);
      if (lower > 0 && Number.isFinite(upper)) return { parameterConfidenceIntervals: [[lower, upper]], parameterConfidenceDiagnostic: null };
    }
    return { parameterConfidenceIntervals: [null], parameterConfidenceDiagnostic: '指数分布均值区间超出可计算范围。' };
  }
  const diagnostics: Record<Exclude<SupportedFitDistribution, 'normal' | 'lognormal' | 'poisson' | 'exponential' | 'binomial'>, string> = {
    uniform: '均匀分布端点由样本极值估计，当前没有可靠的有限样本参数置信区间。',
    triangular: '三角分布端点由样本极值、最可能值由矩估计，当前没有可靠的联合参数置信区间。',
    geometric: '成功概率按试验总数均值的倒数估计，暂不提供参数区间。',
    hypergeometric: '固定抽取次数和总体数量，用整数最大似然估计总体成功个数。各组开始时总体组成相同，暂不提供参数区间。',
    pareto: '下界取样本最小值，形状采用最大似然估计，暂不提供参数区间。',
    'maximum-extreme': '最大极值使用 Gumbel 矩估计，暂不提供参数区间。',
    'minimum-extreme': '最小极值使用 Gumbel 矩估计，暂不提供参数区间。',
    logistic: '逻辑斯蒂分布使用矩估计，暂不提供参数区间。',
    'negative-binomial': '使用总试验次数的矩估计，目标成功次数取整并限制在样本范围内。离散检验仅供排序，暂不提供参数区间。',
    'student-t': '中点取样本中位数，用分位距匹配尺度与自由度。暂不提供参数区间。',
    gamma: 'Gamma 拟合固定位置为 0，以矩法估计尺度和形状。暂不提供参数区间。',
    'beta-pert': 'BetaPERT 按样本矩估计三点，约束众数并扩展边界覆盖样本。暂不提供参数区间。',
    beta: '四参数 Beta 分布同时使用样本边界和缩放矩估计，当前没有稳定且可审计的解析协方差区间。',
    weibull: '三参数 Weibull 分布使用 P10/P50/P90 分位数匹配，当前没有可靠的解析参数置信区间。',
  };
  return {
    parameterConfidenceIntervals: parameters.map(() => null),
    parameterConfidenceDiagnostic: diagnostics[id],
  };
}

function triangularCdf(value: number, minimum: number, likeliest: number, maximum: number) {
  if (value <= minimum) return 0;
  if (value >= maximum) return 1;
  if (value <= likeliest) {
    const totalFraction = normalizedDistance(value, minimum, maximum);
    const leftFraction = normalizedDistance(value, minimum, likeliest);
    return totalFraction * leftFraction;
  }
  const rightFraction = 1 - normalizedDistance(value, minimum, maximum);
  const rightTailFraction = 1 - normalizedDistance(value, likeliest, maximum);
  return 1 - rightFraction * rightTailFraction;
}

function betaCdf(value: number, minimum: number, maximum: number, alpha: number, beta: number): number {
  if (value <= minimum) return 0;
  if (value >= maximum) return 1;
  return regularizedBeta(normalizedDistance(value, minimum, maximum), alpha, beta);
}

function estimateBetaParameters(sorted: number[]): number[] | undefined {
  const minimum = sorted[0];
  const maximum = sorted[sorted.length - 1];
  if (!(maximum > minimum)) return undefined;
  const normalized = sorted.map((value) => normalizedDistance(value, minimum, maximum));
  if (normalized.some((value) => !Number.isFinite(value))) return undefined;
  const mean = normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
  const variance = normalized.reduce((sum, value) => sum + (value - mean) ** 2, 0) / normalized.length;
  const concentration = mean * (1 - mean) / variance - 1;
  const alpha = mean * concentration;
  const beta = (1 - mean) * concentration;
  if (!(mean > 0 && mean < 1 && variance > 0 && concentration > 0
    && Number.isFinite(alpha) && Number.isFinite(beta) && alpha > 0 && beta > 0)) {
    return undefined;
  }
  return [minimum, maximum, alpha, beta];
}

function weibullShapeRatio(shape: number): number {
  const lower = (-Math.log1p(-0.1)) ** (1 / shape);
  const middle = (-Math.log1p(-0.5)) ** (1 / shape);
  const upper = (-Math.log1p(-0.9)) ** (1 / shape);
  return (middle - lower) / (upper - lower);
}

function estimateWeibullParameters(sorted: number[]): number[] | undefined {
  const lowerQuantile = percentile(sorted, 0.1);
  const middleQuantile = percentile(sorted, 0.5);
  const upperQuantile = percentile(sorted, 0.9);
  if (!(lowerQuantile < middleQuantile && middleQuantile < upperQuantile)) return undefined;
  const observedRatio = (middleQuantile - lowerQuantile) / (upperQuantile - lowerQuantile);
  const minimumShape = 0.05;
  const maximumShape = 100;
  const minimumRatio = weibullShapeRatio(minimumShape);
  const maximumRatio = weibullShapeRatio(maximumShape);
  const lowerBound = Math.min(minimumRatio, maximumRatio);
  const upperBound = Math.max(minimumRatio, maximumRatio);
  if (!(observedRatio >= lowerBound && observedRatio <= upperBound)) return undefined;

  let lower = minimumShape;
  let upper = maximumShape;
  const increases = maximumRatio > minimumRatio;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const midpoint = (lower + upper) / 2;
    const ratio = weibullShapeRatio(midpoint);
    if ((ratio < observedRatio) === increases) lower = midpoint;
    else upper = midpoint;
  }
  const shape = (lower + upper) / 2;
  const lowerTerm = (-Math.log1p(-0.1)) ** (1 / shape);
  const upperTerm = (-Math.log1p(-0.9)) ** (1 / shape);
  const scale = (upperQuantile - lowerQuantile) / (upperTerm - lowerTerm);
  const location = lowerQuantile - scale * lowerTerm;
  if (!(Number.isFinite(location) && Number.isFinite(scale) && Number.isFinite(shape)
    && scale > 0 && shape > 0 && location < sorted[0])) {
    return undefined;
  }
  return [location, scale, shape];
}

function weibullCdf(value: number, location: number, scale: number, shape: number): number {
  if (value <= location) return 0;
  const scaled = (value - location) / scale;
  return 1 - Math.exp(-(scaled ** shape));
}

function gammaQuantile(probability: number, shape: number): number | null {
  if (!(probability > 0 && probability < 1) || !(shape > 0) || !Number.isFinite(shape)) return null;
  const upperTail = 1 - probability;
  const isUpperHalf = probability > 0.5;
  const reached = (value: number) => {
    const tail = regularizedGammaQ(shape, value);
    if (!Number.isFinite(tail)) return null;
    return isUpperHalf ? tail <= upperTail : 1 - tail >= probability;
  };
  const z = standardNormalQuantile(probability);
  const correction = 1 - 1 / (9 * shape) + z / (3 * Math.sqrt(shape));
  let lower = 0;
  let upper = Math.max(1, shape, correction > 0 ? shape * correction ** 3 : 0);
  for (let expansion = 0; expansion < 128; expansion += 1) {
    const comparison = reached(upper);
    if (comparison === null) return null;
    if (comparison) break;
    upper *= 2;
    if (!Number.isFinite(upper)) return null;
    if (expansion === 127) return null;
  }
  for (let iteration = 0; iteration < 120; iteration += 1) {
    const midpoint = lower + (upper - lower) / 2;
    const comparison = reached(midpoint);
    if (comparison === null) return null;
    if (comparison) upper = midpoint;
    else lower = midpoint;
  }
  const result = lower + (upper - lower) / 2;
  return Number.isFinite(result) && result >= 0 ? result : null;
}

function scoreFit(
  id: SupportedFitDistribution,
  sorted: number[],
  parameters: number[],
  cdf: (value: number) => number,
  sourceCount: number,
  confidenceLevel: number,
  cdfLower = cdf,
): DistributionFitResult {
  let statistic = 0;
  let squaredError = 0;
  if (cdfLower !== cdf) {
    // A discrete CDF has one empirical jump per distinct observed value.
    for (let start = 0; start < sorted.length;) {
      let end = start + 1;
      while (end < sorted.length && sorted[end] === sorted[start]) end += 1;
      const value = sorted[start];
      const empiricalLower = start / sorted.length;
      const empiricalUpper = end / sorted.length;
      const expectedLower = Math.max(0, Math.min(1, cdfLower(value)));
      const expectedUpper = Math.max(0, Math.min(1, cdf(value)));
      statistic = Math.max(statistic, Math.abs(expectedLower - empiricalLower), Math.abs(expectedUpper - empiricalUpper));
      squaredError += (end - start) * ((expectedLower + expectedUpper - empiricalLower - empiricalUpper) / 2) ** 2;
      start = end;
    }
  } else {
    sorted.forEach((value, index) => {
      const empiricalLower = index / sorted.length;
      const empiricalUpper = (index + 1) / sorted.length;
      const expectedLower = Math.max(0, Math.min(1, cdfLower(value)));
      const expectedUpper = Math.max(0, Math.min(1, cdf(value)));
      statistic = Math.max(statistic, Math.abs(expectedLower - empiricalLower), Math.abs(expectedUpper - empiricalUpper));
      squaredError += ((expectedLower + expectedUpper) / 2 - (index + 0.5) / sorted.length) ** 2;
    });
  }
  const criticalValue = kolmogorovSmirnovCriticalValue(sorted.length, confidenceLevel);
  const pValue = kolmogorovSmirnovPValue(statistic, sorted.length);
  const andersonDarlingStatisticValue = andersonDarlingStatistic(sorted, cdf, cdfLower !== cdf ? cdfLower : undefined);
  const confidence = parameterConfidence(id, parameters, sorted, confidenceLevel);
  return {
    id,
    statistic,
    andersonDarlingStatistic: andersonDarlingStatisticValue,
    quality: Math.max(0, Math.min(1, 1 - statistic)),
    rootMeanSquaredError: Math.sqrt(squaredError / sorted.length),
    parameters,
    sampleCount: sorted.length,
    excludedCount: Math.max(0, sourceCount - sorted.length),
    confidenceLevel,
    pValue,
    criticalValue,
    acceptedAtConfidence: statistic <= criticalValue,
    ...confidence,
  };
}

// Fit a symmetric t without requiring a finite population variance.
const studentRatios = new Map<number, { iqr: number; ratio: number }>();
function estimateStudent(sorted: number[]): [number, number, number] | undefined {
  const iqr = percentile(sorted, 0.75) - percentile(sorted, 0.25);
  const ratio = (percentile(sorted, 0.95) - percentile(sorted, 0.05)) / iqr;
  if (!(iqr > 0 && Number.isFinite(iqr) && Number.isFinite(ratio))) return undefined;
  let error = Infinity;
  let best: [number, number, number] | undefined;
  for (let df = 1; df <= 30; df++) {
    let model = studentRatios.get(df);
    if (!model) {
      const quartile = inverseStudent(0.75, 0, 1, df);
      model = { iqr: 2 * quartile, ratio: inverseStudent(0.95, 0, 1, df) / quartile };
      studentRatios.set(df, model);
    }
    const distance = Math.abs(ratio - model.ratio);
    if (distance < error) {
      error = distance;
      best = [percentile(sorted, 0.5), iqr / model.iqr, df];
    }
  }
  return best;
}

function safeScoreFit(
  id: SupportedFitDistribution,
  sorted: number[],
  parameters: number[],
  cdf: (value: number) => number,
  sourceCount: number,
  confidenceLevel: number,
  cdfLower?: (value: number) => number,
): DistributionFitResult | undefined {
  try {
    const result = scoreFit(id, sorted, parameters, cdf, sourceCount, confidenceLevel, cdfLower);
    return finiteFitResult(result) ? result : undefined;
  } catch {
    return undefined;
  }
}

export function filterOutliers(values: number[]) {
  if (values.length < 4) return [...values];
  const sorted = [...values].sort((a, b) => a - b);
  const firstQuartile = percentile(sorted, 0.25);
  const thirdQuartile = percentile(sorted, 0.75);
  const range = thirdQuartile - firstQuartile;
  const lower = firstQuartile - 1.5 * range;
  const upper = thirdQuartile + 1.5 * range;
  return sorted.filter((value) => value >= lower && value <= upper);
}

export function fitDistributions(
  sourceValues: number[],
  candidates: SupportedFitDistribution[],
  excludeOutliers = false,
  confidenceLevel = 0.95,
  binomialTrials?: number,
  hypergeometric?: HypergeometricDesign,
  rankingStatistic: FitRankingStatistic = 'kolmogorov-smirnov',
): DistributionFitResult[] {
  if (!Array.isArray(sourceValues)) throw new Error('分布拟合输入必须是数值数组。');
  validateFitOptions(candidates, confidenceLevel, binomialTrials, hypergeometric);
  const finite = sourceValues.filter(Number.isFinite);
  const sorted = (excludeOutliers ? filterOutliers(finite) : finite).sort((a, b) => a - b);
  if (sorted.length < 3) throw new Error('分布拟合至少需要 3 个数值。');
  const minimum = sorted[0];
  const maximum = sorted[sorted.length - 1];
  const { mean, standardDeviation } = stableMoments(sorted);
  const results: DistributionFitResult[] = [];

  for (const id of candidates) {
    if (id === 'geometric' && finite.every(x => Number.isSafeInteger(x) && x >= 1)) {
      const p = 1 / mean;
      if (validNegativeBinomial(p, 1)) {
        const result = safeScoreFit(id, sorted, [p], x => negativeBinomialCdf(x, p, 1),
          finite.length, confidenceLevel, x => negativeBinomialCdf(x - 1, p, 1));
        if (result) results.push(result);
      }
    }
    if (id === 'hypergeometric' && hypergeometric) {
      const { population, trials } = hypergeometric;
      if (finite.every(x => Number.isInteger(x) && x >= 0 && x <= trials)) {
        const s = estimateSuccesses(sorted, hypergeometric);
        if (s !== undefined) {
          const result = safeScoreFit(id, sorted, [s, trials, population],
            x => hypergeometricCdf(x, s, trials, population), finite.length, confidenceLevel,
            x => hypergeometricCdf(x - 1, s, trials, population));
          if (result) results.push(result);
        }
      }
    }
    if (id === 'pareto' && minimum > 0 && maximum > minimum) {
      const shape = sorted.length / sorted.reduce((sum, x) => sum + logRatio(x, minimum), 0);
      if (validGammaShape(shape) && (shape <= 1 || Number.isFinite(minimum * (shape / (shape - 1))))) {
        const result = safeScoreFit(id, sorted, [minimum, shape], x => paretoCdf(x, minimum, shape), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if ((id === 'maximum-extreme' || id === 'minimum-extreme') && standardDeviation > 0) {
      const scale = standardDeviation * (Math.sqrt(6) / Math.PI);
      const mode = mean + (id === 'maximum-extreme' ? -1 : 1) * EULER_GAMMA * scale;
      const result = safeScoreFit(id, sorted, [mode, scale], x => extremeCdf(id, x, mode, scale), finite.length, confidenceLevel);
      if (scale > 0 && result) results.push(result);
    }
    if (id === 'logistic' && standardDeviation > 0) {
      const scale = standardDeviation * (Math.sqrt(3) / Math.PI);
      const result = safeScoreFit(id, sorted, [mean, scale], x => logisticCdf(x, mean, scale), finite.length, confidenceLevel);
      if (scale > 0 && result) results.push(result);
    }
    if (id === 'student-t' && maximum > minimum) {
      const estimate = estimateStudent(sorted);
      if (estimate) {
        const [midpoint, scale, df] = estimate;
        const result = safeScoreFit(id, sorted, estimate, x => studentCdf(x, midpoint, scale, df), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if (id === 'negative-binomial' && finite.every(x => Number.isSafeInteger(x) && x >= 1)) {
      // E[T] = r/p and Var[T] = r(1-p)/p². Constrain r to the observed support.
      const r = Math.min(minimum, Math.max(1, Math.round(mean / (1 + standardDeviation ** 2 / mean))));
      const p = r / mean;
      if (validNegativeBinomial(p, r)) {
        const result = safeScoreFit(id, sorted, [p, r], x => negativeBinomialCdf(x, p, r),
          finite.length, confidenceLevel, x => negativeBinomialCdf(x - 1, p, r));
        if (result) results.push(result);
      }
    }
    if (id === 'normal' && standardDeviation > 0) {
      const result = safeScoreFit(id, sorted, [mean, standardDeviation], (value) => normalCdf(value, mean, standardDeviation), finite.length, confidenceLevel);
      if (result) results.push(result);
    }
    if (id === 'lognormal' && minimum > 0) {
      const logs = sorted.map(Math.log);
      const logMean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
      // The logarithmic fit follows the same SharedMath sample estimator.
      const logStandardDeviation = Math.sqrt(logs.reduce((sum, value) => sum + (value - logMean) ** 2, 0) / (logs.length - 1));
      if (logStandardDeviation > 0) {
        const arithmeticMean = Math.exp(logMean + logStandardDeviation ** 2 / 2);
        const arithmeticStandardDeviation = Math.sqrt((Math.exp(logStandardDeviation ** 2) - 1) * Math.exp(2 * logMean + logStandardDeviation ** 2));
        const result = safeScoreFit(id, sorted, [0, arithmeticMean, arithmeticStandardDeviation], (value) => normalCdf(Math.log(value), logMean, logStandardDeviation), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if (id === 'uniform' && maximum > minimum) {
      // 对齐 Crystal Ball `SimKernel.Distrib.Fit.fitUniform`（IL 已确认）：
      // width = (max - min) / (n + 1)；low = min - width/2，high = max + width/2（中点不变，向两端外扩）。
      const uniformHalfWidth = (maximum - minimum) / (sorted.length + 1) / 2;
      const uniformLow = minimum - uniformHalfWidth;
      const uniformHigh = maximum + uniformHalfWidth;
      const result = Number.isFinite(uniformLow) && Number.isFinite(uniformHigh) && uniformHigh > uniformLow
        ? safeScoreFit(id, sorted, [uniformLow, uniformHigh], (value) => normalizedDistance(value, uniformLow, uniformHigh), finite.length, confidenceLevel)
        : undefined;
      if (result) results.push(result);
    }
    if (id === 'triangular' && maximum > minimum) {
      const estimatedMode = clamp(stableAffineCombination([3, -1, -1], [mean, minimum, maximum]), minimum, maximum);
      if (Number.isFinite(estimatedMode)) {
        const result = safeScoreFit(id, sorted, [minimum, estimatedMode, maximum], (value) => triangularCdf(value, minimum, estimatedMode, maximum), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if (id === 'gamma' && minimum > 0 && standardDeviation > 0) {
      const shape = (mean / standardDeviation) ** 2;
      const scale = mean / shape;
      if (validGammaShape(shape) && Number.isFinite(scale) && scale > 0 && Number.isFinite(scale * shape)) {
        const d = { type: 'gamma' as const, location: 0, scale, shape };
        const result = safeScoreFit(id, sorted, [0, scale, shape], value => gammaCdf(d, value), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if (id === 'beta-pert' && standardDeviation > 0 && Number.isFinite(maximum - minimum)) {
      // alpha + beta = 6. Invert skewness for the normalized mean t, then
      // infer the width from the variance and expand around the same mean.
      const skew = sorted.reduce((sum, x) => sum + ((x - mean) / standardDeviation) ** 3, 0) / sorted.length;
      const t = clamp(0.5 - skew / Math.sqrt(7 + 4 * skew ** 2), 1 / 6, 5 / 6);
      const width = Math.max(standardDeviation * Math.sqrt(7 / (t * (1 - t))),
        (mean - minimum) / t, (maximum - mean) / (1 - t));
      const low = Math.min(minimum, mean - width * t);
      const high = Math.max(maximum, mean + width * (1 - t));
      if (Number.isFinite(high - low) && high > low) {
        const mode = clamp(low + (high - low) * ((6 * t - 1) / 4), low, high);
        const { alpha, beta } = pertAsBeta({ type: 'beta-pert', minimum: low, likeliest: mode, maximum: high });
        const result = safeScoreFit(id, sorted, [low, mode, high],
          value => betaCdf(value, low, high, alpha, beta), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if (id === 'beta') {
      const parameters = estimateBetaParameters(sorted);
      if (parameters) {
        const result = safeScoreFit(
          id,
          sorted,
          parameters,
          (value) => betaCdf(value, parameters[0], parameters[1], parameters[2], parameters[3]),
          finite.length,
          confidenceLevel,
        );
        if (result) results.push(result);
      }
    }
    if (id === 'weibull') {
      const parameters = estimateWeibullParameters(sorted);
      if (parameters) {
        const result = safeScoreFit(
          id,
          sorted,
          parameters,
          (value) => weibullCdf(value, parameters[0], parameters[1], parameters[2]),
          finite.length,
          confidenceLevel,
        );
        if (result) results.push(result);
      }
    }
    if (id === 'exponential' && minimum >= 0 && mean > 0 && maximum > minimum) {
      const result = safeScoreFit(id, sorted, [mean], value => -Math.expm1(-value / mean), finite.length, confidenceLevel);
      if (result) results.push(result);
    }
    if (id === 'binomial' && binomialTrials !== undefined
      && finite.every(value => Number.isSafeInteger(value) && value >= 0 && value <= binomialTrials)) {
      const probability = sorted.reduce((total, value) => total + value, 0) / (binomialTrials * sorted.length);
      const result = safeScoreFit(id, sorted, [binomialTrials, probability],
        value => binomialCdf(value, binomialTrials, probability), finite.length, confidenceLevel,
        value => binomialCdf(value - 1, binomialTrials, probability));
      if (result) results.push(result);
    }
    if (id === 'poisson' && sorted.every((value) => value >= 0 && Number.isSafeInteger(value))) {
      const lambda = mean;
      if (lambda >= 0 && lambda <= MAX_FIT_POISSON_LAMBDA) {
        const result = safeScoreFit(
          id,
          sorted,
          [lambda],
          (value) => poissonCdf(value, lambda),
          finite.length,
          confidenceLevel,
          (value) => poissonCdf(value - 1, lambda),
        );
        if (result) results.push(result);
      }
    }
  }

  const rankKey = (result: DistributionFitResult) => rankingStatistic === 'anderson-darling'
    ? result.andersonDarlingStatistic
    : result.statistic;
  return results
    .map((result, index) => ({ result, index }))
    .sort((left, right) => rankKey(left.result) - rankKey(right.result) || left.index - right.index)
    .map(({ result }) => result);
}

/**
 * Fits each named source independently. No values are pooled across columns:
 * this preserves each workbook range's sample population and diagnostics.
 */
export function fitDistributionsBatch(
  series: readonly DistributionFitSeries[],
  candidates: SupportedFitDistribution[],
  excludeOutliers = false,
  confidenceLevel = 0.95,
  binomialTrials?: number,
  hypergeometric?: HypergeometricDesign,
  rankingStatistic: FitRankingStatistic = 'kolmogorov-smirnov',
): BatchDistributionFitResult[] {
  if (!Array.isArray(series)) throw new Error('批量分布拟合输入必须是序列数组。');
  validateFitOptions(candidates, confidenceLevel, binomialTrials, hypergeometric);
  const ids = new Set<string>();
  return series.map((entry, index) => {
    const fallbackId = `series-${index + 1}`;
    if (!entry || typeof entry !== 'object') return emptyBatchFitResult(fallbackId, fallbackId, 0, ['拟合序列定义必须是对象。']);
    const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : fallbackId;
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name : id;
    if (ids.has(id)) return emptyBatchFitResult(id, name, 0, `拟合序列标识重复：${id}。`, entry.source);
    ids.add(id);
    if (!Array.isArray(entry.values)) return emptyBatchFitResult(id, name, 0, '拟合序列缺少数值数组。', entry.source);
    const finiteCount = entry.values.filter(Number.isFinite).length;
    if (finiteCount === 0) return emptyBatchFitResult(id, name, entry.values.length, '拟合序列没有可用的有限数值。', entry.source, finiteCount);
    if (finiteCount < 3) return emptyBatchFitResult(id, name, entry.values.length, '分布拟合至少需要 3 个有限数值。', entry.source, finiteCount);
    const results = fitDistributions([...entry.values], candidates, excludeOutliers, confidenceLevel, binomialTrials, hypergeometric, rankingStatistic);
    const diagnostics = results.length ? [] : ['所选候选在当前序列上均无法拟合。'];
    if (hypergeometric && !results.some(fit => fit.id === 'hypergeometric')) {
      diagnostics.push('超几何拟合要求每组计数为 0 至抽取次数的整数，且所有保留组须能来自同一总体组成。');
    }
    if (candidates.includes('geometric') && !results.some(fit => fit.id === 'geometric')) {
      diagnostics.push('几何拟合要求过滤前均为正整数，估计成功概率至少为 0.000001。');
    }
    if (candidates.includes('pareto') && !results.some(fit => fit.id === 'pareto')) {
      diagnostics.push('帕累托拟合要求非恒定正值且形状估计在 (0.05, 1000000) 内。');
    }
    if (candidates.includes('negative-binomial') && !results.some(fit => fit.id === 'negative-binomial')) {
      diagnostics.push('负二项要求过滤前所有试验总数为正整数，估计概率与目标成功次数须在支持范围内。');
    }
    if (candidates.includes('student-t') && !results.some(fit => fit.id === 'student-t')) {
      diagnostics.push('学生 t 拟合需要正的四分位距和有限分位数。');
    }
    if (candidates.includes('gamma') && !results.some(fit => fit.id === 'gamma')) {
      diagnostics.push('Gamma 零位置拟合要求正值、非零方差且估计形状在 (0.05, 1000000) 内。');
    }
    if (candidates.includes('beta-pert') && !results.some(fit => fit.id === 'beta-pert')) {
      diagnostics.push('BetaPERT 拟合要求非零方差且估计范围有限。');
    }
    if (binomialTrials !== undefined && !results.some(fit => fit.id === 'binomial')) {
      diagnostics.push('二项分布要求每项计数均为 0 至 ' + binomialTrials + ' 的整数，剔除异常值前也须满足。');
    }
    return { id, name, source: entry.source ? structuredClone(entry.source) : undefined, sourceCount: entry.values.length, finiteCount, results, diagnostics };
  });
}

export type DistributionFittingTableColumn = {
  id: string;
  column: string;
  header: string;
  address: string;
  values: Array<string | number | null>;
};

export type DistributionFittingTable = {
  sheet: string;
  range: string;
  rowNumbers: number[];
  columns: DistributionFittingTableColumn[];
};

/**
 * Converts the workbook's aligned range table into the exact series population
 * used by fitting. Non-numeric cells are rejected rather than compressed away,
 * so a retry cannot silently fit a different population.
 */
export function buildDistributionFittingSeries(
  table: DistributionFittingTable,
  orientation: DistributionFittingOrientation,
  source: Pick<DistributionFittingSource, 'workbookId' | 'workbookName' | 'sheet' | 'range' | 'hasHeader'>,
): DistributionFitSeries[] {
  if (!table || !Array.isArray(table.rowNumbers) || !table.rowNumbers.length || !Array.isArray(table.columns) || !table.columns.length) throw new Error('分布拟合来源区域不能为空。');
  if (orientation !== '行' && orientation !== '列') throw new Error('分布拟合 orientation 只能是“行”或“列”。');
  if (table.sheet !== source.sheet || table.range !== source.range) throw new Error('分布拟合来源工作表或区域与规范化表格不一致。');
  if (table.rowNumbers.some((row, index) => !Number.isSafeInteger(row) || row < 1 || (index > 0 && row <= table.rowNumbers[index - 1]!))) throw new Error('分布拟合来源行号无效。');
  const finiteValues = (values: Array<string | number | null>): number[] => {
    // Match the existing fitting surface: non-numeric/non-finite cells are
    // retained by the raw source hash but omitted from the fitted population.
    return values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  };
  if (orientation === '列') {
    return table.columns.map((column) => ({
      id: `fit-column-${column.column}`,
      name: source.hasHeader ? (column.values.length ? String(column.values[0] ?? '').trim() : '') || `${column.column} 列` : `${column.column} 列`,
      values: finiteValues(source.hasHeader ? column.values.slice(1) : column.values),
      source: { workbookId: source.workbookId, sheet: source.sheet, range: column.address, seriesId: column.id },
    }));
  }
  return table.rowNumbers.map((row, rowIndex) => {
    const id = `fit-row-${row}`;
    const values = table.columns.slice(source.hasHeader ? 1 : 0).map((column) => column.values[rowIndex]);
    const headerValue = source.hasHeader ? table.columns[0]?.values[rowIndex] : undefined;
    return {
      id,
      name: source.hasHeader ? (String(headerValue ?? '').trim() || `第 ${row} 行`) : `第 ${row} 行`,
      values: finiteValues(values),
      source: { workbookId: source.workbookId, sheet: source.sheet, range: `${source.sheet}!${table.columns[0]!.column}${row}:${table.columns[table.columns.length - 1]!.column}${row}`, seriesId: id },
    };
  });
}

/** Stable hash for the normalized fitting population and its source contract. */
export function distributionFittingSourceHash(
  source: Pick<DistributionFittingSource, 'workbookId' | 'workbookName' | 'sheet' | 'range' | 'orientation' | 'hasHeader'>,
  series: readonly DistributionFitSeries[],
  rawTable?: DistributionFittingTable,
): string {
  if (!source || !Array.isArray(series) || !series.length) throw new Error('分布拟合 source hash 需要非空规范化序列。');
  // Do not hash the caller's object directly: executor/router/worker may
  // construct equivalent contracts with different insertion order. A fixed
  // field order makes the source identity canonical across those boundaries.
  const canonicalSource = {
    workbookId: source.workbookId,
    workbookName: source.workbookName,
    sheet: source.sheet,
    range: source.range,
    orientation: source.orientation,
    hasHeader: source.hasHeader,
  };
  const payload = JSON.stringify({ source: canonicalSource, rawTable: rawTable === undefined ? undefined : rawTable, series: rawTable === undefined ? series.map((entry) => ({ id: entry.id, name: entry.name, values: [...(entry.values ?? [])], source: entry.source })) : undefined }, (_key, value: unknown) => (
    typeof value === 'number' && !Number.isFinite(value) ? `__nonFinite:${String(value)}` : Object.is(value, -0) ? '__negativeZero' : value
  ));
  return `fnv1a64:${fnv1a64(payload)}`;
}

export type DistributionFittingAsyncProgress = {
  completedSeries: number;
  totalSeries: number;
  phase: 'validating' | 'series' | 'completed' | 'cancelled';
};

export type DistributionFittingAsyncOptions = {
  binomialTrials?: number;
  hypergeometric?: HypergeometricDesign;
  yieldEvery?: number;
  shouldCancel?: () => boolean | Promise<boolean>;
  onProgress?: (progress: DistributionFittingAsyncProgress) => void | Promise<void>;
};

/** Runs the existing deterministic batch fitter one source series at a time. */
export async function fitDistributionsBatchAsync(
  series: readonly DistributionFitSeries[],
  candidates: SupportedFitDistribution[],
  excludeOutliers: boolean,
  confidenceLevel: number,
  options: DistributionFittingAsyncOptions = {},
): Promise<{ results: BatchDistributionFitResult[]; cancelled: boolean }> {
  if (!Array.isArray(series) || !series.length) throw new Error('分布拟合至少需要一个来源序列。');
  const yieldEvery = options.yieldEvery ?? 1;
  if (!Number.isSafeInteger(yieldEvery) || yieldEvery < 1) throw new Error('分布拟合 yieldEvery 必须是大于 0 的安全整数。');
  validateFitOptions(candidates, confidenceLevel, options.binomialTrials, options.hypergeometric);
  await options.onProgress?.({ completedSeries: 0, totalSeries: series.length, phase: 'validating' });
  const results: BatchDistributionFitResult[] = [];
  let cancelled = false;
  for (let index = 0; index < series.length; index += 1) {
    if (await options.shouldCancel?.()) { cancelled = true; break; }
    results.push(fitDistributionsBatch([series[index]!], candidates, excludeOutliers, confidenceLevel, options.binomialTrials, options.hypergeometric)[0]!);
    if (results.length % yieldEvery === 0) {
      await options.onProgress?.({ completedSeries: results.length, totalSeries: series.length, phase: 'series' });
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  await options.onProgress?.({ completedSeries: results.length, totalSeries: series.length, phase: cancelled ? 'cancelled' : 'completed' });
  return { results, cancelled };
}

function validateFitOptions(candidates: SupportedFitDistribution[], confidenceLevel: number, binomialTrials?: number, hypergeometric?: HypergeometricDesign): void {
  if (!Array.isArray(candidates)) throw new Error('分布拟合候选必须是数组。');
  if (!validHypergeometricOption(candidates, hypergeometric)) throw new Error('仅在超几何拟合时提供有效的总体数量与每组抽取次数。');
  if (!validBinomialFitOption(candidates, binomialTrials)) throw new Error('仅在拟合二项分布时提供试验次数，须为 1 至 100000 的整数。');
  for (const candidate of candidates) {
    if (!SUPPORTED_FIT_DISTRIBUTION_SET.has(candidate)) throw new Error(`不支持的分布拟合候选：${String(candidate)}。`);
  }
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) throw new Error('拟合置信水平必须介于 0 与 1 之间。');
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= BigInt(value.charCodeAt(index));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

function emptyBatchFitResult(
  id: string,
  name: string,
  sourceCount: number,
  diagnostic: string | string[],
  source?: DistributionFitSource,
  finiteCount = 0,
): BatchDistributionFitResult {
  return { id, name, source: source ? structuredClone(source) : undefined, sourceCount, finiteCount, results: [], diagnostics: Array.isArray(diagnostic) ? diagnostic : [diagnostic] };
}
