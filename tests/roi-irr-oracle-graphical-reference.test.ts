import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Extraction = { rowCount: number; columnCount: number; frequencyColumn: number; frequencyTotal: number; workbookSaved: boolean; rows: Array<{ rowOffset: number; values: Array<number | string | null> }> };
type Evidence = {
  status: string; evidenceId: string; captureRole: string; repeatOf: string | null;
  source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; externalLinksUpdated: boolean; privatePayloadPersisted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: Record<string, unknown>;
  forecasts: Record<string, { trialValues: number[]; statistics: Record<string, unknown> }>;
  graphicalAnalysis: { fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Array<{ name: string; path: string; sha256: string; byteLength: number; pixelWidth: number; pixelHeight: number; processId: number }>; sourceWorkbookSaved: boolean; extractionWorkbookSaved: boolean };
  cleanup: { isolatedExcelProcessId: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
};
type Golden = { status: string; sourceRuns: { baseline: { evidenceId: string }; repeat: { evidenceId: string; repeatOf: string } }; source: Record<string, unknown>; window: Record<string, unknown>; views: Record<string, { crop: Record<string, number>; goldenPath: string; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; wholeWindowEqual: boolean; stableContentEqual: boolean }>; stableContentEqual: boolean; semantics: { productModelReplay: boolean; productRunId: string | null; noOracleParityClaim: boolean } };
type Conformance = { status: string; sources: { baseline: { sha256: string; evidenceId: string }; repeat: { sha256: string; evidenceId: string; repeatOf: string }; stableOracleChartGolden: { sha256: string }; workbookSha256: string; forecastReference: string }; replayContract: { executionMode: string; productModelReplay: boolean; productRunId: string | null; trials: number; seed: number; bins: number }; oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number }; strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; countsExact: boolean; boundariesWithinEightUlps: boolean; boundariesBinary64Exact: boolean; bins: unknown[] }>; viewComparisons: Array<{ view: string; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; exact: boolean; bins: unknown[] }>; fullRange: { binCount: number; frequencyTotal: number; certaintyBetweenObservedExtrema: number; closedBoundaryMatched: boolean }; acceptance: { browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean; fiftyBinCountsExact: boolean; frequencyProbabilityCumulativeReverseValuesExact: boolean }; runtimeDependency: { oracleRequiredByProduction: boolean; oracleRequiredToReplayCommittedEvidence: boolean; oracleRequiredToRegenerateEvidence: boolean } };

const load = (suffix: 'a' | 'b') => JSON.parse(readFileSync(`artifacts/crystal-ball-roi-irr-graphical-reference-${suffix}.json`, 'utf8')) as Evidence;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function audit(value: Evidence) {
  const forecast = value.forecasts['ROI Model!D15'];
  const header = value.graphicalAnalysis.fullRangeExtraction.rows.find(({ rowOffset }) => rowOffset === 29)?.values;
  if (value.status !== 'completed' || value.source.workbookPath !== 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Return on Investment.xlsx'
    || value.source.workbookSha256 !== 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398'
    || !value.source.workbookReadOnly || !value.source.workbookMacrosDisabled || value.source.sourceWorkbookModified || value.source.sourceWorkbookSaved
    || value.source.sourceWorkbookVbaExecuted || value.source.externalLinksUpdated || value.source.privatePayloadPersisted || value.source.automationSecurity !== 3
    || value.forecast.reference !== 'ROI Model!D15' || JSON.stringify(value.runConfiguration) !== JSON.stringify({ trials: 1000, seed: 999, useSameRandomNumbers: true, samplingMethod: 'monte-carlo', percentileDirection: 'below', runUserMacros: false, precisionControl: false })
    || forecast?.trialValues.length !== 1000 || forecast.trialValues.some((item) => !Number.isFinite(item))
    || value.graphicalAnalysis.fullRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.fullRangeExtraction.columnCount !== 19
    || value.graphicalAnalysis.displayedRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.displayedRangeExtraction.columnCount !== 19
    || value.graphicalAnalysis.fullRangeExtraction.frequencyColumn !== 6 || value.graphicalAnalysis.displayedRangeExtraction.frequencyColumn !== 6
    || header?.filter((_, index) => index % 3 === 1).length !== 6 || header?.[4] !== 'ROI Model!D15'
    || value.graphicalAnalysis.fullRangeExtraction.frequencyTotal !== 1000 || value.graphicalAnalysis.displayedRangeExtraction.frequencyTotal !== 996
    || value.graphicalAnalysis.fullRangeExtraction.workbookSaved || value.graphicalAnalysis.displayedRangeExtraction.workbookSaved
    || value.graphicalAnalysis.sourceWorkbookSaved || value.graphicalAnalysis.extractionWorkbookSaved
    || value.graphicalAnalysis.screenshots.length !== 7 || !value.cleanup.quitRequested || value.cleanup.forcedTermination || !value.cleanup.processExited) {
    throw new Error('ROI IRR Oracle 图形证据的来源、配置、目标列或安全谱系不一致。');
  }
  for (const screenshot of value.graphicalAnalysis.screenshots) {
    if (screenshot.processId !== value.cleanup.isolatedExcelProcessId || screenshot.pixelWidth !== 708 || screenshot.pixelHeight !== 483
      || screenshot.sha256 !== sha256(screenshot.path) || screenshot.byteLength !== readFileSync(screenshot.path).byteLength) {
      throw new Error('ROI IRR Oracle 截图文件或隔离进程谱系不一致。');
    }
  }
  return value;
}

function auditGolden(value: Golden, a: Evidence, b: Evidence) {
  if (value.status !== 'completed' || value.sourceRuns.baseline.evidenceId !== a.evidenceId || value.sourceRuns.repeat.evidenceId !== b.evidenceId
    || value.sourceRuns.repeat.repeatOf !== a.evidenceId || !value.stableContentEqual || value.semantics.productModelReplay
    || value.semantics.productRunId !== null || !value.semantics.noOracleParityClaim || Object.keys(value.views).length !== 7) throw new Error('ROI Oracle 稳定窗口黄金谱系不一致。');
  for (const view of Object.values(value.views)) {
    if (JSON.stringify(view.crop) !== JSON.stringify({ left: 0, top: 0, width: 708, height: 483 }) || !view.wholeWindowEqual || !view.stableContentEqual
      || view.croppedSha256A !== view.croppedSha256B || view.croppedByteLengthA !== view.croppedByteLengthB
      || sha256(view.goldenPath) !== view.croppedSha256A || readFileSync(view.goldenPath).byteLength !== view.croppedByteLengthA) throw new Error('ROI Oracle 稳定窗口黄金文件不一致。');
  }
  return value;
}

function auditConformance(value: Conformance, a: Evidence, b: Evidence) {
  const matched = value.strategyComparisons.filter(({ status }) => status === 'matched');
  const exclusive = value.strategyComparisons.find(({ standardDeviations, includeMaximum }) => standardDeviations === 2.8 && !includeMaximum);
  if (value.status !== 'renderer-bin-conformance-matched' || value.sources.baseline.evidenceId !== a.evidenceId || value.sources.repeat.evidenceId !== b.evidenceId
    || value.sources.repeat.repeatOf !== a.evidenceId || value.sources.baseline.sha256 !== sha256('artifacts/crystal-ball-roi-irr-graphical-reference-a.json')
    || value.sources.repeat.sha256 !== sha256('artifacts/crystal-ball-roi-irr-graphical-reference-b.json') || value.sources.stableOracleChartGolden.sha256 !== sha256('artifacts/roi-irr-oracle-chart-golden.json')
    || value.sources.workbookSha256 !== a.source.workbookSha256 || value.sources.forecastReference !== 'ROI Model!D15' || value.replayContract.executionMode !== 'external-sequence-renderer-audit'
    || value.replayContract.productModelReplay || value.replayContract.productRunId !== null || value.replayContract.trials !== 1000 || value.replayContract.seed !== 999 || value.replayContract.bins !== 50
    || value.oracleDisplayedRange.displayedCount !== 996 || value.oracleDisplayedRange.belowRangeCount !== 4
    || value.oracleDisplayedRange.aboveRangeCount !== 0 || value.oracleDisplayedRange.totalCount !== 1000
    || matched.length !== 1 || matched[0]?.standardDeviations !== 2.8 || !matched[0].includeMaximum || matched[0].bins.length !== 50 || !matched[0].countsExact || !matched[0].boundariesWithinEightUlps || matched[0].boundariesBinary64Exact
    || exclusive?.status !== 'different' || exclusive.displayedCount !== 995 || exclusive.belowRangeCount !== 4 || exclusive.aboveRangeCount !== 1
    || value.strategyComparisons.filter(({ standardDeviations }) => standardDeviations === 2.6).some(({ status }) => status !== 'different')
    || value.viewComparisons.length !== 4 || value.viewComparisons.some((view) => view.status !== 'matched' || !view.exact || view.bins.length !== 50 || view.displayedCount !== 996 || view.belowRangeCount !== 4 || view.aboveRangeCount !== 0 || view.totalCount !== 1000)
    || value.fullRange.binCount !== 50 || value.fullRange.frequencyTotal !== 1000 || value.fullRange.certaintyBetweenObservedExtrema !== 1 || !value.fullRange.closedBoundaryMatched
    || !value.acceptance.fiftyBinCountsExact || !value.acceptance.frequencyProbabilityCumulativeReverseValuesExact || value.acceptance.browserRgbaPixelParityProven || value.acceptance.autonomousRngParityProven
    || value.runtimeDependency.oracleRequiredByProduction || value.runtimeDependency.oracleRequiredToReplayCommittedEvidence || !value.runtimeDependency.oracleRequiredToRegenerateEvidence) throw new Error('ROI 同序列 renderer 证据或非产品语义不一致。');
  return value;
}

describe('ROI IRR Oracle A/B 图形公开证据', () => {
  it('A/B 的 1000 序列、统计、82x19 提取与七张完整窗口逐字节一致', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    expect(a.captureRole).toBe('baseline');
    expect(a.repeatOf).toBeNull();
    expect(b.captureRole).toBe('repeat');
    expect(b.repeatOf).toBe(a.evidenceId);
    expect(b.cleanup.isolatedExcelProcessId).not.toBe(a.cleanup.isolatedExcelProcessId);
    expect(b.forecasts['ROI Model!D15']).toEqual(a.forecasts['ROI Model!D15']);
    expect(b.graphicalAnalysis.fullRangeExtraction.rows).toEqual(a.graphicalAnalysis.fullRangeExtraction.rows);
    expect(b.graphicalAnalysis.displayedRangeExtraction.rows).toEqual(a.graphicalAnalysis.displayedRangeExtraction.rows);
    expect(b.graphicalAnalysis.screenshots.map(({ name, sha256: hash, byteLength }) => ({ name, hash, byteLength })))
      .toEqual(a.graphicalAnalysis.screenshots.map(({ name, sha256: hash, byteLength }) => ({ name, hash, byteLength })));
  });

  it('来源、目标列、频数、截图或清理状态篡改必须失败闭合', () => {
    const original = load('a');
    for (const mutate of [
      (copy: Evidence) => { copy.source.workbookReadOnly = false; },
      (copy: Evidence) => { copy.source.workbookSha256 = '0'.repeat(64); },
      (copy: Evidence) => { copy.graphicalAnalysis.fullRangeExtraction.columnCount = 4; },
      (copy: Evidence) => { copy.graphicalAnalysis.displayedRangeExtraction.frequencyTotal = 995; },
      (copy: Evidence) => { copy.graphicalAnalysis.screenshots[0]!.processId += 1; },
      (copy: Evidence) => { copy.cleanup.processExited = false; },
    ]) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => audit(copy)).toThrow(/来源、配置、目标列或安全谱系|截图文件或隔离进程谱系/);
    }
  });

  it('七视图完整窗口黄金与同序列 renderer 分箱闭合，但不升级产品 RNG/RGBA parity', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    const golden = JSON.parse(readFileSync('artifacts/roi-irr-oracle-chart-golden.json', 'utf8')) as Golden;
    const conformance = JSON.parse(readFileSync('artifacts/roi-irr-oracle-sequence-renderer-conformance.json', 'utf8')) as Conformance;
    expect(auditGolden(golden, a, b).stableContentEqual).toBe(true);
    expect(auditConformance(conformance, a, b).viewComparisons.map(({ view }) => view)).toEqual(['frequency', 'probability', 'cumulative', 'reverse-cumulative']);
    const tampered = structuredClone(conformance);
    tampered.acceptance.browserRgbaPixelParityProven = true;
    expect(() => auditConformance(tampered, a, b)).toThrow(/renderer 证据或非产品语义/);
  });
});
