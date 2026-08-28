import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type GateRecord = {
  recordId: string;
  example: string;
  sourcePath: string;
  sourceWorkbookSha256: string;
  reference: {
    status: string;
    evidence: string;
    evidenceId: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    percentileDirection: string;
  };
  inputContract: { evidence: string; status: string; productReplayMaterial: string; missing: string[]; blockerIds: string[] };
  chartEvidence: { referenceId: string; status: string; missing: string[]; productDerivedMayBeOracleGold: boolean };
  productRun: { status: string; runId: string | null; modelHash: string | null; productModelReplay: boolean; productDerivedMayBeOracleGold: boolean; reason: string };
  recovery: { input: string; chart: string; comparison: string };
  safety: { sourceWorkbookReadOnly: boolean; sourceWorkbookWritten: boolean; sourceWorkbookMacrosDisabled: boolean; externalLinksUpdated: boolean; privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean; vbaExecuted: boolean };
};

type Gate = {
  status: string;
  policy: { oracleReferenceMayExistWithoutProductRun: boolean; productRunRequiredForComparison: boolean; productDerivedEvidenceIsNotOracleGold: boolean; privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean; macrosExecuted: boolean; workbookWritten: boolean };
  records: GateRecord[];
};

type ComparisonRecord = {
  recordId: string;
  status: string;
  referenceRun: { status: string; evidence: string; evidenceId: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; percentileDirection: string; workbookSha256: string };
  productRun?: unknown;
  comparisons: Array<{ status: string; actual: string; openItems: string[]; nextAction: string }>;
};

type ComparisonManifest = { records: ComparisonRecord[] };
type ChartGate = { status: string; records: Array<{ referenceId: string; source: { workbookPath: string; workbookSha256: string }; oracleChartEvidence: { status: string; missing: string[]; productDerivedBinsMustNotBeLabeledOracle: boolean; productSvgMustNotBeLabeledOracle: boolean } }> };
type PublicReference = { evidenceId: string; source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean }; forecast: { reference: string }; runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean }; percentileDirection: string; trialValues: number[]; execution: { completedTrials: number } };
type Investigation = { status: string; productReplayMaterial?: { status: string; missing: string[]; prohibition: string }; blockers?: Array<{ id: string; category?: string; evidence?: string }>; nextVerification?: { requiredEvidence?: string } | string; records?: Array<{ recordId: string; status: string; productReplayMaterial: { status: string; missing: string[]; prohibition: string }; sourceBinding: { workbookPath: string; workbookSha256: string; referenceWorkbookSha256: string; readOnly: boolean; macrosDisabled: boolean; externalLinksUpdated: boolean }; readOnlyOracleRecognition: { privatePayloadRead: boolean; privatePayloadInterpreted: boolean; macrosExecuted: boolean; workbookWritten: boolean } }> };

const gatePath = fileURLToPath(new URL('../artifacts/oracle-examples-product-run-input-gate.json', import.meta.url));
const comparisonPath = fileURLToPath(new URL('../artifacts/oracle-examples-comparison.json', import.meta.url));
const chartGatePath = fileURLToPath(new URL('../artifacts/oracle-chart-trend-evidence-gate.json', import.meta.url));
const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const expected = [
  { recordId: 'EX-ROI-GFX-003', workbook: 'Return on Investment.xlsx', referenceEvidence: 'artifacts/crystal-ball-reference-roi-irr.json', evidenceId: 'EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW', forecast: 'ROI Model!D15', hash: 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398', inputEvidence: 'artifacts/roi-input-contract-investigation.json', comparisonIds: ['EX-ROI-GFX-002-DIRECTION', 'EX-ROI-GFX-003-STATISTICS'] },
  { recordId: 'EX-INVENTORY-GFX-004', workbook: 'Inventory System.xlsx', referenceEvidence: 'artifacts/crystal-ball-reference-inventory-weeks.json', evidenceId: 'EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW', forecast: 'Model!P6', hash: '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83', inputEvidence: 'artifacts/inventory-critical-path-input-contract-investigation.json', comparisonIds: ['EX-INVENTORY-GFX-001-BINS', 'EX-INVENTORY-GFX-004-TREND'] },
  { recordId: 'EX-CRITICAL-PATH-GFX-004', workbook: 'Critical Path.xlsx', referenceEvidence: 'artifacts/crystal-ball-reference-critical-path-start-fs.json', evidenceId: 'EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW', forecast: 'Model!U4', hash: 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04', inputEvidence: 'artifacts/inventory-critical-path-input-contract-investigation.json', comparisonIds: ['EX-CRITICAL-PATH-GFX-004-TREND'] },
] as const;

describe('Oracle Examples ROI/Inventory/Critical Path productRun 隔离门禁', () => {
  it('三份公开参考与当前 Oracle 文件哈希、只读安全边界和运行配置一致', () => {
    const gate = load<Gate>(gatePath);
    expect(gate.status).toBe('blocked');
    expect(gate.records).toHaveLength(expected.length);
    expect(gate.policy).toEqual({
      oracleReferenceMayExistWithoutProductRun: true,
      productRunRequiredForComparison: true,
      productDerivedEvidenceIsNotOracleGold: true,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
      macrosExecuted: false,
      workbookWritten: false,
    });

    for (const item of expected) {
      const record = gate.records.find((candidate) => candidate.recordId === item.recordId);
      expect(record).toBeDefined();
      if (!record) continue;
      const workbookPath = `${examplesRoot}\\${item.workbook}`;
      const reference = load<PublicReference>(fileURLToPath(new URL(`../${item.referenceEvidence}`, import.meta.url)));
      expect(existsSync(workbookPath)).toBe(true);
      if (existsSync(workbookPath)) expect(createHash('sha256').update(readFileSync(workbookPath)).digest('hex').toUpperCase()).toBe(item.hash);
      expect(reference).toMatchObject({
        evidenceId: item.evidenceId,
        source: { workbookPath, workbookSha256: item.hash, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false },
        forecast: { reference: item.forecast },
        runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true },
        percentileDirection: 'below',
        execution: { completedTrials: 1000 },
      });
      expect(reference.trialValues).toHaveLength(1000);
      expect(reference.trialValues.every(Number.isFinite)).toBe(true);
      expect(record).toMatchObject({
        example: item.workbook,
        sourcePath: workbookPath,
        sourceWorkbookSha256: item.hash,
        reference: { status: 'captured', evidence: item.referenceEvidence, evidenceId: item.evidenceId, forecastReference: item.forecast, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below' },
        inputContract: { evidence: item.inputEvidence, status: 'blocked', productReplayMaterial: 'not-executable' },
        productRun: { status: 'blocked', runId: null, modelHash: null, productModelReplay: false, productDerivedMayBeOracleGold: false },
        safety: { sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, sourceWorkbookMacrosDisabled: true, externalLinksUpdated: false, privateOraclePayloadRead: false, privateOraclePayloadInterpreted: false, vbaExecuted: false },
      });
      expect(record.chartEvidence).toMatchObject({ status: 'blocked', referenceId: item.evidenceId, missing: ['Oracle Chart 配置或结构', 'Oracle Chart Bins 逐箱数据', 'Oracle 图形 SVG/快照'], productDerivedMayBeOracleGold: false });
      expect(record.recovery.input).toMatch(/取得|受支持/);
      expect(record.recovery.chart).toMatch(/Chart|SVG/);
      expect(record.recovery.comparison).toMatch(/两次|runId|modelHash/);
    }
  });

  it('中心对比表没有 productRun、所有对应比较仍待复验且不允许用产品自洽证据升级', () => {
    const manifest = load<ComparisonManifest>(comparisonPath);
    const chartGate = load<ChartGate>(chartGatePath);

    for (const item of expected) {
      const comparison = manifest.records.find((record) => record.recordId === item.recordId);
      expect(comparison, `${item.recordId} manifest record`).toBeDefined();
      if (!comparison) continue;
      expect(comparison.status).toBe('待复验');
      expect(comparison.productRun).toBeUndefined();
      expect(comparison.referenceRun).toMatchObject({ evidence: item.referenceEvidence, evidenceId: item.evidenceId, forecastReference: item.forecast, workbookSha256: item.hash, trials: 1000, seed: 999, samplingMethod: 'monte-carlo' });
      expect(comparison.comparisons.map((entry) => entry.comparisonId)).toEqual(item.comparisonIds);
      expect(comparison.comparisons.every((entry) => entry.status === '待复验')).toBe(true);
      for (const entry of comparison.comparisons) {
        const text = [entry.actual, ...entry.openItems, entry.nextAction].join('\n');
        expect(text, entry.comparisonId).toMatch(/未绑定|尚未|待复验|阻塞/);
        expect(text, entry.comparisonId).toContain('runId');
      }

      const chart = chartGate.records.find((entry) => entry.referenceId === item.evidenceId);
      expect(chart, `${item.evidenceId} chart record`).toBeDefined();
      expect(chart?.oracleChartEvidence).toMatchObject({ status: 'available', missing: [], productDerivedBinsMustNotBeLabeledOracle: true, productSvgMustNotBeLabeledOracle: true });
    }
  });

  it('输入调查与恢复条件逐条保留缺口：不读取私有载荷、不猜分布、不生成伪 productRun', () => {
    const gate = load<Gate>(gatePath);
    const cache = new Map<string, Investigation>();
    for (const item of expected) {
      if (!cache.has(item.inputEvidence)) cache.set(item.inputEvidence, load<Investigation>(fileURLToPath(new URL(`../${item.inputEvidence}`, import.meta.url))));
      const investigation = cache.get(item.inputEvidence)!;
      expect(investigation.status).toBe('blocked');
      const record = investigation.records?.find((candidate) => candidate.recordId === item.recordId);
      const productReplay = record?.productReplayMaterial ?? investigation.productReplayMaterial;
      if (productReplay) {
        expect(productReplay.status).toBe('not-executable');
        expect(productReplay.missing.length).toBeGreaterThanOrEqual(3);
        expect(productReplay.prohibition).toMatch(/不得读取|不得执行 VBA|伪造|猜测/);
      } else {
        expect(investigation.blockers?.length).toBeGreaterThanOrEqual(3);
        expect(JSON.stringify(investigation)).toMatch(/不.*读取|未.*提供|未.*暴露|unsupported|unresolved/i);
        expect(JSON.stringify(investigation.nextVerification ?? '')).toMatch(/supported|official|公开|private|CB_DATA_|逐试验|correlation|相关性/i);
      }
      if (record) {
        expect(record.sourceBinding).toMatchObject({ workbookSha256: item.hash, referenceWorkbookSha256: item.hash, readOnly: true, macrosDisabled: true, externalLinksUpdated: false });
        expect(record.readOnlyOracleRecognition).toMatchObject({ privatePayloadRead: false, privatePayloadInterpreted: false, macrosExecuted: false, workbookWritten: false });
      }
      const gateRecord = gate.records.find((candidate) => candidate.recordId === item.recordId)!;
      expect(gateRecord.productRun.runId).toBeNull();
      expect(gateRecord.productRun.modelHash).toBeNull();
      expect(gateRecord.productRun.reason).toMatch(/不得|不足|未知|猜测/);
      expect(gateRecord.recovery.input).toMatch(/不读取|只读/);
      expect(gateRecord.recovery.chart).toMatch(/Chart|SVG/);
      expect(gateRecord.recovery.comparison).toMatch(/绑定|复验/);
    }
  });
});
