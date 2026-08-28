import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDisplayDistributionView, buildHistogram, probabilityBetweenValues } from '../src/engine/statistics';
import type { DistributionView } from '../src/engine/types';

type ExtractedRow = { rowOffset: number; values: Array<number | string | null> };
type RunArtifact = {
  status: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  source: {
    workbookSha256: string;
    workbookReadOnly: boolean;
    sourceWorkbookSaved: boolean;
    sourceWorkbookVbaExecuted: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    useSameRandomNumbers: boolean;
    samplingMethod: string;
    percentileDirection: string;
  };
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: {
    displayedRangeExtraction: { status: string; frequencyTotal: number; rows: ExtractedRow[] };
    fullRangeExtraction: { status: string; frequencyTotal: number; rows: ExtractedRow[] };
  };
};

const root = resolve(import.meta.dirname, '..');
const baselinePath = resolve(root, 'artifacts/crystal-ball-cell-phone-graphical-reference-a.json');
const repeatPath = resolve(root, 'artifacts/crystal-ball-cell-phone-graphical-reference-b.json');
const goldenPath = resolve(root, 'artifacts/cell-phone-oracle-chart-golden.json');
const outputPath = resolve(root, 'artifacts/cell-phone-oracle-sequence-renderer-conformance.json');
const forecastReference = 'Model!D15';
const views: DistributionView[] = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'];

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): { value: T; sha256: string } {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function exactSequence(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
}

function minMax(values: readonly number[]): { minimum: number; maximum: number } {
  requireCondition(values.length > 0, 'Cell Phone Oracle 逐试验序列为空。');
  let minimum = values[0]!;
  let maximum = values[0]!;
  for (let index = 1; index < values.length; index += 1) {
    const value = values[index]!;
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  return { minimum, maximum };
}

const baselineSource = readJson<RunArtifact>(baselinePath);
const repeatSource = readJson<RunArtifact>(repeatPath);
const goldenSource = readJson<Record<string, unknown>>(goldenPath);
const baseline = baselineSource.value;
const repeat = repeatSource.value;

for (const [role, run] of [['baseline', baseline], ['repeat', repeat]] as const) {
  requireCondition(run.status === 'completed', `${role} Oracle 图形证据未完成。`);
  requireCondition(run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted,
    `${role} Oracle 图形证据违反只读、不保存或禁用源 VBA 合同。`);
  requireCondition(run.runConfiguration.trials === 1000 && run.runConfiguration.seed === 999
    && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.samplingMethod === 'monte-carlo'
    && run.runConfiguration.percentileDirection === 'below', `${role} Oracle 运行配置不符合 1000/999/MC/same-randoms/below 合同。`);
  requireCondition(run.graphicalAnalysis.displayedRangeExtraction.status === 'completed'
    && run.graphicalAnalysis.fullRangeExtraction.status === 'completed', `${role} Oracle ExtractDataND 证据不完整。`);
}
requireCondition(repeat.repeatOf === baseline.evidenceId, 'Oracle repeat 未绑定 baseline evidenceId。');
requireCondition(repeat.source.workbookSha256 === baseline.source.workbookSha256, 'Oracle A/B 未绑定同一工作簿。');

const values = baseline.forecasts[forecastReference]?.trialValues;
const repeatValues = repeat.forecasts[forecastReference]?.trialValues;
requireCondition(values?.length === 1000 && repeatValues?.length === 1000, 'Oracle A/B 缺少 Model!D15 的 1000 条逐试验序列。');
requireCondition(values.every(Number.isFinite) && repeatValues.every(Number.isFinite), 'Oracle A/B 逐试验序列包含非有限数。');
requireCondition(exactSequence(values, repeatValues), 'Oracle A/B 逐试验序列不完全一致。');

const oracleRows = baseline.graphicalAnalysis.displayedRangeExtraction.rows.slice(32, 82);
requireCondition(oracleRows.length === 50, 'Oracle displayed-range 缺少 50 个柱箱。');
const oracleBins = oracleRows.map((row, index) => {
  const minimum = Number(row.values[1]);
  const maximum = Number(row.values[2]);
  const count = Number(row.values[3]);
  requireCondition([minimum, maximum, count].every(Number.isFinite) && Number.isInteger(count) && count >= 0,
    `Oracle 第 ${index + 1} 个 displayed-range 柱箱无效。`);
  return { index, minimum, maximum, count };
});
const oracleDisplayedCount = oracleBins.reduce((sum, bin) => sum + bin.count, 0);
requireCondition(oracleDisplayedCount === 980 && baseline.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 980,
  'Oracle displayed-range 频数总计不是 980。');

const viewComparisons = views.map((view) => {
  const display = buildDisplayDistributionView(values, view, 50, 2.8, false);
  const binComparisons = display.bins.map((bin, index) => {
    const oracle = oracleBins[index];
    requireCondition(oracle !== undefined, `产品 ${view} 多出第 ${index + 1} 个柱箱。`);
    const minimumDelta = bin.minimum - oracle.minimum;
    const maximumDelta = bin.maximum - oracle.maximum;
    const extractionPrecisionMatched = Math.abs(minimumDelta) <= 1e-12 && Math.abs(maximumDelta) <= 1e-12;
    return {
      index,
      boundaryBinary64Exact: Object.is(bin.minimum, oracle.minimum) && Object.is(bin.maximum, oracle.maximum),
      boundaryWithinOracleExtractionPrecision: extractionPrecisionMatched,
      boundaryDelta: { minimum: minimumDelta, maximum: maximumDelta },
      countExact: bin.count === oracle.count,
      oracle,
      product: {
        minimum: bin.minimum,
        maximum: bin.maximum,
        count: bin.count,
        probability: bin.probability,
        cumulativeProbability: bin.cumulativeProbability,
        reverseCumulativeProbability: bin.reverseCumulativeProbability,
        renderedValue: bin.value,
      },
    };
  });
  const countsExact = display.bins.length === 50 && binComparisons.every((item) => item.countExact);
  const boundariesWithinOracleExtractionPrecision = display.bins.length === 50
    && binComparisons.every((item) => item.boundaryWithinOracleExtractionPrecision);
  const boundariesBinary64Exact = display.bins.length === 50 && binComparisons.every((item) => item.boundaryBinary64Exact);
  const denominatorExact = display.bins.every((bin) => bin.probability === bin.count / 1000
    && bin.cumulativeProbability === bin.cumulativeCount / 1000
    && bin.reverseCumulativeProbability === bin.reverseCumulativeCount / 1000);
  const renderedValueExact = display.bins.every((bin) => view === 'frequency' ? bin.value === bin.count
    : view === 'probability' ? bin.value === bin.probability
      : view === 'cumulative' ? bin.value === bin.cumulativeProbability
        : bin.value === bin.reverseCumulativeProbability);
  return {
    view,
    status: countsExact && boundariesWithinOracleExtractionPrecision && denominatorExact && renderedValueExact ? 'matched' : 'different',
    displayedCount: display.displayedCount,
    belowRangeCount: display.belowRangeCount,
    aboveRangeCount: display.aboveRangeCount,
    totalCount: display.totalCount,
    countsExact,
    boundariesWithinOracleExtractionPrecision,
    boundariesBinary64Exact,
    denominatorExact,
    renderedValueExact,
    binComparisons,
  };
});

const { minimum, maximum } = minMax(values);
const fullHistogram = buildHistogram(values, 50);
const fullRangeClosed = fullHistogram.reduce((sum, bin) => sum + bin.count, 0) === 1000
  && fullHistogram[0]?.minimum === minimum && fullHistogram.at(-1)?.maximum === maximum
  && probabilityBetweenValues(values, minimum, maximum) === 1;
const rendererMatched = viewComparisons.every((item) => item.status === 'matched'
  && item.displayedCount === 980 && item.belowRangeCount === 19 && item.aboveRangeCount === 1 && item.totalCount === 1000);

const artifact = {
  schemaVersion: '1.0.0',
  evidenceType: 'cell-phone-oracle-same-sequence-renderer-conformance',
  status: rendererMatched && fullRangeClosed ? 'renderer-bin-parity-matched' : 'renderer-bin-parity-different',
  generatedAt: new Date().toISOString(),
  sources: {
    baseline: { path: baselinePath, sha256: baselineSource.sha256, evidenceId: baseline.evidenceId },
    repeat: { path: repeatPath, sha256: repeatSource.sha256, evidenceId: repeat.evidenceId, repeatOf: repeat.repeatOf },
    stableOracleChartGolden: { path: goldenPath, sha256: goldenSource.sha256 },
    workbookSha256: baseline.source.workbookSha256,
    forecastReference,
  },
  replayContract: {
    executionMode: 'external-sequence-renderer-audit',
    productAutonomousRngClaim: false,
    sameOracleSequenceAAndB: true,
    trials: 1000,
    seed: 999,
    samplingMethod: 'monte-carlo',
    percentileDirection: 'below',
    automaticDisplayStandardDeviations: 2.8,
    bins: 50,
    automaticRangeBoundary: '[minimum, maximum)',
    certaintyRangeBoundary: '[minimum, maximum]',
  },
  oracleDisplayedRange: { displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1, totalCount: 1000 },
  viewComparisons,
  fullRange: {
    minimum,
    maximum,
    binCount: fullHistogram.length,
    frequencyTotal: fullHistogram.reduce((sum, bin) => sum + bin.count, 0),
    certaintyBetweenObservedExtrema: probabilityBetweenValues(values, minimum, maximum),
    closedBoundaryMatched: fullRangeClosed,
  },
  acceptance: {
    exactOracleSequenceBound: true,
    oracleABRepeatable: true,
    fiftyBinBoundariesWithinOracleExtractionPrecision: rendererMatched,
    fiftyBinBoundariesBinary64Exact: viewComparisons.every((item) => item.boundariesBinary64Exact),
    fiftyBinCountsExact: rendererMatched,
    frequencyProbabilityCumulativeReverseValuesExact: rendererMatched,
    completeTrialDenominatorPreserved: rendererMatched,
    fullRangeAndCertaintyClosedBoundaryPreserved: fullRangeClosed,
    browserRgbaPixelParityProven: false,
    autonomousRngParityProven: false,
  },
  runtimeDependency: {
    oracleRequiredByProduction: false,
    oracleRequiredToReplayCommittedEvidence: false,
    oracleRequiredToRegenerateGoldenEvidence: true,
  },
  diagnostics: [
    '已修复自动 sigma 显示区间把右端点最大样本误计入最后柱箱的问题；Oracle 将其计入 above tail。',
    '同一 Oracle 逐试验序列下，50 个柱箱频数以及四类渲染值逐项一致；边界与 ExtractDataND 的十进制输出误差不超过 1e-12。',
    'Oracle ExtractDataND 的十进制边界与产品 binary64 边界存在约 1e-15 的表示差，不能据此声称边界 binary64 逐位相同。',
    '完整范围直方图与确定性区间仍为闭区间，不受自动图表右端点排除语义影响。',
    '该证据只证明同序列渲染内核一致性，不证明自主随机数序列一致，也不证明浏览器字体与整窗装饰逐像素一致。',
  ],
};

requireCondition(artifact.status === 'renderer-bin-parity-matched', 'Cell Phone 同序列渲染一致性门禁未通过。');
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: artifact.status, outputPath, views: viewComparisons.length, displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1 }, null, 2));
