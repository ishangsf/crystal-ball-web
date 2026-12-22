import { gridBudget } from '../engine/riskGrid';
import type { RiskRequest } from './riskGridContract';
import type { TaskAuditAction, TaskAuditEvent } from './audit';
import { assertResultRecord, type SimulationResultRecord } from './results';
import { PlatformDomainError, type PlatformDomainErrorCode } from './errors';
import type { RetryTaskCommand, TaskQuery } from './inMemoryTaskRepository';
import { cloneSerializable, isJsonValue, type JsonObject } from './serialization';
import type { PercentileDirection, SamplingMethod, SensitivityResult, SimulationRunConfiguration } from '../engine/types';
import { validHypergeometricOption, type HypergeometricDesign } from '../engine/hypergeometric';
import { validBinomialFitOption, SUPPORTED_FIT_DISTRIBUTIONS, type SupportedFitDistribution, type DistributionFittingOrientation } from '../engine/fitting';
import { MAX_INNER_TRIALS, MAX_OUTER_TRIALS, MAX_TOTAL_TRIALS } from '../engine/twoDimensional';
import { MAXIMUM_BOOTSTRAP_RESAMPLES, MAXIMUM_BOOTSTRAP_SAMPLE_SIZE, MAXIMUM_BOOTSTRAP_TOTAL_DRAWS } from '../engine/bootstrap';
import type { ScenarioAnalysisResult, ScenarioCondition, ScenarioDefinition, ScenarioOperator } from '../engine/scenarios';
import { validateOptimizationDefinition, type AdaptiveOptimizationDefinition, type OptimizationDefinition } from '../engine/optimization';
import { PREDICTOR_AUTO_WORK_UNITS, type ArimaOrder, type ArimaParameterSet, type SeasonalArimaOrder } from '../engine/timeSeries';
import { validateDefinition as validateDecisionTableDefinition, type DecisionTableDefinition } from '../engine/decisionTable';
import { excelColumnNumber, parseCellRange } from '../model/rangeData';
import {
  assertValidTaskCancellationInput,
  assertValidTaskCreateInput,
  type IsoTimestamp,
  type SimulationTask,
  type TaskCancellationInput,
  type TaskCreateInput,
  type TaskStatus,
  type VersionedEntityReference,
} from './task';

/** Version marker carried by every transport DTO in this module. */
export const PLATFORM_HTTP_API_VERSION = 'v1' as const;
export type PlatformHttpApiVersion = typeof PLATFORM_HTTP_API_VERSION;

export type VersionedApiRequest = {
  apiVersion: PlatformHttpApiVersion;
};

/** Result-affecting sampling options accepted in task metadata. */
export type TaskSamplingMetadata = {
  method?: SamplingMethod;
  percentileDirection?: PercentileDirection;
  useSameRandomNumbers?: boolean;
  stopOnError?: boolean;
};

export type BootstrapTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'bootstrap';
  sourceTaskId: string;
  sourceKind: 'forecast' | 'assumption';
  sourceId: string;
  requestedResamples: number;
  sampleSize: number;
  seed: number;
  statistic: 'mean' | 'median' | 'standard-deviation' | 'percentile';
  percentile?: number;
  confidenceLevel: number;
  method: 'percentile';
};

export type DataAnalysisTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'data-analysis';
  sourceWorkbookId: string;
  sourceWorkbookName: string;
  sheet: string;
  range: string;
  sourceHash: string;
  hasHeader: boolean;
  binCount: number;
  outlierFenceMultiplier: number;
};

export type TornadoTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'tornado';
  sourceTaskId: string;
  targetForecastId: string;
  lowPercentile: number;
  highPercentile: number;
};

export type DistributionFittingTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'distribution-fitting';
  sourceWorkbookId: string;
  sourceWorkbookName: string;
  sheet: string;
  range: string;
  orientation: DistributionFittingOrientation;
  hasHeader: boolean;
  sourceHash: string;
  candidates: SupportedFitDistribution[];
  excludeOutliers: boolean;
  binomialTrials?: number;
  hypergeometric?: HypergeometricDesign;
  confidenceLevel: number;
};

export type OptimizationTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'optimization';
  algorithm: 'deterministic-grid' | 'deterministic-adaptive';
  maximumEvaluations: number;
  definition: OptimizationDefinition | AdaptiveOptimizationDefinition;
};

export type DecisionTableTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'decision-table';
  definition: DecisionTableDefinition;
  maximumCombinations: number;
};

export type PredictorSourceIdentity = {
  workbookId: string;
  workbookName: string;
  sheet: string;
  range: string;
  sourceHash: string;
};
export type PredictorPeriodIdentity =
  | { kind: 'none' }
  | { kind: 'range'; sheet: string; range: string; sourceHash: string };
export type PredictorParameterMode<T> = { source: 'estimated' } | { source: 'fixed'; parameters: T };
export type PredictorTimeSeriesMethodConfig =
  | { method: 'auto'; seasonLength?: number }
  | { method: 'naive' }
  | { method: 'moving-average'; movingWindow: number }
  | { method: 'linear-trend' }
  | { method: 'holt'; parameters: PredictorParameterMode<{ alpha: number; beta: number }> }
  | { method: 'seasonal-naive'; seasonLength: number }
  | { method: 'arima'; order: Omit<ArimaOrder, 'parameters'>; parameters: PredictorParameterMode<ArimaParameterSet> }
  | { method: 'seasonal-arima'; order: Omit<SeasonalArimaOrder, 'parameters'>; parameters: PredictorParameterMode<ArimaParameterSet> }
  | { method: 'single-exponential' }
  | { method: 'double-moving-average'; movingWindow: number }
  | { method: 'holt-winters-additive'; seasonLength: number }
  | { method: 'holt-winters-multiplicative'; seasonLength: number }
  | { method: 'damped-trend' };
export type PredictorTimeSeriesTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'predictor';
  mode: 'time-series';
  source: PredictorSourceIdentity;
  valueColumn: string;
  period: PredictorPeriodIdentity;
  seriesId: string;
  seriesName: string;
  unit?: string;
  horizon: number;
  confidenceLevel: number;
  specification: PredictorTimeSeriesMethodConfig;
};
export type PredictorRegressionTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'predictor';
  mode: 'regression';
  source: PredictorSourceIdentity;
  hasHeader: true;
  periodColumn: string | null;
  dependentColumn: string;
  predictorColumns: Array<{ column: string; id: string; name: string; forecast: PredictorTimeSeriesMethodConfig }>;
  includeIntercept: boolean;
  horizon: number;
  confidenceLevel: number;
  period: PredictorPeriodIdentity;
};
/** Broad transport shape retained for existing callers; parser returns a
 * normalized discriminated value after runtime exact-key validation. */
export type PredictorTaskComputationMetadata = {
  apiVersion: PlatformHttpApiVersion;
  kind: 'predictor';
  mode: 'time-series' | 'regression';
  source: PredictorSourceIdentity;
  valueColumn?: string;
  period?: PredictorPeriodIdentity;
  seriesId?: string;
  seriesName?: string;
  unit?: string;
  horizon?: number;
  confidenceLevel?: number;
  specification?: PredictorTimeSeriesMethodConfig;
  hasHeader?: true;
  periodColumn?: string | null;
  dependentColumn?: string;
  predictorColumns?: Array<{ column: string; id: string; name: string; forecast: PredictorTimeSeriesMethodConfig }>;
  includeIntercept?: boolean;
};

export type TaskComputationMetadata =
  | { apiVersion: PlatformHttpApiVersion; kind: 'simulation' }
  | {
      apiVersion: PlatformHttpApiVersion;
      kind: 'two-dimensional-simulation';
      outerTrials: number;
      innerTrials: number;
      seed: number;
      uncertaintyAssumptionIds: string[];
      variabilityAssumptionIds: string[];
      stopOnError: boolean;
    }
  | BootstrapTaskComputationMetadata
  | DataAnalysisTaskComputationMetadata
  | TornadoTaskComputationMetadata
  | DistributionFittingTaskComputationMetadata
  | OptimizationTaskComputationMetadata
  | DecisionTableTaskComputationMetadata
  | ({ apiVersion: PlatformHttpApiVersion; kind: 'risk-grid' } & RiskRequest)
  | PredictorTaskComputationMetadata;

/** HTTP body for creating a task. Authentication is intentionally out-of-band. */
export type TaskCreateRequestDto = VersionedApiRequest & TaskCreateInput;

/** HTTP body for cancelling the task identified by the request path. */
export type TaskCancelRequestDto = VersionedApiRequest & Omit<TaskCancellationInput, 'requestedBy'>;

/** HTTP body for retrying the task identified by the request path. */
export type TaskRetryRequestDto = VersionedApiRequest & Omit<RetryTaskCommand, 'actor'>;

/** Response returned by a task-detail query. Audit data is optional by endpoint policy. */
export type TaskQueryResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  task: SimulationTask;
  auditTrail?: TaskAuditEvent[];
};

export type TaskListQueryDto = TaskQuery;

export type TaskListResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  tasks: SimulationTask[];
};

export type TaskResultResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  result: SimulationResultRecord;
};

/** HTTP body for analyzing one persisted, succeeded simulation result. */
export type TaskScenarioRequestDto = VersionedApiRequest & {
  definition: ScenarioDefinition;
};

/** A scenario analysis is derived from an existing run and never creates a new task or run id. */
export type TaskScenarioResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  scenario: ScenarioAnalysisResult;
};

/** HTTP body for deriving sensitivities from one persisted successful run. */
export type TaskSensitivityRequestDto = VersionedApiRequest & {
  targetForecastId: string;
};

export type TaskSensitivitySourceLineageDto = {
  runId: string;
  modelHash: string;
  resultVersion: string;
  createdAt: string;
  engineVersion: string;
  runConfiguration: SimulationRunConfiguration;
  completedTrials: number;
  targetForecastId: string;
};

/** Sensitivity analysis reuses an existing run and never creates a new run identity. */
export type TaskSensitivityResponseDto = {
  apiVersion: PlatformHttpApiVersion;
  source: TaskSensitivitySourceLineageDto;
  results: SensitivityResult[];
};

export type TaskProgressSnapshotDto = Pick<
  SimulationTask,
  'id' | 'lineage' | 'requestedTrials' | 'completedTrials' | 'errorCount'
> & {
  status: TaskStatus;
};

/** SSE/WebSocket-neutral progress DTO derived from an appended progress audit event. */
export type TaskProgressEventDto = {
  apiVersion: PlatformHttpApiVersion;
  eventType: 'task.progress';
  eventId: string;
  occurredAt: IsoTimestamp;
  task: TaskProgressSnapshotDto;
};

export type TaskSnapshotEventDto = {
  apiVersion: PlatformHttpApiVersion;
  eventType: 'task.snapshot';
  eventId: string;
  occurredAt: IsoTimestamp;
  cause: TaskAuditAction;
  task: TaskProgressSnapshotDto;
};

export type TaskStreamEventDto = TaskProgressEventDto | TaskSnapshotEventDto;

export type ApiFieldErrorCode = '字段必填' | '字段类型错误' | '字段格式错误' | '字段范围错误' | '版本不支持';

/** Field-level errors are Chinese-ready and safe to display directly in a UI. */
export type ApiFieldError = {
  field: string;
  code: ApiFieldErrorCode;
  message: string;
};

export type PlatformApiErrorCode =
  | PlatformDomainErrorCode
  | 'UNSUPPORTED_API_VERSION'
  | 'REQUEST_VALIDATION_FAILED'
  | 'INVALID_PROGRESS_EVENT'
  | 'INTERNAL_CONTRACT_ERROR';

export type ChineseApiErrorCode =
  | '任务输入无效'
  | '任务进度无效'
  | '任务状态迁移无效'
  | '任务不存在'
  | '任务已存在'
  | '任务不允许重试'
  | '审计事件无效'
  | '审计事件重复'
  | '审计查询无效'
  | '标识生成失败'
  | '权限不足'
  | '队列输入无效'
  | '队列任务不存在'
  | '队列租约不匹配'
  | '队列租约已过期'
  | '队列任务状态无效'
  | 'API版本不支持'
  | '请求字段校验失败'
  | '任务进度事件无效'
  | '平台合同错误';

export type ApiErrorEnvelope = {
  apiVersion: PlatformHttpApiVersion;
  error: {
    code: PlatformApiErrorCode;
    chineseCode: ChineseApiErrorCode;
    message: string;
    fieldErrors?: ApiFieldError[];
  };
};

export type ApiValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ApiErrorEnvelope };

const API_ERROR_DETAILS: Readonly<Record<PlatformApiErrorCode, { chineseCode: ChineseApiErrorCode; message: string }>> = {
  INVALID_TASK_INPUT: { chineseCode: '任务输入无效', message: '任务输入无效。' },
  INVALID_TASK_PROGRESS: { chineseCode: '任务进度无效', message: '任务进度无效。' },
  INVALID_TASK_TRANSITION: { chineseCode: '任务状态迁移无效', message: '任务状态迁移无效。' },
  TASK_NOT_FOUND: { chineseCode: '任务不存在', message: '未找到指定任务。' },
  TASK_ALREADY_EXISTS: { chineseCode: '任务已存在', message: '任务标识已存在。' },
  RETRY_NOT_ALLOWED: { chineseCode: '任务不允许重试', message: '当前任务状态不允许重试。' },
  INVALID_AUDIT_EVENT: { chineseCode: '审计事件无效', message: '审计事件无效。' },
  DUPLICATE_AUDIT_EVENT: { chineseCode: '审计事件重复', message: '审计事件标识重复。' },
  INVALID_AUDIT_QUERY: { chineseCode: '审计查询无效', message: '审计查询参数无效。' },
  IDENTIFIER_GENERATION_FAILED: { chineseCode: '标识生成失败', message: '无法生成唯一标识。' },
  PERMISSION_DENIED: { chineseCode: '权限不足', message: '当前身份没有执行该操作的权限。' },
  INVALID_QUEUE_INPUT: { chineseCode: '队列输入无效', message: '队列输入无效。' },
  QUEUE_JOB_NOT_FOUND: { chineseCode: '队列任务不存在', message: '未找到指定队列任务。' },
  QUEUE_LEASE_MISMATCH: { chineseCode: '队列租约不匹配', message: '队列租约与当前任务不匹配。' },
  QUEUE_LEASE_EXPIRED: { chineseCode: '队列租约已过期', message: '队列租约已过期。' },
  INVALID_QUEUE_JOB_STATE: { chineseCode: '队列任务状态无效', message: '队列任务状态不允许该操作。' },
  UNSUPPORTED_API_VERSION: { chineseCode: 'API版本不支持', message: '不支持该 API 版本。' },
  REQUEST_VALIDATION_FAILED: { chineseCode: '请求字段校验失败', message: '请求字段校验失败。' },
  INVALID_PROGRESS_EVENT: { chineseCode: '任务进度事件无效', message: '任务进度事件与任务记录不匹配。' },
  INTERNAL_CONTRACT_ERROR: { chineseCode: '平台合同错误', message: '平台合同处理失败。' },
};

export function createApiErrorEnvelope(
  code: PlatformApiErrorCode,
  options: { message?: string; fieldErrors?: readonly ApiFieldError[] } = {},
): ApiErrorEnvelope {
  const detail = API_ERROR_DETAILS[code];
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    error: {
      code,
      chineseCode: detail.chineseCode,
      message: options.message ?? detail.message,
      ...(options.fieldErrors?.length ? { fieldErrors: cloneSerializable([...options.fieldErrors]) } : {}),
    },
  };
}

/** Converts a domain error into the common API envelope without leaking unknown errors. */
export function toApiErrorEnvelope(error: unknown): ApiErrorEnvelope {
  if (error instanceof PlatformDomainError) {
    return createApiErrorEnvelope(error.code, { message: error.message });
  }
  return createApiErrorEnvelope('INTERNAL_CONTRACT_ERROR');
}

/**
 * Parses the task sampling contract for both HTTP validation and the worker.
 * Unknown fields and invalid values fail closed so a task cannot run with
 * options that the result lineage does not describe.
 */
export function parseTaskSamplingMetadata(value: unknown): TaskSamplingMetadata {
  const errors: ApiFieldError[] = [];
  validateTaskSamplingMetadata(value, 'metadata.sampling', errors);
  if (errors.length) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', errors.map((error) => error.message).join('\n'));
  }
  if (value === undefined) return {};
  const sampling = value as Record<string, unknown>;
  return {
    ...(sampling.method === undefined ? {} : { method: sampling.method as SamplingMethod }),
    ...(sampling.percentileDirection === undefined ? {} : { percentileDirection: sampling.percentileDirection as PercentileDirection }),
    ...(sampling.useSameRandomNumbers === undefined ? {} : { useSameRandomNumbers: sampling.useSameRandomNumbers as boolean }),
    ...(sampling.stopOnError === undefined ? {} : { stopOnError: sampling.stopOnError as boolean }),
  };
}

export function parseTaskComputationMetadata(
  value: unknown,
  task: Pick<TaskCreateInput, 'requestedTrials' | 'randomSeed'>,
): TaskComputationMetadata {
  if (value === undefined) return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'simulation' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'metadata.computation 必须是对象。');
  const record = value as Record<string, unknown>;
  if (record.apiVersion !== PLATFORM_HTTP_API_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', 'metadata.computation 仅支持 API 版本 v1。');
  if (record.kind === 'simulation') {
    assertExactComputationKeys(record, ['apiVersion', 'kind']);
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'simulation' };
  }
  if (record.kind === 'bootstrap') {
    const keys = ['apiVersion', 'kind', 'sourceTaskId', 'sourceKind', 'sourceId', 'requestedResamples', 'sampleSize', 'seed', 'statistic', 'confidenceLevel', 'method'];
    const hasPercentile = Object.prototype.hasOwnProperty.call(record, 'percentile');
    assertExactComputationKeys(record, hasPercentile ? [...keys, 'percentile'] : keys);
    const sourceTaskId = requireComputationText(record.sourceTaskId, 'sourceTaskId');
    const sourceKind = record.sourceKind;
    if (sourceKind !== 'forecast' && sourceKind !== 'assumption') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap sourceKind 无效。');
    const sourceId = requireComputationText(record.sourceId, 'sourceId');
    const requestedResamples = requirePositiveSafeComputationInteger(record.requestedResamples, 'requestedResamples');
    if (requestedResamples < 2 || requestedResamples > MAXIMUM_BOOTSTRAP_RESAMPLES) throw new PlatformDomainError('INVALID_TASK_INPUT', `Bootstrap requestedResamples 必须在 2 到 ${MAXIMUM_BOOTSTRAP_RESAMPLES} 之间。`);
    if (requestedResamples !== task.requestedTrials) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap requestedResamples 必须等于任务 requestedTrials。');
    const sampleSize = requirePositiveSafeComputationInteger(record.sampleSize, 'sampleSize');
    if (sampleSize > MAXIMUM_BOOTSTRAP_SAMPLE_SIZE || !Number.isSafeInteger(requestedResamples * sampleSize) || requestedResamples * sampleSize > MAXIMUM_BOOTSTRAP_TOTAL_DRAWS) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 抽样规模超过服务端资源上限。');
    const seed = requireSafeComputationInteger(record.seed, 'seed');
    if (seed !== task.randomSeed) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap seed 必须等于任务 randomSeed。');
    const statistics = ['mean', 'median', 'standard-deviation', 'percentile'] as const;
    if (!statistics.includes(record.statistic as typeof statistics[number])) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap statistic 无效。');
    if (!Number.isFinite(record.confidenceLevel) || (record.confidenceLevel as number) <= 0 || (record.confidenceLevel as number) >= 1) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap confidenceLevel 必须是 0 与 1 之间的有限数值。');
    if (record.method !== 'percentile') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap method 仅支持 percentile。');
    if (record.statistic === 'percentile' && (!hasPercentile || !Number.isFinite(record.percentile) || (record.percentile as number) < 0 || (record.percentile as number) > 1)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap percentile 必须是 0 到 1 之间的有限数值。');
    if (record.statistic !== 'percentile' && hasPercentile) throw new PlatformDomainError('INVALID_TASK_INPUT', '非百分位 Bootstrap 不得提供 percentile。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'bootstrap', sourceTaskId, sourceKind, sourceId, requestedResamples, sampleSize, seed, statistic: record.statistic as BootstrapTaskComputationMetadata['statistic'], confidenceLevel: record.confidenceLevel as number, method: 'percentile', ...(hasPercentile ? { percentile: record.percentile as number } : {}) };
  }
  if (record.kind === 'data-analysis') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'sourceWorkbookId', 'sourceWorkbookName', 'sheet', 'range', 'sourceHash', 'hasHeader', 'binCount', 'outlierFenceMultiplier']);
    const sourceWorkbookId = requireComputationText(record.sourceWorkbookId, 'sourceWorkbookId');
    const sourceWorkbookName = requireComputationText(record.sourceWorkbookName, 'sourceWorkbookName');
    const sheet = requireComputationText(record.sheet, 'sheet');
    const range = requireComputationText(record.range, 'range');
    const sourceHash = requireComputationText(record.sourceHash, 'sourceHash');
    if (!/^fnv1a64:[0-9a-f]{16}$/i.test(sourceHash)) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析 sourceHash 格式无效。');
    if (typeof record.hasHeader !== 'boolean') throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析 hasHeader 必须是布尔值。');
    const binCount = requirePositiveSafeComputationInteger(record.binCount, 'binCount');
    if (binCount > 200) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析 binCount 不能超过 200。');
    if (!Number.isFinite(record.outlierFenceMultiplier) || (record.outlierFenceMultiplier as number) <= 0 || (record.outlierFenceMultiplier as number) > 100) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析 outlierFenceMultiplier 必须在 0 与 100 之间。');
    if (task.requestedTrials !== 1 || task.randomSeed !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析任务必须使用 requestedTrials=1 且 randomSeed=0。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'data-analysis', sourceWorkbookId, sourceWorkbookName, sheet, range, sourceHash, hasHeader: record.hasHeader, binCount, outlierFenceMultiplier: record.outlierFenceMultiplier as number };
  }
  if (record.kind === 'tornado') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'sourceTaskId', 'targetForecastId', 'lowPercentile', 'highPercentile']);
    const sourceTaskId = requireComputationText(record.sourceTaskId, 'sourceTaskId');
    const targetForecastId = requireComputationText(record.targetForecastId, 'targetForecastId');
    const lowPercentile = record.lowPercentile;
    const highPercentile = record.highPercentile;
    if (!Number.isFinite(lowPercentile) || !Number.isFinite(highPercentile) || (lowPercentile as number) < 0 || (lowPercentile as number) >= (highPercentile as number) || (highPercentile as number) > 1) throw new PlatformDomainError('INVALID_TASK_INPUT', '龙卷风 lowPercentile/highPercentile 必须满足 0 ≤ low < high ≤ 1。');
    if (task.randomSeed !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '龙卷风任务 randomSeed 必须为确定性哨兵 0。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'tornado', sourceTaskId, targetForecastId, lowPercentile: lowPercentile as number, highPercentile: highPercentile as number };
  }
  if (record.kind === 'distribution-fitting') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'sourceWorkbookId', 'sourceWorkbookName', 'sheet', 'range', 'orientation', 'hasHeader', 'sourceHash', 'candidates', ...('hypergeometric' in record ? ['hypergeometric'] : []), ...('binomialTrials' in record ? ['binomialTrials'] : []), 'excludeOutliers', 'confidenceLevel']);
    const sourceWorkbookId = requireComputationText(record.sourceWorkbookId, 'sourceWorkbookId');
    const sourceWorkbookName = requireComputationText(record.sourceWorkbookName, 'sourceWorkbookName');
    const sheet = requireComputationText(record.sheet, 'sheet');
    const range = requireComputationText(record.range, 'range');
    const sourceHash = requireComputationText(record.sourceHash, 'sourceHash');
    if (!/^fnv1a64:[0-9a-f]{16}$/i.test(sourceHash)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 sourceHash 格式无效。');
    if (record.orientation !== '行' && record.orientation !== '列') throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 orientation 只能是“行”或“列”。');
    if (typeof record.hasHeader !== 'boolean' || typeof record.excludeOutliers !== 'boolean') throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 hasHeader/excludeOutliers 必须是布尔值。');
    if (!Array.isArray(record.candidates) || !record.candidates.length || record.candidates.some((candidate) => !(SUPPORTED_FIT_DISTRIBUTIONS as readonly string[]).includes(candidate as string)) || new Set(record.candidates).size !== record.candidates.length) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 candidates 必须是非空且不重复的受支持候选。');
    if (!validHypergeometricOption(record.candidates, record.hypergeometric)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 hypergeometric 缺失、越界或与候选不符。');
    if (!validBinomialFitOption(record.candidates, record.binomialTrials)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 binomialTrials 缺失、越界或与候选不符。');
    if (!Number.isFinite(record.confidenceLevel) || (record.confidenceLevel as number) <= 0 || (record.confidenceLevel as number) >= 1) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合 confidenceLevel 必须是 0 与 1 之间的有限数值。');
    if (task.randomSeed !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合任务 randomSeed 必须为 0。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'distribution-fitting', sourceWorkbookId, sourceWorkbookName, sheet, range, orientation: record.orientation, hasHeader: record.hasHeader, sourceHash, candidates: [...record.candidates] as SupportedFitDistribution[], ...(record.binomialTrials === undefined ? {} : { binomialTrials: record.binomialTrials as number }), ...(record.hypergeometric === undefined ? {} : { hypergeometric: record.hypergeometric as HypergeometricDesign }), excludeOutliers: record.excludeOutliers, confidenceLevel: record.confidenceLevel as number };
  }
  if (record.kind === 'predictor') return parsePredictorComputation(record, task);
  if (record.kind === 'risk-grid') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'inputHash', 'config']);
    const inputHash = requireComputationText(record.inputHash, 'inputHash');
    if (!/^fnv1a64:[0-9a-f]{16}$/.test(inputHash)) throw new PlatformDomainError('INVALID_TASK_INPUT', '随机决策输入哈希无效。');
    const raw = record.config as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new PlatformDomainError('INVALID_TASK_INPUT', '随机决策配置无效。');
    assertExactComputationKeys(raw, ['definition', 'trials', 'seed', 'reviewSeed', 'objective', 'direction', 'events', 'minimumAttainment']);
    if (!Array.isArray(raw.events)) throw new PlatformDomainError('INVALID_TASK_INPUT', '联合达标条件必须为数组。');
    for (const event of raw.events) {
      if (!event || typeof event !== 'object' || Array.isArray(event)) throw new PlatformDomainError('INVALID_TASK_INPUT', '达标条件无效。');
      assertExactComputationKeys(event, ['forecastId', 'operator', 'threshold']);
    }
    const config = { ...raw, definition: parseDecisionTableDefinition(raw.definition) } as RiskRequest['config'];
    try {
      const budget = gridBudget(config);
      if (budget.totalTrials !== task.requestedTrials || config.seed !== task.randomSeed) throw new Error('随机决策种子或含复核的试验总数与任务不符。');
    } catch (error) { throw new PlatformDomainError('INVALID_TASK_INPUT', (error as Error).message); }
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'risk-grid', inputHash, config };
  }
  if (record.kind === 'decision-table') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'definition', 'maximumCombinations']);
    if (task.randomSeed !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表任务 randomSeed 必须为 0。');
    const maximumCombinations = requirePositiveSafeComputationInteger(record.maximumCombinations, 'maximumCombinations');
    const definition = parseDecisionTableDefinition(record.definition);
    const totalCombinations = countDecisionTableCombinations(definition);
    const effectiveMaximum = Math.min(maximumCombinations, 10_000);
    if (totalCombinations > effectiveMaximum) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表组合数为 ${totalCombinations.toLocaleString('zh-CN')}，超过上限 ${effectiveMaximum.toLocaleString('zh-CN')}。`);
    if (totalCombinations !== task.requestedTrials) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 requestedTrials 必须等于全部离散组合数。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'decision-table', definition, maximumCombinations };
  }
  if (record.kind === 'optimization') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'algorithm', 'maximumEvaluations', 'definition']);
    if (record.algorithm !== 'deterministic-grid' && record.algorithm !== 'deterministic-adaptive') throw new PlatformDomainError('INVALID_TASK_INPUT', '优化 algorithm 无效。');
    if (!Number.isSafeInteger(record.maximumEvaluations) || (record.maximumEvaluations as number) < 1) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化 maximumEvaluations 必须是大于 0 的安全整数。');
    const maximumEvaluations = record.maximumEvaluations as number;
    if (maximumEvaluations > 1_000_000) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化 maximumEvaluations 不能超过 1,000,000。');
    if (task.randomSeed !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化任务 randomSeed 必须为 0。');
    if (!record.definition || typeof record.definition !== 'object' || Array.isArray(record.definition)) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化 definition 必须是对象。');
    let definition: OptimizationDefinition;
    try { definition = parseOptimizationDefinition(record.definition, record.algorithm); }
    catch (error) { throw new PlatformDomainError('INVALID_TASK_INPUT', error instanceof Error ? error.message : '优化 definition 无效。'); }
    const searchSpace = record.algorithm === 'deterministic-grid' ? countOptimizationGridCombinations(definition) : maximumEvaluations;
    if (record.algorithm === 'deterministic-grid' && searchSpace !== task.requestedTrials) throw new PlatformDomainError('INVALID_TASK_INPUT', 'deterministic-grid requestedTrials 必须等于完整离散搜索空间大小。');
    if (record.algorithm === 'deterministic-adaptive' && task.requestedTrials !== maximumEvaluations) throw new PlatformDomainError('INVALID_TASK_INPUT', 'deterministic-adaptive requestedTrials 必须等于 maximumEvaluations。');
    if (searchSpace > maximumEvaluations) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化搜索空间超过 maximumEvaluations。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'optimization', algorithm: record.algorithm, maximumEvaluations, definition };
  }
  if (record.kind !== 'two-dimensional-simulation') throw new PlatformDomainError('INVALID_TASK_INPUT', 'metadata.computation.kind 无效。');
  assertExactComputationKeys(record, ['apiVersion', 'kind', 'outerTrials', 'innerTrials', 'seed', 'uncertaintyAssumptionIds', 'variabilityAssumptionIds', 'stopOnError']);
  const outerTrials = requirePositiveSafeComputationInteger(record.outerTrials, 'outerTrials');
  const innerTrials = requirePositiveSafeComputationInteger(record.innerTrials, 'innerTrials');
  const product = outerTrials * innerTrials;
  if (!Number.isSafeInteger(product) || product !== task.requestedTrials) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真 outerTrials × innerTrials 必须等于 requestedTrials。');
  if (outerTrials > MAX_OUTER_TRIALS || innerTrials > MAX_INNER_TRIALS || product > MAX_TOTAL_TRIALS) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真规模超过上限（外层 ${MAX_OUTER_TRIALS}、内层 ${MAX_INNER_TRIALS}、总计 ${MAX_TOTAL_TRIALS}）。`);
  if (!Number.isSafeInteger(record.seed) || record.seed !== task.randomSeed) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真 seed 必须是安全整数且等于任务 randomSeed。');
  const uncertaintyAssumptionIds = readComputationIds(record.uncertaintyAssumptionIds, 'uncertaintyAssumptionIds');
  const variabilityAssumptionIds = readComputationIds(record.variabilityAssumptionIds, 'variabilityAssumptionIds');
  if (uncertaintyAssumptionIds.some((id) => variabilityAssumptionIds.includes(id))) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真假设分组不能重叠。');
  if (typeof record.stopOnError !== 'boolean') throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真 stopOnError 必须是布尔值。');
  return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'two-dimensional-simulation', outerTrials, innerTrials, seed: record.seed, uncertaintyAssumptionIds, variabilityAssumptionIds, stopOnError: record.stopOnError };
}

function parsePredictorComputation(record: Record<string, unknown>, task: Pick<TaskCreateInput, 'requestedTrials' | 'randomSeed'>): PredictorTaskComputationMetadata {
  if (task.randomSeed !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor 任务 randomSeed 必须为 0。');
  if (record.mode === 'time-series') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'mode', 'source', 'valueColumn', 'period', 'seriesId', 'seriesName', 'horizon', 'confidenceLevel', ...(record.unit === undefined ? [] : ['unit']), 'specification']);
    const source = parsePredictorSource(record.source);
    const valueColumn = requireColumn(record.valueColumn, 'valueColumn');
    const sourceRange = parseCellRange(source.range)!;
    if (!columnInRange(valueColumn, source.range)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor valueColumn 必须位于 source range 内。');
    if (sourceRange.endRow - sourceRange.startRow + 1 < 3) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor 时间序列 source range 至少需要 3 行。');
    const period = parsePredictorPeriod(record.period);
    const seriesId = requireComputationText(record.seriesId, 'seriesId');
    const seriesName = requireComputationText(record.seriesName, 'seriesName');
    const horizon = requirePredictorHorizon(record.horizon);
    const confidenceLevel = requirePredictorConfidence(record.confidenceLevel);
    if (record.unit !== undefined && typeof record.unit !== 'string') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor unit 必须是文本。');
    const specification = parsePredictorMethodConfig(record.specification);
    if (task.requestedTrials !== predictorMethodWorkUnits(specification)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor 时间序列 requestedTrials 必须等于规划工作单元数。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'predictor', mode: 'time-series', source, valueColumn, period, seriesId, seriesName, horizon, confidenceLevel, ...(record.unit === undefined ? {} : { unit: record.unit as string }), specification };
  }
  if (record.mode === 'regression') {
    assertExactComputationKeys(record, ['apiVersion', 'kind', 'mode', 'source', 'hasHeader', 'periodColumn', 'dependentColumn', 'predictorColumns', 'includeIntercept', 'horizon', 'confidenceLevel', 'period']);
    const source = parsePredictorSource(record.source);
    const sourceRange = parseCellRange(source.range)!;
    if (sourceRange.endRow - sourceRange.startRow + 1 < 2) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor regression source range 至少需要表头和一行数据。');
    if (record.hasHeader !== true) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor regression 必须使用 hasHeader=true。');
    const periodColumn = record.periodColumn === null ? null : requireColumn(record.periodColumn, 'periodColumn');
    const dependentColumn = requireColumn(record.dependentColumn, 'dependentColumn');
    if (!Array.isArray(record.predictorColumns) || record.predictorColumns.length < 1 || record.predictorColumns.length > 100) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor regression 至少需要一个且最多 100 个 predictor。');
    const used = new Set<string>([dependentColumn]);
    if (periodColumn) used.add(periodColumn);
    const seenPredictorIds = new Set<string>();
    const seenPredictorColumns = new Set<string>();
    const predictorColumns = record.predictorColumns.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new PlatformDomainError('INVALID_TASK_INPUT', `predictorColumns[${index}] 必须是对象。`);
      const entry = item as Record<string, unknown>;
      assertExactComputationKeys(entry, ['column', 'id', 'name', 'forecast']);
      const column = requireColumn(entry.column, `predictorColumns[${index}].column`);
      const id = requireComputationText(entry.id, `predictorColumns[${index}].id`);
      const name = requireComputationText(entry.name, `predictorColumns[${index}].name`);
      if (used.has(column) || seenPredictorColumns.has(column) || seenPredictorIds.has(id)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor regression 列与标识必须互异。');
      used.add(column);
      seenPredictorColumns.add(column);
      seenPredictorIds.add(id);
      return { column, id, name, forecast: parsePredictorMethodConfig(entry.forecast) };
    });
    const horizon = requirePredictorHorizon(record.horizon);
    const confidenceLevel = requirePredictorConfidence(record.confidenceLevel);
    if (typeof record.includeIntercept !== 'boolean') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor includeIntercept 必须是布尔值。');
    const period = parsePredictorPeriod(record.period);
    if (period.kind === 'range' && period.sheet !== source.sheet) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor period 工作表必须与 source 一致。');
    if (periodColumn && !columnInRange(periodColumn, source.range)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'periodColumn 必须位于 source range 内。');
    if (![dependentColumn, ...predictorColumns.map((item) => item.column)].every((column) => columnInRange(column, source.range))) throw new PlatformDomainError('INVALID_TASK_INPUT', 'dependent/predictor 列必须位于 source range 内。');
    const sourceParsed = parseCellRange(source.range)!;
    if (periodColumn === null && period.kind !== 'none') throw new PlatformDomainError('INVALID_TASK_INPUT', 'periodColumn=null 时 period 必须是 none。');
    if (periodColumn !== null) {
      if (period.kind !== 'range') throw new PlatformDomainError('INVALID_TASK_INPUT', '提供 periodColumn 时 period 必须是精确 range。');
      const periodParsed = parseCellRange(period.range);
      if (!periodParsed || periodParsed.sheet !== source.sheet || periodParsed.startColumn !== periodParsed.endColumn
        || periodParsed.startColumn !== excelColumnNumber(periodColumn)
        || periodParsed.startRow !== sourceParsed.startRow + 1 || periodParsed.endRow !== sourceParsed.endRow) throw new PlatformDomainError('INVALID_TASK_INPUT', 'regression period range 必须精确对应 source 去除表头后的 periodColumn。');
    }
    const requestedTrials = predictorColumns.length + 1;
    if (task.requestedTrials !== requestedTrials) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor regression requestedTrials 必须等于 predictor 数量加最终回归工作单元。');
    return { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'predictor', mode: 'regression', source, hasHeader: true, periodColumn, dependentColumn, predictorColumns, includeIntercept: record.includeIntercept, horizon, confidenceLevel, period };
  }
  throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor mode 必须是 time-series 或 regression。');
}

function parseDecisionTableDefinition(value: unknown): DecisionTableDefinition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 definition 必须是对象。');
  const record = value as Record<string, unknown>;
  assertExactComputationKeys(record, ['id', 'name', 'targetForecastId', 'variables']);
  const id = requireComputationText(record.id, 'definition.id');
  const name = requireComputationText(record.name, 'definition.name');
  const targetForecastId = requireComputationText(record.targetForecastId, 'definition.targetForecastId');
  if (!Array.isArray(record.variables) || !record.variables.length) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 definition.variables 必须是非空数组。');
  const ids = new Set<string>();
  const variables = record.variables.map((value, index) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 definition.variables[${index}] 必须是对象。`);
    const variable = value as Record<string, unknown>;
    assertExactComputationKeys(variable, ['id', 'name', 'values']);
    const variableId = requireComputationText(variable.id, `definition.variables[${index}].id`);
    const variableName = requireComputationText(variable.name, `definition.variables[${index}].name`);
    if (ids.has(variableId)) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 definition.variables 的 id 不能重复。');
    ids.add(variableId);
    if (!Array.isArray(variable.values) || !variable.values.length || variable.values.some((item) => !Number.isFinite(item))) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表变量“${variableName}”的 values 必须是非空有限数值数组。`);
    if (new Set(variable.values).size !== variable.values.length) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表变量“${variableName}”的 values 不能重复。`);
    return { id: variableId, name: variableName, values: [...variable.values] as number[] };
  });
  const definition = { id, name, targetForecastId, variables } satisfies DecisionTableDefinition;
  try { validateDecisionTableDefinition(definition); }
  catch (error) { throw new PlatformDomainError('INVALID_TASK_INPUT', error instanceof Error ? error.message : '决策表 definition 无效。'); }
  return definition;
}

function countDecisionTableCombinations(definition: DecisionTableDefinition): number {
  let total = 1;
  for (const variable of definition.variables) {
    if (total > Math.floor(Number.MAX_SAFE_INTEGER / variable.values.length)) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表组合数超过安全整数范围。');
    total *= variable.values.length;
  }
  return total;
}

export function predictorMethodWorkUnits(specification: PredictorTimeSeriesMethodConfig): number {
  return specification.method === 'auto' ? PREDICTOR_AUTO_WORK_UNITS : 1;
}

function parsePredictorSource(value: unknown): PredictorSourceIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor source 必须是对象。');
  const source = value as Record<string, unknown>;
  assertExactComputationKeys(source, ['workbookId', 'workbookName', 'sheet', 'range', 'sourceHash']);
  const workbookId = requireComputationText(source.workbookId, 'source.workbookId');
  const workbookName = requireComputationText(source.workbookName, 'source.workbookName');
  const sheet = requireComputationText(source.sheet, 'source.sheet');
  const range = requireComputationText(source.range, 'source.range');
  const sourceHash = requireComputationText(source.sourceHash, 'source.sourceHash');
  if (!/^fnv1a64:[0-9a-f]{16}$/i.test(sourceHash)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor sourceHash 格式无效。');
  const parsed = parseCellRange(range);
  if (!parsed || parsed.sheet !== sheet || parsed.endColumn - parsed.startColumn + 1 < 1 || (parsed.endRow - parsed.startRow + 1) * (parsed.endColumn - parsed.startColumn + 1) > 100_000) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor source range 无效或超过 100,000 个单元格。');
  return { workbookId, workbookName, sheet, range, sourceHash };
}

function parsePredictorPeriod(value: unknown): PredictorPeriodIdentity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor period 必须是对象。');
  const period = value as Record<string, unknown>;
  if (period.kind === 'none') { assertExactComputationKeys(period, ['kind']); return { kind: 'none' }; }
  if (period.kind !== 'range') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor period.kind 无效。');
  assertExactComputationKeys(period, ['kind', 'sheet', 'range', 'sourceHash']);
  const sheet = requireComputationText(period.sheet, 'period.sheet');
  const range = requireComputationText(period.range, 'period.range');
  const sourceHash = requireComputationText(period.sourceHash, 'period.sourceHash');
  const parsed = parseCellRange(range);
  if (!/^fnv1a64:[0-9a-f]{16}$/i.test(sourceHash) || !parsed?.sheet || parsed.sheet !== sheet || (parsed.endRow - parsed.startRow + 1) * (parsed.endColumn - parsed.startColumn + 1) > 100_000) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor period range/sourceHash 无效。');
  return { kind: 'range', sheet, range, sourceHash };
}

function parsePredictorMethodConfig(value: unknown): PredictorTimeSeriesMethodConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor method specification 必须是对象。');
  const item = value as Record<string, unknown>;
  const method = item.method;
  if (!['auto', 'naive', 'moving-average', 'linear-trend', 'holt', 'seasonal-naive', 'arima', 'seasonal-arima', 'single-exponential', 'double-moving-average', 'holt-winters-additive', 'holt-winters-multiplicative', 'damped-trend'].includes(method as string)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor method 无效。');
  if (method === 'auto') { assertExactComputationKeys(item, ['method', ...(item.seasonLength === undefined ? [] : ['seasonLength'])]); if (item.seasonLength !== undefined) requireSeasonLength(item.seasonLength); return item as PredictorTimeSeriesMethodConfig; }
  if (method === 'naive' || method === 'linear-trend' || method === 'single-exponential' || method === 'damped-trend') { assertExactComputationKeys(item, ['method']); return item as PredictorTimeSeriesMethodConfig; }
  if (method === 'moving-average' || method === 'double-moving-average') {
    assertExactComputationKeys(item, ['method', 'movingWindow']);
    requirePositiveBounded(item.movingWindow, 'movingWindow', method === 'double-moving-average' ? 2 : 1, 1000);
    return item as PredictorTimeSeriesMethodConfig;
  }
  if (method === 'seasonal-naive' || method === 'holt-winters-additive' || method === 'holt-winters-multiplicative') { assertExactComputationKeys(item, ['method', 'seasonLength']); requireSeasonLength(item.seasonLength); return item as PredictorTimeSeriesMethodConfig; }
  if (method === 'holt') {
    assertExactComputationKeys(item, ['method', 'parameters']);
    const parameters = item.parameters;
    if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor Holt parameters 必须是对象。');
    const mode = parameters as Record<string, unknown>;
    if (mode.source === 'estimated') { assertExactComputationKeys(mode, ['source']); return { method: 'holt', parameters: { source: 'estimated' } }; }
    if (mode.source !== 'fixed') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor Holt parameters.source 无效。');
    assertExactComputationKeys(mode, ['source', 'parameters']);
    const values = mode.parameters;
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor Holt fixed parameters 无效。');
    const pair = values as Record<string, unknown>;
    assertExactComputationKeys(pair, ['alpha', 'beta']);
    if (!Number.isFinite(pair.alpha) || !Number.isFinite(pair.beta) || (pair.alpha as number) < 0 || (pair.alpha as number) > 1 || (pair.beta as number) < 0 || (pair.beta as number) > 1) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor Holt alpha/beta 必须为 0 到 1 之间的有限数值。');
    return { method: 'holt', parameters: { source: 'fixed', parameters: { alpha: pair.alpha as number, beta: pair.beta as number } } };
  }
  assertExactComputationKeys(item, ['method', 'order', 'parameters']);
  const parameters = parsePredictorParameterMode(item.parameters);
  const order = parsePredictorOrder(item.order, method === 'seasonal-arima');
  return { method, order, parameters } as PredictorTimeSeriesMethodConfig;
}

function parsePredictorParameterMode(value: unknown): PredictorParameterMode<ArimaParameterSet> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor parameters 必须是对象。');
  const item = value as Record<string, unknown>;
  if (item.source === 'estimated') { assertExactComputationKeys(item, ['source']); return { source: 'estimated' }; }
  if (item.source !== 'fixed') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor parameters.source 无效。');
  assertExactComputationKeys(item, ['source', 'parameters']);
  const p = item.parameters;
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor fixed parameters 无效。');
  const record = p as Record<string, unknown>;
  assertExactComputationKeys(record, ['intercept', 'nonSeasonalAr', 'nonSeasonalMa', 'seasonalAr', 'seasonalMa']);
  for (const key of ['intercept', 'nonSeasonalAr', 'nonSeasonalMa', 'seasonalAr', 'seasonalMa']) if (key === 'intercept' ? !Number.isFinite(record[key]) : !Array.isArray(record[key]) || (record[key] as unknown[]).some((x) => !Number.isFinite(x))) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor fixed ARIMA parameters 必须有限。');
  return { source: 'fixed', parameters: record as unknown as ArimaParameterSet };
}

function parsePredictorOrder(value: unknown, seasonal: boolean): Omit<ArimaOrder, 'parameters'> | Omit<SeasonalArimaOrder, 'parameters'> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor ARIMA order 无效。');
  const order = value as Record<string, unknown>;
  const keys = seasonal ? ['p', 'd', 'q', 'seasonalP', 'seasonalD', 'seasonalQ', 'seasonLength', ...(order.includeConstant === undefined ? [] : ['includeConstant'])] : ['p', 'd', 'q', ...(order.includeConstant === undefined ? [] : ['includeConstant'])];
  assertExactComputationKeys(order, keys);
  for (const key of keys.filter((key) => key !== 'includeConstant')) requirePositiveBounded(order[key], key, 0, 2);
  if (seasonal) requirePositiveBounded(order.seasonLength, 'seasonLength', 2, 500);
  if (order.includeConstant !== undefined && typeof order.includeConstant !== 'boolean') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor includeConstant 必须是布尔值。');
  return order as unknown as Omit<ArimaOrder, 'parameters'>;
}

function requirePredictorHorizon(value: unknown): number { return requirePositiveBounded(value, 'horizon', 1, 1000); }
function requirePredictorConfidence(value: unknown): number { if (!Number.isFinite(value) || (value as number) <= 0 || (value as number) >= 1) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor confidenceLevel 必须在 0 与 1 之间。'); return value as number; }
function requireSeasonLength(value: unknown): number { return requirePositiveBounded(value, 'seasonLength', 2, 500); }
function requirePositiveBounded(value: unknown, name: string, minimum: number, maximum: number): number { if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) throw new PlatformDomainError('INVALID_TASK_INPUT', `Predictor ${name} 超出范围。`); return value as number; }
function requireColumn(value: unknown, name: string): string { if (typeof value !== 'string' || !/^[A-Z]{1,3}$/i.test(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', `Predictor ${name} 必须是 Excel 列名。`); return value.toUpperCase(); }
function columnInRange(column: string, range: string): boolean { const parsed = parseCellRange(range); const number = excelColumnNumber(column); return Boolean(parsed && number && number >= parsed.startColumn && number <= parsed.endColumn); }

function assertExactComputationKeys(record: Record<string, unknown>, allowed: readonly string[]): void {
  const unknown = Object.keys(record).filter((key) => !allowed.includes(key));
  const missing = allowed.filter((key) => !Object.prototype.hasOwnProperty.call(record, key));
  if (unknown.length || missing.length) throw new PlatformDomainError('INVALID_TASK_INPUT', `metadata.computation 字段集合无效：${[...unknown, ...missing].join('、')}。`);
}

function requirePositiveSafeComputationInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真 ${field} 必须是大于 0 的安全整数。`);
  return value as number;
}

function requireSafeComputationInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value)) throw new PlatformDomainError('INVALID_TASK_INPUT', `Bootstrap ${field} 必须是安全整数。`);
  return value as number;
}

function requireComputationText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', `Bootstrap ${field} 必须是非空字符串。`);
  return value;
}

export function countOptimizationGridCombinations(definition: OptimizationDefinition): number {
  let total = 1;
  for (const variable of definition.variables) {
    let count: number;
    if (Array.isArray(variable.values)) count = variable.values.length;
    else {
      const range = variable.range;
      if (!range || range.step === undefined || !Number.isFinite(range.lower) || !Number.isFinite(range.upper) || !Number.isFinite(range.step) || range.step <= 0 || range.upper < range.lower) throw new PlatformDomainError('INVALID_TASK_INPUT', 'deterministic-grid 变量必须是有效离散范围。');
      const raw = (range.upper / Math.max(1, Math.abs(range.lower), Math.abs(range.upper), Math.abs(range.step)) - range.lower / Math.max(1, Math.abs(range.lower), Math.abs(range.upper), Math.abs(range.step))) / (range.step / Math.max(1, Math.abs(range.lower), Math.abs(range.upper), Math.abs(range.step)));
      count = Math.floor(raw + Number.EPSILON * Math.max(1, Math.abs(raw)) * 32) + 1;
    }
    if (!Number.isSafeInteger(count) || count < 1 || total > Math.floor(Number.MAX_SAFE_INTEGER / count)) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化搜索空间超过安全整数范围。');
    total *= count;
  }
  return total;
}

function parseOptimizationDefinition(value: unknown, algorithm: 'deterministic-grid' | 'deterministic-adaptive'): OptimizationDefinition {
  const definition = requireOptimizationRecord(value, 'definition');
  assertExactComputationKeys(definition, ['id', 'name', 'variables', 'objective', ...(definition.objectives === undefined ? [] : ['objectives']), 'constraints']);
  if (!Array.isArray(definition.variables) || !definition.variables.length) throw new Error('优化 variables 必须是非空数组。');
  const variables = definition.variables.map((entry, index) => {
    const variable = requireOptimizationRecord(entry, `definition.variables[${index}]`);
    const hasValues = Object.prototype.hasOwnProperty.call(variable, 'values');
    const hasRange = Object.prototype.hasOwnProperty.call(variable, 'range');
    const hasInitial = Object.prototype.hasOwnProperty.call(variable, 'initialValue');
    assertExactComputationKeys(variable, ['id', 'name', ...(hasValues ? ['values'] : []), ...(hasRange ? ['range'] : []), ...(hasInitial ? ['initialValue'] : [])]);
    if (!hasValues && !hasRange) throw new Error(`优化变量 ${index + 1} 必须提供 values 或 range。`);
    if (hasValues && hasRange) throw new Error(`优化变量 ${index + 1} 不能同时提供 values 和 range。`);
    const parsed: Record<string, unknown> = { id: requireComputationText(variable.id, `variables[${index}].id`), name: requireComputationText(variable.name, `variables[${index}].name`) };
    if (hasValues) {
      if (!Array.isArray(variable.values) || !variable.values.length || variable.values.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry))) throw new Error(`优化变量 ${index + 1} 的 values 必须是有限数值数组。`);
      parsed.values = [...variable.values];
    }
    if (hasRange) {
      const range = requireOptimizationRecord(variable.range, `variables[${index}].range`);
      const hasStep = Object.prototype.hasOwnProperty.call(range, 'step');
      assertExactComputationKeys(range, ['lower', 'upper', ...(hasStep ? ['step'] : [])]);
      if (![range.lower, range.upper].every((entry) => typeof entry === 'number' && Number.isFinite(entry)) || (hasStep && (typeof range.step !== 'number' || !Number.isFinite(range.step)))) throw new Error(`优化变量 ${index + 1} 的 range 必须是有限数值。`);
      parsed.range = { lower: range.lower as number, upper: range.upper as number, ...(hasStep ? { step: range.step as number } : {}) };
    }
    if (hasInitial) { if (typeof variable.initialValue !== 'number' || !Number.isFinite(variable.initialValue)) throw new Error(`优化变量 ${index + 1} 的 initialValue 必须有限。`); parsed.initialValue = variable.initialValue; }
    return parsed as OptimizationDefinition['variables'][number];
  });
  const parseObjective = (entry: unknown, field: string) => {
    const objective = requireOptimizationRecord(entry, field);
    const hasTarget = Object.prototype.hasOwnProperty.call(objective, 'targetValue');
    assertExactComputationKeys(objective, ['forecastId', 'direction', ...(hasTarget ? ['targetValue'] : [])]);
    if (typeof objective.forecastId !== 'string' || !objective.forecastId.trim() || !['maximize', 'minimize', 'target'].includes(objective.direction as string) || (hasTarget && (typeof objective.targetValue !== 'number' || !Number.isFinite(objective.targetValue)))) throw new Error(`${field} 无效。`);
    return { forecastId: objective.forecastId, direction: objective.direction, ...(hasTarget ? { targetValue: objective.targetValue } : {}) } as OptimizationDefinition['objective'];
  };
  const objective = parseObjective(definition.objective, 'definition.objective');
  const objectives = definition.objectives === undefined ? undefined : (() => { if (!Array.isArray(definition.objectives) || !definition.objectives.length) throw new Error('definition.objectives 必须是非空数组。'); return definition.objectives.map((entry, index) => parseObjective(entry, `definition.objectives[${index}]`)); })();
  if (objectives) {
    const objectiveKeys = [objective, ...objectives].map((entry) => JSON.stringify([entry.forecastId, entry.direction, entry.targetValue ?? null]));
    if (new Set(objectiveKeys).size !== objectiveKeys.length) throw new Error('优化 objectives 不能包含重复目标。');
  }
  if (!Array.isArray(definition.constraints)) throw new Error('definition.constraints 必须是数组。');
  const constraints = definition.constraints.map((entry, index) => {
    const constraint = requireOptimizationRecord(entry, `definition.constraints[${index}]`);
    const hasUpper = Object.prototype.hasOwnProperty.call(constraint, 'upperValue');
    assertExactComputationKeys(constraint, ['forecastId', 'operator', 'value', ...(hasUpper ? ['upperValue'] : [])]);
    if (typeof constraint.forecastId !== 'string' || !constraint.forecastId.trim() || !['less-than-or-equal', 'greater-than-or-equal', 'equal', 'between'].includes(constraint.operator as string) || typeof constraint.value !== 'number' || !Number.isFinite(constraint.value) || (hasUpper && (typeof constraint.upperValue !== 'number' || !Number.isFinite(constraint.upperValue)))) throw new Error(`definition.constraints[${index}] 无效。`);
    return { forecastId: constraint.forecastId, operator: constraint.operator, value: constraint.value, ...(hasUpper ? { upperValue: constraint.upperValue } : {}) } as OptimizationDefinition['constraints'][number];
  });
  const normalized = { id: requireComputationText(definition.id, 'definition.id'), name: requireComputationText(definition.name, 'definition.name'), variables, objective, ...(objectives === undefined ? {} : { objectives }), constraints } as OptimizationDefinition;
  validateOptimizationDefinition(normalized, algorithm);
  return normalized;
}

function requireOptimizationRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${field} 必须是对象。`);
  return value as Record<string, unknown>;
}

function readComputationIds(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.length || value.some((id) => typeof id !== 'string' || !id.trim()) || new Set(value).size !== value.length) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真 ${field} 必须是非空、不重复的标识数组。`);
  return [...value];
}

function validateTaskSamplingMetadata(value: unknown, field: string, errors: ApiFieldError[]): void {
  // Keep the established worker-facing diagnostic text stable while the
  // structured field path continues to identify metadata.sampling precisely.
  const displayField = field === 'metadata.sampling' ? 'sampling' : field;
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(fieldError(field, '字段类型错误', `${displayField} 必须是对象。`));
    return;
  }
  const sampling = value as Record<string, unknown>;
  const allowed = new Set(['method', 'percentileDirection', 'useSameRandomNumbers', 'stopOnError']);
  for (const key of Object.keys(sampling)) {
    if (!allowed.has(key)) errors.push(fieldError(`${field}.${key}`, '字段格式错误', `${displayField} 不支持字段“${key}”。`));
  }
  if (sampling.method !== undefined && sampling.method !== 'monte-carlo' && sampling.method !== 'latin-hypercube') {
    errors.push(fieldError(`${field}.method`, '字段范围错误', `${displayField}.method 仅支持 monte-carlo 或 latin-hypercube。`));
  }
  if (sampling.percentileDirection !== undefined && sampling.percentileDirection !== 'below' && sampling.percentileDirection !== 'above') {
    errors.push(fieldError(`${field}.percentileDirection`, '字段范围错误', `${displayField}.percentileDirection 仅支持 below 或 above。`));
  }
  if (sampling.useSameRandomNumbers !== undefined && typeof sampling.useSameRandomNumbers !== 'boolean') {
    errors.push(fieldError(`${field}.useSameRandomNumbers`, '字段类型错误', `${displayField}.useSameRandomNumbers 必须是布尔值。`));
  }
  if (sampling.stopOnError !== undefined && typeof sampling.stopOnError !== 'boolean') {
    errors.push(fieldError(`${field}.stopOnError`, '字段类型错误', `${displayField}.stopOnError 必须是布尔值。`));
  }
}

/** Validates and normalizes an untrusted task-create request body. */
export function validateTaskCreateRequest(value: unknown): ApiValidationResult<TaskCreateRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;

  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  const id = readOptionalText(record.value.id, 'id', errors);
  const project = readVersionedEntityReference(record.value.project, 'project', errors);
  const model = readVersionedEntityReference(record.value.model, 'model', errors);
  const randomSeed = readSafeInteger(record.value.randomSeed, 'randomSeed', errors);
  const requestedTrials = readPositiveSafeInteger(record.value.requestedTrials, 'requestedTrials', errors);
  const metadata = readOptionalJsonObject(record.value.metadata, 'metadata', errors);
  validateTaskSamplingMetadata(metadata?.sampling, 'metadata.sampling', errors);
  if (metadata?.computation !== undefined && randomSeed !== undefined && requestedTrials !== undefined) {
    try { parseTaskComputationMetadata(metadata.computation, { randomSeed, requestedTrials }); }
    catch (error) { errors.push(fieldError('metadata.computation', '字段格式错误', error instanceof Error ? error.message : 'metadata.computation 无效。')); }
  }

  if (errors.length || project === undefined || model === undefined || randomSeed === undefined || requestedTrials === undefined) {
    return validationFailure(errors);
  }

  const request: TaskCreateRequestDto = {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    ...(id === undefined ? {} : { id }),
    project,
    model,
    randomSeed,
    requestedTrials,
    ...(metadata === undefined ? {} : { metadata }),
  };
  try {
    assertValidTaskCreateInput(request);
    return { ok: true, value: request };
  } catch (error) {
    return { ok: false, error: toApiErrorEnvelope(error) };
  }
}

/** Validates and normalizes an untrusted task-cancel request body. */
export function validateTaskCancelRequest(value: unknown): ApiValidationResult<TaskCancelRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;

  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  const code = readOptionalText(record.value.code, 'code', errors);
  const reason = readRequiredText(record.value.reason, 'reason', errors);
  const details = readOptionalJsonObject(record.value.details, 'details', errors);
  if (errors.length || reason === undefined) return validationFailure(errors);

  const request: TaskCancelRequestDto = {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    ...(code === undefined ? {} : { code }),
    reason,
    ...(details === undefined ? {} : { details }),
  };
  try {
    assertValidTaskCancellationInput(request);
    return { ok: true, value: request };
  } catch (error) {
    return { ok: false, error: toApiErrorEnvelope(error) };
  }
}

/** Validates and normalizes an untrusted task-retry request body. */
export function validateTaskRetryRequest(value: unknown): ApiValidationResult<TaskRetryRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;

  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  const id = readOptionalText(record.value.id, 'id', errors);
  const randomSeed = readOptionalSafeInteger(record.value.randomSeed, 'randomSeed', errors);
  const requestedTrials = readOptionalPositiveSafeInteger(record.value.requestedTrials, 'requestedTrials', errors);
  const metadata = readOptionalJsonObject(record.value.metadata, 'metadata', errors);
  validateTaskSamplingMetadata(metadata?.sampling, 'metadata.sampling', errors);
  if (metadata?.computation !== undefined) {
    if (randomSeed === undefined || requestedTrials === undefined) errors.push(fieldError('metadata.computation', '字段必填', '重试覆盖二维仿真配置时必须同时提供 randomSeed 和 requestedTrials。'));
    else {
      try { parseTaskComputationMetadata(metadata.computation, { randomSeed, requestedTrials }); }
      catch (error) { errors.push(fieldError('metadata.computation', '字段格式错误', error instanceof Error ? error.message : 'metadata.computation 无效。')); }
    }
  }
  if (errors.length) return validationFailure(errors);

  return {
    ok: true,
    value: {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      ...(id === undefined ? {} : { id }),
      ...(randomSeed === undefined ? {} : { randomSeed }),
      ...(requestedTrials === undefined ? {} : { requestedTrials }),
      ...(metadata === undefined ? {} : { metadata }),
    },
  };
}

/** Validates an untrusted scenario-analysis body without consulting a result. */
export function validateTaskScenarioRequest(value: unknown): ApiValidationResult<TaskScenarioRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;
  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  for (const key of Object.keys(record.value)) {
    if (key !== 'apiVersion' && key !== 'definition') errors.push(fieldError(key, '字段格式错误', `情景分析请求不支持字段“${key}”。`));
  }
  const definition = readScenarioDefinition(record.value.definition, errors);
  if (errors.length || definition === undefined) return validationFailure(errors);
  return { ok: true, value: { apiVersion: PLATFORM_HTTP_API_VERSION, definition } };
}

/** Validates an untrusted sensitivity-analysis body without consulting a result. */
export function validateTaskSensitivityRequest(value: unknown): ApiValidationResult<TaskSensitivityRequestDto> {
  const record = requireRequestRecord(value);
  if ('error' in record) return record.error;
  const errors: ApiFieldError[] = [];
  validateApiVersion(record.value.apiVersion, errors);
  for (const key of Object.keys(record.value)) {
    if (key !== 'apiVersion' && key !== 'targetForecastId') errors.push(fieldError(key, '字段格式错误', `敏感性分析请求不支持字段“${key}”。`));
  }
  const targetForecastId = readRequiredText(record.value.targetForecastId, 'targetForecastId', errors);
  if (errors.length || targetForecastId === undefined) return validationFailure(errors);
  return { ok: true, value: { apiVersion: PLATFORM_HTTP_API_VERSION, targetForecastId } };
}

/** Validates task-list URL query values collected by an HTTP adapter. */
export function validateTaskListQuery(value: unknown): ApiValidationResult<TaskListQueryDto> {
  if (value === undefined) return { ok: true, value: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return validationFailure([fieldError('$query', '字段类型错误', '任务列表查询参数必须是对象。')]);
  }
  const record = value as Record<string, unknown>;
  const errors: ApiFieldError[] = [];
  const allowedFields = new Set(['rootTaskId', 'projectId', 'modelId', 'status', 'newestFirst', 'limit']);
  for (const key of Object.keys(record)) {
    if (!allowedFields.has(key)) errors.push(fieldError(key, '字段格式错误', `不支持查询参数“${key}”。`));
  }

  const rootTaskId = readOptionalQueryText(record.rootTaskId, 'rootTaskId', errors);
  const projectId = readOptionalQueryText(record.projectId, 'projectId', errors);
  const modelId = readOptionalQueryText(record.modelId, 'modelId', errors);
  const statuses = readTaskStatuses(record.status, errors);
  const newestFirst = readOptionalQueryBoolean(record.newestFirst, 'newestFirst', errors);
  const limit = readOptionalQueryPositiveInteger(record.limit, 'limit', errors);
  if (errors.length) return validationFailure(errors);

  return {
    ok: true,
    value: {
      ...(rootTaskId === undefined ? {} : { rootTaskId }),
      ...(projectId === undefined ? {} : { projectId }),
      ...(modelId === undefined ? {} : { modelId }),
      ...(statuses === undefined ? {} : { statuses }),
      ...(newestFirst === undefined ? {} : { newestFirst }),
      ...(limit === undefined ? {} : { limit }),
    },
  };
}

/** Removes transport versioning before calling the task repository. */
export function toTaskCreateInput(request: TaskCreateRequestDto): TaskCreateInput {
  return {
    ...(request.id === undefined ? {} : { id: request.id }),
    project: cloneSerializable(request.project),
    model: cloneSerializable(request.model),
    randomSeed: request.randomSeed,
    requestedTrials: request.requestedTrials,
    ...(request.metadata === undefined ? {} : { metadata: cloneSerializable(request.metadata) }),
  };
}

/** Removes transport versioning before calling the task repository. */
export function toTaskCancellationInput(request: TaskCancelRequestDto): Omit<TaskCancellationInput, 'requestedBy'> {
  return {
    ...(request.code === undefined ? {} : { code: request.code }),
    reason: request.reason,
    ...(request.details === undefined ? {} : { details: cloneSerializable(request.details) }),
  };
}

/** Removes transport versioning before calling the task repository. */
export function toTaskRetryCommand(request: TaskRetryRequestDto): Omit<RetryTaskCommand, 'actor'> {
  return {
    ...(request.id === undefined ? {} : { id: request.id }),
    ...(request.randomSeed === undefined ? {} : { randomSeed: request.randomSeed }),
    ...(request.requestedTrials === undefined ? {} : { requestedTrials: request.requestedTrials }),
    ...(request.metadata === undefined ? {} : { metadata: cloneSerializable(request.metadata) }),
  };
}

/** Produces an ownership-safe DTO for a task detail endpoint. */
export function createTaskQueryResponse(task: SimulationTask, auditTrail?: readonly TaskAuditEvent[]): TaskQueryResponseDto {
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    task: cloneSerializable(task),
    ...(auditTrail === undefined ? {} : { auditTrail: auditTrail.map((event) => cloneSerializable(event)) }),
  };
}

export function createTaskListResponse(tasks: readonly SimulationTask[]): TaskListResponseDto {
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    tasks: tasks.map((task) => cloneSerializable(task)),
  };
}

/** Produces a validated, ownership-safe result response without repairing legacy data. */
export function createTaskResultResponse(record: SimulationResultRecord): TaskResultResponseDto {
  assertResultRecord(record);
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    result: cloneSerializable(record),
  };
}

/** Produces an ownership-safe scenario response without inventing run lineage. */
export function createTaskScenarioResponse(scenario: ScenarioAnalysisResult): TaskScenarioResponseDto {
  const normalized = stripUndefinedScenarioValue(scenario);
  if (!isJsonValue(normalized)) throw new PlatformDomainError('INVALID_TASK_INPUT', '情景分析结果包含不可序列化的非有限统计值。');
  return { apiVersion: PLATFORM_HTTP_API_VERSION, scenario: cloneSerializable(normalized as ScenarioAnalysisResult) };
}

/** Produces a validated, ownership-safe sensitivity response from an existing run. */
export function createTaskSensitivityResponse(
  source: TaskSensitivitySourceLineageDto,
  results: readonly SensitivityResult[],
): TaskSensitivityResponseDto {
  const response: TaskSensitivityResponseDto = {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    source: cloneSerializable(source),
    results: results.map((result) => cloneSerializable(result)),
  };
  if (!isJsonValue(response)) throw new PlatformDomainError('INVALID_TASK_INPUT', '敏感性分析结果包含不可序列化的非有限数值。');
  return response;
}

/**
 * Projects an existing progress audit event to a transport-neutral event. It
 * does not calculate or infer any simulation result.
 */
export function createTaskProgressEvent(
  task: SimulationTask,
  auditEvent: Pick<TaskAuditEvent, 'id' | 'occurredAt' | 'action' | 'taskId' | 'rootTaskId' | 'attempt' | 'status' | 'data'>,
): ApiValidationResult<TaskProgressEventDto> {
  const errors: ApiFieldError[] = [];
  if (auditEvent.action !== 'task.progress-recorded') {
    errors.push(fieldError('auditEvent.action', '字段格式错误', '审计事件必须是 task.progress-recorded。'));
  }
  if (auditEvent.taskId !== task.id) {
    errors.push(fieldError('auditEvent.taskId', '字段格式错误', '审计事件 taskId 必须与任务 id 一致。'));
  }
  if (auditEvent.rootTaskId !== task.lineage.rootTaskId) {
    errors.push(fieldError('auditEvent.rootTaskId', '字段格式错误', '审计事件 rootTaskId 必须与任务谱系一致。'));
  }
  if (auditEvent.attempt !== task.lineage.attempt) {
    errors.push(fieldError('auditEvent.attempt', '字段格式错误', '审计事件 attempt 必须与任务尝试次数一致。'));
  }
  if (!isNonBlankText(auditEvent.id)) {
    errors.push(fieldError('auditEvent.id', '字段必填', '审计事件 id 不能为空。'));
  }
  if (!isIsoTimestamp(auditEvent.occurredAt)) {
    errors.push(fieldError('auditEvent.occurredAt', '字段格式错误', '审计事件 occurredAt 必须是有效 ISO 时间戳。'));
  }
  const auditProgress = readAuditProgress(auditEvent.data, task, errors);
  if (errors.length) {
    return {
      ok: false,
      error: createApiErrorEnvelope('INVALID_PROGRESS_EVENT', { fieldErrors: errors }),
    };
  }

  return {
    ok: true,
    value: {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      eventType: 'task.progress',
      eventId: auditEvent.id,
      occurredAt: auditEvent.occurredAt,
      task: {
        id: task.id,
        lineage: cloneSerializable(task.lineage),
        status: auditEvent.status ?? task.status,
        requestedTrials: task.requestedTrials,
        completedTrials: auditProgress.completedTrials,
        errorCount: auditProgress.errorCount,
      },
    },
  };
}

/** Produces a convergent SSE event from the newest persisted task and audit record. */
export function createTaskStreamEvent(
  task: SimulationTask,
  auditEvent: Pick<TaskAuditEvent, 'id' | 'occurredAt' | 'action' | 'taskId' | 'rootTaskId' | 'attempt' | 'status' | 'data'>,
): ApiValidationResult<TaskStreamEventDto> {
  if (auditEvent.action === 'task.progress-recorded') return createTaskProgressEvent(task, auditEvent);
  const errors = validateAuditIdentity(task, auditEvent);
  if (errors.length) {
    return { ok: false, error: createApiErrorEnvelope('INVALID_PROGRESS_EVENT', { fieldErrors: errors }) };
  }
  return {
    ok: true,
    value: {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      eventType: 'task.snapshot',
      eventId: auditEvent.id,
      occurredAt: auditEvent.occurredAt,
      cause: auditEvent.action,
      task: toProgressSnapshot(task),
    },
  };
}

function requireRequestRecord(value: unknown): { value: Record<string, unknown> } | { error: ApiValidationResult<never> } {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return { value: value as Record<string, unknown> };
  }
  return {
    error: validationFailure([fieldError('$', '字段类型错误', '请求体必须是 JSON 对象。')]),
  };
}

const scenarioOperators = new Set<ScenarioOperator>([
  'greater-than', 'greater-than-or-equal', 'less-than', 'less-than-or-equal', 'equal', 'between',
]);

function readScenarioDefinition(value: unknown, errors: ApiFieldError[]): ScenarioDefinition | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(fieldError('definition', '字段类型错误', 'definition 必须是情景定义对象。'));
    return undefined;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!['id', 'name', 'targetForecastId', 'conditions'].includes(key)) errors.push(fieldError(`definition.${key}`, '字段格式错误', `情景定义不支持字段“${key}”。`));
  }
  const id = readRequiredText(record.id, 'definition.id', errors);
  const name = readRequiredText(record.name, 'definition.name', errors);
  const targetForecastId = readRequiredText(record.targetForecastId, 'definition.targetForecastId', errors);
  const conditions: ScenarioCondition[] = [];
  if (!Array.isArray(record.conditions) || record.conditions.length < 1) {
    errors.push(fieldError('definition.conditions', '字段范围错误', 'definition.conditions 至少需要一个情景条件。'));
  } else {
    record.conditions.forEach((condition, index) => {
      const parsed = readScenarioCondition(condition, index, errors);
      if (parsed) conditions.push(parsed);
    });
  }
  if (id === undefined || name === undefined || targetForecastId === undefined || errors.length) return undefined;
  return { id, name, targetForecastId, conditions };
}

function readScenarioCondition(value: unknown, index: number, errors: ApiFieldError[]): ScenarioCondition | undefined {
  const field = `definition.conditions[${index}]`;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是对象。`));
    return undefined;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!['seriesId', 'operator', 'value', 'upperValue'].includes(key)) errors.push(fieldError(`${field}.${key}`, '字段格式错误', `${field} 不支持字段“${key}”。`));
  }
  const seriesId = readRequiredText(record.seriesId, `${field}.seriesId`, errors);
  const operator = typeof record.operator === 'string' && scenarioOperators.has(record.operator as ScenarioOperator)
    ? record.operator as ScenarioOperator
    : undefined;
  if (operator === undefined) errors.push(fieldError(`${field}.operator`, '字段范围错误', `${field}.operator 无效。`));
  const threshold = typeof record.value === 'number' && Number.isFinite(record.value) ? record.value : undefined;
  if (threshold === undefined) errors.push(fieldError(`${field}.value`, '字段类型错误', `${field}.value 必须是有限数值。`));
  const upperValue = record.upperValue === undefined
    ? undefined
    : typeof record.upperValue === 'number' && Number.isFinite(record.upperValue) ? record.upperValue : undefined;
  if (record.upperValue !== undefined && upperValue === undefined) errors.push(fieldError(`${field}.upperValue`, '字段类型错误', `${field}.upperValue 必须是有限数值。`));
  if (operator === 'between' && (upperValue === undefined || threshold === undefined || upperValue < threshold)) {
    errors.push(fieldError(`${field}.upperValue`, '字段范围错误', 'between 条件必须提供不小于下限的有限上限。'));
  }
  if (operator !== 'between' && record.upperValue !== undefined) errors.push(fieldError(`${field}.upperValue`, '字段格式错误', '非 between 条件不得提供 upperValue。'));
  if (seriesId === undefined || operator === undefined || threshold === undefined) return undefined;
  return { seriesId, operator, value: threshold, ...(upperValue === undefined ? {} : { upperValue }) };
}

function stripUndefinedScenarioValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefinedScenarioValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [key, stripUndefinedScenarioValue(entry)]));
  }
  return value;
}

function validateApiVersion(value: unknown, errors: ApiFieldError[]): void {
  if (value !== PLATFORM_HTTP_API_VERSION) {
    errors.push(fieldError('apiVersion', '版本不支持', `仅支持 API 版本 ${PLATFORM_HTTP_API_VERSION}。`));
  }
}

function readVersionedEntityReference(value: unknown, field: string, errors: ApiFieldError[]): VersionedEntityReference | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须包含 id 和 version。`));
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const id = readRequiredText(record.id, `${field}.id`, errors);
  const version = readRequiredText(record.version, `${field}.version`, errors);
  return id === undefined || version === undefined ? undefined : { id, version };
}

function readRequiredText(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (value === undefined || value === null || value === '') {
    errors.push(fieldError(field, '字段必填', `${field} 不能为空。`));
    return undefined;
  }
  if (!isNonBlankText(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是非空字符串。`));
    return undefined;
  }
  return value;
}

function readOptionalText(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (value === undefined) return undefined;
  if (!isNonBlankText(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是非空字符串。`));
    return undefined;
  }
  return value;
}

function readOptionalQueryText(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (value === undefined) return undefined;
  const normalized = normalizeSingleQueryValue(value, field, errors);
  if (normalized === undefined) return undefined;
  if (!normalized.trim()) {
    errors.push(fieldError(field, '字段必填', `${field} 不能为空。`));
    return undefined;
  }
  return normalized;
}

function readTaskStatuses(value: unknown, errors: ApiFieldError[]): TaskStatus[] | undefined {
  if (value === undefined) return undefined;
  const values = Array.isArray(value) ? value : [value];
  const statuses = values.flatMap((entry) => typeof entry === 'string' ? entry.split(',') : []).map((entry) => entry.trim());
  if (values.some((entry) => typeof entry !== 'string') || statuses.some((entry) => !entry)) {
    errors.push(fieldError('status', '字段类型错误', 'status 必须是非空任务状态字符串。'));
    return undefined;
  }
  const invalid = statuses.filter((status) => !isTaskStatusValue(status));
  if (invalid.length) {
    errors.push(fieldError('status', '字段格式错误', `不支持任务状态：${invalid.join('、')}。`));
    return undefined;
  }
  return [...new Set(statuses)] as TaskStatus[];
}

function readOptionalQueryBoolean(value: unknown, field: string, errors: ApiFieldError[]): boolean | undefined {
  if (value === undefined) return undefined;
  const normalized = normalizeSingleQueryValue(value, field, errors);
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  if (normalized !== undefined) errors.push(fieldError(field, '字段格式错误', `${field} 只能是 true 或 false。`));
  return undefined;
}

function readOptionalQueryPositiveInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  if (value === undefined) return undefined;
  const normalized = normalizeSingleQueryValue(value, field, errors);
  if (normalized === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(normalized)) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须是大于 0 的安全整数。`));
    return undefined;
  }
  const parsed = Number(normalized);
  if (!Number.isSafeInteger(parsed)) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须是大于 0 的安全整数。`));
    return undefined;
  }
  return parsed;
}

function normalizeSingleQueryValue(value: unknown, field: string, errors: ApiFieldError[]): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'string') return value[0];
  errors.push(fieldError(field, '字段类型错误', `${field} 只能提供一个字符串值。`));
  return undefined;
}

function isTaskStatusValue(value: string): value is TaskStatus {
  return value === 'queued' || value === 'running' || value === 'paused'
    || value === 'cancelled' || value === 'succeeded' || value === 'failed';
}

function readSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  if (value === undefined || value === null) {
    errors.push(fieldError(field, '字段必填', `${field} 不能为空。`));
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是安全整数。`));
    return undefined;
  }
  return value;
}

function readPositiveSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  const number = readSafeInteger(value, field, errors);
  if (number !== undefined && number < 1) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须大于 0。`));
    return undefined;
  }
  return number;
}

function readOptionalSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是安全整数。`));
    return undefined;
  }
  return value;
}

function readOptionalPositiveSafeInteger(value: unknown, field: string, errors: ApiFieldError[]): number | undefined {
  const number = readOptionalSafeInteger(value, field, errors);
  if (number !== undefined && number < 1) {
    errors.push(fieldError(field, '字段范围错误', `${field} 必须大于 0。`));
    return undefined;
  }
  return number;
}

function readOptionalJsonObject(value: unknown, field: string, errors: ApiFieldError[]): JsonObject | undefined {
  if (value === undefined) return undefined;
  if (!isJsonObject(value)) {
    errors.push(fieldError(field, '字段类型错误', `${field} 必须是可 JSON 序列化的对象。`));
    return undefined;
  }
  return cloneSerializable(value);
}

function validationFailure<T>(fieldErrors: ApiFieldError[]): ApiValidationResult<T> {
  return {
    ok: false,
    error: createApiErrorEnvelope('REQUEST_VALIDATION_FAILED', { fieldErrors }),
  };
}

function fieldError(field: string, code: ApiFieldErrorCode, message: string): ApiFieldError {
  return { field, code, message };
}

function isJsonObject(value: unknown): value is JsonObject {
  return isJsonValue(value) && value !== null && !Array.isArray(value);
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function isIsoTimestamp(value: unknown): value is IsoTimestamp {
  return typeof value === 'string' && Boolean(value.trim()) && !Number.isNaN(Date.parse(value));
}

function validateAuditIdentity(
  task: SimulationTask,
  auditEvent: Pick<TaskAuditEvent, 'id' | 'occurredAt' | 'taskId' | 'rootTaskId' | 'attempt'>,
): ApiFieldError[] {
  const errors: ApiFieldError[] = [];
  if (auditEvent.taskId !== task.id) errors.push(fieldError('auditEvent.taskId', '字段格式错误', '审计事件 taskId 必须与任务 id 一致。'));
  if (auditEvent.rootTaskId !== task.lineage.rootTaskId) errors.push(fieldError('auditEvent.rootTaskId', '字段格式错误', '审计事件 rootTaskId 必须与任务谱系一致。'));
  if (auditEvent.attempt !== task.lineage.attempt) errors.push(fieldError('auditEvent.attempt', '字段格式错误', '审计事件 attempt 必须与任务尝试次数一致。'));
  if (!isNonBlankText(auditEvent.id)) errors.push(fieldError('auditEvent.id', '字段必填', '审计事件 id 不能为空。'));
  if (!isIsoTimestamp(auditEvent.occurredAt)) errors.push(fieldError('auditEvent.occurredAt', '字段格式错误', '审计事件 occurredAt 必须是有效 ISO 时间戳。'));
  return errors;
}

function readAuditProgress(
  data: TaskAuditEvent['data'],
  task: SimulationTask,
  errors: ApiFieldError[],
): Pick<TaskProgressSnapshotDto, 'completedTrials' | 'errorCount'> {
  if (data === undefined) return { completedTrials: task.completedTrials, errorCount: task.errorCount };
  const completedTrials = data.completedTrials;
  const errorCount = data.errorCount;
  if (!Number.isSafeInteger(completedTrials) || (completedTrials as number) < 0 || (completedTrials as number) > task.requestedTrials) {
    errors.push(fieldError('auditEvent.data.completedTrials', '字段范围错误', '进度审计的 completedTrials 无效。'));
  }
  if (!Number.isSafeInteger(errorCount) || (errorCount as number) < 0 || (errorCount as number) > (completedTrials as number)) {
    errors.push(fieldError('auditEvent.data.errorCount', '字段范围错误', '进度审计的 errorCount 无效。'));
  }
  return Number.isSafeInteger(completedTrials) && Number.isSafeInteger(errorCount)
    ? { completedTrials: completedTrials as number, errorCount: errorCount as number }
    : { completedTrials: task.completedTrials, errorCount: task.errorCount };
}

function toProgressSnapshot(task: SimulationTask): TaskProgressSnapshotDto {
  return {
    id: task.id,
    lineage: cloneSerializable(task.lineage),
    status: task.status,
    requestedTrials: task.requestedTrials,
    completedTrials: task.completedTrials,
    errorCount: task.errorCount,
  };
}
