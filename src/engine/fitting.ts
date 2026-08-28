import { percentile } from './statistics';

export type SupportedFitDistribution = 'normal' | 'lognormal' | 'uniform' | 'triangular' | 'beta' | 'weibull' | 'poisson';

export type DistributionFitResult = {
  id: SupportedFitDistribution;
  statistic: number;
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

const SUPPORTED_FIT_DISTRIBUTIONS = new Set<SupportedFitDistribution>(['normal', 'lognormal', 'uniform', 'triangular', 'beta', 'weibull', 'poisson']);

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
      return { mean: directMean, standardDeviation: Math.sqrt(directSquaredDeviation / values.length) };
    }
  }
  const scale = values.reduce((maximum, value) => Math.max(maximum, Math.abs(value)), 0);
  if (!(scale > 0) || !Number.isFinite(scale)) return { mean: 0, standardDeviation: 0 };

  const normalized = values.map((value) => value / scale);
  const normalizedMean = normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
  const normalizedVariance = normalized.reduce((sum, value) => sum + (value - normalizedMean) ** 2, 0) / normalized.length;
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

const LANCZOS_COEFFICIENTS = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
];
const CONTINUED_FRACTION_MINIMUM = 1e-300;
const NUMERICAL_EPSILON = 3e-14;
const MAX_FIT_POISSON_LAMBDA = 1e12;

function logGamma(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return Number.NaN;
  if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const shifted = value - 1;
  let sum = LANCZOS_COEFFICIENTS[0];
  for (let index = 1; index < LANCZOS_COEFFICIENTS.length; index += 1) {
    sum += LANCZOS_COEFFICIENTS[index] / (shifted + index);
  }
  const scale = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(scale) - scale + Math.log(sum);
}

/** Acklam's deterministic inverse normal approximation. */
function normalQuantile(probability: number) {
  const p = clamp(probability, Number.EPSILON, 1 - Number.EPSILON);
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const q = p - 0.5;
  if (Math.abs(q) <= 0.425) {
    const r = 0.180625 - q * q;
    const numerator = ((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5];
    const denominator = ((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1;
    return q * numerator / denominator;
  }
  const r = q < 0 ? p : 1 - p;
  const value = Math.sqrt(-Math.log(r));
  const numerator = ((((c[0] * value + c[1]) * value + c[2]) * value + c[3]) * value + c[4]) * value + c[5];
  const denominator = (((d[0] * value + d[1]) * value + d[2]) * value + d[3]) * value + 1;
  const result = Math.abs(numerator / denominator);
  return q < 0 ? -result : result;
}

/** Wilson-Hilferty approximation used only for normal-parameter uncertainty. */
function chiSquareQuantile(probability: number, degreesOfFreedom: number) {
  if (!(degreesOfFreedom > 0)) return Number.NaN;
  const z = normalQuantile(probability);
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

function normalParameterIntervals(mean: number, standardDeviation: number, sampleCount: number, confidenceLevel: number): Array<[number, number]> {
  const z = normalQuantile((1 + confidenceLevel) / 2);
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
  const logStandardDeviation = Math.sqrt(logs.reduce((sum, value) => sum + (value - logMean) ** 2, 0) / logs.length);
  const z = normalQuantile((1 + confidenceLevel) / 2);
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
  if (id === 'poisson') {
    const interval = poissonParameterInterval(sorted, confidenceLevel);
    return interval
      ? { parameterConfidenceIntervals: [interval], parameterConfidenceDiagnostic: null }
      : { parameterConfidenceIntervals: [null], parameterConfidenceDiagnostic: 'Poisson 精确 Garwood 区间无法可靠计算：总计数超出安全整数范围或 Gamma 分位数求逆未收敛。' };
  }
  const diagnostics: Record<Exclude<SupportedFitDistribution, 'normal' | 'lognormal' | 'poisson'>, string> = {
    uniform: '均匀分布端点由样本极值估计，当前没有可靠的有限样本参数置信区间。',
    triangular: '三角分布端点由样本极值、最可能值由矩估计，当前没有可靠的联合参数置信区间。',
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

function betaContinuedFraction(alpha: number, beta: number, value: number): number {
  const total = alpha + beta;
  const alphaPlusOne = alpha + 1;
  const alphaMinusOne = alpha - 1;
  let c = 1;
  let d = 1 - total * value / alphaPlusOne;
  if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
  d = 1 / d;
  let fraction = d;

  for (let iteration = 1; iteration <= 200; iteration += 1) {
    const doubled = iteration * 2;
    let numerator = iteration * (beta - iteration) * value / ((alphaMinusOne + doubled) * (alpha + doubled));
    d = 1 + numerator * d;
    if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
    c = 1 + numerator / c;
    if (Math.abs(c) < CONTINUED_FRACTION_MINIMUM) c = CONTINUED_FRACTION_MINIMUM;
    d = 1 / d;
    fraction *= d * c;

    numerator = -(alpha + iteration) * (total + iteration) * value / ((alpha + doubled) * (alphaPlusOne + doubled));
    d = 1 + numerator * d;
    if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
    c = 1 + numerator / c;
    if (Math.abs(c) < CONTINUED_FRACTION_MINIMUM) c = CONTINUED_FRACTION_MINIMUM;
    d = 1 / d;
    const delta = d * c;
    fraction *= delta;
    if (Math.abs(delta - 1) <= NUMERICAL_EPSILON) return fraction;
  }
  return Number.NaN;
}

function regularizedBeta(value: number, alpha: number, beta: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  const logarithmicFront = logGamma(alpha + beta) - logGamma(alpha) - logGamma(beta)
    + alpha * Math.log(value) + beta * Math.log1p(-value);
  const front = Math.exp(logarithmicFront);
  const result = value < (alpha + 1) / (alpha + beta + 2)
    ? front * betaContinuedFraction(alpha, beta, value) / alpha
    : 1 - front * betaContinuedFraction(beta, alpha, 1 - value) / beta;
  return Number.isFinite(result) ? clamp(result, 0, 1) : Number.NaN;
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

function complementaryErrorFunction(value: number): number {
  const absolute = Math.abs(value);
  const t = 1 / (1 + 0.5 * absolute);
  const tail = t * Math.exp(-(absolute ** 2) - 1.26551223 + t * (1.00002368 + t * (0.37409196
    + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398
      + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return value >= 0 ? tail : 2 - tail;
}

function asymptoticRegularizedGammaQ(shape: number, value: number): number {
  const delta = value / shape - 1;
  const divergence = Math.abs(delta) < 1e-4
    ? delta ** 2 * (0.5 - delta / 3 + delta ** 2 / 4 - delta ** 3 / 5)
    : delta - Math.log1p(delta);
  const eta = delta === 0 ? 0 : Math.sign(delta) * Math.sqrt(2 * Math.max(0, divergence));
  const leading = 0.5 * complementaryErrorFunction(eta * Math.sqrt(shape / 2));
  const correctionCoefficient = Math.abs(delta) < 1e-4 || eta === 0
    ? -1 / 3 + delta / 12
    : 1 / delta - 1 / eta;
  const correction = Math.exp(-shape * eta ** 2 / 2) * correctionCoefficient / Math.sqrt(2 * Math.PI * shape);
  return clamp(leading + correction, 0, 1);
}

function regularizedGammaQ(shape: number, value: number): number {
  if (!(shape > 0) || !Number.isFinite(shape) || !Number.isFinite(value)) return Number.NaN;
  if (value <= 0) return 1;
  if (shape >= 100_000) return asymptoticRegularizedGammaQ(shape, value);
  const logarithmicFront = -value + shape * Math.log(value) - logGamma(shape);
  if (value < shape + 1) {
    let term = 1 / shape;
    let sum = term;
    for (let iteration = 1; iteration <= 200; iteration += 1) {
      term *= value / (shape + iteration);
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * NUMERICAL_EPSILON) {
        return clamp(1 - sum * Math.exp(logarithmicFront), 0, 1);
      }
    }
    return Number.NaN;
  }

  let b = value + 1 - shape;
  let c = 1 / CONTINUED_FRACTION_MINIMUM;
  let d = 1 / Math.max(b, CONTINUED_FRACTION_MINIMUM);
  let fraction = d;
  for (let iteration = 1; iteration <= 200; iteration += 1) {
    const numerator = -iteration * (iteration - shape);
    b += 2;
    d = numerator * d + b;
    if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
    c = b + numerator / c;
    if (Math.abs(c) < CONTINUED_FRACTION_MINIMUM) c = CONTINUED_FRACTION_MINIMUM;
    d = 1 / d;
    const delta = d * c;
    fraction *= delta;
    if (Math.abs(delta - 1) <= NUMERICAL_EPSILON) {
      return clamp(Math.exp(logarithmicFront) * fraction, 0, 1);
    }
  }
  return Number.NaN;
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
  const z = normalQuantile(probability);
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

function poissonCdf(value: number, lambda: number): number {
  if (value < 0) return 0;
  if (lambda === 0) return 1;
  return regularizedGammaQ(Math.floor(value) + 1, lambda);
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
  const confidence = parameterConfidence(id, parameters, sorted, confidenceLevel);
  return {
    id,
    statistic,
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
): DistributionFitResult[] {
  if (!Array.isArray(sourceValues)) throw new Error('分布拟合输入必须是数值数组。');
  validateFitOptions(candidates, confidenceLevel);
  const finite = sourceValues.filter(Number.isFinite);
  const sorted = (excludeOutliers ? filterOutliers(finite) : finite).sort((a, b) => a - b);
  if (sorted.length < 3) throw new Error('分布拟合至少需要 3 个数值。');
  const minimum = sorted[0];
  const maximum = sorted[sorted.length - 1];
  const { mean, standardDeviation } = stableMoments(sorted);
  const results: DistributionFitResult[] = [];

  for (const id of candidates) {
    if (id === 'normal' && standardDeviation > 0) {
      const result = safeScoreFit(id, sorted, [mean, standardDeviation], (value) => normalCdf(value, mean, standardDeviation), finite.length, confidenceLevel);
      if (result) results.push(result);
    }
    if (id === 'lognormal' && minimum > 0) {
      const logs = sorted.map(Math.log);
      const logMean = logs.reduce((sum, value) => sum + value, 0) / logs.length;
      const logStandardDeviation = Math.sqrt(logs.reduce((sum, value) => sum + (value - logMean) ** 2, 0) / logs.length);
      if (logStandardDeviation > 0) {
        const arithmeticMean = Math.exp(logMean + logStandardDeviation ** 2 / 2);
        const arithmeticStandardDeviation = Math.sqrt((Math.exp(logStandardDeviation ** 2) - 1) * Math.exp(2 * logMean + logStandardDeviation ** 2));
        const result = safeScoreFit(id, sorted, [0, arithmeticMean, arithmeticStandardDeviation], (value) => normalCdf(Math.log(value), logMean, logStandardDeviation), finite.length, confidenceLevel);
        if (result) results.push(result);
      }
    }
    if (id === 'uniform' && maximum > minimum) {
      const result = safeScoreFit(id, sorted, [minimum, maximum], (value) => normalizedDistance(value, minimum, maximum), finite.length, confidenceLevel);
      if (result) results.push(result);
    }
    if (id === 'triangular' && maximum > minimum) {
      const estimatedMode = clamp(stableAffineCombination([3, -1, -1], [mean, minimum, maximum]), minimum, maximum);
      if (Number.isFinite(estimatedMode)) {
        const result = safeScoreFit(id, sorted, [minimum, estimatedMode, maximum], (value) => triangularCdf(value, minimum, estimatedMode, maximum), finite.length, confidenceLevel);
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

  return results
    .map((result, index) => ({ result, index }))
    .sort((left, right) => left.result.statistic - right.result.statistic || left.index - right.index)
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
): BatchDistributionFitResult[] {
  if (!Array.isArray(series)) throw new Error('批量分布拟合输入必须是序列数组。');
  validateFitOptions(candidates, confidenceLevel);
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
    const results = fitDistributions([...entry.values], candidates, excludeOutliers, confidenceLevel);
    const diagnostics = results.length ? [] : ['所选候选在当前序列上均无法拟合。'];
    return { id, name, source: entry.source ? structuredClone(entry.source) : undefined, sourceCount: entry.values.length, finiteCount, results, diagnostics };
  });
}

function validateFitOptions(candidates: SupportedFitDistribution[], confidenceLevel: number): void {
  if (!Array.isArray(candidates)) throw new Error('分布拟合候选必须是数组。');
  for (const candidate of candidates) {
    if (!SUPPORTED_FIT_DISTRIBUTIONS.has(candidate)) throw new Error(`不支持的分布拟合候选：${String(candidate)}。`);
  }
  if (!Number.isFinite(confidenceLevel) || confidenceLevel <= 0 || confidenceLevel >= 1) throw new Error('拟合置信水平必须介于 0 与 1 之间。');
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
