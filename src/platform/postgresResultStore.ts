import { RISK_RESULT_VERSION, type RiskRun } from './riskGridContract';
import { PlatformDomainError } from './errors';
import {
  assertResultRecord,
  // Keep the result-version discriminator in the storage adapter so rows
  // round-trip as decision-table records instead of legacy simulations.
  isSameSimulationResultRecord,
  RESULT_CONTRACT_VERSION,
  type SimulationResultRecord,
  type SimulationResultStore,
  type TaskComputationResult,
} from './results';
import { DECISION_TABLE_RESULT_VERSION, type DecisionTableRunResult } from '../engine/decisionTable';
import { cloneSerializable } from './serialization';
import type { VersionedEntityReference } from './task';
import type { SqlQueryPort } from './postgresTaskQueue';

type ResultRow = {
  task_id: unknown;
  model_id: unknown;
  model_version: unknown;
  created_at: unknown;
  result_record: unknown;
};

/** PostgreSQL/openGauss result adapter. Result data is separate from task lifecycle records. */
export class PostgresSimulationResultStore implements SimulationResultStore {
  constructor(private readonly database: SqlQueryPort) {}

  async get(taskId: string): Promise<SimulationResultRecord | undefined> {
    assertTaskId(taskId);
    const result = await this.database.query<ResultRow>(`
      SELECT task_id, model_id, model_version, created_at, result_record
      FROM cbw_simulation_results
      WHERE task_id = $1
    `, [taskId]);
    return result.rows[0] ? mapResultRow(result.rows[0]) : undefined;
  }

  async put(record: SimulationResultRecord): Promise<SimulationResultRecord> {
    assertResultRecord(record);
    try {
      const inserted = await this.database.query<ResultRow>(`
        INSERT INTO cbw_simulation_results(
          task_id, model_id, model_version, created_at, result_record
        ) VALUES ($1, $2, $3, $4::timestamptz, $5::jsonb)
        ON CONFLICT (task_id) DO NOTHING
        RETURNING task_id, model_id, model_version, created_at, result_record
      `, [record.taskId, record.model.id, record.model.version, record.createdAt, JSON.stringify(record.result)]);
      if (inserted.rows[0]) return mapResultRow(inserted.rows[0]);
      const existing = await this.get(record.taskId);
      if (!existing) throw new PlatformDomainError('INVALID_TASK_INPUT', `任务“${record.taskId}”的计算结果写入后不可见。`);
      if (!isSameSimulationResultRecord(existing, record)) {
        throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${record.taskId}”已有不同计算结果。`);
      }
      return existing;
    } catch (error) {
      if (isUniqueViolation(error)) {
        const existing = await this.get(record.taskId);
        if (existing && isSameSimulationResultRecord(existing, record)) return existing;
        if (existing) {
          throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${record.taskId}”已有不同计算结果。`);
        }
      }
      throw error;
    }
  }

  async delete(taskId: string): Promise<boolean> {
    assertTaskId(taskId);
    const result = await this.database.query<{ task_id: unknown }>(`
      DELETE FROM cbw_simulation_results
      WHERE task_id = $1
      RETURNING task_id
    `, [taskId]);
    return result.rows.length > 0;
  }
}

function mapResultRow(row: ResultRow): SimulationResultRecord {
  const taskId = readText(row.task_id, 'task_id');
  const model: VersionedEntityReference = {
    id: readText(row.model_id, 'model_id'),
    version: readText(row.model_version, 'model_version'),
  };
  const createdAt = readTimestamp(row.created_at, 'created_at');
  const result = parseResult(row.result_record);
  const base = {
    contractVersion: RESULT_CONTRACT_VERSION,
    taskId,
    model,
    createdAt,
  };
  const record: SimulationResultRecord = result.resultVersion === RISK_RESULT_VERSION
    ? { ...base, computationKind: 'risk-grid', result: result as RiskRun }
    : result.resultVersion === '2d-1.0.0'
    ? { ...base, computationKind: 'two-dimensional-simulation', result: result as import('../engine/twoDimensional').TwoDimensionalSimulationResult }
    : result.resultVersion === 'bootstrap-1.0.0'
      ? { ...base, computationKind: 'bootstrap', result: result as import('../engine/bootstrap').BootstrapResult }
      : result.resultVersion === 'data-analysis-1.0.0'
        ? { ...base, computationKind: 'data-analysis', result: result as import('../engine/dataAnalysis').DataAnalysisResult }
        : result.resultVersion === 'tornado-1.0.0' || result.resultVersion === 'tornado-1.1.0'
          ? { ...base, computationKind: 'tornado', result: result as import('../engine/tornado').TornadoAnalysisResult }
    : result.resultVersion === 'distribution-fitting-1.0.0'
            ? { ...base, computationKind: 'distribution-fitting', result: result as import('../engine/fitting').DistributionFittingResult }
              : result.resultVersion === 'optimization-2.0.0'
                ? { ...base, computationKind: 'optimization', result: result as import('../engine/optimization').OptimizationResult }
              : result.resultVersion === '1.0.0' && isPredictorResult(result)
                ? { ...base, computationKind: 'predictor', result: result as import('../engine/timeSeries').PredictorResult }
                : result.resultVersion === DECISION_TABLE_RESULT_VERSION
                  ? { ...base, computationKind: 'decision-table', result: result as DecisionTableRunResult }
    : { ...base, result: result as import('../engine/types').SimulationResult };
  assertResultRecord(record);
  return cloneSerializable(record);
}

function isPredictorResult(value: TaskComputationResult): boolean {
  if (!value || typeof value !== 'object' || !('definition' in value) || !('forecasts' in value) || !('selectedMethod' in value)) return false;
  const candidate = value as unknown as { selectedMethod?: unknown; definition?: unknown };
  return candidate.selectedMethod === 'multiple-linear-regression'
    ? Boolean(candidate.definition && typeof candidate.definition === 'object' && 'dependent' in candidate.definition)
    : Boolean(candidate.definition && typeof candidate.definition === 'object' && 'values' in candidate.definition);
}

function parseResult(value: unknown): TaskComputationResult {
  let parsed = value;
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value); } catch { throw new PlatformDomainError('INVALID_TASK_INPUT', '数据库字段 result_record 不是有效 JSON。'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '数据库字段 result_record 必须是 JSON 对象。');
  }
  return cloneSerializable(parsed as TaskComputationResult);
}

function assertTaskId(value: string): void {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', '结果 taskId 不能为空。');
}

function readText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 不能为空。`);
  return value;
}

function readTimestamp(value: unknown, field: string): string {
  const timestamp = value instanceof Date ? value.toISOString() : value;
  if (typeof timestamp !== 'string' || Number.isNaN(Date.parse(timestamp))) throw new PlatformDomainError('INVALID_TASK_INPUT', `数据库字段 ${field} 必须是有效时间戳。`);
  return new Date(timestamp).toISOString();
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === '23505');
}
