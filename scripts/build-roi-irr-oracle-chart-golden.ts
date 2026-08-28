import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const baselinePath = resolve(root, 'artifacts/crystal-ball-roi-irr-graphical-reference-a.json');
const repeatPath = resolve(root, 'artifacts/crystal-ball-roi-irr-graphical-reference-b.json');
const outputPath = resolve(root, 'artifacts/roi-irr-oracle-chart-golden.json');
const goldenDirectory = resolve(root, 'artifacts/crystal-ball-roi-irr-native-charts/golden');
const forecastReference = 'ROI Model!D15';
const workbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const expectedViews = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];

type Screenshot = { name: string; path: string; sha256: string; byteLength: number; captureMode: string; captureApi: string; pixelWidth: number; pixelHeight: number; processId: number };
type Extraction = { status: string; rowCount: number; columnCount: number; frequencyTotal: number; frequencyWithinTrials: boolean; rows: Array<{ rowOffset: number; values: unknown[] }> };
type Run = {
  status: string; evidenceId: string; captureRole: string; repeatOf: string | null;
  source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string; runUserMacros: boolean; precisionControl: boolean };
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: { status: string; fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Screenshot[] };
  cleanup: { forcedTermination: boolean; processExited: boolean };
  comparison?: { status: string; sameSource: boolean; sameConfiguration: boolean; trialSequenceEqual: boolean; trialCount: number; maxTrialAbsoluteDifference: number; statisticsEqual: boolean; fullRangeExtractionEqual: boolean; displayedRangeExtractionEqual: boolean };
};

function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function sha256(bytes: Uint8Array) { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }

function validateRun(run: Run, role: 'baseline' | 'repeat') {
  requireCondition(run.status === 'completed', `${role} ROI artifact 不是 completed。`);
  requireCondition(run.source.workbookSha256 === workbookSha256 && run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted && run.source.automationSecurity === 3, `${role} ROI 源安全合同失败。`);
  requireCondition(run.forecast.reference === forecastReference, `${role} ROI Forecast 引用不符合 ROI Model!D15。`);
  requireCondition(run.runConfiguration.trials === 1000 && run.runConfiguration.seed === 999 && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.samplingMethod === 'monte-carlo' && run.runConfiguration.percentileDirection === 'below' && !run.runConfiguration.runUserMacros && !run.runConfiguration.precisionControl, `${role} ROI 运行配置不符合合同。`);
  requireCondition(run.graphicalAnalysis.status === 'completed', `${role} ROI 图形分析未完成。`);
  for (const extraction of [run.graphicalAnalysis.fullRangeExtraction, run.graphicalAnalysis.displayedRangeExtraction]) {
    requireCondition(extraction.status === 'completed' && extraction.rowCount === 82 && extraction.columnCount === 19 && extraction.rows.length === 82 && extraction.frequencyTotal >= 0 && extraction.frequencyTotal <= 1000 && extraction.frequencyWithinTrials, `${role} ROI 提取不是可审计的 82x19 矩阵。`);
  }
  requireCondition(run.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000 && run.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 996, `${role} ROI full/displayed 频数总计不符合实测证据。`);
  requireCondition(run.forecasts[forecastReference]?.trialValues.length === 1000 && run.forecasts[forecastReference].trialValues.every(Number.isFinite), `${role} 缺少 ROI 1000 条有限逐试验值。`);
  requireCondition(run.graphicalAnalysis.screenshots.length === expectedViews.length && run.cleanup.processExited && !run.cleanup.forcedTermination, `${role} ROI 截图/隔离进程合同失败。`);
  if (role === 'repeat') requireCondition(run.repeatOf !== null && run.comparison?.status === 'matched' && run.comparison.trialSequenceEqual && run.comparison.statisticsEqual && run.comparison.fullRangeExtractionEqual && run.comparison.displayedRangeExtractionEqual, 'ROI repeat 未通过 A/B 同源比较。');
}

async function readScreenshot(run: Run, screenshot: Screenshot) {
  const bytes = readFileSync(resolve(screenshot.path));
  requireCondition(sha256(bytes) === screenshot.sha256 && bytes.byteLength === screenshot.byteLength, `${run.captureRole} ${screenshot.name} 源截图哈希不匹配。`);
  const metadata = await sharp(bytes).metadata();
  requireCondition(metadata.width === 708 && metadata.height === 483 && screenshot.pixelWidth === 708 && screenshot.pixelHeight === 483, `${run.captureRole} ${screenshot.name} 必须是实测 708x483。`);
  requireCondition(screenshot.captureMode === 'oracle-forecast-window-print-window' && screenshot.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT' && Number.isInteger(screenshot.processId) && screenshot.processId > 0, `${run.captureRole} ${screenshot.name} 不是受控 PrintWindow 证据。`);
  return bytes;
}

const baselineSource = readJson<Run>(baselinePath);
const repeatSource = readJson<Run>(repeatPath);
const baseline = baselineSource.value;
const repeat = repeatSource.value;
validateRun(baseline, 'baseline');
validateRun(repeat, 'repeat');
requireCondition(repeat.repeatOf === baseline.evidenceId && repeat.source.workbookSha256 === baseline.source.workbookSha256 && JSON.stringify(baseline.runConfiguration) === JSON.stringify(repeat.runConfiguration), 'ROI A/B 来源或配置不一致。');
const baselineValues = baseline.forecasts[forecastReference].trialValues;
const repeatValues = repeat.forecasts[forecastReference].trialValues;
requireCondition(baselineValues.every((value, index) => Object.is(value, repeatValues[index])), 'ROI A/B 逐试验序列不完全一致。');

mkdirSync(goldenDirectory, { recursive: true });
const views: Record<string, unknown> = {};
for (const name of expectedViews) {
  const baselineScreenshot = baseline.graphicalAnalysis.screenshots.find((item) => item.name === name);
  const repeatScreenshot = repeat.graphicalAnalysis.screenshots.find((item) => item.name === name);
  requireCondition(baselineScreenshot !== undefined && repeatScreenshot !== undefined, `ROI A/B 缺少截图：${name}。`);
  const [baselineBytes, repeatBytes] = await Promise.all([readScreenshot(baseline, baselineScreenshot), readScreenshot(repeat, repeatScreenshot)]);
  requireCondition(baselineBytes.equals(repeatBytes), `ROI ${name} A/B 原生窗口像素不一致，拒绝完整窗口黄金。`);
  const goldenPath = resolve(goldenDirectory, `${name}.png`);
  writeFileSync(goldenPath, baselineBytes);
  views[name] = {
    sourceA: { path: baselineScreenshot.path, sha256: baselineScreenshot.sha256 },
    sourceB: { path: repeatScreenshot.path, sha256: repeatScreenshot.sha256 },
    crop: { left: 0, top: 0, width: 708, height: 483 },
    goldenPath,
    croppedSha256A: sha256(baselineBytes), croppedSha256B: sha256(repeatBytes),
    croppedByteLengthA: baselineBytes.length, croppedByteLengthB: repeatBytes.length,
    wholeWindowEqual: true, stableContentEqual: true,
  };
}

const artifact = {
  schemaVersion: '1.0.0', evidenceType: 'roi-irr-oracle-chart-content-golden', status: 'completed', generatedAt: new Date().toISOString(),
  sourceRuns: { baseline: { path: baselinePath, evidenceId: baseline.evidenceId, workbookSha256 }, repeat: { path: repeatPath, evidenceId: repeat.evidenceId, workbookSha256, repeatOf: repeat.repeatOf } },
  source: { workbookSha256, forecastReference, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  window: { captureMode: 'oracle-forecast-window-print-window', captureApi: 'PrintWindow/PW_RENDERFULLCONTENT', measuredPixelWidth: 708, measuredPixelHeight: 483, wholeWindowEqual: true },
  cropDerivation: { method: 'full-window-preserved-after-A-B-byte-equality', noFixedContentCropRequired: true, preservesMeasuredStableContent: true },
  views, stableContentEqual: true,
  semantics: { preserved: '完整 Oracle Forecast 图表/Statistics/Percentiles 窗口（A/B 逐字节相同）', productModelReplay: false, productRunId: null, noOracleParityClaim: true },
};
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: artifact.status, outputPath, views: expectedViews.length, wholeWindowEqual: artifact.window.wholeWindowEqual }, null, 2));
