import { useState, type FormEvent } from 'react';
import type { DistributionDefinition } from '../engine/types';
import { cellKey, mixture, parameterLabels, parameters, roles, validateMapping, type Location, type Mapping } from '../import/migrationMapping';

type Props = {
  cell: Location;
  kind: Mapping['kind'];
  existing?: Mapping;
  objects: Mapping[];
  save: (item: Mapping) => void;
  cancel: () => void;
};

export function MigrationEditor({ cell, kind, existing, objects, save, cancel }: Props) {
  const [type, setType] = useState<DistributionDefinition['type'] | ''>(existing?.distribution?.type ?? '');
  const original = type === existing?.distribution?.type ? existing?.distribution : undefined;
  const [count, setCount] = useState(original?.type === mixture ? original.components.length : 1);
  const [error, setError] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '').trim();
    const number = (key: string) => {
      if (!text(key) || !Number.isFinite(Number(text(key)))) throw new Error('请填入完整、有效的数值。');
      return Number(text(key));
    };
    try {
      const item: Mapping = { kind, sheet: cell.sheet, address: cell.address, id: text('id'), name: text('name'), confirmed: false };
      if (kind === 'assumption') {
        if (!type) throw new Error('请明确选择分布。');
        const group = (index: number) => Object.fromEntries(parameters[type].slice(1).map(k => [k, number(k + index)]));
        item.distribution = (type === mixture
          ? { type, components: Array.from({ length: count }, (_, i) => group(i)) }
          : { type, ...group(0) }) as DistributionDefinition;
      } else if (kind === 'decision') {
        item.decisionDomain = { lower: number('lower'), upper: number('upper'), ...(text('step') && { step: number('step') }) };
      } else if (text('unit')) item.unit = text('unit');
      validateMapping(item, cell, objects.filter(o => o !== existing));
      save(item);
    } catch (cause) { setError((cause as Error).message); }
  }
  return <form className="mw-editor" onSubmit={submit} onChange={() => setError('')}>
    <strong>{existing ? '编辑' : '添加'}{roles[kind]} · {cellKey(cell)} · 当前值 {cell.value}</strong>
    <div className="mw-fields">
      <label>对象名称<input name="name" required defaultValue={existing?.name} /></label>
      <label>对象标识<input name="id" required readOnly={!!existing} defaultValue={existing?.id ?? kind + '_' + cell.address + '_' + (objects.length + 1)} /></label>
      {kind === 'forecast' && <label>单位（可选）<input name="unit" defaultValue={existing?.unit} /></label>}
      {kind === 'decision' && <>
        <label>下限<input name="lower" required type="number" step="any" defaultValue={existing?.decisionDomain?.lower} /></label>
        <label>上限<input name="upper" required type="number" step="any" defaultValue={existing?.decisionDomain?.upper} /></label>
        <label>步长（连续时留空）<input name="step" type="number" step="any" defaultValue={existing?.decisionDomain?.step} /></label>
      </>}
      {kind === 'assumption' && <label>概率分布<select required value={type} onChange={e => {
        setType(e.target.value as typeof type); setCount(1);
      }}><option value="">选择分布</option>{Object.entries(parameters).map(([id, [label]]) =>
        <option key={id} value={id}>{label}</option>)}</select></label>}
    </div>
    {type && Array.from({ length: count }, (_, index) => {
      const base = original?.type === mixture ? original.components[index] : original;
      return <div className="mw-fields" key={type + index}>{parameters[type].slice(1).map(key =>
        <label key={key}>{type === mixture ? '第 ' + (index + 1) + ' 段 · ' : ''}{parameterLabels[key]}
          <input type="number" step="any" required name={key + index} defaultValue={base && Reflect.get(base, key)} />
        </label>)}</div>;
    })}
    {type === mixture && <div className="mw-actions">
      <button type="button" className="button" disabled={count >= 64} onClick={() => setCount(count + 1)}>添加分段</button>
      <button type="button" className="button" disabled={count === 1} onClick={() => setCount(count - 1)}>移除末段</button>
    </div>}
    {error && <div role="alert">{error}</div>}
    <div className="mw-actions">
      <button className="button button--primary" type="submit">保存对象</button>
      <button className="button" type="button" onClick={cancel}>取消编辑</button>
    </div>
  </form>;
}
