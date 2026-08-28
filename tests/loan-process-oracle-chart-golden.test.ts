import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareRgbaPixels, cropRgbaImage, decodePngRgba } from '../scripts/lib/pngPixelComparison';

const SOURCE_SHA = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const CHART_VIEWS = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
] as const;
const TABLE_VIEWS = ['statistics-table', 'percentiles-table'] as const;
const CHART_CROP = { left: 0, top: 47, width: 841, height: 406 } as const;
const BUILDER_PATH = 'scripts/build-loan-process-oracle-chart-golden.ts';
const GOLDEN_ARTIFACT_PATH = 'artifacts/loan-process-oracle-chart-golden.json';
type Crop = { left: number; top: number; width: number; height: number };

type Screenshot = {
  name: string;
  path: string;
  sha256: string;
  byteLength: number;
  pixelWidth: number;
  pixelHeight: number;
  processId: number;
  captureMode: string;
  captureApi: string;
};

type Evidence = {
  status: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  comparison: { status: string };
  source: {
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookSaved: boolean;
    sourceWorkbookVbaExecuted: boolean;
    externalLinksUpdated: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
  };
  forecast: { reference: string };
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
    runUserMacros: boolean;
    precisionControl: boolean;
  };
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    screenshots: Screenshot[];
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
  cleanup: { isolatedExcelProcessId: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
};

type GoldenView = {
  sourceA: { sha256: string };
  sourceB: { sha256: string };
  crop: Crop;
  goldenPath: string;
  croppedSha256A: string;
  croppedSha256B: string;
  croppedByteLengthA: number;
  croppedByteLengthB: number;
  wholeWindowEqual: boolean;
  stableContentEqual: boolean;
};

type Golden = {
  status: string;
  sourceRuns: {
    baseline: { evidenceId: string; workbookSha256: string };
    repeat: { evidenceId: string; repeatOf: string; workbookSha256: string; comparisonStatus: string };
  };
  source: {
    workbookSha256: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
  };
  window: { width: number; height: number; wholeWindowEqual: boolean };
  cropRules: { chartViews: string[]; chart: Crop };
  views: Record<string, GoldenView>;
  stableContentEqual: boolean;
  semantics: {
    noOracleParityClaim: boolean;
    productPixelParityClaimed?: boolean;
    fullParityClaimed?: boolean;
  };
};

const loadEvidence = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Evidence;
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function auditEvidence(evidence: Evidence): Evidence {
  const run = evidence.runConfiguration;
  const names = evidence.graphicalAnalysis.screenshots.map(({ name }) => name).sort();
  if (evidence.status !== 'completed' || evidence.source.workbookSha256 !== SOURCE_SHA
    || evidence.forecast.reference !== 'Model!C26' || run.trials !== 1000 || run.seed !== 999
    || run.samplingMethod !== 'monte-carlo' || !run.useSameRandomNumbers || run.percentileDirection !== 'below'
    || run.runUserMacros || run.precisionControl
    || !evidence.source.workbookReadOnly || !evidence.source.workbookMacrosDisabled || evidence.source.sourceWorkbookModified
    || evidence.source.sourceWorkbookSaved || evidence.source.sourceWorkbookVbaExecuted || evidence.source.externalLinksUpdated
    || evidence.source.privatePayloadPersisted || evidence.source.automationSecurity !== 3
    || evidence.graphicalAnalysis.status !== 'completed' || evidence.graphicalAnalysis.chartBins !== 50
    || evidence.graphicalAnalysis.sourceWorkbookSaved || evidence.graphicalAnalysis.extractionWorkbookSaved
    || names.join('|') !== [...CHART_VIEWS, ...TABLE_VIEWS].sort().join('|')
    || !evidence.cleanup.quitRequested || evidence.cleanup.forcedTermination || !evidence.cleanup.processExited) {
    throw new Error('Loan Process Oracle A/B 来源、配置、视图或安全合同不一致。');
  }
  for (const screenshot of evidence.graphicalAnalysis.screenshots) {
    if (screenshot.pixelWidth !== 841 || screenshot.pixelHeight !== 489
      || screenshot.processId !== evidence.cleanup.isolatedExcelProcessId
      || screenshot.captureMode !== 'oracle-forecast-window-print-window'
      || screenshot.captureApi !== 'PrintWindow/PW_RENDERFULLCONTENT'
      || screenshot.byteLength !== readFileSync(screenshot.path).byteLength || screenshot.sha256 !== digest(screenshot.path)) {
      throw new Error('Loan Process Oracle 截图尺寸、哈希或进程谱系不一致。');
    }
  }
  return evidence;
}

function auditGolden(golden: Golden, baseline: Evidence, repeat: Evidence): void {
  const viewNames = Object.keys(golden.views).sort();
  if (golden.status !== 'completed' || golden.sourceRuns.baseline.evidenceId !== baseline.evidenceId
    || golden.sourceRuns.repeat.evidenceId !== repeat.evidenceId || golden.sourceRuns.repeat.repeatOf !== baseline.evidenceId
    || golden.sourceRuns.repeat.comparisonStatus !== 'matched'
    || golden.sourceRuns.baseline.workbookSha256 !== SOURCE_SHA || golden.sourceRuns.repeat.workbookSha256 !== SOURCE_SHA
    || JSON.stringify(golden.source) !== JSON.stringify({
      workbookSha256: SOURCE_SHA,
      forecastReference: 'Model!C26',
      trials: 1000,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    })
    || golden.window.width !== 841 || golden.window.height !== 489 || golden.window.wholeWindowEqual
    || JSON.stringify(golden.cropRules.chartViews) !== JSON.stringify(CHART_VIEWS)
    || JSON.stringify(golden.cropRules.chart) !== JSON.stringify(CHART_CROP)
    || viewNames.join('|') !== [...CHART_VIEWS].sort().join('|')
    || viewNames.some((name) => (TABLE_VIEWS as readonly string[]).includes(name))
    || !golden.stableContentEqual || !golden.semantics.noOracleParityClaim
    || golden.semantics.productPixelParityClaimed === true || golden.semantics.fullParityClaimed === true) {
    throw new Error('Loan Process Oracle 五图黄金的来源、裁剪、范围或非 parity 语义不一致。');
  }

  const aShots = new Map(baseline.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
  const bShots = new Map(repeat.graphicalAnalysis.screenshots.map((shot) => [shot.name, shot]));
  for (const name of CHART_VIEWS) {
    const view = golden.views[name]!;
    const a = aShots.get(name)!;
    const b = bShots.get(name)!;
    const croppedA = cropRgbaImage(decodePngRgba(readFileSync(a.path)), CHART_CROP);
    const croppedB = cropRgbaImage(decodePngRgba(readFileSync(b.path)), CHART_CROP);
    if (view.sourceA.sha256 !== a.sha256 || view.sourceB.sha256 !== b.sha256
      || JSON.stringify(view.crop) !== JSON.stringify(CHART_CROP)
      || view.wholeWindowEqual || !view.stableContentEqual
      || view.croppedSha256A !== view.croppedSha256B || view.croppedByteLengthA !== view.croppedByteLengthB
      || digest(view.goldenPath) !== view.croppedSha256A || readFileSync(view.goldenPath).byteLength !== view.croppedByteLengthA
      || compareRgbaPixels(croppedA, croppedB).status !== 'matched') {
      throw new Error(`Loan Process Oracle ${name} 的 A/B 稳定内容或黄金文件不一致。`);
    }
  }
}

describe('Loan Process Oracle 五图稳定内容黄金', () => {
  it('要求独立 builder、artifact 与五图黄金目录存在', () => {
    expect(existsSync(BUILDER_PATH), `${BUILDER_PATH} 尚未生成`).toBe(true);
    expect(existsSync(GOLDEN_ARTIFACT_PATH), `${GOLDEN_ARTIFACT_PATH} 尚未生成`).toBe(true);
    expect(existsSync('artifacts/loan-process-oracle-chart-golden'), 'Loan Process 五图黄金目录尚未生成').toBe(true);
  });

  it('A/B 原始证据绑定 C26、1000/999/below、50箱、只读安全和 matched repeat', () => {
    const baseline = auditEvidence(loadEvidence('artifacts/crystal-ball-loan-process-graphical-reference-a.json'));
    const repeat = auditEvidence(loadEvidence('artifacts/crystal-ball-loan-process-graphical-reference-b.json'));
    expect(baseline.captureRole).toBe('baseline');
    expect(baseline.repeatOf).toBeNull();
    expect(baseline.comparison.status).toBe('not-requested');
    expect(repeat.captureRole).toBe('repeat');
    expect(repeat.repeatOf).toBe(baseline.evidenceId);
    expect(repeat.comparison.status).toBe('matched');
    expect(repeat.cleanup.isolatedExcelProcessId).not.toBe(baseline.cleanup.isolatedExcelProcessId);
  });

  it('五种图形只裁剪稳定内容，明确排除 Statistics/Percentiles 且不升级产品 parity', () => {
    if (!existsSync(GOLDEN_ARTIFACT_PATH)) return;
    const baseline = auditEvidence(loadEvidence('artifacts/crystal-ball-loan-process-graphical-reference-a.json'));
    const repeat = auditEvidence(loadEvidence('artifacts/crystal-ball-loan-process-graphical-reference-b.json'));
    const golden = JSON.parse(readFileSync(GOLDEN_ARTIFACT_PATH, 'utf8')) as Golden;
    expect(() => auditGolden(golden, baseline, repeat)).not.toThrow();

    const mutations: Array<(value: Golden) => void> = [
      (value) => { value.cropRules.chart.top = 46; },
      (value) => { value.cropRules.chartViews.push('statistics-table'); },
      (value) => { value.views['statistics-table'] = structuredClone(value.views['frequency-column']!); },
      (value) => { value.views['frequency-column']!.stableContentEqual = false; },
      (value) => { value.sourceRuns.repeat.comparisonStatus = 'different'; },
      (value) => { value.semantics.noOracleParityClaim = false; },
      (value) => { value.semantics.productPixelParityClaimed = true; },
    ];
    for (const mutate of mutations) {
      const tampered = structuredClone(golden);
      mutate(tampered);
      expect(() => auditGolden(tampered, baseline, repeat)).toThrow(/五图黄金|稳定内容或黄金文件/);
    }
  });
});
