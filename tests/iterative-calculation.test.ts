import { describe, expect, it } from 'vitest';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { WorkbookModel } from '../src/types';

describe('iterative workbook calculation', () => {
  it('uses dependency-first worksheet order without lexicographic H10/H6 reordering', () => {
    const result = recalculateWorkbookCells({
      Model: {
        H6: { value: 100, formula: '=(H6+10)/2' },
        H10: { value: 0, formula: '=H6' },
        H7: { value: 0, formula: '=H10+1' },
      },
    }, { iterativeCalculation: { maximumIterations: 20, maximumChange: 0.001 } });

    expect(result.iteration.converged).toBe(true);
    expect(result.sheetCells.Model.H6.value).toBeCloseTo(10, 2);
    expect(result.sheetCells.Model.H10.value).toBeCloseTo(10, 2);
    expect(result.sheetCells.Model.H7.value).toBeCloseTo(11, 2);
    expect(result.order.indexOf('Model\u0000H6')).toBeLessThan(result.order.indexOf('Model\u0000H10'));
    expect(result.diagnostics).toEqual([]);
  });

  it('passes OOXML iteration settings through a workbook runtime evaluator', () => {
    const workbook: WorkbookModel = {
      id: 'iterative-runtime', name: 'Iterative runtime', file: 'iterative.xlsx',
      category: 'test', description: '', sheets: ['Model'], activeSheet: 'Model',
      cells: { A1: { value: 50, formula: '=(A1-A1)/2' }, B1: { value: 0, formula: '=A1' } },
      sheetCells: { Model: { A1: { value: 50, formula: '=(A1-A1)/2' }, B1: { value: 0, formula: '=A1' } } },
      calculation: { iterative: true, maximumIterations: 10, maximumChange: 0.001 },
      objects: [{ id: 'forecast', name: 'Forecast', kind: 'forecast', sheet: 'Model', address: 'B1' }],
    };
    const model = buildRuntimeModel(workbook, workbook.cells);
    expect(model.sourceIdentity?.calculation).toEqual(workbook.calculation);
    expect(model.evaluate({})).toEqual({ forecast: 0 });
  });
});
