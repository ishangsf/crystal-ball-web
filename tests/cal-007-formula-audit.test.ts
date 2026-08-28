import { describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel } from '../src/engine/types';
import type { WorkbookModel } from '../src/types';

function workbookWithFormula(formula: string): WorkbookModel {
  const sheetCells = {
    模型: {
      A1: { value: 2, kind: 'assumption' as const },
      B1: { value: 0, formula, kind: 'forecast' as const },
    },
  };
  return {
    id: 'cal-007-formula-model',
    name: 'CAL-007 公式审计模型',
    file: 'cal-007-formula-model.cbw.json',
    category: '测试',
    description: '公式重算审计专用模型。',
    sheets: ['模型'],
    activeSheet: '模型',
    cells: sheetCells.模型,
    sheetCells,
    definedNames: [],
    mergedRanges: { 模型: [] },
    objects: [
      { id: 'cal-007-input', name: '输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'cal-007-output', name: '输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
  };
}

function crossSheetWorkbook(): WorkbookModel {
  const sheetCells = {
    输入: { A1: { value: 4, kind: 'assumption' as const } },
    结果: { B1: { value: 0, formula: "='输入'!A1*2", kind: 'forecast' as const } },
  };
  return {
    id: 'cal-007-cross-sheet-model',
    name: 'CAL-007 跨表模型',
    file: 'cal-007-cross-sheet-model.cbw.json',
    category: '测试',
    description: '跨工作表公式重算审计专用模型。',
    sheets: ['输入', '结果'],
    activeSheet: '结果',
    cells: sheetCells.结果,
    sheetCells,
    definedNames: [],
    mergedRanges: { 输入: [], 结果: [] },
    objects: [
      { id: 'cal-007-cross-input', name: '输入', address: 'A1', kind: 'assumption', sheet: '输入' },
      { id: 'cal-007-cross-output', name: '输出', address: 'B1', kind: 'forecast', sheet: '结果' },
    ],
  };
}

function runtimeFor(workbook: WorkbookModel, distribution = { type: 'uniform' as const, minimum: 1, maximum: 2 }): RuntimeModel {
  const assumptionId = workbook.objects.find((item) => item.kind === 'assumption')!.id;
  return buildRuntimeModel(workbook, workbook.cells, { [assumptionId]: distribution });
}

describe('CAL-007 公式重算内核审计', () => {
  it('公式错误会传播到依赖单元格，不保留缓存值作为伪成功结果', () => {
    const result = recalculateWorkbookCells({
      模型: {
        A1: { value: 0, formula: '=1/0' },
        B1: { value: 999, formula: '=A1+1' },
        C1: { value: 888, formula: '=B1+1' },
      },
    });

    expect(result.sheetCells.模型.A1.value).toBe('#计算错误');
    expect(result.sheetCells.模型.B1.value).toBe('#计算错误');
    expect(result.sheetCells.模型.C1.value).toBe('#计算错误');
    expect(result.diagnostics.filter((item) => item.code === 'evaluation')).toHaveLength(3);
    expect(result.diagnostics.map((item) => item.address)).toEqual(['A1', 'B1', 'C1']);
  });

  it('普通循环引用会标记循环单元格，并阻断其下游结果', () => {
    const result = recalculateWorkbookCells({
      模型: {
        A1: { value: 10, formula: '=B1+1' },
        B1: { value: 20, formula: '=A1+1' },
        C1: { value: 777, formula: '=A1+10' },
      },
    });

    expect(result.sheetCells.模型.A1.value).toBe('#循环引用');
    expect(result.sheetCells.模型.B1.value).toBe('#循环引用');
    expect(result.sheetCells.模型.C1.value).toBe('#计算错误');
    expect(result.diagnostics.filter((item) => item.code === 'cycle')).toHaveLength(2);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ address: 'C1', code: 'evaluation' }));
    expect(result.iteration).toMatchObject({ enabled: false, converged: false });
  });

  it('启用迭代计算时收敛循环，并返回可审计的迭代元数据', () => {
    const result = recalculateWorkbookCells({
      模型: {
        A1: { value: 999, formula: '=(A1+10)/2' },
        B1: { value: 0, formula: '=A1*2' },
      },
    }, { iterativeCalculation: { maximumIterations: 20, maximumChange: 0.001 } });

    expect(result.sheetCells.模型.A1.value).toBeCloseTo(10, 2);
    expect(result.sheetCells.模型.B1.value).toBeCloseTo(20, 2);
    expect(result.iteration).toMatchObject({
      enabled: true,
      maximumIterations: 20,
      maximumChange: 0.001,
      converged: true,
    });
    expect(result.iteration.completedIterations).toBeGreaterThan(1);
    expect(result.iteration.finalMaximumChange).toBeLessThanOrEqual(0.001);
    expect(result.diagnostics).toEqual([]);
  });

  it('迭代循环超过门限时保留失败诊断，不把未收敛数值当作成功合同', () => {
    const result = recalculateWorkbookCells({
      模型: { A1: { value: 50, formula: '=A1+1' } },
    }, { iterativeCalculation: { maximumIterations: 3, maximumChange: 0 } });

    expect(result.iteration).toMatchObject({ enabled: true, completedIterations: 3, converged: false, finalMaximumChange: 1 });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ address: 'A1', code: 'cycle', message: expect.stringContaining('3 次后未收敛') }),
    ]);
  });

  it('跨工作表引用按依赖顺序重算，并在真实仿真中保留输入/输出配对', () => {
    const workbook = crossSheetWorkbook();
    const recalculated = recalculateWorkbookCells(workbook.sheetCells!);
    expect(recalculated.sheetCells.结果.B1.value).toBe(8);
    expect(recalculated.order).toContain('结果\u0000B1');
    expect(recalculated.diagnostics).toEqual([]);

    const result = runSimulation(runtimeFor(workbook), 32, 20260820);
    expect(result.calculationErrors).toBe(0);
    expect(result.completedTrials).toBe(32);
    expect(result.assumptions['cal-007-cross-input'].values).toHaveLength(32);
    expect(result.forecasts['cal-007-cross-output'].values).toEqual(
      result.assumptions['cal-007-cross-input'].values.map((value) => value * 2),
    );
  });

  it('公式非有限结果在仿真中转为计算错误，不产生伪造的预测样本或成功统计', () => {
    const result = runSimulation(runtimeFor(workbookWithFormula('=A1*1e309')), 12, 20260820);
    const series = result.forecasts['cal-007-output'];

    expect(result.completedTrials).toBe(12);
    expect(result.calculationErrors).toBe(12);
    expect(series.values).toEqual([]);
    expect(series.statistics.count).toBe(0);
    expect(series.histogram).toEqual([]);
    expect(series.values.every(Number.isFinite)).toBe(true);
  });

  it('公式除零在仿真中同样拒绝整批试验，错误不会被缓存预测值掩盖', () => {
    const workbook = workbookWithFormula('=A1/0');
    workbook.sheetCells!.模型.B1.value = 123456;
    const result = runSimulation(runtimeFor(workbook), 5, 7);

    expect(result.calculationErrors).toBe(5);
    expect(result.forecasts['cal-007-output'].values).toHaveLength(0);
    expect(result.forecasts['cal-007-output'].statistics.count).toBe(0);
  });
});
