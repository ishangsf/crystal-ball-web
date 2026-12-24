import { expect, it } from 'vitest';
import reference from '../artifacts/phase2-standard-20261217/reference.json';
import { distributionDensityAt, fromDistributionDefinition, toDistributionDefinition } from '../src/App';
import { expectedDistributionValue, sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { hypergeometricCdf, hypergeometricPmf, estimateSuccesses } from '../src/engine/hypergeometric';
import { negativeBinomialCdf } from '../src/engine/negativeBinomial';
import { extremeCdf, paretoCdf } from '../src/engine/extremes';
import { Pcg32 } from '../src/engine/random';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';
import { prepareCorrelation } from '../src/engine/samplingPlan';
import { fitDistributions } from '../src/engine/fitting';

const geometric = { type: 'geometric' as const, probability: .25 };
const hyper = { type: 'hypergeometric' as const, successes: 30, trials: 20, population: 40 };
const design = { trials: 20, population: 40 };
const pareto = { type: 'pareto' as const, location: 10, shape: 3 };
const maximum = { type: 'maximum-extreme' as const, likeliest: 3, scale: 2 };
const minimum = { ...maximum, type: 'minimum-extreme' as const };

it('275 点验证参数顺序、分位、两尾与密度', () => {
  expect(reference.rows).toHaveLength(275);
  for (const { kind, params, u, x, density, cdf, upper } of reference.rows) {
    const d = toDistributionDefinition(kind, params.map(String))!;
    expect(fromDistributionDefinition(d)).toEqual(params.map(String));
    const [a, b, c] = params;
    const actual = inverseSample(d, u);
    if (kind === 'geometric' || kind === 'hypergeometric') expect(actual).toBe(x);
    else expect(Math.abs(actual - x) / (kind === 'pareto' ? x : Math.max(b, Math.abs(x - a)))).toBeLessThan(1e-12);
    const cumulative = (tail: boolean) => kind === 'geometric' ? negativeBinomialCdf(x, a, 1, tail)
      : kind === 'hypergeometric' ? hypergeometricCdf(x, a, b, c, tail)
      : kind === 'pareto' ? paretoCdf(x, a, b, tail)
      : extremeCdf(kind === 'maximum-extreme' ? kind : 'minimum-extreme', x, a, b, tail);
    expect(Math.abs(cumulative(false) - cdf)).toBeLessThan(1e-12);
    expect(Math.abs(cumulative(true) - upper)).toBeLessThan(1e-12);
    expect(Math.abs(distributionDensityAt(d, x)! / density - 1)).toBeLessThan(1e-12);
  }
});

it('几何从 1 起算，离散跳点与两侧浮点值明确区分', () => {
  expect([0, .25, .25 + Number.EPSILON, .4375, .4375 + Number.EPSILON].map(u => inverseSample(geometric, u))).toEqual([1, 1, 2, 2, 3]);
  expect(inverseSample({ ...geometric, probability: 1 }, 1)).toBe(1);
  expect(fitDistributions([0, 1, 2], ['geometric'])).toEqual([]);
});

it('超几何按总体不放回抽取，支持退化和非零下界', () => {
  expect(expectedDistributionValue(hyper)).toBe(15);
  expect(inverseSample(hyper, 0)).toBe(10);
  expect(inverseSample(hyper, 1)).toBe(20);
  expect(hypergeometricPmf(9, 30, 20, 40)).toBe(0);
  expect(inverseSample({ ...hyper, successes: 0 }, 1)).toBe(0);
  expect(inverseSample({ ...hyper, successes: 40 }, 0)).toBe(20);
  expect(() => prepareCorrelation([{ id: 'a', distribution: hyper }, { id: 'b', distribution: maximum }],
    { ids: ['a', 'b'], matrix: [[1, .3], [.3, 1]], metric: 'spearman' })).toThrow('非零秩相关');
});

it('超几何固定设计，整数似然结果与枚举一致，不可行输入不给出假参数', () => {
  expect(() => fitDistributions([1, 2, 3], ['hypergeometric'])).toThrow('总体数量');
  expect(() => fitDistributions([1, 2, 3], ['geometric'], false, .95, undefined, design)).toThrow('总体数量');
  expect(fitDistributions([0, 2, 4], ['hypergeometric'], false, .95, undefined, { trials: 4, population: 5 })).toEqual([]);
  expect(fitDistributions([1, 2, 3, 4, 21], ['hypergeometric'], true, .95, undefined, design)).toEqual([]);
  for (const xs of [[1, 2, 3, 4], [0, 1, 1, 2], [3, 3, 3, 3], [0, 0, 0], [5, 5, 5]]) {
    const likelihoods = Array.from({ length: 21 }, (_, s) => xs.reduce((prob, x) => prob * hypergeometricPmf(x, s, 5, 20), 1));
    const result = estimateSuccesses(xs, { trials: 5, population: 20 })!;
    expect(likelihoods[result]).toBeCloseTo(Math.max(...likelihoods), 14);
  }
});

it('帕累托无有限均值时仍可抽样，极值分布互为镜像，参数越界会被拒绝', () => {
  const heavy = { ...pareto, shape: 1 };
  expect(() => expectedDistributionValue(heavy)).toThrow('没有有限期望值');
  expect(inverseSample(heavy, .5)).toBeCloseTo(20);
  for (const p of [.01, .25, .5, .75, .99]) {
    expect(inverseSample(minimum, p) + inverseSample(maximum, 1 - p)).toBeCloseTo(6, 12);
  }
  for (const d of [{ ...geometric, probability: 0 }, { ...hyper, population: 100000 }, { ...hyper, successes: 41 },
    { ...hyper, trials: 0 }, { ...hyper, trials: 40 }, { ...pareto, shape: .05 }, { ...pareto, location: 0 },
    { ...maximum, scale: 0 }, { ...minimum, likeliest: Infinity }]) {
    expect(validateDistribution(d).length).toBeGreaterThan(0);
    expect(() => inverseSample(d, .5)).toThrow();
  }
});

it.each([geometric, hyper, pareto, maximum, minimum])('$type 固定种子抽样、分层拟合与参数回填', distribution => {
  const rng = new Pcg32(713);
  const values = Array.from({ length: 50000 }, () => sampleDistribution(distribution, rng));
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  expect(Math.abs(mean - expectedDistributionValue(distribution))).toBeLessThan(.15);
  const { x } = sampleLatinHypercube([{ id: 'x', name: '样本', address: 'A1', distribution }], 5000, 111);
  const [fit] = fitDistributions(x, [distribution.type], false, .95, undefined, distribution.type === 'hypergeometric' ? design : undefined);
  expect(fit.statistic).toBeLessThan(.005);
  const target = fromDistributionDefinition(distribution).map(Number);
  fit.parameters.forEach((value, index) => expect(Math.abs(value - target[index])).toBeLessThan(.01));
  expect(toDistributionDefinition(fit.id, fit.parameters.map(String))).toBeDefined();
});
