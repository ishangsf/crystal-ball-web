import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  advanceTwoDimensionalRun,
  createTwoDimensionalRun,
  runTwoDimensionalSimulation,
  snapshotTwoDimensionalRun,
} from '../src/engine/twoDimensional';
import type { TwoDimensionalSimulationOptions } from '../src/engine/twoDimensional';
import type { RuntimeModel } from '../src/engine/types';

function model(overrides: Partial<RuntimeModel> = {}): RuntimeModel {
  return {
    id: 'two-dimensional-incremental-test',
    name: '二维增量测试模型',
    assumptions: [
      { id: 'uncertainty', name: '外层不确定性', address: 'C5', distribution: { type: 'uniform', minimum: 80, maximum: 120 } },
      { id: 'variability', name: '内层变异性', address: 'C6', distribution: { type: 'normal', mean: 2, standardDeviation: 0.1 } },
    ],
    forecasts: [{ id: 'risk', name: '风险', address: 'C9' }],
    evaluate: (assumptions) => ({ risk: assumptions.uncertainty * assumptions.variability }),
    ...overrides,
  };
}

const options: TwoDimensionalSimulationOptions = {
  outerTrials: 4,
  innerTrials: 5,
  seed: 999,
  uncertaintyAssumptionIds: ['uncertainty'],
  variabilityAssumptionIds: ['variability'],
};

function runIncrementally(batchSize: number, currentModel = model(), currentOptions = options) {
  const run = createTwoDimensionalRun(currentModel, currentOptions);
  const progress: number[] = [];
  while (!run.stopped && run.completedOuterTrials < run.outerTrials) {
    const before = run.completedInnerTrials;
    const advanced = advanceTwoDimensionalRun(run, batchSize);
    expect(advanced).toBeGreaterThan(0);
    expect(advanced).toBeLessThanOrEqual(batchSize);
    expect(run.completedInnerTrials).toBeGreaterThan(before);
    expect(run.completedInnerTrials).toBeLessThanOrEqual(run.requestedTrials);
    expect(run.completedOuterTrials).toBeLessThanOrEqual(run.outerTrials);
    progress.push(run.completedInnerTrials);
  }
  return { result: snapshotTwoDimensionalRun(run), progress };
}

describe('二维仿真增量状态机合同', () => {
  afterEach(() => vi.useRealTimers());

  it('批大小为 1、内层部分、外层边界和超大批量均与同步封装逐项一致', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const expected = runTwoDimensionalSimulation(model(), options);

    for (const batchSize of [1, 2, 3, 5, 6, 1000]) {
      vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
      const actual = runIncrementally(batchSize).result;
      expect({ ...actual, runId: undefined }).toEqual({ ...expected, runId: undefined });
      expect(actual.runId).toMatch(/-2d-4x5$/);
      expect(actual.forecasts.risk.values.every(Number.isFinite)).toBe(true);
      expect(actual.forecasts.risk.trialIndexes).toEqual([...Array(options.outerTrials * options.innerTrials).keys()]);
    }
  });

  it('增量推进报告单调且不会跨越二维乘积或重排全局索引', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const { result, progress } = runIncrementally(3);
    expect(progress).toEqual([...progress].sort((left, right) => left - right));
    expect(progress.at(-1)).toBe(options.outerTrials * options.innerTrials);
    expect(result.forecasts.risk.trialIndexes).toEqual([...Array(result.requestedTrials).keys()]);
    expect(result.forecasts.risk.outerTrialIndexes).toEqual([...Array(result.requestedOuterTrials).keys()]);
  });

  it('stopOnError=false 会完成所有批次并保留真实错误索引，stopOnError=true 在错误后不产生成功快照', () => {
    let calls = 0;
    const failingModel = model({
      evaluate: (assumptions) => {
        calls += 1;
        if (calls === 3) return { risk: Number.NaN };
        return { risk: assumptions.uncertainty * assumptions.variability };
      },
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const continued = runIncrementally(2, failingModel, { ...options, stopOnError: false }).result;
    expect(continued.completedTrials).toBe(options.outerTrials * options.innerTrials);
    expect(continued.calculationErrors).toBe(1);
    expect(continued.forecasts.risk.trialIndexes).toEqual([...Array(20).keys()].filter((index) => index !== 2));

    calls = 0;
    vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const stopped = runIncrementally(2, failingModel, { ...options, stopOnError: true }).result;
    expect(stopped.calculationErrors).toBe(1);
    expect(stopped.completedTrials).toBe(3);
    expect(stopped.completedOuterTrials).toBe(1);
    expect(stopped.forecasts.risk.values).toHaveLength(2);
    expect(stopped.forecasts.risk.trialIndexes).toEqual([0, 1]);
  });

  it('外层抽样错误按内层乘积计数，且 stopOnError 仍不伪造有限预测值', () => {
    const invalidOuter = model({
      assumptions: [
        { id: 'uncertainty', name: '外层不确定性', address: 'C5', distribution: { type: 'uniform', minimum: Number.NaN, maximum: 120 } },
        { id: 'variability', name: '内层变异性', address: 'C6', distribution: { type: 'normal', mean: 2, standardDeviation: 0.1 } },
      ],
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const continued = runIncrementally(2, invalidOuter, { ...options, stopOnError: false }).result;
    expect(continued.completedTrials).toBe(20);
    expect(continued.calculationErrors).toBe(20);
    expect(continued.forecasts.risk.values).toEqual([]);
    expect(continued.perOuter?.every((item) => item.calculationErrors === options.innerTrials)).toBe(true);

    vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const stopped = runIncrementally(2, invalidOuter, { ...options, stopOnError: true }).result;
    expect(stopped.completedTrials).toBe(5);
    expect(stopped.completedOuterTrials).toBe(1);
    expect(stopped.calculationErrors).toBe(5);
    expect(stopped.forecasts.risk.values).toEqual([]);
  });
});
