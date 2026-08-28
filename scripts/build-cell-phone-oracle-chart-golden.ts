import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const repositoryRoot = resolve(import.meta.dirname, '..');
const baselinePath = resolve(repositoryRoot, 'artifacts/crystal-ball-cell-phone-graphical-reference-a.json');
const repeatPath = resolve(repositoryRoot, 'artifacts/crystal-ball-cell-phone-graphical-reference-b.json');
const outputPath = resolve(repositoryRoot, 'artifacts/cell-phone-oracle-chart-golden.json');
const goldenDirectory = resolve(repositoryRoot, 'artifacts/crystal-ball-cell-phone-native-charts/golden');
const expectedWorkbookSha256 = '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610';
const expectedForecastReference = 'Model!D15';
const expectedEvidenceId = 'EX-CELL-PHONE-GFX-BASELINE-MODEL-D15-1000-SEED-999-BELOW';
const expectedRepeatEvidenceId = 'EX-CELL-PHONE-GFX-REPEAT-MODEL-D15-1000-SEED-999-BELOW';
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
  captureMode: string;
  captureApi: string;
  processId: number;
  pixelWidth: number;
  pixelHeight: number;
};

type Extraction = {
  status: string;
  rowCount: number;
  columnCount: number;
  frequencyTotal: number;
  frequencyWithinTrials: boolean;
  rows: Array<{ rowOffset: number; values: unknown[] }>;
};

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
    automationSecurity: number;
  };
  forecast: { reference: string };
  runConfiguration: typeof expectedRunConfiguration;
  forecasts: Record<string, { trialValues: number[]; statistics: Record<string, unknown> }>;
  graphicalAnalysis: {
    status: string;
    fullRangeExtraction: Extraction;
    displayedRangeExtraction: Extraction;
    screenshots: Screenshot[];
  };
  cleanup: { processExited: boolean };
  comparison?: { status?: string };
};

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function readRun(path: string): RunArtifact {
  return JSON.parse(readFileSync(path, 'utf8')) as RunArtifact;
}

function sha256(buffer: Buffer) {
  return createHash('sha256').update(buffer).digest('hex').toUpperCase();
}

function compareRunContract(run: RunArtifact, role: 'baseline' | 'repeat') {
  requireCondition(run.status === 'completed', `${role} artifact 必须为 completed。`);
  requireCondition(run.evidenceId === (role === 'baseline' ? expectedEvidenceId : expectedRepeatEvidenceId), `${role} evidenceId 不符合 Cell Phone 合同。`);
  requireCondition(run.captureRole === role, `${role} captureRole 不符合合同。`);
  requireCondition(run.source.workbookSha256 === expectedWorkbookSha256, `${role} 源工作簿 SHA-256 不符合合同。`);
  requireCondition(run.source.workbookReadOnly === true, `${role} 源工作簿不是只读证据。`);
  requireCondition(run.source.sourceWorkbookSaved === false, `${role} 源工作簿保存状态不安全。`);
  requireCondition(run.source.sourceWorkbookVbaExecuted === false, `${role} 源工作簿 VBA 状态不安全。`);
  requireCondition(run.source.automationSecurity === 3, `${role} AutomationSecurity 不是 3。`);
  requireCondition(run.forecast.reference === expectedForecastReference, `${role} Forecast 引用不符合 Model!D15。`);
  requireCondition(JSON.stringify(run.runConfiguration) === JSON.stringify(expectedRunConfiguration), `${role} 运行配置不符合 1000/999/Monte Carlo/same-randoms/below 合同。`);
  requireCondition(run.graphicalAnalysis.status === 'completed', `${role} 图形分析不是 completed。`);
  requireCondition(run.graphicalAnalysis.fullRangeExtraction.status === 'completed', `${role} full-range 提取不是 completed。`);
  requireCondition(run.graphicalAnalysis.displayedRangeExtraction.status === 'completed', `${role} displayed-range 提取不是 completed。`);
  requireCondition(run.graphicalAnalysis.fullRangeExtraction.rowCount === 82 && run.graphicalAnalysis.fullRangeExtraction.columnCount === 4, `${role} full-range 提取维度不符合 82x4。`);
  requireCondition(run.graphicalAnalysis.displayedRangeExtraction.rowCount === 82 && run.graphicalAnalysis.displayedRangeExtraction.columnCount === 4, `${role} displayed-range 提取维度不符合 82x4。`);
  for (const extraction of [run.graphicalAnalysis.fullRangeExtraction, run.graphicalAnalysis.displayedRangeExtraction]) {
    requireCondition(extraction.rows.length === 82, `${role} 提取行数不完整。`);
    requireCondition(extraction.frequencyTotal >= 0 && extraction.frequencyTotal <= expectedRunConfiguration.trials, `${role} 分箱频数超出试验数。`);
    requireCondition(extraction.frequencyWithinTrials === true, `${role} 分箱频数未通过试验数门禁。`);
  }
  const forecast = run.forecasts[expectedForecastReference];
  requireCondition(forecast !== undefined, `${role} 缺少 Model!D15 forecast。`);
  requireCondition(forecast.trialValues.length === expectedRunConfiguration.trials, `${role} 逐试验值数量不是 1000。`);
  requireCondition(forecast.trialValues.every((value) => Number.isFinite(value)), `${role} 逐试验值包含非有限数。`);
  requireCondition(run.graphicalAnalysis.screenshots.length === 7, `${role} 必须有 7 张原生截图。`);
  requireCondition(run.cleanup.processExited === true, `${role} 隔离 Excel 进程未退出。`);
  if (role === 'repeat') requireCondition(run.repeatOf === expectedEvidenceId, 'repeat artifact 未绑定 baseline evidenceId。');
}

async function captureSource(run: RunArtifact, screenshot: Screenshot) {
  const path = resolve(repositoryRoot, screenshot.path);
  const bytes = readFileSync(path);
  requireCondition(sha256(bytes) === screenshot.sha256, `${run.captureRole} ${screenshot.name} 源截图 SHA-256 不匹配。`);
  const metadata = await sharp(bytes).metadata();
  requireCondition(metadata.width === 700 && metadata.height === 479, `${run.captureRole} ${screenshot.name} 必须是 700x479 PrintWindow。`);
  requireCondition(screenshot.captureMode === 'oracle-forecast-window-print-window', `${run.captureRole} ${screenshot.name} captureMode 不符合 PrintWindow 合同。`);
  requireCondition(screenshot.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT', `${run.captureRole} ${screenshot.name} captureApi 不符合合同。`);
  requireCondition(screenshot.pixelWidth === 700 && screenshot.pixelHeight === 479, `${run.captureRole} ${screenshot.name} artifact 尺寸不符合合同。`);
  requireCondition(Number.isInteger(screenshot.processId) && screenshot.processId > 0, `${run.captureRole} ${screenshot.name} 缺少有效 processId。`);
  return bytes;
}

async function main() {
  const baseline = readRun(baselinePath);
  const repeat = readRun(repeatPath);
  compareRunContract(baseline, 'baseline');
  compareRunContract(repeat, 'repeat');
  const baselineScreenshots = new Map(baseline.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  const repeatScreenshots = new Map(repeat.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  const expectedNames = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
  requireCondition(baselineScreenshots.size === expectedNames.length && repeatScreenshots.size === expectedNames.length, 'A/B 截图名称数量不符合 7 视图合同。');
  mkdirSync(goldenDirectory, { recursive: true });
  const views: Record<string, unknown> = {};
  let allStable = true;
  let allWholeDifferent = true;
  for (const name of expectedNames) {
    const baselineScreenshot = baselineScreenshots.get(name);
    const repeatScreenshot = repeatScreenshots.get(name);
    requireCondition(baselineScreenshot !== undefined && repeatScreenshot !== undefined, `A/B 缺少截图：${name}。`);
    const [baselineBytes, repeatBytes] = await Promise.all([captureSource(baseline, baselineScreenshot), captureSource(repeat, repeatScreenshot)]);
    const wholeWindowEqual = baselineBytes.equals(repeatBytes);
    const crop = name.endsWith('-table')
      ? { left: 0, top: 31, width: 700, height: 448 }
      : { left: 0, top: 94, width: 700, height: 385 };
    const [baselineCrop, repeatCrop] = await Promise.all([
      sharp(baselineBytes).extract(crop).png().toBuffer(),
      sharp(repeatBytes).extract(crop).png().toBuffer(),
    ]);
    const stableContentEqual = baselineCrop.equals(repeatCrop);
    requireCondition(stableContentEqual, `A/B ${name} 内容裁剪不逐字节一致，拒绝生成黄金。`);
    const goldenPath = resolve(goldenDirectory, `${name}.png`);
    writeFileSync(goldenPath, baselineCrop);
    allStable &&= stableContentEqual;
    allWholeDifferent &&= !wholeWindowEqual;
    views[name] = {
      sourceA: { path: baselineScreenshot.path, sha256: baselineScreenshot.sha256 },
      sourceB: { path: repeatScreenshot.path, sha256: repeatScreenshot.sha256 },
      crop,
      goldenPath,
      croppedSha256A: sha256(baselineCrop),
      croppedSha256B: sha256(repeatCrop),
      croppedByteLengthA: baselineCrop.length,
      croppedByteLengthB: repeatCrop.length,
      wholeWindowEqual,
      stableContentEqual,
    };
  }
  requireCondition(allStable, 'A/B 内容裁剪稳定性门禁失败。');
  const artifact = {
    schemaVersion: '1.0.0',
    evidenceType: 'cell-phone-oracle-chart-content-golden',
    status: 'completed',
    generatedAt: new Date().toISOString(),
    sourceRuns: {
      baseline: { path: baselinePath, evidenceId: baseline.evidenceId, workbookSha256: baseline.source.workbookSha256, comparisonStatus: baseline.comparison?.status ?? 'not-requested' },
      repeat: { path: repeatPath, evidenceId: repeat.evidenceId, workbookSha256: repeat.source.workbookSha256, repeatOf: repeat.repeatOf, comparisonStatus: repeat.comparison?.status ?? 'not-recorded' },
    },
    source: { workbookSha256: expectedWorkbookSha256, forecastReference: expectedForecastReference, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
    window: { captureMode: 'oracle-forecast-window-print-window', captureApi: 'PrintWindow/PW_RENDERFULLCONTENT', width: 700, height: 479, wholeWindowEqual: allWholeDifferent ? false : null },
    cropRules: { chartViews: expectedNames.filter((name) => !name.endsWith('-table')), tableViews: expectedNames.filter((name) => name.endsWith('-table')), chart: { left: 0, top: 94, width: 700, height: 385 }, tables: { left: 0, top: 31, width: 700, height: 448 } },
    views,
    stableContentEqual: allStable,
    semantics: { excluded: '可变标题栏、窗口焦点和运行时窗口装饰', preserved: 'Forecast 图表、统计表和分位数表内容', noOracleParityClaim: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: artifact.status, outputPath, goldenDirectory, views: expectedNames.length, stableContentEqual: allStable, wholeWindowEqual: artifact.window.wholeWindowEqual }, null, 2));
}

await main();
