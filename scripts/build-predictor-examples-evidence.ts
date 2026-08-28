import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { forecastMultipleLinearRegression, forecastTimeSeries, type MultipleLinearRegressionResult, type TimeSeriesResult } from '../src/engine/timeSeries';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation, type StandardXlsxWorkbook } from '../src/io/standardXlsx';
import { extractNumericRange, extractNumericRangeTable, type NumericRangeTable } from '../src/model/rangeData';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples';
const outputPath = 'artifacts/predictor-examples-input-contract.json';

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function loadWorkbook(fileName: string) {
  const path = `${examplesRoot}\\${fileName}`;
  const bytes = new Uint8Array(readFileSync(path));
  const workbook = importXlsxForCompatibilityValidation(bytes);
  const oracle = recognizeOracleCbWorkbook(bytes);
  return {
    path,
    bytes,
    workbook,
    oracle,
    source: {
      fileName,
      path,
      sha256: sha256(bytes),
      byteLength: bytes.byteLength,
      sheets: workbook.sheets,
      activeSheet: workbook.activeSheet,
      hasVbaProject: oracle.hasVbaProject,
      privateDataSheet: oracle.hiddenDataSheet ?? null,
      oracleObjectReferenceCount: oracle.objectReferences.length,
      correlationReferenceCount: oracle.correlationReferences.length,
      privateDataBlockCount: oracle.dataBlocks.length,
      policy: {
        sourceReadOnly: true,
        workbookWritten: false,
        macrosExecuted: false,
        externalLinksUpdated: false,
        privatePayloadRead: false,
        privatePayloadInterpreted: false,
      },
    },
  };
}

function requireTable(workbook: StandardXlsxWorkbook, range: string, expectedRows: number, expectedColumns: number) {
  const table = extractNumericRangeTable(workbook.sheetCells, range, true);
  requireCondition(table, `无法读取公开输入区域：${range}`);
  requireCondition(table.rowCount === expectedRows, `${range} 行数不匹配：${table.rowCount}`);
  requireCondition(table.columns.length === expectedColumns, `${range} 列数不匹配：${table.columns.length}`);
  requireCondition(table.columns.every((column) => column.values.length === expectedRows), `${range} 存在缺失或非数值输入。`);
  return table;
}

function column(table: NumericRangeTable, index: number) {
  const item = table.columns[index];
  requireCondition(item, `${table.range} 缺少第 ${index + 1} 列。`);
  return item;
}

function summarizeForecast(result: TimeSeriesResult) {
  return {
    // 保留完整自主 Predictor 结果谱系；只读证据不能因为 Oracle 黄金缺失
    // 就丢掉产品自己的 runId、模型哈希、定义和公开输入来源。
    runId: result.runId,
    modelHash: result.modelHash,
    resultVersion: result.resultVersion,
    engineVersion: result.engineVersion,
    createdAt: result.createdAt,
    definition: result.definition,
    source: result.source,
    seriesId: result.seriesId,
    selectedMethod: result.selectedMethod,
    methodComparisons: result.methodComparisons,
    fittedValues: result.fittedValues,
    residuals: result.residuals,
    arimaOrder: result.definition.arimaOrder ?? null,
    seasonalArimaOrder: result.definition.seasonalArimaOrder ?? null,
    observations: result.metrics.observations,
    metrics: result.metrics,
    confidenceLevel: result.confidenceLevel,
    seasonalDetected: result.seasonalDetected,
    forecasts: result.forecasts,
  };
}

function summarizeRegression(result: MultipleLinearRegressionResult) {
  return {
    // 回归结果同样必须可追溯到真实产品运行和公开输入区域；不将
    // productRunId 与 Oracle parity 混为一谈。
    runId: result.runId,
    modelHash: result.modelHash,
    resultVersion: result.resultVersion,
    engineVersion: result.engineVersion,
    createdAt: result.createdAt,
    definition: result.definition,
    source: result.source,
    seriesId: result.seriesId,
    observations: result.metrics.observations,
    degreesOfFreedom: result.degreesOfFreedom,
    metrics: result.metrics,
    fittedValues: result.fittedValues,
    residuals: result.residuals,
    rSquared: result.rSquared,
    adjustedRSquared: result.adjustedRSquared,
    residualStandardError: result.residualStandardError,
    confidenceLevel: result.confidenceLevel,
    coefficients: result.coefficients,
    predictorMethods: Object.fromEntries(Object.entries(result.predictorForecasts).map(([id, points]) => [id, { ...result.predictorMethods[id], horizon: points.length }])),
    forecasts: result.forecasts,
  };
}

function buildBakeryEvidence() {
  const loaded = loadWorkbook('Bakery.xlsx');
  const weekly = requireTable(loaded.workbook, 'Operations!B40:E213', 173, 4);
  const labor = requireTable(loaded.workbook, "'Labor Costs'!B13:F50", 37, 5);
  const cashFlow = extractNumericRange(loaded.workbook.sheetCells, "'Cash Flow'!C36:AP36");
  requireCondition(cashFlow.length === 40, `Cash Flow!C36:AP36 预期 40 个历史值，实际 ${cashFlow.length}。`);
  const weeklyForecasts = weekly.columns.slice(1).map((series) => ({
    id: series.column,
    name: series.header,
    result: summarizeForecast(forecastTimeSeries({
      id: `bakery-weekly-${series.column}`,
      name: series.header,
      values: series.values,
      horizon: 8,
      method: 'auto',
      seasonLength: 52,
      confidenceLevel: 0.95,
      source: { workbookId: loaded.source.sha256, sheet: 'Operations', range: `Operations!${series.column}41:${series.column}213`, seriesId: series.column },
    })),
  }));
  const weeklySeasonalArimaBaseline = weekly.columns.slice(1).map((series) => ({
    id: series.column,
    name: series.header,
    result: summarizeForecast(forecastTimeSeries({
      id: `bakery-weekly-seasonal-arima-${series.column}`,
      name: series.header,
      values: series.values,
      horizon: 8,
      method: 'seasonal-arima',
      seasonLength: 52,
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 52 },
      confidenceLevel: 0.95,
      source: { workbookId: loaded.source.sha256, sheet: 'Operations', range: `Operations!${series.column}41:${series.column}213`, seriesId: series.column },
    })),
  }));
  const weeklySeasonalArimaQ1Baseline = weekly.columns.slice(1).map((series) => ({
    id: series.column,
    name: series.header,
    methodContract: 'SARIMA(1,0,0)(1,0,1)[52] 自主基线，不是 Oracle 黄金输出',
    result: summarizeForecast(forecastTimeSeries({
      id: `bakery-weekly-seasonal-arima-q1-${series.column}`,
      name: series.header,
      values: series.values,
      horizon: 8,
      method: 'seasonal-arima',
      seasonLength: 52,
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 52 },
      confidenceLevel: 0.95,
      source: { workbookId: loaded.source.sha256, sheet: 'Operations', range: `Operations!${series.column}41:${series.column}213`, seriesId: series.column },
    })),
  }));
  const cashFlowForecast = forecastTimeSeries({
    id: 'bakery-cash-flow',
    name: '月度现金流',
    values: cashFlow,
    horizon: 3,
    method: 'auto',
    seasonLength: 12,
    confidenceLevel: 0.95,
    source: { workbookId: loaded.source.sha256, sheet: 'Cash Flow', range: "'Cash Flow'!C36:AP36", seriesId: 'cash-flow' },
  });
  const laborRegression = forecastMultipleLinearRegression({
    id: 'bakery-labor-regression',
    name: 'Bakery 工资多元线性回归',
    dependent: { id: column(labor, 1).column, name: column(labor, 1).header, values: column(labor, 1).values },
    predictors: labor.columns.slice(2).map((series) => ({ id: series.column, name: series.header, values: series.values, method: 'auto' as const, seasonLength: 12 })),
    horizon: 3,
    confidenceLevel: 0.95,
    source: {
      workbookId: loaded.source.sha256,
      sheet: 'Labor Costs',
      range: "'Labor Costs'!B13:F50",
      seriesId: column(labor, 1).column,
    },
  });
  return {
    source: loaded.source,
    visibleInputContracts: {
      weeklySales: { range: weekly.range, rows: weekly.rowCount, headers: weekly.columns.map((item) => item.header), periodColumn: column(weekly, 0).column, cadence: 'week', seasonLength: 52, horizon: 8 },
      cashFlow: { range: "Cash Flow!C36:AP36", periodMetadataRange: 'Cash Flow!C34:AP35', observations: cashFlow.length, cadence: 'month', seasonLength: 12, horizon: 3 },
      laborRegression: { range: labor.range, rows: labor.rowCount, headers: labor.columns.map((item) => item.header), dependentColumn: column(labor, 1).column, predictorColumns: labor.columns.slice(2).map((item) => item.column), cadence: 'month', seasonLength: 12, horizon: 3 },
    },
    productBaseline: {
      weeklyForecasts,
      weeklySeasonalArimaBaseline,
      weeklySeasonalArimaQ1Baseline,
      cashFlowForecast: summarizeForecast(cashFlowForecast),
      laborRegression: summarizeRegression(laborRegression),
    },
  };
}

function buildShampooEvidence() {
  const loaded = loadWorkbook('Shampoo Sales.xlsx');
  const table = requireTable(loaded.workbook, 'Model!B3:C42', 39, 2);
  return {
    source: loaded.source,
    visibleInputContracts: {
      sales: { range: table.range, rows: table.rowCount, headers: table.columns.map((item) => item.header), periodColumn: column(table, 0).column, valueColumn: column(table, 1).column, cadence: 'week' },
    },
    oraclePublicGuideContract: {
      source: 'Docs/en/predictor_users_guide/apas02.html',
      verifiedBestMethod: 'ARIMA(1,1,2)',
      horizon: 14,
      predictionInterval: '95%（第 2.5 与第 97.5 百分位）',
      status: '公开文档事实，不是数值黄金输出',
    },
    productBaseline: {
      auto: summarizeForecast(forecastTimeSeries({
        id: 'shampoo-sales',
        name: column(table, 1).header,
        values: column(table, 1).values,
        horizon: 12,
        method: 'auto',
        confidenceLevel: 0.95,
        source: { workbookId: loaded.source.sha256, sheet: 'Model', range: 'Model!C4:C42', seriesId: column(table, 1).column },
      })),
      oracleGuideMethodBaseline: summarizeForecast(forecastTimeSeries({
        id: 'shampoo-sales-arima-1-1-2',
        name: column(table, 1).header,
        values: column(table, 1).values,
        horizon: 14,
        method: 'arima',
        // 公开 Predictor.Net Custom ARIMA 配置明确 includeConstant=false；
        // 保留该选项用于可复现的产品侧数值对照，不将结果升级为 parity。
        arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false },
        confidenceLevel: 0.95,
        source: { workbookId: loaded.source.sha256, sheet: 'Model', range: 'Model!C4:C42', seriesId: column(table, 1).column },
      })),
    },
  };
}

function buildToledoEvidence() {
  const loaded = loadWorkbook('Toledo Gas.xlsm');
  const table = requireTable(loaded.workbook, 'Model!B4:F64', 60, 5);
  const regression = forecastMultipleLinearRegression({
    id: 'toledo-gas-regression',
    name: 'Toledo 居民天然气用量回归',
    dependent: { id: column(table, 1).column, name: column(table, 1).header, values: column(table, 1).values },
    predictors: table.columns.slice(2).map((series) => ({ id: series.column, name: series.header, values: series.values, method: 'auto' as const, seasonLength: 12 })),
    horizon: 12,
    confidenceLevel: 0.95,
    source: {
      workbookId: loaded.source.sha256,
      sheet: 'Model',
      range: 'Model!B4:F64',
      seriesId: column(table, 1).column,
    },
  });
  return {
    source: loaded.source,
    visibleInputContracts: {
      regression: { range: table.range, rows: table.rowCount, headers: table.columns.map((item) => item.header), periodColumn: column(table, 0).column, dependentColumn: column(table, 1).column, predictorColumns: table.columns.slice(2).map((item) => item.column), cadence: 'month', seasonLength: 12, horizon: 12 },
    },
    oraclePublicGuideContract: {
      source: 'Docs/en/predictor_users_guide/apas03.html',
      method: 'Multiple Linear Regression',
      dependentVariable: column(table, 1).header,
      independentVariables: table.columns.slice(2).map((item) => item.header),
      status: '公开文档事实，不是系数或预测数值黄金输出',
    },
    productBaseline: { regression: summarizeRegression(regression) },
  };
}

const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'predictor-examples-visible-input-and-product-baseline',
  generatedAt: new Date().toISOString(),
  status: 'partial-not-oracle-parity',
  relatedFunctionIds: ['ANA-005', 'GFX-004', 'GFX-005'],
  scope: {
    sourceRoot: examplesRoot,
    standardXlsxOnly: true,
    oraclePrivatePayloadExcluded: true,
    productResultsAreCurrentAutonomousEngineBaselines: true,
    productResultsAreOracleGoldenResults: false,
    productRunIdAssigned: true,
    shampooOracleUiAutomaticEvidence: 'artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json',
    shampooOracleUiAutomaticComparison: 'artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json',
  },
  examples: {
    bakery: buildBakeryEvidence(),
    shampooSales: buildShampooEvidence(),
    toledoGas: buildToledoEvidence(),
  },
  blockers: [
    { id: 'PREDICTOR-PARITY-001', category: 'ALG/STAT', message: 'Shampoo Sales Oracle UI 自动选法、参数、指标和12期区间黄金已采集并达到工程数值容差；二进制逐位一致、第二次独立 UI 复验以及 Bakery/Toledo 数值黄金仍未完成。' },
    { id: 'PREDICTOR-ALG-001', category: 'ALG/STAT', message: '自主内核已对齐 Shampoo Sales 自动选择的二次指数平滑公式、逐期误差区间和 RMSE；公开教程 ARIMA(1,1,2)/14期保持独立基线，更高阶/季节 ARIMA 仍需按对应 Oracle 黄金逐项验证。' },
    { id: 'PREDICTOR-ALG-002', category: 'ALG/STAT', message: '多元线性回归已实现真实 OLS、独立变量预测和预测区间，但变量筛选、变换、异常值处理与 Oracle HyperCasting 口径尚未对标。' },
    { id: 'PREDICTOR-LINEAGE-001', category: 'LINEAGE', message: '产品 Predictor 结果现在生成独立 runId、模型哈希、结果版本和引擎版本；本证据脚本仍是离线产品基线，尚未绑定用户浏览器启动操作，不能替代产品端到端验收。' },
    { id: 'PREDICTOR-RENDER-001', category: 'TREND', message: '已取得 Shampoo Sales Oracle 原生报告内嵌 546×326 图形黄金；产品同配置栅格和像素差异报告尚未生成，GFX-004 仍保持进行中。' },
  ],
  reproduce: 'pnpm exec tsx scripts/build-predictor-examples-evidence.ts',
};

writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, examples: Object.keys(output.examples), blockerCount: output.blockers.length })}\n`);
