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
import type { DistributionDefinition } from '../src/engine/types';
import type { ModelObject, WorkbookModel } from '../src/types';

type TrialRow = { trialIndex: number; 'Model!D11': number; 'Model!D12': number; 'Model!D15': number };
type TrialEvidence = {
  status: string;
  generatedAt: string;
  source: { product: string; workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; privateOraclePayloadRead: boolean };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: 'below' | 'above' };
  publicApi?: { reflection?: { assemblyVersion?: string } };
  execution: { completedTrials: number };
  extraction: { table: { status: string; dataStartRowOffset: number; rowCount: number; columnCount: number; columns: Record<string, number>; trials: TrialRow[] } };
};

const inputPath = resolve(process.argv[2] ?? 'artifacts/crystal-ball-public-trial-inputs-cell-phone.json');
const workbookPath = resolve('C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx');
const outputPath = resolve(process.argv[3] ?? 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json');
const rawBytes = readFileSync(inputPath);
const raw = JSON.parse(rawBytes.toString('utf8')) as TrialEvidence;
if (raw.status !== 'completed' || raw.execution.completedTrials !== 1000 || raw.extraction.table.status !== 'completed') throw new Error('Cell Phone Oracle Trial Values 未完整完成。');
if (raw.source.product !== 'Oracle Crystal Ball' || !raw.source.workbookReadOnly || raw.source.sourceWorkbookSaved || raw.source.sourceWorkbookVbaExecuted || raw.source.privateOraclePayloadRead) throw new Error('Cell Phone Trial Values 违反只读/不执行 VBA/不读取私有载荷合同。');
if (raw.source.workbookSha256 !== '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610') throw new Error('Cell Phone 来源 SHA 不符合已绑定 reference。');
if (raw.runConfiguration.trials !== 1000 || raw.runConfiguration.seed !== 999 || raw.runConfiguration.samplingMethod !== 'monte-carlo' || !raw.runConfiguration.useSameRandomNumbers || raw.runConfiguration.percentileDirection !== 'below') throw new Error('Cell Phone Trial Values 运行配置不符合 1000/999/Monte Carlo/same/below。');
const table = raw.extraction.table;
if (table.dataStartRowOffset !== 3 || table.rowCount < 1003 || table.columnCount < 4 || table.columns['Model!D11'] !== 3 || table.columns['Model!D12'] !== 2 || table.columns['Model!D15'] !== 1 || table.trials.length !== 1000) throw new Error('Cell Phone Trial Values 表头、维度或映射不完整。');
if (table.trials.some((row, index) => row.trialIndex !== index || ![row['Model!D11'], row['Model!D12'], row['Model!D15']].every(Number.isFinite))) throw new Error('Cell Phone Trial Values trialIndexes 或数值不完整。');
const parsed = importXlsxForCompatibilityValidation(new Uint8Array(readFileSync(workbookPath)));
const recalculated = recalculateWorkbookCells(parsed.sheetCells, { preserveValuesOnEvaluationError: false, definedNames: parsed.definedNames });
if (recalculated.diagnostics.length) throw new Error(`Cell Phone 工作簿自主重算失败：${recalculated.diagnostics[0]!.message}`);
// The source XLSX contains Crystal Ball implementation names scoped to the
// hidden CB_DATA_ sheet. They are neither required by the visible formulas nor
// interpreted here; omit them from the portable public replay document.
const publicDefinedNames = parsed.definedNames.filter((name) => parsed.sheets.includes(name.scopeSheet ?? '') && !/^(CB_|CBCR_)/i.test(name.name));
const objects: ModelObject[] = [
  { id: 'cell-phone-assumption-Model-D11', address: 'D11', name: 'Actual Minutes', kind: 'assumption', sheet: 'Model' },
  { id: 'cell-phone-assumption-Model-D12', address: 'D12', name: '% Long Distance (LD)', kind: 'assumption', sheet: 'Model' },
  { id: 'cell-phone-forecast-Model-D15', address: 'D15', name: 'Cost Savings w/Cellular World', kind: 'forecast', sheet: 'Model' },
];
const workbook: WorkbookModel = {
  id: 'cell-phone', name: 'Cell Phone', file: 'Cell Phone.xlsx', category: 'Oracle 只读 external-sequence 回放', description: 'Cell Phone 公开 Trial Values external-sequence 回放模型',
  sheets: parsed.sheets, activeSheet: parsed.activeSheet, cells: recalculated.sheetCells[parsed.activeSheet] ?? {}, sheetCells: recalculated.sheetCells, definedNames: publicDefinedNames, mergedRanges: parsed.mergedRanges, objects,
};
const distributions: Record<string, DistributionDefinition> = {
  'cell-phone-assumption-Model-D11': { type: 'normal', mean: 400, standardDeviation: 20 },
  'cell-phone-assumption-Model-D12': { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
};
const runtime = buildRuntimeModel(workbook, workbook.cells, distributions);
const mapping: OracleConformanceMapping = {
  assumptions: { 'cell-phone-assumption-Model-D11': 'Model!D11', 'cell-phone-assumption-Model-D12': 'Model!D12' },
  forecasts: { 'cell-phone-forecast-Model-D15': 'Model!D15' },
};
const trialIndexes = table.trials.map((row) => row.trialIndex);
const sequence = (reference: keyof TrialRow) => ({ trialIndexes: [...trialIndexes], values: table.trials.map((row) => row[reference]) });
const matrix: OracleTrialMatrix = {
  schemaVersion: ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  source: { product: 'Oracle Crystal Ball', productVersion: raw.publicApi?.reflection?.assemblyVersion ?? '11.1.4323.0', workbookSha256: raw.source.workbookSha256, capturedAt: raw.generatedAt },
  modelIdentity: { modelId: runtime.id, runtimeModelHash: hashRuntimeModel(runtime) },
  runConfiguration: { requestedTrials: 1000, samplingMethod: 'monte-carlo', seed: 999, useSameRandomNumbers: true, percentileDirection: 'below' },
  trialIndexes,
  assumptions: { 'Model!D11': sequence('Model!D11'), 'Model!D12': sequence('Model!D12') },
  expectedForecasts: { 'Model!D15': sequence('Model!D15') },
};
const replay = runOracleConformanceReplay(runtime, matrix, mapping);
if (replay.status !== 'identical' || replay.exactMatches !== 1000 || replay.strictValueParity !== true || replay.simulation.forecasts['cell-phone-forecast-Model-D15']?.values.some((value, index) => !Object.is(value, table.trials[index]!['Model!D15']))) throw new Error('Cell Phone Oracle external-sequence 回放未逐试验严格一致，拒绝生成开放模型。');
const rebuildSeries = <T extends { values: number[] }>(series: T) => ({
  ...series,
  statistics: summarize(series.values),
  histogram: buildHistogram(series.values),
});
const simulation = {
  ...replay.simulation,
  oracleChartContract: {
    version: '1.1.0' as const,
    layoutProfileId: 'oracle-cb-11.1-forecast-content-700x385-v1' as const,
    sourceEvidenceId: 'EX-CELL-PHONE-GFX-BASELINE-MODEL-D15-1000-SEED-999-BELOW',
    bins: 50 as const,
    automaticDisplay: { standardDeviations: 2.8, includeMaximum: false },
    nativeContentCrop: { width: 700, height: 385 },
  },
  assumptions: Object.fromEntries(Object.entries(replay.simulation.assumptions).map(([id, series]) => [id, rebuildSeries(series)])),
  forecasts: Object.fromEntries(Object.entries(replay.simulation.forecasts).map(([id, series]) => [id, rebuildSeries(series)])),
  createdAt: raw.generatedAt,
  durationMs: 0,
  runId: createSimulationRunId(replay.simulation.modelHash, raw.generatedAt, 999, 1000, 'monte-carlo'),
};
const document = createOpenModelDocument(workbook, {
  sheetCells: workbook.sheetCells,
  objects,
  assumptionDistributions: distributions,
  correlations: [],
  simulationResult: simulation,
}, new Date(raw.generatedAt));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
const reparsed = parseOpenModelDocument(outputText);
if (reparsed.results.simulation?.runId !== simulation.runId || reparsed.results.simulation?.executionMode !== 'external-sequence' || reparsed.results.simulation?.completedTrials !== 1000) throw new Error('生成的开放模型未保留 external-sequence 谱系。');
writeFileSync(outputPath, outputText);
process.stdout.write(`${JSON.stringify({ outputPath, status: 'identical', executionMode: 'external-sequence', trials: 1000, seed: 999, modelId: runtime.id, modelHash: simulation.modelHash, runId: simulation.runId, inputSha256: createHash('sha256').update(rawBytes).digest('hex').toUpperCase(), outputSha256: createHash('sha256').update(outputText).digest('hex').toUpperCase() }, null, 2)}\n`);
