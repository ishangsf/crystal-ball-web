import { describe, expect, it } from 'vitest';
import { sampleLatinHypercube, inverseSample } from '../src/engine/sampling';
import type { RuntimeAssumption } from '../src/engine/types';

describe('抽样分布逆采样有限性合同', () => {
  const extremeLognormal = {
    type: 'lognormal' as const,
    location: 0,
    logMean: 710,
    logStandardDeviation: 0.1,
  };

  it('拒绝逆对数正态采样的 Infinity，而不是把非有限值送入 LHS 结果', () => {
    expect(() => inverseSample(extremeLognormal, 0.5)).toThrow('对数正态分布逆采样结果不是有限数值。');
    const assumptions: RuntimeAssumption[] = [{
      id: 'extreme', name: '极端对数正态', address: 'A1', distribution: extremeLognormal,
    }];
    expect(() => sampleLatinHypercube(assumptions, 8, 1)).toThrow('对数正态分布逆采样结果不是有限数值。');
  });

  it('逆采样的各分布分支始终返回有限值或中文诊断', () => {
    const distributions = [
      { type: 'normal' as const, mean: 0, standardDeviation: 1 },
      { type: 'triangular' as const, minimum: -1, likeliest: 0, maximum: 1 },
      { type: 'uniform' as const, minimum: -1, maximum: 1 },
      { type: 'yes-no' as const, probability: 0.5 },
      { type: 'discrete-uniform' as const, minimum: 0, maximum: 4, step: 2 },
    ];
    for (const distribution of distributions) expect(Number.isFinite(inverseSample(distribution, 0.5))).toBe(true);
  });

  it('合法但超出数值稳定范围的极端参数返回受控诊断，不泄漏 NaN 或 Infinity', () => {
    expect(() => inverseSample(
      { type: 'poisson', lambda: 1e12 },
      0.5,
    )).toThrow('泊松分布累积分布函数未在数值稳定限制内收敛。');
    expect(() => inverseSample(
      { type: 'beta', minimum: 0, maximum: 1, alpha: 1e8, beta: 1e8 },
      0.5,
    )).toThrow('贝塔分布累积分布函数未在数值稳定限制内收敛。');
    expect(() => inverseSample(
      { type: 'weibull', location: 0, scale: Number.MAX_VALUE, shape: 0.1 },
      0.9,
    )).toThrow('威布尔分布逆采样结果不是有限数值。');
  });
});
