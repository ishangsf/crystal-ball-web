import { describe, expect, it } from 'vitest';
import {
  analyzeOptimization,
  OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION,
  OPTIMIZATION_GRID_ALGORITHM_VERSION,
  OPTIMIZATION_RESULT_VERSION,
  type AdaptiveOptimizationDefinition,
  type OptimizationDefinition,
  type OptimizationEvaluation,
} from '../src/engine/optimization';

const lineage = {
  sourceModelId: 'adaptive-contract',
  sourceModelName: '自主确定性优化合同',
  modelHash: 'fnv1a64:0123456789abcdef',
  engineVersion: '0.2.0',
};

const adaptive = (maximumEvaluations: number) => ({
  algorithm: 'deterministic-adaptive' as const,
  maximumEvaluations,
  lineage,
});

function decisionSequence(result: ReturnType<typeof analyzeOptimization>) {
  return result.evaluations.map((item) => ({
    values: item.values,
    objectiveValues: item.objectiveValues,
    phase: item.phase,
    startId: item.startId,
    parentEvaluationIndex: item.parentEvaluationIndex,
  }));
}

function dominates(left: OptimizationEvaluation, right: OptimizationEvaluation) {
  const noWorse = left.objectiveValues[0]! >= right.objectiveValues[0]!
    && left.objectiveValues[1]! <= right.objectiveValues[1]!;
  const strictlyBetter = left.objectiveValues[0]! > right.objectiveValues[0]!
    || left.objectiveValues[1]! < right.objectiveValues[1]!;
  return noWorse && strictlyBetter;
}

describe('ANA-004 deterministic-adaptive 自主优化合同', () => {
  it('默认 grid 保持稳定笛卡尔顺序，并用中文拒绝无 step 连续范围', () => {
    const grid: OptimizationDefinition = {
      id: 'grid-order',
      name: '网格兼容顺序',
      variables: [
        { id: 'x', name: 'X', values: [0, 1] },
        { id: 'y', name: 'Y', values: [10, 20] },
      ],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    const result = analyzeOptimization(grid, ({ x, y }) => ({ score: x + y }), { lineage });
    expect(result.evaluations.map((item) => item.values)).toEqual([
      { x: 0, y: 10 }, { x: 0, y: 20 }, { x: 1, y: 10 }, { x: 1, y: 20 },
    ]);
    expect(result).toMatchObject({
      resultVersion: OPTIMIZATION_RESULT_VERSION,
      randomness: 'none',
      searchSpaceSize: 4,
      exhaustive: true,
      terminationReason: 'exhausted-search-space',
      configuration: {
        algorithm: 'deterministic-grid',
        algorithmVersion: OPTIMIZATION_GRID_ALGORITHM_VERSION,
        evaluationOrder: 'cartesian-model-order',
      },
    });

    const continuous: AdaptiveOptimizationDefinition = {
      ...grid,
      id: 'grid-reject-continuous',
      variables: [{ id: 'x', name: '连续 X', range: { lower: 0, upper: 1 } }],
    };
    expect(() => analyzeOptimization(continuous, ({ x }) => ({ score: x }), { lineage }))
      .toThrow('连续范围必须使用 deterministic-adaptive；网格算法需要范围步长');
  });

  it('连续凸二次在预算内接近已知最优，固定输入逐项复现同一评估序列', () => {
    const definition: AdaptiveOptimizationDefinition = {
      id: 'convex-quadratic',
      name: '连续凸二次',
      variables: [
        { id: 'x', name: 'X', range: { lower: 0, upper: 1 }, initialValue: 0.1 },
        { id: 'y', name: 'Y', range: { lower: 0, upper: 1 }, initialValue: 0.9 },
      ],
      objective: { forecastId: 'loss', direction: 'minimize' },
      constraints: [],
    };
    const evaluate = ({ x, y }: Record<string, number>) => ({ loss: (x - 0.23) ** 2 + (y - 0.77) ** 2 });
    const first = analyzeOptimization(definition, evaluate, adaptive(96));
    const repeated = analyzeOptimization(structuredClone(definition), evaluate, adaptive(96));

    expect(decisionSequence(repeated)).toEqual(decisionSequence(first));
    expect(repeated.optimizationRunId).not.toBe(first.optimizationRunId);
    expect(repeated.modelHash).toBe(first.modelHash);
    expect(first.best).not.toBeNull();
    expect(first.best!.objectiveValue).toBeLessThan(1e-3);
    expect(first.best!.values.x).toBeCloseTo(0.23, 1);
    expect(first.best!.values.y).toBeCloseTo(0.77, 1);
    expect(first.evaluations[0]?.values).toEqual({ x: 0.1, y: 0.9 });
    expect(first.evaluations[0]?.values).not.toEqual({ x: 0, y: 0 });
    expect(first).toMatchObject({
      sourceModelId: lineage.sourceModelId,
      sourceModelName: lineage.sourceModelName,
      modelHash: lineage.modelHash,
      engineVersion: lineage.engineVersion,
      randomness: 'none',
      searchSpaceSize: null,
      exhaustive: false,
      configuration: {
        algorithm: 'deterministic-adaptive',
        algorithmVersion: OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION,
        evaluationOrder: 'deterministic-anchor-low-discrepancy-refinement',
        variableOrder: ['x', 'y'],
        adaptivePolicy: {
          explorationQuota: expect.any(Number),
          startCount: expect.any(Number),
          initialRefinementScale: expect.any(Number),
          shrinkFactor: expect.any(Number),
          minimumScale: expect.any(Number),
          improvementTolerance: expect.any(Number),
        },
      },
    });
    expect(first.optimizationRunId).toMatch(/^optimization-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(first.evaluations.map((item) => item.evaluationIndex)).toEqual(
      Array.from({ length: first.evaluatedCombinations }, (_, index) => index),
    );
  });

  it('大离散空间 adaptive 顺序不是笛卡尔前缀且严格受预算限制', () => {
    const definition: AdaptiveOptimizationDefinition = {
      id: 'discrete-budget',
      name: '大离散空间预算',
      variables: [
        { id: 'x', name: 'X', values: [0, 1, 2, 3] },
        { id: 'y', name: 'Y', values: [10, 20, 30, 40] },
      ],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    const result = analyzeOptimization(definition, ({ x, y }) => ({ score: x + y }), adaptive(6));
    const cartesianPrefix = [
      { x: 0, y: 10 }, { x: 0, y: 20 }, { x: 0, y: 30 },
      { x: 0, y: 40 }, { x: 1, y: 10 }, { x: 1, y: 20 },
    ];
    expect(result.evaluations.map((item) => item.values)).not.toEqual(cartesianPrefix);
    expect(result).toMatchObject({
      searchSpaceSize: 16,
      exhaustive: false,
      evaluatedCombinations: 6,
      terminationReason: 'evaluation-budget-reached',
    });
  });

  it('超过十万个显式值的定义域不依赖函数 spread，仍严格按小预算求值', () => {
    const values = Array.from({ length: 120_001 }, (_, index) => index);
    const definition: AdaptiveOptimizationDefinition = {
      id: 'large-explicit-domain',
      name: '大显式定义域参数栈边界',
      variables: [{ id: 'x', name: 'X', values }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    let evaluatorCalls = 0;

    const result = analyzeOptimization(definition, ({ x }) => {
      evaluatorCalls += 1;
      return { score: x };
    }, adaptive(3));

    expect(evaluatorCalls).toBe(3);
    expect(result).toMatchObject({
      evaluatedCombinations: 3,
      searchSpaceSize: values.length,
      exhaustive: false,
      terminationReason: 'evaluation-budget-reached',
    });
    expect(result.evaluations.every((item) => Number.isFinite(item.values.x))).toBe(true);
  });

  it('Rosenbrock 非凸目标只要求相较所有锚点有真实改进', () => {
    const definition: AdaptiveOptimizationDefinition = {
      id: 'rosenbrock',
      name: 'Rosenbrock 非凸',
      variables: [
        { id: 'x', name: 'X', range: { lower: -2, upper: 2 }, initialValue: -1.2 },
        { id: 'y', name: 'Y', range: { lower: -1, upper: 3 }, initialValue: 1 },
      ],
      objective: { forecastId: 'loss', direction: 'minimize' },
      constraints: [],
    };
    const result = analyzeOptimization(definition, ({ x, y }) => ({ loss: (1 - x) ** 2 + 100 * (y - x ** 2) ** 2 }), adaptive(160));
    const anchorMinimum = Math.min(...result.evaluations.filter((item) => item.phase === 'anchor').map((item) => item.objectiveValue));
    expect(Number.isFinite(anchorMinimum)).toBe(true);
    expect(result.best).not.toBeNull();
    expect(result.best!.objectiveValue).toBeLessThan(anchorMinimum);
    expect(result.diagnostics.join(' ')).toContain('不声明全局最优');
    expect(result.diagnostics.join(' ')).toContain('不声明');
  });

  it('混合显式值、步进范围和连续范围时所有决策值合法有限', () => {
    const definition: AdaptiveOptimizationDefinition = {
      id: 'mixed-domains',
      name: '混合定义域',
      variables: [
        { id: 'choice', name: '显式选择', values: [1, 3, 7] },
        { id: 'step', name: '步进范围', range: { lower: 0, upper: 1, step: 0.25 } },
        { id: 'continuous', name: '连续范围', range: { lower: -2, upper: 2 } },
      ],
      objective: { forecastId: 'score', direction: 'minimize' },
      constraints: [],
    };
    const result = analyzeOptimization(definition, ({ choice, step, continuous }) => ({
      score: (choice - 3) ** 2 + (step - 0.5) ** 2 + continuous ** 2,
    }), adaptive(80));
    for (const evaluation of result.evaluations) {
      expect(Object.values(evaluation.values).every(Number.isFinite)).toBe(true);
      expect([1, 3, 7]).toContain(evaluation.values.choice);
      expect([0, 0.25, 0.5, 0.75, 1]).toContain(evaluation.values.step);
      expect(evaluation.values.continuous).toBeGreaterThanOrEqual(-2);
      expect(evaluation.values.continuous).toBeLessThanOrEqual(2);
    }
  });

  it('浮点步进范围用容差接纳并归一化 0.3 初始锚点，明显 off-grid 的 0.31 拒绝', () => {
    const definition: AdaptiveOptimizationDefinition = {
      id: 'floating-stepped-initial',
      name: '浮点步进初始锚点',
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1, step: 0.1 }, initialValue: 0.3 }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };

    const accepted = analyzeOptimization(definition, ({ x }) => ({ score: x }), adaptive(8));
    const gridDefinition = structuredClone(definition);
    delete gridDefinition.variables[0]!.initialValue;
    const expandedDomain = analyzeOptimization(gridDefinition, ({ x }) => ({ score: x }), { lineage })
      .evaluations.map((item) => item.values.x);
    expect(accepted.evaluations[0]?.values.x).toBeCloseTo(0.3, 12);
    expect(expandedDomain).toContain(accepted.evaluations[0]?.values.x);
    expect(accepted.evaluations.every((item) => Number.isFinite(item.values.x))).toBe(true);

    const offGrid = structuredClone(definition);
    offGrid.variables[0]!.initialValue = 0.31;
    expect(() => analyzeOptimization(offGrid, ({ x }) => ({ score: x }), adaptive(8)))
      .toThrow(/初始值.*离散定义域|初始锚点.*步长/);
  });

  it('可行性优先；无可行点不制造 best；双目标 Pareto 只引用已评估可行非支配点', () => {
    const constrained: AdaptiveOptimizationDefinition = {
      id: 'feasibility-first',
      name: '可行性优先',
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1 } }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 0.75 }],
    };
    const feasible = analyzeOptimization(constrained, ({ x }) => ({ score: 100 - x, gate: x }), adaptive(48));
    expect(feasible.best).not.toBeNull();
    expect(feasible.best!.feasible).toBe(true);
    expect(feasible.best!.values.x).toBeGreaterThanOrEqual(0.75 - 1e-10);

    const impossible = analyzeOptimization({
      ...constrained,
      id: 'no-feasible',
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 2 }],
    }, ({ x }) => ({ score: x, gate: x }), adaptive(24));
    expect(impossible.feasibleCombinations).toBe(0);
    expect(impossible.best).toBeNull();
    expect(impossible.paretoFrontier).toEqual([]);

    const twoObjective = analyzeOptimization({
      ...constrained,
      id: 'adaptive-pareto',
      objective: { forecastId: 'benefit', direction: 'maximize' },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' },
        { forecastId: 'risk', direction: 'minimize' },
      ],
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 0.2 }],
    }, ({ x }) => ({ benefit: x, risk: x ** 2, gate: x }), adaptive(40));
    const evaluatedIndexes = new Set(twoObjective.evaluations.map((item) => item.evaluationIndex));
    expect(twoObjective.paretoFrontier.length).toBeGreaterThan(0);
    for (const point of twoObjective.paretoFrontier) {
      expect(point.feasible).toBe(true);
      expect(evaluatedIndexes.has(point.evaluationIndex)).toBe(true);
      expect(twoObjective.evaluations.some((candidate) => candidate.feasible && dominates(candidate, point))).toBe(false);
    }
  });

  it.each([
    ['grid', undefined],
    ['adaptive', adaptive(5_000)],
  ] as const)('%s 5000 个二目标全非支配点在线性级合理时间内闭合且全部同源', (_algorithm, runOptions) => {
    const values = Array.from({ length: 5_000 }, (_, index) => index);
    const definition: AdaptiveOptimizationDefinition = {
      id: `pareto-scale-${_algorithm}`,
      name: 'Pareto 规模合同',
      variables: [{ id: 'x', name: 'X', values }],
      objective: { forecastId: 'benefit', direction: 'maximize' },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' },
        { forecastId: 'risk', direction: 'minimize' },
      ],
      constraints: [],
    };
    const startedAt = performance.now();
    const result = analyzeOptimization(definition, ({ x }) => ({ benefit: x, risk: x }), runOptions ?? { lineage });
    const durationMs = performance.now() - startedAt;

    expect(result.evaluatedCombinations).toBe(values.length);
    expect(result.paretoFrontier).toHaveLength(values.length);
    expect(durationMs).toBeLessThan(2_000);
    const byIndex = new Map(result.evaluations.map((item) => [item.evaluationIndex, item]));
    for (const point of result.paretoFrontier) {
      const source = byIndex.get(point.evaluationIndex);
      expect(source).toBeDefined();
      expect(point).toEqual(source);
      expect(point.feasible).toBe(true);
    }
  }, 10_000);

  it('预算、进度、收敛和取消终态可审计，取消不暴露 best/Pareto', () => {
    const continuous: AdaptiveOptimizationDefinition = {
      id: 'termination-contract',
      name: '终态合同',
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1 } }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    const progress: Array<[number, number]> = [];
    const budget = analyzeOptimization(continuous, ({ x }) => ({ score: x }), {
      ...adaptive(12),
      onProgress: (completed, total) => progress.push([completed, total]),
    });
    expect(budget.evaluatedCombinations).toBe(12);
    expect(budget.evaluatedCombinations).toBeLessThanOrEqual(12);
    expect(budget.terminationReason).toBe('evaluation-budget-reached');
    expect(progress.map(([completed]) => completed)).toEqual(Array.from({ length: 12 }, (_, index) => index + 1));
    expect(progress.every(([, total]) => total === 12)).toBe(true);
    const percentages = progress.map(([completed, total]) => completed / total * 100);
    expect(percentages.at(-1)).toBe(100);
    expect(percentages.every((value, index) => index === 0 || value >= percentages[index - 1]!)).toBe(true);

    const converged = analyzeOptimization({
      ...continuous,
      id: 'converged-contract',
      variables: [{ id: 'x', name: 'X', range: { lower: 1, upper: 1 } }],
    }, ({ x }) => ({ score: x }), adaptive(20));
    expect(converged.evaluatedCombinations).toBeLessThan(20);
    expect(converged.terminationReason).toBe('converged');
    expect(converged.exhaustive).toBe(false);

    let checks = 0;
    const cancelled = analyzeOptimization(continuous, ({ x }) => ({ score: x }), {
      ...adaptive(20),
      shouldCancel: () => checks++ >= 3,
    });
    expect(cancelled).toMatchObject({
      evaluatedCombinations: 3,
      stopped: true,
      terminationReason: 'cancelled',
      best: null,
      paretoFrontier: [],
      exhaustive: false,
    });
  });

  it('非有限 evaluator 和 evaluator 抛错保持中文 throw，不产生伪成功', () => {
    const definition: AdaptiveOptimizationDefinition = {
      id: 'evaluator-failure',
      name: 'Evaluator 失败',
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1 } }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    expect(() => analyzeOptimization(definition, () => ({ score: Number.NaN }), adaptive(8)))
      .toThrow('第 1 组未返回第 1 个目标预测的有限数值');
    expect(() => analyzeOptimization(definition, () => { throw new Error('业务模型失败'); }, adaptive(8)))
      .toThrow('优化第 1 组计算失败：业务模型失败');
  });

  it.each([
    ['grid', undefined],
    ['adaptive', adaptive(4)],
  ] as const)('%s 目标有限但约束预测为 NaN/Infinity 时中文 fail-closed', (_algorithm, options) => {
    const definition: AdaptiveOptimizationDefinition = {
      id: `non-finite-constraint-${_algorithm}`,
      name: '非有限约束预测',
      variables: [{ id: 'x', name: 'X', values: [0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 0 }],
    };

    for (const gate of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => analyzeOptimization(definition, ({ x }) => ({ score: x, gate }), options ?? { lineage }))
        .toThrow(/优化第 1 组计算结果包含非有限预测值/);
    }
  });
});
