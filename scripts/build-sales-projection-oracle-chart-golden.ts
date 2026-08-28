import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const baselinePath = resolve(root, 'artifacts/crystal-ball-sales-projection-graphical-reference-a.json');
const repeatPath = resolve(root, 'artifacts/crystal-ball-sales-projection-graphical-reference-b.json');
const outputPath = resolve(root, 'artifacts/sales-projection-oracle-chart-golden.json');
const goldenDirectory = resolve(root, 'artifacts/crystal-ball-sales-projection-native-charts/golden');
const expectedForecastReference = 'Model!F15';
const expectedEvidenceId = 'EX-SALES-PROJECTION-GFX-BASELINE-MODEL-F15-1000-SEED-999-BELOW';
const expectedRepeatEvidenceId = 'EX-SALES-PROJECTION-GFX-REPEAT-MODEL-F15-1000-SEED-999-BELOW';
const expectedRunConfiguration = {
  trials: 1000,
  seed: 999,
  useSameRandomNumbers: true,
  samplingMethod: 'monte-carlo',
  percentileDirection: 'below',
  runUserMacros: false,
  precisionControl: false,
} as const;
const expectedViews = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];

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

type Row = { rowOffset: number; values: unknown[] };
type Extraction = { status: string; rowCount: number; columnCount: number; frequencyTotal: number; frequencyWithinTrials: boolean; rows: Row[] };
type RunArtifact = {
  status: string;
  evidenceId: string;
  captureRole: string;
  repeatOf: string | null;
  source: { workbookSha256: string; workbookReadOnly: boolean; sourceWorkbookSaved: boolean; sourceWorkbookVbaExecuted: boolean; automationSecurity: number };
  forecast: { reference: string };
  runConfiguration: typeof expectedRunConfiguration;
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: { status: string; fullRangeExtraction: Extraction; displayedRangeExtraction: Extraction; screenshots: Screenshot[] };
  cleanup: { processExited: boolean };
};

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function readRun(path: string): RunArtifact {
  return JSON.parse(readFileSync(path, 'utf8')) as RunArtifact;
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function validateRun(run: RunArtifact, role: 'baseline' | 'repeat') {
  requireCondition(run.status === 'completed', `${role} Sales Projection artifact 必须为 completed。`);
  requireCondition(run.evidenceId === (role === 'baseline' ? expectedEvidenceId : expectedRepeatEvidenceId), `${role} evidenceId 不符合 Sales Projection 合同。`);
  requireCondition(run.captureRole === role, `${role} captureRole 不符合合同。`);
  requireCondition(run.source.workbookSha256.length === 64, `${role} 缺少源工作簿 SHA-256。`);
  requireCondition(run.source.workbookReadOnly && !run.source.sourceWorkbookSaved && !run.source.sourceWorkbookVbaExecuted && run.source.automationSecurity === 3, `${role} 只读/VBA/安全级别合同失败。`);
  requireCondition(run.forecast.reference === expectedForecastReference, `${role} Forecast 引用不是 Model!F15。`);
  requireCondition(JSON.stringify(run.runConfiguration) === JSON.stringify(expectedRunConfiguration), `${role} 运行配置不是 1000/999/Monte Carlo/same-randoms/below。`);
  requireCondition(run.graphicalAnalysis.status === 'completed' && run.graphicalAnalysis.fullRangeExtraction.status === 'completed' && run.graphicalAnalysis.displayedRangeExtraction.status === 'completed', `${role} 图形提取未完成。`);
  for (const extraction of [run.graphicalAnalysis.fullRangeExtraction, run.graphicalAnalysis.displayedRangeExtraction]) {
    requireCondition(extraction.rowCount === 82 && extraction.columnCount === 37 && extraction.rows.length === 82, `${role} 多 Forecast 提取必须是 82x37。`);
    requireCondition(extraction.frequencyWithinTrials && extraction.frequencyTotal >= 0 && extraction.frequencyTotal <= 1000, `${role} 提取频数超出试验数。`);
  }
  const values = run.forecasts[expectedForecastReference]?.trialValues;
  requireCondition(values?.length === 1000 && values.every(Number.isFinite), `${role} 缺少 1000 条有限 Forecast 序列。`);
  requireCondition(run.graphicalAnalysis.screenshots.length === expectedViews.length, `${role} 必须有 7 张截图。`);
  requireCondition(run.cleanup.processExited === true, `${role} 隔离 Excel 进程未退出。`);
  if (role === 'repeat') requireCondition(run.repeatOf === expectedEvidenceId, 'Sales repeat 未绑定 baseline evidenceId。');
}

function screenshotMap(run: RunArtifact) {
  const map = new Map(run.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  requireCondition(map.size === expectedViews.length && expectedViews.every((name) => map.has(name)), `${run.captureRole} 截图名称不完整。`);
  return map;
}

async function readScreenshot(run: RunArtifact, screenshot: Screenshot) {
  const path = resolve(root, screenshot.path);
  const bytes = readFileSync(path);
  requireCondition(sha256(bytes) === screenshot.sha256, `${run.captureRole} ${screenshot.name} 源截图 SHA-256 不匹配。`);
  const metadata = await sharp(bytes).metadata();
  requireCondition(metadata.width === screenshot.pixelWidth && metadata.height === screenshot.pixelHeight, `${run.captureRole} ${screenshot.name} artifact 尺寸与 PNG 不一致。`);
  requireCondition(screenshot.captureMode === 'oracle-forecast-window-print-window' && screenshot.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT', `${run.captureRole} ${screenshot.name} 不是 PrintWindow 证据。`);
  requireCondition(screenshot.pixelWidth === 708 && screenshot.pixelHeight === 483, `${run.captureRole} ${screenshot.name} 必须绑定实测 708x483 窗口。`);
  requireCondition(Number.isInteger(screenshot.processId) && screenshot.processId > 0, `${run.captureRole} ${screenshot.name} 缺少有效进程身份。`);
  return { bytes, path };
}

function differenceGeometry(left: Buffer, right: Buffer, width: number, height: number, channels: number) {
  const rows: number[] = [];
  const columns: number[] = [];
  for (let y = 0; y < height; y += 1) {
    let differences = 0;
    for (let x = 0; x < width * channels; x += 1) if (left[y * width * channels + x] !== right[y * width * channels + x]) differences += 1;
    if (differences > 0) rows.push(y);
  }
  for (let x = 0; x < width; x += 1) {
    let differences = 0;
    for (let y = 0; y < height; y += 1) for (let channel = 0; channel < channels; channel += 1) if (left[(y * width + x) * channels + channel] !== right[(y * width + x) * channels + channel]) differences += 1;
    if (differences > 0) columns.push(x);
  }
  return { rows, columns };
}

function findStableChartContentTop(data: Buffer, width: number, height: number, channels: number, afterRow: number) {
  // The two Sales captures differ inside the Forecast title/header band. Find
  // the first row after that band whose central title area has no dark/colored
  // glyphs for two consecutive rows; this keeps the measured plot surface and
  // avoids baking a window-coordinate crop into the evidence contract.
  const bandLeft = Math.floor(width * 0.25);
  const bandRight = Math.ceil(width * 0.75);
  const hasHeaderInk = (row: number) => {
    for (let x = bandLeft; x < bandRight; x += 1) {
      const offset = (row * width + x) * channels;
      const red = data[offset] ?? 255;
      const green = data[offset + 1] ?? red;
      const blue = data[offset + 2] ?? red;
      if ((red < 110 && green < 110 && blue < 110) || (blue > red + 30 && blue > green + 20)) return true;
    }
    return false;
  };
  for (let row = Math.max(0, afterRow); row < height - 1; row += 1) {
    if (!hasHeaderInk(row) && !hasHeaderInk(row + 1)) return row;
  }
  throw new Error('Sales 图形稳定内容边界无法从截图实测确定。');
}

async function main() {
  const baseline = readRun(baselinePath);
  const repeat = readRun(repeatPath);
  validateRun(baseline, 'baseline');
  validateRun(repeat, 'repeat');
  requireCondition(baseline.source.workbookSha256 === repeat.source.workbookSha256, 'Sales A/B 未绑定同一源工作簿。');
  requireCondition(JSON.stringify(baseline.runConfiguration) === JSON.stringify(repeat.runConfiguration), 'Sales A/B 运行配置不一致。');
  requireCondition(JSON.stringify(baseline.forecasts[expectedForecastReference]?.trialValues) === JSON.stringify(repeat.forecasts[expectedForecastReference]?.trialValues), 'Sales A/B 逐试验序列不一致。');
  const baselineScreenshots = screenshotMap(baseline);
  const repeatScreenshots = screenshotMap(repeat);
  mkdirSync(goldenDirectory, { recursive: true });
  const views: Record<string, unknown> = {};
  let anyWholeDifference = false;
  for (const name of expectedViews) {
    const baselineScreenshot = baselineScreenshots.get(name)!;
    const repeatScreenshot = repeatScreenshots.get(name)!;
    const [{ bytes: baselineBytes, path: baselineImagePath }, { bytes: repeatBytes, path: repeatImagePath }] = await Promise.all([
      readScreenshot(baseline, baselineScreenshot),
      readScreenshot(repeat, repeatScreenshot),
    ]);
    const [baselineRaw, repeatRaw] = await Promise.all([
      sharp(baselineBytes).raw().toBuffer({ resolveWithObject: true }),
      sharp(repeatBytes).raw().toBuffer({ resolveWithObject: true }),
    ]);
    requireCondition(baselineRaw.info.width === repeatRaw.info.width && baselineRaw.info.height === repeatRaw.info.height && baselineRaw.info.channels === repeatRaw.info.channels, `${name} A/B 原始像素形状不一致。`);
    const geometry = differenceGeometry(baselineRaw.data, repeatRaw.data, baselineRaw.info.width, baselineRaw.info.height, baselineRaw.info.channels);
    const wholeWindowEqual = baselineBytes.equals(repeatBytes);
    anyWholeDifference ||= !wholeWindowEqual;
    // Derive the crop from the measured unstable rows and the first clean
    // semantic chart-content row. Tables are byte-identical and retain their
    // complete measured surface.
    const top = name.endsWith('-table')
      ? 0
      : findStableChartContentTop(baselineRaw.data, baselineRaw.info.width, baselineRaw.info.height, baselineRaw.info.channels, geometry.rows.length === 0 ? 0 : Math.max(...geometry.rows) + 1);
    requireCondition(top < baselineRaw.info.height, `${name} 不稳定区域覆盖整个窗口，拒绝生成黄金。`);
    const crop = { left: 0, top, width: baselineRaw.info.width, height: baselineRaw.info.height - top };
    const [baselineCrop, repeatCrop] = await Promise.all([
      sharp(baselineBytes).extract(crop).png().toBuffer(),
      sharp(repeatBytes).extract(crop).png().toBuffer(),
    ]);
    const stableContentEqual = baselineCrop.equals(repeatCrop);
    requireCondition(stableContentEqual, `${name} 实测裁剪后仍不稳定，拒绝生成黄金。`);
    const goldenPath = resolve(goldenDirectory, `${name}.png`);
    writeFileSync(goldenPath, baselineCrop);
    views[name] = {
      sourceA: { path: baselineImagePath, sha256: baselineScreenshot.sha256 },
      sourceB: { path: repeatImagePath, sha256: repeatScreenshot.sha256 },
      measuredDifference: { rowRange: geometry.rows.length ? { minimum: Math.min(...geometry.rows), maximum: Math.max(...geometry.rows) } : null, rowCount: geometry.rows.length, columnRange: geometry.columns.length ? { minimum: Math.min(...geometry.columns), maximum: Math.max(...geometry.columns) } : null, columnCount: geometry.columns.length },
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
  const artifact = {
    schemaVersion: '1.0.0',
    evidenceType: 'sales-projection-oracle-chart-content-golden',
    status: 'completed',
    generatedAt: new Date().toISOString(),
    sourceRuns: { baseline: { path: baselinePath, evidenceId: baseline.evidenceId, workbookSha256: baseline.source.workbookSha256 }, repeat: { path: repeatPath, evidenceId: repeat.evidenceId, workbookSha256: repeat.source.workbookSha256, repeatOf: repeat.repeatOf } },
    source: { workbookSha256: baseline.source.workbookSha256, forecastReference: expectedForecastReference, trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
    window: { captureMode: 'oracle-forecast-window-print-window', captureApi: 'PrintWindow/PW_RENDERFULLCONTENT', measuredPixelWidth: 708, measuredPixelHeight: 483, wholeWindowEqual: anyWholeDifference ? false : true },
    cropDerivation: { method: 'measured-unstable-rows-plus-clean-semantic-chart-boundary', noFixedSalesCoordinatesAssumed: true, preservesMeasuredStableContent: true, chartBoundary: 'first two consecutive rows after the measured diff band without central title/header ink', tableBoundary: 'full measured window because A/B bytes are identical' },
    views,
    stableContentEqual: true,
    semantics: { excluded: 'A/B 实测不稳定的焦点/选择像素行（若存在）', preserved: '实测稳定的 Oracle Forecast 图表或统计/分位数表内容', productModelReplay: false, productRunId: null, noOracleParityClaim: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: artifact.status, outputPath, goldenDirectory, views: expectedViews.length, stableContentEqual: artifact.stableContentEqual, wholeWindowEqual: artifact.window.wholeWindowEqual }, null, 2));
}

await main();
