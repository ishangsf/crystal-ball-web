import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Row = { rowOffset: number; values: number[]; formulas: string[] };
type Screenshot = { name: string; path: string; sha256: string; byteLength: number; captureMode: string; captureApi: string; windowTitle: string; bounds: { width: number; height: number }; dpi: number; pixelWidth: number; pixelHeight: number; processId: number };
type Evidence = {
  status: string; evidenceId: string; captureRole: string; repeatOf: string | null;
  source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; sourceWorkbookModified: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; externalLinksUpdated: boolean; privatePayloadPersisted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string; runUserMacros: boolean; precisionControl: boolean };
  forecasts: Record<string, { statistics: Record<string, unknown>; percentiles: unknown[]; trialValuesStatus: string; trialValues: number[] }>;
  graphicalAnalysis: { status: string; chartBins: number; entireChartRange: boolean; fullRangeExtraction: { rowCount: number; columnCount: number; rows: Row[]; frequencyTotal: number; workbookSaved: boolean }; displayedRangeExtraction: { rowCount: number; columnCount: number; rows: Row[]; frequencyTotal: number; workbookSaved: boolean }; screenshots: Screenshot[]; sourceWorkbookSaved: boolean; extractionWorkbookSaved: boolean };
  cleanup: { isolatedExcelProcessId: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
};
type Golden = {
  status: string;
  sourceRuns: { baseline: { evidenceId: string; workbookSha256: string }; repeat: { evidenceId: string; workbookSha256: string; repeatOf: string; comparisonStatus: string } };
  source: { workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  window: { captureMode: string; captureApi: string; width: number; height: number; wholeWindowEqual: boolean };
  cropRules: { chartViews: string[]; tableViews: string[]; chart: Crop; tables: Crop };
  views: Record<string, { sourceA: { sha256: string }; sourceB: { sha256: string }; crop: Crop; goldenPath: string; croppedSha256A: string; croppedSha256B: string; croppedByteLengthA: number; croppedByteLengthB: number; wholeWindowEqual: boolean; stableContentEqual: boolean }>;
  stableContentEqual: boolean;
  semantics: { excluded: string; preserved: string; noOracleParityClaim: boolean };
};
type Crop = { left: number; top: number; width: number; height: number };

const load = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Evidence;
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function audit(evidence: Evidence) {
  const forecast = evidence.forecasts['Model!D15'];
  const graphical = evidence.graphicalAnalysis;
  if (evidence.status !== 'completed' || evidence.source.workbookSha256 !== '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610'
    || evidence.source.workbookPath !== 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx'
    || !evidence.source.workbookReadOnly || !evidence.source.workbookMacrosDisabled || evidence.source.sourceWorkbookModified
    || evidence.source.sourceWorkbookSaved || evidence.source.sourceWorkbookVbaExecuted || evidence.source.externalLinksUpdated
    || evidence.source.privatePayloadPersisted || evidence.source.automationSecurity !== 3 || evidence.forecast.reference !== 'Model!D15'
    || JSON.stringify(evidence.runConfiguration) !== JSON.stringify({ trials: 1000, seed: 999, useSameRandomNumbers: true, samplingMethod: 'monte-carlo', percentileDirection: 'below', runUserMacros: false, precisionControl: false })
    || forecast?.trialValuesStatus !== 'completed' || forecast.trialValues.length !== 1000
    || graphical.status !== 'completed' || graphical.chartBins !== 50 || graphical.entireChartRange !== true
    || graphical.fullRangeExtraction.rowCount !== 82 || graphical.fullRangeExtraction.columnCount !== 4 || graphical.fullRangeExtraction.rows.length !== 82 || graphical.fullRangeExtraction.frequencyTotal !== 1000
    || graphical.displayedRangeExtraction.rowCount !== 82 || graphical.displayedRangeExtraction.columnCount !== 4 || graphical.displayedRangeExtraction.rows.length !== 82 || graphical.displayedRangeExtraction.frequencyTotal !== 980
    || graphical.fullRangeExtraction.workbookSaved || graphical.displayedRangeExtraction.workbookSaved || graphical.sourceWorkbookSaved || graphical.extractionWorkbookSaved
    || graphical.screenshots.length !== 7 || !evidence.cleanup.quitRequested || evidence.cleanup.forcedTermination || !evidence.cleanup.processExited
    || evidence.cleanup.isolatedExcelProcessId === 75128) {
    throw new Error('Cell Phone Oracle 原生图形证据的来源、运行、分箱、截图或进程安全合同不一致。');
  }
  for (const screenshot of graphical.screenshots) {
    if (screenshot.processId !== evidence.cleanup.isolatedExcelProcessId || screenshot.captureMode !== 'oracle-forecast-window-print-window'
      || screenshot.captureApi !== 'PrintWindow/PW_RENDERFULLCONTENT' || screenshot.windowTitle !== '预测: Cost Savings w/Cellular World'
      || screenshot.bounds.width !== 700 || screenshot.bounds.height !== 479 || screenshot.pixelWidth !== 700 || screenshot.pixelHeight !== 479 || screenshot.dpi !== 96
      || readFileSync(screenshot.path).byteLength !== screenshot.byteLength || digest(screenshot.path) !== screenshot.sha256) {
      throw new Error('Cell Phone Oracle 截图哈希、尺寸或隔离进程谱系不一致。');
    }
  }
  return evidence;
}

function auditGolden(golden: Golden, a: Evidence, b: Evidence) {
  const chartCrop = { left: 0, top: 94, width: 700, height: 385 };
  const tableCrop = { left: 0, top: 31, width: 700, height: 448 };
  if (golden.status !== 'completed' || golden.sourceRuns.baseline.evidenceId !== a.evidenceId
    || golden.sourceRuns.repeat.evidenceId !== b.evidenceId || golden.sourceRuns.repeat.repeatOf !== a.evidenceId
    || golden.sourceRuns.repeat.comparisonStatus !== 'matched' || golden.source.workbookSha256 !== a.source.workbookSha256
    || golden.sourceRuns.baseline.workbookSha256 !== a.source.workbookSha256 || golden.sourceRuns.repeat.workbookSha256 !== a.source.workbookSha256
    || JSON.stringify(golden.source) !== JSON.stringify({ workbookSha256: a.source.workbookSha256, forecastReference: 'Model!D15', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' })
    || golden.window.captureMode !== 'oracle-forecast-window-print-window' || golden.window.captureApi !== 'PrintWindow/PW_RENDERFULLCONTENT'
    || golden.window.width !== 700 || golden.window.height !== 479 || golden.window.wholeWindowEqual
    || JSON.stringify(golden.cropRules.chart) !== JSON.stringify(chartCrop) || JSON.stringify(golden.cropRules.tables) !== JSON.stringify(tableCrop)
    || !golden.stableContentEqual || !golden.semantics.noOracleParityClaim) {
    throw new Error('Cell Phone Oracle 稳定裁剪黄金的来源、配置、裁剪或语义合同不一致。');
  }
  const aShots = new Map(a.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
  const bShots = new Map(b.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
  const names = [...golden.cropRules.chartViews, ...golden.cropRules.tableViews];
  if (names.length !== 7 || Object.keys(golden.views).sort().join('|') !== [...names].sort().join('|')) throw new Error('Cell Phone Oracle 稳定裁剪视图集合不完整。');
  for (const name of names) {
    const view = golden.views[name]!;
    const expectedCrop = golden.cropRules.chartViews.includes(name) ? chartCrop : tableCrop;
    if (JSON.stringify(view.crop) !== JSON.stringify(expectedCrop) || view.sourceA.sha256 !== aShots.get(name)?.sha256
      || view.sourceB.sha256 !== bShots.get(name)?.sha256 || view.croppedSha256A !== view.croppedSha256B
      || view.croppedByteLengthA !== view.croppedByteLengthB || digest(view.goldenPath) !== view.croppedSha256A
      || readFileSync(view.goldenPath).byteLength !== view.croppedByteLengthA || !view.stableContentEqual || view.wholeWindowEqual) {
      throw new Error('Cell Phone Oracle 稳定裁剪文件、哈希或 A/B 一致性不成立。');
    }
  }
  return { stableContentPixelsRepeatable: true, strictProductParity: false } as const;
}

describe('Cell Phone Oracle 原生图形 A/B 公开证据', () => {
  it('A/B 绑定同一安全运行、1000试验与 full/displayed 50箱，截图保留独立进程谱系', () => {
    const a = audit(load('artifacts/crystal-ball-cell-phone-graphical-reference-a.json'));
    const b = audit(load('artifacts/crystal-ball-cell-phone-graphical-reference-b.json'));
    const canonical = JSON.parse(readFileSync('artifacts/crystal-ball-reference-cell-phone.json', 'utf8')) as { trialValues: number[] };
    expect(a.captureRole).toBe('baseline');
    expect(a.repeatOf).toBeNull();
    expect(b.captureRole).toBe('repeat');
    expect(b.repeatOf).toBe(a.evidenceId);
    expect(a.forecasts['Model!D15']!.trialValues).toEqual(canonical.trialValues);
    expect(b.forecasts['Model!D15']!.trialValues).toEqual(canonical.trialValues);
    expect(b.forecasts['Model!D15']!.statistics).toEqual(a.forecasts['Model!D15']!.statistics);
    expect(b.graphicalAnalysis.fullRangeExtraction.rows).toEqual(a.graphicalAnalysis.fullRangeExtraction.rows);
    expect(b.graphicalAnalysis.displayedRangeExtraction.rows).toEqual(a.graphicalAnalysis.displayedRangeExtraction.rows);
    expect(b.cleanup.isolatedExcelProcessId).not.toBe(a.cleanup.isolatedExcelProcessId);
    expect(a.graphicalAnalysis.screenshots.map(({ name }) => name).sort()).toEqual(b.graphicalAnalysis.screenshots.map(({ name }) => name).sort());
    const bByName = new Map(b.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
    expect(a.graphicalAnalysis.screenshots.every((shot) => bByName.get(shot.name)?.sha256 !== shot.sha256)).toBe(true);
  });

  it('任何来源、分箱、截图、进程、安全或错误状态升级篡改都失败闭合', () => {
    const original = load('artifacts/crystal-ball-cell-phone-graphical-reference-a.json');
    const mutations: Array<(value: Evidence) => void> = [
      (value) => { value.source.workbookSha256 = '0'.repeat(64); },
      (value) => { value.source.workbookReadOnly = false; },
      (value) => { value.forecast.reference = 'Model!D14'; },
      (value) => { value.graphicalAnalysis.chartBins = 49; },
      (value) => { value.graphicalAnalysis.fullRangeExtraction.frequencyTotal = 999; },
      (value) => { value.graphicalAnalysis.displayedRangeExtraction.rows.pop(); },
      (value) => { value.graphicalAnalysis.screenshots[0]!.sha256 = '0'.repeat(64); },
      (value) => { value.graphicalAnalysis.screenshots[0]!.processId = 75128; },
      (value) => { value.cleanup.processExited = false; },
      (value) => { value.status = 'strict-pixel-parity'; },
    ];
    for (const mutate of mutations) {
      const tampered = structuredClone(original);
      mutate(tampered);
      expect(() => audit(tampered)).toThrow(/来源、运行、分箱、截图或进程安全|截图哈希、尺寸或隔离进程谱系/);
    }
  });

  it('五图与两表按稳定区域裁剪后 A/B 逐像素一致，但不声明产品 Oracle parity', () => {
    const a = audit(load('artifacts/crystal-ball-cell-phone-graphical-reference-a.json'));
    const b = audit(load('artifacts/crystal-ball-cell-phone-graphical-reference-b.json'));
    const golden = JSON.parse(readFileSync('artifacts/cell-phone-oracle-chart-golden.json', 'utf8')) as Golden;
    expect(auditGolden(golden, a, b)).toEqual({ stableContentPixelsRepeatable: true, strictProductParity: false });
    expect(golden.semantics).toEqual({ excluded: '可变标题栏、窗口焦点和运行时窗口装饰', preserved: 'Forecast 图表、统计表和分位数表内容', noOracleParityClaim: true });

    const mutations: Array<(value: Golden) => void> = [
      (value) => { value.cropRules.chart.top = 93; },
      (value) => { value.views['frequency-column']!.croppedSha256B = '0'.repeat(64); },
      (value) => { value.views['statistics-table']!.goldenPath = value.views['frequency-column']!.goldenPath; },
      (value) => { value.views['percentiles-table']!.stableContentEqual = false; },
      (value) => { value.status = 'strict-product-parity'; },
      (value) => { value.semantics.noOracleParityClaim = false; },
    ];
    for (const mutate of mutations) {
      const tampered = structuredClone(golden);
      mutate(tampered);
      expect(() => auditGolden(tampered, a, b)).toThrow(/来源、配置、裁剪或语义|裁剪文件、哈希或 A\/B 一致性/);
    }
  });
});
