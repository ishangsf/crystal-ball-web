import { describe, expect, it } from 'vitest';
import {
  MAX_INNER_TRIALS,
  MAX_OUTER_TRIALS,
  MAX_TOTAL_TRIALS,
  runTwoDimensionalSimulation,
} from '../src/engine/twoDimensional';
import type { RuntimeModel } from '../src/engine/types';

function model(overrides: Partial<RuntimeModel> = {}): RuntimeModel {
  return {
    id: 'toxic-waste-2d-test',
    name: '二维测试模型',
    assumptions: [
      { id: 'uncertainty', name: '浓度', address: 'C6', distribution: { type: 'uniform', minimum: 80, maximum: 120 } },
      { id: 'variability', name: '体积', address: 'C5', distribution: { type: 'normal', mean: 2, standardDeviation: 0.1 } },
    ],
    forecasts: [{ id: 'risk', name: '风险', address: 'C9' }],
    evaluate: (assumptions) => ({ risk: assumptions.uncertainty * assumptions.variability }),
    ...overrides,
  };
}

const options = {
  outerTrials: 4,
  innerTrials: 5,
  seed: 999,
  uncertaintyAssumptionIds: ['uncertainty'],
  variabilityAssumptionIds: ['variability'],
};

describe('二维仿真核心合同', () => {
  it('按外层/内层分组采样并保留完整全局索引', () => {
    const result = runTwoDimensionalSimulation(model(), options);
    const series = result.forecasts.risk;
    expect(result.requestedOuterTrials).toBe(4);
    expect(result.requestedInnerTrials).toBe(5);
    expect(result.requestedTrials).toBe(20);
    expect(result.completedOuterTrials).toBe(4);
    expect(result.completedInnerTrials).toBe(20);
    expect(result.completedTrials).toBe(20);
    expect(result.calculationErrors).toBe(0);
    expect(series.values).toHaveLength(20);
    expect(series.trialIndexes).toEqual([...Array(20).keys()]);
    expect(series.outerValues).toHaveLength(4);
    expect(series.outerTrialIndexes).toEqual([0, 1, 2, 3]);
    expect(series.statistics.count).toBe(20);
    expect(series.outerStatistics.count).toBe(4);
    expect(series.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(20);
    expect(series.outerHistogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(4);
    expect(result.perOuter).toHaveLength(options.outerTrials);
    for (const [outerIndex, record] of result.perOuter!.entries()) {
      const start = outerIndex * options.innerTrials;
      expect(record.outerTrialIndex).toBe(outerIndex);
      expect(Object.keys(record.uncertaintyValues)).toEqual(['uncertainty']);
      expect(Object.values(record.uncertaintyValues).every(Number.isFinite)).toBe(true);
      expect(record.successfulInnerTrials).toBe(options.innerTrials);
      expect(record.calculationErrors).toBe(0);
      expect(record.forecasts.risk.values).toEqual(series.values.slice(start, start + options.innerTrials));
      expect(record.forecasts.risk.trialIndexes).toEqual(series.trialIndexes.slice(start, start + options.innerTrials));
      expect(record.forecasts.risk.statistics.count).toBe(options.innerTrials);
      expect(record.forecasts.risk.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(options.innerTrials);
      expect(series.outerValues[outerIndex]).toBe(record.forecasts.risk.statistics.mean);
      expect(series.outerTrialIndexes[outerIndex]).toBe(record.outerTrialIndex);
    }
  });

  it('同一外层内固定不确定性、逐次重采样变异性，并由对应内层预测反算外层均值', () => {
    const sampled: Array<{ uncertainty: number; variability: number }> = [];
    const result = runTwoDimensionalSimulation(model({
      evaluate: (assumptions) => {
        sampled.push({ uncertainty: assumptions.uncertainty, variability: assumptions.variability });
        return { risk: assumptions.uncertainty * assumptions.variability };
      },
    }), options);
    const series = result.forecasts.risk;

    expect(sampled).toHaveLength(options.outerTrials * options.innerTrials);
    for (let outerIndex = 0; outerIndex < options.outerTrials; outerIndex += 1) {
      const start = outerIndex * options.innerTrials;
      const group = sampled.slice(start, start + options.innerTrials);
      const innerValues = series.values.slice(start, start + options.innerTrials);
      expect(new Set(group.map((item) => item.uncertainty)).size).toBe(1);
      expect(new Set(group.map((item) => item.variability)).size).toBeGreaterThan(1);
      expect(series.outerValues[outerIndex]).toBeCloseTo(innerValues.reduce((sum, value) => sum + value, 0) / innerValues.length, 12);
      expect(series.trialIndexes.slice(start, start + options.innerTrials)).toEqual(
        Array.from({ length: options.innerTrials }, (_, innerIndex) => outerIndex * options.innerTrials + innerIndex),
      );
    }
  });

  it('固定种子、配置和模型产生完全一致的可追溯结果', () => {
    const first = runTwoDimensionalSimulation(model(), options);
    const second = runTwoDimensionalSimulation(model(), options);
    // runId/createdAt are per-execution lineage fields; numerical payload and
    // configuration must be identical for a fixed model and seed.
    expect({ ...second, runId: undefined, createdAt: undefined })
      .toEqual({ ...first, runId: undefined, createdAt: undefined });
    expect(second.runId).not.toBe(first.runId);
    expect(second.createdAt).toBeTruthy();
    expect(first.runId).toContain('-2d-4x5');
    expect(first.modelHash).toMatch(/^fnv1a64:[a-f0-9]{16}$/);
    expect(first.resultVersion).toBe('2d-1.0.0');
  });

  it('拒绝缺失、重复或冲突的分组以及重复模型标识', () => {
    expect(() => runTwoDimensionalSimulation(model(), { ...options, uncertaintyAssumptionIds: [] }))
      .toThrow('至少需要一个外层不确定性假设');
    expect(() => runTwoDimensionalSimulation(model(), { ...options, variabilityAssumptionIds: ['variability', 'variability'] }))
      .toThrow('内层变异性假设不能重复');
    expect(() => runTwoDimensionalSimulation(model(), { ...options, uncertaintyAssumptionIds: ['uncertainty'], variabilityAssumptionIds: ['uncertainty'] }))
      .toThrow('不能同时属于不确定性和变异性');
    expect(() => runTwoDimensionalSimulation(model(), { ...options, uncertaintyAssumptionIds: ['unknown'] }))
      .toThrow('不确定性假设“unknown”不存在');
    expect(() => runTwoDimensionalSimulation(model({ assumptions: [{ ...model().assumptions[0] }, { ...model().assumptions[1], id: 'uncertainty' }] }), options))
      .toThrow('假设标识必须唯一');
    expect(() => runTwoDimensionalSimulation(model({ forecasts: [{ id: 'risk', name: '风险', address: 'C9' }, { id: 'risk', name: '重复风险', address: 'D9' }] }), options))
      .toThrow('预测标识必须唯一');
  });

  it('拒绝非法次数、种子和超安全整数总试验数', () => {
    expect(() => runTwoDimensionalSimulation(model(), { ...options, outerTrials: Number.NaN })).toThrow('外层仿真次数必须是有限数值');
    expect(() => runTwoDimensionalSimulation(model(), { ...options, innerTrials: 0 })).toThrow('内层仿真次数必须是大于 0 的安全整数');
    expect(() => runTwoDimensionalSimulation(model(), { ...options, seed: Number.POSITIVE_INFINITY })).toThrow('随机种子必须是安全整数');
    expect(() => runTwoDimensionalSimulation(model(), { ...options, outerTrials: Number.MAX_SAFE_INTEGER, innerTrials: 2 })).toThrow('乘积必须是安全整数');
  });

  it('超出二维资源上限时在任何 evaluator 调用前给出中文诊断', () => {
    let evaluations = 0;
    const guarded = model({ evaluate: () => {
      evaluations += 1;
      return { risk: 1 };
    } });
    expect(() => runTwoDimensionalSimulation(guarded, { ...options, outerTrials: MAX_OUTER_TRIALS + 1, innerTrials: 1 }))
      .toThrow(`外层仿真次数不能超过 ${MAX_OUTER_TRIALS}`);
    expect(() => runTwoDimensionalSimulation(guarded, { ...options, outerTrials: 1, innerTrials: MAX_INNER_TRIALS + 1 }))
      .toThrow(`内层仿真次数不能超过 ${MAX_INNER_TRIALS}`);
    expect(() => runTwoDimensionalSimulation(guarded, { ...options, outerTrials: 1_000, innerTrials: 1_001 }))
      .toThrow(`二维仿真总试验数不能超过 ${MAX_TOTAL_TRIALS}`);
    expect(evaluations).toBe(0);
  });

  it('遇到非有限预测时按 stopOnError 传播错误且不伪造结果', () => {
    let calls = 0;
    const failing = model({ evaluate: (assumptions) => {
      calls += 1;
      return { risk: calls === 2 ? Number.NaN : assumptions.uncertainty * assumptions.variability };
    } });
    const continueResult = runTwoDimensionalSimulation(failing, { ...options, stopOnError: false });
    expect(continueResult.calculationErrors).toBe(1);
    expect(continueResult.completedTrials).toBe(20);
    expect(continueResult.forecasts.risk.values).toHaveLength(19);
    expect(continueResult.forecasts.risk.trialIndexes).toEqual([...Array(20).keys()].filter((index) => index !== 1));
    expect(continueResult.forecasts.risk.outerTrialIndexes).toEqual([0, 1, 2, 3]);
    expect(continueResult.forecasts.risk.outerValues).toHaveLength(4);
    expect(continueResult.diagnostics.join(' ')).toContain('非有限');

    const stopped = runTwoDimensionalSimulation(model({ evaluate: () => ({ risk: Number.NaN }) }), { ...options, stopOnError: true });
    expect(stopped.calculationErrors).toBe(1);
    expect(stopped.completedTrials).toBe(1);
    expect(stopped.completedOuterTrials).toBe(1);
    expect(stopped.forecasts.risk.values).toHaveLength(0);
    expect(stopped.diagnostics).toContain('预测计算返回了非有限数值。');
  });

  it('整组内层失败时 outerTrialIndexes 保留真实外层编号，不按 outerValues 位置重编号', () => {
    let calls = 0;
    const result = runTwoDimensionalSimulation(model({ evaluate: (assumptions) => {
      calls += 1;
      return { risk: calls <= options.innerTrials ? Number.NaN : assumptions.uncertainty * assumptions.variability };
    } }), { ...options, stopOnError: false });

    expect(result.completedOuterTrials).toBe(options.outerTrials);
    expect(result.completedInnerTrials).toBe(options.outerTrials * options.innerTrials);
    expect(result.calculationErrors).toBe(options.innerTrials);
    expect(result.forecasts.risk.outerValues).toHaveLength(options.outerTrials - 1);
    expect(result.forecasts.risk.outerTrialIndexes).toEqual([1, 2, 3]);
    expect(result.forecasts.risk.trialIndexes).toEqual(Array.from(
      { length: options.outerTrials * options.innerTrials - options.innerTrials },
      (_, index) => index + options.innerTrials,
    ));
    expect(result.perOuter).toHaveLength(options.outerTrials);
    expect(result.perOuter![0]).toEqual(expect.objectContaining({
      outerTrialIndex: 0,
      successfulInnerTrials: 0,
      calculationErrors: options.innerTrials,
    }));
    expect(result.perOuter![0]!.forecasts.risk.values).toEqual([]);
    expect(result.perOuter![1]!.forecasts.risk.trialIndexes).toEqual([5, 6, 7, 8, 9]);
  });

  it('拒绝空预测模型', () => {
    expect(() => runTwoDimensionalSimulation(model({ forecasts: [] }), options)).toThrow('至少需要一个预测变量');
  });
});
