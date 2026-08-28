import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const baselinePath = resolve(root, 'artifacts/crystal-ball-inventory-weeks-graphical-reference-a.json');
const repeatPath = resolve(root, 'artifacts/crystal-ball-inventory-weeks-graphical-reference-b.json');
const outputPath = resolve(root, 'artifacts/inventory-weeks-oracle-chart-golden.json');
const goldenDirectory = resolve(root, 'artifacts/crystal-ball-inventory-weeks-native-charts/golden');
const forecastReference = 'Model!P6';
const workbookSha256 = '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83';
const expectedViews = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
type Screenshot = { name: string; path: string; sha256: string; byteLength: number; captureMode: string; captureApi: string; pixelWidth: number; pixelHeight: number; processId: number };
type Extraction = { status: string; rowCount: number; columnCount: number; frequencyTotal: number; frequencyWithinTrials: boolean; rows: Array<{ rowOffset: number; values: unknown[] }> };
type Run = { status: string; evidenceId: string; captureRole: string; repeatOf: string | null; source: { workbookPath: string; workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; automationSecurity: number }; forecast: { reference: string }; runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string; runUserMacros: boolean; precisionControl: boolean }; forecasts: Record<string, { trialValues: number[] }>; graphicalAnalysis: { status: string; fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Screenshot[] }; cleanup: { forcedTermination: boolean; processExited: boolean }; comparison?: { status: string; sameSource: boolean; sameConfiguration: boolean; trialSequenceEqual: boolean; trialCount: number; maxTrialAbsoluteDifference: number; statisticsEqual: boolean; fullRangeExtractionEqual: boolean; displayedRangeExtractionEqual: boolean } };
function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function sha256(bytes: Uint8Array) { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
function validateRun(run: Run, role: 'baseline' | 'repeat') {
  requireCondition(run.status === 'completed' && run.source.workbookSha256 === workbookSha256 && run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted && run.source.automationSecurity === 3, `${role} Inventory 来源安全合同失败。`);
  requireCondition(run.forecast.reference === forecastReference && run.runConfiguration.trials === 1000 && run.runConfiguration.seed === 999 && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.samplingMethod === 'monte-carlo' && run.runConfiguration.percentileDirection === 'below' && !run.runConfiguration.runUserMacros && !run.runConfiguration.precisionControl, `${role} Inventory 配置不符合合同。`);
  requireCondition(run.graphicalAnalysis.status === 'completed', `${role} Inventory 图形分析未完成。`);
  for (const extraction of [run.graphicalAnalysis.fullRangeExtraction, run.graphicalAnalysis.displayedRangeExtraction]) requireCondition(extraction.status === 'completed' && extraction.rowCount === 82 && extraction.columnCount === 4 && extraction.rows.length === 82 && extraction.frequencyTotal >= 0 && extraction.frequencyTotal <= 1000 && extraction.frequencyWithinTrials, `${role} Inventory 提取不是可审计的 82x4 矩阵。`);
  requireCondition(run.graphicalAnalysis.fullRangeExtraction.frequencyTotal === 1000 && run.graphicalAnalysis.displayedRangeExtraction.frequencyTotal === 994 && run.forecasts[forecastReference]?.trialValues.length === 1000 && run.forecasts[forecastReference].trialValues.every(Number.isFinite) && run.cleanup.processExited && !run.cleanup.forcedTermination, `${role} Inventory 频数/逐试验/清理合同失败。`);
  requireCondition(run.graphicalAnalysis.screenshots.length === expectedViews.length, `${role} Inventory 截图数量不完整。`);
  if (role === 'repeat') requireCondition(run.repeatOf !== null && run.comparison?.status === 'matched' && run.comparison.sameSource && run.comparison.sameConfiguration && run.comparison.trialSequenceEqual && run.comparison.statisticsEqual && run.comparison.fullRangeExtractionEqual && run.comparison.displayedRangeExtractionEqual, 'Inventory A/B 重复证据未匹配。');
}
async function readScreenshot(run: Run, screenshot: Screenshot) {
  const bytes = readFileSync(resolve(screenshot.path));
  requireCondition(sha256(bytes) === screenshot.sha256 && bytes.length === screenshot.byteLength, `${run.captureRole} ${screenshot.name} 截图哈希不匹配。`);
  const metadata = await sharp(bytes).metadata();
  requireCondition(metadata.width === screenshot.pixelWidth && metadata.height === screenshot.pixelHeight && screenshot.pixelWidth === 654 && screenshot.pixelHeight === 457, `${run.captureRole} ${screenshot.name} 尺寸不符合实测 654x457。`);
  requireCondition(screenshot.captureMode === 'oracle-forecast-window-print-window' && screenshot.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT' && Number.isInteger(screenshot.processId) && screenshot.processId > 0, `${run.captureRole} ${screenshot.name} 不是受控 PrintWindow 证据。`);
  return bytes;
}
function differenceGeometry(left: Buffer, right: Buffer, width: number, height: number, channels: number) {
  const rows: number[] = []; const columns: number[] = [];
  for (let y = 0; y < height; y += 1) { let different = false; for (let x = 0; x < width * channels; x += 1) if (left[y * width * channels + x] !== right[y * width * channels + x]) { different = true; break; } if (different) rows.push(y); }
  for (let x = 0; x < width; x += 1) { let different = false; for (let y = 0; y < height && !different; y += 1) for (let channel = 0; channel < channels; channel += 1) if (left[(y * width + x) * channels + channel] !== right[(y * width + x) * channels + channel]) { different = true; break; } if (different) columns.push(x); }
  return { rows, columns };
}
function findStableChartContentTop(data: Buffer, width: number, height: number, channels: number, afterRow: number) {
  const bandLeft = Math.floor(width * 0.25); const bandRight = Math.ceil(width * 0.75);
  const hasHeaderInk = (row: number) => { for (let x = bandLeft; x < bandRight; x += 1) { const offset = (row * width + x) * channels; const red = data[offset] ?? 255; const green = data[offset + 1] ?? red; const blue = data[offset + 2] ?? red; if ((red < 110 && green < 110 && blue < 110) || (blue > red + 30 && blue > green + 20)) return true; } return false; };
  for (let row = Math.max(0, afterRow); row < height - 1; row += 1) if (!hasHeaderInk(row) && !hasHeaderInk(row + 1)) return row;
  throw new Error('Inventory 图形稳定内容边界无法实测确定。');
}
const baselineSource = readJson<Run>(baselinePath); const repeatSource = readJson<Run>(repeatPath); const baseline = baselineSource.value; const repeat = repeatSource.value;
validateRun(baseline, 'baseline'); validateRun(repeat, 'repeat');
requireCondition(repeat.repeatOf === baseline.evidenceId && baseline.source.workbookSha256 === repeat.source.workbookSha256 && JSON.stringify(baseline.runConfiguration) === JSON.stringify(repeat.runConfiguration), 'Inventory A/B 来源或配置不一致。');
const views: Record<string, unknown> = {}; const baselineScreenshots = new Map(baseline.graphicalAnalysis.screenshots.map((item) => [item.name, item])); const repeatScreenshots = new Map(repeat.graphicalAnalysis.screenshots.map((item) => [item.name, item])); mkdirSync(goldenDirectory, { recursive: true });
for (const name of expectedViews) {
  const left = baselineScreenshots.get(name); const right = repeatScreenshots.get(name); requireCondition(left !== undefined && right !== undefined, `Inventory 缺少截图：${name}。`);
  const [leftBytes, rightBytes] = await Promise.all([readScreenshot(baseline, left), readScreenshot(repeat, right)]); const leftRaw = await sharp(leftBytes).raw().toBuffer({ resolveWithObject: true }); const rightRaw = await sharp(rightBytes).raw().toBuffer({ resolveWithObject: true });
  requireCondition(leftRaw.info.width === rightRaw.info.width && leftRaw.info.height === rightRaw.info.height && leftRaw.info.channels === rightRaw.info.channels, `${name} A/B 像素形状不一致。`);
  const geometry = differenceGeometry(leftRaw.data, rightRaw.data, leftRaw.info.width, leftRaw.info.height, leftRaw.info.channels); const wholeWindowEqual = leftBytes.equals(rightBytes); const top = name.endsWith('-table') ? 0 : findStableChartContentTop(leftRaw.data, leftRaw.info.width, leftRaw.info.height, leftRaw.info.channels, geometry.rows.length ? Math.max(...geometry.rows) + 1 : 0); const crop = { left: 0, top, width: leftRaw.info.width, height: leftRaw.info.height - top }; const [leftCrop, rightCrop] = await Promise.all([sharp(leftBytes).extract(crop).png().toBuffer(), sharp(rightBytes).extract(crop).png().toBuffer()]);
  requireCondition(leftCrop.equals(rightCrop), `${name} A/B 语义裁剪后仍不稳定。`); const goldenPath = resolve(goldenDirectory, `${name}.png`); writeFileSync(goldenPath, leftCrop);
  views[name] = { sourceA: { path: left.path, sha256: left.sha256 }, sourceB: { path: right.path, sha256: right.sha256 }, measuredDifference: { rowRange: geometry.rows.length ? { minimum: Math.min(...geometry.rows), maximum: Math.max(...geometry.rows) } : null, rowCount: geometry.rows.length, columnRange: geometry.columns.length ? { minimum: Math.min(...geometry.columns), maximum: Math.max(...geometry.columns) } : null, columnCount: geometry.columns.length }, crop, goldenPath, croppedSha256A: sha256(leftCrop), croppedSha256B: sha256(rightCrop), croppedByteLengthA: leftCrop.length, croppedByteLengthB: rightCrop.length, wholeWindowEqual, stableContentEqual: true };
}
const artifact = { schemaVersion: '1.0.0', evidenceType: 'inventory-weeks-oracle-chart-content-golden', status: 'completed', generatedAt: new Date().toISOString(), sourceRuns: { baseline: { path: baselinePath, evidenceId: baseline.evidenceId, workbookSha256 }, repeat: { path: repeatPath, evidenceId: repeat.evidenceId, workbookSha256, repeatOf: repeat.repeatOf } }, source: { workbookSha256, forecastReference, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' }, window: { captureMode: 'oracle-forecast-window-print-window', captureApi: 'PrintWindow/PW_RENDERFULLCONTENT', measuredPixelWidth: 654, measuredPixelHeight: 457, wholeWindowEqual: false }, cropDerivation: { method: 'measured-unstable-rows-plus-clean-semantic-chart-boundary', noFixedInventoryCoordinatesAssumed: true, chartBoundary: 'first two consecutive rows after the measured diff band without central title/header ink', tableBoundary: 'full measured window because A/B bytes are identical' }, views, stableContentEqual: true, semantics: { excluded: '实测不稳定的窗口焦点/选择像素行', preserved: '稳定的 Oracle Forecast 图表或 Statistics/Percentiles 表内容', productModelReplay: false, productRunId: null, noOracleParityClaim: true } };
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8'); console.log(JSON.stringify({ status: artifact.status, outputPath, views: expectedViews.length, stableContentEqual: artifact.stableContentEqual }, null, 2));
