import { gridBudget } from '../../engine/riskGrid';
import type { RiskRequest } from '../riskGridContract';
import { parseBusinessPrediction } from '../businessIntegration';
import {
  PLATFORM_HTTP_API_VERSION,
  countOptimizationGridCombinations,
  type TaskCancelRequestDto,
  type TaskCreateRequestDto,
  type TaskComputationMetadata,
  type TaskQueryResponseDto,
  type TaskResultResponseDto,
  type TaskScenarioRequestDto,
  type TaskScenarioResponseDto,
  type TaskSensitivityRequestDto,
  type TaskSensitivityResponseDto,
  type TaskRetryRequestDto,
  type TaskStreamEventDto,
  type OptimizationTaskComputationMetadata,
  type PredictorTaskComputationMetadata,
  type PredictorTimeSeriesTaskComputationMetadata,
  type PredictorRegressionTaskComputationMetadata,
  predictorMethodWorkUnits,
  parseTaskComputationMetadata,
} from '../httpContract';
import type { ScenarioAnalysisResult, ScenarioDefinition } from '../../engine/scenarios';
import type { SensitivityResult, SimulationResult, SimulationRunConfiguration } from '../../engine/types';
import { BOOTSTRAP_RESULT_VERSION, type BootstrapResult } from '../../engine/bootstrap';
import { DATA_ANALYSIS_RESULT_VERSION, type DataAnalysisResult } from '../../engine/dataAnalysis';
import { TORNADO_CANCELLED_RESULT_VERSION, TORNADO_RESULT_VERSION, type TornadoAnalysisResult } from '../../engine/tornado';
import { validHypergeometricOption, type HypergeometricDesign } from '../../engine/hypergeometric';
import { validBinomialFitOption, SUPPORTED_FIT_DISTRIBUTIONS, DISTRIBUTION_FITTING_RESULT_VERSION, type DistributionFittingResult, type SupportedFitDistribution } from '../../engine/fitting';
import { TASK_AUDIT_ACTIONS, type TaskAuditAction } from '../audit';
import { assertResultRecord, type SimulationResultRecord } from '../results';
import { TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalSimulationResult } from '../../engine/twoDimensional';
import { isTaskStatus, type IsoTimestamp, type SimulationTask, type TaskStatus, type VersionedEntityReference } from '../task';
import { isJsonValue, type JsonObject } from '../serialization';
import { OPTIMIZATION_RESULT_VERSION, type OptimizationResult } from '../../engine/optimization';
import { PREDICTOR_RESULT_VERSION } from '../results';
import type { PredictorResult } from '../../engine/timeSeries';
import { DECISION_TABLE_ENGINE_VERSION, DECISION_TABLE_RESULT_VERSION, type DecisionTableDefinition, type DecisionTableResult, type DecisionTableRunResult } from '../../engine/decisionTable';

type VersionRecord = {
  contractVersion: 'v1';
  entityType: 'project' | 'model';
  entity: VersionedEntityReference;
  project?: VersionedEntityReference;
  revision: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
  data: JsonObject;
};

export type TaskApiAuthHeaders = Record<string, string>;

export type TaskApiClientOptions = {
  /** Defaults to same-origin `/api/v1`; Vite/reverse proxy owns the upstream. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  getAuthHeaders?: () => TaskApiAuthHeaders | Promise<TaskApiAuthHeaders>;
  refreshAuthHeaders?: () => TaskApiAuthHeaders | Promise<TaskApiAuthHeaders>;
  credentials?: RequestCredentials;
  maxReconnects?: number;
  retryDelayMs?: number;
};

export type TaskReadiness = {
  status: 'ready';
  persistence: JsonObject;
};

export type TaskReadinessOptions = {
  signal?: AbortSignal;
};

export type TaskWatchOptions = {
  signal?: AbortSignal;
  onTask?: (task: SimulationTask) => void;
  onEvent?: (event: TaskStreamEventDto) => void;
  maxReconnects?: number;
};

export type TaskWatchResult = {
  task: SimulationTask;
  lastEventId?: string;
};

export type TwoDimensionalTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  outerTrials: number;
  innerTrials: number;
  seed: number;
  uncertaintyAssumptionIds: string[];
  variabilityAssumptionIds: string[];
  stopOnError: boolean;
  metadata?: JsonObject;
};

export type BootstrapTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  sourceTaskId: string;
  sourceKind: 'forecast' | 'assumption';
  sourceId: string;
  requestedResamples: number;
  sampleSize: number;
  seed: number;
  statistic: 'mean' | 'median' | 'standard-deviation' | 'percentile';
  percentile?: number;
  confidenceLevel: number;
  metadata?: JsonObject;
};

export type DataAnalysisTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  sourceWorkbookId: string;
  sourceWorkbookName: string;
  sheet: string;
  range: string;
  sourceHash: string;
  hasHeader: boolean;
  binCount: number;
  outlierFenceMultiplier: number;
  metadata?: JsonObject;
};

export type TornadoTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  sourceTaskId: string;
  requestedTrials: number;
  targetForecastId: string;
  lowPercentile: number;
  highPercentile: number;
  metadata?: JsonObject;
};

export type DistributionFittingTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  sourceWorkbookId: string;
  sourceWorkbookName: string;
  sheet: string;
  range: string;
  orientation: '行' | '列';
  hasHeader: boolean;
  sourceHash: string;
  candidates: SupportedFitDistribution[];
  excludeOutliers: boolean;
  binomialTrials?: number;
  hypergeometric?: HypergeometricDesign;
  confidenceLevel: number;
  requestedTrials: number;
  metadata?: JsonObject;
};

export type OptimizationTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  algorithm: 'deterministic-grid' | 'deterministic-adaptive';
  maximumEvaluations: number;
  definition: OptimizationTaskComputationMetadata['definition'];
  metadata?: JsonObject;
};

export type DecisionTableTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  definition: DecisionTableDefinition;
  maximumCombinations: number;
  metadata?: JsonObject;
};

export type { DecisionTableRunResult };

export type DecisionTableResultRecord = {
  contractVersion: 'v1';
  taskId: string;
  model: VersionedEntityReference;
  createdAt: IsoTimestamp;
  computationKind: 'decision-table';
  result: DecisionTableRunResult;
};

export type PredictorTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  computation: PredictorTaskComputationInput;
  metadata?: JsonObject;
};

export type PredictorTaskComputationInput =
  | Omit<PredictorTimeSeriesTaskComputationMetadata, 'apiVersion' | 'kind'>
  | Omit<PredictorRegressionTaskComputationMetadata, 'apiVersion' | 'kind'>;

/** A display-safe error raised for transport, authentication, or contract failures. */
export class TaskApiError extends Error {
  readonly status?: number;
  readonly code: string;
  readonly chineseCode?: string;
  readonly details?: unknown;
  readonly retryable: boolean;

  constructor(message: string, options: { code?: string; status?: number; chineseCode?: string; details?: unknown; retryable?: boolean } = {}) {
    super(message);
    this.name = 'TaskApiError';
    this.code = options.code ?? 'TASK_API_ERROR';
    this.status = options.status;
    this.chineseCode = options.chineseCode;
    this.details = options.details;
    this.retryable = options.retryable ?? false;
  }
}

export type TaskApiClient = ReturnType<typeof createTaskApiClient>;

/**
 * Creates the browser task client. It intentionally has no local-engine
 * fallback: a transport/auth/contract error is surfaced to the caller.
 */
export function createTaskApiClient(options: TaskApiClientOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? '/api/v1');
  const credentials = options.credentials ?? 'same-origin';
  const defaultMaxReconnects = options.maxReconnects ?? 4;
  const defaultRetryDelayMs = options.retryDelayMs ?? 750;
  const refreshHeaders = options.refreshAuthHeaders;

  async function request<T>(path: string, init: RequestInit, parse: (body: unknown) => T): Promise<T> {
    return await requestUrl(resolveUrl(baseUrl, path), init, parse);
  }

  async function requestUrl<T>(url: string, init: RequestInit, parse: (body: unknown) => T): Promise<T> {
    const authHeaders = await readAuthHeaders(options.getAuthHeaders);
    const headers = new Headers(init.headers);
    Object.entries(authHeaders).forEach(([key, value]) => headers.set(key, value));
    if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
    let response: Response;
    try {
      response = await fetchImpl(url, { ...init, headers, credentials });
    } catch (error) {
      if (isAbortError(error, init.signal ?? undefined)) throw error;
      throw new TaskApiError(`无法连接任务服务：${error instanceof Error ? error.message : '网络请求失败'}。`, { code: 'TASK_API_UNAVAILABLE', retryable: true });
    }
    if (response.status === 401 && options.refreshAuthHeaders && (!init.method || init.method === 'GET' || init.method === 'HEAD')) {
      const refreshed = await readAuthHeaders(options.refreshAuthHeaders);
      Object.entries(refreshed).forEach(([key, value]) => headers.set(key, value));
      response = await fetchImpl(url, { ...init, headers, credentials });
    }
    const body = await readJson(response);
    if (!response.ok) throw parseHttpError(response.status, body);
    try {
      return parse(body);
    } catch (error) {
      if (error instanceof TaskApiError) throw error;
      throw new TaskApiError(`任务服务返回的数据不符合 v1 合同：${error instanceof Error ? error.message : '响应格式无效'}。`, { code: 'TASK_API_CONTRACT_INVALID', status: response.status });
    }
  }

  async function getReadiness(readinessOptions: TaskReadinessOptions = {}): Promise<TaskReadiness> {
    return await requestUrl(resolveReadinessUrl(baseUrl), {
      method: 'GET',
      signal: readinessOptions.signal,
    }, parseReadinessResponse);
  }

  async function getProjectVersion(reference: VersionedEntityReference): Promise<VersionRecord | undefined> {
    try {
      return await request(`/projects/${encodeURIComponent(reference.id)}/versions/${encodeURIComponent(reference.version)}`, { method: 'GET' }, (body) => parseOptionalVersion(body, 'project'));
    } catch (error) {
      if (error instanceof TaskApiError && error.status === 404) return undefined;
      throw error;
    }
  }

  async function createProjectVersion(reference: VersionedEntityReference, data: JsonObject, access?: { memberIds: string[] }): Promise<VersionRecord> {
    return await request(`/projects/${encodeURIComponent(reference.id)}/versions`, {
      method: 'POST',
      body: JSON.stringify({ apiVersion: PLATFORM_HTTP_API_VERSION, version: reference.version, data, ...(access ? { access } : {}) }),
    }, (body) => parseVersionEnvelope(body, 'project'));
  }

  async function getModelVersion(reference: VersionedEntityReference): Promise<VersionRecord | undefined> {
    try {
      return await request(`/models/${encodeURIComponent(reference.id)}/versions/${encodeURIComponent(reference.version)}`, { method: 'GET' }, (body) => parseOptionalVersion(body, 'model'));
    } catch (error) {
      if (error instanceof TaskApiError && error.status === 404) return undefined;
      throw error;
    }
  }

  async function createModelVersion(reference: VersionedEntityReference, project: VersionedEntityReference, data: JsonObject): Promise<VersionRecord> {
    return await request(`/models/${encodeURIComponent(reference.id)}/versions`, {
      method: 'POST',
      body: JSON.stringify({ apiVersion: PLATFORM_HTTP_API_VERSION, version: reference.version, project, data }),
    }, (body) => parseVersionEnvelope(body, 'model'));
  }

  async function ensureProjectVersion(reference: VersionedEntityReference, data: JsonObject): Promise<VersionRecord> {
    const existing = await getProjectVersion(reference);
    if (existing) {
      if (!sameJson(existing.data, data)) throw new TaskApiError(`项目版本“${formatReference(reference)}”已存在但内容不一致，已拒绝复用。`, { code: 'VERSION_CONTENT_MISMATCH' });
      return existing;
    }
    try {
      return await createProjectVersion(reference, data);
    } catch (error) {
      if (!(error instanceof TaskApiError) || error.status !== 409) throw error;
      const afterConflict = await getProjectVersion(reference);
      if (!afterConflict || !sameJson(afterConflict.data, data)) throw new TaskApiError(`项目版本“${formatReference(reference)}”创建冲突且内容不一致。`, { code: 'VERSION_CONTENT_MISMATCH', status: 409 });
      return afterConflict;
    }
  }

  async function ensureModelVersion(reference: VersionedEntityReference, project: VersionedEntityReference, data: JsonObject): Promise<VersionRecord> {
    const existing = await getModelVersion(reference);
    if (existing) {
      if (!sameReference(existing.project, project) || !sameJson(existing.data, data)) throw new TaskApiError(`模型版本“${formatReference(reference)}”已存在但项目或内容不一致，已拒绝复用。`, { code: 'VERSION_CONTENT_MISMATCH' });
      return existing;
    }
    try {
      return await createModelVersion(reference, project, data);
    } catch (error) {
      if (!(error instanceof TaskApiError) || error.status !== 409) throw error;
      const afterConflict = await getModelVersion(reference);
      if (!afterConflict || !sameReference(afterConflict.project, project) || !sameJson(afterConflict.data, data)) throw new TaskApiError(`模型版本“${formatReference(reference)}”创建冲突且内容不一致。`, { code: 'VERSION_CONTENT_MISMATCH', status: 409 });
      return afterConflict;
    }
  }

  async function createTask(input: Omit<TaskCreateRequestDto, 'apiVersion'> | TaskCreateRequestDto): Promise<SimulationTask> {
    const body: TaskCreateRequestDto = { apiVersion: PLATFORM_HTTP_API_VERSION, ...input };
    return await request('/tasks', { method: 'POST', body: JSON.stringify(body) }, (value) => parseTaskQueryResponse(value).task);
  }

  async function createTwoDimensionalTask(input: TwoDimensionalTaskCreateInput): Promise<SimulationTask> {
    if (!Number.isSafeInteger(input.outerTrials) || input.outerTrials < 1 || !Number.isSafeInteger(input.innerTrials) || input.innerTrials < 1) throw new TaskApiError('二维仿真外层和内层次数必须是大于 0 的安全整数。', { code: 'TASK_API_CONTRACT_INVALID' });
    const requestedTrials = input.outerTrials * input.innerTrials;
    if (!Number.isSafeInteger(requestedTrials)) throw new TaskApiError('二维仿真总试验数必须是安全整数。', { code: 'TASK_API_CONTRACT_INVALID' });
    const computation: TaskComputationMetadata = {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      kind: 'two-dimensional-simulation',
      outerTrials: input.outerTrials,
      innerTrials: input.innerTrials,
      seed: input.seed,
      uncertaintyAssumptionIds: [...input.uncertaintyAssumptionIds],
      variabilityAssumptionIds: [...input.variabilityAssumptionIds],
      stopOnError: input.stopOnError,
    };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({
      ...(input.id === undefined ? {} : { id: input.id }),
      project: input.project,
      model: input.model,
      randomSeed: input.seed,
      requestedTrials,
      metadata,
    });
  }

  async function createBootstrapTask(input: BootstrapTaskCreateInput): Promise<SimulationTask> {
    if (!input.sourceTaskId.trim() || !input.sourceId.trim()) throw new TaskApiError('Bootstrap 来源任务和序列不能为空。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!Number.isSafeInteger(input.requestedResamples) || input.requestedResamples < 2) throw new TaskApiError('Bootstrap requestedResamples 必须至少为 2。', { code: 'TASK_API_CONTRACT_INVALID' });
    const computation: TaskComputationMetadata = {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      kind: 'bootstrap',
      sourceTaskId: input.sourceTaskId,
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      requestedResamples: input.requestedResamples,
      sampleSize: input.sampleSize,
      seed: input.seed,
      statistic: input.statistic,
      ...(input.percentile === undefined ? {} : { percentile: input.percentile }),
      confidenceLevel: input.confidenceLevel,
      method: 'percentile',
    };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({ id: input.id, project: input.project, model: input.model, randomSeed: input.seed, requestedTrials: input.requestedResamples, metadata });
  }

  async function createDataAnalysisTask(input: DataAnalysisTaskCreateInput): Promise<SimulationTask> {
    const computation: TaskComputationMetadata = {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      kind: 'data-analysis',
      sourceWorkbookId: input.sourceWorkbookId,
      sourceWorkbookName: input.sourceWorkbookName,
      sheet: input.sheet,
      range: input.range,
      sourceHash: input.sourceHash,
      hasHeader: input.hasHeader,
      binCount: input.binCount,
      outlierFenceMultiplier: input.outlierFenceMultiplier,
    };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({ id: input.id, project: input.project, model: input.model, randomSeed: 0, requestedTrials: 1, metadata });
  }

  async function createTornadoTask(input: TornadoTaskCreateInput): Promise<SimulationTask> {
    if (!input.sourceTaskId.trim() || !input.targetForecastId.trim()) throw new TaskApiError('龙卷风来源任务和目标预测不能为空。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!Number.isSafeInteger(input.requestedTrials) || input.requestedTrials < 1) throw new TaskApiError('龙卷风 requestedTrials 必须是正安全整数。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!Number.isFinite(input.lowPercentile) || !Number.isFinite(input.highPercentile) || input.lowPercentile < 0 || input.lowPercentile >= input.highPercentile || input.highPercentile > 1) throw new TaskApiError('龙卷风分位数必须满足 0 ≤ low < high ≤ 1。', { code: 'TASK_API_CONTRACT_INVALID' });
    const computation: TaskComputationMetadata = {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      kind: 'tornado',
      sourceTaskId: input.sourceTaskId,
      targetForecastId: input.targetForecastId,
      lowPercentile: input.lowPercentile,
      highPercentile: input.highPercentile,
    };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({ ...(input.id === undefined ? {} : { id: input.id }), project: input.project, model: input.model, randomSeed: 0, requestedTrials: input.requestedTrials, metadata });
  }

  async function createDistributionFittingTask(input: DistributionFittingTaskCreateInput): Promise<SimulationTask> {
    if (!input.sourceWorkbookId.trim() || !input.sourceWorkbookName.trim() || !input.sheet.trim() || !input.range.trim()) throw new TaskApiError('分布拟合来源不能为空。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (input.orientation !== '行' && input.orientation !== '列' || typeof input.hasHeader !== 'boolean' || typeof input.excludeOutliers !== 'boolean') throw new TaskApiError('分布拟合来源配置无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!Number.isSafeInteger(input.requestedTrials) || input.requestedTrials < 1) throw new TaskApiError('分布拟合 requestedTrials 必须是正安全整数。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!Array.isArray(input.candidates) || !input.candidates.length || new Set(input.candidates).size !== input.candidates.length || input.candidates.some((candidate) => !(SUPPORTED_FIT_DISTRIBUTIONS as readonly string[]).includes(candidate))) throw new TaskApiError('分布拟合 candidates 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!validHypergeometricOption(input.candidates, input.hypergeometric)) throw new TaskApiError('分布拟合 hypergeometric 缺失、越界或与候选不符。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!validBinomialFitOption(input.candidates, input.binomialTrials)) throw new TaskApiError('分布拟合 binomialTrials 缺失、越界或与候选不符。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!Number.isFinite(input.confidenceLevel) || input.confidenceLevel <= 0 || input.confidenceLevel >= 1 || !/^fnv1a64:[0-9a-f]{16}$/i.test(input.sourceHash)) throw new TaskApiError('分布拟合 confidenceLevel/sourceHash 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    const computation: TaskComputationMetadata = { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'distribution-fitting', sourceWorkbookId: input.sourceWorkbookId, sourceWorkbookName: input.sourceWorkbookName, sheet: input.sheet, range: input.range, orientation: input.orientation, hasHeader: input.hasHeader, sourceHash: input.sourceHash, candidates: [...input.candidates], ...(input.binomialTrials === undefined ? {} : { binomialTrials: input.binomialTrials }), ...(input.hypergeometric === undefined ? {} : { hypergeometric: input.hypergeometric }), excludeOutliers: input.excludeOutliers, confidenceLevel: input.confidenceLevel };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({ ...(input.id === undefined ? {} : { id: input.id }), project: input.project, model: input.model, randomSeed: 0, requestedTrials: input.requestedTrials, metadata });
  }

  async function createOptimizationTask(input: OptimizationTaskCreateInput): Promise<SimulationTask> {
    const project = requireReference(input.project, 'project');
    const model = requireReference(input.model, 'model');
    if (!Number.isSafeInteger(input.maximumEvaluations) || input.maximumEvaluations < 1 || input.maximumEvaluations > 1_000_000) throw new TaskApiError('优化 maximumEvaluations 必须在 1 到 1,000,000 之间。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (input.algorithm !== 'deterministic-grid' && input.algorithm !== 'deterministic-adaptive') throw new TaskApiError('优化算法无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (!input.definition || typeof input.definition !== 'object' || Array.isArray(input.definition)) throw new TaskApiError('优化 definition 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    const requestedTrials = input.algorithm === 'deterministic-grid'
      ? (() => { try { return countOptimizationGridCombinations(input.definition as import('../../engine/optimization').OptimizationDefinition); } catch (error) { throw new TaskApiError(error instanceof Error ? error.message : '优化 grid definition 无效。', { code: 'TASK_API_CONTRACT_INVALID' }); } })()
      : input.maximumEvaluations;
    if (requestedTrials > input.maximumEvaluations) throw new TaskApiError('优化搜索空间超过 maximumEvaluations。', { code: 'TASK_API_CONTRACT_INVALID' });
    const computation: TaskComputationMetadata = { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'optimization', algorithm: input.algorithm, maximumEvaluations: input.maximumEvaluations, definition: structuredClone(input.definition) };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({ ...(input.id === undefined ? {} : { id: input.id }), project, model, randomSeed: 0, requestedTrials, metadata });
  }

  async function createRiskGridTask(input: RiskRequest & { id?: string; project: VersionedEntityReference; model: VersionedEntityReference }): Promise<SimulationTask> {
    const { totalTrials } = gridBudget(input.config);
    const metadata = { computation: { apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'risk-grid', inputHash: input.inputHash, config: input.config } };
    parseTaskComputationMetadata(metadata.computation, { randomSeed: input.config.seed, requestedTrials: totalTrials });
    return createTask({ id: input.id, project: requireReference(input.project, 'project'), model: requireReference(input.model, 'model'),
      randomSeed: input.config.seed, requestedTrials: totalTrials, metadata });
  }

  async function getRiskGridResult(taskId: string) {
    requireTaskId(taskId);
    return request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, value => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'risk-grid' || record.taskId !== taskId) throw new TaskApiError('任务未返回同一随机决策结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record;
    });
  }

  async function createDecisionTableTask(input: DecisionTableTaskCreateInput): Promise<SimulationTask> {
    const project = requireReference(input.project, 'project');
    const model = requireReference(input.model, 'model');
    const maximumCombinations = requirePositiveSafeInteger(input.maximumCombinations, 'maximumCombinations');
    const definition = parseDecisionTableDefinition(input.definition, 'definition');
    const requestedTrials = countDecisionTableCombinations(definition);
    if (requestedTrials > maximumCombinations || requestedTrials > 10_000) throw new TaskApiError('决策表组合数超过 maximumCombinations 或 10,000 上限。', { code: 'TASK_API_CONTRACT_INVALID' });
    const computation = {
      apiVersion: PLATFORM_HTTP_API_VERSION,
      kind: 'decision-table' as const,
      definition: structuredClone(definition),
      maximumCombinations,
    };
    const metadata = { ...(input.metadata ?? {}), computation } as JsonObject;
    return await createTask({
      ...(input.id === undefined ? {} : { id: input.id }),
      project,
      model,
      randomSeed: 0,
      requestedTrials,
      metadata,
    });
  }

  async function getTask(taskId: string): Promise<SimulationTask> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}`, { method: 'GET' }, (value) => parseTaskQueryResponse(value).task);
  }

  async function getBusinessResult(taskId: string) {
    requireTaskId(taskId);
    return request(`/tasks/${encodeURIComponent(taskId)}/business-result`, { method: 'GET' }, (value) => {
      const envelope = value as { apiVersion?: unknown; prediction?: unknown };
      if (envelope?.apiVersion !== PLATFORM_HTTP_API_VERSION) throw new Error('业务结果 API 版本无效。');
      const prediction = parseBusinessPrediction(envelope.prediction);
      if (prediction.source.taskId !== taskId) throw new Error('业务结果任务不一致。');
      return prediction;
    });
  }

  async function getResult(taskId: string): Promise<SimulationResultRecord & { result: SimulationResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.result.resultVersion === TWO_DIMENSIONAL_RESULT_VERSION || record.result.resultVersion === BOOTSTRAP_RESULT_VERSION || record.result.resultVersion === DATA_ANALYSIS_RESULT_VERSION || record.result.resultVersion === TORNADO_RESULT_VERSION || record.result.resultVersion === TORNADO_CANCELLED_RESULT_VERSION || record.result.resultVersion === DISTRIBUTION_FITTING_RESULT_VERSION || record.result.resultVersion === OPTIMIZATION_RESULT_VERSION || record.result.resultVersion === PREDICTOR_RESULT_VERSION || record.result.resultVersion === DECISION_TABLE_RESULT_VERSION || record.computationKind === 'bootstrap' || record.computationKind === 'data-analysis' || record.computationKind === 'tornado' || record.computationKind === 'distribution-fitting' || record.computationKind === 'optimization' || record.computationKind === 'predictor' || record.computationKind === 'decision-table' || record.computationKind === 'risk-grid') throw new TaskApiError('该任务返回非普通仿真结果，请使用对应的结果 getter。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { result: SimulationResult };
    });
  }

  async function getBootstrapResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'bootstrap'; result: BootstrapResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'bootstrap' || record.result.resultVersion !== BOOTSTRAP_RESULT_VERSION) throw new TaskApiError('该任务未返回 Bootstrap 结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'bootstrap'; result: BootstrapResult };
    });
  }

  async function getDataAnalysisResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'data-analysis'; result: DataAnalysisResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'data-analysis' || record.result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION) throw new TaskApiError('该任务未返回数据分析结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'data-analysis'; result: DataAnalysisResult };
    });
  }

  async function getTwoDimensionalResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'two-dimensional-simulation'; result: TwoDimensionalSimulationResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'two-dimensional-simulation' || record.result.resultVersion !== TWO_DIMENSIONAL_RESULT_VERSION) throw new TaskApiError('该任务未返回二维仿真结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'two-dimensional-simulation'; result: TwoDimensionalSimulationResult };
    });
  }

  async function getTornadoResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'tornado'; result: TornadoAnalysisResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'tornado' || record.result.resultVersion !== TORNADO_RESULT_VERSION) throw new TaskApiError('该任务未返回龙卷风结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'tornado'; result: TornadoAnalysisResult };
    });
  }

  async function getDistributionFittingResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'distribution-fitting'; result: DistributionFittingResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'distribution-fitting' || record.result.resultVersion !== DISTRIBUTION_FITTING_RESULT_VERSION) throw new TaskApiError('该任务未返回分布拟合结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'distribution-fitting'; result: DistributionFittingResult };
    });
  }

  async function getOptimizationResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'optimization'; result: OptimizationResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'optimization' || record.result.resultVersion !== OPTIMIZATION_RESULT_VERSION) throw new TaskApiError('该任务未返回优化结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'optimization'; result: OptimizationResult };
    });
  }

  async function getDecisionTableResult(taskId: string): Promise<DecisionTableResultRecord> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, parseDecisionTableResultResponse);
  }

  async function createPredictorTask(input: PredictorTaskCreateInput): Promise<SimulationTask> {
    const computation = input.computation as PredictorTaskComputationMetadata;
    if (!computation || (computation.mode !== 'time-series' && computation.mode !== 'regression')) throw new TaskApiError('Predictor computation 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    const requestedTrials = computation.mode === 'time-series' ? predictorMethodWorkUnits(computation.specification!) : computation.predictorColumns!.length + 1;
    const metadata = { ...(input.metadata ?? {}), computation: { ...structuredClone(computation), apiVersion: PLATFORM_HTTP_API_VERSION, kind: 'predictor' } } as JsonObject;
    try { parseTaskComputationMetadata(metadata.computation, { requestedTrials, randomSeed: 0 }); }
    catch (error) { throw new TaskApiError(error instanceof Error ? error.message : 'Predictor computation 无效。', { code: 'TASK_API_CONTRACT_INVALID' }); }
    return await createTask({ ...(input.id === undefined ? {} : { id: input.id }), project: input.project, model: input.model, randomSeed: 0, requestedTrials, metadata });
  }

  async function getPredictorResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'predictor'; result: PredictorResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'predictor' || record.result.resultVersion !== PREDICTOR_RESULT_VERSION) throw new TaskApiError('该任务未返回 Predictor 结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'predictor'; result: PredictorResult };
    });
  }

  async function analyzeTaskScenario(
    taskId: string,
    input: Omit<TaskScenarioRequestDto, 'apiVersion'> | TaskScenarioRequestDto | ScenarioDefinition,
  ): Promise<ScenarioAnalysisResult> {
    requireTaskId(taskId);
    const definition = 'definition' in input ? input.definition : input;
    const body: TaskScenarioRequestDto = { apiVersion: PLATFORM_HTTP_API_VERSION, definition };
    return await request(`/tasks/${encodeURIComponent(taskId)}/scenarios`, {
      method: 'POST',
      body: JSON.stringify(body),
    }, (value) => parseTaskScenarioResponse(value).scenario);
  }

  async function analyzeTaskSensitivity(taskId: string, targetForecastId: string): Promise<TaskSensitivityResponseDto> {
    requireTaskId(taskId);
    const body: TaskSensitivityRequestDto = { apiVersion: PLATFORM_HTTP_API_VERSION, targetForecastId: requireText(targetForecastId, 'targetForecastId') };
    return await request(`/tasks/${encodeURIComponent(taskId)}/sensitivities`, {
      method: 'POST',
      body: JSON.stringify(body),
    }, parseTaskSensitivityResponse);
  }

  async function cancelTask(taskId: string, input: Omit<TaskCancelRequestDto, 'apiVersion'> | TaskCancelRequestDto = { reason: '用户取消任务。' }): Promise<SimulationTask> {
    requireTaskId(taskId);
    const body: TaskCancelRequestDto = { apiVersion: PLATFORM_HTTP_API_VERSION, ...input };
    return await request(`/tasks/${encodeURIComponent(taskId)}/cancel`, { method: 'POST', body: JSON.stringify(body) }, (value) => parseTaskQueryResponse(value).task);
  }

  async function retryTask(taskId: string, input: Omit<TaskRetryRequestDto, 'apiVersion'> | TaskRetryRequestDto = {}): Promise<SimulationTask> {
    requireTaskId(taskId);
    const body: TaskRetryRequestDto = { apiVersion: PLATFORM_HTTP_API_VERSION, ...input };
    return await request(`/tasks/${encodeURIComponent(taskId)}/retry`, { method: 'POST', body: JSON.stringify(body) }, (value) => parseTaskQueryResponse(value).task);
  }

  async function streamTaskEvents(
    taskId: string,
    options: { lastEventId?: string; signal?: AbortSignal; onEvent?: (event: TaskStreamEventDto) => void } = {},
  ): Promise<{ lastEventId?: string; terminalTask?: TaskStreamEventDto['task'] }> {
    requireTaskId(taskId);
    const authHeaders = await getAuthHeaders();
    const headers = new Headers({ accept: 'text/event-stream' });
    Object.entries(authHeaders).forEach(([key, value]) => headers.set(key, value));
    if (options.lastEventId) headers.set('Last-Event-ID', options.lastEventId);
    let response: Response;
    try {
      response = await fetchImpl(resolveUrl(baseUrl, `/tasks/${encodeURIComponent(taskId)}/events`), { method: 'GET', headers, credentials, signal: options.signal });
    } catch (error) {
      if (isAbortError(error, options.signal)) throw error;
      throw new TaskApiError(`任务事件流连接失败：${error instanceof Error ? error.message : '网络请求失败'}。`, { code: 'TASK_SSE_UNAVAILABLE', retryable: true });
    }
    if (response.status === 401 && refreshHeaders) {
      Object.entries(await readAuthHeaders(refreshHeaders)).forEach(([key, value]) => headers.set(key, value));
      response = await fetchImpl(resolveUrl(baseUrl, `/tasks/${encodeURIComponent(taskId)}/events`), { method: 'GET', headers, credentials, signal: options.signal });
    }
    if (!response.ok) throw parseHttpError(response.status, await readJson(response));
    if (!response.body) throw new TaskApiError('任务事件流没有可读取的响应体。', { code: 'TASK_SSE_BODY_MISSING' });
    let lastEventId = options.lastEventId;
    let terminalTask: TaskStreamEventDto['task'] | undefined;
    for await (const event of parseSseStream(response.body, options.signal)) {
      lastEventId = event.eventId;
      options.onEvent?.(event);
      const task = event.task;
      if (task.status === 'cancelled' || task.status === 'succeeded' || task.status === 'failed') {
        terminalTask = task;
        break;
      }
    }
    return { ...(lastEventId === undefined ? {} : { lastEventId }), ...(terminalTask === undefined ? {} : { terminalTask }) };
  }

  async function watchTask(taskId: string, watchOptions: TaskWatchOptions = {}): Promise<TaskWatchResult> {
    let task = await getTask(taskId);
    let lastEventId: string | undefined;
    watchOptions.onTask?.(task);
    if (isTerminal(task.status)) return { task };
    const maxReconnects = watchOptions.maxReconnects ?? defaultMaxReconnects;
    let reconnects = 0;
    while (!isTerminal(task.status)) {
      throwIfAborted(watchOptions.signal);
      try {
        const streamed = await streamTaskEvents(taskId, { lastEventId, signal: watchOptions.signal, onEvent: (event) => {
          task = mergeTaskSnapshot(task, event.task);
          watchOptions.onTask?.(task);
          watchOptions.onEvent?.(event);
        } });
        lastEventId = streamed.lastEventId ?? lastEventId;
        if (streamed.terminalTask) {
          task = mergeTaskSnapshot(task, streamed.terminalTask);
          watchOptions.onTask?.(task);
          break;
        }
        task = await getTask(taskId);
        watchOptions.onTask?.(task);
        if (isTerminal(task.status)) break;
        reconnects += 1;
      } catch (error) {
        if (isAbortError(error, watchOptions.signal)) throw error;
        task = await getTask(taskId).catch((snapshotError) => { throw snapshotError instanceof TaskApiError ? snapshotError : error; });
        watchOptions.onTask?.(task);
        if (isTerminal(task.status)) break;
        if (reconnects >= maxReconnects) throw error;
        reconnects += 1;
        await delay(backoff(defaultRetryDelayMs, reconnects), watchOptions.signal);
      }
    }
    return { task, ...(lastEventId === undefined ? {} : { lastEventId }) };
  }

  async function listModelVersions(modelId: string): Promise<VersionRecord[]> {
    return request(`/models/${encodeURIComponent(modelId)}/versions?newestFirst=true`, { method: 'GET' }, (body) => {
      const value = body as { versions?: unknown[] };
      if (!Array.isArray(value.versions)) throw new Error('模型版本列表无效。');
      return value.versions.map((item) => parseVersionEnvelope({ apiVersion: 'v1', version: item }, 'model'));
    });
  }
  async function listTasks(): Promise<SimulationTask[]> {
    return request('/tasks?newestFirst=true&limit=100', { method: 'GET' }, (body) => {
      const value = body as { tasks?: unknown[] };
      if (!Array.isArray(value.tasks)) throw new Error('任务列表无效。');
      return value.tasks.map((task) => parseTaskQueryResponse({ apiVersion: 'v1', task }).task);
    });
  }

  return {
    baseUrl,
    listModelVersions,
    listTasks,
    getReadiness,
    createProjectVersion,
    getProjectVersion,
    ensureProjectVersion,
    createModelVersion,
    getModelVersion,
    ensureModelVersion,
    createTask,
    createTwoDimensionalTask,
    createBootstrapTask,
    createDataAnalysisTask,
    createTornadoTask,
    createDistributionFittingTask,
    createOptimizationTask,
    createDecisionTableTask,
    createRiskGridTask,
    getRiskGridResult,
    createPredictorTask,
    getPredictorResult,
    getTask,
    getBusinessResult,
    getResult,
    getTwoDimensionalResult,
    getBootstrapResult,
    getDataAnalysisResult,
    getTornadoResult,
    getDistributionFittingResult,
    getOptimizationResult,
    getDecisionTableResult,
    analyzeTaskScenario,
    analyzeTaskSensitivity,
    cancelTask,
    retryTask,
    streamTaskEvents,
    watchTask,
  };

  async function getAuthHeaders(): Promise<TaskApiAuthHeaders> {
    return await readAuthHeaders(options.getAuthHeaders);
  }
}

function normalizeBaseUrl(value: string): string {
  const normalized = value.trim();
  if (!normalized) throw new TaskApiError('任务服务地址不能为空。', { code: 'TASK_API_BASE_INVALID' });
  if (/^(javascript|data|vbscript):/i.test(normalized)) throw new TaskApiError('任务服务地址协议不受支持。', { code: 'TASK_API_BASE_INVALID' });
  return normalized.replace(/\/$/, '');
}

function resolveUrl(baseUrl: string, path: string): string {
  if (baseUrl.startsWith('/')) return `${baseUrl}${path}`;
  try {
    const base = new URL(`${baseUrl}/`);
    // Endpoint paths are expressed from the configured API root (`/tasks`,
    // `/models`, ...), not from the origin root. Strip only their leading
    // slash so an absolute base such as https://host/api/v1 keeps /api/v1.
    // Clearing a base query/hash prevents configuration fragments from being
    // inherited by task requests.
    base.search = '';
    base.hash = '';
    return new URL(path.replace(/^\/+/, ''), base).toString();
  } catch {
    throw new TaskApiError('任务服务地址无效。', { code: 'TASK_API_BASE_INVALID' });
  }
}

function resolveReadinessUrl(baseUrl: string): string {
  if (baseUrl.startsWith('/')) return '/ready';
  try {
    const base = new URL(baseUrl);
    base.pathname = '/ready';
    base.search = '';
    base.hash = '';
    return base.toString();
  } catch {
    throw new TaskApiError('任务服务地址无效。', { code: 'TASK_API_BASE_INVALID' });
  }
}

async function readAuthHeaders(provider: TaskApiClientOptions['getAuthHeaders']): Promise<TaskApiAuthHeaders> {
  if (!provider) return {};
  const value = await provider();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TaskApiError('认证提供器返回的数据无效。', { code: 'TASK_AUTH_INVALID' });
  const headers: TaskApiAuthHeaders = {};
  for (const [key, headerValue] of Object.entries(value)) {
    if (!key.trim() || typeof headerValue !== 'string' || !headerValue.trim()) throw new TaskApiError('认证请求头必须是非空字符串。', { code: 'TASK_AUTH_INVALID' });
    headers[key] = headerValue;
  }
  return headers;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '');
  if (!text.trim()) return undefined;
  try { return JSON.parse(text); } catch { throw new TaskApiError('任务服务返回了无效 JSON。', { code: 'TASK_API_JSON_INVALID', status: response.status }); }
}

function parseHttpError(status: number, body: unknown): TaskApiError {
  if (isRecord(body) && body.apiVersion === PLATFORM_HTTP_API_VERSION && isRecord(body.error)) {
    const code = typeof body.error.code === 'string' ? body.error.code : 'TASK_API_HTTP_ERROR';
    const chineseCode = typeof body.error.chineseCode === 'string' ? body.error.chineseCode : undefined;
    const message = typeof body.error.message === 'string' && body.error.message.trim() ? body.error.message : `任务服务请求失败（HTTP ${status}）。`;
    return new TaskApiError(message, { code, chineseCode, status, details: body.error.fieldErrors, retryable: status >= 500 || status === 408 || status === 429 });
  }
  return new TaskApiError(`任务服务请求失败（HTTP ${status}），响应合同无效。`, { code: 'TASK_API_HTTP_ERROR', status, retryable: status >= 500 || status === 408 || status === 429 });
}

function parseTaskQueryResponse(value: unknown): TaskQueryResponseDto {
  const record = requireApiEnvelope(value);
  const task = parseTask(record.task);
  return { apiVersion: PLATFORM_HTTP_API_VERSION, task };
}

function parseTaskResultResponse(value: unknown): TaskResultResponseDto {
  const record = requireApiEnvelope(value);
  const result = requireRecord(record.result, 'result') as SimulationResultRecord;
  try { assertResultRecord(result); } catch (error) { throw new TaskApiError(error instanceof Error ? error.message : '仿真结果记录无效。', { code: 'TASK_RESULT_INVALID' }); }
  return { apiVersion: PLATFORM_HTTP_API_VERSION, result };
}

function parseReadinessResponse(value: unknown): TaskReadiness {
  const record = requireRecord(value, 'readiness response');
  if (record.status !== 'ready') throw new TaskApiError('任务服务尚未就绪。', { code: 'TASK_API_NOT_READY', retryable: true });
  return {
    status: 'ready',
    persistence: requireJsonObject(record.persistence, 'readiness.persistence'),
  };
}

function parseDecisionTableResultResponse(value: unknown): DecisionTableResultRecord {
  const envelope = requireApiEnvelope(value);
  const record = requireRecord(envelope.result, 'result');
  if (record.contractVersion !== 'v1') throw new TaskApiError('决策表结果合同版本无效。', { code: 'TASK_RESULT_INVALID' });
  const taskId = requireText(record.taskId, 'result.taskId');
  const model = requireReference(record.model, 'result.model');
  const createdAt = requireTimestamp(record.createdAt, 'result.createdAt');
  if (record.computationKind !== 'decision-table') throw new TaskApiError('该任务未返回决策表结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
  const result = parseDecisionTableRunResult(record.result);
  return { contractVersion: 'v1', taskId, model, createdAt, computationKind: 'decision-table', result };
}

function parseDecisionTableRunResult(value: unknown): DecisionTableRunResult {
  const record = requireRecord(value, 'result.result');
  if (record.resultVersion !== DECISION_TABLE_RESULT_VERSION) throw new TaskApiError('决策表结果版本无效。', { code: 'TASK_RESULT_INVALID' });
  if (record.engineVersion !== DECISION_TABLE_ENGINE_VERSION) throw new TaskApiError('决策表引擎版本无效。', { code: 'TASK_RESULT_INVALID' });
  const definition = parseDecisionTableDefinition(record.definition, 'result.definition');
  const totalCombinations = requirePositiveSafeInteger(record.totalCombinations, 'result.totalCombinations');
  const expectedCombinations = countDecisionTableCombinations(definition);
  if (totalCombinations !== expectedCombinations) throw new TaskApiError('决策表结果组合总数与定义不一致。', { code: 'TASK_RESULT_INVALID' });
  if (totalCombinations > 10_000) throw new TaskApiError('决策表结果组合数超过 10,000 上限。', { code: 'TASK_RESULT_INVALID' });
  if (!Array.isArray(record.rows) || record.rows.length !== totalCombinations) throw new TaskApiError('决策表结果 rows 数量与组合总数不一致。', { code: 'TASK_RESULT_INVALID' });
  const rows = record.rows.map((entry, index) => parseDecisionTableRow(entry, definition, index));
  return {
    resultVersion: DECISION_TABLE_RESULT_VERSION,
    runId: requireText(record.runId, 'result.runId'),
    modelHash: requireDecisionTableModelHash(record.modelHash),
    sourceModelId: requireText(record.sourceModelId, 'result.sourceModelId'),
    sourceModelVersion: requireText(record.sourceModelVersion, 'result.sourceModelVersion'),
    createdAt: requireTimestamp(record.createdAt, 'result.createdAt'),
    engineVersion: DECISION_TABLE_ENGINE_VERSION,
    definition,
    rows,
    totalCombinations,
  };
}

function parseDecisionTableDefinition(value: unknown, field: string): DecisionTableDefinition {
  const record = requireRecord(value, field);
  const variablesValue = record.variables;
  if (!Array.isArray(variablesValue) || variablesValue.length < 1) throw new TaskApiError(`${field}.variables 必须是非空数组。`, { code: 'TASK_API_CONTRACT_INVALID' });
  const ids = new Set<string>();
  const variables = variablesValue.map((entry, index) => {
    const variable = requireRecord(entry, `${field}.variables[${index}]`);
    const id = requireText(variable.id, `${field}.variables[${index}].id`);
    if (ids.has(id)) throw new TaskApiError(`${field}.variables 不能包含重复 id。`, { code: 'TASK_API_CONTRACT_INVALID' });
    ids.add(id);
    const name = requireText(variable.name, `${field}.variables[${index}].name`);
    if (!Array.isArray(variable.values) || variable.values.length < 1 || variable.values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new TaskApiError(`${field}.variables[${index}].values 必须是非空有限数值数组。`, { code: 'TASK_API_CONTRACT_INVALID' });
    }
    const values = variable.values as number[];
    if (new Set(values).size !== values.length) throw new TaskApiError(`${field}.variables[${index}].values 不能包含重复值。`, { code: 'TASK_API_CONTRACT_INVALID' });
    return { id, name, values: [...values] };
  });
  return {
    id: requireText(record.id, `${field}.id`),
    name: requireText(record.name, `${field}.name`),
    targetForecastId: requireText(record.targetForecastId, `${field}.targetForecastId`),
    variables,
  };
}

function countDecisionTableCombinations(definition: DecisionTableDefinition): number {
  let total = 1;
  for (const variable of definition.variables) {
    if (total > Math.floor(Number.MAX_SAFE_INTEGER / variable.values.length)) throw new TaskApiError('决策表组合数超过安全整数范围。', { code: 'TASK_API_CONTRACT_INVALID' });
    total *= variable.values.length;
  }
  return total;
}

function parseDecisionTableRow(value: unknown, definition: DecisionTableDefinition, index: number): DecisionTableResult['rows'][number] {
  const row = requireRecord(value, `result.rows[${index}]`);
  const values = parseDecisionTableNumberMap(row.values, `result.rows[${index}].values`);
  const forecasts = parseDecisionTableNumberMap(row.forecasts, `result.rows[${index}].forecasts`);
  definition.variables.forEach((variable) => {
    if (!Object.prototype.hasOwnProperty.call(values, variable.id)) throw new TaskApiError(`result.rows[${index}].values 缺少变量“${variable.id}”。`, { code: 'TASK_RESULT_INVALID' });
  });
  if (!Object.prototype.hasOwnProperty.call(forecasts, definition.targetForecastId)) throw new TaskApiError(`result.rows[${index}].forecasts 缺少目标预测。`, { code: 'TASK_RESULT_INVALID' });
  const targetValue = requireFiniteNumber(row.targetValue, `result.rows[${index}].targetValue`);
  if (targetValue !== forecasts[definition.targetForecastId]) throw new TaskApiError(`result.rows[${index}].targetValue 与目标预测不一致。`, { code: 'TASK_RESULT_INVALID' });
  return { values, forecasts, targetValue };
}

function parseDecisionTableNumberMap(value: unknown, field: string): Record<string, number> {
  const record = requireRecord(value, field);
  const result: Record<string, number> = {};
  for (const [key, numberValue] of Object.entries(record)) result[key] = requireFiniteNumber(numberValue, `${field}.${key}`);
  return result;
}

function parseTaskScenarioResponse(value: unknown): TaskScenarioResponseDto {
  const record = requireApiEnvelope(value);
  const scenario = requireRecord(record.scenario, 'scenario');
  requireRecord(scenario.definition, 'scenario.definition');
  const totalTrials = requirePositiveSafeInteger(scenario.totalTrials, 'scenario.totalTrials');
  const matchedTrials = requireSafeInteger(scenario.matchedTrials, 'scenario.matchedTrials');
  if (matchedTrials < 0 || matchedTrials > totalTrials) throw new TaskApiError('scenario.matchedTrials 超出合法范围。', { code: 'TASK_API_CONTRACT_INVALID' });
  if (typeof scenario.probability !== 'number' || !Number.isFinite(scenario.probability) || scenario.probability < 0 || scenario.probability > 1) throw new TaskApiError('scenario.probability 必须是 0 到 1 之间的有限数值。', { code: 'TASK_API_CONTRACT_INVALID' });
  if (scenario.probability !== matchedTrials / totalTrials) throw new TaskApiError('scenario.probability 与匹配试验数不一致。', { code: 'TASK_API_CONTRACT_INVALID' });
  const forecast = requireRecord(scenario.forecast, 'scenario.forecast');
  requireText(forecast.id, 'scenario.forecast.id');
  requireText(forecast.name, 'scenario.forecast.name');
  if (!Array.isArray(forecast.values) || forecast.values.length !== matchedTrials || forecast.values.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry))) throw new TaskApiError('scenario.forecast.values 必须与匹配试验数一致且全部有限。', { code: 'TASK_API_CONTRACT_INVALID' });
  requireRecord(forecast.statistics, 'scenario.forecast.statistics');
  if (!Array.isArray(scenario.matchingTrialIndexes) || scenario.matchingTrialIndexes.length !== matchedTrials
    || scenario.matchingTrialIndexes.some((entry) => !Number.isSafeInteger(entry) || (entry as number) < 0 || (entry as number) >= totalTrials)) throw new TaskApiError('scenario.matchingTrialIndexes 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
  if (!Array.isArray(scenario.matchingTrialPairs) || scenario.matchingTrialPairs.length !== matchedTrials) throw new TaskApiError('scenario.matchingTrialPairs 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
  const global = requireBoolean(scenario.matchingTrialIndexesAreGlobal, 'scenario.matchingTrialIndexesAreGlobal');
  scenario.matchingTrialPairs.forEach((entry, index) => {
    const pair = requireRecord(entry, `scenario.matchingTrialPairs[${index}]`);
    const retainedPosition = requireSafeInteger(pair.retainedPosition, `scenario.matchingTrialPairs[${index}].retainedPosition`);
    if (retainedPosition < 0) throw new TaskApiError('scenario.matchingTrialPairs retainedPosition 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (pair.globalTrialIndex !== null && (!Number.isSafeInteger(pair.globalTrialIndex) || (pair.globalTrialIndex as number) < 0 || (pair.globalTrialIndex as number) >= totalTrials)) throw new TaskApiError('scenario.matchingTrialPairs globalTrialIndex 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
    if (global !== (pair.globalTrialIndex !== null)) throw new TaskApiError('scenario.matchingTrialPairs 的全局索引状态不一致。', { code: 'TASK_API_CONTRACT_INVALID' });
  });
  if (!isJsonValue(scenario)) throw new TaskApiError('scenario 返回合同无效。', { code: 'TASK_API_CONTRACT_INVALID' });
  return { apiVersion: PLATFORM_HTTP_API_VERSION, scenario: scenario as unknown as ScenarioAnalysisResult };
}

function parseTaskSensitivityResponse(value: unknown): TaskSensitivityResponseDto {
  const record = requireApiEnvelope(value);
  requireExactKeys(record, ['apiVersion', 'source', 'results'], 'response');
  const source = requireRecord(record.source, 'source');
  requireExactKeys(source, ['runId', 'modelHash', 'resultVersion', 'createdAt', 'engineVersion', 'runConfiguration', 'completedTrials', 'targetForecastId'], 'source');
  const runConfiguration = parseSensitivityRunConfiguration(source.runConfiguration);
  const completedTrials = requirePositiveSafeInteger(source.completedTrials, 'source.completedTrials');
  if (completedTrials > runConfiguration.requestedTrials) throw new TaskApiError('source.completedTrials 超出请求试验数。', { code: 'TASK_API_CONTRACT_INVALID' });
  if (!Array.isArray(record.results) || record.results.length < 1) throw new TaskApiError('results 必须是非空敏感性结果数组。', { code: 'TASK_API_CONTRACT_INVALID' });
  const results: SensitivityResult[] = record.results.map((entry, index) => {
    const item = requireRecord(entry, `results[${index}]`);
    requireExactKeys(item, ['label', 'rankCorrelation', 'contributionToVariance'], `results[${index}]`);
    const rankCorrelation = requireFiniteNumber(item.rankCorrelation, `results[${index}].rankCorrelation`);
    const contributionToVariance = requireFiniteNumber(item.contributionToVariance, `results[${index}].contributionToVariance`);
    if (rankCorrelation < -1 || rankCorrelation > 1) throw new TaskApiError(`results[${index}].rankCorrelation 超出 -1 到 1。`, { code: 'TASK_API_CONTRACT_INVALID' });
    if (contributionToVariance < 0 || contributionToVariance > 1) throw new TaskApiError(`results[${index}].contributionToVariance 超出 0 到 1。`, { code: 'TASK_API_CONTRACT_INVALID' });
    return { label: requireText(item.label, `results[${index}].label`), rankCorrelation, contributionToVariance };
  });
  return {
    apiVersion: PLATFORM_HTTP_API_VERSION,
    source: {
      runId: requireText(source.runId, 'source.runId'),
      modelHash: requireText(source.modelHash, 'source.modelHash'),
      resultVersion: requireText(source.resultVersion, 'source.resultVersion'),
      createdAt: requireTimestamp(source.createdAt, 'source.createdAt'),
      engineVersion: requireText(source.engineVersion, 'source.engineVersion'),
      runConfiguration,
      completedTrials,
      targetForecastId: requireText(source.targetForecastId, 'source.targetForecastId'),
    },
    results,
  };
}

function parseSensitivityRunConfiguration(value: unknown): SimulationRunConfiguration {
  const record = requireRecord(value, 'source.runConfiguration');
  requireExactKeys(record, ['requestedTrials', 'seed', 'samplingMethod', 'useSameRandomNumbers', 'percentileDirection'], 'source.runConfiguration');
  const samplingMethod = record.samplingMethod;
  if (samplingMethod !== 'monte-carlo' && samplingMethod !== 'latin-hypercube') throw new TaskApiError('source.runConfiguration.samplingMethod 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
  const percentileDirection = record.percentileDirection;
  if (percentileDirection !== 'below' && percentileDirection !== 'above') throw new TaskApiError('source.runConfiguration.percentileDirection 无效。', { code: 'TASK_API_CONTRACT_INVALID' });
  return {
    requestedTrials: requirePositiveSafeInteger(record.requestedTrials, 'source.runConfiguration.requestedTrials'),
    seed: requireSafeInteger(record.seed, 'source.runConfiguration.seed'),
    samplingMethod,
    useSameRandomNumbers: requireBoolean(record.useSameRandomNumbers, 'source.runConfiguration.useSameRandomNumbers'),
    percentileDirection,
  };
}

function requireExactKeys(record: Record<string, unknown>, expected: readonly string[], field: string): void {
  const expectedSet = new Set(expected);
  const unknown = Object.keys(record).filter((key) => !expectedSet.has(key));
  const missing = expected.filter((key) => !Object.prototype.hasOwnProperty.call(record, key));
  if (unknown.length || missing.length) throw new TaskApiError(`${field} 字段集合无效。`, { code: 'TASK_API_CONTRACT_INVALID', details: { unknown, missing } });
}

function requireFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TaskApiError(`${field} 必须是有限数值。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return value;
}

function parseVersionEnvelope(value: unknown, expectedType: VersionRecord['entityType']): VersionRecord {
  const record = requireApiEnvelope(value);
  return parseVersion(requireRecord(record.version, 'version'), expectedType);
}

function parseOptionalVersion(value: unknown, expectedType: VersionRecord['entityType']): VersionRecord | undefined {
  const record = requireApiEnvelope(value);
  return record.version === undefined ? undefined : parseVersion(requireRecord(record.version, 'version'), expectedType);
}

function parseVersion(value: Record<string, unknown>, expectedType: VersionRecord['entityType']): VersionRecord {
  if (value.contractVersion !== 'v1' || value.entityType !== expectedType) throw new TaskApiError(`${expectedType === 'project' ? '项目' : '模型'}版本合同无效。`, { code: 'VERSION_CONTRACT_INVALID' });
  const entity = requireReference(value.entity, 'version.entity');
  const project = expectedType === 'model' ? requireReference(value.project, 'version.project') : undefined;
  const revision = requireSafeInteger(value.revision, 'version.revision');
  const createdAt = requireTimestamp(value.createdAt, 'version.createdAt');
  const updatedAt = requireTimestamp(value.updatedAt, 'version.updatedAt');
  const data = requireJsonObject(value.data, 'version.data');
  return { contractVersion: 'v1', entityType: expectedType, entity, ...(project === undefined ? {} : { project }), revision, createdAt, updatedAt, data };
}

function parseTask(value: unknown): SimulationTask {
  const record = requireRecord(value, 'task');
  const id = requireText(record.id, 'task.id');
  const lineage = requireRecord(record.lineage, 'task.lineage');
  const rootTaskId = requireText(lineage.rootTaskId, 'task.lineage.rootTaskId');
  const parentTaskId = lineage.parentTaskId === undefined ? undefined : requireText(lineage.parentTaskId, 'task.lineage.parentTaskId');
  const attempt = requireSafeInteger(lineage.attempt, 'task.lineage.attempt');
  if (!isTaskStatus(record.status)) throw new TaskApiError('任务 status 不在 v1 状态集合中。', { code: 'TASK_CONTRACT_INVALID' });
  const project = requireReference(record.project, 'task.project');
  const model = requireReference(record.model, 'task.model');
  const randomSeed = requireSafeInteger(record.randomSeed, 'task.randomSeed');
  const requestedTrials = requirePositiveSafeInteger(record.requestedTrials, 'task.requestedTrials');
  const completedTrials = requireSafeInteger(record.completedTrials, 'task.completedTrials');
  const errorCount = requireSafeInteger(record.errorCount, 'task.errorCount');
  if (completedTrials < 0 || completedTrials > requestedTrials || errorCount < 0 || errorCount > completedTrials) throw new TaskApiError('任务试验计数超出合法范围。', { code: 'TASK_CONTRACT_INVALID' });
  const timestamps = requireRecord(record.timestamps, 'task.timestamps');
  const parsedTimestamps = {
    createdAt: requireTimestamp(timestamps.createdAt, 'task.timestamps.createdAt'),
    queuedAt: requireTimestamp(timestamps.queuedAt, 'task.timestamps.queuedAt'),
    updatedAt: requireTimestamp(timestamps.updatedAt, 'task.timestamps.updatedAt'),
    ...(timestamps.startedAt === undefined ? {} : { startedAt: requireTimestamp(timestamps.startedAt, 'task.timestamps.startedAt') }),
    ...(timestamps.pausedAt === undefined ? {} : { pausedAt: requireTimestamp(timestamps.pausedAt, 'task.timestamps.pausedAt') }),
    ...(timestamps.cancelledAt === undefined ? {} : { cancelledAt: requireTimestamp(timestamps.cancelledAt, 'task.timestamps.cancelledAt') }),
    ...(timestamps.finishedAt === undefined ? {} : { finishedAt: requireTimestamp(timestamps.finishedAt, 'task.timestamps.finishedAt') }),
  };
  const metadata = record.metadata === undefined ? undefined : requireJsonObject(record.metadata, 'task.metadata');
  const error = record.error === undefined ? undefined : parseTaskError(record.error);
  const cancellation = record.cancellation === undefined ? undefined : parseCancellation(record.cancellation);
  return { id, lineage: { rootTaskId, ...(parentTaskId === undefined ? {} : { parentTaskId }), attempt }, project, model, status: record.status, randomSeed, requestedTrials, completedTrials, errorCount, timestamps: parsedTimestamps, ...(cancellation === undefined ? {} : { cancellation }), ...(error === undefined ? {} : { error }), ...(metadata === undefined ? {} : { metadata }) };
}

function parseTaskError(value: unknown): SimulationTask['error'] {
  const record = requireRecord(value, 'task.error');
  return { code: requireText(record.code, 'task.error.code'), message: requireText(record.message, 'task.error.message'), occurredAt: requireTimestamp(record.occurredAt, 'task.error.occurredAt'), ...(record.retryable === undefined ? {} : { retryable: requireBoolean(record.retryable, 'task.error.retryable') }), ...(record.details === undefined ? {} : { details: requireJsonObject(record.details, 'task.error.details') }) };
}

function parseCancellation(value: unknown): SimulationTask['cancellation'] {
  const record = requireRecord(value, 'task.cancellation');
  return { code: requireText(record.code, 'task.cancellation.code'), reason: requireText(record.reason, 'task.cancellation.reason'), requestedAt: requireTimestamp(record.requestedAt, 'task.cancellation.requestedAt'), ...(record.requestedBy === undefined ? {} : { requestedBy: requireText(record.requestedBy, 'task.cancellation.requestedBy') }), ...(record.details === undefined ? {} : { details: requireJsonObject(record.details, 'task.cancellation.details') }) };
}

async function* parseSseStream(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<TaskStreamEventDto> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventId: string | undefined;
  let eventName: string | undefined;
  let dataLines: string[] = [];
  const flush = (): TaskStreamEventDto | undefined => {
    if (!eventId && !eventName && !dataLines.length) return undefined;
    if (!eventId || !eventName || !dataLines.length) throw new TaskApiError('任务 SSE 事件字段不完整。', { code: 'TASK_SSE_EVENT_INVALID' });
    let parsed: unknown;
    try { parsed = JSON.parse(dataLines.join('\n')); } catch { throw new TaskApiError('任务 SSE data 不是有效 JSON。', { code: 'TASK_SSE_EVENT_INVALID' }); }
    const event = parseStreamEvent(parsed);
    if (event.eventId !== eventId || event.eventType !== eventName) throw new TaskApiError('任务 SSE 事件标识与 data 不一致。', { code: 'TASK_SSE_EVENT_INVALID' });
    eventId = undefined;
    eventName = undefined;
    dataLines = [];
    return event;
  };
  try {
    while (true) {
      throwIfAborted(signal);
      const next = await reader.read();
      buffer += decoder.decode(next.value ?? new Uint8Array(), { stream: !next.done });
      let lineEnd = buffer.indexOf('\n');
      while (lineEnd >= 0) {
        let line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        if (!line) {
          const event = flush();
          if (event) yield event;
        } else if (line.startsWith(':')) {
          // Keep-alive comment.
        } else {
          const separator = line.indexOf(':');
          const field = separator < 0 ? line : line.slice(0, separator);
          const value = separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '');
          if (field === 'id') eventId = value;
          else if (field === 'event') eventName = value;
          else if (field === 'data') dataLines.push(value);
          else if (field !== 'retry') throw new TaskApiError(`任务 SSE 包含不支持字段“${field}”。`, { code: 'TASK_SSE_EVENT_INVALID' });
        }
        lineEnd = buffer.indexOf('\n');
      }
      if (next.done) break;
    }
    if (buffer) {
      if (buffer.endsWith('\r')) buffer = buffer.slice(0, -1);
      if (buffer) throw new TaskApiError('任务 SSE 流以不完整事件结束。', { code: 'TASK_SSE_EVENT_INVALID' });
    }
    const event = flush();
    if (event) yield event;
  } finally {
    reader.releaseLock();
  }
}

function parseStreamEvent(value: unknown): TaskStreamEventDto {
  const record = requireRecord(value, 'SSE event');
  if (record.apiVersion !== PLATFORM_HTTP_API_VERSION || (record.eventType !== 'task.progress' && record.eventType !== 'task.snapshot')) throw new TaskApiError('任务 SSE eventType/apiVersion 无效。', { code: 'TASK_SSE_EVENT_INVALID' });
  const task = parseProgressTask(record.task);
  const eventId = requireText(record.eventId, 'SSE eventId');
  const occurredAt = requireTimestamp(record.occurredAt, 'SSE occurredAt');
  if (record.eventType === 'task.progress') return { apiVersion: PLATFORM_HTTP_API_VERSION, eventType: 'task.progress', eventId, occurredAt, task };
  const causeValue = requireText(record.cause, 'SSE cause');
  if (!(TASK_AUDIT_ACTIONS as readonly string[]).includes(causeValue)) throw new TaskApiError('任务 SSE cause 无效。', { code: 'TASK_SSE_EVENT_INVALID' });
  return { apiVersion: PLATFORM_HTTP_API_VERSION, eventType: 'task.snapshot', eventId, occurredAt, cause: causeValue as TaskAuditAction, task };
}

function parseProgressTask(value: unknown): TaskStreamEventDto['task'] {
  const record = requireRecord(value, 'SSE task');
  const lineage = requireRecord(record.lineage, 'SSE task.lineage');
  const rootTaskId = requireText(lineage.rootTaskId, 'SSE task.lineage.rootTaskId');
  const parentTaskId = lineage.parentTaskId === undefined ? undefined : requireText(lineage.parentTaskId, 'SSE task.lineage.parentTaskId');
  const attempt = requireSafeInteger(lineage.attempt, 'SSE task.lineage.attempt');
  if (!isTaskStatus(record.status)) throw new TaskApiError('任务 SSE status 无效。', { code: 'TASK_SSE_EVENT_INVALID' });
  return { id: requireText(record.id, 'SSE task.id'), lineage: { rootTaskId, ...(parentTaskId === undefined ? {} : { parentTaskId }), attempt }, status: record.status, requestedTrials: requirePositiveSafeInteger(record.requestedTrials, 'SSE task.requestedTrials'), completedTrials: requireSafeIntegerInRange(record.completedTrials, 0, requirePositiveSafeInteger(record.requestedTrials, 'SSE task.requestedTrials'), 'SSE task.completedTrials'), errorCount: requireSafeIntegerInRange(record.errorCount, 0, requireSafeIntegerInRange(record.completedTrials, 0, requirePositiveSafeInteger(record.requestedTrials, 'SSE task.requestedTrials'), 'SSE task.completedTrials'), 'SSE task.errorCount') };
}

function requireApiEnvelope(value: unknown): Record<string, unknown> {
  const record = requireRecord(value, 'response');
  if (record.apiVersion !== PLATFORM_HTTP_API_VERSION) throw new TaskApiError('任务服务 API 版本不受支持。', { code: 'UNSUPPORTED_API_VERSION' });
  return record;
}

function requireRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TaskApiError(`${field} 必须是对象。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return value as Record<string, unknown>;
}

function requireJsonObject(value: unknown, field: string): JsonObject {
  if (!isJsonValue(value) || value === null || Array.isArray(value) || typeof value !== 'object') throw new TaskApiError(`${field} 必须是 JSON 对象。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return value as JsonObject;
}

function requireReference(value: unknown, field: string): VersionedEntityReference {
  const record = requireRecord(value, field);
  return { id: requireText(record.id, `${field}.id`), version: requireText(record.version, `${field}.version`) };
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new TaskApiError(`${field} 必须是非空字符串。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return value;
}

function requireDecisionTableModelHash(value: unknown): string {
  const modelHash = requireText(value, 'result.modelHash');
  if (!/^fnv1a64:[0-9a-f]{16}$/i.test(modelHash)) throw new TaskApiError('result.modelHash 必须是有效的 fnv1a64 哈希。', { code: 'TASK_RESULT_INVALID' });
  return modelHash;
}

function requireTimestamp(value: unknown, field: string): IsoTimestamp {
  const text = requireText(value, field);
  if (Number.isNaN(Date.parse(text))) throw new TaskApiError(`${field} 必须是有效 ISO 时间戳。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return text;
}

function requireSafeInteger(value: unknown, field: string): number {
  if (!Number.isSafeInteger(value)) throw new TaskApiError(`${field} 必须是安全整数。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return value as number;
}

function requirePositiveSafeInteger(value: unknown, field: string): number {
  const number = requireSafeInteger(value, field);
  if (number < 1) throw new TaskApiError(`${field} 必须大于 0。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return number;
}

function requireSafeIntegerInRange(value: unknown, minimum: number, maximum: number, field: string): number {
  const number = requireSafeInteger(value, field);
  if (number < minimum || number > maximum) throw new TaskApiError(`${field} 超出合法范围。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return number;
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new TaskApiError(`${field} 必须是布尔值。`, { code: 'TASK_API_CONTRACT_INVALID' });
  return value;
}

function requireTaskId(taskId: string): void {
  if (typeof taskId !== 'string' || !taskId.trim()) throw new TaskApiError('任务标识不能为空。', { code: 'TASK_ID_INVALID' });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isTerminal(status: TaskStatus): boolean {
  return status === 'cancelled' || status === 'succeeded' || status === 'failed';
}

function mergeTaskSnapshot(current: SimulationTask, next: TaskStreamEventDto['task'] | SimulationTask): SimulationTask {
  if (current.id !== next.id || current.lineage.rootTaskId !== next.lineage.rootTaskId || current.lineage.attempt !== next.lineage.attempt) throw new TaskApiError('任务事件谱系与当前任务不一致。', { code: 'TASK_SSE_LINEAGE_INVALID' });
  if (next.status === 'queued' || next.status === 'running' || next.status === 'paused' || next.status === 'cancelled' || next.status === 'succeeded' || next.status === 'failed') {
    if (next.completedTrials < current.completedTrials || next.errorCount < current.errorCount || next.completedTrials > current.requestedTrials || next.errorCount > next.completedTrials) throw new TaskApiError('任务事件进度不能倒退或超出请求范围。', { code: 'TASK_SSE_PROGRESS_INVALID' });
  }
  if ('timestamps' in next && 'project' in next && 'model' in next) return next;
  return { ...current, status: next.status, completedTrials: next.completedTrials, errorCount: next.errorCount };
}

function sameReference(left: VersionedEntityReference | undefined, right: VersionedEntityReference): boolean {
  return Boolean(left && left.id === right.id && left.version === right.version);
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function formatReference(reference: VersionedEntityReference): string {
  return `${reference.id}@${reference.version}`;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new TaskApiError('任务事件流已取消。', { code: 'TASK_WATCH_ABORTED' });
}

function isAbortError(error: unknown, signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted) || (error instanceof DOMException && error.name === 'AbortError');
}

function backoff(base: number, attempt: number): number {
  return Math.min(10_000, Math.max(50, base) * 2 ** Math.min(attempt - 1, 5));
}

function delay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, milliseconds);
    if (!signal) return;
    const onAbort = () => { window.clearTimeout(timer); signal.removeEventListener('abort', onAbort); reject(signal.reason instanceof Error ? signal.reason : new TaskApiError('任务事件流已取消。', { code: 'TASK_WATCH_ABORTED' })); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
