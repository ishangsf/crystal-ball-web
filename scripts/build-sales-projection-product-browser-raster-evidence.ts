import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { parseOpenModelDocument } from '../src/model/openModel';
import { compareRgbaPixels, decodePngRgba, type RgbaImage } from './lib/pngPixelComparison';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/sales-projection-oracle-external-sequence-replay.cbw.json');
const rendererPath = resolve(root, 'artifacts/sales-projection-oracle-sequence-renderer-conformance.json');
const goldenPath = resolve(root, 'artifacts/sales-projection-oracle-chart-golden.json');
const liveRunADirectory = resolve(root, 'artifacts/sales-projection-product-browser-live/run-a');
const liveRunBDirectory = resolve(root, 'artifacts/sales-projection-product-browser-live/run-b');
const runADirectory = resolve(root, 'artifacts/sales-projection-product-browser-charts/run-a');
const runBDirectory = resolve(root, 'artifacts/sales-projection-product-browser-charts/run-b');
const differenceDirectory = resolve(root, 'artifacts/sales-projection-product-browser-charts/difference');
const outputPath = resolve(root, 'artifacts/sales-projection-product-browser-raster-evidence.json');
const expectedWorkbookSha256 = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';
const expectedReplaySha256 = 'F748C4D01860E694577BC969ECFA0492BB9838280EBFB4F0CB503556B9674D78';
const expectedLiveSha256: Record<ChartName, string> = {
  'frequency-column': 'C6753FDF46D8FBCE4DE2C05FEF68CBFD9E461DDC9DC2564D5B324E2A8C1043A6',
  'frequency-area': '3E248409329EBB25BA6A1D97F6673AF7D59E7E4A244756F0E25A3903B7384E62',
  'frequency-outline': 'A3B0062808848FE48212D5F48BA15BB114A2158DBD6579A253CF04FCCAE8C5E9',
  'cumulative-outline': '6CCAB5869BFE5FBDDD82039DCCE4E500199B3B497E6A04B734050FF72D42C889',
  'reverse-cumulative-outline': 'E65EC77D36CD43D243E5C650E64D20CBBF6444F00A04F944D60777CEF13D78A5',
};
const chartNames = Object.keys(expectedLiveSha256) as ChartName[];
type ChartName = 'frequency-column' | 'frequency-area' | 'frequency-outline' | 'cumulative-outline' | 'reverse-cumulative-outline';
type ChartView = { view: 'Probability' | 'Cumulative' | 'Reverse Cumulative'; style: 'column' | 'area' | 'outline'; showMeanMarker: boolean };
const chartViews: Record<ChartName, ChartView> = {
  'frequency-column': { view: 'Probability', style: 'column', showMeanMarker: true },
  'frequency-area': { view: 'Probability', style: 'area', showMeanMarker: true },
  'frequency-outline': { view: 'Probability', style: 'outline', showMeanMarker: true },
  'cumulative-outline': { view: 'Cumulative', style: 'outline', showMeanMarker: true },
  'reverse-cumulative-outline': { view: 'Reverse Cumulative', style: 'outline', showMeanMarker: true },
};

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): { value: T; sha256: string } {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
}

async function writeDifference(path: string, reference: RgbaImage, actual: RgbaImage): Promise<void> {
  requireCondition(reference.width === actual.width && reference.height === actual.height, '差异图要求两张 RGBA 图尺寸一致。');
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

async function main(): Promise<void> {
  const replayBytes = readFileSync(replayPath);
  requireCondition(sha256(replayBytes) === expectedReplaySha256, 'Sales external-sequence replay SHA-256 与绑定合同不一致。');
  const replay = parseOpenModelDocument(replayBytes.toString('utf8')) as ReplayDocument;
  const simulation = replay.results.simulation;
  requireCondition(simulation?.executionMode === 'external-sequence', 'Sales replay 必须是 external-sequence。');
  requireCondition(simulation.completedTrials === 1000 && simulation.runConfiguration.seed === 999 && simulation.runConfiguration.useSameRandomNumbers === true && simulation.runConfiguration.samplingMethod === 'monte-carlo' && simulation.runConfiguration.percentileDirection === 'below', 'Sales replay 运行配置不符合 1000/999/Monte Carlo/same/below。');
  requireCondition(simulation.oracleChartContract?.version === '1.1.0' && simulation.oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-708x385-v1' && simulation.oracleChartContract.nativeContentCrop.width === 708 && simulation.oracleChartContract.nativeContentCrop.height === 385, 'Sales replay 缺少严格 708×385 layout profile。');
  requireCondition(simulation.oracleChartContract.automaticDisplay.standardDeviations === 2.8 && simulation.oracleChartContract.automaticDisplay.includeMaximum === true, 'Sales replay 自动显示合同不是已验证的 2.8σ/包含上界。');
  const renderer = readJson<Record<string, unknown>>(rendererPath).value;
  requireCondition(renderer.status === 'renderer-bin-conformance-matched', 'Sales 同序列分箱证据未通过，拒绝生成图像证据。');
  const rendererSources = renderer.sources as Record<string, unknown>;
  requireCondition(rendererSources.workbookSha256 === expectedWorkbookSha256 && rendererSources.forecastReference === 'Model!F15', 'Sales renderer 来源谱系不一致。');
  const rendererAcceptance = renderer.acceptance as Record<string, unknown>;
  requireCondition(rendererAcceptance.exactOracleSequenceBound === true && rendererAcceptance.oracleABRepeatable === true && rendererAcceptance.fiftyBinCountsExact === true, 'Sales renderer 同序列合同未完整通过。');
  const golden = readJson<Record<string, unknown>>(goldenPath).value;
  requireCondition(golden.status === 'completed', 'Sales Oracle chart golden 未完成。');
  const goldenSource = golden.source as Record<string, unknown>;
  requireCondition(goldenSource.workbookSha256 === expectedWorkbookSha256 && goldenSource.forecastReference === 'Model!F15', 'Sales Oracle chart golden 来源谱系不一致。');
  const goldenViews = golden.views as Record<string, Record<string, unknown>>;
  for (const name of chartNames) {
    const crop = goldenViews[name]?.crop as Record<string, number> | undefined;
    requireCondition(crop?.left === 0 && crop.top === 98 && crop.width === 708 && crop.height === 385, `${name} Oracle golden 缺少可验证 708×385 semantic crop。`);
    requireCondition(typeof goldenViews[name]?.goldenPath === 'string', `${name} Oracle golden 缺少 PNG 路径。`);
  }
  const replayForecast = replay.model.objects.find((item) => item.kind === 'forecast' && item.sheet === 'Model' && item.address === 'F15');
  requireCondition(replayForecast !== undefined, 'Sales replay 缺少 Model!F15 forecast 对象。');
  const series = simulation.forecasts[replayForecast.id];
  requireCondition(series !== undefined && series.values.length === 1000 && series.values.every(Number.isFinite), 'Sales replay F15 逐试验值不完整。');
  void series;
  mkdirSync(runADirectory, { recursive: true });
  mkdirSync(runBDirectory, { recursive: true });
  mkdirSync(differenceDirectory, { recursive: true });
  const renderings = [] as Array<Record<string, unknown>>;
  for (const name of chartNames) {
    const liveAPath = resolve(liveRunADirectory, `${name}.png`);
    const liveBPath = resolve(liveRunBDirectory, `${name}.png`);
    const firstPng = readFileSync(liveAPath);
    const secondPng = readFileSync(liveBPath);
    requireCondition(sha256(firstPng) === expectedLiveSha256[name] && sha256(secondPng) === expectedLiveSha256[name], `${name} browser-live PNG SHA 与绑定证据不一致。`);
    const first = decodePngRgba(firstPng);
    const second = decodePngRgba(secondPng);
    requireCondition(first.width === 708 && first.height === 385 && second.width === 708 && second.height === 385, `${name} browser-live PNG 尺寸必须为 708×385。`);
    const repeat = compareRgbaPixels(first, second);
    requireCondition(repeat.status === 'matched', `${name} browser-live A/B PNG 不可重复。`);
    const runAPath = resolve(runADirectory, `${name}.png`);
    const runBPath = resolve(runBDirectory, `${name}.png`);
    writeFileSync(runAPath, firstPng);
    writeFileSync(runBPath, secondPng);
    const oraclePath = resolve(goldenViews[name]!.goldenPath as string);
    const oracleBytes = readFileSync(oraclePath);
    const oracle = decodePngRgba(oracleBytes);
    requireCondition(oracle.width === 708 && oracle.height === 385, `${name} Oracle crop PNG 尺寸不符合 708×385。`);
    const comparison = compareRgbaPixels(oracle, first);
    const differencePath = resolve(differenceDirectory, `${name}.png`);
    await writeDifference(differencePath, oracle, first);
    const config = chartViews[name];
    renderings.push({
      name,
      view: config.view,
      chartStyle: config.style,
      showMeanMarker: config.showMeanMarker,
      product: { sourceAPath: liveAPath, sourceBPath: liveBPath, runAPath, runBPath, width: first.width, height: first.height, sha256: sha256(firstPng), repeatSha256: sha256(secondPng), byteLength: firstPng.byteLength, repeat: { ...repeat } },
      oracle: { path: oraclePath, sha256: sha256(oracleBytes), width: oracle.width, height: oracle.height, crop: goldenViews[name]!.crop },
      comparison: { ...comparison, differencePath, exactPixelMatch: comparison.status === 'matched' },
    });
  }
  const productRepeatable = renderings.every((item) => {
    const product = item.product as Record<string, unknown>;
    return product.sha256 === product.repeatSha256;
  });
  const strictCrossRendererPixelParity = renderings.every((item) => (item.comparison as Record<string, unknown>).exactPixelMatch === true);
  const artifact = {
    schemaVersion: '1.1.0',
    evidenceType: 'sales-projection-product-browser-raster-evidence',
    status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different',
    generatedAt: simulation.createdAt,
    sources: {
      replay: { path: replayPath, sha256: expectedReplaySha256, runId: simulation.runId, modelHash: simulation.modelHash, resultVersion: simulation.resultVersion },
      rendererConformance: { path: rendererPath, sha256: readJson<Record<string, unknown>>(rendererPath).sha256 },
      oracleChartGolden: { path: goldenPath, sha256: readJson<Record<string, unknown>>(goldenPath).sha256 },
      workbookSha256: expectedWorkbookSha256,
      forecastReference: 'Model!F15',
    },
    rendering: { chain: 'in-app-browser-production-svg-canvas-native-png', productionComponent: 'src/App.tsx:ChartSvg', browserRuntime: true, browserScreenshot: false, captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL', width: 708, height: 385, noScaling: true, noInterpolation: true },
    replayContract: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, productModelReplay: false, productRunId: null, autonomousRngParity: false },
    renderings,
    acceptance: { productPngsAvailable: true, productPngsRepeatable: productRepeatable, oracleContentCropBound: true, oracleABRepeatable: true, exactExternalSequenceBound: true, strictCrossRendererPixelParity, browserRgbaPixelParity: false, autonomousRngParity: false },
    diagnostics: [
      '产品图像来自 in-app browser 中的生产 ChartSvg，经 DevelopmentAcceptanceRaster canvas.toDataURL 生成原生 708×385 PNG；不是 SSR、窗口截图或直接复制 Oracle 图像。',
      '五种图形视图均按 Oracle 行为启用均值标记；标记包含均值竖线、白底蓝边方块和“平均值 = …”文字，并保持在绘图区内。',
      'browser-live A/B 五图逐图字节/RGBA 一致。',
      strictCrossRendererPixelParity ? '五图与 Oracle 708×385 内容区逐像素一致。' : '五图已与 Oracle 708×385 内容区逐像素比较；差异仅记录为跨渲染器 different，不升级为 parity。',
    ],
    runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, productPngsRepeatable: productRepeatable, strictCrossRendererPixelParity, renderings: renderings.map((item) => ({ name: item.name, sha256: (item.product as Record<string, unknown>).sha256, differingPixels: (item.comparison as Record<string, unknown>).differingPixels, exactPixelRatio: (item.comparison as Record<string, unknown>).exactPixelRatio })) }, null, 2)}\n`);
}

await main();
