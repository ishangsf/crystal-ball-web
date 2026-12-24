import { expect, it } from 'vitest';
import reference from '../artifacts/phase2-binomial-20261217/reference.json';
import { binomialCdf, binomialPmf } from '../src/engine/binomial';
import { expectedDistributionValue, sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { fitDistributions, fitDistributionsBatch } from '../src/engine/fitting';
import { prepareCorrelation } from '../src/engine/samplingPlan';
import { Pcg32 } from '../src/engine/random';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';

const binomial = (trials: number, probability: number) => ({ type: 'binomial' as const, trials, probability });

it('R09 二项分布独立 85 位十进制参照，含极端尾部', () => {
  expect(reference).toHaveLength(110);
  for (const { n, p, u, k, pmf, cdf, upper } of reference) {
    const name = [n, p, u].join('/');
    expect(inverseSample(binomial(n, p), u), name).toBe(k);
    for (const [actual, expected] of [[binomialPmf(k, n, p), pmf], [binomialCdf(k, n, p), cdf], [binomialCdf(k, n, p, true), upper]]) {
      expect(Math.abs(actual - expected), name).toBeLessThanOrEqual(2e-12 * expected);
    }
  }
});

it('离散跳点取最小满足值，边界和退化分布保持整数', () => {
  expect([0, 0.25, 0.25 + Number.EPSILON, 0.75, 0.75 + Number.EPSILON, 1]
    .map(u => inverseSample(binomial(2, 0.5), u))).toEqual([0, 0, 1, 1, 2, 2]);
  expect(inverseSample(binomial(99999, 0.5), 0.5)).toBe(49999);
  for (const p of [0, 1]) {
    const d = binomial(100000, p);
    expect(binomialPmf(p * d.trials, d.trials, p)).toBe(1);
    for (const u of [0, 0.1, 0.9, 1]) expect(inverseSample(d, u)).toBe(p * d.trials);
  }
  expect(binomialCdf(2.9, 3, 0.5)).toBe(0.875);
  expect(binomialCdf(-1, 3, 0.5)).toBe(0);
  expect(binomialPmf(1.5, 3, 0.5)).toBe(0);
  for (const d of [binomial(0, 0), binomial(100001, 0.1), binomial(1.1, 0.5), binomial(1, NaN), binomial(1, 1.1), binomial(1, -0.01)]) {
    expect(validateDistribution(d).length).toBeGreaterThan(0);
    expect(() => inverseSample(d, 0.5)).toThrow();
  }
});

it('固定种子的蒙特卡洛与拉丁超立方抽样，核对期望、方差及拟合', () => {
  const distribution = binomial(40, 0.25);
  expect(expectedDistributionValue(distribution)).toBe(10);
  const random = new Pcg32(414);
  const values = Array.from({ length: 50000 }, () => sampleDistribution(distribution, random));
  expect(Math.abs(values.reduce((a, b) => a + b, 0) / values.length - 10)).toBeLessThan(0.06);
  expect(Math.abs(values.reduce((a, b) => a + (b - 10) ** 2, 0) / values.length - 7.5)).toBeLessThan(0.2);
  const { x } = sampleLatinHypercube([{ id: 'x', name: '成功次数', address: 'A1', distribution }], 5000, 111);
  expect(x.every(v => Number.isSafeInteger(v) && v >= 0 && v <= 40)).toBe(true);
  const [fit] = fitDistributions(x, ['binomial'], false, 0.95, 40);
  expect(fit.statistic).toBeLessThan(0.001);
  expect(fit.parameters[1]).toBeCloseTo(0.25, 4);
});

it('非零目标秩相关对计数分布显式拒绝', () => {
  const assumptions = [{ id: 'a', distribution: binomial(5, 0.4) }, { id: 'b', distribution: binomial(12, 0.5) }];
  expect(() => prepareCorrelation(assumptions, { ids: ['a', 'b'], matrix: [[1, 0.5], [0.5, 1]], metric: 'spearman' })).toThrow('非零秩相关');
});

it('拟合参数区间复用标准正态分位，覆盖中心与两端', () => {
  for (const [level, z] of [[0.8, 1.281551566], [0.9, 1.644853627], [0.95, 1.959963985], [0.99, 2.575829304]]) {
    const [fit] = fitDistributions([-1, -1, 1, 1], ['normal'], false, level);
    expect(fit.parameterConfidenceIntervals[0]?.[1]).toBeCloseTo(z * fit.parameters[1] / 2, 7);
  }
  const [log] = fitDistributions([-0.1, -0.1, 0.1, 0.1].map(Math.exp), ['lognormal']);
  expect(log.parameterConfidenceIntervals[1]?.[0]).toBeCloseTo(0.894926573, 7);
  expect(log.parameterConfidenceIntervals[1]?.[1]).toBeCloseTo(1.250344036, 7);
});

it('拟合要求已知试验次数，剔除异常值不能掩盖越界样本', () => {
  const counts = [1, 2, 3, 4];
  for (const n of [undefined, 0, 1.5, 100001]) expect(() => fitDistributions(counts, ['binomial'], false, 0.95, n)).toThrow('试验次数');
  expect(() => fitDistributions(counts, ['poisson'], false, 0.95, 10)).toThrow('试验次数');
  const fit = fitDistributions(counts, ['binomial'], false, 0.95, 10)[0];
  expect(fit.parameters).toEqual([10, 0.25]);
  expect(fit.parameterConfidenceIntervals[0]).toBeNull();
  expect(fit.parameterConfidenceIntervals[1]?.[0]).toBeCloseTo(0.14187, 4);
  expect(fit.parameterConfidenceIntervals[1]?.[1]).toBeCloseTo(0.40194, 4);
  for (const p of [0, 1]) {
    const endpoint = fitDistributions(Array(5).fill(p * 10), ['binomial'], false, 0.95, 10)[0];
    expect(endpoint.statistic).toBe(0);
    expect(endpoint.parameterConfidenceIntervals[1]?.[p]).toBe(p);
  }
  for (const invalid of [-1, 1.5, 11]) {
    const [series] = fitDistributionsBatch([{ id: 'A', name: 'A', values: [...counts, invalid] }], ['binomial', 'normal'], true, 0.95, 10);
    expect(series.results.map(fit => fit.id)).toEqual(['normal']);
    expect(series.diagnostics.join()).toContain('0 至 10');
  }
});
