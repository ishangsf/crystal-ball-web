import type { CellData, SheetCellMap } from '../types';

export type ParsedCellRange = {
  sheet: string;
  startColumn: number;
  endColumn: number;
  startRow: number;
  endRow: number;
};

export type NumericRangeColumn = {
  column: string;
  header: string;
  values: number[];
};

export type NumericRangeTable = {
  sheet: string;
  range: string;
  rowCount: number;
  columns: NumericRangeColumn[];
};

export type AnalysisRangeColumn = {
  id: string;
  column: string;
  header: string;
  address: string;
  values: Array<string | number | null>;
};

export type AnalysisRangeTable = {
  sheet: string;
  range: string;
  rowNumbers: number[];
  columns: AnalysisRangeColumn[];
};

/** Immutable source identity used by server-side predictor tasks. */
export type PredictorSourceIdentity = {
  workbookId: string;
  workbookName: string;
  sheet: string;
  range: string;
  sourceHash: string;
};

export type PredictorPeriodIdentity =
  | { kind: 'none' }
  | { kind: 'range'; sheet: string; range: string; sourceHash: string };

/**
 * Hash the complete visible source rectangle, including coordinates, value,
 * formula and cell kind.  This deliberately differs from the finite fitting
 * population: a blank/text/formula edit must invalidate a pinned task even
 * when it would have been ignored by the numerical engine.
 */
export function predictorSourceHash(sheetCells: SheetCellMap, source: Omit<PredictorSourceIdentity, 'sourceHash'>): string {
  const parsed = parseCellRange(source.range);
  if (!parsed || parsed.sheet !== source.sheet) throw new Error('预测来源区域格式无效或与工作表不一致。');
  const cells = sheetCells[parsed.sheet];
  if (!cells) throw new Error(`预测来源工作表“${parsed.sheet}”不存在。`);
  const rows: unknown[] = [];
  for (let row = parsed.startRow; row <= parsed.endRow; row += 1) {
    const entries: unknown[] = [];
    for (let column = parsed.startColumn; column <= parsed.endColumn; column += 1) {
      const address = `${excelColumnName(column)}${row}`;
      const cell = cells[address];
      entries.push({ address, value: cell?.value ?? null, formula: cell?.formula ?? null, formulaType: cell?.formulaType ?? null, kind: cell?.kind ?? null });
    }
    rows.push(entries);
  }
  return `fnv1a64:${fnv1a64(stableSerialize({ workbookId: source.workbookId, workbookName: source.workbookName, sheet: parsed.sheet, range: normalizedRange(parsed), rows }))}`;
}

export function predictorPeriodSourceHash(sheetCells: SheetCellMap, identity: Omit<Extract<PredictorPeriodIdentity, { kind: 'range' }>, 'sourceHash' | 'kind'>): string {
  return predictorSourceHash(sheetCells, { workbookId: `${identity.sheet}:${identity.range}`, workbookName: 'period', sheet: identity.sheet, range: identity.range });
}

export function readPredictorRange(sheetCells: SheetCellMap, range: string): { parsed: ParsedCellRange; values: Array<Array<string | number | null>> } {
  const parsed = parseCellRange(range);
  if (!parsed) throw new Error('预测来源区域格式无效。');
  const cells = sheetCells[parsed.sheet];
  if (!cells) throw new Error(`预测来源工作表“${parsed.sheet}”不存在。`);
  const values: Array<Array<string | number | null>> = [];
  for (let row = parsed.startRow; row <= parsed.endRow; row += 1) {
    const line: Array<string | number | null> = [];
    for (let column = parsed.startColumn; column <= parsed.endColumn; column += 1) line.push(cells[`${excelColumnName(column)}${row}`]?.value ?? null);
    values.push(line);
  }
  return { parsed, values };
}

function stableSerialize(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b, 'en-US')).map(([key, entry]) => `${JSON.stringify(key)}:${stableSerialize(entry)}`).join(',')}}`;
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const character of value) {
    const encoded = new TextEncoder().encode(character);
    for (const byte of encoded) { hash ^= BigInt(byte); hash = BigInt.asUintN(64, hash * 0x100000001b3n); }
  }
  return hash.toString(16).padStart(16, '0');
}

const MAX_EXCEL_COLUMN = 16_384;
const MAX_EXCEL_ROW = 1_048_576;

export function parseCellRange(range: string): ParsedCellRange | null {
  const match = /^(?:'((?:''|[^'])+)'|([^!]+))!\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)$/i.exec(range.trim());
  if (!match) return null;
  const startColumn = excelColumnNumber(match[3]);
  const endColumn = excelColumnNumber(match[5]);
  const startRow = Number(match[4]);
  const endRow = Number(match[6]);
  if (!startColumn || !endColumn || startColumn > MAX_EXCEL_COLUMN || endColumn > MAX_EXCEL_COLUMN) return null;
  if (!Number.isSafeInteger(startRow) || !Number.isSafeInteger(endRow) || startRow < 1 || endRow < 1 || startRow > MAX_EXCEL_ROW || endRow > MAX_EXCEL_ROW) return null;
  return {
    sheet: (match[1] ?? match[2]).replace(/''/g, "'"),
    startColumn: Math.min(startColumn, endColumn),
    endColumn: Math.max(startColumn, endColumn),
    startRow: Math.min(startRow, endRow),
    endRow: Math.max(startRow, endRow),
  };
}

export function extractNumericRange(sheetCells: SheetCellMap, range: string, hasHeader = false) {
  const parsed = parseCellRange(range);
  if (!parsed) return [];
  const cells = sheetCells[parsed.sheet] ?? {};
  const values: number[] = [];
  const firstDataRow = parsed.startRow + (hasHeader ? 1 : 0);
  for (let row = firstDataRow; row <= parsed.endRow; row += 1) {
    for (let column = parsed.startColumn; column <= parsed.endColumn; column += 1) {
      const value = cells[`${excelColumnName(column)}${row}`]?.value;
      if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
    }
  }
  return values;
}

/**
 * Read a single visible worksheet column as period labels without coercing
 * business dates or identifiers into numeric simulation inputs.
 */
export function extractPeriodLabels(sheetCells: SheetCellMap, range: string) {
  const parsed = parseCellRange(range);
  if (!parsed || parsed.startColumn !== parsed.endColumn) return [];
  const cells = sheetCells[parsed.sheet] ?? {};
  const labels: string[] = [];
  const column = excelColumnName(parsed.startColumn);
  for (let row = parsed.startRow; row <= parsed.endRow; row += 1) {
    const value = cells[`${column}${row}`]?.value;
    if (typeof value !== 'string' && typeof value !== 'number') return [];
    const label = String(value).trim();
    if (!label) return [];
    labels.push(label);
  }
  return labels;
}

export function extractNumericRangeTable(sheetCells: SheetCellMap, range: string, hasHeader = true): NumericRangeTable | null {
  const parsed = parseCellRange(range);
  if (!parsed) return null;
  const cells = sheetCells[parsed.sheet] ?? {};
  const firstDataRow = parsed.startRow + (hasHeader ? 1 : 0);
  if (firstDataRow > parsed.endRow) return null;
  const rowCount = parsed.endRow - firstDataRow + 1;
  const columns = Array.from({ length: parsed.endColumn - parsed.startColumn + 1 }, (_, offset) => {
    const columnNumber = parsed.startColumn + offset;
    const column = excelColumnName(columnNumber);
    const headerCell = cells[`${column}${parsed.startRow}`];
    const values: number[] = [];
    for (let row = firstDataRow; row <= parsed.endRow; row += 1) {
      const value = cells[`${column}${row}`]?.value;
      if (typeof value === 'number' && Number.isFinite(value)) values.push(value);
    }
    return {
      column,
      header: hasHeader ? displayCellValue(headerCell) || column : column,
      values,
    };
  });
  return { sheet: parsed.sheet, range: normalizedRange(parsed), rowCount, columns };
}

/**
 * Read an aligned worksheet table for descriptive/data-quality analysis.
 * Missing cells remain null and text remains text so consumers never align
 * independently compressed numeric columns by mistake.
 */
export function extractAnalysisRangeTable(
  sheetCells: SheetCellMap,
  range: string,
  hasHeader = true,
  maximumCells = 250_000,
): AnalysisRangeTable | null {
  const parsed = parseCellRange(range);
  if (!parsed) return null;
  const firstDataRow = parsed.startRow + (hasHeader ? 1 : 0);
  if (firstDataRow > parsed.endRow) return null;
  const rowCount = parsed.endRow - firstDataRow + 1;
  const columnCount = parsed.endColumn - parsed.startColumn + 1;
  const cellCount = rowCount * columnCount;
  if (!Number.isSafeInteger(maximumCells) || maximumCells < 1) throw new Error('数据分析区域上限必须是大于 0 的安全整数。');
  if (!Number.isSafeInteger(cellCount) || cellCount > maximumCells) {
    throw new Error(`数据分析区域包含 ${Number.isFinite(cellCount) ? cellCount.toLocaleString('zh-CN') : '过多'} 个数据单元格，超过上限 ${maximumCells.toLocaleString('zh-CN')}。`);
  }
  const cells = sheetCells[parsed.sheet] ?? {};
  const rowNumbers = Array.from({ length: rowCount }, (_, index) => firstDataRow + index);
  const columns = Array.from({ length: columnCount }, (_, offset) => {
    const columnNumber = parsed.startColumn + offset;
    const column = excelColumnName(columnNumber);
    const headerCell = cells[`${column}${parsed.startRow}`];
    return {
      id: `column-${column}`,
      column,
      header: hasHeader ? displayCellValue(headerCell) || column : column,
      address: `${parsed.sheet}!${column}${firstDataRow}:${column}${parsed.endRow}`,
      values: rowNumbers.map((row) => cells[`${column}${row}`]?.value ?? null),
    } satisfies AnalysisRangeColumn;
  });
  return { sheet: parsed.sheet, range: normalizedRange(parsed), rowNumbers, columns };
}

export function excelColumnNumber(column: string) {
  const normalized = column.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(normalized)) return null;
  return [...normalized].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
}

export function excelColumnName(column: number) {
  if (!Number.isSafeInteger(column) || column < 1 || column > MAX_EXCEL_COLUMN) throw new Error('Excel 列号必须介于 1 与 16,384 之间。');
  let remaining = column;
  let name = '';
  while (remaining > 0) {
    remaining -= 1;
    name = String.fromCharCode(65 + remaining % 26) + name;
    remaining = Math.floor(remaining / 26);
  }
  return name;
}

function displayCellValue(cell: CellData | undefined) {
  return cell === undefined ? '' : String(cell.value).trim();
}

function normalizedRange(range: ParsedCellRange) {
  return `${range.sheet}!${excelColumnName(range.startColumn)}${range.startRow}:${excelColumnName(range.endColumn)}${range.endRow}`;
}
