import { strToU8, zipSync } from 'fflate';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';

const packHex = (hex: string) => {
  let value = '';
  for (let index = 0; index < hex.length; index += 2) value += String.fromCharCode(hex.charCodeAt(index) | (hex.charCodeAt(index + 1) << 8));
  return value;
};

function workbookArchive(withCrystalBallData: boolean, version = '11.1.2.4.000') {
  const packed = packHex('8710dec5b5c6c15d91ed91feea77c6f6'.repeat(8));
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Model" sheetId="1" r:id="rId1"/>${withCrystalBallData ? '<sheet name="CB_DATA_" sheetId="2" state="hidden" r:id="rId2"/>' : ''}</sheets>${withCrystalBallData ? `<definedNames><definedName name="CB_066dadbef2ea41d6b2c496c5d818d970">Model!$D$12</definedName><definedName name="CB_f37abdff631743b6b229dd4cda17481c">Model!$D$11</definedName><definedName name="CB_544b24099e8442e8b764e77f265af1da">Model!$D$15</definedName><definedName name="CBCR_05900000000000000000000000000000">Model!$H$12</definedName><definedName name="CB_Block_00000000000000000000000000000000">'${version}</definedName></definedNames>` : ''}</workbook>`;
  const relationships = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="worksheet"/>${withCrystalBallData ? '<Relationship Id="rId2" Target="worksheets/sheet2.xml" Type="worksheet"/>' : ''}</Relationships>`;
  const entries: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(relationships),
    'xl/worksheets/sheet1.xml': strToU8(withCrystalBallData ? '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="11"><c r="C11" t="s"><v>0</v></c><c r="D11"><v>400</v></c></row><row r="12"><c r="C12" t="s"><v>1</v></c><c r="D12"><v>0.3</v></c></row><row r="15"><c r="C15" t="s"><v>2</v></c><c r="D15" t="str"><f>D8-C8</f><v>4.61</v></c></row></sheetData></worksheet>' : '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>'),
  };
  if (withCrystalBallData) {
    entries['xl/sharedStrings.xml'] = strToU8(`<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Actual Minutes</t></si><si><t>% Long Distance (LD)</t></si><si><t>Cost Savings with Cellular World's Plan</t></si><si><t>${packed}</t></si></sst>`);
    entries['xl/worksheets/sheet2.xml'] = strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>3</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c></row></sheetData></worksheet>');
  }
  return zipSync(entries);
}

describe('Oracle Crystal Ball 只读识别器', () => {
  it('识别隐藏数据页、版本、对象引用和私有载荷', () => {
    const report = recognizeOracleCbWorkbook(workbookArchive(true));

    expect(report.recognized).toBe(true);
    expect(report.confidence).toBe('high');
    expect(report.hiddenDataSheet).toBe('CB_DATA_');
    expect(report.versions).toContain('11.1.2.4.000');
    expect(report.objectReferences[0].target).toBe('Model!$D$12');
    expect(report.adapter.status).toBe('supported');
    expect(report.adapter.family).toBe('11.1.x');
    expect(report.correlationReferences).toHaveLength(1);
    expect(report.semanticMappings.find((mapping) => mapping.address === 'D12')?.kind).toBe('assumption');
    expect(report.semanticMappings.find((mapping) => mapping.address === 'D15')?.kind).toBe('forecast');
    expect(report.mappingCoverage.high).toBe(3);
    expect(report.dataBlocks[0].prefix).toBe('8710DEC5B5C6C15D');
    expect(report.dataBlocks[0].decodedBytes).toBeGreaterThan(100);
  });

  it('不会把普通工作簿误判为 Crystal Ball 模型', () => {
    const report = recognizeOracleCbWorkbook(workbookArchive(false));
    expect(report.recognized).toBe(false);
    expect(report.confidence).toBe('none');
    expect(report.adapter.status).toBe('unsupported');
    expect(report.semanticMappings).toHaveLength(0);
  });

  it('对缺少兼容版本标签的工作簿保持只读阻断', () => {
    const report = recognizeOracleCbWorkbook(workbookArchive(true, '99.1.0'));
    expect(report.recognized).toBe(true);
    expect(report.adapter.family).toBe('unknown');
    expect(report.adapter.status).toBe('unsupported');
    expect(report.warnings).toContain('版本不在兼容矩阵，当前不生成可执行对象。');
  });

  const installedExample = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx';
  it.skipIf(!existsSync(installedExample))('识别本机安装目录中的真实工作簿', () => {
    const report = recognizeOracleCbWorkbook(readFileSync(installedExample));
    expect(report.recognized).toBe(true);
    expect(report.objectReferences.length).toBeGreaterThan(0);
    expect(report.dataBlocks.length).toBeGreaterThan(0);
    expect(report.semanticMappings.length).toBeGreaterThan(0);
    expect(report.semanticMappings.some((mapping) => mapping.kind === 'assumption')).toBe(true);
    expect(report.semanticMappings.some((mapping) => mapping.kind === 'forecast')).toBe(true);
    expect(['supported', 'partial']).toContain(report.adapter.status);
    expect(report.dataBlocks.every((block) => block.entropy > 7)).toBe(true);
  });
});
