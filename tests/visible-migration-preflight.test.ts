import { createHash } from 'node:crypto';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { exportStandardXlsx, importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { inspectVisibleWorkbook, migrateVisibleWorkbook, type MigrationReview } from '../src/import/visibleMigration';
import { previewVisibleWorkbook, reopenVisibleFormulas } from '../src/import/migrationPreview';

function source(formula = '=IF(A1>0,A1*2,0)') {
  return exportStandardXlsx({
    title: '公开工作簿', sheets: ['计算', '说明'], activeSheet: '计算',
    sheetCells: { 计算: { A1: { value: 2 }, B1: { formula, value: 999 } }, 说明: { A1: { value: 123 } } },
  });
}
function patch(bytes: Uint8Array, entry: string, from: string, to: string) {
  const zip = unzipSync(bytes);
  const before = strFromU8(zip[entry]);
  expect(before).toContain(from);
  zip[entry] = strToU8(before.replace(from, to));
  return zipSync(zip);
}
function review(bytes: Uint8Array): MigrationReview {
  return { sourceSha256: createHash('sha256').update(bytes).digest('hex'), reviewer: '合成数据测试', inventoryConfirmed: true, correlationsConfirmed: true,
    objects: [
      { id: 'x', name: '输入', sheet: '计算', address: 'A1', kind: 'assumption', confirmed: true, distribution: { type: 'uniform', minimum: 1, maximum: 3 } },
      { id: 'y', name: '输出', sheet: '计算', address: 'B1', kind: 'forecast', confirmed: true },
    ], correlations: [] };
}

it.each(['=IFERROR(_xll.CB.GetForeStatFN(A1),0)', '=IF(1,7,UNKNOWN_TEST(A1))', '=ISERROR(MISSING(A1))'])(
  '预检覆盖未执行或被吞错的函数，普通工作表保持既有语义 %s', async formula => {
    const bytes = source(formula);
    const normal = importXlsxForCompatibilityValidation(bytes);
    expect(recalculateWorkbookCells(normal.sheetCells).diagnostics).toHaveLength(0);
    const inspection = inspectVisibleWorkbook(bytes);
    expect(inspection.issues[0].reason).toContain('不支持函数');
    expect(previewVisibleWorkbook(inspection)).toMatchObject({ status: 'blocked', errorCount: 1 });
    expect(() => reopenVisibleFormulas(inspection)).toThrow('计算!B1');
    await expect(migrateVisibleWorkbook(bytes, review(bytes))).rejects.toThrow('计算!B1');
  });

it('区分空字符串、缺失缓存以及没有数值预测的工作簿', () => {
  const original = source();
  const noCache = patch(original, 'xl/worksheets/sheet1.xml', '<v>999</v>', '');
  expect(previewVisibleWorkbook(inspectVisibleWorkbook(noCache))).toMatchObject({ missingCaches: 1, cacheDifferences: 0 });
  const text = exportStandardXlsx({ title: '空文本', sheets: ['表'], activeSheet: '表',
    sheetCells: { 表: { A1: { value: 2 }, B1: { value: '', formula: '=IF(A1=2,"",1)' }, C1: { value: 4, formula: '=A1*2' } } } });
  expect(previewVisibleWorkbook(inspectVisibleWorkbook(text))).toMatchObject({ missingCaches: 0, cacheDifferences: 0 });
  expect(inspectVisibleWorkbook(source('="文本"')).blockers.join()).toContain('数值公式');
});

it('名称展开后检查函数，不把字符串当成调用', () => {
  const base = source('=IFERROR(BadName,4)');
  const bytes = patch(base, 'xl/workbook.xml', '</workbook>', '<definedNames><definedName name="BadName">UNKNOWN_TEST(A1)</definedName></definedNames></workbook>');
  expect(inspectVisibleWorkbook(bytes).blockers.join()).toContain('UNKNOWN_TEST');
  expect(inspectVisibleWorkbook(source('=IF(A1=0,"UNKNOWN_TEST()",4)')).blockers).toEqual([]);
});

it('预检只重开公式，报告缓存差值，正式转换另行验证两次仿真', async () => {
  const bytes = source();
  const input = inspectVisibleWorkbook(bytes);
  const report = previewVisibleWorkbook(input);
  expect(report).toMatchObject({ status: 'needs-review', formulaCount: 1, reopenedMatches: 1, cacheDifferences: 1,
    formulas: [{ address: 'B1', cache: 999, recalculated: 4, reopened: 4, delta: -995 }] });
  expect(reopenVisibleFormulas(input).model).toEqual({ objects: [], assumptionDistributions: {}, correlations: [] });
  expect((await migrateVisibleWorkbook(bytes, review(bytes))).forecasts).toEqual([{ id: 'y', compared: 100, different: 0 }]);
});

it('跳过私有表及其作用域名称，保留公开定义，不保留私有载荷', async () => {
  const bytes = patch(patch(source(), 'xl/workbook.xml', 'name="说明"', 'name="CB_DATA_" state="veryHidden"'),
    'xl/workbook.xml', '</workbook>', '<definedNames><definedName name="privateName" localSheetId="1">1</definedName><definedName name="CB_Internal">1</definedName><definedName name="publicName">2</definedName></definedNames></workbook>');
  const result = await migrateVisibleWorkbook(bytes, review(bytes));
  expect(result.document.workbook.sheets).toEqual(['计算']);
  expect(result.document.workbook.definedNames.map(item => item.name)).toEqual(['publicName']);
  expect(JSON.stringify(result.document)).not.toMatch(/CB_DATA_|CB_Internal|privateName/);
});

it('隐藏工作表、行、列均排除，未显式处置前阻止整本转换', async () => {
  const base = source();
  const sheet = patch(base, 'xl/workbook.xml', 'name="说明"', 'name="说明" state = "hidden"');
  const row = patch(base, 'xl/worksheets/sheet2.xml', '<row ', '<row hidden="true" ');
  const col = patch(base, 'xl/worksheets/sheet2.xml', '<sheetData>', '<cols><col min="1" max="1" hidden="1"/></cols><sheetData>');
  for (const bytes of [sheet, row, col]) {
    const input = inspectVisibleWorkbook(bytes);
    expect(input.source.sheetCells.说明?.A1).toBeUndefined();
    await expect(migrateVisibleWorkbook(bytes, review(bytes))).rejects.toThrow('隐藏');
  }
});

it('阻止错误处理函数遮蔽工作表缺失及丢失公式退化为常量', () => {
  expect(inspectVisibleWorkbook(source("=IFERROR('缺失'!A1,0)")).blockers.join()).toContain('未迁移');
  const bytes = patch(source('=A1*2'), 'xl/worksheets/sheet1.xml', '<f>A1*2</f>', '<f/>');
  expect(inspectVisibleWorkbook(bytes).blockers.join()).toContain('缓存值');
});
