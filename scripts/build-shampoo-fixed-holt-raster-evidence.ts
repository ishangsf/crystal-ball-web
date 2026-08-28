import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { createServer } from 'vite';
import { parseOpenModelDocument } from '../src/model/openModel';
import { auditPredictorResult } from '../src/report/predictorResultContract';
import type { PredictorResult, TimeSeriesResult } from '../src/engine/timeSeries';
import { compareRgbaPixels, decodePngRgba } from './lib/pngPixelComparison';

type OracleForecast = { value: number; lower: number; upper: number };
type OracleEvidence = {
  capturedAt: string;
  status: string;
  scope: {
    oracleProduct: string;
    sourceWorkbookReadOnly: boolean;
    sourceWorkbookWritten: boolean;
    sourceWorkbookMacrosExecuted: boolean;
    sourceWorkbookExternalLinksUpdated: boolean;
    oraclePrivatePayloadRead: boolean;
    oraclePrivatePayloadInterpreted: boolean;
    autonomousRuntimeDependencyOnOracle: boolean;
  };
  source: { fileName: string; sha256: string; sheet: string; visibleInputRange: string; seriesRange: string; observations: number };
  oracleResult: { bestMethod: { canonicalMethod: string; parameters: { alpha: number; beta: number }; rmse: number }; forecasts: OracleForecast[] };
};
type PredictorTrendProps = { type: 'Trend'; setType: () => void; result: PredictorResult; initialPresentation: 'report-2d' };

const replayPath = 'artifacts/shampoo-sales-oracle-fixed-holt-replay.cbw.json';
const evidencePath = 'artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json';
const oraclePath = 'artifacts/Shampoo-Sales-auto-ui-report-chart-20260826.png';
const stylesPath = 'src/styles.css';
const outputPath = 'artifacts/ana-005-shampoo-fixed-holt-raster-comparison.json';
const productSvgPath = 'artifacts/shampoo-sales-fixed-holt-product-report-2d.svg';
const productRepeatSvgPath = 'artifacts/shampoo-sales-fixed-holt-product-report-2d-repeat.svg';
const productPngPath = 'artifacts/shampoo-sales-fixed-holt-product-report-2d.png';
const productRepeatPngPath = 'artifacts/shampoo-sales-fixed-holt-product-report-2d-repeat.png';
const differencePath = 'artifacts/shampoo-sales-fixed-holt-report-2d-difference.png';
const replaySha256 = '8588B8ACBA3AB4E5DE4CCF596FC3A0A340DB1BB6923D5A6415D9496F92F6E4B9';
const oracleSha256 = '485806AE2DCE331D6A3D2F30E78A8819F6098C78F5D9A8DF572D5AAE81661DDB';
const oracleSourceSha256 = '3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD';
const capturedAt = '2026-08-26T23:54:00+08:00';

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function predictorSvgStyles(css: string): string {
  const selectedRules: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1]?.trim() ?? '';
    if (!/(^|[\s,.])(?:\.result-chart|\.predictor-|\.trend-|\.chart-gridline|\.chart-axis|\.chart-axis-tick|\.axis-title)/.test(selector)) continue;
    selectedRules.push(`${selector}{${match[2] ?? ''}}`);
  }
  requireCondition(selectedRules.length >= 20, '无法从产品样式表提取 Predictor 报告图样式。');
  return selectedRules.join('\n');
}

function extractChartSvg(markup: string, css: string): string {
  const match = /<svg[^>]*aria-label="趋势计算结果"[\s\S]*?<\/svg>/.exec(markup);
  requireCondition(match, '静态渲染未生成 Predictor 报告趋势 SVG。');
  const svg = match[0];
  requireCondition(svg.includes('viewBox="0 0 546 326"') && svg.includes('data-presentation="report-2d"'), '静态渲染未进入 546×326 报告二维图。');
  requireCondition(!/(?:x|y|x1|x2|y1|y2|width|height|cx|cy|r|points|d)="[^"]*(?:NaN|Infinity)[^"]*"/i.test(svg), 'Predictor 报告 SVG 包含非有限几何。');
  requireCondition(!/CB_DATA_|private payload|data-oracle-parity="true"/i.test(svg), 'Predictor 报告 SVG 包含私有载荷或虚假 parity 标记。');
  return svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="546" height="326" ')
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

function validateEvidence(evidence: OracleEvidence): void {
  requireCondition(evidence.capturedAt === capturedAt, 'Shampoo Oracle 证据时间未绑定固定渲染输入。');
  requireCondition(evidence.status === 'oracle-ui-auto-numeric-raster-and-exact-repeat-captured', 'Shampoo Oracle 自动证据未完成。');
  requireCondition(evidence.scope.oracleProduct === 'Oracle Crystal Ball Predictor'
    && evidence.scope.sourceWorkbookReadOnly
    && !evidence.scope.sourceWorkbookWritten
    && !evidence.scope.sourceWorkbookMacrosExecuted
    && !evidence.scope.sourceWorkbookExternalLinksUpdated
    && !evidence.scope.oraclePrivatePayloadRead
    && !evidence.scope.oraclePrivatePayloadInterpreted
    && !evidence.scope.autonomousRuntimeDependencyOnOracle, 'Shampoo Oracle 证据安全门禁不通过。');
  requireCondition(evidence.source.fileName === 'Shampoo Sales.xlsx' && evidence.source.sha256 === oracleSourceSha256 && evidence.source.sheet === 'Model' && evidence.source.visibleInputRange === 'Model!B3:C42' && evidence.source.seriesRange === '$C$4:$C$42' && evidence.source.observations === 39, 'Shampoo Oracle 来源证据不符合绑定合同。');
  requireCondition(evidence.oracleResult.bestMethod.canonicalMethod === 'double-exponential-smoothing' && Object.is(evidence.oracleResult.bestMethod.parameters.alpha, 0.4369104502259221) && Object.is(evidence.oracleResult.bestMethod.parameters.beta, 0.015059409770449159) && Object.is(evidence.oracleResult.bestMethod.rmse, 8738.807257320806) && evidence.oracleResult.forecasts.length === 12, 'Shampoo Oracle 固定 Holt 数值证据不符合绑定合同。');
}

function validateReplay(replayBytes: Uint8Array, evidence: OracleEvidence): TimeSeriesResult {
  requireCondition(sha256(replayBytes) === replaySha256, '固定 Holt 回放 artifact SHA 已漂移。');
  const document = parseOpenModelDocument(new TextDecoder().decode(replayBytes));
  const predictor = document.results.predictor;
  requireCondition(predictor !== undefined && predictor.selectedMethod === 'holt', '固定 Holt 回放缺少 Holt Predictor 结果。');
  const audit = auditPredictorResult(predictor);
  requireCondition(audit.status === 'current' && audit.result !== undefined, `固定 Holt Predictor 审计失败：${audit.diagnostic}`);
  const result = audit.result as TimeSeriesResult;
  requireCondition(result.createdAt === capturedAt && result.definition.method === 'holt' && result.definition.horizon === 12 && result.confidenceLevel === 0.95, '固定 Holt 回放谱系或配置不符合渲染合同。');
  requireCondition(result.definition.holtParameters !== undefined && Object.is(result.definition.holtParameters.alpha, 0.4369104502259221) && Object.is(result.definition.holtParameters.beta, 0.015059409770449159) && result.holtModel?.parameterSource === 'fixed', '固定 Holt 回放未保留 fixed 参数诊断。');
  requireCondition(result.source.sheet === 'Model' && result.source.range === 'Model!C4:C42' && (result.source as typeof result.source & { periodLabelRange?: string }).periodLabelRange === 'Model!B4:B42' && result.source.periodLabels?.length === 39, '固定 Holt 回放缺少 Model B/C 期间谱系。');
  requireCondition(Object.is(result.metrics.rmse, evidence.oracleResult.bestMethod.rmse) && result.forecasts.length === evidence.oracleResult.forecasts.length, '固定 Holt 回放 RMSE 或预测期数与 Oracle 证据不一致。');
  for (const [index, actual] of result.forecasts.entries()) {
    const expected = evidence.oracleResult.forecasts[index]!;
    requireCondition(Object.is(actual.value, expected.value) && Object.is(actual.lower, expected.lower) && Object.is(actual.upper, expected.upper), `固定 Holt 第 ${index + 1} 期数值与 Oracle 证据不逐位一致。`);
  }
  const cells = document.workbook.sheetCells.Model ?? {};
  const labels = result.source.periodLabels ?? [];
  requireCondition(labels.every((label, index) => label === String(cells[`B${index + 4}`]?.value)), '固定 Holt 回放期间标签未与工作表 Model!B4:B42 同源。');
  requireCondition(result.definition.values.every((value, index) => Object.is(value, cells[`C${index + 4}`]?.value)), '固定 Holt 回放历史数值未与工作表 Model!C4:C42 同源。');
  return result;
}

async function main(): Promise<void> {
  const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as OracleEvidence;
  validateEvidence(evidence);
  const replayBytes = new Uint8Array(readFileSync(replayPath));
  const result = validateReplay(replayBytes, evidence);
  const oracleBytes = new Uint8Array(readFileSync(oraclePath));
  requireCondition(sha256(oracleBytes) === oracleSha256, 'Shampoo Oracle 546×326 PNG SHA 已漂移。');
  const oracle = decodePngRgba(oracleBytes);
  requireCondition(oracle.width === 546 && oracle.height === 326, `Oracle PNG 尺寸无效：${oracle.width}×${oracle.height}。`);
  const css = predictorSvgStyles(readFileSync(stylesPath, 'utf8'));
  const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'error', server: { middlewareMode: true } });
  try {
    const app = await vite.ssrLoadModule('/src/App.tsx') as { PredictorTrendWorkspace: ComponentType<PredictorTrendProps> };
    requireCondition(typeof app.PredictorTrendWorkspace === 'function', '无法加载 PredictorTrendWorkspace。');
    const markup = renderToStaticMarkup(createElement(app.PredictorTrendWorkspace, { type: 'Trend', setType: () => undefined, result, initialPresentation: 'report-2d' }));
    const svg = extractChartSvg(markup, css);
    const repeatSvg = extractChartSvg(renderToStaticMarkup(createElement(app.PredictorTrendWorkspace, { type: 'Trend', setType: () => undefined, result, initialPresentation: 'report-2d' })), css);
    requireCondition(svg === repeatSvg, 'Predictor 报告 SVG 两次 SSR 不一致。');
    const productPng = await rasterize(svg);
    const repeatPng = await rasterize(repeatSvg);
    requireCondition(sha256(productPng) === sha256(repeatPng), 'Predictor 报告 PNG 两次渲染不一致。');
    const product = decodePngRgba(productPng);
    const pixelComparison = compareRgbaPixels(oracle, product);
    requireCondition(pixelComparison.status !== 'incomparable', '产品与 Oracle PNG 尺寸不一致。');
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
    writeFileSync(productSvgPath, svg, 'utf8');
    writeFileSync(productRepeatSvgPath, repeatSvg, 'utf8');
    writeFileSync(productPngPath, productPng);
    writeFileSync(productRepeatPngPath, repeatPng);
    const artifact = {
      schemaVersion: '1.0.0',
      evidenceType: 'ana-005-shampoo-fixed-holt-report-2d-raster-comparison',
      generatedAt: capturedAt,
      status: pixelComparison.differingPixels === 0 ? 'pixel-identical' : 'different-not-pixel-identical',
      source: {
        replayArtifact: replayPath,
        replayArtifactSha256: sha256(replayBytes),
        oracleEvidence: evidencePath,
        oracleEvidenceSourceSha256: evidence.source.sha256,
        oracleRaster: oraclePath,
        oracleRasterSha256: sha256(oracleBytes),
      },
      safety: {
        productRuntimeDependencyOnOracle: false,
        oracleRuntimeLoadedByProduct: false,
        oraclePrivatePayloadRead: false,
        rasterizer: 'sharp 0.35.3 (development evidence only)',
        rasterizerIncludedInBrowserProductionBundle: false,
      },
      contract: {
        parameterMode: 'fixed-public-parameters',
        selectedMethod: 'holt',
        presentation: 'report-2d',
        width: 546,
        height: 326,
        repeatSsrRequired: true,
        repeatRasterRequired: true,
        automaticParameterEstimationParity: false,
        rasterPixelParityClaimed: pixelComparison.differingPixels === 0,
      },
      lineage: {
        runId: result.runId,
        modelHash: result.modelHash,
        resultVersion: result.resultVersion,
        engineVersion: result.engineVersion,
        sourceWorkbookId: result.source.workbookId,
        sourceSheet: result.source.sheet,
        sourceRange: result.source.range,
        periodLabelRange: (result.source as typeof result.source & { periodLabelRange?: string }).periodLabelRange,
      },
      oracle: { path: oraclePath, sha256: sha256(oracleBytes), width: oracle.width, height: oracle.height, productDerived: false, oracleRasterGold: true },
      product: {
        svgPath: productSvgPath,
        repeatSvgPath: productRepeatSvgPath,
        pngPath: productPngPath,
        repeatPngPath: productRepeatPngPath,
        svgSha256: sha256(new TextEncoder().encode(svg)),
        repeatSvgSha256: sha256(new TextEncoder().encode(repeatSvg)),
        pngSha256: sha256(productPng),
        repeatPngSha256: sha256(repeatPng),
        byteLength: productPng.byteLength,
        width: product.width,
        height: product.height,
        presentation: 'report-2d',
        renderProfile: 'oracle-predictor-report-autonomous',
        productDerived: true,
        oracleGoldenResult: false,
      },
      comparison: { ...pixelComparison, differencePath, exactPixelMatch: pixelComparison.differingPixels === 0 },
      releaseGate: {
        fixedPublicParameterNumericReplay: 'matched-bitwise',
        productSsrRepeatability: svg === repeatSvg ? 'matched' : 'different',
        productRasterRepeatability: sha256(productPng) === sha256(repeatPng) ? 'matched' : 'different',
        productVsOraclePixelParity: pixelComparison.differingPixels === 0 ? 'matched' : 'different',
        automaticOptimizerParity: 'blocked-fixed-parameters-are-not-auto-selection',
      },
    };
    writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
    process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, runId: result.runId, modelHash: result.modelHash, productPngSha256: artifact.product.pngSha256, repeatPngSha256: artifact.product.repeatPngSha256, exactPixelRatio: pixelComparison.exactPixelRatio, differingPixels: pixelComparison.differingPixels, maximumChannelError: pixelComparison.maximumChannelError }, null, 2)}\n`);
  } finally {
    await vite.close();
  }
}

await main();
