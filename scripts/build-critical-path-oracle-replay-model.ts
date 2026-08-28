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
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { buildHistogram, summarize } from '../src/engine/statistics';
import type { DistributionDefinition, SimulationSeries } from '../src/engine/types';
import type { ModelObject, WorkbookModel } from '../src/types';

const root = resolve(import.meta.dirname, '..');
const INPUT_PATH = resolve(root, 'artifacts/critical-path-public-trial-input-evidence.json');
const RAW_PATH = resolve(root, 'artifacts/critical-path-public-trial-values-raw-a.json');
const GOLDEN_PATH = resolve(root, 'artifacts/critical-path-start-fs-oracle-chart-golden.json');
const CONFORMANCE_PATH = resolve(root, 'artifacts/critical-path-start-fs-oracle-sequence-renderer-conformance.json');
const SOURCE_PATH = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Critical Path.xlsx';
const SOURCE_SHA256 = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';
const OUTPUT_PATH = resolve(root, 'artifacts/critical-path-oracle-external-sequence-replay.cbw.json');
const TRIALS = 1000;
const SEED = 999;
const ASSUMPTION_REFERENCES = Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`);
const FORECAST_REFERENCE = 'Model!U4';
const REFERENCES = [...ASSUMPTION_REFERENCES, FORECAST_REFERENCE];
// The builder validates the JSON envelope progressively; the narrow runtime checks below
// intentionally keep this local adapter separate from the production model types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>;
type TrialRow = { trialIndex: number; [reference: string]: number };

function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function finite(value: unknown, label: string): number { requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`); return value; }
function text(value: unknown, label: string): string { requireCondition(typeof value === 'string' && value.trim().length > 0, `${label} 必须是非空文本。`); return value; }
function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function record(value: unknown, label: string): AnyRecord { requireCondition(value && typeof value === 'object' && !Array.isArray(value), `${label} 必须是对象。`); return value as AnyRecord; }

const input = readJson<AnyRecord>(INPUT_PATH).value;
const raw = readJson<AnyRecord>(RAW_PATH).value;
requireCondition(input.status === 'captured-public-trial-sequences', 'Critical Path 输入证据未完成。');
requireCondition(raw.status === 'completed', 'Critical Path Trial Values A 未完成。');
const source = record(raw.source, 'Critical Path 来源');
requireCondition(source.workbookSha256 === SOURCE_SHA256 && source.workbookSha256After === SOURCE_SHA256 && source.sourceWorkbookModified === false && source.workbookReadOnly === true && source.workbookMacrosDisabled === true && source.externalLinksUpdated === false && source.sourceWorkbookSaved === false && source.sourceWorkbookVbaExecuted === false && source.privateOraclePayloadRead === false, 'Critical Path 来源安全谱系无效。');
const config = record(raw.runConfiguration, 'Critical Path 运行配置');
requireCondition(config.trials === TRIALS && config.seed === SEED && config.samplingMethod === 'monte-carlo' && config.useSameRandomNumbers === true && config.percentileDirection === 'below' && config.runUserMacros === false, 'Critical Path 固定运行配置无效。');
const table = record(record(raw.extraction, 'Critical Path 提取').table, 'Critical Path Trial Values 表');
requireCondition(table.status === 'completed' && table.rowCount === 1003 && table.columnCount === 42 && table.dataStartRowOffset === 3 && table.trials.length === TRIALS, 'Critical Path Trial Values 表形状无效。');
const trialRows = table.trials as TrialRow[];
const trials = trialRows.map((row, index) => { requireCondition(row.trialIndex === index, `Trial index ${index} 不连续。`); for (const reference of REFERENCES) finite(row[reference], `${reference}[${index}]`); return row; });
requireCondition(table.jointSha256 === '0033A8A1011536783E82611746B9B0D502E7F97A4F7D90945B71A659E1E2B336', 'Critical Path joint SHA 与公开证据不一致。');
const inputRequest = record(input.request, 'Critical Path 输入证据 request');
requireCondition(JSON.stringify(inputRequest.expectedReferences) === JSON.stringify(REFERENCES), 'Critical Path 输入引用集合不完整。');
const golden = readJson<AnyRecord>(GOLDEN_PATH).value;
const conformance = readJson<AnyRecord>(CONFORMANCE_PATH).value;
const goldenSource = record(golden.source, 'Critical Path chart golden source');
requireCondition(golden.status === 'completed' && goldenSource.workbookSha256 === SOURCE_SHA256 && goldenSource.forecastReference === FORECAST_REFERENCE, 'Critical Path chart golden 来源不一致。');
const conformanceSources = record(conformance.sources, 'Critical Path renderer sources');
requireCondition(conformance.status === 'renderer-bin-conformance-matched' && conformanceSources.workbookSha256 === SOURCE_SHA256 && conformanceSources.forecastReference === FORECAST_REFERENCE && record(conformance.acceptance, 'Critical Path renderer acceptance').exactOracleSequenceBound === true, 'Critical Path renderer 公开证据未完成。');

const sourceBytes = new Uint8Array(readFileSync(SOURCE_PATH));
requireCondition(sha256(sourceBytes) === SOURCE_SHA256, 'Critical Path 标准工作簿 SHA 不一致。');
const parsed = importXlsxForCompatibilityValidation(sourceBytes);
requireCondition(parsed.sheets.includes('Model') && parsed.activeSheet === 'Model', 'Critical Path 标准工作簿缺少 Model 工作表。');
const modelCells = parsed.sheetCells.Model;
requireCondition(modelCells !== undefined, 'Critical Path 标准工作簿 Model 单元格缺失。');
const objects: ModelObject[] = [];
const distributions: Record<string, DistributionDefinition> = {};
for (let row = 4; row <= 23; row += 1) {
  const id = `critical-path-assumption-Model-N${row}`;
  objects.push({ id, address: `N${row}`, name: text(modelCells[`B${row}`]?.value, `B${row}`), kind: 'assumption', sheet: 'Model' });
  distributions[id] = { type: 'triangular', minimum: finite(modelCells[`H${row}`]?.value, `H${row}`), likeliest: finite(modelCells[`J${row}`]?.value, `J${row}`), maximum: finite(modelCells[`L${row}`]?.value, `L${row}`) };
}
const forecastObject: ModelObject = { id: 'critical-path-forecast-Model-U4', address: 'U4', name: 'On Critical Path - Task 1', kind: 'forecast', sheet: 'Model' };
objects.push(forecastObject);
const publicDefinedNames = parsed.definedNames.filter((name) => parsed.sheets.includes(name.scopeSheet ?? '') && !/^(CB_|CBCR_)/i.test(name.name));
const workbook: WorkbookModel = {
  id: 'critical-path-start-fs', name: 'Critical Path', file: 'Critical Path.xlsx', category: 'Oracle 只读 external-sequence 回放',
  description: 'Critical Path 公开 Trial Values external-sequence 回放；不代表自主 RNG 或完整 Oracle parity。', sheets: [...parsed.sheets], activeSheet: 'Model',
  cells: structuredClone(modelCells), sheetCells: structuredClone(parsed.sheetCells), definedNames: publicDefinedNames, mergedRanges: parsed.mergedRanges, xlsxPreservation: parsed.xlsxPreservation, objects,
};
const runtime = buildRuntimeModel(workbook, workbook.cells, distributions);
const mapping: OracleConformanceMapping = { assumptions: Object.fromEntries(objects.filter((item) => item.kind === 'assumption').map((item) => [item.id, `Model!${item.address}`])), forecasts: { [forecastObject.id]: FORECAST_REFERENCE } };
const sequence = (reference: string) => ({ trialIndexes: trials.map((row) => row.trialIndex), values: trials.map((row) => finite(row[reference], reference)) });
const matrix: OracleTrialMatrix = {
  schemaVersion: ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  source: { product: 'Oracle Crystal Ball', productVersion: text(record(record(raw.publicApi, 'publicApi').reflection, 'reflection').assemblyVersion, 'assemblyVersion'), workbookSha256: SOURCE_SHA256, capturedAt: text(raw.generatedAt, 'generatedAt') },
  modelIdentity: { modelId: runtime.id, runtimeModelHash: hashRuntimeModel(runtime) },
  runConfiguration: { requestedTrials: TRIALS, samplingMethod: 'monte-carlo', seed: SEED, useSameRandomNumbers: true, percentileDirection: 'below' },
  trialIndexes: trials.map((row) => row.trialIndex), assumptions: Object.fromEntries(ASSUMPTION_REFERENCES.map((reference) => [reference, sequence(reference)])), expectedForecasts: { [FORECAST_REFERENCE]: sequence(FORECAST_REFERENCE) },
};
const replay = runOracleConformanceReplay(runtime, matrix, mapping);
requireCondition(replay.status === 'identical' && replay.exactMatches === TRIALS && replay.strictValueParity === true && replay.simulation !== undefined, `Critical Path external-sequence 回放失败：${replay.diagnostics.join('；')}`);
const rebuilt = (series: SimulationSeries): SimulationSeries => ({ ...series, statistics: summarize(series.values), histogram: buildHistogram(series.values) });
const oracleSimulation = replay.simulation;
const simulation = {
  ...oracleSimulation,
  assumptions: Object.fromEntries(Object.entries(oracleSimulation.assumptions).map(([id, series]) => [id, rebuilt(series)])),
  forecasts: Object.fromEntries(Object.entries(oracleSimulation.forecasts).map(([id, series]) => [id, rebuilt(series)])),
  oracleChartContract: { version: '1.1.0' as const, layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1' as const, sourceEvidenceId: 'EX-CRITICAL-PATH-START-FS-GFX-BASELINE-MODEL-U4-1000-SEED-999-BELOW', bins: 50 as const, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 } },
  createdAt: text(raw.generatedAt, 'generatedAt'), durationMs: 0,
  runId: createSimulationRunId(oracleSimulation.modelHash!, text(raw.generatedAt, 'generatedAt'), SEED, TRIALS, 'monte-carlo'),
};
const document = createOpenModelDocument(workbook, { sheetCells: workbook.sheetCells, objects, assumptionDistributions: distributions, correlations: [], simulationResult: simulation }, new Date(text(raw.generatedAt, 'generatedAt')));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
const reparsed = parseOpenModelDocument(outputText);
const parsedSimulation = reparsed.results.simulation;
requireCondition(parsedSimulation?.executionMode === 'external-sequence' && parsedSimulation.completedTrials === TRIALS && parsedSimulation.forecasts[forecastObject.id]?.values.every((value, index) => Object.is(value, trials[index]![FORECAST_REFERENCE])), '生成的 Critical Path 开放模型未保留 1000/1000 Object.is 回放。');
requireCondition(parsedSimulation.oracleChartContract?.version === '1.1.0' && parsedSimulation.oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-708x385-v1', '生成的 Critical Path chart contract 不完整。');
writeFileSync(OUTPUT_PATH, outputText, 'utf8');
console.log(JSON.stringify({ outputPath: OUTPUT_PATH, status: 'identical', executionMode: 'external-sequence', trials: TRIALS, seed: SEED, modelId: runtime.id, modelHash: simulation.modelHash, runId: simulation.runId, outputSha256: sha256(new TextEncoder().encode(outputText)), chartContract: simulation.oracleChartContract }, null, 2));
