import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDistributionView,
  percentileForDirection,
  summarize,
} from '../src/engine/statistics';

type OracleReference = {
  statistics: Record<string, number | string>;
  percentileDirection: 'below' | 'above';
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};

const artifactPath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-cell-phone.json', import.meta.url));
const enabled = existsSync(artifactPath);
const oracle = enabled
  ? JSON.parse(readFileSync(artifactPath, 'utf8')) as OracleReference
  : undefined;

describe('Cell Phone Oracle 参考值上的自主统计合同', () => {
  it.skipIf(!enabled)('统计量与 Oracle 参考 Statistics 字段在独立输入上对齐', () => {
    const reference = oracle!;
    const actual = summarize(reference.trialValues);
    const fields = [
      'mean',
      'median',
      'variance',
      'standardDeviation',
      'coefficientOfVariation',
      'range',
      'skewness',
      'kurtosis',
      'meanStandardError',
      'minimum',
      'maximum',
    ] as const;

    expect(actual.count).toBe(1000);
    for (const field of fields) {
      expect(actual[field], `[STAT] ${field}`).toBeCloseTo(Number(reference.statistics[field]), 10);
    }
  });

  it.skipIf(!enabled)('百分位方向和端点使用参考值可复核的定义', () => {
    const reference = oracle!;
    const sorted = [...reference.trialValues].sort((left, right) => left - right);
    for (const expected of reference.percentiles) {
      const actual = percentileForDirection(sorted, expected.level / 100, reference.percentileDirection);
      expect(actual, `[DIR] P${expected.level}`).toBeCloseTo(expected.value, 10);
    }
  });

  it.skipIf(!enabled)('频数、概率、累积和反向累积共享同一参考试验分箱合同', () => {
    const reference = oracle!;
    const frequency = buildDistributionView(reference.trialValues, 'frequency', 18);
    const probability = buildDistributionView(reference.trialValues, 'probability', 18);
    const cumulative = buildDistributionView(reference.trialValues, 'cumulative', 18);
    const reverse = buildDistributionView(reference.trialValues, 'reverse-cumulative', 18);

    expect(frequency).toHaveLength(18);
    expect(frequency.reduce((sum, bin) => sum + bin.count, 0)).toBe(1000);
    expect(probability.reduce((sum, bin) => sum + bin.value, 0)).toBeCloseTo(1, 12);
    expect(cumulative[0]?.value).toBeGreaterThanOrEqual(0);
    expect(cumulative.at(-1)?.value).toBe(1);
    expect(reverse[0]?.value).toBe(1);
    expect(reverse.at(-1)?.value).toBeGreaterThanOrEqual(0);
    expect(cumulative.every((bin, index) => index === 0 || bin.value >= cumulative[index - 1]!.value)).toBe(true);
    expect(reverse.every((bin, index) => index === 0 || bin.value <= reverse[index - 1]!.value)).toBe(true);
  });
});
