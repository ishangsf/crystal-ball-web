import { useEffect, useMemo, useRef, useState } from 'react';
import { spearmanRankCorrelation } from '../engine/statistics';
import { extractNumericRange } from '../model/rangeData';
import type { SheetCellMap } from '../types';
import './CorrelationMatrixEditor.css';

export type CorrelationVariable = {
  id: string;
  name: string;
  address?: string;
};

export type CorrelationValues = Record<string, number>;

export type CorrelationMatrixLinkParams = {
  matrixName: string;
  sheetName: string;
  startCell: string;
  orientation: 'lower' | 'upper';
  includeNames: boolean;
  format: boolean;
  variables: CorrelationVariable[];
  values: CorrelationValues;
};

export type CorrelationMatrixEditorProps = {
  variables: CorrelationVariable[];
  initialValues?: CorrelationValues;
  view?: 'list' | 'matrix';
  onViewChange?: (view: 'list' | 'matrix') => void;
  initialPrimaryId?: string;
  sheetCells?: SheetCellMap;
  activeSheet?: string;
  selectedRange?: string;
  onWriteMatrixToSheet?: (params: CorrelationMatrixLinkParams) => void;
  onCheckConsistency?: (values: CorrelationValues) => { valid: boolean; message: string };
  onHelp?: () => void;
  onChange?: (values: CorrelationValues) => void;
  onApply?: (values: CorrelationValues) => void;
  onCancel?: () => void;
  disabled?: boolean;
};

type EditorView = 'list' | 'matrix';
type SortMode = 'none' | 'name' | 'row' | 'col';
type TriangleOrientation = 'lower' | 'upper';
type OpenMenu = 'edit' | 'view' | 'help' | null;
type SubDialog = 'none' | 'add' | 'calc' | 'link' | 'inconsistent';
type ErrorMap = Record<string, string | undefined>;

const EMPTY_CORRELATION_VALUES: CorrelationValues = {};

const pairKey = (first: string, second: string) => [first, second].sort().join('::');

const pairLabel = (first: CorrelationVariable, second: CorrelationVariable) =>
  `${first.name} 和 ${second.name}`;

const parseAddressCoords = (address?: string) => {
  const match = /^([A-Za-z]{1,3})(\d+)$/.exec((address ?? '').replace(/\$/g, '').trim());
  if (!match) return { col: 9999, row: 9999 };
  let col = 0;
  const upper = match[1]!.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return { col, row: Number(match[2]) };
};

const parseInput = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return { value: undefined, error: '请输入相关系数。' };
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) {
    return { value: undefined, error: '请输入数字，例如 0.500。' };
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < -1 || numeric > 1) {
    return { value: undefined, error: '系数必须介于 -1.0 与 1.0。' };
  }
  const decimalPart = (trimmed.split('.')[1] ?? '').replace(/0+$/, '');
  if (decimalPart.length > 3) {
    return { value: undefined, error: '相关系数最多保留 3 位小数。' };
  }
  return { value: numeric, error: undefined };
};

const formatValue = (value: number | undefined) =>
  value === undefined ? '0.000' : value.toFixed(3);

const buildFullValuesMap = (
  variables: CorrelationVariable[],
  values: CorrelationValues,
  linkedKeys: Set<string>,
): CorrelationValues => {
  const full: CorrelationValues = {};
  for (let i = 0; i < variables.length; i += 1) {
    for (let j = i + 1; j < variables.length; j += 1) {
      const key = pairKey(variables[i]!.id, variables[j]!.id);
      full[key] = linkedKeys.has(key) ? (values[key] ?? 0) : 0;
    }
  }
  return full;
};

export function CorrelationMatrixEditor({
  variables,
  initialValues = EMPTY_CORRELATION_VALUES,
  view: controlledView,
  onViewChange,
  initialPrimaryId,
  sheetCells,
  activeSheet = 'Sheet1',
  selectedRange = 'A1:A10',
  onWriteMatrixToSheet,
  onCheckConsistency,
  onHelp,
  onChange,
  onApply,
  onCancel,
  disabled = false,
}: CorrelationMatrixEditorProps) {
  const [internalView, setInternalView] = useState<EditorView>('list');
  const view = controlledView ?? internalView;
  const setView = (next: EditorView) => {
    setInternalView(next);
    onViewChange?.(next);
  };

  const [values, setValues] = useState<CorrelationValues>(() => ({ ...initialValues }));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<ErrorMap>({});
  const [linkedKeys, setLinkedKeys] = useState<Set<string>>(() => new Set(
    Object.entries(initialValues)
      .filter(([, val]) => Number.isFinite(val) && Math.abs(val) > 0)
      .map(([key]) => key),
  ));
  const [editedKeys, setEditedKeys] = useState<Set<string>>(() => new Set());
  const [primaryId, setPrimaryId] = useState<string>(() => {
    if (initialPrimaryId && variables.some((v) => v.id === initialPrimaryId)) return initialPrimaryId;
    return variables[0]?.id ?? '';
  });
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [showChart, setShowChart] = useState(true);
  const [formatEditedCells, setFormatEditedCells] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('none');
  const [orientation, setOrientation] = useState<TriangleOrientation>('lower');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [inconsistentMessage, setInconsistentMessage] = useState<string>('');
  const [subDialog, setSubDialog] = useState<SubDialog>('none');

  // Sub-dialog states
  const [addSelectedIds, setAddSelectedIds] = useState<string[]>([]);
  const [calcRange1, setCalcRange1] = useState('');
  const [calcRange2, setCalcRange2] = useState('');
  const [calcError, setCalcError] = useState('');
  const [linkMatrixName, setLinkMatrixName] = useState('Matrix1');
  const [linkSheetName, setLinkSheetName] = useState('关联矩阵');
  const [linkStartCell, setLinkStartCell] = useState('A1');
  const [linkIncludeNames, setLinkIncludeNames] = useState(true);
  const [linkFormat, setLinkFormat] = useState(true);
  const [linkedToSheet, setLinkedToSheet] = useState(false);

  const menuBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setValues({ ...initialValues });
    setDrafts({});
    setErrors({});
    setEditedKeys(new Set());
    const nextLinked = new Set(
      Object.entries(initialValues)
        .filter(([, val]) => Number.isFinite(val) && Math.abs(val) > 0)
        .map(([key]) => key),
    );
    setLinkedKeys(nextLinked);
    const activePrimary = initialPrimaryId && variables.some((v) => v.id === initialPrimaryId)
      ? initialPrimaryId
      : variables[0]?.id ?? '';
    setPrimaryId(activePrimary);
    const firstKey = variables
      .filter((v) => v.id !== activePrimary)
      .map((v) => pairKey(activePrimary, v.id))
      .find((k) => nextLinked.has(k)) ?? '';
    setSelectedKey(firstKey);
  }, [initialValues, initialPrimaryId]);

  useEffect(() => {
    if (!variables.some((v) => v.id === primaryId)) {
      setPrimaryId(variables[0]?.id ?? '');
    }
  }, [variables, primaryId]);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (event: MouseEvent) => {
      if (!menuBarRef.current?.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenu]);

  const sortedVariables = useMemo(() => {
    const copy = [...variables];
    if (sortMode === 'name') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    } else if (sortMode === 'row') {
      copy.sort((a, b) => {
        const pa = parseAddressCoords(a.address);
        const pb = parseAddressCoords(b.address);
        return pa.row !== pb.row ? pa.row - pb.row : pa.col - pb.col;
      });
    } else if (sortMode === 'col') {
      copy.sort((a, b) => {
        const pa = parseAddressCoords(a.address);
        const pb = parseAddressCoords(b.address);
        return pa.col !== pb.col ? pa.col - pb.col : pa.row - pb.row;
      });
    }
    return copy;
  }, [variables, sortMode]);

  const primaryVar = sortedVariables.find((v) => v.id === primaryId) ?? sortedVariables[0];

  const linkedRows = useMemo(() => {
    if (!primaryVar) return [];
    return sortedVariables
      .filter((v) => v.id !== primaryVar.id)
      .map((other) => ({
        first: primaryVar,
        second: other,
        key: pairKey(primaryVar.id, other.id),
      }))
      .filter((row) => linkedKeys.has(row.key));
  }, [primaryVar, sortedVariables, linkedKeys]);

  const unlinkedAssumptions = useMemo(() => {
    if (!primaryVar) return [];
    return sortedVariables.filter((other) => other.id !== primaryVar.id && !linkedKeys.has(pairKey(primaryVar.id, other.id)));
  }, [primaryVar, sortedVariables, linkedKeys]);

  const allPairs = useMemo(
    () => sortedVariables.flatMap((first, fi) => sortedVariables.slice(fi + 1).map((second) => ({
      first,
      second,
      key: pairKey(first.id, second.id),
    }))),
    [sortedVariables],
  );

  const selectedPair = useMemo(() => {
    if (!selectedKey) return undefined;
    if (view === 'list') {
      return linkedRows.find((r) => r.key === selectedKey);
    }
    return allPairs.find((r) => r.key === selectedKey);
  }, [view, selectedKey, linkedRows, allPairs]);

  const selectedCoefficient = selectedPair ? (values[selectedPair.key] ?? 0) : undefined;
  const activeError = Object.values(errors).find(Boolean);
  const allValid = variables.length >= 2 && !activeError && [...linkedKeys].every((key) => {
    const val = values[key];
    return val !== undefined && Number.isFinite(val) && val >= -1 && val <= 1;
  });

  const emitChange = (nextValues: CorrelationValues, nextLinked: Set<string>) => {
    onChange?.(buildFullValuesMap(variables, nextValues, nextLinked));
  };

  const updateValue = (key: string, rawValue: string) => {
    const parsed = parseInput(rawValue);
    setDrafts((current) => ({ ...current, [key]: rawValue }));
    setErrors((current) => ({ ...current, [key]: parsed.error }));
    setStatusMessage('');
    if (parsed.value !== undefined) {
      const nextLinked = new Set(linkedKeys);
      nextLinked.add(key);
      const nextValues = { ...values, [key]: parsed.value };
      setLinkedKeys(nextLinked);
      setValues(nextValues);
      setEditedKeys((prev) => new Set(prev).add(key));
      emitChange(nextValues, nextLinked);
    }
  };

  const commitValue = (key: string) => {
    const rawValue = drafts[key];
    if (rawValue === undefined) return;
    const parsed = parseInput(rawValue);
    if (parsed.value === undefined) return;
    setDrafts((current) => ({ ...current, [key]: formatValue(parsed.value) }));
  };

  const handleSliderChange = (rawValue: string) => {
    if (!selectedPair) return;
    const numeric = Math.max(-1, Math.min(1, Number(rawValue)));
    if (!Number.isFinite(numeric)) return;
    const rounded = Number(numeric.toFixed(2));
    const formatted = formatValue(rounded);
    const key = selectedPair.key;
    const nextLinked = new Set(linkedKeys);
    nextLinked.add(key);
    const nextValues = { ...values, [key]: rounded };
    setLinkedKeys(nextLinked);
    setValues(nextValues);
    setDrafts((current) => ({ ...current, [key]: formatted }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setEditedKeys((prev) => new Set(prev).add(key));
    setStatusMessage('');
    emitChange(nextValues, nextLinked);
  };

  const inputValue = (key: string) => drafts[key] ?? formatValue(values[key]);

  const openAddDialog = () => {
    setAddSelectedIds(unlinkedAssumptions.map((item) => item.id));
    setSubDialog('add');
  };

  const confirmAddAssumptions = () => {
    if (!primaryVar || !addSelectedIds.length) {
      setSubDialog('none');
      return;
    }
    const nextLinked = new Set(linkedKeys);
    const nextValues = { ...values };
    let firstAddedKey = '';
    for (const id of addSelectedIds) {
      const key = pairKey(primaryVar.id, id);
      if (!firstAddedKey) firstAddedKey = key;
      nextLinked.add(key);
      if (nextValues[key] === undefined) nextValues[key] = 0;
    }
    setLinkedKeys(nextLinked);
    setValues(nextValues);
    if (firstAddedKey) setSelectedKey(firstAddedKey);
    setSubDialog('none');
    setStatusMessage('');
    emitChange(nextValues, nextLinked);
  };

  const removeSelectedLink = () => {
    if (!selectedPair) return;
    const key = selectedPair.key;
    const nextLinked = new Set(linkedKeys);
    nextLinked.delete(key);
    const nextValues = { ...values, [key]: 0 };
    setLinkedKeys(nextLinked);
    setValues(nextValues);
    setDrafts((current) => {
      const copy = { ...current };
      delete copy[key];
      return copy;
    });
    setErrors((current) => {
      const copy = { ...current };
      delete copy[key];
      return copy;
    });
    const remaining = view === 'list' ? linkedRows.filter((row) => row.key !== key) : allPairs.filter((row) => nextLinked.has(row.key));
    setSelectedKey(remaining[0]?.key ?? '');
    setStatusMessage('');
    emitChange(nextValues, nextLinked);
  };

  const deleteMatrix = () => {
    const nextLinked = new Set<string>();
    const nextValues: CorrelationValues = {};
    for (const pair of allPairs) nextValues[pair.key] = 0;
    setLinkedKeys(nextLinked);
    setValues(nextValues);
    setDrafts({});
    setErrors({});
    setSelectedKey('');
    setEditedKeys(new Set());
    setOpenMenu(null);
    setStatusMessage('已清除矩阵中的所有关联。');
    emitChange(nextValues, nextLinked);
  };

  const copyListToClipboard = () => {
    const lines = ['假设 A\t假设 B\t系数'];
    for (const pair of (view === 'list' ? linkedRows : allPairs.filter((p) => linkedKeys.has(p.key)))) {
      lines.push(`${pair.first.name}\t${pair.second.name}\t${formatValue(values[pair.key])}`);
    }
    void navigator.clipboard?.writeText(lines.join('\n'));
    setStatusMessage('已复制关联列表到剪贴板。');
    setOpenMenu(null);
  };

  const checkConsistency = () => {
    setOpenMenu(null);
    const full = buildFullValuesMap(variables, values, linkedKeys);
    if (!onCheckConsistency) {
      setStatusMessage('当前环境未配置一致性校验器。');
      return;
    }
    const result = onCheckConsistency(full);
    if (result.valid) {
      setStatusMessage('矩阵一致性校验通过（半正定）。');
    } else {
      setInconsistentMessage(result.message);
      setSubDialog('inconsistent');
    }
  };

  const openCalcDialog = () => {
    if (!selectedPair) return;
    setCalcRange1(calcRange1 || `${activeSheet}!${selectedRange}`);
    setCalcRange2(calcRange2 || `${activeSheet}!${selectedRange}`);
    setCalcError('');
    setSubDialog('calc');
  };

  const confirmCalcCoef = () => {
    if (!selectedPair) return;
    if (!sheetCells) {
      setCalcError('当前上下文不可读取工作表单元格。');
      return;
    }
    const norm = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      return trimmed.includes('!') ? trimmed : `${activeSheet}!${trimmed}`;
    };
    const left = extractNumericRange(sheetCells, norm(calcRange1), false);
    const right = extractNumericRange(sheetCells, norm(calcRange2), false);
    if (left.length < 2 || right.length < 2) {
      setCalcError('每个范围至少需要包含 2 个有限数值。');
      return;
    }
    if (left.length !== right.length) {
      setCalcError(`两个范围的数值数量不一致（${left.length} vs ${right.length}）。`);
      return;
    }
    const rho = spearmanRankCorrelation(left, right);
    if (!Number.isFinite(rho)) {
      setCalcError('无法计算相关系数（数据可能为常数）。');
      return;
    }
    const rounded = Number(rho.toFixed(3));
    const key = selectedPair.key;
    const nextLinked = new Set(linkedKeys);
    nextLinked.add(key);
    const nextValues = { ...values, [key]: rounded };
    setLinkedKeys(nextLinked);
    setValues(nextValues);
    setDrafts((current) => ({ ...current, [key]: formatValue(rounded) }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setEditedKeys((prev) => new Set(prev).add(key));
    setSubDialog('none');
    setStatusMessage(`已从工作表范围计算秩相关系数：${formatValue(rounded)}`);
    emitChange(nextValues, nextLinked);
  };

  const confirmLinkMatrix = () => {
    const full = buildFullValuesMap(variables, values, linkedKeys);
    onWriteMatrixToSheet?.({
      matrixName: linkMatrixName.trim() || 'Matrix1',
      sheetName: linkSheetName.trim() || '关联矩阵',
      startCell: linkStartCell.trim() || 'A1',
      orientation,
      includeNames: linkIncludeNames,
      format: linkFormat,
      variables: sortedVariables,
      values: full,
    });
    setLinkedToSheet(true);
    setSubDialog('none');
    setStatusMessage(`已将矩阵写入工作表“${linkSheetName.trim() || '关联矩阵'}”。`);
  };

  const handleApply = () => {
    onApply?.(buildFullValuesMap(variables, values, linkedKeys));
  };

  const menuCheck = (active: boolean) => <span className="cb-corr-menu-check">{active ? '✓' : ''}</span>;

  return (
    <section className="cb-correlation-editor" aria-label="相关性编辑器">
      {/* Classic WinForms Menu Bar */}
      <div className="cb-corr-menubar" role="menubar" aria-label="关联菜单栏" ref={menuBarRef}>
        <div className="cb-corr-menu-anchor">
          <button
            type="button"
            role="menuitem"
            className={openMenu === 'edit' ? 'cb-corr-menu-trigger is-open' : 'cb-corr-menu-trigger'}
            onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
          >
            编辑(<u>E</u>)
          </button>
          {openMenu === 'edit' && (
            <div className="cb-corr-dropdown" role="menu">
              <button type="button" role="menuitem" onClick={copyListToClipboard}>{menuCheck(false)}复制列表(<u>L</u>)</button>
              <button type="button" role="menuitem" disabled={!selectedPair} onClick={() => { setStatusMessage('已复制当前关联散点摘要。'); setOpenMenu(null); }}>{menuCheck(false)}复制图表(<u>C</u>)</button>
              <hr className="cb-corr-sep" />
              <button type="button" role="menuitem" disabled={disabled || linkedKeys.size === 0} onClick={deleteMatrix}>{menuCheck(false)}删除矩阵(<u>R</u>)</button>
            </div>
          )}
        </div>
        <div className="cb-corr-menu-anchor">
          <button
            type="button"
            role="menuitem"
            className={openMenu === 'view' ? 'cb-corr-menu-trigger is-open' : 'cb-corr-menu-trigger'}
            onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
          >
            查看(<u>V</u>)
          </button>
          {openMenu === 'view' && (
            <div className="cb-corr-dropdown" role="menu">
              <button type="button" role="menuitem" onClick={() => { setView('list'); setOpenMenu(null); }}>{menuCheck(view === 'list')}列表视图(<u>L</u>)</button>
              <button type="button" role="menuitem" onClick={() => { setView('matrix'); setOpenMenu(null); }}>{menuCheck(view === 'matrix')}矩阵视图(<u>M</u>)</button>
              <hr className="cb-corr-sep" />
              <button type="button" role="menuitem" onClick={() => { setShowChart((v) => !v); setOpenMenu(null); }}>{menuCheck(showChart)}显示关联图表(<u>H</u>)</button>
              <button type="button" role="menuitem" onClick={() => { setFormatEditedCells((v) => !v); setOpenMenu(null); }}>{menuCheck(formatEditedCells)}以粗体显示已编辑的单元格(<u>S</u>)</button>
              <hr className="cb-corr-sep" />
              <button type="button" role="menuitem" onClick={() => { setSortMode('name'); setOpenMenu(null); }}>{menuCheck(sortMode === 'name')}按名称排序(<u>N</u>)</button>
              <button type="button" role="menuitem" onClick={() => { setSortMode('row'); setOpenMenu(null); }}>{menuCheck(sortMode === 'row')}按单元格行排序(<u>R</u>)</button>
              <button type="button" role="menuitem" onClick={() => { setSortMode('col'); setOpenMenu(null); }}>{menuCheck(sortMode === 'col')}按单元格列排序(<u>C</u>)</button>
              <hr className="cb-corr-sep" />
              <button type="button" role="menuitem" onClick={() => { setOrientation('lower'); setOpenMenu(null); }}>{menuCheck(orientation === 'lower')}下三角矩阵(<u>L</u>)</button>
              <button type="button" role="menuitem" onClick={() => { setOrientation('upper'); setOpenMenu(null); }}>{menuCheck(orientation === 'upper')}上三角矩阵(<u>U</u>)</button>
              <hr className="cb-corr-sep" />
              <button type="button" role="menuitem" onClick={checkConsistency}>{menuCheck(false)}检查矩阵一致性(<u>C</u>)</button>
            </div>
          )}
        </div>
        <div className="cb-corr-menu-anchor">
          <button
            type="button"
            role="menuitem"
            className={openMenu === 'help' ? 'cb-corr-menu-trigger is-open' : 'cb-corr-menu-trigger'}
            onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')}
          >
            帮助(<u>H</u>)
          </button>
          {openMenu === 'help' && (
            <div className="cb-corr-dropdown" role="menu">
              <button type="button" role="menuitem" onClick={() => { setOpenMenu(null); onHelp?.(); }}>{menuCheck(false)}关联帮助</button>
            </div>
          )}
        </div>
      </div>

      {/* Main #f0f0f0 WinForms Body */}
      <div className="cb-corr-body">
        {variables.length < 2 ? (
          <div className="cb-corr-empty-vars" role="status">
            <strong>至少需要两个假设</strong>
            <span>请先添加两个或更多假设变量，再编辑相关系数。</span>
          </div>
        ) : (
          <>
            {/* Top selector row */}
            {view === 'list' ? (
              <div className="cb-corr-toprow">
                <label className="cb-corr-toprow__label" htmlFor="cb-corr-primary-select">
                  显示假设的关联(<u>W</u>):
                </label>
                <select
                  id="cb-corr-primary-select"
                  className="cb-win-select cb-corr-toprow__select"
                  aria-label="显示假设的关联"
                  value={primaryVar?.id ?? ''}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setPrimaryId(nextId);
                    const nextFirstKey = sortedVariables
                      .filter((v) => v.id !== nextId)
                      .map((v) => pairKey(nextId, v.id))
                      .find((k) => linkedKeys.has(k)) ?? '';
                    setSelectedKey(nextFirstKey);
                  }}
                >
                  {sortedVariables.map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
                {linkedRows.length > 0 && <span className="cb-corr-matrix-badge">(在矩阵 &apos;{linkMatrixName}&apos; 中)</span>}
              </div>
            ) : (
              <div className="cb-corr-toprow cb-corr-toprow--matrix">
                <label className="cb-corr-toprow__label" htmlFor="cb-corr-matrix-select">
                  显示矩阵的关联(<u>W</u>):
                </label>
                <select id="cb-corr-matrix-select" className="cb-win-select cb-corr-matrix-select" value={linkMatrixName} onChange={(e) => setLinkMatrixName(e.target.value)}>
                  <option value={linkMatrixName}>{linkMatrixName}</option>
                </select>
                <label className="cb-win-check cb-corr-link-check">
                  <input
                    type="checkbox"
                    checked={linkedToSheet}
                    disabled={disabled || !onWriteMatrixToSheet}
                    onChange={(e) => {
                      if (e.target.checked) setSubDialog('link');
                      else setLinkedToSheet(false);
                    }}
                  />
                  <span>链接到电子表格(<u>K</u>)...</span>
                </label>
                <button
                  type="button"
                  className="cb-win-btn cb-corr-edit-link-btn"
                  disabled={disabled || !onWriteMatrixToSheet}
                  onClick={() => setSubDialog('link')}
                >
                  编辑(<u>D</u>)...
                </button>
              </div>
            )}

            {/* Split Workspace: Grid (left) + Chart & Trackbar (right) */}
            <div className={showChart ? 'cb-corr-split' : 'cb-corr-split cb-corr-split--single'}>
              <div className="cb-corr-left">
                {view === 'list' ? (
                  <div className="cb-corr-grid-box">
                    <table className="cb-corr-datagrid" aria-label="相关性列表">
                      <thead>
                        <tr>
                          <th className="cb-corr-col-sel" aria-label="选择行" />
                          <th scope="col" className="cb-corr-col-name">关联的假设</th>
                          <th scope="col" className="cb-corr-col-coef">系数</th>
                        </tr>
                      </thead>
                      <tbody>
                        {linkedRows.length === 0 ? (
                          <tr className="cb-corr-placeholder-row">
                            <td colSpan={3}>
                              <div className="cb-corr-placeholder">
                                [ 单击“添加假设”以将其他假设与此假设相关联。 ]
                              </div>
                            </td>
                          </tr>
                        ) : (
                          linkedRows.map(({ first, second, key }) => {
                            const label = pairLabel(first, second);
                            const isSelected = selectedPair?.key === key;
                            const isEdited = formatEditedCells && editedKeys.has(key);
                            return (
                              <tr
                                key={key}
                                className={isSelected ? 'is-selected' : ''}
                                onClick={() => setSelectedKey(key)}
                              >
                                <td className="cb-corr-col-sel">{isSelected ? '►' : ''}</td>
                                <td className="cb-corr-col-name">
                                  {second.name}
                                  {second.address ? ` (${second.address})` : ''}
                                </td>
                                <td className="cb-corr-col-coef">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={inputValue(key)}
                                    disabled={disabled}
                                    aria-label={`${label} 的相关系数`}
                                    aria-invalid={Boolean(errors[key])}
                                    className={[
                                      'cb-corr-cell-input',
                                      errors[key] ? 'has-error' : '',
                                      isEdited ? 'is-edited' : '',
                                    ].filter(Boolean).join(' ')}
                                    onFocus={() => setSelectedKey(key)}
                                    onChange={(event) => updateValue(key, event.target.value)}
                                    onBlur={() => commitValue(key)}
                                  />
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="cb-corr-matrix-panel">
                    <div className="cb-corr-grid-box cb-corr-grid-box--matrix">
                      <table className="cb-corr-matrix" aria-label="相关性矩阵" role="grid">
                        <thead>
                          <tr>
                            <th scope="col" className="cb-corr-matrix-corner">假设</th>
                            {sortedVariables.map((colVar) => (
                              <th scope="col" key={colVar.id} title={colVar.name}>{colVar.address ?? colVar.name}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sortedVariables.map((rowVar, r) => (
                            <tr key={rowVar.id}>
                              <th scope="row" title={rowVar.name}>{rowVar.address ?? rowVar.name}</th>
                              {sortedVariables.map((colVar, c) => {
                                const diagonal = r === c;
                                const key = pairKey(rowVar.id, colVar.id);
                                const isEditableTriangle = orientation === 'lower' ? r > c : r < c;
                                const isLinked = linkedKeys.has(key);
                                const isSelected = !diagonal && isEditableTriangle && selectedPair?.key === key;
                                const isEdited = formatEditedCells && editedKeys.has(key);
                                const label = diagonal ? `${rowVar.name}自身相关系数` : `${pairLabel(rowVar, colVar)} 的相关系数`;
                                return (
                                  <td
                                    key={colVar.id}
                                    className={[
                                      diagonal ? 'is-diagonal' : '',
                                      !diagonal && !isEditableTriangle ? 'is-mirror' : '',
                                      isSelected ? 'is-selected' : '',
                                    ].filter(Boolean).join(' ')}
                                    onClick={() => !diagonal && setSelectedKey(key)}
                                  >
                                    {diagonal ? (
                                      <input
                                        className="cb-corr-matrix-input is-diagonal"
                                        value="1.000"
                                        readOnly
                                        aria-label={`${label}，固定为 1.000`}
                                      />
                                    ) : isEditableTriangle ? (
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        value={inputValue(key)}
                                        disabled={disabled}
                                        aria-label={label}
                                        aria-invalid={Boolean(errors[key])}
                                        className={[
                                          'cb-corr-matrix-input',
                                          !isLinked ? 'is-unspecified' : '',
                                          errors[key] ? 'has-error' : '',
                                          isEdited ? 'is-edited' : '',
                                        ].filter(Boolean).join(' ')}
                                        onFocus={() => setSelectedKey(key)}
                                        onChange={(event) => updateValue(key, event.target.value)}
                                        onBlur={() => commitValue(key)}
                                      />
                                    ) : (
                                      <span className="cb-corr-matrix-mirror">{isLinked ? formatValue(values[key]) : ''}</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="cb-corr-matrix-note">注意: 矩阵中未指定的值将自动进行计算并显示为斜体。</p>
                  </div>
                )}
              </div>

              {showChart && (
                <div className="cb-corr-right">
                  <CorrelationPreview
                    first={selectedPair?.first}
                    second={selectedPair?.second}
                    coefficient={selectedCoefficient}
                  />
                  <div className="cb-corr-slider-row">
                    <label className="cb-corr-slider-label" htmlFor="cb-corr-coef-slider">
                      系数(<u>F</u>):
                    </label>
                    <div className="cb-corr-slider-track">
                      <input
                        id="cb-corr-coef-slider"
                        type="range"
                        min="-1"
                        max="1"
                        step="0.01"
                        aria-label="系数滑块"
                        disabled={disabled || !selectedPair}
                        value={selectedCoefficient ?? 0}
                        onChange={(event) => handleSliderChange(event.target.value)}
                      />
                      <div className="cb-corr-slider-ticks" aria-hidden="true">
                        {Array.from({ length: 11 }, (_, idx) => <span key={idx} />)}
                      </div>
                      <div className="cb-corr-slider-scale" aria-hidden="true">
                        <span>-1.0</span>
                        <span>0.0</span>
                        <span>1.0</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Validation / Status Strip */}
        {(activeError || statusMessage) && (
          <div className={activeError ? 'cb-corr-status cb-corr-status--error' : 'cb-corr-status'} role={activeError ? 'alert' : 'status'}>
            {activeError ?? statusMessage}
          </div>
        )}

        {/* Single Bottom WinForms Action Bar */}
        <footer className="cb-corr-footer">
          <div className="cb-corr-footer__left">
            <button
              type="button"
              className="cb-win-btn"
              disabled={disabled || unlinkedAssumptions.length === 0 || !primaryVar}
              onClick={openAddDialog}
            >
              添加假设(<u>A</u>)...
            </button>
            <button
              type="button"
              className="cb-win-btn"
              disabled={disabled || !selectedPair}
              onClick={removeSelectedLink}
            >
              删除(<u>R</u>)
            </button>
            <button
              type="button"
              className="cb-win-btn"
              disabled={disabled || !selectedPair}
              onClick={openCalcDialog}
            >
              计算(<u>L</u>)...
            </button>
          </div>
          <div className="cb-corr-footer__right">
            {onApply && (
              <button
                type="button"
                className="cb-win-btn cb-win-btn--default"
                aria-label="确定"
                disabled={disabled || !allValid}
                onClick={handleApply}
              >
                确定(<u>O</u>)
              </button>
            )}
            {onCancel && (
              <button type="button" className="cb-win-btn" aria-label="取消" onClick={onCancel}>
                取消(<u>C</u>)
              </button>
            )}
            <button type="button" className="cb-win-btn" aria-label="帮助" onClick={() => onHelp?.()}>
              帮助(<u>P</u>)
            </button>
          </div>
        </footer>
      </div>

      {/* Sub-dialog 1: 选择假设 */}
      {subDialog === 'add' && (
        <div className="cb-win-sub-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setSubDialog('none')}>
          <section className="cb-win-sub-dialog cb-corr-subdialog" role="dialog" aria-modal="true" aria-label="选择假设">
            <header className="cb-win-sub-header">
              <h3>选择假设</h3>
              <button type="button" className="cb-corr-sub-close" aria-label="关闭" onClick={() => setSubDialog('none')}>×</button>
            </header>
            <div className="cb-win-sub-body">
              <div className="cb-win-row" style={{ marginBottom: 6 }}>
                <button type="button" className="cb-win-btn cb-win-btn--narrow" onClick={() => setAddSelectedIds(unlinkedAssumptions.map((i) => i.id))}>全选</button>
                <button type="button" className="cb-win-btn cb-win-btn--narrow" onClick={() => setAddSelectedIds([])}>清除</button>
              </div>
              <div className="cb-win-extract-list" style={{ height: 170 }}>
                {unlinkedAssumptions.map((item) => (
                  <label key={item.id} className="cb-win-check">
                    <input
                      type="checkbox"
                      checked={addSelectedIds.includes(item.id)}
                      onChange={(e) => setAddSelectedIds((curr) => e.target.checked ? [...curr, item.id] : curr.filter((id) => id !== item.id))}
                    />
                    <span>{item.name}{item.address ? `（${item.address}）` : ''}</span>
                  </label>
                ))}
              </div>
            </div>
            <footer className="cb-win-sub-footer">
              <button type="button" className="cb-win-btn cb-win-btn--default cb-win-btn--narrow" onClick={confirmAddAssumptions}>确定(<u>O</u>)</button>
              <button type="button" className="cb-win-btn cb-win-btn--narrow" onClick={() => setSubDialog('none')}>取消(<u>C</u>)</button>
            </footer>
          </section>
        </div>
      )}

      {/* Sub-dialog 2: 计算相关系数 */}
      {subDialog === 'calc' && (
        <div className="cb-win-sub-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setSubDialog('none')}>
          <section className="cb-win-sub-dialog cb-corr-subdialog" role="dialog" aria-modal="true" aria-label="计算相关系数">
            <header className="cb-win-sub-header">
              <h3>计算相关系数</h3>
              <button type="button" className="cb-corr-sub-close" aria-label="关闭" onClick={() => setSubDialog('none')}>×</button>
            </header>
            <div className="cb-win-sub-body">
              <p className="cb-corr-sub-caption">输入两个单元格范围以计算相关系数:</p>
              <div className="cb-win-row" style={{ marginBottom: 8 }}>
                <label className="cb-win-label cb-win-label--wide" htmlFor="cb-corr-r1">第一个单元格范围(<u>F</u>):</label>
                <input id="cb-corr-r1" type="text" className="cb-win-input cb-win-input--full" aria-label="第一个单元格范围" value={calcRange1} onChange={(e) => setCalcRange1(e.target.value)} />
                <button type="button" className="cb-win-btn cb-corr-cur-btn" onClick={() => setCalcRange1(`${activeSheet}!${selectedRange}`)}>当前</button>
              </div>
              <div className="cb-win-row" style={{ marginBottom: 6 }}>
                <label className="cb-win-label cb-win-label--wide" htmlFor="cb-corr-r2">第二个单元格范围(<u>S</u>):</label>
                <input id="cb-corr-r2" type="text" className="cb-win-input cb-win-input--full" aria-label="第二个单元格范围" value={calcRange2} onChange={(e) => setCalcRange2(e.target.value)} />
                <button type="button" className="cb-win-btn cb-corr-cur-btn" onClick={() => setCalcRange2(`${activeSheet}!${selectedRange}`)}>当前</button>
              </div>
              {calcError && <div className="cb-win-error" role="alert">{calcError}</div>}
            </div>
            <footer className="cb-win-sub-footer">
              <button type="button" className="cb-win-btn cb-win-btn--default cb-win-btn--narrow" onClick={confirmCalcCoef}>确定(<u>O</u>)</button>
              <button type="button" className="cb-win-btn cb-win-btn--narrow" onClick={() => setSubDialog('none')}>取消(<u>C</u>)</button>
            </footer>
          </section>
        </div>
      )}

      {/* Sub-dialog 3: 链接到电子表格 */}
      {subDialog === 'link' && (
        <div className="cb-win-sub-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setSubDialog('none')}>
          <section className="cb-win-sub-dialog cb-corr-subdialog" role="dialog" aria-modal="true" aria-label="链接到电子表格">
            <header className="cb-win-sub-header">
              <h3>链接到电子表格</h3>
              <button type="button" className="cb-corr-sub-close" aria-label="关闭" onClick={() => setSubDialog('none')}>×</button>
            </header>
            <div className="cb-win-sub-body">
              <p className="cb-corr-sub-caption">将假设链接到电子表格上的矩阵:</p>
              <div className="cb-win-row" style={{ marginBottom: 6 }}>
                <label className="cb-win-label cb-win-label--fixed" htmlFor="cb-corr-mat-name">名称(<u>M</u>):</label>
                <input id="cb-corr-mat-name" type="text" className="cb-win-input cb-win-input--full" value={linkMatrixName} onChange={(e) => setLinkMatrixName(e.target.value)} />
              </div>
              <div className="cb-win-row" style={{ marginBottom: 6 }}>
                <label className="cb-win-label cb-win-label--fixed" htmlFor="cb-corr-mat-sheet">工作表(<u>T</u>):</label>
                <input id="cb-corr-mat-sheet" type="text" className="cb-win-input cb-win-input--full" value={linkSheetName} onChange={(e) => setLinkSheetName(e.target.value)} />
              </div>
              <div className="cb-win-row" style={{ marginBottom: 8 }}>
                <label className="cb-win-label cb-win-label--fixed" htmlFor="cb-corr-mat-cell">矩阵位置(<u>L</u>):</label>
                <input id="cb-corr-mat-cell" type="text" className="cb-win-input cb-win-input--sm" value={linkStartCell} onChange={(e) => setLinkStartCell(e.target.value)} />
                <span className="cb-corr-sub-size">{sortedVariables.length} 行 × {sortedVariables.length} 列</span>
              </div>
              <fieldset className="cb-win-group" style={{ marginBottom: 8 }}>
                <legend>矩阵方向</legend>
                <div className="cb-win-row" style={{ gap: 16 }}>
                  <label className="cb-win-radio"><input type="radio" name="cb-corr-ori" checked={orientation === 'lower'} onChange={() => setOrientation('lower')} /> <span>下三角矩阵(<u>T</u>)</span></label>
                  <label className="cb-win-radio"><input type="radio" name="cb-corr-ori" checked={orientation === 'upper'} onChange={() => setOrientation('upper')} /> <span>上三角矩阵(<u>U</u>)</span></label>
                </div>
              </fieldset>
              <div className="cb-win-stack">
                <label className="cb-win-check"><input type="checkbox" checked={linkIncludeNames} onChange={(e) => setLinkIncludeNames(e.target.checked)} /> <span>添加假设名称(<u>D</u>)</span></label>
                <label className="cb-win-check"><input type="checkbox" checked={linkFormat} onChange={(e) => setLinkFormat(e.target.checked)} /> <span>设置矩阵格式(<u>R</u>)</span></label>
              </div>
            </div>
            <footer className="cb-win-sub-footer">
              <button type="button" className="cb-win-btn cb-win-btn--default cb-win-btn--narrow" onClick={confirmLinkMatrix}>确定(<u>O</u>)</button>
              <button type="button" className="cb-win-btn cb-win-btn--narrow" onClick={() => setSubDialog('none')}>取消(<u>C</u>)</button>
            </footer>
          </section>
        </div>
      )}

      {/* Sub-dialog 4: 关联不一致 */}
      {subDialog === 'inconsistent' && (
        <div className="cb-win-sub-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setSubDialog('none')}>
          <section className="cb-win-sub-dialog cb-corr-subdialog" role="dialog" aria-modal="true" aria-label="关联不一致">
            <header className="cb-win-sub-header">
              <h3>关联不一致</h3>
              <button type="button" className="cb-corr-sub-close" aria-label="关闭" onClick={() => setSubDialog('none')}>×</button>
            </header>
            <div className="cb-win-sub-body">
              <p className="cb-corr-sub-caption">{inconsistentMessage}</p>
            </div>
            <footer className="cb-win-sub-footer">
              <button type="button" className="cb-win-btn cb-win-btn--default cb-win-btn--narrow" onClick={() => setSubDialog('none')}>确定(<u>O</u>)</button>
              <button type="button" className="cb-win-btn cb-win-btn--narrow" onClick={() => setSubDialog('none')}>取消(<u>C</u>)</button>
            </footer>
          </section>
        </div>
      )}
    </section>
  );
}

function CorrelationPreview({
  first,
  second,
  coefficient,
}: {
  first?: CorrelationVariable;
  second?: CorrelationVariable;
  coefficient?: number;
}) {
  if (!first || !second || coefficient === undefined) {
    return (
      <div className="cb-corr-chart-box cb-corr-chart-box--empty" aria-label="相关性图预览">
        <span>无可用数据</span>
      </div>
    );
  }
  const rho = Math.max(-1, Math.min(1, coefficient));
  const points = Array.from({ length: 48 }, (_, index) => {
    const u = ((index * 17 + 5) % 48) / 47;
    const v = ((index * 29 + 11) % 48) / 47;
    const x = u - 0.5;
    const noise = v - 0.5;
    const y = rho * x + Math.sqrt(Math.max(0, 1 - rho * rho)) * noise * 0.85;
    return {
      cx: 18 + (x + 0.5) * 194,
      cy: 112 - y * 150,
    };
  });
  return (
    <div className="cb-corr-chart-box" aria-label="相关性图预览">
      <svg viewBox="0 0 230 226" role="img" aria-label={`${first.name} 和 ${second.name}相关性散点图`}>
        <rect x="0" y="0" width="230" height="226" fill="#ffffff" />
        <line x1="18" y1="112" x2="212" y2="112" stroke="#e5e5e5" strokeWidth="1" />
        <line x1="115" y1="18" x2="115" y2="206" stroke="#e5e5e5" strokeWidth="1" />
        <line x1="18" y1={112 + rho * 75} x2="212" y2={112 - rho * 75} stroke="#316ac5" strokeWidth="1" strokeDasharray="3 2" opacity="0.7" />
        {points.map((pt, i) => (
          <circle
            key={i}
            cx={pt.cx}
            cy={Math.max(14, Math.min(208, pt.cy))}
            r="2.4"
            fill="#1f5fa8"
          />
        ))}
        <text x="115" y="13" textAnchor="middle" fill="#222222" fontSize="10.5">
          {first.name} / {second.name} ({rho.toFixed(3)})
        </text>
      </svg>
    </div>
  );
}

export default CorrelationMatrixEditor;
