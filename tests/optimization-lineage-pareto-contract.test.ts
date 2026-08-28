import { describe, expect, it } from 'vitest';
import {
  analyzeOptimization,
  OPTIMIZATION_RESULT_VERSION,
  type OptimizationDefinition,
  type OptimizationEvaluation,
} from '../src/engine/optimization';

const lineage = {
  sourceModelId: 'sales-projection',
  sourceModelName: 'Sales Projection',
  modelHash: 'fnv1a64:0123456789abcdef',
  engineVersion: '0.2.0',
};

function evaluationKey(evaluation: OptimizationEvaluation): string {
  return JSON.stringify({
    values: evaluation.values,
    forecasts: evaluation.forecasts,
    objectiveValue: evaluation.objectiveValue,
    objectiveValues: evaluation.objectiveValues,
    feasible: evaluation.feasible,
    violations: evaluation.violations,
  });
}

describe('ANA-004 优化独立谱系与 Pareto 合同', () => {
  it('生成独立运行谱系、完整确定性配置和不可被输入后续修改污染的定义快照', () => {
    const definition: OptimizationDefinition = {
      id: 'lineage-snapshot',
      name: '谱系与快照',
      variables: [
        { id: 'price', name: '价格', values: [10, 20] },
        { id: 'volume', name: '销量', values: [1, 2] },
      ],
      objective: { forecastId: 'profit', direction: 'maximize' },
      constraints: [],
    };
    const evaluate = (values: Record<string, number>) => ({ profit: values.price * values.volume });

    const first = analyzeOptimization(definition, evaluate, { maximumEvaluations: 4, lineage });
    const second = analyzeOptimization(definition, evaluate, { maximumEvaluations: 4, lineage });

    expect(first).toMatchObject({
      resultVersion: OPTIMIZATION_RESULT_VERSION,
      sourceModelId: lineage.sourceModelId,
      sourceModelName: lineage.sourceModelName,
      modelHash: lineage.modelHash,
      engineVersion: lineage.engineVersion,
      randomness: 'none',
      configuration: {
        maximumEvaluations: 4,
        algorithm: 'deterministic-grid',
        evaluationOrder: 'cartesian-model-order',
        variableOrder: ['price', 'volume'],
        objectiveCount: 1,
      },
    });
    expect(first.optimizationRunId).toMatch(/^optimization-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(second.optimizationRunId).not.toBe(first.optimizationRunId);
    expect(Number.isNaN(Date.parse(first.createdAt))).toBe(false);
    expect(first.definition).toEqual(definition);
    expect(first.definition).not.toBe(definition);
    expect(first.definition.variables).not.toBe(definition.variables);

    definition.name = '调用后被修改';
    definition.variables[0]!.values![0] = 999;
    expect(first.definition.name).toBe('谱系与快照');
    expect(first.definition.variables[0]!.values).toEqual([10, 20]);
  });

  it('未显式提供谱系时稳定散列定义，并拒绝不完整或伪造的显式谱系', () => {
    const definition: OptimizationDefinition = {
      id: 'default-lineage',
      name: '默认谱系',
      variables: [{ id: 'x', name: 'X', values: [0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    const first = analyzeOptimization(definition, ({ x }) => ({ score: x }));
    const repeated = analyzeOptimization(structuredClone(definition), ({ x }) => ({ score: x }));

    expect(first.sourceModelId).toBe(definition.id);
    expect(first.sourceModelName).toBe(definition.name);
    expect(first.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(repeated.modelHash).toBe(first.modelHash);
    expect(repeated.optimizationRunId).not.toBe(first.optimizationRunId);

    expect(() => analyzeOptimization(definition, ({ x }) => ({ score: x }), {
      lineage: { ...lineage, sourceModelId: ' ' },
    })).toThrow('优化来源模型标识和名称不能为空');
    expect(() => analyzeOptimization(definition, ({ x }) => ({ score: x }), {
      lineage: { ...lineage, modelHash: 'sha256:not-supported' },
    })).toThrow('优化来源模型哈希必须是有效的 fnv1a64 标识');
    expect(() => analyzeOptimization(definition, ({ x }) => ({ score: x }), {
      lineage: { ...lineage, engineVersion: '' },
    })).toThrow('优化来源引擎版本不能为空');
  });

  it('计数、best 与 Pareto 只能来自本次逐组合评估明细，并保留同值点的模型顺序', () => {
    const result = analyzeOptimization({
      id: 'pareto-origin',
      name: '前沿来源',
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
      objective: { forecastId: 'benefit', direction: 'maximize' },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' },
        { forecastId: 'cost', direction: 'minimize' },
      ],
      constraints: [{ forecastId: 'allowed', operator: 'greater-than-or-equal', value: 1 }],
    }, ({ x }) => ({
      benefit: [0, 2, 2, 1]![x]!,
      cost: [4, 2, 2, 3]![x]!,
      allowed: x === 0 ? 0 : 1,
    }), { lineage });

    expect(result).toMatchObject({
      totalCombinations: 4,
      evaluatedCombinations: 4,
      feasibleCombinations: 3,
      stopped: false,
    });
    expect(result.best?.values).toEqual({ x: 1 });
    expect(result.paretoFrontier.map((item) => item.values.x)).toEqual([1, 2]);
    const evaluationKeys = new Set(result.evaluations.map(evaluationKey));
    expect(evaluationKeys.has(evaluationKey(result.best!))).toBe(true);
    expect(result.paretoFrontier.every((item) => evaluationKeys.has(evaluationKey(item)))).toBe(true);
    expect(result.paretoFrontier.every((item) => item.feasible)).toBe(true);
  });

  it('按声明的正反方向判定支配，并让真正的二目标权衡共同留在前沿', () => {
    const result = analyzeOptimization({
      id: 'direction-tradeoff',
      name: '收益与风险',
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
      objective: { forecastId: 'benefit', direction: 'maximize' },
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' },
        { forecastId: 'risk', direction: 'minimize' },
      ],
      constraints: [],
    }, ({ x }) => ({
      benefit: [1, 2, 3, 2]![x]!,
      risk: [1, 2, 3, 4]![x]!,
    }), { lineage });

    expect(result.paretoFrontier.map((item) => item.values.x)).toEqual([0, 1, 2]);
    expect(result.paretoFrontier.map((item) => item.objectiveValues)).toEqual([[1, 1], [2, 2], [3, 3]]);
  });

  it('target 方向按到目标的稳定距离参与 best 和 Pareto 支配，包括极端有限数值', () => {
    const finiteValues = [-Number.MAX_VALUE, 0, Number.MAX_VALUE / 2, Number.MAX_VALUE];
    const result = analyzeOptimization({
      id: 'target-extreme',
      name: '极端目标距离',
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
      objective: { forecastId: 'distance', direction: 'target', targetValue: Number.MAX_VALUE },
      objectives: [
        { forecastId: 'distance', direction: 'target', targetValue: Number.MAX_VALUE },
        { forecastId: 'quality', direction: 'maximize' },
      ],
      constraints: [],
    }, ({ x }) => ({ distance: finiteValues[x]!, quality: 1 }), { lineage });

    expect(result.best?.values).toEqual({ x: 3 });
    expect(result.paretoFrontier.map((item) => item.values.x)).toEqual([3]);
    expect(result.evaluations.flatMap((item) => item.objectiveValues).every(Number.isFinite)).toBe(true);
  });

  it('拒绝非有限目标；无可行组合不制造 best；取消只保留部分评估审计', () => {
    const base: OptimizationDefinition = {
      id: 'failure-gates',
      name: '失败门禁',
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    expect(() => analyzeOptimization(base, ({ x }) => ({ score: x === 1 ? Number.POSITIVE_INFINITY : x }), { lineage }))
      .toThrow('第 2 组未返回第 1 个目标预测的有限数值');

    const infeasible = analyzeOptimization({
      ...base,
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 1 }],
    }, ({ x }) => ({ score: x, gate: 0 }), { lineage });
    expect(infeasible.feasibleCombinations).toBe(0);
    expect(infeasible.best).toBeNull();
    expect(infeasible.paretoFrontier).toEqual([]);

    let cancellationChecks = 0;
    const cancelled = analyzeOptimization(base, ({ x }) => ({ score: x }), {
      lineage,
      shouldCancel: () => cancellationChecks++ >= 2,
    });
    expect(cancelled).toMatchObject({
      stopped: true,
      totalCombinations: 4,
      evaluatedCombinations: 2,
      feasibleCombinations: 2,
      best: null,
      paretoFrontier: [],
    });
    expect(cancelled.evaluations.map((item) => item.values.x)).toEqual([0, 1]);
  });

  it('显式声明 Oracle OptQuest 与 Pareto 图形黄金缺失，不把自主网格搜索标成 Oracle 一致', () => {
    const result = analyzeOptimization({
      id: 'oracle-gate',
      name: '黄金缺失门禁',
      variables: [{ id: 'x', name: 'X', values: [0] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    }, () => ({ score: 1 }), { lineage });

    expect(result.diagnostics).toEqual([
      '当前结果为产品自主确定性网格搜索证据；未采集 Oracle OptQuest 搜索策略、停止条件或 Pareto 图形黄金，不声明 Oracle 一致。',
    ]);
    expect(result.diagnostics.join(' ')).toContain('不声明 Oracle 一致');
  });
});
