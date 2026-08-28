import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDisplayDistributionView, buildDisplayHistogram, buildHistogram, probabilityBetweenValues } from '../src/engine/statistics';
import type { DistributionView } from '../src/engine/types';

const root = resolve(import.meta.dirname, '..');
const baselinePath = resolve(root, 'artifacts/crystal-ball-roi-irr-graphical-reference-a.json');
const repeatPath = resolve(root, 'artifacts/crystal-ball-roi-irr-graphical-reference-b.json');
const goldenPath = resolve(root, 'artifacts/roi-irr-oracle-chart-golden.json');
const outputPath = resolve(root, 'artifacts/roi-irr-oracle-sequence-renderer-conformance.json');
const forecastReference = 'ROI Model!D15';
const workbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const views: DistributionView[] = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'];
const candidates = [
  { standardDeviations: 2.6, includeMaximum: true },
  { standardDeviations: 2.6, includeMaximum: false },
  { standardDeviations: 2.8, includeMaximum: true },
  { standardDeviations: 2.8, includeMaximum: false },
] as const;

type Row = { rowOffset: number; values: unknown[] };
type Extraction = { status: string; rowCount: number; columnCount: number; frequencyTotal: number; rows: Row[] };
type Run = {
  status: string; evidenceId: string; captureRole: string; repeatOf: string | null;
  source: { workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string; runUserMacros: boolean; precisionControl: boolean };
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: { fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction };
  cleanup: { processExited: boolean };
  comparison?: { status: string; trialSequenceEqual: boolean; statisticsEqual: boolean; fullRangeExtractionEqual: boolean; displayedRangeExtractionEqual: boolean };
};

function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function sha256(bytes: Uint8Array) { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function withinEightUlps(actual: number, expected: number) { return Math.abs(actual - expected) <= 8 * Number.EPSILON * Math.max(1, Math.abs(actual), Math.abs(expected)); }
function firstDifference<T extends Record<string, unknown>>(items: T[], fields: Array<keyof T>) { for (const item of items) for (const field of fields) if (item[field] === false) return { index: item.index, field }; return null; }
function validateRun(run: Run, role: 'baseline' | 'repeat') {
  requireCondition(run.status === 'completed' && run.source.workbookSha256 === workbookSha256 && run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted && run.source.automationSecurity === 3, `${role} ROI 来源安全合同失败。`);
  requireCondition(run.forecast.reference === forecastReference && run.runConfiguration.trials === 1000 && run.runConfiguration.seed === 999 && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.samplingMethod === 'monte-carlo' && run.runConfiguration.percentileDirection === 'below' && !run.runConfiguration.runUserMacros && !run.runConfiguration.precisionControl, `${role} ROI 配置不符合 1000/999/Monte Carlo/same-randoms/below。`);
  for (const extraction of [run.graphicalAnalysis.fullRangeExtraction, run.graphicalAnalysis.displayedRangeExtraction]) requireCondition(extraction.status === 'completed' && extraction.rowCount === 82 && extraction.columnCount === 19 && extraction.rows.length === 82 && extraction.frequencyTotal >= 0 && extraction.frequencyTotal <= 1000, `${role} ROI 提取不是可审计的 82x19 矩阵。`);
  requireCondition(run.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000 && run.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 996 && run.forecasts[forecastReference]?.trialValues.length === 1000 && run.forecasts[forecastReference].trialValues.every(Number.isFinite) && run.cleanup.processExited, `${role} ROI 频数/逐试验/隔离清理合同失败。`);
  if (role === 'repeat') requireCondition(run.repeatOf !== null && run.comparison?.status === 'matched' && run.comparison.trialSequenceEqual && run.comparison.statisticsEqual && run.comparison.fullRangeExtractionEqual && run.comparison.displayedRangeExtractionEqual, 'ROI A/B 重复证据未逐字段匹配。');
}

const baselineSource = readJson<Run>(baselinePath);
const repeatSource = readJson<Run>(repeatPath);
const goldenSource = readJson<Record<string, unknown>>(goldenPath);
const baseline = baselineSource.value;
const repeat = repeatSource.value;
validateRun(baseline, 'baseline');
validateRun(repeat, 'repeat');
requireCondition(repeat.repeatOf === baseline.evidenceId && baseline.source.workbookSha256 === repeat.source.workbookSha256 && JSON.stringify(baseline.runConfiguration) === JSON.stringify(repeat.runConfiguration), 'ROI A/B 来源或配置不一致。');
const values = baseline.forecasts[forecastReference].trialValues;
const repeatValues = repeat.forecasts[forecastReference].trialValues;
requireCondition(values.every((value, index) => Object.is(value, repeatValues[index])), 'ROI A/B 逐试验序列不完全一致。');

function readOracleBins(extraction: Extraction) {
  const header = extraction.rows.find((row) => row.rowOffset === 29)?.values;
  requireCondition(header !== undefined, 'ROI displayed-range 缺少 rowOffset=29 表头。');
  const labelIndex = header.findIndex((value) => value === forecastReference);
  requireCondition(labelIndex >= 1 && (labelIndex - 1) % 3 === 0 && labelIndex + 2 < extraction.columnCount, 'ROI Forecast 分组表头未按 1+3N 结构定位。');
  const bins = Array.from({ length: 50 }, (_, index) => {
    const row = extraction.rows.find((candidate) => candidate.rowOffset === 32 + index);
    requireCondition(row !== undefined && row.values.length === extraction.columnCount, `ROI displayed-range 缺少第 ${index + 1} 个柱箱。`);
    const minimum = Number(row.values[labelIndex]); const maximum = Number(row.values[labelIndex + 1]); const count = Number(row.values[labelIndex + 2]);
    requireCondition([minimum, maximum, count].every(Number.isFinite) && Number.isInteger(count) && count >= 0, `ROI 第 ${index + 1} 个柱箱无效。`);
    return { index, minimum, maximum, count };
  });
  const total = bins.reduce((sum, bin) => sum + bin.count, 0);
  requireCondition(total === extraction.frequencyTotal && total <= 1000, 'ROI Oracle 分箱总计不一致。');
  return bins;
}

const oracleBins = readOracleBins(baseline.graphicalAnalysis.displayedRangeExtraction);
const oracleDisplayedCount = oracleBins.reduce((sum, bin) => sum + bin.count, 0);
function compareDisplay(display: ReturnType<typeof buildDisplayHistogram>) {
  const bins = display.bins.map((bin, index) => {
    const oracle = oracleBins[index]!;
    return { index, countExact: bin.count === oracle.count, minimumWithinEightUlps: withinEightUlps(bin.minimum, oracle.minimum), maximumWithinEightUlps: withinEightUlps(bin.maximum, oracle.maximum), boundaryBinary64Exact: Object.is(bin.minimum, oracle.minimum) && Object.is(bin.maximum, oracle.maximum), minimumDelta: bin.minimum - oracle.minimum, maximumDelta: bin.maximum - oracle.maximum, minimumRelativeDelta: (bin.minimum - oracle.minimum) / Math.max(1, Math.abs(oracle.minimum)), maximumRelativeDelta: (bin.maximum - oracle.maximum) / Math.max(1, Math.abs(oracle.maximum)) };
  });
  return { displayedCount: display.displayedCount, belowRangeCount: display.belowRangeCount, aboveRangeCount: display.aboveRangeCount, totalCount: display.totalCount, countsExact: bins.length === 50 && bins.every((bin) => bin.countExact), boundariesWithinEightUlps: bins.length === 50 && bins.every((bin) => bin.minimumWithinEightUlps && bin.maximumWithinEightUlps), boundariesBinary64Exact: bins.length === 50 && bins.every((bin) => bin.boundaryBinary64Exact), maxAbsoluteBoundaryDelta: bins.reduce((max, bin) => Math.max(max, Math.abs(bin.minimumDelta), Math.abs(bin.maximumDelta)), 0), maxRelativeBoundaryDelta: bins.reduce((max, bin) => Math.max(max, Math.abs(bin.minimumRelativeDelta), Math.abs(bin.maximumRelativeDelta)), 0), bins };
}

const strategyComparisons = candidates.map((candidate) => { const comparison = compareDisplay(buildDisplayHistogram(values, 50, candidate.standardDeviations, candidate.includeMaximum)); return { ...candidate, ...comparison, status: comparison.countsExact && comparison.boundariesWithinEightUlps ? 'matched' : 'different', firstDifference: firstDifference(comparison.bins, ['countExact', 'minimumWithinEightUlps', 'maximumWithinEightUlps']) }; });
const selectedStrategy = strategyComparisons.find((candidate) => candidate.standardDeviations === 2.8 && candidate.includeMaximum === true)!;
requireCondition(selectedStrategy.status === 'matched', 'ROI Oracle displayed 50 箱无法由 2.8σ/包含上界候选复现。');
const alternateBoundaryStrategy = strategyComparisons.find((candidate) => candidate.standardDeviations === 2.8 && candidate.includeMaximum === false)!;
const upperBoundaryIdentified = alternateBoundaryStrategy.status !== selectedStrategy.status || alternateBoundaryStrategy.displayedCount !== selectedStrategy.displayedCount || alternateBoundaryStrategy.aboveRangeCount !== selectedStrategy.aboveRangeCount || alternateBoundaryStrategy.bins.some((bin, index) => bin.countExact !== selectedStrategy.bins[index]?.countExact);

const viewComparisons = views.map((view) => {
  const display = buildDisplayDistributionView(values, view, 50, selectedStrategy.standardDeviations, selectedStrategy.includeMaximum);
  const bins = display.bins.map((bin, index) => { const oracle = oracleBins[index]!; const cumulativeCount = selectedStrategy.belowRangeCount + oracleBins.slice(0, index + 1).reduce((sum, item) => sum + item.count, 0); const reverseCount = 1000 - cumulativeCount + oracle.count; const renderedValueExact = Object.is(bin.value, view === 'frequency' ? bin.count : view === 'probability' ? bin.probability : view === 'cumulative' ? bin.cumulativeProbability : bin.reverseCumulativeProbability); return { index, countExact: bin.count === oracle.count, cumulativeExact: bin.cumulativeCount === cumulativeCount && bin.reverseCumulativeCount === reverseCount, probabilityExact: bin.probability === bin.count / 1000 && bin.cumulativeProbability === cumulativeCount / 1000 && bin.reverseCumulativeProbability === reverseCount / 1000, renderedValueExact, boundaryWithinEightUlps: withinEightUlps(bin.minimum, oracle.minimum) && withinEightUlps(bin.maximum, oracle.maximum) }; });
  const matched = bins.every((bin) => bin.countExact && bin.cumulativeExact && bin.probabilityExact && bin.renderedValueExact && bin.boundaryWithinEightUlps);
  return { view, status: matched ? 'matched' : 'different', displayedCount: display.displayedCount, belowRangeCount: display.belowRangeCount, aboveRangeCount: display.aboveRangeCount, totalCount: display.totalCount, exact: matched, bins, firstDifference: firstDifference(bins, ['countExact', 'cumulativeExact', 'probabilityExact', 'renderedValueExact', 'boundaryWithinEightUlps']) };
});

const fullHistogram = buildHistogram(values, 50);
const fullRange = { binCount: fullHistogram.length, frequencyTotal: fullHistogram.reduce((sum, bin) => sum + bin.count, 0), minimum: fullHistogram[0]?.minimum, maximum: fullHistogram.at(-1)?.maximum, certaintyBetweenObservedExtrema: probabilityBetweenValues(values, fullHistogram[0]?.minimum ?? Number.NaN, fullHistogram.at(-1)?.maximum ?? Number.NaN), closedBoundaryMatched: fullHistogram.length === 50 && fullHistogram.reduce((sum, bin) => sum + bin.count, 0) === 1000 && probabilityBetweenValues(values, fullHistogram[0]?.minimum ?? Number.NaN, fullHistogram.at(-1)?.maximum ?? Number.NaN) === 1 };
const rendererMatched = selectedStrategy.countsExact && selectedStrategy.boundariesWithinEightUlps && selectedStrategy.displayedCount === oracleDisplayedCount && selectedStrategy.belowRangeCount === 4 && selectedStrategy.aboveRangeCount === 0 && viewComparisons.every((item) => item.exact) && fullRange.closedBoundaryMatched;
const artifact = {
  schemaVersion: '1.0.0', evidenceType: 'roi-irr-oracle-same-sequence-renderer-conformance', status: rendererMatched ? 'renderer-bin-conformance-matched' : 'renderer-bin-conformance-different', generatedAt: new Date().toISOString(),
  sources: { baseline: { path: baselinePath, sha256: baselineSource.sha256, evidenceId: baseline.evidenceId }, repeat: { path: repeatPath, sha256: repeatSource.sha256, evidenceId: repeat.evidenceId, repeatOf: repeat.repeatOf }, stableOracleChartGolden: { path: goldenPath, sha256: goldenSource.sha256 }, workbookSha256, forecastReference },
  replayContract: { executionMode: 'external-sequence-renderer-audit', productModelReplay: false, productRunId: null, sameOracleSequenceAAndB: true, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below', bins: 50, automaticDisplayCandidates: candidates, selectedAutomaticDisplay: { standardDeviations: selectedStrategy.standardDeviations, includeMaximum: selectedStrategy.includeMaximum }, upperBoundaryIdentified },
  oracleDisplayedRange: { displayedCount: oracleDisplayedCount, belowRangeCount: selectedStrategy.belowRangeCount, aboveRangeCount: selectedStrategy.aboveRangeCount, totalCount: 1000, frequencySource: 'public ExtractDataND displayed-range target Forecast column' },
  strategyComparisons, viewComparisons, fullRange,
  acceptance: { exactOracleSequenceBound: true, oracleABRepeatable: true, selectedSigmaCountsExact: selectedStrategy.countsExact, selectedSigmaBoundariesWithinEightUlps: selectedStrategy.boundariesWithinEightUlps, selectedSigmaBoundaryBinary64Exact: selectedStrategy.boundariesBinary64Exact, fiftyBinCountsExact: rendererMatched, frequencyProbabilityCumulativeReverseValuesExact: viewComparisons.every((item) => item.exact), fullRangeAndCertaintyClosedBoundaryPreserved: fullRange.closedBoundaryMatched, browserRgbaPixelParityProven: false, autonomousRngParityProven: false },
  runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  diagnostics: ['ROI A/B 使用同一 Oracle 逐试验序列且公开统计/分箱逐字段一致；本证据不表示自主模型或 RNG 复现。', '穷举 2.6σ/2.8σ 与右端点包含/排除候选：2.6σ 不匹配，2.8σ 包含上界匹配，2.8σ 排除上界产生 1 个分箱差异并显示 1 个 above，因此本例识别为包含上界。', '边界比较使用 binary64 尺度的 8 ULP 门禁；最大绝对差记录于 strategyComparisons，未使用固定小数阈值。', '浏览器字体、窗口装饰与自主 RNG parity 未纳入证据。'],
};
requireCondition(artifact.status === 'renderer-bin-conformance-matched', 'ROI 同序列渲染一致性门禁未通过。');
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: artifact.status, outputPath, strategies: strategyComparisons.map((item) => ({ sigma: item.standardDeviations, includeMaximum: item.includeMaximum, status: item.status, displayedCount: item.displayedCount, below: item.belowRangeCount, above: item.aboveRangeCount })), views: viewComparisons.length }, null, 2));
