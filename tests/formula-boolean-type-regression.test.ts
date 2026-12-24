import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportStandardXlsx, importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateCells, recalculateWorkbookCells } from '../src/model/formulaEngine';
import { validateOracleExampleFile } from '../src/validation/oracleExamplesValidation';

const examplesDir = process.env.CRYSTAL_BALL_EXAMPLES ?? 'C:/Program Files/Oracle/Crystal Ball/Examples';
const oracleDirCandidates = [
  process.env.ORACLE_EVIDENCE_DIR,
  'artifacts/examples-live-20261224/oracle',
  'C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/examples-live-20261224/oracle',
].filter((item): item is string => Boolean(item));
const oracleDir = oracleDirCandidates.find((dir) => existsSync(join(dir, '16.json'))) ?? oracleDirCandidates[0];

const near = (actual: unknown, expected: unknown) => typeof actual === 'number' && typeof expected === 'number'
  ? Math.abs(actual - expected) <= 1e-9 + 1e-7 * Math.abs(expected)
  : actual === expected;

const cellValue = (cells: Record<string, { value: unknown }>, address: string) => cells[address].value;

describe('B-06 公式布尔类型保真', () => {
  it('比较运算符与逻辑/信息函数保留原生 boolean 返回值', () => {
    const result = recalculateCells({
      D1: { value: 10 },
      D2: { value: 20 },
      D3: { value: 'abc' },
      D4: { value: '' },
      D5: { value: '#N/A' },
      A1: { value: 0, formula: '=1=1' },
      A2: { value: 0, formula: '=1<>2' },
      A3: { value: 0, formula: '=1<2' },
      A4: { value: 0, formula: '=2<=2' },
      A5: { value: 0, formula: '=2>3' },
      A6: { value: 0, formula: '=2>=3' },
      B1: { value: 0, formula: '=NOT(FALSE)' },
      B2: { value: 0, formula: '=AND(TRUE,1=1,D1<D2)' },
      B3: { value: 0, formula: '=AND(A1:A4)' },
      B4: { value: 0, formula: '=AND(A1:A5)' },
      B5: { value: 0, formula: '=OR(FALSE,1=2)' },
      B6: { value: 0, formula: '=OR(A5:A6,A1)' },
      B7: { value: 0, formula: '=TRUE' },
      B8: { value: 0, formula: '=FALSE' },
      B9: { value: 0, formula: '=TRUE()' },
      B10: { value: 0, formula: '=FALSE()' },
      C1: { value: 0, formula: '=ISERROR(1/0)' },
      C2: { value: 0, formula: '=ISERROR(MATCH(99,D1:D2,0))' },
      C3: { value: 0, formula: '=ISERR(1/0)' },
      C4: { value: 0, formula: '=ISERR(MATCH(99,D1:D2,0))' },
      C5: { value: 0, formula: '=ISNA(MATCH(99,D1:D2,0))' },
      C6: { value: 0, formula: '=ISNA(VLOOKUP(99,D1:D2,1,FALSE))' },
      C7: { value: 0, formula: '=ISNA(NA())' },
      C8: { value: 0, formula: '=ISNA(D5)' },
      C9: { value: 0, formula: '=ISNA(1/0)' },
      C10: { value: 0, formula: '=ISNUMBER(D1)' },
      C11: { value: 0, formula: '=ISNUMBER(A1)' },
      C12: { value: 0, formula: '=ISNUMBER(D3)' },
      C13: { value: 0, formula: '=ISNUMBER(1/0)' },
      C14: { value: 0, formula: '=ISLOGICAL(A1)' },
      C15: { value: 0, formula: '=ISLOGICAL(D1)' },
      C16: { value: 0, formula: '=ISTEXT(D3)' },
      C17: { value: 0, formula: '=ISBLANK(D4)' },
      C18: { value: 0, formula: '=ISBLANK(D1)' },
    });

    expect(result.diagnostics).toEqual([]);
    for (const [address, expected] of [
      ['A1', true], ['A2', true], ['A3', true], ['A4', true], ['A5', false], ['A6', false],
      ['B1', true], ['B2', true], ['B3', true], ['B4', false], ['B5', false], ['B6', true],
      ['B7', true], ['B8', false], ['B9', true], ['B10', false],
      ['C1', true], ['C2', true], ['C3', true], ['C4', false],
      ['C5', true], ['C6', true], ['C7', true], ['C8', true], ['C9', false],
      ['C10', true], ['C11', false], ['C12', false], ['C13', false],
      ['C14', true], ['C15', false], ['C16', true], ['C17', true], ['C18', false],
    ] as const) {
      expect(cellValue(result.cells, address), address).toBe(expected);
      expect(typeof cellValue(result.cells, address), address).toBe('boolean');
    }
  });

  it('在算术运算、SUMPRODUCT、IF 条件、省略参数和文本拼接中保持 Excel 布尔语义', () => {
    const result = recalculateCells({
      A1: { value: 0, formula: '=1<2' },
      A2: { value: 0, formula: '=2<1' },
      C1: { value: 10 },
      C2: { value: 20 },
      B1: { value: 0, formula: '=A1+1' },
      B2: { value: 0, formula: '=A2+1' },
      B3: { value: 0, formula: '=A1*10+A2*5' },
      B4: { value: 0, formula: '=--A1' },
      B5: { value: 0, formula: '=SUMPRODUCT(A1:A2,C1:C2)' },
      B6: { value: 0, formula: '=SUMPRODUCT(--(A1:A2),C1:C2)' },
      B7: { value: 0, formula: '=SUMPRODUCT((A1:A2)*(C1:C2))' },
      B8: { value: 0, formula: '=IF(A1,"yes","no")' },
      B9: { value: 0, formula: '=IF(A2,"yes","no")' },
      B10: { value: 0, formula: '=IF(A1,)' },
      B11: { value: 0, formula: '=IF(A2,99,)' },
      B12: { value: 0, formula: '=IF(A2,99)' },
      B13: { value: '', formula: '=A1&"/"&A2' },
      B14: { value: '', formula: '=CONCATENATE("ok:",A1)' },
    });

    expect(result.diagnostics).toEqual([]);
    expect(cellValue(result.cells, 'B1')).toBe(2);
    expect(cellValue(result.cells, 'B2')).toBe(1);
    expect(cellValue(result.cells, 'B3')).toBe(10);
    expect(cellValue(result.cells, 'B4')).toBe(1);
    expect(cellValue(result.cells, 'B5')).toBe(10);
    expect(cellValue(result.cells, 'B6')).toBe(10);
    expect(cellValue(result.cells, 'B7')).toBe(10);
    expect(cellValue(result.cells, 'B8')).toBe('yes');
    expect(cellValue(result.cells, 'B9')).toBe('no');
    // Explicit omitted IF branch after comma evaluates to 0, whereas missing 3rd arg evaluates to FALSE.
    expect(cellValue(result.cells, 'B10')).toBe(0);
    expect(cellValue(result.cells, 'B11')).toBe(0);
    expect(cellValue(result.cells, 'B12')).toBe(false);
    expect(cellValue(result.cells, 'B13')).toBe('TRUE/FALSE');
    expect(cellValue(result.cells, 'B14')).toBe('ok:TRUE');
  });

  it('标准 xlsx 导入导出往返保留 OOXML t="b" 布尔缓存值', () => {
    const recalculated = recalculateWorkbookCells({
      Sheet1: {
        A1: { value: 0, formula: '=1<2' },
        A2: { value: 0, formula: '=2<1' },
        A3: { value: 0, formula: '=IF(A1,10,20)' },
      },
    });
    const bytes = exportStandardXlsx({
      title: '布尔类型往返',
      sheets: ['Sheet1'],
      activeSheet: 'Sheet1',
      sheetCells: recalculated.sheetCells,
    });
    const imported = importXlsxForCompatibilityValidation(bytes);
    expect(imported.sheetCells.Sheet1.A1.value).toBe(true);
    expect(imported.sheetCells.Sheet1.A2.value).toBe(false);
    expect(imported.sheetCells.Sheet1.A3.value).toBe(10);
    const reimported = recalculateWorkbookCells(imported.sheetCells, { definedNames: imported.definedNames });
    expect(reimported.diagnostics).toEqual([]);
    expect(reimported.sheetCells.Sheet1.A1.value).toBe(true);
    expect(reimported.sheetCells.Sheet1.A2.value).toBe(false);
    expect(reimported.sheetCells.Sheet1.A3.value).toBe(10);
  });

  it.skipIf(!existsSync(join(examplesDir, 'Inventory System.xlsx')) || !existsSync(join(oracleDir, '16.json')))(
    'Inventory System 全部 679 个公式与 oracle/16.json 完全吻合（含 102 处原生布尔与官方试验回放）',
    () => {
      const workbookBytes = readFileSync(join(examplesDir, 'Inventory System.xlsx'));
      const sha256 = createHash('sha256').update(workbookBytes).digest('hex');
      const validation = validateOracleExampleFile('Inventory System.xlsx', workbookBytes, { sha256 });
      expect(validation.status).toBe('matched');
      expect(validation.workbook?.formulaCount).toBe(679);
      expect(validation.workbook?.matchedCount).toBe(679);
      expect(validation.workbook?.differenceCount).toBe(0);
      expect(validation.workbook?.diagnosticCount).toBe(0);

      const oracle = JSON.parse(readFileSync(join(oracleDir, '16.json'), 'utf8'));
      const book = importXlsxForCompatibilityValidation(workbookBytes);
      const recalculated = recalculateWorkbookCells(book.sheetCells, {
        definedNames: book.definedNames,
        preserveValuesOnEvaluationError: false,
      });
      expect(recalculated.diagnostics).toEqual([]);

      let count = 0;
      let booleanCount = 0;
      for (const [name, cells] of Object.entries(book.sheetCells)) {
        const sheet = oracle.sheets[name];
        if (!sheet) continue;
        for (const [address, cell] of Object.entries(cells)) {
          if (!cell.formula?.startsWith('=')) continue;
          const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(address)!;
          const column = [...letters].reduce((total, character) => 26 * total + character.charCodeAt(0) - 64, 0);
          const expected = sheet.values[Number(row) - sheet.row]?.[column - sheet.col];
          const actual = recalculated.sheetCells[name][address].value;
          expect(near(actual, expected), `${name}!${address} (${cell.formula}) expected ${String(expected)}, got ${String(actual)}`).toBe(true);
          if (typeof expected === 'boolean') {
            expect(typeof actual, `${name}!${address}`).toBe('boolean');
            booleanCount += 1;
          }
          count += 1;
        }
      }
      expect(count).toBe(679);
      expect(booleanCount).toBe(102);
      // Verify omitted IF 3rd-argument cells remain numeric 0 (not false).
      expect(recalculated.sheetCells.Model.L12.value).toBe(0);
      expect(typeof recalculated.sheetCells.Model.L12.value).toBe('number');

      // Replay 40 official Oracle trial inputs (first 20 + last 20) to verify dynamic boolean chains & Model!P6.
      const refs: string[] = oracle.header[1].map((item: string | null) => item?.replace(/['$]/g, '') ?? '');
      const forecastIndex = refs.indexOf('Model!P6');
      const inputColumns = refs
        .map((ref, index) => ({ ref, index }))
        .filter(({ ref }) => ref.startsWith('Model!G'));
      expect(inputColumns.length).toBe(52);
      const rows: number[][] = oracle.data.slice(oracle.header.length);
      expect(rows.length).toBe(1000);
      const sampleRows = [...rows.slice(0, 20), ...rows.slice(-20)];
      const workingCells = structuredClone(book.sheetCells);
      for (const row of sampleRows) {
        for (const { ref, index } of inputColumns) {
          const [, addr] = ref.split('!');
          workingCells.Model[addr].value = row[index];
        }
        const trial = recalculateWorkbookCells(workingCells, {
          definedNames: book.definedNames,
          preserveValuesOnEvaluationError: false,
        });
        expect(trial.diagnostics).toEqual([]);
        expect(typeof trial.sheetCells.Model.J11.value).toBe('boolean');
        expect(typeof trial.sheetCells.Model.E13.value).toBe('boolean');
        expect(near(trial.sheetCells.Model.P6.value, row[forecastIndex])).toBe(true);
      }
    },
  );

  it.skipIf(!existsSync(join(examplesDir, 'Vision Research.xlsx')) || !existsSync(join(oracleDir, '44.json')))(
    'Vision Research 全部 5 个公式与 oracle/44.json 完全吻合（含 Model!C11 原生布尔）',
    () => {
      const workbookBytes = readFileSync(join(examplesDir, 'Vision Research.xlsx'));
      const sha256 = createHash('sha256').update(workbookBytes).digest('hex');
      const validation = validateOracleExampleFile('Vision Research.xlsx', workbookBytes, { sha256 });
      expect(validation.status).toBe('matched');
      expect(validation.workbook?.formulaCount).toBe(5);
      expect(validation.workbook?.matchedCount).toBe(5);
      expect(validation.workbook?.differenceCount).toBe(0);
      expect(validation.workbook?.diagnosticCount).toBe(0);

      const oracle = JSON.parse(readFileSync(join(oracleDir, '44.json'), 'utf8'));
      const book = importXlsxForCompatibilityValidation(workbookBytes);
      const recalculated = recalculateWorkbookCells(book.sheetCells, {
        definedNames: book.definedNames,
        preserveValuesOnEvaluationError: false,
      });
      expect(recalculated.diagnostics).toEqual([]);

      let count = 0;
      let booleanCount = 0;
      for (const [name, cells] of Object.entries(book.sheetCells)) {
        const sheet = oracle.sheets[name];
        if (!sheet) continue;
        for (const [address, cell] of Object.entries(cells)) {
          if (!cell.formula?.startsWith('=')) continue;
          const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(address)!;
          const column = [...letters].reduce((total, character) => 26 * total + character.charCodeAt(0) - 64, 0);
          const expected = sheet.values[Number(row) - sheet.row]?.[column - sheet.col];
          const actual = recalculated.sheetCells[name][address].value;
          expect(near(actual, expected), `${name}!${address} (${cell.formula}) expected ${String(expected)}, got ${String(actual)}`).toBe(true);
          if (typeof expected === 'boolean') {
            expect(typeof actual, `${name}!${address}`).toBe('boolean');
            booleanCount += 1;
          }
          count += 1;
        }
      }
      expect(count).toBe(5);
      expect(booleanCount).toBe(1);
      expect(recalculated.sheetCells.Model.C11.value).toBe(true);
      expect(typeof recalculated.sheetCells.Model.C11.value).toBe('boolean');
      expect(near(recalculated.sheetCells.Model.C23.value, 9.168)).toBe(true);
    },
  );
});
