import { parseOpenModelDocument, type OpenModelDocument } from '../../model/openModel';
import { parseTaskComputationMetadata } from '../httpContract';
import { auditPinnedRiskRun } from '../riskGridContract';
import type { SimulationTask, VersionedEntityReference } from '../task';
import type { TaskApiClient } from './taskApi';

type ReadContext = {
  api: Pick<TaskApiClient, 'getRiskGridResult'>;
  model: VersionedEntityReference;
  project: VersionedEntityReference;
  document: OpenModelDocument;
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

async function readResult(context: ReadContext, task: SimulationTask, taskId: string) {
  const request = checkTask(context, task, taskId);
  if (task.status === 'cancelled') return;
  if (task.status !== 'succeeded') throw new Error(task.error?.message ?? '随机决策任务尚未成功，不能读取推荐。');
  const record = await context.api.getRiskGridResult(taskId);
  auditPinnedRiskRun(record.result, task, request, context.document);
  return record.result;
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
