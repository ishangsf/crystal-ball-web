import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const baselinePath = 'artifacts/roi-public-trial-values-raw-a.json';
const repeatPath = 'artifacts/roi-public-trial-values-raw-b.json';
const workbookSha = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const assumptionReferences = [21, 25, 30, 34, 38].flatMap((row) => ['D', 'E', 'F', 'G', 'H'].map((column) => `ROI Model!${column}${row}`));
const references = [...assumptionReferences, 'ROI Model!D15'];

interface TrialRow { trialIndex: number; [reference: string]: number }
interface Capture {
  schemaVersion: string; evidenceType: string; status: string;
  source: { workbookPath: string; workbookSha256: string; workbookSha256After: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; privateOraclePayloadRead: boolean };
  request: { sheetName: string; forecastReference: string; expectedReferences: string[] };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string; runUserMacros: boolean };
  execution: { completedTrials: number; commands: string[]; shapeObservations: Array<{ rank: number; rows: number; columns: number; cellCount: number }> };
  cleanup: { isolatedExcelProcessId: number; isolatedExcelProcessStartTimeTicks: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
  extraction: { workbookSaved: boolean; publicDataType: string; table: { status: string; rowCount: number; columnCount: number; headerRowOffset: number; dataStartRowOffset: number; headerRowCount: number; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
}

const parse = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Capture;
const sha256 = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex').toUpperCase();
function sequenceSha(values: readonly number[]) {
  return sha256(`${values.map((value) => {
    if (!Number.isFinite(value)) throw new Error('ROI Trial Values 必须有限。');
    const bytes = Buffer.allocUnsafe(8); bytes.writeDoubleBE(value); return bytes.toString('hex');
  }).join('\n')}\n`);
}

function auditCapture(value: Capture): void {
  expect(value).toMatchObject({ schemaVersion: '1.0.0', evidenceType: 'crystal-ball-public-trial-values-extraction', status: 'completed' });
  expect(value.source).toMatchObject({ workbookSha256: workbookSha, workbookSha256After: workbookSha, workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false, sourceWorkbookModified: false, sourceWorkbookSaved: false, sourceWorkbookVbaExecuted: false, privateOraclePayloadRead: false });
  expect(value.source.workbookPath).toMatch(/Return on Investment\.xlsx$/);
  expect(value.request).toMatchObject({ sheetName: 'ROI Model', forecastReference: 'ROI Model!D15' });
  expect([...value.request.expectedReferences].sort()).toEqual([...references].sort());
  expect(value.runConfiguration).toEqual({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', runUserMacros: false });
  expect(value.execution).toMatchObject({ completedTrials: 1000 });
  expect(value.execution.commands).toEqual(expect.arrayContaining(['CBLoaded', 'RunPrefsND', 'RunRun', 'ExtractDataND']));
  expect(value.execution.shapeObservations).toEqual(expect.arrayContaining([expect.objectContaining({ rank: 2, rows: 1003, columns: 32, cellCount: 32096 })]));
  expect(value.cleanup).toMatchObject({ quitRequested: true, forcedTermination: false, processExited: true });
  expect(value.cleanup.isolatedExcelProcessId).toBeGreaterThan(0);
  expect(value.cleanup.isolatedExcelProcessStartTimeTicks).toBeGreaterThan(0);
  expect(value.extraction).toMatchObject({ workbookSaved: false, publicDataType: 'Trial Values', table: { status: 'completed', rowCount: 1003, columnCount: 32, headerRowOffset: 1, dataStartRowOffset: 3, headerRowCount: 2 } });
}

describe('ROI A/B 公开 Trial Values 证据', () => {
  it('绑定只读来源、固定运行配置、公开提取和隔离进程清理', () => {
    const baseline = parse(baselinePath); const repeat = parse(repeatPath);
    auditCapture(baseline); auditCapture(repeat);
    expect(sha256(readFileSync(baselinePath))).toBe('2DD0821E35A31000A2728A50574355EA31ACCA2D7BE3A8B1919DD76800867F13');
    expect(sha256(readFileSync(repeatPath))).toBe('9B32D362079F7AB24569B2C99D0EC56AF2D4D85CEE198073D85216E9CBABB3BD');
    expect(baseline.cleanup.isolatedExcelProcessId).not.toBe(repeat.cleanup.isolatedExcelProcessId);
  });

  it('重算26列及联合 binary64 SHA，并证明A/B逐项Object.is', () => {
    const baseline = parse(baselinePath); const repeat = parse(repeatPath);
    const left = baseline.extraction.table; const right = repeat.extraction.table;
    expect(Object.keys(left.columns).sort()).toEqual([...references].sort());
    expect(left.trials).toHaveLength(1000); expect(right.trials).toHaveLength(1000);
    for (const reference of references) {
      const a = left.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      const b = right.trials.map((row, index) => { expect(row.trialIndex).toBe(index); return row[reference]!; });
      expect(a.every(Number.isFinite)).toBe(true);
      expect(a.every((value, index) => Object.is(value, b[index]))).toBe(true);
      expect(left.columnSha256[reference]).toBe(sequenceSha(a));
      expect(right.columnSha256[reference]).toBe(left.columnSha256[reference]);
    }
    // Joint digest preserves the explicit capture request order; it must not be silently canonicalized.
    const joint = left.trials.flatMap((row) => baseline.request.expectedReferences.map((reference) => row[reference]!));
    expect(left.jointSha256).toBe(sequenceSha(joint));
    expect(right.jointSha256).toBe(left.jointSha256);
    expect(left.jointSha256).toBe('261EDE3349C91DBF5CE23790202F3B7A052B23FCA8D37D4DA40FB3C4C9F885E7');
  });

  it('raw evidence 不得宣称相关系数、自主 RNG、产品运行或完整 parity', () => {
    const serialized = `${readFileSync(baselinePath, 'utf8')}\n${readFileSync(repeatPath, 'utf8')}`;
    expect(serialized).not.toMatch(/CB_DATA_|CBCR_|correlationCoefficient|correlationMatrix|autonomousRngParity|oracleParityClaimed|productRunId|productModelHash/);
    expect(serialized).toMatch(/Trial Values/);
  });
});
