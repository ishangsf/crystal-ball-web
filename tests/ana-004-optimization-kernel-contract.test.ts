import { describe, expect, it } from 'vitest';
import { analyzeOptimization } from '../src/engine/optimization';
import type { OptimizationDefinition, OptimizationEvaluator } from '../src/engine/optimization';

function makeDefinition(overrides: Partial<OptimizationDefinition> = {}): OptimizationDefinition {
  return {
    id: 'ana-004-kernel',
    name: '确定性网格搜索合同',
    variables: [{ id: 'x', name: 'X', values: [0, 1, 2] }],
    objective: { forecastId: 'score', direction: 'maximize' },
    constraints: [],
    ...overrides,
  };
}

describe('ANA-004 deterministic optimization kernel contract', () => {
  it('isolates evaluator input mutations from recorded candidates and later combinations', () => {
    const result = analyzeOptimization(makeDefinition({
      variables: [
        { id: 'x', name: 'X', values: [0, 1] },
        { id: 'y', name: 'Y', values: [10, 20] },
      ],
    }), (values) => {
      values.x = 999;
      delete values.y;
      return { score: 1 };
    });

    expect(result.evaluations.map((evaluation) => evaluation.values)).toEqual([
      { x: 0, y: 10 },
      { x: 0, y: 20 },
      { x: 1, y: 10 },
      { x: 1, y: 20 },
    ]);
  });

  it('keeps only in-grid range values when the upper bound is materially off-grid', () => {
    const result = analyzeOptimization(makeDefinition({
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1, step: 0.3 } }],
    }), (values) => ({ score: values.x }));

    expect(result.evaluations.map((evaluation) => evaluation.values.x)).toEqual([0, 0.3, 0.6, 0.8999999999999999]);
    expect(result.totalCombinations).toBe(4);
  });

  it('returns no optimum or frontier when every candidate violates a constraint', () => {
    const result = analyzeOptimization(makeDefinition({
      constraints: [{ forecastId: 'limit', operator: 'less-than-or-equal', value: -1 }],
    }), (values) => ({ score: values.x, limit: values.x }));

    expect(result.evaluatedCombinations).toBe(3);
    expect(result.feasibleCombinations).toBe(0);
    expect(result.best).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
  });

  it('gates partial results after cancellation while retaining evaluated audit rows', () => {
    let cancel = false;
    const result = analyzeOptimization(makeDefinition({
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2] }],
    }), (values) => {
      if (values.x === 1) cancel = true;
      return { score: values.x };
    }, { shouldCancel: () => cancel });

    expect(result.stopped).toBe(true);
    expect(result.evaluatedCombinations).toBe(2);
    expect(result.evaluations.map((evaluation) => evaluation.values)).toEqual([{ x: 0 }, { x: 1 }]);
    expect(result.best).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
  });

  it('deduplicates repeated objectives and stably sorts the Pareto frontier by declared variables', () => {
    const definition = makeDefinition({
      variables: [{ id: 'x', name: 'X', values: [2, 0, 1] }],
      objective: { forecastId: 'benefit', direction: 'maximize' },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' },
        { forecastId: 'risk', direction: 'minimize' },
      ],
    });
    const evaluate = (values: Record<string, number>) => ({ benefit: values.x, risk: values.x });

    const first = analyzeOptimization(definition, evaluate);
    const repeated = analyzeOptimization(definition, evaluate);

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
    expect(first.paretoFrontier.map((evaluation) => evaluation.values)).toEqual([{ x: 0 }, { x: 1 }, { x: 2 }]);
    expect(first.paretoFrontier.every((evaluation) => evaluation.objectiveValues.length === 2)).toBe(true);
    expect(first.paretoFrontier[0]?.objectiveValues).toHaveLength(2);
  });

  it('reports controlled Chinese diagnostics for malformed evaluator results', () => {
    const malformedResults: unknown[] = [null, [], 'not-an-object'];
    for (const malformed of malformedResults) {
      const evaluate = (() => malformed) as OptimizationEvaluator;
      expect(() => analyzeOptimization(makeDefinition({ variables: [{ id: 'x', name: 'X', values: [0] }] }), evaluate))
        .toThrow('计算结果必须是预测对象');
    }
  });
});
