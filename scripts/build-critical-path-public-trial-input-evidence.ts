import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const root = fileURLToPath(new URL('..', import.meta.url));
const sourcePath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Critical Path.xlsx';
const sourceSha256 = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';
const references = Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`);
const forecastReference = 'Model!U4';
const expectedReferences = [...references, forecastReference];
const paths = {
  baseline: `${root}/artifacts/critical-path-public-trial-values-raw-a.json`,
  repeat: `${root}/artifacts/critical-path-public-trial-values-raw-b.json`,
  output: `${root}/artifacts/critical-path-public-trial-input-evidence.json`,
};

type Row = { trialIndex: number; [reference: string]: number };
type TrialTable = { status: string; rowCount: number; columnCount: number; dataStartRowOffset: number; trials: Row[]; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string };
type Capture = {
  schemaVersion: string; status: string; generatedAt: string;
  source: Record<string, unknown>; request: Record<string, unknown>; runConfiguration: Record<string, unknown>;
  execution: Record<string, unknown>; cleanup: Record<string, unknown>; extraction: { table: TrialTable };
};

function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function finite(value: unknown, label: string): number { requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`); return value; }
function exact(left: readonly number[], right: readonly number[]): boolean { return left.length === right.length && left.every((value, index) => Object.is(value, right[index])); }
function binarySequenceSha256(values: readonly number[]): string {
  const text = values.map((value) => { finite(value, 'Trial Values'); const bytes = new ArrayBuffer(8); const view = new DataView(bytes); view.setFloat64(0, value, false); return view.getBigUint64(0, false).toString(16).padStart(16, '0'); }).join('\n') + '\n';
  return sha256(new TextEncoder().encode(text));
}
function summary(values: readonly number[]) {
  requireCondition(values.length === 1000 && values.every(Number.isFinite), '摘要必须包含 1000 条有限值。');
  let minimum = values[0]!; let maximum = values[0]!; let sum = 0;
  for (const value of values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); sum += value; }
  return { count: values.length, finiteCount: values.length, minimum, maximum, mean: sum / values.length };
}
function recordSecurity(capture: Capture, label: string): void {
  requireCondition(capture.status === 'completed', `${label} capture 未完成。`);
  const source = capture.source;
  requireCondition(source.product === 'Oracle Crystal Ball' && source.workbookSha256 === sourceSha256 && source.workbookSha256After === sourceSha256 && source.sourceWorkbookModified === false, `${label} 来源 SHA/修改状态无效。`);
  requireCondition(source.workbookReadOnly === true && source.workbookMacrosDisabled === true && source.externalLinksUpdated === false && source.sourceWorkbookSaved === false && source.sourceWorkbookVbaExecuted === false && source.privateOraclePayloadRead === false, `${label} 只读/禁宏/不保存/私有载荷安全字段无效。`);
  const request = capture.request;
  requireCondition(request.sheetName === 'Model' && request.forecastReference === forecastReference && JSON.stringify(request.expectedReferences) === JSON.stringify(expectedReferences), `${label} ExpectedReferences 不符合 N4:N23 + U4 合同。`);
  const config = capture.runConfiguration;
  requireCondition(config.trials === 1000 && config.seed === 999 && config.samplingMethod === 'monte-carlo' && config.useSameRandomNumbers === true && config.percentileDirection === 'below' && config.runUserMacros === false, `${label} 固定运行配置无效。`);
  const execution = capture.execution;
  requireCondition(execution.completedTrials === 1000 && Array.isArray(execution.cbLoadedObservations) && execution.cbLoadedObservations.length > 0 && (execution.cbLoadedObservations as Array<Record<string, unknown>>).every((item) => item.loaded === true), `${label} CBLoaded/试验数无效。`);
  const cleanup = capture.cleanup;
  requireCondition(cleanup.processExited === true && cleanup.forcedTermination === false, `${label} 隔离 Excel 清理不完整。`);
}
function extract(capture: Capture, label: string): Record<string, number[]> {
  recordSecurity(capture, label);
  const table = capture.extraction.table;
  requireCondition(table.status === 'completed' && table.rowCount === 1003 && table.columnCount === 42 && table.dataStartRowOffset === 3 && table.trials.length === 1000, `${label} 表形状/行数无效。`);
  requireCondition(expectedReferences.every((reference) => Number.isInteger(table.columns[reference]) && table.columns[reference] >= 1 && table.columns[reference] <= table.columnCount), `${label} 列映射不完整。`);
  const columns: Record<string, number[]> = {};
  for (const reference of expectedReferences) {
    const values = table.trials.map((row: Row, index: number) => { requireCondition(row.trialIndex === index, `${label} trialIndex 不连续。`); return finite(row[reference], `${label} ${reference}[${index}]`); });
    columns[reference] = values;
    requireCondition(table.columnSha256[reference] === binarySequenceSha256(values), `${label} ${reference} SHA 重算不一致。`);
  }
  const joint = table.trials.flatMap((row: Row) => expectedReferences.map((reference) => finite(row[reference], `${label} joint`)));
  requireCondition(table.jointSha256 === binarySequenceSha256(joint), `${label} joint SHA 重算不一致。`);
  return columns;
}

function assertFormula(cells: Record<string, { formula?: unknown }>, address: string, formula: string): void { requireCondition(cells[address]?.formula === formula, `Model!${address} 可见公式应为 ${formula}。`); }

const baseline = readJson<Capture>(paths.baseline); const repeat = readJson<Capture>(paths.repeat);
const a = extract(baseline.value, 'A'); const b = extract(repeat.value, 'B');
for (const reference of expectedReferences) requireCondition(exact(a[reference]!, b[reference]!), `A/B ${reference} Object.is 不一致。`);
const sourceBytes = new Uint8Array(readFileSync(sourcePath)); requireCondition(sha256(sourceBytes) === sourceSha256, 'Critical Path 标准工作簿 SHA 不一致。');
const workbook = importXlsxForCompatibilityValidation(sourceBytes); const cells = workbook.sheetCells.Model; requireCondition(cells !== undefined, '标准工作簿缺少 Model。');
for (let r = 4; r <= 23; r += 1) { requireCondition(cells[`N${r}`] !== undefined, `Model!N${r} 不存在。`); }
assertFormula(cells, 'U4', '=IF(T4<0.0001,1,0)'); assertFormula(cells, 'T4', '=R4-P4');
const expectedFormulas: Record<string, string> = { Q3: '=P3+N3', P4: '=Q3', Q4: '=P4+N4', P5: '=Q4+F5', Q5: '=P5+N5', P6: '=Q5', Q6: '=P6+N6', P7: '=P5+F7', Q7: '=P7+N7', P8: '=Q7', Q8: '=P8+N8', P9: '=MAX(Q6,Q8)', Q9: '=P9+N9', P10: '=Q9+F10', Q10: '=P10+N10', P11: '=Q9+F11', Q11: '=P11+N11', P12: '=P9+F12', Q12: '=P12+N12', P13: '=MAX(Q10:Q12)', Q13: '=P13+N13', P14: '=Q13+F14', Q14: '=P14+N14', P15: '=Q3', Q15: '=P15+N15', P16: '=Q15+F16', Q16: '=P16+N16', P17: '=P16+F17', Q17: '=P17+N17', P18: '=Q17', Q18: '=P18+N18', P19: '=MAX(Q14,Q18)', Q19: '=P19+N19', P20: '=Q19', Q20: '=P20+N20', P21: '=Q20', Q21: '=P21+N21', P22: '=Q20', Q22: '=P22+N22', P23: '=MAX(Q21:Q22)', Q23: '=P23+N23' };
for (const [address, formula] of Object.entries(expectedFormulas)) assertFormula(cells, address, formula);
const replayed = baseline.value.extraction.table.trials.map((row: Row, index: number) => {
  const injected = structuredClone(workbook.sheetCells);
  const model = injected.Model;
  requireCondition(model !== undefined, `注入第 ${index} 条时缺少 Model。`);
  for (let task = 4; task <= 23; task += 1) model[`N${task}`] = { ...model[`N${task}`], value: finite(row[`Model!N${task}`], `N${task}`) };
  const recalculated = recalculateWorkbookCells(injected, { preserveValuesOnEvaluationError: false, definedNames: workbook.definedNames });
  requireCondition(recalculated.diagnostics.length === 0, `公开公式链第 ${index} 条重算失败：${recalculated.diagnostics[0]?.message ?? '未知错误'}`);
  return finite(recalculated.sheetCells.Model?.U4?.value, `U4[${index}]`);
});
const observed = a[forecastReference]!; requireCondition(exact(replayed, observed), '可见公式链 U4 未与 Oracle Trial Values 1000/1000 Object.is 一致。');
const output = {
  schemaVersion: '1.0.0', evidenceType: 'critical-path-public-trial-input-evidence', status: 'captured-public-trial-sequences', generatedAt: baseline.value.generatedAt,
  sources: { baseline: { path: paths.baseline, sha256: baseline.sha256 }, repeat: { path: paths.repeat, sha256: repeat.sha256 }, oracleWorkbook: { path: sourcePath, sha256: sourceSha256 }, forecastReference },
  request: { sheetName: 'Model', assumptionReferences: references, forecastReference, expectedReferences, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  security: { sourceReadOnly: true, macrosDisabled: true, externalLinksUpdated: false, sourceWorkbookWritten: false, sourceWorkbookVbaExecuted: false, privatePayloadRead: false, processExited: true, forcedTermination: false },
  captures: [{ label: 'A', inputSha256: baseline.sha256, generatedAt: baseline.value.generatedAt, jointSha256: baseline.value.extraction.table.jointSha256 }, { label: 'B', inputSha256: repeat.sha256, generatedAt: repeat.value.generatedAt, jointSha256: repeat.value.extraction.table.jointSha256 }],
  repeat: { exact: true, objectIs: true, jointSha256: baseline.value.extraction.table.jointSha256 },
  sequences: { columns: Object.fromEntries(expectedReferences.map((reference) => [reference, { sha256: binarySequenceSha256(a[reference]!), summary: summary(a[reference]!) }])), jointSha256: baseline.value.extraction.table.jointSha256, trialCount: 1000 },
  formulaReplay: { status: 'ready', visibleFormulaConfirmed: true, target: { reference: forecastReference, formula: '=IF(T4<0.0001,1,0)' }, replayedTrialCount: replayed.length, exactMatchCount: replayed.length, sequenceSha256: binarySequenceSha256(replayed), firstDifference: null, maxAbsoluteDifference: 0, diagnostics: ['标准可见 Model!N4:N23、P/Q/R/T 公式链逐项计算 U4；1000/1000 条与公开 Trial Values Object.is 一致。'] },
  correlationContract: { status: 'unresolved', diagnostics: ['本轮仅有边际 Trial Values；未取得公开且可验证的联合相关性/抽样顺序合同。'] },
  lineage: { executionMode: 'public-trial-values-capture', oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, oracleParityClaimed: false },
  diagnostics: ['两次固定 1000/999/Monte Carlo/same/below 提取的 21 列逐值一致。', '公式回放为公开可见 U4 语义的 external-sequence 证据，不代表自主 RNG 或完整 Oracle parity。'],
};
writeFileSync(paths.output, `${JSON.stringify(output, null, 2)}\n`, 'utf8'); console.log(JSON.stringify({ status: output.status, formulaReplay: output.formulaReplay.status, trialCount: 1000, jointSha256: output.sequences.jointSha256, output: paths.output }, null, 2));
