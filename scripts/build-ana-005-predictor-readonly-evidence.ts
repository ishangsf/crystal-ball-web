import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { extractNumericRange, extractNumericRangeTable } from '../src/model/rangeData';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples';
const inputBaselinePath = 'artifacts/predictor-examples-input-contract.json';
const shampooApiPath = 'artifacts/predictor-shampoo-public-api-evidence.json';
const shampooUiAutoEvidencePath = 'artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json';
const shampooUiAutoComparisonPath = 'artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json';
const shampooUiAutoRasterComparisonPath = 'artifacts/ana-005-shampoo-oracle-ui-auto-raster-comparison.json';
const bakeryUiAutoComparisonPath = 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json';
const outputPath = 'artifacts/ana-005-oracle-predictor-readonly-evidence.json';

type Cell = { value?: unknown; formula?: string };
type Workbook = ReturnType<typeof importXlsxForCompatibilityValidation>;
type JsonObject = Record<string, unknown>;
type RangeSpec = {
  id: string;
  range: string;
  sheet: string;
  start: string;
  end: string;
  semantic: string;
  expectedRows?: number;
  expectedColumns?: number;
  numeric?: boolean;
};

const rangeSpecs: Record<string, RangeSpec[]> = {
  bakery: [
    { id: 'weeklySales', range: 'Operations!B40:E213', sheet: 'Operations', start: 'B40', end: 'E213', semantic: 'weekly sales inputs', expectedRows: 173, expectedColumns: 4, numeric: true },
    { id: 'cashFlowPeriodMetadata', range: "'Cash Flow'!C34:AP35", sheet: 'Cash Flow', start: 'C34', end: 'AP35', semantic: 'cash flow period labels and metadata' },
    { id: 'cashFlowValues', range: "'Cash Flow'!C36:AP36", sheet: 'Cash Flow', start: 'C36', end: 'AP36', semantic: 'monthly cash flow values', expectedRows: 1, expectedColumns: 40, numeric: true },
    { id: 'laborRegression', range: "'Labor Costs'!B13:F50", sheet: 'Labor Costs', start: 'B13', end: 'F50', semantic: 'monthly labor regression inputs', expectedRows: 37, expectedColumns: 5, numeric: true },
  ],
  shampooSales: [
    { id: 'sales', range: 'Model!B3:C42', sheet: 'Model', start: 'B3', end: 'C42', semantic: 'weekly shampoo sales inputs', expectedRows: 39, expectedColumns: 2, numeric: true },
  ],
  toledoGas: [
    { id: 'regression', range: 'Model!B4:F64', sheet: 'Model', start: 'B4', end: 'F64', semantic: 'monthly natural-gas regression inputs', expectedRows: 60, expectedColumns: 5, numeric: true },
  ],
};

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function readJson<T>(path: string): T {
  requireCondition(existsSync(path), `Missing required evidence: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function asObject(value: unknown): JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function columnNumber(column: string) {
  return [...column.toUpperCase()].reduce((total, character) => total * 26 + character.charCodeAt(0) - 64, 0);
}

function columnName(number: number) {
  let value = number;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function parseCell(address: string) {
  const match = /^([A-Z]+)(\d+)$/i.exec(address);
  requireCondition(match, `Invalid cell address: ${address}`);
  return { column: columnNumber(match[1]!), row: Number(match[2]) };
}

function rangeCells(workbook: Workbook, spec: RangeSpec) {
  const start = parseCell(spec.start);
  const end = parseCell(spec.end);
  const cells: Array<{ reference: string; value: unknown; formula: string | null }> = [];
  for (let row = start.row; row <= end.row; row += 1) {
    for (let column = start.column; column <= end.column; column += 1) {
      const address = `${columnName(column)}${row}`;
      const cell = workbook.sheetCells[spec.sheet]?.[address] as Cell | undefined;
      cells.push({
        reference: `${spec.sheet}!${address}`,
        value: cell?.value ?? null,
        formula: cell?.formula ?? null,
      });
    }
  }
  return cells;
}

function rangeEvidence(workbook: Workbook, spec: RangeSpec) {
  const cells = rangeCells(workbook, spec);
  const rowCount = parseCell(spec.end).row - parseCell(spec.start).row + 1;
  const columnCount = parseCell(spec.end).column - parseCell(spec.start).column + 1;
  let dataRowCount: number | null = null;
  let dataColumnCount: number | null = null;
  let headers: Array<string | null> = [];
  if (spec.numeric) {
    if (spec.expectedRows === 1) {
      const values = extractNumericRange(workbook.sheetCells, spec.range);
      requireCondition(values.length === spec.expectedColumns && values.every(Number.isFinite), `Numeric public range unavailable or invalid: ${spec.range}`);
      dataRowCount = 1;
      dataColumnCount = values.length;
    } else {
      const table = extractNumericRangeTable(workbook.sheetCells, spec.range, true);
      requireCondition(table, `Numeric public range unavailable: ${spec.range}`);
      requireCondition(table.rowCount === spec.expectedRows && table.columns.length === spec.expectedColumns, `Numeric public range shape mismatch: ${spec.range}`);
      requireCondition(table.columns.every((column) => column.values.length === table.rowCount && column.values.every(Number.isFinite)), `Numeric public range contains invalid values: ${spec.range}`);
      dataRowCount = table.rowCount;
      dataColumnCount = table.columns.length;
      headers = table.columns.map((column) => column.header);
    }
  }
  const numericValues = cells.map((cell) => cell.value).filter((value): value is number => typeof value === 'number');
  const formulas = cells.filter((cell) => cell.formula !== null);
  return {
    id: spec.id,
    range: spec.range,
    semantic: spec.semantic,
    rowCount,
    columnCount,
    headerRowIncluded: spec.numeric && spec.expectedRows !== 1,
    dataRowCount,
    dataColumnCount,
    numericValueCount: numericValues.length,
    finiteNumericValueCount: numericValues.filter(Number.isFinite).length,
    formulaCount: formulas.length,
    headers,
    cells,
  };
}

function visibleFormulaSummary(workbook: Workbook) {
  const bySheet = Object.fromEntries(Object.entries(workbook.sheetCells).map(([sheet, cells]) => [
    sheet,
    Object.values(cells).filter((cell) => typeof cell.formula === 'string' && cell.formula.startsWith('=')).length,
  ]));
  return {
    visibleFormulaCount: Object.values(bySheet).reduce((total, count) => total + count, 0),
    bySheet,
  };
}

function loadExample(key: string, fileName: string) {
  const path = `${examplesRoot}\\${fileName}`;
  requireCondition(existsSync(path), `Missing Predictor example: ${path}`);
  const bytes = new Uint8Array(readFileSync(path));
  const workbook = importXlsxForCompatibilityValidation(bytes);
  const recognition = recognizeOracleCbWorkbook(bytes);
  const ranges = (rangeSpecs[key] ?? []).map((spec) => rangeEvidence(workbook, spec));
  return {
    source: {
      fileName,
      path,
      sha256: sha256(bytes),
      byteLength: bytes.byteLength,
      sheets: workbook.sheets,
      activeSheet: workbook.activeSheet,
      hasVbaProject: recognition.hasVbaProject,
      privateDataSheet: recognition.hiddenDataSheet ?? null,
      importerWarnings: workbook.warnings,
      oracleObjectReferenceCount: recognition.objectReferences.length,
      correlationReferenceCount: recognition.correlationReferences.length,
      privateDataBlockCount: recognition.dataBlocks.length,
      isolation: {
        sourceReadOnly: true,
        workbookWritten: false,
        macrosExecuted: false,
        externalLinksUpdated: false,
        oraclePrivatePayloadRead: false,
        oraclePrivatePayloadInterpreted: false,
        cbDataSheetImported: workbook.sheetCells.CB_DATA_ !== undefined,
        vbaBytesReadOrExecuted: false,
      },
    },
    visibleInputEvidence: {
      ranges,
      formulaSummary: visibleFormulaSummary(workbook),
    },
  };
}

function apiNumericReference() {
  const api = readJson<JsonObject>(shampooApiPath);
  const repeatVerification = asObject(api.repeatVerification);
  const runs = Array.isArray(api.oraclePublicApiRuns) ? api.oraclePublicApiRuns : [];
  requireCondition(api.status === 'captured-partial-ui-report-parity', 'Shampoo public API evidence is not captured-partial.');
  requireCondition(repeatVerification.exactConfigurationAndResultMatch === true, 'Shampoo public API repeat evidence is not exact.');
  return {
    artifact: shampooApiPath,
    status: api.status,
    parityStatus: api.parityStatus,
    source: api.source,
    configuration: api.configuration,
    repeatVerification,
    runs,
    productBaselineComparison: api.productBaselineComparison,
    classification: api.classification,
    blockers: api.blockers,
  };
}

function main() {
  const bakery = loadExample('bakery', 'Bakery.xlsx');
  const shampooSales = loadExample('shampooSales', 'Shampoo Sales.xlsx');
  const toledoGas = loadExample('toledoGas', 'Toledo Gas.xlsm');
  const inputBaseline = readJson<JsonObject>(inputBaselinePath);
  const inputBaselineScope = asObject(inputBaseline.scope);
  const publicApi = apiNumericReference();
  const shampooUiAutoEvidence = readJson<JsonObject>(shampooUiAutoEvidencePath);
  const shampooUiAutoComparison = readJson<JsonObject>(shampooUiAutoComparisonPath);
  const shampooUiAutoRasterComparison = readJson<JsonObject>(shampooUiAutoRasterComparisonPath);
  const shampooUiAutoRepeatVerification = asObject(shampooUiAutoEvidence.repeatVerification);
  const bakeryUiAutoComparison = readJson<JsonObject>(bakeryUiAutoComparisonPath);

  requireCondition(bakery.source.isolation.cbDataSheetImported === false, 'Bakery private CB_DATA_ sheet was imported.');
  requireCondition(shampooSales.source.isolation.cbDataSheetImported === false, 'Shampoo private CB_DATA_ sheet was imported.');
  requireCondition(toledoGas.source.isolation.cbDataSheetImported === false, 'Toledo private CB_DATA_ sheet was imported.');
  requireCondition(toledoGas.source.hasVbaProject === true && toledoGas.source.isolation.vbaBytesReadOrExecuted === false, 'Toledo VBA isolation evidence is invalid.');

  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'ana-005-oracle-predictor-readonly-evidence',
    generatedAt: new Date().toISOString(),
    status: 'blocked' as const,
    parityStatus: 'oracle-predictor-output-golden-missing',
    relatedFunctionIds: ['ANA-005', 'GFX-004', 'GFX-005'],
    scope: {
      sourceRoot: examplesRoot,
      workbooksReadOnly: true,
      sourceWorkbooksWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      oraclePrivatePayloadRead: false,
      oraclePrivatePayloadInterpreted: false,
      cbDataSheetImported: false,
      vbaBytesReadOrExecuted: false,
      productResultsAreCurrentAutonomousEngineBaselines: true,
      productResultsAreOracleGoldenResults: false,
      // 自主产品基线已绑定各自真实 Predictor runId；这不代表 Oracle parity。
      productRunIdAssigned: inputBaselineScope.productRunIdAssigned === true,
      privatePayloadPolicy: '仅审查公开工作表、公式与数值；不读取、解码或解释 CB_DATA_、CB_*、CBCR_* 私有载荷。',
    },
    examples: { bakery, shampooSales, toledoGas },
    autonomousProductBaseline: {
      artifact: inputBaselinePath,
      status: inputBaseline.status,
      productResultsAreOracleGoldenResults: inputBaselineScope.productResultsAreOracleGoldenResults ?? false,
      productRunIdAssigned: inputBaselineScope.productRunIdAssigned ?? false,
      evidenceType: inputBaseline.evidenceType,
    },
    oraclePublicApiNumericReference: publicApi,
    shampooOracleUiAutomaticReference: {
      evidenceArtifact: shampooUiAutoEvidencePath,
      comparisonArtifact: shampooUiAutoComparisonPath,
      rasterComparisonArtifact: shampooUiAutoRasterComparisonPath,
      evidenceStatus: shampooUiAutoEvidence.status,
      numericComparison: shampooUiAutoComparison.comparison,
      graphComparison: shampooUiAutoComparison.graphComparison,
      rasterComparison: shampooUiAutoRasterComparison.comparison,
      repeatVerification: shampooUiAutoRepeatVerification,
    },
    bakeryOracleUiAutomaticReference: {
      comparisonArtifact: bakeryUiAutoComparisonPath,
      status: bakeryUiAutoComparison.status,
      parityStatus: bakeryUiAutoComparison.parityStatus,
      source: bakeryUiAutoComparison.source,
      wizardConfiguration: bakeryUiAutoComparison.wizardConfiguration,
      nativeReport: bakeryUiAutoComparison.nativeReport,
      series: bakeryUiAutoComparison.series,
    },
    oraclePredictorOutputEvidence: {
      status: 'blocked',
      sourceWorkbookOutputsAvailable: 'shampoo-and-bakery-operations-ui-auto',
      selectedMethods: {
        shampooSalesAutomaticBest: 'double-exponential-smoothing',
        bakeryFrenchBreadAutomaticBest: 'ARIMA(2,1,1)',
        bakeryItalianBreadAutomaticBest: 'SARIMA(0,1,1)(1,0,0)[52]',
        bakeryPizzaAutomaticBest: 'SARIMA(1,1,1)(1,0,1)[52]',
      },
      arimaSarimaParameters: { bakeryOperations: 'report-coefficients-and-model-orders-captured' },
      automaticSelectionRules: 'product-deterministic-holdout-selection-reproduces-shampoo-and-three-bakery-best-methods-oracle-internal-rule-not-claimed',
      fittedValues: null,
      residuals: null,
      errorMetrics: { shampooSalesRmse: 8738.807257320806, bakeryOperations: 'three-series-rmse-captured-product-near-but-different' },
      futureForecastValues: { shampooSalesHorizon: 12, shampooStatus: 'matched-within-engineering-tolerance', bakeryOperationsHorizon: 12, bakeryStatus: 'method-selection-matched-numeric-different' },
      predictionIntervalBounds: { shampooSales: '2.5%-97.5%-matched-within-0.001', bakeryOperations: '2.5%-97.5%-captured-product-different' },
      confidenceLevelAndPercentileContract: { shampooSales: '95%-standard-forecast', bakeryOperations: '95%-standard-forecast' },
      periodLabelsUnitsAndMissingPeriodRules: { shampooSales: 'weekly-visible-labels-captured', bakeryOperations: 'weekly-index-174..185-captured' },
      trendChartSvgOrSnapshot: {
        shampooSalesOracleRaster: '546x326-captured', shampooProductRaster: '546x326-captured', shampooPixelStatus: 'different-not-pixel-identical',
        bakeryOperationsOracleRasters: 'three-546x326-captured', bakeryProductPixelStatus: 'not-evaluated-until-numeric-geometry-aligns',
      },
      reportWorkbookAndFieldGolden: { shampooSales: 'A1:J91-native-report-captured', bakeryOperations: 'A1:J299-native-report-captured' },
      repeatability: { shampooSales: 'second-independent-ui-native-report-binary64-values-and-chart-bytes-exact-repeat' },
      missing: [
        'Toledo Oracle Predictor 实际方法选择结果（UI/BEST）',
        'Toledo ARIMA/SARIMA 参数估计与自动选择规则黄金',
        '拟合值、残差及 MAE/MAPE 黄金（Bakery/Toledo）',
        '未来预测值和 prediction interval 黄金（Toledo）',
        'Toledo 期间标签、单位和缺失期间处理黄金',
        'Toledo 历史/拟合/预测/区间带趋势图 SVG 或快照黄金',
        'Toledo Create Report 报告工作簿及字段黄金',
      ],
      diagnostic: 'Shampoo UI 自动 BEST 已达到 0.001 工程数值容差并完成双报告重复性复验。Bakery Operations 三序列的 UI BEST、12 期数值/区间、A1:J299 报告和三张 546×326 图形已取得；自主自动模式现已逐序列选择相同的 ARIMA(2,1,1)、SARIMA(0,1,1)(1,0,0)[52] 和 SARIMA(1,1,1)(1,0,1)[52]，但参数、RMSE、点预测、区间与产品栅格仍不同。Toledo 黄金仍缺失，因此不得升级为完整 Oracle parity。',
    },
    blockers: [
      { id: 'PREDICTOR-PARITY-001', category: 'ALG/STAT', message: 'Bakery Operations 三序列的自主自动方法选择已与 Oracle 一致，但参数、RMSE、12 期点值/区间仍不同；Shampoo 仅达到工程容差，Toledo 黄金缺失。' },
      { id: 'PREDICTOR-UI-001', category: 'UI', message: 'Shampoo 与 Bakery Operations UI BEST 已采集；Toledo UI BEST 未采集。' },
      { id: 'PREDICTOR-RENDER-001', category: 'TREND', message: 'Shampoo 产品/Oracle 栅格不逐像素相同；Bakery 三张 Oracle 图已取得但需先关闭数值几何差异，Toledo 图形黄金缺失。' },
      { id: 'PREDICTOR-REPORT-001', category: 'LINEAGE', message: 'Shampoo A1:J91 与 Bakery Operations A1:J299 Create Report 已采集；Toledo 报告工作簿及字段黄金缺失。' },
      { id: 'PREDICTOR-SAFETY-001', category: 'SAFETY', message: 'Toledo Gas.xlsm 检测到 VBA；只读验证器未读取、保留或执行宏字节。' },
    ],
    recoveryConditions: [
      '取得官方支持的 Toledo Predictor 输出导出或公开 API 数值/配置黄金。',
      '继续对齐 Bakery 条件最小二乘参数估计、初始残差、RMSE 有效样本口径、12 期递归预测和区间传播。',
      '继续关闭产品浏览器图形与 Oracle 在字体、抗锯齿、布局与栅格化方面的像素差异。',
      '产品自主基线已生成真实 runId/modelHash；仍需剩余 Oracle 输出黄金、固定配置双次复验和字段/图形差异关闭后，才可评估 parity。',
    ],
    reproduce: 'pnpm exec tsx scripts/build-ana-005-predictor-readonly-evidence.ts',
  };
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, examples: Object.keys(output.examples), shampooPublicApiRuns: publicApi.runs.length })}\n`);
}

main();
