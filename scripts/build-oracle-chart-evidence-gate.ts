import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Reference = {
  evidenceId: string;
  source: { workbookPath: string; workbookSha256: string };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string };
  trialValues: number[];
  chart?: unknown;
  bins?: unknown;
  svg?: unknown;
};

type GraphicalReference = {
  status: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  comparison?: {
    status: string;
    sameSource: boolean;
    sameConfiguration: boolean;
    trialSequenceEqual: boolean;
    trialCount: number;
    maxTrialAbsoluteDifference: number;
    statisticsEqual: boolean;
    fullRangeExtractionEqual: boolean;
    displayedRangeExtractionEqual: boolean;
  };
  source: {
    workbookPath: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookSaved: boolean;
    sourceWorkbookVbaExecuted: boolean;
    externalLinksUpdated: boolean;
    automationSecurity: number;
  };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string; runUserMacros: boolean };
  forecasts: Record<string, { trialValues: number[]; statistics: Record<string, number | string> }>;
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    fullRangeExtraction: { status: string; rowCount: number; columnCount: number; frequencyTotal: number; frequencyWithinTrials: boolean; workbookSaved: boolean; rows: unknown[] };
    displayedRangeExtraction: { status: string; rowCount: number; columnCount: number; frequencyTotal: number; frequencyWithinTrials: boolean; workbookSaved: boolean; rows: unknown[] };
    screenshots: Array<{ name: string; path: string; sha256: string; byteLength: number; captureMode: string; captureApi: string; windowTitle: string; pixelWidth: number; pixelHeight: number; processId: number }>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
  cleanup: { isolatedExcelProcessId: number; forcedTermination: boolean; processExited: boolean };
};

type ChartContentGolden = {
  status: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string; comparisonStatus: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  window: { captureMode: string; captureApi: string; width: number; height: number; wholeWindowEqual: boolean };
  cropRules: { chartViews: string[]; tableViews: string[]; chart: { left: number; top: number; width: number; height: number }; tables: { left: number; top: number; width: number; height: number } };
  views: Record<string, { goldenPath: string; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; wholeWindowEqual: boolean; stableContentEqual: boolean; crop: { left: number; top: number; width: number; height: number } }>;
  stableContentEqual: boolean;
  semantics: { excluded: string; preserved: string; noOracleParityClaim: boolean };
};

type SalesRendererConformance = {
  status: string;
  evidenceType: string;
  sources: { workbookSha256: string; forecastReference: string };
  replayContract: { productModelReplay: boolean; productRunId: null; sameOracleSequenceAAndB: boolean; trials: number; seed: number; bins: number; selectedAutomaticDisplay: { standardDeviations: number; includeMaximum: boolean } };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; countsExact: boolean; boundariesWithinEightUlps: boolean }>;
  viewComparisons: Array<{ status: string }>;
  acceptance: { browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
};

type SalesChartGolden = {
  status: string;
  evidenceType: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  window: { captureMode: string; captureApi: string; measuredPixelWidth: number; measuredPixelHeight: number; wholeWindowEqual: boolean };
  views: Record<string, { stableContentEqual: boolean; wholeWindowEqual: boolean; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; goldenPath: string }>;
  stableContentEqual: boolean;
  semantics: { productModelReplay: boolean; productRunId: null; noOracleParityClaim: boolean };
};

type RoiRendererConformance = {
  status: string;
  evidenceType: string;
  sources: { workbookSha256: string; forecastReference: string };
  replayContract: { productModelReplay: boolean; productRunId: null; sameOracleSequenceAAndB: boolean; trials: number; seed: number; bins: number; selectedAutomaticDisplay: { standardDeviations: number; includeMaximum: boolean }; upperBoundaryIdentified: boolean };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; countsExact: boolean; boundariesWithinEightUlps: boolean }>;
  viewComparisons: Array<{ status: string }>;
  acceptance: { browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
};

type RoiChartGolden = {
  status: string;
  evidenceType: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  window: { captureMode: string; captureApi: string; measuredPixelWidth: number; measuredPixelHeight: number; wholeWindowEqual: boolean };
  views: Record<string, { stableContentEqual: boolean; wholeWindowEqual: boolean; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; goldenPath: string }>;
  stableContentEqual: boolean;
  semantics: { productModelReplay: boolean; productRunId: null; noOracleParityClaim: boolean };
};

type InventoryRendererConformance = {
  status: string;
  evidenceType: string;
  sources: { workbookSha256: string; forecastReference: string };
  replayContract: { productModelReplay: boolean; productRunId: null; sameOracleSequenceAAndB: boolean; trials: number; seed: number; bins: number; selectedAutomaticDisplay: { standardDeviations: number; includeMaximum: boolean }; upperBoundaryIdentifiability: string };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; countsExact: boolean; boundariesWithinEightUlps: boolean }>;
  viewComparisons: Array<{ status: string }>;
  acceptance: { browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
};

type InventoryChartGolden = {
  status: string;
  evidenceType: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  window: { captureMode: string; captureApi: string; measuredPixelWidth: number; measuredPixelHeight: number; wholeWindowEqual: boolean };
  views: Record<string, { stableContentEqual: boolean; wholeWindowEqual: boolean; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; goldenPath: string }>;
  stableContentEqual: boolean;
  semantics: { productModelReplay: boolean; productRunId: null; noOracleParityClaim: boolean };
};

const referenceNames = [
  'cell-phone',
  'sales-projection',
  'roi-irr',
  'inventory-weeks',
  'critical-path-start-fs',
] as const;

function readJson<T>(path: string): T {
  if (!existsSync(path)) throw new Error(`未找到证据文件：${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function validateCellPhoneGraphicalReference(reference: Reference) {
  const baselinePath = 'artifacts/crystal-ball-cell-phone-graphical-reference-a.json';
  const repeatPath = 'artifacts/crystal-ball-cell-phone-graphical-reference-b.json';
  const baseline = readJson<GraphicalReference>(baselinePath);
  const repeat = readJson<GraphicalReference>(repeatPath);
  const goldenPath = 'artifacts/cell-phone-oracle-chart-golden.json';
  const golden = readJson<ChartContentGolden>(goldenPath);
  const expectedScreenshots = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  for (const capture of [baseline, repeat]) {
    requireCondition(capture.status === 'completed'
      && capture.source.workbookPath.toLowerCase() === reference.source.workbookPath.toLowerCase()
      && capture.source.workbookSha256 === reference.source.workbookSha256
      && capture.source.workbookReadOnly === true
      && capture.source.workbookMacrosDisabled === true
      && capture.source.sourceWorkbookModified === false
      && capture.source.sourceWorkbookSaved === false
      && capture.source.sourceWorkbookVbaExecuted === false
      && capture.source.externalLinksUpdated === false
      && capture.source.automationSecurity === 3
      && capture.forecast.reference === reference.forecast.reference
      && capture.runConfiguration.trials === reference.runConfiguration.trials
      && capture.runConfiguration.seed === reference.runConfiguration.seed
      && capture.runConfiguration.samplingMethod === reference.runConfiguration.samplingMethod
      && capture.runConfiguration.useSameRandomNumbers === true
      && capture.runConfiguration.percentileDirection === 'below'
      && capture.runConfiguration.runUserMacros === false
      && capture.forecasts[reference.forecast.reference]?.trialValues.length === reference.trialValues.length
      && JSON.stringify(capture.forecasts[reference.forecast.reference]?.trialValues) === JSON.stringify(reference.trialValues)
      && capture.graphicalAnalysis.status === 'completed'
      && capture.graphicalAnalysis.chartBins === 50
      && capture.graphicalAnalysis.fullRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.fullRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.fullRangeExtraction.columnCount === 4
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyTotal === reference.runConfiguration.trials
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.fullRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.fullRangeExtraction.rows.length === 82
      && capture.graphicalAnalysis.displayedRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.displayedRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.displayedRangeExtraction.columnCount === 4
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 980
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.displayedRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.displayedRangeExtraction.rows.length === 82
      && capture.graphicalAnalysis.sourceWorkbookSaved === false
      && capture.graphicalAnalysis.extractionWorkbookSaved === false
      && capture.cleanup.forcedTermination === false
      && capture.cleanup.processExited === true, 'Cell Phone Oracle 图形参考的来源、运行、分箱或安全合同不完整。');
    requireCondition(capture.graphicalAnalysis.screenshots.length === expectedScreenshots.length
      && new Set(capture.graphicalAnalysis.screenshots.map(({ name }) => name)).size === expectedScreenshots.length
      && expectedScreenshots.every((name) => capture.graphicalAnalysis.screenshots.some((item) => item.name === name))
      && capture.graphicalAnalysis.screenshots.every((item) => existsSync(item.path)
        && item.sha256 === sha256(item.path)
        && item.byteLength === readFileSync(item.path).byteLength
        && item.captureMode === 'oracle-forecast-window-print-window'
        && item.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
        && item.windowTitle.includes('Cost Savings w/Cellular World')
        && item.pixelWidth === 700 && item.pixelHeight === 479
        && item.processId === capture.cleanup.isolatedExcelProcessId), 'Cell Phone Oracle 原生窗口快照谱系不完整。');
  }
  requireCondition(baseline.captureRole === 'baseline' && baseline.repeatOf === null
    && repeat.captureRole === 'repeat' && repeat.repeatOf === baseline.evidenceId
    && repeat.comparison?.status === 'matched'
    && repeat.comparison.sameSource && repeat.comparison.sameConfiguration
    && repeat.comparison.trialSequenceEqual && repeat.comparison.trialCount === 1000
    && repeat.comparison.maxTrialAbsoluteDifference === 0
    && repeat.comparison.statisticsEqual
    && repeat.comparison.fullRangeExtractionEqual
    && repeat.comparison.displayedRangeExtractionEqual, 'Cell Phone Oracle A/B 图形结构重复采集不一致。');
  const screenshotPairs = expectedScreenshots.map((name) => {
    const left = baseline.graphicalAnalysis.screenshots.find((item) => item.name === name)!;
    const right = repeat.graphicalAnalysis.screenshots.find((item) => item.name === name)!;
    return { name, baselineSha256: left.sha256, repeatSha256: right.sha256, exactWindowPixelsEqual: left.sha256 === right.sha256, pixelWidth: left.pixelWidth, pixelHeight: left.pixelHeight };
  });
  requireCondition(golden.status === 'completed'
    && golden.sourceRuns.baseline.evidenceId === baseline.evidenceId
    && golden.sourceRuns.repeat.evidenceId === repeat.evidenceId
    && golden.sourceRuns.repeat.repeatOf === baseline.evidenceId
    && golden.sourceRuns.repeat.comparisonStatus === 'matched'
    && golden.sourceRuns.baseline.workbookSha256 === reference.source.workbookSha256
    && golden.sourceRuns.repeat.workbookSha256 === reference.source.workbookSha256
    && golden.source.workbookSha256 === reference.source.workbookSha256
    && golden.source.forecastReference === reference.forecast.reference
    && golden.source.trials === 1000 && golden.source.seed === 999
    && golden.source.samplingMethod === 'monte-carlo'
    && golden.source.useSameRandomNumbers === true && golden.source.percentileDirection === 'below'
    && golden.window.captureMode === 'oracle-forecast-window-print-window'
    && golden.window.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
    && golden.window.width === 700 && golden.window.height === 479
    && golden.window.wholeWindowEqual === false
    && golden.stableContentEqual === true
    && golden.semantics.noOracleParityClaim === true
    && golden.cropRules.chartViews.length === 5 && golden.cropRules.tableViews.length === 2
    && JSON.stringify(golden.cropRules.chart) === JSON.stringify({ left: 0, top: 94, width: 700, height: 385 })
    && JSON.stringify(golden.cropRules.tables) === JSON.stringify({ left: 0, top: 31, width: 700, height: 448 }), 'Cell Phone Oracle 稳定内容裁剪黄金合同不完整。');
  requireCondition(expectedScreenshots.every((name) => {
    const view = golden.views[name];
    const expectedCrop = golden.cropRules.chartViews.includes(name) ? golden.cropRules.chart : golden.cropRules.tables;
    return view?.stableContentEqual === true && view.wholeWindowEqual === false
      && view.croppedSha256A === view.croppedSha256B
      && view.croppedByteLengthA === view.croppedByteLengthB
      && JSON.stringify(view.crop) === JSON.stringify(expectedCrop)
      && existsSync(view.goldenPath)
      && sha256(view.goldenPath) === view.croppedSha256A
      && readFileSync(view.goldenPath).byteLength === view.croppedByteLengthA;
  }), 'Cell Phone Oracle 至少一个稳定裁剪视图的文件、哈希或尺寸不一致。');
  return {
    baseline: baselinePath,
    repeat: repeatPath,
    chartBins: 50,
    fullRangeFrequencyTotal: baseline.graphicalAnalysis.fullRangeExtraction.frequencyTotal,
    displayedRangeFrequencyTotal: baseline.graphicalAnalysis.displayedRangeExtraction.frequencyTotal,
    trialSequenceRepeatable: true,
    statisticsRepeatable: true,
    fullAndDisplayedBinsRepeatable: true,
    nativeWindowSnapshotsCaptured: true,
    nativeWindowExactPixelsRepeatable: screenshotPairs.every(({ exactWindowPixelsEqual }) => exactWindowPixelsEqual),
    stableContentPixelsRepeatable: true,
    stableContentGolden: goldenPath,
    stableContentSemantics: golden.semantics,
    screenshotPairs,
  };
}

function validateSalesProjectionGraphicalReference(reference: Reference) {
  const baselinePath = 'artifacts/crystal-ball-sales-projection-graphical-reference-a.json';
  const repeatPath = 'artifacts/crystal-ball-sales-projection-graphical-reference-b.json';
  const baseline = readJson<GraphicalReference>(baselinePath);
  const repeat = readJson<GraphicalReference>(repeatPath);
  const goldenPath = 'artifacts/sales-projection-oracle-chart-golden.json';
  const conformancePath = 'artifacts/sales-projection-oracle-sequence-renderer-conformance.json';
  const golden = readJson<SalesChartGolden>(goldenPath);
  const conformance = readJson<SalesRendererConformance>(conformancePath);
  const expectedScreenshots = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  for (const capture of [baseline, repeat]) {
    requireCondition(capture.status === 'completed'
      && capture.source.workbookPath.toLowerCase() === reference.source.workbookPath.toLowerCase()
      && capture.source.workbookSha256 === reference.source.workbookSha256
      && capture.source.workbookReadOnly === true && capture.source.workbookMacrosDisabled === true
      && capture.source.sourceWorkbookModified === false && capture.source.sourceWorkbookSaved === false
      && capture.source.sourceWorkbookVbaExecuted === false && capture.source.externalLinksUpdated === false
      && capture.source.automationSecurity === 3 && capture.forecast.reference === reference.forecast.reference
      && capture.runConfiguration.trials === 1000 && capture.runConfiguration.seed === 999
      && capture.runConfiguration.samplingMethod === 'monte-carlo' && capture.runConfiguration.useSameRandomNumbers
      && capture.runConfiguration.percentileDirection === 'below' && capture.runConfiguration.runUserMacros === false
      && capture.forecasts[reference.forecast.reference]?.trialValues.length === 1000
      && capture.graphicalAnalysis.status === 'completed'
      && capture.graphicalAnalysis.fullRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.fullRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.fullRangeExtraction.columnCount === 37
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.displayedRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.displayedRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.displayedRangeExtraction.columnCount === 37
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 996
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.sourceWorkbookSaved === false
      && capture.graphicalAnalysis.extractionWorkbookSaved === false
      && capture.cleanup.forcedTermination === false && capture.cleanup.processExited === true, 'Sales Projection Oracle 图形来源、运行、分箱或安全合同不完整。');
    requireCondition(capture.graphicalAnalysis.screenshots.length === expectedScreenshots.length
      && new Set(capture.graphicalAnalysis.screenshots.map(({ name }) => name)).size === expectedScreenshots.length
      && expectedScreenshots.every((name) => capture.graphicalAnalysis.screenshots.some((item) => item.name === name))
      && capture.graphicalAnalysis.screenshots.every((item) => existsSync(item.path)
        && item.sha256 === sha256(item.path) && item.captureMode === 'oracle-forecast-window-print-window'
        && item.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT' && item.pixelWidth === 708 && item.pixelHeight === 483
        && item.processId === capture.cleanup.isolatedExcelProcessId), 'Sales Projection Oracle 原生窗口快照谱系不完整。');
  }
  requireCondition(baseline.captureRole === 'baseline' && baseline.repeatOf === null
    && repeat.captureRole === 'repeat' && repeat.repeatOf === baseline.evidenceId
    && repeat.comparison?.status === 'matched' && repeat.comparison.sameSource && repeat.comparison.sameConfiguration
    && repeat.comparison.trialSequenceEqual && repeat.comparison.trialCount === 1000
    && repeat.comparison.maxTrialAbsoluteDifference === 0 && repeat.comparison.statisticsEqual
    && repeat.comparison.fullRangeExtractionEqual && repeat.comparison.displayedRangeExtractionEqual, 'Sales Projection Oracle A/B 图形重复采集不一致。');
  requireCondition(golden.status === 'completed' && golden.evidenceType === 'sales-projection-oracle-chart-content-golden'
    && golden.sourceRuns.baseline.evidenceId === baseline.evidenceId
    && golden.sourceRuns.repeat.evidenceId === repeat.evidenceId
    && golden.sourceRuns.repeat.repeatOf === baseline.evidenceId
    && golden.source.workbookSha256 === reference.source.workbookSha256
    && golden.source.forecastReference === reference.forecast.reference && golden.source.trials === 1000 && golden.source.seed === 999
    && golden.source.samplingMethod === 'monte-carlo' && golden.source.useSameRandomNumbers && golden.source.percentileDirection === 'below'
    && golden.window.captureMode === 'oracle-forecast-window-print-window' && golden.window.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
    && golden.window.measuredPixelWidth === 708 && golden.window.measuredPixelHeight === 483 && golden.window.wholeWindowEqual === false
    && golden.stableContentEqual && golden.semantics.productModelReplay === false && golden.semantics.productRunId === null && golden.semantics.noOracleParityClaim, 'Sales Projection 稳定内容裁剪黄金合同不完整。');
  requireCondition(expectedScreenshots.every((name) => {
    const view = golden.views[name];
    return view?.stableContentEqual === true && view.wholeWindowEqual === (name.endsWith('-table') ? true : false)
      && view.croppedSha256A === view.croppedSha256B && view.croppedByteLengthA === view.croppedByteLengthB
      && existsSync(view.goldenPath) && sha256(view.goldenPath) === view.croppedSha256A;
  }), 'Sales Projection 至少一个稳定裁剪视图的文件或哈希不一致。');
  requireCondition(conformance.status === 'renderer-bin-conformance-matched'
    && conformance.evidenceType === 'sales-projection-oracle-same-sequence-renderer-conformance'
    && conformance.sources.workbookSha256 === reference.source.workbookSha256
    && conformance.sources.forecastReference === reference.forecast.reference
    && conformance.replayContract.productModelReplay === false && conformance.replayContract.productRunId === null
    && conformance.replayContract.sameOracleSequenceAAndB && conformance.replayContract.trials === 1000
    && conformance.replayContract.seed === 999 && conformance.replayContract.bins === 50
    && conformance.replayContract.selectedAutomaticDisplay.standardDeviations === 2.8
    && conformance.strategyComparisons.length === 4
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.6 && item.status === 'different')
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.8 && item.includeMaximum && item.status === 'matched' && item.countsExact && item.boundariesWithinEightUlps)
    && conformance.oracleDisplayedRange.displayedCount === 996 && conformance.oracleDisplayedRange.belowRangeCount === 0
    && conformance.oracleDisplayedRange.aboveRangeCount === 4 && conformance.oracleDisplayedRange.totalCount === 1000
    && conformance.viewComparisons.length === 4 && conformance.viewComparisons.every((item) => item.status === 'matched')
    && conformance.acceptance.browserRgbaPixelParityProven === false && conformance.acceptance.autonomousRngParityProven === false, 'Sales Projection 同序列分箱/渲染证据合同不完整。');
  return {
    baseline: baselinePath,
    repeat: repeatPath,
    chartBins: 50,
    fullRangeFrequencyTotal: baseline.graphicalAnalysis.fullRangeExtraction.frequencyTotal,
    displayedRangeFrequencyTotal: baseline.graphicalAnalysis.displayedRangeExtraction.frequencyTotal,
    trialSequenceRepeatable: true,
    statisticsRepeatable: true,
    fullAndDisplayedBinsRepeatable: true,
    nativeWindowSnapshotsCaptured: true,
    stableContentPixelsRepeatable: true,
    stableContentGolden: goldenPath,
    sameSequenceRendererConformance: conformancePath,
    automaticDisplayStrategyCandidates: conformance.strategyComparisons,
    selectedAutomaticDisplay: conformance.replayContract.selectedAutomaticDisplay,
    productModelReplay: false,
    productRunId: null,
    browserRgbaPixelParityProven: false,
  };
}

function validateRoiGraphicalReference(reference: Reference) {
  const baselinePath = 'artifacts/crystal-ball-roi-irr-graphical-reference-a.json';
  const repeatPath = 'artifacts/crystal-ball-roi-irr-graphical-reference-b.json';
  const goldenPath = 'artifacts/roi-irr-oracle-chart-golden.json';
  const conformancePath = 'artifacts/roi-irr-oracle-sequence-renderer-conformance.json';
  const baseline = readJson<GraphicalReference>(baselinePath);
  const repeat = readJson<GraphicalReference>(repeatPath);
  const golden = readJson<RoiChartGolden>(goldenPath);
  const conformance = readJson<RoiRendererConformance>(conformancePath);
  const expectedScreenshots = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  for (const capture of [baseline, repeat]) {
    requireCondition(capture.status === 'completed'
      && capture.source.workbookPath.toLowerCase() === reference.source.workbookPath.toLowerCase()
      && capture.source.workbookSha256 === reference.source.workbookSha256
      && capture.source.workbookReadOnly === true && capture.source.workbookMacrosDisabled === true
      && capture.source.sourceWorkbookModified === false && capture.source.sourceWorkbookSaved === false
      && capture.source.sourceWorkbookVbaExecuted === false && capture.source.externalLinksUpdated === false
      && capture.source.automationSecurity === 3 && capture.forecast.reference === reference.forecast.reference
      && capture.runConfiguration.trials === 1000 && capture.runConfiguration.seed === 999
      && capture.runConfiguration.samplingMethod === 'monte-carlo' && capture.runConfiguration.useSameRandomNumbers
      && capture.runConfiguration.percentileDirection === 'below' && capture.runConfiguration.runUserMacros === false
      && capture.forecasts[reference.forecast.reference]?.trialValues.length === 1000
      && capture.graphicalAnalysis.status === 'completed'
      && capture.graphicalAnalysis.chartBins === 50
      && capture.graphicalAnalysis.fullRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.fullRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.fullRangeExtraction.columnCount === 19
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.fullRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.displayedRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.displayedRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.displayedRangeExtraction.columnCount === 19
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 996
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.displayedRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.sourceWorkbookSaved === false
      && capture.graphicalAnalysis.extractionWorkbookSaved === false
      && capture.cleanup.forcedTermination === false && capture.cleanup.processExited === true, 'ROI Oracle 图形来源、运行、分箱或安全合同不完整。');
    requireCondition(capture.graphicalAnalysis.screenshots.length === expectedScreenshots.length
      && new Set(capture.graphicalAnalysis.screenshots.map(({ name }) => name)).size === expectedScreenshots.length
      && expectedScreenshots.every((name) => capture.graphicalAnalysis.screenshots.some((item) => item.name === name))
      && capture.graphicalAnalysis.screenshots.every((item) => existsSync(item.path)
        && item.sha256 === sha256(item.path) && item.captureMode === 'oracle-forecast-window-print-window'
        && item.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT' && item.pixelWidth === 708 && item.pixelHeight === 483
        && item.processId === capture.cleanup.isolatedExcelProcessId), 'ROI Oracle 原生窗口快照谱系不完整。');
  }
  requireCondition(baseline.captureRole === 'baseline' && baseline.repeatOf === null
    && repeat.captureRole === 'repeat' && repeat.repeatOf === baseline.evidenceId
    && repeat.comparison?.status === 'matched' && repeat.comparison.sameSource && repeat.comparison.sameConfiguration
    && repeat.comparison.trialSequenceEqual && repeat.comparison.trialCount === 1000
    && repeat.comparison.maxTrialAbsoluteDifference === 0 && repeat.comparison.statisticsEqual
    && repeat.comparison.fullRangeExtractionEqual && repeat.comparison.displayedRangeExtractionEqual, 'ROI Oracle A/B 图形重复采集不一致。');
  requireCondition(golden.status === 'completed' && golden.evidenceType === 'roi-irr-oracle-chart-content-golden'
    && golden.sourceRuns.baseline.evidenceId === baseline.evidenceId && golden.sourceRuns.repeat.evidenceId === repeat.evidenceId
    && golden.sourceRuns.repeat.repeatOf === baseline.evidenceId && golden.source.workbookSha256 === reference.source.workbookSha256
    && golden.source.forecastReference === reference.forecast.reference && golden.source.trials === 1000 && golden.source.seed === 999
    && golden.source.samplingMethod === 'monte-carlo' && golden.source.useSameRandomNumbers && golden.source.percentileDirection === 'below'
    && golden.window.captureMode === 'oracle-forecast-window-print-window' && golden.window.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
    && golden.window.measuredPixelWidth === 708 && golden.window.measuredPixelHeight === 483 && golden.window.wholeWindowEqual === true
    && golden.stableContentEqual && golden.semantics.productModelReplay === false && golden.semantics.productRunId === null && golden.semantics.noOracleParityClaim, 'ROI 稳定内容裁剪黄金合同不完整。');
  requireCondition(expectedScreenshots.every((name) => {
    const view = golden.views[name];
    return view?.stableContentEqual === true && view.wholeWindowEqual === true
      && view.croppedSha256A === view.croppedSha256B && view.croppedByteLengthA === view.croppedByteLengthB
      && existsSync(view.goldenPath) && sha256(view.goldenPath) === view.croppedSha256A;
  }), 'ROI 至少一个稳定完整窗口黄金文件或哈希不一致。');
  requireCondition(conformance.status === 'renderer-bin-conformance-matched'
    && conformance.evidenceType === 'roi-irr-oracle-same-sequence-renderer-conformance'
    && conformance.sources.workbookSha256 === reference.source.workbookSha256 && conformance.sources.forecastReference === reference.forecast.reference
    && conformance.replayContract.productModelReplay === false && conformance.replayContract.productRunId === null
    && conformance.replayContract.sameOracleSequenceAAndB && conformance.replayContract.trials === 1000 && conformance.replayContract.seed === 999
    && conformance.replayContract.bins === 50 && conformance.replayContract.selectedAutomaticDisplay.standardDeviations === 2.8
    && conformance.replayContract.selectedAutomaticDisplay.includeMaximum === true && conformance.replayContract.upperBoundaryIdentified === true
    && conformance.strategyComparisons.length === 4
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.6 && item.status === 'different')
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.8 && item.includeMaximum && item.status === 'matched' && item.countsExact && item.boundariesWithinEightUlps)
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.8 && !item.includeMaximum && item.status === 'different')
    && conformance.oracleDisplayedRange.displayedCount === 996 && conformance.oracleDisplayedRange.belowRangeCount === 4
    && conformance.oracleDisplayedRange.aboveRangeCount === 0 && conformance.oracleDisplayedRange.totalCount === 1000
    && conformance.viewComparisons.length === 4 && conformance.viewComparisons.every((item) => item.status === 'matched')
    && conformance.acceptance.browserRgbaPixelParityProven === false && conformance.acceptance.autonomousRngParityProven === false, 'ROI 同序列分箱/渲染证据合同不完整。');
  return {
    baseline: baselinePath, repeat: repeatPath, chartBins: 50,
    fullRangeFrequencyTotal: baseline.graphicalAnalysis.fullRangeExtraction.frequencyTotal,
    displayedRangeFrequencyTotal: baseline.graphicalAnalysis.displayedRangeExtraction.frequencyTotal,
    trialSequenceRepeatable: true, statisticsRepeatable: true, fullAndDisplayedBinsRepeatable: true,
    nativeWindowSnapshotsCaptured: true, stableContentPixelsRepeatable: true, stableContentGolden: goldenPath,
    sameSequenceRendererConformance: conformancePath, automaticDisplayStrategyCandidates: conformance.strategyComparisons,
    selectedAutomaticDisplay: conformance.replayContract.selectedAutomaticDisplay, upperBoundaryIdentified: true,
    productModelReplay: false, productRunId: null, browserRgbaPixelParityProven: false,
  };
}

function validateInventoryGraphicalReference(reference: Reference) {
  const baselinePath = 'artifacts/crystal-ball-inventory-weeks-graphical-reference-a.json';
  const repeatPath = 'artifacts/crystal-ball-inventory-weeks-graphical-reference-b.json';
  const goldenPath = 'artifacts/inventory-weeks-oracle-chart-golden.json';
  const conformancePath = 'artifacts/inventory-weeks-oracle-sequence-renderer-conformance.json';
  const baseline = readJson<GraphicalReference>(baselinePath);
  const repeat = readJson<GraphicalReference>(repeatPath);
  const golden = readJson<InventoryChartGolden>(goldenPath);
  const conformance = readJson<InventoryRendererConformance>(conformancePath);
  const expectedScreenshots = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  for (const capture of [baseline, repeat]) {
    requireCondition(capture.status === 'completed'
      && capture.source.workbookPath.toLowerCase() === reference.source.workbookPath.toLowerCase()
      && capture.source.workbookSha256 === reference.source.workbookSha256
      && capture.source.workbookReadOnly === true && capture.source.workbookMacrosDisabled === true
      && capture.source.sourceWorkbookModified === false && capture.source.sourceWorkbookSaved === false
      && capture.source.sourceWorkbookVbaExecuted === false && capture.source.externalLinksUpdated === false
      && capture.source.automationSecurity === 3 && capture.forecast.reference === reference.forecast.reference
      && capture.runConfiguration.trials === 1000 && capture.runConfiguration.seed === 999
      && capture.runConfiguration.samplingMethod === 'monte-carlo' && capture.runConfiguration.useSameRandomNumbers
      && capture.runConfiguration.percentileDirection === 'below' && capture.runConfiguration.runUserMacros === false
      && capture.forecasts[reference.forecast.reference]?.trialValues.length === 1000
      && capture.graphicalAnalysis.status === 'completed' && capture.graphicalAnalysis.chartBins === 50
      && capture.graphicalAnalysis.fullRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.fullRangeExtraction.rowCount === 82 && capture.graphicalAnalysis.fullRangeExtraction.columnCount === 4
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.fullRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.displayedRangeExtraction.status === 'completed'
      && capture.graphicalAnalysis.displayedRangeExtraction.rowCount === 82 && capture.graphicalAnalysis.displayedRangeExtraction.columnCount === 4
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 994
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyWithinTrials === true
      && capture.graphicalAnalysis.displayedRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.sourceWorkbookSaved === false && capture.graphicalAnalysis.extractionWorkbookSaved === false
      && capture.cleanup.forcedTermination === false && capture.cleanup.processExited === true, 'Inventory Oracle 图形来源、运行、分箱或安全合同不完整。');
    requireCondition(capture.graphicalAnalysis.screenshots.length === expectedScreenshots.length
      && new Set(capture.graphicalAnalysis.screenshots.map(({ name }) => name)).size === expectedScreenshots.length
      && expectedScreenshots.every((name) => capture.graphicalAnalysis.screenshots.some((item) => item.name === name))
      && capture.graphicalAnalysis.screenshots.every((item) => existsSync(item.path)
        && item.sha256 === sha256(item.path) && item.captureMode === 'oracle-forecast-window-print-window'
        && item.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT' && item.pixelWidth === 654 && item.pixelHeight === 457
        && item.processId === capture.cleanup.isolatedExcelProcessId), 'Inventory Oracle 原生窗口快照谱系不完整。');
  }
  requireCondition(baseline.captureRole === 'baseline' && baseline.repeatOf === null
    && repeat.captureRole === 'repeat' && repeat.repeatOf === baseline.evidenceId
    && repeat.comparison?.status === 'matched' && repeat.comparison.sameSource && repeat.comparison.sameConfiguration
    && repeat.comparison.trialSequenceEqual && repeat.comparison.trialCount === 1000
    && repeat.comparison.maxTrialAbsoluteDifference === 0 && repeat.comparison.statisticsEqual
    && repeat.comparison.fullRangeExtractionEqual && repeat.comparison.displayedRangeExtractionEqual, 'Inventory Oracle A/B 图形重复采集不一致。');
  requireCondition(golden.status === 'completed' && golden.evidenceType === 'inventory-weeks-oracle-chart-content-golden'
    && golden.sourceRuns.baseline.evidenceId === baseline.evidenceId && golden.sourceRuns.repeat.evidenceId === repeat.evidenceId
    && golden.sourceRuns.repeat.repeatOf === baseline.evidenceId && golden.source.workbookSha256 === reference.source.workbookSha256
    && golden.source.forecastReference === reference.forecast.reference && golden.source.trials === 1000 && golden.source.seed === 999
    && golden.source.samplingMethod === 'monte-carlo' && golden.source.useSameRandomNumbers && golden.source.percentileDirection === 'below'
    && golden.window.captureMode === 'oracle-forecast-window-print-window' && golden.window.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
    && golden.window.measuredPixelWidth === 654 && golden.window.measuredPixelHeight === 457 && golden.window.wholeWindowEqual === false
    && golden.stableContentEqual && golden.semantics.productModelReplay === false && golden.semantics.productRunId === null && golden.semantics.noOracleParityClaim, 'Inventory 稳定内容裁剪黄金合同不完整。');
  requireCondition(expectedScreenshots.every((name) => {
    const view = golden.views[name];
    return view?.stableContentEqual === true && view.wholeWindowEqual === (name.endsWith('-table') ? true : false)
      && view.croppedSha256A === view.croppedSha256B && view.croppedByteLengthA === view.croppedByteLengthB
      && existsSync(view.goldenPath) && sha256(view.goldenPath) === view.croppedSha256A;
  }), 'Inventory 至少一个稳定裁剪视图的文件或哈希不一致。');
  requireCondition(conformance.status === 'renderer-bin-conformance-matched'
    && conformance.evidenceType === 'inventory-weeks-oracle-same-sequence-renderer-conformance'
    && conformance.sources.workbookSha256 === reference.source.workbookSha256 && conformance.sources.forecastReference === reference.forecast.reference
    && conformance.replayContract.productModelReplay === false && conformance.replayContract.productRunId === null
    && conformance.replayContract.sameOracleSequenceAAndB && conformance.replayContract.trials === 1000 && conformance.replayContract.seed === 999
    && conformance.replayContract.bins === 50 && conformance.replayContract.selectedAutomaticDisplay.standardDeviations === 2.8
    && conformance.strategyComparisons.length === 4
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.6 && item.status === 'different')
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.8 && item.includeMaximum && item.status === 'matched' && item.countsExact && item.boundariesWithinEightUlps)
    && conformance.oracleDisplayedRange.displayedCount === 994 && conformance.oracleDisplayedRange.belowRangeCount === 1
    && conformance.oracleDisplayedRange.aboveRangeCount === 5 && conformance.oracleDisplayedRange.totalCount === 1000
    && conformance.viewComparisons.length === 4 && conformance.viewComparisons.every((item) => item.status === 'matched')
    && conformance.acceptance.browserRgbaPixelParityProven === false && conformance.acceptance.autonomousRngParityProven === false, 'Inventory 同序列分箱/渲染证据合同不完整。');
  return {
    baseline: baselinePath, repeat: repeatPath, chartBins: 50,
    fullRangeFrequencyTotal: baseline.graphicalAnalysis.fullRangeExtraction.frequencyTotal,
    displayedRangeFrequencyTotal: baseline.graphicalAnalysis.displayedRangeExtraction.frequencyTotal,
    trialSequenceRepeatable: true, statisticsRepeatable: true, fullAndDisplayedBinsRepeatable: true,
    nativeWindowSnapshotsCaptured: true, stableContentPixelsRepeatable: true, stableContentGolden: goldenPath,
    sameSequenceRendererConformance: conformancePath, automaticDisplayStrategyCandidates: conformance.strategyComparisons,
    selectedAutomaticDisplay: conformance.replayContract.selectedAutomaticDisplay, upperBoundaryIdentified: false,
    productModelReplay: false, productRunId: null, browserRgbaPixelParityProven: false,
  };
}

function validateCriticalPathGraphicalReference(reference: Reference) {
  const baselinePath = 'artifacts/crystal-ball-critical-path-start-fs-graphical-reference-a.json';
  const repeatPath = 'artifacts/crystal-ball-critical-path-start-fs-graphical-reference-b.json';
  const goldenPath = 'artifacts/critical-path-start-fs-oracle-chart-golden.json';
  const conformancePath = 'artifacts/critical-path-start-fs-oracle-sequence-renderer-conformance.json';
  const baseline = readJson<GraphicalReference>(baselinePath);
  const repeat = readJson<GraphicalReference>(repeatPath);
  const golden = readJson<ChartContentGolden>(goldenPath);
  const conformance = readJson<InventoryRendererConformance>(conformancePath);
  const expectedScreenshots = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  for (const capture of [baseline, repeat]) {
    requireCondition(capture.status === 'completed'
      && capture.source.workbookPath.toLowerCase() === reference.source.workbookPath.toLowerCase()
      && capture.source.workbookSha256 === reference.source.workbookSha256
      && capture.source.workbookReadOnly === true && capture.source.workbookMacrosDisabled === true
      && capture.source.sourceWorkbookModified === false && capture.source.sourceWorkbookSaved === false
      && capture.source.sourceWorkbookVbaExecuted === false && capture.source.externalLinksUpdated === false
      && capture.source.automationSecurity === 3 && capture.forecast.reference === reference.forecast.reference
      && capture.runConfiguration.trials === reference.runConfiguration.trials && capture.runConfiguration.seed === reference.runConfiguration.seed
      && capture.runConfiguration.samplingMethod === reference.runConfiguration.samplingMethod && capture.runConfiguration.useSameRandomNumbers
      && capture.runConfiguration.percentileDirection === 'below' && capture.runConfiguration.runUserMacros === false
      && capture.forecasts[reference.forecast.reference]?.trialValues.length === reference.trialValues.length
      && capture.graphicalAnalysis.status === 'completed' && capture.graphicalAnalysis.chartBins === 50
      && capture.graphicalAnalysis.fullRangeExtraction.status === 'completed' && capture.graphicalAnalysis.fullRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.fullRangeExtraction.columnCount === 64 && capture.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000
      && capture.graphicalAnalysis.fullRangeExtraction.frequencyWithinTrials === true && capture.graphicalAnalysis.fullRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.displayedRangeExtraction.status === 'completed' && capture.graphicalAnalysis.displayedRangeExtraction.rowCount === 82
      && capture.graphicalAnalysis.displayedRangeExtraction.columnCount === 64 && capture.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 1000
      && capture.graphicalAnalysis.displayedRangeExtraction.frequencyWithinTrials === true && capture.graphicalAnalysis.displayedRangeExtraction.workbookSaved === false
      && capture.graphicalAnalysis.sourceWorkbookSaved === false && capture.graphicalAnalysis.extractionWorkbookSaved === false
      && capture.cleanup.forcedTermination === false && capture.cleanup.processExited === true, 'Critical Path Oracle 图形来源、运行、分箱或安全合同不完整。');
    requireCondition(capture.graphicalAnalysis.screenshots.length === expectedScreenshots.length
      && new Set(capture.graphicalAnalysis.screenshots.map(({ name }) => name)).size === expectedScreenshots.length
      && expectedScreenshots.every((name) => capture.graphicalAnalysis.screenshots.some((item) => item.name === name))
      && capture.graphicalAnalysis.screenshots.every((item) => existsSync(item.path) && item.sha256 === sha256(item.path)
        && item.captureMode === 'oracle-forecast-window-print-window' && item.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
        && item.pixelWidth === 708 && item.pixelHeight === 483 && item.processId === capture.cleanup.isolatedExcelProcessId), 'Critical Path Oracle 原生窗口快照谱系不完整。');
  }
  requireCondition(baseline.captureRole === 'baseline' && baseline.repeatOf === null && repeat.captureRole === 'repeat'
    && repeat.repeatOf === baseline.evidenceId && repeat.comparison?.status === 'matched' && repeat.comparison.sameSource
    && repeat.comparison.sameConfiguration && repeat.comparison.trialSequenceEqual && repeat.comparison.trialCount === 1000
    && repeat.comparison.maxTrialAbsoluteDifference === 0 && repeat.comparison.statisticsEqual
    && repeat.comparison.fullRangeExtractionEqual && repeat.comparison.displayedRangeExtractionEqual, 'Critical Path Oracle A/B 图形重复采集不一致。');
  requireCondition(golden.status === 'completed' && golden.evidenceType === 'critical-path-start-fs-oracle-chart-content-golden'
    && golden.sourceRuns.baseline.evidenceId === baseline.evidenceId && golden.sourceRuns.repeat.evidenceId === repeat.evidenceId
    && golden.sourceRuns.repeat.repeatOf === baseline.evidenceId && golden.source.workbookSha256 === reference.source.workbookSha256
    && golden.source.forecastReference === reference.forecast.reference && golden.source.trials === 1000 && golden.source.seed === 999
    && golden.window.captureMode === 'oracle-forecast-window-print-window' && golden.window.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
    && golden.window.measuredPixelWidth === 708 && golden.window.measuredPixelHeight === 483 && golden.window.wholeWindowEqual === true
    && golden.stableContentEqual && golden.semantics.productModelReplay === false && golden.semantics.productRunId === null && golden.semantics.noOracleParityClaim, 'Critical Path 稳定内容裁剪黄金合同不完整。');
  requireCondition(expectedScreenshots.every((name) => { const view = golden.views[name]; return view?.stableContentEqual === true && view.wholeWindowEqual === true
    && view.croppedSha256A === view.croppedSha256B && view.croppedByteLengthA === view.croppedByteLengthB && existsSync(view.goldenPath) && sha256(view.goldenPath) === view.croppedSha256A; }), 'Critical Path 至少一个稳定窗口黄金文件或哈希不一致。');
  requireCondition(conformance.status === 'renderer-bin-conformance-matched' && conformance.evidenceType === 'critical-path-start-fs-oracle-same-sequence-renderer-conformance'
    && conformance.sources.workbookSha256 === reference.source.workbookSha256 && conformance.sources.forecastReference === reference.forecast.reference
    && conformance.replayContract.productModelReplay === false && conformance.replayContract.productRunId === null
    && conformance.replayContract.sameOracleSequenceAAndB && conformance.replayContract.trials === 1000 && conformance.replayContract.seed === 999
    && conformance.replayContract.bins === 50 && conformance.replayContract.selectedAutomaticDisplay.standardDeviations === 2.8
    && conformance.replayContract.selectedAutomaticDisplay.includeMaximum === true && conformance.strategyComparisons.length === 4
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.6 && item.status === 'matched')
    && conformance.strategyComparisons.some((item) => item.standardDeviations === 2.8 && !item.includeMaximum && item.status === 'different')
    && conformance.oracleDisplayedRange.displayedCount === 1000 && conformance.oracleDisplayedRange.belowRangeCount === 0
    && conformance.oracleDisplayedRange.aboveRangeCount === 0 && conformance.oracleDisplayedRange.totalCount === 1000
    && conformance.viewComparisons.length === 4 && conformance.viewComparisons.every((item) => item.status === 'matched')
    && conformance.acceptance.browserRgbaPixelParityProven === false && conformance.acceptance.autonomousRngParityProven === false, 'Critical Path 同序列分箱/渲染证据合同不完整。');
  return { baseline: baselinePath, repeat: repeatPath, chartBins: 50, fullRangeFrequencyTotal: baseline.graphicalAnalysis.fullRangeExtraction.frequencyTotal,
    displayedRangeFrequencyTotal: baseline.graphicalAnalysis.displayedRangeExtraction.frequencyTotal, trialSequenceRepeatable: true, statisticsRepeatable: true,
    fullAndDisplayedBinsRepeatable: true, nativeWindowSnapshotsCaptured: true, stableContentPixelsRepeatable: true, stableContentGolden: goldenPath,
    sameSequenceRendererConformance: conformancePath, automaticDisplayStrategyCandidates: conformance.strategyComparisons,
    selectedAutomaticDisplay: conformance.replayContract.selectedAutomaticDisplay, upperBoundaryIdentified: true,
    productModelReplay: false, productRunId: null, browserRgbaPixelParityProven: false };
}

function main() {
  const records = referenceNames.map((name) => {
    const path = `artifacts/crystal-ball-reference-${name}.json`;
    const reference = readJson<Reference>(path);
    const cellPhoneGraphical = name === 'cell-phone' ? validateCellPhoneGraphicalReference(reference) : null;
    const salesProjectionGraphical = name === 'sales-projection' ? validateSalesProjectionGraphicalReference(reference) : null;
    const roiGraphical = name === 'roi-irr' ? validateRoiGraphicalReference(reference) : null;
    const inventoryGraphical = name === 'inventory-weeks' ? validateInventoryGraphicalReference(reference) : null;
    const criticalPathGraphical = name === 'critical-path-start-fs' ? validateCriticalPathGraphicalReference(reference) : null;
    const missing: string[] = [];
    const graphical = cellPhoneGraphical ?? salesProjectionGraphical ?? roiGraphical ?? inventoryGraphical ?? criticalPathGraphical;
    if (!reference.chart && !graphical) missing.push('Oracle Chart 配置或结构');
    if (!reference.bins && !graphical) missing.push('Oracle Chart Bins 逐箱数据');
    if (!reference.svg && !graphical) missing.push('Oracle 图形 SVG/快照');
    if (graphical && !graphical.stableContentPixelsRepeatable) missing.push('Oracle 图表画布稳定裁剪/逐像素黄金');
    return {
      referenceId: reference.evidenceId,
      source: reference.source,
      forecast: reference.forecast.reference,
      runConfiguration: reference.runConfiguration,
      trialValuesCount: reference.trialValues.length,
      productDerivedEvidenceAllowed: reference.trialValues.length > 0,
      oracleChartEvidence: {
        status: missing.length === 0 ? 'available' : 'blocked',
        missing,
        structuredReference: graphical,
        productDerivedBinsMustNotBeLabeledOracle: true,
        productSvgMustNotBeLabeledOracle: true,
      },
      nextVerification: graphical
        ? name === 'sales-projection'
          ? 'A/B 数值、统计、full/displayed 50 箱、2.6/2.8σ候选及稳定内容裁剪已逐值审计；产品模型/RNG 与浏览器 RGBA 逐像素仍保持独立阻塞。'
          : name === 'roi-irr'
            ? 'A/B 数值、统计、full/displayed 50 箱、2.6/2.8σ及右端点包含/排除候选已逐值审计；产品模型/RNG 与浏览器 RGBA 逐像素仍保持独立阻塞。'
          : name === 'inventory-weeks'
            ? 'A/B 数值、统计、full/displayed 50 箱及 2.6/2.8σ候选已逐值审计；本序列无法识别右端点策略，产品模型/RNG 与浏览器 RGBA 逐像素仍保持独立阻塞。'
            : name === 'critical-path-start-fs'
              ? 'A/B 数值、统计、full/displayed 50 箱、2.6/2.8σ候选及整窗稳定内容已逐值审计；产品模型/RNG 与浏览器 RGBA 逐像素仍保持独立阻塞。'
          : 'A/B 数值、统计、full/displayed 50 箱和稳定内容裁剪像素已逐值重复；下一步以同一试验序列生成产品等尺寸栅格，逐视图比较像素并保持产品/Oracle 谱系隔离。'
        : '在只读、禁宏、禁外链条件下取得官方 Chart Bins 与图形结构证据；若公开接口不支持，则登记外部阻塞，不得写回源工作簿。',
    };
  });
  const blocked = records.filter((record) => record.oracleChartEvidence.status === 'blocked').length;
  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'oracle-chart-trend-evidence-gate',
    generatedAt: new Date().toISOString(),
    status: blocked === 0 ? '待复验' : '阻塞',
    policy: {
      oracleChartEvidenceRequired: true,
      productDerivedBinsAreNotOracleGold: true,
      productSvgIsNotOracleGold: true,
      privateOraclePayloadRead: false,
      macrosExecuted: false,
      workbookWritten: false,
    },
    publicApiFinding: 'Cell Phone、Sales Projection、ROI、Inventory 与 Critical Path 已在隔离只读源会话中使用公开 ExtractDataND 创建并关闭未保存的派生工作簿，取得 full/displayed Chart Bins 与七类原生图形；任何导出都不得写回源工作簿。',
    recordCount: records.length,
    blockedCount: blocked,
    records,
  };
  writeFileSync('artifacts/oracle-chart-trend-evidence-gate.json', `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ output: 'artifacts/oracle-chart-trend-evidence-gate.json', status: output.status, blockedCount: output.blockedCount })}\n`);
}

main();
