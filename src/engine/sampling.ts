import { inverseExtreme, inversePareto } from './extremes';
import { inverseHypergeometric } from './hypergeometric';
import { inverseLogistic, inverseStudent } from './locationScale';
import { inverseNegativeBinomial } from './negativeBinomial';
import { inverseBinomial } from './binomial';
import { inverseRegularizedBeta, pertAsBeta, inverseGamma } from './continuous';
import { poissonCdf } from './gamma';
import { discreteUniformSupport, sampleDistribution, validateDistribution, withoutTruncation } from './distributions';
import { applyGaussianCopula } from './correlation';
import { prepareCorrelation } from './samplingPlan';
import type { RuntimeCorrelationDefinition } from './types';
import { standardNormalQuantile } from './normal';
import { Pcg32 } from './random';
import type { DistributionDefinition, RuntimeAssumption, SamplingMethod } from './types';

type InverseDistribution = DistributionDefinition;

function requireFiniteInverse(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(label + '逆采样结果不是有限数值。');
  return value;
}

function inversePoisson(probability: number, lambda: number): number {
  if (lambda === 0) return 0;
  const reached = (k: number) => {
    const tail = poissonCdf(k, lambda, probability > 0.5);
    if (!Number.isFinite(tail)) throw new Error('泊松分布累积分布函数未在数值稳定限制内收敛。');
    return probability > 0.5 ? tail <= 1 - probability : tail >= probability;
  };
  const standardDeviation = Math.sqrt(lambda);
  const center = lambda + standardDeviation * standardNormalQuantile(probability);
  let span = Math.max(16, 12 * standardDeviation + 32);
  let lower = Math.max(0, Math.floor(center - span));
  let upper = Math.ceil(center + span);

  for (let attempt = 0; attempt < 64 && lower > 0 && reached(lower - 1); attempt += 1) {
    upper = lower;
    span *= 2;
    lower = Math.max(0, Math.floor(lower - span));
  }
  for (let attempt = 0; attempt < 64 && !reached(upper); attempt += 1) {
    lower = upper + 1;
    span *= 2;
    upper = Math.ceil(upper + span);
  }
  if (!reached(upper)) {
    throw new Error('泊松分布逆累积分布函数未在数值稳定限制内收敛。');
  }

  while (lower < upper) {
    const midpoint = lower + Math.floor((upper - lower) / 2);
    if (reached(midpoint)) upper = midpoint;
    else lower = midpoint + 1;
  }
  return requireFiniteInverse(lower, '泊松分布');
}

function baseCumulativeProbability(distribution: DistributionDefinition, value: number) {
  let low = 0;
  let high = 1;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const middle = (low + high) / 2;
    if (inverseDistribution(distribution, middle) <= value) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function inverseDistribution(distribution: InverseDistribution, probability: number): number {
  const errors = validateDistribution(distribution);
  if (errors.length) throw new Error(errors[0]);
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new Error('抽样概率必须是介于 0 与 1 的有限数值。');
  }
  if (distribution.truncation) {
    const base = withoutTruncation(distribution);
    const { lower, upper } = distribution.truncation;
    const low = lower === null ? 0 : baseCumulativeProbability(base, lower);
    const high = upper === null ? 1 : baseCumulativeProbability(base, upper);
    if (!(high > low)) throw new Error('截断区间不包含概率质量。');
    const sample = inverseDistribution(base, low + probability * (high - low));
    return Math.min(upper ?? Number.POSITIVE_INFINITY, Math.max(lower ?? Number.NEGATIVE_INFINITY, sample));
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
      return requireFiniteInverse(distribution.probability === 1 || (distribution.probability > 0 && probability > 1 - distribution.probability) ? 1 : 0, '是-否分布');
    case 'discrete-uniform': {
      const support = discreteUniformSupport(distribution);
      const index = Math.min(support.count - 1, Math.floor(p * support.count));
      const value = support.includesMaximum && index === support.count - 1
        ? distribution.maximum
        : distribution.minimum + index * distribution.step;
      return requireFiniteInverse(value, '离散均匀分布');
    }
    case 'gamma':
      return requireFiniteInverse(inverseGamma(distribution, probability), 'Gamma');
    case 'beta-pert': {
      if (probability === 0) return distribution.minimum;
      if (probability === 1) return distribution.maximum;
      const { alpha, beta, minimum, maximum } = pertAsBeta(distribution);
      const width = maximum - minimum;
      return probability <= 0.5
        ? minimum + width * inverseRegularizedBeta(probability, alpha, beta)
        : maximum - width * inverseRegularizedBeta(1 - probability, beta, alpha);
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
    case 'exponential':
      return requireFiniteInverse(-distribution.mean * Math.log1p(-p), '指数分布');
    case 'geometric':
      return inverseNegativeBinomial(probability, distribution.probability, 1);
    case 'hypergeometric':
      return inverseHypergeometric(probability, distribution.successes, distribution.trials, distribution.population);
    case 'pareto':
      return requireFiniteInverse(inversePareto(probability === 1 ? p : probability, distribution.location, distribution.shape), '帕累托');
    case 'maximum-extreme':
    case 'minimum-extreme':
      return requireFiniteInverse(inverseExtreme(distribution.type, probability === 0 || probability === 1 ? p : probability,
        distribution.likeliest, distribution.scale), '极值');
    case 'logistic':
      return requireFiniteInverse(inverseLogistic(p, distribution.mean, distribution.scale), '逻辑斯蒂');
    case 'student-t':
      return requireFiniteInverse(inverseStudent(p, distribution.midpoint, distribution.scale, distribution.degreesOfFreedom), '学生 t');
    case 'negative-binomial':
      return inverseNegativeBinomial(probability, distribution.probability, distribution.shape);
    case 'binomial':
      return inverseBinomial(probability, distribution.trials, distribution.probability);
    case 'poisson':
      return inversePoisson(p, distribution.lambda);
    case 'piecewise-uniform-mixture': {
      // Integrate the density on disjoint intervals between all endpoints.
      const parts = [...distribution.components].sort((a,b) =>
        a.minimum - b.minimum || a.maximum - b.maximum || a.weight - b.weight);
      const edges = [...new Set(parts.flatMap(d => [d.minimum,d.maximum]))].sort((a,b) => a-b);
      const total = parts.reduce((s,d) => s+d.weight,0);
      const target = probability * total;
      let cumulative = 0;
      for (let i = 1; i < edges.length; i++) {
        const a = edges[i-1], b = edges[i];
        let mass = 0;
        for (const d of parts) {
          if (d.minimum <= a && d.maximum >= b) mass += d.weight * ((b-a)/(d.maximum-d.minimum));
        }
        if (mass > 0 && target <= cumulative+mass) {
          const t = Math.min(1, Math.max(0, (target-cumulative)/mass));
          return requireFiniteInverse(a + (b-a)*t, '分段均匀混合分布');
        }
        cumulative += mass;
      }
      return edges[edges.length-1];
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
  correlation: RuntimeCorrelationDefinition,
) {
  const trials = normalizeTrialCount(requestedTrials);
  assertSamplingAssumptions(assumptions);
  const factorization = prepareCorrelation(assumptions, correlation);
  if (!factorization) {
    if (method === 'latin-hypercube') return sampleLatinHypercube(assumptions, trials, seed);
    const independent = new Pcg32(seed);
    const values: Record<string, number[]> = Object.fromEntries(assumptions.map(a => [a.id,[]]));
    for (let i=0; i<trials; i++) for (const a of assumptions) values[a.id].push(sampleDistribution(a.distribution, independent));
    return values;
  }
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
