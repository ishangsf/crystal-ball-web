import { describe, expect, it } from 'vitest';
import { advanceSimulation, createSimulationRun, runSimulation } from '../src/engine/simulation';
import { recalculateCells, recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { WorkbookModel } from '../src/types';

describe('Crystal Ball worksheet callbacks', () => {
  it.each([
    ['Triangular(1,2,9)', 4],
    ['Normal(7,2)', 7],
    ['Binomial(0.75,1,0,1,0)', 0.75],
    ['Binomial(0.25,10)', 2.5],
    ['NegBinomial(0.4,3)', 7.5],
    ['Lognormal(12,2,,,"cost",3)', 12],
    ['Lognormal2(0,1,,,,3)', 3 + Math.exp(0.5)],
    ['GetRunPrefsFN(1)', 1000],
    ['GetForeStatFN(A1,1)', 0],
  ] as const)('uses the nominal value for %s with both spellings', (call, expected) => {
    const result = recalculateCells({
      A1: { value: 11 },
      B1: { value: 99, formula: '=CB.' + call },
      C1: { value: 98, formula: '=_xll.cb.' + call.toLowerCase() },
    }, { requireSupportedBranches: true });
    expect(result.diagnostics).toEqual([]);
    for (const key of ['B1', 'C1']) expect(result.cells[key].value).toBeCloseTo(expected, 11);
  });

  it('uses cut inverse CDFs, skips inactive calls and reuses a referenced cell', () => {
    const calls: string[] = [];
    const result = recalculateWorkbookCells({ Model: {
      A1: { value: 0, formula: '=IF(1,CB.Triangular(0,2,4,2,4,"unit"),CB.Normal(1,1))' },
      B1: { value: 0, formula: '=A1+A1' },
      C1: { value: 0, formula: '=CB.Normal(10,2,10)' },
      D1: { value: 0, formula: '=CB.Binomial(0.5,3,1,1)' },
      E1: { value: 0, formula: '=CB.NegBinomial(0.5,2)' },
      F1: { value: 0, formula: '=CB.Lognormal2(0,1,,,,3)' },
      G1: { value: 0, formula: '=CB.Lognormal(12,2,,,,3)' },
    } }, { crystalBall: { nextProbability: ({ address, sheet, name }) => {
      calls.push([sheet, address, name].join('/'));
      return 0.5;
    } } });
    expect(result.diagnostics).toEqual([]);
    expect(calls).toEqual(['Model/A1/unit', 'Model/C1/', 'Model/D1/', 'Model/E1/', 'Model/F1/', 'Model/G1/']);
    const cells = result.sheetCells.Model;
    expect(cells.A1.value).toBeCloseTo(4 - Math.sqrt(2), 12);
    expect(cells.B1.value).toBe(2 * Number(cells.A1.value));
    expect(cells.C1.value).toBeCloseTo(11.34897950039216, 10);
    expect(cells.D1.value).toBe(1);
    expect(cells.E1.value).toBe(3);
    expect(cells.F1.value).toBe(4);
    expect(cells.G1.value).toBeCloseTo(3 + 9 / Math.sqrt(1 + 4 / 81), 10);
  });

  it('rejects invalid parameters, missing statistics and unknown callbacks without reading caches', () => {
    for (const call of ['Normal(2,0)', 'Triangular(2,1,3)', 'Binomial(1.01,3)', 'Binomial(0.5,2.1)',
      'NegBinomial(0,3)', 'Lognormal(1,1,,,,2)', 'Normal(1,2,4,3)', 'GetForeStatFN(A1,2)',
      'GetRunPrefsFN(999)', 'Unknown(1)']) {
      const result = recalculateCells({ A1: { value: 5 }, B1: { value: 42, formula: '=CB.' + call } });
      expect(result.diagnostics, call).toHaveLength(1);
      expect(result.cells.B1.value).toBe('#计算错误');
    }
  });

  it('passes the seeded run and previous successful trials into workbook formulas across batches', () => {
    const cells = {
      A1: { value: 8, formula: '=CB.Normal(8+B1,1)' },
      B1: { value: 0, formula: '=CB.GetForeStatFN(A1,1)' },
      C1: { value: 0, formula: '=IF(B1>0,CB.GetForeStatFN(A1,2),0)' },
      D1: { value: 0, formula: '=CB.GetRunPrefsFN(1)+CB.GetRunPrefsFN(31)' },
    };
    const book: WorkbookModel = {
      id: 'test', name: 'test', file: '', category: '', description: '', activeSheet: 'Model', sheets: ['Model'], cells,
      objects: Object.keys(cells).map(address => ({ address, id: address, name: address, kind: 'forecast', sheet: 'Model' })),
    };
    const model = buildRuntimeModel(book, cells);
    expect(model.evaluate({}, { runPreferences: { 31: 999 } }).A1).toBe(8);
    const run = createSimulationRun(model, 4, 999);
    advanceSimulation(run, 1);
    advanceSimulation(run, 3);
    expect(run.calculationErrors).toBe(0);
    const values = run.forecastValues;
    expect(new Set(values.A1).size).toBe(4);
    expect(values.A1).toEqual(runSimulation(model, 4, 999).forecasts.A1.values);
    expect(values.B1).toEqual([0, 1, 2, 3]);
    expect(values.C1[2]).toBeCloseTo((values.A1[0] + values.A1[1]) / 2, 12);
    expect(values.D1).toEqual([1003, 1003, 1003, 1003]);
  });

  it('keeps text, empty strings, real blanks and numeric zero distinct', () => {
    const result = recalculateCells({
      A1: { value: -4 }, A2: { value: '', formula: '=TEXT("Closed",0)' },
      A3: { value: '', formula: '=""' }, A4: { value: '' }, A5: { value: 0 },
      B1: { value: 0, formula: '=MAXA(A1:A2)' }, B2: { value: 0, formula: '=MAXA(A1,A4)' },
      B3: { value: 0, formula: '=COUNTIF(A1:A5,"")' }, B4: { value: 0, formula: '=COUNTIF(A1:A5,"<>")' },
      B5: { value: 0, formula: '=COUNTIF(A1:A5,0)' }, B6: { value: '', formula: '=TEXT("2.5",0)' },
      B7: { value: 0, formula: '=COUNTIF(A1:A5,"0")' },
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.cells.A2.value).toBe('Closed');
    expect([1, 2, 3, 4, 5, 6, 7].map(i => result.cells['B' + i].value)).toEqual([0, -4, 2, 3, 1, '3', 1]);
  });
});
