import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const baselinePath = 'artifacts/critical-path-public-trial-values-raw-a.json';
const repeatPath = 'artifacts/critical-path-public-trial-values-raw-b.json';
const evidencePath = 'artifacts/critical-path-public-trial-input-evidence.json';
const builderPath = 'scripts/build-critical-path-public-trial-input-evidence.ts';
const workbookSha = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';
const assumptionReferences = Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`);
const references = [...assumptionReferences, 'Model!U4'];

interface TrialRow { trialIndex: number; [reference: string]: number }
interface Capture {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  source: Record<string, unknown> & {
    workbookPath: string; workbookSha256: string; workbookSha256After: string;
    workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean;
    sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; privateOraclePayloadRead: boolean;
    sourceWorkbookModified: boolean;
  };
  request: { sheetName: string; forecastReference: string; expectedReferences: string[]; extractionSheetName: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string; runUserMacros: boolean };
  publicApi: { reflection: { assemblyVersion: string; runPreference: string; extractDataTypes: string[] } };
  execution: { commands: string[]; completedTrials: number; shapeObservations: Array<{ rank: number; rows: number; columns: number; cellCount: number }>; cbLoadedObservations: Array<{ loaded: boolean }> };
  cleanup: { isolatedExcelProcessId: number; isolatedExcelProcessStartTimeTicks: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
  extraction: { workbookSaved: boolean; publicDataType: string; table: { status: string; rowCount: number; columnCount: number; headerRowOffset: number; dataStartRowOffset: number; headerRowCount: number; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
}

function parse(path: string): Capture {
  return JSON.parse(readFileSync(path, 'utf8')) as Capture;
}

function sha256(value: Uint8Array | string) {
  return createHash('sha256').update(value).digest('hex').toUpperCase();
}

function sequenceSha(values: readonly number[]) {
  const encoded = values.map((value) => {
    if (!Number.isFinite(value)) throw new Error('公开 Trial Values 必须全部有限。');
    const bytes = Buffer.allocUnsafe(8);
    bytes.writeDoubleBE(value);
    return bytes.toString('hex');
  }).join('\n') + '\n';
  return sha256(encoded);
}

function auditCapture(capture: Capture) {
  expect(capture).toMatchObject({ schemaVersion: '1.0.0', status: 'completed' });
  expect(capture.source).toMatchObject({
    workbookSha256: workbookSha, workbookSha256After: workbookSha,
    workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false,
    sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, privateOraclePayloadRead: false,
    sourceWorkbookModified: false,
  });
  expect(capture.source.workbookPath).toMatch(/Critical Path\.xlsx$/);
  expect(capture.request).toMatchObject({ sheetName: 'Model', forecastReference: 'Model!U4', expectedReferences: references, extractionSheetName: 'OraclePublicTrialValues' });
  expect(capture.runConfiguration).toEqual({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', runUserMacros: false });
  expect(capture.publicApi.reflection).toMatchObject({ assemblyVersion: '11.1.4323.0', runPreference: 'RunPrefsNDTypes.cbRunSaveAssumptionValues=49' });
  expect(capture.publicApi.reflection.extractDataTypes).toEqual(expect.arrayContaining(['cbDatValues=1', 'cbExtChooseFore=3', 'cbExtChooseAsm=6', 'cbExtStartSheet=13']));
  expect(capture.execution).toMatchObject({ completedTrials: 1000 });
  expect(capture.execution.commands).toEqual(expect.arrayContaining(['CBLoaded', 'RunPrefsND', 'RunRun', 'ExtractDataND']));
  expect(capture.execution.cbLoadedObservations.some(({ loaded }) => loaded)).toBe(true);
  expect(capture.execution.shapeObservations).toEqual(expect.arrayContaining([
    expect.objectContaining({ rank: 2, rows: 1003, columns: 42, cellCount: 42126 }),
  ]));
  expect(capture.cleanup).toMatchObject({ quitRequested: true, forcedTermination: false, processExited: true });
  expect(capture.cleanup.isolatedExcelProcessId).toBeGreaterThan(0);
  expect(capture.cleanup.isolatedExcelProcessStartTimeTicks).toBeGreaterThan(0);
  expect(capture.extraction).toMatchObject({ workbookSaved: false, publicDataType: 'Trial Values', table: { status: 'completed', rowCount: 1003, columnCount: 42, headerRowOffset: 1, dataStartRowOffset: 3, headerRowCount: 2 } });
}

describe('Critical Path A/B 公开 Trial Values 证据', () => {
  it('绑定只读来源、固定运行配置、公开API与隔离Excel清理', () => {
    const baseline = parse(baselinePath);
    const repeat = parse(repeatPath);
    auditCapture(baseline);
    auditCapture(repeat);
    expect(sha256(readFileSync(baselinePath))).toBe('CE200FBF5CA0A662FF470E4164FCE75052E6D0276D2FB04813A53CAEEE7CBE6E');
    expect(sha256(readFileSync(repeatPath))).toBe('41136EA2E9E5EF802312FCD085E052A5762C59978B1D800CAD72F3C8FF549BA4');
    expect(baseline.cleanup.isolatedExcelProcessId).not.toBe(repeat.cleanup.isolatedExcelProcessId);
  });

  it('重算21列及联合IEEE-754 SHA，并证明A/B逐项Object.is', () => {
    const left = parse(baselinePath).extraction.table;
    const right = parse(repeatPath).extraction.table;
    expect(Object.keys(left.columns).sort()).toEqual([...references].sort());
    expect(left.trials).toHaveLength(1000);
    expect(right.trials).toHaveLength(1000);
    for (const reference of references) {
      const leftValues = left.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      const rightValues = right.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      expect(leftValues.every(Number.isFinite)).toBe(true);
      expect(leftValues.every((value, index) => Object.is(value, rightValues[index]))).toBe(true);
      expect(left.columnSha256[reference]).toBe(sequenceSha(leftValues));
      expect(right.columnSha256[reference]).toBe(left.columnSha256[reference]);
    }
    const jointValues = left.trials.flatMap((row) => references.map((reference) => row[reference]!));
    expect(left.jointSha256).toBe(sequenceSha(jointValues));
    expect(right.jointSha256).toBe(left.jointSha256);
    expect(left.jointSha256).toBe('0033A8A1011536783E82611746B9B0D502E7F97A4F7D90945B71A659E1E2B336');
    expect(left.columnSha256['Model!U4']).toBe('186B4FDE22278CED39918E5AEDF587FB2F7FC72ADCB4347B2D8C40E4F959249A');
  });

  it('公开序列证据不伪称相关性、自主RNG或产品/Oracle parity', () => {
    const serialized = `${readFileSync(baselinePath, 'utf8')}\n${readFileSync(repeatPath, 'utf8')}`;
    expect(serialized).not.toMatch(/CB_DATA_|CBCR_|autonomousRngParity|oracleParityClaimed|productRunId|productModelHash/);
    expect(serialized).toMatch(/Trial Values/);
    expect(serialized).not.toMatch(/"correlationCoefficient"\s*:|"correlationMatrix"\s*:/);
  });

  it('聚合证据绑定A/B与可见U4公式回放，但相关性和自主运行仍保持未解决', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as any;
    expect(sha256(readFileSync(evidencePath))).toBe('B7893DD9EE6B01C0B0B1B60A3C5B2EB77ACCA03A50FDD5A343905B0F87A61BC6');
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'critical-path-public-trial-input-evidence', status: 'captured-public-trial-sequences',
      sources: { baseline: { sha256: 'CE200FBF5CA0A662FF470E4164FCE75052E6D0276D2FB04813A53CAEEE7CBE6E' }, repeat: { sha256: '41136EA2E9E5EF802312FCD085E052A5762C59978B1D800CAD72F3C8FF549BA4' }, oracleWorkbook: { sha256: workbookSha }, forecastReference: 'Model!U4' },
      repeat: { exact: true, objectIs: true, jointSha256: '0033A8A1011536783E82611746B9B0D502E7F97A4F7D90945B71A659E1E2B336' },
      formulaReplay: { status: 'ready', visibleFormulaConfirmed: true, target: { reference: 'Model!U4', formula: '=IF(T4<0.0001,1,0)' }, replayedTrialCount: 1000, exactMatchCount: 1000, sequenceSha256: '186B4FDE22278CED39918E5AEDF587FB2F7FC72ADCB4347B2D8C40E4F959249A', firstDifference: null, maxAbsoluteDifference: 0 },
      correlationContract: { status: 'unresolved' },
      lineage: { executionMode: 'public-trial-values-capture', oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, oracleParityClaimed: false },
    });
    expect(evidence.request).toMatchObject({ assumptionReferences, expectedReferences: references, trials: 1000, seed: 999 });
    expect(evidence.security).toEqual({ sourceReadOnly: true, macrosDisabled: true, externalLinksUpdated: false, sourceWorkbookWritten: false, sourceWorkbookVbaExecuted: false, privatePayloadRead: false, processExited: true, forcedTermination: false });
    const u4 = parse(baselinePath).extraction.table.trials.map((row) => row['Model!U4']!);
    expect(evidence.formulaReplay.sequenceSha256).toBe(sequenceSha(u4));
    const builder = readFileSync(builderPath, 'utf8');
    expect(builder).not.toMatch(/Date\.now|Math\.random|CB_DATA_|CBCR_|Oracle\.CrystalBall|process\.dlopen/i);
    expect(builder).toMatch(/generatedAt:\s*baseline\.value\.generatedAt/);
  });
});
