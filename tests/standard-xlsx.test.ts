import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportStandardXlsx, importStandardXlsx, importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

describe('标准 Excel 工作簿通道', () => {
  it('导出并重新导入多工作表、中文文本、公式和缓存值', () => {
    const bytes = exportStandardXlsx({
      title: '跨表模型',
      sheets: ['输入参数', '计算结果'],
      activeSheet: '计算结果',
      sheetCells: {
        输入参数: {
          A1: { value: '基础收入' },
          B1: { value: 1000 },
          A2: { value: '增长率' },
          B2: { value: 0.2, kind: 'assumption' },
          A3: { value: '模型输入' },
        },
        计算结果: {
          A1: { value: '预测收入' },
          B1: { value: 1200, formula: "='输入参数'!B1*(1+'输入参数'!B2)", kind: 'forecast' },
        },
      },
      definedNames: [{ name: '增长率', formula: "='输入参数'!$B$2" }],
      mergedRanges: { 输入参数: ['A3:B3'], 计算结果: [] },
    }, new Date('2026-08-11T00:00:00.000Z'));

    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    if (process.env.STANDARD_XLSX_VERIFY_PATH) writeFileSync(process.env.STANDARD_XLSX_VERIFY_PATH, bytes);
    const imported = importStandardXlsx(bytes);
    expect(imported.sheets).toEqual(['输入参数', '计算结果']);
    expect(imported.activeSheet).toBe('计算结果');
    expect(imported.sheetCells.输入参数.A1.value).toBe('基础收入');
    expect(imported.sheetCells.输入参数.B2.value).toBe(0.2);
    expect(imported.sheetCells.计算结果.B1.formula).toBe("='输入参数'!B1*(1+'输入参数'!B2)");
    expect(imported.definedNames).toEqual([{ name: '增长率', formula: "='输入参数'!$B$2" }]);
    expect(imported.mergedRanges.输入参数).toEqual(['A3:B3']);

    imported.sheetCells.输入参数.B1.value = 2000;
    const recalculated = recalculateWorkbookCells(imported.sheetCells, { definedNames: imported.definedNames });
    expect(recalculated.sheetCells.计算结果.B1.value).toBe(2400);
    expect(recalculated.diagnostics).toEqual([]);
  });

  it('展开共享公式并保留数组公式范围元数据', () => {
    const base = exportStandardXlsx({
      title: '公式结构',
      sheets: ['模型'],
      activeSheet: '模型',
      sheetCells: {
        模型: {
          A1: { value: 10 }, B1: { value: 2 }, C1: { value: 20, formula: '=$A1*B$1' },
          A2: { value: 20 }, B2: { value: 3 }, C2: { value: 40, formula: '=$A2*B$1' },
          D1: { value: 20, formula: '=A1:A2*B1:B2', formulaType: 'array', formulaRef: 'D1:D2' },
          D2: { value: 60 },
        },
      },
    });
    const entries = unzipSync(base);
    const sheetPath = Object.keys(entries).find((name) => name.toLowerCase() === 'xl/worksheets/sheet1.xml')!;
    const xml = strFromU8(entries[sheetPath])
      .replace('<f>$A1*B$1</f>', '<f t="shared" ref="C1:C2" si="0">$A1*B$1</f>')
      .replace('<f>$A2*B$1</f>', '<f t="shared" si="0"/>');
    entries[sheetPath] = strToU8(xml);

    const imported = importStandardXlsx(zipSync(entries));
    expect(imported.sheetCells.模型.C1.formula).toBe('=$A1*B$1');
    expect(imported.sheetCells.模型.C2.formula).toBe('=$A2*B$1');
    expect(imported.sheetCells.模型.D1).toMatchObject({ formula: '=A1:A2*B1:B2', formulaType: 'array', formulaRef: 'D1:D2' });

    const exported = exportStandardXlsx({
      title: '公式结构往返', sheets: imported.sheets, activeSheet: imported.activeSheet,
      sheetCells: imported.sheetCells, definedNames: imported.definedNames, mergedRanges: imported.mergedRanges,
    });
    const roundTripXml = strFromU8(unzipSync(exported)['xl/worksheets/sheet1.xml']);
    expect(roundTripXml).toContain('<f t="array" ref="D1:D2">A1:A2*B1:B2</f>');
  });

  it('保留原始样式索引和图表绘图部件，导出不执行图表内容', () => {
    const base = exportStandardXlsx({
      title: '图表与样式', sheets: ['结果'], activeSheet: '结果',
      sheetCells: { 结果: { A1: { value: '指标' }, B1: { value: 1200, kind: 'forecast' } } },
    });
    const entries = unzipSync(base);
    const stylesPath = 'xl/styles.xml';
    const customStyles = strFromU8(entries[stylesPath])
      .replace('cellXfs count="8"', 'cellXfs count="9"')
      .replace('</cellXfs>', '<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/></cellXfs>');
    entries[stylesPath] = strToU8(customStyles);
    const worksheetPath = 'xl/worksheets/sheet1.xml';
    entries[worksheetPath] = strToU8(strFromU8(entries[worksheetPath]).replace('<c r="B1" s="3"', '<c r="B1" s="8"').replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'));
    entries['xl/worksheets/_rels/sheet1.xml.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
    entries['xl/drawings/drawing1.xml'] = strToU8('<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>3</xdr:col><xdr:row>1</xdr:row></xdr:from><xdr:to><xdr:col>9</xdr:col><xdr:row>15</xdr:row></xdr:to><xdr:graphicFrame><xdr:nvGraphicFramePr/><xdr:xfrm/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>');
    entries['xl/drawings/_rels/drawing1.xml.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>');
    entries['xl/charts/chart1.xml'] = strToU8('<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:autoTitleDeleted val="0"/></c:chart></c:chartSpace>');
    const contentTypesPath = '[Content_Types].xml';
    entries[contentTypesPath] = strToU8(strFromU8(entries[contentTypesPath]).replace('</Types>', '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>'));

    const imported = importStandardXlsx(zipSync(entries));
    expect(imported.sheetCells.结果.B1.styleIndex).toBe(8);
    expect(imported.xlsxPreservation.stylesXml).toBe(customStyles);
    expect(imported.xlsxPreservation.drawingRelationships.结果).toBe('rId1');
    expect(imported.xlsxPreservation.parts['xl/charts/chart1.xml']).toBeDefined();

    const exported = exportStandardXlsx({ title: '图表与样式往返', sheets: imported.sheets, activeSheet: imported.activeSheet, sheetCells: imported.sheetCells, xlsxPreservation: imported.xlsxPreservation });
    const outputEntries = unzipSync(exported);
    expect(strFromU8(outputEntries['xl/styles.xml'])).toBe(customStyles);
    expect(strFromU8(outputEntries['xl/charts/chart1.xml'])).toContain('chartSpace');
    expect(strFromU8(outputEntries['xl/worksheets/sheet1.xml'])).toContain('r:id="rId1"');
    expect(strFromU8(outputEntries['xl/worksheets/sheet1.xml.rels'] ?? outputEntries['xl/worksheets/_rels/sheet1.xml.rels'])).toContain('drawing');
  });

  it('拒绝把 Oracle 私有数据页混入标准 Excel 通道', () => {
    const bytes = exportStandardXlsx({
      title: '隔离检查',
      sheets: ['模型', 'CB_DATA_'],
      activeSheet: '模型',
      sheetCells: { 模型: { A1: { value: 1 } }, CB_DATA_: { A1: { value: '私有载荷' } } },
    });

    expect(() => importStandardXlsx(bytes)).toThrow('请使用 Oracle 工作簿兼容识别入口');
  });

  it('兼容验证跳过无关系目标的隐藏模块项，严格通道仍拒绝该结构', () => {
    const base = exportStandardXlsx({
      title: '模块隔离', sheets: ['模型'], activeSheet: '模型', sheetCells: { 模型: { A1: { value: 7 } } },
    });
    const entries = unzipSync(base);
    entries['xl/workbook.xml'] = strToU8(strFromU8(entries['xl/workbook.xml']).replace(
      '</sheets>', '<sheet name="Module1" sheetId="2" state="veryHidden" r:id=""/></sheets>',
    ));
    entries['xl/vbaProject.bin'] = new Uint8Array([1, 2, 3]);
    const archive = zipSync(entries);

    expect(() => importStandardXlsx(archive)).toThrow('标准 Excel 通道不接受 VBA');
    const imported = importXlsxForCompatibilityValidation(archive);
    expect(imported.sheets).toEqual(['模型']);
    expect(imported.sheetCells.模型.A1.value).toBe(7);
    expect(imported.warnings).toContain('兼容验证检测到 VBA 项目；验证器未读取、保留或执行宏字节。');
    expect(imported.warnings.some((warning) => warning.includes('无 OOXML 关系目标') && warning.includes('Module1'))).toBe(true);
  });

  it('识别迭代计算设置并给出不伪造结果的兼容警告', () => {
    const entries = unzipSync(exportStandardXlsx({
      title: '迭代模型', sheets: ['模型'], activeSheet: '模型', sheetCells: { 模型: { A1: { value: 1 } } },
    }));
    entries['xl/workbook.xml'] = strToU8(strFromU8(entries['xl/workbook.xml']).replace(
      '<calcPr ', '<calcPr iterate="1" iterateCount="25" iterateDelta="0.0001" ',
    ));
    const imported = importStandardXlsx(zipSync(entries));
    expect(imported.calculation).toEqual({ iterative: true, maximumIterations: 25, maximumChange: 0.0001 });
    expect(imported.warnings.some((warning) => warning.includes('启用了迭代计算') && warning.includes('25'))).toBe(true);
  });

  it('校验 Excel 工作表名称和活动工作表', () => {
    expect(() => exportStandardXlsx({ title: '错误', sheets: ['无效/名称'], activeSheet: '无效/名称', sheetCells: {} })).toThrow('不符合 Excel 规则');
    expect(() => exportStandardXlsx({ title: '错误', sheets: ['模型'], activeSheet: '不存在', sheetCells: { 模型: {} } })).toThrow('当前工作表不在工作表列表中');
    expect(() => exportStandardXlsx({ title: '错误', sheets: ['模型'], activeSheet: '模型', sheetCells: { 模型: {} }, definedNames: [{ name: 'A1', formula: '=1' }] })).toThrow('定义名称');
    expect(() => exportStandardXlsx({ title: '错误', sheets: ['模型'], activeSheet: '模型', sheetCells: { 模型: {} }, mergedRanges: { 模型: ['A1'] } })).toThrow('合并区域');
  });
});
