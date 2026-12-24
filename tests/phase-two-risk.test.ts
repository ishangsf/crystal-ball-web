import { expect, it } from 'vitest';
import { analyzeRiskGrid, gridBudget, type RiskGridConfig } from '../src/engine/riskGrid';
import { analyzeDecisionTable } from '../src/engine/decisionTable';
import type { RuntimeModel } from '../src/engine/types';

const config: RiskGridConfig = {
  definition: { id: 'choices', name: '方案', variables: [{ id: 'choice', name: '方案', values: [0, 1] }], targetForecastId: 'loss' },
  trials: 1000, seed: 999, reviewSeed: 20261215, objective: 'mean', direction: 'minimize',
  minimumAttainment: 0, events: [{ forecastId: 'loss', operator: '<=', threshold: 0.35 }],
};
function model({ choice }: Record<string, number>): RuntimeModel {
  return {
    id: 'loss-' + choice, name: '损失',
    assumptions: [{ id: 'x', address: 'A1', name: '输入', distribution: { type: 'uniform', minimum: 0, maximum: 1 } }],
    forecasts: [{ id: 'loss', address: 'A2', name: '损失' }, { id: 'input', address: 'A3', name: '输入' }],
    evaluate: ({ x }) => ({ loss: choice ? 0.3 : x ** 2, input: x }),
  };
}
it('期望值代入选择 A，逐方案模拟与独立复核均选择 B', async () => {
  const fixed = analyzeDecisionTable(config.definition, values => model(values).evaluate({ x: 0.5 }));
  expect(fixed.rows.map(r => r.targetValue)).toEqual([0.25, 0.3]);
  const run = await analyzeRiskGrid({ ...config, trials: 20000 }, model);
  expect(run?.totalTrials).toBe(80000);
  expect(run?.recommendation).toBe(1);
  for (const pass of [run!.search, run!.review]) {
    expect(Math.abs(pass.rows[0].mean - 1 / 3)).toBeLessThan(0.01);
    expect(pass.rows[1].mean).toBe(0.3);
    expect(pass.comparisons[0].advantage[0]).toBeGreaterThan(0);
  }
  expect(run?.search.rows[0].mean).not.toBe(run?.review.rows[0].mean);
}, 15000);
it('共用随机输入，平局与复核分歧均不推荐', async () => {
  const tie = await analyzeRiskGrid(config, () => model({ choice: 0 }));
  expect(tie?.recommendation).toBeNull();
  expect(tie?.search.comparisons[0].advantage).toEqual([0, 0]);
  const close = await analyzeRiskGrid(config, values => {
    const source = model(values);
    if (values.choice) source.evaluate = ({ x }) => ({ loss: 1 / 3, input: x });
    return source;
  });
  expect(close?.recommendation).toBeNull();
});
it('联合条件按同一试验计数，约束区间跨线时阻止推荐', async () => {
  const events: RiskGridConfig['events'] = [...config.events, { forecastId: 'input', operator: '>=', threshold: 0.6 }];
  const run = await analyzeRiskGrid({ ...config, events, minimumAttainment: 0.4 }, model);
  expect(run?.search.rows[0].hits).toBe(0);
  expect(run?.search.rows[1].eligibility).toBe('uncertain');
  expect(run?.recommendation).toBeNull();
  const constrained = await analyzeRiskGrid({ ...config, events, minimumAttainment: 0.2 }, model);
  expect(constrained?.recommendation).toBe(1);
});
it('按 P90 或最大联合达标率优化', async () => {
  expect((await analyzeRiskGrid({ ...config, objective: 'p90' }, model))?.recommendation).toBe(1);
  expect((await analyzeRiskGrid({ ...config, objective: 'attainment', direction: 'maximize' }, model))?.recommendation).toBe(1);
});
it('拒绝重复种子、超预算、条件错误和仿真错误', async () => {
  expect(() => gridBudget({ ...config, reviewSeed: config.seed })).toThrow('不同');
  expect(() => gridBudget({ ...config, trials: 100001 })).toThrow('预算');
  await expect(analyzeRiskGrid({ ...config, events: [{ ...config.events[0], forecastId: 'missing' }] }, model)).rejects.toThrow('未知');
  await expect(analyzeRiskGrid(config, v => ({ ...model(v), evaluate: () => ({ loss: NaN, input: 0 }) }))).rejects.toThrow('计算失败');
});
it.each([128, 2400, 4000])('第 %i 次后取消不返回任何推荐', async n => {
  const controller = new AbortController();
  const run = await analyzeRiskGrid(config, model, { signal: controller.signal, progress: completed => {
    if (completed >= n) controller.abort();
  } });
  expect(run).toBeUndefined();
});

it('配对差虽为常数但目标区间重叠时不强行排序', async () => {
  const run = await analyzeRiskGrid(config, v => ({
    ...model(v), evaluate: ({ x }) => ({ loss: x + v.choice * 0.001, input: x }),
  }));
  expect(run?.search.comparisons[0].advantage[0]).toBeGreaterThan(0);
  expect(run?.search.comparisons[0].separated).toBe(false);
  expect(run?.recommendation).toBeNull();
});
