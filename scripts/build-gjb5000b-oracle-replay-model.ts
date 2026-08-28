import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  runOracleConformanceReplay,
  type OracleConformanceMapping,
  type OracleTrialMatrix,
} from '../src/engine/oracleConformance';
import { createSimulationRunId, hashRuntimeModel } from '../src/engine/lineage';
import { workbooks } from '../src/fixtures';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { buildHistogram, summarize } from '../src/engine/statistics';

type RawSequence = { reference: string; name: string; values: number[] };
type RawOracleRun = {
  status: string;
  capturedAt: string;
  source: {
    crystalBallVersion: string;
    workbookSha256: string;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    useSameRandomNumbers: boolean;
    samplingMethod: string;
    percentileDirection: 'below' | 'above';
  };
  trialMatrix: {
    status: string;
    trialIndexes: number[];
    assumptions: Record<string, RawSequence>;
    forecasts: Record<string, RawSequence>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
};

const inputPath = resolve(process.argv[2] ?? 'artifacts/gjb5000b-oracle-trial-matrix-raw.json');
const outputPath = resolve(process.argv[3] ?? 'artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json');
const rawBytes = readFileSync(inputPath);
const raw = JSON.parse(rawBytes.toString('utf8')) as RawOracleRun;
if (raw.status !== 'completed' || raw.trialMatrix.status !== 'completed') throw new Error('Oracle Trial Matrix 未完整完成。');
if (raw.runConfiguration.samplingMethod !== 'monte-carlo') throw new Error('Oracle replay 模型只接受 Monte Carlo Trial Matrix。');
if (raw.source.sourceWorkbookModified || raw.source.sourceWorkbookVbaExecuted || raw.source.privatePayloadPersisted
  || raw.trialMatrix.sourceWorkbookSaved || raw.trialMatrix.extractionWorkbookSaved) {
  throw new Error('Oracle Trial Matrix 违反源文件不修改、不执行 VBA 或不保存提取工作簿的安全合同。');
}
const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
if (!workbook) throw new Error('缺少 GJB 5000B 质量目标与缺陷密度量化内置模型。');
const sourceSheetCells = Object.fromEntries(workbook.sheets.map((sheet) => [
  sheet,
  sheet === workbook.activeSheet ? workbook.cells : (workbook.sheetCells?.[sheet] ?? {}),
]));
const recalculated = recalculateWorkbookCells(structuredClone(sourceSheetCells), {
  preserveValuesOnEvaluationError: false,
  definedNames: workbook.definedNames,
});
if (recalculated.diagnostics.length) throw new Error(`GJB 回放模型重算失败：${recalculated.diagnostics.join('；')}`);
const normalizedWorkbook = {
  ...workbook,
  cells: structuredClone(recalculated.sheetCells[workbook.activeSheet] ?? {}),
  sheetCells: structuredClone(recalculated.sheetCells),
};
const runtime = buildRuntimeModel(normalizedWorkbook, normalizedWorkbook.cells);
const mapping: OracleConformanceMapping = {
  assumptions: {
    'gjb-dd-a1': '项目策划模拟!C5',
    'gjb-dd-a2': '项目策划模拟!C6',
    'gjb-dd-a3': '项目策划模拟!C7',
  },
  forecasts: {
    'gjb-dd-f1': '项目策划模拟!C13',
    'gjb-dd-f2': '项目策划模拟!C14',
    'gjb-dd-f3': '项目策划模拟!C15',
  },
};
const trialIndexes = [...raw.trialMatrix.trialIndexes];
const mapSequences = (source: Record<string, RawSequence>, references: readonly string[]) => Object.fromEntries(references.map((reference) => {
  const sequence = source[reference];
  if (!sequence) throw new Error(`Oracle Trial Matrix 缺少序列：${reference}`);
  return [reference, { trialIndexes: [...trialIndexes], values: [...sequence.values] }];
}));
const matrix: OracleTrialMatrix = {
  schemaVersion: ORACLE_TRIAL_MATRIX_SCHEMA_VERSION,
  source: {
    product: 'Oracle Crystal Ball',
    productVersion: raw.source.crystalBallVersion,
    workbookSha256: raw.source.workbookSha256,
    capturedAt: raw.capturedAt,
  },
  modelIdentity: { modelId: runtime.id, runtimeModelHash: hashRuntimeModel(runtime) },
  runConfiguration: {
    requestedTrials: raw.runConfiguration.trials,
    samplingMethod: 'monte-carlo',
    seed: raw.runConfiguration.seed,
    useSameRandomNumbers: raw.runConfiguration.useSameRandomNumbers,
    percentileDirection: raw.runConfiguration.percentileDirection,
  },
  assumptions: mapSequences(raw.trialMatrix.assumptions, Object.values(mapping.assumptions)),
  expectedForecasts: mapSequences(raw.trialMatrix.forecasts, Object.values(mapping.forecasts)),
};
const replay = runOracleConformanceReplay(runtime, matrix, mapping);
if (replay.status !== 'identical') throw new Error('Oracle external-sequence 回放未逐试验严格一致，拒绝生成产品像素捕获模型。');
const rebuildSeries = <T extends { values: number[] }>(series: T) => ({
  ...series,
  statistics: summarize(series.values),
  histogram: buildHistogram(series.values),
});
const simulation = {
  ...replay.simulation,
  oracleChartContract: {
    version: '1.1.0' as const,
    layoutProfileId: 'oracle-cb-11.1-forecast-content-674x364-v1' as const,
    sourceEvidenceId: `gjb5000b-oracle-graphical-conformance-${raw.runConfiguration.trials}`,
    bins: 50 as const,
    automaticDisplay: { standardDeviations: 2.8, includeMaximum: true },
    nativeContentCrop: { width: 674, height: 364 },
  },
  assumptions: Object.fromEntries(Object.entries(replay.simulation.assumptions).map(([id, series]) => [id, rebuildSeries(series)])),
  forecasts: Object.fromEntries(Object.entries(replay.simulation.forecasts).map(([id, series]) => [id, rebuildSeries(series)])),
  createdAt: raw.capturedAt,
  // Wall-clock duration is not part of the Oracle numerical contract. Pin it
  // so the committed acceptance model is byte-for-byte reproducible.
  durationMs: 0,
  runId: createSimulationRunId(
    replay.simulation.modelHash,
    raw.capturedAt,
    raw.runConfiguration.seed,
    raw.runConfiguration.trials,
    'monte-carlo',
  ),
};
const document = createOpenModelDocument(normalizedWorkbook, {
  sheetCells: normalizedWorkbook.sheetCells,
  objects: workbook.objects,
  assumptionDistributions: Object.fromEntries(runtime.assumptions.map((assumption) => [assumption.id, assumption.distribution])),
  correlations: [],
  simulationResult: simulation,
}, new Date(raw.capturedAt));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
// Re-parse through the public format validator before publishing the replay.
const reparsed = parseOpenModelDocument(outputText);
if (reparsed.results.simulation?.runId !== simulation.runId) throw new Error('生成的开放模型没有保留 external-sequence 仿真谱系。');
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, outputText);
process.stdout.write(`${JSON.stringify({
  outputPath,
  schemaVersion: document.schemaVersion,
  runId: simulation.runId,
  modelHash: simulation.modelHash,
  trials: simulation.completedTrials,
  inputSha256: createHash('sha256').update(rawBytes).digest('hex').toUpperCase(),
  outputSha256: createHash('sha256').update(outputText).digest('hex').toUpperCase(),
}, null, 2)}\n`);
