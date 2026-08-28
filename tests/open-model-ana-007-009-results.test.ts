import { describe, expect, it } from 'vitest';
import { runBootstrap } from '../src/engine/bootstrap';
import { analyzeData, type DataAnalysisResult } from '../src/engine/dataAnalysis';
import { runSimulation } from '../src/engine/simulation';
import { buildHistogram, crystalBallPercentile, summarize } from '../src/engine/statistics';
import { runTwoDimensionalSimulation } from '../src/engine/twoDimensional';
import type { SimulationResult } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { extractAnalysisRangeTable } from '../src/model/rangeData';
import type { SheetCellMap } from '../src/types';

const workbook = workbooks[0]!;
const sheetCells: SheetCellMap = Object.fromEntries(workbook.sheets.map((sheet) => [
  sheet,
  sheet === workbook.activeSheet ? structuredClone(workbook.cells) : {},
]));
const runtime = buildRuntimeModel(workbook, workbook.cells);
const distributions = Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution]));

function simulationFixture(): SimulationResult {
  return runSimulation(runtime, 8, 20260821, 'monte-carlo', undefined, 'below', true);
}

function dataAnalysisFixture(): DataAnalysisResult {
  const table = extractAnalysisRangeTable(sheetCells, '需求影响模型!C5:C7', false);
  if (!table) throw new Error('测试区域无法读取。');
  return analyzeData({
    sourceWorkbookId: workbook.id,
    sourceWorkbookName: workbook.name,
    sheet: table.sheet,
    range: table.range,
    hasHeader: false,
    rowNumbers: table.rowNumbers,
    columns: table.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })),
  }, { binCount: 4, outlierFenceMultiplier: 1.5 });
}

function twoDimensionalFixture(): ReturnType<typeof runTwoDimensionalSimulation> {
  return runTwoDimensionalSimulation(runtime, {
    outerTrials: 2,
    innerTrials: 3,
    seed: 20260821,
    uncertaintyAssumptionIds: ['gjb-rc-a1'],
    variabilityAssumptionIds: ['gjb-rc-a2'],
  });
}

function baseSession() {
  return {
    sheetCells,
    objects: workbook.objects,
    assumptionDistributions: distributions,
    definedNames: [],
    mergedRanges: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, []])),
    activeSheet: workbook.activeSheet,
  };
}

function createBootstrapDocument(simulation = simulationFixture()) {
  const bootstrap = runBootstrap(simulation, {
    sourceKind: 'forecast',
    sourceSeriesId: 'gjb-rc-f1',
    seed: 99,
    resamples: 12,
    sampleSize: simulation.forecasts['gjb-rc-f1']!.values.length,
    statistic: 'mean',
    confidenceLevel: 0.9,
  });
  return createOpenModelDocument(workbook, {
    ...baseSession(),
    simulationResult: simulation,
    bootstrapResult: bootstrap,
    bootstrapSourceResult: simulation,
  }, new Date('2026-08-21T00:00:00.000Z'));
}

function coherentlyTamperBootstrap(result: NonNullable<ReturnType<typeof createBootstrapDocument>['results']['bootstrap']>) {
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

describe('ANA-007/008/009 开放模型结果快照合同', () => {
  it('创建、序列化和解析三类真实结果，并保持嵌套结果深拷贝', () => {
    const simulation = simulationFixture();
    const bootstrap = runBootstrap(simulation, {
      sourceKind: 'forecast',
      sourceSeriesId: 'gjb-rc-f1',
      seed: 99,
      resamples: 12,
      sampleSize: simulation.forecasts['gjb-rc-f1']!.values.length,
      statistic: 'mean',
      confidenceLevel: 0.9,
    });
    const dataAnalysis = dataAnalysisFixture();
    const twoDimensional = twoDimensionalFixture();
    const document = createOpenModelDocument(workbook, {
      ...baseSession(),
      simulationResult: simulation,
      bootstrapResult: bootstrap,
      bootstrapSourceResult: simulation,
      dataAnalysisResult: dataAnalysis,
      twoDimensionalResult: twoDimensional,
    }, new Date('2026-08-21T00:00:00.000Z'));

    expect(document.results).toEqual(expect.objectContaining({
      simulation: expect.objectContaining({ runId: simulation.runId, modelHash: simulation.modelHash }),
      bootstrap: expect.objectContaining({ bootstrapRunId: bootstrap.bootstrapRunId, sourceRunId: simulation.runId, resultVersion: 'bootstrap-1.0.0' }),
      dataAnalysis: expect.objectContaining({ analysisRunId: dataAnalysis.analysisRunId, sourceHash: dataAnalysis.sourceHash, randomness: 'none' }),
      twoDimensional: expect.objectContaining({ runId: twoDimensional.runId, modelHash: twoDimensional.modelHash, resultVersion: '2d-1.0.0' }),
    }));
    expect(document.results.bootstrap).not.toBe(bootstrap);
    expect(document.results.bootstrap?.values).not.toBe(bootstrap.values);
    expect(document.results.bootstrap?.source).not.toBe(bootstrap.source);
    expect(document.results.bootstrap?.source.trialIndexes).not.toBe(bootstrap.source.trialIndexes);
    expect(document.results.bootstrap?.sourceRunConfiguration).not.toBe(bootstrap.sourceRunConfiguration);
    expect(document.results.bootstrap?.configuration).not.toBe(bootstrap.configuration);
    expect(document.results.bootstrap?.confidenceInterval).not.toBe(bootstrap.confidenceInterval);
    expect(document.results.bootstrap?.statistics).not.toBe(bootstrap.statistics);
    expect(document.results.bootstrap?.histogram).not.toBe(bootstrap.histogram);
    expect(document.results.dataAnalysis).not.toBe(dataAnalysis);
    expect(document.results.dataAnalysis?.columns).not.toBe(dataAnalysis.columns);
    expect(document.results.dataAnalysis?.columns[0]).not.toBe(dataAnalysis.columns[0]);
    expect(document.results.dataAnalysis?.columns[0]?.statistics).not.toBe(dataAnalysis.columns[0]?.statistics);
    expect(document.results.dataAnalysis?.columns[0]?.statistics.percentiles).not.toBe(dataAnalysis.columns[0]?.statistics.percentiles);
    expect(document.results.dataAnalysis?.columns[0]?.histogram).not.toBe(dataAnalysis.columns[0]?.histogram);
    expect(document.results.dataAnalysis?.columns[0]?.outliers).not.toBe(dataAnalysis.columns[0]?.outliers);
    expect(document.results.dataAnalysis?.columns[0]?.outliers.rowNumbers).not.toBe(dataAnalysis.columns[0]?.outliers.rowNumbers);
    expect(document.results.dataAnalysis?.correlations).not.toBe(dataAnalysis.correlations);
    expect(document.results.dataAnalysis?.configuration).not.toBe(dataAnalysis.configuration);
    expect(document.results.twoDimensional).not.toBe(twoDimensional);
    expect(document.results.twoDimensional?.forecasts['gjb-rc-f1']).not.toBe(twoDimensional.forecasts['gjb-rc-f1']);
    expect(document.results.twoDimensional?.perOuter).not.toBe(twoDimensional.perOuter);
    expect(document.results.twoDimensional?.perOuter?.[0]?.forecasts['gjb-rc-f1']).not.toBe(twoDimensional.perOuter?.[0]?.forecasts['gjb-rc-f1']);

    document.results.bootstrap!.values[0] = document.results.bootstrap!.values[0]! + 1;
    document.results.dataAnalysis!.columns[0]!.name = '已隔离';
    document.results.twoDimensional!.forecasts['gjb-rc-f1']!.values[0] += 1;
    expect(document.results.bootstrap!.values[0]).not.toBe(bootstrap.values[0]);
    expect(dataAnalysis.columns[0]!.name).not.toBe('已隔离');
    expect(twoDimensional.forecasts['gjb-rc-f1']!.values[0]).not.toBe(document.results.twoDimensional!.forecasts['gjb-rc-f1']!.values[0]);

    const restored = parseOpenModelDocument(JSON.stringify(createBootstrapDocument(simulation)));
    expect(restored.results.bootstrap?.sourceRunId).toBe(simulation.runId);
    expect(restored.results.bootstrap?.sourceRunConfiguration).toEqual(simulation.runConfiguration);
    expect(restored.results.bootstrap?.values).toHaveLength(12);
  });

  it('要求 Bootstrap 与同一份完整仿真共同保存，并拒绝来源谱系错位', () => {
    const simulation = simulationFixture();
    const bootstrap = runBootstrap(simulation, {
      sourceKind: 'forecast', sourceSeriesId: 'gjb-rc-f1', seed: 99, resamples: 12,
      sampleSize: simulation.forecasts['gjb-rc-f1']!.values.length, statistic: 'mean', confidenceLevel: 0.9,
    });
    expect(() => createOpenModelDocument(workbook, { ...baseSession(), bootstrapResult: bootstrap }))
      .toThrow('Bootstrap 结果快照缺少来源仿真结果，无法确认运行谱系。');

    const document = createBootstrapDocument(simulation);
    const invalid = structuredClone(document);
    invalid.results.bootstrap!.sourceRunId = 'run-0000000000000000-zzzz';
    expect(() => parseOpenModelDocument(JSON.stringify(invalid))).toThrow(/Bootstrap 快照来源运行谱系与仿真结果不一致/);

    const nonFinite = structuredClone(document);
    (nonFinite.results.bootstrap!.values as unknown[])[0] = 'not-a-number';
    expect(() => parseOpenModelDocument(JSON.stringify(nonFinite))).toThrow(/Bootstrap 快照 values 必须是完整的有限数值序列/);

    const incomplete = structuredClone(document);
    incomplete.results.bootstrap!.completedResamples -= 1;
    incomplete.results.bootstrap!.values.pop();
    expect(() => parseOpenModelDocument(JSON.stringify(incomplete))).toThrow(/Bootstrap 快照 completedResamples 与配置不一致/);
  });

  it('拒绝统计、直方图和置信区间已同步重算但不再匹配固定种子重采样序列的 Bootstrap 快照', () => {
    const document = createBootstrapDocument();
    const tampered = structuredClone(document);
    coherentlyTamperBootstrap(tampered.results.bootstrap!);

    expect(() => parseOpenModelDocument(JSON.stringify(tampered)))
      .toThrow(/Bootstrap.*(?:固定种子|确定性重采样|重算结果).*不一致/);
  });

  it('数据分析从当前工作表区域重算，源单元格变化或伪造哈希时拒绝快照', () => {
    const analysis = dataAnalysisFixture();
    const document = createOpenModelDocument(workbook, { ...baseSession(), dataAnalysisResult: analysis });
    const changed = structuredClone(document);
    changed.workbook.sheetCells['需求影响模型']!.C5 = { value: 0.2, kind: 'assumption' };
    expect(() => parseOpenModelDocument(JSON.stringify(changed))).toThrow(/数据分析快照与当前工作表区域重算结果不一致/);

    const invalid = structuredClone(document);
    invalid.results.dataAnalysis!.sourceHash = 'fnv1a64:0000000000000000';
    expect(() => parseOpenModelDocument(JSON.stringify(invalid))).toThrow(/数据分析快照与当前工作表区域重算结果不一致/);

    const wrongRandomness = structuredClone(document);
    (wrongRandomness.results.dataAnalysis as { randomness: string }).randomness = 'monte-carlo';
    expect(() => parseOpenModelDocument(JSON.stringify(wrongRandomness))).toThrow(/数据分析快照必须声明 randomness=none/);

    const alternateCells = structuredClone(sheetCells);
    alternateCells['需求影响模型']!.C5 = { value: 0.2, kind: 'assumption' };
    const alternateTable = extractAnalysisRangeTable(alternateCells, '需求影响模型!C5:C7', false);
    if (!alternateTable) throw new Error('篡改测试区域无法读取。');
    const coherentlyTampered = structuredClone(document);
    coherentlyTampered.results.dataAnalysis = analyzeData({
      sourceWorkbookId: workbook.id,
      sourceWorkbookName: workbook.name,
      sheet: alternateTable.sheet,
      range: alternateTable.range,
      hasHeader: false,
      rowNumbers: alternateTable.rowNumbers,
      columns: alternateTable.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })),
    }, { binCount: 4, outlierFenceMultiplier: 1.5 });
    expect(() => parseOpenModelDocument(JSON.stringify(coherentlyTampered)))
      .toThrow(/数据分析快照与当前工作表区域重算结果不一致/);
  });

  it('二维仿真绑定当前模型哈希、完整分组和全局索引，源变化或索引错位时拒绝快照', () => {
    const result = twoDimensionalFixture();
    const document = createOpenModelDocument(workbook, { ...baseSession(), twoDimensionalResult: result });
    const invalidIndex = structuredClone(document);
    invalidIndex.results.twoDimensional!.forecasts['gjb-rc-f1']!.trialIndexes = [0, 0, 2, 3, 4, 5];
    expect(() => parseOpenModelDocument(JSON.stringify(invalidIndex))).toThrow(/二维仿真快照预测“gjb-rc-f1”内层全局索引无效/);

    const changedWorkbook = structuredClone(document);
    changedWorkbook.workbook.sheetCells['需求影响模型']!.C6 = { value: 0.3, kind: 'assumption' };
    expect(() => parseOpenModelDocument(JSON.stringify(changedWorkbook))).toThrow(/二维仿真快照 modelHash 与文档模型对象、分布和工作簿来源不一致/);

    const incomplete = structuredClone(document);
    incomplete.results.twoDimensional!.calculationErrors = 1;
    expect(() => parseOpenModelDocument(JSON.stringify(incomplete))).toThrow(/未完整、无错误完成的二维仿真不得保存为快照/);
  });

  it('拒绝统计与分箱自洽、但不再由各外层内层样本均值派生的二维快照', () => {
    const result = twoDimensionalFixture();
    const document = createOpenModelDocument(workbook, { ...baseSession(), twoDimensionalResult: result });
    const tampered = structuredClone(document);
    const series = tampered.results.twoDimensional!.forecasts['gjb-rc-f1']!;
    series.outerValues[0] += 1;
    series.outerStatistics = summarize(series.outerValues);
    series.outerHistogram = buildHistogram(series.outerValues);

    expect(() => parseOpenModelDocument(JSON.stringify(tampered)))
      .toThrow(/二维仿真快照预测“gjb-rc-f1”外层均值.*内层样本|二维仿真快照预测“gjb-rc-f1”外层聚合/);
  });

  it('严格核验存在的 perOuter，同时时允许缺少新增审计字段的旧二维快照', () => {
    const result = twoDimensionalFixture();
    const document = createOpenModelDocument(workbook, { ...baseSession(), twoDimensionalResult: result });
    const tampered = structuredClone(document);
    tampered.results.twoDimensional!.perOuter![0]!.forecasts['gjb-rc-f1']!.values[0] += 1;
    expect(() => parseOpenModelDocument(JSON.stringify(tampered)))
      .toThrow(/perOuter\[0\].*gjb-rc-f1.*values 必须与扁平序列/);

    const legacy = structuredClone(document);
    delete legacy.results.twoDimensional!.perOuter;
    const restored = parseOpenModelDocument(JSON.stringify(legacy));
    expect(restored.results.twoDimensional?.perOuter).toBeUndefined();
    expect(restored.results.twoDimensional?.runId).toBe(result.runId);
  });

  it('旧 1.3.0 模型迁移时不恢复三类未兼容旧结果', () => {
    const document = createBootstrapDocument();
    const legacy = structuredClone(document);
    legacy.schemaVersion = '1.3.0';
    legacy.results = {
      bootstrap: document.results.bootstrap,
      dataAnalysis: dataAnalysisFixture(),
      twoDimensional: twoDimensionalFixture(),
    };
    const restored = parseOpenModelDocument(JSON.stringify(legacy));
    expect(restored.schemaVersion).toBe('1.4.0');
    expect(restored.results).toEqual({});
  });
});
