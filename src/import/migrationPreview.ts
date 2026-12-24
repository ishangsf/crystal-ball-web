import { recalculateWorkbookCells } from '../model/formulaEngine';
import { createOpenModelDocument, parseOpenModelDocument } from '../model/openModel';
import type { CellValue, WorkbookModel } from '../types';
import { inspectVisibleWorkbook } from './visibleMigration';

type Input = ReturnType<typeof inspectVisibleWorkbook>;

export function reopenVisibleFormulas({ source, sheetCells, blockers }: Input) {
  if (blockers.length) throw new Error(blockers.join('\n'));
  const { sheets, activeSheet, definedNames, mergedRanges } = source;
  const book: WorkbookModel = {
    id: 'visible-preview', name: '可见公式核对', file: 'preview.cbw.json', category: '迁移预检', description: '',
    sheets, activeSheet, definedNames, mergedRanges, sheetCells, cells: sheetCells[activeSheet], objects: [],
  };
  const document = createOpenModelDocument(book, { sheetCells, objects: [], assumptionDistributions: {} });
  document.metadata.source = 'xlsx';
  return parseOpenModelDocument(JSON.stringify(document));
}

// Exercise the portable workbook without assigning object roles or inventing distributions.
export function previewVisibleWorkbook(input: Input) {
  const { source, sheetCells, blockers, issues, errorCount } = input;
  const { sheets } = source;
  const summary = {
    sheets, warnings: source.warnings, blockers, errorCount, issues,
    formulaCount: Object.values(source.sheetCells).reduce((n, cells) =>
      n + Object.values(cells).filter(cell => cell.formula).length, 0),
  };
  if (blockers.length) return { ...summary, status: 'blocked' as const };

  const reopened = reopenVisibleFormulas(input);
  const checked = recalculateWorkbookCells(reopened.workbook.sheetCells, {
    definedNames: reopened.workbook.definedNames, requireSupportedBranches: true, preserveValuesOnEvaluationError: false,
  });
  if (checked.diagnostics.length) throw new Error('预检重开失败。' + checked.diagnostics[0].message);
  const formulas: { sheet: string; address: string; cache: CellValue; recalculated: CellValue; reopened: CellValue;
    cacheStatus: 'missing' | 'equal' | 'different'; delta?: number }[] = [];
  const numericInputs: { sheet: string; addresses: string[] }[] = [];
  for (const sheet of sheets) {
    const addresses: string[] = [];
    for (const [address, cell] of Object.entries(source.sheetCells[sheet])) {
      const first = sheetCells[sheet][address].value;
      const second = checked.sheetCells[sheet]?.[address];
      if (!second || second.value !== first || cell.formula !== second.formula) {
        throw new Error(sheet + '!' + address + ' 公式或重开复算值不一致。');
      }
      if (cell.formula) {
        const cache = cell.value;
        formulas.push({ sheet, address, cache, recalculated: first, reopened: second.value,
          cacheStatus: input.missingCaches.has(sheet + '!' + address) ? 'missing' : cache === first ? 'equal' : 'different',
          ...(typeof first === 'number' && typeof cache === 'number' && Number.isFinite(first - cache) && { delta: first - cache }),
        });
      } else if (typeof first === 'number' && Number.isFinite(first)) addresses.push(address);
    }
    if (addresses.length) numericInputs.push({ sheet, addresses });
  }
  return {
    ...summary, status: 'needs-review' as const, numericInputs, formulas,
    cacheDifferences: formulas.filter(f => f.cacheStatus === 'different').length,
    missingCaches: formulas.filter(f => f.cacheStatus === 'missing').length,
    reopenedMatches: formulas.length,
  };
}
