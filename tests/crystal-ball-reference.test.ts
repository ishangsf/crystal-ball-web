import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildDisplayHistogram, percentileForDirection, summarize } from '../src/engine/statistics';

type ReferenceEvidence = {
  source: { workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; precisionControl: boolean };
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};

const evidencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as ReferenceEvidence;

describe('Oracle Crystal Ball 真实参考运行', () => {
  it('保留只读、禁宏、固定种子的可追溯证据', () => {
    expect(evidence.source.workbookSha256).toBe('D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E');
    expect(evidence.source).toMatchObject({ workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(evidence.runConfiguration).toMatchObject({ trials: 1000, seed: 999, useSameRandomNumbers: true, precisionControl: false });
    expect(evidence.trialValues).toHaveLength(1000);
    expect(evidence.trialValues[0]).toBe(21348122.706804827);
  });

  it('Statistics 字段与同一批真实试验值一致', () => {
    const actual = summarize(evidence.trialValues);
    expect(actual.mean).toBeCloseTo(Number(evidence.statistics.mean), 8);
    expect(actual.median).toBeCloseTo(Number(evidence.statistics.median), 8);
    expect(actual.standardDeviation).toBeCloseTo(Number(evidence.statistics.standardDeviation), 8);
    const expectedVariance = Number(evidence.statistics.variance);
    expect(Math.abs(actual.variance! - expectedVariance) / expectedVariance).toBeLessThan(1e-14);
    expect(actual.skewness).toBeCloseTo(Number(evidence.statistics.skewness), 12);
    expect(actual.kurtosis).toBeCloseTo(Number(evidence.statistics.kurtosis), 12);
    expect(actual.coefficientOfVariation).toBeCloseTo(Number(evidence.statistics.coefficientOfVariation), 12);
    expect(actual.meanStandardError).toBeCloseTo(Number(evidence.statistics.meanStandardError), 9);
    expect(actual.minimum).toBe(Number(evidence.statistics.minimum));
    expect(actual.maximum).toBe(Number(evidence.statistics.maximum));
    expect(actual.range).toBeCloseTo(Number(evidence.statistics.range), 8);
    expect(actual.mode).toBeUndefined();
  });

  it('Percentiles 表使用 nearest-rank 试验值，且不同于统计中位数', () => {
    const sorted = [...evidence.trialValues].sort((left, right) => left - right);
    for (const expected of evidence.percentiles) {
      expect(percentileForDirection(sorted, expected.level / 100, 'below')).toBeCloseTo(expected.value, 8);
    }
    const p50 = evidence.percentiles.find((item) => item.level === 50)!.value;
    expect(p50).not.toBe(Number(evidence.statistics.median));
    expect(p50).toBe(sorted[499]);
    expect(Number(evidence.statistics.median)).toBe((sorted[499] + sorted[500]) / 2);
  });

  it('预测图默认 2.6σ 显示范围保留真实尾部计数', () => {
    const display = buildDisplayHistogram(evidence.trialValues, 18);
    expect(display.minimum).toBeCloseTo(15544285.375103105, 8);
    expect(display.maximum).toBeCloseTo(24403233.399235945, 8);
    expect(display.belowRangeCount).toBe(3);
    expect(display.aboveRangeCount).toBe(4);
    expect(display.displayedCount).toBe(993);
    expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(993);
  });
});
