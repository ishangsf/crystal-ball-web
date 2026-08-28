import { describe, expect, it } from 'vitest';
import { generateExtraction } from '../src/report/extractionGenerator';
import type { SimulationResult } from '../src/engine/types';

const result: SimulationResult = {
  percentileDirection: 'above',
  engineVersion: '0.1.0',
  samplingMethod: 'monte-carlo',
  modelId: 'm1',
  modelName: '模型',
  seed: 7,
  requestedTrials: 3,
  completedTrials: 3,
  calculationErrors: 0,
  durationMs: 1,
  assumptions: {
    a: { id: 'a', name: '输入', address: 'A1', values: [1, 2, 3], statistics: { count: 3, mean: 2, median: 2, standardDeviation: 1, minimum: 1, maximum: 3, percentiles: {} }, histogram: [{ minimum: 1, maximum: 3, count: 3, probability: 1, density: 0.5, cumulativeCount: 3, cumulativeProbability: 1, reverseCumulativeCount: 3, reverseCumulativeProbability: 1 }] },
  },
  forecasts: {
    f: { id: 'f', name: '输出', address: 'B1', values: [10, 20, 30], statistics: { count: 3, mean: 20, median: 20, standardDeviation: 10, minimum: 10, maximum: 30, percentiles: {} }, histogram: [{ minimum: 10, maximum: 30, count: 3, probability: 1, density: 0.05, cumulativeCount: 3, cumulativeProbability: 1, reverseCumulativeCount: 3, reverseCumulativeProbability: 1 }] },
  },
};

describe('结果提取生成器', () => {
  it('按选择输出统计量、百分位数、分箱、敏感性和逐次值', () => {
    const extraction = generateExtraction({ result, workbookName: '模型.xlsx', types: ['Statistics', 'Percentiles', 'Chart Bins', 'Sensitivity', 'Values'], percentiles: [10, 50, 90] });
    expect(extraction.fileName).toBe('模型-提取结果.csv');
    expect(extraction.csv).toContain('统计量');
    expect(extraction.csv).toContain('预测：输出,方差,—');
    expect(extraction.csv).toContain('预测：输出,偏度,—');
    expect(extraction.csv).toContain('预测：输出,峰度,—');
    expect(extraction.csv).toContain('预测：输出,均值标准误,—');
    expect(extraction.csv).toContain('预测：输出,极差,20');
    expect(extraction.csv).toContain('第 50 百分位');
    expect(extraction.csv).toContain('第 10 百分位（高于某个值）,3');
    expect(extraction.csv).toContain('第 90 百分位（高于某个值）,1');
    expect(extraction.csv).toContain('图表分箱');
    expect(extraction.csv).toContain('累计 3（1）；反向累计 3（1）');
    expect(extraction.csv).toContain('敏感性');
    expect(extraction.csv).toContain('试验 3');
    expect(extraction.csv).toContain('与目标预测的相关系数');
  });

  it('没有选择类型时拒绝生成', () => {
    expect(() => generateExtraction({ result, workbookName: '模型', types: [], percentiles: [] })).toThrow('请至少选择一种提取数据类型。');
  });

  it('图表分箱可明确选择当前显示范围或包含极端值的完整范围', () => {
    const extremeResult: SimulationResult = {
      ...result,
      forecasts: {
        f: {
          ...result.forecasts.f,
          values: [-1000, ...Array.from({ length: 100 }, () => 20), 1000],
          statistics: result.forecasts.f.statistics,
          histogram: result.forecasts.f.histogram,
        },
      },
    };
    const displayed = generateExtraction({ result: extremeResult, workbookName: '模型', types: ['Chart Bins'], percentiles: [], chartBinRange: 'displayed' });
    const entire = generateExtraction({ result: extremeResult, workbookName: '模型', types: ['Chart Bins'], percentiles: [], chartBinRange: 'entire' });
    expect(displayed.csv).toContain('当前显示范围；显示 100/102；下界外 1；上界外 1');
    expect(entire.csv).toContain('完整范围（包含极端值）');
    expect(displayed.csv).not.toBe(entire.csv);
  });
});
