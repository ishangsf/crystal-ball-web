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
import { buildHistogram, summarize } from '../src/engine/statistics';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { DistributionDefinition, SimulationSeries } from '../src/engine/types';
import type { ModelObject, WorkbookModel } from '../src/types';

const root = resolve(import.meta.dirname, '..');
const EVIDENCE_PATH = resolve(root, 'artifacts/loan-process-public-trial-input-evidence.json');
const RAW_PATH = resolve(root, 'artifacts/crystal-ball-public-trial-values-loan-process-a.json');
const RENDERER_PATH = resolve(root, 'artifacts/loan-process-oracle-sequence-renderer-conformance.json');
const GOLDEN_PATH = resolve(root, 'artifacts/loan-process-oracle-chart-golden.json');
const SOURCE_PATH = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Loan Process.xlsx';
const SOURCE_SHA256 = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const OUTPUT_PATH = resolve(root, 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json');
const TRIALS = 1000;
const SEED = 999;
const ASSUMPTION_REFERENCES = ['Model!C14', 'Model!C16', 'Model!C18', 'Model!C20', 'Model!C24'];
const FORECAST_REFERENCE = 'Model!C26';
const REFERENCES = [...ASSUMPTION_REFERENCES, FORECAST_REFERENCE];
const RENDERER_SHA256 = '72DAC3AC7111BB81BE3F79FFE1BDDB89E90E33A4FB1FB203B65D3B9A908F6D82';
const GOLDEN_SHA256 = '64F06B6CF8A39A00631FF14C5B4BF2B82DF67CA76A802BE811227D6B9EFACC6F';
const PARTIAL_CHART_COMPATIBILITY = {
  status: 'partial' as const,
  reason: 'oracle-chart-endpoint-policy-unresolved' as const,
  sourceEvidenceId: 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW',
  rendererEvidenceSha256: RENDERER_SHA256,
  layout: {
    version: '1.0.0' as const,
    layoutProfileId: 'oracle-cb-11.1-forecast-content-841x406-v1' as const,
    nativeContentCrop: { width: 841 as const, height: 406 as const },
  },
  automaticDisplay: {
    standardDeviations: 2.8 as const,
    includeMaximumCandidates: [false, true] as [false, true],
    renderingFallback: true as const,
  },
  presentation: {
    certainty: {
      lower: null,
      upper: 96,
      intervalBoundary: 'closed' as const,
      probabilityMethod: 'oracle-linear-interpolated-empirical-cdf' as const,
    },
    contentLayout: {
      certaintyFooter: 'excluded' as const,
      plot: { x: 74 as const, y: 60 as const, width: 703 as const, height: 242 as const, baseline: 302 as const },
      xAxisTicks: { minimum: 57 as const, maximum: 120 as const, step: 3 as const },
      probabilityAxisTicks: { minimum: 0 as const, maximum: 0.05 as const, step: 0.01 as const },
      frequencyAxisTicks: { minimum: 0 as const, maximum: 45 as const, step: 5 as const },
      meanLabelDecimals: 0 as const,
      unit: 'hours' as const,
      legend: '预测值' as const,
    },
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;
type TrialRow = { trialIndex: number; [reference: string]: number };

function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function finite(value: unknown, label: string): number { requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`); return value; }
function text(value: unknown, label: string): string { requireCondition(typeof value === 'string' && value.trim().length > 0, `${label} 必须是非空文本。`); return value; }
function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function sequenceSha256(values: readonly number[]): string {
  const encoded = values.map((value) => {
    finite(value, 'Trial Values');
    const bytes = new ArrayBuffer(8); const view = new DataView(bytes); view.setFloat64(0, value, false);
    return view.getBigUint64(0, false).toString(16).padStart(16, '0');
  }).join('\n') + '\n';
  return sha256(new TextEncoder().encode(encoded));
}
function record(value: unknown, label: string): AnyRecord { requireCondition(value && typeof value === 'object' && !Array.isArray(value), `${label} 必须是对象。`); return value as AnyRecord; }

const evidenceFile = readJson<AnyRecord>(EVIDENCE_PATH);
const evidence = evidenceFile.value;
const rawFile = readJson<AnyRecord>(RAW_PATH);
const raw = rawFile.value;
requireCondition(evidenceFile.sha256 === 'C5C2CB06FC50657E16AE7E8548A0EB32C56495F0E511DDF33A9DF4DFF80268B6', 'Loan Process 输入证据 SHA 不符合最终审计版本。');
requireCondition(rawFile.sha256 === '5724DD409F0F131C406846A461BCA6DE806FAE4521D1AD429235038D87EEAE91', 'Loan Process Trial Values A SHA 不符合已绑定公开证据。');
const rendererFile = readJson<AnyRecord>(RENDERER_PATH);
const goldenFile = readJson<AnyRecord>(GOLDEN_PATH);
requireCondition(rendererFile.sha256 === RENDERER_SHA256 && rendererFile.value.status === 'blocked-chart-endpoint-policy-unresolved', 'Loan renderer conformance 未绑定已审计 unresolved 证据。');
requireCondition(goldenFile.sha256 === GOLDEN_SHA256 && goldenFile.value.status === 'completed' && goldenFile.value.stableContentEqual === true, 'Loan Oracle chart golden 未绑定已审计稳定黄金。');
requireCondition(rendererFile.value.sources?.baseline?.evidenceId === 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW', 'Loan renderer baseline evidenceId 不一致。');
requireCondition(evidence.status === 'captured-public-trial-sequences' && evidence.formulaReplay?.status === 'ready' && evidence.formulaReplay.exactMatchCount === TRIALS && evidence.formulaReplay.maxAbsoluteDifference === 0, 'Loan Process 输入证据未完成可见公式回放。');
requireCondition(evidence.request?.forecastReference === FORECAST_REFERENCE && JSON.stringify(evidence.request.assumptionReferences) === JSON.stringify(ASSUMPTION_REFERENCES), 'Loan Process 输入引用集合无效。');

const source = record(raw.source, 'Loan Process 来源');
requireCondition(raw.status === 'completed' && source.product === 'Oracle Crystal Ball' && source.workbookSha256 === SOURCE_SHA256 && source.workbookSha256After === SOURCE_SHA256 && source.sourceWorkbookModified === false, 'Loan Process 来源 SHA/完成状态无效。');
requireCondition(source.workbookReadOnly === true && source.workbookMacrosDisabled === true && source.externalLinksUpdated === false && source.sourceWorkbookSaved === false && source.sourceWorkbookVbaExecuted === false && source.privateOraclePayloadRead === false, 'Loan Process Trial Values 安全谱系无效。');
const config = record(raw.runConfiguration, 'Loan Process 运行配置');
requireCondition(config.trials === TRIALS && config.seed === SEED && config.samplingMethod === 'monte-carlo' && config.useSameRandomNumbers === true && config.percentileDirection === 'below' && config.runUserMacros === false, 'Loan Process 固定运行配置无效。');
const table = record(record(raw.extraction, 'Loan Process 提取').table, 'Loan Process Trial Values 表');
requireCondition(table.status === 'completed' && table.rowCount === 1003 && table.columnCount === 7 && table.dataStartRowOffset === 3 && table.trials.length === TRIALS, 'Loan Process Trial Values 表形状无效。');
requireCondition(table.jointSha256 === '2653198D8C36837643431E72212939455E622C5EBF072A363A8603FD5E6E5037', 'Loan Process Trial Values 联合 SHA 无效。');
const trialRows = table.trials as TrialRow[];
const trials = trialRows.map((row, index) => {
  requireCondition(row.trialIndex === index, `Trial index ${index} 不连续。`);
  for (const reference of REFERENCES) finite(row[reference], `${reference}[${index}]`);
  return row;
});
const sequence = (reference: string) => ({ trialIndexes: trials.map((row) => row.trialIndex), values: trials.map((row) => finite(row[reference], reference)) });
const sequences = Object.fromEntries(REFERENCES.map((reference) => [reference, sequence(reference)]));
for (const reference of REFERENCES) requireCondition(evidence.sequences?.columns?.[reference]?.sha256 === sequenceSha256(sequences[reference].values), `${reference} 输入证据 SHA 不一致。`);

const sourceBytes = new Uint8Array(readFileSync(SOURCE_PATH));
requireCondition(sha256(sourceBytes) === SOURCE_SHA256, 'Loan Process 标准工作簿 SHA 不一致。');
const parsed = importXlsxForCompatibilityValidation(sourceBytes);
requireCondition(parsed.sheets.includes('Model') && parsed.activeSheet === 'Model', 'Loan Process 标准工作簿缺少 Model 工作表。');
const modelCells = parsed.sheetCells.Model;
requireCondition(modelCells !== undefined, 'Loan Process Model 单元格缺失。');
requireCondition(modelCells.C22?.value === 16 && modelCells.C22.formula === undefined, 'Model!C22 必须是可见确定性常量 16。');
requireCondition(modelCells.C26?.formula === '=SUM(C14:C24)', 'Model!C26 可见公式不符合公开合同。');
const objects: ModelObject[] = [];
const distributions: Record<string, DistributionDefinition> = {};
const addAssumption = (address: string, id: string, distribution: DistributionDefinition) => {
  objects.push({ id, address, name: text(modelCells[`B${address.slice(1)}`]?.value, `B${address.slice(1)}`), kind: 'assumption', sheet: 'Model' });
  distributions[id] = distribution;
};
const logVariance = Math.log1p(0.25 ** 2);
addAssumption('C14', 'loan-process-assumption-Model-C14', { type: 'lognormal', location: 0, logMean: -logVariance / 2, logStandardDeviation: Math.sqrt(logVariance) });
addAssumption('C16', 'loan-process-assumption-Model-C16', { type: 'triangular', minimum: 8, likeliest: 24, maximum: 40 });
addAssumption('C18', 'loan-process-assumption-Model-C18', { type: 'piecewise-uniform-mixture', components: [{ minimum: 16, maximum: 32, weight: 0.8 }, { minimum: 32, maximum: 48, weight: 0.2 }] });
addAssumption('C20', 'loan-process-assumption-Model-C20', { type: 'uniform', minimum: 1, maximum: 8 });
addAssumption('C24', 'loan-process-assumption-Model-C24', { type: 'normal', mean: 16, standardDeviation: 4 });
const forecastObject: ModelObject = { id: 'loan-process-forecast-Model-C26', address: 'C26', name: text(modelCells.B26?.value, 'B26'), kind: 'forecast', sheet: 'Model' };
objects.push(forecastObject);
const publicDefinedNames = parsed.definedNames.filter((name) => parsed.sheets.includes(name.scopeSheet ?? '') && !/^(CB_|CBCR_)/i.test(name.name));
const workbook: WorkbookModel = {
  id: 'loan-process', name: 'Loan Process', file: 'Loan Process.xlsx', category: 'Oracle 只读 external-sequence 回放',
  description: 'Loan Process 公开 Trial Values external-sequence 回放；不代表自主 RNG 或完整 Oracle parity。', sheets: [...parsed.sheets], activeSheet: 'Model',
  cells: structuredClone(modelCells), sheetCells: structuredClone(parsed.sheetCells), definedNames: publicDefinedNames, mergedRanges: parsed.mergedRanges, xlsxPreservation: parsed.xlsxPreservation, objects,
};
const runtime = buildRuntimeModel(workbook, workbook.cells, distributions);
const mapping: OracleConformanceMapping = {
  assumptions: Object.fromEntries(objects.filter((item) => item.kind === 'assumption').map((item) => [item.id, `Model!${item.address}`])),
  forecasts: { [forecastObject.id]: FORECAST_REFERENCE },
};
const matrix: OracleTrialMatrix = {
  schemaVersion: ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  source: { product: 'Oracle Crystal Ball', productVersion: text(raw.publicApi?.reflection?.assemblyVersion, 'assemblyVersion'), workbookSha256: SOURCE_SHA256, capturedAt: text(raw.generatedAt, 'generatedAt') },
  modelIdentity: { modelId: runtime.id, runtimeModelHash: hashRuntimeModel(runtime) },
  runConfiguration: { requestedTrials: TRIALS, samplingMethod: 'monte-carlo', seed: SEED, useSameRandomNumbers: true, percentileDirection: 'below' },
  trialIndexes: trials.map((row) => row.trialIndex), assumptions: Object.fromEntries(ASSUMPTION_REFERENCES.map((reference) => [reference, sequences[reference]])), expectedForecasts: { [FORECAST_REFERENCE]: sequences[FORECAST_REFERENCE] },
};
const replay = runOracleConformanceReplay(runtime, matrix, mapping);
requireCondition(replay.status === 'identical' && replay.exactMatches === TRIALS && replay.strictValueParity === true && replay.simulation !== undefined, `Loan Process external-sequence 回放失败：${replay.diagnostics.join('；')}`);
const rebuilt = (series: SimulationSeries): SimulationSeries => ({ ...series, statistics: summarize(series.values), histogram: buildHistogram(series.values) });
const oracleSimulation = replay.simulation;
const simulation = {
  ...oracleSimulation,
  assumptions: Object.fromEntries(Object.entries(oracleSimulation.assumptions).map(([id, series]) => [id, rebuilt(series)])),
  forecasts: Object.fromEntries(Object.entries(oracleSimulation.forecasts).map(([id, series]) => [id, rebuilt(series)])),
  chartCompatibility: PARTIAL_CHART_COMPATIBILITY,
  createdAt: text(raw.generatedAt, 'generatedAt'), durationMs: 0,
  runId: createSimulationRunId(oracleSimulation.modelHash!, text(raw.generatedAt, 'generatedAt'), SEED, TRIALS, 'monte-carlo'),
};
const document = createOpenModelDocument(workbook, { sheetCells: workbook.sheetCells, objects, assumptionDistributions: distributions, correlations: [], simulationResult: simulation }, new Date(text(raw.generatedAt, 'generatedAt')));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
const reparsed = parseOpenModelDocument(outputText);
const parsedSimulation = reparsed.results.simulation;
requireCondition(parsedSimulation?.executionMode === 'external-sequence' && parsedSimulation.completedTrials === TRIALS && parsedSimulation.calculationErrors === 0 && parsedSimulation.oracleChartContract === undefined && JSON.stringify(parsedSimulation.chartCompatibility) === JSON.stringify(PARTIAL_CHART_COMPATIBILITY), 'Loan Process OpenModel 回放谱系无效。');
requireCondition(Object.values(parsedSimulation.forecasts)[0]?.values.every((value, index) => Object.is(value, trials[index]![FORECAST_REFERENCE])), 'Loan Process OpenModel 未保留 C26 逐项值。');
writeFileSync(OUTPUT_PATH, outputText, 'utf8');
console.log(JSON.stringify({ outputPath: OUTPUT_PATH, status: 'identical', executionMode: 'external-sequence', trials: TRIALS, seed: SEED, modelId: runtime.id, modelHash: simulation.modelHash, runId: simulation.runId, outputSha256: sha256(new TextEncoder().encode(outputText)), distributions }, null, 2));
