import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const repositoryRoot = resolve(import.meta.dirname, '..');
const baselinePath = resolve(repositoryRoot, 'artifacts/crystal-ball-loan-process-graphical-reference-a.json');
const repeatPath = resolve(repositoryRoot, 'artifacts/crystal-ball-loan-process-graphical-reference-b.json');
const outputPath = resolve(repositoryRoot, 'artifacts/loan-process-oracle-chart-golden.json');
const goldenDirectory = resolve(repositoryRoot, 'artifacts/loan-process-oracle-chart-golden');
const expectedWorkbookSha256 = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const expectedForecastReference = 'Model!C26';
const expectedEvidenceId = 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW';
const expectedRepeatEvidenceId = 'EX-LOAN-PROCESS-GFX-REPEAT-MODEL-C26-1000-SEED-999-BELOW';
const chartViews = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'] as const;
const allViews = [...chartViews, 'statistics-table', 'percentiles-table'] as const;
const chartCrop = { left: 0, top: 47, width: 841, height: 406 } as const;
const expectedRunConfiguration = {
  trials: 1000,
  seed: 999,
  useSameRandomNumbers: true,
  samplingMethod: 'monte-carlo',
  percentileDirection: 'below',
  runUserMacros: false,
  precisionControl: false,
} as const;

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

type RunArtifact = {
  status: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  capturedAt: string;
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
  runConfiguration: typeof expectedRunConfiguration;
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    fullRangeExtraction: { status: string; frequencyTotal: number };
    displayedRangeExtraction: { status: string; frequencyTotal: number };
    screenshots: Screenshot[];
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
  cleanup: { isolatedExcelProcessId: number; quitRequested: boolean; forcedTermination: boolean; processExited: boolean };
  comparison?: { status?: string };
};

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readRun(path: string): RunArtifact {
  return JSON.parse(readFileSync(path, 'utf8')) as RunArtifact;
}

async function validateRun(run: RunArtifact, role: 'baseline' | 'repeat'): Promise<void> {
  requireCondition(run.status === 'completed', `${role} Loan Process evidence 必须 completed。`);
  requireCondition(run.evidenceId === (role === 'baseline' ? expectedEvidenceId : expectedRepeatEvidenceId), `${role} evidenceId 不符合 Loan Process 合同。`);
  requireCondition(run.captureRole === role, `${role} captureRole 不符合 Loan Process 合同。`);
  requireCondition(role === 'baseline' ? run.repeatOf === null : run.repeatOf === expectedEvidenceId, `${role} repeatOf 不符合 Loan Process 合同。`);
  requireCondition(run.source.workbookSha256 === expectedWorkbookSha256, `${role} 源 SHA 不符合 Loan Process 合同。`);
  requireCondition(run.source.workbookReadOnly && run.source.workbookMacrosDisabled && !run.source.sourceWorkbookModified
    && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted && !run.source.externalLinksUpdated
    && !run.source.privatePayloadPersisted && run.source.automationSecurity === 3, `${role} 源安全字段不符合合同。`);
  requireCondition(run.forecast.reference === expectedForecastReference, `${role} Forecast 引用不符合 Model!C26。`);
  requireCondition(JSON.stringify(run.runConfiguration) === JSON.stringify(expectedRunConfiguration), `${role} 运行配置不符合 1000/999/MC/same/below 合同。`);
  requireCondition(run.graphicalAnalysis.status === 'completed' && run.graphicalAnalysis.chartBins === 50
    && run.graphicalAnalysis.fullRangeExtraction.status === 'completed'
    && run.graphicalAnalysis.displayedRangeExtraction.status === 'completed'
    && run.graphicalAnalysis.fullRangeExtraction.frequencyTotal >= 0
    && run.graphicalAnalysis.fullRangeExtraction.frequencyTotal <= 1000
    && run.graphicalAnalysis.displayedRangeExtraction.frequencyTotal >= 0
    && run.graphicalAnalysis.displayedRangeExtraction.frequencyTotal <= 1000
    && !run.graphicalAnalysis.sourceWorkbookSaved && !run.graphicalAnalysis.extractionWorkbookSaved, `${role} 图形/提取合同不符合要求。`);
  requireCondition(run.cleanup.quitRequested && !run.cleanup.forcedTermination && run.cleanup.processExited, `${role} 隔离 Excel 清理不符合合同。`);
  const screenshots = new Map(run.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  requireCondition(screenshots.size === allViews.length && allViews.every((name) => screenshots.has(name)), `${role} 必须恰好包含五图与两张表。`);
  for (const screenshot of screenshots.values()) {
    const bytes = readFileSync(screenshot.path);
    requireCondition(screenshot.pixelWidth === 841 && screenshot.pixelHeight === 489
      && screenshot.captureMode === 'oracle-forecast-window-print-window'
      && screenshot.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT'
      && screenshot.processId === run.cleanup.isolatedExcelProcessId
      && screenshot.byteLength === bytes.length && screenshot.sha256 === sha256(bytes), `${role} ${screenshot.name} 截图谱系/尺寸/SHA 不符合合同。`);
    const metadata = await sharp(bytes).metadata();
    requireCondition(metadata.width === 841 && metadata.height === 489, `${role} ${screenshot.name} PNG 尺寸不符合合同。`);
  }
}

async function main(): Promise<void> {
  const baseline = readRun(baselinePath);
  const repeat = readRun(repeatPath);
  await validateRun(baseline, 'baseline');
  await validateRun(repeat, 'repeat');
  requireCondition(repeat.comparison?.status === 'matched', 'Loan Process repeat comparison 必须 matched。');
  mkdirSync(goldenDirectory, { recursive: true });
  const baselineScreenshots = new Map(baseline.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  const repeatScreenshots = new Map(repeat.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  const views: Record<string, unknown> = {};
  let allStable = true;
  let allWholeEqual = true;
  for (const name of chartViews) {
    const sourceA = baselineScreenshots.get(name);
    const sourceB = repeatScreenshots.get(name);
    requireCondition(sourceA !== undefined && sourceB !== undefined, `A/B 缺少 Loan Process 图：${name}。`);
    const [bytesA, bytesB] = [readFileSync(sourceA.path), readFileSync(sourceB.path)];
    const imageBytesEqual = bytesA.equals(bytesB);
    // A and B are deliberately separate isolated captures.  Keep the raw
    // raster equality explicit, while wholeWindowEqual describes the complete
    // capture evidence (including its isolated process identity).
    const wholeWindowEqual = imageBytesEqual && sourceA.processId === sourceB.processId;
    const [croppedA, croppedB] = await Promise.all([
      sharp(bytesA).extract(chartCrop).png().toBuffer(),
      sharp(bytesB).extract(chartCrop).png().toBuffer(),
    ]);
    const stableContentEqual = croppedA.equals(croppedB);
    requireCondition(stableContentEqual, `A/B ${name} 稳定内容不逐字节一致，拒绝生成黄金。`);
    const goldenPath = resolve(goldenDirectory, `${name}.png`);
    writeFileSync(goldenPath, croppedA);
    views[name] = {
      sourceA: { path: sourceA.path, sha256: sourceA.sha256 },
      sourceB: { path: sourceB.path, sha256: sourceB.sha256 },
      crop: chartCrop,
      goldenPath,
      croppedSha256A: sha256(croppedA),
      croppedSha256B: sha256(croppedB),
      croppedByteLengthA: croppedA.length,
      croppedByteLengthB: croppedB.length,
      imageBytesEqual,
      wholeWindowEqual,
      stableContentEqual,
    };
    allStable &&= stableContentEqual;
    allWholeEqual &&= wholeWindowEqual;
  }
  requireCondition(allStable, 'Loan Process 五图稳定内容门禁失败。');
  const artifact = {
    schemaVersion: '1.0.0',
    evidenceType: 'loan-process-oracle-chart-content-golden',
    status: 'completed',
    generatedAt: baseline.capturedAt,
    sourceRuns: {
      baseline: { path: baselinePath, evidenceId: baseline.evidenceId, workbookSha256: baseline.source.workbookSha256 },
      repeat: { path: repeatPath, evidenceId: repeat.evidenceId, workbookSha256: repeat.source.workbookSha256, repeatOf: repeat.repeatOf, comparisonStatus: repeat.comparison?.status },
    },
    source: {
      workbookSha256: expectedWorkbookSha256,
      forecastReference: expectedForecastReference,
      trials: 1000,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    },
    window: {
      captureMode: 'oracle-forecast-window-print-window',
      captureApi: 'PrintWindow/PW_RENDERFULLCONTENT',
      width: 841,
      height: 489,
      wholeWindowEqual: allWholeEqual,
    },
    cropRules: { chartViews: [...chartViews], chart: chartCrop, excludedViews: ['statistics-table', 'percentiles-table'] },
    views,
    stableContentEqual: allStable,
    semantics: {
      excluded: '窗口标题栏、焦点/布局抖动和底部窗口控件',
      preserved: '五种 Forecast 图形内容区域',
      noOracleParityClaim: true,
      productPixelParityClaimed: false,
      fullParityClaimed: false,
    },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: artifact.status, outputPath, goldenDirectory, views: chartViews.length, stableContentEqual: allStable, wholeWindowEqual: allWholeEqual }, null, 2));
}

await main();
