/** @vitest-environment jsdom */

import './setup';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import App from '../src/App';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel } from '../src/engine/types';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { exportStandardXlsx, importStandardXlsx } from '../src/io/standardXlsx';

afterEach(() => {
  cleanup();
});

function packHex(hex: string) {
  let value = '';
  for (let index = 0; index < hex.length; index += 2) {
    value += String.fromCharCode(hex.charCodeAt(index) | (hex.charCodeAt(index + 1) << 8));
  }
  return value;
}

type OracleArchiveOptions = {
  withCrystalBall?: boolean;
  version?: string;
  withVba?: boolean;
};

function oracleArchive({ withCrystalBall = true, version = '11.1.2.4.000', withVba = false }: OracleArchiveOptions = {}) {
  const workbookDefinedNames = withCrystalBall
    ? `<definedNames>
      <definedName name="CB_${'a'.repeat(32)}">Model!$D$11</definedName>
      <definedName name="CB_${'b'.repeat(32)}">Model!$D$12</definedName>
      <definedName name="CB_${'c'.repeat(32)}">Model!$D$13</definedName>
      <definedName name="CBCR_${'d'.repeat(32)}">Model!$H$12</definedName>
      <definedName name="CB_Block_${'e'.repeat(32)}">'${version}'</definedName>
    </definedNames>`
    : '';
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Model" sheetId="1" r:id="rId1"/>${withCrystalBall ? '<sheet name="CB_DATA_" sheetId="2" state="hidden" r:id="rId2"/>' : ''}</sheets>${workbookDefinedNames}</workbook>`;
  const relationships = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="worksheet"/>${withCrystalBall ? '<Relationship Id="rId2" Target="worksheets/sheet2.xml" Type="worksheet"/>' : ''}</Relationships>`;
  const modelSheet = withCrystalBall
    ? '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="11"><c r="B11" t="s"><v>0</v></c><c r="D11"><v>0.3</v></c></row><row r="12"><c r="B12" t="s"><v>1</v></c><c r="D12"><f>D8-C8</f><v>4.61</v></c></row><row r="13"><c r="B13" t="s"><v>2</v></c><c r="D13"><v>12</v></c></row></sheetData></worksheet>'
    : '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>42</v></c></row></sheetData></worksheet>';
  const entries: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(relationships),
    'xl/worksheets/sheet1.xml': strToU8(modelSheet),
  };
  if (withCrystalBall) {
    const packed = packHex('8710dec5b5c6c15d91ed91feea77c6f6'.repeat(8));
    entries['xl/sharedStrings.xml'] = strToU8('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Input demand</t></si><si><t>Forecast output</t></si><si><t>Decision plan</t></si><si><t>' + packed + '</t></si></sst>');
    entries['xl/worksheets/sheet2.xml'] = strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>3</v></c></row></sheetData></worksheet>');
  }
  if (withVba) entries['xl/vbaProject.bin'] = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
  return zipSync(entries);
}

describe('Oracle 只读兼容续回归', () => {
  it('keeps an ordinary standard workbook as a negative sample', () => {
    const bytes = exportStandardXlsx({
      title: '普通 Excel 负样本',
      sheets: ['模型'],
      activeSheet: '模型',
      sheetCells: { 模型: { A1: { value: '普通输入' }, B1: { value: 42 } } },
    });

    const report = recognizeOracleCbWorkbook(bytes);

    expect(report.recognized).toBe(false);
    expect(report.confidence).toBe('none');
    expect(report.hiddenDataSheet).toBeNull();
    expect(report.objectReferences).toHaveLength(0);
    expect(report.semanticMappings).toHaveLength(0);
    expect(report.adapter.status).toBe('unsupported');
  });

  it('keeps unknown Oracle versions read-only while exposing semantic candidates and VBA safety', () => {
    const report = recognizeOracleCbWorkbook(oracleArchive({ version: '99.1.0', withVba: true }));

    expect(report.recognized).toBe(true);
    expect(report.sourceType).toBe('xlsm');
    expect(report.hasVbaProject).toBe(true);
    expect(report.adapter.family).toBe('unknown');
    expect(report.adapter.status).toBe('unsupported');
    expect(report.warnings).toContain('工作簿包含 VBA；只读导入器不会执行宏。');
    expect(report.warnings).toContain('版本不在兼容矩阵，当前不生成可执行对象。');
    expect(report.correlationReferences).toHaveLength(1);

    expect(report.semanticMappings).toEqual(expect.arrayContaining([
      expect.objectContaining({ address: 'D11', kind: 'assumption', confidence: 'high', label: 'Input demand' }),
      expect.objectContaining({ address: 'D12', kind: 'forecast', confidence: 'high', label: 'Forecast output', formula: '=D8-C8' }),
      expect.objectContaining({ address: 'D13', kind: 'decision', confidence: 'high', label: 'Decision plan' }),
    ]));
    expect(report.semanticMappings.every((mapping) => mapping.warnings.some((warning) => warning.includes('人工确认')))).toBe(true);
  });

  it('renders an unknown-version Oracle report as a disabled confirmation flow', async () => {
    const user = userEvent.setup();
    render(createElement(App));
    const file = new File([oracleArchive({ version: '99.1.0', withVba: true })], '未知版本.xlsm', { type: 'application/vnd.ms-excel.sheet.macroEnabled.12' });

    await user.upload(screen.getByLabelText('识别 Oracle 工作簿'), file);

    const report = await screen.findByRole('dialog', { name: 'Oracle 工作簿兼容报告' });
    expect(within(report).getByText('已识别 Crystal Ball 数据')).toBeInTheDocument();
    expect(within(report).getByText('未知版本只读适配器')).toBeInTheDocument();
    expect(within(report).getByText('包含但不执行')).toBeInTheDocument();
    expect(within(report).getByText('只读语义候选')).toBeInTheDocument();
    expect(within(report).getByRole('button', { name: '语义映射需确认' })).toBeDisabled();
  });
});

describe('标准 XLSX 互操作续回归', () => {
  it('retains standard style and chart parts across import and export', () => {
    const base = exportStandardXlsx({
      title: '标准部件往返',
      sheets: ['结果'],
      activeSheet: '结果',
      sheetCells: { 结果: { A1: { value: '指标' }, B1: { value: 1200, kind: 'forecast' } } },
    });
    const entries = unzipSync(base);
    const customStyles = strFromU8(entries['xl/styles.xml'])
      .replace('cellXfs count="8"', 'cellXfs count="9"')
      .replace('</cellXfs>', '<xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/></cellXfs>');
    entries['xl/styles.xml'] = strToU8(customStyles);
    entries['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(entries['xl/worksheets/sheet1.xml']).replace('<c r="B1"', '<c r="B1" s="8"').replace('</worksheet>', '<drawing r:id="rId1"/></worksheet>'));
    entries['xl/worksheets/_rels/sheet1.xml.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
    entries['xl/drawings/drawing1.xml'] = strToU8('<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:twoCellAnchor><xdr:from><xdr:col>3</xdr:col><xdr:row>1</xdr:row></xdr:from><xdr:to><xdr:col>9</xdr:col><xdr:row>15</xdr:row></xdr:to><xdr:graphicFrame><xdr:nvGraphicFramePr/><xdr:xfrm/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>');
    entries['xl/drawings/_rels/drawing1.xml.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>');
    entries['xl/charts/chart1.xml'] = strToU8('<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:autoTitleDeleted val="0"/></c:chart></c:chartSpace>');
    entries['[Content_Types].xml'] = strToU8(strFromU8(entries['[Content_Types].xml']).replace('</Types>', '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>'));

    const imported = importStandardXlsx(zipSync(entries));
    expect(imported.sheetCells.结果.B1.styleIndex).toBe(8);
    expect(imported.xlsxPreservation.stylesXml).toBe(customStyles);
    expect(imported.xlsxPreservation.parts['xl/charts/chart1.xml']).toBeDefined();
    expect(imported.xlsxPreservation.drawingRelationships.结果).toBe('rId1');

    const exported = exportStandardXlsx({ title: '标准部件往返', sheets: imported.sheets, activeSheet: imported.activeSheet, sheetCells: imported.sheetCells, xlsxPreservation: imported.xlsxPreservation });
    const output = unzipSync(exported);
    expect(strFromU8(output['xl/styles.xml'])).toBe(customStyles);
    expect(strFromU8(output['xl/charts/chart1.xml'])).toContain('chartSpace');
    expect(strFromU8(output['xl/worksheets/sheet1.xml'])).toContain('r:id="rId1"');
  });

  it('keeps VBA and Oracle private pages out of the standard channel', () => {
    const base = exportStandardXlsx({ title: '通道隔离', sheets: ['模型'], activeSheet: '模型', sheetCells: { 模型: { A1: { value: 1 } } } });
    const entries = unzipSync(base);
    entries['xl/vbaProject.bin'] = new Uint8Array([0x00, 0x01]);
    expect(() => importStandardXlsx(zipSync(entries))).toThrow('标准 Excel 通道不接受 VBA');

    const privatePage = exportStandardXlsx({ title: '私有页隔离', sheets: ['模型', 'CB_DATA_'], activeSheet: '模型', sheetCells: { 模型: { A1: { value: 1 } }, CB_DATA_: { A1: { value: 'payload' } } } });
    expect(() => importStandardXlsx(privatePage)).toThrow('请使用 Oracle 工作簿兼容识别入口');
  });
});

describe('固定随机种子与运行状态续回归', () => {
  const model: RuntimeModel = {
    id: 'continuation-model',
    name: '续回归模型',
    assumptions: [{ id: 'input', name: '输入', address: 'A1', distribution: { type: 'normal', mean: 10, standardDeviation: 2 } }],
    forecasts: [{ id: 'output', name: '输出', address: 'B1' }],
    evaluate: (sampled) => ({ output: sampled.input * 2 }),
  };

  it('records the fixed seed and produces byte-for-byte repeatable samples', () => {
    const first = runSimulation(model, 256, 20260811);
    const second = runSimulation(model, 256, 20260811);

    expect(first.seed).toBe(20260811);
    expect(first.requestedTrials).toBe(256);
    expect(first.completedTrials).toBe(256);
    expect(first.assumptions.input.values).toEqual(second.assumptions.input.values);
    expect(first.forecasts.output.values).toEqual(second.forecasts.output.values);
    expect(first.forecasts.output.statistics).toEqual(second.forecasts.output.statistics);
  });

  it('moves the UI from running to completed with the configured seed and trial count', async () => {
    const user = userEvent.setup();
    render(createElement(App));
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));

    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '3');
    await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
    const seed = within(preferences).getByRole('spinbutton', { name: '随机种子' });
    await user.clear(seed);
    await user.type(seed, '20260811');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(within(preferences).getByRole('button', { name: '取消' }));

    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const panel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    expect(panel).toHaveTextContent('计算中');
    await waitFor(() => expect(panel).toHaveTextContent('计算完成'), { timeout: 2_000 });
    expect(panel).toHaveTextContent('计算结果 · 种子 20260811');
    expect(panel).toHaveTextContent('试验');
    expect(panel).toHaveTextContent('3');
  });
});
