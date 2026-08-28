import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type SalesProjectionReference = {
  captureRole?: 'baseline' | 'repeat';
  repeatOf?: string | null;
  source: {
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  runConfiguration: Record<string, unknown>;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  chart?: unknown;
  bins?: unknown;
  svg?: unknown;
};

const baselinePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const repeatPath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection-repeat.json', import.meta.url));

function load(path: string): SalesProjectionReference {
  return JSON.parse(readFileSync(path, 'utf8')) as SalesProjectionReference;
}

describe('Oracle Sales Projection 重复公开采集', () => {
  it.skipIf(!existsSync(baselinePath) || !existsSync(repeatPath))('保持相同来源、运行配置、统计、百分位和 GetForeData 逐试验结果', () => {
    const baseline = load(baselinePath);
    const repeated = load(repeatPath);

    expect(repeated.source.workbookSha256).toBe(baseline.source.workbookSha256);
    expect(baseline.captureRole).toBe('baseline');
    expect(baseline.repeatOf ?? null).toBeNull();
    expect(repeated.captureRole).toBe('repeat');
    expect(repeated.repeatOf).toBe(baseline.evidenceId);
    expect(baseline.source).toMatchObject({ workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(repeated.source).toMatchObject({ workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
    expect(repeated.runConfiguration).toEqual(baseline.runConfiguration);
    // mode is an exported Oracle raw string (#NUM!) rather than a product-normalized number.
    expect(repeated.statistics).toEqual(baseline.statistics);
    expect(repeated.statistics.mode).toBe('#NUM!');
    expect(repeated.percentiles).toEqual(baseline.percentiles);
    expect(repeated.trialValues).toEqual(baseline.trialValues);
    expect(repeated.trialValues).toHaveLength(1000);
  });

  it.skipIf(!existsSync(baselinePath) || !existsSync(repeatPath))('明确重复公开采集没有 Oracle Chart Bins 或 SVG 图形黄金', () => {
    for (const evidence of [load(baselinePath), load(repeatPath)]) {
      expect(evidence.chart).toBeUndefined();
      expect(evidence.bins).toBeUndefined();
      expect(evidence.svg).toBeUndefined();
    }
  });
});
