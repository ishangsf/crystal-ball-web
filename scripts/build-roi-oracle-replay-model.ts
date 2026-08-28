import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { addOnlineStatistics, buildHistogram, summarize } from '../src/engine/statistics';
import { createSimulationRun, snapshotSimulation } from '../src/engine/simulation';
import { createSimulationRunId } from '../src/engine/lineage';
import type { DistributionDefinition, SimulationSeries } from '../src/engine/types';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { ModelObject, WorkbookModel } from '../src/types';

const root = resolve(import.meta.dirname, '..');
const inputPath = resolve(process.argv[2] ?? resolve(root, 'artifacts/roi-public-trial-input-evidence.json'));
const rawPath = resolve(root, 'artifacts/roi-public-trial-values-raw-a.json');
const investigationPath = resolve(root, 'artifacts/roi-input-contract-investigation.json');
const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Return on Investment.xlsx';
const outputPath = resolve(process.argv[3] ?? resolve(root, 'artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json'));
const workbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const forecastReference = 'ROI Model!D15';
const assumptionReferences = [21, 25, 30, 34, 38].flatMap((row) => ['D', 'E', 'F', 'G', 'H'].map((column) => `ROI Model!${column}${row}`));

type TrialRow = { trialIndex: number; [reference: string]: number };
type InputEvidence = {
  status: string;
  formulaReplay: { status: string; exactMatchCount: number; replayedTrialCount: number; mismatchCount: number; maxAbsoluteDifference: number };
  sequences: { trialCount: number; jointSha256: string };
};
type RawCapture = {
  generatedAt: string;
  source: { product: string; workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; privateOraclePayloadRead: boolean };
  publicApi?: { reflection?: { assemblyVersion?: string } };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  extraction: { table: { trials: TrialRow[] } };
};
type Investigation = { publicDistributionContract: { comparisons: Array<{ group: string; reference: string; definition: DistributionDefinition }> } };

function sha256(value: Uint8Array | string): string { return createHash('sha256').update(value).digest('hex').toUpperCase(); }
function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function objectId(reference: string, kind: 'assumption' | 'forecast'): string { return `roi-${kind}-${reference.replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/g, '')}`; }
function rebuiltSeries(series: SimulationSeries, values = series.values): SimulationSeries {
  return { ...series, values: [...values], trialIndexes: values.map((_, index) => index), statistics: summarize(values), histogram: buildHistogram(values) };
}

const inputBytes = readFileSync(inputPath);
const input = JSON.parse(inputBytes.toString('utf8')) as InputEvidence;
const rawBytes = readFileSync(rawPath);
const raw = JSON.parse(rawBytes.toString('utf8')) as RawCapture;
const investigation = JSON.parse(readFileSync(investigationPath, 'utf8')) as Investigation;
requireCondition(input.status === 'captured-public-trial-sequences' && input.sequences.trialCount === 1000, 'ROI 公开输入证据未完整完成。');
requireCondition(input.formulaReplay.status === 'blocked-non-bit-exact' && input.formulaReplay.exactMatchCount === 147 && input.formulaReplay.replayedTrialCount === 1000 && input.formulaReplay.mismatchCount === 853, 'ROI 公式回放阻塞谱系不符合 147/1000 合同。');
requireCondition(raw.source.product === 'Oracle Crystal Ball' && raw.source.workbookSha256 === workbookSha256 && raw.source.workbookReadOnly && !raw.source.sourceWorkbookModified && !raw.source.sourceWorkbookSaved && !raw.source.sourceWorkbookVbaExecuted && !raw.source.privateOraclePayloadRead, 'ROI 公开 Trial Values 来源或安全合同无效。');
requireCondition(raw.runConfiguration.trials === 1000 && raw.runConfiguration.seed === 999 && raw.runConfiguration.samplingMethod === 'monte-carlo' && raw.runConfiguration.useSameRandomNumbers && raw.runConfiguration.percentileDirection === 'below', 'ROI 运行配置不符合 1000/999/Monte Carlo/same/below。');
const trials = raw.extraction.table.trials;
requireCondition(trials.length === 1000 && trials.every((row, index) => row.trialIndex === index && [...assumptionReferences, forecastReference].every((reference) => Number.isFinite(row[reference]))), 'ROI 公开 Trial Values 不完整或包含非有限值。');
const workbookBytes = new Uint8Array(readFileSync(workbookPath));
requireCondition(sha256(workbookBytes) === workbookSha256, 'ROI 工作簿 SHA-256 与绑定 reference 不一致。');
const parsed = importXlsxForCompatibilityValidation(workbookBytes);
const recalculated = recalculateWorkbookCells(parsed.sheetCells, { preserveValuesOnEvaluationError: false, definedNames: parsed.definedNames });
requireCondition(recalculated.diagnostics.length === 0, `ROI 标准工作簿自主重算失败：${recalculated.diagnostics[0]?.message ?? '未知诊断'}`);
const definitions = new Map(investigation.publicDistributionContract.comparisons.map((item) => [item.reference, { group: item.group, definition: item.definition }]));
requireCondition(definitions.size === 25 && assumptionReferences.every((reference) => definitions.has(reference)), 'ROI 25 个公开三角分布定义不完整。');
const assumptionObjects: ModelObject[] = assumptionReferences.map((reference) => {
  const address = reference.split('!')[1]!;
  return { id: objectId(reference, 'assumption'), address, name: `${definitions.get(reference)!.group} ${address}`, kind: 'assumption', sheet: 'ROI Model' };
});
const forecastObject: ModelObject = { id: objectId(forecastReference, 'forecast'), address: 'D15', name: 'Internal Rate of Return (IRR)', kind: 'forecast', sheet: 'ROI Model' };
const objects = [...assumptionObjects, forecastObject];
const distributions = Object.fromEntries(assumptionReferences.map((reference) => [objectId(reference, 'assumption'), definitions.get(reference)!.definition]));
const publicDefinedNames = parsed.definedNames.filter((name) => (name.scopeSheet === undefined || parsed.sheets.includes(name.scopeSheet)) && !/^(CB_|CBCR_)/i.test(name.name));
const workbook: WorkbookModel = {
  id: 'return-on-investment-irr-oracle-reference', name: 'Return on Investment · IRR Oracle 公开预测序列参考', file: 'Return on Investment.xlsx',
  category: 'Oracle 只读公开预测序列参考', description: '使用 Oracle 公开 Trial Values 的 D15 原始预测序列进行统计与图形对照；不代表自主公式或 RNG 一致。',
  sheets: parsed.sheets, activeSheet: parsed.activeSheet, cells: recalculated.sheetCells[parsed.activeSheet] ?? {}, sheetCells: recalculated.sheetCells,
  definedNames: publicDefinedNames, mergedRanges: parsed.mergedRanges, objects,
};
const runtime = buildRuntimeModel(workbook, workbook.cells, distributions);
const run = createSimulationRun(runtime, 1000, 999, 'monte-carlo', undefined, 'below', true);
run.plannedAssumptionValues = Object.fromEntries(assumptionReferences.map((reference) => [objectId(reference, 'assumption'), trials.map((row) => row[reference]!)]));
const oracleForecastValues = trials.map((row) => row[forecastReference]!);
for (const reference of assumptionReferences) {
  const id = objectId(reference, 'assumption');
  const values = trials.map((row) => row[reference]!);
  run.assumptionValues[id] = values;
  for (const value of values) addOnlineStatistics(run.assumptionStatistics[id]!, value);
}
run.forecastValues[forecastObject.id] = oracleForecastValues;
for (const value of oracleForecastValues) addOnlineStatistics(run.forecastStatistics[forecastObject.id]!, value);
run.successfulTrialIndexes = trials.map((row) => row.trialIndex);
run.completedTrials = 1000;
run.calculationErrors = 0;
const base = snapshotSimulation(run);
const source = { product: 'Oracle Crystal Ball' as const, productVersion: raw.publicApi?.reflection?.assemblyVersion ?? '11.1.4323.0', workbookSha256, capturedAt: raw.generatedAt };
const mapping = {
  assumptions: Object.fromEntries(assumptionReferences.map((reference) => [objectId(reference, 'assumption'), reference])),
  forecasts: { [forecastObject.id]: forecastReference },
};
const simulation = {
  ...base,
  executionMode: 'external-forecast-sequence' as const,
  source,
  mapping,
  formulaReplay: { status: 'blocked-non-bit-exact' as const, evidenceSha256: sha256(inputBytes), exactMatchCount: 147, replayedTrialCount: 1000, mismatchCount: 853, maxAbsoluteDifference: input.formulaReplay.maxAbsoluteDifference },
  assumptions: Object.fromEntries(Object.entries(base.assumptions).map(([id, series]) => [id, rebuiltSeries(series)])),
  forecasts: { [forecastObject.id]: rebuiltSeries(base.forecasts[forecastObject.id]!, oracleForecastValues) },
  oracleChartContract: {
    version: '1.1.0' as const, layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1' as const,
    sourceEvidenceId: 'EX-ROI-IRR-GFX-BASELINE-ROI MODEL-D15-1000-SEED-999-BELOW', bins: 50 as const, valueLabelFormat: 'percentage' as const,
    xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 },
    frequencyAxisTicks: { minimum: 0 as const, maximum: 52, step: 4 },
    automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 },
  },
  createdAt: raw.generatedAt,
  durationMs: 0,
  runId: createSimulationRunId(base.modelHash!, raw.generatedAt, 999, 1000, 'monte-carlo'),
};
const document = createOpenModelDocument(workbook, { sheetCells: workbook.sheetCells, objects, assumptionDistributions: distributions, correlations: [], simulationResult: simulation }, new Date(raw.generatedAt));
const outputText = `${JSON.stringify(document, null, 2)}\n`;
const reparsed = parseOpenModelDocument(outputText);
const parsedSimulation = reparsed.results.simulation;
requireCondition(parsedSimulation?.executionMode === 'external-forecast-sequence' && parsedSimulation.completedTrials === 1000, 'ROI 外部预测序列开放模型未保留执行模式或试验数。');
requireCondition(parsedSimulation.forecasts[forecastObject.id]?.values.every((value, index) => Object.is(value, oracleForecastValues[index])), 'ROI 外部预测序列开放模型未保留 D15 1000/1000 Object.is。');
requireCondition(parsedSimulation.formulaReplay?.status === 'blocked-non-bit-exact' && parsedSimulation.formulaReplay.exactMatchCount === 147, 'ROI 开放模型丢失公式回放阻塞谱系。');
writeFileSync(outputPath, outputText);
process.stdout.write(`${JSON.stringify({ outputPath, status: 'external-forecast-sequence-reference', trials: 1000, exactForecastValues: 1000, formulaReplay: parsedSimulation.formulaReplay, modelHash: parsedSimulation.modelHash, runId: parsedSimulation.runId, inputSha256: sha256(inputBytes), rawSha256: sha256(rawBytes), outputSha256: sha256(outputText) }, null, 2)}\n`);
