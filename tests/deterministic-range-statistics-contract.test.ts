import { describe, expect, it } from 'vitest';
import { probabilityBetweenValues } from '../src/engine/statistics';

describe('Forecast/Assumption 确定性范围统计合同', () => {
  it('使用闭区间并将重复的上下边界值全部计入', () => {
    const values = [1, 2, 2, 2, 3, 3, 4];

    expect(probabilityBetweenValues(values, 2, 3)).toBe(5 / 7);
    expect(probabilityBetweenValues(values, 2, 2)).toBe(3 / 7);
    expect(probabilityBetweenValues(values, 3, 3)).toBe(2 / 7);
    expect(probabilityBetweenValues(values, 1.5, 3.5)).toBe(5 / 7);
  });

  it('只以有限试验值为分母，非有限值既不匹配也不稀释概率', () => {
    const values = [Number.NaN, Number.NEGATIVE_INFINITY, 1, 2, 3, Number.POSITIVE_INFINITY];

    expect(probabilityBetweenValues(values, 1, 2)).toBe(2 / 3);
    expect(probabilityBetweenValues(values, 0, 4)).toBe(1);
  });

  it('支持扩展实数端点，并对闭区间只统计有限观测值', () => {
    const values = [Number.NaN, Number.NEGATIVE_INFINITY, -2, -1, 0, 1, Number.POSITIVE_INFINITY];

    expect(probabilityBetweenValues(values, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(1);
    expect(probabilityBetweenValues(values, Number.NEGATIVE_INFINITY, 0)).toBe(3 / 4);
    expect(probabilityBetweenValues(values, 0, Number.POSITIVE_INFINITY)).toBe(2 / 4);
    expect(probabilityBetweenValues(values, 1, Number.POSITIVE_INFINITY)).toBe(1 / 4);
  });

  it('有限样本的完整最小值到最大值范围恒为 1', () => {
    const values = [-Number.MAX_VALUE, -10, 0, 10, Number.MAX_VALUE];

    expect(probabilityBetweenValues(values, -Number.MAX_VALUE, Number.MAX_VALUE)).toBe(1);
    expect(probabilityBetweenValues(values, -1e100, 1e100)).toBe(3 / 5);
  });

  it.each([
    { label: '空序列', values: [] as number[], lower: 0, upper: 1 },
    { label: '仅非有限序列', values: [Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY], lower: 0, upper: 1 },
    { label: 'NaN 下界', values: [1, 2, 3], lower: Number.NaN, upper: 3 },
    { label: 'NaN 上界', values: [1, 2, 3], lower: 1, upper: Number.NaN },
    { label: '下界大于上界', values: [1, 2, 3], lower: 3, upper: 1 },
  ])('$label 返回 NaN 诊断值，而不是伪造零概率', ({ values, lower, upper }) => {
    expect(probabilityBetweenValues(values, lower, upper)).toBeNaN();
  });
});
