import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

type JsonFile<T> = { value: T; sha256: string };
type TrialRow = { trialIndex: number; 'Model!D11': number; 'Model!D12': number; 'Model!D15': number };
type TrialEvidence = {
  status: string;
  generatedAt: string;
  source: { workbookSha256: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  extraction: { table: { status: string; trials: TrialRow[] } };
};
type OracleForecast = {
  reference: string;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};
type GraphicalRun = {
  status: string;
  capturedAt: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  source: { workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string };
  forecasts: Record<string, OracleForecast>;
  graphicalAnalysis: {
    displayedRangeExtraction: { status: string; frequencyTotal: number; rows: Array<{ rowOffset: number; values: Array<number | string | null> }> };
    fullRangeExtraction: { status: string; frequencyTotal: number; rows: Array<{ rowOffset: number; values: Array<number | string | null> }> };
  };
};
type Golden = {
  status: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number };
  window: { width: number; height: number };
  stableContentEqual: boolean;
};
type Renderer = {
  status: string;
  sources: { baseline: { sha256: string; evidenceId: string }; repeat: { sha256: string; evidenceId: string; repeatOf: string }; stableOracleChartGolden: { sha256: string }; workbookSha256: string; forecastReference: string };
  replayContract: { trials: number; seed: number; bins: number; automaticRangeBoundary: string; certaintyRangeBoundary: string };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  viewComparisons: Array<{ view: string; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; countsExact: boolean; boundariesWithinOracleExtractionPrecision: boolean; denominatorExact: boolean; renderedValueExact: boolean; binComparisons: Array<{ index: number; countExact: boolean; boundaryWithinOracleExtractionPrecision: boolean; product: { count: number; probability: number; cumulativeProbability: number; reverseCumulativeProbability: number } }> }>;
  acceptance: { exactOracleSequenceBound: boolean; oracleABRepeatable: boolean; fiftyBinCountsExact: boolean; frequencyProbabilityCumulativeReverseValuesExact: boolean; completeTrialDenominatorPreserved: boolean; browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
};

const root = resolve(import.meta.dirname, '..');
const paths = {
  trialInputs: resolve(root, 'artifacts/crystal-ball-public-trial-inputs-cell-phone.json'),
  oracleBaseline: resolve(root, 'artifacts/crystal-ball-cell-phone-graphical-reference-a.json'),
  oracleRepeat: resolve(root, 'artifacts/crystal-ball-cell-phone-graphical-reference-b.json'),
  oracleGolden: resolve(root, 'artifacts/cell-phone-oracle-chart-golden.json'),
  renderer: resolve(root, 'artifacts/cell-phone-oracle-sequence-renderer-conformance.json'),
  replay: resolve(root, 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json'),
  output: resolve(root, 'artifacts/cell-phone-same-sequence-comparison.json'),
};

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): JsonFile<T> {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function exactSequence(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
}

function ulpDistance(left: number, right: number): string | null {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  const ordered = (value: number): bigint => {
    view.setFloat64(0, value, false);
    const raw = view.getBigInt64(0, false);
    return raw < 0n ? 0x8000000000000000n - raw : raw + 0x8000000000000000n;
  };
  const distance = ordered(left) - ordered(right);
  return (distance < 0n ? -distance : distance).toString();
}

function numericComparison(product: number, oracle: number) {
  const exact = Object.is(product, oracle);
  return {
    product,
    oracle,
    binaryExact: exact,
    absoluteDelta: Math.abs(product - oracle),
    ulpDistance: ulpDistance(product, oracle),
  };
}

const trial = readJson<TrialEvidence>(paths.trialInputs);
const baseline = readJson<GraphicalRun>(paths.oracleBaseline);
const repeat = readJson<GraphicalRun>(paths.oracleRepeat);
const golden = readJson<Golden>(paths.oracleGolden);
const renderer = readJson<Renderer>(paths.renderer);
const replayText = readFileSync(paths.replay, 'utf8');
const replaySha256 = sha256(new TextEncoder().encode(replayText));
const replay = parseOpenModelDocument(replayText);

requireCondition(trial.value.status === 'completed' && trial.value.extraction.table.status === 'completed', 'Cell Phone Trial Values 证据未完成。');
requireCondition(trial.value.runConfiguration.trials === 1000 && trial.value.runConfiguration.seed === 999 && trial.value.runConfiguration.samplingMethod === 'monte-carlo' && trial.value.runConfiguration.useSameRandomNumbers && trial.value.runConfiguration.percentileDirection === 'below', 'Cell Phone Trial Values 运行配置不一致。');
const oracleBaseline = baseline.value;
const oracleRepeat = repeat.value;
for (const [label, run] of [['baseline', oracleBaseline], ['repeat', oracleRepeat]] as const) {
  requireCondition(run.status === 'completed' && run.captureRole === label, `${label} Oracle 图形证据未完成。`);
  requireCondition(run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted, `${label} Oracle 图形证据安全字段无效。`);
  requireCondition(run.runConfiguration.trials === 1000 && run.runConfiguration.seed === 999 && run.runConfiguration.samplingMethod === 'monte-carlo' && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.percentileDirection === 'below', `${label} Oracle 图形运行配置不一致。`);
}
requireCondition(oracleRepeat.repeatOf === oracleBaseline.evidenceId && oracleRepeat.source.workbookSha256 === oracleBaseline.source.workbookSha256, 'Oracle A/B 图形证据谱系不一致。');
requireCondition(golden.value.status === 'completed' && golden.value.stableContentEqual && golden.value.window.width === 700 && golden.value.sourceRuns.baseline.evidenceId === oracleBaseline.evidenceId && golden.value.sourceRuns.repeat.evidenceId === oracleRepeat.evidenceId && golden.value.sourceRuns.repeat.repeatOf === oracleBaseline.evidenceId, 'Oracle chart golden 未绑定 A/B 图形证据。');
requireCondition(golden.value.source.workbookSha256 === oracleBaseline.source.workbookSha256 && golden.value.source.forecastReference === 'Model!D15' && golden.value.source.trials === 1000 && golden.value.source.seed === 999, 'Oracle chart golden 来源或配置不一致。');
requireCondition(renderer.value.status === 'renderer-bin-parity-matched' && renderer.value.sources.baseline.evidenceId === oracleBaseline.evidenceId && renderer.value.sources.repeat.evidenceId === oracleRepeat.evidenceId && renderer.value.sources.repeat.repeatOf === oracleBaseline.evidenceId && renderer.value.sources.stableOracleChartGolden.sha256 === golden.sha256, 'Oracle renderer conformance 未通过或来源不一致。');
requireCondition(renderer.value.sources.workbookSha256 === oracleBaseline.source.workbookSha256 && renderer.value.sources.forecastReference === 'Model!D15' && renderer.value.replayContract.trials === 1000 && renderer.value.replayContract.seed === 999 && renderer.value.replayContract.bins === 50 && renderer.value.replayContract.automaticRangeBoundary === '[minimum, maximum)' && renderer.value.replayContract.certaintyRangeBoundary === '[minimum, maximum]', 'Oracle renderer contract 不一致。');

const simulation = replay.results.simulation;
requireCondition(simulation?.executionMode === 'external-sequence' && simulation.modelId === 'cell-phone' && simulation.completedTrials === 1000 && simulation.requestedTrials === 1000 && simulation.seed === 999 && simulation.samplingMethod === 'monte-carlo' && simulation.runConfiguration?.useSameRandomNumbers === true && simulation.percentileDirection === 'below', 'Cell Phone external replay 谱系或配置无效。');
requireCondition(simulation.source?.workbookSha256 === oracleBaseline.source.workbookSha256, 'Cell Phone replay 与 Oracle 图形来源 SHA 不一致。');
const replayForecast = simulation.forecasts['cell-phone-forecast-Model-D15'];
const trialRows = trial.value.extraction.table.trials;
const oracleValues = oracleBaseline.forecasts['Model!D15']?.trialValues;
requireCondition(replayForecast && oracleValues && oracleValues.length === 1000 && exactSequence(replayForecast.values, oracleValues), 'Cell Phone external replay 与 Oracle Forecast 序列不一致。');
requireCondition(exactSequence(replayForecast.values, trialRows.map((row) => row['Model!D15'])), 'Cell Phone replay 与公开 Trial Values 不一致。');
requireCondition(renderer.value.acceptance.exactOracleSequenceBound && renderer.value.acceptance.oracleABRepeatable && renderer.value.acceptance.fiftyBinCountsExact && renderer.value.acceptance.frequencyProbabilityCumulativeReverseValuesExact && renderer.value.acceptance.completeTrialDenominatorPreserved, 'Cell Phone renderer 数值/分箱证据未达到同序列门禁。');
requireCondition(renderer.value.oracleDisplayedRange.displayedCount === 980 && renderer.value.oracleDisplayedRange.belowRangeCount === 19 && renderer.value.oracleDisplayedRange.aboveRangeCount === 1 && renderer.value.oracleDisplayedRange.totalCount === 1000, 'Cell Phone displayed-range 计数不符合公开证据。');

const productStatistics = summarize(replayForecast.values);
const oracleStatistics = oracleBaseline.forecasts['Model!D15']!.statistics;
const statisticFields = ['mean', 'median', 'standardDeviation', 'variance', 'skewness', 'kurtosis', 'coefficientOfVariation', 'minimum', 'maximum', 'range', 'meanStandardError'] as const;
const statistics = Object.fromEntries(statisticFields.map((field) => [field, numericComparison(productStatistics[field]!, Number(oracleStatistics[field]))]));
const percentileMap = new Map(oracleBaseline.forecasts['Model!D15']!.percentiles.map((item) => [item.level, item.value]));
const percentileFields = { p10: 10, p25: 25, p50: 50, p75: 75, p90: 90 } as const;
const percentiles = Object.fromEntries(Object.entries(percentileFields).map(([field, level]) => [field, numericComparison(productStatistics.percentiles[field]!, percentileMap.get(level)!)]));
const oracleMode = oracleStatistics.mode;
const statisticsBinaryExact = Object.values(statistics).every((item) => item.binaryExact);
const percentilesBinaryExact = Object.values(percentiles).every((item) => item.binaryExact);
const displayViews = renderer.value.viewComparisons.map((item) => ({
  view: item.view,
  status: item.status,
  displayedCount: item.displayedCount,
  belowRangeCount: item.belowRangeCount,
  aboveRangeCount: item.aboveRangeCount,
  totalCount: item.totalCount,
  countsExact: item.countsExact,
  boundariesWithinOracleExtractionPrecision: item.boundariesWithinOracleExtractionPrecision,
  pointValuesExact: item.denominatorExact && item.renderedValueExact,
  bins: item.binComparisons.map((bin) => ({ index: bin.index, countExact: bin.countExact, boundaryWithinOracleExtractionPrecision: bin.boundaryWithinOracleExtractionPrecision })),
}));
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'cell-phone-same-sequence-numeric-statistics-chart-comparison',
  status: 'completed',
  generatedAt: oracleBaseline.capturedAt,
  sources: {
    oracleTrialInputs: { path: paths.trialInputs, sha256: trial.sha256 },
    oracleGraphicalBaseline: { path: paths.oracleBaseline, sha256: baseline.sha256, evidenceId: oracleBaseline.evidenceId },
    oracleGraphicalRepeat: { path: paths.oracleRepeat, sha256: repeat.sha256, evidenceId: oracleRepeat.evidenceId, repeatOf: oracleRepeat.repeatOf },
    oracleChartGolden: { path: paths.oracleGolden, sha256: golden.sha256 },
    rendererConformance: { path: paths.renderer, sha256: renderer.sha256 },
    externalReplay: { path: paths.replay, sha256: replaySha256, runId: simulation.runId, modelHash: simulation.modelHash },
    workbookSha256: oracleBaseline.source.workbookSha256,
    forecastReference: 'Model!D15',
  },
  lineage: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', forecastValuesExact: true, autonomousRngParity: false, oracleProductionDependency: false, oracleEvidenceRegenerationRequired: true },
  forecast: { reference: 'Model!D15', oracleTrialCount: oracleValues.length, productTrialCount: replayForecast.values.length, trialValuesObjectIsExact: true, productStatistics: productStatistics, oracleGetForeStat: oracleStatistics, mode: { product: undefined, oracle: oracleMode, binaryExact: false, status: 'unavailable-oracle-#NUM' }, statistics, statisticsBinaryExact, percentiles, percentilesBinaryExact },
  chart: { displayedRange: { displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1, totalCount: 1000 }, views: displayViews, fiftyBinCountsExact: renderer.value.acceptance.fiftyBinCountsExact, frequencyProbabilityCumulativeReverseValuesExact: renderer.value.acceptance.frequencyProbabilityCumulativeReverseValuesExact, nativeOracleCrop: { width: 700, height: 385 }, productViewBox: { width: 674, height: 364 }, strictRgbaParity: { status: 'blocked', reason: 'Oracle native crop 700x385 与产品 viewBox 674x364 不同，未进行拉伸、插值或伪像素匹配。' } },
  acceptance: { forecastValuesObjectIsExact: true, statisticsBinaryExact, percentilesBinaryExact, chartBinCountsExact: renderer.value.acceptance.fiftyBinCountsExact, chartPointFieldsExact: renderer.value.acceptance.frequencyProbabilityCumulativeReverseValuesExact, nativeRgbaParity: false, autonomousRngParity: false, oracleProductionDependency: false, oracleEvidenceRegenerationRequired: true },
  diagnostics: ['同一 1000 条 Oracle external-sequence 下，Model!D15 逐项 Forecast values Object.is 完全一致。', statisticsBinaryExact ? '所有统计字段与 Oracle GetForeStat 位级一致。' : '统计字段按 product summarize 与 Oracle GetForeStat 逐项记录；非位级一致字段保留绝对差和 ULP 距离，未伪称 exact。', percentilesBinaryExact ? '公开百分位与 product summarize 位级一致。' : '公开百分位存在数值差异，已保留逐项比较，未伪称 exact。', '现有 renderer conformance 证明 displayed=980、below=19、above=1、50 箱及 frequency/probability/cumulative/reverse-cumulative 点值一致。', 'Oracle native crop 与产品 viewBox 尺寸不同；strict RGBA parity blocked。自主 RNG parity=false，生产不依赖 Oracle，证据重建仍需要 Oracle。'],
};
writeFileSync(paths.output, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: output.status, outputPath: paths.output, forecastValuesObjectIsExact: true, statisticsBinaryExact, percentilesBinaryExact, displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1 }, null, 2));
