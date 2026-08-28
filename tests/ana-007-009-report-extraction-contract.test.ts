import { describe, expect, it } from 'vitest';
import { runBootstrap, type BootstrapResult } from '../src/engine/bootstrap';
import { analyzeData, type DataAnalysisDataset, type DataAnalysisResult } from '../src/engine/dataAnalysis';
import { runSimulation } from '../src/engine/simulation';
import { buildHistogram, crystalBallPercentile, summarize } from '../src/engine/statistics';
import { runTwoDimensionalSimulation, type TwoDimensionalSimulationResult } from '../src/engine/twoDimensional';
import { analyzeTornado, type TornadoAnalysisResult } from '../src/engine/tornado';
import type { SimulationResult } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { extractAnalysisRangeTable } from '../src/model/rangeData';
import type { SheetCellMap } from '../src/types';
import { generateExtraction } from '../src/report/extractionGenerator';
import { buildReportRows, generateReport } from '../src/report/reportGenerator';

const workbook = workbooks[0]!;
const sheetCells: SheetCellMap = Object.fromEntries(workbook.sheets.map((sheet) => [
  sheet,
  sheet === workbook.activeSheet ? structuredClone(workbook.cells) : {},
]));
const runtime = buildRuntimeModel(workbook, workbook.cells);

function simulationFixture(): SimulationResult {
  return runSimulation(runtime, 8, 20260821, 'monte-carlo', undefined, 'below', true);
}

function bootstrapFixture(simulation: SimulationResult): BootstrapResult {
  return runBootstrap(simulation, {
    sourceKind: 'forecast',
    sourceSeriesId: 'gjb-rc-f1',
    seed: 99,
    resamples: 12,
    sampleSize: simulation.forecasts['gjb-rc-f1']!.values.length,
    statistic: 'mean',
    confidenceLevel: 0.9,
  });
}

function coherentlyTamperBootstrap(result: BootstrapResult) {
  result.values[0] += 0.25;
  result.statistics = summarize(result.values);
  result.histogram = buildHistogram(result.values, 18);
  result.bootstrapMean = result.statistics.mean;
  result.bias = result.bootstrapMean - result.observedStatistic;
  result.standardError = result.statistics.standardDeviation!;
  const sorted = [...result.values].sort((left, right) => left - right);
  const tail = (1 - result.configuration.confidenceLevel) / 2;
  result.confidenceInterval = {
    level: result.configuration.confidenceLevel,
    method: 'percentile',
    lower: crystalBallPercentile(sorted, tail),
    upper: crystalBallPercentile(sorted, 1 - tail),
  };
}

function dataAnalysisDatasetFixture(): DataAnalysisDataset {
  const table = extractAnalysisRangeTable(sheetCells, '需求影响模型!C5:C7', false);
  if (!table) throw new Error('测试区域无法读取。');
  return {
    sourceWorkbookId: workbook.id,
    sourceWorkbookName: workbook.name,
    sheet: table.sheet,
    range: table.range,
    hasHeader: false,
    rowNumbers: table.rowNumbers,
    columns: table.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })),
  };
}

function dataAnalysisFixture(): DataAnalysisResult {
  return analyzeData(dataAnalysisDatasetFixture(), { binCount: 4, outlierFenceMultiplier: 1.5 });
}

function twoDimensionalFixture(): TwoDimensionalSimulationResult {
  return runTwoDimensionalSimulation(runtime, {
    outerTrials: 2,
    innerTrials: 3,
    seed: 20260821,
    uncertaintyAssumptionIds: ['gjb-rc-a1'],
    variabilityAssumptionIds: ['gjb-rc-a2'],
  });
}

function tornadoFixture(simulation: SimulationResult): TornadoAnalysisResult {
  return analyzeTornado(simulation, {
    targetForecastId: 'gjb-rc-f1',
    lowPercentile: 0.25,
    highPercentile: 0.75,
  });
}

function analysisReportInput(
  simulation: SimulationResult,
  bootstrap: BootstrapResult | undefined,
  dataAnalysis: DataAnalysisResult | undefined,
  twoDimensional: TwoDimensionalSimulationResult | undefined,
  sections: readonly string[],
) {
  return {
    result: simulation,
    workbookName: workbook.name,
    reportType: 'Custom',
    sections,
    bootstrapResult: bootstrap,
    dataAnalysisResult: dataAnalysis,
    dataAnalysisDataset: dataAnalysis ? dataAnalysisDatasetFixture() : undefined,
    twoDimensionalResult: twoDimensional,
  } as const;
}

describe('ANA-007/008/009 报告与提取消费合同', () => {
  it('有效 Bootstrap、数据分析和二维结果输出真实统计字段与独立谱系', () => {
    const simulation = simulationFixture();
    const bootstrap = bootstrapFixture(simulation);
    const dataAnalysis = dataAnalysisFixture();
    const twoDimensional = twoDimensionalFixture();
    const report = generateReport(analysisReportInput(
      simulation,
      bootstrap,
      dataAnalysis,
      twoDimensional,
      ['Bootstrap', 'Data Analysis', 'Two-dimensional simulation'],
    ));
    const extraction = generateExtraction({
      ...analysisReportInput(simulation, bootstrap, dataAnalysis, twoDimensional, []),
      types: ['Bootstrap', 'Data Analysis', 'Two-dimensional simulation'],
      percentiles: [],
    });

    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'bootstrapRunId', bootstrap.bootstrapRunId]);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'sourceRunId', simulation.runId]);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'modelHash', simulation.modelHash]);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'resultVersion', 'bootstrap-1.0.0']);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'configuration', JSON.stringify(bootstrap.configuration)]);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'completedResamples', String(bootstrap.completedResamples)]);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'failedResamples', '0']);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'observedStatistic', expect.any(String)]);
    expect(report.rows).toContainEqual(['自助法', bootstrap.source.name, 'confidenceInterval', JSON.stringify(bootstrap.confidenceInterval)]);
    expect(report.rows).toContainEqual(['数据分析', dataAnalysis.range, 'analysisRunId', dataAnalysis.analysisRunId]);
    expect(report.rows).toContainEqual(['数据分析', dataAnalysis.range, 'sourceHash', dataAnalysis.sourceHash]);
    expect(report.rows).toContainEqual(['数据分析', dataAnalysis.columns[0]!.name, 'statistics', JSON.stringify(dataAnalysis.columns[0]!.statistics)]);
    expect(report.rows).toContainEqual(['二维仿真', '二维仿真', 'runId', twoDimensional.runId]);
    expect(report.rows).toContainEqual(['二维仿真', `${twoDimensional.forecasts['gjb-rc-f1']!.name} · 内层`, 'trialIndexes', JSON.stringify(twoDimensional.forecasts['gjb-rc-f1']!.trialIndexes)]);
    expect(report.csv).toContain(bootstrap.bootstrapRunId);
    expect(report.csv).toContain(dataAnalysis.sourceHash);
    expect(report.csv).toContain(twoDimensional.runId);
    expect(extraction.csv).toContain(`自助法,${bootstrap.source.name},observedStatistic`);
    expect(extraction.csv).toContain(`数据分析,${dataAnalysis.range},analysisRunId`);
    expect(extraction.csv).toContain(`二维仿真,二维仿真,runId`);
    expect(extraction.csv).toContain(`${twoDimensional.forecasts['gjb-rc-f1']!.name} · 外层均值,statistics`);
  });

  it('App 报告/提取入口使用的中文/大小写别名仍消费数据分析和二维结果', () => {
    const simulation = simulationFixture();
    const bootstrap = bootstrapFixture(simulation);
    const dataAnalysis = dataAnalysisFixture();
    const twoDimensional = twoDimensionalFixture();
    const report = generateReport(analysisReportInput(
      simulation,
      bootstrap,
      dataAnalysis,
      twoDimensional,
      ['Bootstrap', 'Data analysis', 'Two-dimensional simulation'],
    ));
    const extraction = generateExtraction({
      ...analysisReportInput(simulation, bootstrap, dataAnalysis, twoDimensional, []),
      types: ['Bootstrap', 'Data analysis', 'Two-dimensional simulation'],
      percentiles: [],
    });

    expect(report.rows).toContainEqual(['数据分析', dataAnalysis.range, 'analysisRunId', dataAnalysis.analysisRunId]);
    expect(extraction.csv).toContain(`数据分析,${dataAnalysis.range},analysisRunId`);
    expect(extraction.csv).toContain(`二维仿真,二维仿真,runId`);
  });

  it('运行中、失败或来源变化的 Bootstrap 只保留中文诊断，不输出伪造统计量或分箱', () => {
    const simulation = simulationFixture();
    const valid = bootstrapFixture(simulation);
    const cases: Array<[string, BootstrapResult | undefined, string]> = [
      ['运行中', undefined, '没有可用于生成自助法报告的结果'],
      ['失败', { ...valid, failedResamples: 1 }, 'Bootstrap 重采样值不完整或包含非有限值'],
      ['取消或不完整', { ...valid, completedResamples: valid.completedResamples - 1, values: valid.values.slice(0, -1) }, 'Bootstrap 重采样值不完整或包含非有限值'],
      ['来源变化', { ...valid, sourceRunId: 'run-0000000000000000-0001' }, '结果来源运行谱系与当前仿真不一致'],
    ];

    for (const [label, result, diagnostic] of cases) {
      const reportRows = buildReportRows(analysisReportInput(simulation, result, undefined, undefined, ['Bootstrap']));
      const reportAnalysisRows = reportRows.filter(([section]) => section === '自助法');
      expect(reportAnalysisRows, label).toHaveLength(1);
      expect(reportAnalysisRows[0]![2], label).toBe('中文诊断');
      expect(reportAnalysisRows[0]![3], label).toContain(diagnostic);
      expect(reportAnalysisRows.some((row) => ['observedStatistic', 'bootstrapMean', 'standardError', 'statistics'].includes(row[2])), label).toBe(false);

      const extraction = generateExtraction({
        ...analysisReportInput(simulation, result, undefined, undefined, []),
        types: ['Bootstrap'],
        percentiles: [],
      });
      expect(extraction.csv, label).toContain('中文诊断');
      expect(extraction.csv, label).not.toContain('observedStatistic');
      expect(extraction.csv, label).not.toContain('bootstrapMean');
      expect(extraction.csv, label).not.toContain('分箱 1');
    }
  });

  it('拒绝内部统计完全自洽但不再来自固定种子真实重采样序列的 Bootstrap 报告与提取', () => {
    const simulation = simulationFixture();
    const tampered = structuredClone(bootstrapFixture(simulation));
    coherentlyTamperBootstrap(tampered);

    const reportRows = buildReportRows(analysisReportInput(simulation, tampered, undefined, undefined, ['Bootstrap']));
    const rows = reportRows.filter(([section]) => section === '自助法');
    expect(rows).toHaveLength(1);
    expect(rows[0]![2]).toBe('中文诊断');
    expect(rows[0]![3]).toMatch(/固定种子|确定性重采样|重算结果/);
    expect(rows.some((row) => ['observedStatistic', 'bootstrapMean', 'statistics'].includes(row[2]) || row[2].startsWith('分箱'))).toBe(false);

    const extraction = generateExtraction({
      ...analysisReportInput(simulation, tampered, undefined, undefined, []),
      types: ['Bootstrap'],
      percentiles: [],
    });
    expect(extraction.csv).toContain('中文诊断');
    expect(extraction.csv).not.toContain('bootstrapMean');
    expect(extraction.csv).not.toContain('分箱 1');
  });

  it('无效数据分析和二维结果只保留中文门禁诊断，不输出统计或图形分箱', () => {
    const simulation = simulationFixture();
    const validData = dataAnalysisFixture();
    const validTwoDimensional = twoDimensionalFixture();
    const invalidData = { ...validData, randomness: 'monte-carlo' } as DataAnalysisResult;
    const invalidTwoDimensional = { ...validTwoDimensional, calculationErrors: 1 };

    const report = generateReport(analysisReportInput(
      simulation,
      undefined,
      invalidData,
      invalidTwoDimensional,
      ['Data Analysis', 'Two-dimensional simulation'],
    ));
    const analysisRows = report.rows.filter(([section]) => section === '数据分析');
    const twoDimensionalRows = report.rows.filter(([section]) => section === '二维仿真');
    expect(analysisRows).toHaveLength(1);
    expect(analysisRows[0]![2]).toBe('中文诊断');
    expect(analysisRows[0]![3]).toContain('数据分析来源或无随机性谱系字段无效');
    expect(twoDimensionalRows).toHaveLength(1);
    expect(twoDimensionalRows[0]![2]).toBe('中文诊断');
    expect(twoDimensionalRows[0]![3]).toContain('二维仿真未完整且无错误完成');
    expect(twoDimensionalRows.some((row) => row[2] === 'statistics' || row[2].startsWith('分箱'))).toBe(false);

    const extraction = generateExtraction({
      ...analysisReportInput(simulation, undefined, invalidData, invalidTwoDimensional, []),
      types: ['Data Analysis', 'Two-dimensional simulation'],
      percentiles: [],
    });
    expect(extraction.csv).toContain('数据分析');
    expect(extraction.csv).toContain('二维仿真');
    expect(extraction.csv).toContain('不会导出伪造统计数值');
    expect(extraction.csv).not.toContain('analysisRunId');
    expect(extraction.csv).not.toContain('trialIndexes');
  });

  it('数据分析即使统计、异常值、相关与直方图整体自洽，只要脱离当前区域源数据仍禁止报告和提取', () => {
    const simulation = simulationFixture();
    const alternateDataset = structuredClone(dataAnalysisDatasetFixture());
    alternateDataset.columns[0]!.values[0] = 0.2;
    const tampered = analyzeData(alternateDataset, { binCount: 4, outlierFenceMultiplier: 1.5 });

    const report = generateReport(analysisReportInput(
      simulation,
      undefined,
      tampered,
      undefined,
      ['Data Analysis'],
    ));
    const rows = report.rows.filter(([section]) => section === '数据分析');
    expect(rows).toHaveLength(1);
    expect(rows[0]![2]).toBe('中文诊断');
    expect(rows[0]![3]).toMatch(/确定性重算|当前源数据|来源哈希/);
    expect(rows.some((row) => row[2] === 'analysisRunId' || row[2] === 'statistics' || row[2].startsWith('分箱'))).toBe(false);

    const extraction = generateExtraction({
      ...analysisReportInput(simulation, undefined, tampered, undefined, []),
      types: ['Data Analysis'],
      percentiles: [],
    });
    expect(extraction.csv).toContain('中文诊断');
    expect(extraction.csv).toMatch(/确定性重算|当前源数据|来源哈希/);
    expect(extraction.csv).not.toContain('analysisRunId');
    expect(extraction.csv).not.toContain('分箱 1');
  });

  it('二维外层均值即使重算统计与分箱保持内部自洽，只要脱离内层样本来源就禁止报告和提取', () => {
    const simulation = simulationFixture();
    const tampered = structuredClone(twoDimensionalFixture());
    const series = tampered.forecasts['gjb-rc-f1']!;
    series.outerValues[0] += 1;
    series.outerStatistics = summarize(series.outerValues);
    series.outerHistogram = buildHistogram(series.outerValues);

    const report = generateReport(analysisReportInput(
      simulation,
      undefined,
      undefined,
      tampered,
      ['Two-dimensional simulation'],
    ));
    const rows = report.rows.filter(([section]) => section === '二维仿真');
    expect(rows).toHaveLength(1);
    expect(rows[0]![2]).toBe('中文诊断');
    expect(rows[0]![3]).toMatch(/外层均值.*内层样本|外层聚合/);
    expect(rows.some((row) => row[2] === 'statistics' || row[2].startsWith('分箱'))).toBe(false);

    const extraction = generateExtraction({
      ...analysisReportInput(simulation, undefined, undefined, tampered, []),
      types: ['Two-dimensional simulation'],
      percentiles: [],
    });
    expect(extraction.csv).toContain('中文诊断');
    expect(extraction.csv).not.toContain('outerTrialIndexes');
    expect(extraction.csv).not.toContain('statistics');
  });

  it('perOuter 一旦存在就必须与扁平内层值同源，否则报告和提取只输出诊断', () => {
    const simulation = simulationFixture();
    const tampered = structuredClone(twoDimensionalFixture());
    tampered.perOuter![0]!.forecasts['gjb-rc-f1']!.trialIndexes[0] = 1;

    const report = generateReport(analysisReportInput(
      simulation,
      undefined,
      undefined,
      tampered,
      ['Two-dimensional simulation'],
    ));
    const rows = report.rows.filter(([section]) => section === '二维仿真');
    expect(rows).toHaveLength(1);
    expect(rows[0]![2]).toBe('中文诊断');
    expect(rows[0]![3]).toMatch(/perOuter|逐外层/);
    expect(rows.some((row) => row[2] === 'statistics' || row[2].startsWith('分箱'))).toBe(false);

    const extraction = generateExtraction({
      ...analysisReportInput(simulation, undefined, undefined, tampered, []),
      types: ['Two-dimensional simulation'],
      percentiles: [],
    });
    expect(extraction.csv).toContain('中文诊断');
    expect(extraction.csv).not.toContain('outerTrialIndexes');
    expect(extraction.csv).not.toContain('statistics');
  });

  it('有效 Tornado 报告和提取保留影响、分位试验对及完整谱系', () => {
    const simulation = simulationFixture();
    const tornado = tornadoFixture(simulation);
    const reportWithTornado = generateReport({
      ...analysisReportInput(simulation, undefined, undefined, undefined, ['Tornado analysis']),
      tornadoResult: tornado,
    });
    const extraction = generateExtraction({
      ...analysisReportInput(simulation, undefined, undefined, undefined, []),
      types: ['Tornado analysis'],
      percentiles: [],
      tornadoResult: tornado,
    });

    const reportRows = reportWithTornado.rows.filter(([section]) => section === '龙卷风分析');
    expect(reportRows.some(([section, name, field, value]) => section === '龙卷风分析' && name === tornado.target.name && field === 'analysisRunId' && value === tornado.analysisRunId)).toBe(true);
    expect(reportRows.some(([section, , field, value]) => section === '龙卷风分析' && field === 'impact' && value.includes('lowTrials') && value.includes('highTrials'))).toBe(true);
    expect(reportRows.some(([, , field]) => field === '中文诊断')).toBe(false);
    expect(extraction.csv).toContain(`龙卷风分析,${tornado.target.name},analysisRunId`);
    expect(extraction.csv).toContain('lowTrials');
    expect(extraction.csv).toContain('highTrials');
    expect(extraction.csv).toContain('产品自主结果边界');
  });

  it('Tornado 来源谱系失效时报告和提取只保留中文诊断，不输出影响明细', () => {
    const simulation = simulationFixture();
    const tornado = tornadoFixture(simulation);
    const invalid = { ...tornado, sourceRunId: 'run-0000000000000000-0001' };
    const report = generateReport({
      ...analysisReportInput(simulation, undefined, undefined, undefined, ['龙卷风分析']),
      tornadoResult: invalid,
    });
    const extraction = generateExtraction({
      ...analysisReportInput(simulation, undefined, undefined, undefined, []),
      types: ['龙卷风分析'],
      percentiles: [],
      tornadoResult: invalid,
    });
    const reportRows = report.rows.filter(([section]) => section === '龙卷风分析');
    expect(reportRows).toHaveLength(1);
    expect(reportRows[0]?.[2]).toBe('中文诊断');
    expect(reportRows[0]?.[3]).toContain('结果与当前仿真结果谱系不一致');
    expect(reportRows.some(([, , field]) => field === 'impact')).toBe(false);
    expect(extraction.csv).toContain('中文诊断');
    expect(extraction.csv).toContain('不会导出伪造影响值');
    expect(extraction.csv).not.toContain('lowTrials');
  });
});
