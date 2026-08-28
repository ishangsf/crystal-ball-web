import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const root = resolve(import.meta.dirname, '..');
const paths = {
  baseline: resolve(root, 'artifacts/roi-public-trial-values-raw-a.json'),
  repeat: resolve(root, 'artifacts/roi-public-trial-values-raw-b.json'),
  investigation: resolve(root, 'artifacts/roi-input-contract-investigation.json'),
  output: resolve(root, 'artifacts/roi-public-trial-input-evidence.json'),
};
const workbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const forecastReference = 'ROI Model!D15';
const assumptionReferences = [21, 25, 30, 34, 38].flatMap((row) => ['D', 'E', 'F', 'G', 'H'].map((column) => `ROI Model!${column}${row}`));
const expectedReferences = [...assumptionReferences, forecastReference];

type JsonFile<T> = { value: T; sha256: string };
type TrialRow = { trialIndex: number; [reference: string]: number };
type Capture = {
  status: string;
  generatedAt: string;
  source: { product: string; workbookPath: string; workbookSha256: string; workbookSha256After: string; sourceWorkbookModified: boolean; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; privateOraclePayloadRead: boolean };
  request: { sheetName: string; forecastReference: string; expectedReferences: string[] };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string; runUserMacros: boolean };
  execution: { completedTrials: number; commands: string[]; shapeObservations: Array<Record<string, unknown>>; cbLoadedObservations: Array<{ loaded: boolean }> };
  cleanup: { forcedTermination: boolean; processExited: boolean };
  extraction: { table: { status: string; rowCount: number; columnCount: number; headerRowOffset: number; dataStartRowOffset: number; headerRowCount: number; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
};
type Investigation = {
  status: string;
  scope: { workbookPath: string; workbookWritten: boolean; macrosExecuted: boolean; externalLinksUpdated: boolean; privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean };
  sourceBinding: { workbookSha256: string; referenceWorkbookSha256: string; hashMatchesReference: boolean; sourceReadOnly: boolean; sourceMacrosDisabled: boolean; sourceExternalLinksUpdated: boolean };
  formulaContract?: { target?: { reference?: string; formula?: string }; dependencyClosure?: { formulaCount?: number; inputLeafCount?: number; unresolvedReferenceCount?: number; formulas?: Array<{ reference: string; formula: string; parseError: string | null }> } };
  confirmedReferenceContract?: { target?: { reference?: string; formula?: string }; dependencyClosure?: { formulaCount?: number; inputLeafCount?: number; unresolvedReferenceCount?: number } };
};

function sha256(bytes: Uint8Array | string): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): JsonFile<T> { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function exactSequence(left: readonly number[], right: readonly number[]): boolean { return left.length === right.length && left.every((value, index) => Object.is(value, right[index])); }
function binarySequenceSha256(values: readonly number[]): string {
  const encoded = values.map((value) => {
    requireCondition(Number.isFinite(value), 'Trial Values 序列必须全部为有限数值。');
    const buffer = new ArrayBuffer(8); const view = new DataView(buffer); view.setFloat64(0, value, false);
    return view.getBigUint64(0, false).toString(16).padStart(16, '0');
  }).join('\n') + '\n';
  return sha256(new TextEncoder().encode(encoded));
}
function ulpDistance(left: number, right: number): number {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.POSITIVE_INFINITY;
  const buffer = new ArrayBuffer(8); const view = new DataView(buffer);
  view.setFloat64(0, left, false); const leftBits = view.getBigInt64(0, false);
  view.setFloat64(0, right, false); const rightBits = view.getBigInt64(0, false);
  const ordered = (bits: bigint) => bits < 0n ? 0x8000000000000000n - bits : bits + 0x8000000000000000n;
  const distance = ordered(leftBits) - ordered(rightBits);
  const absolute = distance < 0n ? -distance : distance;
  return absolute > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(absolute);
}
function summary(values: readonly number[]) {
  requireCondition(values.length === 1000 && values.every(Number.isFinite), '摘要输入必须是 1000 条有限值。');
  let minimum = values[0]!; let maximum = values[0]!; let sum = 0;
  for (const value of values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); sum += value; }
  return { count: values.length, finiteCount: values.length, minimum, maximum, mean: sum / values.length };
}
function validateCapture(capture: Capture, label: string) {
  requireCondition(capture.status === 'completed', `${label} Trial Values 未 completed。`);
  requireCondition(capture.source.product === 'Oracle Crystal Ball' && capture.source.workbookSha256 === workbookSha256 && capture.source.workbookSha256After === workbookSha256 && !capture.source.sourceWorkbookModified, `${label} 来源 SHA 或修改状态无效。`);
  requireCondition(capture.source.workbookReadOnly && capture.source.workbookMacrosDisabled && !capture.source.externalLinksUpdated && !capture.source.sourceWorkbookSaved && !capture.source.sourceWorkbookVbaExecuted && !capture.source.privateOraclePayloadRead, `${label} 只读/禁宏/不保存/无私有载荷合同无效。`);
  requireCondition(capture.request.sheetName === 'ROI Model' && capture.request.forecastReference === forecastReference && new Set(capture.request.expectedReferences).size === expectedReferences.length && capture.request.expectedReferences.every((reference) => expectedReferences.includes(reference)), `${label} ExpectedReferences 不完整。`);
  requireCondition(capture.runConfiguration.trials === 1000 && capture.runConfiguration.seed === 999 && capture.runConfiguration.samplingMethod === 'monte-carlo' && capture.runConfiguration.useSameRandomNumbers && capture.runConfiguration.percentileDirection === 'below' && capture.runConfiguration.runUserMacros === false, `${label} 固定运行配置无效。`);
  requireCondition(capture.execution.completedTrials === 1000 && capture.execution.commands.includes('CBLoaded') && capture.execution.commands.includes('RunRun') && capture.execution.commands.includes('ExtractDataND'), `${label} 运行审计不完整。`);
  requireCondition(capture.execution.cbLoadedObservations.length > 0 && capture.execution.cbLoadedObservations.every((observation) => observation.loaded === true), `${label} CBLoaded 未稳定完成。`);
  requireCondition(capture.execution.shapeObservations.some((observation) => observation.rank === 2 && observation.rows === 1003 && observation.columns === 32 && observation.cellCount === 32096), `${label} Trial Values 矩阵形状不符合 1003×32。`);
  requireCondition(capture.cleanup.processExited && !capture.cleanup.forcedTermination, `${label} 隔离 Excel 清理不完整。`);
  const table = capture.extraction.table;
  requireCondition(table.status === 'completed' && table.rowCount === 1003 && table.columnCount === 32 && table.headerRowOffset === 1 && table.dataStartRowOffset === 3 && table.headerRowCount === 2 && table.trials.length === 1000, `${label} Trial Values 表形状或行数无效。`);
  const columns: Record<string, number[]> = {};
  for (const reference of expectedReferences) {
    requireCondition(Number.isInteger(table.columns[reference]), `${label} 缺少列映射 ${reference}。`);
    const values = table.trials.map((row, index) => { requireCondition(row.trialIndex === index, `${label} trialIndex 不连续。`); const value = row[reference]; requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} ${reference} 含非有限值。`); return value; });
    columns[reference] = values;
    requireCondition(table.columnSha256[reference] === binarySequenceSha256(values), `${label} ${reference} 列 SHA 重算不一致。`);
  }
  // The capture computes the joint digest in its public extraction-column
  // order. Preserve that order while validating the set independently above.
  const joint = table.trials.flatMap((row) => capture.request.expectedReferences.map((reference) => row[reference]!));
  requireCondition(table.jointSha256 === binarySequenceSha256(joint), `${label} 联合序列 SHA 重算不一致。`);
  return { table, columns };
}

const baseline = readJson<Capture>(paths.baseline);
const repeat = readJson<Capture>(paths.repeat);
const investigation = readJson<Investigation>(paths.investigation);
const first = validateCapture(baseline.value, 'A');
const second = validateCapture(repeat.value, 'B');
requireCondition(first.table.jointSha256 === '261EDE3349C91DBF5CE23790202F3B7A052B23FCA8D37D4DA40FB3C4C9F885E7' && first.table.jointSha256 === second.table.jointSha256, 'ROI A/B 联合序列 SHA 不符合绑定证据。');
for (const reference of expectedReferences) requireCondition(exactSequence(first.columns[reference]!, second.columns[reference]!), `ROI A/B ${reference} 逐值 Object.is 不一致。`);
requireCondition(investigation.value.sourceBinding.workbookSha256 === workbookSha256 && investigation.value.sourceBinding.referenceWorkbookSha256 === workbookSha256 && investigation.value.sourceBinding.hashMatchesReference && investigation.value.sourceBinding.sourceReadOnly && investigation.value.sourceBinding.sourceMacrosDisabled && !investigation.value.sourceBinding.sourceExternalLinksUpdated, 'ROI 标准工作簿来源合同无效。');
requireCondition(!investigation.value.scope.workbookWritten && !investigation.value.scope.macrosExecuted && !investigation.value.scope.externalLinksUpdated && !investigation.value.scope.privateOraclePayloadRead && !investigation.value.scope.privateOraclePayloadInterpreted, 'ROI 可见公式调查违反只读/无宏/无私有载荷合同。');

const workbookPath = investigation.value.scope.workbookPath;
const workbookBytes = new Uint8Array(readFileSync(workbookPath));
requireCondition(sha256(workbookBytes) === workbookSha256, 'ROI 标准工作簿 SHA-256 与绑定 reference 不一致。');
const parsed = importXlsxForCompatibilityValidation(workbookBytes);
requireCondition(parsed.sheets.includes('ROI Model'), 'ROI 标准工作簿缺少可见 ROI Model 工作表。');
const baseCells = parsed.sheetCells['ROI Model'];
requireCondition(baseCells?.D15?.formula === '=IF(ISERROR(IRR(C53:H53))=TRUE,"N/A",IRR(C53:H53))', 'ROI Model!D15 可见公式不一致。');
const visibleFormulaCount = Object.values(baseCells ?? {}).filter((cell) => typeof cell.formula === 'string' && cell.formula.length > 0).length;
requireCondition(visibleFormulaCount > 0, 'ROI 可见公式链为空。');

let mismatchCount = 0; let maxAbsoluteDifference = 0; let maxDifferenceTrialIndex: number | null = null; let firstDifference: Record<string, unknown> | null = null;
const ulpDistribution = new Map<number, number>();
const replayedValues: number[] = [];
for (const [index, row] of first.table.trials.entries()) {
  const injected = structuredClone(parsed.sheetCells);
  for (const reference of assumptionReferences) {
    const address = reference.slice(reference.indexOf('!') + 1);
    requireCondition(injected['ROI Model']?.[address] !== undefined, `ROI 可见假设单元格缺失：${reference}。`);
    injected['ROI Model']![address]!.value = row[reference];
  }
  const recalculated = recalculateWorkbookCells(injected, { preserveValuesOnEvaluationError: false, definedNames: parsed.definedNames });
  requireCondition(recalculated.diagnostics.length === 0, `ROI 第 ${index} 条可见公式重算失败：${recalculated.diagnostics[0]?.message ?? '未知诊断'}。`);
  const value = recalculated.sheetCells['ROI Model']?.D15?.value;
  requireCondition(typeof value === 'number' && Number.isFinite(value), `ROI 第 ${index} 条 D15 不是有限数值。`);
  replayedValues.push(value);
  const oracle = row[forecastReference]!;
  if (!Object.is(value, oracle)) {
    mismatchCount += 1; const difference = Math.abs(value - oracle); if (difference > maxAbsoluteDifference) { maxAbsoluteDifference = difference; maxDifferenceTrialIndex = index; }
    const ulps = ulpDistance(value, oracle); ulpDistribution.set(ulps, (ulpDistribution.get(ulps) ?? 0) + 1);
    if (firstDifference === null) firstDifference = { trialIndex: index, replayedValue: value, oracleValue: oracle, absoluteDifference: difference, ulpDistance: ulps };
  }
}
const formulaReplayExact = mismatchCount === 0;
const formulaReplay = { status: formulaReplayExact ? 'ready' : 'blocked-non-bit-exact', evidenceSha256: investigation.sha256, visibleFormulaConfirmed: true, replayedTrialCount: replayedValues.length, exactMatchCount: replayedValues.length - mismatchCount, mismatchCount, maxAbsoluteDifference, maxDifferenceTrialIndex, firstDifference, ulpDistribution: Object.fromEntries([...ulpDistribution.entries()].sort((left, right) => left[0] - right[0])), sequenceSha256: binarySequenceSha256(replayedValues), oracleSequenceSha256: binarySequenceSha256(first.columns[forecastReference]!), diagnostics: formulaReplayExact ? ['标准 XLSX 可见公式链重算与公开 D15 逐项 Object.is 一致。'] : ['标准 XLSX 可见公式链可重算，但现有公式引擎与公开 Oracle D15 存在逐项 binary64 差异；按合同 fail-closed，不生成 external-sequence OpenModel 回放。'] };
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'roi-public-trial-input-evidence',
  status: 'captured-public-trial-sequences',
  generatedAt: baseline.value.generatedAt,
  sources: { baseline: { path: paths.baseline, sha256: baseline.sha256 }, repeat: { path: paths.repeat, sha256: repeat.sha256 }, investigation: { path: paths.investigation, sha256: investigation.sha256 }, workbook: { path: workbookPath, sha256: workbookSha256 } },
  request: { sheetName: 'ROI Model', forecastReference, assumptionReferences, expectedReferences, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  captures: [baseline.value, repeat.value].map((capture, index) => ({ label: index === 0 ? 'A' : 'B', inputArtifactSha256: index === 0 ? baseline.sha256 : repeat.sha256, generatedAt: capture.generatedAt, sourceWorkbookSha256: capture.source.workbookSha256, sourceWorkbookReadOnly: capture.source.workbookReadOnly, sourceWorkbookWritten: capture.source.sourceWorkbookSaved, sourceWorkbookMacrosDisabled: capture.source.workbookMacrosDisabled, privateOraclePayloadRead: capture.source.privateOraclePayloadRead, trials: capture.runConfiguration.trials, seed: capture.runConfiguration.seed, samplingMethod: capture.runConfiguration.samplingMethod, useSameRandomNumbers: capture.runConfiguration.useSameRandomNumbers, processExited: capture.cleanup.processExited, forcedTermination: capture.cleanup.forcedTermination })),
  repeat: { runs: ['A', 'B'], sourceSha256Equal: baseline.value.source.workbookSha256 === repeat.value.source.workbookSha256, configurationEqual: true, columnsObjectIsExact: true, jointSha256: first.table.jointSha256, exact: true },
  sequences: { columns: Object.fromEntries(expectedReferences.map((reference) => [reference, { column: first.table.columns[reference], sha256: binarySequenceSha256(first.columns[reference]!), summary: summary(first.columns[reference]!) }])), jointSha256: first.table.jointSha256, trialCount: 1000 },
  visibleFormulaContract: { target: { reference: forecastReference, formula: baseCells!.D15!.formula }, visibleFormulaCount, investigationFormulaCount: investigation.value.formulaContract?.dependencyClosure?.formulaCount ?? null, unresolvedReferenceCount: investigation.value.formulaContract?.dependencyClosure?.unresolvedReferenceCount ?? null },
  formulaReplay,
  externalSequenceFormulaReplay: formulaReplay,
  correlationContract: { status: 'unresolved', coefficientCount: 0, diagnostics: ['本证据仅绑定边际 Trial Values；未读取或解释 CBCR/私有相关性载荷，不声称联合相关性。'] },
  autonomousRngAlgorithm: { status: 'unresolved', diagnostics: ['公开证据未披露 RNG 家族、seed 扩展、抽样顺序或逆分布变换。'] },
  lineage: { executionMode: 'public-trial-values-capture', oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, productModelHash: null, oracleParityClaimed: false },
  diagnostics: ['两次固定 1000/999/Monte Carlo/same/below 公开提取的 26 列逐值及联合 SHA-256 完全一致。', formulaReplayExact ? '标准可见 ROI 公式链已完成 D15 逐项严格回放。' : `标准可见 ROI 公式链重算 ${replayedValues.length - mismatchCount}/1000 条 Object.is；${mismatchCount} 条存在 binary64 差异，最大绝对差 ${maxAbsoluteDifference}，因此 external-sequence 回放保持 blocked。`],
};
writeFileSync(paths.output, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath: paths.output, status: output.status, formulaReplay: output.externalSequenceFormulaReplay.status, exactMatchCount: output.externalSequenceFormulaReplay.exactMatchCount, mismatchCount, maxAbsoluteDifference, outputSha256: sha256(readFileSync(paths.output)) }, null, 2)}\n`);
