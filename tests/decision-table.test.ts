import { describe, expect, it } from 'vitest';
import { analyzeDecisionTable, generateDecisionValues } from '../src/engine/decisionTable';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { workbooks } from '../src/fixtures';

describe('决策表算法', () => {
  it('按包含边界生成稳定的离散取值', () => {
    expect(generateDecisionValues(0, 1, 0.25)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(generateDecisionValues(2, 2, 1)).toEqual([2]);
    expect(() => generateDecisionValues(0, 1, 0)).toThrow('步长必须');
    expect(() => generateDecisionValues(2, 1, 1)).toThrow('下限不能');
  });

  it('保留极小非零决策值，并把不同组合传入实际 evaluator', () => {
    const values = generateDecisionValues(1e-13, 3e-13, 1e-13);
    expect(values).toEqual([1e-13, 2e-13, 3e-13]);
    const result = analyzeDecisionTable({
      id: 'small', name: '微小决策值', targetForecastId: 'target',
      variables: [{ id: 'x', name: 'X', values }],
    }, ({ x }) => ({ target: x * 1e13 }));
    expect(result.rows.map((row) => row.targetValue)).toEqual([1, 2, 3]);
  });

  it('保留 binary64 精度的大数步长和单值区间', () => {
    expect(generateDecisionValues(1e14, 1e14 + 2, 1)).toEqual([1e14, 1e14 + 1, 1e14 + 2]);
    expect(generateDecisionValues(1.2345678901234567, 1.2345678901234567, 1)).toEqual([1.2345678901234567]);
    expect(generateDecisionValues(0, 1e-13, 1)).toEqual([0]);
  });

  it('仅对步长整除的浮点舍入误差对齐上界', () => {
    expect(generateDecisionValues(0, 0.3, 0.1)).toEqual([0, 0.1, 0.2, 0.3]);
    expect(generateDecisionValues(0, 0.299999999999, 0.1)).toEqual([0, 0.1, 0.2]);
    expect(generateDecisionValues(1e14, 1e14 + 3, 2)).toEqual([1e14, 1e14 + 2]);
  });

  it('无法表示不同决策值的步长必须明确失败', () => {
    expect(() => generateDecisionValues(1e16, 1e16 + 4, 1)).toThrow('数值精度');
    expect(() => generateDecisionValues(-Number.MAX_VALUE, Number.MAX_VALUE, 1)).toThrow();
  });

  it('当前工作簿 evaluator 使用决策变量覆盖重新计算目标预测', () => {
    const workbook = workbooks.find((item) => item.id === 'gjb-requirement-change');
    if (!workbook) throw new Error('缺少 GJB 5000B 需求变更模型夹具。');
    const base = buildRuntimeModel(workbook, workbook.cells);
    const overridden = buildRuntimeModel(workbook, workbook.cells, {}, { 'gjb-rc-d1': 0.2 });
    const assumptions = { 'gjb-rc-a1': 0.16, 'gjb-rc-a2': 12 };
    expect(overridden.evaluate(assumptions)['gjb-rc-f1']).not.toBe(base.evaluate(assumptions)['gjb-rc-f1']);
  });

  it('枚举多变量组合并返回目标预测', () => {
    const result = analyzeDecisionTable({
      id: 'table-1', name: '组合测试', targetForecastId: 'target',
      variables: [{ id: 'x', name: '变量 X', values: [0, 1] }, { id: 'y', name: '变量 Y', values: [10, 20] }],
    }, (values) => ({ target: values.x + values.y, other: values.x * values.y }));
    expect(result.totalCombinations).toBe(4);
    expect(result.rows.map((row) => row.targetValue)).toEqual([10, 20, 11, 21]);
    expect(result.rows[3].values).toEqual({ x: 1, y: 20 });
  });

  it('拒绝重复取值、超出组合上限和非有限预测', () => {
    expect(() => analyzeDecisionTable({ id: 'bad', name: '坏表', targetForecastId: 'target', variables: [{ id: 'x', name: 'X', values: [1, 1] }] }, () => ({ target: 1 }))).toThrow('取值不能重复');
    expect(() => analyzeDecisionTable({ id: 'large', name: '大表', targetForecastId: 'target', variables: [{ id: 'x', name: 'X', values: [1, 2, 3] }, { id: 'y', name: 'Y', values: [1, 2, 3] }] }, () => ({ target: 1 }), { maximumCombinations: 8 })).toThrow('超过上限');
    expect(() => analyzeDecisionTable({ id: 'nan', name: '非有限', targetForecastId: 'target', variables: [{ id: 'x', name: 'X', values: [1] }] }, () => ({ target: Number.NaN }))).toThrow('有限数值');
  });
});
