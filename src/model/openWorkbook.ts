import type { WorkbookModel } from '../types';
import type { OpenModelDocument } from './openModel';

export function toWorkbookModel(document: OpenModelDocument, modelId = document.metadata.id): WorkbookModel {
  return {
    id: modelId,
    name: document.metadata.name,
    file: document.workbook.fileName,
    category: '开放模型',
    description: '通过 .cbw.json 读取的开放模型。',
    sheets: [...document.workbook.sheets],
    activeSheet: document.workbook.activeSheet,
    cells: structuredClone(document.workbook.sheetCells[document.workbook.activeSheet] ?? {}),
    sheetCells: structuredClone(document.workbook.sheetCells),
    definedNames: structuredClone(document.workbook.definedNames),
    mergedRanges: structuredClone(document.workbook.mergedRanges),
    objects: structuredClone(document.model.objects),
    ...(document.workbook.xlsxPreservation === undefined ? {} : { xlsxPreservation: structuredClone(document.workbook.xlsxPreservation) }),
  };
}
