import { describe, expect, it } from 'vitest';
import { extractAnalysisRangeTable } from '../src/model/rangeData';
import type { SheetCellMap } from '../src/types';

const cells: SheetCellMap = {
  数据: {
    A1: { value: '收入' },
    B1: { value: '' },
    A2: { value: 10 },
    B2: { value: '一月' },
    B3: { value: 20 },
    A4: { value: Number.POSITIVE_INFINITY },
  },
};

describe('数据分析范围提取合同', () => {
  it('有标题时保留按原始行对齐的 null、文本和非有限数值，不独立压缩各列', () => {
    const table = extractAnalysisRangeTable(cells, '数据!A1:B4', true);

    expect(table).toEqual({
      sheet: '数据',
      range: '数据!A1:B4',
      rowNumbers: [2, 3, 4],
      columns: [
        { id: 'column-A', column: 'A', header: '收入', address: '数据!A2:A4', values: [10, null, Number.POSITIVE_INFINITY] },
        { id: 'column-B', column: 'B', header: 'B', address: '数据!B2:B4', values: ['一月', 20, null] },
      ],
    });
  });

  it('无标题时把首行纳入数据并使用列字母作为标题', () => {
    const table = extractAnalysisRangeTable(cells, '数据!A1:B3', false);

    expect(table?.rowNumbers).toEqual([1, 2, 3]);
    expect(table?.columns.map(({ header, values }) => ({ header, values }))).toEqual([
      { header: 'A', values: ['收入', 10, null] },
      { header: 'B', values: ['', '一月', 20] },
    ]);
  });

  it('非法范围或仅标题范围不生成伪表格', () => {
    expect(extractAnalysisRangeTable(cells, 'bad-range', true)).toBeNull();
    expect(extractAnalysisRangeTable(cells, '数据!A1:B1', true)).toBeNull();
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('非法 maximumCells=%s 被拒绝', (maximumCells) => {
    expect(() => extractAnalysisRangeTable(cells, '数据!A1:B3', true, maximumCells)).toThrow(/区域上限必须是大于 0 的安全整数/);
  });

  it('范围超过单元格上限时在分配数据前拒绝', () => {
    expect(() => extractAnalysisRangeTable(cells, '数据!A1:B4', true, 5)).toThrow(/包含 6 个数据单元格，超过上限 5/);
  });
});
