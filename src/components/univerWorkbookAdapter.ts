import type { ICellData, IWorkbookData, LocaleType } from '@univerjs/core';
import type { CellData, CellKind } from '../types';

import { GRID_MAX_ROWS as MAX_ROWS } from './gridLimits';

const kindBackgrounds: Record<Exclude<CellKind, 'normal'>, string> = {
  assumption: '#e7f1fd',
  decision: '#fff0dc',
  forecast: '#e8f8ed',
};

export type UniverWorkbookAdapterInput = {
  workbookName: string;
  sheetName: string;
  cells: Record<string, CellData>;
  mergedRanges: string[];
  columns: string[];
  kindBackgrounds?: Partial<Record<Exclude<CellKind, 'normal'>, string>>;
};

export function buildUniverWorkbookData(input: UniverWorkbookAdapterInput): IWorkbookData {
  const sheetId = `sheet-${stableId(input.sheetName)}`;
  const mergedBackgrounds = input.kindBackgrounds ? { ...kindBackgrounds, ...input.kindBackgrounds } : kindBackgrounds;
  return {
    id: `workbook-${stableId(`${input.workbookName}\u0000${input.sheetName}`)}`,
    appVersion: '0.25.1',
    locale: 'zhCN' as LocaleType,
    name: input.workbookName,
    sheetOrder: [sheetId],
    sheets: {
      [sheetId]: {
        id: sheetId,
        name: input.sheetName,
        rowCount: MAX_ROWS,
        columnCount: input.columns.length,
        cellData: buildUniverCellData(input.cells, input.columns, mergedBackgrounds),
        mergeData: buildUniverMergeData(input.mergedRanges, input.columns),
      },
    },
    styles: {},
  };
}

export function buildUniverCellData(
  cells: Record<string, CellData>,
  columns: string[],
  backgrounds: Record<Exclude<CellKind, 'normal'>, string> = kindBackgrounds,
) {
  const cellData: Record<number, Record<number, ICellData>> = {};
  for (const [address, cell] of Object.entries(cells)) {
    const parsed = parseGridAddress(address, columns);
    if (!parsed) continue;
    const kind = cell.kind && cell.kind !== 'normal' ? cell.kind : undefined;
    const styleObj: Record<string, unknown> = {};
    const bgHex = cell.style?.bg ?? (kind ? backgrounds[kind] : undefined);
    if (bgHex) styleObj.bg = { rgb: bgHex };
    if (cell.style?.bold) styleObj.bl = 1;
    if (cell.style?.color) styleObj.cl = { rgb: cell.style.color };
    if (cell.style?.align) {
      styleObj.ht = cell.style.align === 'center' ? 2 : cell.style.align === 'right' ? 3 : 1;
    }
    if (cell.comment) {
      // Visual top-right red accent mirroring Excel / Crystal Ball cell comments.
      styleObj.bd = {
        r: { s: 1, cl: { rgb: '#d13438' } },
        t: { s: 1, cl: { rgb: '#d13438' } },
      };
    }
    cellData[parsed.row] ??= {};
    cellData[parsed.row][parsed.column] = {
      v: cell.value,
      ...(cell.formula ? { f: cell.formula } : {}),
      ...(Object.keys(styleObj).length > 0 ? { s: styleObj } : {}),
    };
  }
  return cellData;
}

export function buildUniverMergeData(ranges: string[], columns: string[]) {
  return ranges.flatMap((range) => {
    const [startText, endText] = range.split(':');
    if (!startText || !endText) return [];
    const start = parseGridAddress(startText, columns);
    const end = parseGridAddress(endText, columns);
    if (!start || !end) return [];
    return [{
      startRow: Math.min(start.row, end.row),
      endRow: Math.max(start.row, end.row),
      startColumn: Math.min(start.column, end.column),
      endColumn: Math.max(start.column, end.column),
    }];
  });
}

export function gridAddressFromPosition(row: number, column: number, columns: string[]) {
  if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || row >= MAX_ROWS || column < 0 || column >= columns.length) return null;
  return `${columns[column]}${row + 1}`;
}

export function rawUniverCellValue(cell: ICellData | null | undefined) {
  if (!cell) return '';
  if (typeof cell.f === 'string' && cell.f) return cell.f;
  if (cell.v === null || cell.v === undefined) return '';
  return String(cell.v);
}

function parseGridAddress(address: string, columns: string[]) {
  const match = /^([A-Z]+)([1-9]\d{0,3})$/.exec(address.toUpperCase());
  if (!match) return null;
  const column = columns.indexOf(match[1]);
  const row = Number(match[2]) - 1;
  if (column < 0 || row < 0 || row >= MAX_ROWS) return null;
  return { row, column };
}

function stableId(value: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
