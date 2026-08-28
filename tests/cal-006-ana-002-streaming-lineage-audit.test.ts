import { describe, expect, it } from 'vitest';
import {
  addOnlineStatistics,
  createOnlineStatistics,
  sensitivityResults,
  spearmanRankCorrelation,
  summarize,
  summarizeOnline,
} from '../src/engine/statistics';
import { advanceSimulation, createSimulationRun, runSimulation, snapshotSimulation } from '../src/engine/simulation';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';
import { generateExtraction } from '../src/report/extractionGenerator';
import { generateReport } from '../src/report/reportGenerator';

const model: RuntimeModel = {
  id: 'cal-006-ana-002-audit',
  name: 'CAL-006/ANA-002 审计模型',
  assumptions: [{
    id: 'input',
    name: '输入',
    address: 'A1',
    distribution: { type: 'uniform', minimum: -1, maximum: 1 },
  }],
  forecasts: [{ id: 'forecast', name: '预测', address: 'B1' }],
  evaluate: (sampled) => ({ forecast: sampled.input * 2 + 1 }),
};

function comparable(result: SimulationResult) {
  return {
    requestedTrials: result.requestedTrials,
    completedTrials: result.completedTrials,
    calculationErrors: result.calculationErrors,
    assumptions: result.assumptions,
    forecasts: result.forecasts,
  };
}

describe('CAL-006/ANA-002 流式统计与谱系审计', () => {
  it('真实 run 的分批流式统计与一次性批量统计保持一致，并保留完整全局索引', () => {
    const batch = runSimulation(model, 128, 20260821);
    const run = createSimulationRun(model, 128, 20260821);
    advanceSimulation(run, 17);
    advanceSimulation(run, 43);
    advanceSimulation(run, 68);
    const streamed = snapshotSimulation(run);

    expect(comparable(streamed)).toEqual(comparable(batch));
    expect(streamed.forecasts.forecast.trialIndexes).toEqual(Array.from({ length: 128 }, (_, index) => index));
    expect(streamed.forecasts.forecast.statistics).toEqual(batch.forecasts.forecast.statistics);
    expect(streamed.runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(streamed.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(streamed.resultVersion).toBe('1.1.0');
  });

  it('统计批量摘要与在线摘要一致，并按 above/below 方向返回互补百分位', () => {
    const values = [1, 2, 2, 4, 7];
    const state = createOnlineStatistics();
    values.forEach((value) => addOnlineStatistics(state, value));
    const below = summarizeOnline(state, values, 'below');
    const above = summarizeOnline(state, values, 'above');

    expect(below).toMatchObject(summarize(values));
    expect(below.percentiles).toEqual({ p10: 1, p25: 2, p50: 2, p75: 4, p90: 7 });
    expect(above.percentiles).toEqual({ p10: 7, p25: 4, p50: 2, p75: 2, p90: 1 });
    expect(above.mean).toBe(below.mean);
    expect(above.standardDeviation).toBe(below.standardDeviation);
  });

  it('敏感性保留正负方向、常量输入和成对有效分母，不制造非有限贡献', () => {
    const forecast = [1, 2, 3, 4, 5, 6];
    const result = sensitivityResults([
      { label: '正向', values: [1, 2, 3, 4, 5, 6] },
      { label: '反向', values: [6, 5, 4, 3, 2, 1] },
      { label: '常量', values: [9, 9, 9, 9, 9, 9] },
      { label: '部分无效', values: [1, 2, Number.NaN, 4, Number.POSITIVE_INFINITY, 6] },
    ], forecast);

    expect(spearmanRankCorrelation([1, 2, 3], [3, 2, 1])).toBe(-1);
    expect(result.map((item) => item.label)).toEqual(['正向', '反向', '部分无效', '常量']);
    expect(result[0]?.rankCorrelation).toBe(1);
    expect(result[1]?.rankCorrelation).toBe(-1);
    expect(result.find((item) => item.label === '常量')?.rankCorrelation).toBe(0);
    expect(result.every((item) => Number.isFinite(item.contributionToVariance))).toBe(true);
    expect(result.reduce((sum, item) => sum + item.contributionToVariance, 0)).toBeCloseTo(1, 12);
  });

  it('报告与提取 CSV 共享真实运行谱系、统计分母和敏感性字段', () => {
    const result = runSimulation(model, 24, 99, 'monte-carlo', undefined, 'above');
    const report = generateReport({
      result,
      workbookName: 'CAL-006.xlsx',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts', 'Statistics', 'Percentiles'],
    });
    const extraction = generateExtraction({
      result,
      workbookName: 'CAL-006.xlsx',
      types: ['Statistics', 'Percentiles', 'Sensitivity', 'Values'],
      percentiles: [10, 90],
    });

    for (const csv of [report.csv, extraction.csv]) {
      expect(csv).toContain(result.runId);
      expect(csv).toContain(result.modelHash);
      expect(csv).toContain('1.1.0');
      expect(csv).toContain('above');
    }
    expect(report.csv).toContain('P10（高于某个值）');
    expect(extraction.csv).toContain('Rank Correlation（等级相关）');
    expect(extraction.csv).toContain('Contribution To Variance（方差贡献）');
    expect(extraction.csv).toContain('全局试验索引（0-based）0');
  });
});
