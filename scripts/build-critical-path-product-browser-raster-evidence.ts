import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { parseOpenModelDocument } from '../src/model/openModel';
import { compareRgbaPixels, decodePngRgba, type RgbaImage } from './lib/pngPixelComparison';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/critical-path-oracle-external-sequence-replay.cbw.json');
const inputPath = resolve(root, 'artifacts/critical-path-public-trial-input-evidence.json');
const rendererPath = resolve(root, 'artifacts/critical-path-start-fs-oracle-sequence-renderer-conformance.json');
const goldenPath = resolve(root, 'artifacts/critical-path-start-fs-oracle-chart-golden.json');
const liveRunADirectory = resolve(root, 'artifacts/critical-path-product-browser-live/run-a');
const liveRunBDirectory = resolve(root, 'artifacts/critical-path-product-browser-live/run-b');
const runADirectory = resolve(root, 'artifacts/critical-path-product-browser-charts/run-a');
const runBDirectory = resolve(root, 'artifacts/critical-path-product-browser-charts/run-b');
const differenceDirectory = resolve(root, 'artifacts/critical-path-product-browser-charts/difference');
const outputPath = resolve(root, 'artifacts/critical-path-product-browser-raster-evidence.json');
const expectedReplaySha256 = 'F4508C34CDA7C9A545A3E9A08FA32B23DFAE4CDFDCC164356DA6F47D4F9F1AC9';
const expectedInputSha256 = 'B7893DD9EE6B01C0B0B1B60A3C5B2EB77ACCA03A50FDD5A343905B0F87A61BC6';
const expectedWorkbookSha256 = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';
type ChartName = 'frequency-column' | 'frequency-area' | 'frequency-outline' | 'cumulative-outline' | 'reverse-cumulative-outline';
const chartNames: ChartName[] = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
const expectedLiveSha256: Record<ChartName, string> = {
  'frequency-column': 'EF26E4F5DCA0951C963E973DF401BD8C0485FD12F6E633CB1C70F51EE51761A6',
  'frequency-area': 'A92E85BDC1A4BBCE767F647B693D446F41E523B5EA7F327B58C4ABF1696F3066',
  'frequency-outline': 'C6ED9773F88BDC4158B140C5E566B1D87F1B60D22D9D1B7CAAC2347D2CB507D7',
  'cumulative-outline': '0F9B9A1F850BFB85087BE6164B36891CBB97B07565E82D9E9F2CF597D43477C0',
  'reverse-cumulative-outline': '7C42D1C3DA766A9A6AEC35CA223246517E0B85D50C99FBF710BD6F819B7AFB9E',
};
const chartViews: Record<ChartName, { view: 'Probability' | 'Cumulative' | 'Reverse Cumulative'; chartStyle: 'column' | 'area' | 'outline'; showMeanMarker: boolean }> = {
  'frequency-column': { view: 'Probability', chartStyle: 'column', showMeanMarker: true },
  'frequency-area': { view: 'Probability', chartStyle: 'area', showMeanMarker: true },
  'frequency-outline': { view: 'Probability', chartStyle: 'outline', showMeanMarker: true },
  'cumulative-outline': { view: 'Cumulative', chartStyle: 'outline', showMeanMarker: true },
  'reverse-cumulative-outline': { view: 'Reverse Cumulative', chartStyle: 'outline', showMeanMarker: true },
};

function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
async function writeDifference(path: string, reference: RgbaImage, actual: RgbaImage): Promise<void> {
  requireCondition(reference.width === actual.width && reference.height === actual.height, '差异图尺寸不一致。');
  const pixels = new Uint8Array(actual.data.length);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = Math.min(255, Math.abs(reference.data[i]! - actual.data[i]!) * 4);
    pixels[i + 1] = Math.min(255, Math.abs(reference.data[i + 1]! - actual.data[i + 1]!) * 4);
    pixels[i + 2] = Math.min(255, Math.abs(reference.data[i + 2]! - actual.data[i + 2]!) * 4);
    pixels[i + 3] = 255;
  }
  await sharp(Buffer.from(pixels), { raw: { width: actual.width, height: actual.height, channels: 4 } }).png({ compressionLevel: 9, adaptiveFiltering: false, palette: false }).toFile(path);
}

async function main(): Promise<void> {
  const replayBytes = readFileSync(replayPath); requireCondition(sha256(replayBytes) === expectedReplaySha256, 'Critical Path replay SHA 不一致。');
  const replay = parseOpenModelDocument(replayBytes.toString('utf8'));
  const simulation = replay.results.simulation;
  requireCondition(simulation?.executionMode === 'external-sequence' && simulation.completedTrials === 1000 && simulation.runConfiguration.seed === 999 && simulation.runConfiguration.useSameRandomNumbers === true && simulation.runConfiguration.samplingMethod === 'monte-carlo' && simulation.runConfiguration.percentileDirection === 'below', 'Critical Path replay 运行谱系无效。');
  requireCondition(simulation.oracleChartContract?.version === '1.1.0' && simulation.oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-708x385-v1' && simulation.oracleChartContract.nativeContentCrop.width === 708 && simulation.oracleChartContract.nativeContentCrop.height === 385 && simulation.oracleChartContract.automaticDisplay.standardDeviations === 2.8 && simulation.oracleChartContract.automaticDisplay.includeMaximum === true, 'Critical Path replay chart contract 不完整。');
  const input = readJson<Record<string, unknown>>(inputPath); requireCondition(input.sha256 === expectedInputSha256 && input.value.status === 'captured-public-trial-sequences', 'Critical Path public input evidence SHA/status 不一致。');
  const renderer = readJson<Record<string, unknown>>(rendererPath); requireCondition(renderer.value.status === 'renderer-bin-conformance-matched', 'Critical Path renderer evidence 未完成。');
  const rendererSources = renderer.value.sources as Record<string, unknown>; requireCondition(rendererSources.workbookSha256 === expectedWorkbookSha256 && rendererSources.forecastReference === 'Model!U4', 'Critical Path renderer 来源不一致。');
  const rendererAcceptance = renderer.value.acceptance as Record<string, unknown>; requireCondition(rendererAcceptance.exactOracleSequenceBound === true && rendererAcceptance.oracleABRepeatable === true && rendererAcceptance.fiftyBinCountsExact === true, 'Critical Path renderer conformance 不完整。');
  const golden = readJson<Record<string, unknown>>(goldenPath).value; requireCondition(golden.status === 'completed', 'Critical Path Oracle golden 未完成。');
  const goldenSource = golden.source as Record<string, unknown>; requireCondition(goldenSource.workbookSha256 === expectedWorkbookSha256 && goldenSource.forecastReference === 'Model!U4', 'Critical Path golden 来源不一致。');
  const goldenViews = golden.views as Record<string, Record<string, unknown>>;
  mkdirSync(runADirectory, { recursive: true }); mkdirSync(runBDirectory, { recursive: true }); mkdirSync(differenceDirectory, { recursive: true });
  const renderings: Array<Record<string, unknown>> = [];
  for (const name of chartNames) {
    const liveAPath = resolve(liveRunADirectory, `${name}.png`); const liveBPath = resolve(liveRunBDirectory, `${name}.png`);
    const productA = readFileSync(liveAPath); const productB = readFileSync(liveBPath);
    requireCondition(sha256(productA) === expectedLiveSha256[name] && sha256(productB) === expectedLiveSha256[name], `${name} browser-live SHA 不符合绑定证据。`);
    const product = decodePngRgba(productA); const repeat = decodePngRgba(productB); requireCondition(product.width === 708 && product.height === 385 && repeat.width === 708 && repeat.height === 385, `${name} 产品 PNG 必须为 708×385。`);
    const repeatComparison = compareRgbaPixels(product, repeat); requireCondition(repeatComparison.status === 'matched', `${name} browser-live A/B 不一致。`);
    const runAPath = resolve(runADirectory, `${name}.png`); const runBPath = resolve(runBDirectory, `${name}.png`); writeFileSync(runAPath, productA); writeFileSync(runBPath, productB);
    const oracleFullPath = resolve(goldenViews[name]!.goldenPath as string); const oracleFullBytes = readFileSync(oracleFullPath); const oracleFull = decodePngRgba(oracleFullBytes);
    requireCondition(oracleFull.width === 708 && oracleFull.height === 483, `${name} Oracle golden 必须是 708×483 完整窗口。`);
    const crop = goldenViews[name]!.crop as Record<string, number>; requireCondition(crop.left === 0 && crop.top === 0 && crop.width === 708 && crop.height === 483, `${name} Oracle 完整窗口 crop 元数据不一致。`);
    const oracleCropBytes = await sharp(oracleFullBytes).extract({ left: 0, top: 98, width: 708, height: 385 }).png({ compressionLevel: 9, adaptiveFiltering: false, palette: false }).toBuffer();
    const oracle = decodePngRgba(oracleCropBytes); const comparison = compareRgbaPixels(oracle, product); const differencePath = resolve(differenceDirectory, `${name}.png`); await writeDifference(differencePath, oracle, product);
    renderings.push({ name, view: chartViews[name].view, chartStyle: chartViews[name].chartStyle, showMeanMarker: chartViews[name].showMeanMarker, product: { sourceAPath: liveAPath, sourceBPath: liveBPath, runAPath, runBPath, width: product.width, height: product.height, sha256: sha256(productA), repeatSha256: sha256(productB), byteLength: productA.byteLength, repeat: { ...repeatComparison } }, oracle: { fullWindowPath: oracleFullPath, fullWindowSha256: sha256(oracleFullBytes), fullWindowWidth: oracleFull.width, fullWindowHeight: oracleFull.height, contentCrop: { left: 0, top: 98, width: 708, height: 385 }, contentCropSha256: sha256(oracleCropBytes), contentCropByteLength: oracleCropBytes.byteLength }, comparison: { ...comparison, differencePath, exactPixelMatch: comparison.status === 'matched' } });
  }
  const productPngsRepeatable = renderings.every((item) => { const product = item.product as Record<string, unknown>; return product.sha256 === product.repeatSha256; });
  const strictCrossRendererPixelParity = renderings.every((item) => (item.comparison as Record<string, unknown>).exactPixelMatch === true);
  const artifact = { schemaVersion: '1.0.0', evidenceType: 'critical-path-product-browser-raster-evidence', status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different', generatedAt: simulation.createdAt, sources: { replay: { path: replayPath, sha256: expectedReplaySha256, runId: simulation.runId, modelHash: simulation.modelHash, resultVersion: simulation.resultVersion }, publicInputEvidence: { path: inputPath, sha256: expectedInputSha256 }, rendererConformance: { path: rendererPath, sha256: renderer.sha256 }, oracleChartGolden: { path: goldenPath, sha256: readJson<Record<string, unknown>>(goldenPath).sha256 }, workbookSha256: expectedWorkbookSha256, forecastReference: 'Model!U4' }, rendering: { chain: 'in-app-browser-production-svg-canvas-native-png', productionComponent: 'src/App.tsx:ChartSvg', browserRuntime: true, browserScreenshot: false, captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL', width: 708, height: 385, noScaling: true, noInterpolation: true }, replayContract: { executionMode: 'external-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, productModelReplay: false, productRunId: null, autonomousRngParity: false }, renderings, acceptance: { productPngsAvailable: true, productPngsRepeatable, oracleABRepeatable: true, oracleContentCropBound: true, exactExternalSequenceBound: true, strictCrossRendererPixelParity, browserRgbaPixelParity: false, autonomousRngParity: false }, diagnostics: ['产品图像来自 in-app browser 生产 ChartSvg，经 DevelopmentAcceptanceRaster canvas.toDataURL 生成，不是 SSR/窗口截图。', 'Oracle 源为 708×483 完整窗口；本证据逐图按绑定合同从原图内存裁切 left=0/top=98/708×385，未把完整窗口冒充内容区。', '频率三图为 Probability 视图并启用均值标记；累计与反向累计使用各自视图。', '均值标记已按最新产品要求恢复为绘图区内的均值竖线、白底蓝边方块和“平均值 = …”文字；方块根据均值位置自动选择左右侧并保持在绘图区内。', strictCrossRendererPixelParity ? '五图跨渲染器逐像素一致。' : '五图已完成逐像素比较；差异保持 different，不升级为 parity。'], runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true } };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8'); console.log(JSON.stringify({ outputPath, status: artifact.status, productPngsRepeatable, strictCrossRendererPixelParity, renderings: renderings.map((item) => ({ name: item.name, sha256: (item.product as Record<string, unknown>).sha256, differingPixels: (item.comparison as Record<string, unknown>).differingPixels, exactPixelRatio: (item.comparison as Record<string, unknown>).exactPixelRatio })) }, null, 2));
}
await main();
