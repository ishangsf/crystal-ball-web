import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDisplayHistogram,
  buildDistributionView,
  percentileForDirection,
  summarize,
} from '../src/engine/statistics';

type ReferenceEvidence = {
  schemaVersion: string;
  evidenceId: string;
  source: {
    crystalBallVersion: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  forecast: { reference: string; worksheet: string; cell: string; units?: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  execution: { completedTrials: number };
  chart?: unknown;
  bins?: unknown;
  svg?: unknown;
};

const references = [
  ['sales-projection', 'EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW', 'Model!F15'],
  ['cell-phone', 'EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW', 'Model!D15'],
  ['roi-irr', 'EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW', 'ROI Model!D15'],
  ['inventory-weeks', 'EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW', 'Model!P6'],
  ['critical-path-start-fs', 'EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW', 'Model!U4'],
] as const;

function loadEvidence(name: string): ReferenceEvidence {
  const path = fileURLToPath(new URL(`../artifacts/crystal-ball-reference-${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as ReferenceEvidence;
}

function expectClose(actual: number, expected: number, label: string) {
  // Oracle COM exports and JavaScript can accumulate the same floating-point
  // series in different orders. This keeps a relative tolerance at 1e-12.
  expect(Math.abs(actual - expected), label).toBeLessThanOrEqual(Math.max(1e-12, Math.abs(expected) * 1e-12));
}

function oracleChartGate(evidence: ReferenceEvidence): '已验证' | '待复验' {
  return evidence.chart && evidence.bins && evidence.svg ? '已验证' : '待复验';
}

describe('Crystal Ball V1 多示例参考证据', () => {
  it.each(references)('%s 的参考运行保留可追溯配置与 1000 个试验', (name, evidenceId, forecastReference) => {
    const evidence = loadEvidence(name);
    expect(evidence.schemaVersion).toBe('1.0.0');
    expect(evidence.evidenceId).toBe(evidenceId);
    expect(evidence.source.crystalBallVersion).toBe('11.1.4323.0');
    expect(evidence.source).toMatchObject({
      workbookReadOnly: true,
      workbookMacrosDisabled: true,
      externalLinksUpdated: false,
    });
    expect(evidence.forecast.reference).toBe(forecastReference);
    expect(evidence.runConfiguration).toMatchObject({
      trials: 1000,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
    });
    expect(evidence.execution.completedTrials).toBe(1000);
    expect(evidence.trialValues).toHaveLength(1000);
    expect(evidence.trialValues.every(Number.isFinite)).toBe(true);
  });

  it.each(references)('%s 的 Statistics 与 Percentiles 可由同一试验序列重算', (name) => {
    const evidence = loadEvidence(name);
    const actual = summarize(evidence.trialValues);
    expect(actual.mean).toBeCloseTo(Number(evidence.statistics.mean), 10);
    // COM exports can differ by a few ulps from JavaScript accumulation.
    expect(Math.abs(actual.standardDeviation! - Number(evidence.statistics.standardDeviation))).toBeLessThan(1e-7);
    expect(actual.median).toBeCloseTo(Number(evidence.statistics.median), 10);
    expect(actual.minimum).toBe(Number(evidence.statistics.minimum));
    expect(actual.maximum).toBe(Number(evidence.statistics.maximum));
    const sorted = [...evidence.trialValues].sort((left, right) => left - right);
    for (const expected of evidence.percentiles) {
      expect(percentileForDirection(sorted, expected.level / 100, 'below')).toBeCloseTo(expected.value, 8);
    }
  });

  it.each(references)('%s 的公开 Statistics 全字段与显示范围合同可复验', (name) => {
    const evidence = loadEvidence(name);
    const actual = summarize(evidence.trialValues);
    for (const field of [
      'mean', 'median', 'variance', 'standardDeviation', 'skewness', 'kurtosis',
      'coefficientOfVariation', 'range', 'meanStandardError', 'minimum', 'maximum',
    ] as const) {
      expectClose(actual[field]!, Number(evidence.statistics[field]), `[STAT] ${name}:${field}`);
    }
    const display = buildDisplayHistogram(evidence.trialValues, 18, 2.6);
    expect(display.totalCount).toBe(evidence.execution.completedTrials);
    expect(display.belowRangeCount + display.displayedCount + display.aboveRangeCount).toBe(display.totalCount);
    expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(display.displayedCount);
    expect(display.bins.reduce((sum, bin) => sum + (bin.probability ?? 0), 0))
      .toBeCloseTo(display.displayedCount / display.totalCount, 12);
  });

  it.each(references)('%s 的真实序列可生成产品显示分箱，但不构成 Oracle 图形黄金', (name) => {
    const evidence = loadEvidence(name);
    // Oracle evidence exports statistics, percentiles, and trial values only. These bins
    // are intentionally product-derived and cannot be used to claim chart-render parity.
    expect(evidence.chart).toBeUndefined();
    expect(evidence.bins).toBeUndefined();
    expect(evidence.svg).toBeUndefined();
    const bins = buildDistributionView(evidence.trialValues, 'probability', 18);
    expect(bins).toHaveLength(18);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(1000);
    expect(bins.reduce((sum, bin) => sum + bin.value, 0)).toBeCloseTo(1, 12);
    expect(bins.every((bin) => bin.maximum >= bin.minimum && Number.isFinite(bin.value))).toBe(true);
    const display = buildDisplayHistogram(evidence.trialValues, 18);
    expect(display.displayedCount + display.belowRangeCount + display.aboveRangeCount).toBe(1000);
    expect(display.bins).toHaveLength(18);
  });

  it('Inventory 与 Critical Path 缺少 Oracle Chart/Bins/SVG 时必须保持待复验', () => {
    for (const name of ['inventory-weeks', 'critical-path-start-fs'] as const) {
      const evidence = loadEvidence(name);
      expect(oracleChartGate(evidence)).toBe('待复验');
      expect(evidence.chart).toBeUndefined();
      expect(evidence.bins).toBeUndefined();
      expect(evidence.svg).toBeUndefined();
    }
  });

  it('五份公开参考的产品派生分箱不升级 Oracle Trend 黄金状态', () => {
    for (const [name] of references) {
      const evidence = loadEvidence(name);
      const derivedBins = buildDistributionView(evidence.trialValues, 'probability', 18);
      expect(derivedBins.length).toBeGreaterThan(0);
      expect(oracleChartGate(evidence)).toBe('待复验');
    }
    const criticalPath = loadEvidence('critical-path-start-fs');
    expect([...new Set(criticalPath.trialValues)].sort((left, right) => left - right)).toEqual([0, 1]);
    expect(oracleChartGate(criticalPath)).toBe('待复验');
  });
});
