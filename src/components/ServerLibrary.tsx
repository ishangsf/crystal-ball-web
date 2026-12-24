import { readRiskHistory } from '../platform/client/riskGridTask';
import { RiskGridResults } from './RiskGridResults';
import { useState } from 'react';
import type { TaskApiClient } from '../platform/client/taskApi';
import type { SimulationTask } from '../platform/task';
import type { BusinessPrediction } from '../platform/businessIntegration';
import BusinessResultPanel from './BusinessResultPanel';

export type PublishedModelRecord = Awaited<ReturnType<TaskApiClient['listModelVersions']>>[number];

export default function ServerLibrary({ api, modelId, onModel, onTask }: { api: TaskApiClient; modelId: string; onModel: (model: PublishedModelRecord) => Promise<void>; onTask: (task: SimulationTask) => Promise<void> }) {
  const [id, setId] = useState(modelId);
  const [models, setModels] = useState<PublishedModelRecord[]>([]);
  const [tasks, setTasks] = useState<SimulationTask[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [prediction, setPrediction] = useState<BusinessPrediction | null>(null);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof readRiskHistory>>>();
  const perform = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setPrediction(null);
    try { await action(); } catch (cause) { setError(cause instanceof Error ? cause.message : '读取服务端工作区失败。'); }
    finally { setBusy(false); }
  };
  if (history) return <div className="risk-grid">
    <div className="section-heading">
      <h3>只读历史任务 · {history.result.taskId}</h3>
      <button type="button" className="button button--secondary" onClick={() => setHistory(undefined)}>返回任务列表</button>
    </div>
    <p>模型 {history.result.model.id} · 版本 {history.result.model.version} · {history.result.createdAt} · 当前工作簿未切换</p>
    <RiskGridResults {...history} />
  </div>;
  return <div className="form-stack"><p>可在本地打开已授权的模型版本，或查看已完成的历史记录。新计算只在当前浏览器运行。</p><label>模型标识<input aria-label="服务端模型标识" value={id} onChange={(event) => setId(event.target.value)} /></label><button type="button" disabled={busy || !id.trim()} onClick={() => void perform(async () => { setModels(await api.listModelVersions(id.trim())); })}>查询模型版本</button>{models.map((model) => <button type="button" key={model.entity.version} disabled={busy} onClick={() => void perform(() => onModel(model))}>打开版本 {model.entity.version}</button>)}<button type="button" disabled={busy} onClick={() => void perform(async () => { setTasks(await api.listTasks()); })}>查询历史任务</button>
    {tasks.map(task => {
      const computation = task.metadata?.computation;
      const kind = computation && typeof computation === 'object' && !Array.isArray(computation) ? computation.kind : undefined;
      const risk = kind === 'risk-grid';
      return <div key={task.id}>
        <button type="button" disabled={busy || task.status !== 'succeeded' || (!risk && !!kind && kind !== 'simulation')} onClick={() => void perform(async () => {
          if (risk) setHistory(await readRiskHistory(api, task));
          else await onTask(task);
        })}>{risk ? '随机决策 · ' : ''}{task.id} · {task.status} · {task.completedTrials}/{task.requestedTrials}</button>
        {(!computation || kind === 'simulation') && task.status === 'succeeded' && <button type="button" disabled={busy}
          onClick={() => void perform(async () => setPrediction(await api.getBusinessResult(task.id)))}>查看业务结果 · {task.id}</button>}
      </div>;
    })}
    {prediction && <BusinessResultPanel key={prediction.idempotencyKey} prediction={prediction} />}{error && <p role="alert">{error}</p>}</div>;
}
