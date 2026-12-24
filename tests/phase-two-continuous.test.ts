import { expect, it } from 'vitest';
import reference from '../artifacts/phase2-continuous-20261217/reference.json';
import { distributionDensityAt, fromDistributionDefinition, toDistributionDefinition } from '../src/App';
import { gammaCdf, pertAsBeta, regularizedBeta } from '../src/engine/continuous';
import { expectedDistributionValue, sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { fitDistributions } from '../src/engine/fitting';
import { Pcg32 } from '../src/engine/random';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';

const gamma = { type: 'gamma' as const, location: 0, scale: 2, shape: 3 };
const pert = { type: 'beta-pert' as const, minimum: -2, likeliest: 1, maximum: 10 };

it('R09 独立参照覆盖 Gamma 的极端形状与 BetaPERT 两端众数', () => {
  expect(reference.rows).toHaveLength(154);
  for (const { kind, params, p, x, density, cdf, upper } of reference.rows) {
    const d = toDistributionDefinition(kind, params.map(String))!;
    expect(fromDistributionDefinition(d)).toEqual(params.map(String));
    const actual = inverseSample(d, p);
    const pdf = distributionDensityAt(d, x)!;
    if (d.type === 'gamma') {
      expect(Math.abs(actual - x) / Math.abs(x - d.location)).toBeLessThan(1e-9);
      expect(Math.abs(gammaCdf(d, x) - cdf)).toBeLessThan(2e-10);
      expect(Math.abs(gammaCdf(d, x, true) - upper)).toBeLessThan(2e-10);
      expect(Math.abs(pdf / density - 1)).toBeLessThan(5e-9);
    } else if (d.type === 'beta-pert') {
      const { alpha, beta, minimum, maximum } = pertAsBeta(d);
      expect(Math.abs(actual - x) / (maximum - minimum)).toBeLessThan(1e-12);
      expect(regularizedBeta((x - minimum) / (maximum - minimum), alpha, beta)).toBeCloseTo(cdf, 12);
      expect(Math.abs(pdf / density - 1)).toBeLessThan(1e-12);
    } else throw new Error(kind);
  }
});

it('拒绝非法参数，正确处理平移、退化边界与端点密度', () => {
  for (const bad of [{ ...gamma, scale: 0 }, { ...gamma, shape: 0.05 }, { ...gamma, shape: 1e6 },
    { ...gamma, location: NaN }, { ...gamma, scale: Number.MAX_VALUE }, { ...pert, likeliest: -3 },
    { ...pert, minimum: 10 }, { ...pert, minimum: -Number.MAX_VALUE, maximum: Number.MAX_VALUE }]) {
    expect(validateDistribution(bad).length).toBeGreaterThan(0);
    expect(() => inverseSample(bad, .5)).toThrow();
  }
  expect(toDistributionDefinition('gamma', ['1', '2', '0.05'])).toBeUndefined();
  expect(toDistributionDefinition('beta-pert', ['0', '2', '1'])).toBeUndefined();
  expect(inverseSample({ ...gamma, location: -5 }, 0)).toBe(-5);
  expect(distributionDensityAt({ ...gamma, shape: 0.5 }, 0)).toBe(Infinity);
  expect(distributionDensityAt({ ...gamma, shape: 1 }, 0)).toBe(0.5);
  expect(distributionDensityAt({ ...pert, likeliest: 10 }, 10)).toBe(5 / 12);
  expect(inverseSample(pert, 0)).toBe(-2);
  expect(inverseSample(pert, 1)).toBe(10);
});

it.each([gamma, pert])('$type 固定种子抽样、分层抽样、拟合与参数回写', distribution => {
  const rng = new Pcg32(712);
  const sample = Array.from({ length: 50000 }, () => sampleDistribution(distribution, rng));
  const mean = sample.reduce((sum, x) => sum + x, 0) / sample.length;
  expect(Math.abs(mean - expectedDistributionValue(distribution))).toBeLessThan(0.08);
  const { x } = sampleLatinHypercube([{ id: 'x', name: '样本', address: 'A1', distribution }], 5000, 111);
  const [fit] = fitDistributions(x, [distribution.type]);
  expect(fit.statistic).toBeLessThan(.005);
  expect(fit.parameterConfidenceIntervals).toEqual([null, null, null]);
  expect(toDistributionDefinition(fit.id, fit.parameters.map(String))).toBeDefined();
  const target = distribution.type === 'gamma' ? [0, 2, 3] : [-2, 1, 10];
  fit.parameters.forEach((value, i) => expect(Math.abs(value - target[i])).toBeLessThan(0.02));
});

it('拒绝不支持的拟合输入，约束三点覆盖全部保留样本', () => {
  expect(fitDistributions([1, 1, 1], ['gamma', 'beta-pert'])).toEqual([]);
  expect(fitDistributions([0, 1, 2], ['gamma'])).toEqual([]);
  const [fit] = fitDistributions([-10, 1, 2, 3, 4], ['beta-pert']);
  const [low, mode, high] = fit.parameters;
  expect(low).toBeLessThanOrEqual(-10);
  expect(high).toBeGreaterThanOrEqual(4);
  expect(mode >= low && mode <= high).toBe(true);
});
