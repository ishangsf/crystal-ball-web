import { useMemo, useState } from 'react';
import type { MigrationSource } from '../import/migrationJob';
import { cellKey, roles, type Location, type Mapping } from '../import/migrationMapping';
import type { CellValue } from '../types';

type Props = {
  source: MigrationSource;
  objects?: Mapping[];
  add?: (cell: Location, kind: Mapping['kind']) => void;
};
const pageSize = 7;

function formatCellValue(value: CellValue) {
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return value === '' ? '空文本' : value;
}

export function MigrationCells({ source, objects, add }: Props) {
  const [tab, setTab] = useState(add ? 'inputs' : 'formulas');
  const [sheet, setSheet] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const inputs = tab === 'inputs';
  const { report } = source;
  const rows = useMemo(() => {
    if (report.status !== 'needs-review') return [];
    const candidates = inputs ? source.inputs : report.formulas;
    return candidates.filter(c => (!sheet || c.sheet === sheet)
      && cellKey(c).toLowerCase().includes(query.trim().toLowerCase())
      && (tab !== 'different' || ('cacheStatus' in c && c.cacheStatus !== 'equal')));
  }, [report, source, inputs, sheet, query, tab]);
  if (report.status !== 'needs-review') return null;
  const hiddenSheets = new Set(report.hiddenContent.sheets.map(item => item.sheet));
  const used = new Map(objects?.map(item => [cellKey(item), item]));
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const tabs = [['inputs', '数值输入 ' + source.inputs.length], ['formulas', '公式 ' + report.formulaCount],
    ['different', '差异或缺失 ' + (report.cacheDifferences + report.missingCaches)]];
  return <section className="mw-cells">
    <div className="mw-actions">
      <div className="segmented">{tabs.map(([key, label]) => <button type="button" key={key} aria-pressed={key === tab}
        className={key === tab ? 'is-active' : ''} onClick={() => { setPage(0); setTab(key); }}>{label}</button>)}</div>
      <span className="footer-spacer" />
      <select aria-label="筛选工作表" value={sheet} onChange={e => { setPage(0); setSheet(e.target.value); }}>
        <option value="">全部工作表</option>{report.sheets.map(s => <option key={s} value={s}>{hiddenSheets.has(s) ? `${s}（隐藏表）` : s}</option>)}
      </select>
      <input type="search" aria-label="搜索单元格" placeholder="工作表或地址" value={query} onChange={e => { setPage(0); setQuery(e.target.value); }} />
    </div>
    <div className="mw-scroll"><table aria-label="可见单元格">
      <thead><tr><th>工作表与地址</th>{inputs ? <th>当前值</th> : <><th>源缓存</th><th>重算值</th><th>重开值</th><th>差值</th></>}{add && <th>对象映射</th>}</tr></thead>
      <tbody>{rows.slice(page * pageSize, (page + 1) * pageSize).map(row => {
        const key = cellKey(row);
        const item = used.get(key);
        const value = 'value' in row ? row.value : row.recalculated;
        const action = (kind: Mapping['kind']) => <button type="button" className="text-button" aria-label={key + ' 添加' + roles[kind]}
          onClick={() => add?.({ sheet: row.sheet, address: row.address, value: Number(value) }, kind)}>添加{roles[kind]}</button>;
        return <tr key={key}>
          <td>{key}</td>
          {'value' in row ? <td>{formatCellValue(value)}</td> : <>
            <td>{row.cacheStatus === 'missing' ? '未缓存' : formatCellValue(row.cache)}</td>
            <td>{formatCellValue(value)}</td><td>{formatCellValue(row.reopened)}</td>
            <td className={row.cacheStatus === 'equal' ? '' : 'mw-diff'}>{row.delta ?? (row.cacheStatus === 'different' ? '不同' : '—')}</td></>}
          {add && <td>{item ? roles[item.kind] + ' · ' + item.name : inputs ?
            <div className="mw-actions">{action('assumption')}{action('decision')}</div> : typeof value === 'number' && Number.isFinite(value) ? action('forecast') : '非数值'}</td>}
        </tr>;
      })}</tbody>
    </table></div>
    <div className="mw-actions"><span>{rows.length ? '共 ' + rows.length + ' 项' : '没有匹配的单元格'}</span><span className="footer-spacer" />
      <button className="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
      <span>{page + 1} / {pages}</span>
      <button className="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>下一页</button>
    </div>
  </section>;
}
