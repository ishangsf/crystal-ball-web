import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const paths = ['artifacts/inventory-public-trial-values-raw-a.json', 'artifacts/inventory-public-trial-values-raw-b.json'];
const evidencePath = 'artifacts/inventory-public-trial-input-evidence.json';
const captureHashes = ['2385F722EE716FB3DE147FE3134771AA321115540F01653E212EC4907C68CA35', '29C266054C5E7A709E566FBE03AA8B8F51E58F61710E2DD452B4EE2C10CBB841'];
const workbookSha = '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83';
const assumptions = Array.from({ length: 52 }, (_, index) => `Model!G${index + 11}`);
const references = [...assumptions, 'Model!P6'];

interface TrialRow { trialIndex: number; [reference: string]: number }
interface Capture {
  schemaVersion: string; evidenceType: string; status: string;
  source: Record<string, unknown> & { workbookPath: string; workbookSha256: string; workbookSha256After: string };
  request: { sheetName: string; forecastReference: string; expectedReferences: string[]; extractionSheetName: string };
  runConfiguration: Record<string, unknown>;
  execution: { completedTrials: number; cbLoadedObservations: Array<{ loaded: boolean }>; shapeObservations: Array<Record<string, unknown>> };
  cleanup: Record<string, unknown> & { isolatedExcelProcessId: number; isolatedExcelProcessStartTimeTicks: number };
  extraction: { workbookSaved: boolean; publicDataType: string; table: { status: string; rowCount: number; columnCount: number; headerRowOffset: number; dataStartRowOffset: number; headerRowCount: number; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
}

const sha = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex').toUpperCase();
const parse = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Capture;
function sequenceSha(values: readonly number[]) {
  return sha(`${values.map((value) => { if (!Number.isFinite(value)) throw new Error('Trial Values必须有限。'); const bytes = Buffer.allocUnsafe(8); bytes.writeDoubleBE(value); return bytes.toString('hex'); }).join('\n')}\n`);
}

function audit(capture: Capture) {
  expect(capture).toMatchObject({ schemaVersion: '1.0.0', evidenceType: 'crystal-ball-public-trial-values-extraction', status: 'completed' });
  expect(capture.source).toMatchObject({ workbookSha256: workbookSha, workbookSha256After: workbookSha, sourceWorkbookModified: false, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false, sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, privateOraclePayloadRead: false });
  expect(capture.source.workbookPath).toMatch(/Inventory System\.xlsx$/);
  expect(capture.request).toMatchObject({ sheetName: 'Model', forecastReference: 'Model!P6', expectedReferences: references });
  expect(capture.request.extractionSheetName).toMatch(/^InventoryPublicTrialValues[AB]$/);
  expect(capture.runConfiguration).toEqual({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', runUserMacros: false });
  expect(capture.execution.completedTrials).toBe(1000);
  expect(capture.execution.cbLoadedObservations.some(({ loaded }) => loaded)).toBe(true);
  expect(capture.execution.shapeObservations).toEqual(expect.arrayContaining([expect.objectContaining({ rank: 2, rows: 1003, columns: 54, cellCount: 54000 + 162 })]));
  expect(capture.cleanup).toMatchObject({ quitRequested: true, forcedTermination: false, processExited: true });
  expect(capture.cleanup.isolatedExcelProcessId).toBeGreaterThan(0);
  expect(capture.cleanup.isolatedExcelProcessStartTimeTicks).toBeGreaterThan(0);
  expect(capture.extraction).toMatchObject({ workbookSaved: false, publicDataType: 'Trial Values', table: { status: 'completed', rowCount: 1003, columnCount: 54, headerRowOffset: 1, dataStartRowOffset: 3, headerRowCount: 2 } });
}

function auditEvidence(value: any) {
  if (value.status !== 'captured-public-trial-sequences' || value.sources.oracleWorkbook.sha256 !== workbookSha || value.sequences.jointSha256 !== '61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D') throw new Error('公开证据来源或joint SHA无效。');
  if (value.formulaReplay.status !== 'ready' || !value.formulaReplay.visibleFormulaConfirmed || value.formulaReplay.target.reference !== 'Model!P6' || value.formulaReplay.target.formula !== '=SUM(P11:P62)' || value.formulaReplay.exactMatchCount !== 1000 || value.formulaReplay.firstDifference !== null || value.formulaReplay.maxAbsoluteDifference !== 0) throw new Error('可见公式回放不完整。');
  if (value.correlationContract.status !== 'unresolved' || value.lineage.oracleProductionDependency || value.lineage.autonomousProductRunCreated || value.lineage.productRunId !== null || value.lineage.oracleParityClaimed) throw new Error('不得升级相关性、自主运行或Oracle parity。');
}

describe('Inventory System A/B 公开 Trial Values', () => {
  it('绑定来源安全、53列与固定运行配置', () => {
    const captures = paths.map(parse);
    captures.forEach(audit);
    paths.forEach((path, index) => expect(sha(readFileSync(path))).toBe(captureHashes[index]));
    expect(captures[0]!.cleanup.isolatedExcelProcessId).not.toBe(captures[1]!.cleanup.isolatedExcelProcessId);
  });

  it('重算53列与联合IEEE-754 SHA并证明A/B逐项Object.is', () => {
    const [left, right] = paths.map((path) => parse(path).extraction.table);
    expect(Object.keys(left!.columns).sort()).toEqual([...references].sort());
    expect(left!.trials).toHaveLength(1000);
    expect(right!.trials).toHaveLength(1000);
    for (const reference of references) {
      const a = left!.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      const b = right!.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      expect(a.every(Number.isFinite)).toBe(true);
      expect(a.every((value, index) => Object.is(value, b[index]))).toBe(true);
      expect(left!.columnSha256[reference]).toBe(sequenceSha(a));
      expect(right!.columnSha256[reference]).toBe(left!.columnSha256[reference]);
    }
    const joint = left!.trials.flatMap((row) => references.map((reference) => row[reference]!));
    expect(left!.jointSha256).toBe(sequenceSha(joint));
    expect(right!.jointSha256).toBe(left!.jointSha256);
    expect(left!.jointSha256).toBe('61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D');
  });

  it('公开序列不含私有载荷且不伪称自主RNG、相关性或Oracle parity', () => {
    const text = paths.map((path) => readFileSync(path, 'utf8')).join('\n');
    expect(text).not.toMatch(/CB_DATA_|CBCR_|autonomousRngParity|oracleParityClaimed|productRunId|correlationCoefficient/);
  });

  it('聚合证据绑定A/B与P11:P62→P6可见公式1000/1000 exact，但保持相关性/RNG隔离', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as any;
    expect(sha(readFileSync(evidencePath))).toBe('F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A');
    auditEvidence(evidence);
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'inventory-public-trial-input-evidence', status: 'captured-public-trial-sequences',
      sources: { baseline: { sha256: captureHashes[0] }, repeat: { sha256: captureHashes[1] }, oracleWorkbook: { sha256: workbookSha }, forecastReference: 'Model!P6' },
      repeat: { exact: true, objectIs: true, jointSha256: '61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D' },
      formulaReplay: { status: 'ready', visibleFormulaConfirmed: true, target: { reference: 'Model!P6', formula: '=SUM(P11:P62)' }, replayedTrialCount: 1000, exactMatchCount: 1000, sequenceSha256: 'EDC90F8EF01B0FEE895A950F511CADDCC8DB6B68AE05D0667A06CB873B06D104', firstDifference: null, maxAbsoluteDifference: 0 },
      correlationContract: { status: 'unresolved' }, lineage: { oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, oracleParityClaimed: false },
    });
    expect(evidence.request).toMatchObject({ assumptionReferences: assumptions, expectedReferences: references, trials: 1000, seed: 999 });
    expect(evidence.security).toEqual({ sourceReadOnly: true, macrosDisabled: true, externalLinksUpdated: false, sourceWorkbookWritten: false, sourceWorkbookVbaExecuted: false, privatePayloadRead: false, processExited: true, forcedTermination: false });
    const p6 = parse(paths[0]!).extraction.table.trials.map((row) => row['Model!P6']!);
    expect(evidence.formulaReplay.sequenceSha256).toBe(sequenceSha(p6));
    expect(() => auditEvidence({ ...evidence, sequences: { ...evidence.sequences, jointSha256: '0'.repeat(64) } })).toThrow(/SHA/);
    expect(() => auditEvidence({ ...evidence, formulaReplay: { ...evidence.formulaReplay, target: { reference: 'Model!P6', formula: '=1' } } })).toThrow(/公式/);
    expect(() => auditEvidence({ ...evidence, lineage: { ...evidence.lineage, autonomousProductRunCreated: true, productRunId: 'run-fake', oracleParityClaimed: true } })).toThrow(/parity/);
  });
});
