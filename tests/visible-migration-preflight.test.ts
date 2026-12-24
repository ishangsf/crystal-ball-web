import { createHash } from 'node:crypto';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it } from 'vitest';
import { exportStandardXlsx, importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { executeMigrationJob } from '../src/import/migrationJob';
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

it('隐藏工作表、行、列纳入预检复核，未显式勾选确认前阻止迁移，勾选确认后放行', async () => {
  const base = source();
  const sheet = patch(base, 'xl/workbook.xml', 'name="说明"', 'name="说明" state = "hidden"');
  const row = patch(base, 'xl/worksheets/sheet2.xml', '<row ', '<row hidden="true" ');
  const col = patch(base, 'xl/worksheets/sheet2.xml', '<sheetData>', '<cols><col min="1" max="1" hidden="1"/></cols><sheetData>');
  for (const bytes of [sheet, row, col]) {
    const input = inspectVisibleWorkbook(bytes);
    expect(input.blockers).toEqual([]);
    expect(input.hiddenContent.totalHiddenCellCount).toBe(1);
    expect(input.source.sheetCells.说明?.A1?.value).toBe(123);
    expect(previewVisibleWorkbook(input)).toMatchObject({ status: 'needs-review' });
    await expect(migrateVisibleWorkbook(bytes, review(bytes))).rejects.toThrow('隐藏');
    const migrated = await migrateVisibleWorkbook(bytes, { ...review(bytes), hiddenContentConfirmed: true });
    expect(migrated.document.workbook.sheetCells.说明.A1.value).toBe(123);
  }
});

it('隐藏行被 NORMSINV 公式引用时预检正确求值而不产生误阻断', () => {
  const base = exportStandardXlsx({
    title: '供应链隐藏行',
    sheets: ['Model'],
    activeSheet: 'Model',
    sheetCells: {
      Model: {
        A1: { value: 10 },
        B2: { value: 0.81267 },
        H35: { value: 2.3877776957883232, formula: '=NORMSINV(B2)+1.5' },
      },
    },
  });
  const withHiddenRow = patch(base, 'xl/worksheets/sheet1.xml', '<row r="2">', '<row r="2" hidden="1">');
  const input = inspectVisibleWorkbook(withHiddenRow);
  const report = previewVisibleWorkbook(input);
  expect(report.status).toBe('needs-review');
  expect(input.hiddenContent.cellGroups).toEqual([
    expect.objectContaining({ sheet: 'Model', hiddenRowCount: 1, cellCount: 1, sampleAddresses: ['B2'] }),
  ]);
  if (report.status === 'needs-review') {
    const h35 = report.formulas.find(item => item.address === 'H35')!;
    expect(Number(h35.recalculated)).toBeCloseTo(2.3877776957883232, 4);
  }
});

it('放行 .xlsm 只读导入并明示忽略 VBA 宏，兼容 zeroHeight 默认行高与无关系隐藏模块', async () => {
  const base = source();
  const zip = unzipSync(base);
  zip['xl/vbaProject.bin'] = new Uint8Array([0x56, 0x42, 0x41]);
  zip['xl/workbook.xml'] = strToU8(strFromU8(zip['xl/workbook.xml']).replace(
    '</sheets>',
    '<sheet name="Module1" sheetId="9" state="veryHidden" r:id=""/></sheets>',
  ));
  zip['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet1.xml'])
    .replace('<sheetFormatPr defaultRowHeight="15"/>', '<sheetFormatPr defaultRowHeight="0" zeroHeight="1"/>')
    .replace('<row r="1">', '<row r="1" ht="15">'));
  const xlsmBytes = zipSync(zip);

  const preview = await executeMigrationJob({ file: new File([xlsmBytes], '宏模型.xlsm') });
  expect(preview.stage).toBe('preview');
  if (preview.stage === 'preview') {
    expect(preview.report.status).toBe('needs-review');
    expect(preview.report.hasVbaProject).toBe(true);
    expect(preview.report.skippedVbaModules).toEqual(['Module1']);
    expect(preview.report.hiddenContent.totalHiddenCellCount).toBe(0);
    expect(preview.report.warnings.some(w => w.includes('VBA'))).toBe(true);
  }
  const verified = await executeMigrationJob({ file: new File([xlsmBytes], '宏模型.xlsm'), review: review(xlsmBytes) });
  expect(verified.stage).toBe('verified');
  if (verified.stage === 'verified') {
    expect(verified.receipt.vbaIgnored).toBe(true);
    expect(verified.content).not.toContain('vbaProject');
    expect(verified.content).not.toContain('Module1');
  }
  await expect(executeMigrationJob({ file: new File([xlsmBytes], '旧格式.xls') })).rejects.toThrow('.xlsx 或 .xlsm');
});

it('放行收敛的迭代计算工作簿进入迁移，未收敛循环仍诚实阻断', async () => {
  const base = exportStandardXlsx({
    title: '迭代迁移',
    sheets: ['Model'],
    activeSheet: 'Model',
    sheetCells: {
      Model: {
        A1: { value: 10 },
        B1: { value: 5, formula: '=0.5*B1+0.5*A1' },
      },
    },
  });
  const iterativeBytes = patch(base, 'xl/workbook.xml', '<calcPr ', '<calcPr iterate="1" iterateCount="100" iterateDelta="0.0001" ');
  const inspection = inspectVisibleWorkbook(iterativeBytes);
  const report = previewVisibleWorkbook(inspection);
  expect(report.status).toBe('needs-review');
  expect(report.calculation.iterative).toBe(true);
  expect(report.iteration?.converged).toBe(true);
  if (report.status === 'needs-review') {
    expect(Number(report.formulas[0].recalculated)).toBeCloseTo(10, 3);
  }

  const iterReview: MigrationReview = {
    sourceSha256: createHash('sha256').update(iterativeBytes).digest('hex'),
    reviewer: '迭代复核',
    inventoryConfirmed: true,
    correlationsConfirmed: true,
    objects: [
      { id: 'x', name: '输入', sheet: 'Model', address: 'A1', kind: 'assumption', confirmed: true, distribution: { type: 'uniform', minimum: 8, maximum: 12 } },
      { id: 'y', name: '稳态输出', sheet: 'Model', address: 'B1', kind: 'forecast', confirmed: true },
    ],
    correlations: [],
  };
  const migrated = await migrateVisibleWorkbook(iterativeBytes, iterReview);
  expect(migrated.calculation.iterative).toBe(true);
  expect(migrated.forecasts).toEqual([{ id: 'y', compared: 100, different: 0 }]);

  const diverging = patch(
    exportStandardXlsx({
      title: '发散循环',
      sheets: ['Model'],
      activeSheet: 'Model',
      sheetCells: { Model: { A1: { value: 1 }, B1: { value: 1, formula: '=B1+A1' } } },
    }),
    'xl/workbook.xml',
    '<calcPr ',
    '<calcPr iterate="1" iterateCount="5" iterateDelta="0.0001" ',
  );
  const divergingReport = previewVisibleWorkbook(inspectVisibleWorkbook(diverging));
  expect(divergingReport.status).toBe('blocked');
  expect(divergingReport.blockers.join('\n')).toContain('未收敛');
});

it('预检识别受支持的 _XLL.CB.* / CB.* 函数且不阻断，未支持 CB.* 仍阻断', () => {
  const bytes = exportStandardXlsx({
    title: 'CB函数预检',
    sheets: ['Model'],
    activeSheet: 'Model',
    sheetCells: {
      Model: {
        A1: { value: 10 },
        B1: { value: 10, formula: '=_xll.CB.Normal(A1,2)' },
        B2: { value: 2, formula: '=CB.Triangular(1,2,3)' },
        B3: { value: 1000, formula: '=_xll.CB.GetRunPrefsFN(1)' },
        B4: { value: 0, formula: '=IFERROR(_xll.CB.GetForeStatFN(B1,2),0)' },
        B5: { value: 'CB.Normal(1,2)' },
      },
    },
  });
  const report = previewVisibleWorkbook(inspectVisibleWorkbook(bytes));
  expect(report.status).toBe('needs-review');
  expect(report.cbFunctions).toEqual([
    expect.objectContaining({ name: 'CB.GETFORESTATFN', count: 1, supported: true }),
    expect.objectContaining({ name: 'CB.GETRUNPREFSFN', count: 1, supported: true }),
    expect.objectContaining({ name: 'CB.NORMAL', count: 1, supported: true }),
    expect.objectContaining({ name: 'CB.TRIANGULAR', count: 1, supported: true }),
  ]);

  const unknownCb = source('=_xll.CB.UnknownFunction(A1)');
  const blocked = previewVisibleWorkbook(inspectVisibleWorkbook(unknownCb));
  expect(blocked.status).toBe('blocked');
  expect(blocked.cbFunctions).toEqual([
    expect.objectContaining({ name: 'CB.UNKNOWNFUNCTION', count: 1, supported: false }),
  ]);
});

it('阻止错误处理函数遮蔽工作表缺失及丢失公式退化为常量', () => {
  expect(inspectVisibleWorkbook(source("=IFERROR('缺失'!A1,0)")).blockers.join()).toContain('未迁移');
  const bytes = patch(source('=A1*2'), 'xl/worksheets/sheet1.xml', '<f>A1*2</f>', '<f/>');
  expect(inspectVisibleWorkbook(bytes).blockers.join()).toContain('缓存值');
});
