export type CellKind = 'normal' | 'assumption' | 'decision' | 'forecast';

export type DemoCell = {
  value: string | number;
  formula?: string;
  kind?: CellKind;
};

export type ModelObject = {
  id: string;
  address: string;
  name: string;
  kind: Exclude<CellKind, 'normal'>;
  sheet: string;
};

export type DemoWorkbook = {
  id: string;
  name: string;
  file: string;
  category: string;
  description: string;
  sheets: string[];
  activeSheet: string;
  cells: Record<string, DemoCell>;
  objects: ModelObject[];
};

export type SimulationStatus = 'idle' | 'running' | 'paused' | 'stopped';

export type DialogId =
  | 'welcome'
  | 'gallery'
  | 'distribution-fit'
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
  | 'optquest'
  | 'predictor'
  | 'help'
  | null;
