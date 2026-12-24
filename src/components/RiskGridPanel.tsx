import { RiskGridResults } from './RiskGridResults';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { generateDecisionValues } from '../engine/decisionTable';
import { analyzeRiskGrid, type RiskGridConfig, type RiskGridResult } from '../engine/riskGrid';
import type { RuntimeCorrelationDefinition, RuntimeModel } from '../engine/types';
import { assertDecisionValue, decisionDefaults } from '../model/businessValidation';
import type { ModelObject } from '../types';

type Props = {
  decisions: ModelObject[];
  forecasts: ModelObject[];
  ranges: Record<string, { lower: string; upper: string; step: string }>;
  target: string;
  initialDirection?: 'minimize' | 'maximize';
  correlation?: RuntimeCorrelationDefinition;
  buildModel: (values: Record<string, number>) => RuntimeModel;
};

const objectives = { mean: '均值', p90: 'P90', attainment: '联合达标率' };

export function RiskGridPanel({ decisions, forecasts, target, ranges, correlation, buildModel, initialDirection }: Props) {
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);
  const [result, setResult] = useState<RiskGridResult>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [objective, setObjective] = useState<RiskGridConfig['objective']>('mean');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (controller.current) return;
    const data = new FormData(event.currentTarget);
    const number = (key: string) => {
      const text = String(data.get(key) ?? '').trim();
      if (!text || !Number.isFinite(Number(text))) throw new Error('请完整填写计算参数及已启用条件的阈值。');
      return Number(text);
    };
    const abort = controller.current = new AbortController();
    setResult(undefined);
    setBusy(true);
    try {
      const variables = decisions.map((item, i) => {
        if (!decisionDefaults(item)) throw new Error(item.name + '尚未确认决策域，请先编辑并保存决策变量。');
        const values = generateDecisionValues(number('lower' + i), number('upper' + i), number('step' + i));
        values.forEach(value => assertDecisionValue(item, value));
        return { id: item.id, name: item.name, values };
      });
      const events = forecasts.flatMap((item, i) => {
        const operator = data.get('op' + i);
        return operator === '<=' || operator === '>='
          ? [{ forecastId: item.id, operator, threshold: number('threshold' + i) } as const] : [];
      });
      setStatus('正在准备抽样…');
      const config: RiskGridConfig = {
        definition: { id: 'risk-grid', name: '随机决策表', targetForecastId: String(data.get('target')), variables },
        events, correlation, objective, direction: objective === 'attainment' || data.get('direction') === 'maximize' ? 'maximize' : 'minimize',
        trials: number('trials'), seed: number('seed'), reviewSeed: number('reviewSeed'), minimumAttainment: number('minimum') / 100,
      };
      const output = await analyzeRiskGrid(config, buildModel, { signal: abort.signal, progress: (n, total) => setStatus(`已计算 ${n} / ${total} 次（含复核）`) });
      if (controller.current !== abort) return;
      setResult(output);
      setStatus(output ? '' : '已取消，未保留部分结果。');
    } catch (error) {
      if (controller.current === abort) setStatus(error instanceof Error ? error.message : '随机决策计算失败。');
    } finally {
      if (controller.current === abort) { controller.current = null; setBusy(false); }
    }
  };

  return <form className="risk-grid" onSubmit={submit} onChange={() => { setStatus(''); setResult(undefined); }}>
    <p className="notice notice--info">本地蒙特卡洛 · 同轮共享随机输入 · {correlation ? '按当前相关设置' : '独立抽样'} · 最多 100 个方案，含独立复核最多 100 万次。目标方向、联合约束与预算请在此确认。结果可单独导出。</p>
    <fieldset disabled={busy}>
      <legend>决策变量</legend>
      {decisions.map((item, i) => <div className="risk-row" key={item.id}><strong>{item.name}</strong>
        {(['lower', 'upper', 'step'] as const).map((key, j) => <label key={key}>{['下限', '上限', '步长'][j]}
          <input type="number" step="any" required name={key + i} defaultValue={ranges[item.id]?.[key]} /></label>)}
      </div>)}
      <div className="risk-row">
        <label>{objective === 'attainment' ? '均值与 P90 对应的预测' : '目标预测'}<select name="target" defaultValue={target}>{forecasts.map(f => <option key={f.id} value={f.id}>{f.name} {f.unit}</option>)}</select></label>
        <label>统计目标<select value={objective} onChange={e => setObjective(e.target.value as typeof objective)}>{Object.entries(objectives).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>方向{objective === 'attainment' ? <strong>最大化</strong> : <select name="direction" defaultValue={initialDirection}><option value="minimize">最小化</option><option value="maximize">最大化</option></select>}</label>
        <label>最低联合达标率 (%)<input name="minimum" required type="number" step="any" min="0" max="100" defaultValue="0" /></label>
      </div>
      <strong>联合达标条件（至少启用一项，同次试验全部满足）</strong>
      {forecasts.map((f, i) => <div className="risk-row" key={f.id}><span>{f.name} {f.unit}</span>
        <select aria-label={f.name + ' 条件'} name={'op' + i} defaultValue={f.id === target ? '<=' : ''}><option value="">不参与</option><option value="<=">≤</option><option value=">=">≥</option></select>
        <input aria-label={f.name + ' 阈值'} type="number" step="any" name={'threshold' + i} placeholder="填写阈值" />
      </div>)}
      <div className="risk-row">{['每轮每方案试验数', '初算种子', '复核种子'].map((label, i) =>
        <label key={label}>{label}<input name={['trials', 'seed', 'reviewSeed'][i]} type="number" required defaultValue={[20000, 999, 20261215][i]} /></label>)}
        <button className="button button--primary" type="submit">逐方案仿真并复核</button>
      </div>
    </fieldset>
    {busy && <button type="button" className="button button--secondary" onClick={() => controller.current?.abort()}>取消仿真</button>}
    <span role="status">{status}</span>
    {result && <RiskGridResults result={result} forecasts={forecasts} />}
  </form>;
}
