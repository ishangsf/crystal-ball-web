import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const evidencePath = 'artifacts/sales-projection-public-trial-input-evidence.json';
const baselinePath = 'artifacts/crystal-ball-public-trial-values-sales-projection-a.json';
const repeatPath = 'artifacts/crystal-ball-public-trial-values-sales-projection-b.json';
const builderPath = 'scripts/build-sales-projection-public-trial-input-evidence.ts';
const workbookSha = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';
const references = [...Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`), 'Model!F15'];

interface TrialRow { trialIndex: number; [reference: string]: number }
interface Capture {
  status: string;
  generatedAt: string;
  source: Record<string, unknown> & { workbookSha256: string; workbookSha256After: string };
  request: { sheetName: string; forecastReference: string; expectedReferences: string[] };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string; runUserMacros: boolean };
  cleanup: { processExited: boolean; forcedTermination: boolean };
  extraction: { table: { status: string; rowCount: number; columnCount: number; dataStartRowOffset: number; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
}
interface Evidence {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  generatedAt: string;
  sources: { baseline: { sha256: string; generatedAt: string }; repeat: { sha256: string }; visibleFormulaEvidence: { sha256: string }; workbookSha256: string };
  request: { sheetName: string; forecastReference: string; assumptionReferences: string[]; expectedReferences: string[]; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  captures: Array<Record<string, unknown>>;
  repeat: { columnsObjectIsExact: boolean; exact: boolean; jointSha256: string };
  sequences: { columns: Record<string, { column: number; sha256: string; summary: { count: number; finiteCount: number } }>; jointSha256: string; trialCount: number };
  formulaReplay: { status: string; visibleFormulaConfirmed: boolean; source: { standardWorkbookPath: string; standardWorkbookSha256: string; baseCell: string; baseValue: number }; target: { reference: string; formula: string }; replayedTrialCount: number; exactMatchCount: number; sequenceSha256: string; firstDifference: unknown; maxAbsoluteDifference: number; missing: string[]; diagnostics: string[] };
  correlationContract: {
    status: string; evidencePath: string; evidenceSha256: string; oracleVersion: string; sourceWorkbookSha256: string;
    security: { workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; sourceWorkbookWritten: boolean; privatePayloadRead: boolean; privatePayloadInterpreted: boolean; processExited: boolean; forcedTermination: boolean };
    publicReturns: { pairCount: number; successfulPairCount: number; repeatMatchedPairCount: number; finiteRangePairCount: number; validDiagonalPairCount: number; symmetricPairCount: number; nonCoefficientValueCount: number; matrixProbeCount: number; enumerationCount: number; interpretation: string };
    diagnostics: string[]; recoveryCondition: string;
  };
  autonomousRngAlgorithm: { status: string };
  lineage: { executionMode: string; oracleProductionDependency: boolean; autonomousProductRunCreated: boolean; productRunId: string | null; productModelHash: string | null; oracleParityClaimed: boolean };
}

function bytes(path: string) { return readFileSync(path); }
function parse<T>(path: string): T { return JSON.parse(bytes(path).toString('utf8')) as T; }
function sha256(value: Uint8Array) { return createHash('sha256').update(value).digest('hex').toUpperCase(); }
function sequenceSha(values: readonly number[]) {
  const encoded = values.map((value) => {
    expect(Number.isFinite(value)).toBe(true);
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0, value, false);
    return new DataView(buffer).getBigUint64(0, false).toString(16).padStart(16, '0');
  }).join('\n') + '\n';
  return sha256(new TextEncoder().encode(encoded));
}
function auditNoPromotion(value: Evidence) {
  if (value.status !== 'captured-public-trial-sequences') throw new Error('公开输入证据状态不得升级。');
  if (value.correlationContract.status !== 'blocked-public-api-noncoefficient-values' || value.autonomousRngAlgorithm.status !== 'unresolved') throw new Error('相关性或自主 RNG 仍必须 blocked/unresolved。');
  const correlation = value.correlationContract;
  if (correlation.sourceWorkbookSha256 !== workbookSha || correlation.evidenceSha256 !== sha256(bytes(correlation.evidencePath))) throw new Error('相关性证据SHA或来源未绑定。');
  if (!correlation.security.workbookReadOnly || !correlation.security.workbookMacrosDisabled || correlation.security.externalLinksUpdated
    || correlation.security.sourceWorkbookWritten || correlation.security.privatePayloadRead || correlation.security.privatePayloadInterpreted
    || !correlation.security.processExited || correlation.security.forcedTermination) throw new Error('相关性证据安全生命周期无效。');
  if (correlation.publicReturns.finiteRangePairCount !== 0 || correlation.publicReturns.validDiagonalPairCount !== 0 || correlation.publicReturns.symmetricPairCount !== 0
    || correlation.publicReturns.nonCoefficientValueCount <= 0) throw new Error('状态值不得解释为相关系数。');
  if (!/公开.*相关系数.*分组.*顺序.*范围.*对角线.*对称性.*重复性/.test(correlation.recoveryCondition)) throw new Error('相关性恢复条件不完整。');
  if (value.lineage.oracleProductionDependency || value.lineage.autonomousProductRunCreated || value.lineage.productRunId !== null || value.lineage.productModelHash !== null || value.lineage.oracleParityClaimed) throw new Error('不得创建自主产品运行或 Oracle parity。');
  if (value.formulaReplay.status !== 'ready' || !value.formulaReplay.visibleFormulaConfirmed || value.formulaReplay.missing.length !== 0) throw new Error('完整可见公式回放必须 ready。');
}
function auditFormulaReplay(value: Evidence, capture: Capture, builder: string) {
  const replay = value.formulaReplay;
  if (replay.source.standardWorkbookSha256 !== workbookSha || replay.source.baseCell !== 'Model!C4' || replay.source.baseValue !== 12200000) throw new Error('标准可见工作簿或 C4 基值不一致。');
  if (replay.target.reference !== 'Model!F15' || replay.target.formula !== '=C15+C15*D15') throw new Error('可见目标公式不一致。');
  const values = capture.extraction.table.trials.map((row) => {
    let sales = replay.source.baseValue;
    for (const reference of references.slice(0, 12)) {
      const growth = row[reference];
      if (!Number.isFinite(growth)) throw new Error('增长率非有限。');
      sales = sales + sales * growth;
    }
    if (!Object.is(sales, row['Model!F15'])) throw new Error('逐试验 F15 可见公式回放不一致。');
    return sales;
  });
  if (values.length !== 1000 || replay.replayedTrialCount !== 1000 || replay.exactMatchCount !== 1000 || replay.firstDifference !== null || replay.maxAbsoluteDifference !== 0 || replay.sequenceSha256 !== sequenceSha(values)) throw new Error('公式回放计数、差异或摘要不一致。');
  if (!/importXlsxForCompatibilityValidation\(standardWorkbookBytes\)/.test(builder) || !/sha256\(standardWorkbookBytes\)\s*===\s*workbookSha256/.test(builder) || !/formulaContract\.recurrence!\[index\]/.test(builder)) throw new Error('builder 未绑定标准 XLSX 与完整可见公式链。');
}

describe('Sales Projection A/B 公开 Trial Values 证据', () => {
  it('绑定来源、安全状态、13列与固定运行配置', () => {
    const evidence = parse<Evidence>(evidencePath);
    const captures = [parse<Capture>(baselinePath), parse<Capture>(repeatPath)];
    expect(sha256(bytes(evidencePath))).toBe('F88A2552C541FB686DD69D7FF7729B7BAE49E206B122D09991C840836271C466');
    expect(evidence).toMatchObject({ schemaVersion: '1.0.0', evidenceType: 'sales-projection-public-trial-input-evidence', status: 'captured-public-trial-sequences' });
    expect(evidence.sources.workbookSha256).toBe(workbookSha);
    expect(evidence.request).toMatchObject({ sheetName: 'Model', forecastReference: 'Model!F15', expectedReferences: references, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' });
    expect(evidence.request.assumptionReferences).toEqual(references.slice(0, 12));
    expect(evidence.sources.baseline.sha256).toBe(sha256(bytes(baselinePath)));
    expect(evidence.sources.repeat.sha256).toBe(sha256(bytes(repeatPath)));
    for (const capture of captures) {
      expect(capture.status).toBe('completed');
      expect(capture.source).toMatchObject({ workbookSha256: workbookSha, workbookSha256After: workbookSha, sourceWorkbookModified: false, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false, sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, privateOraclePayloadRead: false });
      expect(capture.request).toMatchObject({ sheetName: 'Model', forecastReference: 'Model!F15', expectedReferences: references });
      expect(capture.runConfiguration).toEqual({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', runUserMacros: false });
      expect(capture.cleanup).toMatchObject({ processExited: true, forcedTermination: false });
      expect(capture.extraction.table).toMatchObject({ status: 'completed', rowCount: 1003, columnCount: 25, dataStartRowOffset: 3 });
    }
  });

  it('重算13列与联合binary64 SHA，并证明A/B 1000行逐值Object.is', () => {
    const evidence = parse<Evidence>(evidencePath);
    const left = parse<Capture>(baselinePath).extraction.table;
    const right = parse<Capture>(repeatPath).extraction.table;
    expect(left.trials).toHaveLength(1000);
    expect(right.trials).toHaveLength(1000);
    for (const reference of references) {
      const leftValues = left.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      const rightValues = right.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      expect(leftValues.every(Number.isFinite)).toBe(true);
      expect(leftValues.every((value, index) => Object.is(value, rightValues[index]))).toBe(true);
      const digest = sequenceSha(leftValues);
      expect(left.columnSha256[reference]).toBe(digest);
      expect(right.columnSha256[reference]).toBe(digest);
      expect(evidence.sequences.columns[reference]).toMatchObject({ sha256: digest, summary: { count: 1000, finiteCount: 1000 } });
    }
    const joint = left.trials.flatMap((row) => references.map((reference) => row[reference]!));
    expect(left.jointSha256).toBe(sequenceSha(joint));
    expect(right.jointSha256).toBe(left.jointSha256);
    expect(evidence.sequences).toMatchObject({ jointSha256: left.jointSha256, trialCount: 1000 });
    expect(evidence.repeat).toMatchObject({ columnsObjectIsExact: true, exact: true, jointSha256: left.jointSha256 });
  });

  it('用标准 XLSX C4 与 D4:D15 独立重算1000条F15并保持相关性/RNG/parity隔离', () => {
    const evidence = parse<Evidence>(evidencePath);
    const capture = parse<Capture>(baselinePath);
    const builder = readFileSync(builderPath, 'utf8');
    auditNoPromotion(evidence);
    auditFormulaReplay(evidence, capture, builder);
    expect(evidence.formulaReplay).toMatchObject({ status: 'ready', visibleFormulaConfirmed: true, source: { standardWorkbookSha256: workbookSha, baseCell: 'Model!C4', baseValue: 12200000 }, target: { reference: 'Model!F15', formula: '=C15+C15*D15' }, replayedTrialCount: 1000, exactMatchCount: 1000, firstDifference: null, maxAbsoluteDifference: 0, missing: [] });
    expect(evidence.correlationContract).toMatchObject({
      status: 'blocked-public-api-noncoefficient-values', oracleVersion: '11.1.4323.0', sourceWorkbookSha256: workbookSha,
      security: { workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false, sourceWorkbookWritten: false, privatePayloadRead: false, privatePayloadInterpreted: false, processExited: true, forcedTermination: false },
      publicReturns: { pairCount: 78, successfulPairCount: 78, repeatMatchedPairCount: 78, finiteRangePairCount: 0, validDiagonalPairCount: 0, symmetricPairCount: 0, matrixProbeCount: 144, enumerationCount: 2 },
    });
    expect(JSON.stringify(evidence)).not.toMatch(/CB_DATA_|CBCR_/);
    expect(() => auditNoPromotion({ ...evidence, status: 'oracle-parity' })).toThrow();
    expect(() => auditNoPromotion({ ...evidence, lineage: { ...evidence.lineage, autonomousProductRunCreated: true, productRunId: 'run-fake', oracleParityClaimed: true } })).toThrow();

    expect(() => auditFormulaReplay({ ...evidence, formulaReplay: { ...evidence.formulaReplay, source: { ...evidence.formulaReplay.source, baseValue: 1 } } }, capture, builder)).toThrow(/C4/);
    expect(() => auditFormulaReplay({ ...evidence, formulaReplay: { ...evidence.formulaReplay, target: { ...evidence.formulaReplay.target, formula: '=F15' } } }, capture, builder)).toThrow(/公式/);
    const growthTamper = structuredClone(capture); growthTamper.extraction.table.trials[0]!['Model!D4']! += 0.001;
    expect(() => auditFormulaReplay(evidence, growthTamper, builder)).toThrow(/F15/);
    const forecastTamper = structuredClone(capture); forecastTamper.extraction.table.trials[0]!['Model!F15']! += 1;
    expect(() => auditFormulaReplay(evidence, forecastTamper, builder)).toThrow(/F15/);
    expect(() => auditFormulaReplay(evidence, capture, builder.replace('importXlsxForCompatibilityValidation(standardWorkbookBytes)', 'JSON.parse("{}")'))).toThrow(/builder/);
  });

  it('builder输出时间绑定基线采集且无不确定时钟、随机或私有依赖', () => {
    const evidence = parse<Evidence>(evidencePath);
    const builder = readFileSync(builderPath, 'utf8');
    expect(evidence.generatedAt).toBe(evidence.sources.baseline.generatedAt);
    expect(builder).toMatch(/generatedAt:\s*baseline\.value\.generatedAt/);
    expect(builder).not.toMatch(/Date\.now|new Date\s*\(|Math\.random/);
    expect(builder).not.toMatch(/CB_DATA_|CBCR_|Oracle\.CrystalBall|require\(['"](?:edge|ffi)|process\.dlopen/i);
    expect(builder).toMatch(/writeFileSync\(paths\.output, `\$\{JSON\.stringify\(output, null, 2\)\}\\n`/);
  });
});
