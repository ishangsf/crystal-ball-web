import { SAMPLING_VERSION } from '../engine/samplingPlan';
import { assertWorkbookBusinessInputs } from '../model/businessValidation';
import { hashModelDocument } from '../engine/lineage';
import { percentile, summarize } from '../engine/statistics';
import type { SimulationResult } from '../engine/types';
import type { OpenModelDocument } from '../model/openModel';
import { PlatformDomainError } from './errors';
import type { SimulationTask, VersionedEntityReference } from './task';

export type BusinessTarget = { operator: 'lte'; value: number } | { operator: 'gte'; value: number } | { operator: 'between'; lower: number; upper: number };
export type BusinessContext = {
  schemaVersion: '1.0';
  project: VersionedEntityReference;
  stage: { id: string; name: string };
  baseline: VersionedEntityReference;
  indicators: Array<{ id: string; name: string; forecastId: string; unit: string; target: BusinessTarget }>;
  sourceRecords: Array<{ system: string; id: string; version: string }>;
};
export type BusinessPrediction = {
  schemaVersion: '1.0';
  idempotencyKey: string;
  checksum: string;
  joint?: {attainedCount: number; sampleCount: number; attainmentProbability: number};
  context: BusinessContext;
  source: {
    taskId: string;
    model: VersionedEntityReference;
    documentHash: string;
    modelHash: string;
    runId: string;
    engineVersion: string;
    samplingVersion?: string;
    samplingMethod: string;
    seed: number;
    completedTrials: number;
    finishedAt: string;
  };
  indicators: Array<{
    id: string; forecastId: string; unit: string; sampleCount: number;
    mean: number; p10: number; p50: number; p90: number;
    target: BusinessTarget; attainedCount: number; attainmentProbability: number;
  }>;
};

function invalid(message: string): never { throw new PlatformDomainError('INVALID_TASK_INPUT', `业务映射：${message}`); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('必须为对象。');
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || [...value].some((character) => character.charCodeAt(0) < 32)) invalid('标识、名称及单位须为 1–200 字符的非空文本。');
  return value;
}
function finite(value: unknown): number { if (typeof value !== 'number' || !Number.isFinite(value)) invalid('目标必须是有限数值。'); return value; }
function reference(value: unknown): VersionedEntityReference { const entry = object(value); return { id: text(entry.id), version: text(entry.version) }; }
function target(value: unknown): BusinessTarget {
  const entry = object(value);
  if (entry.operator === 'lte' || entry.operator === 'gte') return { operator: entry.operator, value: finite(entry.value) };
  if (entry.operator !== 'between') invalid('目标运算符只支持 lte、gte、between。');
  const lower = finite(entry.lower); const upper = finite(entry.upper);
  if (lower > upper) invalid('目标区间下限不得超过上限。');
  return { operator: 'between', lower, upper };
}

/** Units describe the numerical scale of the forecast; no implicit conversion is performed. */
export function parseBusinessContext(value: unknown): BusinessContext {
  const entry = object(value); const stage = object(entry.stage);
  if (entry.schemaVersion !== '1.0') invalid('schemaVersion 必须为 1.0。');
  if (!Array.isArray(entry.indicators) || !entry.indicators.length || entry.indicators.length > 100) invalid('需要 1–100 个指标。');
  if (!Array.isArray(entry.sourceRecords) || entry.sourceRecords.length > 100) invalid('来源记录最多 100 项。');
  const indicators = entry.indicators.map((value) => {
    const item = object(value);
    return { id: text(item.id), name: text(item.name), forecastId: text(item.forecastId), unit: text(item.unit), target: target(item.target) };
  });
  if (new Set(indicators.map((item) => item.id)).size !== indicators.length) invalid('指标标识不得重复。');
  return {
    schemaVersion: '1.0', project: reference(entry.project), stage: { id: text(stage.id), name: text(stage.name) }, baseline: reference(entry.baseline), indicators,
    sourceRecords: entry.sourceRecords.map((value) => { const item = object(value); return { system: text(item.system), id: text(item.id), version: text(item.version) }; }),
  };
}

export function validateBusinessMapping(value: unknown, project: VersionedEntityReference, document: OpenModelDocument): BusinessContext {
  const context = parseBusinessContext(value);
  if (context.project.id !== project.id || context.project.version !== project.version) invalid('项目版本与发布归属不一致。');
  for (const indicator of context.indicators) if (!document.model.objects.some((item) => item.id === indicator.forecastId && item.kind === 'forecast')) invalid(`指标“${indicator.id}”没有对应的预测对象。`);
  return context;
}

export function createBusinessPrediction(task: SimulationTask, document: OpenModelDocument, value: unknown, result: SimulationResult): BusinessPrediction {
  const context = validateBusinessMapping(value, task.project, document);
  if (task.status !== 'succeeded' || task.completedTrials !== task.requestedTrials || task.errorCount !== 0
    || result.completedTrials !== task.completedTrials || result.requestedTrials !== task.requestedTrials || result.calculationErrors !== 0
    || result.seed !== task.randomSeed || result.modelId !== task.model.id || !result.modelHash || !result.runId || !task.timestamps.finishedAt) invalid('仅可归档完整、无计算错误且来源一致的普通仿真。');
  if (result.samplingVersion !== SAMPLING_VERSION) invalid('历史抽样结果待复核，请使用当前版本重新计算后归档。');
  assertWorkbookBusinessInputs({id:document.metadata.id, objects:document.model.objects},document.workbook.sheetCells);
  const source = {
    taskId: task.id, model: task.model, documentHash: hashModelDocument(document), modelHash: result.modelHash,
    runId: result.runId, engineVersion: result.engineVersion, samplingVersion: result.samplingVersion, samplingMethod: result.samplingMethod,
    seed: result.seed, completedTrials: result.completedTrials, finishedAt: task.timestamps.finishedAt,
  };
  const seriesCache = new Map<string, { values: number[]; mean: number; p10: number; p50: number; p90: number }>();
  const passes = new Uint8Array(result.completedTrials).fill(1);
  const indicators = context.indicators.map((item) => {
    const series = result.forecasts[item.forecastId];
    if (series?.unit && series.unit !== item.unit) invalid('预测单位和归档指标单位不一致。');
    if (item.forecastId === 'gjb-sr-f2') {
      const forecast = document.model.objects.find(o => o.id === item.forecastId)!;
      const sheet = document.workbook.sheetCells[forecast.sheet];
      if (sheet?.[forecast.address]?.formula !== '=C8+C10' || item.target.operator !== 'lte' || item.target.value !== sheet.C9?.value) {
        invalid('工期归档必须按完成工期不超过承诺工期（C9）统计。');
      }
    }
    if (!series || series.values.length !== task.completedTrials || series.values.some((value) => !Number.isFinite(value))) invalid(`指标“${item.id}”的有效试验不完整。`);
    let cached = seriesCache.get(item.forecastId);
    if (!cached) {
      const values = [...series.values].sort((left, right) => left - right);
      cached = { values, mean: summarize(values).mean, p10: percentile(values, 0.1), p50: percentile(values, 0.5), p90: percentile(values, 0.9) };
      if ([cached.mean, cached.p10, cached.p50, cached.p90].some((value) => !Number.isFinite(value))) invalid(`指标“${item.id}”统计值超出有限数值范围。`);
      seriesCache.set(item.forecastId, cached);
    }
    const { values, mean, p10, p50, p90 } = cached;
    const threshold = item.target;
    // Match trial identities before percentile sorting. All successful runs are dense.
    if (series.trialIndexes?.length !== result.completedTrials || series.trialIndexes.some((id,i)=>id!==i)) {
      invalid('业务指标试验序号不完整或未对齐。');
    }
    let attainedCount = 0;
    series.values.forEach((v,i)=>{
      const pass = threshold.operator === 'lte' ? v <= threshold.value
        : threshold.operator === 'gte' ? v >= threshold.value : v >= threshold.lower && v <= threshold.upper;
      if (pass) attainedCount++;
      else passes[i] = 0;
    });
    return {
      id: item.id, forecastId: item.forecastId, unit: item.unit, sampleCount: values.length, mean,
      p10, p50, p90, target: threshold,
      attainedCount, attainmentProbability: attainedCount / values.length,
    };
  });
  const count = passes.reduce((sum,pass)=>sum+pass,0);
  const joint = {attainedCount:count,sampleCount:result.completedTrials,attainmentProbability:count/result.completedTrials};
  const content = { schemaVersion: '1.0' as const, context, source, indicators, ...(indicators.length>1 ? {joint} : {}) };
  const checksum = hashModelDocument(content);
  return { ...content, idempotencyKey: `cbw-business:${encodeURIComponent(task.id)}:${checksum}`, checksum };
}

export function parseBusinessPrediction(value: unknown): BusinessPrediction {
  const entry = object(value);
  const { idempotencyKey, checksum, ...content } = entry;
  if (entry.schemaVersion !== '1.0' || typeof checksum !== 'string' || hashModelDocument(content) !== checksum) invalid('业务结果校验值不一致。');
  const context = parseBusinessContext(entry.context); const source = object(entry.source);
  if (typeof source.taskId !== 'string' || idempotencyKey !== `cbw-business:${encodeURIComponent(source.taskId)}:${checksum}`
    || !Array.isArray(entry.indicators) || entry.indicators.length !== context.indicators.length) invalid('业务结果标识或指标不完整。');
  reference(source.model);
  for (const field of ['documentHash', 'modelHash', 'runId', 'engineVersion', 'samplingMethod', 'taskId']) text(source[field]);
  if (!Number.isSafeInteger(source.seed) || !Number.isSafeInteger(source.completedTrials) || (source.completedTrials as number) < 1 || typeof source.finishedAt !== 'string' || Number.isNaN(Date.parse(source.finishedAt))) invalid('业务结果运行谱系无效。');
  entry.indicators.forEach((value, index) => {
    const item = object(value); const expected = context.indicators[index];
    if (item.id !== expected.id || item.forecastId !== expected.forecastId || item.unit !== expected.unit
      || hashModelDocument(target(item.target)) !== hashModelDocument(expected.target)) invalid('业务结果指标与发布映射不一致。');
    if (item.sampleCount !== source.completedTrials || !Number.isSafeInteger(item.attainedCount) || (item.attainedCount as number) < 0 || (item.attainedCount as number) > (item.sampleCount as number)
      || item.attainmentProbability !== (item.attainedCount as number) / (item.sampleCount as number)) invalid('业务结果达标比例无效。');
    for (const field of ['mean', 'p10', 'p50', 'p90']) finite(item[field]);
    if ((item.p10 as number) > (item.p50 as number) || (item.p50 as number) > (item.p90 as number)) invalid('业务结果分位数顺序无效。');
  });
  if (entry.joint !== undefined) {
    const joint = object(entry.joint);
    const counts = entry.indicators.map(i => object(i).attainedCount as number);
    const n = source.completedTrials as number;
    const lower = Math.max(0,counts.reduce((s,v)=>s+v,0)-(counts.length-1)*n);
    if (joint.sampleCount !== n || !Number.isSafeInteger(joint.attainedCount)
      || (joint.attainedCount as number) < lower || (joint.attainedCount as number) > Math.min(...counts)
      || joint.attainmentProbability !== (joint.attainedCount as number)/n) invalid('联合达标比例无效。');
  }
  return structuredClone(entry) as BusinessPrediction;
}
