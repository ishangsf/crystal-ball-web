import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { beforeEach, vi } from 'vitest';
import type { UniverWorkbookGridProps } from '../src/components/workbookGridContract';

vi.stubEnv('MODE', 'test');
beforeEach(() => { if (typeof window !== 'undefined') { window.localStorage.clear(); delete window.cbwHost; } });

// jsdom has no CanvasRenderingContext2D. App-facing component tests use this
// semantic test double while browser acceptance exercises the real Univer
// canvas renderer.
vi.mock('../src/components/UniverWorkbookGrid', () => ({
  default: ({ workbookName, sheetName, cells, mergedRanges, selectedAddress, onSelectAddress, onCommitCells }: UniverWorkbookGridProps) => {
    const merged = buildMergedTestLayout(mergedRanges);
    const children = Object.entries(cells).flatMap(([address, cell]) => {
      if (merged.covered.has(address)) return [];
      return [createElement('div', {
        key: address,
        role: 'gridcell',
        'data-address': address,
        'data-cell-kind': cell.kind ?? 'normal',
        'aria-selected': address === selectedAddress,
        title: cell.formula,
        colSpan: merged.spans.get(address),
        onClick: () => onSelectAddress(address),
      }, formatTestCellValue(cell.value))];
    });
    children.push(createElement('button', {
      key: 'commit-test-cell',
      type: 'button',
      'data-testid': 'univer-grid-stub',
      onClick: () => onCommitCells?.([{ address: 'C5', rawValue: '20' }], { mode: 'edit' }),
    }, '提交 Univer C5'));
    return createElement('div', {
      role: 'grid',
      'aria-label': `${workbookName} ${sheetName}`,
      'data-renderer': 'univer-oss-test-double',
      'data-sheet': sheetName,
    }, children);
  },
}));

function buildMergedTestLayout(ranges: string[]) {
  const covered = new Set<string>();
  const spans = new Map<string, number>();
  for (const range of ranges) {
    const [start, end] = range.split(':');
    const from = parseTestAddress(start);
    const to = parseTestAddress(end);
    if (!from || !to) continue;
    spans.set(start, Math.abs(to.column - from.column) + 1);
    for (let row = Math.min(from.row, to.row); row <= Math.max(from.row, to.row); row += 1) {
      for (let column = Math.min(from.column, to.column); column <= Math.max(from.column, to.column); column += 1) {
        const address = `${String.fromCharCode(65 + column)}${row + 1}`;
        if (address !== start) covered.add(address);
      }
    }
  }
  return { covered, spans };
}

function parseTestAddress(address?: string) {
  const match = /^([A-Z])([1-9]\d{0,2})$/.exec(address ?? '');
  return match ? { column: match[1].charCodeAt(0) - 65, row: Number(match[2]) - 1 } : null;
}

function formatTestCellValue(value: unknown) {
  if (typeof value !== 'number') return String(value ?? '');
  if (value > 0 && value < 1) return `${(value * 100).toFixed(1)}%`;
  return value.toLocaleString('zh-CN');
}

const nativeFetch = globalThis.fetch.bind(globalThis);
const bundledFontPath = resolve(process.cwd(), 'public/fonts/NotoSansHans-Regular.otf');
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.includes('/fonts/NotoSansHans-Regular.otf')) {
    return Promise.resolve(new Response(readFileSync(bundledFontPath), { status: 200, headers: { 'content-type': 'font/otf' } }));
  }
  return nativeFetch(input, init);
}) as typeof fetch;
