import { describe, expect, it } from 'vitest';
import { runSimulation } from '../src/engine/simulation';
import { analyzeTornado } from '../src/engine/tornado';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';

const runtimeModel: RuntimeModel = {
  id: 'tornado-boundary-regression',
  name: '龙卷风边界回归',
  assumptions: [
    { id: 'a', name: '需求量', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 10 } },
    { id: 'b', name: '成本率', address: 'A2', distribution: { type: 'uniform', minimum: 0, maximum: 1 } },
  ],
  forecasts: [{ id: 'target', name: '目标值', address: 'B1' }],
  evaluate: (sampled) => ({ target: sampled.a - sampled.b }),
};

function sourceResult(
  samplingMethod: 'monte-carlo' | 'latin-hypercube' = 'monte-carlo',
  percentileDirection: 'below' | 'above' = 'below',
  trials = 32,
): SimulationResult {
  return runSimulation(runtimeModel, trials, 20260825, samplingMethod, undefined, percentileDirection, true);
}

describe('ANA-010 龙卷风来源边界回归', () => {
  it('接受 LHS 和 above 百分位方向，并完整复制对应来源运行配置', () => {
    const source = sourceResult('latin-hypercube', 'above');
    const result = analyzeTornado(source, { targetForecastId: 'target', lowPercentile: 0.2, highPercentile: 0.8 });

    expect(source.runConfiguration).toMatchObject({
      requestedTrials: 32,
      seed: 20260825,
      samplingMethod: 'latin-hypercube',
      percentileDirection: 'above',
    });
    expect(result.sourceRunConfiguration).toEqual(source.runConfiguration);
    expect(result.sourceRunConfiguration).not.toBe(source.runConfiguration);
    expect(result.items).toHaveLength(2);
    expect(result.trialIndexes).toEqual(source.forecasts.target.trialIndexes);
  });

  it('目标序列的全局试验索引与假设不一致时拒绝错位配对', () => {
    const source = sourceResult();
    source.calculationErrors = 1;
    Object.values(source.assumptions).forEach((series) => {
      series.values = series.values.slice(0, 31);
      series.trialIndexes = series.trialIndexes?.slice(0, 31);
    });
    source.forecasts.target.values = source.forecasts.target.values.slice(0, 31);
    source.forecasts.target.trialIndexes = Array.from({ length: 31 }, (_, index) => index);
    source.assumptions.a.trialIndexes = [...Array.from({ length: 30 }, (_, index) => index), 31];

    expect(() => analyzeTornado(source, { targetForecastId: 'target' })).toThrow(/全局试验索引不一致/);
  });

  it('极端但有限的假设值使用稳定均值，不生成 Infinity 或 NaN', () => {
    const source = sourceResult('monte-carlo', 'below', 6);
    const maximum = Number.MAX_VALUE;
    source.assumptions.a.values = [-maximum, -maximum, -maximum, maximum, maximum, maximum];
    source.assumptions.b.values = [1, 1, 1, 1, 1, 1];
    source.forecasts.target.values = [0, 0, 0, 0, 0, 0];

    const result = analyzeTornado(source, { targetForecastId: 'target', lowPercentile: 0, highPercentile: 1 });
    const item = result.items.find((candidate) => candidate.assumptionId === 'a')!;

    expect(item.lowValue).toBe(-maximum);
    expect(item.highValue).toBe(maximum);
    expect(item.lowTargetMean).toBe(0);
    expect(item.highTargetMean).toBe(0);
    expect(item.lowDelta).toBe(0);
    expect(item.highDelta).toBe(0);
    expect(item.impact).toBe(0);
    expect([result.baselineTargetMean, item.lowValue, item.highValue, item.lowTargetMean, item.highTargetMean, item.impact].every(Number.isFinite)).toBe(true);
  });
});
