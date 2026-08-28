import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type GfxEvidence = {
  status: string;
  differenceCategory: string | null;
  input: { requestedBins: number; trials: number; seed: number; percentileDirection: string };
  lineage: { product: { runId: string; modelHash: string; completedTrials: number; calculationErrors: number } };
  comparisons: Array<{ comparisonId: string; functionId: string; status: string; metrics?: unknown }>;
  rendering: {
    status: string;
    referenceChartBinsCaptured: boolean;
    referenceSvgCaptured: boolean;
    productSvgSnapshotCaptured: boolean;
    productSvgSnapshot?: {
      manifestPath: string;
      sourceTrialStream: string;
      lineage: { runId: string; modelHash: string; resultVersion: string; engineVersion: string; seed: number; requestedTrials: number; completedTrials: number; calculationErrors: number };
      snapshots: Array<{
        view: string;
        path: string;
        sha256: string;
        elementCounts: { rect: number; polyline: number; path: number; text: number };
        data: { totalTrials: number; displayedTrials: number; belowRangeCount: number; aboveRangeCount: number; binCount: number };
      }>;
    };
    derivedDataComparisonComplete: boolean;
    productSelfConsistencyComplete: boolean;
  };
  streamAlignment: { status: string; interpretation: string; oracleSequence: { exactMatchCount: number; comparedCount: number; maxAbsoluteDifference: number } | null };
  productSelfConsistency: { status: string; diagnostic: string };
  safety: { workbookReadOnly: boolean; macrosExecuted: boolean; workbookWritten: boolean; privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean };
};

const evidencePath = fileURLToPath(new URL('../artifacts/cell-phone-gfx-evidence.json', import.meta.url));
const enabled = existsSync(evidencePath);

describe('Cell Phone GFX structured evidence', () => {
  it.skipIf(!enabled)('保留真实谱系、差异状态和官方图形证据缺口', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as GfxEvidence;
    const ids = evidence.comparisons.map((item) => item.comparisonId);

    expect(evidence.status).toBe('有差异');
    expect(evidence.differenceCategory).toContain('ALG');
    expect(evidence.input.requestedBins).toBe(18);
    expect(evidence.input.trials).toBe(1000);
    expect(evidence.input.seed).toBe(999);
    expect(evidence.input.percentileDirection).toBe('below');
    expect(ids).toEqual([
      'EX-CELL-PHONE-GFX-001-BINS',
      'EX-CELL-PHONE-GFX-001-CUMULATIVE',
      'EX-CELL-PHONE-GFX-003-STATISTICS',
    ]);
    expect(evidence.comparisons.every((item) => item.status === '有差异')).toBe(true);
    expect(evidence.lineage.product.runId).toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(evidence.lineage.product.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(evidence.lineage.product.completedTrials).toBe(1000);
    expect(evidence.lineage.product.calculationErrors).toBe(0);
    expect(evidence.rendering.status).toBe('待复验');
    expect(evidence.rendering.referenceChartBinsCaptured).toBe(false);
    expect(evidence.rendering.referenceSvgCaptured).toBe(false);
    expect(evidence.rendering.derivedDataComparisonComplete).toBe(false);
    expect(evidence.rendering.productSelfConsistencyComplete).toBe(true);
    expect(evidence.streamAlignment.status).toBe('未对齐');
    expect(evidence.streamAlignment.oracleSequence).toMatchObject({ exactMatchCount: 0, comparedCount: 1000 });
    expect(evidence.streamAlignment.interpretation).toContain('不能单独归因于 BIN 或 RENDER');
    expect(evidence.productSelfConsistency.status).toBe('已通过');
    expect(evidence.productSelfConsistency.diagnostic).toContain('productRun.trialValues');
    expect(evidence.rendering.productSvgSnapshotCaptured).toBe(true);
    const productSnapshot = evidence.rendering.productSvgSnapshot;
    expect(productSnapshot).toBeDefined();
    expect(productSnapshot?.sourceTrialStream).toBe('productRun.trialValues');
    expect(productSnapshot?.lineage.runId).toBe(evidence.lineage.product.runId);
    expect(productSnapshot?.lineage.modelHash).toBe(evidence.lineage.product.modelHash);
    expect(productSnapshot?.snapshots.map((item) => item.view)).toEqual([
      'frequency',
      'probability',
      'cumulative',
      'reverse-cumulative',
    ]);
    for (const snapshot of productSnapshot?.snapshots ?? []) {
      expect(existsSync(snapshot.path), `[RENDER] SVG snapshot exists: ${snapshot.view}`).toBe(true);
      const markup = readFileSync(snapshot.path, 'utf8');
      expect(createHash('sha256').update(markup, 'utf8').digest('hex')).toBe(snapshot.sha256);
      expect(markup).toContain(`data-run-id="${evidence.lineage.product.runId}"`);
      expect(markup).toContain(`data-model-hash="${evidence.lineage.product.modelHash}"`);
      expect(snapshot.data.totalTrials).toBe(1000);
      expect(snapshot.data.binCount).toBe(18);
      expect(snapshot.elementCounts.path).toBe(2);
      expect(snapshot.elementCounts.text).toBe(2);
      if (snapshot.view === 'cumulative' || snapshot.view === 'reverse-cumulative') {
        expect(snapshot.elementCounts.polyline).toBe(1);
      } else {
        expect(snapshot.elementCounts.rect).toBe(18);
      }
    }
    expect(evidence.safety.workbookReadOnly).toBe(true);
    expect(evidence.safety.macrosExecuted).toBe(false);
    expect(evidence.safety.workbookWritten).toBe(false);
    expect(evidence.safety.privateOraclePayloadRead).toBe(false);
    expect(evidence.safety.privateOraclePayloadInterpreted).toBe(false);
  });
});
