import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const root = resolve(import.meta.dirname, '..');
const sourcePath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Loan Process.xlsx';
const sourceSha256 = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const assumptionReferences = ['Model!C14', 'Model!C16', 'Model!C18', 'Model!C20', 'Model!C24'];
const forecastReference = 'Model!C26';
const expectedReferences = [...assumptionReferences, forecastReference];
const paths = {
  baseline: resolve(root, 'artifacts/crystal-ball-public-trial-values-loan-process-a.json'),
  repeat: resolve(root, 'artifacts/crystal-ball-public-trial-values-loan-process-b.json'),
  query: resolve(root, 'artifacts/crystal-ball-public-assumption-query-loan-process.json'),
  output: resolve(root, 'artifacts/loan-process-public-trial-input-evidence.json'),
};

type JsonFile<T> = { value: T; sha256: string };
type TrialRow = { trialIndex: number; [reference: string]: number };
type TrialTable = {
  status: string;
  rowCount: number;
  columnCount: number;
  headerRowOffset: number;
  dataStartRowOffset: number;
  headerRowCount: number;
  headerPreview: Array<{ rowOffset: number; values: unknown[] }>;
  columns: Record<string, number>;
  columnSha256: Record<string, string>;
  jointSha256: string;
  trials: TrialRow[];
};
type Capture = {
  status: string;
  generatedAt: string;
  source: {
    product: string;
    workbookPath: string;
    workbookSha256: string;
    workbookSha256After: string;
    sourceWorkbookModified: boolean;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
    sourceWorkbookSaved: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privateOraclePayloadRead: boolean;
  };
  request: { sheetName: string; forecastReference: string; expectedReferences: string[]; extractionSheetName: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string; runUserMacros: boolean };
  execution: { commands: string[]; completedTrials: number; cbLoadedObservations: Array<{ loaded: boolean }>; shapeObservations: Array<Record<string, unknown>>; publicHeaderPreview?: unknown };
  cleanup: { isolatedExcelProcessId?: number; isolatedExcelProcessStartTimeTicks?: number; processExited: boolean; forcedTermination: boolean };
  extraction: { table: TrialTable };
};
type Query = {
  schemaVersion: string;
  evidenceType: string;
  capturedAt: string;
  source: { product: string; workbookPath: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean; devKitPath: string };
  request: { assumptionReferences: string[]; forecastReference: string; trials: number; seed: number; dataCount: number };
  run: { status: string; completedTrials: number; samplingMethod: string; useSameRandomNumbers: boolean };
  assumptionPercentiles: Record<string, { values: Record<string, string>; errors: Record<string, string>; diagnostics: { status: string } }>;
  assumptionStatistics: Record<string, { values: Record<string, string>; errors: Record<string, string>; diagnostics: { status: string } }>;
  assumptionData: Record<string, { values: Record<string, string>; errors: Record<string, string> }>;
};

function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): JsonFile<T> { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function finite(value: unknown, label: string): number { requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`); return value; }
function exact(left: readonly number[], right: readonly number[]): boolean { return left.length === right.length && left.every((value, index) => Object.is(value, right[index])); }
function sequenceSha256(values: readonly number[]): string {
  const encoded = values.map((value) => {
    finite(value, 'Trial Values');
    const bytes = new ArrayBuffer(8);
    const view = new DataView(bytes);
    view.setFloat64(0, value, false);
    return view.getBigUint64(0, false).toString(16).padStart(16, '0');
  }).join('\n') + '\n';
  return sha256(new TextEncoder().encode(encoded));
}
function summary(values: readonly number[]) {
  requireCondition(values.length === 1000 && values.every(Number.isFinite), '摘要必须包含 1000 条有限值。');
  let minimum = values[0]!;
  let maximum = values[0]!;
  let sum = 0;
  for (const value of values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); sum += value; }
  return { count: values.length, finiteCount: values.length, minimum, maximum, mean: sum / values.length };
}
function validateCapture(capture: Capture, label: string): { table: TrialTable; columns: Record<string, number[]> } {
  requireCondition(capture.status === 'completed', `${label} Trial Values 未 completed。`);
  const source = capture.source;
  requireCondition(source.product === 'Oracle Crystal Ball' && source.workbookSha256 === sourceSha256 && source.workbookSha256After === sourceSha256 && source.sourceWorkbookModified === false, `${label} 来源 SHA/修改状态无效。`);
  requireCondition(source.workbookReadOnly && source.workbookMacrosDisabled && !source.externalLinksUpdated && !source.sourceWorkbookSaved && !source.sourceWorkbookVbaExecuted && !source.privateOraclePayloadRead, `${label} 只读/禁宏/不保存/不读取私有载荷合同无效。`);
  requireCondition(capture.request.sheetName === 'Model' && capture.request.forecastReference === forecastReference && JSON.stringify(capture.request.expectedReferences) === JSON.stringify(expectedReferences), `${label} 公开引用集合无效。`);
  const config = capture.runConfiguration;
  requireCondition(config.trials === 1000 && config.seed === 999 && config.samplingMethod === 'monte-carlo' && config.useSameRandomNumbers && config.percentileDirection === 'below' && config.runUserMacros === false, `${label} 固定运行配置无效。`);
  requireCondition(capture.execution.completedTrials === 1000 && capture.execution.commands.includes('CBLoaded') && capture.execution.commands.includes('ExtractDataND'), `${label} 运行审计不完整。`);
  requireCondition(capture.execution.cbLoadedObservations.length > 0 && capture.execution.cbLoadedObservations.every((item) => item.loaded === true), `${label} CBLoaded 未稳定完成。`);
  requireCondition(capture.cleanup.processExited && !capture.cleanup.forcedTermination, `${label} 隔离 Excel 清理不完整。`);
  const table = capture.extraction.table;
  requireCondition(table.status === 'completed' && table.rowCount === 1003 && table.columnCount === 7 && table.headerRowOffset === 1 && table.dataStartRowOffset === 3 && table.headerRowCount === 2 && table.trials.length === 1000, `${label} 表形状/表头/行数无效。`);
  const columnIndexes = expectedReferences.map((reference) => table.columns[reference]);
  requireCondition(Object.keys(table.columns).length === expectedReferences.length && columnIndexes.every((value) => Number.isInteger(value) && value >= 1 && value <= table.columnCount) && new Set(columnIndexes).size === expectedReferences.length, `${label} 公开表头列映射不完整。`);
  const columns: Record<string, number[]> = {};
  for (const reference of expectedReferences) {
    const values = table.trials.map((row, index) => {
      requireCondition(row.trialIndex === index, `${label} ${reference} trialIndex 不连续。`);
      return finite(row[reference], `${label} ${reference}[${index}]`);
    });
    columns[reference] = values;
    requireCondition(table.columnSha256[reference] === sequenceSha256(values), `${label} ${reference} 列 SHA 重算不一致。`);
  }
  const joint = table.trials.flatMap((row) => expectedReferences.map((reference) => finite(row[reference], `${label} joint`)));
  requireCondition(table.jointSha256 === sequenceSha256(joint), `${label} 联合 SHA 重算不一致。`);
  return { table, columns };
}
function validateQuery(query: Query): void {
  requireCondition(query.schemaVersion === '1.0.0' && query.evidenceType === 'crystal-ball-devkit-public-assumption-query', 'Loan Process 公开假设查询 schema 不匹配。');
  requireCondition(query.source.product === 'Oracle Crystal Ball' && query.source.workbookPath === sourcePath && query.source.workbookReadOnly && query.source.workbookMacrosDisabled && !query.source.externalLinksUpdated, 'Loan Process 查询来源安全字段无效。');
  requireCondition(JSON.stringify(query.request.assumptionReferences) === JSON.stringify(assumptionReferences) && query.request.forecastReference === forecastReference && query.request.trials === 1000 && query.request.seed === 999 && query.request.dataCount === 1000, 'Loan Process 查询引用/配置无效。');
  requireCondition(query.run.status === 'completed' && query.run.completedTrials === 1000 && query.run.samplingMethod === 'monte-carlo' && query.run.useSameRandomNumbers, 'Loan Process 查询运行未完成。');
  for (const reference of assumptionReferences) {
    const percentiles = query.assumptionPercentiles[reference];
    const statistics = query.assumptionStatistics[reference];
    const data = query.assumptionData[reference];
    requireCondition(percentiles?.diagnostics.status === 'raw-values-available' && Object.keys(percentiles.values).length === 11 && Object.keys(percentiles.errors).length === 0, `${reference} 公开分位结果不完整。`);
    requireCondition(statistics?.diagnostics.status === 'raw-values-available' && Object.keys(statistics.values).length === 20, `${reference} 公开统计结果不完整。`);
    requireCondition(data && Object.keys(data.values).length === 0 && Object.keys(data.errors).length > 0, `${reference} GetAssumData 应明确保持 unavailable。`);
  }
}

const baseline = readJson<Capture>(paths.baseline);
const repeat = readJson<Capture>(paths.repeat);
const query = readJson<Query>(paths.query);
const first = validateCapture(baseline.value, 'A');
const second = validateCapture(repeat.value, 'B');
validateQuery(query.value);
for (const reference of expectedReferences) requireCondition(exact(first.columns[reference]!, second.columns[reference]!), `A/B ${reference} 逐值 Object.is 不一致。`);
requireCondition(first.table.jointSha256 === '2653198D8C36837643431E72212939455E622C5EBF072A363A8603FD5E6E5037' && first.table.jointSha256 === second.table.jointSha256, 'Loan Process 联合序列 SHA 不符合 A/B 公开证据。');
requireCondition(JSON.stringify(first.table.headerPreview) === JSON.stringify(second.table.headerPreview), 'A/B 公开表头预览不一致。');

const sourceBytes = new Uint8Array(readFileSync(sourcePath));
requireCondition(sha256(sourceBytes) === sourceSha256, 'Loan Process 标准工作簿 SHA 不一致。');
const workbook = importXlsxForCompatibilityValidation(sourceBytes);
const model = workbook.sheetCells.Model;
requireCondition(model !== undefined, 'Loan Process 标准工作簿缺少 Model 工作表。');
requireCondition(model.C22?.value === 16 && model.C22.formula === undefined, 'Model!C22 必须是可见且未建模为 public assumption 的常量 16。');
requireCondition(model.C26?.formula === '=SUM(C14:C24)', 'Model!C26 可见公式不符合 =SUM(C14:C24)。');
const visibleFormulaCount = Object.values(model).filter((cell) => typeof cell.formula === 'string' && cell.formula.length > 0).length;
requireCondition(visibleFormulaCount > 0, 'Loan Process 可见公式链为空。');
for (const reference of assumptionReferences) {
  const address = reference.slice(reference.indexOf('!') + 1);
  requireCondition(model[address] !== undefined && model[address]!.formula === undefined, `${reference} 必须是可见输入单元格。`);
}
const replayed = first.table.trials.map((row, index) => {
  const injected = structuredClone(workbook.sheetCells);
  requireCondition(injected.Model !== undefined, `第 ${index} 条注入时缺少 Model。`);
  for (const reference of assumptionReferences) {
    const address = reference.slice(reference.indexOf('!') + 1);
    injected.Model![address] = { ...injected.Model![address], value: finite(row[reference], `${reference}[${index}]`) };
  }
  const recalculated = recalculateWorkbookCells(injected, { preserveValuesOnEvaluationError: false, definedNames: workbook.definedNames });
  requireCondition(recalculated.diagnostics.length === 0, `公开公式链第 ${index} 条重算失败：${recalculated.diagnostics[0]?.message ?? '未知诊断'}`);
  return finite(recalculated.sheetCells.Model?.C26?.value, `C26[${index}]`);
});
const observed = first.columns[forecastReference]!;
requireCondition(exact(replayed, observed), '保持 Model!C22=16 的可见 C26 公式链未实现 1000/1000 Object.is 回放。');

const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'loan-process-public-trial-input-evidence',
  status: 'captured-public-trial-sequences',
  generatedAt: baseline.value.generatedAt,
  sources: {
    baseline: { path: paths.baseline, sha256: baseline.sha256, generatedAt: baseline.value.generatedAt },
    repeat: { path: paths.repeat, sha256: repeat.sha256, generatedAt: repeat.value.generatedAt },
    publicAssumptionQuery: { path: paths.query, sha256: query.sha256, capturedAt: query.value.capturedAt },
    oracleWorkbook: { path: sourcePath, sha256: sourceSha256 },
  },
  request: { sheetName: 'Model', assumptionReferences, forecastReference, expectedReferences, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  visibleFormulaContract: { target: { reference: forecastReference, formula: '=SUM(C14:C24)' }, visibleFormulaCount, deterministicConstant: { reference: 'Model!C22', value: 16, publicAssumptionObject: false } },
  captures: [baseline.value, repeat.value].map((capture, index) => ({ label: index === 0 ? 'A' : 'B', inputArtifactSha256: index === 0 ? baseline.sha256 : repeat.sha256, generatedAt: capture.generatedAt, sourceWorkbookSha256: capture.source.workbookSha256, sourceWorkbookSha256After: capture.source.workbookSha256After, sourceWorkbookReadOnly: capture.source.workbookReadOnly, sourceWorkbookWritten: capture.source.sourceWorkbookSaved, sourceWorkbookSaved: capture.source.sourceWorkbookSaved, sourceWorkbookMacrosDisabled: capture.source.workbookMacrosDisabled, externalLinksUpdated: capture.source.externalLinksUpdated, sourceWorkbookVbaExecuted: capture.source.sourceWorkbookVbaExecuted, privateOraclePayloadRead: capture.source.privateOraclePayloadRead, trials: capture.runConfiguration.trials, seed: capture.runConfiguration.seed, samplingMethod: capture.runConfiguration.samplingMethod, useSameRandomNumbers: capture.runConfiguration.useSameRandomNumbers, processExited: capture.cleanup.processExited, forcedTermination: capture.cleanup.forcedTermination })),
  repeat: { runs: ['A', 'B'], sourceSha256Equal: true, configurationEqual: true, columnsObjectIsExact: true, jointSha256: first.table.jointSha256, exact: true },
  sequences: {
    columns: Object.fromEntries(expectedReferences.map((reference) => [reference, { column: first.table.columns[reference], sha256: sequenceSha256(first.columns[reference]!), summary: summary(first.columns[reference]!) }])),
    jointSha256: first.table.jointSha256,
    trialCount: 1000,
  },
  queryEvidence: { status: 'partial-public-assumption-query', artifactSha256: query.sha256, getAssumPercentileStatus: 'raw-values-available', getAssumStatStatus: 'raw-values-available', getAssumDataStatus: 'unavailable', diagnostics: ['旧公开查询脚本未记录 source SHA before/after、PID+StartTime 清理；本字段不升级其安全级别。', 'GetAssumData 未获得公共返回值，不从其缺失推断分布、相关性或 RNG。'] },
  formulaReplay: { status: 'ready', visibleFormulaConfirmed: true, target: { reference: forecastReference, formula: '=SUM(C14:C24)' }, deterministicConstant: { reference: 'Model!C22', value: 16, replayedTrialCount: replayed.length }, replayedTrialCount: replayed.length, exactMatchCount: replayed.length, firstDifference: null, maxAbsoluteDifference: 0, sequenceSha256: sequenceSha256(replayed), oracleSequenceSha256: sequenceSha256(observed), diagnostics: ['标准可见 Model!C14/C16/C18/C20/C24 输入、C22=16 常量和 C26=SUM(C14:C24) 逐条重算；1000/1000 条与公开 C26 Trial Values Object.is 一致。'] },
  externalSequenceFormulaReplay: { status: 'ready', evidenceOnly: true, productRunCreated: false, runId: null, diagnostics: ['该结果仅允许后续 external-sequence 证据接入，不创建自主产品 runId，也不宣称 RNG、相关性或完整 Oracle parity。'] },
  correlationContract: { status: 'unresolved', diagnostics: ['仅绑定边际 Trial Values；未读取或解释 CB_DATA_/CBCR_ 私有载荷，公开相关性合同仍未确认。'] },
  autonomousRngAlgorithm: { status: 'unresolved', diagnostics: ['公开证据未披露 RNG 家族、seed 扩展、抽样顺序或逆分布变换。'] },
  lineage: { executionMode: 'public-trial-values-capture', oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, productModelHash: null, oracleParityClaimed: false },
  diagnostics: ['A/B 两次固定 1000/999/Monte Carlo/same/below 公开提取均为 1003×7，六条公开序列及联合 SHA-256 逐值一致。', 'Model!C22=16 是可见确定性 Step 5 常量，不是当前公开 Trial Values 对象；未从私有载荷推断。', '仅在标准可见公式链完成 external-sequence 证据回放，不代表自主 RNG、相关性或完整 Oracle parity。'],
};
writeFileSync(paths.output, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath: paths.output, status: output.status, formulaReplay: output.formulaReplay.status, exactMatchCount: output.formulaReplay.exactMatchCount, mismatchCount: replayed.length - output.formulaReplay.exactMatchCount, jointSha256: output.sequences.jointSha256, outputSha256: sha256(new TextEncoder().encode(JSON.stringify(output, null, 2) + '\n')) }, null, 2)}\n`);
