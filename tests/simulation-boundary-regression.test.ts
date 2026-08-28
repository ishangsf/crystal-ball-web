import { describe, expect, it } from 'vitest';
import { createSimulationRun, runSimulation } from '../src/engine/simulation';
import type { RuntimeModel } from '../src/engine/types';

const model: RuntimeModel = {
  id: 'simulation-boundary-model',
  name: '仿真边界模型',
  assumptions: [],
  forecasts: [{ id: 'output', name: '输出', address: 'A1' }],
  evaluate: () => ({ output: 1 }),
};

describe('仿真试验次数边界合同', () => {
  it('拒绝非有限试验次数，避免生成 NaN 或 Infinity 运行状态', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => createSimulationRun(model, value, 1)).toThrow('试验次数必须是有限数值。');
    }
  });

  it('拒绝超过安全整数的试验次数，避免进度和索引失真', () => {
    expect(() => createSimulationRun(model, Number.MAX_SAFE_INTEGER + 1, 1))
      .toThrow('试验次数必须能归一为安全整数。');
  });

  it('保留合法小数向下取整，并完整执行归一后的试验数', () => {
    const result = runSimulation(model, 2.9, 1);
    expect(result.requestedTrials).toBe(2);
    expect(result.completedTrials).toBe(2);
    expect(result.calculationErrors).toBe(0);
    expect(result.forecasts.output.values).toEqual([1, 1]);
  });
});
