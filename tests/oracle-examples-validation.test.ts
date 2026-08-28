import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { validateOracleExampleFile } from '../src/validation/oracleExamplesValidation';

function workbook(formula = 'A1*2', cachedValue = 4) {
  const entries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="模型" sheetId="1" r:id="rId1"/><sheet name="CB_DATA_" sheetId="2" state="veryHidden" r:id="rId2"/></sheets><definedNames><definedName name="CB_0123456789abcdef0123456789abcdef">模型!$B$1</definedName><definedName name="CB_BlockVersion">11.1.2.4.850</definedName></definedNames></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>${formula}</f><v>${cachedValue}</v></c></row></sheetData></worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8('<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>'),
  };
  return zipSync(entries);
}

function validationOptions(bytes: Uint8Array) {
  return {
    validatedAt: '2026-08-12T03:00:00Z',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

describe('Oracle Examples 只读一致性验证器', () => {
  it('统一 Chart/Trend 证据门禁拒绝把产品派生图形标为 Oracle 黄金', () => {
    const directory = mkdtempSync(join(tmpdir(), 'oracle-chart-gate-'));
    const output = join(directory, 'oracle-chart-trend-evidence-gate.json');
    try {
      const processResult = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/build-oracle-chart-evidence-gate.ts'], {
        cwd: process.cwd(),
        encoding: 'utf8',
        windowsHide: true,
      });
      expect(processResult.status, processResult.stderr).toBe(0);
      const evidence = JSON.parse(readFileSync('artifacts/oracle-chart-trend-evidence-gate.json', 'utf8')) as {
        status: string;
        blockedCount: number;
        policy: { productDerivedBinsAreNotOracleGold: boolean; productSvgIsNotOracleGold: boolean; privateOraclePayloadRead: boolean };
        records: Array<{ oracleChartEvidence: { status: string; missing: string[]; productDerivedBinsMustNotBeLabeledOracle: boolean } }>;
      };
      expect(evidence.status).toBe('待复验');
      expect(evidence.blockedCount).toBe(0);
      expect(evidence.records).toHaveLength(5);
      expect(evidence.records.filter((record) => record.oracleChartEvidence.status === 'blocked')).toHaveLength(0);
      expect(evidence.records.filter((record) => record.oracleChartEvidence.status === 'available')).toHaveLength(5);
      expect(evidence.records.every((record) => record.oracleChartEvidence.productDerivedBinsMustNotBeLabeledOracle)).toBe(true);
      expect(evidence.policy).toMatchObject({ productDerivedBinsAreNotOracleGold: true, productSvgIsNotOracleGold: true, privateOraclePayloadRead: false });
      expect(output).toBeTruthy();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('Inventory 与 Critical Path 可见公式证据可执行且不伪造随机输入合同', () => {
    const directory = mkdtempSync(join(tmpdir(), 'inventory-critical-path-contract-'));
    const output = join(directory, 'evidence.json');
    try {
      const processResult = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/build-inventory-critical-path-contract-evidence.ts', '--output', output], {
        cwd: process.cwd(),
        encoding: 'utf8',
        windowsHide: true,
      });
      expect(processResult.status, processResult.stderr).toBe(0);
      const evidence = JSON.parse(readFileSync(output, 'utf8')) as {
        status: string;
        records: Array<{
          recordId: string;
          status: string;
          visibleFormulaContract: { reference: string; cachedValue: number; recalculatedValue: number; recalculationDiagnostics: unknown[] };
          readOnlyOracleRecognition: { privatePayloadRead: boolean; privatePayloadInterpreted: boolean; macrosExecuted: boolean; workbookWritten: boolean };
          productReplayMaterial: { status: string; missing: string[] };
        }>;
      };
      expect(evidence.status).toBe('blocked');
      expect(evidence.records).toHaveLength(2);
      expect(evidence.records.map((record) => record.recordId)).toEqual(['EX-INVENTORY-GFX-004', 'EX-CRITICAL-PATH-GFX-004']);
      expect(evidence.records.map((record) => record.visibleFormulaContract.reference)).toEqual(['Model!P6', 'Model!U4']);
      for (const record of evidence.records) {
        expect(record.status).toBe('blocked');
        expect(record.visibleFormulaContract.recalculatedValue).toBe(record.visibleFormulaContract.cachedValue);
        expect(record.visibleFormulaContract.recalculationDiagnostics).toEqual([]);
        expect(record.productReplayMaterial.status).toBe('not-executable');
        expect(record.productReplayMaterial.missing).toContain('逐试验输入数据流');
        expect(record.readOnlyOracleRecognition).toMatchObject({
          privatePayloadRead: false, privatePayloadInterpreted: false, macrosExecuted: false, workbookWritten: false,
        });
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('Sales Projection 可见参数证据可执行并保持私有输入阻塞诊断', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sales-projection-contract-'));
    const output = join(directory, 'evidence.json');
    try {
      const processResult = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/build-sales-projection-input-contract-evidence.ts', '--output', output], {
        cwd: process.cwd(),
        encoding: 'utf8',
        windowsHide: true,
      });
      expect(processResult.status, processResult.stderr).toBe(0);
      const evidence = JSON.parse(readFileSync(output, 'utf8')) as {
        status: string;
        partialInputContract: { assumptions: unknown[]; status: string };
        productReplayMaterial: { status: string; missing: string[] };
        scope: { privateOraclePayloadRead: boolean; sourceWorkbookWritten: boolean };
      };
      expect(evidence.status).toBe('blocked');
      expect(evidence.partialInputContract.assumptions).toHaveLength(12);
      expect(evidence.partialInputContract.status).toContain('crosschecked');
      expect(evidence.productReplayMaterial.status).toBe('not-executable');
      expect(evidence.productReplayMaterial.missing).toContain('D4:D15 逐试验数据流');
      expect(evidence.scope.privateOraclePayloadRead).toBe(false);
      expect(evidence.scope.sourceWorkbookWritten).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('跳过 CB_DATA_ 并确认自主重算与缓存值一致', () => {
    const bytes = workbook();
    const report = validateOracleExampleFile('DCF Analysis.xlsx', bytes, validationOptions(bytes));
    expect(report).toMatchObject({
      status: 'matched',
      oracle: { recognized: true, hiddenDataSheet: 'CB_DATA_', versions: ['11.1.2.4.850'], objectCount: 1 },
      workbook: { sheets: ['模型'], formulaCount: 1, matchedCount: 1, differenceCount: 0, differenceGroups: [] },
      differences: [],
    });
    expect(report.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(report.workbook?.functionCounts).toEqual({});
  });

  it('将普通 Excel 嵌套函数重算为 matched，而不是依赖缓存值', () => {
    const bytes = workbook('SUM(A1,3)+IF(A1=2,5,0)', 10);
    const report = validateOracleExampleFile('ordinary-functions.xlsx', bytes, validationOptions(bytes));

    expect(report).toMatchObject({
      status: 'matched',
      workbook: {
        formulaCount: 1,
        matchedCount: 1,
        differenceCount: 0,
        functionCounts: { IF: 1, SUM: 1 },
        unsupportedFunctionCounts: {},
      },
      differences: [],
    });
  });

  it('将 Oracle 私有 _XLL.CB 函数及其普通下游公式保留为不可执行诊断', () => {
    const entries = unzipSync(workbook('_XLL.CB.NORMAL(A1)', 4));
    const worksheet = new TextDecoder().decode(entries['xl/worksheets/sheet1.xml']);
    entries['xl/worksheets/sheet1.xml'] = strToU8(worksheet.replace(
      '</row>',
      '<c r="C1"><f>B1+1</f><v>5</v></c></row>',
    ));
    const bytes = zipSync(entries);
    const report = validateOracleExampleFile('private-xll.xlsx', bytes, validationOptions(bytes));

    expect(report).toMatchObject({
      status: 'unsupported-formulas',
      workbook: {
        formulaCount: 2,
        matchedCount: 0,
        differenceCount: 2,
        unsupportedCount: 1,
        rootDiagnosticCount: 1,
        downstreamDiagnosticCount: 1,
        functionCounts: { '_XLL.CB.NORMAL': 1 },
        unsupportedFunctionCounts: { '_XLL.CB.NORMAL': 1 },
        diagnosticCategoryCounts: { 'unsupported-function': 1, 'downstream-formula-error': 1 },
      },
    });
    expect(report.differences).toEqual(expect.arrayContaining([
      expect.objectContaining({
        address: 'B1', cachedValue: 4, reason: 'unsupported-formula',
        diagnostic: '不支持函数 _XLL.CB.NORMAL。', unsupportedFunction: '_XLL.CB.NORMAL',
      }),
      expect.objectContaining({
        address: 'C1', cachedValue: 5, reason: 'cached-error',
        diagnosticCategory: 'downstream-formula-error',
      }),
    ]));
  });

  it('在迭代工作簿报告自主重算的有效次数、阈值和收敛状态', () => {
    const entries = workbook('B1+1', 2);
    const zipEntries = unzipSync(entries);
    const workbookXml = new TextDecoder().decode(zipEntries['xl/workbook.xml']);
    zipEntries['xl/workbook.xml'] = strToU8(workbookXml.replace('</workbook>', '<calcPr iterate="1" iterateCount="3"/></workbook>'));
    const bytes = zipSync(zipEntries);
    const report = validateOracleExampleFile('iterative.xlsx', bytes, validationOptions(bytes));
    expect(report.workbook?.calculation).toMatchObject({
      iterative: true,
      maximumIterations: 3,
      maximumChange: 0.001,
      initialValues: 'cached',
      completedIterations: 3,
      converged: false,
    });
  });

  it('区分数值差异和不支持函数，并保留单元格级原因', () => {
    const numericBytes = workbook('A1*3', 4);
    const numeric = validateOracleExampleFile('numeric.xlsx', numericBytes, validationOptions(numericBytes));
    expect(numeric).toMatchObject({
      status: 'differences', reasonCounts: { 'numeric-difference': 1 },
      differences: [{ sheet: '模型', address: 'B1', cachedValue: 4, calculatedValue: 6, absoluteDifference: 2 }],
      workbook: { differenceGroups: [{ sheet: '模型', reason: 'numeric-difference', formulaPattern: '=CELL*#', count: 1 }] },
    });

    const unsupportedBytes = workbook('COMMERCIAL_SERVICE(A1)', 4);
    const unsupported = validateOracleExampleFile('unsupported.xlsx', unsupportedBytes, validationOptions(unsupportedBytes));
    expect(unsupported.differences[0]?.diagnostic).toBe('不支持函数 COMMERCIAL_SERVICE。');
    expect(unsupported).toMatchObject({
      status: 'unsupported-formulas', reasonCounts: { 'unsupported-formula': 1 },
      workbook: {
        functionCounts: { COMMERCIAL_SERVICE: 1 }, unsupportedFunctionCounts: { COMMERCIAL_SERVICE: 1 },
        rootDiagnosticCount: 1, downstreamDiagnosticCount: 0,
        diagnosticCategoryCounts: { 'unsupported-function': 1 },
        differenceGroups: [{ sheet: '模型', reason: 'unsupported-formula', formulaPattern: '=COMMERCIAL_SERVICE(CELL)', count: 1 }],
      },
      differences: [{
        address: 'B1', reason: 'unsupported-formula', diagnosticCode: 'evaluation',
        diagnosticCategory: 'unsupported-function', unsupportedFunction: 'COMMERCIAL_SERVICE',
      }],
    });
  });

  it('将根因诊断和下游公式错误分开聚合，并忽略字符串内的伪函数', () => {
    const entries = workbook('COMMERCIAL_SERVICE(A1)', 4);
    const report = validateOracleExampleFile('root.xlsx', entries, validationOptions(entries));
    expect(report.workbook).toMatchObject({
      rootDiagnosticCount: 1,
      downstreamDiagnosticCount: 0,
      functionCounts: { COMMERCIAL_SERVICE: 1 },
      unsupportedFunctionCounts: { COMMERCIAL_SERVICE: 1 },
    });

    const quoted = workbook('IF(A1=2,"VLOOKUP(A1)",A1)', 2);
    const quotedReport = validateOracleExampleFile('quoted.xlsx', quoted, validationOptions(quoted));
    expect(quotedReport.workbook?.functionCounts).toEqual({ IF: 1 });
  });

  it('非工作簿和损坏工作簿返回明确分类而不是抛出', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(validateOracleExampleFile('doesim.MPJ', bytes, validationOptions(bytes)))
      .toMatchObject({ status: 'not-workbook' });
    expect(validateOracleExampleFile('broken.xlsx', bytes, validationOptions(bytes)))
      .toMatchObject({ status: 'invalid-workbook', warnings: ['文件不是有效的 .xlsx/.xlsm OOXML 工作簿。'] });
  });
});
