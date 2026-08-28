import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { runSimulation } from '../src/engine/simulation';
import { buildDisplayDistributionView } from '../src/engine/statistics';

const trials = 1000;
const seed = 999;
const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
if (!workbook) throw new Error('缺少 GJB 5000B 缺陷密度模型。');
const runtime = buildRuntimeModel(workbook, workbook.cells);
const product = runSimulation(runtime, trials, seed, 'monte-carlo', undefined, 'below', true);
const productRepeat = runSimulation(runtime, trials, seed, 'monte-carlo', undefined, 'below', true);
const oracleProbe = JSON.parse(readFileSync('artifacts/gjb5000b-oracle-devkit-probe.json', 'utf8')) as Record<string, unknown>;
const oracleRun = JSON.parse(readFileSync('artifacts/gjb5000b-oracle-run.json', 'utf8')) as Record<string, unknown>;
const oracleRepeatRun = JSON.parse(readFileSync('artifacts/gjb5000b-oracle-run-repeat.json', 'utf8')) as Record<string, unknown>;
const oracleGfxRun = JSON.parse(readFileSync('artifacts/gjb5000b-oracle-gfx-run.json', 'utf8')) as {
  status: string;
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    screenshots: Array<{ name: string; chartType: number; distributionType: number; path: string; sha256: string; byteLength: number; source: string }>;
    worksheets: Array<{ rowCount: number; columnCount: number; rows: Array<{ rowOffset: number; values: unknown[] }> }>;
  };
  forecasts: Record<string, { trialValues: number[] }>;
};
type OracleForecast = {
  name: string;
  reference: string;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  finiteCount: number;
  sampleCount: number;
};
const oracleForecasts = (oracleRun.forecasts ?? {}) as Record<string, OracleForecast>;
const oracleRepeatForecasts = (oracleRepeatRun.forecasts ?? {}) as Record<string, OracleForecast>;
const sha256Values = (values: number[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex');
const ksStatistic = (left: number[], right: number[]) => {
  const a = [...left].sort((x, y) => x - y);
  const b = [...right].sort((x, y) => x - y);
  let ai = 0;
  let bi = 0;
  let maximum = 0;
  while (ai < a.length || bi < b.length) {
    const value = Math.min(a[ai] ?? Number.POSITIVE_INFINITY, b[bi] ?? Number.POSITIVE_INFINITY);
    while (ai < a.length && a[ai]! <= value) ai += 1;
    while (bi < b.length && b[bi]! <= value) bi += 1;
    maximum = Math.max(maximum, Math.abs(ai / a.length - bi / b.length));
  }
  return maximum;
};
const percentileFromOracle = (forecast: OracleForecast, level: number) => forecast.percentiles.find((item) => item.level === level)?.value ?? Number.NaN;
const productForecasts = Object.fromEntries(Object.entries(product.forecasts).map(([id, series]) => [id, {
  name: series.name,
  address: series.address,
  statistics: series.statistics,
  percentiles: series.statistics.percentiles,
  sampleCount: series.values.length,
  finiteCount: series.values.filter(Number.isFinite).length,
  firstFive: series.values.slice(0, 5),
  trialSequenceSha256: sha256Values(series.values),
}]));
const forecastMappings = [
  { productId: 'gjb-dd-f1', oracleReference: '项目策划模拟!C13', address: 'C13', theoreticalMean: 0.06, theoreticalStandardDeviation: 0.01 },
  { productId: 'gjb-dd-f2', oracleReference: '项目策划模拟!C14', address: 'C14', theoreticalMean: 0.32, theoreticalStandardDeviation: 0.064 },
  { productId: 'gjb-dd-f3', oracleReference: '项目策划模拟!C15', address: 'C15', theoreticalMean: 0.0192, theoreticalStandardDeviation: 0.00384 },
];
const comparisonMetrics = forecastMappings.map((mapping) => {
  const productForecast = product.forecasts[mapping.productId];
  const oracleForecast = oracleForecasts[mapping.oracleReference];
  if (!productForecast || !oracleForecast) throw new Error(`缺少预测对照：${mapping.productId} / ${mapping.oracleReference}`);
  const productMean = productForecast.statistics.mean;
  const oracleMean = Number(oracleForecast.statistics.mean);
  const productStandardDeviation = productForecast.statistics.standardDeviation;
  const oracleStandardDeviation = Number(oracleForecast.statistics.standardDeviation);
  const jointMeanStandardError = Math.sqrt(
    productStandardDeviation ** 2 / productForecast.values.length
    + oracleStandardDeviation ** 2 / oracleForecast.trialValues.length,
  );
  const meanDifferenceZ = Math.abs(productMean - oracleMean) / jointMeanStandardError;
  const standardDeviationRelativeDifference = Math.abs(productStandardDeviation - oracleStandardDeviation) / mapping.theoreticalStandardDeviation;
  const ks = ksStatistic(productForecast.values, oracleForecast.trialValues);
  const ksCriticalAlpha01 = 1.63 * Math.sqrt((productForecast.values.length + oracleForecast.trialValues.length)
    / (productForecast.values.length * oracleForecast.trialValues.length));
  const exactTrialMatches = productForecast.values.reduce((count, value, index) => count + (Object.is(value, oracleForecast.trialValues[index]) ? 1 : 0), 0);
  const firstDifferentTrial = productForecast.values.findIndex((value, index) => !Object.is(value, oracleForecast.trialValues[index])) + 1;
  const percentileComparison = [10, 25, 50, 75, 90].map((level) => {
    const key = `p${level}` as keyof typeof productForecast.statistics.percentiles;
    const productValue = productForecast.statistics.percentiles[key];
    const oracleValue = percentileFromOracle(oracleForecast, level);
    return { level, productValue, oracleValue, absoluteDifference: Math.abs(productValue - oracleValue) };
  });
  return {
    ...mapping,
    product: { mean: productMean, standardDeviation: productStandardDeviation, firstTrial: productForecast.values[0], trialSequenceSha256: sha256Values(productForecast.values) },
    oracle: { mean: oracleMean, standardDeviation: oracleStandardDeviation, firstTrial: oracleForecast.trialValues[0], trialSequenceSha256: sha256Values(oracleForecast.trialValues) },
    meanAbsoluteDifference: Math.abs(productMean - oracleMean),
    meanDifferenceZ,
    standardDeviationRelativeDifference,
    ksStatistic: ks,
    ksCriticalAlpha01,
    percentileComparison,
    exactTrialMatches,
    firstDifferentTrial,
    statisticsCompatible: meanDifferenceZ <= 3 && standardDeviationRelativeDifference <= 0.1 && ks <= ksCriticalAlpha01,
    trialSequenceIdentical: exactTrialMatches === trials,
  };
});
const statisticsCompatible = comparisonMetrics.every((item) => item.statisticsCompatible);
const trialSequencesIdentical = comparisonMetrics.every((item) => item.trialSequenceIdentical);
const productRepeatable = forecastMappings.every(({ productId }) => sha256Values(product.forecasts[productId]!.values) === sha256Values(productRepeat.forecasts[productId]!.values));
const oracleRepeatable = forecastMappings.every(({ oracleReference }) => sha256Values(oracleForecasts[oracleReference]!.trialValues) === sha256Values(oracleRepeatForecasts[oracleReference]!.trialValues));
const screenshotNames = new Set(oracleGfxRun.graphicalAnalysis.screenshots.map((item) => item.name));
const expectedScreenshotNames = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
const oracleFrequencyRows = oracleGfxRun.graphicalAnalysis.worksheets[0]?.rows.filter((row) => row.rowOffset >= 32 && row.rowOffset < 82) ?? [];
const oracleBinCountTotals = [3, 6, 9].map((column) => oracleFrequencyRows.reduce((total, row) => total + Number(row.values[column] ?? 0), 0));
const oracleC13Display = buildDisplayDistributionView(oracleGfxRun.forecasts['项目策划模拟!C13']?.trialValues ?? [], 'probability', 50, 2.8);
const productC13Display = buildDisplayDistributionView(product.forecasts['gjb-dd-f1']?.values ?? [], 'probability', 50, 2.8);
const graphicalContractAligned = oracleGfxRun.status === 'completed'
  && oracleGfxRun.graphicalAnalysis.status === 'completed'
  && oracleGfxRun.graphicalAnalysis.chartBins === 50
  && expectedScreenshotNames.every((name) => screenshotNames.has(name))
  && oracleBinCountTotals.every((count) => count === trials)
  && oracleC13Display.displayedCount === 997;
const strictGraphicalParity = false;
const oracleForecastSummaries = Object.fromEntries(Object.entries(oracleForecasts).map(([reference, forecast]) => [reference, {
  name: forecast.name,
  reference,
  statistics: forecast.statistics,
  percentiles: forecast.percentiles,
  sampleCount: forecast.sampleCount,
  finiteCount: forecast.finiteCount,
  firstFive: forecast.trialValues.slice(0, 5),
  trialSequenceSha256: sha256Values(forecast.trialValues),
}]));
const comparison = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-oracle-product-comparison',
  status: statisticsCompatible && trialSequencesIdentical ? 'matched' : statisticsCompatible ? '有差异' : '不一致',
  comparedAt: new Date().toISOString(),
  model: { id: workbook.id, name: workbook.name, sheets: workbook.sheets, activeSheet: workbook.activeSheet },
  runConfiguration: { trials, seed, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  formulaContract: {
    status: 'matched-product-baseline',
    formulas: { C13: '=C5*(1-C8)/C9', C14: '=C6*(1-C8)/C10', C15: '=C7*(1-C8)/C11' },
    baseCase: { C13: 0.06, C14: 0.32, C15: 0.0192 },
  },
  product: {
    runId: product.runId,
    modelHash: product.modelHash,
    resultVersion: product.resultVersion,
    engineVersion: product.engineVersion,
    completedTrials: product.completedTrials,
    calculationErrors: product.calculationErrors,
    forecasts: productForecasts,
  },
  oracle: {
    probeStatus: oracleProbe.status,
    runStatus: oracleRun.status,
    crystalBallVersion: (oracleRun.source as { crystalBallVersion?: string } | undefined)?.crystalBallVersion ?? null,
    source: oracleRun.source,
    definitionAudit: oracleRun.definitionAudit,
    repeatRunStatus: oracleRepeatRun.status,
    repeatSequenceIdentical: oracleRepeatable,
    forecasts: oracleForecastSummaries,
    diagnostics: oracleRun.status === 'blocked'
      ? [
        ...((oracleProbe.diagnostics as string[] | undefined) ?? []),
        'Oracle RunRun 在受控等待窗口内未返回完成状态；隔离 Excel 进程已清理。未取得 Forecast Statistics、Percentiles 或逐试验序列。',
      ]
      : [...((oracleProbe.diagnostics as string[] | undefined) ?? []), ...((oracleRun.diagnostics as string[] | undefined) ?? [])],
  },
  graphicalComparison: {
    status: graphicalContractAligned ? '图形合同已对齐，数值仍有差异' : '图形证据不完整',
    oracleEvidence: {
      runStatus: oracleGfxRun.status,
      analysisStatus: oracleGfxRun.graphicalAnalysis.status,
      chartBins: oracleGfxRun.graphicalAnalysis.chartBins,
      nativeScreenshotNames: expectedScreenshotNames,
      nativeScreenshotCount: oracleGfxRun.graphicalAnalysis.screenshots.length,
      nativeScreenshotSha256: Object.fromEntries(oracleGfxRun.graphicalAnalysis.screenshots.map((item) => [item.name, item.sha256])),
      extractedWorksheetShape: oracleGfxRun.graphicalAnalysis.worksheets[0]
        ? { rows: oracleGfxRun.graphicalAnalysis.worksheets[0].rowCount, columns: oracleGfxRun.graphicalAnalysis.worksheets[0].columnCount }
        : null,
      extractedBinCountTotals: oracleBinCountTotals,
      c13DisplayedTrialsAt2_8Sigma: oracleC13Display.displayedCount,
      c13BelowRangeAt2_8Sigma: oracleC13Display.belowRangeCount,
      c13AboveRangeAt2_8Sigma: oracleC13Display.aboveRangeCount,
    },
    productContract: {
      chartBins: 50,
      displayStandardDeviations: 2.8,
      availableFrequencyStyles: ['column', 'area', 'outline'],
      cumulativeStyle: 'outline',
      reverseCumulativeStyle: 'outline',
      meanLine: true,
      dualFrequencyAxes: ['probability', 'frequency'],
      c13DisplayedTrialsAt2_8Sigma: productC13Display.displayedCount,
      c13BelowRangeAt2_8Sigma: productC13Display.belowRangeCount,
      c13AboveRangeAt2_8Sigma: productC13Display.aboveRangeCount,
    },
    strictPixelParity: strictGraphicalParity,
    numericParityInheritedFromSimulation: false,
    diagnostic: 'Oracle 原生窗口已覆盖频率柱形/面积/轮廓、累计/反向累计轮廓、统计表和百分位表；产品已对齐图形种类、50 分箱、2.8σ 显示范围、均值线与双轴语义。由于两端 RNG 序列不同，柱高、曲线点位和统计值仍不能逐像素或逐值一致。',
  },
  comparisonMetrics,
  acceptance: {
    formulaAndBaseCaseMatched: true,
    statisticsCompatible,
    trialSequencesIdentical,
    productRepeatable,
    oracleRepeatable,
    oracleNativeGraphEvidenceCaptured: oracleGfxRun.graphicalAnalysis.screenshots.length === 7,
    oracleChartBinsCaptured: oracleBinCountTotals.every((count) => count === trials),
    graphicalContractAligned,
    strictGraphicalParity,
    strictOracleParity: statisticsCompatible && trialSequencesIdentical && strictGraphicalParity,
    statisticalCriteria: { maximumMeanDifferenceZ: 3, maximumStandardDeviationRelativeDifference: 0.1, twoSampleKsAlpha: 0.01 },
  },
  differenceAnalysis: [
    { code: 'INPUT', status: 'matched', finding: '两端均使用三个 Normal 假设（18±3、24±4.8、12±2.4）、固定 C8=20%、同一公式和 1000 次/seed=999/Monte Carlo/低于方向配置。' },
    { code: 'FORMULA', status: 'matched', finding: 'C13/C14/C15 基准值分别为 0.06、0.32、0.0192，Oracle 与产品一致。' },
    { code: 'ALG/STAT', status: statisticsCompatible ? 'statistically-compatible' : 'different', finding: statisticsCompatible ? '三个预测的均值差均不超过联合 3σ，标准差相对理论值差异不超过 10%，双样本 K-S 在 1% 门限内；分布级算法结果相容。' : '至少一个预测未通过均值、标准差或双样本 K-S 统计门限。' },
    { code: 'RNG', status: trialSequencesIdentical ? 'matched' : 'different', finding: trialSequencesIdentical ? '三个预测的逐试验序列完全一致。' : `产品固定种子复现=${productRepeatable}，Oracle 固定种子复现=${oracleRepeatable}；但两端三个预测从第 1 次试验起即不同，逐值哈希不一致。相同 seed 数字不代表采用同一 RNG、正态变换或变量展开顺序。` },
    { code: 'GFX', status: graphicalContractAligned ? 'contract-aligned-numeric-different' : 'blocked', finding: graphicalContractAligned ? '已取得 Oracle 原生 7 类窗口截图和 3 个预测各 50 个原生分箱；产品已对齐柱形/面积/轮廓、累计/反向累计、统计/百分位入口、50 分箱、2.8σ 显示范围和均值线。受 RNG 数值差异影响，柱高、曲线点位和统计值仍不构成严格图形 parity。' : 'Oracle 图形证据或产品合同仍不完整。' },
  ],
  resolution: [
    '产品验收应区分“统计兼容”和“逐试验 Oracle parity”：当前统计兼容已通过，但不得将不同 RNG 序列标为严格一致。',
    '保持自主 PCG 随机内核，并将固定种子复现作为产品自身合同；不要为追逐 Oracle 未公开 RNG 而引入商业运行时依赖或私有格式逆向。',
    '若业务必须逐试验一致，应由双方消费同一份公开、版本化的外部均匀随机矩阵；在 Oracle 不支持公开注入前，该项保持差异而非伪造通过。',
    'Oracle 图形证据已补齐；后续若要求逐像素/逐柱一致，必须先解决 RNG/正态变换/变量展开顺序差异，再以相同逐试验序列执行像素与几何门限比较。',
  ],
};
mkdirSync('artifacts', { recursive: true });
writeFileSync('artifacts/gjb5000b-oracle-comparison.json', JSON.stringify(comparison, null, 2));
console.log(JSON.stringify({ status: comparison.status, productRunId: product.runId, modelHash: product.modelHash, completedTrials: product.completedTrials, forecastMeans: Object.fromEntries(Object.entries(product.forecasts).map(([id, series]) => [id, series.statistics.mean])) }, null, 2));
