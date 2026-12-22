import type { WorkbookModel } from '../types';
import type { WorkbookSession } from '../state/workspaceDraft';
import { isFrozenStage } from './stageSnapshot';

export function validateSheetName(name: string, sheets: string[]): void {
  if (!name.trim() || name.length > 31 || /[[\]:*?/\\]/.test(name) || [...name].some((character) => character.charCodeAt(0) < 32) || name.startsWith("'") || name.endsWith("'") || sheets.some((sheet) => sheet.toLowerCase() === name.toLowerCase())) throw new Error('工作表名称须唯一、为 1 至 31 字符，且不能包含 []:*?/\\ 或控制字符。');
}

function referencePattern(sheet: string): RegExp {
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`'${escape(sheet.replace(/'/g, "''"))}'!|(?<![\\p{L}\\p{N}_'])${escape(sheet)}!`, 'gu');
}

export function renameWorksheet(book: WorkbookModel, session: WorkbookSession, name: string) {
  const old = book.activeSheet;
  validateSheetName(name, book.sheets.filter((sheet) => sheet !== old));
  if (isFrozenStage(session.sheetCells[old])) throw new Error('阶段快照为只读记录，不能重命名。');
  const replace = (formula: string) => formula.split(/("(?:[^"]|"")*")/g).map((part) => part.startsWith('"') ? part : part.replace(referencePattern(old), () => `'${name.replace(/'/g, "''")}'!`)).join('');
  const sheetCells = Object.fromEntries(Object.entries(session.sheetCells).map(([sheet, cells]) => [sheet === old ? name : sheet, Object.fromEntries(Object.entries(cells).map(([address, cell]) => [address, { ...cell, ...(cell.formula ? { formula: replace(cell.formula) } : {}) }]))]));
  const mergedRanges = Object.fromEntries(Object.entries(session.mergedRanges).map(([sheet, ranges]) => [sheet === old ? name : sheet, ranges]));
  const definedNames = session.definedNames.map((item) => ({ ...item, formula: replace(item.formula), ...(item.scopeSheet === old ? { scopeSheet: name } : {}) }));
  const xlsxPreservation = session.xlsxPreservation ? { ...session.xlsxPreservation, drawingRelationships: Object.fromEntries(Object.entries(session.xlsxPreservation.drawingRelationships).map(([sheet, target]) => [sheet === old ? name : sheet, target])) } : undefined;
  return { book: { ...book, sheets: book.sheets.map((sheet) => sheet === old ? name : sheet), activeSheet: name, objects: book.objects.map((item) => item.sheet === old ? { ...item, sheet: name } : item) }, session: { ...session, sheetCells, mergedRanges, definedNames, xlsxPreservation } };
}

export function assertWorksheetCanDelete(book: WorkbookModel, session: WorkbookSession): void {
  const sheet = book.activeSheet;
  if (book.sheets.length <= 1 || isFrozenStage(session.sheetCells[sheet])) throw new Error('最后一张工作表或阶段快照不能删除。');
  if (book.objects.some((item) => item.sheet === sheet)
    || session.definedNames.some((item) => item.scopeSheet === sheet || referencePattern(sheet).test(item.formula))
    || Object.entries(session.sheetCells).some(([name, cells]) => name !== sheet && Object.values(cells).some((cell) => cell.formula && referencePattern(sheet).test(cell.formula)))) throw new Error('工作表仍被模型对象、公式或定义名称引用，请先解除依赖。');
}
