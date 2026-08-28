import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  runOracleConformanceReplay,
  type OracleConformanceMapping,
  type OracleTrialMatrix,
} from '../src/engine/oracleConformance';
import { createSimulationRunId, hashRuntimeModel } from '../src/engine/lineage';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { buildHistogram, summarize } from '../src/engine/statistics';
import type { DistributionDefinition, SimulationSeries } from '../src/engine/types';
import type { ModelObject, WorkbookModel } from '../src/types';

const INPUT_EVIDENCE_PATH = resolve('artifacts/sales-projection-public-trial-input-evidence.json');
const RAW_CAPTURE_PATH = resolve('artifacts/crystal-ball-public-trial-values-sales-projection-a.json');
const FORMULA_EVIDENCE_PATH = resolve('artifacts/sales-projection-input-contract-investigation.json');
const GRAPHICAL_GOLDEN_PATH = resolve('artifacts/sales-projection-oracle-chart-golden.json');
const GRAPHICAL_CONFORMANCE_PATH = resolve('artifacts/sales-projection-oracle-sequence-renderer-conformance.json');
const SOURCE_WORKBOOK_PATH = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Sales Projection.xlsx';
const SOURCE_WORKBOOK_SHA256 = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';
const OUTPUT_PATH = resolve(process.argv[2] ?? 'artifacts/sales-projection-oracle-external-sequence-replay.cbw.json');
const TRIALS = 1000;
const SEED = 999;
const REFERENCES = [...Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`), 'Model!F15'];
const ASSUMPTION_REFERENCES = REFERENCES.slice(0, 12);
const FORECAST_REFERENCE = 'Model!F15';

type RecordValue = Record<string, unknown>;
type TrialRow = { trialIndex: number } & Record<string, number>;

function record(value: unknown, label: string): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 必须是对象。`);
  return value as RecordValue;
}

function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(`${label} 必须是非空文本。`);
  return value;
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} 必须是有限数值。`);
  return value;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function assertEqual(left: unknown, right: unknown, message: string): void {
  if (left !== right) throw new Error(message);
}

const inputEvidence = record(JSON.parse(readFileSync(INPUT_EVIDENCE_PATH, 'utf8')), 'Sales 输入证据');
const rawCapture = record(JSON.parse(readFileSync(RAW_CAPTURE_PATH, 'utf8')), 'Sales Trial Values A');
const formulaEvidence = record(JSON.parse(readFileSync(FORMULA_EVIDENCE_PATH, 'utf8')), 'Sales 可见公式证据');
const golden = record(JSON.parse(readFileSync(GRAPHICAL_GOLDEN_PATH, 'utf8')), 'Sales 图形黄金');
const conformance = record(JSON.parse(readFileSync(GRAPHICAL_CONFORMANCE_PATH, 'utf8')), 'Sales 图形同序列证据');

assertEqual(inputEvidence.status, 'captured-public-trial-sequences', 'Sales 输入证据未完成。');
assertEqual(rawCapture.status, 'completed', 'Sales A Trial Values 未完成。');
const rawSource = record(rawCapture.source, 'Sales A 来源');
assertEqual(rawSource.workbookSha256, SOURCE_WORKBOOK_SHA256, 'Sales A 来源 SHA 与绑定 reference 不一致。');
assertEqual(rawSource.workbookSha256After, SOURCE_WORKBOOK_SHA256, 'Sales A 来源 SHA 复核不一致。');
for (const field of ['sourceWorkbookModified', 'sourceWorkbookSaved', 'sourceWorkbookVbaExecuted', 'privateOraclePayloadRead'] as const) {
  assertEqual(rawSource[field], false, `Sales A 安全字段 ${field} 不满足只读合同。`);
}
assertEqual(rawSource.workbookReadOnly, true, 'Sales A 源工作簿不是只读。');
const runConfiguration = record(rawCapture.runConfiguration, 'Sales A 运行配置');
assertEqual(runConfiguration.trials, TRIALS, 'Sales A trials 必须为 1000。');
assertEqual(runConfiguration.seed, SEED, 'Sales A seed 必须为 999。');
assertEqual(runConfiguration.samplingMethod, 'monte-carlo', 'Sales A samplingMethod 必须为 Monte Carlo。');
assertEqual(runConfiguration.useSameRandomNumbers, true, 'Sales A 必须启用 same random numbers。');
assertEqual(runConfiguration.percentileDirection, 'below', 'Sales A percentileDirection 必须为 below。');
const execution = record(rawCapture.execution, 'Sales A 执行记录');
assertEqual(execution.completedTrials, TRIALS, 'Sales A 未完成 1000 次试验。');
const table = record(record(rawCapture.extraction, 'Sales A 提取').table, 'Sales A trial table');
assertEqual(table.status, 'completed', 'Sales A trial table 未完成。');
assertEqual(table.dataStartRowOffset, 3, 'Sales A trial table dataStartRowOffset 不符合公开提取合同。');
assertEqual(table.rowCount, 1003, 'Sales A trial table 行数不符合 1000 条 Trial Values 合同。');
assertEqual(table.columnCount, 25, 'Sales A trial table 列数不符合公开提取合同。');
const columns = record(table.columns, 'Sales A trial table columns');
for (const [index, reference] of REFERENCES.entries()) assertEqual(columns[reference], reference === FORECAST_REFERENCE ? 12 : index + 13, `Sales A 缺少 ${reference} 精确列映射。`);
const trialRows = table.trials;
if (!Array.isArray(trialRows) || trialRows.length !== TRIALS) throw new Error('Sales A trial table 必须包含连续 1000 条记录。');
const trials = trialRows.map((value, index) => {
  const row = record(value, `Sales A trial row ${index}`) as TrialRow;
  assertEqual(row.trialIndex, index, `Sales A trialIndexes 在第 ${index} 行不连续。`);
  for (const reference of REFERENCES) finite(row[reference], `Sales A ${reference} 第 ${index} 条`);
  return row;
});

const inputRequest = record(inputEvidence.request, 'Sales 输入证据 request');
assertEqual(inputRequest.forecastReference, FORECAST_REFERENCE, 'Sales 输入证据 forecastReference 不一致。');
assertEqual(JSON.stringify(inputRequest.expectedReferences), JSON.stringify(REFERENCES), 'Sales 输入证据 expectedReferences 不完整。');
const inputCaptures = inputEvidence.captures;
if (!Array.isArray(inputCaptures) || inputCaptures.length < 1) throw new Error('Sales 输入证据缺少 A capture。');
const inputA = record(inputCaptures[0], 'Sales 输入证据 A capture');
assertEqual(inputA.inputArtifactSha256, sha256(new Uint8Array(readFileSync(RAW_CAPTURE_PATH))), 'Sales 输入证据 A SHA 与原始 capture 不一致。');
assertEqual(inputA.combinedSequenceHash, 'BF20469C359E7B634A207D58B742EB176AE32780AD82718B993226219C8683FF', 'Sales A 联合序列 SHA 不符合已绑定公开证据。');
assertEqual(inputA.processExited, true, 'Sales A 隔离 Excel 未退出。');
assertEqual(inputA.forcedTermination, false, 'Sales A 发生了强制终止。');

const confirmedReference = record(formulaEvidence.confirmedReferenceContract, 'Sales confirmed reference contract');
assertEqual(confirmedReference.workbookPath, SOURCE_WORKBOOK_PATH, 'Sales 可见公式 reference 路径不一致。');
assertEqual(confirmedReference.workbookSha256, SOURCE_WORKBOOK_SHA256, 'Sales 可见公式 reference SHA 不一致。');
const formulaReplay = record(inputEvidence.formulaReplay, 'Sales formulaReplay');
assertEqual(formulaReplay.status, 'ready', 'Sales 可见公式 F15 replay 未达到 ready。');
assertEqual(formulaReplay.visibleFormulaConfirmed, true, 'Sales F15 公式未被可见证据确认。');
assertEqual(record(formulaReplay.target, 'Sales formulaReplay target').formula, '=C15+C15*D15', 'Sales F15 可见公式不一致。');
assertEqual(record(formulaReplay.source, 'Sales formulaReplay source').baseValue, 12200000, 'Sales Model!C4 可见基值不一致。');

assertEqual(golden.status, 'completed', 'Sales chart golden 未完成。');
const goldenSource = record(golden.source, 'Sales chart golden source');
assertEqual(goldenSource.workbookSha256, SOURCE_WORKBOOK_SHA256, 'Sales chart golden 来源 SHA 不一致。');
assertEqual(goldenSource.forecastReference, FORECAST_REFERENCE, 'Sales chart golden forecastReference 不一致。');
const sourceRuns = record(golden.sourceRuns, 'Sales chart golden sourceRuns');
const baselineRun = record(sourceRuns.baseline, 'Sales chart golden baseline');
const sourceEvidenceId = text(baselineRun.evidenceId, 'Sales chart golden baseline evidenceId');
assertEqual(sourceEvidenceId, 'EX-SALES-PROJECTION-GFX-BASELINE-MODEL-F15-1000-SEED-999-BELOW', 'Sales chart golden evidenceId 不符合已绑定 baseline。');
assertEqual(conformance.status, 'renderer-bin-conformance-matched', 'Sales 图形同序列证据未完成。');
const conformanceSources = record(conformance.sources, 'Sales renderer sources');
assertEqual(conformanceSources.workbookSha256, SOURCE_WORKBOOK_SHA256, 'Sales renderer 来源 SHA 不一致。');
assertEqual(conformanceSources.forecastReference, FORECAST_REFERENCE, 'Sales renderer forecastReference 不一致。');
const selectedDisplay = record(record(conformance.replayContract, 'Sales renderer replayContract').selectedAutomaticDisplay, 'Sales selected automatic display');
assertEqual(selectedDisplay.standardDeviations, 2.8, 'Sales automatic display 必须为 2.8σ。');
assertEqual(selectedDisplay.includeMaximum, true, 'Sales includeMaximum 未被现有图形证据明确选定为 true。');
const acceptance = record(conformance.acceptance, 'Sales renderer acceptance');
for (const field of ['exactOracleSequenceBound', 'oracleABRepeatable', 'selectedSigmaCountsExact', 'fiftyBinCountsExact', 'frequencyProbabilityCumulativeReverseValuesExact'] as const) {
  assertEqual(acceptance[field], true, `Sales 图形证据 ${field} 未通过。`);
}

const sourceBytes = new Uint8Array(readFileSync(SOURCE_WORKBOOK_PATH));
assertEqual(sha256(sourceBytes), SOURCE_WORKBOOK_SHA256, '标准 Sales Projection.xlsx SHA 与公开 reference 不一致。');
const parsed = importXlsxForCompatibilityValidation(sourceBytes);
if (!parsed.sheets.includes('Model') || parsed.activeSheet !== 'Model') throw new Error('Sales 标准工作簿缺少可见 Model 工作表。');
const recalculated = recalculateWorkbookCells(parsed.sheetCells, { preserveValuesOnEvaluationError: false, definedNames: parsed.definedNames });
if (recalculated.diagnostics.length > 0) throw new Error(`Sales 标准可见公式重算失败：${recalculated.diagnostics[0]!.message}`);
const modelCells = recalculated.sheetCells.Model;
if (!modelCells || finite(modelCells.C4?.value, 'Model!C4') !== 12200000) throw new Error('Sales Model!C4 可见基值无效。');
for (let period = 4; period <= 15; period += 1) {
  const start = modelCells[`C${period}`];
  const assumption = modelCells[`D${period}`];
  const forecast = modelCells[`F${period}`];
  if ((period > 4 && !start?.formula) || !start || !assumption || !forecast?.formula) throw new Error(`Sales Model 第 ${period} 季可见模型公式不完整。`);
  finite(assumption.value, `Model!D${period}`);
  finite(forecast.value, `Model!F${period}`);
  if (period > 4 && start.formula !== `=F${period - 1}`) throw new Error(`Sales Model!C${period} 可见递推公式不一致。`);
  if (forecast.formula !== `=C${period}+C${period}*D${period}`) throw new Error(`Sales Model!F${period} 可见增长公式不一致。`);
}

const assumptionObjects: ModelObject[] = ASSUMPTION_REFERENCES.map((reference) => {
  const address = reference.slice(reference.indexOf('!') + 1);
  const assumption = record((record(formulaEvidence.partialInputContract, 'Sales partial input contract').assumptions as unknown[]).find((item) => record(item, 'Sales assumption').reference === reference), `Sales ${reference} assumption`);
  return { id: `sales-projection-assumption-Model-${address}`, address, name: text(assumption.label, `Sales ${reference} label`), kind: 'assumption', sheet: 'Model' };
});
const forecastObject: ModelObject = { id: 'sales-projection-forecast-Model-F15', address: 'F15', name: 'Ending Sales Year 3 - Q4', kind: 'forecast', sheet: 'Model' };
const objects = [...assumptionObjects, forecastObject];
const distributions: Record<string, DistributionDefinition> = {};
for (const item of assumptionObjects) {
  const reference = `Model!${item.address}`;
  const assumption = record((record(formulaEvidence.partialInputContract, 'Sales partial input contract').assumptions as unknown[]).find((value) => record(value, 'Sales assumption').reference === reference), `Sales ${reference} assumption`);
  const definition = record(assumption.definition, `Sales ${reference} definition`);
  if (definition.type !== 'normal' || typeof definition.mean !== 'number' || typeof definition.standardDeviation !== 'number' || !(definition.standardDeviation > 0)) throw new Error(`Sales ${reference} 缺少有效 Normal 分布定义。`);
  distributions[item.id] = { type: 'normal', mean: finite(definition.mean, `${reference} mean`), standardDeviation: finite(definition.standardDeviation, `${reference} standardDeviation`) };
}
const publicDefinedNames = parsed.definedNames.filter((name) => parsed.sheets.includes(name.scopeSheet ?? '') && !/^(CB_|CBCR_)/i.test(name.name));
const sheetCells = structuredClone(recalculated.sheetCells);
const workbook: WorkbookModel = {
  id: 'sales-projection',
  name: 'Sales Projection',
  file: 'Sales Projection.xlsx',
  category: 'Oracle 只读 external-sequence 回放',
  description: 'Sales Projection 公开 Trial Values external-sequence 回放模型；不代表自主 RNG 或 Oracle 全功能 parity。',
  sheets: [...parsed.sheets],
  activeSheet: 'Model',
  cells: structuredClone(sheetCells.Model ?? {}),
  sheetCells,
  definedNames: publicDefinedNames,
  mergedRanges: parsed.mergedRanges,
  objects,
};
const runtime = buildRuntimeModel(workbook, workbook.cells, distributions);
const mapping: OracleConformanceMapping = {
  assumptions: Object.fromEntries(assumptionObjects.map((item) => [item.id, `Model!${item.address}`])),
  forecasts: { [forecastObject.id]: FORECAST_REFERENCE },
};
const trialIndexes = trials.map((row) => row.trialIndex);
const sequence = (reference: string) => ({ trialIndexes: [...trialIndexes], values: trials.map((row) => finite(row[reference], `${reference} trial value`)) });
const matrix: OracleTrialMatrix = {
  schemaVersion: ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  source: { product: 'Oracle Crystal Ball', productVersion: text(record(rawCapture.publicApi, 'Sales A publicApi').reflection && record(record(rawCapture.publicApi, 'Sales A publicApi').reflection, 'Sales A reflection').assemblyVersion, 'Sales A assemblyVersion'), workbookSha256: SOURCE_WORKBOOK_SHA256, capturedAt: text(rawCapture.generatedAt, 'Sales A generatedAt') },
  modelIdentity: { modelId: runtime.id, runtimeModelHash: hashRuntimeModel(runtime) },
  runConfiguration: { requestedTrials: TRIALS, samplingMethod: 'monte-carlo', seed: SEED, useSameRandomNumbers: true, percentileDirection: 'below' },
  trialIndexes,
  assumptions: Object.fromEntries(ASSUMPTION_REFERENCES.map((reference) => [reference, sequence(reference)])),
  expectedForecasts: { [FORECAST_REFERENCE]: sequence(FORECAST_REFERENCE) },
};
const replay = runOracleConformanceReplay(runtime, matrix, mapping);
if (replay.status !== 'identical' || replay.exactMatches !== TRIALS || replay.strictValueParity !== true || !replay.simulation) throw new Error('Sales Projection Oracle external-sequence 回放未逐试验严格一致，拒绝生成开放模型。');
const oracleSimulation = replay.simulation;
if (oracleSimulation.forecasts[forecastObject.id]?.values.some((value, index) => !Object.is(value, trials[index]![FORECAST_REFERENCE]))) throw new Error('Sales Projection F15 未实现 1000/1000 Object.is 回放。');
const rebuildSeries = (series: SimulationSeries): SimulationSeries => ({ ...series, statistics: summarize(series.values), histogram: buildHistogram(series.values) });
const simulation = {
  ...oracleSimulation,
  assumptions: Object.fromEntries(Object.entries(oracleSimulation.assumptions).map(([id, series]) => [id, rebuildSeries(series)])),
  forecasts: Object.fromEntries(Object.entries(oracleSimulation.forecasts).map(([id, series]) => [id, rebuildSeries(series)])),
  oracleChartContract: {
    version: '1.1.0' as const,
    layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1' as const,
    sourceEvidenceId,
    bins: 50 as const,
    automaticDisplay: { standardDeviations: 2.8, includeMaximum: true },
    nativeContentCrop: { width: 708, height: 385 },
  },
  createdAt: text(rawCapture.generatedAt, 'Sales A generatedAt'),
  durationMs: 0,
  runId: createSimulationRunId(oracleSimulation.modelHash!, text(rawCapture.generatedAt, 'Sales A generatedAt'), SEED, TRIALS, 'monte-carlo'),
};
const document = createOpenModelDocument(workbook, {
  sheetCells,
  objects,
  assumptionDistributions: distributions,
  correlations: [],
  simulationResult: simulation,
}, new Date(text(rawCapture.generatedAt, 'Sales A generatedAt')));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
const reparsed = parseOpenModelDocument(outputText);
const parsedSimulation = reparsed.results.simulation;
if (parsedSimulation?.executionMode !== 'external-sequence' || parsedSimulation.completedTrials !== TRIALS || parsedSimulation.forecasts[forecastObject.id]?.values.some((value, index) => !Object.is(value, trials[index]![FORECAST_REFERENCE]))) throw new Error('生成的 Sales 开放模型未保留 external-sequence 逐项回放。');
if (parsedSimulation.oracleChartContract?.layoutProfileId !== 'oracle-cb-11.1-forecast-content-708x385-v1' || parsedSimulation.oracleChartContract.nativeContentCrop.width !== 708 || parsedSimulation.oracleChartContract.nativeContentCrop.height !== 385) throw new Error('生成的 Sales 开放模型未保留 708×385 Oracle chart layout profile。');
writeFileSync(OUTPUT_PATH, outputText);
process.stdout.write(`${JSON.stringify({ outputPath: OUTPUT_PATH, status: 'identical', executionMode: 'external-sequence', trials: TRIALS, seed: SEED, modelId: runtime.id, modelHash: simulation.modelHash, runId: simulation.runId, inputSha256: sha256(new Uint8Array(readFileSync(INPUT_EVIDENCE_PATH))), outputSha256: sha256(new TextEncoder().encode(outputText)), oracleChartContract: simulation.oracleChartContract }, null, 2)}\n`);
