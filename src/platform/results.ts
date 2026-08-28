import type { SimulationResult } from '../engine/types';
import { PlatformDomainError } from './errors';
import { cloneSerializable } from './serialization';
import type { IsoTimestamp, TaskId, VersionedEntityReference } from './task';

export const RESULT_CONTRACT_VERSION = 'v1' as const;

export type SimulationResultRecord = {
  contractVersion: typeof RESULT_CONTRACT_VERSION;
  taskId: TaskId;
  model: VersionedEntityReference;
  createdAt: IsoTimestamp;
  result: SimulationResult;
};

export interface SimulationResultStore {
  get(taskId: TaskId): Promise<SimulationResultRecord | undefined>;
  put(record: SimulationResultRecord): Promise<SimulationResultRecord>;
  delete(taskId: TaskId): Promise<boolean>;
}

/**
 * A replay is valid only when the task and pinned model identity, as well as
 * the result payload, are unchanged. `createdAt` is intentionally excluded:
 * a worker retry may legitimately stage the same result at a later time.
 */
export function isSameSimulationResultRecord(
  left: SimulationResultRecord,
  right: SimulationResultRecord,
): boolean {
  return left.taskId === right.taskId
    && left.model.id === right.model.id
    && left.model.version === right.model.version
    && JSON.stringify(left.result) === JSON.stringify(right.result);
}

/** Process-local result store used for development and single-node deployments. */
export class InMemorySimulationResultStore implements SimulationResultStore {
  private readonly records = new Map<TaskId, SimulationResultRecord>();

  async get(taskId: TaskId): Promise<SimulationResultRecord | undefined> {
    assertTaskId(taskId);
    const record = this.records.get(taskId);
    return record === undefined ? undefined : cloneResultRecord(record);
  }

  async put(record: SimulationResultRecord): Promise<SimulationResultRecord> {
    assertResultRecord(record);
    const existing = this.records.get(record.taskId);
    if (existing) {
      if (!isSameSimulationResultRecord(existing, record)) {
        throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${record.taskId}”已有不同计算结果。`);
      }
      return cloneResultRecord(existing);
    }
    const stored = cloneResultRecord(record);
    this.records.set(record.taskId, stored);
    return cloneResultRecord(stored);
  }

  async delete(taskId: TaskId): Promise<boolean> {
    assertTaskId(taskId);
    return this.records.delete(taskId);
  }
}

export function assertResultRecord(record: SimulationResultRecord): void {
  if (!record || typeof record !== 'object' || record.contractVersion !== RESULT_CONTRACT_VERSION) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果记录合同版本无效。');
  }
  assertTaskId(record.taskId);
  if (!record.model || typeof record.model.id !== 'string' || !record.model.id.trim() || typeof record.model.version !== 'string' || !record.model.version.trim()) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果必须引用有效模型版本。');
  }
  if (typeof record.createdAt !== 'string' || Number.isNaN(Date.parse(record.createdAt))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果 createdAt 必须是有效 ISO 时间戳。');
  }
  assertSimulationResultTrialIndexes(record.result);
  try {
    cloneSerializable(stripUndefined(record.result));
  } catch {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果必须是可安全 JSON 序列化的数据。');
  }
}

/**
 * Validates explicit global trial mappings while keeping legacy results that
 * omit the optional field readable. A result with any explicit mapping must
 * provide the same mapping for every assumption and forecast series.
 */
export function assertSimulationResultTrialIndexes(result: SimulationResult): void {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果必须是 JSON 对象。');
  }

  const series = [
    ...readResultSeries(result.assumptions, 'assumptions'),
    ...readResultSeries(result.forecasts, 'forecasts'),
  ];
  const mapped = series.filter((entry) => entry.series?.trialIndexes !== undefined);
  if (!mapped.length) return;

  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 0) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果 requestedTrials 必须是非负安全整数，才能校验全局试验索引。');
  }
  if (mapped.length !== series.length) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果的全局试验索引必须在所有假设和预测序列中保持一致。');
  }

  let expected: number[] | undefined;
  for (const entry of mapped) {
    const indexes = entry.series?.trialIndexes;
    if (!Array.isArray(indexes)) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 必须是数组。`);
    }
    const values = entry.series?.values;
    if (!Array.isArray(values) || indexes.length !== values.length) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 长度必须与 values 一致。`);
    }
    for (let position = 0; position < indexes.length; position += 1) {
      const index = indexes[position];
      if (!Number.isSafeInteger(index) || index < 0 || index >= result.requestedTrials) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 必须是 [0, requestedTrials) 范围内的安全整数。`);
      }
      if (position > 0 && index <= indexes[position - 1]!) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 必须严格递增且不能重复。`);
      }
    }
    if (expected === undefined) {
      expected = [...indexes];
    } else if (expected.length !== indexes.length || expected.some((index, position) => index !== indexes[position])) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果的假设和预测序列必须使用相同的全局试验索引。');
    }
  }
}

function assertTaskId(taskId: TaskId): void {
  if (typeof taskId !== 'string' || !taskId.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', '结果 taskId 不能为空。');
}

function cloneResultRecord(record: SimulationResultRecord): SimulationResultRecord {
  return cloneSerializable(stripUndefined(record)) as SimulationResultRecord;
}

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => entry === undefined ? null : stripUndefined(entry));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => entry === undefined ? [] : [[key, stripUndefined(entry)]]));
  }
  return value;
}

type ResultSeriesEntry = {
  field: string;
  series?: Record<string, unknown>;
};

function readResultSeries(value: unknown, category: string): ResultSeriesEntry[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).map(([id, series]) => ({
    field: `${category}.${id}`,
    series: series && typeof series === 'object' && !Array.isArray(series)
      ? series as Record<string, unknown>
      : undefined,
  }));
}
