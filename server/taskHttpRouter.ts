import type { TaskHistory } from './taskRuntime';
import { sameDesign } from '../src/engine/hypergeometric';
import { auditPinnedRiskRun, RISK_RESULT_VERSION } from '../src/platform/riskGridContract';
import {
  PLATFORM_HTTP_API_VERSION,
  PlatformDomainError,
  VersionApplicationService,
  createApiErrorEnvelope,
  createTaskListResponse,
  createTaskQueryResponse,
  createTaskResultResponse,
  type SimulationResultStore,
  assertTornadoResult,
  auditTornadoDeterministicPayload,
  type TaskResultResponseDto,
  toApiErrorEnvelope,
  parseTaskComputationMetadata,
  validateTaskListQuery,
  type PlatformRole,
  type SimulationTask,
  type TaskServicePrincipal,
  isPlatformRole,
  assertOptimizationResult,
  auditOptimizationDeterministicPayload,
  assertPredictorResult,
  auditPredictorDeterministicPayload,
  PREDICTOR_RESULT_VERSION,
  assertDecisionTableResult,
} from '../src/platform';
import { auditBootstrapDeterministicPayload, BOOTSTRAP_RESULT_VERSION } from '../src/engine/bootstrap';
import { DATA_ANALYSIS_RESULT_VERSION, type DataAnalysisResult } from '../src/engine/dataAnalysis';
import { TORNADO_CANCELLED_RESULT_VERSION, TORNADO_RESULT_VERSION, type TornadoAnalysisResult } from '../src/engine/tornado';
import type { SimulationResult } from '../src/engine/types';
import { TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalSimulationResult } from '../src/engine/twoDimensional';
import { SIMULATION_RESULT_VERSION } from '../src/engine/lineage';
import { DISTRIBUTION_FITTING_RESULT_VERSION, buildDistributionFittingSeries, distributionFittingSourceHash, type DistributionFittingResult } from '../src/engine/fitting';
import { auditDistributionFittingDeterministicPayload } from '../src/platform/results';
import { extractAnalysisRangeTable } from '../src/model/rangeData';
import { parseOpenModelDocument, validateOpenModelDocument, OPEN_MODEL_VERSION, TYPED_OPEN_MODEL_VERSION, type OpenModelDocument } from '../src/model/openModel';
import { hashRuntimeModel } from '../src/engine/lineage';
import { buildPredictorResultFromDocument, createFormulaRuntime, createOptimizationEvaluator, toWorkbookModel } from '../src/platform/application/modelAudit';
import { PREDICTOR_AUTO_WORK_UNITS, type PredictorResult, type TimeSeriesResult } from '../src/engine/timeSeries';
import { OPTIMIZATION_RESULT_VERSION, type OptimizationResult } from '../src/engine/optimization';
import { DECISION_TABLE_RESULT_VERSION, type DecisionTableRunResult } from '../src/engine/decisionTable';
import { auditDecisionTableSnapshot } from '../src/model/decisionTableSnapshot';
import { createBusinessPrediction } from '../src/platform/businessIntegration';

export type TaskHttpRequest = {
  method: string;
  pathname: string;
  body?: unknown;
  headers?: Record<string, string | undefined>;
  query?: Record<string, string | readonly string[] | undefined>;
  principal?: TaskServicePrincipal;
};

export type TaskHttpResponse = {
  status: number;
  headers: Record<string, string>;
  body: unknown;
};

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export function createTaskHttpRouter(
  service: TaskHistory,
  results?: SimulationResultStore,
  versions?: VersionApplicationService,
) {
  return async (request: TaskHttpRequest): Promise<TaskHttpResponse> => {
    try {
      if (request.method === 'GET' && request.pathname === '/health') {
        return json(200, { status: 'healthy', apiVersion: PLATFORM_HTTP_API_VERSION });
      }
      const principal = request.principal ?? readTaskHttpPrincipal(request.headers ?? {});
      if (request.method === 'GET' && request.pathname === '/api/v1/tasks') {
        const validation = validateTaskListQuery(request.query);
        if (!validation.ok) return json(400, validation.error);
        return json(200, createTaskListResponse(await service.list(principal, validation.value)));
      }
      // Existing records remain readable. No endpoint may submit work, including derived analyses.
      if (request.method !== 'GET' && (request.pathname === '/api/v1/tasks' || request.pathname.startsWith('/api/v1/tasks/'))) {
        return json(405, { apiVersion: PLATFORM_HTTP_API_VERSION, error: {
          code: 'METHOD_NOT_ALLOWED', chineseCode: '历史任务只读', message: '仿真和分析已改为浏览器本地计算。'
        } });
      }
      const resultMatch = request.pathname.match(/^\/api\/v1\/tasks\/([^/]+)\/(result|business-result)$/);
      if (resultMatch) {
        if (!results) return json(503, createApiErrorEnvelope('INTERNAL_CONTRACT_ERROR', { message: '当前运行时未配置结果存储。' }));
        const taskId = decodeURIComponent(resultMatch[1]);
        const task = await service.get(principal, taskId);
        if (!task) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND'));
        if (task.status !== 'succeeded') {
          return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '任务尚未成功完成，结果不可用。' }));
        }
        const result = await results.get(taskId);
        if (!result) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '任务结果尚未生成。' }));
        if (!await resultMatchesTask(result, task, principal, versions, results, service)) {
          return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '任务结果与当前任务谱系不一致，结果不可用。' }));
        }
        if (resultMatch[2] === 'business-result') {
          if ((result.computationKind ?? 'simulation') !== 'simulation' || result.result.resultVersion !== SIMULATION_RESULT_VERSION) return json(409, createApiErrorEnvelope('INVALID_TASK_INPUT', { message: '业务结果归档当前支持普通仿真。' }));
          const model = await versions?.getModelVersion(principal, task.model);
          const document = model && parseModelDocumentForResult(model);
          if (!model?.data.businessContext || !document) return json(409, createApiErrorEnvelope('INVALID_TASK_INPUT', { message: '发布版本未绑定项目、阶段、基线和业务指标。' }));
          return json(200, { apiVersion: PLATFORM_HTTP_API_VERSION, prediction: createBusinessPrediction(task, document, model.data.businessContext, result.result as SimulationResult) });
        }
        return json(200, createTaskResultResponse(result) satisfies TaskResultResponseDto);
      }
      const match = request.pathname.match(/^\/api\/v1\/tasks\/([^/]+)$/);
      if (!match) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '未找到请求的任务服务端点。' }));
      const taskId = decodeURIComponent(match[1]);
      const loaded = await service.getWithAuditTrail(principal, taskId);
      if (!loaded) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND'));
      return json(200, createTaskQueryResponse(loaded.task, loaded.auditTrail.length ? loaded.auditTrail : undefined));
    } catch (error) {
      const envelope = toApiErrorEnvelope(error);
      const status = envelope.error.code === 'PERMISSION_DENIED' ? 403
        : envelope.error.code === 'TASK_NOT_FOUND' ? 404
          : envelope.error.code === 'TASK_ALREADY_EXISTS' ? 409
            : envelope.error.code === 'INTERNAL_CONTRACT_ERROR' ? 500
              : 400;
      return json(status, envelope);
    }
  };
}

async function resultMatchesTask(
  result: TaskResultResponseDto['result'],
  task: SimulationTask,
  principal?: TaskServicePrincipal,
  versions?: VersionApplicationService,
  results?: SimulationResultStore,
  service?: TaskHistory,
): Promise<boolean> {
  if (!result || typeof result !== 'object' || !result.model || !result.result) return false;
  let computation;
  try { computation = parseTaskComputationMetadata(task.metadata?.computation, task); }
  catch { return false; }
  if (computation.kind === 'risk-grid') {
    if (!versions || !principal || result.computationKind !== 'risk-grid'
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version) return false;
    const model = await versions.getModelVersion(principal, task.model);
    const document = model && parseModelDocumentForResult(model);
    if (!document || model?.entity.id !== task.model.id || model.entity.version !== task.model.version) return false;
    try {
      auditPinnedRiskRun(result.result, task, computation, document);
      return true;
    } catch { return false; }
  }
  if (computation.kind === 'decision-table') {
    const decisionTable = result.result as DecisionTableRunResult;
    if (result.computationKind !== 'decision-table'
      || decisionTable.resultVersion !== DECISION_TABLE_RESULT_VERSION
      || result.taskId !== task.id
      || result.model.id !== task.model.id
      || result.model.version !== task.model.version
      || decisionTable.sourceModelId !== task.model.id
      || decisionTable.sourceModelVersion !== task.model.version
      || decisionTable.totalCombinations !== task.requestedTrials
      || decisionTable.totalCombinations > Math.min(computation.maximumCombinations, 10_000)
      || task.randomSeed !== 0
      || task.completedTrials !== task.requestedTrials
      || task.errorCount !== 0
      || JSON.stringify(decisionTable.definition) !== JSON.stringify(computation.definition)) return false;
    if (!versions || !principal) return false;
    let modelRecord;
    try { modelRecord = await versions.getModelVersion(principal, task.model); }
    catch { return false; }
    if (!modelRecord || modelRecord.entity.id !== task.model.id || modelRecord.entity.version !== task.model.version) return false;
    const document = parseModelDocumentForResult(modelRecord);
    if (!document) return false;
    try {
      assertDecisionTableResult(decisionTable);
      const normalized: OpenModelDocument = { ...document, metadata: { ...document.metadata, id: task.model.id } };
      return auditDecisionTableSnapshot(decisionTable, normalized).length === 0;
    } catch { return false; }
  }
  if (computation.kind === 'bootstrap') {
    if (result.computationKind !== 'bootstrap' || result.result.resultVersion !== BOOTSTRAP_RESULT_VERSION
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version) return false;
    if (!results) return false;
    if (!service || !principal) return false;
    const sourceTask = await service.get(principal, computation.sourceTaskId);
    if (!sourceTask || sourceTask.status !== 'succeeded' || sourceTask.completedTrials !== sourceTask.requestedTrials || sourceTask.errorCount !== 0
      || sourceTask.model.id !== task.model.id || sourceTask.model.version !== task.model.version) return false;
    const source = await results.get(computation.sourceTaskId);
    if (!source || (source.computationKind ?? 'simulation') !== 'simulation') return false;
    const sourceResult = source.result as SimulationResult;
    const bootstrap = result.result as import('../src/engine/bootstrap').BootstrapResult;
    if (bootstrap.sourceRunId !== sourceResult.runId || bootstrap.sourceCompletedTrials !== sourceResult.completedTrials
      || bootstrap.configuration.requestedResamples !== computation.requestedResamples
      || bootstrap.configuration.sampleSize !== computation.sampleSize || bootstrap.configuration.seed !== computation.seed
      || bootstrap.configuration.statistic !== computation.statistic || bootstrap.configuration.confidenceLevel !== computation.confidenceLevel
      || bootstrap.source.kind !== computation.sourceKind || bootstrap.source.id !== computation.sourceId) return false;
    return auditBootstrapDeterministicPayload(bootstrap, sourceResult).length === 0;
  }
  if (computation.kind === 'data-analysis') {
    if (result.computationKind !== 'data-analysis' || result.result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version
      || task.requestedTrials !== 1 || task.completedTrials !== 1 || task.errorCount !== 0) return false;
    const analysis = result.result as DataAnalysisResult;
    if (analysis.sourceWorkbookId !== computation.sourceWorkbookId || analysis.sourceWorkbookName !== computation.sourceWorkbookName
      || analysis.sourceHash !== computation.sourceHash || analysis.sheet !== computation.sheet || analysis.range !== computation.range
      || analysis.configuration.hasHeader !== computation.hasHeader || analysis.configuration.binCount !== computation.binCount
      || analysis.configuration.outlierFenceMultiplier !== computation.outlierFenceMultiplier || analysis.randomness !== 'none') return false;
    if (!versions || !principal) return false;
    const modelRecord = await versions.getModelVersion(principal, task.model);
    if (!modelRecord) return false;
    const document = parseModelDocumentForResult(modelRecord);
    if (!document) return false;
    const normalized: OpenModelDocument = { ...document, metadata: { ...document.metadata, id: task.model.id }, results: { dataAnalysis: analysis } };
    return validateOpenModelDocument(normalized).length === 0;
  }
  if (computation.kind === 'tornado') {
    const tornado = result.result as TornadoAnalysisResult;
    if (result.computationKind !== 'tornado' || tornado.resultVersion !== TORNADO_RESULT_VERSION
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version
      || task.randomSeed !== 0 || task.completedTrials !== task.requestedTrials
      || tornado.configuration.targetForecastId !== computation.targetForecastId
      || tornado.configuration.lowPercentile !== computation.lowPercentile
      || tornado.configuration.highPercentile !== computation.highPercentile
      || tornado.processedItems !== task.requestedTrials || tornado.totalItems !== task.requestedTrials) return false;
    if (!results || !service || !principal) return false;
    const sourceTask = await service.get(principal, computation.sourceTaskId);
    if (!sourceTask || sourceTask.status !== 'succeeded' || sourceTask.completedTrials !== sourceTask.requestedTrials || sourceTask.errorCount !== 0
      || sourceTask.project.id !== task.project.id || sourceTask.project.version !== task.project.version
      || sourceTask.model.id !== task.model.id || sourceTask.model.version !== task.model.version) return false;
    const source = await results.get(computation.sourceTaskId);
    if (!source || (source.computationKind ?? 'simulation') !== 'simulation' || source.result.resultVersion !== SIMULATION_RESULT_VERSION) return false;
    if (Object.keys((source.result as SimulationResult).assumptions ?? {}).length !== task.requestedTrials) return false;
    try {
      assertTornadoResult(tornado);
      return auditTornadoDeterministicPayload(tornado, source.result as SimulationResult).length === 0;
    } catch { return false; }
  }
  if (computation.kind === 'distribution-fitting') {
    const fitting = result.result as DistributionFittingResult;
    if (result.computationKind !== 'distribution-fitting' || fitting.resultVersion !== DISTRIBUTION_FITTING_RESULT_VERSION
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version
      || fitting.modelId !== task.model.id || fitting.modelVersion !== task.model.version
      || task.randomSeed !== 0 || task.completedTrials !== task.requestedTrials || task.errorCount !== 0
      || fitting.source.workbookId !== computation.sourceWorkbookId || fitting.source.workbookName !== computation.sourceWorkbookName
      || fitting.source.sheet !== computation.sheet || fitting.source.range !== computation.range
      || fitting.source.orientation !== computation.orientation || fitting.source.hasHeader !== computation.hasHeader
      || fitting.source.sourceHash !== computation.sourceHash
      || JSON.stringify(fitting.configuration.candidates) !== JSON.stringify(computation.candidates)
      || !sameDesign(fitting.configuration.hypergeometric, computation.hypergeometric)
      || fitting.configuration.binomialTrials !== computation.binomialTrials
      || fitting.configuration.excludeOutliers !== computation.excludeOutliers || fitting.configuration.confidenceLevel !== computation.confidenceLevel
      || fitting.totalSeries !== task.requestedTrials || fitting.completedSeries !== task.requestedTrials) return false;
    if (!versions || !principal) return false;
    const modelRecord = await versions.getModelVersion(principal, task.model);
    if (!modelRecord) return false;
    const document = parseModelDocumentForResult(modelRecord);
    if (!document || document.metadata.name !== computation.sourceWorkbookName) return false;
    try {
      const cells = document.workbook.sheetCells;
      const table = extractAnalysisRangeTable(cells, computation.range, false);
      if (!table || table.sheet !== computation.sheet || table.range !== computation.range) return false;
      const sourceIdentity = { workbookId: task.model.id, workbookName: document.metadata.name, sheet: table.sheet, range: table.range, hasHeader: computation.hasHeader };
      const series = buildDistributionFittingSeries(table, computation.orientation, sourceIdentity);
      const hash = distributionFittingSourceHash({ ...sourceIdentity, orientation: computation.orientation }, series, table);
      const audit = auditDistributionFittingDeterministicPayload(fitting, series, computation);
      if (series.length !== task.requestedTrials || hash !== computation.sourceHash) return false;
      return audit.length === 0;
    } catch { return false; }
  }
  if (computation.kind === 'optimization') {
    const optimization = result.result as OptimizationResult;
    if (result.computationKind !== 'optimization' || optimization.resultVersion !== OPTIMIZATION_RESULT_VERSION
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version
      || task.randomSeed !== 0 || task.completedTrials !== task.requestedTrials || task.errorCount !== 0
      || optimization.configuration.algorithm !== computation.algorithm
      || optimization.configuration.maximumEvaluations !== computation.maximumEvaluations
      || JSON.stringify(optimization.definition) !== JSON.stringify(computation.definition)) return false;
    if (!versions || !principal) return false;
    const modelRecord = await versions.getModelVersion(principal, task.model);
    if (!modelRecord) return false;
    const document = parseModelDocumentForResult(modelRecord);
    if (!document || document.metadata.name !== optimization.sourceModelName || document.runtime.engineVersion !== optimization.engineVersion) return false;
    try {
      assertOptimizationResult(optimization);
      const workbook = toWorkbookModel(document, task.model.id);
      const runtime = createFormulaRuntime(workbook, document);
      if (hashRuntimeModel(runtime) !== optimization.modelHash) return false;
      const decisions = document.model.objects.filter((item) => item.kind === 'decision');
      if (optimization.definition.variables.some((variable) => !decisions.some((item) => item.id === variable.id))) return false;
      const selectedDecisions = decisions.filter((item) => optimization.definition.variables.some((variable) => variable.id === item.id));
      return auditOptimizationDeterministicPayload(optimization, createOptimizationEvaluator(workbook, document, selectedDecisions)).length === 0;
    } catch { return false; }
  }
  if (computation.kind === 'predictor') {
    if (result.computationKind !== 'predictor' || result.result.resultVersion !== PREDICTOR_RESULT_VERSION
      || result.taskId !== task.id || result.model.id !== task.model.id || result.model.version !== task.model.version
      || task.randomSeed !== 0 || task.completedTrials !== task.requestedTrials || task.errorCount !== 0 || !versions || !principal) return false;
    try {
      const modelRecord = await versions.getModelVersion(principal, task.model);
      if (!modelRecord) return false;
      const document = parseModelDocumentForResult(modelRecord);
      if (!document) return false;
      const predictor = result.result as PredictorResult;
      assertPredictorResult(predictor);
      const expected = buildPredictorResultFromDocument(document, task.model.id, computation);
      if (computation.mode === 'time-series') {
        if (!computation.specification) return false;
        if (computation.specification.method === 'auto'
          && (task.requestedTrials !== PREDICTOR_AUTO_WORK_UNITS || !('methodComparisons' in expected) || (expected as TimeSeriesResult).methodComparisons?.length !== task.requestedTrials)) return false;
      }
      return auditPredictorDeterministicPayload(predictor, expected).length === 0;
    } catch { return false; }
  }
  if (computation.kind === 'two-dimensional-simulation') {
    const twoDimensional = result.result as TwoDimensionalSimulationResult;
    if (result.computationKind !== 'two-dimensional-simulation'
      || twoDimensional.resultVersion !== TWO_DIMENSIONAL_RESULT_VERSION
      || result.taskId !== task.id
      || result.model.id !== task.model.id
      || result.model.version !== task.model.version
      || twoDimensional.requestedTrials !== task.requestedTrials
      || twoDimensional.completedTrials !== task.completedTrials
      || twoDimensional.calculationErrors !== task.errorCount
      || twoDimensional.seed !== task.randomSeed
      || twoDimensional.requestedOuterTrials !== computation.outerTrials
      || twoDimensional.requestedInnerTrials !== computation.innerTrials
      || JSON.stringify(twoDimensional.uncertaintyAssumptionIds) !== JSON.stringify(computation.uncertaintyAssumptionIds)
      || JSON.stringify(twoDimensional.variabilityAssumptionIds) !== JSON.stringify(computation.variabilityAssumptionIds)) return false;
    if (!versions || !principal) return false;
    const modelRecord = await versions.getModelVersion(principal, task.model);
    if (!modelRecord) return false;
    const document = parseModelDocumentForResult(modelRecord);
    if (!document) return false;
    const normalized: OpenModelDocument = { ...document, metadata: { ...document.metadata, id: task.model.id }, results: { twoDimensional } };
    return validateOpenModelDocument(normalized).length === 0;
  }
  if (result.computationKind === 'risk-grid' || result.result.resultVersion === RISK_RESULT_VERSION || result.computationKind === 'two-dimensional-simulation' || result.computationKind === 'bootstrap' || result.computationKind === 'data-analysis' || result.computationKind === 'tornado' || result.computationKind === 'distribution-fitting' || result.computationKind === 'optimization' || result.computationKind === 'predictor' || result.computationKind === 'decision-table' || result.result.resultVersion === TWO_DIMENSIONAL_RESULT_VERSION || result.result.resultVersion === BOOTSTRAP_RESULT_VERSION || result.result.resultVersion === DATA_ANALYSIS_RESULT_VERSION || result.result.resultVersion === TORNADO_RESULT_VERSION || result.result.resultVersion === TORNADO_CANCELLED_RESULT_VERSION || result.result.resultVersion === DISTRIBUTION_FITTING_RESULT_VERSION || result.result.resultVersion === OPTIMIZATION_RESULT_VERSION || result.result.resultVersion === PREDICTOR_RESULT_VERSION || result.result.resultVersion === DECISION_TABLE_RESULT_VERSION) return false;
  const simulationResult = result.result as SimulationResult;
  if (result.taskId !== task.id
    || result.model.id !== task.model.id
    || result.model.version !== task.model.version
    || simulationResult.modelId !== task.model.id
    || simulationResult.requestedTrials !== task.requestedTrials
    || simulationResult.completedTrials !== task.completedTrials
    || simulationResult.calculationErrors !== task.errorCount
    || simulationResult.seed !== task.randomSeed) return false;

  // Direct router consumers may still read legacy v1 result fixtures. The
  // production app-server always supplies the version service, which turns on
  // the current, complete open-model/result audit below.
  const hasCurrentLineage = versions !== undefined || [
    'resultVersion', 'runId', 'modelHash', 'createdAt', 'runConfiguration',
  ].some((key) => Object.prototype.hasOwnProperty.call(simulationResult, key));
  if (!hasCurrentLineage) return true;

  if (!versions || !principal) return false;
  const modelRecord = await versions.getModelVersion(principal, task.model);
  if (!modelRecord) return false;
  const document = parseModelDocumentForResult(modelRecord);
  if (!document) return false;
  const normalized: OpenModelDocument = {
    ...document,
    // The immutable input can predate the sampling metadata on its new result.
    // Use the same envelope as createOpenModelDocument without changing the source version.
    schemaVersion: simulationResult.samplingVersion && document.schemaVersion === OPEN_MODEL_VERSION ? TYPED_OPEN_MODEL_VERSION : document.schemaVersion,
    metadata: { ...document.metadata, id: task.model.id },
    results: { simulation: simulationResult },
  };
  return validateOpenModelDocument(normalized).length === 0;
}

function parseModelDocumentForResult(record: { data: Record<string, unknown> }): OpenModelDocument | undefined {
  const candidate = record.data.document ?? record.data.openModel ?? record.data;
  try {
    return parseOpenModelDocument(JSON.stringify(candidate));
  } catch {
    return undefined;
  }
}

export function readTaskHttpPrincipal(headers: Record<string, string | undefined>): TaskServicePrincipal {
  const id = headers['x-principal-id']?.trim();
  const roles = headers['x-principal-roles']?.split(',').map((value) => value.trim()).filter(Boolean) as PlatformRole[] | undefined;
  if (!roles?.length || roles.some((role) => !isPlatformRole(role))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'x-principal-roles 必须包含至少一个受支持角色。');
  }
  const displayName = decodePrincipalName(headers['x-principal-name']);
  return {
    id: id || 'anonymous',
    roles,
    ...(displayName === undefined ? {} : { displayName }),
  };
}

function decodePrincipalName(value: string | undefined): string | undefined {
  const encoded = value?.trim();
  if (!encoded) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'x-principal-name 必须是有效的 UTF-8 百分号编码。');
  }
  if (!decoded.trim() || [...decoded].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127;
  })) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'x-principal-name 不能包含控制字符。');
  }
  return decoded.trim();
}

function json(status: number, body: unknown): TaskHttpResponse {
  return { status, headers: JSON_HEADERS, body };
}
