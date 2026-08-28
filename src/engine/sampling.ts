import { discreteUniformSupport, validateDistribution } from './distributions';
import { applyGaussianCopula, factorCorrelationMatrix, validateCorrelationMatrix, type CorrelationDefinition } from './correlation';
import { standardNormalQuantile } from './normal';
import { Pcg32 } from './random';
import type { DistributionDefinition, RuntimeAssumption, SamplingMethod } from './types';

type InverseDistribution = DistributionDefinition;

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

function requireFiniteInverse(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(label + '逆采样结果不是有限数值。');
  return value;
}

function logGamma(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) throw new Error('Gamma 函数参数必须是大于 0 的有限数值。');
  if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const shifted = value - 1;
  let sum = LANCZOS_COEFFICIENTS[0];
  for (let index = 1; index < LANCZOS_COEFFICIENTS.length; index += 1) {
    sum += LANCZOS_COEFFICIENTS[index] / (shifted + index);
  }
  const scale = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(scale) - scale + Math.log(sum);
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
  throw new Error('贝塔分布累积分布函数未在数值稳定限制内收敛。');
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
  if (!Number.isFinite(result)) throw new Error('贝塔分布累积分布函数未返回有限数值。');
  return Math.max(0, Math.min(1, result));
}

function inverseRegularizedBeta(probability: number, alpha: number, beta: number): number {
  let lower = 0;
  let upper = 1;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const midpoint = (lower + upper) / 2;
    if (regularizedBeta(midpoint, alpha, beta) < probability) lower = midpoint;
    else upper = midpoint;
  }
  return (lower + upper) / 2;
}

function regularizedGammaQ(shape: number, value: number): number {
  if (value <= 0) return 1;
  const logarithmicFront = -value + shape * Math.log(value) - logGamma(shape);
  if (value < shape + 1) {
    let term = 1 / shape;
    let sum = term;
    for (let iteration = 1; iteration <= 200; iteration += 1) {
      term *= value / (shape + iteration);
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * NUMERICAL_EPSILON) {
        const result = 1 - sum * Math.exp(logarithmicFront);
        return Math.max(0, Math.min(1, result));
      }
    }
    throw new Error('泊松分布累积分布函数未在数值稳定限制内收敛。');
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
      const result = Math.exp(logarithmicFront) * fraction;
      if (!Number.isFinite(result)) throw new Error('泊松分布累积分布函数未返回有限数值。');
      return Math.max(0, Math.min(1, result));
    }
  }
  throw new Error('泊松分布累积分布函数未在数值稳定限制内收敛。');
}

function poissonCdf(value: number, lambda: number): number {
  return value < 0 ? 0 : regularizedGammaQ(value + 1, lambda);
}

function inversePoisson(probability: number, lambda: number): number {
  if (lambda === 0) return 0;
  const standardDeviation = Math.sqrt(lambda);
  const center = lambda + standardDeviation * standardNormalQuantile(probability);
  let span = Math.max(16, 12 * standardDeviation + 32);
  let lower = Math.max(0, Math.floor(center - span));
  let upper = Math.ceil(center + span);

  for (let attempt = 0; attempt < 64 && lower > 0 && poissonCdf(lower - 1, lambda) >= probability; attempt += 1) {
    upper = lower;
    span *= 2;
    lower = Math.max(0, Math.floor(lower - span));
  }
  for (let attempt = 0; attempt < 64 && poissonCdf(upper, lambda) < probability; attempt += 1) {
    lower = upper + 1;
    span *= 2;
    upper = Math.ceil(upper + span);
  }
  if (poissonCdf(upper, lambda) < probability) {
    throw new Error('泊松分布逆累积分布函数未在数值稳定限制内收敛。');
  }

  while (lower < upper) {
    const midpoint = lower + Math.floor((upper - lower) / 2);
    if (poissonCdf(midpoint, lambda) >= probability) upper = midpoint;
    else lower = midpoint + 1;
  }
  return requireFiniteInverse(lower, '泊松分布');
}

function inverseDistribution(distribution: InverseDistribution, probability: number): number {
  const errors = validateDistribution(distribution);
  if (errors.length) throw new Error(errors[0]);
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new Error('抽样概率必须是介于 0 与 1 的有限数值。');
  }
  const p = Math.max(Number.EPSILON, Math.min(1 - Number.EPSILON, probability));
  switch (distribution.type) {
    case 'normal':
      return requireFiniteInverse(
        distribution.mean + standardNormalQuantile(p) * distribution.standardDeviation,
        '正态分布',
      );
    case 'triangular': {
      const width = distribution.maximum - distribution.minimum;
      const split = (distribution.likeliest - distribution.minimum) / width;
      return requireFiniteInverse(
        p <= split
          ? distribution.minimum + Math.sqrt(p * width * (distribution.likeliest - distribution.minimum))
          : distribution.maximum - Math.sqrt((1 - p) * width * (distribution.maximum - distribution.likeliest)),
        '三角分布',
      );
    }
    case 'uniform':
      return requireFiniteInverse(
        distribution.minimum + p * (distribution.maximum - distribution.minimum),
        '均匀分布',
      );
    case 'lognormal':
      return requireFiniteInverse(
        distribution.location + Math.exp(distribution.logMean + standardNormalQuantile(p) * distribution.logStandardDeviation),
        '对数正态分布',
      );
    case 'yes-no':
      return requireFiniteInverse(p <= distribution.probability ? 1 : 0, '是-否分布');
    case 'discrete-uniform': {
      const support = discreteUniformSupport(distribution);
      const index = Math.min(support.count - 1, Math.floor(p * support.count));
      const value = support.includesMaximum && index === support.count - 1
        ? distribution.maximum
        : distribution.minimum + index * distribution.step;
      return requireFiniteInverse(value, '离散均匀分布');
    }
    case 'beta':
      return requireFiniteInverse(
        distribution.minimum + inverseRegularizedBeta(p, distribution.alpha, distribution.beta)
          * (distribution.maximum - distribution.minimum),
        '贝塔分布',
      );
    case 'weibull':
      return requireFiniteInverse(
        distribution.location + distribution.scale * (-Math.log1p(-p)) ** (1 / distribution.shape),
        '威布尔分布',
      );
    case 'poisson':
      return inversePoisson(p, distribution.lambda);
    case 'piecewise-uniform-mixture': {
      // Preserve the exact public endpoints; clamping these to EPSILON would
      // otherwise lose the first/last component boundaries.
      if (probability === 0) return requireFiniteInverse(distribution.components[0]!.minimum, '分段均匀混合分布');
      if (probability === 1) return requireFiniteInverse(distribution.components[distribution.components.length - 1]!.maximum, '分段均匀混合分布');
      const selected = (() => {
        let totalWeight = 0;
        for (const component of distribution.components) totalWeight += component.weight;
        const target = p * totalWeight;
        let cumulativeWeight = 0;
        for (const component of distribution.components) {
          const nextCumulativeWeight = cumulativeWeight + component.weight;
          if (target <= nextCumulativeWeight) {
            const localProbability = Math.max(0, Math.min(1, (target - cumulativeWeight) / component.weight));
            return { component, localProbability };
          }
          cumulativeWeight = nextCumulativeWeight;
        }
        return { component: distribution.components[distribution.components.length - 1]!, localProbability: 1 };
      })();
      return requireFiniteInverse(
        selected.component.minimum + selected.localProbability * (selected.component.maximum - selected.component.minimum),
        '分段均匀混合分布',
      );
    }
  }
}

function shuffle<T>(values: T[], random: Pcg32) {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random.next() * (index + 1));
    [values[index], values[swapIndex]] = [values[swapIndex], values[index]];
  }
  return values;
}

function normalizeTrialCount(requestedTrials: number): number {
  if (!Number.isFinite(requestedTrials)) throw new Error('试验次数必须是有限数值。');
  const trials = Math.max(1, Math.floor(requestedTrials));
  if (!Number.isSafeInteger(trials)) throw new Error('试验次数必须能归一为安全整数。');
  return trials;
}

function assertSamplingAssumptions(assumptions: readonly RuntimeAssumption[]): void {
  const ids = new Set<string>();
  for (let index = 0; index < assumptions.length; index += 1) {
    const assumption = assumptions[index];
    if (typeof assumption.id !== 'string' || !assumption.id.trim()) {
      throw new Error(`第 ${index + 1} 个假设标识不能为空。`);
    }
    if (ids.has(assumption.id)) throw new Error(`假设标识“${assumption.id}”不能重复。`);
    ids.add(assumption.id);
    const errors = validateDistribution(assumption.distribution);
    if (errors.length) throw new Error(errors[0]);
  }
}

/**
 * 为每个假设生成独立随机排列的分层概率序列，再通过分布分位函数映射到实际值。
 * 结果按试验序号排列，可安全用于暂停、继续和重试，不依赖外部统计服务。
 */
export function sampleLatinHypercube(
  assumptions: readonly RuntimeAssumption[],
  requestedTrials: number,
  seed: number,
) {
  const trials = normalizeTrialCount(requestedTrials);
  assertSamplingAssumptions(assumptions);
  const random = new Pcg32(seed);
  const samples: Record<string, number[]> = Object.fromEntries(assumptions.map((item) => [item.id, []]));
  for (const assumption of assumptions) {
    const strata = Array.from({ length: trials }, (_, index) => (index + random.next()) / trials);
    shuffle(strata, random);
    samples[assumption.id] = strata.map((probability) => inverseDistribution(assumption.distribution, probability));
  }
  return samples;
}

export function inverseSample(distribution: DistributionDefinition, probability: number) {
  return inverseDistribution(distribution, probability);
}

function probabilityPlan(dimensions: number, trials: number, random: Pcg32, method: SamplingMethod) {
  const columns = Array.from({ length: dimensions }, () => method === 'latin-hypercube'
    ? shuffle(Array.from({ length: trials }, (_, index) => (index + random.nextOpen()) / trials), random)
    : Array.from({ length: trials }, () => random.nextOpen()));
  return Array.from({ length: trials }, (_, trial) => columns.map((column) => column[trial]));
}

function preserveLatinHypercubeRanks(
  original: readonly (readonly number[])[],
  correlated: readonly (readonly number[])[],
) {
  if (!original.length) return [];
  const dimensions = original[0].length;
  const result = original.map((row) => [...row]);
  for (let dimension = 0; dimension < dimensions; dimension += 1) {
    const values = original.map((row) => row[dimension]).sort((left, right) => left - right);
    const rankOrder = correlated
      .map((row, trial) => ({ trial, value: row[dimension] }))
      .sort((left, right) => left.value - right.value || left.trial - right.trial);
    rankOrder.forEach((item, rank) => { result[item.trial][dimension] = values[rank]; });
  }
  return result;
}

/** Generates autonomous Gaussian-copula samples while retaining LHS marginals. */
export function sampleCorrelatedAssumptions(
  assumptions: readonly RuntimeAssumption[],
  requestedTrials: number,
  seed: number,
  method: SamplingMethod,
  correlation: CorrelationDefinition,
) {
  const trials = normalizeTrialCount(requestedTrials);
  assertSamplingAssumptions(assumptions);
  const errors = validateCorrelationMatrix(correlation.ids, correlation.matrix).filter((error) => (
    correlation.repair ? !error.includes('不是正定矩阵') : true
  ));
  if (errors.length) throw new Error(errors[0]);
  const assumptionById = new Map(assumptions.map((item) => [item.id, item]));
  for (const id of correlation.ids) {
    if (!assumptionById.has(id)) throw new Error(`相关矩阵引用了不存在的假设“${id}”。`);
  }
  const factorization = factorCorrelationMatrix(correlation.matrix, { repair: correlation.repair });
  const random = new Pcg32(seed);
  const allProbabilities = probabilityPlan(assumptions.length, trials, random, method);
  const indexById = new Map(assumptions.map((item, index) => [item.id, index]));
  const correlatedIndexes = correlation.ids.map((id) => indexById.get(id) as number);
  const independentSubset = allProbabilities.map((row) => correlatedIndexes.map((index) => row[index]));
  const copulaSubset = applyGaussianCopula(independentSubset, factorization.factor);
  const finalSubset = method === 'latin-hypercube'
    ? preserveLatinHypercubeRanks(independentSubset, copulaSubset)
    : copulaSubset;
  const finalProbabilities = allProbabilities.map((row) => [...row]);
  for (let trial = 0; trial < trials; trial += 1) {
    correlatedIndexes.forEach((assumptionIndex, dimension) => {
      finalProbabilities[trial][assumptionIndex] = finalSubset[trial][dimension];
    });
  }
  return Object.fromEntries(assumptions.map((assumption, assumptionIndex) => [
    assumption.id,
    finalProbabilities.map((row) => inverseDistribution(assumption.distribution, row[assumptionIndex])),
  ]));
}
