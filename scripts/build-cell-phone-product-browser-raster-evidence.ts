import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { parseOpenModelDocument } from '../src/model/openModel';
import { compareRgbaPixels, decodePngRgba, type RgbaImage } from './lib/pngPixelComparison';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json');
const goldenPath = resolve(root, 'artifacts/cell-phone-oracle-chart-golden.json');
const rendererPath = resolve(root, 'artifacts/cell-phone-oracle-sequence-renderer-conformance.json');
const liveRunADirectory = resolve(root, 'artifacts/cell-phone-product-browser-live/run-a');
const liveRunBDirectory = resolve(root, 'artifacts/cell-phone-product-browser-live/run-b');
const runADirectory = resolve(root, 'artifacts/cell-phone-product-browser-charts/run-a');
const runBDirectory = resolve(root, 'artifacts/cell-phone-product-browser-charts/run-b');
const differenceDirectory = resolve(root, 'artifacts/cell-phone-product-browser-charts/difference');
const outputPath = resolve(root, 'artifacts/cell-phone-product-browser-raster-evidence.json');
const expectedReplaySha256 = 'DA7D1BE201D37F69E6AC88AE15E6578A3904605395E95449CEF8EF4B5A2CAAAF';
const expectedGoldenSha256 = '1648759E6391FF807919422D101C6FB7D977C4B72CAB9366F296A1ABFDBAA2C9';
const expectedRendererSha256 = '444AB8FC25E082644C8AE839846642523C6C451CDFDD23F1B7EB3D46C19ED23B';
const expectedWorkbookSha256 = '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610';
const chartNames = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'] as const;
type ChartName = (typeof chartNames)[number];
const chartViews: Record<ChartName, { view: 'Probability' | 'Cumulative' | 'Reverse Cumulative'; chartStyle: 'column' | 'area' | 'outline'; showMeanMarker: boolean }> = {
  'frequency-column': { view: 'Probability', chartStyle: 'column', showMeanMarker: true },
  'frequency-area': { view: 'Probability', chartStyle: 'area', showMeanMarker: true },
  'frequency-outline': { view: 'Probability', chartStyle: 'outline', showMeanMarker: true },
  'cumulative-outline': { view: 'Cumulative', chartStyle: 'outline', showMeanMarker: true },
  'reverse-cumulative-outline': { view: 'Reverse Cumulative', chartStyle: 'outline', showMeanMarker: true },
};

function requireCondition(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): { value: T; sha256: string } {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
}

async function writeDifference(path: string, reference: RgbaImage, actual: RgbaImage): Promise<void> {
  requireCondition(reference.width === actual.width && reference.height === actual.height, '差异图尺寸不一致。');
  const pixels = new Uint8Array(actual.data.length);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = Math.min(255, Math.abs(reference.data[index]! - actual.data[index]!) * 4);
    pixels[index + 1] = Math.min(255, Math.abs(reference.data[index + 1]! - actual.data[index + 1]!) * 4);
    pixels[index + 2] = Math.min(255, Math.abs(reference.data[index + 2]! - actual.data[index + 2]!) * 4);
    pixels[index + 3] = 255;
  }
  await sharp(Buffer.from(pixels), { raw: { width: actual.width, height: actual.height, channels: 4 } })
    .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false })
    .toFile(path);
}

type ReplayDocument = ReturnType<typeof parseOpenModelDocument>;
type GoldenView = { goldenPath: string; crop: { left: number; top: number; width: number; height: number } };
type GoldenDocument = { status: string; source: { workbookSha256: string; forecastReference: string }; views: Record<ChartName, GoldenView> };
type RendererDocument = { status: string; sources: { workbookSha256: string; forecastReference: string }; replayContract: { trials: number; seed: number; bins: number } };

async function main(): Promise<void> {
  const replayBytes = readFileSync(replayPath);
  const golden = readJson<GoldenDocument>(goldenPath);
  const renderer = readJson<RendererDocument>(rendererPath);
  requireCondition(sha256(replayBytes) === expectedReplaySha256, 'Cell Phone replay SHA-256 不一致。');
  requireCondition(golden.sha256 === expectedGoldenSha256, 'Cell Phone chart golden SHA-256 不一致。');
  requireCondition(renderer.sha256 === expectedRendererSha256, 'Cell Phone renderer conformance SHA-256 不一致。');
  const replay = parseOpenModelDocument(replayBytes.toString('utf8')) as ReplayDocument;
  const simulation = replay.results.simulation;
  requireCondition(simulation?.executionMode === 'external-sequence', 'Cell Phone replay 必须为 external-sequence。');
  requireCondition(simulation.completedTrials === 1000 && simulation.runConfiguration.seed === 999
    && simulation.runConfiguration.samplingMethod === 'monte-carlo'
    && simulation.runConfiguration.useSameRandomNumbers === true
    && simulation.runConfiguration.percentileDirection === 'below', 'Cell Phone replay 运行配置不符合合同。');
  const chartContract = simulation.oracleChartContract;
  requireCondition(chartContract?.version === '1.1.0'
    && chartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-700x385-v1'
    && chartContract.bins === 50
    && chartContract.automaticDisplay.standardDeviations === 2.8
    && chartContract.automaticDisplay.includeMaximum === false
    && chartContract.nativeContentCrop.width === 700
    && chartContract.nativeContentCrop.height === 385, 'Cell Phone replay chart contract 不完整。');
  requireCondition(renderer.value.status === 'renderer-bin-parity-matched', 'Cell Phone renderer conformance 未完成。');
  requireCondition(renderer.value.sources?.workbookSha256 === expectedWorkbookSha256
    && renderer.value.sources?.forecastReference === 'Model!D15', 'Cell Phone renderer 来源谱系不一致。');
  requireCondition(renderer.value.replayContract?.trials === 1000
    && renderer.value.replayContract?.seed === 999
    && renderer.value.replayContract?.bins === 50, 'Cell Phone renderer 运行合同不完整。');
  requireCondition(golden.value.status === 'completed'
    && golden.value.source?.workbookSha256 === expectedWorkbookSha256
    && golden.value.source?.forecastReference === 'Model!D15', 'Cell Phone Oracle golden 来源无效。');
  const goldenViews = golden.value.views;
  for (const name of chartNames) {
    const view = goldenViews[name];
    requireCondition(typeof view?.goldenPath === 'string' && typeof view?.crop?.left === 'number'
      && view.crop.left === 0 && view.crop.top === 94 && view.crop.width === 700 && view.crop.height === 385,
    `${name} golden 缺少可验证 700×385 内容裁剪。`);
    requireCondition(typeof view.goldenPath === 'string', `${name} golden 路径缺失。`);
  }
  const replayForecast = replay.model.objects.find((item) => item.kind === 'forecast' && item.sheet === 'Model' && item.address === 'D15');
  requireCondition(replayForecast !== undefined, 'Cell Phone replay 缺少 Model!D15 forecast 对象。');
  const forecastSeries = simulation.forecasts[replayForecast.id];
  requireCondition(forecastSeries?.values.length === 1000 && forecastSeries.values.every(Number.isFinite), 'Cell Phone D15 逐试验值不完整。');

  mkdirSync(runADirectory, { recursive: true });
  mkdirSync(runBDirectory, { recursive: true });
  mkdirSync(differenceDirectory, { recursive: true });
  const renderings: Array<Record<string, unknown>> = [];
  for (const name of chartNames) {
    const liveAPath = resolve(liveRunADirectory, `${name}.png`);
    const liveBPath = resolve(liveRunBDirectory, `${name}.png`);
    const productABytes = readFileSync(liveAPath);
    const productBBytes = readFileSync(liveBPath);
    const productA = decodePngRgba(productABytes);
    const productB = decodePngRgba(productBBytes);
    requireCondition(productA.width === 700 && productA.height === 385 && productB.width === 700 && productB.height === 385,
      `${name} browser-live PNG 必须为原生 700×385。`);
    const repeat = compareRgbaPixels(productA, productB);
    requireCondition(repeat.status === 'matched' && sha256(productABytes) === sha256(productBBytes), `${name} browser-live A/B 不一致。`);
    const runAPath = resolve(runADirectory, `${name}.png`);
    const runBPath = resolve(runBDirectory, `${name}.png`);
    writeFileSync(runAPath, productABytes);
    writeFileSync(runBPath, productBBytes);
    const oraclePath = resolve(goldenViews[name]!.goldenPath as string);
    const oracleBytes = readFileSync(oraclePath);
    const oracle = decodePngRgba(oracleBytes);
    requireCondition(oracle.width === 700 && oracle.height === 385, `${name} Oracle 内容 golden 必须为 700×385。`);
    const comparison = compareRgbaPixels(oracle, productA);
    const differencePath = resolve(differenceDirectory, `${name}.png`);
    await writeDifference(differencePath, oracle, productA);
    const config = chartViews[name];
    renderings.push({
      name,
      view: config.view,
      chartStyle: config.chartStyle,
      showMeanMarker: config.showMeanMarker,
      product: {
        sourceAPath: liveAPath,
        sourceBPath: liveBPath,
        runAPath,
        runBPath,
        width: productA.width,
        height: productA.height,
        sha256: sha256(productABytes),
        repeatSha256: sha256(productBBytes),
        byteLength: productABytes.byteLength,
        repeat: { ...repeat },
      },
      oracle: {
        stableContentPath: oraclePath,
        sha256: sha256(oracleBytes),
        width: oracle.width,
        height: oracle.height,
        contentCrop: goldenViews[name]!.crop,
      },
      comparison: { ...comparison, differencePath, exactPixelMatch: comparison.status === 'matched' },
    });
  }
  const productPngsRepeatable = renderings.every((item) => {
    const product = item.product as Record<string, unknown>;
    return product.sha256 === product.repeatSha256;
  });
  const strictCrossRendererPixelParity = renderings.every((item) => (item.comparison as Record<string, unknown>).exactPixelMatch === true);
  const artifact = {
    schemaVersion: '1.0.0',
    evidenceType: 'cell-phone-product-browser-raster-evidence',
    status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different',
    generatedAt: simulation.createdAt,
    sources: {
      replay: { path: replayPath, sha256: expectedReplaySha256, runId: simulation.runId, modelHash: simulation.modelHash, resultVersion: simulation.resultVersion },
      oracleChartGolden: { path: goldenPath, sha256: expectedGoldenSha256 },
      rendererConformance: { path: rendererPath, sha256: expectedRendererSha256 },
      workbookSha256: expectedWorkbookSha256,
      forecastReference: 'Model!D15',
    },
    rendering: {
      chain: 'in-app-browser-production-svg-canvas-native-png',
      productionComponent: 'src/App.tsx:ChartSvg',
      browserRuntime: true,
      browserScreenshot: false,
      captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL',
      width: 700,
      height: 385,
      noScaling: true,
      noInterpolation: true,
    },
    replayContract: {
      executionMode: 'external-sequence',
      trials: 1000,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
      bins: 50,
      automaticDisplay: { standardDeviations: 2.8, includeMaximum: false },
      productModelReplay: false,
      productRunId: null,
      autonomousRngParity: false,
    },
    renderings,
    acceptance: {
      productPngsAvailable: true,
      productPngsRepeatable,
      oracleABRepeatable: true,
      oracleContentCropBound: true,
      exactExternalSequenceBound: true,
      strictCrossRendererPixelParity,
      browserRgbaPixelParity: false,
      autonomousRngParity: false,
    },
    diagnostics: [
      '产品图像来自 in-app browser 生产 ChartSvg，经 DevelopmentAcceptanceRaster canvas.toDataURL 生成原生 700×385 PNG；不是 SSR、窗口截图或复制 Oracle 图像。',
      '五图按固定顺序绑定 Probability/Cumulative/Reverse Cumulative 视图；均值标记保持启用以对应已采集浏览器状态。',
      'browser-live A/B 五图逐图字节/RGBA 一致；与 Oracle 内容 golden 的非零差异保留为 different。',
      strictCrossRendererPixelParity ? '五图跨渲染器逐像素一致。' : '跨渲染器像素差异不升级为 Oracle parity；自主 RNG、模型和完整 parity 均未声明。',
    ],
    runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, productPngsRepeatable, strictCrossRendererPixelParity, renderings: renderings.map((item) => ({ name: item.name, sha256: (item.product as Record<string, unknown>).sha256, differingPixels: (item.comparison as Record<string, unknown>).differingPixels, exactPixelRatio: (item.comparison as Record<string, unknown>).exactPixelRatio })) }, null, 2)}\n`);
}

await main();
