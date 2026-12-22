import { SAMPLING_VERSION } from '../../engine/samplingPlan';
import { hashModelDocument } from '../../engine/lineage';
import { parseBusinessContext, parseBusinessPrediction, type BusinessPrediction } from '../businessIntegration';
import './hostAuthentication';

/** Called only after explicit user action. The host owns persistence, approval and deduplication. */
export async function archiveBusinessResult(value: BusinessPrediction): Promise<string> {
  const prediction = parseBusinessPrediction(value);
  if (prediction.source.samplingVersion !== SAMPLING_VERSION) throw new Error('历史抽样结果只能审阅，请使用当前版本重新计算后归档。');
  if (prediction.indicators.length > 1 && !prediction.joint) throw new Error('缺少联合达标统计，请重新计算后归档。');
  const host = window.cbwHost;
  if (!host?.archiveBusinessResult || !host.businessContext || !host.workspaceScope) throw new Error('主平台尚未配置业务范围与结果归档接口。');
  if (hashModelDocument(parseBusinessContext(host.businessContext)) !== hashModelDocument(prediction.context)) throw new Error('业务结果与主平台当前项目、阶段或基线不一致，请切换到对应业务后再归档。');
  const scope = host.workspaceScope;
  const contextHash = hashModelDocument(host.businessContext);
  const acknowledgement = await host.archiveBusinessResult(structuredClone(prediction));
  if (window.cbwHost !== host || host.workspaceScope !== scope || hashModelDocument(host.businessContext) !== contextHash) throw new Error('归档期间主平台业务范围已变化，请在原业务中核实归档记录。');
  if (acknowledgement?.idempotencyKey !== prediction.idempotencyKey || typeof acknowledgement.archiveId !== 'string' || !acknowledgement.archiveId.trim()) throw new Error('主平台未返回与当前业务结果一致的归档回执，请核实后重试。');
  return acknowledgement.archiveId;
}
