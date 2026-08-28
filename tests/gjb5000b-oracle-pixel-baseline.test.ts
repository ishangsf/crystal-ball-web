import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  compareRgbaPixels,
  cropRgbaImage,
  decodePngRgba,
  type RgbaImage,
} from '../scripts/lib/pngPixelComparison';

const graphicalPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-gfx-run.json', import.meta.url));
const conformancePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-graphical-conformance.json', import.meta.url));
const windowRunAPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-a.json', import.meta.url));
const windowRunBPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-b.json', import.meta.url));
const pixelConformancePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-pixel-conformance.json', import.meta.url));

type WindowBounds = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
};

type ScreenshotEvidence = {
  name: string;
  path: string;
  sha256: string;
  byteLength: number;
  source: string;
  captureMode?: string;
  captureApi?: string;
  windowTitle?: string;
  bounds?: WindowBounds;
  dpi?: number;
  pixelWidth?: number;
  pixelHeight?: number;
  processId?: number;
};

type GraphicalArtifact = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  graphicalAnalysis: { screenshots: ScreenshotEvidence[] };
};

type ConformanceArtifact = {
  sources: { oracleGfx: { path: string; sha256: string } };
  acceptance: {
    oracleDisplayedBinGoldenAvailable: boolean;
    oracleSvgGoldenAvailable: boolean;
    strictPixelParity: boolean;
  };
};

type WindowRunArtifact = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  source: {
    crystalBallVersion: string;
    workbookPath?: string;
    workbookSha256: string;
    disposableDerivedWorkbook: boolean;
    workbookReadOnly: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  runConfiguration: Record<string, unknown>;
  cleanup: {
    isolatedExcelProcessId: number;
    isolatedExcelProcessStartTime: string;
    isolatedExcelProcessStartTimeTicks: number;
    quitRequested: boolean;
    forcedTermination: boolean;
    processExited: boolean;
  };
  graphicalAnalysis: {
    status: string;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
    screenshots: ScreenshotEvidence[];
  };
};

type PixelMetrics = {
  status: string;
  width: number;
  height: number;
  pixelCount: number;
  differingPixels: number;
  exactPixelRatio: number;
  meanAbsoluteChannelError: number;
  rootMeanSquareChannelError: number;
  maximumChannelError: number;
};

type PixelConformanceArtifact = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  sources: {
    reference: { path: string; sha256: string };
    repeat: { path: string; sha256: string };
    workbookSha256: string;
    oracleVersion: string;
  };
  runConfiguration: Record<string, unknown>;
  comparisons: Array<{
    name: string;
    environmentMatched: boolean;
    reference: ScreenshotEvidence;
    repeat: ScreenshotEvidence;
    fullWindowPixels: PixelMetrics;
    contentBounds: { left: number; top: number; width: number; height: number };
    contentPixels: PixelMetrics;
  }>;
  acceptance: {
    oracleWindowCaptureContractValid: boolean;
    oracleWindowEnvironmentStable: boolean;
    oracleFullWindowPixelsRepeatable: boolean;
    oracleChartCanvasPixelsRepeatable: boolean;
    oracleAnalysisTablePixelsRepeatable: boolean;
    oracleChartCanvasPixelGoldenAvailable: boolean;
    oracleAnalysisTablePixelGoldenAvailable: boolean;
    oraclePixelGoldenAvailable: boolean;
    productSameSequencePixelEvidenceAvailable: boolean;
    strictCrossRendererPixelParity: boolean;
  };
};

const graphical = JSON.parse(readFileSync(graphicalPath, 'utf8')) as GraphicalArtifact;
const conformance = JSON.parse(readFileSync(conformancePath, 'utf8')) as ConformanceArtifact;
const windowRunA = JSON.parse(readFileSync(windowRunAPath, 'utf8')) as WindowRunArtifact;
const windowRunB = JSON.parse(readFileSync(windowRunBPath, 'utf8')) as WindowRunArtifact;
const pixelConformance = JSON.parse(readFileSync(pixelConformancePath, 'utf8')) as PixelConformanceArtifact;
const expectedNames = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
  'statistics-table',
  'percentiles-table',
] as const;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
let frequencyColumn: RgbaImage;
let frequencyArea: RgbaImage;

function sha256(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

const expectedWindowRunConfiguration = {
  trials: 1000,
  seed: 999,
  useSameRandomNumbers: true,
  samplingMethod: 'monte-carlo',
  latinHypercubeSampleSize: null,
  percentileDirection: 'below',
  precisionControl: false,
  runUserMacros: false,
  skipForecastTrialValues: false,
} as const;

describe('GJB 5000B Oracle Forecast 窗口 PNG 基线边界', () => {
  beforeAll(() => {
    const byName = Object.fromEntries(graphical.graphicalAnalysis.screenshots.map((item) => [item.name, item]));
    frequencyColumn = decodePngRgba(readFileSync(byName['frequency-column']!.path));
    frequencyArea = decodePngRgba(readFileSync(byName['frequency-area']!.path));
  });

  it('七类 PNG 的名称、签名、长度和 SHA 均绑定 artifact，不能用未登记图片替换', () => {
    expect(graphical).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-public-devkit-run',
      status: 'completed',
    });
    expect(graphical.graphicalAnalysis.screenshots.map((item) => item.name)).toEqual(expectedNames);
    expect(conformance.sources.oracleGfx).toEqual({
      path: windowRunAPath,
      sha256: sha256(readFileSync(windowRunAPath)),
    });

    for (const screenshot of graphical.graphicalAnalysis.screenshots) {
      expect(existsSync(screenshot.path), screenshot.name).toBe(true);
      const png = readFileSync(screenshot.path);
      expect(png.subarray(0, pngSignature.length), screenshot.name).toEqual(pngSignature);
      expect(png.subarray(12, 16).toString('ascii'), screenshot.name).toBe('IHDR');
      expect(png).toHaveLength(screenshot.byteLength);
      expect(sha256(png).toUpperCase()).toBe(screenshot.sha256.toUpperCase());
      expect(screenshot.source).toMatch(/Oracle Crystal Ball forecast window/i);
    }
  });

  it('窗口裁剪元数据完整时绑定 PNG 尺寸；缺失时 strict pixel parity 必须保持 false', () => {
    const hasAnyCaptureMetadata = (item: ScreenshotEvidence) => item.captureMode !== undefined
      || item.captureApi !== undefined || item.windowTitle !== undefined || item.bounds !== undefined || item.dpi !== undefined
      || item.pixelWidth !== undefined || item.pixelHeight !== undefined || item.processId !== undefined;
    const hasCompleteCaptureMetadata = (item: ScreenshotEvidence) => item.captureMode !== undefined
      && item.captureApi !== undefined && item.windowTitle !== undefined && item.bounds !== undefined && item.dpi !== undefined
      && item.pixelWidth !== undefined && item.pixelHeight !== undefined && item.processId !== undefined;
    const withAnyMetadata = graphical.graphicalAnalysis.screenshots.filter(hasAnyCaptureMetadata);
    const complete = graphical.graphicalAnalysis.screenshots.filter(hasCompleteCaptureMetadata);

    if (complete.length === graphical.graphicalAnalysis.screenshots.length) {
      for (const screenshot of complete) {
        const png = readFileSync(screenshot.path);
        expect(screenshot.captureMode).toBe('oracle-forecast-window-print-window');
        expect(screenshot.captureApi).toBe('PrintWindow/PW_RENDERFULLCONTENT');
        expect(screenshot.windowTitle).toMatch(/Forecast|预测|Crystal Ball/i);
        expect(finitePositive(screenshot.dpi)).toBe(true);
        expect(finitePositive(screenshot.pixelWidth)).toBe(true);
        expect(finitePositive(screenshot.pixelHeight)).toBe(true);
        expect(finitePositive(screenshot.processId)).toBe(true);
        expect(screenshot.pixelWidth).toBe(png.readUInt32BE(16));
        expect(screenshot.pixelHeight).toBe(png.readUInt32BE(20));
        const boundsWidth = screenshot.bounds!.width
          ?? (screenshot.bounds!.right !== undefined && screenshot.bounds!.left !== undefined
            ? screenshot.bounds!.right - screenshot.bounds!.left : undefined);
        const boundsHeight = screenshot.bounds!.height
          ?? (screenshot.bounds!.bottom !== undefined && screenshot.bounds!.top !== undefined
            ? screenshot.bounds!.bottom - screenshot.bounds!.top : undefined);
        expect(finitePositive(boundsWidth)).toBe(true);
        expect(finitePositive(boundsHeight)).toBe(true);
        expect(boundsWidth).toBe(screenshot.pixelWidth);
        expect(boundsHeight).toBe(screenshot.pixelHeight);
      }
    } else {
      expect(withAnyMetadata).toHaveLength(0);
      expect(complete).toHaveLength(0);
    }

    expect(conformance.acceptance).toMatchObject({
      oracleDisplayedBinGoldenAvailable: true,
      oracleSvgGoldenAvailable: false,
      strictPixelParity: false,
    });
  });

  it('两次独立窗口运行绑定相同输入、运行配置和安全清理审计，但使用不同的隔离 Excel PID', () => {
    for (const run of [windowRunA, windowRunB]) {
      expect(run).toMatchObject({
        schemaVersion: '1.0.0',
        evidenceType: 'gjb5000b-oracle-public-devkit-run',
        status: 'completed',
        source: {
          crystalBallVersion: '11.1.4323.0',
          workbookSha256: pixelConformance.sources.workbookSha256,
          disposableDerivedWorkbook: true,
          workbookReadOnly: false,
          sourceWorkbookModified: false,
          sourceWorkbookVbaExecuted: false,
          privatePayloadPersisted: false,
          automationSecurity: 3,
          externalLinksUpdated: false,
        },
        runConfiguration: expectedWindowRunConfiguration,
        graphicalAnalysis: {
          status: 'completed',
          sourceWorkbookSaved: false,
          extractionWorkbookSaved: false,
        },
      });
      expect(run.runConfiguration).toEqual(expectedWindowRunConfiguration);
      expect(run.cleanup).toMatchObject({ quitRequested: true, processExited: true });
      expect(typeof run.cleanup.forcedTermination).toBe('boolean');
      expect(finitePositive(run.cleanup.isolatedExcelProcessId)).toBe(true);
      expect(Number.isFinite(Date.parse(run.cleanup.isolatedExcelProcessStartTime))).toBe(true);
      expect(finitePositive(run.cleanup.isolatedExcelProcessStartTimeTicks)).toBe(true);
    }

    expect(windowRunA.source).toMatchObject({
      crystalBallVersion: windowRunB.source.crystalBallVersion,
      workbookSha256: windowRunB.source.workbookSha256,
      disposableDerivedWorkbook: windowRunB.source.disposableDerivedWorkbook,
      workbookReadOnly: windowRunB.source.workbookReadOnly,
      sourceWorkbookModified: windowRunB.source.sourceWorkbookModified,
      sourceWorkbookVbaExecuted: windowRunB.source.sourceWorkbookVbaExecuted,
      privatePayloadPersisted: windowRunB.source.privatePayloadPersisted,
      automationSecurity: windowRunB.source.automationSecurity,
      externalLinksUpdated: windowRunB.source.externalLinksUpdated,
    });
    expect(windowRunA.source.workbookPath).not.toBe(windowRunB.source.workbookPath);
    expect(windowRunA.runConfiguration).toEqual(windowRunB.runConfiguration);
    expect(windowRunA.cleanup.isolatedExcelProcessId).not.toBe(windowRunB.cleanup.isolatedExcelProcessId);
    expect(windowRunA.cleanup.isolatedExcelProcessStartTime).not.toBe(windowRunB.cleanup.isolatedExcelProcessStartTime);
    expect(pixelConformance.runConfiguration).toEqual(expectedWindowRunConfiguration);
  });

  it('两次运行的七类 PrintWindow PNG 均绑定 708×484、96 DPI、exact PID 和文件 SHA', () => {
    for (const run of [windowRunA, windowRunB]) {
      expect(run.graphicalAnalysis.screenshots.map((item) => item.name)).toEqual(expectedNames);
      for (const screenshot of run.graphicalAnalysis.screenshots) {
        expect(screenshot).toMatchObject({
          source: 'Oracle Crystal Ball forecast window screen capture',
          captureMode: 'oracle-forecast-window-print-window',
          captureApi: 'PrintWindow/PW_RENDERFULLCONTENT',
          windowTitle: '预测: 需求评审缺陷密度',
          bounds: expect.objectContaining({ width: 708, height: 484 }),
          dpi: 96,
          pixelWidth: 708,
          pixelHeight: 484,
          processId: run.cleanup.isolatedExcelProcessId,
        });
        expect(existsSync(screenshot.path), `${screenshot.name} PNG`).toBe(true);
        const png = readFileSync(screenshot.path);
        expect(png.subarray(0, pngSignature.length), screenshot.name).toEqual(pngSignature);
        expect(png).toHaveLength(screenshot.byteLength);
        expect(png.readUInt32BE(16)).toBe(708);
        expect(png.readUInt32BE(20)).toBe(484);
        expect(sha256(png).toUpperCase()).toBe(screenshot.sha256.toUpperCase());
      }
    }

    for (let index = 0; index < expectedNames.length; index += 1) {
      const reference = windowRunA.graphicalAnalysis.screenshots[index]!;
      const repeat = windowRunB.graphicalAnalysis.screenshots[index]!;
      expect(repeat.name).toBe(reference.name);
      expect(repeat.windowTitle).toBe(reference.windowTitle);
      expect(repeat.dpi).toBe(reference.dpi);
      expect(repeat.pixelWidth).toBe(reference.pixelWidth);
      expect(repeat.pixelHeight).toBe(reference.pixelHeight);
      expect(repeat.captureMode).toBe(reference.captureMode);
      expect(repeat.captureApi).toBe(reference.captureApi);
      expect(repeat.bounds).toMatchObject({ width: reference.bounds?.width, height: reference.bounds?.height });
      expect(repeat.sha256).toMatch(/^[0-9A-F]{64}$/i);
      expect(repeat.byteLength).toBeGreaterThan(0);
      expect(reference.processId).not.toBe(repeat.processId);
    }
  });

  it('新像素 conformance 绑定双运行 SHA，七类整窗与内容区逐像素一致，但不升级产品跨渲染器 parity', () => {
    expect(pixelConformance).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-window-pixel-conformance',
      status: 'oracle-window-pixel-baseline-repeatable',
      sources: {
        reference: { path: windowRunAPath, sha256: sha256(readFileSync(windowRunAPath)).toUpperCase() },
        repeat: { path: windowRunBPath, sha256: sha256(readFileSync(windowRunBPath)).toUpperCase() },
        workbookSha256: windowRunA.source.workbookSha256,
        oracleVersion: windowRunA.source.crystalBallVersion,
      },
    });
    expect(pixelConformance.comparisons.map((item) => item.name)).toEqual(expectedNames);

    const exactMetrics = (width: number, height: number) => ({
      status: 'matched',
      width,
      height,
      pixelCount: width * height,
      differingPixels: 0,
      exactPixelRatio: 1,
      meanAbsoluteChannelError: 0,
      rootMeanSquareChannelError: 0,
      maximumChannelError: 0,
    });
    const finiteDifferentMetrics = (metrics: PixelMetrics, width: number, height: number) => {
      expect(metrics.status).toBe('different');
      expect(metrics.width).toBe(width);
      expect(metrics.height).toBe(height);
      expect(metrics.pixelCount).toBe(width * height);
      expect(metrics.differingPixels).toBeGreaterThan(0);
      expect(metrics.exactPixelRatio).toBeGreaterThanOrEqual(0);
      expect(metrics.exactPixelRatio).toBeLessThan(1);
      expect(Number.isFinite(metrics.meanAbsoluteChannelError)).toBe(true);
      expect(Number.isFinite(metrics.rootMeanSquareChannelError)).toBe(true);
      expect(Number.isFinite(metrics.maximumChannelError)).toBe(true);
    };
    for (const comparison of pixelConformance.comparisons) {
      const reference = windowRunA.graphicalAnalysis.screenshots.find((item) => item.name === comparison.name)!;
      const repeat = windowRunB.graphicalAnalysis.screenshots.find((item) => item.name === comparison.name)!;
      expect(comparison.environmentMatched).toBe(true);
      expect(comparison.reference).toMatchObject({
        sha256: reference.sha256,
        byteLength: reference.byteLength,
        processId: windowRunA.cleanup.isolatedExcelProcessId,
      });
      expect(comparison.repeat).toMatchObject({
        sha256: repeat.sha256,
        byteLength: repeat.byteLength,
        processId: windowRunB.cleanup.isolatedExcelProcessId,
      });
      const referenceImage = decodePngRgba(readFileSync(reference.path));
      const repeatImage = decodePngRgba(readFileSync(repeat.path));
      expect(compareRgbaPixels(referenceImage, repeatImage)).toEqual(comparison.fullWindowPixels);
      finiteDifferentMetrics(comparison.fullWindowPixels, 708, 484);
      expect(comparison.contentBounds).toEqual({ left: 16, top: 79, width: 674, height: 364 });
      const referenceContent = cropRgbaImage(referenceImage, comparison.contentBounds);
      const repeatContent = cropRgbaImage(repeatImage, comparison.contentBounds);
      expect(compareRgbaPixels(referenceContent, repeatContent)).toEqual(comparison.contentPixels);
      expect(comparison.contentPixels).toMatchObject(exactMetrics(674, 364));
    }

    expect(pixelConformance.acceptance).toEqual({
      oracleWindowCaptureContractValid: true,
      oracleWindowEnvironmentStable: true,
      oracleFullWindowPixelsRepeatable: false,
      oracleChartCanvasPixelsRepeatable: true,
      oracleAnalysisTablePixelsRepeatable: true,
      oracleChartCanvasPixelGoldenAvailable: true,
      oracleAnalysisTablePixelGoldenAvailable: true,
      oraclePixelGoldenAvailable: true,
      productSameSequencePixelEvidenceAvailable: false,
      strictCrossRendererPixelParity: false,
    });
  });

  it('纯 Node 解码真实 Oracle PNG 为 1920×1080 RGBA，同图与同裁剪逐像素 exact', () => {
    expect(frequencyColumn).toMatchObject({ width: 1920, height: 1080 });
    expect(frequencyColumn.data).toHaveLength(1920 * 1080 * 4);
    expect(compareRgbaPixels(frequencyColumn, frequencyColumn)).toEqual({
      status: 'matched',
      width: 1920,
      height: 1080,
      pixelCount: 1920 * 1080,
      differingPixels: 0,
      exactPixelRatio: 1,
      meanAbsoluteChannelError: 0,
      rootMeanSquareChannelError: 0,
      maximumChannelError: 0,
      diagnostic: 'RGBA 像素逐值一致。',
    });

    const crop = cropRgbaImage(frequencyColumn, { left: 120, top: 80, width: 640, height: 360 });
    expect(crop).toMatchObject({ width: 640, height: 360 });
    expect(crop.data).toHaveLength(640 * 360 * 4);
    expect(compareRgbaPixels(crop, crop)).toMatchObject({
      status: 'matched',
      pixelCount: 640 * 360,
      differingPixels: 0,
      exactPixelRatio: 1,
      meanAbsoluteChannelError: 0,
      rootMeanSquareChannelError: 0,
      maximumChannelError: 0,
    });
  });

  it('同尺寸不同 Oracle 截图返回 different，所有误差指标有限且有界', () => {
    expect(frequencyArea).toMatchObject({ width: 1920, height: 1080 });
    const result = compareRgbaPixels(frequencyColumn, frequencyArea);
    expect(result).toMatchObject({
      status: 'different',
      width: 1920,
      height: 1080,
      pixelCount: 1920 * 1080,
    });
    expect(result.differingPixels).toBeGreaterThan(0);
    expect(result.differingPixels).toBeLessThanOrEqual(result.pixelCount);
    expect(result.exactPixelRatio).toBeGreaterThanOrEqual(0);
    expect(result.exactPixelRatio).toBeLessThan(1);
    expect(Number.isFinite(result.meanAbsoluteChannelError)).toBe(true);
    expect(result.meanAbsoluteChannelError).toBeGreaterThan(0);
    expect(Number.isFinite(result.rootMeanSquareChannelError)).toBe(true);
    expect(result.rootMeanSquareChannelError).toBeGreaterThan(0);
    expect(Number.isFinite(result.maximumChannelError)).toBe(true);
    expect(result.maximumChannelError).toBeGreaterThan(0);
    expect(result.maximumChannelError).toBeLessThanOrEqual(255);
  });

  it('尺寸不一致返回 incomparable/null metrics；越界 crop 与非 PNG 输入失败闭合', () => {
    const reference = cropRgbaImage(frequencyColumn, { left: 0, top: 0, width: 100, height: 80 });
    const differentSize = cropRgbaImage(frequencyColumn, { left: 0, top: 0, width: 99, height: 80 });
    expect(compareRgbaPixels(reference, differentSize)).toEqual({
      status: 'incomparable',
      width: null,
      height: null,
      pixelCount: 0,
      differingPixels: null,
      exactPixelRatio: null,
      meanAbsoluteChannelError: null,
      rootMeanSquareChannelError: null,
      maximumChannelError: null,
      diagnostic: '图像尺寸不一致：基准 100×80，实测 99×80。',
    });
    expect(() => cropRgbaImage(frequencyColumn, {
      left: frequencyColumn.width - 10,
      top: 0,
      width: 11,
      height: 10,
    })).toThrow(/裁剪区域超出 PNG 像素边界/);
    expect(() => cropRgbaImage(frequencyColumn, { left: -1, top: 0, width: 1, height: 1 }))
      .toThrow(/裁剪 left 必须是非负安全整数/);
    expect(() => decodePngRgba(Uint8Array.from([0x4e, 0x4f, 0x54, 0x50, 0x4e, 0x47])))
      .toThrow(/不是有效 PNG/);
  });
});
