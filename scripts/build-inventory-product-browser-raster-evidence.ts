import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { parseOpenModelDocument } from '../src/model/openModel';
import { compareRgbaPixels, decodePngRgba, type RgbaImage } from './lib/pngPixelComparison';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/inventory-weeks-oracle-external-sequence-replay.cbw.json');
const inputPath = resolve(root, 'artifacts/inventory-public-trial-input-evidence.json');
const rendererPath = resolve(root, 'artifacts/inventory-weeks-oracle-sequence-renderer-conformance.json');
const goldenPath = resolve(root, 'artifacts/inventory-weeks-oracle-chart-golden.json');
const liveRunADirectory = resolve(root, 'artifacts/inventory-product-browser-live/run-a');
const liveRunBDirectory = resolve(root, 'artifacts/inventory-product-browser-live/run-b');
const runADirectory = resolve(root, 'artifacts/inventory-product-browser-charts/run-a');
const runBDirectory = resolve(root, 'artifacts/inventory-product-browser-charts/run-b');
const differenceDirectory = resolve(root, 'artifacts/inventory-product-browser-charts/difference');
const outputPath = resolve(root, 'artifacts/inventory-product-browser-raster-evidence.json');

const expectedReplaySha256 = 'E4B2DE90C06D752D56E873DD92685B8C74DC16470B553731AA34BAFE1108864D';
const expectedInputSha256 = 'F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A';
const expectedRendererSha256 = 'E601A6DB5AEA32583F7B54EBA3BF1D8C3752FBA5A6833B3EE932DD6029B595E1';
const expectedGoldenSha256 = '077809585C1F1BB8A6D9128D3158342AD72800F9D90EBF0CA8E059C3676ECC47';
const expectedWorkbookSha256 = '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83';

type ChartName = 'frequency-column' | 'frequency-area' | 'frequency-outline' | 'cumulative-outline' | 'reverse-cumulative-outline';
const chartNames: ChartName[] = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
const expectedLiveSha256: Record<ChartName, string> = {
  'frequency-column': 'D2CCD9669F8CEE4EDC2F8649113EFE2F328BF942508F0E2F2609E49ED1E283FA',
  'frequency-area': '164AF47A3C32F69051EEB0D1EBD7A66728C33EB6FE45523E470C343B10F338A2',
  'frequency-outline': '4AB4BEA73FA37B8B9189589A2DE5FDACDEBD2794BCF5C383FDC9625239BFF6C5',
  'cumulative-outline': 'C206B69F316D6F4D89DD2BBE95CC0EB1D2DA2CB7A98207EE6925456B2C5059A9',
  'reverse-cumulative-outline': '7230ADE01E002C632D428522C895D83597FF90253E49629E7B8CFC74A9D9E80E',
};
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

async function main(): Promise<void> {
  const replayBytes = readFileSync(replayPath);
  requireCondition(sha256(replayBytes) === expectedReplaySha256, 'Inventory replay SHA 不一致。');
  const replay = parseOpenModelDocument(replayBytes.toString('utf8'));
  const simulation = replay.results.simulation;
  requireCondition(simulation?.executionMode === 'external-sequence'
    && simulation.completedTrials === 1000
    && simulation.runConfiguration.seed === 999
    && simulation.runConfiguration.useSameRandomNumbers === true
    && simulation.runConfiguration.samplingMethod === 'monte-carlo'
    && simulation.runConfiguration.percentileDirection === 'below', 'Inventory replay 运行谱系无效。');
  requireCondition(simulation.oracleChartContract?.version === '1.1.0'
    && simulation.oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-654x362-v1'
    && simulation.oracleChartContract.nativeContentCrop.width === 654
    && simulation.oracleChartContract.nativeContentCrop.height === 362
    && simulation.oracleChartContract.automaticDisplay.standardDeviations === 2.8
    && simulation.oracleChartContract.automaticDisplay.includeMaximum === true, 'Inventory replay chart contract 不完整。');

  const input = readJson<Record<string, unknown>>(inputPath);
  requireCondition(input.sha256 === expectedInputSha256 && input.value.status === 'captured-public-trial-sequences', 'Inventory public input evidence SHA/status 不一致。');
  const renderer = readJson<Record<string, unknown>>(rendererPath);
  requireCondition(renderer.sha256 === expectedRendererSha256 && renderer.value.status === 'renderer-bin-conformance-matched', 'Inventory renderer evidence SHA/status 不一致。');
  const rendererSources = renderer.value.sources as Record<string, unknown>;
  requireCondition(rendererSources.workbookSha256 === expectedWorkbookSha256 && rendererSources.forecastReference === 'Model!P6', 'Inventory renderer 来源不一致。');
  const rendererAcceptance = renderer.value.acceptance as Record<string, unknown>;
  requireCondition(rendererAcceptance.exactOracleSequenceBound === true
    && rendererAcceptance.oracleABRepeatable === true
    && rendererAcceptance.fiftyBinCountsExact === true, 'Inventory renderer conformance 不完整。');

  const goldenResult = readJson<Record<string, unknown>>(goldenPath);
  requireCondition(goldenResult.sha256 === expectedGoldenSha256 && goldenResult.value.status === 'completed', 'Inventory Oracle golden SHA/status 不一致。');
  const goldenSource = goldenResult.value.source as Record<string, unknown>;
  requireCondition(goldenSource.workbookSha256 === expectedWorkbookSha256 && goldenSource.forecastReference === 'Model!P6', 'Inventory golden 来源不一致。');
  const goldenViews = goldenResult.value.views as Record<string, Record<string, unknown>>;

  mkdirSync(runADirectory, { recursive: true });
  mkdirSync(runBDirectory, { recursive: true });
  mkdirSync(differenceDirectory, { recursive: true });
  const renderings: Array<Record<string, unknown>> = [];
  for (const name of chartNames) {
    const liveAPath = resolve(liveRunADirectory, `${name}.png`);
    const liveBPath = resolve(liveRunBDirectory, `${name}.png`);
    const productABytes = readFileSync(liveAPath);
    const productBBytes = readFileSync(liveBPath);
    requireCondition(sha256(productABytes) === expectedLiveSha256[name]
      && sha256(productBBytes) === expectedLiveSha256[name], `${name} browser-live SHA 不符合绑定证据。`);
    const product = decodePngRgba(productABytes);
    const repeat = decodePngRgba(productBBytes);
    requireCondition(product.width === 654 && product.height === 362 && repeat.width === 654 && repeat.height === 362, `${name} 产品 PNG 必须为 654×362。`);
    const repeatComparison = compareRgbaPixels(product, repeat);
    requireCondition(repeatComparison.status === 'matched', `${name} browser-live A/B 不一致。`);
    const runAPath = resolve(runADirectory, `${name}.png`);
    const runBPath = resolve(runBDirectory, `${name}.png`);
    writeFileSync(runAPath, productABytes);
    writeFileSync(runBPath, productBBytes);

    const goldenView = goldenViews[name]!;
    const crop = goldenView.crop as Record<string, number>;
    requireCondition(crop.left === 0 && crop.top === 95 && crop.width === 654 && crop.height === 362
      && goldenView.stableContentEqual === true, `${name} Oracle 稳定内容 crop 元数据不一致。`);
    const oraclePath = resolve(goldenView.goldenPath as string);
    const oracleBytes = readFileSync(oraclePath);
    requireCondition(sha256(oracleBytes) === goldenView.croppedSha256A
      && goldenView.croppedSha256A === goldenView.croppedSha256B, `${name} Oracle 654×362 黄金 SHA 不一致。`);
    const oracle = decodePngRgba(oracleBytes);
    requireCondition(oracle.width === 654 && oracle.height === 362, `${name} Oracle 黄金必须为 654×362。`);
    const comparison = compareRgbaPixels(oracle, product);
    const differencePath = resolve(differenceDirectory, `${name}.png`);
    await writeDifference(differencePath, oracle, product);
    renderings.push({
      name,
      view: chartViews[name].view,
      chartStyle: chartViews[name].chartStyle,
      showMeanMarker: chartViews[name].showMeanMarker,
      product: { sourceAPath: liveAPath, sourceBPath: liveBPath, runAPath, runBPath, width: product.width, height: product.height, sha256: sha256(productABytes), repeatSha256: sha256(productBBytes), byteLength: productABytes.byteLength, repeat: { ...repeatComparison } },
      oracle: { stableContentPath: oraclePath, stableContentSha256: sha256(oracleBytes), width: oracle.width, height: oracle.height, sourceWindowCrop: { left: 0, top: 95, width: 654, height: 362 } },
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
    evidenceType: 'inventory-product-browser-raster-evidence',
    status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different',
    generatedAt: simulation.createdAt,
    sources: { replay: { path: replayPath, sha256: expectedReplaySha256, runId: simulation.runId, modelHash: simulation.modelHash, resultVersion: simulation.resultVersion }, publicInputEvidence: { path: inputPath, sha256: expectedInputSha256 }, rendererConformance: { path: rendererPath, sha256: renderer.sha256 }, oracleChartGolden: { path: goldenPath, sha256: goldenResult.sha256 }, workbookSha256: expectedWorkbookSha256, forecastReference: 'Model!P6' },
    rendering: { chain: 'in-app-browser-production-svg-canvas-native-png', productionComponent: 'src/App.tsx:ChartSvg', browserRuntime: true, browserScreenshot: false, captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL', width: 654, height: 362, noScaling: true, noInterpolation: true },
    replayContract: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, productModelReplay: false, productRunId: null, autonomousRngParity: false },
    renderings,
    acceptance: { productPngsAvailable: true, productPngsRepeatable, oracleABRepeatable: true, oracleContentCropBound: true, exactExternalSequenceBound: true, strictCrossRendererPixelParity, browserRgbaPixelParity: false, autonomousRngParity: false },
    diagnostics: [
      '产品图像来自 in-app browser 生产 ChartSvg，经 DevelopmentAcceptanceRaster canvas.toDataURL 生成，不是 SSR 或浏览器窗口截图。',
      'Oracle 黄金已经是从 654×457 原生窗口按 left=0/top=95 裁出的稳定 654×362 内容区；产品使用独立 654×362 profile，逐图直接比较，未缩放、未插值、未二次裁切。',
      '五种图形视图均按 Oracle 行为启用均值标记；标记包含均值竖线、白底蓝边方块和“平均值 = …”文字，方块自动左右放置且保持在绘图区内。',
      strictCrossRendererPixelParity ? '五图跨渲染器逐像素一致。' : '五图已完成逐像素比较；差异保持 different，不升级为 parity。',
    ],
    runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ outputPath, status: artifact.status, productPngsRepeatable, strictCrossRendererPixelParity, renderings: renderings.map((item) => ({ name: item.name, sha256: (item.product as Record<string, unknown>).sha256, differingPixels: (item.comparison as Record<string, unknown>).differingPixels, exactPixelRatio: (item.comparison as Record<string, unknown>).exactPixelRatio })) }, null, 2));
}

await main();
