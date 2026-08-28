import { describe, expect, it } from 'vitest';
import { analyzeOptimization } from '../src/engine/optimization';
import type { OptimizationDefinition } from '../src/engine/optimization';

function definition(overrides: Partial<OptimizationDefinition> = {}): OptimizationDefinition {
  return {
    id: 'optimization-contract',
    name: '优化合同基准',
    variables: [{ id: 'x', name: 'X', values: [0, 1, 2] }],
    objective: { forecastId: 'score', direction: 'maximize' },
    constraints: [],
    ...overrides,
  };
}

describe('ANA-004 optimization contract benchmark', () => {
  it('expands decimal ranges with the explicitly supplied floating endpoint and a deterministic cartesian order', () => {
    const progress: Array<[number, number]> = [];
    const result = analyzeOptimization(definition({
      variables: [
        { id: 'x', name: 'X', range: { lower: 0, upper: 0.3, step: 0.1 } },
        { id: 'y', name: 'Y', values: [10, 20] },
      ],
    }), (values) => ({ score: values.x + values.y }), {
      onProgress: (completed, total) => progress.push([completed, total]),
    });

    expect(result.totalCombinations).toBe(8);
    expect(result.evaluations.map((item) => item.values)).toEqual([
      { x: 0, y: 10 }, { x: 0, y: 20 }, { x: 0.1, y: 10 }, { x: 0.1, y: 20 },
      { x: 0.2, y: 10 }, { x: 0.2, y: 20 }, { x: 0.3, y: 10 }, { x: 0.3, y: 20 },
    ]);
    expect(progress).toEqual([[1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [6, 8], [7, 8], [8, 8]]);
  });

  it('rejects cartesian spaces exceeding the explicit cap and unsafe evaluation caps before evaluator execution', () => {
    let executions = 0;
    const evaluate = () => { executions += 1; return { score: 1 }; };
    const threeByThree = definition({
      variables: [
        { id: 'x', name: 'X', values: [0, 1, 2] },
        { id: 'y', name: 'Y', values: [0, 1, 2] },
      ],
    });

    expect(() => analyzeOptimization(threeByThree, evaluate, { maximumEvaluations: 8 })).toThrow('超过最大评估次数');
    expect(() => analyzeOptimization(threeByThree, evaluate, { maximumEvaluations: Number.MAX_SAFE_INTEGER + 1 }))
      .toThrow('安全整数');
    expect(executions).toBe(0);
  });

  it('applies equal and between constraints with only the documented numerical tolerance', () => {
    const equal = analyzeOptimization(definition({
      constraints: [{ forecastId: 'limit', operator: 'equal', value: 1 }],
    }), (values) => ({ score: values.x, limit: values.x === 0 ? 1 + 5e-11 : values.x === 1 ? 1 + 2e-10 : 1 }));
    expect(equal.evaluations.map((item) => item.feasible)).toEqual([true, false, true]);
    expect(equal.feasibleCombinations).toBe(2);

    const between = analyzeOptimization(definition({
      constraints: [{ forecastId: 'limit', operator: 'between', value: 2, upperValue: 3 }],
    }), (values) => ({ score: values.x, limit: values.x === 0 ? 2 - 5e-11 : values.x === 1 ? 3 + 5e-11 : 3 + 2e-10 }));
    expect(between.evaluations.map((item) => item.feasible)).toEqual([true, true, false]);
    expect(between.evaluations[2]?.violations).toEqual(['预测“limit”不满足约束。']);
  });

  it('rejects non-finite objective and constraint outputs without a partial success result', () => {
    expect(() => analyzeOptimization(definition(), () => ({ score: Number.NaN }))).toThrow('未返回第 1 个目标预测的有限数值');
    expect(() => analyzeOptimization(definition({
      constraints: [{ forecastId: 'limit', operator: 'less-than-or-equal', value: 1 }],
    }), (values) => ({ score: values.x, limit: values.x === 1 ? Number.POSITIVE_INFINITY : 0 })))
      .toThrow('优化第 2 组计算结果包含非有限预测值');
  });

  it('returns a stable Pareto frontier and primary best for repeated multi-objective runs', () => {
    const multi = definition({
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
      objective: { forecastId: 'benefit', direction: 'maximize' },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' },
        { forecastId: 'cost', direction: 'minimize' },
      ],
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 0 }],
    });
    const evaluate = (values: Record<string, number>) => ({
      benefit: values.x,
      cost: values.x,
      gate: values.x === 1 ? -1 : 0,
    });
    const first = analyzeOptimization(multi, evaluate);
    const repeated = analyzeOptimization(multi, evaluate);

    expect(repeated.optimizationRunId).not.toBe(first.optimizationRunId);
    expect(Number.isNaN(Date.parse(first.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(repeated.createdAt))).toBe(false);
    expect({
      definition: first.definition,
      evaluations: first.evaluations,
      best: first.best,
      paretoFrontier: first.paretoFrontier,
      counts: [first.totalCombinations, first.evaluatedCombinations, first.feasibleCombinations],
      configuration: first.configuration,
      modelHash: first.modelHash,
    }).toEqual({
      definition: repeated.definition,
      evaluations: repeated.evaluations,
      best: repeated.best,
      paretoFrontier: repeated.paretoFrontier,
      counts: [repeated.totalCombinations, repeated.evaluatedCombinations, repeated.feasibleCombinations],
      configuration: repeated.configuration,
      modelHash: repeated.modelHash,
    });
    expect(first.best?.values).toEqual({ x: 3 });
    expect(first.paretoFrontier.map((item) => item.values)).toEqual([{ x: 0 }, { x: 2 }, { x: 3 }]);
    expect(first.paretoFrontier.map((item) => item.objectiveValues)).toEqual([[0, 0], [2, 2], [3, 3]]);
  });

  it('does not return a partial best result when cancellation interrupts evaluation', () => {
    let cancel = false;
    const result = analyzeOptimization(definition({
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
    }), (values) => {
      if (values.x === 1) cancel = true;
      return { score: values.x };
    }, { shouldCancel: () => cancel });

    expect(result).toMatchObject({ stopped: true, totalCombinations: 4, evaluatedCombinations: 2 });
    expect(result.best).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
  });
});
