import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Screenshot = { name: string; path: string; sha256: string; byteLength: number; captureMode: string; captureApi: string; pixelWidth: number; pixelHeight: number; dpi: number; processId: number };
type Extraction = { rowCount: number; columnCount: number; rows: Array<{ rowOffset: number; values: Array<number | string | null> }>; frequencyColumn: number; frequencyTotal: number; workbookSaved: boolean };
type Evidence = {
  status: string; evidenceId: string; captureRole: string; repeatOf: string | null;
  source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; externalLinksUpdated: boolean; privatePayloadPersisted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: Record<string, unknown>;
  forecasts: Record<string, { trialValues: number[]; statistics: Record<string, unknown> }>;
  graphicalAnalysis: { fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Screenshot[]; sourceWorkbookSaved: boolean; extractionWorkbookSaved: boolean };
  cleanup: { isolatedExcelProcessId: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
};
type Golden = {
  status: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  window: { captureMode: string; captureApi: string; measuredPixelWidth: number; measuredPixelHeight: number; wholeWindowEqual: boolean };
  cropDerivation: { noFixedSalesCoordinatesAssumed: boolean; preservesMeasuredStableContent: boolean };
  views: Record<string, { sourceA: { sha256: string }; sourceB: { sha256: string }; crop: { left: number; top: number; width: number; height: number }; goldenPath: string; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; wholeWindowEqual: boolean; stableContentEqual: boolean }>;
  stableContentEqual: boolean;
  semantics: { productModelReplay: boolean; productRunId: string | null; noOracleParityClaim: boolean };
};
type RendererConformance = {
  status: string;
  sources: { baseline: { sha256: string; evidenceId: string }; repeat: { sha256: string; evidenceId: string; repeatOf: string }; stableOracleChartGolden: { sha256: string }; workbookSha256: string; forecastReference: string };
  replayContract: { executionMode: string; productModelReplay: boolean; productRunId: string | null; sameOracleSequenceAAndB: boolean; trials: number; seed: number; samplingMethod: string; percentileDirection: string; bins: number; selectedAutomaticDisplay: { standardDeviations: number; includeMaximum: boolean } };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; countsExact: boolean; boundariesWithinEightUlps: boolean; boundariesBinary64Exact: boolean; bins: Array<{ countExact: boolean; boundaryBinary64Exact: boolean; minimumDelta: number; maximumDelta: number }> }>;
  viewComparisons: Array<{ view: string; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; exact: boolean; bins: Array<{ countExact: boolean; probabilityExact: boolean; cumulativeExact: boolean; renderedValueExact: boolean; boundaryWithinEightUlps: boolean }>; firstDifference: unknown }>;
  fullRange: { binCount: number; frequencyTotal: number; certaintyBetweenObservedExtrema: number; closedBoundaryMatched: boolean };
  acceptance: { exactOracleSequenceBound: boolean; oracleABRepeatable: boolean; selectedSigmaCountsExact: boolean; selectedSigmaBoundariesWithinEightUlps: boolean; selectedSigmaBoundaryBinary64Exact: boolean; fiftyBinCountsExact: boolean; frequencyProbabilityCumulativeReverseValuesExact: boolean; fullRangeAndCertaintyClosedBoundaryPreserved: boolean; browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean };
  runtimeDependency: { oracleRequiredByProduction: boolean; oracleRequiredToReplayCommittedEvidence: boolean; oracleRequiredToRegenerateEvidence: boolean };
};

const load = (suffix: 'a' | 'b') => JSON.parse(readFileSync(`artifacts/crystal-ball-sales-projection-graphical-reference-${suffix}.json`, 'utf8')) as Evidence;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function audit(value: Evidence) {
  const forecast = value.forecasts['Model!F15'];
  const expectedConfig = { trials: 1000, seed: 999, useSameRandomNumbers: true, samplingMethod: 'monte-carlo', percentileDirection: 'below', runUserMacros: false, precisionControl: false };
  const targetHeader = value.graphicalAnalysis.fullRangeExtraction.rows.find(({ rowOffset }) => rowOffset === 29)?.values;
  if (value.status !== 'completed' || value.source.workbookPath !== 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Sales Projection.xlsx'
    || value.source.workbookSha256 !== 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E'
    || !value.source.workbookReadOnly || !value.source.workbookMacrosDisabled || value.source.sourceWorkbookModified || value.source.sourceWorkbookSaved
    || value.source.sourceWorkbookVbaExecuted || value.source.externalLinksUpdated || value.source.privatePayloadPersisted || value.source.automationSecurity !== 3
    || value.forecast.reference !== 'Model!F15' || JSON.stringify(value.runConfiguration) !== JSON.stringify(expectedConfig)
    || forecast?.trialValues.length !== 1000 || forecast.trialValues.some((item) => !Number.isFinite(item))
    || value.graphicalAnalysis.fullRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.fullRangeExtraction.columnCount !== 37
    || value.graphicalAnalysis.displayedRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.displayedRangeExtraction.columnCount !== 37
    || value.graphicalAnalysis.fullRangeExtraction.frequencyColumn !== 36 || value.graphicalAnalysis.displayedRangeExtraction.frequencyColumn !== 36
    || targetHeader?.filter((_, index) => index % 3 === 1).length !== 12 || targetHeader?.[34] !== 'Model!F15'
    || value.graphicalAnalysis.fullRangeExtraction.frequencyTotal !== 1000 || value.graphicalAnalysis.displayedRangeExtraction.frequencyTotal !== 996
    || value.graphicalAnalysis.fullRangeExtraction.workbookSaved || value.graphicalAnalysis.displayedRangeExtraction.workbookSaved
    || value.graphicalAnalysis.sourceWorkbookSaved || value.graphicalAnalysis.extractionWorkbookSaved
    || value.graphicalAnalysis.screenshots.length !== 7 || !value.cleanup.quitRequested || value.cleanup.forcedTermination || !value.cleanup.processExited) {
    throw new Error('Sales Projection Oracle A/B 图形证据的来源、配置、多预测表或安全谱系不一致。');
  }
  for (const screenshot of value.graphicalAnalysis.screenshots) {
    if (screenshot.processId !== value.cleanup.isolatedExcelProcessId || screenshot.captureMode !== 'oracle-forecast-window-print-window'
      || screenshot.captureApi !== 'PrintWindow/PW_RENDERFULLCONTENT' || screenshot.pixelWidth !== 708 || screenshot.pixelHeight !== 483 || screenshot.dpi !== 96
      || screenshot.byteLength !== readFileSync(screenshot.path).byteLength || screenshot.sha256 !== sha256(screenshot.path)) {
      throw new Error('Sales Projection Oracle 截图文件或隔离进程谱系不一致。');
    }
  }
  return value;
}

function auditGolden(golden: Golden, a: Evidence, b: Evidence) {
  const names = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  if (golden.status !== 'completed' || golden.sourceRuns.baseline.evidenceId !== a.evidenceId || golden.sourceRuns.repeat.evidenceId !== b.evidenceId
    || golden.sourceRuns.repeat.repeatOf !== a.evidenceId || golden.source.workbookSha256 !== a.source.workbookSha256
    || JSON.stringify(golden.source) !== JSON.stringify({ workbookSha256: a.source.workbookSha256, forecastReference: 'Model!F15', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' })
    || golden.window.captureMode !== 'oracle-forecast-window-print-window' || golden.window.captureApi !== 'PrintWindow/PW_RENDERFULLCONTENT'
    || golden.window.measuredPixelWidth !== 708 || golden.window.measuredPixelHeight !== 483 || !golden.cropDerivation.noFixedSalesCoordinatesAssumed
    || !golden.cropDerivation.preservesMeasuredStableContent || !golden.stableContentEqual || golden.semantics.productModelReplay
    || golden.semantics.productRunId !== null || !golden.semantics.noOracleParityClaim || Object.keys(golden.views).sort().join('|') !== [...names].sort().join('|')) {
    throw new Error('Sales Projection Oracle 稳定裁剪黄金的来源、测量裁剪或非产品语义不一致。');
  }
  const aShots = new Map(a.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
  const bShots = new Map(b.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
  for (const [index, name] of names.entries()) {
    const view = golden.views[name]!;
    const isChart = index < 5;
    const expectedCrop = isChart ? { left: 0, top: 98, width: 708, height: 385 } : { left: 0, top: 0, width: 708, height: 483 };
    if (JSON.stringify(view.crop) !== JSON.stringify(expectedCrop) || view.sourceA.sha256 !== aShots.get(name)?.sha256 || view.sourceB.sha256 !== bShots.get(name)?.sha256
      || view.croppedSha256A !== view.croppedSha256B || view.croppedByteLengthA !== view.croppedByteLengthB
      || sha256(view.goldenPath) !== view.croppedSha256A || readFileSync(view.goldenPath).byteLength !== view.croppedByteLengthA
      || !view.stableContentEqual || view.wholeWindowEqual !== !isChart) throw new Error('Sales Projection Oracle 稳定裁剪文件、哈希或 A/B 一致性不成立。');
  }
  return { stableOracleContent: true, productModelReplay: false, oracleParityClaim: false };
}

function auditRenderer(value: RendererConformance, a: Evidence, b: Evidence) {
  const goldenPath = 'artifacts/sales-projection-oracle-chart-golden.json';
  const selected = value.strategyComparisons.filter(({ status }) => status === 'matched');
  if (value.status !== 'renderer-bin-conformance-matched' || value.sources.baseline.evidenceId !== a.evidenceId
    || value.sources.repeat.evidenceId !== b.evidenceId || value.sources.repeat.repeatOf !== a.evidenceId
    || value.sources.baseline.sha256 !== sha256('artifacts/crystal-ball-sales-projection-graphical-reference-a.json')
    || value.sources.repeat.sha256 !== sha256('artifacts/crystal-ball-sales-projection-graphical-reference-b.json')
    || value.sources.stableOracleChartGolden.sha256 !== sha256(goldenPath) || value.sources.workbookSha256 !== a.source.workbookSha256
    || value.sources.forecastReference !== 'Model!F15' || value.replayContract.executionMode !== 'external-sequence-renderer-audit'
    || value.replayContract.productModelReplay || value.replayContract.productRunId !== null || !value.replayContract.sameOracleSequenceAAndB
    || JSON.stringify({ trials: value.replayContract.trials, seed: value.replayContract.seed, samplingMethod: value.replayContract.samplingMethod, percentileDirection: value.replayContract.percentileDirection, bins: value.replayContract.bins })
      !== JSON.stringify({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below', bins: 50 })
    || value.oracleDisplayedRange.displayedCount !== 996 || value.oracleDisplayedRange.belowRangeCount !== 0
    || value.oracleDisplayedRange.aboveRangeCount !== 4 || value.oracleDisplayedRange.totalCount !== 1000
    || selected.length !== 2 || selected.some((item) => item.standardDeviations !== 2.8 || item.displayedCount !== 996 || item.belowRangeCount !== 0
      || item.aboveRangeCount !== 4 || item.totalCount !== 1000 || !item.countsExact || !item.boundariesWithinEightUlps
      || item.boundariesBinary64Exact || item.bins.length !== 50 || item.bins.some((bin) => !bin.countExact || !Number.isFinite(bin.minimumDelta) || !Number.isFinite(bin.maximumDelta)))
    || value.viewComparisons.length !== 4 || value.viewComparisons.some((view) => view.status !== 'matched' || !view.exact
      || view.displayedCount !== 996 || view.belowRangeCount !== 0 || view.aboveRangeCount !== 4 || view.totalCount !== 1000
      || view.bins.length !== 50 || view.firstDifference !== null || view.bins.some((bin) => !bin.countExact || !bin.probabilityExact || !bin.cumulativeExact || !bin.renderedValueExact || !bin.boundaryWithinEightUlps))
    || JSON.stringify(value.fullRange) !== JSON.stringify({ minimum: 15203963.752433391, maximum: 25640238.02180256, binCount: 50, frequencyTotal: 1000, certaintyBetweenObservedExtrema: 1, closedBoundaryMatched: true })
    || !value.acceptance.exactOracleSequenceBound || !value.acceptance.oracleABRepeatable || !value.acceptance.selectedSigmaCountsExact
    || !value.acceptance.selectedSigmaBoundariesWithinEightUlps || value.acceptance.selectedSigmaBoundaryBinary64Exact
    || !value.acceptance.fiftyBinCountsExact || !value.acceptance.frequencyProbabilityCumulativeReverseValuesExact
    || !value.acceptance.fullRangeAndCertaintyClosedBoundaryPreserved || value.acceptance.browserRgbaPixelParityProven || value.acceptance.autonomousRngParityProven
    || value.runtimeDependency.oracleRequiredByProduction || value.runtimeDependency.oracleRequiredToReplayCommittedEvidence || !value.runtimeDependency.oracleRequiredToRegenerateEvidence) {
    throw new Error('Sales Projection 同序列 renderer 证据的来源、分箱精度或非产品语义不一致。');
  }
  return value;
}

describe('Sales Projection Oracle A/B 图形公开证据', () => {
  it('A/B 1000序列、统计和82x37 full/displayed提取逐字段重复', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    expect(a.captureRole).toBe('baseline');
    expect(a.repeatOf).toBeNull();
    expect(b.captureRole).toBe('repeat');
    expect(b.repeatOf).toBe(a.evidenceId);
    expect(b.cleanup.isolatedExcelProcessId).not.toBe(a.cleanup.isolatedExcelProcessId);
    expect(b.forecasts['Model!F15']).toEqual(a.forecasts['Model!F15']);
    expect(b.graphicalAnalysis.fullRangeExtraction.rows).toEqual(a.graphicalAnalysis.fullRangeExtraction.rows);
    expect(b.graphicalAnalysis.displayedRangeExtraction.rows).toEqual(a.graphicalAnalysis.displayedRangeExtraction.rows);
  });

  it('来源、目标列、维度、频数或安全状态篡改必须失败闭合', () => {
    const original = load('a');
    for (const mutate of [
      (copy: Evidence) => { copy.source.workbookSha256 = '0'.repeat(64); },
      (copy: Evidence) => { copy.source.workbookReadOnly = false; },
      (copy: Evidence) => { copy.graphicalAnalysis.fullRangeExtraction.columnCount = 4; },
      (copy: Evidence) => { copy.graphicalAnalysis.fullRangeExtraction.frequencyColumn = 3; },
      (copy: Evidence) => { copy.graphicalAnalysis.displayedRangeExtraction.frequencyTotal = 1000; },
      (copy: Evidence) => { copy.cleanup.processExited = false; },
    ]) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => audit(copy)).toThrow(/来源、配置、多预测表或安全谱系/);
    }
  });

  it('七视图测量裁剪 A/B 稳定黄金存在且不冒充产品模型重放', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    const golden = JSON.parse(readFileSync('artifacts/sales-projection-oracle-chart-golden.json', 'utf8')) as Golden;
    expect(auditGolden(golden, a, b)).toEqual({ stableOracleContent: true, productModelReplay: false, oracleParityClaim: false });
    for (const mutate of [
      (copy: Golden) => { copy.views['frequency-column']!.crop.top = 97; },
      (copy: Golden) => { copy.views['statistics-table']!.croppedSha256B = '0'.repeat(64); },
      (copy: Golden) => { copy.views['percentiles-table']!.goldenPath = copy.views['frequency-column']!.goldenPath; },
      (copy: Golden) => { copy.semantics.productModelReplay = true; },
      (copy: Golden) => { copy.semantics.noOracleParityClaim = false; },
    ]) {
      const copy = structuredClone(golden);
      mutate(copy);
      expect(() => auditGolden(copy, a, b)).toThrow(/来源、测量裁剪或非产品语义|裁剪文件、哈希或 A\/B 一致性/);
    }
  });

  it('同一 Oracle 序列的四视图精确复放，但边界仅为容差一致且不升级自主 RNG/RGBA parity', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    const conformance = JSON.parse(readFileSync('artifacts/sales-projection-oracle-sequence-renderer-conformance.json', 'utf8')) as RendererConformance;
    expect(auditRenderer(conformance, a, b).viewComparisons.map(({ view }) => view)).toEqual(['frequency', 'probability', 'cumulative', 'reverse-cumulative']);
    for (const mutate of [
      (copy: RendererConformance) => { copy.sources.workbookSha256 = '0'.repeat(64); },
      (copy: RendererConformance) => { copy.oracleDisplayedRange.displayedCount = 1000; },
      (copy: RendererConformance) => { copy.strategyComparisons.find(({ status }) => status === 'matched')!.bins[49]!.countExact = false; },
      (copy: RendererConformance) => { copy.acceptance.selectedSigmaBoundaryBinary64Exact = true; },
      (copy: RendererConformance) => { copy.acceptance.browserRgbaPixelParityProven = true; },
      (copy: RendererConformance) => { copy.replayContract.productModelReplay = true; },
    ]) {
      const copy = structuredClone(conformance);
      mutate(copy);
      expect(() => auditRenderer(copy, a, b)).toThrow(/来源、分箱精度或非产品语义/);
    }
  });
});
