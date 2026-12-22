import type { RiskGridResult } from '../engine/riskGrid';
import type { ModelObject } from '../types';

const precision = (value: number) => Number(value.toPrecision(6));
const percent = (value: number) => (value * 100).toFixed(2) + '%';
const labels = { feasible: '满足', uncertain: '待复核', infeasible: '不满足' };
const objectives = { mean: '均值', p90: 'P90', attainment: '联合达标率' };

function download(result: RiskGridResult) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'risk-grid-' + result.config.seed + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function explainPass(pass: RiskGridResult['search']) {
  if (pass.candidate !== null) return '方案 ' + (pass.candidate + 1) + ' 领先';
  if (pass.rows.some(r => r.eligibility === 'uncertain')) return '有方案的达标率区间跨越最低要求';
  if (pass.rows.every(r => r.eligibility === 'infeasible')) return '所有方案均未达到最低要求';
  if (pass.comparisons.some(c => !c.separated)) return '领先方案与其他可行方案的目标区间重叠或相接';
  return '方案优势区间未排除零';
}

export function RiskGridResults({ result, forecasts }: { result: RiskGridResult; forecasts: ModelObject[] }) {
  const { config } = result;
  const displayed = config.objective;
  const forecast = (id: string) => {
    const f = forecasts.find(item => item.id === id);
    return f ? [f.name, f.unit].filter(Boolean).join(' ') : id;
  };
  const variables = config.definition.variables.map(v => {
    // Keep close but distinct grid points distinguishable when formatting decimal steps.
    const formatted = v.values.map(value => Number(value.toPrecision(15)));
    const exact = new Set(formatted).size !== v.values.length;
    return { ...v, format: (value: number) => exact ? value : Number(value.toPrecision(15)) };
  });
  return <section aria-label="随机决策两轮结果">
      <div className="section-heading"><h3>{result.recommendation === null ? '暂不推荐' : '两轮一致，推荐方案 ' + (result.recommendation + 1)}</h3>
        <button type="button" className="button button--secondary" onClick={() => download(result)}>导出两轮结果 JSON</button></div>
      {result.recommendation === null && <p>初算{explainPass(result.search)}。复核{explainPass(result.review)}。</p>}
      <p>统计目标为{config.direction === 'maximize' ? '最大化' : '最小化'}{objectives[displayed]}。均值与 P90 对应「{forecast(config.definition.targetForecastId)}」。两轮种子 {config.seed} / {config.reviewSeed}。</p>
      <p>联合达标要求同时满足 {config.events.map(e => forecast(e.forecastId) + ' ' + (e.operator === '<=' ? '≤' : '≥') + ' ' + e.threshold).join('，')}。最低达标率 {percent(config.minimumAttainment)}。</p>
      <p>{result.combinations} 个方案 · 每轮各 {result.config.trials} 次 · 共 {result.totalTrials} 次。均值采用配对差近似区间，P90 与达标率采用保守界限。结果仅适用于所列网格。</p>
      <table><thead><tr>{['轮次', '方案', '决策取值', '均值', 'P90', '联合达标率', objectives[displayed] + ' 区间', '约束'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{[result.search, result.review].map((pass, t) => pass.rows.map((r, i) =>
          <tr key={t + '-' + i}><td>{t ? '复核' : '初算'}</td><td>{i + 1}</td><td>{variables.map(d => d.name + '=' + d.format(r.values[d.id])).join('，')}</td>
            <td>{precision(r.mean)}</td><td>{precision(r.p90)}</td><td>{percent(r.attainment)}</td>
            <td>{r.intervals[displayed].map(n => displayed === 'attainment' ? percent(n) : precision(n)).join(' ～ ')}</td><td>{labels[r.eligibility]}</td></tr>))}</tbody>
      </table>
    </section>;
}
