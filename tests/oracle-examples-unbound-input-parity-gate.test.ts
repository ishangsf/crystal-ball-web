import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const gatePath = fileURLToPath(new URL('../artifacts/oracle-examples-unbound-input-parity-gate.json', import.meta.url));
const chartGatePath = fileURLToPath(new URL('../artifacts/oracle-chart-trend-evidence-gate.json', import.meta.url));

const cases = [
  {
    recordId: 'EX-SALES-PROJECTION-GFX-002',
    fileName: 'Sales Projection.xlsx',
    referenceEvidence: 'crystal-ball-reference-sales-projection.json',
    inputInvestigation: 'sales-projection-input-contract-investigation.json',
    target: 'Model!F15',
    formula: '=C15+C15*D15',
    sha256: 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E',
    chartEvidenceId: 'EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW',
  },
  {
    recordId: 'EX-ROI-GFX-003',
    fileName: 'Return on Investment.xlsx',
    referenceEvidence: 'crystal-ball-reference-roi-irr.json',
    inputInvestigation: 'roi-input-contract-investigation.json',
    target: 'ROI Model!D15',
    formula: '=IF(ISERROR(IRR(C53:H53))=TRUE,"N/A",IRR(C53:H53))',
    sha256: 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398',
    chartEvidenceId: 'EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW',
  },
  {
    recordId: 'EX-INVENTORY-GFX-004',
    fileName: 'Inventory System.xlsx',
    referenceEvidence: 'crystal-ball-reference-inventory-weeks.json',
    inputInvestigation: 'inventory-critical-path-input-contract-investigation.json',
    target: 'Model!P6',
    formula: '=SUM(P11:P62)',
    sha256: '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83',
    chartEvidenceId: 'EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW',
  },
  {
    recordId: 'EX-CRITICAL-PATH-GFX-004',
    fileName: 'Critical Path.xlsx',
    referenceEvidence: 'crystal-ball-reference-critical-path-start-fs.json',
    inputInvestigation: 'inventory-critical-path-input-contract-investigation.json',
    target: 'Model!U4',
    formula: '=IF(T4<0.0001,1,0)',
    sha256: 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04',
    chartEvidenceId: 'EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW',
  },
] as const;

type JsonObject = Record<string, unknown>;

function load<T>(path: string): T {
  expect(existsSync(path), `missing evidence ${path}`).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function artifact(name: string) {
  return fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));
}

function workbookPath(fileName: string) {
  return `${examplesRoot}\\${fileName}`;
}

function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function splitTarget(target: string) {
  const match = /^(.*)!([A-Z]{1,3}\d+)$/i.exec(target);
  expect(match, `invalid target ${target}`).not.toBeNull();
  return { sheet: match?.[1] ?? '', address: match?.[2]?.toUpperCase() ?? '' };
}

function runEvidenceScript(script: string, output: string) {
  const processResult = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', script, '--output', output], {
    cwd: process.cwd(),
    encoding: 'utf8',
    windowsHide: true,
  });
  expect(processResult.status, `${script}: ${processResult.stderr}`).toBe(0);
  return load<JsonObject>(output);
}

function assertNoFakeIdentity(value: unknown, label: string, seen = new Set<object>()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  for (const [key, child] of Object.entries(value)) {
    if (key === 'productRunId' || key === 'productModelHash' || key === 'productRun' || key === 'productModelReplay') {
      if (key === 'productRun' || key === 'productModelReplay') expect(child, `${label}.${key}`).toBe(false);
      else expect(child, `${label}.${key}`).toBeNull();
    }
    if (key === 'oracleGolden' || key === 'oracleParity') {
      if (key === 'oracleGolden') expect(child, `${label}.${key}`).toBe(false);
      else if (child && typeof child === 'object') expect((child as JsonObject).status, `${label}.${key}.status`).toBe('blocked');
    }
    assertNoFakeIdentity(child, `${label}.${key}`, seen);
  }
}

describe('Oracle Examples 未绑定产品运行的输入与 parity 差异门禁', () => {
  it('绑定四份真实文件哈希、工作表/区域、公开字段及 Oracle 图形黄金缺口', () => {
    const gate = load<{
      schemaVersion: string;
      status: string;
      scope: {
        sourceRoot: string;
        workbooksReadOnly: boolean;
        sourceWorkbooksWritten: boolean;
        macrosExecuted: boolean;
        externalLinksUpdated: boolean;
        privateOraclePayloadRead: boolean;
        privateOraclePayloadInterpreted: boolean;
        productReplayAvailable: boolean;
        productRunId: null;
        productModelHash: null;
        productResultsAreOracleGoldenResults: boolean;
        oracleParityAllowed: boolean;
      };
      records: Array<{
        recordId: string;
        workbook: { fileName: string; path: string; sha256: string };
        publicInputContract: { worksheet: string; forecastReference: string; visibleRanges: string[]; formula: string; publicFields: string[] };
        oracleParity: { status: string; missing: string[]; differenceRootCauses: Array<{ category: string; cause: string }>; nextSteps: string[] };
        productReplay: { status: string; productRunId: null; oracleGolden: boolean };
      }>;
    }>(gatePath);
    expect(gate).toMatchObject({
      schemaVersion: '1.0.0',
      status: 'blocked',
      scope: {
        sourceRoot: examplesRoot,
        workbooksReadOnly: true,
        sourceWorkbooksWritten: false,
        macrosExecuted: false,
        externalLinksUpdated: false,
        privateOraclePayloadRead: false,
        privateOraclePayloadInterpreted: false,
        productReplayAvailable: false,
        productRunId: null,
        productModelHash: null,
        productResultsAreOracleGoldenResults: false,
        oracleParityAllowed: false,
      },
    });
    expect(gate.records).toHaveLength(cases.length);

    const chartGate = load<{ records: Array<{ referenceId: string; source: { workbookPath: string; workbookSha256: string }; forecast: string; trialValuesCount: number; oracleChartEvidence: { status: string; missing: string[]; productDerivedBinsMustNotBeLabeledOracle: boolean; productSvgMustNotBeLabeledOracle: boolean } }> }>(chartGatePath);
    for (const current of cases) {
      const record = gate.records.find((candidate) => candidate.recordId === current.recordId);
      expect(record, current.recordId).toBeDefined();
      if (!record) continue;
      expect(record.workbook).toMatchObject({ fileName: current.fileName, path: workbookPath(current.fileName), sha256: current.sha256 });
      expect(record.publicInputContract).toMatchObject({ worksheet: splitTarget(current.target).sheet, forecastReference: current.target, formula: current.formula });
      expect(record.publicInputContract.visibleRanges.length).toBeGreaterThan(0);
      expect(record.publicInputContract.publicFields).toEqual(expect.arrayContaining(['Oracle Forecast trialValues', 'Statistics fields', 'Percentiles and percentile direction']));
      expect(record.oracleParity).toMatchObject({ status: 'blocked' });
      expect(record.oracleParity.missing).toEqual(expect.arrayContaining(['Oracle Chart Bins and Chart configuration', expect.stringMatching(/^Oracle SVG/) ]));
      expect(record.oracleParity.differenceRootCauses.length).toBeGreaterThanOrEqual(3);
      expect(record.oracleParity.nextSteps.length).toBeGreaterThanOrEqual(2);
      expect(record.productReplay).toMatchObject({ status: 'not-executable', productRunId: null, oracleGolden: false });

      const livePath = workbookPath(current.fileName);
      expect(existsSync(livePath)).toBe(true);
      expect(sha256(livePath)).toBe(current.sha256);
      const imported = importXlsxForCompatibilityValidation(new Uint8Array(readFileSync(livePath)));
      const target = splitTarget(current.target);
      expect(imported.sheetCells[target.sheet]?.[target.address]?.formula).toBe(current.formula);
      expect(imported.sheetCells.CB_DATA_).toBeUndefined();
      expect(imported.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');

      const reference = load<{ source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean }; forecast: { reference: string }; runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean }; statistics: Record<string, number | string>; percentiles: Array<{ level: number; value: number }>; trialValues: number[]; execution: { completedTrials: number } }>(artifact(current.referenceEvidence));
      expect(reference.source).toMatchObject({ workbookPath: livePath, workbookSha256: current.sha256, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false });
      expect(reference.forecast.reference).toBe(current.target);
      expect(reference.runConfiguration).toMatchObject({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true });
      expect(reference.execution.completedTrials).toBe(1000);
      expect(reference.trialValues).toHaveLength(1000);
      expect(reference.trialValues.every(Number.isFinite)).toBe(true);
      expect(Object.keys(reference.statistics).length).toBeGreaterThanOrEqual(8);
      expect(reference.percentiles.length).toBeGreaterThanOrEqual(3);

      const chartRecord = chartGate.records.find((candidate) => candidate.referenceId === current.chartEvidenceId);
      expect(chartRecord, `${current.recordId} chart gate`).toBeDefined();
      expect(chartRecord).toMatchObject({
        source: { workbookPath: livePath, workbookSha256: current.sha256 },
        forecast: current.target,
        trialValuesCount: 1000,
        oracleChartEvidence: {
          status: 'available',
          productDerivedBinsMustNotBeLabeledOracle: true,
          productSvgMustNotBeLabeledOracle: true,
        },
      });
      expect(chartRecord?.oracleChartEvidence.missing).toEqual([]);
    }
    assertNoFakeIdentity(gate, 'aggregate gate');
  });

  it('三个输入合同脚本可在临时输出中重复生成 blocked 证据，并保持私有载荷隔离', () => {
    const directory = mkdtempSync(join(tmpdir(), 'oracle-examples-unbound-gate-'));
    try {
      const sales = runEvidenceScript('scripts/build-sales-projection-input-contract-evidence.ts', join(directory, 'sales.json'));
      const roi = runEvidenceScript('scripts/build-roi-input-contract-evidence.ts', join(directory, 'roi.json'));
      const inventoryCritical = runEvidenceScript('scripts/build-inventory-critical-path-contract-evidence.ts', join(directory, 'inventory-critical.json'));
      expect(sales).toMatchObject({
        status: 'blocked',
        scope: { privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false, sourceWorkbookWritten: false },
        publicTrialInputAccess: { availableReferenceCount: 0, unavailableReferenceCount: 12 },
        productReplayMaterial: { status: 'not-executable' },
      });
      expect((sales.publicTrialInputAccess as JsonObject).conclusion).toContain('未取得 Sales Projection 逐试验假设值');
      expect(roi).toMatchObject({
        status: 'blocked',
        scope: { privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false, workbookWritten: false },
        sourceBinding: { hashMatchesReference: true, sourceReadOnly: true },
      });
      expect((roi.blockers as Array<JsonObject>).map((item) => item.id)).toEqual(expect.arrayContaining(['ROI-INPUT-001', 'ROI-ALG-001', 'ROI-ALG-002', 'ROI-LINEAGE-001']));
      expect(inventoryCritical).toMatchObject({ status: 'blocked', records: expect.arrayContaining([
        expect.objectContaining({ recordId: 'EX-INVENTORY-GFX-004', status: 'blocked', readOnlyOracleRecognition: expect.objectContaining({ privatePayloadRead: false, privatePayloadInterpreted: false }) }),
        expect.objectContaining({ recordId: 'EX-CRITICAL-PATH-GFX-004', status: 'blocked', readOnlyOracleRecognition: expect.objectContaining({ privatePayloadRead: false, privatePayloadInterpreted: false }) }),
      ]) });
      for (const record of inventoryCritical.records as Array<JsonObject>) {
        expect(record.productReplayMaterial).toMatchObject({ status: 'not-executable' });
        expect(record.productReplayMaterial).toMatchObject({ missing: expect.arrayContaining(['逐试验输入数据流', '相关性系数/分组/顺序合同', 'Oracle 随机数生成器与抽样顺序合同']) });
        if (record.recordId === 'EX-INVENTORY-GFX-004') {
          expect((record.productReplayMaterial as JsonObject).missing).not.toContain('Inventory 公开对象类型 ID');
        } else {
          expect((record.productReplayMaterial as JsonObject).missing).not.toContain('各假设的分布类型与参数合同');
        }
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('产品运行与 Oracle 黄金缺失时，差异状态和解决方案必须显式保留', () => {
    const gate = load<{ records: Array<{ recordId: string; oracleParity: { status: string; differenceRootCauses: Array<{ category: string; cause: string }>; nextSteps: string[] }; productReplay: { productRunId: null; oracleGolden: boolean } }>; blockers: Array<{ id: string; category: string; message: string }> }>(gatePath);
    expect(gate.blockers.map((blocker) => blocker.id)).toEqual(expect.arrayContaining(['EXAMPLES-INPUT-001', 'EXAMPLES-LINEAGE-001', 'EXAMPLES-RENDER-001', 'EXAMPLES-PARITY-001']));
    for (const record of gate.records) {
      expect(record.oracleParity.status).toBe('blocked');
      expect(record.oracleParity.differenceRootCauses.map((item) => item.category)).toEqual(expect.arrayContaining(['INPUT', 'ALG/STAT', 'LINEAGE', 'RENDER']));
      expect(record.oracleParity.nextSteps.join('\n')).toMatch(/runId|Chart Bins|SVG|逐试验|correlation|相关性/);
      expect(record.productReplay).toMatchObject({ productRunId: null, oracleGolden: false });
    }
  });
});
