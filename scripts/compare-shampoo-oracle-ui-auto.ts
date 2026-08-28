import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { forecastTimeSeries } from '../src/engine/timeSeries';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRange } from '../src/model/rangeData';

const oracleEvidencePath = 'artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json';
const rasterComparisonPath = 'artifacts/ana-005-shampoo-oracle-ui-auto-raster-comparison.json';
const outputPath = 'artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json';

type OracleForecast = { dateLabel: string; lower: number; value: number; upper: number };
type OracleEvidence = {
  capturedAt: string;
  status: string;
  source: { path: string; sha256: string; sheet: string; seriesRange: string; observations: number };
  wizardConfiguration: { horizon: number; confidenceInterval: { lowerPercentile: number; upperPercentile: number } };
  oracleResult: {
    bestMethod: { canonicalMethod: string; rmse: number; parameters: { alpha: number; beta: number } };
    forecasts: OracleForecast[];
  };
  nativeReport: { path: string; sha256: string };
  oracleChartRaster: { path: string; sha256: string };
  repeatVerification: Record<string, unknown>;
};
type RasterComparison = {
  product: { path: string; sha256: string; byteLength: number; width: number; height: number };
  comparison: {
    exactPixelMatch: boolean;
    status: string;
    differentPixelCount: number;
    differentPixelRatio: number;
    meanAbsoluteChannelError: number;
    rootMeanSquaredChannelError: number;
    luminanceCorrelation: number;
    differenceRaster: string;
  };
  interpretation: { numericGeometryAligned: boolean; pixelParityClaimed: boolean; autonomousRuntimeDependencyOnOracle: boolean };
};

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function maximumAbsoluteDifference(left: number[], right: number[]) {
  requireCondition(left.length === right.length, `比较序列长度不一致：${left.length} / ${right.length}`);
  return left.reduce((maximum, value, index) => Math.max(maximum, Math.abs(value - right[index]!)), 0);
}

const oracle = JSON.parse(readFileSync(oracleEvidencePath, 'utf8')) as OracleEvidence;
const rasterComparison = JSON.parse(readFileSync(rasterComparisonPath, 'utf8')) as RasterComparison;
const sourceBytes = new Uint8Array(readFileSync(oracle.source.path));
requireCondition(sha256(sourceBytes) === oracle.source.sha256, 'Shampoo Sales 来源文件哈希与 Oracle UI 证据不一致。');
const workbook = importXlsxForCompatibilityValidation(sourceBytes);
const values = extractNumericRange(workbook.sheetCells, `${oracle.source.sheet}!${oracle.source.seriesRange.replaceAll('$', '')}`);
requireCondition(values?.length === oracle.source.observations, 'Shampoo Sales 可见序列数量与 Oracle UI 证据不一致。');

const confidenceLevel = (oracle.wizardConfiguration.confidenceInterval.upperPercentile
  - oracle.wizardConfiguration.confidenceInterval.lowerPercentile) / 100;
const product = forecastTimeSeries({
  id: 'shampoo-oracle-ui-auto-comparison',
  name: 'Unit Sales',
  values,
  horizon: oracle.wizardConfiguration.horizon,
  method: 'auto',
  confidenceLevel,
  source: {
    workbookId: oracle.source.sha256,
    sheet: oracle.source.sheet,
    range: `${oracle.source.sheet}!${oracle.source.seriesRange}`,
    seriesId: 'C',
  },
});

const oracleForecastValues = oracle.oracleResult.forecasts.map((row) => row.value);
const oracleLowerBounds = oracle.oracleResult.forecasts.map((row) => row.lower);
const oracleUpperBounds = oracle.oracleResult.forecasts.map((row) => row.upper);
const productForecastValues = product.forecasts.map((row) => row.value);
const productLowerBounds = product.forecasts.map((row) => row.lower);
const productUpperBounds = product.forecasts.map((row) => row.upper);
const methodSelectionMatched = product.selectedMethod === 'holt'
  && oracle.oracleResult.bestMethod.canonicalMethod === 'double-exponential-smoothing';
const differences = {
  rmseAbsolute: Math.abs(product.metrics.rmse - oracle.oracleResult.bestMethod.rmse),
  forecastMaximumAbsolute: maximumAbsoluteDifference(productForecastValues, oracleForecastValues),
  lowerMaximumAbsolute: maximumAbsoluteDifference(productLowerBounds, oracleLowerBounds),
  upperMaximumAbsolute: maximumAbsoluteDifference(productUpperBounds, oracleUpperBounds),
};
const exactNumericMatch = Object.values(differences).every((value) => value === 0);
const engineeringToleranceMatch = differences.rmseAbsolute <= 1e-9
  && differences.forecastMaximumAbsolute <= 1e-3
  && differences.lowerMaximumAbsolute <= 1e-3
  && differences.upperMaximumAbsolute <= 1e-3;

const comparison = {
  schemaVersion: '1.0.0',
  evidenceType: 'autonomous-product-vs-oracle-predictor-ui-automatic-comparison',
  generatedAt: new Date().toISOString(),
  oracleEvidence: {
    path: oracleEvidencePath,
    capturedAt: oracle.capturedAt,
    status: oracle.status,
    nativeReport: oracle.nativeReport,
    chartRaster: oracle.oracleChartRaster,
    repeatVerification: oracle.repeatVerification,
  },
  productRun: {
    runId: product.runId,
    modelHash: product.modelHash,
    resultVersion: product.resultVersion,
    engineVersion: product.engineVersion,
    selectedMethod: product.selectedMethod,
    metrics: product.metrics,
    forecasts: product.forecasts,
    productDerived: true,
    oracleGoldenResult: false,
    autonomousRuntimeDependencyOnOracle: false,
  },
  comparison: {
    methodSelectionMatched,
    exactNumericMatch,
    engineeringTolerance: {
      rmse: 1e-9,
      forecast: 1e-3,
      lower: 1e-3,
      upper: 1e-3,
    },
    engineeringToleranceMatch,
    differences,
    status: methodSelectionMatched && exactNumericMatch
      ? 'strictly-matched'
      : methodSelectionMatched && engineeringToleranceMatch
        ? 'matched-within-engineering-tolerance'
        : 'different',
  },
  graphComparison: {
    oracleRasterAvailable: true,
    productRasterAvailable: true,
    rasterComparisonPath,
    productRaster: rasterComparison.product,
    pixelComparisonStatus: rasterComparison.comparison.status,
    exactPixelMatch: rasterComparison.comparison.exactPixelMatch,
    metrics: rasterComparison.comparison,
    numericGeometryAligned: rasterComparison.interpretation.numericGeometryAligned,
    pixelParityClaimed: rasterComparison.interpretation.pixelParityClaimed,
    autonomousRuntimeDependencyOnOracle: rasterComparison.interpretation.autonomousRuntimeDependencyOnOracle,
  },
};

writeFileSync(outputPath, `${JSON.stringify(comparison, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({
  outputPath,
  selectedMethod: product.selectedMethod,
  status: comparison.comparison.status,
  differences,
}, null, 2));
