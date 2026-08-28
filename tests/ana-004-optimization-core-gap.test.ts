import { describe, expect, it } from 'vitest';
import { analyzeOptimization, type OptimizationDefinition } from '../src/engine/optimization';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { WorkbookModel } from '../src/types';

function definition(overrides: Partial<OptimizationDefinition> = {}): OptimizationDefinition {
  return {
    id: 'ana-004-gap',
    name: 'ANA-004 优化缺口',
    variables: [{ id: 'x', name: 'X', values: [0, 1, 2] }],
    objective: { forecastId: 'score', direction: 'maximize' },
    constraints: [],
    ...overrides,
  };
}

function formulaWorkbook(): WorkbookModel {
  return {
    id: 'ana-004-formula-model',
    name: 'ANA-004 公式模型',
    file: 'ana-004-formula-model.cbw.json',
    category: '测试',
    description: '用于验证优化每组组合都会重新计算公式预测。',
    sheets: ['模型'],
    activeSheet: '模型',
    cells: {
      A1: { value: 0, kind: 'decision' },
      B1: { value: 0, formula: '=A1*10', kind: 'forecast' },
    },
    objects: [
      { id: 'decision-x', name: '决策 X', address: 'A1', kind: 'decision', sheet: '模型' },
      { id: 'forecast-score', name: '得分', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
  };
}

describe('ANA-004 优化核心路径缺口', () => {
  it('每个候选组合都通过真实公式 evaluator 重算，而不是复用首个预测值', () => {
    const workbook = formulaWorkbook();
    const result = analyzeOptimization(definition({
      variables: [{ id: 'decision-x', name: '决策 X', values: [1, 2, 3] }],
      objective: { forecastId: 'forecast-score', direction: 'maximize' },
    }), (values) => {
      const runtime = buildRuntimeModel(workbook, workbook.cells);
      return runtime.evaluate(values);
    });

    expect(result.evaluations.map((item) => item.forecasts['forecast-score'])).toEqual([10, 20, 30]);
    expect(result.best?.values).toEqual({ 'decision-x': 3 });
    expect(result.best?.objectiveValue).toBe(30);
  });

  it('保留浮点端点并按容差处理表示误差，同时不把实质性离网端点加入网格', () => {
    const endpoint = analyzeOptimization(definition({
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 0.30000000000000004, step: 0.1 } }],
    }), (values) => ({ score: values.x }));
    expect(endpoint.evaluations.map((item) => item.values.x)).toEqual([0, 0.1, 0.2, 0.30000000000000004]);

    const offGrid = analyzeOptimization(definition({
      variables: [{ id: 'x', name: 'X', range: { lower: -0.3, upper: 0.35, step: 0.1 } }],
    }), (values) => ({ score: values.x }));
    const offGridValues = offGrid.evaluations.map((item) => item.values.x);
    expect(offGridValues).toHaveLength(7);
    [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3].forEach((value, index) => {
      expect(offGridValues[index]).toBeCloseTo(value, 12);
    });
    expect(offGrid.evaluations.at(-1)?.values.x).not.toBe(0.35);
  });

  it('目标或约束预测非有限时均 fail-closed，不生成部分成功结果', () => {
    expect(() => analyzeOptimization(definition(), () => ({ score: Number.NEGATIVE_INFINITY })))
      .toThrow('未返回第 1 个目标预测的有限数值');

    expect(() => analyzeOptimization(definition({
      constraints: [{ forecastId: 'limit', operator: 'less-than-or-equal', value: 1 }],
    }), (values) => ({ score: values.x, limit: values.x === 1 ? Number.NaN : 0 })))
      .toThrow('优化第 2 组计算结果包含非有限预测值');
  });

  it('所有组合不可行时不返回 best 或 Pareto 前沿，并保留逐组合诊断', () => {
    const result = analyzeOptimization(definition({
      constraints: [{ forecastId: 'limit', operator: 'greater-than-or-equal', value: 99 }],
    }), (values) => ({ score: values.x, limit: values.x }));

    expect(result.evaluatedCombinations).toBe(3);
    expect(result.feasibleCombinations).toBe(0);
    expect(result.best).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
    expect(result.evaluations.every((item) => !item.feasible)).toBe(true);
    expect(result.evaluations).toHaveLength(3);
    expect(result.evaluations.every((item) => item.violations.length > 0)).toBe(true);
  });

  it('取消发生在已有可行评估之后仍清空 best 和 Pareto，避免消费部分结果', () => {
    let cancel = false;
    const result = analyzeOptimization(definition({
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3] }],
    }), (values) => {
      if (values.x === 1) cancel = true;
      return { score: values.x };
    }, { shouldCancel: () => cancel });

    expect(result.stopped).toBe(true);
    expect(result.evaluatedCombinations).toBe(2);
    expect(result.evaluations.map((item) => item.values.x)).toEqual([0, 1]);
    expect(result.best).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
  });

  it('重复目标和相同目标值保持去重，并按变量 ID 顺序稳定排序', () => {
    const result = analyzeOptimization(definition({
      variables: [{ id: 'x', name: 'X', values: [2, 0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      objectives: [
        { forecastId: 'score', direction: 'maximize' },
        { forecastId: 'score', direction: 'maximize' },
      ],
    }), () => ({ score: 10 }));

    expect(result.evaluations).toHaveLength(3);
    expect(result.evaluations).toHaveLength(3);
    expect(result.evaluations.every((item) => item.objectiveValues.length === 1)).toBe(true);
    expect(result.best?.values).toEqual({ x: 0 });
    expect(result.paretoFrontier.map((item) => item.values)).toEqual([{ x: 0 }, { x: 1 }, { x: 2 }]);
  });

  it('高维笛卡尔积在评估器执行前阻断，避免隐式超限计算', () => {
    let executions = 0;
    const variables = Array.from({ length: 18 }, (_, index) => ({
      id: `x${index}`,
      name: `X${index}`,
      values: [0, 1],
    }));

    expect(() => analyzeOptimization(definition({ variables }), () => {
      executions += 1;
      return { score: 1 };
    }, { maximumEvaluations: 100_000 })).toThrow('超过最大评估次数');
    expect(executions).toBe(0);
  });
});
