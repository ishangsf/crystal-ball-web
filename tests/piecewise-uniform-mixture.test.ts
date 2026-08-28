import { describe, expect, it } from 'vitest';
import { sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { Pcg32 } from '../src/engine/random';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';
import type { DistributionDefinition, RuntimeAssumption } from '../src/engine/types';

type PiecewiseUniformMixture = {
  type: 'piecewise-uniform-mixture';
  components: Array<{ minimum: number; maximum: number; weight: number }>;
};
const asDistribution = (value: PiecewiseUniformMixture) => value as unknown as DistributionDefinition;
const mixture = asDistribution({
  type: 'piecewise-uniform-mixture',
  components: [
    { minimum: 16, maximum: 32, weight: 0.8 },
    { minimum: 32, maximum: 48, weight: 0.2 },
  ],
});

describe('piecewise-uniform-mixture 分布', () => {
  it('按归一化概率质量跨分段映射逆分布分位', () => {
    expect(validateDistribution(mixture)).toEqual([]);
    expect(inverseSample(mixture, 0)).toBe(16);
    expect(inverseSample(mixture, 0.4)).toBe(24);
    expect(inverseSample(mixture, 0.8)).toBe(32);
    expect(inverseSample(mixture, 0.9)).toBe(40);
    expect(inverseSample(mixture, 1)).toBe(48);
  });

  it('Monte Carlo 固定种子可复现，且选段频率符合归一化权重', () => {
    const draw = () => {
      const random = new Pcg32(999);
      return Array.from({ length: 4_000 }, () => sampleDistribution(mixture, random));
    };
    const first = draw();
    expect(first).toEqual(draw());
    expect(first.every((value) => Number.isFinite(value) && value >= 16 && value <= 48)).toBe(true);
    const lowerShare = first.filter((value) => value < 32).length / first.length;
    expect(lowerShare).toBeGreaterThan(0.76);
    expect(lowerShare).toBeLessThan(0.84);
  });

  it('Latin Hypercube 保留分位层化并跨段覆盖全部概率质量', () => {
    const assumption = { id: 'mixture', name: '分段均匀混合', address: 'Model!C18', distribution: mixture } satisfies RuntimeAssumption;
    const samples = sampleLatinHypercube([assumption], 100, 20260828).mixture!;
    expect(samples).toHaveLength(100);
    expect(samples.filter((value) => value < 32)).toHaveLength(80);
    expect(samples.filter((value) => value >= 32)).toHaveLength(20);
    expect(samples.every(Number.isFinite)).toBe(true);
  });

  it.each([
    [{ type: 'piecewise-uniform-mixture', components: [] }, /组件|分段.*不得为空/],
    [{ type: 'piecewise-uniform-mixture', components: [{ minimum: 1, maximum: 1, weight: 1 }] }, /最小值.*小于.*最大值/],
    [{ type: 'piecewise-uniform-mixture', components: [{ minimum: Number.NaN, maximum: 2, weight: 1 }] }, /有限/],
    [{ type: 'piecewise-uniform-mixture', components: [{ minimum: 0, maximum: 1, weight: 0 }] }, /权重.*大于 0/],
    [{ type: 'piecewise-uniform-mixture', components: [{ minimum: 0, maximum: 1, weight: Number.POSITIVE_INFINITY }] }, /权重.*有限/],
  ] as const)('对空组件、非有限边界、反向区间或非正权重中文失败闭合', (candidate, diagnostic) => {
    const distribution = asDistribution(candidate as PiecewiseUniformMixture);
    expect(validateDistribution(distribution).join('\n')).toMatch(diagnostic);
    expect(() => sampleDistribution(distribution, new Pcg32(1))).toThrow(diagnostic);
    expect(() => inverseSample(distribution, 0.5)).toThrow(diagnostic);
  });
});
