import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRangeTable } from '../src/model/rangeData';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples';
const workbookPath = `${examplesRoot}\\Shampoo Sales.xlsx`;
const predictorScript = resolve('scripts/run-predictor-net-public-api.ps1');
const outputPath = 'artifacts/predictor-shampoo-public-api-evidence.json';
const dllPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Bin\\Predictor.Net.dll';
const guidePath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Docs\\en\\predictor_users_guide\\apas02.html';
const valuesRange = 'Model!C4:C42';
const inputContractRange = 'Model!B3:C42';
const horizon = 14;

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readSha256(path: string) {
  return sha256(new Uint8Array(readFileSync(path)));
}

function canonical(value: unknown) {
  return JSON.stringify(value);
}

function normalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(normalizeForHash);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, normalizeForHash((value as Record<string, unknown>)[key])]));
  }
  return value;
}

function normalizedResultSha256(value: unknown) {
  return sha256(Buffer.from(JSON.stringify(normalizeForHash(value)), 'utf8'));
}

function numericDifference(oracle: number | null, product: number | null) {
  if (oracle === null || product === null || !Number.isFinite(oracle) || !Number.isFinite(product)) {
    return { oracle, product, absoluteDelta: null, relativeDelta: null, relativeDeltaBasis: 'oracle' };
  }
  const absoluteDelta = Math.abs(oracle - product);
  return {
    oracle,
    product,
    absoluteDelta,
    relativeDelta: oracle === 0 ? null : absoluteDelta / Math.abs(oracle),
    relativeDeltaBasis: 'oracle',
  };
}

function resultAvailability(result: Record<string, unknown>) {
  const summarize = (field: string) => {
    const values = (result[field] ?? []) as Array<number | null>;
    return {
      length: values.length,
      first: values[0] === null ? 'unavailable' : 'finite',
      firstValue: values[0] ?? null,
      finiteCount: values.filter((value) => typeof value === 'number' && Number.isFinite(value)).length,
      nullCount: values.filter((value) => value === null).length,
    };
  };
  return { fittedValues: summarize('fittedValues'), residuals: summarize('residuals') };
}

function runPublicApi(values: number[]) {
  const payload = {
    name: 'Shampoo Sales',
    values,
    horizon,
    errorMeasure: 'RMSE',
    forecastTechnique: 'STANDARD',
    arimaSelectionCriterion: 'BIC',
    confidenceLevel: 'CI_95',
    methodSet: ['Algorithms.ARIMA.CustomArimaMethod'],
    customArimaOrder: { p: 1, d: 1, q: 2 },
  };
  const inputBase64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const child = spawnSync('powershell.exe', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    predictorScript,
    '-InputBase64',
    inputBase64,
  ], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (child.status !== 0) {
    throw new Error(`Predictor.Net public API run failed (${child.status}): ${child.stderr || child.stdout}`);
  }
  const lines = child.stdout.trim().split(/\r?\n/).filter(Boolean);
  const output = JSON.parse(lines.at(-1) ?? '') as Record<string, unknown>;
  return { payload, output };
}

const workbookBytes = new Uint8Array(readFileSync(workbookPath));
const workbook = importXlsxForCompatibilityValidation(workbookBytes);
const table = extractNumericRangeTable(workbook.sheetCells, inputContractRange, true);
if (!table || table.rowCount !== 39 || table.columns.length !== 2) {
  throw new Error(`Unexpected Shampoo visible input contract: ${inputContractRange}`);
}
const values = table.columns[1]?.values;
if (!values || values.length !== 39 || values.some((value) => !Number.isFinite(value))) {
  throw new Error('Shampoo visible Unit Sales values are not a finite 39-observation series.');
}

const first = runPublicApi(values);
const second = runPublicApi(values);
const firstResult = (first.output.result ?? null) as Record<string, unknown> | null;
const secondResult = (second.output.result ?? null) as Record<string, unknown> | null;
if (!firstResult || !secondResult) {
  throw new Error('Predictor.Net public API did not return results for both fixed runs.');
}
const firstResultSha256 = normalizedResultSha256(firstResult);
const secondResultSha256 = normalizedResultSha256(secondResult);
const resultSha256Match = firstResultSha256 === secondResultSha256;
const configurationMatch = canonical(normalizeForHash(first.output.configuration)) === canonical(normalizeForHash(second.output.configuration));
const resultMatch = canonical(normalizeForHash(firstResult)) === canonical(normalizeForHash(secondResult));
const repeatMatch = configurationMatch && resultMatch && resultSha256Match;
const firstRun = { ...first.output, normalizedResultSha256: firstResultSha256, resultAvailability: resultAvailability(firstResult) };
const secondRun = { ...second.output, normalizedResultSha256: secondResultSha256, resultAvailability: resultAvailability(secondResult) };
const baseline = JSON.parse(readFileSync('artifacts/predictor-examples-input-contract.json', 'utf8')) as {
  examples: { shampooSales: { productBaseline: { oracleGuideMethodBaseline: {
    metrics: { mae: number; rmse: number; mape: number };
    forecasts: Array<{ period: number; value: number; lower: number; upper: number }>;
  } } } };
};
const oracleResult = firstResult as {
  metrics: { mad: number; rmse: number; mape: number };
  forecasts: Array<{ period: number; value: number; lower: number; upper: number }>;
};
const productBaseline = baseline.examples.shampooSales.productBaseline.oracleGuideMethodBaseline;
const metricDifferences = [
  { metric: 'absolute-error', oracleField: 'mad', productField: 'mae', ...numericDifference(oracleResult.metrics.mad, productBaseline.metrics.mae) },
  { metric: 'rmse', oracleField: 'rmse', productField: 'rmse', ...numericDifference(oracleResult.metrics.rmse, productBaseline.metrics.rmse) },
  { metric: 'mape', oracleField: 'mape', productField: 'mape', ...numericDifference(oracleResult.metrics.mape, productBaseline.metrics.mape) },
];
const forecastDifferences = oracleResult.forecasts.map((oracleForecast, index) => {
  const productForecast = productBaseline.forecasts[index];
  if (!productForecast) {
    throw new Error(`Product baseline is missing forecast horizon item ${index + 1}.`);
  }
  return {
    horizonOrder: index + 1,
    oraclePeriod: oracleForecast.period,
    productPeriod: productForecast.period,
    value: numericDifference(oracleForecast.value, productForecast.value),
    lower: numericDifference(oracleForecast.lower, productForecast.lower),
    upper: numericDifference(oracleForecast.upper, productForecast.upper),
  };
});

const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'oracle-predictor-public-api-numeric-golden',
  generatedAt: new Date().toISOString(),
  status: repeatMatch ? 'captured-partial-ui-report-parity' : 'blocked-repeat-mismatch',
  parityStatus: repeatMatch
    ? 'oracle-public-api-numeric-captured-ui-report-trend-render-gold-missing'
    : 'oracle-public-api-repeat-mismatch',
  relatedFunctionIds: ['ANA-005', 'GFX-004', 'GFX-005'],
  source: {
    workbook: {
      fileName: 'Shampoo Sales.xlsx',
      path: workbookPath,
      sha256: sha256(workbookBytes),
      byteLength: workbookBytes.byteLength,
      sheet: 'Model',
      inputContractRange,
      valuesRange,
      observations: values.length,
      cadence: 'week',
      sourceReadOnly: true,
      workbookWritten: false,
      macrosExecuted: false,
      externalLinksUpdated: false,
      privatePayloadRead: false,
      privatePayloadInterpreted: false,
    },
    publicApi: {
      product: 'Oracle Crystal Ball Predictor.Net',
      assemblyPath: dllPath,
      assemblySha256: readSha256(dllPath),
      assemblyVersion: (first.output.source as { assemblyVersion: string }).assemblyVersion,
      executionMode: 'isolated in-memory ForecastEngine; workbook not opened',
      publicGuide: {
        path: guidePath,
        sha256: readSha256(guidePath),
        source: 'apas02.html',
        documentedBestMethod: 'ARIMA(1,1,2)',
        documentedHorizon: horizon,
        documentedInterval: '95%: 2.5th and 97.5th percentiles',
      },
    },
  },
  configuration: {
    seriesName: 'Shampoo Sales',
    observations: values.length,
    horizon,
    errorMeasure: 'RMSE',
    forecastTechnique: 'STANDARD',
    confidenceLevel: 'CI_95',
    methodSelectionMode: 'custom',
    methodSet: ['Algorithms.ARIMA.CustomArimaMethod'],
    arimaSelectionCriterion: 'BIC',
    customArimaOrder: { p: 1, d: 1, q: 2 },
    automaticSelectionCaptured: false,
  },
  oraclePublicApiRuns: [firstRun, secondRun],
  repeatVerification: {
    runCount: 2,
    normalizedResultSha256: [
      { run: 1, sha256: firstResultSha256 },
      { run: 2, sha256: secondResultSha256 },
    ],
    normalizedResultSha256Match: resultSha256Match,
    normalizedResultSha256AssertionPassed: resultSha256Match,
    exactConfigurationMatch: configurationMatch,
    exactResultMatch: resultMatch,
    exactConfigurationAndResultMatch: repeatMatch,
    comparedFields: ['configuration', 'result.fittedValues', 'result.residuals', 'result.metrics', 'result.forecasts', 'normalizedResultSha256'],
  },
  productBaselineComparison: {
    artifact: 'artifacts/predictor-examples-input-contract.json',
    baselineKind: 'autonomous-product-baseline-not-oracle-gold',
    oracleGuideMethodBaseline: productBaseline,
    numericDifferences: {
      alignment: 'forecast horizon order; Oracle periods 1..14 aligned with product periods 40..53',
      metrics: metricDifferences,
      forecasts: forecastDifferences,
    },
    differences: [
      { category: 'ALG/STAT', field: 'selectedMethod', message: '产品自主 ARIMA(1,1,2) 基线与公开 Predictor.Net 固定方法结果现在可逐字段比较；它们使用不同实现，不能互相升级为 Oracle UI parity。' },
      { category: 'ALG/STAT', field: 'metrics', message: 'Predictor.Net RMSE/MAD/MAPE 与产品自主基线的误差指标口径/数值不同，保留为差异证据。' },
      { category: 'TREND', field: 'futureForecastValues/predictionIntervalBounds', message: 'Predictor.Net 提供 14 期数值与 95% 区间；尚未取得 Predictor Results UI 图表 SVG/快照或报告工作簿。' },
      { category: 'LINEAGE', field: 'runIdentity', message: '本 artifact 绑定源工作簿哈希、DLL 哈希、版本、配置和两次结果；尚无 Crystal Ball UI/报告 runId。' },
    ],
  },
  classification: {
    ALG: 'captured numeric method/result through public Predictor.Net API; automatic UI method ranking remains unverified',
    STAT: 'captured fitted values, residuals, MAD/MAPE/RMSE/AIC/AICc/BIC and 95% bounds',
    DIR: 'captured ordered forecast periods and lower/upper interval direction',
    TREND: 'numeric trend data captured; UI chart geometry/SVG/snapshot missing',
    LINEAGE: 'source and execution lineage captured; UI/report lineage missing',
  },
  blockers: [
    { id: 'PREDICTOR-UI-001', category: 'ALG/STAT', message: '公开 API 证据固定为 custom ARIMA(1,1,2)；Oracle Predictor UI 自动方法排序和 BEST 选择尚未通过公开报告或 UI 导出复验。' },
    { id: 'PREDICTOR-RENDER-001', category: 'TREND', message: '缺少 Predictor Results UI 的历史/拟合/预测/区间带 SVG 或快照黄金，GFX-004 仍部分阻塞。' },
    { id: 'PREDICTOR-REPORT-001', category: 'LINEAGE', message: '缺少 Create Report 生成的 Oracle Predictor 报告工作簿及其字段黄金；公开 API 数值不等同于报告导出黄金。' },
  ],
  recoveryConditions: [
    '在同一 Shampoo Sales.xlsx、Model!B3:C42、14 周 horizon、RMSE、Standard forecasting 下，通过公开 UI 创建 Predictor Results/Report 证据。',
    '记录 UI 自动方法排序、BEST 方法、参数、拟合/残差/指标、14 期预测、95% 下上界及期间标签。',
    '保存 Predictor Results 图表 SVG/快照和 Create Report 工作簿哈希，再与本 artifact 两次 API 运行逐字段比较。',
  ],
  reproduce: 'pnpm exec tsx scripts/capture-predictor-net-public-api-evidence.ts',
};

writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: output.status, repeatMatch, method: first.output.configuration?.bestMethod })}\n`);
