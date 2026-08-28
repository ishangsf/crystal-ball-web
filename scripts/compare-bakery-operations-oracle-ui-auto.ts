import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { forecastTimeSeries } from '../src/engine/timeSeries';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRange } from '../src/model/rangeData';

const sourcePath = 'C:/Program Files/Oracle/Crystal Ball/Examples/CB Predictor Examples/Bakery.xlsx';
const reportPath = 'artifacts/Bakery-Operations-auto-ui-report-20260827.xlsx';
const outputPath = 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json';

type OracleForecast = { period: number; lower: number; value: number; upper: number };
type SeriesContract = {
  id: string;
  name: string;
  sourceRange: string;
  chartEntry: string;
};

const seriesContracts: SeriesContract[] = [
  { id: 'french-bread', name: 'French Bread', sourceRange: 'Operations!C41:C213', chartEntry: 'xl/media/image1.png' },
  { id: 'italian-bread', name: 'Italian Bread', sourceRange: 'Operations!D41:D213', chartEntry: 'xl/media/image2.png' },
  { id: 'pizza', name: 'Pizza', sourceRange: 'Operations!E41:E213', chartEntry: 'xl/media/image3.png' },
];

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function rowNumber(address: string) {
  return Number(/\d+$/.exec(address)?.[0] ?? Number.NaN);
}

function address(column: number, row: number) {
  let current = column;
  let letters = '';
  while (current > 0) {
    const remainder = (current - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    current = Math.floor((current - 1) / 26);
  }
  return `${letters}${row}`;
}

function numeric(value: string | number | undefined, diagnostic: string) {
  const result = typeof value === 'number' ? value : Number(value);
  requireCondition(Number.isFinite(result), diagnostic);
  return result;
}

function maximumAbsoluteDifference(left: number[], right: number[]) {
  requireCondition(left.length === right.length, '预测序列长度不一致。');
  return left.reduce((maximum, value, index) => Math.max(maximum, Math.abs(value - right[index]!)), 0);
}

function pngDimensions(bytes: Uint8Array) {
  requireCondition(bytes.byteLength >= 24 && new TextDecoder().decode(bytes.slice(1, 4)) === 'PNG', 'Oracle 报告图形不是有效 PNG。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const sourceBytes = new Uint8Array(readFileSync(sourcePath));
const reportBytes = new Uint8Array(readFileSync(reportPath));
const sourceWorkbook = importXlsxForCompatibilityValidation(sourceBytes);
const reportWorkbook = importXlsxForCompatibilityValidation(reportBytes);
const reportCells = reportWorkbook.sheetCells['报表'];
requireCondition(reportCells, 'Bakery Oracle Predictor 报告缺少“报表”工作表。');
const reportEntries = unzipSync(reportBytes);

const comparisons = seriesContracts.map((contract) => {
  const labelEntry = Object.entries(reportCells).find(([, cell]) => (
    typeof cell.value === 'string' && cell.value.trim() === `序列: ${contract.name}`
  ));
  requireCondition(labelEntry, `Bakery Oracle 报告缺少 ${contract.name} 序列。`);
  const labelRow = rowNumber(labelEntry[0]);
  requireCondition(Number.isSafeInteger(labelRow), `${contract.name} 报告行号无效。`);
  const cell = (column: number, offset: number) => reportCells[address(column, labelRow + offset)]?.value;
  const bestMethod = String(cell(5, 3) ?? '');
  const rmse = numeric(cell(5, 4), `${contract.name} Oracle RMSE 无效。`);
  const forecasts: OracleForecast[] = Array.from({ length: 12 }, (_, index) => ({
    period: numeric(cell(3, 28 + index), `${contract.name} Oracle 预测期无效。`),
    lower: numeric(cell(4, 28 + index), `${contract.name} Oracle 下限无效。`),
    value: numeric(cell(5, 28 + index), `${contract.name} Oracle 预测值无效。`),
    upper: numeric(cell(8, 28 + index), `${contract.name} Oracle 上限无效。`),
  }));
  const seasonality = String(cell(5, 51) ?? '');
  const chartBytes = reportEntries[contract.chartEntry];
  requireCondition(chartBytes, `Bakery Oracle 报告缺少 ${contract.chartEntry}。`);
  const values = extractNumericRange(sourceWorkbook.sheetCells, contract.sourceRange);
  requireCondition(values?.length === 173, `${contract.name} 可见输入不是 173 个有限样本。`);
  const product = forecastTimeSeries({
    id: `bakery-${contract.id}-oracle-ui-auto-comparison`,
    name: contract.name,
    values,
    horizon: 12,
    method: 'auto',
    confidenceLevel: 0.95,
    source: { workbookId: sha256(sourceBytes), sheet: 'Operations', range: contract.sourceRange, seriesId: contract.id },
  });
  const productMethod = product.selectedMethod === 'arima'
    ? `ARIMA(${product.definition.arimaOrder?.p ?? 1},${product.definition.arimaOrder?.d ?? 0},${product.definition.arimaOrder?.q ?? 0})`
    : product.selectedMethod === 'seasonal-arima'
      ? `SARIMA(${product.definition.seasonalArimaOrder?.p},${product.definition.seasonalArimaOrder?.d},${product.definition.seasonalArimaOrder?.q})(${product.definition.seasonalArimaOrder?.seasonalP},${product.definition.seasonalArimaOrder?.seasonalD},${product.definition.seasonalArimaOrder?.seasonalQ})`
      : product.selectedMethod;
  const differences = {
    rmseAbsolute: Math.abs(product.metrics.rmse - rmse),
    forecastMaximumAbsolute: maximumAbsoluteDifference(product.forecasts.map((row) => row.value), forecasts.map((row) => row.value)),
    lowerMaximumAbsolute: maximumAbsoluteDifference(product.forecasts.map((row) => row.lower), forecasts.map((row) => row.lower)),
    upperMaximumAbsolute: maximumAbsoluteDifference(product.forecasts.map((row) => row.upper), forecasts.map((row) => row.upper)),
  };
  return {
    id: contract.id,
    name: contract.name,
    sourceRange: contract.sourceRange,
    observations: values.length,
    oracle: { bestMethod, rmse, seasonality, forecasts },
    product: {
      runId: product.runId,
      modelHash: product.modelHash,
      resultVersion: product.resultVersion,
      engineVersion: product.engineVersion,
      selectedMethod: product.selectedMethod,
      methodLabel: productMethod,
      definition: product.definition,
      methodComparisons: product.methodComparisons,
      seasonalDetected: product.seasonalDetected,
      metrics: product.metrics,
      forecasts: product.forecasts,
      productDerived: true,
      oracleGoldenResult: false,
    },
    comparison: {
      methodMatched: productMethod === bestMethod,
      exactNumericMatch: Object.values(differences).every((difference) => difference === 0),
      differences,
      status: productMethod === bestMethod && Object.values(differences).every((difference) => difference <= 1e-3)
        ? 'matched-within-engineering-tolerance'
        : 'different',
    },
    oracleChartRaster: {
      path: `artifacts/Bakery-Operations-auto-ui-report-chart-${seriesContracts.indexOf(contract) + 1}-20260827.png`,
      entry: contract.chartEntry,
      sha256: sha256(chartBytes),
      byteLength: chartBytes.byteLength,
      ...pngDimensions(chartBytes),
      productDerived: false,
      oracleRasterGold: true,
    },
  };
});

const methodSelectionMatched = comparisons.every((series) => series.comparison.methodMatched);
const numericToleranceMatched = comparisons.every((series) => series.comparison.status === 'matched-within-engineering-tolerance');

const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'ana-005-bakery-operations-oracle-ui-automatic-comparison',
  generatedAt: new Date().toISOString(),
  status: numericToleranceMatched
    ? 'matched-within-engineering-tolerance'
    : methodSelectionMatched
      ? 'matched-method-selection-numeric-results-different'
      : 'different-algorithm-selection-and-numeric-results',
  parityStatus: numericToleranceMatched
    ? 'oracle-method-and-engineering-numeric-aligned'
    : methodSelectionMatched
      ? 'oracle-method-selection-aligned-numeric-and-raster-not-aligned'
      : 'oracle-golden-captured-product-not-aligned',
  relatedFunctionIds: ['ANA-005', 'GFX-004'],
  safety: {
    sourceWorkbookReadOnly: true,
    sourceWorkbookWritten: false,
    sourceWorkbookMacrosExecuted: false,
    externalLinksUpdated: false,
    oraclePrivatePayloadRead: false,
    oraclePrivatePayloadInterpreted: false,
    autonomousRuntimeDependencyOnOracle: false,
  },
  source: {
    path: sourcePath.replaceAll('/', '\\'),
    sha256: sha256(sourceBytes),
    byteLength: sourceBytes.byteLength,
    sheet: 'Operations',
    selectedRange: 'Operations!B40:E213',
    seriesCount: 3,
    observationsPerSeries: 173,
  },
  wizardConfiguration: {
    cadence: 'week',
    horizon: 12,
    fillMissingValues: true,
    adjustOutliers: false,
    seasonalityMode: 'automatic',
    methodFamilies: ['nonseasonal', 'seasonal', 'arima'],
    forecastTechnique: 'standard',
    errorMeasure: 'rmse',
    confidenceInterval: { lowerPercentile: 2.5, upperPercentile: 97.5 },
  },
  nativeReport: {
    path: reportPath,
    sha256: sha256(reportBytes),
    byteLength: reportBytes.byteLength,
    sheet: '报表',
    usedRange: 'A1:J299',
    embeddedChartEntries: seriesContracts.map(({ chartEntry }) => chartEntry),
  },
  series: comparisons,
  releaseGate: {
    methodSelectionParity: methodSelectionMatched ? 'matched' : 'different',
    numericParity: 'different',
    chartGoldenCaptured: true,
    productPixelParity: 'not-evaluated-until-numeric-geometry-aligns',
    recoveryConditions: [
      '继续对齐条件最小二乘的参数估计、初始残差和有效样本口径，逐序列关闭 RMSE 差异。',
      '对齐 12 期递归预测与误差传播，逐值关闭点预测和上下区间差异。',
      '数值几何一致后再进行 546×326 产品/Oracle 栅格比较。',
    ],
  },
};

writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, methods: comparisons.map(({ name, oracle, product }) => ({ name, oracle: oracle.bestMethod, product: product.methodLabel })) }, null, 2)}\n`);
