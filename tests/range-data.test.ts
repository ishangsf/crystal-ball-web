import { describe, expect, it } from 'vitest';
import { excelColumnName, excelColumnNumber, extractNumericRange, extractNumericRangeTable, extractPeriodLabels, parseCellRange } from '../src/model/rangeData';
import type { SheetCellMap } from '../src/types';

const sheetCells: SheetCellMap = {
  "月度'预测": {
    AK34: { value: '年份' },
    AL34: { value: '收入' },
    AM34: { value: '成本' },
    AK35: { value: 2025 },
    AL35: { value: 120 },
    AM35: { value: 70 },
    AK36: { value: 2026 },
    AL36: { value: 135 },
    AM36: { value: 78 },
  },
  长序列: {
    B1214: { value: 10 },
    B1215: { value: 20 },
    B1216: { value: 30 },
  },
};

describe('Excel 区域数据读取', () => {
  it('解析带引号工作表、多字母列、绝对引用和反向区域', () => {
    expect(parseCellRange("'月度''预测'!$AM$36:$AK$34")).toEqual({
      sheet: "月度'预测",
      startColumn: 37,
      endColumn: 39,
      startRow: 34,
      endRow: 36,
    });
    expect(excelColumnNumber('XFD')).toBe(16_384);
    expect(excelColumnName(16_384)).toBe('XFD');
    expect(parseCellRange('数据!XFE1:XFE2')).toBeNull();
  });

  it('标题模式跳过完整首行，不会误删第一项数值', () => {
    expect(extractNumericRange(sheetCells, "'月度''预测'!AK34:AM36", true)).toEqual([2025, 120, 70, 2026, 135, 78]);
    expect(extractNumericRange(sheetCells, '长序列!B1214:B1216')).toEqual([10, 20, 30]);
  });

  it('按列提取带标题的矩形数值表并保留规范区域', () => {
    expect(extractNumericRangeTable(sheetCells, "'月度''预测'!AK34:AM36")).toEqual({
      sheet: "月度'预测",
      range: "月度'预测!AK34:AM36",
      rowCount: 2,
      columns: [
        { column: 'AK', header: '年份', values: [2025, 2026] },
        { column: 'AL', header: '收入', values: [120, 135] },
        { column: 'AM', header: '成本', values: [70, 78] },
      ],
    });
  });

  it('仅读取单列且连续的可见期间标签，不把期间当作数值输入', () => {
    expect(extractPeriodLabels(sheetCells, "'月度''预测'!AK35:AK36")).toEqual(['2025', '2026']);
    expect(extractPeriodLabels(sheetCells, "'月度''预测'!AK35:AL36")).toEqual([]);
    expect(extractPeriodLabels(sheetCells, "'月度''预测'!AK33:AK35")).toEqual([]);
  });
});
