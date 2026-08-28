import { describe, expect, it } from 'vitest';
import { generateReport } from '../src/report/reportGenerator';
import { generateExtraction } from '../src/report/extractionGenerator';
import type { SimulationResult } from '../src/engine/types';
import type { TornadoAnalysisResult } from '../src/engine/tornado';

const source = {
  percentileDirection: 'below', engineVersion: '0.2.0', samplingMethod: 'monte-carlo', modelId: 'm', modelName: '模型', seed: 7,
  requestedTrials: 4, completedTrials: 4, calculationErrors: 0, durationMs: 1, runId: 'run-1', modelHash: 'hash-1', resultVersion: '1.1.0', createdAt: '2026-01-01T00:00:00.000Z',
  runConfiguration: { requestedTrials: 4, seed: 7, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
  assumptions: { a: { id: 'a', name: '需求', address: 'A1', values: [1, 2, 3, 4], trialIndexes: [0, 1, 2, 3], statistics: { count: 4, mean: 2.5, median: 2.5, standardDeviation: 1, minimum: 1, maximum: 4, percentiles: { p10: 1, p50: 2.5, p90: 4 } }, histogram: [] } },
  forecasts: { f: { id: 'f', name: '利润', address: 'B1', values: [10, 20, 30, 40], trialIndexes: [0, 1, 2, 3], statistics: { count: 4, mean: 25, median: 25, standardDeviation: 1, minimum: 10, maximum: 40, percentiles: { p10: 10, p50: 25, p90: 40 } }, histogram: [] } },
} as unknown as SimulationResult;

const tornado: TornadoAnalysisResult = {
  resultVersion: 'tornado-1.0.0', analysisRunId: 'tornado-1', sourceRunId: 'run-1', modelHash: 'hash-1', createdAt: '2026-01-01T00:00:00.000Z', engineVersion: '0.2.0', sourceResultVersion: '1.1.0', sourceRunConfiguration: source.runConfiguration!,
  target: { id: 'f', name: '利润', address: 'B1' }, configuration: { targetForecastId: 'f', lowPercentile: 0.1, highPercentile: 0.9 }, lowPercentile: 0.1, highPercentile: 0.9, totalTrials: 4, retainedTrials: 4, calculationErrors: 0, baselineTargetMean: 25, trialIndexes: [0, 1, 2, 3],
  items: [{ assumptionId: 'a', assumptionName: '需求', assumptionAddress: 'A1', modelOrder: 0, lowValue: 1, highValue: 4, lowTargetMean: 10, highTargetMean: 40, lowDelta: -15, highDelta: 15, impact: 30, lowTrialCount: 1, highTrialCount: 1, lowTrials: [{ retainedPosition: 0, globalTrialIndex: 0 }], highTrials: [{ retainedPosition: 3, globalTrialIndex: 3 }], diagnostic: null }], diagnostics: ['自主结果'],
};

describe('龙卷风报告与提取合同', () => {
  it('报告和提取消费当前有效龙卷风结果并保留谱系/影响值', () => {
    const report = generateReport({ result: source, workbookName: '模型', reportType: 'Custom', sections: ['Tornado analysis'], tornadoResult: tornado });
    expect(report.csv).toContain('龙卷风分析,利润,analysisRunId,tornado-1');
    expect(report.csv).toContain('impact');
    const extraction = generateExtraction({ result: source, workbookName: '模型', types: ['Tornado analysis'], percentiles: [], tornadoResult: tornado });
    expect(extraction.csv).toContain('龙卷风分析,利润,sourceRunId,run-1');
    expect(extraction.csv).toContain('30');
  });

  it('无效龙卷风结果只输出中文诊断，不伪造影响值', () => {
    const report = generateReport({ result: source, workbookName: '模型', reportType: 'Custom', sections: ['龙卷风分析'], tornadoResult: { ...tornado, modelHash: '' } });
    expect(report.csv).toContain('龙卷风结果不可用');
    expect(report.csv).not.toContain('analysisRunId,tornado-1');
  });
});
