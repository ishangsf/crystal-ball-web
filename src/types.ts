export type CellKind = 'normal' | 'assumption' | 'decision' | 'forecast';

export type CellValue = string | number | boolean;

export type CellData = {
  /** Formula evaluation and OOXML t="b" cells preserve native booleans at runtime. */
  value: string | number;
  formula?: string;
  formulaType?: 'array';
  formulaRef?: string;
  styleIndex?: number;
  kind?: CellKind;
};

export type SheetCellMap = Record<string, Record<string, CellData>>;

export type WorkbookDefinedName = {
  name: string;
  formula: string;
  scopeSheet?: string;
  hidden?: boolean;
};

/** OOXML workbook calculation properties used by the formula engine. */
export type WorkbookCalculation = {
  iterative: boolean;
  maximumIterations?: number;
  maximumChange?: number;
};

export type SheetMergedRangeMap = Record<string, string[]>;

export type XlsxPreservation = {
  stylesXml?: string;
  contentTypesXml?: string;
  parts: Record<string, string>;
  drawingRelationships: Record<string, string>;
};

export type ModelObject = {
  unit?: string;
  decisionDomain?: { lower: number; upper: number; step?: number };
  id: string;
  address: string;
  name: string;
  kind: Exclude<CellKind, 'normal'>;
  sheet: string;
};

export type WorkbookModel = {
  id: string;
  name: string;
  file: string;
  category: string;
  description: string;
  /** Optional provenance shown in the project picker for reference workbooks. */
  source?: string;
  sourceFile?: string;
  sourceFocus?: string;
  sheets: string[];
  activeSheet: string;
  cells: Record<string, CellData>;
  sheetCells?: SheetCellMap;
  definedNames?: WorkbookDefinedName[];
  calculation?: WorkbookCalculation;
  mergedRanges?: SheetMergedRangeMap;
  xlsxPreservation?: XlsxPreservation;
  objects: ModelObject[];
};

export type SimulationStatus = 'idle' | 'running' | 'paused' | 'stopped';

export type DialogId =
  | 'welcome'
  | 'gallery'
  | 'distribution-fit'
  | 'scenario-analysis'
  | 'tornado-analysis'
  | 'oracle-import'
  | 'visible-migration'
  | 'assumption'
  | 'decision'
  | 'forecast'
  | 'correlations'
  | 'run-preferences'
  | 'control-panel'
  | 'charts'
  | 'report'
  | 'extract-data'
  | 'cell-preferences'
  | 'more-tools'
  | 'decision-table'
  | 'risk-decision'
  | 'risk-optimization'
  | 'optquest'
  | 'predictor'
  | 'help'
  | null;
