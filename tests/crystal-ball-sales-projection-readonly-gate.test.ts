import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSalesProjectionComparisonEvidence } from '../scripts/compare-example-product';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Sales Projection.xlsx';
const referencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const investigationPath = fileURLToPath(new URL('../artifacts/sales-projection-input-contract-investigation.json', import.meta.url));
const publicTrialEvidencePath = fileURLToPath(new URL('../artifacts/sales-projection-public-trial-input-evidence.json', import.meta.url));
const expectedHash = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';

type Investigation = {
  status: string;
  scope: {
    sourceWorkbookWritten: boolean;
    privateOraclePayloadRead: boolean;
    privateOraclePayloadInterpreted: boolean;
  };
  productReplayMaterial: { status: string; missing: string[] };
};

function auditAutonomousComparison(comparison: any): void {
  if (comparison.status !== '有差异' || comparison.differenceCategory !== 'RNG'
    || JSON.stringify(comparison.differenceCategories) !== JSON.stringify(['RNG', 'CORR'])) throw new Error('自主基线不得升级 parity。');
  const run = comparison.productRun;
  if (run.status !== 'completed' || !/^run-/.test(run.runId) || !/^run-/.test(run.repeatRunId)
    || !/^fnv1a64:[0-9a-f]{16}$/.test(run.modelHash) || run.completedTrials !== 1000 || run.calculationErrors !== 0) throw new Error('自主产品谱系无效。');
  if (run.trialIndexes.some((value: number, index: number) => value !== index)
    || run.trialValues.length !== 1000 || !run.trialValues.every(Number.isFinite)) throw new Error('自主产品逐试验序列无效。');
  if (!run.repeat.trialValuesIdentical || !run.repeat.assumptionSequencesIdentical) throw new Error('自主 A/B 重复性无效。');
  if (comparison.contracts.visibleFormulaReplay.status !== 'ready' || comparison.contracts.visibleFormulaReplay.exactMatchCount !== 1000
    || comparison.contracts.correlation.status !== 'blocked-public-api-noncoefficient-values' || comparison.contracts.correlation.coefficientParity
    || comparison.contracts.autonomousRng.status !== 'independent-product-baseline' || comparison.contracts.autonomousRng.oracleParity
    || comparison.contracts.autonomousRng.oracleRuntimeDependency) throw new Error('公开公式/CORR/RNG 边界无效。');
  if (comparison.differences.sequence.exactMatchCount !== 0 || comparison.differences.sequence.differentCount !== 1000) throw new Error('Oracle 差异必须如实保留。');
  if (/external-sequence/i.test(JSON.stringify(run))) throw new Error('不得用 Oracle external-sequence 冒充自主运行。');
}

describe('Sales Projection 只读导入与产品重放门禁', () => {
  it('真实示例保持只读隔离，公开输入可公式重放且自主基线如实记录 RNG/CORR 差异', () => {
    // This is an acceptance gate for the installed Oracle Examples corpus;
    // absence is a setup failure, not a reason to skip the contract.
    expect(existsSync(workbookPath)).toBe(true);
    expect(existsSync(referencePath)).toBe(true);
    expect(existsSync(investigationPath)).toBe(true);
    expect(existsSync(publicTrialEvidencePath)).toBe(true);

    const bytes = new Uint8Array(readFileSync(workbookPath));
    const hash = createHash('sha256').update(bytes).digest('hex').toUpperCase();
    expect(hash).toBe(expectedHash);

    const workbook = importXlsxForCompatibilityValidation(bytes);
    expect(workbook.sheets).toEqual(['Description', 'Model']);
    expect(workbook.activeSheet).toBe('Model');
    expect(workbook.sheets).not.toContain('CB_DATA_');
    expect(workbook.sheetCells.CB_DATA_).toBeUndefined();
    expect(workbook.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');

    const cachedTarget = workbook.sheetCells.Model?.F15;
    expect(cachedTarget).toMatchObject({ formula: '=C15+C15*D15', value: 19899925.165339798 });
    const recalculated = recalculateWorkbookCells(workbook.sheetCells, { definedNames: workbook.definedNames });
    expect(recalculated.diagnostics).toEqual([]);
    expect(recalculated.sheetCells.Model?.F15?.value).toBe(cachedTarget?.value);

    const expectedGrowth = [0.03, 0.025, 0.035, 0.035, 0.03, 0.04, 0.045, 0.055, 0.045, 0.05, 0.055, 0.055];
    const expectedStandardDeviation = [0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.03, 0.03, 0.03, 0.03, 0.04];
    expectedGrowth.forEach((value, index) => {
      const row = index + 4;
      expect(workbook.sheetCells.Model?.[`D${row}`]?.value).toBe(value);
      expect(workbook.sheetCells.Model?.[`E${row}`]?.value).toBe(expectedStandardDeviation[index]);
    });

    const recognition = recognizeOracleCbWorkbook(bytes);
    expect(recognition).toMatchObject({
      recognized: true,
      hiddenDataSheet: 'CB_DATA_',
      objectReferences: expect.any(Array),
      correlationReferences: expect.any(Array),
    });

    const investigation = JSON.parse(readFileSync(investigationPath, 'utf8')) as Investigation;
    expect(investigation).toMatchObject({
      status: 'blocked',
      scope: { sourceWorkbookWritten: false, privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false },
      productReplayMaterial: { status: 'not-executable' },
    });
    const publicTrialEvidence = JSON.parse(readFileSync(publicTrialEvidencePath, 'utf8')) as any;
    expect(publicTrialEvidence).toMatchObject({
      status: 'captured-public-trial-sequences',
      sources: { workbookSha256: expectedHash },
      formulaReplay: { status: 'ready', exactMatchCount: 1000, replayedTrialCount: 1000, missing: [] },
      correlationContract: { status: 'blocked-public-api-noncoefficient-values' },
      autonomousRngAlgorithm: { status: 'unresolved' },
    });

    const comparison = buildSalesProjectionComparisonEvidence(referencePath);
    expect(comparison).toMatchObject({
      status: '有差异',
      differenceCategory: 'RNG',
      differenceCategories: ['RNG', 'CORR'],
      productRun: { status: 'completed', runId: 'run-821a50c4d9f9d60f-0003', repeatRunId: 'run-821a4dc4d9f9d0f6-0004', modelHash: 'fnv1a64:0e3a9f53a1c4f5d8' },
    });
    auditAutonomousComparison(comparison);
    const promoted = structuredClone(comparison); promoted.status = '已通过';
    expect(() => auditAutonomousComparison(promoted)).toThrow(/parity/);
    const rng = structuredClone(comparison); rng.contracts.autonomousRng.oracleParity = true;
    expect(() => auditAutonomousComparison(rng)).toThrow(/CORR\/RNG/);
    const external = structuredClone(comparison); external.productRun.executionMode = 'external-sequence';
    expect(() => auditAutonomousComparison(external)).toThrow(/external-sequence/);
  });
});
