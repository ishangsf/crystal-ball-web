import { type KeyboardEvent, useEffect, useId, useMemo, useState } from 'react';
import './CorrelationMatrixEditor.css';

export type CorrelationVariable = {
  id: string;
  name: string;
  address?: string;
};

export type CorrelationValues = Record<string, number>;

export type CorrelationMatrixEditorProps = {
  variables: CorrelationVariable[];
  initialValues?: CorrelationValues;
  onChange?: (values: CorrelationValues) => void;
  onApply?: (values: CorrelationValues) => void;
  onCancel?: () => void;
  disabled?: boolean;
};

type EditorView = 'list' | 'matrix';
type ErrorMap = Record<string, string | undefined>;
const EMPTY_CORRELATION_VALUES: CorrelationValues = {};

const pairKey = (first: string, second: string) => [first, second].sort().join('::');

const pairLabel = (first: CorrelationVariable, second: CorrelationVariable) =>
  `${first.name} 和 ${second.name}`;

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
  value === undefined ? '' : value.toFixed(3);

export function CorrelationMatrixEditor({
  variables,
  initialValues = EMPTY_CORRELATION_VALUES,
  onChange,
  onApply,
  onCancel,
  disabled = false,
}: CorrelationMatrixEditorProps) {
  const [view, setView] = useState<EditorView>('list');
  const [values, setValues] = useState<CorrelationValues>(() => ({ ...initialValues }));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<ErrorMap>({});
  const [selectedPairKey, setSelectedPairKey] = useState('');
  const tabId = useId();

  const pairs = useMemo(
    () => variables.flatMap((first, firstIndex) => variables.slice(firstIndex + 1).map((second) => ({ first, second, key: pairKey(first.id, second.id) }))),
    [variables],
  );

  useEffect(() => {
    setValues({ ...initialValues });
    setDrafts({});
    setErrors({});
    setSelectedPairKey('');
  }, [initialValues]);

  const allValid = variables.length >= 2 && pairs.every(({ key }) => values[key] !== undefined && !errors[key]);

  const updateValue = (key: string, rawValue: string) => {
    const parsed = parseInput(rawValue);
    setDrafts((current) => ({ ...current, [key]: rawValue }));
    setErrors((current) => ({ ...current, [key]: parsed.error }));
    if (parsed.value !== undefined) {
      setValues((current) => {
        const next = { ...current, [key]: parsed.value as number };
        onChange?.(next);
        return next;
      });
    }
  };

  const commitValue = (key: string) => {
    const rawValue = drafts[key];
    if (rawValue === undefined) return;
    const parsed = parseInput(rawValue);
    if (parsed.value === undefined) return;
    const formatted = formatValue(parsed.value);
    setDrafts((current) => ({ ...current, [key]: formatted }));
  };

  const resetValues = () => {
    const next = { ...initialValues };
    setValues(next);
    setDrafts({});
    setErrors({});
    onChange?.(next);
  };

  const inputValue = (key: string) => drafts[key] ?? formatValue(values[key]);
  const selectedPair = pairs.find(({ key }) => key === selectedPairKey) ?? pairs[0];
  const selectedCoefficient = selectedPair ? values[selectedPair.key] : undefined;

  const moveTabFocus = (event: KeyboardEvent<HTMLButtonElement>, nextView: EditorView) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' || (event.key === 'ArrowLeft' && nextView === 'matrix')
      ? 'list'
      : event.key === 'End' || (event.key === 'ArrowRight' && nextView === 'list')
        ? 'matrix'
        : nextView;
    setView(next);
    const nextTab = document.getElementById(`${tabId}-${next}-tab`);
    nextTab?.focus();
  };

  return (
    <section className="cb-correlation-editor" aria-label="相关性编辑器">
      <header className="cb-correlation-editor__header">
        <div>
          <h2>定义相关性</h2>
          <p>设置假设对之间的相关系数</p>
        </div>
        <span className="cb-correlation-editor__range">范围 −1.000 至 1.000</span>
      </header>

      <div className="cb-correlation-editor__toolbar">
        <div className="cb-correlation-editor__tabs" role="tablist" aria-label="相关性视图">
          <button
            type="button"
            role="tab"
            id={`${tabId}-list-tab`}
            aria-controls={`${tabId}-list-panel`}
            aria-selected={view === 'list'}
            tabIndex={view === 'list' ? 0 : -1}
            className={view === 'list' ? 'is-active' : ''}
            onClick={() => setView('list')}
            onKeyDown={(event) => moveTabFocus(event, 'list')}
            disabled={disabled}
          >
            列表
          </button>
          <button
            type="button"
            role="tab"
            id={`${tabId}-matrix-tab`}
            aria-controls={`${tabId}-matrix-panel`}
            aria-selected={view === 'matrix'}
            tabIndex={view === 'matrix' ? 0 : -1}
            className={view === 'matrix' ? 'is-active' : ''}
            onClick={() => setView('matrix')}
            onKeyDown={(event) => moveTabFocus(event, 'matrix')}
            disabled={disabled}
          >
            矩阵
          </button>
        </div>
        <div className="cb-correlation-editor__toolbar-actions">
          <button type="button" className="cb-correlation-editor__text-button" onClick={resetValues} disabled={disabled}>
            清空
          </button>
          <span aria-live="polite">{pairs.length} 对变量</span>
        </div>
      </div>

      {variables.length < 2 ? (
        <div className="cb-correlation-editor__empty" role="status">
          <strong>至少需要两个假设</strong>
          <span>请先添加两个或更多变量，再编辑相关系数。</span>
        </div>
      ) : (
        <div className="cb-correlation-editor__content">
          <div className="cb-correlation-editor__view">
          {view === 'list' ? <div className="cb-correlation-editor__table-wrap" id={`${tabId}-list-panel`} role="tabpanel" aria-labelledby={`${tabId}-list-tab`} tabIndex={0}>
          <table className="cb-correlation-editor__table" aria-label="相关性列表">
            <thead>
              <tr>
                <th scope="col">假设 A</th>
                <th scope="col">假设 B</th>
                <th scope="col">相关系数</th>
              </tr>
            </thead>
            <tbody>
              {pairs.map(({ first, second, key }) => {
                const label = pairLabel(first, second);
                return (
                  <tr key={key}>
                    <td><span className="cb-correlation-editor__variable">{first.name}</span><small>{first.address ?? first.id}</small></td>
                    <td><span className="cb-correlation-editor__variable">{second.name}</span><small>{second.address ?? second.id}</small></td>
                    <td>
                      <label className="cb-correlation-editor__input-label">
                        <span className="cb-visually-hidden">{label} 的相关系数</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={inputValue(key)}
                          onChange={(event) => updateValue(key, event.target.value)}
                          onBlur={() => commitValue(key)}
                          aria-label={`${label} 的相关系数`}
                          aria-invalid={Boolean(errors[key])}
                          aria-describedby={errors[key] ? `${key}-error` : undefined}
                          disabled={disabled}
                          className={errors[key] ? 'has-error' : ''}
                          onFocus={() => setSelectedPairKey(key)}
                        />
                        {errors[key] && <span id={`${key}-error`} className="cb-correlation-editor__error" role="alert">{errors[key]}</span>}
                      </label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div> : <div className="cb-correlation-editor__matrix-wrap" id={`${tabId}-matrix-panel`} role="tabpanel" aria-labelledby={`${tabId}-matrix-tab`} tabIndex={0}>
          <table className="cb-correlation-editor__matrix" aria-label="相关性矩阵" role="grid">
            <thead>
              <tr>
                <th scope="col">假设</th>
                {variables.map((variable) => <th scope="col" key={variable.id}>{variable.address ?? variable.id}</th>)}
              </tr>
            </thead>
            <tbody>
              {variables.map((rowVariable, rowIndex) => (
                <tr key={rowVariable.id}>
                  <th scope="row" title={rowVariable.name}>{rowVariable.address ?? rowVariable.id}</th>
                  {variables.map((columnVariable, columnIndex) => {
                    const diagonal = rowIndex === columnIndex;
                    const key = pairKey(rowVariable.id, columnVariable.id);
                    const label = diagonal ? `${rowVariable.name}自身相关系数` : `${pairLabel(rowVariable, columnVariable)} 的相关系数`;
                    return (
                      <td key={columnVariable.id}>
                        {diagonal ? (
                          <input className="cb-correlation-editor__diagonal" value="1.000" readOnly aria-label={`${label}，固定为 1.000`} />
                        ) : (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={inputValue(key)}
                            onChange={(event) => updateValue(key, event.target.value)}
                            onBlur={() => commitValue(key)}
                            aria-label={label}
                            aria-invalid={Boolean(errors[key])}
                            aria-describedby={errors[key] ? `${key}-matrix-error` : undefined}
                            disabled={disabled}
                            className={errors[key] ? 'has-error' : ''}
                            onFocus={() => setSelectedPairKey(key)}
                          />
                        )}
                        {!diagonal && errors[key] && <span id={`${key}-matrix-error`} className="cb-correlation-editor__matrix-error" role="alert">{errors[key]}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
          </div>
          <CorrelationPreview first={selectedPair?.first} second={selectedPair?.second} coefficient={selectedCoefficient} />
        </div>
      )}

      <footer className="cb-correlation-editor__footer">
        <p aria-live="polite">{allValid ? '所有系数均可保存。' : '请输入每一对变量的有效系数。'}</p>
        <div>
          {onCancel && <button type="button" className="cb-correlation-editor__button cb-correlation-editor__button--secondary" onClick={onCancel}>取消</button>}
          {onApply && <button type="button" className="cb-correlation-editor__button cb-correlation-editor__button--primary" onClick={() => onApply(values)} disabled={disabled || !allValid}>确定</button>}
        </div>
      </footer>
    </section>
  );
}

function CorrelationPreview({ first, second, coefficient }: { first?: CorrelationVariable; second?: CorrelationVariable; coefficient?: number }) {
  const points = Array.from({ length: 44 }, (_, index) => {
    const x = (index % 11) / 10;
    const row = Math.floor(index / 11);
    const noise = ((row * 7 + index * 3) % 11 - 5) / 36;
    const normalized = Math.max(0.05, Math.min(0.95, .5 + ((coefficient ?? 0) * (x - .5)) + noise));
    return { x: 42 + x * 202, y: 142 - normalized * 105 };
  });
  const label = first && second ? `${first.name} 与 ${second.name}` : '请选择变量对';
  return <aside className="cb-correlation-preview" aria-label="相关性图预览">
    <div className="cb-correlation-preview__heading"><div><span>Correlation Chart</span><strong>{label}</strong></div><code>{coefficient === undefined ? '—' : coefficient.toFixed(3)}</code></div>
    <svg viewBox="0 0 290 190" role="img" aria-label={`${label}相关性散点图`} className="cb-correlation-preview__chart">
      <rect x="36" y="18" width="222" height="126" rx="1" />
      <path d="M42 136 L250 25" />
      {points.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="2.2" />)}
      <text x="40" y="160">-1.0</text><text x="143" y="160" textAnchor="middle">0.0</text><text x="250" y="160" textAnchor="end">+1.0</text>
      <text x="147" y="180" textAnchor="middle">{second?.name ?? '变量 B'}</text>
      <text x="15" y="86" transform="rotate(-90 15 86)" textAnchor="middle">{first?.name ?? '变量 A'}</text>
    </svg>
    <div className="cb-correlation-preview__scale"><span>-1.0</span><div><i style={{ left: `${((coefficient ?? 0) + 1) * 50}%` }} /></div><span>+1.0</span></div>
    <small>预览用于检查方向与强度；保存后将在联合抽样中使用该系数。</small>
  </aside>;
}

export default CorrelationMatrixEditor;
