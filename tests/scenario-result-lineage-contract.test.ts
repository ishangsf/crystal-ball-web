import { describe, expect, it } from 'vitest';
import { analyzeScenario, type ScenarioDefinition } from '../src/engine/scenarios';
import { summarize } from '../src/engine/statistics';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';
import { generateExtraction } from '../src/report/extractionGenerator';
import { generateReport } from '../src/report/reportGenerator';

function series(id: string, values: number[], trialIndexes?: number[]): SimulationSeries {
  return {
    id,
    name: id,
    address: `${id}!A1`,
    values,
    ...(trialIndexes === undefined ? {} : { trialIndexes }),
    statistics: summarize(values),
    histogram: [],
  };
}

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    modelId: 'scenario-result-lineage-contract',
    modelName: '情景结果谱系合同',
    seed: 20260820,
    requestedTrials: 6,
    completedTrials: 6,
    calculationErrors: 0,
    durationMs: 1,
    assumptions: {
      demand: series('demand', [1, 2, 3, 4, 5, 6]),
    },
    forecasts: {
      profit: series('profit', [100, 200, 300, 400, 500, 600]),
    },
    ...overrides,
  };
}

const greaterThanOne: ScenarioDefinition = {
  id: 'greater-than-one',
  name: '需求大于一',
  targetForecastId: 'profit',
  conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 1 }],
};

describe('ANA-003 情景结果谱系合同', () => {
  it('普通显式映射按保留位置与全局试验号成对返回', () => {
    const source = result({
      assumptions: { demand: series('demand', [1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5]) },
      forecasts: { profit: series('profit', [100, 200, 300, 400, 500, 600], [0, 1, 2, 3, 4, 5]) },
    });
    const analysis = analyzeScenario(source, greaterThanOne);

    expect(analysis.matchingTrialPairs).toEqual([
      { retainedPosition: 1, globalTrialIndex: 1 },
      { retainedPosition: 2, globalTrialIndex: 2 },
      { retainedPosition: 3, globalTrialIndex: 3 },
      { retainedPosition: 4, globalTrialIndex: 4 },
      { retainedPosition: 5, globalTrialIndex: 5 },
    ]);
    expect(analysis.matchingTrialIndexes).toEqual([1, 2, 3, 4, 5]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(true);
    expect(analysis.forecast.values).toEqual([200, 300, 400, 500, 600]);
    expect(analysis.totalTrials).toBe(6);
    expect(analysis.matchedTrials).toBe(5);
    expect(analysis.probability).toBe(5 / 6);
  });

  it('计算错误压缩成功值时保留全局索引，但按保留位置读取目标值', () => {
    const compressed = result({
      calculationErrors: 2,
      assumptions: { demand: series('demand', [1, 2, 4, 6], [0, 2, 4, 5]) },
      forecasts: { profit: series('profit', [100, 200, 400, 600], [0, 2, 4, 5]) },
    });
    const analysis = analyzeScenario(compressed, greaterThanOne);

    expect(analysis.matchingTrialPairs).toEqual([
      { retainedPosition: 1, globalTrialIndex: 2 },
      { retainedPosition: 2, globalTrialIndex: 4 },
      { retainedPosition: 3, globalTrialIndex: 5 },
    ]);
    expect(analysis.matchingTrialIndexes).toEqual([2, 4, 5]);
    expect(analysis.forecast.values).toEqual([200, 400, 600]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(true);
    expect(analysis.totalTrials).toBe(6);
    expect(analysis.matchedTrials).toBe(3);
    expect(analysis.probability).toBe(3 / 6);
  });

  it('旧结果缺少映射时明确返回保留位置状态，并让报告/提取保留诊断', () => {
    const legacy = result({
      assumptions: { demand: series('demand', [1, 2, 3, 4, 5, 6]) },
      forecasts: { profit: series('profit', [100, 200, 300, 400, 500, 600]) },
    });
    const analysis = analyzeScenario(legacy, greaterThanOne);

    expect(analysis.matchingTrialPairs).toEqual([
      { retainedPosition: 1, globalTrialIndex: null },
      { retainedPosition: 2, globalTrialIndex: null },
      { retainedPosition: 3, globalTrialIndex: null },
      { retainedPosition: 4, globalTrialIndex: null },
      { retainedPosition: 5, globalTrialIndex: null },
    ]);
    expect(analysis.matchingTrialIndexes).toEqual([1, 2, 3, 4, 5]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(false);

    const report = generateReport({
      result: legacy,
      workbookName: '旧结果',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts'],
    });
    expect(report.csv).toContain('模型摘要,运行,完成试验数,6');
    expect(report.csv).toContain('模型摘要,运行,计算错误数,0');
    expect(report.csv).toContain('预测,profit,全局试验索引,未提供（仅可解释为保留序列位置）');

    const extraction = generateExtraction({ result: legacy, workbookName: '旧结果', types: ['Values'], percentiles: [] });
    expect(extraction.csv).toContain('试验 2');
    expect(extraction.csv).toContain('未提供全局试验映射，仅表示保留序列位置');
    expect(extraction.csv).not.toContain('全局试验索引（0-based）');
  });

  it('任一参与序列的全局映射不一致时阻断情景分析，而不是按压缩位置静默对齐', () => {
    const mismatched = result({
      calculationErrors: 2,
      assumptions: { demand: series('demand', [1, 2, 4, 6], [0, 2, 4, 5]) },
      forecasts: { profit: series('profit', [100, 200, 400, 600], [0, 3, 4, 5]) },
    });

    expect(() => analyzeScenario(mismatched, greaterThanOne))
      .toThrow('情景分析结果序列的全局试验索引不一致，无法按试验索引对齐。');
    expect(() => generateExtraction({ result: mismatched, workbookName: '错位映射', types: ['Values'], percentiles: [] }))
      .toThrow('逐次值提取的结果序列全局试验索引映射不一致，无法按试验对齐。');
  });

  it('报告与逐次提取保留完整分母、全局索引和保留序列位置', () => {
    const compressed = result({
      calculationErrors: 2,
      assumptions: { demand: series('demand', [1, 2, 4, 6], [0, 2, 4, 5]) },
      forecasts: { profit: series('profit', [100, 200, 400, 600], [0, 2, 4, 5]) },
    });
    const analysis = analyzeScenario(compressed, greaterThanOne);
    const report = generateReport({
      result: compressed,
      workbookName: '压缩结果',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts'],
    });
    const extraction = generateExtraction({ result: compressed, workbookName: '压缩结果', types: ['Values'], percentiles: [] });

    expect(analysis.totalTrials).toBe(compressed.completedTrials);
    expect(analysis.probability).toBe(analysis.matchedTrials / compressed.completedTrials);
    expect(report.csv).toContain('模型摘要,运行,完成试验数,6');
    expect(report.csv).toContain('模型摘要,运行,计算错误数,2');
    expect(report.csv).toContain('预测,profit,全局试验索引,4 个（0-based，0 至 5）');
    expect(extraction.csv).toContain('全局试验索引（0-based）2');
    expect(extraction.csv).toContain('全局试验索引（0-based）4');
    expect(extraction.csv).toContain('全局试验索引（0-based）5');
    expect(extraction.csv).toContain('保留序列位置 2');
    expect(extraction.csv).toContain('保留序列位置 3');
    expect(extraction.csv).toContain('保留序列位置 4');
  });

  it('零匹配只返回分母和空结果，不伪造统计量或百分位数', () => {
    const source = result({
      assumptions: { demand: series('demand', [1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5]) },
      forecasts: { profit: series('profit', [100, 200, 300, 400, 500, 600], [0, 1, 2, 3, 4, 5]) },
    });
    const analysis = analyzeScenario(source, {
      id: 'zero-match',
      name: '无匹配',
      targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 99 }],
    });

    expect(analysis).toMatchObject({
      totalTrials: 6,
      matchedTrials: 0,
      probability: 0,
      matchingTrialIndexes: [],
      matchingTrialIndexesAreGlobal: true,
      matchingTrialPairs: [],
    });
    expect(analysis.forecast.values).toEqual([]);
    expect(analysis.forecast.statistics.count).toBe(0);
    expect(analysis.forecast.statistics.mean).toBeNaN();
    expect(analysis.forecast.statistics.median).toBeNaN();
    expect(analysis.forecast.statistics.minimum).toBeNaN();
    expect(analysis.forecast.statistics.maximum).toBeNaN();
    expect(analysis.forecast.statistics.percentiles).toEqual({});
  });

  it.each([
    ['missing pair', undefined],
    ['length mismatch', [{ retainedPosition: 1, globalTrialIndex: 1 }]],
    ['duplicate retained position', [
      { retainedPosition: 1, globalTrialIndex: 1 },
      { retainedPosition: 1, globalTrialIndex: 2 },
      { retainedPosition: 2, globalTrialIndex: 3 },
    ]],
    ['global index out of range', [
      { retainedPosition: 1, globalTrialIndex: 6 },
      { retainedPosition: 2, globalTrialIndex: 7 },
      { retainedPosition: 3, globalTrialIndex: 8 },
    ]],
    ['mixed unknown and global', [
      { retainedPosition: 1, globalTrialIndex: null },
      { retainedPosition: 2, globalTrialIndex: 2 },
      { retainedPosition: 3, globalTrialIndex: 3 },
    ]],
  ] as const)('报告/提取对 %s matchingTrialPairs 返回门禁诊断且不输出伪造映射', (label, matchingTrialPairs) => {
    const source = result({
      assumptions: { demand: series('demand', [1, 2, 4, 6], [0, 2, 4, 5]) },
      forecasts: { profit: series('profit', [100, 200, 400, 600], [0, 2, 4, 5]) },
      calculationErrors: 2,
    });
    const analysis = analyzeScenario(source, greaterThanOne);
    const malformed = {
      ...analysis,
      ...(matchingTrialPairs === undefined ? { matchingTrialPairs: undefined } : { matchingTrialPairs }),
    } as unknown as typeof analysis;
    const report = generateReport({ result: source, workbookName: label, reportType: 'Full', sections: ['Scenario analysis'], scenarioResult: malformed });
    const extraction = generateExtraction({ result: source, workbookName: label, types: ['Scenario analysis'], percentiles: [], scenarioResult: malformed });
    expect(report.csv).toContain('情景分析');
    expect(extraction.csv).toContain('情景分析');
    expect(report.rows.filter((row) => row[2] === 'matchingTrialPairs')).toHaveLength(0);
    expect(extraction.csv).not.toContain('→ 全局试验号 ');
  });
});
