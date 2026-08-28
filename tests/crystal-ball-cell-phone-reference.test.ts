import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildDistributionView } from '../src/engine/statistics';
import { percentileForDirection, summarize } from '../src/engine/statistics';

type CellPhoneEvidence = {
  source: { workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean };
  forecast: { reference: string; units: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};

const evidencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-cell-phone.json', import.meta.url));
const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as CellPhoneEvidence;

describe('Cell Phone Crystal Ball 参考运行', () => {
  it('保留只读、禁宏、固定种子和预测引用证据', () => {
    expect(evidence.source.workbookSha256).toBe('125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610');
    expect(evidence.source).toMatchObject({ workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(evidence.forecast).toMatchObject({ reference: 'Model!D15', units: '$' });
    expect(evidence.runConfiguration).toMatchObject({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true });
    expect(evidence.trialValues).toHaveLength(1000);
  });

  it('Statistics 与 Percentiles 字段来自同一批真实试验值', () => {
    const actual = summarize(evidence.trialValues);
    expect(actual.mean).toBeCloseTo(Number(evidence.statistics.mean), 12);
    expect(actual.standardDeviation).toBeCloseTo(Number(evidence.statistics.standardDeviation), 12);
    expect(actual.minimum).toBe(Number(evidence.statistics.minimum));
    expect(actual.maximum).toBe(Number(evidence.statistics.maximum));
    const sorted = [...evidence.trialValues].sort((left, right) => left - right);
    for (const expected of evidence.percentiles) {
      expect(percentileForDirection(sorted, expected.level / 100, 'below')).toBeCloseTo(expected.value, 8);
    }
  });

  it('分箱概率守恒且包含空箱结构', () => {
    const bins = buildDistributionView(evidence.trialValues, 'probability', 18);
    expect(bins).toHaveLength(18);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(1000);
    expect(bins.reduce((sum, bin) => sum + bin.value, 0)).toBeCloseTo(1, 12);
    expect(bins.every((bin) => bin.maximum >= bin.minimum && bin.value >= 0)).toBe(true);
  });
});
