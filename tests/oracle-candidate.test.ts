import { strToU8, zipSync } from 'fflate';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';

const installedCellPhone = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx';

function mappingFor(report: ReturnType<typeof recognizeOracleCbWorkbook>, address: string) {
  const mapping = report.semanticMappings.find((candidate) => candidate.address === address);
  expect(mapping, `expected Oracle mapping for Model!${address}`).toBeDefined();
  return mapping!;
}

function missingParameterTableArchive() {
  const packed = '8710dec5b5c6c15d91ed91feea77c6f6'.repeat(8);
  let encoded = '';
  for (let index = 0; index < packed.length; index += 2) {
    encoded += String.fromCharCode(packed.charCodeAt(index) | (packed.charCodeAt(index + 1) << 8));
  }
  const workbook = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Model" sheetId="1" r:id="rId1"/><sheet name="CB_DATA_" sheetId="2" state="hidden" r:id="rId2"/></sheets><definedNames><definedName name="CB_' + 'a'.repeat(32) + '">Model!$D$11</definedName><definedName name="CB_' + 'b'.repeat(32) + '">Model!$D$12</definedName><definedName name="CB_' + 'c'.repeat(32) + '">Model!$D$15</definedName><definedName name="CB_Block_' + 'd'.repeat(32) + '">' + '11.1.2.4.000' + '</definedName></definedNames></workbook>';
  const relationships = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="worksheet"/><Relationship Id="rId2" Target="worksheets/sheet2.xml" Type="worksheet"/></Relationships>';
  const sharedStrings = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Actual Minutes</t></si><si><t>% Long Distance (LD)</t></si><si><t>Cost Savings with Cellular World</t></si><si><t>' + encoded + '</t></si></sst>';
  const visibleSheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="11"><c r="C11" t="s"><v>0</v></c><c r="D11"><v>400</v></c></row><row r="12"><c r="C12" t="s"><v>1</v></c><c r="D12"><v>0.3</v></c></row><row r="15"><c r="C15" t="s"><v>2</v></c><c r="D15"><f>D8-C8</f><v>4.61</v></c></row></sheetData></worksheet>';
  const dataSheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>3</v></c></row></sheetData></worksheet>';
  return zipSync({
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(relationships),
    'xl/sharedStrings.xml': strToU8(sharedStrings),
    'xl/worksheets/sheet1.xml': strToU8(visibleSheet),
    'xl/worksheets/sheet2.xml': strToU8(dataSheet),
  });
}

describe('Oracle Crystal Ball 可见参数候选映射', () => {
  it.skipIf(!existsSync(installedCellPhone))('Cell Phone D11/D12 映射公开分布参数、来源单元格并保留人工确认', () => {
    const report = recognizeOracleCbWorkbook(readFileSync(installedCellPhone));
    const d11 = mappingFor(report, 'D11');
    const d12 = mappingFor(report, 'D12');

    expect(d11).toMatchObject({ kind: 'assumption', value: 400, formula: null });
    expect(d11.distributionCandidate).toMatchObject({
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'normal',
      distribution: { type: 'normal', mean: 400, standardDeviation: 20 },
      parameters: { mean: 400, standardDeviation: 20 },
      parameterCells: { mean: 'Model!F11', standardDeviation: 'Model!G11' },
      visibleDistributionText: 'Normal(mean, std dev)',
      diagnostic: null,
    });
    expect(d11.distributionCandidate.evidence.join(' ')).toEqual(expect.stringContaining('Model!F11'));
    expect(d11.distributionCandidate.evidence.join(' ')).toEqual(expect.stringContaining('Model!G11'));

    expect(d12).toMatchObject({ kind: 'assumption', value: 0.3, formula: null });
    expect(d12.distributionCandidate).toMatchObject({
      status: 'resolved',
      requiresManualConfirmation: true,
      distributionType: 'triangular',
      distribution: { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
      parameters: { minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
      parameterCells: { minimum: 'Model!F12', likeliest: 'Model!G12', maximum: 'Model!H12' },
      visibleDistributionText: 'Triangular(min, likeliest, max)',
      diagnostic: null,
    });
    expect(d12.distributionCandidate.evidence.join(' ')).toEqual(expect.stringContaining('Model!H12'));

    expect([d11, d12].every((mapping) => mapping.warnings.some((warning) => warning.includes('人工确认')))).toBe(true);
  });

  it('缺失参数表时保持 unresolved，不猜测分布类型或私有参数', () => {
    const report = recognizeOracleCbWorkbook(missingParameterTableArchive());
    const d11 = mappingFor(report, 'D11');
    const d12 = mappingFor(report, 'D12');

    for (const mapping of [d11, d12]) {
      expect(mapping.kind).toBe('assumption');
      expect(mapping.distributionCandidate).toMatchObject({
        status: 'unresolved',
        requiresManualConfirmation: true,
        distributionType: null,
        distribution: null,
        parameters: null,
        parameterCells: {},
        visibleDistributionText: null,
      });
      expect(mapping.distributionCandidate.diagnostic).toEqual(expect.stringContaining('参数'));
      expect(mapping.distributionCandidate.evidence.join(' ')).not.toMatch(/私有索引|GetAssum/);
    }
  });

  it.skipIf(!existsSync(fileURLToPath(new URL('../artifacts/crystal-ball-object-query-cell-phone-v2.json', import.meta.url))))('DevKit 私有索引分布语义保持 unresolved', () => {
    const path = fileURLToPath(new URL('../artifacts/crystal-ball-object-query-cell-phone-v2.json', import.meta.url));
    const artifact = JSON.parse(readFileSync(path, 'utf8')) as {
      semanticDiagnostics: { distribution: { status: string; message: string; evidenceBasis: string; semanticMapping: string } };
    };
    expect(artifact.semanticDiagnostics.distribution).toMatchObject({
      status: 'unresolved',
      evidenceBasis: 'GetAssum 原始索引值（如存在）',
    });
    expect(artifact.semanticDiagnostics.distribution.message).toContain('私有索引');
    expect(artifact.semanticDiagnostics.distribution.semanticMapping).toContain('未对 Oracle 私有 DevKit 索引');
  });
});
