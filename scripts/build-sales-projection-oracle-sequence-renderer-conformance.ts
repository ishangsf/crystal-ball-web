import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDisplayDistributionView, buildDisplayHistogram, buildHistogram, probabilityBetweenValues } from '../src/engine/statistics';
import type { DistributionView } from '../src/engine/types';

const root = resolve(import.meta.dirname, '..');
const baselinePath = resolve(root, 'artifacts/crystal-ball-sales-projection-graphical-reference-a.json');
const repeatPath = resolve(root, 'artifacts/crystal-ball-sales-projection-graphical-reference-b.json');
const goldenPath = resolve(root, 'artifacts/sales-projection-oracle-chart-golden.json');
const outputPath = resolve(root, 'artifacts/sales-projection-oracle-sequence-renderer-conformance.json');
const forecastReference = 'Model!F15';
const expectedWorkbookSha256 = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';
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
  status: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  source: { workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string };
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: { displayedRangeExtraction: Extraction; fullRangeExtraction: Extraction };
};

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): { value: T; sha256: string } {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
}

function validateRun(run: Run, role: 'baseline' | 'repeat') {
  requireCondition(run.status === 'completed', `${role} Sales Oracle artifact 不是 completed。`);
  requireCondition(run.source.workbookSha256 === expectedWorkbookSha256, `${role} 源工作簿 SHA-256 不符合合同。`);
  requireCondition(run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted && run.source.automationSecurity === 3, `${role} 只读/VBA/AutomationSecurity 合同失败。`);
  requireCondition(run.forecast.reference === forecastReference, `${role} Forecast 引用不符合 Model!F15。`);
  requireCondition(run.runConfiguration.trials === 1000 && run.runConfiguration.seed === 999 && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.samplingMethod === 'monte-carlo' && run.runConfiguration.percentileDirection === 'below', `${role} 运行配置不符合 1000/999/Monte Carlo/same-randoms/below。`);
  for (const extraction of [run.graphicalAnalysis.fullRangeExtraction, run.graphicalAnalysis.displayedRangeExtraction]) {
    requireCondition(extraction.status === 'completed' && extraction.rowCount === 82 && extraction.columnCount === 37 && extraction.rows.length === 82, `${role} 提取不是可审计的 82x37 矩阵。`);
    requireCondition(Number.isInteger(extraction.frequencyTotal) && extraction.frequencyTotal >= 0 && extraction.frequencyTotal <= 1000, `${role} 提取频数超出试验数。`);
  }
  const values = run.forecasts[forecastReference]?.trialValues;
  requireCondition(values?.length === 1000 && values.every(Number.isFinite), `${role} 缺少 1000 条有限逐试验值。`);
  if (role === 'repeat') requireCondition(run.repeatOf !== null, 'Sales repeat 缺少 repeatOf。');
}

function minMax(values: readonly number[]) {
  requireCondition(values.length > 0, 'Sales Forecast 逐试验值为空。');
  let minimum = values[0]!;
  let maximum = values[0]!;
  for (const value of values.slice(1)) {
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  return { minimum, maximum };
}

function withinEightUlps(actual: number, expected: number) {
  return Math.abs(actual - expected) <= 8 * Number.EPSILON * Math.max(1, Math.abs(actual), Math.abs(expected));
}

function firstDifference<T extends Record<string, unknown>>(items: T[], fields: Array<keyof T>) {
  for (const item of items) {
    for (const field of fields) if (item[field] === false) return { index: item.index, field };
  }
  return null;
}

const baselineSource = readJson<Run>(baselinePath);
const repeatSource = readJson<Run>(repeatPath);
const goldenSource = readJson<Record<string, unknown>>(goldenPath);
const baseline = baselineSource.value;
const repeat = repeatSource.value;
validateRun(baseline, 'baseline');
validateRun(repeat, 'repeat');
requireCondition(repeat.repeatOf === baseline.evidenceId, 'Sales repeat 未绑定 baseline evidenceId。');
requireCondition(JSON.stringify(baseline.runConfiguration) === JSON.stringify(repeat.runConfiguration), 'Sales A/B 运行配置不一致。');
const values = baseline.forecasts[forecastReference]?.trialValues;
const repeatValues = repeat.forecasts[forecastReference]?.trialValues;
requireCondition(values !== undefined && repeatValues !== undefined && values.every((value, index) => Object.is(value, repeatValues[index])), 'Sales A/B 逐试验序列不完全一致。');

function readOracleBins(extraction: Extraction) {
  const header = extraction.rows.find((row) => row.rowOffset === 29)?.values;
  requireCondition(header !== undefined, 'Sales displayed-range 缺少 rowOffset=29 分组表头。');
  const labelIndex = header.findIndex((value) => value === forecastReference);
  requireCondition(labelIndex >= 1 && (labelIndex - 1) % 3 === 0 && labelIndex + 2 < extraction.columnCount, 'Sales Forecast 分组表头未按 1+3N 结构定位。');
  const bins = Array.from({ length: 50 }, (_, index) => {
    const row = extraction.rows.find((candidate) => candidate.rowOffset === 32 + index);
    requireCondition(row !== undefined && row.values.length === extraction.columnCount, `Sales displayed-range 缺少第 ${index + 1} 个柱箱。`);
    const minimum = Number(row.values[labelIndex]);
    const maximum = Number(row.values[labelIndex + 1]);
    const count = Number(row.values[labelIndex + 2]);
    requireCondition([minimum, maximum, count].every(Number.isFinite) && Number.isInteger(count) && count >= 0, `Sales displayed-range 第 ${index + 1} 个柱箱包含无效值。`);
    return { index, minimum, maximum, count };
  });
  const count = bins.reduce((sum, bin) => sum + bin.count, 0);
  requireCondition(count === extraction.frequencyTotal && count <= 1000, 'Sales Oracle 分箱总计与提取审计不一致。');
  return bins;
}

const oracleBins = readOracleBins(baseline.graphicalAnalysis.displayedRangeExtraction);
const oracleDisplayedCount = oracleBins.reduce((sum, bin) => sum + bin.count, 0);
const { minimum: sampleMinimum, maximum: sampleMaximum } = minMax(values);

function compareDisplay(display: ReturnType<typeof buildDisplayHistogram>) {
  const bins = display.bins.map((bin, index) => {
    const oracle = oracleBins[index];
    requireCondition(oracle !== undefined, `产品多出第 ${index + 1} 个 Sales 柱箱。`);
    return {
      index,
      countExact: bin.count === oracle.count,
      minimumWithinEightUlps: withinEightUlps(bin.minimum, oracle.minimum),
      maximumWithinEightUlps: withinEightUlps(bin.maximum, oracle.maximum),
      boundaryBinary64Exact: Object.is(bin.minimum, oracle.minimum) && Object.is(bin.maximum, oracle.maximum),
      count: bin.count,
      oracleCount: oracle.count,
      minimumDelta: bin.minimum - oracle.minimum,
      maximumDelta: bin.maximum - oracle.maximum,
      minimumRelativeDelta: (bin.minimum - oracle.minimum) / Math.max(1, Math.abs(oracle.minimum)),
      maximumRelativeDelta: (bin.maximum - oracle.maximum) / Math.max(1, Math.abs(oracle.maximum)),
    };
  });
  return {
    displayedCount: display.displayedCount,
    belowRangeCount: display.belowRangeCount,
    aboveRangeCount: display.aboveRangeCount,
    totalCount: display.totalCount,
    countsExact: bins.length === 50 && bins.every((bin) => bin.countExact),
    boundariesWithinEightUlps: bins.length === 50 && bins.every((bin) => bin.minimumWithinEightUlps && bin.maximumWithinEightUlps),
    boundariesBinary64Exact: bins.length === 50 && bins.every((bin) => bin.boundaryBinary64Exact),
    maxAbsoluteBoundaryDelta: bins.reduce((maximum, bin) => Math.max(maximum, Math.abs(bin.minimumDelta), Math.abs(bin.maximumDelta)), 0),
    maxRelativeBoundaryDelta: bins.reduce((maximum, bin) => Math.max(maximum, Math.abs(bin.minimumRelativeDelta), Math.abs(bin.maximumRelativeDelta)), 0),
    bins,
  };
}

const strategyComparisons = candidates.map((candidate) => {
  const comparison = compareDisplay(buildDisplayHistogram(values, 50, candidate.standardDeviations, candidate.includeMaximum));
  return { ...candidate, ...comparison, status: comparison.countsExact && comparison.boundariesWithinEightUlps ? 'matched' : 'different', firstDifference: firstDifference(comparison.bins, ['countExact', 'minimumWithinEightUlps', 'maximumWithinEightUlps']) };
});
const selectedStrategy = strategyComparisons.find((candidate) => candidate.standardDeviations === 2.8 && candidate.includeMaximum === true);
requireCondition(selectedStrategy?.status === 'matched', 'Sales Oracle displayed 50 箱无法由 2.8σ 候选复现。');
const alternateBoundaryStrategy = strategyComparisons.find((candidate) => candidate.standardDeviations === 2.8 && candidate.includeMaximum === false);
const upperBoundaryIndistinguishable = alternateBoundaryStrategy?.status === selectedStrategy.status
  && alternateBoundaryStrategy.displayedCount === selectedStrategy.displayedCount
  && alternateBoundaryStrategy.belowRangeCount === selectedStrategy.belowRangeCount
  && alternateBoundaryStrategy.aboveRangeCount === selectedStrategy.aboveRangeCount
  && alternateBoundaryStrategy.bins.every((bin, index) => bin.countExact === selectedStrategy.bins[index]?.countExact && bin.minimumWithinEightUlps === selectedStrategy.bins[index]?.minimumWithinEightUlps && bin.maximumWithinEightUlps === selectedStrategy.bins[index]?.maximumWithinEightUlps);

const viewComparisons = views.map((view) => {
  const display = buildDisplayDistributionView(values, view, 50, selectedStrategy.standardDeviations, selectedStrategy.includeMaximum);
  const bins = display.bins.map((bin, index) => {
    const oracle = oracleBins[index]!;
    const oracleCumulativeCount = oracleBins.slice(0, index + 1).reduce((sum, item) => sum + item.count, 0) + selectedStrategy.belowRangeCount;
    const oracleReverseCount = 1000 - oracleCumulativeCount + oracle.count;
    const expectedValue = view === 'frequency' ? bin.count : view === 'probability' ? bin.probability : view === 'cumulative' ? bin.cumulativeProbability : bin.reverseCumulativeProbability;
    const renderedValueExact = Object.is(bin.value, expectedValue);
    const cumulativeExact = bin.cumulativeCount === oracleCumulativeCount && bin.reverseCumulativeCount === oracleReverseCount;
    const probabilityExact = bin.probability === bin.count / 1000 && bin.cumulativeProbability === oracleCumulativeCount / 1000 && bin.reverseCumulativeProbability === oracleReverseCount / 1000;
    return { index, countExact: bin.count === oracle.count, cumulativeExact, probabilityExact, renderedValueExact, boundaryWithinEightUlps: withinEightUlps(bin.minimum, oracle.minimum) && withinEightUlps(bin.maximum, oracle.maximum) };
  });
  const matched = bins.every((bin) => bin.countExact && bin.cumulativeExact && bin.probabilityExact && bin.renderedValueExact && bin.boundaryWithinEightUlps);
  return { view, status: matched ? 'matched' : 'different', displayedCount: display.displayedCount, belowRangeCount: display.belowRangeCount, aboveRangeCount: display.aboveRangeCount, totalCount: display.totalCount, exact: matched, bins, firstDifference: firstDifference(bins, ['countExact', 'cumulativeExact', 'probabilityExact', 'renderedValueExact', 'boundaryWithinEightUlps']) };
});

const fullHistogram = buildHistogram(values, 50);
const fullRange = { minimum: sampleMinimum, maximum: sampleMaximum, binCount: fullHistogram.length, frequencyTotal: fullHistogram.reduce((sum, bin) => sum + bin.count, 0), certaintyBetweenObservedExtrema: probabilityBetweenValues(values, sampleMinimum, sampleMaximum), closedBoundaryMatched: fullHistogram.length === 50 && fullHistogram[0]?.minimum === sampleMinimum && fullHistogram.at(-1)?.maximum === sampleMaximum && probabilityBetweenValues(values, sampleMinimum, sampleMaximum) === 1 };
const rendererMatched = selectedStrategy.countsExact && selectedStrategy.boundariesWithinEightUlps && selectedStrategy.displayedCount === oracleDisplayedCount && selectedStrategy.totalCount === 1000 && viewComparisons.every((view) => view.exact) && fullRange.closedBoundaryMatched;
const artifact = {
  schemaVersion: '1.0.0',
  evidenceType: 'sales-projection-oracle-same-sequence-renderer-conformance',
  status: rendererMatched ? 'renderer-bin-conformance-matched' : 'renderer-bin-conformance-different',
  generatedAt: new Date().toISOString(),
  sources: { baseline: { path: baselinePath, sha256: baselineSource.sha256, evidenceId: baseline.evidenceId }, repeat: { path: repeatPath, sha256: repeatSource.sha256, evidenceId: repeat.evidenceId, repeatOf: repeat.repeatOf }, stableOracleChartGolden: { path: goldenPath, sha256: goldenSource.sha256 }, workbookSha256: expectedWorkbookSha256, forecastReference },
  replayContract: { executionMode: 'external-sequence-renderer-audit', productModelReplay: false, productRunId: null, sameOracleSequenceAAndB: true, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below', bins: 50, automaticDisplayCandidates: candidates, selectedAutomaticDisplay: { standardDeviations: selectedStrategy.standardDeviations, includeMaximum: selectedStrategy.includeMaximum }, upperBoundaryIdentifiability: upperBoundaryIndistinguishable ? '2.8σ 两种右端点策略在本序列结果相同，无法由该数据单独识别 Oracle 策略。' : 'identified-by-counts' },
  oracleDisplayedRange: { displayedCount: oracleDisplayedCount, belowRangeCount: selectedStrategy.belowRangeCount, aboveRangeCount: selectedStrategy.aboveRangeCount, totalCount: 1000, frequencySource: 'public ExtractDataND displayed-range target Forecast column' },
  strategyComparisons,
  viewComparisons,
  fullRange,
  acceptance: { exactOracleSequenceBound: true, oracleABRepeatable: true, selectedSigmaCountsExact: selectedStrategy.countsExact, selectedSigmaBoundariesWithinEightUlps: selectedStrategy.boundariesWithinEightUlps, selectedSigmaBoundaryBinary64Exact: selectedStrategy.boundariesBinary64Exact, fiftyBinCountsExact: rendererMatched, frequencyProbabilityCumulativeReverseValuesExact: viewComparisons.every((view) => view.exact), fullRangeAndCertaintyClosedBoundaryPreserved: fullRange.closedBoundaryMatched, browserRgbaPixelParityProven: false, autonomousRngParityProven: false },
  runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  diagnostics: ['Sales A/B 在同一 Oracle 逐试验序列下可重复；仅比较外部序列的统计/分箱渲染，不宣称自主 RNG 或产品模型复现。', '对 2.6σ、2.8σ 及右端点包含/排除四种候选逐项穷举；2.8σ 候选匹配 50 箱，2.6σ 不匹配。', '本序列 2.8σ 上界远低于样本最大值，包含/排除上界两种策略结果相同，因此不把不可识别的边界策略写成 Oracle parity。', '完整范围直方图与确定性区间保留闭区间；浏览器字体/窗口装饰未纳入证据。'],
};
requireCondition(artifact.status === 'renderer-bin-conformance-matched', 'Sales 同序列渲染一致性门禁未通过。');
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: artifact.status, outputPath, strategies: strategyComparisons.map((item) => ({ sigma: item.standardDeviations, includeMaximum: item.includeMaximum, status: item.status, displayedCount: item.displayedCount, below: item.belowRangeCount, above: item.aboveRangeCount })), views: viewComparisons.length }, null, 2));
