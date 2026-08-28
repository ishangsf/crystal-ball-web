import { Pcg32 } from './random';
import type { DistributionDefinition } from './types';

const MAX_POISSON_LAMBDA = 1e12;
const MAX_DISCRETE_UNIFORM_SUPPORT = 0x1_0000_0000;
const MAX_PIECEWISE_UNIFORM_COMPONENTS = 64;
const LOG_SQRT_TWO_PI = 0.9189385332046727;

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
  return errors;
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

export function sampleDistribution(distribution: DistributionDefinition, random: Pcg32): number {
  const errors = validateDistribution(distribution);
  if (errors.length) throw new Error(errors[0]);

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
    case 'poisson':
      return samplePoisson(distribution, random);
    case 'piecewise-uniform-mixture':
      return samplePiecewiseUniformMixture(distribution, random);
  }
}
