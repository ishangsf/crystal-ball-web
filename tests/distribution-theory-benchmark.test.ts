import { describe, expect, it } from 'vitest';
import { sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { Pcg32 } from '../src/engine/random';
import { percentile } from '../src/engine/statistics';
import type { DistributionDefinition } from '../src/engine/types';

const sampleCount = 40_000;

function samples(distribution: DistributionDefinition, seed: number): number[] {
  const random = new Pcg32(seed);
  return Array.from({ length: sampleCount }, () => sampleDistribution(distribution, random));
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function populationVariance(values: readonly number[]): number {
  const average = mean(values);
  return values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
}

function sortedPercentiles(values: readonly number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  return [percentile(sorted, 0.1), percentile(sorted, 0.5), percentile(sorted, 0.9)] as const;
}

function expectContinuousSample(
  distribution: DistributionDefinition,
  seed: number,
  theoreticalMean: number,
  theoreticalVariance: number,
  meanTolerance: number,
  varianceTolerance: number,
  support: (value: number) => boolean,
) {
  const values = samples(distribution, seed);
  expect(values.every(Number.isFinite)).toBe(true);
  expect(values.every(support)).toBe(true);
  expect(mean(values)).toBeCloseTo(theoreticalMean, Math.max(0, Math.floor(-Math.log10(meanTolerance))));
  expect(Math.abs(mean(values) - theoreticalMean)).toBeLessThanOrEqual(meanTolerance);
  expect(Math.abs(populationVariance(values) - theoreticalVariance)).toBeLessThanOrEqual(varianceTolerance);
  const [p10, p50, p90] = sortedPercentiles(values);
  expect(p10).toBeLessThan(p50);
  expect(p50).toBeLessThan(p90);
  return { values, p10, p50, p90 };
}

describe('CAL-002 distribution theory benchmarks', () => {
  it('matches support, theoretical moments, and ordered quantiles for continuous distributions', () => {
    const normal = expectContinuousSample(
      { type: 'normal', mean: 10, standardDeviation: 2 }, 20_260_901,
      10, 4, 0.06, 0.18, Number.isFinite,
    );
    expect(normal.p50).toBeCloseTo(10, 1);

    const triangular = expectContinuousSample(
      { type: 'triangular', minimum: -3, likeliest: 1, maximum: 7 }, 20_260_902,
      5 / 3, 38 / 9, 0.06, 0.16, (value) => value >= -3 && value <= 7,
    );
    expect(triangular.p50).toBeCloseTo(7 - Math.sqrt(30), 1);

    const uniform = expectContinuousSample(
      { type: 'uniform', minimum: -4, maximum: 8 }, 20_260_903,
      2, 12, 0.08, 0.25, (value) => value >= -4 && value < 8,
    );
    expect(uniform.p50).toBeCloseTo(2, 1);

    const lognormalMean = 3 + Math.exp(0.4 + 0.6 ** 2 / 2);
    const lognormalVariance = (Math.exp(0.6 ** 2) - 1) * Math.exp(2 * 0.4 + 0.6 ** 2);
    const lognormal = expectContinuousSample(
      { type: 'lognormal', location: 3, logMean: 0.4, logStandardDeviation: 0.6 }, 20_260_904,
      lognormalMean, lognormalVariance, 0.07, 0.2, (value) => value > 3,
    );
    expect(lognormal.p50).toBeCloseTo(3 + Math.exp(0.4), 1);

    const beta = expectContinuousSample(
      { type: 'beta', minimum: -2, maximum: 5, alpha: 2, beta: 5 }, 20_260_905,
      0, 1.25, 0.04, 0.08, (value) => value >= -2 && value <= 5,
    );
    expect(beta.p50).toBeGreaterThan(-2);
    expect(beta.p50).toBeLessThan(0);

    const weibull = expectContinuousSample(
      { type: 'weibull', location: -1, scale: 3, shape: 2 }, 20_260_906,
      -1 + 3 * Math.sqrt(Math.PI) / 2, 9 * (1 - Math.PI / 4), 0.06, 0.14, (value) => value >= -1,
    );
    expect(weibull.p50).toBeCloseTo(-1 + 3 * Math.sqrt(Math.log(2)), 1);
  });

  it('matches Poisson, yes-no, and discrete-uniform moment and discrete-support contracts', () => {
    const poisson = samples({ type: 'poisson', lambda: 12 }, 20_260_907);
    expect(poisson.every((value) => Number.isInteger(value) && value >= 0)).toBe(true);
    expect(mean(poisson)).toBeCloseTo(12, 1);
    expect(Math.abs(populationVariance(poisson) - 12)).toBeLessThanOrEqual(0.3);
    const [poissonP10, poissonP50, poissonP90] = sortedPercentiles(poisson);
    expect(poissonP10).toBeLessThanOrEqual(poissonP50);
    expect(poissonP50).toBeLessThanOrEqual(poissonP90);

    const yesNo = samples({ type: 'yes-no', probability: 0.3 }, 20_260_908);
    expect(new Set(yesNo)).toEqual(new Set([0, 1]));
    expect(Math.abs(mean(yesNo) - 0.3)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(populationVariance(yesNo) - 0.21)).toBeLessThanOrEqual(0.01);

    const discreteUniform = samples({ type: 'discrete-uniform', minimum: -2, maximum: 7, step: 3 }, 20_260_909);
    expect(new Set(discreteUniform)).toEqual(new Set([-2, 1, 4, 7]));
    expect(Math.abs(mean(discreteUniform) - 2.5)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(populationVariance(discreteUniform) - 11.25)).toBeLessThanOrEqual(0.25);
  });

  it('accepts exact boundary parameters and rejects defined invalid parameters before sampling', () => {
    expect(sampleDistribution({ type: 'yes-no', probability: 0 }, new Pcg32(1))).toBe(0);
    expect(sampleDistribution({ type: 'yes-no', probability: 1 }, new Pcg32(1))).toBe(1);
    expect(sampleDistribution({ type: 'poisson', lambda: 0 }, new Pcg32(1))).toBe(0);

    const invalid: Array<[DistributionDefinition, string]> = [
      [{ type: 'normal', mean: 0, standardDeviation: 0 }, '正态分布的标准差必须大于 0。'],
      [{ type: 'triangular', minimum: 3, likeliest: 2, maximum: 1 }, '三角分布必须满足最小值 ≤ 最可能值 ≤ 最大值，且区间不能为零。'],
      [{ type: 'uniform', minimum: 1, maximum: 1 }, '均匀分布的最小值必须小于最大值。'],
      [{ type: 'lognormal', location: 0, logMean: 0, logStandardDeviation: 0 }, '对数正态分布的对数标准差必须大于 0。'],
      [{ type: 'beta', minimum: 0, maximum: 1, alpha: 0, beta: 1 }, '贝塔分布的形状参数 alpha 和 beta 必须是大于 0 的有限数值。'],
      [{ type: 'weibull', location: 0, scale: 0, shape: 1 }, '威布尔分布的位置参数必须是有限数值，尺度和形状必须是大于 0 的有限数值。'],
      [{ type: 'poisson', lambda: -1 }, '泊松分布的 lambda 必须是介于 0 与 1000000000000 的有限数值。'],
      [{ type: 'yes-no', probability: 1.01 }, '是-否分布的概率必须介于 0 与 1。'],
      [{ type: 'discrete-uniform', minimum: 2, maximum: 1, step: 1 }, '离散均匀分布需要有效的上下界和大于 0 的步长。'],
    ];

    for (const [distribution, error] of invalid) {
      expect(validateDistribution(distribution)).toContain(error);
      expect(() => sampleDistribution(distribution, new Pcg32(7))).toThrow(error);
    }
  });
});
