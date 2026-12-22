import { hashModelDocument } from '../../engine/lineage';
import type { RiskGridConfig } from '../../engine/riskGrid';
import { parseOpenModelDocument, type OpenModelDocument } from '../../model/openModel';
import { parseTaskComputationMetadata } from '../httpContract';
import { auditPinnedRiskRun, riskInputHash } from '../riskGridContract';
import type { SimulationTask, VersionedEntityReference } from '../task';
import type { TaskApiClient } from './taskApi';

type Server = Pick<TaskApiClient, 'createRiskGridTask' | 'getRiskGridResult' | 'watchTask' | 'cancelTask' | 'getTask'>;
export type RiskServerContext = {
  api: Server;
  document: OpenModelDocument;
  model: VersionedEntityReference;
  project: VersionedEntityReference;
  modelHash: string;
  prepare: () => Promise<unknown>;
};

type ReadContext = Pick<RiskServerContext, 'model' | 'project' | 'document'> & {
  api: Pick<Server, 'getRiskGridResult'>;
};

function checkTask(context: ReadContext, task: SimulationTask, taskId: string) {
  if (task.id !== taskId || task.project.id !== context.project.id || task.project.version !== context.project.version
    || task.model.id !== context.model.id || task.model.version !== context.model.version) {
    throw new Error('随机决策任务与当前项目或模型版本不一致。');
  }
  const request = parseTaskComputationMetadata(task.metadata?.computation, task);
  if (request.kind !== 'risk-grid') throw new Error('此任务不是随机决策任务。');
  return request;
}

async function readResult(context: ReadContext, task: SimulationTask, taskId: string, signal?: AbortSignal) {
  const request = checkTask(context, task, taskId);
  if (task.status === 'cancelled' || signal?.aborted) return;
  if (task.status !== 'succeeded') throw new Error(task.error?.message ?? '随机决策任务尚未成功，不能读取推荐。');
  const record = await context.api.getRiskGridResult(taskId);
  if (signal?.aborted) return;
  auditPinnedRiskRun(record.result, task, request, context.document);
  return record.result;
}

export async function restoreRiskGrid(context: RiskServerContext, taskId: string, signal: AbortSignal) {
  return readResult(context, await context.api.getTask(taskId), taskId, signal);
}

// Resolve the historic version without importing it into the user's working copy.
export async function readRiskHistory(api: Pick<TaskApiClient, 'getModelVersion' | 'getTask' | 'getRiskGridResult'>, selected: SimulationTask) {
  const task = await api.getTask(selected.id);
  const record = await api.getModelVersion(selected.model);
  if (!record?.project || !record.data.document || record.entity.id !== selected.model.id
    || record.entity.version !== selected.model.version || record.project.id !== selected.project.id
    || record.project.version !== selected.project.version) throw new Error('无法核对历史任务的项目和模型版本。');
  const document = parseOpenModelDocument(JSON.stringify(record.data.document));
  if (document.metadata.id !== record.entity.id) throw new Error('模型文档标识与服务端版本不一致。');
  const result = await readResult({ api, model: record.entity, project: record.project, document }, task, selected.id);
  if (!result) throw new Error('已取消的任务没有可读结果。');
  return { result, forecasts: document.model.objects.filter(item => item.kind === 'forecast') };
}

export async function runServerRiskGrid(context: RiskServerContext, input: RiskGridConfig,
  signal: AbortSignal, progress: (task: SimulationTask) => void) {
  const { api, model, project } = context;
  const { correlation, ...config } = input;
  const inputHash = riskInputHash(context.modelHash, correlation);
  await context.prepare();
  if (signal.aborted) return;
  const task = await api.createRiskGridTask({ project, model, config, inputHash });
  const check = (next: SimulationTask) => {
    const request = checkTask(context, next, task.id);
    if (request.inputHash !== inputHash || hashModelDocument(request.config) !== hashModelDocument(config)) {
      throw new Error('服务端随机决策配置与本次提交不一致。');
    }
  };
  check(task);
  let cancellation: Promise<SimulationTask | undefined> | undefined;
  const cancel = () => {
    cancellation ??= api.cancelTask(task.id, { reason: '用户终止随机决策或已离开窗口。' }).catch(() => undefined);
  };
  if (signal.aborted) cancel();
  else signal.addEventListener('abort', cancel, { once: true });
  let result: Awaited<ReturnType<typeof readResult>>;
  try {
    if (!signal.aborted) {
      progress(task);
      const watched = await api.watchTask(task.id, { signal, onTask: next => {
        if (!signal.aborted && next.id === task.id) progress(next);
      } });
      if (!signal.aborted) {
        check(watched.task);
        result = await readResult(context, watched.task, task.id, signal);
      }
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  if (cancellation && (await cancellation)?.status !== 'cancelled') {
    throw new Error('已停止接收结果，服务端取消未确认，请核对任务 ' + task.id + '。');
  }
  return signal.aborted ? undefined : result;
}
