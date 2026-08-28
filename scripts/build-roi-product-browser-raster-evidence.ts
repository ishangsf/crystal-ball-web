import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { parseOpenModelDocument } from '../src/model/openModel';
import { compareRgbaPixels, decodePngRgba, type RgbaImage } from './lib/pngPixelComparison';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json');
const inputPath = resolve(root, 'artifacts/roi-public-trial-input-evidence.json');
const rendererPath = resolve(root, 'artifacts/roi-irr-oracle-sequence-renderer-conformance.json');
const goldenPath = resolve(root, 'artifacts/roi-irr-oracle-chart-golden.json');
const browserRoot = resolve(root, 'artifacts/roi-product-browser-charts');
const differenceDirectory = resolve(browserRoot, 'difference');
const outputPath = resolve(root, 'artifacts/roi-product-browser-raster-evidence.json');
const expectedReplaySha256 = '8ECA1CD3B1E64936B97B6453C4A44647723B65A3B67BC98074A116F44BC09956';
const expectedInputSha256 = '32CE8AAAEABA8D9408890577D53B1DA14A98DF553A6C1E1A9F43C8AEF35BA6A6';
const expectedRendererSha256 = '7827999EE95C4A7072D9D1381BA2EC1DD165C79C99AC49AAA7057F20A3B29FD0';
const expectedGoldenSha256 = 'CF23232A688F3A94649CCEB48BD0864D9C6D32721514D3BC26CA65F44116A8A8';
const expectedWorkbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';

type ChartName = 'frequency-column' | 'frequency-area' | 'frequency-outline' | 'cumulative-outline' | 'reverse-cumulative-outline';
const charts: Array<{ name: ChartName; productName: string; view: 'Probability' | 'Cumulative' | 'Reverse Cumulative'; style: 'column' | 'area' | 'outline'; mean: boolean; sha256: string }> = [
  { name: 'frequency-column', productName: 'frequency-column.png', view: 'Probability', style: 'column', mean: true, sha256: '428DC73DCFAB5F4D6C2BF8634C2A3ADF10D244E943AAC1EF5BF45B10296B378E' },
  { name: 'frequency-area', productName: 'frequency-area.png', view: 'Probability', style: 'area', mean: true, sha256: '9FF91E17299273A3D56F19120A993CA61DFB0CBA44F00E08B7A1057A65A5608B' },
  { name: 'frequency-outline', productName: 'frequency-outline.png', view: 'Probability', style: 'outline', mean: true, sha256: '405AB9703D3B0E61F70FA1B9E6BB0815DEDA80354A753D8C6A0AC31378A2682F' },
  { name: 'cumulative-outline', productName: 'cumulative.png', view: 'Cumulative', style: 'outline', mean: true, sha256: 'EDB60B3051A0C6B479D605DFD5C8EC88B343D4B08E3A8473839349DC69309E5A' },
  { name: 'reverse-cumulative-outline', productName: 'reverse-cumulative.png', view: 'Reverse Cumulative', style: 'outline', mean: true, sha256: 'B0C296570BA5D2C293363ADFC9BDEFD7D304DEB04F5C4B092866E2BDA2BBEDA2' },
];

function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): { value: T; sha256: string } { const bytes = readFileSync(path); return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) }; }
async function writeDifference(path: string, reference: RgbaImage, actual: RgbaImage): Promise<void> {
  requireCondition(reference.width === actual.width && reference.height === actual.height, '差异图尺寸不一致。');
  const pixels = new Uint8Array(actual.data.length);
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = Math.min(255, Math.abs(reference.data[index]! - actual.data[index]!) * 4);
    pixels[index + 1] = Math.min(255, Math.abs(reference.data[index + 1]! - actual.data[index + 1]!) * 4);
    pixels[index + 2] = Math.min(255, Math.abs(reference.data[index + 2]! - actual.data[index + 2]!) * 4);
    pixels[index + 3] = 255;
  }
  await sharp(Buffer.from(pixels), { raw: { width: actual.width, height: actual.height, channels: 4 } }).png({ compressionLevel: 9, adaptiveFiltering: false, palette: false }).toFile(path);
}

async function main(): Promise<void> {
  const replay = readJson<Record<string, unknown>>(replayPath);
  requireCondition(replay.sha256 === expectedReplaySha256, 'ROI external forecast replay SHA 不一致。');
  const document = parseOpenModelDocument(JSON.stringify(replay.value));
  const simulation = document.results.simulation;
  requireCondition(simulation?.executionMode === 'external-forecast-sequence' && simulation.completedTrials === 1000, 'ROI external forecast replay 运行合同无效。');
  requireCondition(simulation.runConfiguration.seed === 999 && simulation.runConfiguration.samplingMethod === 'monte-carlo' && simulation.runConfiguration.useSameRandomNumbers === true && simulation.runConfiguration.percentileDirection === 'below', 'ROI 运行配置不一致。');
  requireCondition(simulation.formulaReplay?.status === 'blocked-non-bit-exact' && simulation.formulaReplay.exactMatchCount === 147 && simulation.formulaReplay.mismatchCount === 853, 'ROI 公式非逐位一致诊断缺失。');
  requireCondition(simulation.oracleChartContract?.version === '1.1.0' && simulation.oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-708x385-v1' && simulation.oracleChartContract.valueLabelFormat === 'percentage' && simulation.oracleChartContract.automaticDisplay.standardDeviations === 2.8 && simulation.oracleChartContract.automaticDisplay.includeMaximum === true, 'ROI 708x385 百分比图形合同无效。');
  requireCondition(simulation.oracleChartContract.xAxisTicks?.minimum === 0.32 && simulation.oracleChartContract.xAxisTicks.maximum === 0.68 && simulation.oracleChartContract.xAxisTicks.step === 0.04, 'ROI 横轴主刻度合同无效。');
  requireCondition(simulation.oracleChartContract.frequencyAxisTicks?.minimum === 0 && simulation.oracleChartContract.frequencyAxisTicks.maximum === 52 && simulation.oracleChartContract.frequencyAxisTicks.step === 4, 'ROI 频数轴主刻度合同无效。');

  const input = readJson<Record<string, unknown>>(inputPath);
  const renderer = readJson<Record<string, unknown>>(rendererPath);
  const golden = readJson<Record<string, unknown>>(goldenPath);
  requireCondition(input.sha256 === expectedInputSha256 && input.value.status === 'captured-public-trial-sequences', 'ROI public trial evidence 无效。');
  requireCondition(renderer.sha256 === expectedRendererSha256 && renderer.value.status === 'renderer-bin-conformance-matched', 'ROI renderer conformance 无效。');
  requireCondition(golden.sha256 === expectedGoldenSha256 && golden.value.status === 'completed', 'ROI Oracle chart golden 无效。');
  const goldenSource = golden.value.source as Record<string, unknown>;
  requireCondition(goldenSource.workbookSha256 === expectedWorkbookSha256 && goldenSource.forecastReference === 'ROI Model!D15', 'ROI Oracle golden 来源不一致。');
  const goldenViews = golden.value.views as Record<ChartName, Record<string, unknown>>;
  mkdirSync(differenceDirectory, { recursive: true });

  const renderings: Array<Record<string, unknown>> = [];
  for (const chart of charts) {
    const productAPath = resolve(browserRoot, 'run-a', chart.productName);
    const productBPath = resolve(browserRoot, 'run-b', chart.productName);
    const productABytes = readFileSync(productAPath);
    const productBBytes = readFileSync(productBPath);
    requireCondition(sha256(productABytes) === chart.sha256 && sha256(productBBytes) === chart.sha256, `${chart.name} 产品 A/B SHA 不一致。`);
    const product = decodePngRgba(productABytes);
    const repeat = decodePngRgba(productBBytes);
    requireCondition(product.width === 708 && product.height === 385 && repeat.width === 708 && repeat.height === 385, `${chart.name} 产品尺寸不是 708x385。`);
    const repeatComparison = compareRgbaPixels(product, repeat);
    requireCondition(repeatComparison.status === 'matched', `${chart.name} 产品浏览器 A/B 不一致。`);

    const view = goldenViews[chart.name];
    requireCondition(view, `${chart.name} Oracle golden 缺失。`);
    const oracleFullPath = resolve(view.goldenPath as string);
    const oracleFullBytes = readFileSync(oracleFullPath);
    const oracleFull = decodePngRgba(oracleFullBytes);
    requireCondition(oracleFull.width === 708 && oracleFull.height === 483, `${chart.name} Oracle 原图不是 708x483。`);
    const oracleCropBytes = await sharp(oracleFullBytes).extract({ left: 0, top: 98, width: 708, height: 385 }).png({ compressionLevel: 9, adaptiveFiltering: false, palette: false }).toBuffer();
    const comparison = compareRgbaPixels(decodePngRgba(oracleCropBytes), product);
    const differencePath = resolve(differenceDirectory, `${chart.name}.png`);
    await writeDifference(differencePath, decodePngRgba(oracleCropBytes), product);
    renderings.push({ name: chart.name, view: chart.view, chartStyle: chart.style, showMeanMarker: chart.mean, product: { sourceAPath: productAPath, sourceBPath: productBPath, width: product.width, height: product.height, sha256: chart.sha256, repeatSha256: chart.sha256, repeat: repeatComparison }, oracle: { fullWindowPath: oracleFullPath, fullWindowSha256: sha256(oracleFullBytes), contentCrop: { left: 0, top: 98, width: 708, height: 385 }, contentCropSha256: sha256(oracleCropBytes) }, comparison: { ...comparison, differencePath, exactPixelMatch: comparison.status === 'matched' } });
  }

  const strictCrossRendererPixelParity = renderings.every((item) => (item.comparison as Record<string, unknown>).exactPixelMatch === true);
  const artifact = {
    schemaVersion: '1.0.0', evidenceType: 'roi-product-browser-raster-evidence', status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different', generatedAt: simulation.createdAt,
    sources: { replay: { path: replayPath, sha256: replay.sha256, runId: simulation.runId, modelHash: simulation.modelHash }, publicInputEvidence: { path: inputPath, sha256: input.sha256 }, rendererConformance: { path: rendererPath, sha256: renderer.sha256 }, oracleChartGolden: { path: goldenPath, sha256: golden.sha256 }, workbookSha256: expectedWorkbookSha256, forecastReference: 'ROI Model!D15' },
    rendering: { chain: 'in-app-browser-production-svg-canvas-native-png', productionComponent: 'src/App.tsx:ChartSvg', browserRuntime: true, browserScreenshot: false, captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL', width: 708, height: 385, noScaling: true, noInterpolation: true },
    replayContract: { executionMode: 'external-forecast-sequence', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, valueLabelFormat: 'percentage', automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 }, frequencyAxisTicks: { minimum: 0, maximum: 52, step: 4 }, oracleForecastValuesExact: true, formulaReplayExact: false, autonomousRngParity: false },
    renderings,
    acceptance: { productPngsAvailable: true, productPngsRepeatable: true, oracleABRepeatable: true, oracleContentCropBound: true, exactOracleForecastSequenceBound: true, strictCrossRendererPixelParity, browserRgbaPixelParity: false, autonomousFormulaParity: false, autonomousRngParity: false },
    diagnostics: ['产品图像来自 in-app browser 的生产 ChartSvg，经 DevelopmentAcceptanceRaster canvas.toDataURL 生成，不是 SSR 或窗口截图。', 'Oracle 源为 708x483 完整窗口；逐图按已绑定内容区裁切 left=0/top=98/708x385 后比较。', '频率柱形、面积、轮廓以及累计、反向累计图默认显示绘图区内均值竖线与白底蓝边“平均值 = …”方块；统计量与百分位数表格不显示均值标记。', '预测值逐项绑定 Oracle 公开 D15 输出；公式回放仅 147/1000 binary64 exact，因此不得宣称自主公式或 RNG 一致。', strictCrossRendererPixelParity ? '五图逐像素一致。' : '五图已逐像素比较且存在差异，状态保持 different。'],
    runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ outputPath, status: artifact.status, renderings: renderings.map((item) => ({ name: item.name, ...(item.comparison as Record<string, unknown>) })) }, null, 2));
}

await main();
