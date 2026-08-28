import { describe, expect, it } from 'vitest';
import { generateReport } from '../src/report/reportGenerator';
import type { SimulationResult } from '../src/engine/types';

const result: SimulationResult = {
  percentileDirection: 'above',
  engineVersion: '0.1.0',
  samplingMethod: 'latin-hypercube',
  modelId: 'model-1',
  modelName: '带有 <脚本> 的模型',
  seed: 42,
  requestedTrials: 3,
  completedTrials: 3,
  calculationErrors: 1,
  durationMs: 12.5,
  assumptions: {
    a1: {
      id: 'a1', name: '输入,增长', address: 'C5', values: [1, 2],
      statistics: { count: 2, mean: 1.5, median: 1.5, standardDeviation: 0.5, minimum: 1, maximum: 2, percentiles: { p10: 1.1, p50: 1.5, p90: 1.9 } },
      histogram: [{ minimum: 1, maximum: 2, count: 2, probability: 1, density: 1, cumulativeCount: 2, cumulativeProbability: 1, reverseCumulativeCount: 2, reverseCumulativeProbability: 1 }],
    },
  },
  forecasts: {
    f1: {
      id: 'f1', name: '净现金流', address: 'D20', values: [10, 20],
      statistics: { count: 2, mean: 15, median: 15, standardDeviation: 5, minimum: 10, maximum: 20, percentiles: { p10: 11, p50: 15, p90: 19 } },
      histogram: [{ minimum: 10, maximum: 20, count: 2, probability: 1, density: 0.1, cumulativeCount: 2, cumulativeProbability: 1, reverseCumulativeCount: 2, reverseCumulativeProbability: 1 }],
    },
  },
};

describe('报告生成器', () => {
  it('生成包含运行追溯字段和真实统计量的 HTML 与 CSV', () => {
    const report = generateReport({
      result,
      workbookName: '现金流 <模型>.xlsx',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts', 'Statistics', 'Percentiles', 'Charts'],
      decisionVariables: [{ id: 'd1', name: '决策变量', address: 'B5' }],
    });

    expect(report.baseName).toBe('现金流 _模型_-完整报告');
    expect(report.html).toContain('随机种子：</strong>42');
    expect(report.html).toContain('完成试验数');
    expect(report.html).toContain('净现金流');
    expect(report.html).toContain('&lt;模型&gt;');
    expect(report.html).toContain('分箱 1');
    expect(report.html).toContain('累计概率 1');
    expect(report.html).toContain('反向累计概率 1');
    expect(report.csv).toContain('章节,对象,字段,值');
    expect(report.csv).toContain('模型摘要,运行,抽样方法,拉丁超立方');
    expect(report.csv).toContain('模型摘要,运行,百分位方向,高于某个值');
    expect(report.csv).toContain('P10（高于某个值）');
    expect(report.csv).toContain('P90（高于某个值）');
    expect(report.csv).toContain('预测,净现金流,方差,—');
    expect(report.csv).toContain('预测,净现金流,偏度,—');
    expect(report.csv).toContain('预测,净现金流,峰度,—');
    expect(report.csv).toContain('预测,净现金流,均值标准误,—');
    expect(report.csv).toContain('预测,净现金流,极差,10');
    expect(report.csv).toContain('"输入,增长"');
  });

  it('章节选择会改变输出且不会写入未选择的内容', () => {
    const report = generateReport({ result, workbookName: '模型', reportType: 'Custom', sections: ['Forecasts'] });

    expect(report.html).toContain('净现金流');
    expect(report.html).toContain('随机种子');
    expect(report.html).not.toContain('输入,增长');
    expect(report.csv).not.toContain('模型摘要');
  });
});
