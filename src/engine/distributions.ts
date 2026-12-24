import { EULER_GAMMA, inverseExtreme, inversePareto } from './extremes';
import { inverseHypergeometric, validHypergeometric } from './hypergeometric';
import { inverseLogistic, inverseStudent } from './locationScale';
import { inverseNegativeBinomial, validNegativeBinomial } from './negativeBinomial';
import { pertAsBeta, validGammaShape } from './continuous';
import { inverseBinomial, validBinomialTrials } from './binomial';
import { Pcg32 } from './random';
import type { DistributionDefinition } from './types';

const MAX_POISSON_LAMBDA = 1e12;
const MAX_DISCRETE_UNIFORM_SUPPORT = 0x1_0000_0000;
const MAX_PIECEWISE_UNIFORM_COMPONENTS = 64;
const LOG_SQRT_TWO_PI = 0.9189385332046727;

/**
 * Crystal Ball 用「率」λ 参数化指数分布（`SimKernel.DstParmTypes.EXPONENTIAL_RATE`），
 * 均值为 1/λ。本项目 canonical 形式用均值，此函数把 Crystal Ball 的 rate 转成均值。
 */
export function exponentialRateToMean(rate: number): number {
  if (!(Number.isFinite(rate) && rate > 0)) throw new Error('指数分布率必须是大于 0 的有限数值。');
  const mean = 1 / rate;
  if (!Number.isFinite(mean)) throw new Error('指数分布率过小，均值为非有限数值。');
  return mean;
}

/**
 * 把 Crystal Ball 的算术空间对数正态参数（location, mean, standardDeviation）转换到
 * 本项目的对数空间（location, logMean, logStandardDeviation）。对应
 * `LOGNORMAL_MEAN` / `LOGNORMAL_STDDEV` / `LOGNORMAL_LOCATION` 口径。
 */
export function lognormalFromArithmetic(location: number, mean: number, standardDeviation: number): { location: number; logMean: number; logStandardDeviation: number } {
  const shiftedMean = mean - location;
  if (!(Number.isFinite(location) && Number.isFinite(mean) && Number.isFinite(standardDeviation)
    && standardDeviation > 0 && shiftedMean > 0)) {
    throw new Error('对数正态算术空间参数无效：要求标准差 > 0 且均值大于位置参数。');
  }
  const logVariance = Math.log1p((standardDeviation / shiftedMean) ** 2);
  const logStandardDeviation = Math.sqrt(logVariance);
  const logMean = Math.log(shiftedMean) - logVariance / 2;
  if (!(Number.isFinite(logMean) && Number.isFinite(logStandardDeviation) && logStandardDeviation > 0)) {
    throw new Error('对数正态参数转换到对数空间后不是有限值。');
  }
  return { location, logMean, logStandardDeviation };
}

/**
 * 把 Crystal Ball 的几何空间对数正态参数（location, geoMean, geoStandardDeviation）
 * 转换到本项目的对数空间。对应 `LOGNORMAL_GEO_MEAN` / `LOGNORMAL_GEO_STDDEV` 口径：
 * logMean = ln(geoMean)，logStandardDeviation = ln(geoStandardDeviation)。
 */
export function lognormalFromGeometric(location: number, geoMean: number, geoStandardDeviation: number): { location: number; logMean: number; logStandardDeviation: number } {
  if (!(Number.isFinite(location) && Number.isFinite(geoMean) && Number.isFinite(geoStandardDeviation)
    && geoMean > 0 && geoStandardDeviation > 1)) {
    throw new Error('对数正态几何空间参数无效：要求几何均值 > 0 且几何标准差 > 1。');
  }
  return { location, logMean: Math.log(geoMean), logStandardDeviation: Math.log(geoStandardDeviation) };
}

/** Deterministic expectation used by decision/optimization analysis. */
export function expectedDistributionValue(distribution: DistributionDefinition): number {
  switch (distribution.type) {
    case 'exponential':
    case 'normal': return distribution.mean;
    case 'triangular': return (distribution.minimum + distribution.likeliest + distribution.maximum) / 3;
    case 'uniform': return (distribution.minimum + distribution.maximum) / 2;
    case 'lognormal': return distribution.location + Math.exp(distribution.logMean + distribution.logStandardDeviation ** 2 / 2);
    case 'yes-no': return distribution.probability;
    case 'discrete-uniform': {
      const support = discreteUniformSupport(distribution);
      const values = Array.from({ length: support.count }, (_, index) => support.includesMaximum && index === support.count - 1 ? distribution.maximum : distribution.minimum + index * distribution.step);
      return values.reduce((sum, value) => sum + value, 0) / values.length;
    }
    case 'beta': return distribution.minimum + (distribution.maximum - distribution.minimum) * distribution.alpha / (distribution.alpha + distribution.beta);
    case 'weibull': return distribution.location + distribution.scale * Math.exp(logGamma(1 + 1 / distribution.shape));
    case 'gamma': return distribution.location + distribution.scale * distribution.shape;
    case 'beta-pert': {
      const { minimum, maximum, alpha } = pertAsBeta(distribution);
      return minimum + (maximum - minimum) * (alpha / 6);
    }
    case 'geometric': return 1 / distribution.probability;
    case 'hypergeometric': return distribution.trials * distribution.successes / distribution.population;
    case 'pareto':
      if (distribution.shape <= 1) throw new Error('形状不大于 1 的帕累托分布没有有限期望值，不能用于按期望值计算的分析。');
      return distribution.location * (distribution.shape / (distribution.shape - 1));
    case 'maximum-extreme': return distribution.likeliest + EULER_GAMMA * distribution.scale;
    case 'minimum-extreme': return distribution.likeliest - EULER_GAMMA * distribution.scale;
    case 'logistic': return distribution.mean;
    case 'student-t':
      if (distribution.degreesOfFreedom === 1) throw new Error('自由度为 1 的学生 t 分布没有期望值，不能用于按期望值计算的分析。');
      return distribution.midpoint;
    case 'negative-binomial': return distribution.shape / distribution.probability;
    case 'binomial': return distribution.trials * distribution.probability;
    case 'poisson': return distribution.lambda;
    case 'piecewise-uniform-mixture': {
      const totalWeight = distribution.components.reduce((sum, component) => sum + component.weight, 0);
      return distribution.components.reduce((sum, component) => sum + component.weight * (component.minimum + component.maximum) / 2, 0) / totalWeight;
    }
  }
}

function logGamma(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return Number.NaN;
  if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const coefficients = [0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
  const shifted = value - 1;
  let sum = coefficients[0]!;
  for (let index = 1; index < coefficients.length; index += 1) sum += coefficients[index]! / (shifted + index);
  const scale = shifted + 7.5;
  return LOG_SQRT_TWO_PI + (shifted + 0.5) * Math.log(scale) - scale + Math.log(sum);
}

export function discreteUniformSupport(distribution: Extract<DistributionDefinition, { type: 'discrete-uniform' }>) {
  const width = distribution.maximum - distribution.minimum;
  const ratio = width / distribution.step;
  const nearestInteger = Math.round(ratio);
  const tolerance = 8 * Number.EPSILON * Math.max(1, Math.abs(ratio));
  const includesMaximum = Math.abs(ratio - nearestInteger) <= tolerance;
  const stepCount = includesMaximum ? nearestInteger : Math.floor(ratio);
  return { width, count: stepCount + 1, includesMaximum };
}

export function validateDistribution(distribution: DistributionDefinition): string[] {
  const errors: string[] = [];
  if (!distribution || !['normal', 'triangular', 'uniform', 'lognormal', 'yes-no', 'discrete-uniform', 'beta', 'weibull', 'exponential', 'poisson', 'binomial', 'logistic', 'student-t', 'geometric', 'hypergeometric', 'pareto', 'maximum-extreme', 'minimum-extreme', 'negative-binomial', 'gamma', 'beta-pert', 'piecewise-uniform-mixture'].includes(distribution.type)) return ['不支持的概率分布类型。'];
  if (distribution.type === 'exponential' && !(Number.isFinite(distribution.mean) && distribution.mean > 0)) errors.push('指数分布均值必须是大于 0 的有限数值。');
  if (distribution.type === 'normal') {
    if (!Number.isFinite(distribution.mean)) errors.push('正态分布的均值必须是有限数值。');
    if (!(Number.isFinite(distribution.standardDeviation) && distribution.standardDeviation > 0)) {
      errors.push('正态分布的标准差必须大于 0。');
    }
  }
  if (distribution.type === 'triangular'
    && !(Number.isFinite(distribution.minimum)
      && Number.isFinite(distribution.likeliest)
      && Number.isFinite(distribution.maximum)
      && Number.isFinite(distribution.maximum - distribution.minimum)
      && distribution.minimum <= distribution.likeliest
      && distribution.likeliest <= distribution.maximum
      && distribution.minimum < distribution.maximum)) {
    errors.push('三角分布必须满足最小值 ≤ 最可能值 ≤ 最大值，且区间不能为零。');
  }
  if (distribution.type === 'uniform'
    && !(Number.isFinite(distribution.minimum)
      && Number.isFinite(distribution.maximum)
      && Number.isFinite(distribution.maximum - distribution.minimum)
      && distribution.minimum < distribution.maximum)) {
    errors.push('均匀分布的最小值必须小于最大值。');
  }
  if (distribution.type === 'lognormal') {
    if (!(Number.isFinite(distribution.location) && Number.isFinite(distribution.logMean))) {
      errors.push('对数正态分布的位置和对数均值必须是有限数值。');
    }
    if (!(Number.isFinite(distribution.logStandardDeviation) && distribution.logStandardDeviation > 0)) {
      errors.push('对数正态分布的对数标准差必须大于 0。');
    }
  }
  if (distribution.type === 'yes-no'
    && !(Number.isFinite(distribution.probability) && distribution.probability >= 0 && distribution.probability <= 1)) {
    errors.push('是-否分布的概率必须介于 0 与 1。');
  }
  if (distribution.type === 'discrete-uniform') {
    const support = discreteUniformSupport(distribution);
    if (!(Number.isFinite(distribution.minimum)
      && Number.isFinite(distribution.maximum)
      && Number.isFinite(distribution.step)
      && Number.isFinite(support.width)
      && distribution.minimum <= distribution.maximum
      && distribution.step > 0
      && Number.isSafeInteger(support.count)
      && support.count >= 1
      && support.count <= MAX_DISCRETE_UNIFORM_SUPPORT)) {
      errors.push('离散均匀分布需要有效的上下界和大于 0 的步长。');
    }
  }
  if (distribution.type === 'beta') {
    if (!(Number.isFinite(distribution.minimum)
      && Number.isFinite(distribution.maximum)
      && Number.isFinite(distribution.maximum - distribution.minimum)
      && distribution.minimum < distribution.maximum)) {
      errors.push('贝塔分布的最小值必须小于最大值，且两者必须是有限数值。');
    }
    if (!(Number.isFinite(distribution.alpha) && Number.isFinite(distribution.beta) && distribution.alpha > 0 && distribution.beta > 0)) {
      errors.push('贝塔分布的形状参数 alpha 和 beta 必须是大于 0 的有限数值。');
    }
  }
  if (distribution.type === 'weibull'
    && !(Number.isFinite(distribution.location)
      && Number.isFinite(distribution.scale)
      && Number.isFinite(distribution.shape)
      && distribution.scale > 0
      && distribution.shape > 0)) {
    errors.push('威布尔分布的位置参数必须是有限数值，尺度和形状必须是大于 0 的有限数值。');
  }
  if (distribution.type === 'gamma') {
    if (!Number.isFinite(distribution.location)) errors.push('Gamma 位置必须为有限数值。');
    if (!(Number.isFinite(distribution.scale) && distribution.scale > 0)) errors.push('Gamma 尺度必须大于 0 且有限。');
    if (!validGammaShape(distribution.shape)) errors.push('Gamma 形状必须大于 0.05 且小于 1000000。');
    if (!errors.length && !Number.isFinite(expectedDistributionValue(distribution))) errors.push('Gamma 均值超出数值范围。');
  }
  if (distribution.type === 'beta-pert') {
    const { minimum, likeliest, maximum } = distribution;
    if (![minimum, likeliest, maximum, maximum - minimum].every(Number.isFinite)
      || !(minimum < maximum && minimum <= likeliest && likeliest <= maximum)) {
      errors.push('BetaPERT 要求最小值小于最大值、区间宽度有限，最可能值在区间内。');
    }
  }
  if (distribution.type === 'geometric' && !validNegativeBinomial(distribution.probability, 1)) {
    errors.push('几何分布成功概率须为 0.000001 至 1。');
  }
  if (distribution.type === 'hypergeometric' && !validHypergeometric(distribution.successes, distribution.trials, distribution.population)) {
    errors.push('超几何分布要求总体数量为 2 至 99999 的整数，抽取次数为小于总体数量的正整数，成功个数为 0 至总体数量的整数。');
  }
  if (distribution.type === 'pareto') {
    if (!Number.isFinite(distribution.location) || distribution.location <= 0) errors.push('帕累托分布下界必须为正有限数。');
    if (!validGammaShape(distribution.shape)) errors.push('帕累托分布形状须大于 0.05 且小于 1000000。');
    if (!errors.length && distribution.shape > 1 && !Number.isFinite(expectedDistributionValue(distribution))) errors.push('帕累托均值超出数值范围。');
  }
  if (distribution.type === 'maximum-extreme' || distribution.type === 'minimum-extreme') {
    if (!Number.isFinite(distribution.likeliest) || !Number.isFinite(distribution.scale) || distribution.scale <= 0
      || !Number.isFinite(expectedDistributionValue(distribution))) errors.push('极值分布要求最可能值和均值有限，尺度为正有限数。');
  }
  if (distribution.type === 'logistic' || distribution.type === 'student-t') {
    if (!Number.isFinite(distribution.scale) || distribution.scale <= 0) errors.push('尺度必须大于 0 且有限。');
    if (distribution.type === 'logistic' && !Number.isFinite(distribution.mean)) errors.push('逻辑斯蒂分布均值必须为有限数值。');
    if (distribution.type === 'student-t') {
      const df = distribution.degreesOfFreedom;
      if (!Number.isFinite(distribution.midpoint)) errors.push('学生 t 分布中点必须为有限数值。');
      if (!Number.isInteger(df) || df < 1 || df > 30) errors.push('学生 t 分布自由度必须为 1 至 30 的整数。');
    }
  }
  if (distribution.type === 'negative-binomial' && !validNegativeBinomial(distribution.probability, distribution.shape)) {
    errors.push('负二项分布要求成功概率为 0.000001 至 1，目标成功次数为 1 至 999999 的整数。');
  }
  if (distribution.type === 'binomial') {
    if (!validBinomialTrials(distribution.trials)) errors.push('二项分布的试验次数必须为 1 至 100000 的整数。');
    if (!Number.isFinite(distribution.probability) || distribution.probability < 0 || distribution.probability > 1) {
      errors.push('二项分布的成功概率必须是 0 至 1 的有限数值。');
    }
  }
  if (distribution.type === 'poisson'
    && !(Number.isFinite(distribution.lambda) && distribution.lambda >= 0 && distribution.lambda <= MAX_POISSON_LAMBDA)) {
    errors.push('泊松分布的 lambda 必须是介于 0 与 1000000000000 的有限数值。');
  }
  if (distribution.type === 'piecewise-uniform-mixture') {
    if (!Array.isArray(distribution.components)
      || distribution.components.length < 1
      || distribution.components.length > MAX_PIECEWISE_UNIFORM_COMPONENTS) {
      errors.push(`分段均匀混合分布的组件数量必须介于 1 与 ${MAX_PIECEWISE_UNIFORM_COMPONENTS} 之间。`);
    } else {
      let totalWeight = 0;
      distribution.components.forEach((component, index) => {
        if (!(Number.isFinite(component.minimum) && Number.isFinite(component.maximum))) {
          errors.push(`分段均匀混合分布第 ${index + 1} 段的边界必须是有限数值。`);
        } else if (!(component.minimum < component.maximum && Number.isFinite(component.maximum - component.minimum))) {
          errors.push(`分段均匀混合分布第 ${index + 1} 段的最小值必须小于最大值。`);
        }
        if (!(Number.isFinite(component.weight) && component.weight > 0)) {
          errors.push(`分段均匀混合分布第 ${index + 1} 段的权重必须是有限且大于 0。`);
        } else {
          totalWeight += component.weight;
        }
      });
      if (!(Number.isFinite(totalWeight) && totalWeight > 0)) errors.push('分段均匀混合分布的总权重必须是有限且大于 0。');
    }
  }
  if (distribution.truncation) {
    const { lower, upper } = distribution.truncation;
    if ((lower !== null && !Number.isFinite(lower)) || (upper !== null && !Number.isFinite(upper))) {
      errors.push('截断边界必须是有限数值或开放端点。');
    } else if (lower !== null && upper !== null && !(lower < upper)) {
      errors.push('截断分布的下界必须小于上界。');
    }
  }
  return errors;
}

/** Returns a copy without truncation bounds, used for base sampling/CDF mapping. */
export function withoutTruncation(distribution: DistributionDefinition): DistributionDefinition {
  if (!distribution.truncation) return distribution;
  return { ...distribution, truncation: undefined };
}

type PiecewiseUniformMixture = Extract<DistributionDefinition, { type: 'piecewise-uniform-mixture' }>;

function selectPiecewiseComponent(distribution: PiecewiseUniformMixture, probability: number) {
  let totalWeight = 0;
  for (const component of distribution.components) totalWeight += component.weight;
  const target = probability * totalWeight;
  let cumulativeWeight = 0;
  for (const component of distribution.components) {
    const nextCumulativeWeight = cumulativeWeight + component.weight;
    if (target <= nextCumulativeWeight) {
      const localProbability = component.weight === 0 ? 0 : (target - cumulativeWeight) / component.weight;
      return { component, localProbability: Math.max(0, Math.min(1, localProbability)) };
    }
    cumulativeWeight = nextCumulativeWeight;
  }
  const last = distribution.components[distribution.components.length - 1]!;
  return { component: last, localProbability: 1 };
}

function samplePiecewiseUniformMixture(distribution: PiecewiseUniformMixture, random: Pcg32): number {
  const selected = selectPiecewiseComponent(distribution, random.next());
  const { component, localProbability } = selected;
  return requireFiniteSample(component.minimum + localProbability * (component.maximum - component.minimum), '分段均匀混合分布');
}

function requireFiniteSample(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(label + '采样结果不是有限数值。');
  return value;
}

function standardNormal(random: Pcg32): number {
  const radius = Math.sqrt(-2 * Math.log(random.nextOpen()));
  return radius * Math.cos(2 * Math.PI * random.next());
}

function sampleGamma(shape: number, random: Pcg32): number {
  if (shape < 1) {
    return sampleGamma(shape + 1, random) * Math.exp(Math.log(random.nextOpen()) / shape);
  }

  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let attempt = 0; attempt < 100_000; attempt += 1) {
    const normal = standardNormal(random);
    const base = 1 + c * normal;
    if (base <= 0) continue;
    const transformed = base * base * base;
    const uniform = random.nextOpen();
    if (uniform < 1 - 0.0331 * normal ** 4
      || Math.log(uniform) < 0.5 * normal * normal + d * (1 - transformed + Math.log(transformed))) {
      return requireFiniteSample(d * transformed, 'Gamma');
    }
  }
  throw new Error('Gamma 采样未在数值稳定限制内收敛。');
}

function sampleBeta(distribution: Extract<DistributionDefinition, { type: 'beta' }>, random: Pcg32): number {
  const alphaGamma = sampleGamma(distribution.alpha, random);
  const betaGamma = sampleGamma(distribution.beta, random);
  let unitIntervalValue: number;
  if (alphaGamma === 0 && betaGamma === 0) {
    const largestShape = Math.max(distribution.alpha, distribution.beta);
    const upperProbability = (distribution.alpha / largestShape)
      / (distribution.alpha / largestShape + distribution.beta / largestShape);
    unitIntervalValue = random.next() < upperProbability ? 1 : 0;
  } else {
    const largestGamma = Math.max(alphaGamma, betaGamma);
    const normalizedAlpha = alphaGamma / largestGamma;
    const normalizedBeta = betaGamma / largestGamma;
    unitIntervalValue = normalizedAlpha / (normalizedAlpha + normalizedBeta);
  }
  return requireFiniteSample(
    distribution.minimum + unitIntervalValue * (distribution.maximum - distribution.minimum),
    '贝塔分布',
  );
}

function sampleWeibull(distribution: Extract<DistributionDefinition, { type: 'weibull' }>, random: Pcg32): number {
  const unitValue = -Math.log(random.nextOpen());
  return requireFiniteSample(
    distribution.location + distribution.scale * unitValue ** (1 / distribution.shape),
    '威布尔分布',
  );
}

function logFactorial(value: number): number {
  if (value < 256) {
    let result = 0;
    for (let index = 2; index <= value; index += 1) result += Math.log(index);
    return result;
  }
  const inverse = 1 / value;
  const correction = inverse / 12 - inverse ** 3 / 360 + inverse ** 5 / 1_260;
  return (value + 0.5) * Math.log(value) - value + LOG_SQRT_TWO_PI + correction;
}

function samplePoisson(distribution: Extract<DistributionDefinition, { type: 'poisson' }>, random: Pcg32): number {
  const { lambda } = distribution;
  if (lambda === 0) return 0;
  if (lambda < 30) {
    const threshold = Math.exp(-lambda);
    let product = 1;
    let count = 0;
    do {
      count += 1;
      product *= random.nextOpen();
    } while (product > threshold);
    return count - 1;
  }

  const squareRoot = Math.sqrt(lambda);
  const b = 0.931 + 2.53 * squareRoot;
  const a = -0.059 + 0.02483 * b;
  const inverseAlpha = 1.1239 + 1.1328 / (b - 3.4);
  const vr = 0.9277 - 3.6224 / (b - 2);
  const logLambda = Math.log(lambda);
  for (let attempt = 0; attempt < 100_000; attempt += 1) {
    const u = random.next() - 0.5;
    const v = random.nextOpen();
    const us = 0.5 - Math.abs(u);
    if (us === 0) continue;
    const candidate = Math.floor((2 * a / us + b) * u + lambda + 0.43);
    if (us >= 0.07 && v <= vr) return candidate;
    if (candidate < 0 || (us < 0.013 && v > us)) continue;
    const left = Math.log(v * inverseAlpha / (a / (us * us) + b));
    const right = -lambda + candidate * logLambda - logFactorial(candidate);
    if (left <= right) return candidate;
  }
  throw new Error('泊松分布采样未在数值稳定限制内收敛。');
}

function sampleUntruncatedDistribution(distribution: DistributionDefinition, random: Pcg32): number {
  switch (distribution.type) {
    case 'normal': {
      const radius = Math.sqrt(-2 * Math.log(random.nextOpen()));
      const standardNormal = radius * Math.cos(2 * Math.PI * random.next());
      return requireFiniteSample(distribution.mean + standardNormal * distribution.standardDeviation, '正态分布');
    }
    case 'triangular': {
      const u = random.next();
      const width = distribution.maximum - distribution.minimum;
      const split = (distribution.likeliest - distribution.minimum) / width;
      return requireFiniteSample(u <= split
        ? distribution.minimum + Math.sqrt(u * width * (distribution.likeliest - distribution.minimum))
        : distribution.maximum - Math.sqrt((1 - u) * width * (distribution.maximum - distribution.likeliest)), '三角分布');
    }
    case 'uniform':
      return requireFiniteSample(distribution.minimum + random.next() * (distribution.maximum - distribution.minimum), '均匀分布');
    case 'lognormal': {
      const radius = Math.sqrt(-2 * Math.log(random.nextOpen()));
      const standardNormal = radius * Math.cos(2 * Math.PI * random.next());
      return requireFiniteSample(
        distribution.location + Math.exp(distribution.logMean + standardNormal * distribution.logStandardDeviation),
        '对数正态分布',
      );
    }
    case 'yes-no':
      return random.next() < distribution.probability ? 1 : 0;
    case 'discrete-uniform': {
      const support = discreteUniformSupport(distribution);
      const index = Math.floor(random.next() * support.count);
      const value = support.includesMaximum && index === support.count - 1
        ? distribution.maximum
        : distribution.minimum + index * distribution.step;
      return requireFiniteSample(value, '离散均匀分布');
    }
    case 'beta':
      return sampleBeta(distribution, random);
    case 'weibull':
      return sampleWeibull(distribution, random);
    case 'exponential':
      return requireFiniteSample(-distribution.mean * Math.log1p(-random.nextOpen()), '指数分布');
    case 'gamma':
      return requireFiniteSample(distribution.location + distribution.scale * sampleGamma(distribution.shape, random), 'Gamma');
    case 'beta-pert':
      return sampleBeta(pertAsBeta(distribution), random);
    case 'geometric':
      return inverseNegativeBinomial(random.nextOpen(), distribution.probability, 1);
    case 'hypergeometric':
      return inverseHypergeometric(random.nextOpen(), distribution.successes, distribution.trials, distribution.population);
    case 'pareto':
      return requireFiniteSample(inversePareto(random.nextOpen(), distribution.location, distribution.shape), '帕累托');
    case 'maximum-extreme':
    case 'minimum-extreme':
      return requireFiniteSample(inverseExtreme(distribution.type, random.nextOpen(), distribution.likeliest, distribution.scale), '极值');
    case 'logistic':
      return requireFiniteSample(inverseLogistic(random.nextOpen(), distribution.mean, distribution.scale), '逻辑斯蒂');
    case 'student-t':
      return requireFiniteSample(inverseStudent(random.nextOpen(), distribution.midpoint, distribution.scale, distribution.degreesOfFreedom), '学生 t');
    case 'negative-binomial':
      return inverseNegativeBinomial(random.nextOpen(), distribution.probability, distribution.shape);
    case 'binomial':
      return inverseBinomial(random.nextOpen(), distribution.trials, distribution.probability);
    case 'poisson':
      return samplePoisson(distribution, random);
    case 'piecewise-uniform-mixture':
      return samplePiecewiseUniformMixture(distribution, random);
  }
}

export function sampleDistribution(distribution: DistributionDefinition, random: Pcg32): number {
  const errors = validateDistribution(distribution);
  if (errors.length) throw new Error(errors[0]);
  const truncation = distribution.truncation;
  if (!truncation) return sampleUntruncatedDistribution(distribution, random);
  const base = withoutTruncation(distribution);
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const value = sampleUntruncatedDistribution(base, random);
    if ((truncation.lower === null || value >= truncation.lower)
      && (truncation.upper === null || value <= truncation.upper)) return value;
  }
  throw new Error('截断分布拒绝采样未在限制内收敛。');
}
