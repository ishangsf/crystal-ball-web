import { describe, expect, it } from 'vitest';
import { analyzeScenario } from '../src/engine/scenarios';
import { summarize } from '../src/engine/statistics';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';

function series(id: string, values: number[]): SimulationSeries {
  return { id, name: `序列 ${id}`, address: `${id}!A1`, values, statistics: summarize(values), histogram: [] };
}

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    engineVersion: '0.2.0', samplingMethod: 'monte-carlo', modelId: 'scenario-contract', modelName: '情景合同',
    seed: 20_260_903, requestedTrials: 6, completedTrials: 6, calculationErrors: 0, durationMs: 1,
    assumptions: {
      demand: series('demand', [1, 2, 3, 4, 5, 6]),
      cost: series('cost', [10, 20, 30, 40, 50, 60]),
    },
    forecasts: { profit: series('profit', [100, 200, 300, 400, 500, 600]) },
    ...overrides,
  };
}

describe('ANA-003 scenario analysis contract benchmark', () => {
  it('uses AND semantics with inclusive boundaries and retains finite chart/report-ready target data', () => {
    const analysis = analyzeScenario(result(), {
      id: 'and-boundary', name: '多条件边界', targetForecastId: 'profit',
      conditions: [
        { seriesId: 'demand', operator: 'between', value: 2, upperValue: 5 },
        { seriesId: 'cost', operator: 'greater-than-or-equal', value: 20 },
        { seriesId: 'cost', operator: 'less-than-or-equal', value: 50 },
      ],
    });

    expect(analysis.matchingTrialIndexes).toEqual([1, 2, 3, 4]);
    expect(analysis.forecast.values).toEqual([200, 300, 400, 500]);
    expect(analysis).toMatchObject({ totalTrials: 6, matchedTrials: 4, probability: 4 / 6 });
    expect(analysis.forecast.values.every(Number.isFinite)).toBe(true);
    expect(analysis.forecast.statistics).toMatchObject({ count: 4, mean: 350, minimum: 200, maximum: 500 });
    expect(Object.values(analysis.forecast.statistics.percentiles).every(Number.isFinite)).toBe(true);
  });

  it('uses all completed trials as denominator while excluding non-finite values from matching retained trials', () => {
    const incomplete = result({
      calculationErrors: 2,
      assumptions: {
        demand: series('demand', [1, 2, Number.NaN, 4]),
        cost: series('cost', [10, 20, 30, 40]),
      },
      forecasts: { profit: series('profit', [100, 200, 300, Number.POSITIVE_INFINITY]) },
    });
    const analysis = analyzeScenario(incomplete, {
      id: 'aligned-prefix', name: '完整对齐试验', targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'greater-than-or-equal', value: 1 }],
    });

    expect(analysis.totalTrials).toBe(6);
    expect(analysis.matchingTrialIndexes).toEqual([0, 1]);
    expect(analysis.matchedTrials).toBe(2);
    expect(analysis.probability).toBe(2 / 6);
    expect(analysis.forecast.values).toEqual([100, 200]);
  });

  it('rejects mismatched result series rather than silently truncating trial data', () => {
    const mismatched = result({
      assumptions: { demand: series('demand', [1, 2, 3, 4, 5]), cost: series('cost', [1, 2, 3, 4]) },
    });
    expect(() => analyzeScenario(mismatched, {
      id: 'mismatched', name: '长度不一致', targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 0 }],
    })).toThrow('情景分析引用的结果序列长度不一致，无法按试验索引对齐。');
  });

  it('returns global trial indexes when successful values were compressed by errors', () => {
    const compressed = result({
      calculationErrors: 2,
      assumptions: { demand: { ...series('demand', [1, 2, 4, 5]), trialIndexes: [0, 2, 4, 5] } },
      forecasts: { profit: { ...series('profit', [100, 200, 400, 500]), trialIndexes: [0, 2, 4, 5] } },
    });
    const analysis = analyzeScenario(compressed, {
      id: 'global-indexes', name: '全局索引', targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 1 }],
    });
    expect(analysis.matchingTrialIndexes).toEqual([2, 4, 5]);
    expect(analysis.forecast.values).toEqual([200, 400, 500]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(true);
  });

  it('returns an explicit zero-match result without fabricated statistics or percentiles', () => {
    const analysis = analyzeScenario(result(), {
      id: 'zero-match', name: '无匹配', targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 99 }],
    });

    expect(analysis).toMatchObject({ totalTrials: 6, matchedTrials: 0, probability: 0, matchingTrialIndexes: [] });
    expect(analysis.forecast.values).toEqual([]);
    expect(analysis.forecast.statistics.count).toBe(0);
    expect(analysis.forecast.statistics.mean).toBeNaN();
    expect(analysis.forecast.statistics.minimum).toBeNaN();
    expect(analysis.forecast.statistics.maximum).toBeNaN();
    expect(analysis.forecast.statistics.percentiles).toEqual({});
  });

  it('rejects duplicate, unknown, and non-finite condition definitions before reading trial data', () => {
    const duplicate = { seriesId: 'demand', operator: 'equal' as const, value: 2 };
    expect(() => analyzeScenario(result(), {
      id: 'duplicate', name: '重复条件', targetForecastId: 'profit', conditions: [duplicate, duplicate],
    })).toThrow('情景条件不能重复。');
    expect(() => analyzeScenario(result(), {
      id: 'unknown', name: '未知序列', targetForecastId: 'profit',
      conditions: [{ seriesId: 'missing', operator: 'equal', value: 1 }],
    })).toThrow('情景条件引用的序列“missing”不存在。');
    expect(() => analyzeScenario(result(), {
      id: 'nonfinite', name: '非有限阈值', targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'equal', value: Number.NaN }],
    })).toThrow('情景条件阈值必须是有限数值。');
  });

  it('is deterministic and applies equality tolerance only at machine precision', () => {
    const source = result({
      requestedTrials: 4,
      completedTrials: 4,
      assumptions: { demand: series('demand', [1, 1 + Number.EPSILON, 1 + 1e-12, 2]) },
      forecasts: { profit: series('profit', [10, 20, 30, 40]) },
    });
    const definition = {
      id: 'equality', name: '相等容差', targetForecastId: 'profit',
      conditions: [{ seriesId: 'demand', operator: 'equal' as const, value: 1 }],
    };
    const first = analyzeScenario(source, definition);
    const repeated = analyzeScenario(source, definition);

    expect(first).toEqual(repeated);
    expect(first.matchingTrialIndexes).toEqual([0, 1]);
    expect(first.forecast.values).toEqual([10, 20]);
  });
});
