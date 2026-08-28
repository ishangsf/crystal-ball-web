import { describe, expect, it } from 'vitest';
import { analyzeScenario, scenarioPercentiles } from '../src/engine/scenarios';
import type { SimulationResult } from '../src/engine/types';

const result: SimulationResult = {
  engineVersion: '0.1.0', samplingMethod: 'monte-carlo', modelId: 'scenario-model', modelName: '情景测试',
  seed: 7, requestedTrials: 5, completedTrials: 5, calculationErrors: 0, durationMs: 1,
  assumptions: {
    input: { id: 'input', name: '输入', address: 'A1', values: [1, 2, 3, 4, 5], statistics: { count: 5, mean: 3, median: 3, standardDeviation: 1.414, minimum: 1, maximum: 5, percentiles: {} }, histogram: [] },
  },
  forecasts: {
    output: { id: 'output', name: '输出', address: 'B1', values: [10, 20, 30, 40, 50], statistics: { count: 5, mean: 30, median: 30, standardDeviation: 14.14, minimum: 10, maximum: 50, percentiles: {} }, histogram: [] },
  },
};

describe('情景分析', () => {
  it('按多个真实序列条件筛选试验并计算概率与目标统计量', () => {
    const analysis = analyzeScenario(result, {
      id: 'scenario-1', name: '输入至少 3', targetForecastId: 'output',
      conditions: [{ seriesId: 'input', operator: 'greater-than-or-equal', value: 3 }],
    });
    expect(analysis.matchingTrialIndexes).toEqual([2, 3, 4]);
    expect(analysis.matchedTrials).toBe(3);
    expect(analysis.probability).toBe(0.6);
    expect(analysis.forecast.statistics.mean).toBe(40);
  });

  it('支持区间和严格比较，拒绝无效条件', () => {
    expect(analyzeScenario(result, {
      id: 'scenario-2', name: '中间区间', targetForecastId: 'output',
      conditions: [{ seriesId: 'input', operator: 'between', value: 2, upperValue: 4 }],
    }).forecast.values).toEqual([20, 30, 40]);
    expect(() => analyzeScenario(result, {
      id: 'bad', name: '无效', targetForecastId: 'output', conditions: [{ seriesId: 'input', operator: 'between', value: 4, upperValue: 2 }],
    })).toThrow('区间条件必须提供不小于下限的上限。');
  });

  it('百分位数使用实际匹配序列', () => {
    expect(scenarioPercentiles([10, 20, 30, 40, 50])).toEqual({ p10: 10, p50: 30, p90: 50 });
  });

  it('多个来自不同系列的条件按 AND 交集筛选，而不是分别汇总', () => {
    const multiSeries: SimulationResult = {
      ...result,
      assumptions: {
        ...result.assumptions,
        cost: { id: 'cost', name: '成本', address: 'A2', values: [90, 110, 80, 120, 100], statistics: result.assumptions.input.statistics, histogram: [] },
      },
      forecasts: {
        ...result.forecasts,
        margin: { id: 'margin', name: '毛利', address: 'B2', values: [8, 22, 18, 35, 28], statistics: result.forecasts.output.statistics, histogram: [] },
      },
    };

    const analysis = analyzeScenario(multiSeries, {
      id: 'scenario-and', name: '输入、成本和毛利共同满足', targetForecastId: 'output',
      conditions: [
        { seriesId: 'input', operator: 'greater-than-or-equal', value: 3 },
        { seriesId: 'cost', operator: 'less-than-or-equal', value: 100 },
        { seriesId: 'margin', operator: 'greater-than', value: 20 },
      ],
    });

    expect(analysis.matchingTrialIndexes).toEqual([4]);
    expect(analysis.forecast.values).toEqual([50]);
    expect(analysis.matchedTrials).toBe(1);
    expect(analysis.totalTrials).toBe(5);
    expect(analysis.probability).toBe(0.2);
  });

  it('非有限条件值和目标值不会进入匹配统计，但概率基于完整试验范围', () => {
    const incomplete: SimulationResult = {
      ...result,
      assumptions: {
        ...result.assumptions,
        second: { id: 'second', name: '第二条件', address: 'A2', values: [1, Number.NaN, 1, 1, 1], statistics: result.assumptions.input.statistics, histogram: [] },
      },
      forecasts: {
        output: { ...result.forecasts.output, values: [10, 20, Number.POSITIVE_INFINITY, 40, 50] },
      },
    };
    const analysis = analyzeScenario(incomplete, {
      id: 'scenario-nonfinite', name: '排除无效试验', targetForecastId: 'output',
      conditions: [
        { seriesId: 'input', operator: 'greater-than-or-equal', value: 2 },
        { seriesId: 'second', operator: 'equal', value: 1 },
      ],
    });

    expect(analysis.matchingTrialIndexes).toEqual([3, 4]);
    expect(analysis.forecast.values).toEqual([40, 50]);
    expect(analysis.forecast.statistics).toMatchObject({ count: 2, mean: 45, minimum: 40, maximum: 50 });
    expect(analysis.matchedTrials).toBe(2);
    expect(analysis.totalTrials).toBe(5);
    expect(analysis.probability).toBe(0.4);
  });

  it('拒绝不受支持的条件运算符并返回中文诊断', () => {
    expect(() => analyzeScenario(result, {
      id: 'scenario-operator', name: '非法运算符', targetForecastId: 'output',
      conditions: [{ seriesId: 'input', operator: 'contains' as never, value: 3 }],
    })).toThrow('不支持的情景条件运算符：contains。');
  });
});
