import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDisplayHistogram,
  percentileForDirection,
  summarize,
} from '../src/engine/statistics';

type Reference = {
  statistics: Record<string, number | string>;
  percentileDirection: 'below' | 'above';
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};

const referencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const enabled = existsSync(referencePath);

function expectClose(actual: number, expected: number, label: string) {
  const tolerance = Math.max(1e-9, Math.abs(expected) * 1e-12);
  expect(Math.abs(actual - expected), label).toBeLessThanOrEqual(tolerance);
}

describe('Sales Projection Oracle 参考值上的自主统计合同', () => {
  it.skipIf(!enabled)('Statistics 字段与公开 Oracle 聚合值一致', () => {
    const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as Reference;
    const actual = summarize(reference.trialValues);
    expect(actual.count).toBe(Number(reference.statistics.trials));
    for (const field of [
      'mean', 'median', 'variance', 'standardDeviation', 'skewness', 'kurtosis',
      'coefficientOfVariation', 'range', 'meanStandardError', 'minimum', 'maximum',
    ] as const) {
      expectClose(actual[field]!, Number(reference.statistics[field]), `[STAT] ${field}`);
    }
  });

  it.skipIf(!enabled)('Percentiles 使用 Crystal Ball 的 nearest-rank 口径', () => {
    const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as Reference;
    const sorted = [...reference.trialValues].sort((left, right) => left - right);
    for (const expected of reference.percentiles) {
      const actual = percentileForDirection(sorted, expected.level / 100, reference.percentileDirection);
      expectClose(actual, expected.value, `[P${expected.level}]`);
    }
  });

  it.skipIf(!enabled)('2.6σ 显示范围保留完整试验分母和尾部计数', () => {
    const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as Reference;
    const statistics = summarize(reference.trialValues);
    const display = buildDisplayHistogram(reference.trialValues, 18, 2.6);
    const expectedMinimum = statistics.mean - 2.6 * statistics.standardDeviation!;
    const expectedMaximum = statistics.mean + 2.6 * statistics.standardDeviation!;
    expect(display.totalCount).toBe(reference.trialValues.length);
    expectClose(display.minimum, expectedMinimum, '[RANGE] minimum');
    expectClose(display.maximum, expectedMaximum, '[RANGE] maximum');
    expect(display.belowRangeCount + display.displayedCount + display.aboveRangeCount)
      .toBe(reference.trialValues.length);
    expect(display.bins).toHaveLength(18);
    expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(display.displayedCount);
    expect(display.bins.reduce((sum, bin) => sum + (bin.probability ?? 0), 0))
      .toBeCloseTo(display.displayedCount / display.totalCount, 12);
  });
});
