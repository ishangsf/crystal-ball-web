import { describe, expect, it } from 'vitest';
import type { DecisionTableRunResult } from '../src/engine/decisionTable';
import type { ScenarioAnalysisResult } from '../src/engine/scenarios';
import { summarize } from '../src/engine/statistics';
import type { PredictorResult } from '../src/engine/timeSeries';
import type { TornadoAnalysisResult } from '../src/engine/tornado';
import type { SimulationResult } from '../src/engine/types';
import {
  buildCorrelationMatrixSheetCells,
  buildDecisionTableSheetCells,
  buildExtractionSheetCells,
  buildForecastAutoExtractCells,
  buildPredictorSheetCells,
  buildReportSheetCells,
  buildScenarioSheetCells,
  buildTornadoSheetCells,
  computeCapabilityMetrics,
  defaultForecastPreferences,
  evaluateForecastPrecisionReached,
  filterForecastValues,
  formatOracleCellComment,
  parseCustomDecisionValues,
  parseOracleCellAddress,
  validateOracleSheetName,
} from '../src/model/worksheetWriter';
import type { ModelObject, SheetCellMap } from '../src/types';

const sampleAssumptions: ModelObject[] = [
  { id: 'a1', kind: 'assumption', name: '需求波动', sheet: 'Sheet1', address: 'C5' },
  { id: 'a2', kind: 'assumption', name: '成本弹性', sheet: 'Sheet1', address: 'C6' },
];

const sampleDecisions: ModelObject[] = [
  { id: 'd1', kind: 'decision', name: '产量', sheet: 'Sheet1', address: 'C7', decisionDomain: { lower: 10, upper: 50, step: 5, type: 'discrete' } },
  { id: 'd2', kind: 'decision', name: '方案档位', sheet: 'Sheet1', address: 'C8', decisionDomain: { lower: 100, upper: 400, type: 'custom', customValues: [100, 200, 400] } },
];

const sampleForecasts: ModelObject[] = [
  {
    id: 'f1',
    kind: 'forecast',
    name: '总利润',
    sheet: 'Sheet1',
    address: 'C10',
    unit: '万元',
    forecastSpecs: { lsl: 80, usl: 120, target: 100 },
  },
];

function makeSimulationResult(values: number[] = [85, 92, 98, 100, 101, 103, 108, 115, 119, 125]): SimulationResult {
  const a1Values = values.map((v, i) => v * 0.6 + i);
  const a2Values = values.map((v, i) => 50 - v * 0.2 + i * 0.5);
  return {
    modelId: 'm1',
    modelName: '示例模型',
    modelVersion: '1.0',
    modelHash: 'hash-1',
    resultVersion: '1.0',
    engineVersion: '0.2.0',
    runId: 'run-1',
    createdAt: '2026-12-25T00:00:00Z',
    seed: 999,
    samplingMethod: 'Monte Carlo',
    percentileDirection: 'below',
    requestedTrials: values.length,
    completedTrials: values.length,
    calculationErrors: 0,
    forecasts: {
      f1: { id: 'f1', name: '总利润', kind: 'forecast', values, statistics: summarize(values) },
    },
    assumptions: {
      a1: { id: 'a1', name: '需求波动', kind: 'assumption', values: a1Values, statistics: summarize(a1Values) },
      a2: { id: 'a2', name: '成本弹性', kind: 'assumption', values: a2Values, statistics: summarize(a2Values) },
    },
  };
}

describe('worksheetWriter pure helpers', () => {
  it('validateOracleSheetName enforces length 1..31 and forbidden Excel characters', () => {
    expect(validateOracleSheetName('报表')).toBeNull();
    expect(validateOracleSheetName('Report_2026')).toBeNull();
    expect(validateOracleSheetName('')).toMatch(/1 到 31/);
    expect(validateOracleSheetName('   ')).toMatch(/1 到 31/);
    expect(validateOracleSheetName('a'.repeat(32))).toMatch(/1 到 31/);
    for (const bad of ['a:b', 'a\\b', 'a/b', 'a?b', 'a*b', 'a[b', 'a]b']) {
      expect(validateOracleSheetName(bad)).toMatch(/不可包含字符/);
    }
  });

  it('parseOracleCellAddress parses valid A1 notations and rejects invalid addresses', () => {
    expect(parseOracleCellAddress('A1')).toEqual({ col: 0, row: 0, normalized: 'A1' });
    expect(parseOracleCellAddress('$C$10')).toEqual({ col: 2, row: 9, normalized: 'C10' });
    expect(parseOracleCellAddress('AA5')).toEqual({ col: 26, row: 4, normalized: 'AA5' });
    expect(parseOracleCellAddress('0')).toBeNull();
    expect(parseOracleCellAddress('A0')).toBeNull();
    expect(parseOracleCellAddress('ZZZ1')).toBeNull();
    expect(parseOracleCellAddress('')).toBeNull();
  });

  it('formatOracleCellComment formats assumption, decision, and forecast comments accurately', () => {
    const asmComment = formatOracleCellComment(sampleAssumptions[0]!, {
      type: 'normal',
      mean: 100,
      stdDev: 10,
      truncation: { lower: 80, upper: 120 },
    });
    expect(asmComment).toContain('假设: 需求波动');
    expect(asmComment).toContain('分布 = normal');
    expect(asmComment).toContain('截断 = [80, 120]');

    expect(formatOracleCellComment({ id: 'dc', kind: 'decision', name: '连续决策', sheet: 'Sheet1', address: 'B1', decisionDomain: { lower: 0, upper: 10 } })).toContain('类型 = 连续');
    expect(formatOracleCellComment(sampleDecisions[0]!)).toContain('类型 = 离散');
    expect(formatOracleCellComment({ id: 'db', kind: 'decision', name: '是否执行', sheet: 'Sheet1', address: 'B2', decisionDomain: { lower: 0, upper: 1, step: 1, type: 'binary' } })).toContain('类型 = 二进制');
    expect(formatOracleCellComment({ id: 'dg', kind: 'decision', name: '类别变量', sheet: 'Sheet1', address: 'B3', decisionDomain: { lower: 1, upper: 3, step: 1, type: 'category' } })).toContain('类型 = 类别');
    const customComment = formatOracleCellComment(sampleDecisions[1]!);
    expect(customComment).toContain('类型 = 自定义');
    expect(customComment).toContain('值 = 100, 200, 400');

    const frcComment = formatOracleCellComment(sampleForecasts[0]!);
    expect(frcComment).toContain('预测: 总利润');
    expect(frcComment).toContain('单位 = 万元');
    expect(frcComment).toContain('LSL = 80');
    expect(frcComment).toContain('USL = 120');
    expect(frcComment).toContain('目标 = 100');
  });

  it('parseCustomDecisionValues parses comma lists, Chinese commas, and Univer ranges', () => {
    const sheets: SheetCellMap = {
      Sheet1: {
        A1: { value: 10 },
        A2: { value: 20 },
        A3: { value: 20 },
        A4: { value: 40 },
      },
    };
    expect(parseCustomDecisionValues('100, 200, 400', sheets, 'Sheet1').values).toEqual([100, 200, 400]);
    expect(parseCustomDecisionValues('100，200，200，300', sheets, 'Sheet1').values).toEqual([100, 200, 300]);
    expect(parseCustomDecisionValues('Sheet1!A1:A4', sheets, 'Sheet1')).toEqual({
      values: [10, 20, 40],
      sourceRange: 'Sheet1!A1:A4',
    });
    expect(parseCustomDecisionValues('A1:A4', sheets, 'Sheet1')).toEqual({
      values: [10, 20, 40],
      sourceRange: 'Sheet1!A1:A4',
    });
    expect(parseCustomDecisionValues('', sheets, 'Sheet1').error).toMatch(/不能为空/);
    expect(parseCustomDecisionValues('100', sheets, 'Sheet1').error).toMatch(/至少包含两个/);
    expect(parseCustomDecisionValues('100, abc', sheets, 'Sheet1').error).toMatch(/无效/);
  });

  it('filterForecastValues supports include, exclude, and disabled modes', () => {
    const values = [10, 20, 30, 40, 50];
    expect(filterForecastValues(values, { filterEnabled: false, filterMode: 'include', filterMin: 20, filterMax: 40 })).toEqual({
      values: [10, 20, 30, 40, 50],
      excludedCount: 0,
    });
    expect(filterForecastValues(values, { filterEnabled: true, filterMode: 'include', filterMin: 20, filterMax: 40 })).toEqual({
      values: [20, 30, 40],
      excludedCount: 2,
    });
    expect(filterForecastValues(values, { filterEnabled: true, filterMode: 'exclude', filterMin: 20, filterMax: 40 })).toEqual({
      values: [10, 50],
      excludedCount: 3,
    });
  });

  it('computeCapabilityMetrics computes Six Sigma metrics for two-sided and one-sided specs', () => {
    const values = [96, 98, 99, 100, 100, 101, 102, 104, 112, 88];
    const both = computeCapabilityMetrics(values, { lsl: 90, usl: 110, target: 100 });
    expect(both).toBeDefined();
    expect(both!.cp).toBeGreaterThan(0);
    expect(both!.cpk).toBeCloseTo(both!.cp!, 6);
    expect(both!.pp).toBeCloseTo(both!.cp!, 6);
    expect(both!.ppk).toBeCloseTo(both!.cpk!, 6);
    expect(both!.cpm).toBeGreaterThan(0);
    expect(both!.belowLslPct).toBeCloseTo(10, 6);
    expect(both!.aboveUslPct).toBeCloseTo(10, 6);
    expect(both!.withinSpecPct).toBeCloseTo(80, 6);
    expect(both!.dpmo).toBeCloseTo(200_000, 3);

    const upperOnly = computeCapabilityMetrics(values, { usl: 110 });
    expect(upperOnly?.cp).toBeUndefined();
    expect(upperOnly?.cpk).toBeGreaterThan(0);
    expect(upperOnly?.belowLslPct).toBeUndefined();
    expect(upperOnly?.aboveUslPct).toBeCloseTo(10, 6);

    const lowerOnly = computeCapabilityMetrics(values, { lsl: 90 });
    expect(lowerOnly?.cp).toBeUndefined();
    expect(lowerOnly?.cpk).toBeGreaterThan(0);
    expect(lowerOnly?.aboveUslPct).toBeUndefined();
    expect(lowerOnly?.belowLslPct).toBeCloseTo(10, 6);

    expect(computeCapabilityMetrics(values, {})).toBeUndefined();
  });

  it('evaluateForecastPrecisionReached checks minimum trial count and mean/stdDev limits', () => {
    const smallResult = makeSimulationResult([100, 101, 99, 100]);
    const forecastWithPrecision: ModelObject = {
      ...sampleForecasts[0]!,
      forecastPreferences: {
        ...defaultForecastPreferences(),
        precisionEnabled: true,
        precisionMean: true,
        precisionStdDev: false,
        precisionMode: 'percent',
        precisionValue: 5,
      },
    };
    expect(evaluateForecastPrecisionReached(smallResult, [forecastWithPrecision], 95)).toBe(false);

    const tightValues = Array.from({ length: 100 }, (_, i) => 100 + (i % 2 === 0 ? 0.5 : -0.5));
    const tightResult = makeSimulationResult(tightValues);
    expect(evaluateForecastPrecisionReached(tightResult, [forecastWithPrecision], 95)).toBe(true);

    const strictAbsForecast: ModelObject = {
      ...sampleForecasts[0]!,
      forecastPreferences: {
        ...defaultForecastPreferences(),
        precisionEnabled: true,
        precisionMean: false,
        precisionStdDev: true,
        precisionMode: 'absolute',
        precisionValue: 0.001,
      },
    };
    expect(evaluateForecastPrecisionReached(tightResult, [strictAbsForecast], 95)).toBe(false);
  });

  it('buildReportSheetCells generates styled summary, forecast, assumption, and decision sections', () => {
    const cells = buildReportSheetCells({
      workbookName: '演示工作簿',
      result: makeSimulationResult(),
      assumptions: sampleAssumptions,
      decisions: sampleDecisions,
      forecasts: sampleForecasts,
      distributions: { a1: { type: 'normal', mean: 100, stdDev: 10 } },
      sections: ['Model summary', 'Forecasts', 'Assumptions', 'Decision variables'],
      includeLocations: true,
      includeComments: true,
    });
    expect(cells.A1?.value).toBe('Crystal Ball 报表 — 演示工作簿');
    expect(cells.A1?.style?.bold).toBe(true);
    const values = Object.values(cells).map((c) => String(c.value));
    expect(values).toContain('模型摘要');
    expect(values).toContain('预测统计汇总');
    expect(values).toContain('假设列表');
    expect(values).toContain('决策变量列表');
    expect(values).toContain('Sheet1!C10');
    expect(values.some((v) => v.includes('假设: 需求波动'))).toBe(true);
  });

  it('buildExtractionSheetCells supports Statistics, Percentiles, Sensitivity, Values, and options', () => {
    const result = makeSimulationResult();
    const styled = buildExtractionSheetCells({
      result,
      types: ['Statistics', 'Percentiles', 'Sensitivity', 'Values'],
      forecasts: sampleForecasts,
      assumptions: sampleAssumptions,
      startCell: 'B2',
      includeLabels: true,
      includeLocations: true,
      autoFormat: true,
    });
    expect(styled.B2?.value).toBe('统计值');
    expect(styled.B2?.style?.bold).toBe(true);
    expect(styled.C4?.value).toBe('Sheet1!C10');
    const values = Object.values(styled).map((c) => String(c.value));
    expect(values).toContain('百分位数');
    expect(values.some((v) => v.startsWith('敏感性'))).toBe(true);
    expect(values.some((v) => v.startsWith('试验值'))).toBe(true);

    const raw = buildExtractionSheetCells({
      result,
      types: ['Statistics'],
      forecasts: sampleForecasts,
      assumptions: sampleAssumptions,
      startCell: 'A1',
      includeLabels: false,
      includeLocations: false,
      autoFormat: false,
    });
    expect(raw.A1?.value).toBe(10);
    expect(raw.A1?.style).toBeUndefined();
  });

  it('buildForecastAutoExtractCells writes vertically and horizontally from startCell', () => {
    const result = makeSimulationResult();
    const vertPrefs = {
      ...defaultForecastPreferences(),
      autoExtractEnabled: true,
      autoExtractStartCell: 'C3',
      autoExtractStats: ['mean', 'p90'] as const,
      autoExtractDirection: 'vertical' as const,
      autoExtractIncludeLabels: true,
      autoExtractAutoFormat: true,
    };
    const vertical = buildForecastAutoExtractCells({
      forecast: sampleForecasts[0]!,
      series: result.forecasts.f1!,
      prefs: { ...vertPrefs, autoExtractStats: [...vertPrefs.autoExtractStats] },
    });
    expect(vertical.C3?.value).toBe('总利润');
    expect(vertical.C4?.value).toBe('平均值');
    expect(vertical.C5?.value).toBe('90% 百分点');

    const horizontal = buildForecastAutoExtractCells({
      forecast: sampleForecasts[0]!,
      series: result.forecasts.f1!,
      prefs: { ...vertPrefs, autoExtractStats: [...vertPrefs.autoExtractStats], autoExtractDirection: 'horizontal' },
    });
    expect(horizontal.C3?.value).toBe('总利润');
    expect(horizontal.D3?.value).toBe('平均值');
    expect(horizontal.E3?.value).toBe('90% 百分点');
  });

  it('builds worksheet cells for Decision Table, Scenario, Tornado, and Predictor results', () => {
    const dtResult: DecisionTableRunResult = {
      definition: { id: 'dt1', name: '产量优化', targetForecastId: 'f1', variables: [{ id: 'd1', name: '产量', values: [10, 20] }] },
      rows: [
        { values: { d1: 10 }, forecasts: { f1: 100 }, targetValue: 100 },
        { values: { d1: 20 }, forecasts: { f1: 150 }, targetValue: 150 },
      ],
      totalCombinations: 2,
      resultVersion: 'decision-table-1.0.0',
      runId: 'dt-run',
      modelHash: 'hash',
      sourceModelId: 'm1',
      sourceModelVersion: '1.0',
      createdAt: '2026-12-25T00:00:00Z',
      engineVersion: '0.2.0',
    };
    const dtCells = buildDecisionTableSheetCells(dtResult);
    expect(dtCells.A1?.value).toBe('决策表结果 — 产量优化');
    expect(dtCells.B4?.value).toBe(100);
    expect(dtCells.B5?.value).toBe(150);

    const scResult: ScenarioAnalysisResult = {
      definition: { id: 's1', name: '高利润情景', targetForecastId: 'f1', conditions: [] },
      totalTrials: 10,
      matchedTrials: 4,
      probability: 0.4,
      forecast: { id: 'f1', name: '总利润', values: [110, 120, 130, 140], statistics: summarize([110, 120, 130, 140]) },
      matchingTrialIndexes: [0, 1, 2, 3],
      matchingTrialIndexesAreGlobal: true,
      matchingTrialPairs: [],
    };
    const scCells = buildScenarioSheetCells(scResult, '总利润');
    expect(scCells.A1?.value).toBe('方案分析结果 — 高利润情景');
    expect(scCells.B7?.value).toBe('40.00%');

    const tornadoResult = {
      items: [
        { assumptionId: 'a1', assumptionName: '需求波动', assumptionAddress: 'C5', modelOrder: 0, lowValue: 80, highValue: 120, lowTargetMean: 90, highTargetMean: 130, lowDelta: -10, highDelta: 30, impact: 40, lowTrialCount: 10, highTrialCount: 10 },
      ],
    } as unknown as TornadoAnalysisResult;
    const tCells = buildTornadoSheetCells(tornadoResult, '总利润');
    expect(tCells.A1?.value).toBe('Tornado 分析结果 — 总利润');
    expect(tCells.A4?.value).toBe('需求波动');
    expect(tCells.F4?.value).toBe(40);

    const predictorResult = {
      definition: { name: '销量预测' },
      forecasts: [{ period: 1, value: 105.5, lower: 95, upper: 116 }],
    } as unknown as PredictorResult;
    const pCells = buildPredictorSheetCells(predictorResult);
    expect(pCells.A1?.value).toBe('预测器结果 — 销量预测');
    expect(pCells.B4?.value).toBe(105.5);
    expect(pCells.D4?.value).toBe(116);
  });

  it('buildCorrelationMatrixSheetCells builds lower and upper triangular matrices', () => {
    const vars = [
      { id: 'a1', name: '需求波动', address: 'C5' },
      { id: 'a2', name: '成本弹性', address: 'C6' },
    ];
    const lower = buildCorrelationMatrixSheetCells({
      matrixName: 'Matrix1',
      startCell: 'A1',
      orientation: 'lower',
      includeNames: true,
      format: true,
      variables: vars,
      values: { 'a1::a2': 0.65 },
    });
    expect(lower.A1?.value).toBe('Matrix1');
    expect(lower.B2?.value).toBe(1);
    expect(lower.C3?.value).toBe(1);
    expect(lower.B3?.value).toBe(0.65);
    expect(lower.C2).toBeUndefined();

    const upper = buildCorrelationMatrixSheetCells({
      matrixName: 'Matrix1',
      startCell: 'A1',
      orientation: 'upper',
      includeNames: true,
      format: false,
      variables: vars,
      values: { 'a1::a2': -0.4 },
    });
    expect(upper.A1?.style).toBeUndefined();
    expect(upper.C2?.value).toBe(-0.4);
    expect(upper.B3).toBeUndefined();
  });
});
