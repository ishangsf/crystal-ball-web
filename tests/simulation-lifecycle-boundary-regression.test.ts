import { describe, expect, it } from 'vitest';
import { createSimulationRun, advanceSimulation, snapshotSimulation } from '../src/engine/simulation';
import type { RuntimeModel } from '../src/engine/types';

const emptyAssumptionModel: RuntimeModel = {
  id: 'empty-assumption-lifecycle',
  name: '无假设确定性模型',
  assumptions: [],
  forecasts: [{ id: 'output', name: '输出', address: 'A1' }],
  evaluate: () => ({ output: 42 }),
};

const noForecastModel: RuntimeModel = {
  id: 'no-forecast-lifecycle',
  name: '无预测模型',
  assumptions: [],
  forecasts: [],
  evaluate: () => ({}),
};

describe('仿真生命周期边界合同', () => {
  it('允许无假设的确定性模型，并保持完整试验状态', () => {
    const run = createSimulationRun(emptyAssumptionModel, 3, 1);
    advanceSimulation(run, Number.POSITIVE_INFINITY);
    const result = snapshotSimulation(run);

    expect(result.completedTrials).toBe(3);
    expect(result.calculationErrors).toBe(0);
    expect(result.forecasts.output.values).toEqual([42, 42, 42]);
    expect(result.forecasts.output.trialIndexes).toEqual([0, 1, 2]);
  });

  it('拒绝没有预测变量的模型，避免生成伪成功结果', () => {
    expect(() => createSimulationRun(noForecastModel, 3, 1))
      .toThrow('模型至少需要一个预测变量，才能启动仿真计算。');
  });

  it('stopOnError 只完成失败试验并可显式继续，不伪造成功值', () => {
    let calls = 0;
    const model: RuntimeModel = {
      ...emptyAssumptionModel,
      id: 'stop-error-lifecycle',
      evaluate: () => {
        if (calls++ === 0) throw new Error('预期计算错误');
        return { output: calls };
      },
    };
    const run = createSimulationRun(model, 3, 1);
    advanceSimulation(run, 3, true);
    expect(run.completedTrials).toBe(1);
    expect(run.calculationErrors).toBe(1);
    expect(run.forecastValues.output).toEqual([]);
    expect(run.successfulTrialIndexes).toEqual([]);
    advanceSimulation(run, 3);
    expect(run.completedTrials).toBe(3);
    expect(run.calculationErrors).toBe(1);
    expect(run.forecastValues.output).toEqual([2, 3]);
    expect(run.successfulTrialIndexes).toEqual([1, 2]);
  });

  it('全部预测计算失败时保留 JSON 安全的空序列统计，且错误结果不能当作有效成功统计', () => {
    const allFailures: RuntimeModel = {
      id: 'all-failures-json-safe',
      name: '全部预测失败模型',
      assumptions: [
        { id: 'input-a', name: '输入 A', address: 'A1', distribution: { type: 'uniform', minimum: 1, maximum: 2 } },
        { id: 'input-b', name: '输入 B', address: 'A2', distribution: { type: 'uniform', minimum: 3, maximum: 4 } },
      ],
      forecasts: [
        { id: 'output-a', name: '输出 A', address: 'B1' },
        { id: 'output-b', name: '输出 B', address: 'B2' },
      ],
      evaluate: () => {
        throw new Error('每次试验都失败');
      },
    };
    const run = createSimulationRun(allFailures, 4, 7);
    advanceSimulation(run, 4);
    const result = snapshotSimulation(run);
    const serialized = JSON.stringify(result);
    const restored = JSON.parse(serialized) as typeof result;

    expect(result.completedTrials).toBe(4);
    expect(result.calculationErrors).toBe(4);
    expect(result.calculationErrors).toBeGreaterThan(0);
    expect(serialized).not.toContain('null');

    for (const series of [...Object.values(result.assumptions), ...Object.values(result.forecasts)]) {
      expect(series.values).toEqual([]);
      expect(series.trialIndexes).toEqual([]);
      expect(series.statistics).toMatchObject({ count: 0, percentiles: {} });
      expect(Object.values(series.statistics).filter((value): value is number => typeof value === 'number').every(Number.isFinite)).toBe(true);
    }

    for (const series of [...Object.values(restored.assumptions), ...Object.values(restored.forecasts)]) {
      expect(series.values).toEqual([]);
      expect(series.trialIndexes).toEqual([]);
      expect(series.statistics.count).toBe(0);
      expect(Object.values(series.statistics).filter((value): value is number => typeof value === 'number').every(Number.isFinite)).toBe(true);
    }
  });
});
