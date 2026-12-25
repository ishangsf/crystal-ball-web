import { GRID_MAX_ROWS } from './gridLimits';
import { useEffect, useMemo, useRef } from 'react';
import { LocaleType, mergeLocales, type ICellData } from '@univerjs/core';
import type { FUniver } from '@univerjs/core/lib/facade';
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core';
import UniverPresetSheetsCoreZhCN from '@univerjs/preset-sheets-core/locales/zh-CN';
import '@univerjs/preset-sheets-core/lib/index.css';
import type { UniverWorkbookGridProps, WorkbookCellChange } from './workbookGridContract';
import { createOpenSourceUniver } from './createOpenSourceUniver';
import { buildUniverCellData, buildUniverWorkbookData, gridAddressFromPosition, rawUniverCellValue } from './univerWorkbookAdapter';

type UniverSheetEventApi = FUniver & {
  getSheetHooks: () => {
    onAfterCellEdit: (callback: () => void) => { dispose: () => void };
  };
  getHooks: () => {
    onPaste: (callback: () => void) => { dispose: () => void };
  };
};

export default function UniverWorkbookGrid(props: UniverWorkbookGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<FUniver | null>(null);
  const propsRef = useRef(props);
  const synchronizingRef = useRef(false);
  const contextKey = useMemo(() => [
    props.workbookName,
    props.sheetName,
    props.columns.join(','),
    props.mergedRanges.join(','),
    props.kindBackgrounds?.assumption ?? '',
    props.kindBackgrounds?.decision ?? '',
    props.kindBackgrounds?.forecast ?? '',
  ].join('\u0000'), [
    props.columns,
    props.kindBackgrounds?.assumption,
    props.kindBackgrounds?.decision,
    props.kindBackgrounds?.forecast,
    props.mergedRanges,
    props.sheetName,
    props.workbookName,
  ]);
  propsRef.current = props;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const surface = document.createElement('div');
    surface.className = 'univer-workbook-grid__surface';
    container.replaceChildren(surface);
    const { univer, univerAPI } = createOpenSourceUniver({
      locale: LocaleType.ZH_CN,
      locales: { [LocaleType.ZH_CN]: mergeLocales(UniverPresetSheetsCoreZhCN) },
      presets: [UniverSheetsCorePreset({ container: surface, header: false, toolbar: false, formulaBar: false, footer: false })],
    });
    apiRef.current = univerAPI;
    const workbook = univerAPI.createWorkbook(buildUniverWorkbookData(propsRef.current));
    const sheetEventApi = univerAPI as UniverSheetEventApi;
    const selectionDisposable = workbook.onSelectionChange((selections) => {
      const focus = selections[selections.length - 1];
      if (!focus) return;
      const currentProps = propsRef.current;
      const address = gridAddressFromPosition(focus.startRow, focus.startColumn, currentProps.columns);
      if (address) currentProps.onSelectAddress(address);
      const endAddress = gridAddressFromPosition(focus.endRow, focus.endColumn, currentProps.columns);
      if (address && endAddress) {
        currentProps.onSelectRange?.(address === endAddress ? address : `${address}:${endAddress}`);
      }
    });
    const editDisposable = sheetEventApi.getSheetHooks().onAfterCellEdit(() => {
      if (synchronizingRef.current) return;
      const activeWorkbook = univerAPI.getActiveWorkbook();
      const activeCell = activeWorkbook?.getActiveCell();
      if (!activeCell) return;
      const notationParts = activeCell.getA1Notation().split('!');
      const address = notationParts[notationParts.length - 1]?.replace(/\$/g, '') ?? '';
      const rawValue = activeCell.getFormula() || stringifyRawValue(activeCell.getRawValue());
      if (!address) return;
      propsRef.current.onCommitCells?.([{ address, rawValue }], { mode: 'edit' });
    });
    const pasteDisposable = sheetEventApi.getHooks().onPaste(() => {
      window.setTimeout(() => {
        if (synchronizingRef.current) return;
        const currentProps = propsRef.current;
        const changes = collectChangedCells(univerAPI, currentProps.cells, currentProps.columns);
        if (changes.length) currentProps.onCommitCells?.(changes, { mode: 'paste', sourceCellCount: changes.length });
      }, 0);
    });
    return () => {
      selectionDisposable.dispose();
      editDisposable.dispose();
      pasteDisposable.dispose();
      if (apiRef.current === univerAPI) apiRef.current = null;
      surface.remove();
      // Univer owns an internal React root. React StrictMode can invoke this
      // cleanup while the parent tree is still rendering, so dispose the
      // already-detached instance on the next task to avoid a nested unmount.
      window.setTimeout(() => univer.dispose(), 0);
    };
  }, [contextKey]);

  useEffect(() => {
    const workbook = apiRef.current?.getActiveWorkbook();
    const worksheet = workbook?.getActiveSheet();
    if (!worksheet) return;
    synchronizingRef.current = true;
    const endColumn = props.columns[props.columns.length - 1];
    worksheet.getRange(`A1:${endColumn}${GRID_MAX_ROWS}`).setValues(buildUniverSyncMatrix(props.cells, props.columns));
    window.setTimeout(() => { synchronizingRef.current = false; }, 0);
  }, [props.cells, props.columns]);

  useEffect(() => {
    const univerAPI = apiRef.current;
    const workbook = univerAPI?.getActiveWorkbook();
    const worksheet = workbook?.getActiveSheet();
    if (!workbook || !worksheet) return;
    const range = worksheet.getRange(props.selectedAddress);
    workbook.setActiveRange(range);
  }, [props.selectedAddress]);

  useEffect(() => {
    const worksheet = apiRef.current?.getActiveWorkbook()?.getActiveSheet();
    if (!worksheet) return;
    worksheet.zoom(props.zoom / 100);
  }, [props.zoom]);

  return <div className="univer-workbook-grid" data-renderer="univer-oss" data-sheet={props.sheetName} data-zoom={props.zoom} ref={containerRef} />;
}

function collectChangedCells(univerAPI: FUniver, externalCells: UniverWorkbookGridProps['cells'], columns: string[]) {
  const worksheet = univerAPI.getActiveWorkbook()?.getActiveSheet();
  if (!worksheet) return [];
  const cellDatas = worksheet.getRange(`A1:${columns[columns.length - 1]}${GRID_MAX_ROWS}`).getCellDatas();
  const changes: WorkbookCellChange[] = [];
  for (let row = 0; row < cellDatas.length; row += 1) {
    for (let column = 0; column < (cellDatas[row]?.length ?? 0); column += 1) {
      const address = gridAddressFromPosition(row, column, columns);
      if (!address) continue;
      const rawValue = rawUniverCellValue(cellDatas[row]?.[column] as ICellData | undefined);
      const source = externalCells[address];
      const externalRawValue = source?.formula ?? (source?.value === undefined || source.value === null ? '' : String(source.value));
      if (rawValue !== externalRawValue) changes.push({ address, rawValue });
    }
  }
  return changes;
}

function stringifyRawValue(value: unknown) {
  if (value === null || value === undefined) return '';
  return String(value);
}

export function buildUniverSyncMatrix(cells: UniverWorkbookGridProps['cells'], columns: string[]) {
  const source = buildUniverCellData(cells, columns);
  return Array.from({ length: GRID_MAX_ROWS }, (_, row) => Array.from({ length: columns.length }, (_, column) => source[row]?.[column] ?? null));
}
