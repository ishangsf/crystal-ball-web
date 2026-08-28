import { describe, expect, it } from 'vitest';
import { recalculateCells } from '../src/model/formulaEngine';
import type { CellData } from '../src/types';

function recalculate(cells: Record<string, CellData>) {
  return recalculateCells(cells);
}

function expectFiniteNumber(value: CellData['value']): asserts value is number {
  expect(typeof value).toBe('number');
  expect(Number.isFinite(value)).toBe(true);
}

function npvAtRate(cashFlows: number[], rate: number) {
  return cashFlows.reduce((total, cashFlow, index) => total + cashFlow / (1 + rate) ** index, 0);
}

describe('Return on Investment.xlsx 公开 IRR 公式兼容合同', () => {
  it('默认 guess=10% 与显式 guess 对唯一根给出同一有限结果', () => {
    const result = recalculate({
      A1: { value: -70_000 },
      A2: { value: 12_000 },
      A3: { value: 15_000 },
      A4: { value: 18_000 },
      A5: { value: 21_000 },
      A6: { value: 26_000 },
      B1: { value: 0, formula: '=IRR(A1:A6)' },
      B2: { value: 0, formula: '=IRR(A1:A6,10%)' },
      B3: { value: 0, formula: '=IRR(A1:A6,5%)' },
    });

    for (const address of ['B1', 'B2', 'B3']) expectFiniteNumber(result.cells[address].value);
    expect(result.cells.B1.value).toBeCloseTo(0.086630948, 8);
    expect(result.cells.B2.value).toBeCloseTo(result.cells.B1.value as number, 10);
    expect(result.cells.B3.value).toBeCloseTo(result.cells.B1.value as number, 10);
    expect(result.diagnostics).toEqual([]);
  });

  it('ROI 示例的 IF(ISERROR(IRR(...)),"N/A",IRR(...)) 对成功与失败均保持短路语义', () => {
    const successFlows = [-100, 30, 40, 50, 10, 5];
    const success = recalculate({
      C53: { value: successFlows[0] }, D53: { value: successFlows[1] }, E53: { value: successFlows[2] },
      F53: { value: successFlows[3] }, G53: { value: successFlows[4] }, H53: { value: successFlows[5] },
      I53: { value: '', formula: '=IF(ISERROR(IRR(C53:H53))=TRUE,"N/A",IRR(C53:H53))' },
    });
    expectFiniteNumber(success.cells.I53.value);
    expect(Math.abs(npvAtRate(successFlows, success.cells.I53.value))).toBeLessThanOrEqual(1e-8);
    expect(success.diagnostics).toEqual([]);

    const failed = recalculate({
      C53: { value: 100 }, D53: { value: 30 }, E53: { value: 40 },
      F53: { value: 50 }, G53: { value: 10 }, H53: { value: 5 },
      I53: { value: '', formula: '=IF(ISERROR(IRR(C53:H53))=TRUE,"N/A",IRR(C53:H53))' },
    });
    expect(failed.cells.I53.value).toBe('N/A');
    expect(failed.diagnostics).toEqual([]);
  });

  it('接近 -1 的合法根保持在定义域内且满足零净现值', () => {
    const cashFlows = [-100, 1];
    const result = recalculate({
      A1: { value: cashFlows[0] }, A2: { value: cashFlows[1] },
      B1: { value: 0, formula: '=IRR(A1:A2,-90%)' },
    });

    expectFiniteNumber(result.cells.B1.value);
    expect(result.cells.B1.value).toBeGreaterThan(-1);
    expect(result.cells.B1.value).toBeCloseTo(-0.99, 10);
    expect(Math.abs(npvAtRate(cashFlows, result.cells.B1.value))).toBeLessThanOrEqual(1e-8);
    expect(result.diagnostics).toEqual([]);
  });

  it('存在多个合法根时由显式 guess 选择相邻根', () => {
    const cashFlows = [-100, 230, -132];
    const result = recalculate({
      A1: { value: cashFlows[0] }, A2: { value: cashFlows[1] }, A3: { value: cashFlows[2] },
      B1: { value: 0, formula: '=IRR(A1:A3,5%)' },
      B2: { value: 0, formula: '=IRR(A1:A3,25%)' },
      B3: { value: 0, formula: '=IRR(A1:A3,5)' },
    });

    expectFiniteNumber(result.cells.B1.value);
    expectFiniteNumber(result.cells.B2.value);
    expectFiniteNumber(result.cells.B3.value);
    expect(result.cells.B1.value).toBeCloseTo(0.1, 8);
    expect(result.cells.B2.value).toBeCloseTo(0.2, 8);
    expect(result.cells.B3.value).toBeCloseTo(0.2, 8);
    expect(Math.abs(npvAtRate(cashFlows, result.cells.B1.value))).toBeLessThanOrEqual(1e-8);
    expect(Math.abs(npvAtRate(cashFlows, result.cells.B2.value))).toBeLessThanOrEqual(1e-8);
    expect(Math.abs(npvAtRate(cashFlows, result.cells.B3.value))).toBeLessThanOrEqual(1e-8);
    expect(result.diagnostics).toEqual([]);
  });

  it('引用区域内的文本、逻辑值和空白被忽略且不占现金流期数', () => {
    const result = recalculate({
      A1: { value: -100 },
      A2: { value: true },
      A3: { value: '10' },
      A4: { value: '' },
      A5: { value: 110 },
      B1: { value: 0, formula: '=IRR(A1:A5)' },
      C1: { value: -100 },
      C2: { value: 110 },
      D1: { value: 0, formula: '=IRR(C1:C2)' },
    });

    expectFiniteNumber(result.cells.B1.value);
    expectFiniteNumber(result.cells.D1.value);
    expect(result.cells.B1.value).toBeCloseTo(result.cells.D1.value, 12);
    expect(result.cells.B1.value).toBeCloseTo(0.1, 10);
    expect(result.diagnostics).toEqual([]);
  });

  it.each([
    { label: '无符号变化', cells: { A1: { value: 100 }, A2: { value: 20 }, A3: { value: 5 } } },
    { label: '全零序列', cells: { A1: { value: 0 }, A2: { value: 0 }, A3: { value: 0 } } },
    { label: '单值序列', cells: { A1: { value: -100 } } },
  ])('$label 返回明确计算诊断', ({ cells }) => {
    const result = recalculate({ ...cells, B1: { value: 0, formula: '=IRR(A1:A3)' } });
    expect(result.cells.B1.value).toBe('#计算错误');
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        address: 'B1',
        code: 'evaluation',
        message: 'IRR 需要至少一个正现金流和一个负现金流。',
      }),
    ]);
  });

  it('非有限现金流传播为明确错误，不得被静默过滤或改变现金流期数', () => {
    const result = recalculate({
      A1: { value: -100 }, A2: { value: Number.POSITIVE_INFINITY }, A3: { value: 110 },
      B1: { value: 0, formula: '=IRR(A1:A3)' },
    });

    expect(result.cells.B1.value).toBe('#计算错误');
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ address: 'B1', code: 'evaluation', message: expect.stringMatching(/IRR.*有限|有限.*IRR/) }),
    ]);
  });
});
