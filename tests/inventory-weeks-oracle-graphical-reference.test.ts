import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Extraction = { rowCount: number; columnCount: number; frequencyColumn: number; frequencyTotal: number; workbookSaved: boolean; rows: Array<{ rowOffset: number; values: Array<number | string | null> }> };
type Evidence = { status: string; evidenceId: string; captureRole: string; repeatOf: string | null; source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; externalLinksUpdated: boolean; privatePayloadPersisted: boolean; automationSecurity: number }; forecast: { reference: string }; runConfiguration: Record<string, unknown>; forecasts: Record<string, { trialValues: number[]; statistics: Record<string, unknown> }>; graphicalAnalysis: { fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Array<{ name: string; path: string; sha256: string; byteLength: number; pixelWidth: number; pixelHeight: number; processId: number }>; sourceWorkbookSaved: boolean; extractionWorkbookSaved: boolean }; cleanup: { isolatedExcelProcessId: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean } };
type Golden = { status: string; sourceRuns: { baseline: { evidenceId: string }; repeat: { evidenceId: string; repeatOf: string } }; views: Record<string, { crop: Record<string, number>; goldenPath: string; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; wholeWindowEqual: boolean; stableContentEqual: boolean }>; stableContentEqual: boolean; semantics: { productModelReplay: boolean; productRunId: string | null; noOracleParityClaim: boolean } };
type Conformance = { status: string; sources: { baseline: { sha256: string; evidenceId: string }; repeat: { sha256: string; evidenceId: string; repeatOf: string }; stableOracleChartGolden: { sha256: string }; workbookSha256: string; forecastReference: string }; replayContract: { executionMode: string; productModelReplay: boolean; productRunId: string | null; trials: number; seed: number; bins: number }; oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number }; strategyComparisons: Array<{ standardDeviations: number; includeMaximum: boolean; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; countsExact: boolean; boundariesWithinEightUlps: boolean; boundariesBinary64Exact: boolean; bins: unknown[] }>; viewComparisons: Array<{ view: string; status: string; displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number; exact: boolean; bins: unknown[] }>; fullRange: { binCount: number; frequencyTotal: number; certaintyBetweenObservedExtrema: number; closedBoundaryMatched: boolean }; acceptance: { browserRgbaPixelParityProven: boolean; autonomousRngParityProven: boolean; fiftyBinCountsExact: boolean; frequencyProbabilityCumulativeReverseValuesExact: boolean }; runtimeDependency: { oracleRequiredByProduction: boolean; oracleRequiredToReplayCommittedEvidence: boolean; oracleRequiredToRegenerateEvidence: boolean } };

const load = (suffix: 'a' | 'b') => JSON.parse(readFileSync(`artifacts/crystal-ball-inventory-weeks-graphical-reference-${suffix}.json`, 'utf8')) as Evidence;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function audit(value: Evidence) {
  const forecast = value.forecasts['Model!P6'];
  const header = value.graphicalAnalysis.fullRangeExtraction.rows.find(({ rowOffset }) => rowOffset === 29)?.values;
  if (value.status !== 'completed' || value.source.workbookPath !== 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Inventory System.xlsx'
    || value.source.workbookSha256 !== '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83'
    || !value.source.workbookReadOnly || !value.source.workbookMacrosDisabled || value.source.sourceWorkbookModified || value.source.sourceWorkbookSaved
    || value.source.sourceWorkbookVbaExecuted || value.source.externalLinksUpdated || value.source.privatePayloadPersisted || value.source.automationSecurity !== 3
    || value.forecast.reference !== 'Model!P6' || JSON.stringify(value.runConfiguration) !== JSON.stringify({ trials: 1000, seed: 999, useSameRandomNumbers: true, samplingMethod: 'monte-carlo', percentileDirection: 'below', runUserMacros: false, precisionControl: false })
    || forecast?.trialValues.length !== 1000 || forecast.trialValues.some((item) => !Number.isFinite(item))
    || value.graphicalAnalysis.fullRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.fullRangeExtraction.columnCount !== 4
    || value.graphicalAnalysis.displayedRangeExtraction.rowCount !== 82 || value.graphicalAnalysis.displayedRangeExtraction.columnCount !== 4
    || value.graphicalAnalysis.fullRangeExtraction.frequencyColumn !== 3 || value.graphicalAnalysis.displayedRangeExtraction.frequencyColumn !== 3
    || header?.[1] !== 'Model!P6' || value.graphicalAnalysis.fullRangeExtraction.frequencyTotal !== 1000 || value.graphicalAnalysis.displayedRangeExtraction.frequencyTotal !== 994
    || value.graphicalAnalysis.fullRangeExtraction.workbookSaved || value.graphicalAnalysis.displayedRangeExtraction.workbookSaved
    || value.graphicalAnalysis.sourceWorkbookSaved || value.graphicalAnalysis.extractionWorkbookSaved || value.graphicalAnalysis.screenshots.length !== 7
    || !value.cleanup.quitRequested || value.cleanup.forcedTermination || !value.cleanup.processExited) throw new Error('Inventory Oracle 图形证据的来源、配置、目标列或安全谱系不一致。');
  for (const screenshot of value.graphicalAnalysis.screenshots) {
    if (screenshot.processId !== value.cleanup.isolatedExcelProcessId || screenshot.pixelWidth !== 654 || screenshot.pixelHeight !== 457
      || screenshot.sha256 !== sha256(screenshot.path) || screenshot.byteLength !== readFileSync(screenshot.path).byteLength) throw new Error('Inventory Oracle 截图文件或隔离进程谱系不一致。');
  }
  return value;
}

function auditGolden(value: Golden, a: Evidence, b: Evidence) {
  if (value.status !== 'completed' || value.sourceRuns.baseline.evidenceId !== a.evidenceId || value.sourceRuns.repeat.evidenceId !== b.evidenceId
    || value.sourceRuns.repeat.repeatOf !== a.evidenceId || !value.stableContentEqual || value.semantics.productModelReplay
    || value.semantics.productRunId !== null || !value.semantics.noOracleParityClaim || Object.keys(value.views).length !== 7) throw new Error('Inventory Oracle 稳定裁剪黄金谱系不一致。');
  for (const [name, view] of Object.entries(value.views)) {
    const table = name.endsWith('-table');
    const crop = table ? { left: 0, top: 0, width: 654, height: 457 } : { left: 0, top: 95, width: 654, height: 362 };
    if (JSON.stringify(view.crop) !== JSON.stringify(crop) || view.wholeWindowEqual !== table || !view.stableContentEqual
      || view.croppedSha256A !== view.croppedSha256B || view.croppedByteLengthA !== view.croppedByteLengthB
      || sha256(view.goldenPath) !== view.croppedSha256A || readFileSync(view.goldenPath).byteLength !== view.croppedByteLengthA) throw new Error('Inventory Oracle 稳定裁剪黄金文件不一致。');
  }
  return value;
}

function auditConformance(value: Conformance, a: Evidence, b: Evidence) {
  const matched = value.strategyComparisons.filter(({ status }) => status === 'matched');
  if (value.status !== 'renderer-bin-conformance-matched' || value.sources.baseline.evidenceId !== a.evidenceId || value.sources.repeat.evidenceId !== b.evidenceId
    || value.sources.repeat.repeatOf !== a.evidenceId || value.sources.baseline.sha256 !== sha256('artifacts/crystal-ball-inventory-weeks-graphical-reference-a.json')
    || value.sources.repeat.sha256 !== sha256('artifacts/crystal-ball-inventory-weeks-graphical-reference-b.json') || value.sources.stableOracleChartGolden.sha256 !== sha256('artifacts/inventory-weeks-oracle-chart-golden.json')
    || value.sources.workbookSha256 !== a.source.workbookSha256 || value.sources.forecastReference !== 'Model!P6' || value.replayContract.executionMode !== 'external-sequence-renderer-audit'
    || value.replayContract.productModelReplay || value.replayContract.productRunId !== null || value.replayContract.trials !== 1000 || value.replayContract.seed !== 999 || value.replayContract.bins !== 50
    || value.oracleDisplayedRange.displayedCount !== 994 || value.oracleDisplayedRange.belowRangeCount !== 1 || value.oracleDisplayedRange.aboveRangeCount !== 5 || value.oracleDisplayedRange.totalCount !== 1000
    || matched.length !== 2 || matched.some((item) => item.standardDeviations !== 2.8 || item.displayedCount !== 994 || item.belowRangeCount !== 1 || item.aboveRangeCount !== 5 || item.totalCount !== 1000 || !item.countsExact || !item.boundariesWithinEightUlps || item.boundariesBinary64Exact || item.bins.length !== 50)
    || value.strategyComparisons.filter(({ standardDeviations }) => standardDeviations === 2.6).some((item) => item.status !== 'different' || item.displayedCount !== 991 || item.belowRangeCount !== 2 || item.aboveRangeCount !== 7)
    || value.viewComparisons.length !== 4 || value.viewComparisons.some((view) => view.status !== 'matched' || !view.exact || view.bins.length !== 50 || view.displayedCount !== 994 || view.belowRangeCount !== 1 || view.aboveRangeCount !== 5 || view.totalCount !== 1000)
    || value.fullRange.binCount !== 50 || value.fullRange.frequencyTotal !== 1000 || value.fullRange.certaintyBetweenObservedExtrema !== 1 || !value.fullRange.closedBoundaryMatched
    || !value.acceptance.fiftyBinCountsExact || !value.acceptance.frequencyProbabilityCumulativeReverseValuesExact || value.acceptance.browserRgbaPixelParityProven || value.acceptance.autonomousRngParityProven
    || value.runtimeDependency.oracleRequiredByProduction || value.runtimeDependency.oracleRequiredToReplayCommittedEvidence || !value.runtimeDependency.oracleRequiredToRegenerateEvidence) throw new Error('Inventory 同序列 renderer 证据或非产品语义不一致。');
  return value;
}

describe('Inventory System Oracle A/B 图形公开证据', () => {
  it('A/B 的1000序列、统计、82x4提取与七张窗口证据完全重复', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    expect(a.captureRole).toBe('baseline');
    expect(b.captureRole).toBe('repeat');
    expect(b.repeatOf).toBe(a.evidenceId);
    expect(b.cleanup.isolatedExcelProcessId).not.toBe(a.cleanup.isolatedExcelProcessId);
    expect(b.forecasts['Model!P6']).toEqual(a.forecasts['Model!P6']);
    expect(b.graphicalAnalysis.fullRangeExtraction.rows).toEqual(a.graphicalAnalysis.fullRangeExtraction.rows);
    expect(b.graphicalAnalysis.displayedRangeExtraction.rows).toEqual(a.graphicalAnalysis.displayedRangeExtraction.rows);
  });

  it('来源、目标列、频数、截图或清理状态篡改必须失败闭合', () => {
    const original = load('a');
    for (const mutate of [
      (copy: Evidence) => { copy.source.workbookReadOnly = false; },
      (copy: Evidence) => { copy.graphicalAnalysis.fullRangeExtraction.columnCount = 19; },
      (copy: Evidence) => { copy.graphicalAnalysis.displayedRangeExtraction.frequencyTotal = 1000; },
      (copy: Evidence) => { copy.graphicalAnalysis.screenshots[0]!.pixelWidth = 708; },
      (copy: Evidence) => { copy.cleanup.processExited = false; },
    ]) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => audit(copy)).toThrow(/来源、配置、目标列或安全谱系|截图文件或隔离进程谱系/);
    }
  });

  it('五张图使用实测稳定裁剪、两张表保留完整窗口且不冒充产品重放', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    const golden = JSON.parse(readFileSync('artifacts/inventory-weeks-oracle-chart-golden.json', 'utf8')) as Golden;
    expect(auditGolden(golden, a, b).stableContentEqual).toBe(true);
    const tampered = structuredClone(golden);
    tampered.views['frequency-column']!.crop.top = 94;
    expect(() => auditGolden(tampered, a, b)).toThrow(/稳定裁剪黄金文件/);
  });

  it('2.8σ 两种端点策略均匹配994/1/5，四视图使用完整1000分母但不升级 RNG/RGBA parity', () => {
    const a = audit(load('a'));
    const b = audit(load('b'));
    const conformance = JSON.parse(readFileSync('artifacts/inventory-weeks-oracle-sequence-renderer-conformance.json', 'utf8')) as Conformance;
    expect(auditConformance(conformance, a, b).viewComparisons.map(({ view }) => view)).toEqual(['frequency', 'probability', 'cumulative', 'reverse-cumulative']);
    const tampered = structuredClone(conformance);
    tampered.acceptance.autonomousRngParityProven = true;
    expect(() => auditConformance(tampered, a, b)).toThrow(/renderer 证据或非产品语义/);
  });
});
