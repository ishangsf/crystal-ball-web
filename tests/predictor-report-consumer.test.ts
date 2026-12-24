import { describe, expect, it } from 'vitest';
import { forecastMultipleLinearRegression, forecastTimeSeries, type MultipleLinearRegressionResult, type PredictorResult, type TimeSeriesResult } from '../src/engine/timeSeries';
import type { SimulationResult } from '../src/engine/types';
import { buildReportRows, generateReport } from '../src/report/reportGenerator';
import { generateExtraction } from '../src/report/extractionGenerator';

const timeSeriesValues = [120, 126, 131, 139, 145, 153, 160, 168, 176, 185];
const regressionDriverOne = Array.from({ length: 10 }, (_, index) => index + 1);
const regressionDriverTwo = [2, 1, 3, 2, 4, 3, 5, 4, 6, 5];
const regressionTarget = regressionDriverOne.map((value, index) => 10 + 2 * value - 1.5 * regressionDriverTwo[index]! + [0.2, -0.1, 0.3, -0.2, 0.1, -0.3, 0.15, -0.05, 0.25, -0.15][index]!);

const simulationResult: SimulationResult = {
  percentileDirection: 'below',
  engineVersion: '0.2.0',
  samplingMethod: 'monte-carlo',
  modelId: 'report-model',
  modelName: 'Predictor 报告测试模型',
  seed: 123,
  requestedTrials: 20,
  completedTrials: 20,
  calculationErrors: 0,
  durationMs: 12,
  runId: 'run-0123456789abcdef-0001',
  modelHash: 'fnv1a64:0123456789abcdef',
  resultVersion: '1.1.0',
  createdAt: '2026-08-21T00:00:00.000Z',
  runConfiguration: {
    requestedTrials: 20,
    seed: 123,
    samplingMethod: 'monte-carlo',
    useSameRandomNumbers: true,
    percentileDirection: 'below',
  },
  assumptions: {},
  forecasts: {},
};

function timeSeriesResult(): TimeSeriesResult {
  return forecastTimeSeries({
    id: 'sales-series',
    name: '销售额趋势',
    values: timeSeriesValues,
    horizon: 3,
    method: 'linear-trend',
    confidenceLevel: 0.95,
    source: {
      workbookId: 'report-model',
      sheet: 'Forecasts',
      range: 'Forecasts!B2:B11',
      seriesId: 'sales-series',
      unit: '件',
      periodLabels: timeSeriesValues.map((_, index) => `P${index + 1}`),
    },
  });
}

function regressionResult(): MultipleLinearRegressionResult {
  return forecastMultipleLinearRegression({
    id: 'salary-regression',
    name: '工资回归',
    dependent: { id: 'B', name: '目标值', values: regressionTarget },
    predictors: [
      { id: 'C', name: '驱动一', values: regressionDriverOne, futureValues: [11, 12, 13] },
      { id: 'D', name: '驱动二', values: regressionDriverTwo, futureValues: [6, 7, 8] },
    ],
    horizon: 3,
    confidenceLevel: 0.95,
    source: {
      workbookId: 'report-model',
      sheet: 'Regression',
      range: 'Regression!A1:D11',
      seriesId: 'salary-regression',
    },
  });
}

function predictorRows(result: PredictorResult) {
  return buildReportRows({
    result: simulationResult,
    workbookName: 'Predictor 报告测试模型',
    reportType: 'Predictor',
    sections: ['Predictor'],
    predictorResult: result,
  }).filter(([section]) => ['时间序列预测', '预测谱系', '预测来源', '预测定义', '预测结果', '预测指标', '方法比较', '历史拟合', '未来预测', '回归系数', '驱动变量预测'].includes(section));
}

function fields(rows: ReturnType<typeof predictorRows>, section: string) {
  return rows.filter(([rowSection]) => rowSection === section);
}

function reportNumber(value: number): string {
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

describe('Predictor 报告消费', () => {
  it('区分 server/offline/snapshot 执行谱系并拒绝伪服务端完成状态', () => {
    const predictorResult = timeSeriesResult(); const base = { result: simulationResult, workbookName: 'Predictor 报告测试模型', reportType: 'Predictor', sections: ['Predictor'], predictorResult };
    const server = buildReportRows({ ...base, predictorExecutionLineage: { executionMode: 'server', taskId: 'predictor-task', modelVersion: 'fnv1a64:0123456789abcdef', requestedWorkUnits: 10, completedWorkUnits: 10, randomSeed: 0 } });
    expect(server.filter(([section]) => section === '预测任务谱系')).toEqual([
      ['预测任务谱系', predictorResult.definition.name, 'executionMode', 'server'], ['预测任务谱系', predictorResult.definition.name, 'taskId', 'predictor-task'], ['预测任务谱系', predictorResult.definition.name, 'modelVersion', 'fnv1a64:0123456789abcdef'], ['预测任务谱系', predictorResult.definition.name, 'workUnits', '10 / 10'], ['预测任务谱系', predictorResult.definition.name, 'randomSeed', '0（确定性，无随机性）'],
    ]);
    for (const executionMode of ['offline', 'snapshot'] as const) expect(buildReportRows({ ...base, predictorExecutionLineage: { executionMode } }).filter(([section]) => section === '预测任务谱系')).toEqual([['预测任务谱系', predictorResult.definition.name, 'executionMode', executionMode]]);
    for (const lineage of [{ executionMode: 'server', taskId: '', modelVersion: 'v', requestedWorkUnits: 10, completedWorkUnits: 10, randomSeed: 0 }, { executionMode: 'server', taskId: 't', modelVersion: 'v', requestedWorkUnits: 10, completedWorkUnits: 9, randomSeed: 0 }, { executionMode: 'server', taskId: 't', modelVersion: 'v', requestedWorkUnits: 10, completedWorkUnits: 10, randomSeed: 1 }]) expect(() => buildReportRows({ ...base, predictorExecutionLineage: lineage as never })).toThrow(/服务端任务谱系无效/);
  });
  it.each([
    ['单序列', timeSeriesResult()],
    ['多元回归', regressionResult()],
  ] as const)('%s通过 buildReportRows 与 generateReport 输出完整结果消费字段', (label, result) => {
    const rows = predictorRows(result);
    const report = generateReport({
      result: simulationResult,
      workbookName: 'Predictor 报告测试模型',
      reportType: 'Predictor',
      sections: ['Predictor'],
      predictorResult: result,
    });
    const rowText = rows.map((row) => row.join('|')).join('\n');

    expect(fields(rows, '预测结果')).toEqual(expect.arrayContaining([
      ['预测结果', result.definition.name, 'selectedMethod', result.selectedMethod],
      ['预测结果', result.definition.name, 'confidenceLevel', '0.95'],
    ]));
    expect(fields(rows, '预测指标')).toEqual(expect.arrayContaining([
      ['预测指标', result.definition.name, 'MAE', reportNumber(result.metrics.mae)],
      ['预测指标', result.definition.name, 'RMSE', reportNumber(result.metrics.rmse)],
      ['预测指标', result.definition.name, 'MAPE', `${Number(result.metrics.mape.toFixed(6))}%`],
    ]));
    expect(fields(rows, '预测谱系')).toEqual(expect.arrayContaining([
      ['预测谱系', result.definition.name, 'runId', result.runId],
      ['预测谱系', result.definition.name, 'modelHash', result.modelHash],
      ['预测谱系', result.definition.name, 'resultVersion', result.resultVersion],
      ['预测谱系', result.definition.name, 'engineVersion', result.engineVersion],
    ]));
    expect(fields(rows, '预测来源')).toEqual(expect.arrayContaining([
      ['预测来源', result.definition.name, 'workbookId', 'report-model'],
      ['预测来源', result.definition.name, 'sheet', result.source.sheet!],
      ['预测来源', result.definition.name, 'range', result.source.range!],
      ['预测来源', result.definition.name, 'seriesId', result.source.seriesId!],
    ]));
    expect(fields(rows, '历史拟合')).toHaveLength(result.fittedValues.length);
    expect(fields(rows, '未来预测')).toHaveLength(result.forecasts.length);
    expect(rowText).toContain(JSON.stringify({
      actual: result.selectedMethod === 'multiple-linear-regression' ? result.definition.dependent.values[0] : result.definition.values[0],
      fitted: result.fittedValues[0],
      residual: result.residuals[0],
    }));
    expect(rowText).toContain(JSON.stringify(result.forecasts[0]));
    expect(rowText).toContain('产品自主 Predictor 结果；未声明 Oracle parity。');
    expect(report.csv).toContain('未声明 Oracle parity');
    expect(report.html).toContain('未声明 Oracle parity');
    expect(report.csv).toContain('MAE');
    expect(report.csv).toContain('RMSE');
    expect(report.csv).toContain('MAPE');

    if (result.selectedMethod === 'multiple-linear-regression') {
      expect(fields(rows, '回归系数')).toHaveLength(result.coefficients.length);
      expect(fields(rows, '驱动变量预测')).toHaveLength(result.definition.predictors.length * (1 + result.definition.horizon));
      expect(rowText).toContain('R²');
      expect(rowText).toContain('调整 R²');
    } else {
      expect(fields(rows, '回归系数')).toHaveLength(0);
      expect(fields(rows, '驱动变量预测')).toHaveLength(0);
    }

    expect(rowText).not.toContain('Oracle parity 已通过');
  });

  it('无效 Predictor 只输出中文诊断，不伪造指标、拟合或预测数值', () => {
    const valid = timeSeriesResult();
    const invalid = {
      ...valid,
      forecasts: [{ ...valid.forecasts[0]!, value: valid.forecasts[0]!.value + 999 }, ...valid.forecasts.slice(1)],
    } as TimeSeriesResult;
    const rows = predictorRows(invalid);
    const predictorSections = rows.filter(([section]) => section !== '预测谱系' && section !== '预测来源' && section !== '预测定义');

    expect(fields(rows, '时间序列预测')).toEqual([
      ['时间序列预测', valid.definition.name, '结果状态', '不可用或已失效'],
      ['时间序列预测', valid.definition.name, '中文诊断', expect.stringContaining('预测结果无效或已失效')],
      ['时间序列预测', valid.definition.name, 'Oracle 边界', '产品自主 Predictor 结果；未声明 Oracle parity。'],
    ]);
    expect(predictorSections.some(([, , field]) => ['MAE', 'RMSE', 'MAPE', 'selectedMethod'].includes(field))).toBe(false);
    expect(predictorSections.some(([section]) => ['预测指标', '历史拟合', '未来预测', '回归系数', '驱动变量预测'].includes(section))).toBe(false);
    expect(rows.map((row) => row.join('|')).join('\n')).toContain('中文诊断');
  });

  it('Automatic ARIMA 的报告和提取保留 BIC 家族、参数与初始残差诊断', () => {
    const result = forecastTimeSeries({
      id: 'report-auto-arima',
      name: '自动 ARIMA 审计',
      values: Array.from({ length: 84 }, (_, index) => 100 + index * 0.8 + Math.sin(index * Math.PI / 6) * 12),
      horizon: 6,
      method: 'auto',
      seasonLength: 12,
      source: { workbookId: 'report-model', sheet: 'Forecasts', range: 'Forecasts!B2:B85', seriesId: 'sales-series' },
    });
    const rows = predictorRows(result);
    const methodRows = fields(rows, '方法比较');
    const extraction = generateExtraction({ result: simulationResult, workbookName: 'Predictor 报告测试模型', types: ['Predictor'], percentiles: [], predictorResult: result });

    expect(methodRows.length).toBe(result.methodComparisons?.length);
    expect(methodRows.map((row) => row.join('|')).join('\n')).toContain('"informationCriterion":"BIC"');
    expect(methodRows.map((row) => row.join('|')).join('\n')).toContain('"residualInitialization":"zero-presample"');
    expect(methodRows.map((row) => row.join('|')).join('\n')).toContain('"estimation":"unconditional-least-squares"');
    expect(methodRows.map((row) => row.join('|')).join('\n')).toContain('"residualInitialization":"one-pass-full-length-backcast"');
    expect(methodRows.map((row) => row.join('|')).join('\n')).toMatch(/"backcastCount":\d+/);
    expect(methodRows.filter((row) => row.join('|').includes('"arimaFamilySelected":true'))).toHaveLength(1);
    expect(extraction.csv).toContain('BIC 家族选择');
    expect(extraction.csv).toContain('zero-presample');
    expect(extraction.csv).toContain('one-pass-full-length-backcast');

    const tampered = structuredClone(result);
    const diagnosed = tampered.methodComparisons?.find((comparison) => comparison.arimaModel);
    expect(diagnosed?.arimaModel).toBeDefined();
    diagnosed!.arimaModel!.bic += 1;
    const invalidExtraction = generateExtraction({ result: simulationResult, workbookName: 'Predictor 报告测试模型', types: ['Predictor'], percentiles: [], predictorResult: tampered });
    expect(invalidExtraction.csv).toContain('方法比较、BIC 家族选择或 ARIMA 参数诊断与自主重算结果不一致');
    expect(invalidExtraction.csv).not.toContain('zero-presample');
  });

  it('无效 Predictor 在提取消费中同样阻断指标、拟合和未来预测字段', () => {
    const valid = timeSeriesResult();
    const invalid = {
      ...valid,
      forecasts: [{ ...valid.forecasts[0]!, lower: valid.forecasts[0]!.upper + 1 }, ...valid.forecasts.slice(1)],
    } as TimeSeriesResult;
    const extraction = generateExtraction({
      result: simulationResult,
      workbookName: 'Predictor 报告测试模型',
      types: ['Predictor'],
      percentiles: [],
      predictorResult: invalid,
    });

    expect(extraction.csv).toContain('中文诊断');
    expect(extraction.csv).toContain('预测结果无效或已失效');
    expect(extraction.csv).not.toContain('预测指标');
    expect(extraction.csv).not.toContain('MAE');
    expect(extraction.csv).not.toContain('RMSE');
    const extractionRows = extraction.csv.split('\r\n').slice(1).filter(Boolean);
    expect(extractionRows.some((row) => row.split(',')[2] === '未来预测')).toBe(false);
  });
});
