import { SAMPLING_VERSION } from '../engine/samplingPlan';
import { useState } from 'react';
import type { BusinessPrediction, BusinessTarget } from '../platform/businessIntegration';
import { archiveBusinessResult } from '../platform/client/hostBusiness';

function targetLabel(target: BusinessTarget): string {
  return target.operator === 'between' ? `${target.lower} ≤ 值 ≤ ${target.upper}` : `${target.operator === 'lte' ? '≤' : '≥'} ${target.value}`;
}

export default function BusinessResultPanel({ prediction }: { prediction: BusinessPrediction }) {
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [error, setError] = useState('');
  const historical = prediction.source.samplingVersion !== SAMPLING_VERSION;
  const archive = async () => {
    setBusy(true); setError(''); setReceipt('');
    try { setReceipt(await archiveBusinessResult(prediction)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '归档失败，请核实主平台记录。'); }
    finally { setBusy(false); }
  };
  const exportJson = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(prediction, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'cbw-business-result.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section aria-label="业务预测结果" className="form-stack">
    <h3>{prediction.context.stage.name} · 业务预测结果</h3>
    {historical && <p role="alert">历史抽样结果仅供审阅，请重新计算后归档。</p>}
    <p>项目 {prediction.context.project.id}@{prediction.context.project.version}；基线 {prediction.context.baseline.id}@{prediction.context.baseline.version}</p>
    <table><thead><tr><th>指标</th><th>单位</th><th>目标</th><th>均值</th><th>分位数 P10 / P50 / P90</th><th>达标概率</th></tr></thead><tbody>{prediction.indicators.map((item) => <tr key={item.id}><td>{prediction.context.indicators.find((indicator) => indicator.id === item.id)?.name}</td><td>{item.unit}</td><td>{targetLabel(item.target)}</td><td>{item.mean.toPrecision(6)}</td><td>{[item.p10, item.p50, item.p90].map((value) => value.toPrecision(6)).join(' / ')}</td><td>{(item.attainmentProbability * 100).toFixed(2)}%（{item.attainedCount}/{item.sampleCount}）</td></tr>)}</tbody></table>
    {prediction.joint && <p>所有指标联合达标概率 {(prediction.joint.attainmentProbability * 100).toFixed(2)}%（{prediction.joint.attainedCount}/{prediction.joint.sampleCount}）</p>}
    <p>来源任务 {prediction.source.taskId}；模型 {prediction.source.model.id}@{prediction.source.model.version}；试验 {prediction.source.completedTrials} 次。概率为仿真样本达标比例，单位采用发布时声明的数值尺度。</p>
    <div><button type="button" onClick={exportJson}>导出业务结果 JSON</button>{!historical && window.cbwHost?.archiveBusinessResult && <button type="button" disabled={busy} onClick={() => void archive()}>{busy ? '正在归档…' : '回存主平台'}</button>}</div>
    {receipt && <p role="status">主平台已确认归档：{receipt}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
