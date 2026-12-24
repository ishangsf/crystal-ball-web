import { parseBusinessPrediction } from '../businessIntegration';
import {
PLATFORM_HTTP_API_VERSION,type TaskQueryResponseDto,
type TaskResultResponseDto
} from '../httpContract';
import type { SimulationResult } from '../../engine/types';
import { BOOTSTRAP_RESULT_VERSION, type BootstrapResult } from '../../engine/bootstrap';
import { DATA_ANALYSIS_RESULT_VERSION, type DataAnalysisResult } from '../../engine/dataAnalysis';
import { TORNADO_CANCELLED_RESULT_VERSION, TORNADO_RESULT_VERSION, type TornadoAnalysisResult } from '../../engine/tornado';
import { DISTRIBUTION_FITTING_RESULT_VERSION, type DistributionFittingResult } from '../../engine/fitting';
import { assertResultRecord, type SimulationResultRecord } from '../results';
import { TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalSimulationResult } from '../../engine/twoDimensional';
import { isTaskStatus, type IsoTimestamp, type SimulationTask, type VersionedEntityReference } from '../task';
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
};

export type TaskReadiness = {
  status: 'ready';
  persistence: JsonObject;
};

export type TaskReadinessOptions = {
  signal?: AbortSignal;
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

/** Version storage and historical results only. Computation runs in the browser. */
export function createTaskApiClient(options: TaskApiClientOptions = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? '/api/v1');
  const credentials = options.credentials ?? 'same-origin';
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

  async function getRiskGridResult(taskId: string) {
    requireTaskId(taskId);
    return request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, value => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'risk-grid' || record.taskId !== taskId) throw new TaskApiError('任务未返回同一随机决策结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record;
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

  async function getPredictorResult(taskId: string): Promise<SimulationResultRecord & { computationKind: 'predictor'; result: PredictorResult }> {
    requireTaskId(taskId);
    return await request(`/tasks/${encodeURIComponent(taskId)}/result`, { method: 'GET' }, (value) => {
      const record = parseTaskResultResponse(value).result;
      if (record.computationKind !== 'predictor' || record.result.resultVersion !== PREDICTOR_RESULT_VERSION) throw new TaskApiError('该任务未返回 Predictor 结果。', { code: 'TASK_RESULT_KIND_MISMATCH' });
      return record as SimulationResultRecord & { computationKind: 'predictor'; result: PredictorResult };
    });
  }

  async function listModelVersions(modelId: string): Promise<VersionRecord[]> {
    return request(`/models/${encodeURIComponent(modelId)}/versions?newestFirst=true`, { method: 'GET' }, (body) => {
      const value = requireApiEnvelope(body);
      if (!Array.isArray(value.versions)) throw new Error('模型版本列表无效。');
      return value.versions.map((item) => parseVersionEnvelope({ apiVersion: 'v1', version: item }, 'model'));
    });
  }
  async function listTasks(): Promise<SimulationTask[]> {
    return request('/tasks?newestFirst=true&limit=100', { method: 'GET' }, (body) => {
      const value = requireApiEnvelope(body);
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
    getRiskGridResult,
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
  };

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

function sameReference(left: VersionedEntityReference | undefined, right: VersionedEntityReference): boolean {
  return Boolean(left && left.id === right.id && left.version === right.version);
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function formatReference(reference: VersionedEntityReference): string {
  return `${reference.id}@${reference.version}`;
}

function isAbortError(error: unknown, signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted) || (error instanceof DOMException && error.name === 'AbortError');
}
