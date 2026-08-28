import { describe, expect, it } from 'vitest';
import {
  addOnlineStatistics,
  createOnlineStatistics,
  mergeOnlineStatistics,
  summarize,
  summarizeOnline,
  type OnlineStatistics,
} from '../src/engine/statistics';

function accumulate(values: readonly number[]): OnlineStatistics {
  const state = createOnlineStatistics();
  for (const value of values) addOnlineStatistics(state, value);
  return state;
}

describe('流式统计极端有限值合同', () => {
  it('同号 MAX_VALUE 样本的批量统计保持可解释且不产生 Infinity', () => {
    const value = Number.MAX_VALUE;
    const summary = summarize([value, value]);

    expect(summary).toMatchObject({
      count: 2,
      mean: value,
      median: value,
      minimum: value,
      maximum: value,
      variance: 0,
      standardDeviation: 0,
      coefficientOfVariation: 0,
      range: 0,
      meanStandardError: 0,
      percentiles: {
        p10: value,
        p25: value,
        p50: value,
        p75: value,
        p90: value,
      },
    });
    expect(Object.values(summary).flatMap((field) =>
      typeof field === 'number' ? [field] : Object.values(field ?? {}).filter((value) => typeof value === 'number'),
    ).every(Number.isFinite)).toBe(true);
  });

  it('极端相反符号值的流式均值保持与批量统计一致且不变成 Infinity', () => {
    const values = [Number.MAX_VALUE, -Number.MAX_VALUE];
    const state = accumulate(values);
    const expected = summarize(values);
    const actual = summarizeOnline(state, values);

    expect(actual.mean).toBe(expected.mean);
    expect(actual.mean).toBe(0);
    expect(state.mean).toBe(0);
    expect(state.m2).toBe(Infinity);
    expect(actual.standardDeviation).toBe(Infinity);
  });

  it('相反端点的批量统计保留有限均值并显式传播不可表示的离差', () => {
    const summary = summarize([Number.MAX_VALUE, -Number.MAX_VALUE]);

    expect(summary.mean).toBe(0);
    expect(summary.minimum).toBe(-Number.MAX_VALUE);
    expect(summary.maximum).toBe(Number.MAX_VALUE);
    expect(summary.range).toBe(Infinity);
    expect(summary.variance).toBe(Infinity);
    expect(summary.standardDeviation).toBe(Infinity);
  });

  it('分片合并同样保持有限均值并传播不可表示的离差状态', () => {
    const left = accumulate([Number.MAX_VALUE]);
    const right = accumulate([-Number.MAX_VALUE]);
    const merged = mergeOnlineStatistics(left, right);
    const actual = summarizeOnline(merged, [Number.MAX_VALUE, -Number.MAX_VALUE]);

    expect(merged.mean).toBe(0);
    expect(merged.m2).toBe(Infinity);
    expect(actual.mean).toBe(0);
    expect(actual.standardDeviation).toBe(Infinity);
  });
});
