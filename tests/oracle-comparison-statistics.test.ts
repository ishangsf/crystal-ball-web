import { describe, expect, it } from 'vitest';
import { compareEmpiricalDistributions } from '../src/engine/oracleComparison';

describe('Oracle 输出分布诊断', () => {
  it('相同样本流的 KS 诊断相容，但不把它当作逐试验对齐证据', () => {
    const result = compareEmpiricalDistributions([1, 2, 3, 4], [1, 2, 3, 4]);

    expect(result).toMatchObject({
      status: 'compatible-at-95%',
      compatibleAt95: true,
      ksStatistic: 0,
      meanDifference: 0,
      varianceRatio: 1,
    });
    expect(result.diagnostics.at(-1)).toContain('不能证明逐试验随机序列');
  });

  it('完全分离的样本流被标为分布有差异', () => {
    const result = compareEmpiricalDistributions(
      Array.from({ length: 100 }, () => 0),
      Array.from({ length: 100 }, () => 1),
    );

    expect(result.status).toBe('different-at-95%');
    expect(result.ksStatistic).toBe(1);
    expect(result.compatibleAt95).toBe(false);
  });

  it('缺少足够或有限的样本时不伪造统计结论', () => {
    expect(compareEmpiricalDistributions([], [1, 2])).toMatchObject({
      status: 'insufficient-data',
      compatibleAt95: null,
    });
    expect(compareEmpiricalDistributions([1, Number.NaN], [1, 2])).toMatchObject({
      status: 'insufficient-data',
      compatibleAt95: null,
    });
  });
});
