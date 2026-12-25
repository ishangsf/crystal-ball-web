import type { CellData, CellKind } from '../types';
import { GRID_MAX_ROWS } from './gridLimits';

export type WorkbookCellChange = {
  address: string;
  rawValue: string;
};

export type WorkbookCommitContext = {
  mode: 'edit' | 'paste';
  clipped?: boolean;
  sourceCellCount?: number;
  skippedMergedCellCount?: number;
};

export type UniverWorkbookGridProps = {
  workbookName: string;
  sheetName: string;
  cells: Record<string, CellData>;
  mergedRanges: string[];
  selectedAddress: string;
  zoom: number;
  columns: string[];
  kindBackgrounds?: Partial<Record<Exclude<CellKind, 'normal'>, string>>;
  onSelectAddress: (address: string) => void;
  onSelectRange?: (rangeA1: string) => void;
  onCommitCells?: (changes: WorkbookCellChange[], context: WorkbookCommitContext) => void;
};

export function resolveMergedCellAddress(ranges: string[], address: string, columns: string[]) {
  const target = parseAddress(address, columns);
  if (!target) return address;
  for (const range of ranges) {
    const [startText, endText] = range.split(':');
    const start = startText ? parseAddress(startText, columns) : null;
    const end = endText ? parseAddress(endText, columns) : null;
    if (!start || !end) continue;
    const minRow = Math.min(start.row, end.row);
    const maxRow = Math.max(start.row, end.row);
    const minColumn = Math.min(start.column, end.column);
    const maxColumn = Math.max(start.column, end.column);
    if (target.row >= minRow && target.row <= maxRow && target.column >= minColumn && target.column <= maxColumn) {
      return `${columns[minColumn]}${minRow + 1}`;
    }
  }
  return address;
}

function parseAddress(address: string, columns: string[]) {
  const match = /^([A-Z]+)([1-9]\d{0,3})$/.exec(address.toUpperCase());
  if (!match) return null;
  const column = columns.indexOf(match[1]);
  const row = Number(match[2]) - 1;
  if (column < 0 || row < 0 || row >= GRID_MAX_ROWS) return null;
  return { column, row };
}
