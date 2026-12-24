import { poissonCdf } from '../src/engine/gamma';
import { describe, expect, it } from 'vitest';
import reference from '../artifacts/phase2-20261215/poisson.json';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';
import { fitDistributions } from '../src/engine/fitting';

describe('R09 泊松参数与独立高精度参照', () => {
  it.each([100, 500, 1000, 2000, 10000])('λ=%i 的逆函数、分层抽样和拟合', (lambda) => {
    const distribution = { type: 'poisson' as const, lambda };
    const cases = reference.filter(row => row.lambdaValue === lambda);
    expect(cases).toHaveLength(11);
    for (const row of cases) {
      expect(Math.abs(poissonCdf(row.quantile, lambda) - row.cdf)).toBeLessThan(3e-11);
      expect(inverseSample(distribution, row.probability)).toBe(row.quantile);
    }
    const { x } = sampleLatinHypercube([{ id: 'x', name: '计数', address: 'A1', distribution }], 2000, 999);
    expect(x.every(Number.isSafeInteger)).toBe(true);
    const fit = fitDistributions(x, ['poisson'])[0];
    expect(Math.abs(fit.parameters[0] - lambda)).toBeLessThan(0.1);
    expect(fit.statistic).toBeLessThan(0.002);
    expect(fit.parameterConfidenceIntervals[0]?.[0]).toBeLessThan(lambda);
    expect(fit.parameterConfidenceIntervals[0]?.[1]).toBeGreaterThan(lambda);
  });
});
