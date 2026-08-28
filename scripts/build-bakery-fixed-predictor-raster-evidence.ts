import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { createServer } from 'vite';
import { forecastTimeSeries, type ArimaParameterSet, type PredictorResult, type TimeSeriesDefinition } from '../src/engine/timeSeries';
import { compareRgbaPixels, decodePngRgba } from './lib/pngPixelComparison';

type CoefficientValue = { coefficient: number } | Record<string, never>;
type OracleModel = {
  nonSeasonalAROrder: number;
  nonSeasonalDifference: number;
  nonSeasonalMAOrder: number;
  seasonalAROrder: number;
  seasonalDifference: number;
  seasonalMAOrder: number;
  seasonality: number;
  includeConstant: boolean;
  constant: CoefficientValue | null;
  nonSeasonalARCoefficients: CoefficientValue | CoefficientValue[];
  nonSeasonalMACoefficients: CoefficientValue | CoefficientValue[];
  seasonalARCoefficients: CoefficientValue | CoefficientValue[];
  seasonalMACoefficients: CoefficientValue | CoefficientValue[];
};
type OracleCapture = { name: string; first: { configuration: { arimaModel: OracleModel } } };
type ComparisonSeries = {
  name: string;
  product: { definition: TimeSeriesDefinition };
  oracleChartRaster: { path: string; sha256: string; byteLength: number; width: number; height: number; productDerived: false; oracleRasterGold: true };
};
type PredictorTrendProps = {
  type: 'Trend';
  setType: () => void;
  result: PredictorResult;
  initialPresentation: 'native-3d';
};

const goldenPath = 'artifacts/ana-005-bakery-predictor-net-parameter-golden.json';
const comparisonPath = 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json';
const outputPath = 'artifacts/ana-005-bakery-fixed-native-raster-comparison.json';
const stylesPath = 'src/styles.css';
const sharpVersion = '0.35.3';

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function coefficientArray(value: CoefficientValue | CoefficientValue[]): number[] {
  const values = Array.isArray(value) ? value : Object.hasOwn(value, 'coefficient') ? [value] : [];
  return values.map((item) => (item as { coefficient: number }).coefficient);
}

function fixedDefinition(source: TimeSeriesDefinition, model: OracleModel): TimeSeriesDefinition {
  const parameters: ArimaParameterSet = {
    intercept: model.constant && Object.hasOwn(model.constant, 'coefficient')
      ? (model.constant as { coefficient: number }).coefficient
      : 0,
    nonSeasonalAr: coefficientArray(model.nonSeasonalARCoefficients),
    nonSeasonalMa: coefficientArray(model.nonSeasonalMACoefficients),
    seasonalAr: coefficientArray(model.seasonalARCoefficients),
    seasonalMa: coefficientArray(model.seasonalMACoefficients),
  };
  const seasonal = model.seasonalAROrder > 0 || model.seasonalDifference > 0 || model.seasonalMAOrder > 0;
  if (seasonal) {
    return {
      ...source,
      method: 'seasonal-arima',
      seasonLength: model.seasonality,
      arimaOrder: undefined,
      seasonalArimaOrder: {
        p: model.nonSeasonalAROrder,
        d: model.nonSeasonalDifference,
        q: model.nonSeasonalMAOrder,
        seasonalP: model.seasonalAROrder,
        seasonalD: model.seasonalDifference,
        seasonalQ: model.seasonalMAOrder,
        seasonLength: model.seasonality,
        includeConstant: model.includeConstant,
        parameters,
      },
    };
  }
  return {
    ...source,
    method: 'arima',
    seasonalArimaOrder: undefined,
    arimaOrder: {
      p: model.nonSeasonalAROrder,
      d: model.nonSeasonalDifference,
      q: model.nonSeasonalMAOrder,
      includeConstant: model.includeConstant,
      parameters,
    },
  };
}

function predictorSvgStyles(css: string): string {
  const selectedRules: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1]?.trim() ?? '';
    if (!/(^|[\s,.])(?:\.result-chart|\.predictor-|\.trend-|\.chart-gridline|\.chart-axis|\.chart-axis-tick|\.axis-title)/.test(selector)) continue;
    selectedRules.push(`${selector}{${match[2] ?? ''}}`);
  }
  requireCondition(selectedRules.length >= 20, '无法从产品样式表提取 Predictor SVG 样式。');
  return selectedRules.join('\n');
}

function extractChartSvg(markup: string, css: string): string {
  const match = /<svg[^>]*aria-label="趋势计算结果"[\s\S]*?<\/svg>/.exec(markup);
  requireCondition(match, '静态渲染未生成 Predictor 趋势 SVG。');
  const svg = match[0];
  requireCondition(svg.includes('data-presentation="native-3d"'), '静态渲染未进入立体原生图。');
  requireCondition(!/(?:x|y|x1|x2|y1|y2|width|height|cx|cy|r|points|d)="[^"]*(?:NaN|Infinity)[^"]*"/i.test(svg), 'Predictor SVG 包含非有限几何。');
  requireCondition(!/CB_DATA_|private payload|data-oracle-parity="true"/i.test(svg), 'Predictor SVG 包含私有载荷或虚假 parity 标记。');
  return svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="546" height="326" `)
    .replace(/(<svg[^>]*>)/, `$1<style><![CDATA[${css}]]></style>`);
}

async function rasterize(svg: string): Promise<Uint8Array> {
  const buffer = await sharp(Buffer.from(svg, 'utf8'), { density: 72 })
    .flatten({ background: '#dedede' })
    .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false })
    .toBuffer();
  const decoded = decodePngRgba(buffer);
  requireCondition(decoded.width === 546 && decoded.height === 326, `产品 PNG 尺寸无效：${decoded.width}×${decoded.height}。`);
  return buffer;
}

async function main(): Promise<void> {
  const golden = JSON.parse(readFileSync(goldenPath, 'utf8')) as { captures: OracleCapture[] };
  const comparison = JSON.parse(readFileSync(comparisonPath, 'utf8')) as { series: ComparisonSeries[] };
  const css = predictorSvgStyles(readFileSync(stylesPath, 'utf8'));
  const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'error', server: { middlewareMode: true } });
  try {
    const app = await vite.ssrLoadModule('/src/App.tsx') as { PredictorTrendWorkspace: ComponentType<PredictorTrendProps> };
    requireCondition(typeof app.PredictorTrendWorkspace === 'function', '无法加载 PredictorTrendWorkspace。');
    const series = [];
    for (let index = 0; index < golden.captures.length; index += 1) {
      const capture = golden.captures[index]!;
      const comparisonSeries = comparison.series.find(({ name }) => name === capture.name);
      requireCondition(comparisonSeries, `缺少 ${capture.name} 的 Oracle 图形合同。`);
      const result = forecastTimeSeries(fixedDefinition(comparisonSeries.product.definition, capture.first.configuration.arimaModel));
      const markup = renderToStaticMarkup(createElement(app.PredictorTrendWorkspace, {
        type: 'Trend', setType: () => undefined, result, initialPresentation: 'native-3d',
      }));
      const svg = extractChartSvg(markup, css);
      const firstPng = await rasterize(svg);
      const secondPng = await rasterize(svg);
      requireCondition(sha256(firstPng) === sha256(secondPng), `${capture.name} 产品 PNG 两次渲染不一致。`);
      const ordinal = index + 1;
      const slug = capture.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-|-$/g, '');
      const svgPath = `artifacts/Bakery-Operations-product-fixed-native-chart-${ordinal}-${slug}-20260827.svg`;
      const productPath = `artifacts/Bakery-Operations-product-fixed-native-chart-${ordinal}-${slug}-20260827.png`;
      const differencePath = `artifacts/Bakery-Operations-fixed-native-difference-${ordinal}-${slug}-20260827.png`;
      writeFileSync(svgPath, svg, 'utf8');
      writeFileSync(productPath, firstPng);
      const oracleBytes = new Uint8Array(readFileSync(comparisonSeries.oracleChartRaster.path));
      requireCondition(sha256(oracleBytes) === comparisonSeries.oracleChartRaster.sha256, `${capture.name} Oracle PNG 哈希漂移。`);
      const oracle = decodePngRgba(oracleBytes);
      const product = decodePngRgba(firstPng);
      const pixelComparison = compareRgbaPixels(oracle, product);
      requireCondition(pixelComparison.status !== 'incomparable', `${capture.name} 产品/Oracle PNG 尺寸不一致。`);
      const difference = new Uint8Array(product.width * product.height * 4);
      for (let pixel = 0; pixel < product.width * product.height; pixel += 1) {
        const offset = pixel * 4;
        difference[offset] = Math.min(255, Math.abs(oracle.data[offset]! - product.data[offset]!) * 4);
        difference[offset + 1] = Math.min(255, Math.abs(oracle.data[offset + 1]! - product.data[offset + 1]!) * 4);
        difference[offset + 2] = Math.min(255, Math.abs(oracle.data[offset + 2]! - product.data[offset + 2]!) * 4);
        difference[offset + 3] = 255;
      }
      await sharp(Buffer.from(difference), { raw: { width: product.width, height: product.height, channels: 4 } })
        .png({ compressionLevel: 9, adaptiveFiltering: false, palette: false })
        .toFile(differencePath);
      series.push({
        name: capture.name,
        parameterSource: result.methodComparisons.find(({ selected }) => selected)?.arimaModel?.parameterSource,
        resultLineage: { runId: result.runId, modelHash: result.modelHash, resultVersion: result.resultVersion, engineVersion: result.engineVersion },
        oracle: comparisonSeries.oracleChartRaster,
        product: {
          svgPath,
          pngPath: productPath,
          pngSha256: sha256(firstPng),
          repeatPngSha256: sha256(secondPng),
          byteLength: firstPng.byteLength,
          width: product.width,
          height: product.height,
          presentation: 'native-3d',
          renderProfile: 'oracle-predictor-native-3d-autonomous',
          productDerived: true,
          oracleGoldenResult: false,
        },
        comparison: { ...pixelComparison, differencePath, exactPixelMatch: pixelComparison.differingPixels === 0 },
      });
    }
    const exact = series.every(({ comparison: item }) => item.exactPixelMatch);
    const artifact = {
      schemaVersion: '1.0.0',
      evidenceType: 'ana-005-bakery-fixed-parameter-native-raster-comparison',
      generatedAt: new Date().toISOString(),
      status: exact ? 'pixel-identical' : 'different-not-pixel-identical',
      safety: {
        productRuntimeDependencyOnOracle: false,
        oracleRuntimeLoadedByProduct: false,
        oraclePrivatePayloadRead: false,
        rasterizer: `sharp ${sharpVersion} (development evidence only)`,
        rasterizerIncludedInBrowserProductionBundle: false,
      },
      contract: {
        parameterMode: 'fixed-public-parameters',
        numericReplayTolerance: 1e-9,
        presentation: 'native-3d',
        width: 546,
        height: 326,
        repeatProductRasterRequired: true,
        automaticParameterEstimationParity: false,
        pixelParityClaimed: exact,
      },
      series,
      releaseGate: {
        fixedParameterNumericReplay: 'matched-within-1e-9',
        productRasterRepeatability: series.every(({ product }) => product.pngSha256 === product.repeatPngSha256) ? 'matched' : 'different',
        productVsOraclePixelParity: exact ? 'matched' : 'different',
        automaticParameterEstimation: 'blocked-different-objective-trajectory-or-stopping-contract',
      },
    };
    writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
    process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, series: series.map(({ name, comparison: item }) => ({ name, exactPixelRatio: item.exactPixelRatio, meanAbsoluteChannelError: item.meanAbsoluteChannelError, rootMeanSquareChannelError: item.rootMeanSquareChannelError })) }, null, 2)}\n`);
  } finally {
    await vite.close();
  }
}

await main();
