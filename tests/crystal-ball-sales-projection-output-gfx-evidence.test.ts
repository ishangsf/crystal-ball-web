import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Comparison = {
  actual: number | null;
  expected: number;
  difference: number | null;
  tolerance: number;
  matched: boolean;
};

type Evidence = {
  status: string;
  source: {
    evidenceId: string;
    forecast: { reference: string };
    runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
    percentileDirection: string;
    trialValueCount: number;
  };
  interpretation: {
    evidenceProvenance: string;
    productModelReplay: boolean;
    productRunId: string | null;
    oracleChartBinsCaptured: boolean;
    oracleSvgCaptured: boolean;
    conclusion: string;
  };
  statistics: Record<string, Comparison>;
  percentiles: Record<string, Comparison>;
  snapshots: Array<{
    view: string;
    path: string;
    sha256: string;
    rootAttributes: Record<string, string>;
    elementCounts: { rect: number; polyline: number; path: number; text: number };
    display: {
      totalCount: number;
      displayedCount: number;
      belowRangeCount: number;
      aboveRangeCount: number;
      requestedBins: number;
      actualBins: number;
    };
    directionContract: {
      monotonic: boolean;
      complementMaximumDifference: number;
      initialValue: number | null;
      terminalValue: number | null;
    };
    bins: Array<{
      count: number;
      probability: number;
      value: number;
      cumulativeProbability: number;
      reverseCumulativeProbability: number;
    }>;
  }>;
  safety: {
    workbookReadOnly: boolean;
    macrosExecuted: boolean;
    workbookWritten: boolean;
    privateOraclePayloadRead: boolean;
    privateOraclePayloadInterpreted: boolean;
  };
  blockers: string[];
};

const evidencePath = fileURLToPath(new URL('../artifacts/sales-projection-output-sequence-gfx-evidence.json', import.meta.url));
const enabled = existsSync(evidencePath);

function loadEvidence() {
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
}

describe('Sales Projection 官方 Forecast 输出序列的 GFX 语义证据', () => {
  it.skipIf(!enabled)('匹配公开 Statistics/Percentiles，但不伪装成产品模型重算或 Oracle 图形黄金', () => {
    const evidence = loadEvidence();

    expect(evidence.status).toBe('passed-output-sequence-contract-not-oracle-chart-gold');
    expect(evidence.source).toMatchObject({
      evidenceId: 'EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW',
      forecast: { reference: 'Model!F15' },
      runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true },
      percentileDirection: 'below',
      trialValueCount: 1000,
    });
    expect(Object.values(evidence.statistics).every((comparison) => comparison.matched)).toBe(true);
    expect(Object.values(evidence.percentiles).every((comparison) => comparison.matched)).toBe(true);
    expect(Object.keys(evidence.percentiles)).toEqual(['p0', 'p1', 'p5', 'p10', 'p25', 'p50', 'p75', 'p90', 'p95', 'p99', 'p100']);
    expect(evidence.interpretation).toMatchObject({
      evidenceProvenance: 'product-derived',
      productModelReplay: false,
      productRunId: null,
      oracleChartBinsCaptured: false,
      oracleSvgCaptured: false,
    });
    expect(evidence.interpretation.conclusion).toContain('不构成 Oracle Chart Bins 或 SVG 黄金');
    expect(evidence.blockers.join(' ')).toContain('Oracle RNG');
  });

  it.skipIf(!enabled)('四个快照保持完整分母、尾部守恒、方向和有限几何', () => {
    const evidence = loadEvidence();

    expect(evidence.snapshots.map((snapshot) => snapshot.view)).toEqual([
      'frequency',
      'probability',
      'cumulative',
      'reverse-cumulative',
    ]);
    for (const snapshot of evidence.snapshots) {
      expect(snapshot.display.totalCount).toBe(1000);
      expect(snapshot.display.displayedCount + snapshot.display.belowRangeCount + snapshot.display.aboveRangeCount).toBe(1000);
      expect(snapshot.display.requestedBins).toBe(18);
      expect(snapshot.display.actualBins).toBe(18);
      expect(snapshot.bins.reduce((total, bin) => total + bin.count, 0)).toBe(snapshot.display.displayedCount);
      expect(snapshot.bins.reduce((total, bin) => total + bin.probability, 0)).toBeCloseTo(snapshot.display.displayedCount / 1000, 12);
      expect(snapshot.bins.every((bin) => [
        bin.count,
        bin.probability,
        bin.value,
        bin.cumulativeProbability,
        bin.reverseCumulativeProbability,
      ].every(Number.isFinite))).toBe(true);
      expect(snapshot.directionContract.monotonic).toBe(true);
      expect(snapshot.directionContract.complementMaximumDifference).toBeLessThanOrEqual(1e-12);
      expect(snapshot.rootAttributes).toMatchObject({
        'data-evidence-source': 'oracle-reference-forecast-trial-values',
        'data-evidence-provenance': 'product-derived',
        'data-oracle-chart-bins-golden': 'missing',
        'data-oracle-svg-golden': 'missing',
        'data-product-model-replay': 'false',
        'data-seed': '999',
        'data-requested-trials': '1000',
        'data-completed-trials': '1000',
      });
      expect(existsSync(snapshot.path)).toBe(true);
      const markup = readFileSync(snapshot.path, 'utf8');
      expect(createHash('sha256').update(markup, 'utf8').digest('hex')).toBe(snapshot.sha256);
      expect(markup).toContain('data-evidence-provenance="product-derived"');
      expect(markup).not.toContain('NaN');
      expect(markup).not.toContain('Infinity');
      expect(snapshot.elementCounts.path).toBe(2);
      expect(snapshot.elementCounts.text).toBe(2);
      if (snapshot.view === 'cumulative' || snapshot.view === 'reverse-cumulative') expect(snapshot.elementCounts.polyline).toBe(1);
      else expect(snapshot.elementCounts.rect).toBe(18);
    }
  });

  it.skipIf(!enabled)('安全边界保持只读、禁宏且不读取私有载荷', () => {
    const evidence = loadEvidence();
    expect(evidence.safety).toEqual({
      workbookReadOnly: true,
      macrosExecuted: false,
      workbookWritten: false,
      externalLinksUpdated: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    });
  });
});
