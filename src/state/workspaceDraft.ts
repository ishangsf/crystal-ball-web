import { createOpenModelDocument, parseOpenModelDocument, correlationDefinitionsToValues, correlationValuesToDefinitions } from '../model/openModel';
import type { DistributionDefinition } from '../engine/types';
import type { SheetCellMap, SheetMergedRangeMap, WorkbookDefinedName, WorkbookModel, XlsxPreservation } from '../types';
import type { ProjectState } from './projectState';

export type WorkbookSession = {
  sheetCells: SheetCellMap;
  definedNames: WorkbookDefinedName[];
  mergedRanges: SheetMergedRangeMap;
  xlsxPreservation?: XlsxPreservation;
  assumptionDistributions: Record<string, DistributionDefinition>;
  correlations: Record<string, number>;
  correlationMetric?: 'spearman';
};
export const WORKSPACE_DRAFT_KEY = 'cbw.workspace-draft.v1';

export function readWorkspaceDraft(storage: Pick<Storage, 'getItem'>, storageKey = WORKSPACE_DRAFT_KEY) {
  try {
    const raw = storage.getItem(storageKey);
    if (!raw || raw.length > 2_000_000) return null;
    const saved = JSON.parse(raw);
    if (saved.version !== 1 || !Array.isArray(saved.documents) || !saved.documents.length || saved.documents.length > 100) return null;
    const projects: WorkbookModel[] = [];
    const sessions: Record<string, WorkbookSession> = {};
    for (const value of saved.documents) {
      const document = parseOpenModelDocument(JSON.stringify(value));
      const book: WorkbookModel = { id: document.metadata.id, name: document.metadata.name, file: `${document.metadata.name}.cbw.json`, category: '恢复的工作区', description: '从本地草稿恢复。', sheets: document.workbook.sheets, activeSheet: document.workbook.activeSheet, cells: document.workbook.sheetCells[document.workbook.activeSheet], sheetCells: document.workbook.sheetCells, definedNames: document.workbook.definedNames, mergedRanges: document.workbook.mergedRanges, objects: document.model.objects };
      const metadata = saved.catalog?.[book.id];
      if (metadata) for (const key of ['category', 'description', 'file'] as const) if (typeof metadata[key] === 'string') book[key] = metadata[key];
      book.xlsxPreservation = document.workbook.xlsxPreservation;
      projects.push(book);
      sessions[book.id] = { sheetCells: document.workbook.sheetCells, definedNames: document.workbook.definedNames, mergedRanges: document.workbook.mergedRanges, xlsxPreservation: document.workbook.xlsxPreservation, assumptionDistributions: document.model.assumptionDistributions, correlationMetric: document.model.correlations[0]?.metric, correlations: correlationDefinitionsToValues(document.model.correlations) };
    }
    return { projects, sessions, selectedProjectId: saved.selectedProjectId as string, runPrefs: saved.runPrefs as Record<string, unknown>, executionMode: saved.executionMode === 'offline' ? 'offline' as const : 'server' as const };
  } catch { return null; }
}

export function writeWorkspaceDraft(storage: Pick<Storage, 'setItem'>, state: ProjectState, sessions: Record<string, WorkbookSession>, runPrefs: object, executionMode: 'server' | 'offline', storageKey = WORKSPACE_DRAFT_KEY): void {
  const documents = state.projects.map((book) => createOpenModelDocument({ ...book, xlsxPreservation: sessions[book.id].xlsxPreservation }, { ...sessions[book.id], objects: book.objects, correlations: correlationValuesToDefinitions(sessions[book.id].correlations, sessions[book.id].correlationMetric) }, new Date(0)));
  const catalog = Object.fromEntries(state.projects.map((book) => [book.id, { category: book.category, description: book.description, file: book.file }]));
  const raw = JSON.stringify({ version: 1, selectedProjectId: state.selectedProjectId, catalog, documents, runPrefs, executionMode });
  if (raw.length > 2_000_000) throw new Error('工作区超过自动草稿容量，请导出开放模型保存。');
  storage.setItem(storageKey, raw);
}

export function restorePreferences<T extends Record<string, string | boolean>>(defaults: T, saved?: Record<string, unknown>): T {
  return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, typeof saved?.[key] === typeof value ? saved?.[key] : value])) as T;
}
