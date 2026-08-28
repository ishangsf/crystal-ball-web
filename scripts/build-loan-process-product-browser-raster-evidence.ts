import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { parseOpenModelDocument } from '../src/model/openModel';
import { probabilityBetweenValuesInterpolated } from '../src/engine/statistics';
import { compareRgbaPixels, decodePngRgba, type RgbaImage } from './lib/pngPixelComparison';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json');
const inputPath = resolve(root, 'artifacts/loan-process-public-trial-input-evidence.json');
const rendererPath = resolve(root, 'artifacts/loan-process-oracle-sequence-renderer-conformance.json');
const goldenPath = resolve(root, 'artifacts/loan-process-oracle-chart-golden.json');
const productRunADirectory = resolve(root, 'artifacts/loan-process-product-browser-charts/run-a');
const productRunBDirectory = resolve(root, 'artifacts/loan-process-product-browser-charts/run-b');
const differenceDirectory = resolve(root, 'artifacts/loan-process-product-browser-charts/difference');
const outputPath = resolve(root, 'artifacts/loan-process-product-browser-raster-evidence.json');

const expectedReplaySha256 = '89DCF944C86C3C71FD2C9E986ED3973C644A1E1B4AAA15AE4225DB0B60A26B92';
const expectedInputSha256 = 'C5C2CB06FC50657E16AE7E8548A0EB32C56495F0E511DDF33A9DF4DFF80268B6';
const expectedRendererSha256 = '72DAC3AC7111BB81BE3F79FFE1BDDB89E90E33A4FB1FB203B65D3B9A908F6D82';
const expectedGoldenSha256 = '64F06B6CF8A39A00631FF14C5B4BF2B82DF67CA76A802BE811227D6B9EFACC6F';
const expectedWorkbookSha256 = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const expectedForecastReference = 'Model!C26';
const expectedEvidenceId = 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW';
const expectedContentLayout = {
  certaintyFooter: 'excluded',
  plot: { x: 74, y: 60, width: 703, height: 242, baseline: 302 },
  xAxisTicks: { minimum: 57, maximum: 120, step: 3 },
  probabilityAxisTicks: { minimum: 0, maximum: 0.05, step: 0.01 },
  frequencyAxisTicks: { minimum: 0, maximum: 45, step: 5 },
  meanLabelDecimals: 0,
  unit: 'hours',
  legend: '预测值',
} as const;

type ChartName = 'frequency-column' | 'frequency-area' | 'frequency-outline' | 'cumulative-outline' | 'reverse-cumulative-outline';
const chartNames: ChartName[] = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'];
type ChartView = { view: 'Probability' | 'Cumulative' | 'Reverse Cumulative'; chartStyle: 'column' | 'area' | 'outline'; showMeanMarker: boolean };
const chartViews: Record<ChartName, ChartView> = {
  'frequency-column': { view: 'Probability', chartStyle: 'column', showMeanMarker: true },
  'frequency-area': { view: 'Probability', chartStyle: 'area', showMeanMarker: true },
  'frequency-outline': { view: 'Probability', chartStyle: 'outline', showMeanMarker: true },
  'cumulative-outline': { view: 'Cumulative', chartStyle: 'outline', showMeanMarker: true },
  'reverse-cumulative-outline': { view: 'Reverse Cumulative', chartStyle: 'outline', showMeanMarker: true },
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

function validatePartialChartCompatibility(simulation: ReturnType<typeof parseOpenModelDocument>['results']['simulation']): void {
  const compatibility = simulation?.chartCompatibility;
  requireCondition(compatibility?.status === 'partial', 'Loan replay 必须声明 partial chartCompatibility。');
  requireCondition(compatibility.reason === 'oracle-chart-endpoint-policy-unresolved', 'Loan chart endpoint 状态不一致。');
  requireCondition(compatibility.sourceEvidenceId === expectedEvidenceId, 'Loan chart sourceEvidenceId 不一致。');
  requireCondition(compatibility.rendererEvidenceSha256 === expectedRendererSha256, 'Loan renderer evidence SHA 不一致。');
  requireCondition(compatibility.layout.version === '1.0.0'
    && compatibility.layout.layoutProfileId === 'oracle-cb-11.1-forecast-content-841x406-v1'
    && compatibility.layout.nativeContentCrop.width === 841
    && compatibility.layout.nativeContentCrop.height === 406, 'Loan chart layout profile 不一致。');
  requireCondition(compatibility.automaticDisplay.standardDeviations === 2.8
    && Array.isArray(compatibility.automaticDisplay.includeMaximumCandidates)
    && compatibility.automaticDisplay.includeMaximumCandidates.length === 2
    && compatibility.automaticDisplay.includeMaximumCandidates[0] === false
    && compatibility.automaticDisplay.includeMaximumCandidates[1] === true
    && compatibility.automaticDisplay.renderingFallback === true, 'Loan chart endpoint候选合同不完整。');
  requireCondition(compatibility.presentation?.certainty.lower === null
    && compatibility.presentation.certainty.upper === 96
    && compatibility.presentation.certainty.intervalBoundary === 'closed'
    && compatibility.presentation.certainty.probabilityMethod === 'oracle-linear-interpolated-empirical-cdf', 'Loan certainty presentation 合同不完整。');
  const contentLayout = compatibility.presentation.contentLayout;
  requireCondition(contentLayout !== undefined
    && contentLayout.certaintyFooter === expectedContentLayout.certaintyFooter
    && contentLayout.plot.x === expectedContentLayout.plot.x
    && contentLayout.plot.y === expectedContentLayout.plot.y
    && contentLayout.plot.width === expectedContentLayout.plot.width
    && contentLayout.plot.height === expectedContentLayout.plot.height
    && contentLayout.plot.baseline === expectedContentLayout.plot.baseline
    && contentLayout.xAxisTicks.minimum === expectedContentLayout.xAxisTicks.minimum
    && contentLayout.xAxisTicks.maximum === expectedContentLayout.xAxisTicks.maximum
    && contentLayout.xAxisTicks.step === expectedContentLayout.xAxisTicks.step
    && contentLayout.probabilityAxisTicks.minimum === expectedContentLayout.probabilityAxisTicks.minimum
    && contentLayout.probabilityAxisTicks.maximum === expectedContentLayout.probabilityAxisTicks.maximum
    && contentLayout.probabilityAxisTicks.step === expectedContentLayout.probabilityAxisTicks.step
    && contentLayout.frequencyAxisTicks.minimum === expectedContentLayout.frequencyAxisTicks.minimum
    && contentLayout.frequencyAxisTicks.maximum === expectedContentLayout.frequencyAxisTicks.maximum
    && contentLayout.frequencyAxisTicks.step === expectedContentLayout.frequencyAxisTicks.step
    && contentLayout.meanLabelDecimals === expectedContentLayout.meanLabelDecimals
    && contentLayout.unit === expectedContentLayout.unit
    && contentLayout.legend === expectedContentLayout.legend, 'Loan contentLayout 合同不完整。');
}

async function main(): Promise<void> {
  const replayBytes = readFileSync(replayPath);
  requireCondition(sha256(replayBytes) === expectedReplaySha256, 'Loan external-sequence replay SHA-256 不一致。');
  const replay = parseOpenModelDocument(replayBytes.toString('utf8'));
  const simulation = replay.results.simulation;
  requireCondition(simulation?.executionMode === 'external-sequence'
    && simulation.completedTrials === 1000
    && simulation.runConfiguration.requestedTrials === 1000
    && simulation.runConfiguration.seed === 999
    && simulation.runConfiguration.samplingMethod === 'monte-carlo'
    && simulation.runConfiguration.useSameRandomNumbers === true
    && simulation.runConfiguration.percentileDirection === 'below', 'Loan replay 运行谱系无效。');
  validatePartialChartCompatibility(simulation);
  const forecastObject = replay.model.objects.find((item) => item.kind === 'forecast' && item.sheet === 'Model' && item.address === 'C26');
  requireCondition(forecastObject !== undefined, 'Loan replay 缺少 Model!C26 forecast 对象。');
  const forecastSeries = simulation.forecasts[forecastObject.id];
  requireCondition(forecastSeries !== undefined && forecastSeries.values.length === 1000 && forecastSeries.values.every(Number.isFinite), 'Loan replay C26 逐试验值不完整。');
  const certaintyProbability = probabilityBetweenValuesInterpolated(forecastSeries.values, null, 96);
  requireCondition(Object.is(certaintyProbability, 0.714063900449553) && (certaintyProbability * 100).toFixed(2) === '71.41', 'Loan certainty presentation 96 上界概率不是 71.41% 的公开证据值。');

  const input = readJson<Record<string, unknown>>(inputPath);
  requireCondition(input.sha256 === expectedInputSha256 && input.value.status === 'captured-public-trial-sequences', 'Loan public input evidence SHA/status 不一致。');
  const inputSources = input.value.sources as Record<string, unknown>;
  requireCondition((inputSources.oracleWorkbook as Record<string, unknown>).sha256 === expectedWorkbookSha256, 'Loan input evidence workbook SHA 不一致。');
  const formulaReplay = input.value.formulaReplay as Record<string, unknown>;
  requireCondition(formulaReplay.status === 'ready' && formulaReplay.exactMatchCount === 1000 && formulaReplay.maxAbsoluteDifference === 0, 'Loan formula replay 未通过 1000/1000 exact。');

  const renderer = readJson<Record<string, unknown>>(rendererPath);
  requireCondition(renderer.sha256 === expectedRendererSha256, 'Loan renderer evidence SHA 不一致。');
  requireCondition(renderer.value.status === 'blocked-chart-endpoint-policy-unresolved', 'Loan renderer evidence 状态不符合 endpoint 未决合同。');
  const rendererSources = renderer.value.sources as Record<string, unknown>;
  requireCondition(rendererSources.workbookSha256 === expectedWorkbookSha256 && rendererSources.forecastReference === expectedForecastReference, 'Loan renderer 来源不一致。');
  const rendererAcceptance = renderer.value.acceptance as Record<string, unknown>;
  requireCondition(rendererAcceptance.exactExternalSequenceBound === true && rendererAcceptance.oracleBinsMatched === true && rendererAcceptance.endpointPolicyResolved === false, 'Loan renderer endpoint 审计不完整。');

  const golden = readJson<Record<string, unknown>>(goldenPath);
  requireCondition(golden.sha256 === expectedGoldenSha256 && golden.value.status === 'completed', 'Loan Oracle chart golden SHA/status 不一致。');
  const goldenSource = golden.value.source as Record<string, unknown>;
  requireCondition(goldenSource.workbookSha256 === expectedWorkbookSha256 && goldenSource.forecastReference === expectedForecastReference, 'Loan Oracle golden 来源不一致。');
  const goldenViews = golden.value.views as Record<string, Record<string, unknown>>;
  for (const name of chartNames) {
    const goldenView = goldenViews[name];
    requireCondition(goldenView !== undefined && goldenView.stableContentEqual === true && typeof goldenView.goldenPath === 'string', `${name} Loan golden 缺少稳定内容。`);
    const crop = goldenView.crop as Record<string, number>;
    requireCondition(crop.left === 0 && crop.top === 47 && crop.width === 841 && crop.height === 406, `${name} Loan golden crop 合同不一致。`);
  }

  mkdirSync(differenceDirectory, { recursive: true });
  const renderings: Array<Record<string, unknown>> = [];
  for (const name of chartNames) {
    const productAPath = resolve(productRunADirectory, `${name}.png`);
    const productBPath = resolve(productRunBDirectory, `${name}.png`);
    const productABytes = readFileSync(productAPath);
    const productBBytes = readFileSync(productBPath);
    const product = decodePngRgba(productABytes);
    const repeat = decodePngRgba(productBBytes);
    requireCondition(product.width === 841 && product.height === 406 && repeat.width === 841 && repeat.height === 406, `${name} Loan 产品 PNG 必须为 841×406。`);
    const repeatComparison = compareRgbaPixels(product, repeat);
    requireCondition(repeatComparison.status === 'matched', `${name} Loan 产品 A/B PNG 不一致。`);
    const goldenView = goldenViews[name]!;
    const oraclePath = resolve(goldenView.goldenPath as string);
    const oracleBytes = readFileSync(oraclePath);
    requireCondition(sha256(oracleBytes) === goldenView.croppedSha256A && goldenView.croppedSha256A === goldenView.croppedSha256B, `${name} Loan Oracle 黄金 SHA 不一致。`);
    const oracle = decodePngRgba(oracleBytes);
    requireCondition(oracle.width === 841 && oracle.height === 406, `${name} Loan Oracle 内容黄金必须为 841×406。`);
    const comparison = compareRgbaPixels(oracle, product);
    const differencePath = resolve(differenceDirectory, `${name}.png`);
    await writeDifference(differencePath, oracle, product);
    const view = chartViews[name];
    renderings.push({
      name,
      view: view.view,
      chartStyle: view.chartStyle,
      showMeanMarker: view.showMeanMarker,
      product: { sourceAPath: productAPath, sourceBPath: productBPath, runAPath: productAPath, runBPath: productBPath, width: product.width, height: product.height, sha256: sha256(productABytes), repeatSha256: sha256(productBBytes), byteLength: productABytes.byteLength, repeat: { ...repeatComparison } },
      oracle: { path: oraclePath, stableContentPath: oraclePath, stableContentSha256: sha256(oracleBytes), width: oracle.width, height: oracle.height, crop: goldenView.crop, sourceWindowCrop: goldenView.crop },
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
    evidenceType: 'loan-process-product-browser-raster-evidence',
    status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-different',
    generatedAt: simulation.createdAt,
    sources: {
      replay: { path: replayPath, sha256: expectedReplaySha256, runId: simulation.runId, modelHash: simulation.modelHash, resultVersion: simulation.resultVersion },
      publicInputEvidence: { path: inputPath, sha256: expectedInputSha256 },
      rendererConformance: { path: rendererPath, sha256: expectedRendererSha256 },
      oracleChartGolden: { path: goldenPath, sha256: expectedGoldenSha256 },
      workbookSha256: expectedWorkbookSha256,
      forecastReference: expectedForecastReference,
      sourceEvidenceId: expectedEvidenceId,
    },
    rendering: { chain: 'in-app-browser-production-svg-canvas-native-png', productionComponent: 'src/App.tsx:ChartSvg', browserRuntime: true, browserScreenshot: false, captureApi: 'DevelopmentAcceptanceRaster canvas.toDataURL', width: 841, height: 406, noScaling: true, noInterpolation: true },
    replayContract: {
      executionMode: 'external-sequence',
      trials: 1000,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
      bins: 50,
      automaticDisplay: { standardDeviations: 2.8, includeMaximumCandidates: [false, true], endpointPolicyResolved: false, renderingFallback: true },
      productModelReplay: false,
      productRunId: null,
      autonomousRngParity: false,
      fullParity: false,
    },
    certaintyPresentation: {
      lower: null,
      upper: 96,
      intervalBoundary: 'closed',
      probabilityMethod: 'oracle-linear-interpolated-empirical-cdf',
      probability: certaintyProbability,
      percentage: Number((certaintyProbability * 100).toFixed(2)),
      sampleCount: forecastSeries.values.length,
      contentLayout: expectedContentLayout,
    },
    renderings,
    acceptance: {
      productPngsAvailable: true,
      productPngsRepeatable,
      oracleABRepeatable: true,
      oracleContentCropBound: true,
      exactExternalSequenceBound: true,
      endpointPolicyResolved: false,
      strictCrossRendererPixelParity,
      browserRgbaPixelParity: strictCrossRendererPixelParity,
      autonomousRngParity: false,
      fullParity: false,
    },
    diagnostics: [
      '产品图像来自 in-app browser 生产 ChartSvg，经 DevelopmentAcceptanceRaster canvas.toDataURL 生成原生 841×406 PNG；不是 SSR、窗口截图或 Oracle 图像复制。',
      'Loan A/B 产品五图逐图字节与 RGBA 一致；本证据不改写既有 run-a/run-b 输入。',
      'Oracle 黄金已按 841×489 原生窗口 left=0/top=47 裁为稳定 841×406 内容区；本证据直接比较该黄金，未缩放、未插值。',
      'Loan 2.8σ 的 includeMaximum=true/false 候选均可复现，端点策略仍未决；因此不将图形证据升级为已绑定 oracleChartContract。',
      'Loan certainty presentation 绑定 -∞/96 闭区间线性经验 CDF，C26 1000 条公开序列概率为 0.714063900449553（71.41%）。',
      strictCrossRendererPixelParity ? '五图跨渲染器逐像素一致；该结论仅限本 evidence 的绑定图像。' : '五图已逐像素比较；差异保持 strict-pixel-parity-different，不升级为 Oracle 或完整 parity。',
    ],
    runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  };
  writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, productPngsRepeatable, strictCrossRendererPixelParity, renderings: renderings.map((item) => ({ name: item.name, sha256: (item.product as Record<string, unknown>).sha256, differingPixels: (item.comparison as Record<string, unknown>).differingPixels, exactPixelRatio: (item.comparison as Record<string, unknown>).exactPixelRatio })) }, null, 2)}\n`);
}

await main();
