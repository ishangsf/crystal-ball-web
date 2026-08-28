import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRange, extractNumericRangeTable } from '../src/model/rangeData';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples';
const evidencePath = fileURLToPath(new URL('../artifacts/ana-005-oracle-predictor-evidence-gate.json', import.meta.url));
const productBaselinePath = fileURLToPath(new URL('../artifacts/predictor-examples-input-contract.json', import.meta.url));

type PredictorEvidence = {
  status: string;
  parityStatus: string;
  scope: {
    workbooksReadOnly: boolean;
    sourceWorkbooksWritten: boolean;
    macrosExecuted: boolean;
    externalLinksUpdated: boolean;
    oraclePrivatePayloadRead: boolean;
    oraclePrivatePayloadInterpreted: boolean;
    cbDataSheetImported: boolean;
    vbaBytesReadOrExecuted: boolean;
    productResultsAreOracleGoldenResults: boolean;
    productRunIdAssigned: boolean;
  };
  examples: Record<string, {
    source: {
      fileName: string;
      path: string;
      sha256: string;
      byteLength: number;
      sheets: string[];
      activeSheet: string;
      hasVbaProject: boolean;
      privateDataSheet: string;
      policy: Record<string, boolean>;
    };
    visibleInputContracts: Record<string, Record<string, unknown>>;
  }>;
  oraclePredictorOutputEvidence: {
    status: string;
    missing: string[];
    selectedMethods: null;
    arimaSarimaParameters: null;
    fittedValues: null;
    residuals: null;
    errorMetrics: null;
    futureForecastValues: null;
    predictionIntervalBounds: null;
    trendChartSvgOrSnapshot: null;
  };
  productReplayPolicy: {
    autonomousPredictorAllowed: boolean;
    oracleParityAllowed: boolean;
    runIdRequiredForParity: boolean;
    modelHashRequiredForParity: boolean;
    productRunIdAssigned: boolean;
  };
};

function loadJson<T>(path: string) {
  expect(existsSync(path)).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function loadWorkbook(fileName: string) {
  const path = `${examplesRoot}\\${fileName}`;
  expect(existsSync(path)).toBe(true);
  const bytes = new Uint8Array(readFileSync(path));
  const workbook = importXlsxForCompatibilityValidation(bytes);
  return { path, bytes, workbook };
}

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function expectFiniteTable(table: ReturnType<typeof extractNumericRangeTable>, expectedRows: number, expectedColumns: number) {
  expect(table).not.toBeNull();
  expect(table?.rowCount).toBe(expectedRows);
  expect(table?.columns).toHaveLength(expectedColumns);
  expect(table?.columns.every((column) => column.values.length === expectedRows)).toBe(true);
  expect(table?.columns.flatMap((column) => column.values).every((value) => Number.isFinite(value))).toBe(true);
}

describe('ANA-005 Oracle Predictor 示例只读输出黄金门禁', () => {
  it('固定三份真实示例哈希并验证公开输入区域完整、隐藏页隔离', () => {
    const evidence = loadJson<PredictorEvidence>(evidencePath);
    expect(existsSync(examplesRoot)).toBe(true);
    expect(evidence.status).toBe('blocked');
    expect(evidence.parityStatus).toBe('oracle-predictor-output-golden-missing');

    const bakery = loadWorkbook('Bakery.xlsx');
    const shampoo = loadWorkbook('Shampoo Sales.xlsx');
    const toledo = loadWorkbook('Toledo Gas.xlsm');
    for (const item of [bakery, shampoo, toledo]) {
      const source = Object.values(evidence.examples).find((entry) => entry.source.path === item.path)?.source;
      expect(source).toBeDefined();
      expect(sha256(item.bytes)).toBe(source?.sha256);
      expect(item.bytes.byteLength).toBe(source?.byteLength);
      expect(item.workbook.sheets).toEqual(source?.sheets);
      expect(item.workbook.sheetCells.CB_DATA_).toBeUndefined();
      expect(item.workbook.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');
    }

    const weekly = extractNumericRangeTable(bakery.workbook.sheetCells, 'Operations!B40:E213', true);
    const labor = extractNumericRangeTable(bakery.workbook.sheetCells, "'Labor Costs'!B13:F50", true);
    const cashFlow = extractNumericRange(bakery.workbook.sheetCells, "'Cash Flow'!C36:AP36");
    expectFiniteTable(weekly, 173, 4);
    expectFiniteTable(labor, 37, 5);
    expect(cashFlow).toHaveLength(40);
    expect(cashFlow.every((value) => Number.isFinite(value))).toBe(true);

    const shampooTable = extractNumericRangeTable(shampoo.workbook.sheetCells, 'Model!B3:C42', true);
    expectFiniteTable(shampooTable, 39, 2);
    const toledoTable = extractNumericRangeTable(toledo.workbook.sheetCells, 'Model!B4:F64', true);
    expectFiniteTable(toledoTable, 60, 5);
  });

  it('Toledo Gas 的 VBA 只产生安全告警，未读取或执行宏', () => {
    const evidence = loadJson<PredictorEvidence>(evidencePath);
    const toledo = loadWorkbook('Toledo Gas.xlsm');
    const recognition = recognizeOracleCbWorkbook(toledo.bytes);
    expect(recognition).toMatchObject({ recognized: true, hasVbaProject: true, hiddenDataSheet: 'CB_DATA_' });
    expect(toledo.workbook.warnings).toContain('兼容验证检测到 VBA 项目；验证器未读取、保留或执行宏字节。');
    expect(evidence.examples.toledoGas.source.hasVbaProject).toBe(true);
    expect(evidence.examples.toledoGas.source.policy).toMatchObject({
      sourceReadOnly: true,
      workbookWritten: false,
      macrosExecuted: false,
      privatePayloadRead: false,
      privatePayloadInterpreted: false,
    });
  });

  it('缺失 Oracle Predictor 输出黄金时强制保持 blocked，不能由自主结果升级 parity', () => {
    const evidence = loadJson<PredictorEvidence>(evidencePath);
    const productBaseline = loadJson<{
      status: string;
      scope: { productResultsAreOracleGoldenResults: boolean; productRunIdAssigned: boolean };
    }>(productBaselinePath);

    expect(evidence.scope).toMatchObject({
      workbooksReadOnly: true,
      sourceWorkbooksWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      oraclePrivatePayloadRead: false,
      oraclePrivatePayloadInterpreted: false,
      cbDataSheetImported: false,
      vbaBytesReadOrExecuted: false,
      productResultsAreOracleGoldenResults: false,
      productRunIdAssigned: true,
    });
    expect(evidence.oraclePredictorOutputEvidence).toMatchObject({
      status: 'blocked',
      selectedMethods: null,
      arimaSarimaParameters: null,
      fittedValues: null,
      residuals: null,
      errorMetrics: null,
      futureForecastValues: null,
      predictionIntervalBounds: null,
      trendChartSvgOrSnapshot: null,
    });
    expect(evidence.oraclePredictorOutputEvidence.missing).toEqual(expect.arrayContaining([
      'Oracle Predictor 实际方法选择结果',
      'ARIMA/SARIMA 参数估计与自动选择规则',
      '拟合值、残差及 MAE/RMSE/MAPE 黄金',
      '未来预测值黄金',
      'prediction interval 上下界和置信口径黄金',
      '历史/拟合/预测/区间带趋势图 SVG 或快照黄金',
    ]));
    expect(evidence.productReplayPolicy).toMatchObject({
      autonomousPredictorAllowed: true,
      oracleParityAllowed: false,
      runIdRequiredForParity: true,
      modelHashRequiredForParity: true,
      productRunIdAssigned: true,
    });
    expect(productBaseline).toMatchObject({
      status: 'partial-not-oracle-parity',
      scope: { productResultsAreOracleGoldenResults: false, productRunIdAssigned: true },
    });
  });
});
