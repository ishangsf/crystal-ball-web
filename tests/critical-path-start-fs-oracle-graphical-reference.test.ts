import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Extraction = { rowCount: number; columnCount: number; frequencyColumn: number; frequencyTotal: number; workbookSaved: boolean; rows: Array<{ rowOffset: number; values: Array<number | string | null> }> };
type Evidence = { status: string; evidenceId: string; captureRole: string; repeatOf: string | null; source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; externalLinksUpdated: boolean; privatePayloadPersisted: boolean; automationSecurity: number }; forecast: { reference: string }; runConfiguration: Record<string, unknown>; forecasts: Record<string, { trialValues: number[]; statistics: Record<string, number> }>; graphicalAnalysis: { fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Array<{ name: string; path: string; sha256: string; byteLength: number; pixelWidth: number; pixelHeight: number; processId: number }>; sourceWorkbookSaved: boolean; extractionWorkbookSaved: boolean }; execution: { dialogAcknowledgements: unknown[]; runWatchdog: { enabled: boolean; stage: string; status: string; completedTrials: number; lastObservedTrials: number; dialogGuardStatus: string; dialogAcknowledgementCount: number } }; cleanup: { isolatedExcelProcessId: number; isolatedExcelProcessStartTimeTicks: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean } };
type Golden = { status: string; sourceRuns: { baseline: { evidenceId: string }; repeat: { evidenceId: string; repeatOf: string } }; views: Record<string, { crop: Record<string, number>; goldenPath: string; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; wholeWindowEqual: boolean; stableContentEqual: boolean }>; stableContentEqual: boolean; semantics: { productModelReplay: boolean; productRunId: string | null; noOracleParityClaim: boolean } };
type Conformance = { status: string; sources: { baseline: { sha256: string; evidenceId: string }; repeat: { sha256: string; evidenceId: string; repeatOf: string }; stableOracleChartGolden: { sha256: string } }; replayContract: { productModelReplay: boolean; productRunId: string | null }; oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number }; strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; bins: unknown[] }>; viewComparisons: Array<{ view: string; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; exact: boolean }>; fullRange: { binCount: number; frequencyTotal: number; certaintyBetweenObservedExtrema: number; closedBoundaryMatched: boolean }; acceptance: { browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean }; runtimeDependency: { oracleRequiredByProduction: boolean; oracleRequiredToReplayCommittedEvidence: boolean; oracleRequiredToRegenerateEvidence: boolean } };

const load = (suffix: 'a' | 'b') => JSON.parse(readFileSync(`artifacts/crystal-ball-critical-path-start-fs-graphical-reference-${suffix}.json`, 'utf8')) as Evidence;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function audit(value: Evidence) {
  const forecast = value.forecasts['Model!U4'];
  const header = value.graphicalAnalysis.fullRangeExtraction.rows.find(({ rowOffset }) => rowOffset === 29)?.values;
  if (value.status !== 'completed' || value.source.workbookPath !== 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Critical Path.xlsx'
    || value.source.workbookSha256 !== 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04'
    || !value.source.workbookReadOnly || !value.source.workbookMacrosDisabled || value.source.sourceWorkbookModified || value.source.sourceWorkbookSaved
    || value.source.sourceWorkbookVbaExecuted || value.source.externalLinksUpdated || value.source.privatePayloadPersisted || value.source.automationSecurity !== 3
    || value.forecast.reference !== 'Model!U4' || JSON.stringify(value.runConfiguration) !== JSON.stringify({ trials: 1000, seed: 999, useSameRandomNumbers: true, samplingMethod: 'monte-carlo', percentileDirection: 'below', runUserMacros: false, precisionControl: false })
    || forecast?.trialValues.length !== 1000 || forecast.trialValues.some((item) => item !== 0 && item !== 1)
    || forecast.statistics.mean !== 0.379 || forecast.statistics.standardDeviation !== 0.48538087580228584
    || value.graphicalAnalysis.fullRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.fullRangeExtraction.columnCount !== 64
    || value.graphicalAnalysis.displayedRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.displayedRangeExtraction.columnCount !== 64
    || value.graphicalAnalysis.fullRangeExtraction.frequencyColumn !== 6 || value.graphicalAnalysis.displayedRangeExtraction.frequencyColumn !== 6
    || header?.[4] !== 'Model!U4' || value.graphicalAnalysis.fullRangeExtraction.frequencyTotal !== 1000 || value.graphicalAnalysis.displayedRangeExtraction.frequencyTotal !== 1000
    || value.graphicalAnalysis.fullRangeExtraction.workbookSaved || value.graphicalAnalysis.displayedRangeExtraction.workbookSaved
    || value.graphicalAnalysis.sourceWorkbookSaved || value.graphicalAnalysis.extractionWorkbookSaved || value.graphicalAnalysis.screenshots.length !== 7
    || !value.execution.runWatchdog.enabled || value.execution.runWatchdog.stage !== 'completed' || value.execution.runWatchdog.status !== 'completed'
    || value.execution.runWatchdog.completedTrials !== 1000 || value.execution.runWatchdog.lastObservedTrials !== 1000 || value.execution.runWatchdog.dialogGuardStatus !== 'stopped'
    || value.execution.runWatchdog.dialogAcknowledgementCount !== value.execution.dialogAcknowledgements.length
    || value.cleanup.isolatedExcelProcessStartTimeTicks <= 0 || !value.cleanup.quitRequested || value.cleanup.forcedTermination || !value.cleanup.processExited) throw new Error('Critical Path Oracle 图形证据的来源、结果、watchdog 或安全谱系不一致。');
  for (const screenshot of value.graphicalAnalysis.screenshots) {
    if (screenshot.processId !== value.cleanup.isolatedExcelProcessId || screenshot.pixelWidth !== 708 || screenshot.pixelHeight !== 483
      || screenshot.sha256 !== sha256(screenshot.path) || screenshot.byteLength !== readFileSync(screenshot.path).byteLength) throw new Error('Critical Path Oracle 截图文件或隔离进程谱系不一致。');
  }
  return value;
}

function auditPublishedEvidence(golden: Golden, conformance: Conformance, a: Evidence, b: Evidence) {
  if (golden.status !== 'completed' || golden.sourceRuns.baseline.evidenceId !== a.evidenceId || golden.sourceRuns.repeat.evidenceId !== b.evidenceId
    || golden.sourceRuns.repeat.repeatOf !== a.evidenceId || !golden.stableContentEqual || golden.semantics.productModelReplay || golden.semantics.productRunId !== null
    || !golden.semantics.noOracleParityClaim || Object.values(golden.views).some((view) => JSON.stringify(view.crop) !== JSON.stringify({ left: 0, top: 0, width: 708, height: 483 })
      || !view.wholeWindowEqual || !view.stableContentEqual || view.croppedSha256A !== view.croppedSha256B || view.croppedByteLengthA !== view.croppedByteLengthB
      || sha256(view.goldenPath) !== view.croppedSha256A || readFileSync(view.goldenPath).byteLength !== view.croppedByteLengthA)) throw new Error('Critical Path Oracle 完整窗口黄金不一致。');
  const matched = conformance.strategyComparisons.filter(({ status }) => status === 'matched');
  if (conformance.status !== 'renderer-bin-conformance-matched' || conformance.sources.baseline.evidenceId !== a.evidenceId || conformance.sources.repeat.evidenceId !== b.evidenceId
    || conformance.sources.repeat.repeatOf !== a.evidenceId || conformance.sources.baseline.sha256 !== sha256('artifacts/crystal-ball-critical-path-start-fs-graphical-reference-a.json')
    || conformance.sources.repeat.sha256 !== sha256('artifacts/crystal-ball-critical-path-start-fs-graphical-reference-b.json') || conformance.sources.stableOracleChartGolden.sha256 !== sha256('artifacts/critical-path-start-fs-oracle-chart-golden.json')
    || conformance.replayContract.productModelReplay || conformance.replayContract.productRunId !== null
    || JSON.stringify(conformance.oracleDisplayedRange) !== JSON.stringify({ displayedCount: 1000, belowRangeCount: 0, aboveRangeCount: 0, totalCount: 1000, frequencySource: 'public ExtractDataND displayed-range target Forecast column' })
    || matched.length !== 2 || matched.some((item) => !item.includeMaximum || ![2.6, 2.8].includes(item.standardDeviations) || item.displayedCount !== 1000 || item.belowRangeCount !== 0 || item.aboveRangeCount !== 0 || item.bins.length !== 50)
    || conformance.viewComparisons.length !== 4 || conformance.viewComparisons.some((view) => view.status !== 'matched' || !view.exact || view.displayedCount !== 1000 || view.belowRangeCount !== 0 || view.aboveRangeCount !== 0 || view.totalCount !== 1000)
    || conformance.fullRange.binCount !== 50 || conformance.fullRange.frequencyTotal !== 1000 || conformance.fullRange.certaintyBetweenObservedExtrema !== 1 || !conformance.fullRange.closedBoundaryMatched
    || conformance.acceptance.browserRgbaPixelParityProven || conformance.acceptance.autonomousRngParityProven || conformance.runtimeDependency.oracleRequiredByProduction
    || conformance.runtimeDependency.oracleRequiredToReplayCommittedEvidence || !conformance.runtimeDependency.oracleRequiredToRegenerateEvidence) throw new Error('Critical Path 同序列 renderer 或非产品语义不一致。');
}

describe('Critical Path Oracle A/B 图形公开证据', () => {
  it('A/B 的二元1000序列、统计、full/displayed与七张窗口证据完全重复', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    expect(a.captureRole).toBe('baseline');
    expect(b.captureRole).toBe('repeat');
    expect(b.repeatOf).toBe(a.evidenceId);
    expect(b.cleanup.isolatedExcelProcessId).not.toBe(a.cleanup.isolatedExcelProcessId);
    expect(b.forecasts['Model!U4']).toEqual(a.forecasts['Model!U4']);
    expect(b.graphicalAnalysis.fullRangeExtraction.rows).toEqual(a.graphicalAnalysis.fullRangeExtraction.rows);
    expect(b.graphicalAnalysis.displayedRangeExtraction.rows).toEqual(a.graphicalAnalysis.displayedRangeExtraction.rows);
    expect(b.graphicalAnalysis.screenshots.map(({ name, sha256: hash, byteLength }) => ({ name, hash, byteLength })))
      .toEqual(a.graphicalAnalysis.screenshots.map(({ name, sha256: hash, byteLength }) => ({ name, hash, byteLength })));
  });

  it('来源、二元统计、watchdog、截图或清理状态篡改必须失败闭合', () => {
    const original = load('a');
    for (const mutate of [
      (copy: Evidence) => { copy.source.workbookReadOnly = false; },
      (copy: Evidence) => { copy.forecasts['Model!U4']!.statistics.mean = 0.38; },
      (copy: Evidence) => { copy.execution.runWatchdog.dialogGuardStatus = 'timeout'; },
      (copy: Evidence) => { copy.graphicalAnalysis.screenshots[0]!.processId += 1; },
      (copy: Evidence) => { copy.cleanup.processExited = false; },
    ]) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => audit(copy)).toThrow(/来源、结果、watchdog 或安全谱系|截图文件或隔离进程谱系/);
    }
  });

  it('七张完整窗口黄金与四视图同序列分箱闭合，但产品重放、RNG和browser RGBA仍未证明', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    const golden = JSON.parse(readFileSync('artifacts/critical-path-start-fs-oracle-chart-golden.json', 'utf8')) as Golden;
    const conformance = JSON.parse(readFileSync('artifacts/critical-path-start-fs-oracle-sequence-renderer-conformance.json', 'utf8')) as Conformance;
    expect(() => auditPublishedEvidence(golden, conformance, a, b)).not.toThrow();
    const tampered = structuredClone(conformance);
    tampered.acceptance.browserRgbaPixelParityProven = true;
    expect(() => auditPublishedEvidence(golden, tampered, a, b)).toThrow(/renderer 或非产品语义/);
  });
});
