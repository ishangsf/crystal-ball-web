import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';

const root = resolve(import.meta.dirname, '..');
const paths = {
  baseline: resolve(root, 'artifacts/crystal-ball-public-trial-values-sales-projection-a.json'),
  repeat: resolve(root, 'artifacts/crystal-ball-public-trial-values-sales-projection-b.json'),
  formula: resolve(root, 'artifacts/sales-projection-input-contract-investigation.json'),
  correlation: resolve(root, 'artifacts/crystal-ball-public-correlation-sales-projection.json'),
  output: resolve(root, 'artifacts/sales-projection-public-trial-input-evidence.json'),
};
const workbookSha256 = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';
const forecastReference = 'Model!F15';
const assumptionReferences = Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`);
const expectedReferences = [...assumptionReferences, forecastReference];
const expectedColumns: Record<string, number> = Object.fromEntries([
  ...assumptionReferences.map((reference, index) => [reference, index + 13]),
  [forecastReference, 12],
]);

type JsonFile<T> = { value: T; sha256: string };
type TrialRow = { trialIndex: number; [reference: string]: number };
type TrialCapture = {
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
  execution: { commands: string[]; completedTrials: number; shapeObservations: Array<Record<string, unknown>>; cbLoadedObservations: Array<{ loaded: boolean }> };
  cleanup: { forcedTermination: boolean; processExited: boolean };
  extraction: { table: { status: string; rowCount: number; columnCount: number; dataStartRowOffset: number; columns: Record<string, number>; columnSha256: Record<string, string>; jointSha256: string; trials: TrialRow[] } };
};
type FormulaEvidence = {
  formulaContract?: { target?: { reference?: string; formula?: string }; recurrence?: Array<Record<string, unknown>> };
  confirmedReferenceContract?: { workbookPath?: string; workbookSha256?: string; forecast?: { reference?: string } };
  status?: string;
};
type CorrelationEvidence = {
  schemaVersion?: string;
  status?: string;
  capturedAt?: string;
  source?: {
    product?: string;
    crystalBallVersion?: string;
    workbookPath?: string;
    workbookSha256?: string;
    workbookSha256After?: string;
    sourceWorkbookModified?: boolean;
    workbookReadOnly?: boolean;
    workbookMacrosDisabled?: boolean;
    externalLinksUpdated?: boolean;
    sourceWorkbookWritten?: boolean;
    privatePayloadRead?: boolean;
    privatePayloadInterpreted?: boolean;
    excelProcessId?: number;
    excelProcessStartTime?: string | null;
  };
  request?: { assumptionReferences?: string[]; pairCount?: number; repeatedCallsPerPair?: number; reverseRepeatedCallsPerPair?: number };
  result?: {
    successfulPairCount?: number;
    repeatMatchedPairCount?: number;
    finiteRangePairCount?: number;
    validDiagonalPairCount?: number;
    symmetricPairCount?: number;
    pairs?: Array<Record<string, unknown>>;
    matrixProbe?: Array<Record<string, unknown>>;
    enumeration?: Array<Record<string, unknown>>;
  };
  interpretation?: { rawValuesOnly?: boolean; correlationSemanticsClaimed?: boolean; message?: string };
  execution?: { cbLoadedObservations?: Array<{ loaded?: boolean }>; commands?: string[] };
  cleanup?: { processExited?: boolean; forcedTermination?: boolean };
};

function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): JsonFile<T> { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function exactSequence(left: readonly number[], right: readonly number[]): boolean { return left.length === right.length && left.every((value, index) => Object.is(value, right[index])); }
function binarySequenceSha256(values: readonly number[]): string {
  const encoded = values.map((value) => {
    requireCondition(Number.isFinite(value), 'Trial Values 序列包含非有限值。');
    const buffer = new ArrayBuffer(8); const view = new DataView(buffer); view.setFloat64(0, value, false);
    const bits = view.getBigUint64(0, false).toString(16).padStart(16, '0');
    return bits;
  }).join('\n') + '\n';
  return sha256(new TextEncoder().encode(encoded));
}
function finiteSummary(values: readonly number[]) {
  requireCondition(values.length === 1000 && values.every(Number.isFinite), 'Trial Values 摘要输入必须是 1000 条有限值。');
  let minimum = values[0]!; let maximum = values[0]!; let sum = 0;
  for (const value of values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); sum += value; }
  return { count: values.length, finiteCount: values.length, minimum, maximum, mean: sum / values.length };
}
function validateCapture(capture: TrialCapture, label: string) {
  requireCondition(capture.status === 'completed', `${label} Trial Values 未 completed。`);
  requireCondition(capture.source.product === 'Oracle Crystal Ball' && capture.source.workbookSha256 === workbookSha256 && capture.source.workbookSha256After === workbookSha256 && !capture.source.sourceWorkbookModified, `${label} 来源 SHA 或修改状态无效。`);
  requireCondition(capture.source.workbookReadOnly && capture.source.workbookMacrosDisabled && !capture.source.externalLinksUpdated && !capture.source.sourceWorkbookSaved && !capture.source.sourceWorkbookVbaExecuted && !capture.source.privateOraclePayloadRead, `${label} 违反只读/禁宏/不保存/不读取私有载荷合同。`);
  requireCondition(capture.request.sheetName === 'Model' && capture.request.forecastReference === forecastReference && JSON.stringify(capture.request.expectedReferences) === JSON.stringify(expectedReferences), `${label} ExpectedReferences 不符合 D4:D15 加 F15 合同。`);
  requireCondition(capture.runConfiguration.trials === 1000 && capture.runConfiguration.seed === 999 && capture.runConfiguration.samplingMethod === 'monte-carlo' && capture.runConfiguration.useSameRandomNumbers && capture.runConfiguration.percentileDirection === 'below' && capture.runConfiguration.runUserMacros === false, `${label} 固定运行配置无效。`);
  requireCondition(capture.execution.completedTrials === 1000 && capture.execution.commands.includes('CBLoaded') && capture.execution.commands.includes('GetForeStat') && capture.execution.commands.includes('ExtractDataND'), `${label} 运行审计不完整。`);
  requireCondition(capture.execution.cbLoadedObservations.length > 0 && capture.execution.cbLoadedObservations.every((observation) => observation.loaded === true), `${label} CBLoaded 未稳定完成。`);
  requireCondition(capture.execution.shapeObservations.some((observation) => observation.rank === 2 && observation.rows === 1003 && observation.columns === 25 && observation.cellCount === 25075), `${label} Trial Values 矩阵形状未通过审计。`);
  requireCondition(capture.cleanup.processExited && !capture.cleanup.forcedTermination, `${label} 隔离 Excel 清理不完整。`);
  const table = capture.extraction.table;
  requireCondition(table.status === 'completed' && table.rowCount === 1003 && table.columnCount === 25 && table.dataStartRowOffset === 3 && table.trials.length === 1000, `${label} Trial Values 表形状或行数无效。`);
  requireCondition(Object.keys(table.columns).length === expectedReferences.length && expectedReferences.every((reference) => table.columns[reference] === expectedColumns[reference]), `${label} Trial Values 列映射不符合公开表头。`);
  const columns: Record<string, number[]> = {};
  for (const reference of expectedReferences) {
    const values = table.trials.map((row, index) => { requireCondition(row.trialIndex === index, `${label} ${reference} trialIndex 不连续。`); const value = row[reference]; requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} ${reference} 包含非有限值。`); return value; });
    columns[reference] = values;
    requireCondition(typeof table.columnSha256[reference] === 'string' && table.columnSha256[reference] === binarySequenceSha256(values), `${label} ${reference} 列 SHA-256 重算不一致。`);
  }
  requireCondition(Object.keys(table.columnSha256).length === expectedReferences.length && Object.keys(table.columns).length === expectedReferences.length, `${label} Trial Values 列集合不完整。`);
  const joint = table.trials.flatMap((row) => expectedReferences.map((reference) => row[reference]!));
  requireCondition(table.jointSha256 === binarySequenceSha256(joint), `${label} 联合序列 SHA-256 重算不一致。`);
  return { table, columns };
}

const baseline = readJson<TrialCapture>(paths.baseline);
const repeat = readJson<TrialCapture>(paths.repeat);
const formula = readJson<FormulaEvidence>(paths.formula);
const correlation = readJson<CorrelationEvidence>(paths.correlation);
const first = validateCapture(baseline.value, 'A');
const second = validateCapture(repeat.value, 'B');
for (const reference of expectedReferences) requireCondition(exactSequence(first.columns[reference]!, second.columns[reference]!), `A/B ${reference} 逐值 Object.is 不一致。`);
requireCondition(first.table.jointSha256 === 'BF20469C359E7B634A207D58B742EB176AE32780AD82718B993226219C8683FF', '联合序列 SHA-256 不符合已捕获公开证据。');
requireCondition(first.table.jointSha256 === second.table.jointSha256, 'A/B 联合序列摘要不一致。');
requireCondition(baseline.value.source.workbookSha256 === repeat.value.source.workbookSha256 && baseline.value.runConfiguration.trials === repeat.value.runConfiguration.trials && baseline.value.runConfiguration.seed === repeat.value.runConfiguration.seed, 'A/B 来源或固定配置不一致。');
const assumptionSequenceHashes = Object.fromEntries(assumptionReferences.map((reference) => [reference, binarySequenceSha256(first.columns[reference]!)]));
const forecastValues = first.columns[forecastReference]!;
const formulaContract = formula.value.formulaContract;
requireCondition(formula.value.confirmedReferenceContract?.workbookSha256 === workbookSha256 && formula.value.confirmedReferenceContract.forecast?.reference === forecastReference, '可见公式来源合同缺少绑定的 Sales Projection 工作簿或 Forecast。');
requireCondition(formulaContract?.target?.reference === forecastReference && formulaContract.target.formula === '=C15+C15*D15' && formulaContract.recurrence?.length === 12, 'Sales Projection 可见公式递推合同不完整。');
const standardWorkbookPath = formula.value.confirmedReferenceContract.workbookPath;
requireCondition(typeof standardWorkbookPath === 'string' && standardWorkbookPath.length > 0, 'Sales Projection 标准可见工作簿路径缺失。');
const standardWorkbookBytes = readFileSync(standardWorkbookPath);
requireCondition(sha256(standardWorkbookBytes) === workbookSha256, 'Sales Projection 标准可见工作簿 SHA-256 不一致。');
const standardWorkbook = importXlsxForCompatibilityValidation(standardWorkbookBytes);
const modelCells = standardWorkbook.sheetCells.Model;
const baseValue = modelCells?.C4?.value;
requireCondition(typeof baseValue === 'number' && Number.isFinite(baseValue), 'Sales Projection 可见 Model!C4 必须是有限数值。');
requireCondition(baseValue === 12200000, 'Sales Projection 可见 Model!C4 基值与已确认公开证据不一致。');
for (let index = 0; index < 12; index += 1) {
  const row = index + 4;
  const recurrence = formulaContract.recurrence![index]!;
  requireCondition(recurrence.startingSalesCell === `Model!C${row}` && recurrence.growthCell === `Model!D${row}` && recurrence.endingSalesCell === `Model!F${row}` && recurrence.endingSalesFormula === `=C${row}+C${row}*D${row}` && recurrence.startingSalesFormula === (index === 0 ? null : `=F${row - 1}`), `Sales Projection 第 ${index + 1} 季可见公式递推不一致。`);
}
const replayedForecastValues = first.table.trials.map((row) => {
  let endingSales = baseValue;
  for (const reference of assumptionReferences) { const growth = row[reference]!; endingSales = endingSales + endingSales * growth; }
  return endingSales;
});
const formulaReplayExact = exactSequence(replayedForecastValues, forecastValues);
requireCondition(formulaReplayExact, '基于可见 Model!C4 与 D4:D15 递推的 F15 未与公开 Trial Values 逐项 Object.is 一致。');
const formulaReplaySha256 = binarySequenceSha256(replayedForecastValues);
const correlationEvidence = correlation.value;
requireCondition(correlationEvidence.status === 'unavailable-public-api-returned-noncoefficient-status-values', 'Sales Projection 公开相关性探针状态变化，需要重新核验证据。');
requireCondition(correlationEvidence.source?.product === 'Oracle Crystal Ball'
  && correlationEvidence.source.workbookSha256 === workbookSha256
  && correlationEvidence.source.workbookSha256After === workbookSha256
  && correlationEvidence.source.sourceWorkbookModified === false
  && correlationEvidence.source.workbookReadOnly === true
  && correlationEvidence.source.workbookMacrosDisabled === true
  && correlationEvidence.source.externalLinksUpdated === false
  && correlationEvidence.source.sourceWorkbookWritten === false
  && correlationEvidence.source.privatePayloadRead === false
  && correlationEvidence.source.privatePayloadInterpreted === false, '公开相关性探针未绑定只读、源 SHA 和无私有载荷合同。');
requireCondition(correlationEvidence.cleanup?.processExited === true && correlationEvidence.cleanup.forcedTermination === false, '公开相关性探针隔离 Excel 清理未完成。');
requireCondition(correlationEvidence.request?.assumptionReferences?.length === assumptionReferences.length
  && correlationEvidence.request.pairCount === (assumptionReferences.length * (assumptionReferences.length + 1)) / 2
  && correlationEvidence.request.repeatedCallsPerPair === 2, '公开相关性探针请求规模不符合 Sales Projection 合同。');
const correlationPairs = correlationEvidence.result?.pairs ?? [];
const rawNonCoefficientValues = correlationPairs.flatMap((pair) => [pair.first, pair.second, pair.reverseFirst, pair.reverseSecond]).filter((value) => typeof value === 'number' && (!Number.isFinite(value) || value < -1 || value > 1));
const correlationContract = {
  status: 'blocked-public-api-noncoefficient-values',
  evidencePath: paths.correlation,
  evidenceSha256: correlation.sha256,
  capturedAt: correlationEvidence.capturedAt ?? null,
  oracleVersion: correlationEvidence.source?.crystalBallVersion ?? correlationEvidence.source?.product ?? 'Oracle Crystal Ball',
  sourceWorkbookSha256: correlationEvidence.source?.workbookSha256 ?? null,
  security: {
    workbookReadOnly: correlationEvidence.source?.workbookReadOnly === true,
    workbookMacrosDisabled: correlationEvidence.source?.workbookMacrosDisabled === true,
    externalLinksUpdated: correlationEvidence.source?.externalLinksUpdated ?? null,
    sourceWorkbookWritten: correlationEvidence.source?.sourceWorkbookWritten ?? null,
    privatePayloadRead: correlationEvidence.source?.privatePayloadRead ?? null,
    privatePayloadInterpreted: correlationEvidence.source?.privatePayloadInterpreted ?? null,
    processExited: correlationEvidence.cleanup?.processExited === true,
    forcedTermination: correlationEvidence.cleanup?.forcedTermination ?? null,
  },
  publicReturns: {
    pairCount: correlationEvidence.request?.pairCount ?? null,
    successfulPairCount: correlationEvidence.result?.successfulPairCount ?? null,
    repeatMatchedPairCount: correlationEvidence.result?.repeatMatchedPairCount ?? null,
    finiteRangePairCount: correlationEvidence.result?.finiteRangePairCount ?? null,
    validDiagonalPairCount: correlationEvidence.result?.validDiagonalPairCount ?? null,
    symmetricPairCount: correlationEvidence.result?.symmetricPairCount ?? null,
    nonCoefficientValueCount: rawNonCoefficientValues.length,
    matrixProbeCount: correlationEvidence.result?.matrixProbe?.length ?? 0,
    enumerationCount: correlationEvidence.result?.enumeration?.length ?? 0,
    interpretation: correlationEvidence.interpretation?.message ?? '公共 API 返回值不是相关系数。',
  },
  diagnostics: ['公共 GetCorrelationByRef/GetCorrelation 返回状态值超出 [-1,1]，EnumCorrelation 未填充相关字段；原始返回仅作审计证据。', '不得由边际 Trial Values 或可见公式推断联合相关性、分组、顺序或自主 RNG。'],
  recoveryCondition: '取得公开且文档化的相关系数/分组/顺序返回合同，并在隔离只读 A/B 运行中通过范围、对角线、对称性和重复性校验后重建。',
};
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'sales-projection-public-trial-input-evidence',
  status: 'captured-public-trial-sequences',
  generatedAt: baseline.value.generatedAt,
  sources: {
    baseline: { path: paths.baseline, sha256: baseline.sha256, generatedAt: baseline.value.generatedAt, extractionSheetName: baseline.value.request.extractionSheetName },
    repeat: { path: paths.repeat, sha256: repeat.sha256, generatedAt: repeat.value.generatedAt, extractionSheetName: repeat.value.request.extractionSheetName },
    visibleFormulaEvidence: { path: paths.formula, sha256: formula.sha256 },
    workbookSha256,
  },
  request: { sheetName: 'Model', forecastReference, assumptionReferences, expectedReferences, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  captures: [baseline.value, repeat.value].map((capture, index) => ({
    label: index === 0 ? 'A' : 'B', inputArtifactSha256: index === 0 ? baseline.sha256 : repeat.sha256,
    sourceWorkbookSha256: capture.source.workbookSha256, sourceWorkbookReadOnly: capture.source.workbookReadOnly,
    sourceWorkbookWritten: capture.source.sourceWorkbookSaved, sourceWorkbookMacrosDisabled: capture.source.workbookMacrosDisabled,
    privateOraclePayloadRead: capture.source.privateOraclePayloadRead, privateOraclePayloadInterpreted: false,
    trials: capture.runConfiguration.trials, seed: capture.runConfiguration.seed, samplingMethod: capture.runConfiguration.samplingMethod,
    useSameRandomNumbers: capture.runConfiguration.useSameRandomNumbers, assumptionSequenceHashes,
    forecastSequenceHash: binarySequenceSha256(forecastValues), combinedSequenceHash: first.table.jointSha256,
    processExited: capture.cleanup.processExited, forcedTermination: capture.cleanup.forcedTermination,
  })),
  repeat: { runs: ['A', 'B'], sourceSha256Equal: baseline.value.source.workbookSha256 === repeat.value.source.workbookSha256, configurationEqual: true, columnsObjectIsExact: true, jointSha256: first.table.jointSha256, exact: true },
  sequences: { columns: Object.fromEntries(expectedReferences.map((reference) => [reference, { column: expectedColumns[reference], sha256: binarySequenceSha256(first.columns[reference]!), summary: finiteSummary(first.columns[reference]!) }])), jointSha256: first.table.jointSha256, trialCount: 1000 },
  formulaReplay: {
    status: 'ready',
    visibleFormulaConfirmed: true,
    source: { investigationPath: paths.formula, standardWorkbookPath, standardWorkbookSha256: workbookSha256, baseCell: 'Model!C4', baseValue },
    target: { reference: forecastReference, formula: formulaContract.target.formula },
    replayedTrialCount: replayedForecastValues.length,
    exactMatchCount: replayedForecastValues.length,
    sequenceSha256: formulaReplaySha256,
    firstDifference: null,
    maxAbsoluteDifference: 0,
    missing: [],
    diagnostics: ['使用标准 XLSX 可见 Model!C4=12200000 与公开 D4:D15 逐季执行 C+C*D，F15 1000/1000 条与公开 Trial Values Object.is 一致。'],
  },
  correlationContract,
  autonomousRngAlgorithm: { status: 'unresolved', diagnostics: ['公开证据未披露 RNG 家族、seed 扩展、抽样顺序或逆分布变换。'] },
  lineage: { executionMode: 'public-trial-values-capture', oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, productModelHash: null, oracleParityClaimed: false },
  diagnostics: ['两次固定 1000/999/Monte Carlo/same/below 公开提取的 13 列逐值及联合 SHA-256 完全一致。', '标准 XLSX 可见基值与递推公式已完成 1000 条 F15 external-sequence 回放；公开相关性 API 返回非系数状态值，联合相关性合同 blocked，不升级为自主产品或 Oracle parity。'],
};
writeFileSync(paths.output, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: output.status, outputPath: paths.output, trialCount: 1000, expectedReferenceCount: expectedReferences.length, jointSha256: output.sequences.jointSha256, formulaReplay: output.formulaReplay.status, correlationContract: output.correlationContract.status, autonomousRngAlgorithm: output.autonomousRngAlgorithm.status }, null, 2));
