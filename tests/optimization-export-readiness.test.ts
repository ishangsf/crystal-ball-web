import { describe, expect, it } from 'vitest';
import { analyzeOptimization, type OptimizationDefinition, type OptimizationResult } from '../src/engine/optimization';
import {
  assertCompletedOptimizationResult,
  generateOptimizationExport,
  safeOptimizationExportBaseName,
} from '../src/report/optimizationExport';

const lineage = {
  sourceModelId: 'sales-projection',
  sourceModelName: 'Sales Projection',
  modelHash: 'fnv1a64:0123456789abcdef',
  engineVersion: '0.2.0',
};

function twoObjectiveResult(): OptimizationResult {
  const definition: OptimizationDefinition = {
    id: 'export-pareto',
    name: '导出 Pareto',
    variables: [{ id: 'x', name: '投入', values: [0, 1, 2] }],
    objective: { forecastId: 'benefit', direction: 'maximize' },
    objectives: [
      { forecastId: 'benefit', direction: 'maximize' },
      { forecastId: 'risk', direction: 'minimize' },
    ],
    constraints: [],
  };
  return analyzeOptimization(definition, ({ x }) => ({ benefit: x, risk: x }), { lineage });
}

function singleObjectiveResult(): OptimizationResult {
  return analyzeOptimization({
    id: 'export-single',
    name: '导出单目标',
    variables: [{ id: 'x', name: '投入', values: [0, 1] }],
    objective: { forecastId: 'benefit', direction: 'maximize' },
    constraints: [],
  }, ({ x }) => ({ benefit: x }), { lineage });
}

describe('ANA-004 自主优化结果导出合同', () => {
  it('成功单/双目标 CSV 和 HTML 导出中文字段、完整谱系与评估明细，并明确不是 Oracle/OptQuest', () => {
    const single = generateOptimizationExport({ result: singleObjectiveResult(), workbookName: '销售预测.xlsx' });
    const dual = generateOptimizationExport({ result: twoObjectiveResult(), workbookName: '销售预测.xlsx' });

    expect(single.baseName).toMatch(/^销售预测\.xlsx-自主优化审计-optimization-/);
    expect(single.csvFileName).toBe(`${single.baseName}.csv`);
    expect(single.htmlFileName).toBe(`${single.baseName}.html`);
    expect(single.csv).toMatch(/^\uFEFF优化运行,自主优化结果,结果说明,/);
    expect(single.csv).toContain('产品自主确定性网格搜索审计结果，不是 Oracle 或 OptQuest 结果。');
    expect(single.csv).toContain('优化运行标识');
    expect(single.csv).toContain('模型哈希');
    expect(single.csv).toContain('评估明细');
    expect(single.csv).toContain('最优解');
    expect(single.csv).toContain('最优可行组合');
    expect(single.html).toContain('<html lang="zh-CN">');
    expect(single.html).toContain('本报告仅包含产品自主确定性网格搜索的已完成审计数据，不是 Oracle 或 OptQuest 结果。');
    expect(single.html).toContain('Sales Projection');
    expect(single.html).toContain('fnv1a64:0123456789abcdef');

    expect(dual.csv).toContain('Pareto 前沿');
    expect(dual.csv).toContain('目标值 2');
    expect(dual.html).toContain('Pareto 前沿');
    expect(dual.csv).not.toMatch(/(?:Oracle|OptQuest).*(?:已通过|对标通过|黄金结果|结果一致)/i);
  });

  it('best 和 Pareto 只能导出同一评估明细的记录，且双目标同值前沿保持完整来源', () => {
    const result = twoObjectiveResult();
    const exported = generateOptimizationExport({ result, workbookName: 'Sales Projection.xlsx' });
    const evaluationValues = result.evaluations.map((item) => item.values.x);
    const frontierValues = result.paretoFrontier.map((item) => item.values.x);

    expect(result.best?.values.x).toBe(2);
    expect(frontierValues).toEqual([0, 1, 2]);
    for (const value of [result.best?.values.x, ...frontierValues]) {
      expect(evaluationValues).toContain(value);
      expect(exported.csv).toContain(`决策变量 x,${value}`);
    }
    expect(exported.csv.match(/Pareto 前沿,/g)).toHaveLength(21);
    expect(exported.html.match(/Pareto 前沿/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('无可行解只导出完成的审计与明确空 best/Pareto 状态，不伪造最优记录', () => {
    const result = analyzeOptimization({
      id: 'export-infeasible',
      name: '无可行导出',
      variables: [{ id: 'x', name: '投入', values: [0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 1 }],
    }, ({ x }) => ({ score: x, gate: 0 }), { lineage });
    const exported = generateOptimizationExport({ result, workbookName: '无可行.xlsx' });

    expect(result.feasibleCombinations).toBe(0);
    expect(result.best).toBeNull();
    expect(result.paretoFrontier).toEqual([]);
    expect(exported.csv).toContain('最优解,最优可行组合,状态,无可行组合；未生成最优解。');
    expect(exported.csv).toContain('Pareto 前沿,Pareto 前沿,状态,无可行组合；未生成 Pareto 前沿。');
    expect(exported.csv).not.toContain('最优解,最优可行组合,主目标值');
    expect(exported.csv).not.toContain('Pareto 前沿,第 1 组,主目标值');
  });

  it('取消、不完整、非有限、谱系异常和非同源 best/Pareto 均被中文阻断', () => {
    const completed = singleObjectiveResult();
    const cases: Array<[string, OptimizationResult, string]> = [
      ['取消', { ...completed, stopped: true, best: null, paretoFrontier: [] }, '优化已取消或停止'],
      ['不完整', { ...completed, evaluatedCombinations: 1 }, '优化尚未完成全部组合评估'],
      ['非有限', { ...completed, evaluations: completed.evaluations.map((item, index) => index === 0 ? { ...item, objectiveValue: Number.NaN } : item) }, '主目标值必须是有限数值'],
      ['谱系异常', { ...completed, modelHash: '' }, '优化结果缺少模型哈希'],
      ['伪 best', { ...completed, best: { ...completed.best!, values: { x: 99 } } }, '最优解不是同一运行中的可行评估'],
      ['伪 Pareto', { ...completed, paretoFrontier: [{ ...completed.best!, values: { x: 99 } }] }, 'Pareto 前沿包含非同源或不可行评估'],
    ];

    for (const [name, result, diagnostic] of cases) {
      expect(() => assertCompletedOptimizationResult(result), name).toThrow(diagnostic);
      expect(() => generateOptimizationExport({ result, workbookName: 'Sales Projection.xlsx' }), name).toThrow(diagnostic);
    }
  });

  it('导出文件名清理路径危险字符并保持稳定的自主优化标识', () => {
    expect(safeOptimizationExportBaseName('  销售:/预测*.xlsx. ', 'optimization-abc-0001'))
      .toBe('销售--预测-.xlsx-自主优化审计-optimization-abc-0001');
  });
});
