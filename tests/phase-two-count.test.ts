import { expect, it } from 'vitest';
import reference from '../artifacts/phase2-count-20261217/reference.json';
import { distributionDensityAt, fromDistributionDefinition, toDistributionDefinition } from '../src/App';
import { expectedDistributionValue, sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { logisticCdf, studentCdf } from '../src/engine/locationScale';
import { negativeBinomialCdf, negativeBinomialPmf } from '../src/engine/negativeBinomial';
import { Pcg32 } from '../src/engine/random';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';
import { prepareCorrelation } from '../src/engine/samplingPlan';
import { fitDistributions } from '../src/engine/fitting';

const count = { type: 'negative-binomial' as const, probability: .25, shape: 5 };
const student = { type: 'student-t' as const, midpoint: 3, scale: 1.5, degreesOfFreedom: 5 };
const logistic = { type: 'logistic' as const, mean: 2, scale: 1.5 };

it('198 个独立参照点验证桌面参数、分位、双尾概率及密度或质量', () => {
  expect(reference.rows).toHaveLength(198);
  for (const { kind, params, u, x, density, cdf, upper } of reference.rows) {
    const d = toDistributionDefinition(kind, params.map(String))!;
    expect(fromDistributionDefinition(d)).toEqual(params.map(String));
    const [a, b, c] = params;
    const discrete = kind === 'negative-binomial';
    const tolerance = discrete ? 1e-9 : 1e-12;
    const quantile = inverseSample(d, u);
    if (discrete) expect(quantile).toBe(x);
    else expect(Math.abs(quantile - x) / Math.max(b, Math.abs(x - a))).toBeLessThan(tolerance);
    const cumulative = (tail: boolean) => discrete ? negativeBinomialCdf(x, a, b, tail)
      : kind === 'student-t' ? studentCdf(x, a, b, c, tail) : logisticCdf(x, a, b, tail);
    expect(Math.abs(cumulative(false) - cdf)).toBeLessThan(tolerance);
    expect(Math.abs(cumulative(true) - upper)).toBeLessThan(tolerance);
    expect(Math.abs(distributionDensityAt(d, x)! / density - 1)).toBeLessThan(tolerance);
  }
});

it('负二项计入全部成功次数，几何特例和对称跳点均取最小满足整数', () => {
  expect(negativeBinomialPmf(4, .25, 5)).toBe(0);
  expect(negativeBinomialPmf(5, .25, 5)).toBe(.25 ** 5);
  expect(negativeBinomialPmf(6, .25, 5)).toBeCloseTo(5 * .25 ** 5 * .75, 14);
  for (const u of [0, .5, 1]) expect(inverseSample({ ...count, probability: 1 }, u)).toBe(5);
  for (const k of [1, 3, 12, 17, 45]) {
    const d = { ...count, probability: .5, shape: 1 };
    expect(inverseSample(d, 1 - 2 ** -k)).toBe(k);
    expect(inverseSample(d, 1 - 2 ** -k + Number.EPSILON)).toBe(k + 1);
  }
  expect(inverseSample({ ...count, probability: .5, shape: 999999 }, .5)).toBe(1999997);
  expect(inverseSample({ ...count, probability: 1e-6, shape: 4 }, 1 - 1e-12)).toBe(36733017);
  expect(fitDistributions([1, 1, 1, 2, 2.5], ['negative-binomial'], true)).toEqual([]);
  expect(fitDistributions([0, 1, 2], ['negative-binomial'])).toEqual([]);
  expect(() => prepareCorrelation([{ id: 'a', distribution: count }, { id: 'b', distribution: student }],
    { ids: ['a', 'b'], matrix: [[1, .4], [.4, 1]], metric: 'spearman' })).toThrow('非零秩相关');
});

it('学生 t 自由度 1 可以抽样但没有期望值，超界参数拒绝', () => {
  const cauchy = { ...student, degreesOfFreedom: 1 };
  expect(inverseSample(cauchy, .75)).toBeCloseTo(4.5, 13);
  expect(() => expectedDistributionValue(cauchy)).toThrow('没有期望值');
  for (const d of [{ ...count, shape: 1e6 }, { ...count, shape: 1.5 }, { ...count, probability: 1e-7 },
    { ...student, degreesOfFreedom: 0 }, { ...student, degreesOfFreedom: 30.1 },
    { ...student, midpoint: Infinity }, { ...logistic, scale: 0 }, { ...logistic, mean: NaN }]) {
    expect(validateDistribution(d).length).toBeGreaterThan(0);
    expect(() => inverseSample(d, .5)).toThrow();
  }
});

it.each([count, student, logistic])('$type 固定种子抽样和分层拟合', distribution => {
  const rng = new Pcg32(923);
  const values = Array.from({ length: 50000 }, () => sampleDistribution(distribution, rng));
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  expect(Math.abs(mean - expectedDistributionValue(distribution))).toBeLessThan(.15);
  const { x } = sampleLatinHypercube([{ id: 'x', name: '样本', address: 'A1', distribution }], 5000, 111);
  const [fit] = fitDistributions(x, [distribution.type]);
  expect(fit.statistic).toBeLessThan(.005);
  const target = fromDistributionDefinition(distribution).map(Number);
  fit.parameters.forEach((v, i) => expect(v).toBeCloseTo(target[i], 2));
});
