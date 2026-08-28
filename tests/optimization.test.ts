import { describe, expect, it } from 'vitest';
import { analyzeOptimization } from '../src/engine/optimization';

describe('优化算法', () => {
  const definition = {
    id: 'opt-1', name: '组合优化',
    variables: [{ id: 'x', name: '变量 X', values: [0, 1, 2] }, { id: 'y', name: '变量 Y', values: [0, 1] }],
    objective: { forecastId: 'score', direction: 'maximize' as const },
    constraints: [{ forecastId: 'total', operator: 'less-than-or-equal' as const, value: 2 }],
  };

  it('在约束内返回最优组合并汇报进度', () => {
    const progress: number[] = [];
    const result = analyzeOptimization(definition, (values) => ({ score: values.x * 3 + values.y, total: values.x + values.y }), { onProgress: (completed) => progress.push(completed) });
    expect(result.totalCombinations).toBe(6);
    expect(result.feasibleCombinations).toBe(5);
    expect(result.best?.values).toEqual({ x: 2, y: 0 });
    expect(result.best?.objectiveValue).toBe(6);
    expect(progress.at(-1)).toBe(6);
  });

  it('支持最小化、目标值和取消', () => {
    const minimum = analyzeOptimization({ ...definition, objective: { forecastId: 'score', direction: 'minimize' as const }, constraints: [] }, (values) => ({ score: values.x + values.y }));
    expect(minimum.best?.values).toEqual({ x: 0, y: 0 });
    const target = analyzeOptimization({ ...definition, objective: { forecastId: 'score', direction: 'target' as const, targetValue: 4 }, constraints: [] }, (values) => ({ score: values.x * 2 + values.y }));
    expect(target.best?.objectiveValue).toBe(4);
    const stopped = analyzeOptimization(definition, (values) => ({ score: values.x, total: values.x + values.y }), { shouldCancel: () => true });
    expect(stopped.stopped).toBe(true);
    expect(stopped.evaluatedCombinations).toBe(0);
  });

  it('拒绝超出最大评估次数和不存在目标值', () => {
    expect(() => analyzeOptimization(definition, () => ({ score: 1, total: 1 }), { maximumEvaluations: 2 })).toThrow('超过最大评估次数');
    expect(() => analyzeOptimization(definition, () => ({ total: 1 }))).toThrow('有限数值');
  });

  it('支持范围加步长的连续决策变量，并把展开值纳入约束和进度', () => {
    const progress: number[] = [];
    const result = analyzeOptimization({
      id: 'continuous-1',
      name: '连续范围优化',
      variables: [{ id: 'x', name: '连续变量 X', range: { lower: 0, upper: 1, step: 0.25 } }],
      objective: { forecastId: 'score', direction: 'maximize' as const },
      constraints: [{ forecastId: 'total', operator: 'less-than-or-equal' as const, value: 0.75 }],
    }, (values) => ({ score: values.x, total: values.x }), { onProgress: (completed) => progress.push(completed) });

    expect(result.totalCombinations).toBe(5);
    expect(result.evaluatedCombinations).toBe(5);
    expect(result.feasibleCombinations).toBe(4);
    expect(result.best?.values).toEqual({ x: 0.75 });
    expect(result.definition.variables[0]?.range).toEqual({ lower: 0, upper: 1, step: 0.25 });
    expect(progress).toEqual([1, 2, 3, 4, 5]);
  });

  it('拒绝同时提供离散值和范围、反向范围及过密步长', () => {
    const base = { ...definition, variables: [{ id: 'x', name: 'X', values: [0, 1] }] };
    expect(() => analyzeOptimization({ ...base, variables: [{ id: 'x', name: 'X', values: [0], range: { lower: 0, upper: 1, step: 1 } }] }, () => ({ score: 0 }))).toThrow('只能提供离散值或范围步长');
    expect(() => analyzeOptimization({ ...base, variables: [{ id: 'x', name: 'X', range: { lower: 2, upper: 1, step: 1 } }] }, () => ({ score: 0 }))).toThrow('下限不能大于上限');
    expect(() => analyzeOptimization({ ...base, variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1, step: 0 } }] }, () => ({ score: 0 }))).toThrow('步长必须大于 0');
  });

  it('计算多目标 Pareto 前沿，同时保留首目标最优解兼容字段', () => {
    const result = analyzeOptimization({
      id: 'multi-1',
      name: '多目标优化',
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2] }],
      objective: { forecastId: 'benefit', direction: 'maximize' as const },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' as const },
        { forecastId: 'risk', direction: 'minimize' as const },
      ],
      constraints: [],
    }, (values) => ({ benefit: values.x, risk: values.x }));

    expect(result.best?.values).toEqual({ x: 2 });
    expect(result.paretoFrontier.map((item) => item.values)).toEqual([{ x: 0 }, { x: 1 }, { x: 2 }]);
    expect(result.paretoFrontier.every((item) => item.objectiveValues.length === 2)).toBe(true);
  });

  it('拒绝空多目标列表和多目标缺失预测值', () => {
    const base = { ...definition, variables: [{ id: 'x', name: 'X', values: [0] }] };
    expect(() => analyzeOptimization({ ...base, objectives: [] }, () => ({ score: 1 }))).toThrow('至少需要一个目标');
    expect(() => analyzeOptimization({ ...base, objectives: [{ forecastId: 'score', direction: 'maximize' as const }, { forecastId: 'missing', direction: 'maximize' as const }] }, () => ({ score: 1 }))).toThrow('第 2 个目标预测');
  });

  it('大规模单目标评估保持紧凑 Pareto 前沿', () => {
    const result = analyzeOptimization({
      id: 'large-frontier',
      name: '大规模前沿',
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 4_999, step: 1 } }],
      objective: { forecastId: 'score', direction: 'maximize' as const },
      constraints: [],
    }, (values) => ({ score: values.x }), { maximumEvaluations: 5_000 });
    expect(result.evaluatedCombinations).toBe(5_000);
    expect(result.paretoFrontier).toHaveLength(1);
    expect(result.paretoFrontier[0]?.values).toEqual({ x: 4_999 });
  });
});
