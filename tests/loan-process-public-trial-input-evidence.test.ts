import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const evidencePath = 'artifacts/loan-process-public-trial-input-evidence.json';
const baselinePath = 'artifacts/crystal-ball-public-trial-values-loan-process-a.json';
const repeatPath = 'artifacts/crystal-ball-public-trial-values-loan-process-b.json';
const queryPath = 'artifacts/crystal-ball-public-assumption-query-loan-process.json';
const builderPath = 'scripts/build-loan-process-public-trial-input-evidence.ts';
const workbookSha = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const evidenceSha = 'C5C2CB06FC50657E16AE7E8548A0EB32C56495F0E511DDF33A9DF4DFF80268B6';
const captureShas = ['5724DD409F0F131C406846A461BCA6DE806FAE4521D1AD429235038D87EEAE91', '9B5F33460D1F3F4CB3E1A7A69644CB51E0304505912B33BB1270825C7C74BDFD'];
const references = ['Model!C14', 'Model!C16', 'Model!C18', 'Model!C20', 'Model!C24', 'Model!C26'];
const assumptions = references.slice(0, -1);

type TrialRow = { trialIndex: number } & Record<string, number>;
type Capture = {
  status: string;
  source: Record<string, unknown>;
  request: { expectedReferences: string[] };
  runConfiguration: Record<string, unknown>;
  cleanup: Record<string, unknown>;
  extraction: { table: { columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
};
type Evidence = Record<string, any>;

const bytes = (path: string) => readFileSync(path);
const parse = <T>(path: string) => JSON.parse(bytes(path).toString('utf8')) as T;
const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex').toUpperCase();
function sequenceSha(values: readonly number[]) {
  const text = `${values.map((value) => {
    if (!Number.isFinite(value)) throw new Error('序列包含非有限值。');
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0, value, false);
    return new DataView(buffer).getBigUint64(0, false).toString(16).padStart(16, '0');
  }).join('\n')}\n`;
  return sha256(new TextEncoder().encode(text));
}

function audit(value: Evidence, baseline: Capture, repeat: Capture) {
  if (value.status !== 'captured-public-trial-sequences' || value.sources.oracleWorkbook.sha256 !== workbookSha) throw new Error('来源或状态无效。');
  if (value.sources.baseline.sha256 !== sha256(bytes(baselinePath)) || value.sources.repeat.sha256 !== sha256(bytes(repeatPath)) || value.sources.publicAssumptionQuery.sha256 !== sha256(bytes(queryPath))) throw new Error('输入 SHA 未绑定。');
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value.sources.publicAssumptionQuery.capturedAt) || !Number.isFinite(Date.parse(value.sources.publicAssumptionQuery.capturedAt))) throw new Error('capturedAt 必须为 ISO 时间。');
  if (JSON.stringify(value.request.expectedReferences) !== JSON.stringify(references) || value.visibleFormulaContract.deterministicConstant.reference !== 'Model!C22' || value.visibleFormulaContract.deterministicConstant.value !== 16 || value.visibleFormulaContract.deterministicConstant.publicAssumptionObject !== false) throw new Error('公开对象或 C22 常量合同无效。');
  for (const capture of [baseline, repeat]) {
    const source = capture.source as any;
    if (capture.status !== 'completed' || source.workbookSha256 !== workbookSha || source.workbookSha256After !== workbookSha || !source.workbookReadOnly || !source.workbookMacrosDisabled || source.externalLinksUpdated || source.sourceWorkbookSaved || source.sourceWorkbookVbaExecuted || source.privateOraclePayloadRead) throw new Error('捕获安全合同无效。');
    if (JSON.stringify(capture.request.expectedReferences) !== JSON.stringify(references)) throw new Error('捕获 reference 不完整。');
    if (capture.extraction.table.trials.length !== 1000) throw new Error('试验数不完整。');
    for (const reference of references) {
      const values = capture.extraction.table.trials.map((row, index) => {
        if (row.trialIndex !== index || !Number.isFinite(row[reference])) throw new Error('试验索引或数值无效。');
        return row[reference]!;
      });
      const digest = sequenceSha(values);
      if (capture.extraction.table.columnSha256[reference] !== digest || value.sequences.columns[reference].sha256 !== digest) throw new Error('列序列 SHA 无效。');
    }
  }
  if (value.queryEvidence.status !== 'partial-public-assumption-query' || value.queryEvidence.getAssumDataStatus !== 'unavailable') throw new Error('公开 query 不得升级。');
  if (value.formulaReplay.status !== 'ready' || value.formulaReplay.target.formula !== '=SUM(C14:C24)' || value.formulaReplay.deterministicConstant.value !== 16) throw new Error('公式回放合同无效。');
  const replayed = baseline.extraction.table.trials.map((row) => row['Model!C14']! + row['Model!C16']! + row['Model!C18']! + row['Model!C20']! + 16 + row['Model!C24']!);
  if (!replayed.every((result, index) => Object.is(result, baseline.extraction.table.trials[index]!['Model!C26'])) || sequenceSha(replayed) !== value.formulaReplay.sequenceSha256) throw new Error('公式回放不一致。');
  if (value.correlationContract.status !== 'unresolved' || value.autonomousRngAlgorithm.status !== 'unresolved' || value.lineage.oracleProductionDependency || value.lineage.autonomousProductRunCreated || value.lineage.oracleParityClaimed) throw new Error('不得升级相关性、RNG 或 parity。');
}

describe('Loan Process 公开 Trial Values 聚合证据', () => {
  it('绑定 A/B/query/标准工作簿、六对象与只读安全谱系', () => {
    const evidence = parse<Evidence>(evidencePath);
    const captures = [parse<Capture>(baselinePath), parse<Capture>(repeatPath)];
    expect(sha256(bytes(evidencePath))).toBe(evidenceSha);
    expect(captureShas).toEqual([sha256(bytes(baselinePath)), sha256(bytes(repeatPath))]);
    expect(evidence).toMatchObject({ schemaVersion: '1.0.0', evidenceType: 'loan-process-public-trial-input-evidence', status: 'captured-public-trial-sequences' });
    expect(evidence.request).toMatchObject({ sheetName: 'Model', assumptionReferences: assumptions, forecastReference: 'Model!C26', expectedReferences: references, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' });
    expect(evidence.captures).toHaveLength(2);
    expect(evidence.captures.every((capture: any) => !capture.externalLinksUpdated && !capture.sourceWorkbookSaved && !capture.sourceWorkbookVbaExecuted && capture.processExited && !capture.forcedTermination)).toBe(true);
    audit(evidence, captures[0]!, captures[1]!);
  });

  it('重算六列/联合 binary64 SHA，并证明 A/B 1000 行逐值 Object.is', () => {
    const evidence = parse<Evidence>(evidencePath);
    const left = parse<Capture>(baselinePath).extraction.table;
    const right = parse<Capture>(repeatPath).extraction.table;
    expect(left.trials).toHaveLength(1000);
    for (const reference of references) {
      const values = left.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      const repeatValues = right.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      expect(values.every(Number.isFinite)).toBe(true);
      expect(values.every((value, index) => Object.is(value, repeatValues[index]))).toBe(true);
      expect(sequenceSha(values)).toBe(left.columnSha256[reference]);
      expect(evidence.sequences.columns[reference]).toMatchObject({ sha256: left.columnSha256[reference], summary: { count: 1000, finiteCount: 1000 } });
    }
    const joint = left.trials.flatMap((row) => references.map((reference) => row[reference]!));
    expect(sequenceSha(joint)).toBe(left.jointSha256);
    expect(right.jointSha256).toBe(left.jointSha256);
    expect(evidence.repeat).toMatchObject({ columnsObjectIsExact: true, jointSha256: left.jointSha256, exact: true });
  });

  it('以 C22=16 与可见 SUM 独立重算1000条 C26，并对篡改失败闭合', () => {
    const evidence = parse<Evidence>(evidencePath);
    const baseline = parse<Capture>(baselinePath);
    const repeat = parse<Capture>(repeatPath);
    const replayed = baseline.extraction.table.trials.map((row) => row['Model!C14']! + row['Model!C16']! + row['Model!C18']! + row['Model!C20']! + 16 + row['Model!C24']!);
    expect(replayed.every((value, index) => Object.is(value, baseline.extraction.table.trials[index]!['Model!C26']))).toBe(true);
    expect(sequenceSha(replayed)).toBe(evidence.formulaReplay.sequenceSha256);
    expect(evidence.formulaReplay).toMatchObject({ status: 'ready', visibleFormulaConfirmed: true, replayedTrialCount: 1000, exactMatchCount: 1000, firstDifference: null, maxAbsoluteDifference: 0 });

    const mutations: Evidence[] = [
      { ...evidence, status: 'oracle-parity' },
      { ...evidence, sources: { ...evidence.sources, oracleWorkbook: { ...evidence.sources.oracleWorkbook, sha256: '0'.repeat(64) } } },
      { ...evidence, visibleFormulaContract: { ...evidence.visibleFormulaContract, deterministicConstant: { ...evidence.visibleFormulaContract.deterministicConstant, value: 17 } } },
      { ...evidence, formulaReplay: { ...evidence.formulaReplay, target: { ...evidence.formulaReplay.target, formula: '=C14' } } },
      { ...evidence, queryEvidence: { ...evidence.queryEvidence, status: 'confirmed' } },
      { ...evidence, lineage: { ...evidence.lineage, oracleParityClaimed: true } },
    ];
    mutations.forEach((mutation) => expect(() => audit(mutation, baseline, repeat)).toThrow());
    const sequenceTamper = structuredClone(baseline); sequenceTamper.extraction.table.trials[0]!['Model!C14']! += 1;
    expect(() => audit(evidence, sequenceTamper, repeat)).toThrow(/SHA|回放/);
    const tamperedReplay = sequenceTamper.extraction.table.trials[0]!['Model!C14']! + sequenceTamper.extraction.table.trials[0]!['Model!C16']! + sequenceTamper.extraction.table.trials[0]!['Model!C18']! + sequenceTamper.extraction.table.trials[0]!['Model!C20']! + 16 + sequenceTamper.extraction.table.trials[0]!['Model!C24']!;
    expect(Object.is(tamperedReplay, sequenceTamper.extraction.table.trials[0]!['Model!C26'])).toBe(false);
  });

  it('builder 无时钟/随机/私有载荷，且输出时间绑定 baseline', () => {
    const evidence = parse<Evidence>(evidencePath);
    const builder = readFileSync(builderPath, 'utf8');
    expect(evidence.generatedAt).toBe(evidence.sources.baseline.generatedAt);
    expect(builder).toMatch(/generatedAt:\s*baseline\.value\.generatedAt/);
    expect(builder).not.toMatch(/Date\.now|new Date\s*\(|Math\.random/);
    expect(builder).not.toMatch(/readFileSync\([^)]*(?:CB_DATA_|CBCR_)|privateOraclePayloadRead\s*:\s*true/i);
    expect(builder).toContain(`const sourceSha256 = '${workbookSha}'`);
    expect(builder).toMatch(/sha256\(sourceBytes\)\s*===\s*sourceSha256/);
    expect(builder).toMatch(/Object\.is/);
  });
});
