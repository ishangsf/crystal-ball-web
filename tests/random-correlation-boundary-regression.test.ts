import { describe, expect, it } from 'vitest';
import { Pcg32 } from '../src/engine/random';
import { applyGaussianCopula, factorCorrelationMatrix, validateCorrelationMatrix } from '../src/engine/correlation';

describe('随机种子与相关抽样边界回归', () => {
  it('同一安全整数种子重复初始化后生成完全相同的 PCG 序列', () => {
    const first = new Pcg32(20_260_820);
    const second = new Pcg32(20_260_820);
    expect(Array.from({ length: 64 }, () => first.nextUint32()))
      .toEqual(Array.from({ length: 64 }, () => second.nextUint32()));
  });

  it('拒绝非安全整数和小数种子，并区分超出 uint32 的安全整数', () => {
    expect(() => new Pcg32(1.5)).toThrow('随机种子必须是安全整数');
    expect(() => new Pcg32(Number.MAX_VALUE)).toThrow('随机种子必须是安全整数');
    const first = new Pcg32(1);
    const second = new Pcg32(4_294_967_297);
    expect(Array.from({ length: 8 }, () => first.nextUint32()))
      .not.toEqual(Array.from({ length: 8 }, () => second.nextUint32()));
  });

  it('开放随机数始终位于严格的开区间', () => {
    const random = new Pcg32(999);
    const values = Array.from({ length: 10_000 }, () => random.nextOpen());
    expect(values.every((value) => Number.isFinite(value) && value > 0 && value < 1)).toBe(true);
  });

  it('相关矩阵边界保持结构校验和有限开放区间输出', () => {
    expect(validateCorrelationMatrix(['x'], [[1]])).toEqual([]);
    const factor = factorCorrelationMatrix([[1]]).factor;
    expect(applyGaussianCopula([[0.5]], factor)[0][0]).toBeCloseTo(0.5, 8);
    expect(() => applyGaussianCopula([[0]], factor)).toThrow(/开放区间|之间/);
    expect(() => applyGaussianCopula([[1]], factor)).toThrow(/开放区间|之间/);
  });
});
