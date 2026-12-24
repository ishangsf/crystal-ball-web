import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { MigrationReview } from '../import/visibleMigration';
import type { MigrationOutput, MigrationResponse, MigrationSource } from '../import/migrationJob';
import { cellKey, describeMapping, emptyReview, loadMapping, pairKey, roles, validatePair,
  type Correlation, type Location, type Mapping } from '../import/migrationMapping';
import { MigrationCells } from './MigrationCells';
import { MigrationEditor } from './MigrationEditor';
import './migration.css';

function download(name: string, value: unknown) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function FileButton({ label, accept, choose }: { label: string; accept: string; choose: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <button className="button" onClick={() => input.current?.click()}><Upload size={14} />{label}</button>
    <input hidden type="file" ref={input} accept={accept} aria-label={label + '文件'} onChange={event => {
      const chosen = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (chosen) choose(chosen);
    }} />
  </>;
}

type Editor = { cell: Location; kind: Mapping['kind']; existing?: Mapping };
type HiddenReviewItem = { key: string; ariaLabel: string; title: string; detail: string };
const steps = ['预检工作簿', '映射对象', '复核并验证', '保存新模型'];

function buildHiddenReviewItems(hidden: MigrationSource['report']['hiddenContent']): HiddenReviewItem[] {
  const items: HiddenReviewItem[] = [];
  for (const sheet of hidden.sheets) {
    items.push({
      key: `sheet:${sheet.sheet}`,
      ariaLabel: `复核隐藏工作表 ${sheet.sheet}`,
      title: `隐藏工作表「${sheet.sheet}」`,
      detail: `${sheet.state === 'veryHidden' ? '深度隐藏' : '隐藏'} · ${sheet.cellCount} 个单元格 · ${sheet.formulaCount} 个公式`,
    });
  }
  for (const group of hidden.cellGroups) {
    const parts: string[] = [];
    if (group.hiddenRowCount) parts.push(`${group.hiddenRowCount} 个隐藏行`);
    if (group.hiddenColumnCount) parts.push(`${group.hiddenColumnCount} 个隐藏列`);
    if (group.defaultRowsHidden) parts.push('含默认零行高');
    const samples = group.sampleAddresses.length ? ` · 示例 ${group.sampleAddresses.slice(0, 4).join(', ')}` : '';
    items.push({
      key: `cells:${group.sheet}`,
      ariaLabel: `复核隐藏行列 ${group.sheet}`,
      title: `工作表「${group.sheet}」隐藏行列`,
      detail: `${parts.join('、') || '隐藏区域'} · ${group.cellCount} 个非空单元格 · ${group.formulaCount} 个公式${samples}`,
    });
  }
  return items;
}

export function MigrationWizard({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File>();
  const [source, setSource] = useState<MigrationSource>();
  const [review, setReview] = useState<MigrationReview>(() => emptyReview(''));
  const [hiddenReviewed, setHiddenReviewed] = useState<Record<string, boolean>>({});
  const [editor, setEditor] = useState<Editor>();
  const [output, setOutput] = useState<MigrationOutput>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const worker = useRef<Worker | null>(null);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; worker.current?.terminate(); }, []);
  const cancel = () => {
    generation.current++;
    worker.current?.terminate();
    worker.current = null;
    setBusy('');
  };
  const run = (input: File, mapping?: MigrationReview) => {
    cancel();
    const id = generation.current;
    setError('');
    setOutput(undefined);
    if (!mapping) {
      setFile(input);
      setSource(undefined);
      setReview(emptyReview(''));
      setHiddenReviewed({});
      setStep(0);
    }
    const fail = (message: string) => {
      if (id !== generation.current) return;
      cancel();
      setError(message);
    };
    try {
      setBusy(mapping ? '正在重开模型，按种子 999 进行两次 100 次试验的比对…' : '正在只读预检工作表并重算公式…');
      const job = new Worker(new URL('../import/migration.worker.ts', import.meta.url), { type: 'module' });
      worker.current = job;
      job.onmessage = ({ data }: MessageEvent<MigrationResponse | { error: string }>) => {
        if (id !== generation.current) return;
        if ('error' in data) { fail(data.error); return; }
        cancel();
        if (data.stage === 'preview') {
          setSource(data);
          setReview(emptyReview(data.sourceSha256));
          setHiddenReviewed({});
        } else {
          setOutput(data);
          setStep(3);
        }
      };
      job.onerror = () => fail('后台处理失败。请检查文件并重试。');
      job.onmessageerror = () => fail('无法读取后台处理结果。');
      job.postMessage({ file: input, review: mapping });
    } catch (cause) { fail((cause as Error).message); }
  };

  const { objects, correlations } = review;
  const assumptions = objects.filter(o => o.kind === 'assumption');
  const forecasts = objects.filter(o => o.kind === 'forecast');
  const hiddenItems = source ? buildHiddenReviewItems(source.report.hiddenContent) : [];
  const hasHiddenContent = hiddenItems.length > 0;
  const allHiddenReviewed = hiddenItems.every(item => hiddenReviewed[item.key]);
  const ready = assumptions.length > 0 && forecasts.length > 0;
  const confirmed = ready && objects.every(o => o.confirmed) && correlations.every(p => p.confirmed)
    && review.inventoryConfirmed && review.correlationsConfirmed
    && (!hasHiddenContent || review.hiddenContentConfirmed === true)
    && review.reviewer.trim().length > 0;
  const base = (file?.name ?? '迁移').replace(/\.(?:xlsx|xlsm)$/i, '') + '-' + review.sourceSha256.slice(0, 8);
  const go = (next: number) => { setStep(next); setError(''); setEditor(undefined); setOutput(undefined); };
  const change = (patch: Partial<MigrationReview>) => {
    setError('');
    setOutput(undefined);
    setReview({ ...review, inventoryConfirmed: false, correlationsConfirmed: false, ...patch });
  };
  const replaceObject = (existing?: Mapping, next?: Mapping) => {
    const updated = existing ? objects.flatMap(o => o === existing ? next ? [next] : [] : [o]) : [...objects, next!];
    const pairs = correlations.flatMap(pair => existing && pair.assumptionIds.includes(existing.id)
      ? next ? [{ ...pair, confirmed: false }] : [] : [pair]);
    change({ objects: updated, correlations: pairs });
    setEditor(undefined);
  };
  const edit = (item: Mapping) => {
    if (!source || source.report.status !== 'needs-review') return;
    const value = item.kind === 'forecast' ? source.report.formulas.find(c => cellKey(c) === cellKey(item))?.recalculated
      : source.inputs.find(c => cellKey(c) === cellKey(item))?.value;
    if (typeof value === 'number') setEditor({ cell: { sheet: item.sheet, address: item.address, value }, kind: item.kind, existing: item });
  };
  const importReview = async (selected: File) => {
    if (!source) return;
    if (selected.size > 50 * 1024 * 1024) { setError('映射清单超过 50 MB 上限。'); return; }
    const id = ++generation.current;
    setBusy('正在核对清单…');
    setError('');
    try {
      const text = await selected.text();
      if (generation.current !== id) return;
      const loaded = loadMapping(text, source);
      setReview(loaded);
    } catch (cause) {
      if (generation.current === id) setError('清单未载入。' + (cause as Error).message);
    } finally {
      if (generation.current === id) setBusy('');
    }
  };
  const addPair = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const pair: Correlation = { assumptionIds: [String(form.get('a')), String(form.get('b'))], metric: 'spearman',
      coefficient: form.get('coefficient') ? Number(form.get('coefficient')) : NaN, confirmed: false };
    try {
      validatePair(pair, objects, correlations);
      change({ correlations: [...correlations, pair] });
      event.currentTarget.reset();
    } catch (cause) { setError((cause as Error).message); }
  };
  return <div className="mw">
    <ol className="mw-steps">{steps.map((label, i) => <li key={label} aria-current={step === i ? 'step' : undefined}>
      <b>{step > i ? <Check size={14} /> : i + 1}</b>{label}</li>)}</ol>
    {busy ? <div className="mw-empty"><p role="status">{busy}</p><button className="button" onClick={cancel}>取消处理</button></div> : <>
      {step === 0 && !source && <div className="mw-empty">
        <FileSpreadsheet size={38} /><h3>从 Excel 副本开始</h3>
        <p>选择 .xlsx 或 .xlsm 文件，最大 50 MB。只在本机只读解析公式与数据，明示忽略 VBA 宏字节且不执行宏，不改动当前工作簿。</p>
        <FileButton label="选择工作簿" accept=".xlsx,.xlsm" choose={f => run(f)} />
      </div>}
      {source && <div className="mw-source">
        <div><strong>{file?.name}</strong><small>{source.report.sheets.length} 张工作表 · {source.report.formulaCount} 个公式</small></div>
        <details><summary>核对源文件 SHA-256</summary><code>{source.sourceSha256}</code></details>
        {step === 0 && <FileButton label="更换工作簿" accept=".xlsx,.xlsm" choose={f => run(f)} />}
      </div>}
      {step === 0 && source && <>
        {source.report.hasVbaProject && <div className="mw-callout" role="status">
          <strong>已只读导入含宏工作簿（.xlsm）并忽略 VBA 宏</strong>
          <span>未读取、保留或执行任何 VBA 宏字节{source.report.skippedVbaModules.length ? `；已跳过隐藏宏模块：${source.report.skippedVbaModules.join('、')}` : ''}。</span>
        </div>}
        {source.report.calculation.iterative && <div className="mw-callout" role="status">
          <strong>已启用迭代计算</strong>
          <span>最多迭代 {source.report.calculation.maximumIterations ?? 100} 次{source.report.calculation.maximumChange !== undefined ? `，收敛阈值 ${source.report.calculation.maximumChange}` : ''}{source.report.iteration ? `；预检迭代 ${source.report.iteration.completedIterations} 次${source.report.iteration.converged ? '已收敛' : '未收敛'}` : '；预检已按迭代模式重算'}。</span>
        </div>}
        {!!source.report.cbFunctions.length && <div className="mw-callout" role="status">
          <strong>已识别 Crystal Ball 函数（{source.report.cbFunctions.reduce((sum, item) => sum + item.count, 0)} 处）</strong>
          <span>{source.report.cbFunctions.map(item => `${item.name} × ${item.count}${item.supported ? '' : '（未支持）'}`).join('、')}</span>
        </div>}
        {source.report.status === 'blocked' ? <div className="mw-blocked" role="alert">
          <strong>迁移已阻断</strong>
          <ul>{source.report.blockers.map((reason, i) => <li key={i}>{reason}</li>)}</ul>
          <p>请保留原件，在副本中处理后重新预检。</p>
        </div> : <>
          {hasHiddenContent && <section className="mw-hidden-review" aria-label="隐藏内容复核">
            <strong>隐藏内容复核项（共 {source.report.hiddenContent.totalHiddenCellCount} 个非空单元格）</strong>
            <small>已纳入公式预检重算以避免跨区引用误报；请逐项核对并勾选确认后继续映射。</small>
            {hiddenItems.map(item => <label key={item.key} className="check-row">
              <input
                type="checkbox"
                aria-label={item.ariaLabel}
                checked={Boolean(hiddenReviewed[item.key])}
                onChange={e => setHiddenReviewed(current => ({ ...current, [item.key]: e.target.checked }))}
              />
              <span><strong>{item.title}</strong>：{item.detail}</span>
            </label>)}
            {!allHiddenReviewed && <small>请先勾选上方全部隐藏项复核后开始映射。</small>}
          </section>}
          <div className="mw-note">重开复算一致 {source.report.reopenedMatches} 项 · 与缓存不同 {source.report.cacheDifferences} 项 · 缺少缓存 {source.report.missingCaches} 项</div>
          <MigrationCells source={source} />
        </>}
        {source.report.warnings.map((message, i) => <small key={i}>{message}</small>)}
      </>}
      {step === 1 && source && !editor && <>
        <div className="mw-actions">
          <strong>从数值输入添加假设或决策，从公式添加预测。</strong><span className="footer-spacer" />
          {!objects.length && <FileButton label="载入映射清单" accept=".json" choose={f => void importReview(f)} />}
        </div>
        <MigrationCells source={source} objects={objects} add={(cell, kind) => { setError(''); setEditor({ cell, kind }); }} />
      </>}
      {step === 1 && editor && <MigrationEditor {...editor} objects={objects} cancel={() => setEditor(undefined)}
        save={item => replaceObject(editor.existing, item)} />}
      {(step === 1 || step === 2) && !editor && <>
        <strong>假设 {assumptions.length} · 决策 {objects.length - assumptions.length - forecasts.length} · 预测 {forecasts.length} · 相关对 {correlations.length}</strong>
        {step === 2 && <div className="mw-note">请逐项核对并勾选。清单载入后需重新确认。修改对象会清除该对象及关联项的确认。</div>}
        {!!objects.length && <div className="mw-scroll"><table aria-label="对象映射">
          <thead><tr><th>位置</th><th>类型</th><th>名称与标识</th><th>参数或单位</th><th>{step === 1 ? '操作' : '复核'}</th></tr></thead>
          <tbody>{objects.map(item => <tr key={item.id}>
            <td>{cellKey(item)}</td><td>{roles[item.kind]}</td><td>{item.name}<small>{item.id}</small></td><td>{describeMapping(item)}</td>
            <td>{step === 1 ? <div className="mw-actions">
              <button className="text-button" aria-label={'编辑 ' + item.name} onClick={() => edit(item)}>编辑</button>
              <button className="text-button" aria-label={'移除 ' + item.name} onClick={() => replaceObject(item)}>移除</button></div>
              : <label className="check-row"><input type="checkbox" aria-label={'确认 ' + item.name} checked={item.confirmed}
                onChange={e => change({ objects: objects.map(o => o === item ? { ...o, confirmed: e.target.checked } : o) })} />确认</label>}</td>
          </tr>)}</tbody>
        </table></div>}
        {step === 1 && assumptions.length >= 2 && <form className="mw-actions" onSubmit={addPair}>
          {['a', 'b'].map((key, i) => <select key={key} name={key} required defaultValue="" aria-label={'相关假设 ' + (i + 1)}>
            <option value="">选择假设 {i + 1}</option>{assumptions.map(o => <option key={o.id} value={o.id}>{o.name} · {o.id}</option>)}
          </select>)}
          <input name="coefficient" type="number" min="-1" max="1" step="any" required aria-label="目标秩相关系数" placeholder="秩相关系数 −1 至 1" />
          <button className="button" type="submit">添加相关对</button>
        </form>}
        {correlations.map(pair => <div key={pairKey(pair)} className="mw-actions">
          <span>{pair.assumptionIds.map(id => objects.find(o => o.id === id)?.name + ' (' + id + ')').join(' ↔ ')} · 目标秩相关 {pair.coefficient}</span>
          {step === 1 ? <button className="text-button" onClick={() => change({ correlations: correlations.filter(p => p !== pair) })}>移除相关对</button>
            : <label className="check-row"><input type="checkbox" checked={pair.confirmed} aria-label={'确认相关对 ' + pair.assumptionIds.join(' ')}
              onChange={e => change({ correlations: correlations.map(p => p === pair ? { ...p, confirmed: e.target.checked } : p) })} />确认</label>}
        </div>)}
        {step === 1 && !ready && <small>至少需要一个假设和一个预测。移除假设时会同时移除相关对。</small>}
        {step === 2 && <div className="mw-review">
          {source?.report.status === 'needs-review' && <small>与缓存不同 {source.report.cacheDifferences} 项 · 缺少缓存 {source.report.missingCaches} 项</small>}
          <label>复核人 <input value={review.reviewer} onChange={e => setReview({ ...review, reviewer: e.target.value })} placeholder="填写实际复核人" /></label>
          <label className="check-row"><input type="checkbox" checked={review.inventoryConfirmed}
            onChange={e => setReview({ ...review, inventoryConfirmed: e.target.checked })} />已核对缓存差异、全部对象和参数</label>
          <label className="check-row"><input type="checkbox" checked={review.correlationsConfirmed}
            onChange={e => setReview({ ...review, correlationsConfirmed: e.target.checked })} />{correlations.length ? '已核对相关性及系数口径' : '已确认无需设置相关性'}</label>
          {hasHiddenContent && <label className="check-row"><input type="checkbox" checked={Boolean(review.hiddenContentConfirmed)}
            onChange={e => setReview({ ...review, hiddenContentConfirmed: e.target.checked })} />已显式复核全部隐藏工作表与隐藏行列（共 {source?.report.hiddenContent.totalHiddenCellCount ?? 0} 个非空单元格）并同意纳入迁移</label>}
          <small>这是人工复核记录。验证会在内存中重开模型，按种子 999 对比两次仿真的 100 行结果。</small>
        </div>}
      </>}
      {step === 3 && output && <div className="mw-complete">
        <h3>重开复算通过</h3>
        <p>{output.receipt.objects} 个对象 · {output.receipt.forecasts.length} 个预测 · 每个预测比对 100 次，差异 0 项</p>
        {(output.receipt.vbaIgnored || output.receipt.iterativeCalculation || output.receipt.hiddenContentConfirmed) && <p>
          {[output.receipt.vbaIgnored && '已忽略 VBA 宏', output.receipt.iterativeCalculation && '已按迭代计算验证', output.receipt.hiddenContentConfirmed && '已显式确认隐藏内容'].filter(Boolean).join(' · ')}
        </p>}
        <p>打开下载的 .cbw.json 请返回项目入口，选择“导入 .cbw.json”。当前工作簿保持不变。</p>
        <p>模型 SHA-256 <code>{output.receipt.outputSha256}</code></p>
        <div className="mw-actions">
          <button className="button button--primary" onClick={() => download(base + '.cbw.json', output.content)}><Download size={14} />下载新模型</button>
          <button className="button" onClick={() => download(base + '-receipt.json', output.receipt)}>下载验证回执</button>
        </div>
      </div>}
      {error && <div role="alert">{error}</div>}
      {!editor && <div className="mw-actions mw-bottom">
        <button className="button" onClick={step === 0 || step === 3 ? onBack : () => go(step - 1)}>{step === 0 || step === 3 ? '返回项目入口' : '上一步'}</button>
        {source && step === 0 && <button className="button" onClick={() => download(base + '-preview.json',
          { ...source.report, sourceSha256: source.sourceSha256, review: emptyReview(source.sourceSha256) })}>下载预检报告</button>}
        {step > 0 && <button className="button" disabled={!objects.length} onClick={() => download(base + '-review.json', review)}>下载映射清单</button>}
        <span className="footer-spacer" />
        {step === 0 && source && <button className="button button--primary" disabled={source.report.status === 'blocked' || (hasHiddenContent && !allHiddenReviewed)} onClick={() => go(1)}>开始映射</button>}
        {step === 1 && <button className="button button--primary" disabled={!ready} onClick={() => go(2)}>复核清单</button>}
        {step === 2 && file && <button className="button button--primary" disabled={!confirmed} onClick={() => run(file, review)}>验证并生成模型</button>}
      </div>}
    </>}
  </div>;
}
