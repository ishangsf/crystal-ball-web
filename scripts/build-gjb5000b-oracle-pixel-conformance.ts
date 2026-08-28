import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { compareRgbaPixels, cropRgbaImage, decodePngRgba } from './lib/pngPixelComparison';

type ScreenshotEvidence = {
  name: string;
  path: string;
  sha256: string;
  byteLength: number;
  captureMode: string;
  captureApi: string;
  windowTitle: string;
  bounds: { left: number; top: number; width: number; height: number };
  dpi: number;
  pixelWidth: number;
  pixelHeight: number;
  processId: number;
};

type OracleWindowRun = {
  status: string;
  cleanup: {
    isolatedExcelProcessId: number;
    isolatedExcelProcessStartTime: string;
    isolatedExcelProcessStartTimeTicks: number;
    quitRequested: boolean;
    forcedTermination: boolean;
    processExited: boolean;
  };
  source: {
    crystalBallVersion: string;
    workbookSha256: string;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    percentileDirection: string;
    useSameRandomNumbers: boolean;
    precisionControl: boolean;
    runUserMacros: boolean;
    skipForecastTrialValues: boolean;
  };
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
    screenshots: ScreenshotEvidence[];
  };
};

const expectedNames = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
  'statistics-table',
  'percentiles-table',
] as const;
const chartNames = new Set<string>(expectedNames.slice(0, 5));
// Oracle 11.1.4323.0 Forecast window at 708×484/96 DPI. This region excludes
// Windows title/menu/status chrome while retaining the complete chart/table
// content frame. A dimension or DPI change fails the environment contract.
const contentBounds = { left: 16, top: 79, width: 674, height: 364 } as const;

const workspace = resolve('.');
const referenceArtifactPath = resolve(process.argv[2] ?? 'artifacts/gjb5000b-oracle-window-run-a.json');
const repeatArtifactPath = resolve(process.argv[3] ?? 'artifacts/gjb5000b-oracle-window-run-b.json');
const outputPath = resolve(process.argv[4] ?? 'artifacts/gjb5000b-oracle-pixel-conformance.json');

const sha256Bytes = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const readJson = <T>(path: string): { value: T; bytes: Buffer; sha256: string } => {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, bytes, sha256: sha256Bytes(bytes) };
};

function assertCondition(condition: unknown, diagnostic: string): asserts condition {
  if (!condition) throw new Error(diagnostic);
}

function assertFinitePositiveInteger(value: number, label: string): void {
  assertCondition(Number.isSafeInteger(value) && value > 0, `${label} 必须是正安全整数。`);
}

function resolveEvidencePng(path: string): string {
  const absolute = isAbsolute(path) ? resolve(path) : resolve(workspace, path);
  const workspaceRelative = relative(workspace, absolute);
  assertCondition(workspaceRelative !== '..' && !workspaceRelative.startsWith(`..${sep}`) && !isAbsolute(workspaceRelative), 'Oracle PNG 必须位于当前工作区。');
  assertCondition(extname(absolute).toLowerCase() === '.png', 'Oracle 像素证据必须是 PNG。');
  return absolute;
}

function validateRun(run: OracleWindowRun, label: string): Map<string, ScreenshotEvidence> {
  assertCondition(run.status === 'completed' && run.graphicalAnalysis.status === 'completed', `${label} Oracle 图形运行未完整完成。`);
  assertCondition(run.source.crystalBallVersion === '11.1.4323.0', `${label} Oracle 版本不符合当前黄金合同。`);
  assertCondition(run.source.sourceWorkbookModified === false, `${label} 错误修改了源工作簿。`);
  assertCondition(run.source.sourceWorkbookVbaExecuted === false, `${label} 错误执行了源工作簿 VBA。`);
  assertCondition(run.source.privatePayloadPersisted === false, `${label} 错误持久化了 Oracle 私有载荷。`);
  assertCondition(run.source.externalLinksUpdated === false && run.source.automationSecurity === 3, `${label} Excel 隔离安全配置不完整。`);
  assertCondition(run.runConfiguration.runUserMacros === false
    && typeof run.runConfiguration.skipForecastTrialValues === 'boolean', `${label} 图形刷新运行参数不符合合同。`);
  assertCondition(run.graphicalAnalysis.chartBins === 50, `${label} 图形分箱数不是 50。`);
  assertCondition(run.graphicalAnalysis.sourceWorkbookSaved === false && run.graphicalAnalysis.extractionWorkbookSaved === false, `${label} 图形运行错误保存了工作簿。`);
  assertFinitePositiveInteger(run.cleanup.isolatedExcelProcessId, `${label} cleanup.isolatedExcelProcessId`);
  assertCondition(Number.isFinite(run.cleanup.isolatedExcelProcessStartTimeTicks) && run.cleanup.isolatedExcelProcessStartTimeTicks > 0, `${label} cleanup 启动时间 ticks 无效。`);
  assertCondition(!Number.isNaN(Date.parse(run.cleanup.isolatedExcelProcessStartTime)), `${label} cleanup 启动时间无效。`);
  assertCondition(run.cleanup.quitRequested === true && run.cleanup.processExited === true, `${label} 隔离 Excel 未完成可审计清理。`);
  assertCondition(run.graphicalAnalysis.screenshots.length === expectedNames.length, `${label} 必须包含七类 Oracle 图形窗口。`);
  const screenshots = new Map(run.graphicalAnalysis.screenshots.map((screenshot) => [screenshot.name, screenshot]));
  assertCondition(screenshots.size === expectedNames.length && expectedNames.every((name) => screenshots.has(name)), `${label} Oracle 图形名称集合不完整或重复。`);
  for (const name of expectedNames) {
    const screenshot = screenshots.get(name)!;
    assertCondition(screenshot.captureMode === 'oracle-forecast-window-print-window', `${label}/${name} 不是窗口级 PrintWindow 捕获。`);
    assertCondition(screenshot.captureApi === 'PrintWindow/PW_RENDERFULLCONTENT', `${label}/${name} 捕获 API 谱系无效。`);
    assertCondition(/Crystal\s+Ball\s+Forecast|预测\s*[:：]/i.test(screenshot.windowTitle), `${label}/${name} 窗口标题不符合白名单。`);
    assertFinitePositiveInteger(screenshot.bounds.width, `${label}/${name} bounds.width`);
    assertFinitePositiveInteger(screenshot.bounds.height, `${label}/${name} bounds.height`);
    assertFinitePositiveInteger(screenshot.pixelWidth, `${label}/${name} pixelWidth`);
    assertFinitePositiveInteger(screenshot.pixelHeight, `${label}/${name} pixelHeight`);
    assertFinitePositiveInteger(screenshot.dpi, `${label}/${name} dpi`);
    assertFinitePositiveInteger(screenshot.processId, `${label}/${name} processId`);
    assertCondition(screenshot.pixelWidth === screenshot.bounds.width && screenshot.pixelHeight === screenshot.bounds.height, `${label}/${name} PNG 与窗口边界尺寸不一致。`);
    const pngPath = resolveEvidencePng(screenshot.path);
    const pngBytes = readFileSync(pngPath);
    assertCondition(pngBytes.length === screenshot.byteLength, `${label}/${name} PNG 字节长度与证据不一致。`);
    assertCondition(sha256Bytes(pngBytes) === screenshot.sha256.toUpperCase(), `${label}/${name} PNG SHA-256 与证据不一致。`);
    const decoded = decodePngRgba(pngBytes);
    assertCondition(decoded.width === screenshot.pixelWidth && decoded.height === screenshot.pixelHeight, `${label}/${name} PNG IHDR 与证据尺寸不一致。`);
  }
  return screenshots;
}

const referenceSource = readJson<OracleWindowRun>(referenceArtifactPath);
const repeatSource = readJson<OracleWindowRun>(repeatArtifactPath);
const referenceScreenshots = validateRun(referenceSource.value, '基准运行');
const repeatScreenshots = validateRun(repeatSource.value, '复验运行');
assertCondition(referenceSource.value.source.workbookSha256 === repeatSource.value.source.workbookSha256, '两次 Oracle 运行没有绑定同一输入工作簿 SHA-256。');
assertCondition(JSON.stringify(referenceSource.value.runConfiguration) === JSON.stringify(repeatSource.value.runConfiguration), '两次 Oracle 运行配置不一致。');

const comparisons = expectedNames.map((name) => {
  const reference = referenceScreenshots.get(name)!;
  const repeat = repeatScreenshots.get(name)!;
  const referencePng = decodePngRgba(readFileSync(resolveEvidencePng(reference.path)));
  const repeatPng = decodePngRgba(readFileSync(resolveEvidencePng(repeat.path)));
  const environmentMatched = reference.windowTitle === repeat.windowTitle
    && reference.bounds.width === repeat.bounds.width
    && reference.bounds.height === repeat.bounds.height
    && reference.dpi === repeat.dpi
    && reference.pixelWidth === repeat.pixelWidth
    && reference.pixelHeight === repeat.pixelHeight
    && reference.captureMode === repeat.captureMode
    && reference.captureApi === repeat.captureApi;
  return {
    name,
    environmentMatched,
    reference: {
      sha256: reference.sha256,
      byteLength: reference.byteLength,
      windowTitle: reference.windowTitle,
      bounds: reference.bounds,
      dpi: reference.dpi,
      pixelWidth: reference.pixelWidth,
      pixelHeight: reference.pixelHeight,
      processId: reference.processId,
    },
    repeat: {
      sha256: repeat.sha256,
      byteLength: repeat.byteLength,
      windowTitle: repeat.windowTitle,
      bounds: repeat.bounds,
      dpi: repeat.dpi,
      pixelWidth: repeat.pixelWidth,
      pixelHeight: repeat.pixelHeight,
      processId: repeat.processId,
    },
    fullWindowPixels: compareRgbaPixels(referencePng, repeatPng),
    contentBounds,
    contentPixels: compareRgbaPixels(
      cropRgbaImage(referencePng, contentBounds),
      cropRgbaImage(repeatPng, contentBounds),
    ),
  };
});

const oracleWindowEnvironmentStable = comparisons.every((comparison) => comparison.environmentMatched);
const oracleFullWindowPixelsRepeatable = comparisons.every((comparison) => comparison.fullWindowPixels.status === 'matched');
const oracleChartCanvasPixelsRepeatable = comparisons
  .filter((comparison) => chartNames.has(comparison.name))
  .every((comparison) => comparison.contentPixels.status === 'matched');
const oracleAnalysisTablePixelsRepeatable = comparisons
  .filter((comparison) => !chartNames.has(comparison.name))
  .every((comparison) => comparison.contentPixels.status === 'matched');
const oracleChartCanvasPixelGoldenAvailable = oracleWindowEnvironmentStable && oracleChartCanvasPixelsRepeatable;
const oracleAnalysisTablePixelGoldenAvailable = oracleWindowEnvironmentStable && oracleAnalysisTablePixelsRepeatable;
const oraclePixelGoldenAvailable = oracleChartCanvasPixelGoldenAvailable && oracleAnalysisTablePixelGoldenAvailable;
const artifact = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-oracle-window-pixel-conformance',
  status: oraclePixelGoldenAvailable
    ? 'oracle-window-pixel-baseline-repeatable'
    : oracleChartCanvasPixelGoldenAvailable ? 'oracle-chart-canvas-pixel-baseline-repeatable' : 'oracle-window-pixel-baseline-different',
  generatedAt: new Date().toISOString(),
  sources: {
    reference: { path: referenceArtifactPath, sha256: referenceSource.sha256 },
    repeat: { path: repeatArtifactPath, sha256: repeatSource.sha256 },
    workbookSha256: referenceSource.value.source.workbookSha256,
    oracleVersion: referenceSource.value.source.crystalBallVersion,
  },
  runConfiguration: referenceSource.value.runConfiguration,
  comparisons,
  runtimeDependency: {
    oracleRequiredByProduction: false,
    oracleRequiredToReplayCommittedEvidence: false,
    oracleRequiredToRegenerateGoldenEvidence: true,
  },
  acceptance: {
    oracleWindowCaptureContractValid: true,
    oracleWindowEnvironmentStable,
    oracleFullWindowPixelsRepeatable,
    oracleChartCanvasPixelsRepeatable,
    oracleAnalysisTablePixelsRepeatable,
    oracleChartCanvasPixelGoldenAvailable,
    oracleAnalysisTablePixelGoldenAvailable,
    oraclePixelGoldenAvailable,
    productSameSequencePixelEvidenceAvailable: false,
    strictCrossRendererPixelParity: false,
  },
  diagnostics: [
    oracleChartCanvasPixelGoldenAvailable
      ? '两次隔离 Oracle Forecast 运行的五类图形内容区在固定尺寸与 DPI 下 RGBA 像素逐值一致，可作为 Oracle 图形画布像素黄金。'
      : '两次 Oracle Forecast 图形内容区的环境或 RGBA 像素不一致，拒绝生成 Oracle 图形画布像素黄金。',
    oracleAnalysisTablePixelGoldenAvailable
      ? '统计量与百分位表内容区像素可重复。'
      : '统计量或百分位表包含瞬态选中装饰差异，分析表像素黄金保持不可用；数值继续由公共数据提取合同验证。',
    oracleFullWindowPixelsRepeatable
      ? 'Oracle Forecast 整窗像素可重复。'
      : 'Windows 标题栏、菜单或焦点状态导致整窗像素不可重复，因此整窗截图不得作为严格像素黄金。',
    'Oracle 窗口自身可重复不代表产品与 Oracle 跨渲染器逐像素一致；产品必须使用同一 Oracle external-sequence、固定字体/DPI/画布并单独采集后才能比较。',
  ],
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, acceptance: artifact.acceptance }, null, 2)}\n`);
