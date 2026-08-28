import type { DistributionDefinition } from '../engine/types';
import { extractFormulaDependencies, normalizeCellAddress } from './formulaEngine';
import type { ModelObject, SheetCellMap, WorkbookDefinedName } from '../types';

export type InferredModelObjects = {
  objects: ModelObject[];
  assumptionDistributions: Record<string, DistributionDefinition>;
  diagnostics: string[];
};

/**
 * Builds a conservative open-model layer for a plain Excel workbook. Formula
 * cells become forecasts, while numeric formula precedents become assumption
 * candidates. Decision variables still require explicit user confirmation.
 * Unsupported formulas remain formulas and are reported by the recalculator;
 * this helper never fabricates a calculated value.
 */
export function inferModelObjects(
  workbookId: string,
  sheets: readonly string[],
  activeSheet: string,
  source: SheetCellMap,
  definedNames: readonly WorkbookDefinedName[] = [],
): InferredModelObjects {
  const sheetCells = source;
  const formulaAddresses = new Set<string>();
  const formulaDependencies = new Set<string>();
  const diagnostics: string[] = [];

  for (const sheet of sheets) {
    for (const [rawAddress, cell] of Object.entries(sheetCells[sheet] ?? {})) {
      const address = normalizeCellAddress(rawAddress);
      if (!address || !cell.formula?.trim().startsWith('=')) continue;
      formulaAddresses.add(cellKey(sheet, address));
      try {
        for (const dependency of extractFormulaDependencies(cell.formula)) {
          const parsed = parseDependency(dependency, sheet);
          if (parsed) formulaDependencies.add(cellKey(parsed.sheet, parsed.address));
        }
      } catch (error) {
        diagnostics.push(`${sheet}!${address} 的公式依赖无法解析：${error instanceof Error ? error.message : '未知错误'}。`);
      }
    }
  }

  const objects: ModelObject[] = [];
  const assumptionDistributions: Record<string, DistributionDefinition> = {};
  const seen = new Set<string>();

  const addObject = (sheet: string, address: string, kind: ModelObject['kind'], name: string) => {
    const key = cellKey(sheet, address);
    if (seen.has(key)) return;
    seen.add(key);
    const id = `${workbookId}-${kind}-${safeIdPart(sheet)}-${address}`;
    objects.push({ id, address, name, kind, sheet });
    if (kind === 'assumption') {
      const value = sheetCells[sheet]?.[address]?.value;
      if (typeof value === 'number' && Number.isFinite(value)) {
        assumptionDistributions[id] = {
          type: 'normal',
          mean: value,
          standardDeviation: Math.max(Math.abs(value) * 0.1, 0.01),
        };
      }
    }
  };

  // Preserve explicit metadata when an interoperable workbook already has it.
  for (const sheet of sheets) {
    for (const [rawAddress, cell] of Object.entries(sheetCells[sheet] ?? {})) {
      const address = normalizeCellAddress(rawAddress);
      if (!address || !cell.kind || cell.kind === 'normal') continue;
      addObject(sheet, address, cell.kind, cellLabel(sheetCells, sheet, address, cell.kind));
    }
  }

  // Formula outputs are executable forecast candidates. A user can rename or
  // remove them before running; no static result is introduced here.
  for (const key of formulaAddresses) {
    const { sheet, address } = splitKey(key);
    addObject(sheet, address, 'forecast', cellLabel(sheetCells, sheet, address, 'forecast'));
  }

  // Numeric precedents are the only safe automatic assumption candidates. Do
  // not classify formula cells or text labels as uncertain inputs.
  for (const key of formulaDependencies) {
    const { sheet, address } = splitKey(key);
    const cell = sheetCells[sheet]?.[address];
    if (!cell || cell.formula?.trim().startsWith('=') || typeof cell.value !== 'number' || !Number.isFinite(cell.value)) continue;
    addObject(sheet, address, 'assumption', cellLabel(sheetCells, sheet, address, 'assumption'));
  }

  objects.sort((left, right) => {
    const sheetOrder = sheets.indexOf(left.sheet) - sheets.indexOf(right.sheet);
    if (sheetOrder !== 0) return sheetOrder;
    const kindOrder = ({ assumption: 0, decision: 1, forecast: 2 } as const);
    return (kindOrder[left.kind] - kindOrder[right.kind]) || compareAddresses(left.address, right.address);
  });

  if (!objects.some((item) => item.kind === 'forecast') && definedNames.length) {
    diagnostics.push(`工作簿包含 ${definedNames.length} 个定义名称，但未发现可执行公式预测；请先定义预测单元格。`);
  }
  if (objects.some((item) => item.kind === 'forecast') && !objects.some((item) => item.kind === 'assumption')) {
    diagnostics.push('已识别预测公式，但未找到数值输入依赖；运行前请人工定义至少一个假设或确认公式为确定性模型。');
  }

  return { objects, assumptionDistributions, diagnostics };
}

function parseDependency(value: string, currentSheet: string): { sheet: string; address: string } | null {
  const local = normalizeCellAddress(value);
  if (local) return { sheet: currentSheet, address: local };
  const match = /^(?:'((?:[^']|'')+)'|([^!]+))!((?:\$?[A-Z]{1,3})\$?\d+)$/i.exec(value.trim());
  if (!match) return null;
  const sheet = (match[1] ?? match[2] ?? '').replace(/''/g, "'");
  const address = normalizeCellAddress(match[3]);
  return sheet && address ? { sheet, address } : null;
}

function cellLabel(source: SheetCellMap, sheet: string, address: string, kind: ModelObject['kind']): string {
  const match = /^([A-Z]+)(\d+)$/.exec(address);
  const column = match ? columnNumber(match[1]) : 1;
  const row = match ? Number(match[2]) : 1;
  if (column > 1) {
    const leftAddress = `${columnLetters(column - 1)}${row}`;
    const leftValue = source[sheet]?.[leftAddress]?.value;
    if (typeof leftValue === 'string' && leftValue.trim()) return leftValue.trim();
  }
  return `${sheet}!${address} ${kind === 'forecast' ? '预测' : kind === 'assumption' ? '假设' : '决策变量'}`;
}

function cellKey(sheet: string, address: string) {
  return `${sheet}\u0000${address}`;
}

function splitKey(key: string) {
  const index = key.indexOf('\u0000');
  return { sheet: key.slice(0, index), address: key.slice(index + 1) };
}

function safeIdPart(value: string) {
  return value.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'sheet';
}

function compareAddresses(left: string, right: string) {
  const leftMatch = /^([A-Z]+)(\d+)$/.exec(left)!;
  const rightMatch = /^([A-Z]+)(\d+)$/.exec(right)!;
  return Number(leftMatch[2]) - Number(rightMatch[2]) || columnNumber(leftMatch[1]) - columnNumber(rightMatch[1]);
}

function columnNumber(column: string) {
  return [...column].reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);
}

function columnLetters(value: number) {
  let result = '';
  let current = value;
  while (current > 0) {
    current -= 1;
    result = String.fromCharCode(65 + current % 26) + result;
    current = Math.floor(current / 26);
  }
  return result;
}
