import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type ChartGateRecord = {
  referenceId: string;
  forecast: string;
  trialValuesCount: number;
  productDerivedEvidenceAllowed: boolean;
  oracleChartEvidence: {
    status: string;
    missing: string[];
    structuredReference?: { productModelReplay?: boolean; productRunId?: string | null; browserRgbaPixelParityProven?: boolean; sameSequenceRendererConformance?: string } | null;
    productDerivedBinsMustNotBeLabeledOracle: boolean;
    productSvgMustNotBeLabeledOracle: boolean;
  };
  nextVerification: string;
};

type ChartGate = {
  status: string;
  recordCount: number;
  blockedCount: number;
  policy: {
    oracleChartEvidenceRequired: boolean;
    productDerivedBinsAreNotOracleGold: boolean;
    productSvgIsNotOracleGold: boolean;
    privateOraclePayloadRead: boolean;
    macrosExecuted: boolean;
    workbookWritten: boolean;
  };
  records: ChartGateRecord[];
};

type Comparison = {
  functionId: string;
  status: string;
  actual: string;
  openItems: string[];
};

type ComparisonRecord = {
  status: string;
  referenceRun: { evidenceId?: string };
  comparisons: Comparison[];
};

type ComparisonArtifact = {
  statusEnum: string[];
  records: ComparisonRecord[];
};

type CellPhoneGfxEvidence = {
  rendering: {
    status: string;
    referenceChartBinsCaptured: boolean;
    referenceSvgCaptured: boolean;
    derivedDataComparisonComplete: boolean;
    productSelfConsistencyComplete: boolean;
    productSvgSnapshotCaptured: boolean;
  };
  productSelfConsistency: { status: string };
};

const chartGatePath = fileURLToPath(new URL('../artifacts/oracle-chart-trend-evidence-gate.json', import.meta.url));
const comparisonPath = fileURLToPath(new URL('../artifacts/oracle-examples-comparison.json', import.meta.url));
const cellPhoneGfxPath = fileURLToPath(new URL('../artifacts/cell-phone-gfx-evidence.json', import.meta.url));
const enabled = existsSync(chartGatePath) && existsSync(comparisonPath) && existsSync(cellPhoneGfxPath);

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

describe('Oracle Chart Bins/SVG 黄金缺失门禁', () => {
  it.skipIf(!enabled)('五份 Oracle native 图形证据均 available，但产品输入/RNG/browser parity 仍待复验', () => {
    const gate = load<ChartGate>(chartGatePath);
    const comparisonArtifact = load<ComparisonArtifact>(comparisonPath);
    const cellPhoneGfx = load<CellPhoneGfxEvidence>(cellPhoneGfxPath);

    expect(comparisonArtifact.statusEnum).toEqual(['未开始', '进行中', '有差异', '待复验', '已通过']);
    expect(gate).toMatchObject({ status: '待复验', recordCount: 5, blockedCount: 0 });
    expect(gate.policy).toEqual({
      oracleChartEvidenceRequired: true,
      productDerivedBinsAreNotOracleGold: true,
      productSvgIsNotOracleGold: true,
      privateOraclePayloadRead: false,
      macrosExecuted: false,
      workbookWritten: false,
    });
    expect(gate.records).toHaveLength(gate.recordCount);

    for (const record of gate.records) {
      expect(record.trialValuesCount, `[LINEAGE] ${record.referenceId}`).toBe(1000);
      expect(record.productDerivedEvidenceAllowed).toBe(true);
      const isCellPhone = record.referenceId === 'EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW';
      const isSales = record.referenceId === 'EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW';
      const isRoi = record.referenceId === 'EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW';
      const isInventory = record.referenceId === 'EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW';
      const available = isCellPhone || isSales || isRoi || isInventory || record.referenceId === 'EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW';
      expect(record.oracleChartEvidence).toMatchObject({
        status: available ? 'available' : 'blocked',
        missing: available ? [] : [
          'Oracle Chart 配置或结构',
          'Oracle Chart Bins 逐箱数据',
          'Oracle 图形 SVG/快照',
        ],
        productDerivedBinsMustNotBeLabeledOracle: true,
        productSvgMustNotBeLabeledOracle: true,
      });
      if (available) expect(record.nextVerification).toMatch(/稳定内容裁剪|逐值审计/);
      else expect(record.nextVerification).toMatch(/只读|不得写回|写入副作用/);
      if (isSales) {
        expect(record.oracleChartEvidence.structuredReference).toMatchObject({
          productModelReplay: false,
          productRunId: null,
          browserRgbaPixelParityProven: false,
          sameSequenceRendererConformance: 'artifacts/sales-projection-oracle-sequence-renderer-conformance.json',
        });
        expect(record.nextVerification).toMatch(/产品模型\/RNG.*浏览器 RGBA.*独立阻塞/);
      }
      if (isRoi) {
        expect(record.oracleChartEvidence.structuredReference).toMatchObject({
          productModelReplay: false,
          productRunId: null,
          browserRgbaPixelParityProven: false,
          sameSequenceRendererConformance: 'artifacts/roi-irr-oracle-sequence-renderer-conformance.json',
        });
        expect(record.nextVerification).toMatch(/产品模型\/RNG.*浏览器 RGBA.*独立阻塞/);
      }

      const comparisonRecord = comparisonArtifact.records.find((candidate) => candidate.referenceRun.evidenceId === record.referenceId);
      expect(comparisonRecord, `[GFX] missing comparison record for ${record.referenceId}`).toBeDefined();
      expect(comparisonRecord?.status, `[GFX] record remains blocked for ${record.referenceId}`).not.toBe('已通过');
      const gfxComparisons = comparisonRecord?.comparisons.filter((comparison) => /^GFX-00[1-5]$/.test(comparison.functionId)) ?? [];
      expect(gfxComparisons.length, `[GFX] comparisons exist for ${record.referenceId}`).toBeGreaterThan(0);
      for (const comparison of gfxComparisons) {
        expect(comparison.status, `[GFX] ${record.referenceId}:${comparison.functionId}`).not.toBe('已通过');
        const narrative = [comparison.actual, ...comparison.openItems].join('\n');
        expect(narrative, `[GFX] ${record.referenceId}:${comparison.functionId} preserves an unresolved Oracle chart gap`)
          .toMatch(/未绑定|未完成|尚未|待复验|有差异/);
      }
    }

    expect(cellPhoneGfx.productSelfConsistency).toMatchObject({ status: '已通过' });
    expect(cellPhoneGfx.rendering).toMatchObject({
      productSelfConsistencyComplete: true,
      productSvgSnapshotCaptured: true,
    });
  });
});
