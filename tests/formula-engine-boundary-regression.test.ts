import { describe, expect, it } from 'vitest';
import { recalculateCells, recalculateWorkbookCells } from '../src/model/formulaEngine';

describe('公式重算边界回归', () => {
  it('FIND 未找到文本时由 IFERROR 捕获，而不是把 NaN 写入单元格', () => {
    const result = recalculateCells({
      A1: { value: 0, formula: '=IFERROR(FIND("x","abc"),42)' },
      A2: { value: 0, formula: '=ISERROR(FIND("x","abc"))' },
      A3: { value: 0, formula: '=FIND("x","abc")' },
    });

    expect(result.cells.A1.value).toBe(42);
    expect(result.cells.A2.value).toBe(true);
    expect(result.cells.A3.value).toBe('#计算错误');
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ address: 'A3', code: 'evaluation', message: '公式结果不是有限数值。' }),
    ]);
  });

  it('数组 FIND 的非有限元素可被 ISERR 逐元素识别', () => {
    const result = recalculateCells({
      A1: { value: '甲' },
      A2: { value: '乙' },
      B1: { value: 0, formula: '=ISERR(FIND(A1:A2,"甲"))', formulaType: 'array', formulaRef: 'B1:B2' },
      B2: { value: 0 },
    });

    expect([result.cells.B1.value, result.cells.B2.value]).toEqual([false, true]);
    expect(result.diagnostics).toEqual([]);
  });

  it('公式错误不会被下游单元格的旧缓存值伪装成成功结果', () => {
    const result = recalculateWorkbookCells({
      模型: {
        A1: { value: 999, formula: '=FIND("x","abc")' },
        B1: { value: 321, formula: '=A1+1' },
      },
    });

    expect(result.sheetCells.模型.A1.value).toBe('#计算错误');
    expect(result.sheetCells.模型.B1.value).toBe('#计算错误');
    expect(result.diagnostics.filter((item) => item.code === 'evaluation')).toHaveLength(2);
  });
});
