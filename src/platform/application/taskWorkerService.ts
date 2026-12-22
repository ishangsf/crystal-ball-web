import { sameDesign } from '../../engine/hypergeometric';
import { auditPinnedRiskRun, RISK_RESULT_VERSION, type RiskRun } from '../riskGridContract';
import { PlatformDomainError } from '../errors';
import { requirePermission, type TaskApplicationService, type TaskServicePrincipal } from './taskService';
import type { QueueLease, TaskQueuePort } from '../queue';
import type { SimulationResult } from '../../engine/types';
import { TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalSimulationResult } from '../../engine/twoDimensional';
import { SIMULATION_RESULT_VERSION } from '../../engine/lineage';
import { auditBootstrapDeterministicPayload, BOOTSTRAP_RESULT_VERSION, type BootstrapResult } from '../../engine/bootstrap';
import { DATA_ANALYSIS_RESULT_VERSION, type DataAnalysisResult } from '../../engine/dataAnalysis';
import { TORNADO_CANCELLED_RESULT_VERSION, TORNADO_RESULT_VERSION, type TornadoAnalysisResult } from '../../engine/tornado';
import { DECISION_TABLE_RESULT_VERSION, type DecisionTableRunResult } from '../../engine/decisionTable';
import {
  buildDistributionFittingSeries,
  distributionFittingSourceHash,
  DISTRIBUTION_FITTING_RESULT_VERSION,
  type DistributionFittingResult,
} from '../../engine/fitting';
import { parseOpenModelDocument } from '../../model/openModel';
import { auditDecisionTableSnapshot } from '../../model/decisionTableSnapshot';
import { extractAnalysisRangeTable } from '../../model/rangeData';
import { assertBootstrapResult, assertDecisionTableResult, assertDataAnalysisResult, assertDistributionFittingResult, assertOptimizationResult, assertPredictorResult, assertSimulationResultTrialIndexes, assertTwoDimensionalResult, assertTornadoResult, auditDistributionFittingDeterministicPayload, auditOptimizationDeterministicPayload, auditPredictorDeterministicPayload, auditTornadoDeterministicPayload, PREDICTOR_RESULT_VERSION, RESULT_CONTRACT_VERSION, type SimulationResultRecord, type SimulationResultStore, type TaskComputationResult } from '../results';
import { parseTaskComputationMetadata } from '../httpContract';
import {
  assertValidTaskErrorDiagnosticInput,
  type SimulationTask,
  type TaskErrorDiagnosticInput,
  type TaskId,
} from '../task';
import type { JsonValue } from '../serialization';
import type { ModelPersistenceRecord } from '../persistence';
import { VersionApplicationService } from './versionService';
import { hashRuntimeModel } from '../../engine/lineage';
import { OPTIMIZATION_RESULT_VERSION, type OptimizationResult } from '../../engine/optimization';
import { PREDICTOR_AUTO_WORK_UNITS } from '../../engine/timeSeries';
import { buildPredictorResultFromDocument, createOptimizationEvaluator, createFormulaRuntime, toWorkbookModel } from './openModelTaskExecutor';
import type { PredictorResult } from '../../engine/timeSeries';

export type TaskExecutionProgress = {
  completedTrials: number;
  errorCount: number;
};

/**
 * The calculation adapter receives the immutable, version-pinned task and
 * lifecycle callbacks. It owns the real calculation; this service never
 * fabricates trials or result data.
 */
export type TaskExecutionContext = {
  task: SimulationTask;
  reportProgress(progress: TaskExecutionProgress): Promise<void>;
  heartbeat(): Promise<void>;
  isCancellationRequested(): Promise<boolean>;
  /** Read-only source access used by derived computations such as Bootstrap. */
  getTask?(taskId: TaskId): Promise<SimulationTask | undefined>;
  getResult?(taskId: TaskId): Promise<SimulationResultRecord | undefined>;
  saveResult?(result: TaskComputationResult): Promise<void>;
};

export interface TaskExecutionPort {
  execute(context: TaskExecutionContext): Promise<void>;
}

/** A calculation adapter may use this error to expose an approved diagnostic. */
export class TaskExecutionFailure extends Error {
  readonly diagnostic: TaskErrorDiagnosticInput;

  constructor(diagnostic: TaskErrorDiagnosticInput) {
    assertValidTaskErrorDiagnosticInput(diagnostic);
    super(diagnostic.message);
    this.name = 'TaskExecutionFailure';
    this.diagnostic = structuredClone(diagnostic);
  }
}

export type TaskWorkerRunResult =
  | { status: 'idle'; workerId: string }
  | { status: 'completed'; workerId: string; task: SimulationTask }
  | { status: 'failed'; workerId: string; task: SimulationTask }
  | { status: 'cancelled'; workerId: string; task: SimulationTask }
  | {
    status: 'skipped';
    workerId: string;
    taskId: TaskId;
    reason: 'task-not-found' | 'terminal-task' | 'paused-task';
    task?: SimulationTask;
  }
  | { status: 'lease-lost'; workerId: string; taskId: TaskId; message: string };

export type TaskWorkerServiceOptions = {
  principal: TaskServicePrincipal;
  resultStore?: SimulationResultStore;
  /** Read-only model-version access required to audit derived fitting results. */
  versions?: VersionApplicationService;
  leaseDurationMs?: number;
  pausedRetryDelayMs?: number;
  clock?: () => string;
};

/**
 * Coordinates one queue lease at a time. Repository and queue writes are not
 * an atomic cross-store transaction; durable adapters must close that gap.
 */
export class TaskWorkerApplicationService {
  private readonly principal: TaskServicePrincipal;
  private readonly leaseDurationMs: number;
  private readonly pausedRetryDelayMs: number;
  private readonly clock: () => string;
  private readonly resultStore?: SimulationResultStore;
  private readonly versions?: VersionApplicationService;

  constructor(
    private readonly tasks: TaskApplicationService,
    private readonly queue: TaskQueuePort,
    private readonly executor: TaskExecutionPort,
    options: TaskWorkerServiceOptions,
  ) {
    this.principal = options.principal;
    this.leaseDurationMs = options.leaseDurationMs ?? 30_000;
    this.pausedRetryDelayMs = options.pausedRetryDelayMs ?? 1_000;
    this.clock = options.clock ?? (() => new Date().toISOString());
    this.resultStore = options.resultStore;
    this.versions = options.versions;
    assertWorkerOptions(this.leaseDurationMs, this.pausedRetryDelayMs);
    requirePermission(this.principal, 'task:read');
    requirePermission(this.principal, 'task:control');
  }

  async runOnce(workerId: string): Promise<TaskWorkerRunResult> {
    assertWorkerId(workerId);
    let lease = await this.queue.acquire(workerId, this.leaseDurationMs);
    if (!lease) return { status: 'idle', workerId };

    const taskId = lease.taskId;
    let task = await this.tasks.get(this.principal, taskId);
    if (!task) {
      await this.queue.complete(lease);
      return { status: 'skipped', workerId, taskId, reason: 'task-not-found' };
    }

    if (isTerminal(task)) {
      if (task.status === 'cancelled' || task.status === 'failed') await this.resultStore?.delete(taskId);
      await this.queue.complete(lease);
      return { status: 'skipped', workerId, taskId, reason: 'terminal-task', task };
    }

    if (task.status === 'paused') {
      await this.queue.release(lease, { availableAt: this.pausedRetryAt() });
      return { status: 'skipped', workerId, taskId, reason: 'paused-task', task };
    }

    if (task.status === 'queued') {
      task = await this.tasks.transition(this.principal, taskId, { toStatus: 'running' });
    }

    const heartbeat = async () => {
      lease = await this.queue.heartbeat(lease as QueueLease, this.leaseDurationMs);
    };

    const readCurrentTask = async () => {
      const current = await this.tasks.get(this.principal, taskId);
      if (!current) throw new PlatformDomainError('TASK_NOT_FOUND', `任务“${taskId}”不存在。`);
      return current;
    };

    const pinnedModel = task.model;
    let stagedResult: TaskComputationResult | undefined;
    const deletePersistedResult = async () => {
      if (!this.resultStore) return;
      await this.resultStore.delete(taskId);
    };
    try {
      await this.executor.execute({
        task,
        heartbeat,
        isCancellationRequested: async () => (await readCurrentTask()).status === 'cancelled',
        getTask: async (sourceTaskId) => await this.tasks.get(this.principal, sourceTaskId),
        getResult: this.resultStore === undefined ? undefined : async (sourceTaskId) => await this.resultStore!.get(sourceTaskId),
        reportProgress: async (progress) => {
          await heartbeat();
          const current = await readCurrentTask();
          if (current.status === 'cancelled') {
            throw new WorkerCancellationObserved(`任务“${taskId}”已收到取消请求。`);
          }
          await this.tasks.recordProgress(this.principal, taskId, progress);
        },
        saveResult: this.resultStore === undefined ? undefined : async (result) => {
          if (stagedResult) {
            throw new InvalidExecutionResultError('执行器重复提交了仿真结果。');
          }
          stagedResult = structuredClone(result);
        },
      });

      await heartbeat();
      task = await readCurrentTask();
      if (task.status === 'cancelled') {
        await deletePersistedResult();
        return { status: 'cancelled', workerId, task };
      }
      if (task.status !== 'running') {
        throw new Error(`执行器返回时任务状态为“${task.status}”，不能确认成功。`);
      }
      if (task.completedTrials !== task.requestedTrials) {
        throw new IncompleteExecutionError(
          `执行器提前结束：任务要求 ${task.requestedTrials} 次试验，实际仅完成 ${task.completedTrials} 次。`,
        );
      }
      if (this.resultStore && !stagedResult) {
        throw new IncompleteExecutionError('执行器未持久化仿真结果，不能确认任务成功。');
      }
      if (this.resultStore && stagedResult) {
        await assertExecutionResultMatchesTask(stagedResult, task, this.resultStore, this.versions, this.principal);
        const resultRecord: SimulationResultRecord = stagedResult.resultVersion === TWO_DIMENSIONAL_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'two-dimensional-simulation',
          result: stagedResult as TwoDimensionalSimulationResult,
        } : stagedResult.resultVersion === BOOTSTRAP_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'bootstrap',
          result: stagedResult as BootstrapResult,
        } : stagedResult.resultVersion === DATA_ANALYSIS_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'data-analysis',
          result: stagedResult as DataAnalysisResult,
        } : stagedResult.resultVersion === TORNADO_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'tornado',
          result: stagedResult as TornadoAnalysisResult,
        } : stagedResult.resultVersion === DISTRIBUTION_FITTING_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'distribution-fitting',
          result: stagedResult as DistributionFittingResult,
        } : stagedResult.resultVersion === OPTIMIZATION_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'optimization',
          result: stagedResult as OptimizationResult,
        } : stagedResult.resultVersion === PREDICTOR_RESULT_VERSION && isPredictorResult(stagedResult) ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'predictor',
          result: stagedResult as PredictorResult,
        } : stagedResult.resultVersion === RISK_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'risk-grid',
          result: stagedResult as RiskRun,
        } : stagedResult.resultVersion === DECISION_TABLE_RESULT_VERSION ? {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          computationKind: 'decision-table',
          result: stagedResult as DecisionTableRunResult,
        } : {
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          result: stagedResult as SimulationResult,
        };
        await this.resultStore.put(resultRecord);

        task = await readCurrentTask();
        if (task.status === 'cancelled') {
          await deletePersistedResult();
          return { status: 'cancelled', workerId, task };
        }
        if (task.status !== 'running') {
          throw new InvalidExecutionResultError(`结果写入后任务状态变为“${task.status}”，不能确认成功。`);
        }
      }

      task = await this.tasks.completeLeasedExecution(this.principal, taskId, lease);
      return { status: 'completed', workerId, task };
    } catch (error) {
      task = await readCurrentTask();
      if (task.status === 'cancelled' || error instanceof WorkerCancellationObserved) {
        await deletePersistedResult();
        return { status: 'cancelled', workerId, task };
      }
      if (isLeaseError(error)) {
        if (task.status === 'failed') await deletePersistedResult();
        return { status: 'lease-lost', workerId, taskId, message: error.message };
      }
      if (isTerminal(task)) {
        if (task.status === 'failed') await deletePersistedResult();
        return { status: 'skipped', workerId, taskId, reason: 'terminal-task', task };
      }

      try {
        await heartbeat();
      } catch (heartbeatError) {
        if (isLeaseError(heartbeatError)) {
          return { status: 'lease-lost', workerId, taskId, message: heartbeatError.message };
        }
        throw heartbeatError;
      }

      const diagnostic = toWorkerDiagnostic(error);
      task = await this.tasks.failLeasedExecution(this.principal, taskId, lease, diagnostic);
      await deletePersistedResult();
      return { status: 'failed', workerId, task };
    }
  }

  private pausedRetryAt(): string {
    const now = this.clock();
    const milliseconds = Date.parse(now);
    if (!Number.isFinite(milliseconds)) {
      throw new PlatformDomainError('INVALID_QUEUE_INPUT', 'Worker 时钟必须返回有效的 ISO 时间戳。');
    }
    return new Date(milliseconds + this.pausedRetryDelayMs).toISOString();
  }
}

class WorkerCancellationObserved extends Error {}

class IncompleteExecutionError extends Error {}

class InvalidExecutionResultError extends Error {
  constructor(
    message: string,
    readonly diagnosticCode: 'WORKER_RESULT_INVALID' | 'INVALID_TASK_INPUT' = 'WORKER_RESULT_INVALID',
  ) {
    super(message);
    this.name = 'InvalidExecutionResultError';
  }
}

function toWorkerDiagnostic(error: unknown): TaskErrorDiagnosticInput {
  if (error instanceof TaskExecutionFailure) return structuredClone(error.diagnostic);
  if (error instanceof IncompleteExecutionError) {
    return {
      code: 'WORKER_EXECUTION_INCOMPLETE',
      message: error.message,
      retryable: false,
    };
  }
  if (error instanceof InvalidExecutionResultError) {
    return {
      code: error.diagnosticCode,
      message: error.message,
      retryable: false,
    };
  }
  if (error instanceof PlatformDomainError) {
    return {
      code: error.code,
      message: error.message,
      retryable: error.code !== 'INVALID_TASK_INPUT' && error.code !== 'INVALID_TASK_PROGRESS',
    };
  }
  return {
    code: 'WORKER_EXECUTION_FAILED',
    message: '计算执行失败：执行器返回了未分类错误，请查看受控服务日志。',
    retryable: true,
  };
}

async function assertExecutionResultMatchesTask(
  result: TaskComputationResult,
  task: SimulationTask,
  resultStore?: SimulationResultStore,
  versions?: VersionApplicationService,
  principal?: TaskServicePrincipal,
): Promise<void> {
  if (!result || typeof result !== 'object') {
    throw new InvalidExecutionResultError('执行器提交的仿真结果必须是对象。', 'INVALID_TASK_INPUT');
  }
  const computation = parseTaskComputationMetadata(task.metadata?.computation, task);
  if (computation.kind === 'risk-grid') {
    try {
      const model = versions && principal && await versions.getModelVersion(principal, task.model);
      if (!model || model.entity.id !== task.model.id || model.entity.version !== task.model.version) throw new Error('随机决策模型版本缺失或不符。');
      const document = parseOpenModelDocument(JSON.stringify(model.data.document ?? model.data.openModel ?? model.data));
      auditPinnedRiskRun(result as RiskRun, task, computation, document);
    } catch (error) { throw new InvalidExecutionResultError((error as Error).message, 'INVALID_TASK_INPUT'); }
    return;
  }
  if (computation.kind === 'decision-table') {
    await assertDecisionTableExecutionResult(result, task, computation, versions, principal);
    return;
  }
  if (computation.kind === 'two-dimensional-simulation') {
    assertTwoDimensionalExecutionResult(result, task, computation);
    return;
  }
  if (computation.kind === 'bootstrap') {
    assertBootstrapExecutionResult(result, task, computation);
    const source = await resultStore?.get(computation.sourceTaskId);
    if (!source || (source.computationKind ?? 'simulation') !== 'simulation') throw new InvalidExecutionResultError('Bootstrap 来源普通仿真结果不可用或类型不匹配。', 'INVALID_TASK_INPUT');
    const auditIssues = auditBootstrapDeterministicPayload(result, source.result as SimulationResult);
    if (auditIssues.length) throw new InvalidExecutionResultError(`Bootstrap 结果同源重算失败：${auditIssues[0]}`, 'INVALID_TASK_INPUT');
    return;
  }
  if (computation.kind === 'tornado') {
    await assertTornadoExecutionResult(result, task, computation, resultStore);
    return;
  }
  if (computation.kind === 'distribution-fitting') {
    await assertDistributionFittingExecutionResult(result, task, computation, versions, principal);
    return;
  }
  if (computation.kind === 'optimization') {
    await assertOptimizationExecutionResult(result, task, computation, versions, principal);
    return;
  }
  if (computation.kind === 'predictor') {
    await assertPredictorExecutionResult(result, task, computation, versions, principal);
    return;
  }
  if (computation.kind === 'data-analysis') {
    assertDataAnalysisExecutionResult(result, task, computation);
    return;
  }
  if (result.resultVersion === TWO_DIMENSIONAL_RESULT_VERSION || result.resultVersion === BOOTSTRAP_RESULT_VERSION || result.resultVersion === TORNADO_RESULT_VERSION || result.resultVersion === TORNADO_CANCELLED_RESULT_VERSION || result.resultVersion === DISTRIBUTION_FITTING_RESULT_VERSION || result.resultVersion === OPTIMIZATION_RESULT_VERSION || result.resultVersion === PREDICTOR_RESULT_VERSION || result.resultVersion === DECISION_TABLE_RESULT_VERSION || result.resultVersion === RISK_RESULT_VERSION) throw new InvalidExecutionResultError('普通仿真任务不能提交二维、Bootstrap、龙卷风、分布拟合、优化、Predictor 或决策表结果。', 'INVALID_TASK_INPUT');
  const simulationResult = result as SimulationResult;
  assertCurrentResultLineage(simulationResult, task);
  const mismatches: string[] = [];
  if (!Number.isSafeInteger(simulationResult.requestedTrials) || simulationResult.requestedTrials !== task.requestedTrials) mismatches.push('requestedTrials');
  if (!Number.isSafeInteger(simulationResult.completedTrials) || simulationResult.completedTrials !== task.completedTrials) mismatches.push('completedTrials');
  if (!Number.isSafeInteger(simulationResult.calculationErrors) || simulationResult.calculationErrors !== task.errorCount) mismatches.push('calculationErrors');
  if (!Number.isSafeInteger(simulationResult.seed) || simulationResult.seed !== task.randomSeed) mismatches.push('seed');
  try {
    assertSimulationResultTrialIndexes(simulationResult);
  } catch (error) {
    if (error instanceof PlatformDomainError) throw new InvalidExecutionResultError(error.message);
    throw error;
  }

  const configuration = simulationResult.runConfiguration;
  if (configuration!.requestedTrials !== task.requestedTrials) mismatches.push('runConfiguration.requestedTrials');
  if (configuration!.seed !== task.randomSeed) mismatches.push('runConfiguration.seed');
  if (configuration!.samplingMethod !== simulationResult.samplingMethod) mismatches.push('runConfiguration.samplingMethod');
  if (configuration!.percentileDirection !== simulationResult.percentileDirection) mismatches.push('runConfiguration.percentileDirection');

  const sampling = readTaskSampling(task);
  if (sampling.method !== undefined && simulationResult.samplingMethod !== sampling.method) mismatches.push('samplingMethod');
  if (sampling.percentileDirection !== undefined
    && (simulationResult.percentileDirection ?? 'below') !== sampling.percentileDirection) {
    mismatches.push('percentileDirection');
  }
  if (sampling.useSameRandomNumbers !== undefined
    && configuration!.useSameRandomNumbers !== sampling.useSameRandomNumbers) {
    mismatches.push('runConfiguration.useSameRandomNumbers');
  }

  if (mismatches.length) {
    throw new InvalidExecutionResultError(`仿真结果与任务合同不一致：${[...new Set(mismatches)].join('、')}。`);
  }
}

async function assertDecisionTableExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'decision-table' }>,
  versions?: VersionApplicationService,
  principal?: TaskServicePrincipal,
): Promise<void> {
  if (result.resultVersion !== DECISION_TABLE_RESULT_VERSION) throw new InvalidExecutionResultError('决策表任务不能提交其他类型结果。', 'INVALID_TASK_INPUT');
  try { assertDecisionTableResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '决策表结果无效。', 'INVALID_TASK_INPUT'); }
  const decisionTable = result as DecisionTableRunResult;
  if (decisionTable.sourceModelId !== task.model.id
    || decisionTable.sourceModelVersion !== task.model.version
    || decisionTable.definition.id !== computation.definition.id
    || JSON.stringify(decisionTable.definition) !== JSON.stringify(computation.definition)
    || decisionTable.totalCombinations !== task.requestedTrials
    || decisionTable.totalCombinations > Math.min(computation.maximumCombinations, 10_000)
    || task.completedTrials !== task.requestedTrials
    || task.errorCount !== 0
    || task.randomSeed !== 0) {
    throw new InvalidExecutionResultError('决策表结果与任务定义、组合预算或模型谱系不一致。', 'INVALID_TASK_INPUT');
  }
  if (!versions || !principal) throw new InvalidExecutionResultError('决策表任务缺少锁定模型版本审计端口，拒绝持久化结果。', 'INVALID_TASK_INPUT');
  let modelRecord: ModelPersistenceRecord | undefined;
  try { modelRecord = await versions.getModelVersion(principal, task.model); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '决策表模型版本读取失败。', 'INVALID_TASK_INPUT'); }
  if (!modelRecord || modelRecord.entity.id !== task.model.id || modelRecord.entity.version !== task.model.version) {
    throw new InvalidExecutionResultError('决策表任务绑定的模型版本不存在或谱系不一致。', 'INVALID_TASK_INPUT');
  }
  let document: ReturnType<typeof parseOpenModelDocument>;
  try {
    const data = modelRecord.data as Record<string, JsonValue>;
    document = parseOpenModelDocument(JSON.stringify(data.document ?? data.openModel ?? data));
  } catch (error) {
    throw new InvalidExecutionResultError(error instanceof Error ? `决策表模型版本无效：${error.message}` : '决策表模型版本无效。', 'INVALID_TASK_INPUT');
  }
  const normalized = { ...document, metadata: { ...document.metadata, id: task.model.id } };
  const auditIssues = auditDecisionTableSnapshot(decisionTable, normalized);
  if (auditIssues.length) throw new InvalidExecutionResultError(`决策表结果同源重算失败：${auditIssues[0]}`, 'INVALID_TASK_INPUT');
}

async function assertTornadoExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'tornado' }>,
  resultStore?: SimulationResultStore,
): Promise<void> {
  if (result.resultVersion !== TORNADO_RESULT_VERSION) throw new InvalidExecutionResultError('龙卷风任务不能提交其他类型结果。', 'INVALID_TASK_INPUT');
  try { assertTornadoResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '龙卷风结果无效。', 'INVALID_TASK_INPUT'); }
  if (!resultStore) throw new InvalidExecutionResultError('龙卷风任务缺少持久化来源结果。', 'INVALID_TASK_INPUT');
  const source = await resultStore.get(computation.sourceTaskId);
  if (!source || (source.computationKind ?? 'simulation') !== 'simulation' || source.result.resultVersion !== SIMULATION_RESULT_VERSION) throw new InvalidExecutionResultError('龙卷风来源必须是完整普通仿真结果。', 'INVALID_TASK_INPUT');
  const tornado = result as import('../../engine/tornado').TornadoAnalysisResult;
  if (tornado.sourceRunId !== (source.result as SimulationResult).runId
    || tornado.modelHash !== (source.result as SimulationResult).modelHash
    || tornado.configuration.targetForecastId !== computation.targetForecastId
    || tornado.configuration.lowPercentile !== computation.lowPercentile
    || tornado.configuration.highPercentile !== computation.highPercentile
    || task.requestedTrials !== tornado.totalItems) throw new InvalidExecutionResultError('龙卷风结果与任务或来源配置不一致。', 'INVALID_TASK_INPUT');
  const auditIssues = auditTornadoDeterministicPayload(tornado, source.result as SimulationResult);
  if (auditIssues.length) throw new InvalidExecutionResultError(`龙卷风结果同源重算失败：${auditIssues[0]}`, 'INVALID_TASK_INPUT');
}

async function assertDistributionFittingExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'distribution-fitting' }>,
  versions?: VersionApplicationService,
  principal?: TaskServicePrincipal,
): Promise<void> {
  if (result.resultVersion !== DISTRIBUTION_FITTING_RESULT_VERSION) throw new InvalidExecutionResultError('分布拟合任务不能提交其他类型结果。', 'INVALID_TASK_INPUT');
  try { assertDistributionFittingResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '分布拟合结果无效。', 'INVALID_TASK_INPUT'); }
  const fitting = result as DistributionFittingResult;
  if (fitting.modelId !== task.model.id || fitting.modelVersion !== task.model.version
    || fitting.source.workbookId !== computation.sourceWorkbookId || fitting.source.workbookName !== computation.sourceWorkbookName
    || fitting.source.sheet !== computation.sheet || fitting.source.range !== computation.range
    || fitting.source.orientation !== computation.orientation || fitting.source.hasHeader !== computation.hasHeader
    || fitting.source.sourceHash !== computation.sourceHash
    || JSON.stringify(fitting.configuration.candidates) !== JSON.stringify(computation.candidates)
    || !sameDesign(fitting.configuration.hypergeometric, computation.hypergeometric)
    || fitting.configuration.binomialTrials !== computation.binomialTrials
    || fitting.configuration.excludeOutliers !== computation.excludeOutliers || fitting.configuration.confidenceLevel !== computation.confidenceLevel
    || fitting.totalSeries !== task.requestedTrials || fitting.completedSeries !== task.requestedTrials || fitting.calculationErrors !== task.errorCount
    || task.randomSeed !== 0) throw new InvalidExecutionResultError('分布拟合结果与任务来源、配置或模型版本不一致。', 'INVALID_TASK_INPUT');

  if (!versions || !principal) {
    throw new InvalidExecutionResultError('分布拟合任务缺少只读模型版本审计端口，拒绝持久化结果。', 'INVALID_TASK_INPUT');
  }
  let modelRecord: ModelPersistenceRecord | undefined;
  try {
    modelRecord = await versions.getModelVersion(principal, task.model);
  } catch (error) {
    throw new InvalidExecutionResultError(error instanceof Error ? error.message : '分布拟合模型版本读取失败。', 'INVALID_TASK_INPUT');
  }
  if (!modelRecord || modelRecord.entity.id !== task.model.id || modelRecord.entity.version !== task.model.version) {
    throw new InvalidExecutionResultError('分布拟合任务绑定的模型版本不存在或谱系不一致。', 'INVALID_TASK_INPUT');
  }
  let document: ReturnType<typeof parseOpenModelDocument>;
  try {
    const data = modelRecord.data as Record<string, JsonValue>;
    const candidate = data.document ?? data.openModel ?? data;
    document = parseOpenModelDocument(JSON.stringify(candidate));
  } catch (error) {
    throw new InvalidExecutionResultError(error instanceof Error ? `分布拟合模型版本无效：${error.message}` : '分布拟合模型版本无效。', 'INVALID_TASK_INPUT');
  }
  if (document.metadata.name !== computation.sourceWorkbookName) {
    throw new InvalidExecutionResultError('分布拟合来源工作簿与当前模型版本不一致。', 'INVALID_TASK_INPUT');
  }
  const table = extractAnalysisRangeTable(document.workbook.sheetCells ?? {}, computation.range, false);
  if (!table || table.sheet !== computation.sheet || table.range !== computation.range) {
    throw new InvalidExecutionResultError('分布拟合来源工作表或区域无法从当前模型版本安全重建。', 'INVALID_TASK_INPUT');
  }
  const sourceIdentity = {
    workbookId: task.model.id,
    workbookName: document.metadata.name,
    sheet: table.sheet,
    range: table.range,
    orientation: computation.orientation,
    hasHeader: computation.hasHeader,
  } as const;
  const series = buildDistributionFittingSeries(table, computation.orientation, sourceIdentity);
  const sourceHash = distributionFittingSourceHash(sourceIdentity, series, table);
  if (sourceHash !== computation.sourceHash || sourceHash !== fitting.source.sourceHash || series.length !== task.requestedTrials) {
    throw new InvalidExecutionResultError('分布拟合来源区域或 sourceHash 与当前模型版本不一致。', 'INVALID_TASK_INPUT');
  }
  const auditIssues = auditDistributionFittingDeterministicPayload(fitting, series, computation);
  if (auditIssues.length) {
    throw new InvalidExecutionResultError(`分布拟合结果同源重算失败：${auditIssues[0]}`, 'INVALID_TASK_INPUT');
  }
}

async function assertPredictorExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'predictor' }>,
  versions?: VersionApplicationService,
  principal?: TaskServicePrincipal,
): Promise<void> {
  if (result.resultVersion !== PREDICTOR_RESULT_VERSION || !isPredictorResult(result)) throw new InvalidExecutionResultError('Predictor 任务不能提交其他类型结果。', 'INVALID_TASK_INPUT');
  try { assertPredictorResult(result); } catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : 'Predictor 结果无效。', 'INVALID_TASK_INPUT'); }
  if (!versions || !principal) throw new InvalidExecutionResultError('Predictor 任务缺少锁定模型版本审计端口。', 'INVALID_TASK_INPUT');
  const modelRecord = await versions.getModelVersion(principal, task.model);
  if (!modelRecord) throw new InvalidExecutionResultError('Predictor 锁定模型版本不存在。', 'INVALID_TASK_INPUT');
  let document;
  try { document = parseOpenModelDocument(JSON.stringify((modelRecord.data as Record<string, unknown>).document ?? (modelRecord.data as Record<string, unknown>).openModel ?? modelRecord.data)); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : 'Predictor 锁定模型无效。', 'INVALID_TASK_INPUT'); }
  const expected = buildPredictorResultFromDocument(document, task.model.id, computation);
  if (computation.mode === 'time-series' && computation.specification!.method === 'auto'
    && (task.requestedTrials !== PREDICTOR_AUTO_WORK_UNITS || !(expected as import('../../engine/timeSeries').TimeSeriesResult).methodComparisons || (expected as import('../../engine/timeSeries').TimeSeriesResult).methodComparisons!.length !== task.requestedTrials)) throw new InvalidExecutionResultError('Predictor 自动候选计划与冻结工作单元合同不一致。', 'INVALID_TASK_INPUT');
  const issues = auditPredictorDeterministicPayload(result as PredictorResult, expected);
  if (issues.length) throw new InvalidExecutionResultError(`Predictor 结果同源重算失败：${issues[0]}`, 'INVALID_TASK_INPUT');
  if (result.modelHash !== expected.modelHash || result.definition.source?.workbookId !== task.model.id || task.completedTrials !== task.requestedTrials || task.errorCount !== 0) throw new InvalidExecutionResultError('Predictor 结果与任务工作单元或模型谱系不一致。', 'INVALID_TASK_INPUT');
}

function isPredictorResult(value: TaskComputationResult): value is PredictorResult {
  return Boolean(value && typeof value === 'object' && 'definition' in value && 'forecasts' in value && 'selectedMethod' in value);
}

async function assertOptimizationExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'optimization' }>,
  versions?: VersionApplicationService,
  principal?: TaskServicePrincipal,
): Promise<void> {
  if (result.resultVersion !== OPTIMIZATION_RESULT_VERSION) throw new InvalidExecutionResultError('优化任务不能提交其他类型结果。', 'INVALID_TASK_INPUT');
  try { assertOptimizationResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '优化结果无效。', 'INVALID_TASK_INPUT'); }
  const optimization = result as OptimizationResult;
  if (optimization.sourceModelId !== task.model.id
    || optimization.configuration.algorithm !== computation.algorithm
    || optimization.configuration.maximumEvaluations !== computation.maximumEvaluations
    || JSON.stringify(optimization.definition) !== JSON.stringify(computation.definition)
    || task.randomSeed !== 0
    || (computation.algorithm === 'deterministic-grid' && task.requestedTrials !== optimization.evaluatedCombinations)
    || (computation.algorithm === 'deterministic-adaptive' && task.requestedTrials !== computation.maximumEvaluations)) {
    throw new InvalidExecutionResultError('优化结果与任务定义、预算或模型谱系不一致。', 'INVALID_TASK_INPUT');
  }
  if (!versions || !principal) throw new InvalidExecutionResultError('优化任务缺少只读模型版本审计端口，拒绝持久化结果。', 'INVALID_TASK_INPUT');
  let modelRecord: ModelPersistenceRecord | undefined;
  try { modelRecord = await versions.getModelVersion(principal, task.model); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '优化模型版本读取失败。', 'INVALID_TASK_INPUT'); }
  if (!modelRecord || modelRecord.entity.id !== task.model.id || modelRecord.entity.version !== task.model.version) throw new InvalidExecutionResultError('优化任务绑定的模型版本不存在或谱系不一致。', 'INVALID_TASK_INPUT');
  let document: ReturnType<typeof parseOpenModelDocument>;
  try {
    const data = modelRecord.data as Record<string, JsonValue>;
    document = parseOpenModelDocument(JSON.stringify(data.document ?? data.openModel ?? data));
  } catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? `优化模型版本无效：${error.message}` : '优化模型版本无效。', 'INVALID_TASK_INPUT'); }
  if (document.metadata.name !== optimization.sourceModelName || document.runtime.engineVersion !== optimization.engineVersion) throw new InvalidExecutionResultError('优化结果的模型名称或引擎版本与当前模型版本不一致。', 'INVALID_TASK_INPUT');
  const runtime = createFormulaRuntime(toWorkbookModel(document, task.model.id), document);
  if (hashRuntimeModel(runtime) !== optimization.modelHash) throw new InvalidExecutionResultError('优化结果 modelHash 与当前模型版本不一致。', 'INVALID_TASK_INPUT');
  const decisionObjects = document.model.objects.filter((item) => item.kind === 'decision');
  if (optimization.definition.variables.some((variable) => !decisionObjects.some((item) => item.id === variable.id))) throw new InvalidExecutionResultError('优化决策变量未绑定当前模型决策对象。', 'INVALID_TASK_INPUT');
  const selectedDecisionObjects = decisionObjects.filter((item) => optimization.definition.variables.some((variable) => variable.id === item.id));
  const auditIssues = auditOptimizationDeterministicPayload(optimization, createOptimizationEvaluator(toWorkbookModel(document, task.model.id), document, selectedDecisionObjects));
  if (auditIssues.length) throw new InvalidExecutionResultError(`优化结果同源重算失败：${auditIssues[0]}`, 'INVALID_TASK_INPUT');
}

function assertDataAnalysisExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'data-analysis' }>,
): asserts result is DataAnalysisResult {
  if (result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION) throw new InvalidExecutionResultError('数据分析任务不能提交其他类型结果。', 'INVALID_TASK_INPUT');
  try { assertDataAnalysisResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '数据分析结果无效。', 'INVALID_TASK_INPUT'); }
  const mismatches: string[] = [];
  if (result.sourceWorkbookId !== computation.sourceWorkbookId || result.sourceWorkbookId !== task.model.id || result.sourceWorkbookName !== computation.sourceWorkbookName
    || result.sourceHash !== computation.sourceHash || result.sheet !== computation.sheet || result.range !== computation.range
    || result.configuration.hasHeader !== computation.hasHeader || result.configuration.binCount !== computation.binCount
    || result.configuration.outlierFenceMultiplier !== computation.outlierFenceMultiplier
    || result.randomness !== 'none' || task.requestedTrials !== 1 || task.completedTrials !== 1 || task.errorCount !== 0
    || result.configuration.rowCount < 1 || result.configuration.columnCount < 1) mismatches.push('source/configuration');
  if (mismatches.length) throw new InvalidExecutionResultError(`数据分析结果与任务合同不一致：${[...new Set(mismatches)].join('、')}。`, 'INVALID_TASK_INPUT');
}

function assertBootstrapExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'bootstrap' }>,
): asserts result is BootstrapResult {
  if (result.resultVersion !== BOOTSTRAP_RESULT_VERSION) throw new InvalidExecutionResultError('Bootstrap 任务不能提交普通或二维仿真结果。', 'INVALID_TASK_INPUT');
  try { assertBootstrapResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : 'Bootstrap 结果无效。', 'INVALID_TASK_INPUT'); }
  const mismatches: string[] = [];
  if (result.configuration.requestedResamples !== computation.requestedResamples) mismatches.push('requestedResamples');
  if (result.configuration.sampleSize !== computation.sampleSize) mismatches.push('sampleSize');
  if (result.configuration.seed !== computation.seed || computation.seed !== task.randomSeed) mismatches.push('seed');
  if (result.configuration.statistic !== computation.statistic) mismatches.push('statistic');
  if (result.configuration.confidenceLevel !== computation.confidenceLevel) mismatches.push('confidenceLevel');
  if (result.configuration.percentile !== computation.percentile) mismatches.push('percentile');
  if (result.source.kind !== computation.sourceKind || result.source.id !== computation.sourceId) mismatches.push('source');
  if (result.completedResamples !== task.requestedTrials || result.failedResamples !== task.errorCount) mismatches.push('completion');
  if (mismatches.length) throw new InvalidExecutionResultError(`Bootstrap 结果与任务合同不一致：${[...new Set(mismatches)].join('、')}。`, 'INVALID_TASK_INPUT');
}

function assertTwoDimensionalExecutionResult(
  result: TaskComputationResult,
  task: SimulationTask,
  computation: Extract<ReturnType<typeof parseTaskComputationMetadata>, { kind: 'two-dimensional-simulation' }>,
): asserts result is TwoDimensionalSimulationResult {
  try { assertTwoDimensionalResult(result); }
  catch (error) { throw new InvalidExecutionResultError(error instanceof Error ? error.message : '二维仿真结果无效。'); }
  const mismatches: string[] = [];
  if (result.requestedOuterTrials !== computation.outerTrials) mismatches.push('requestedOuterTrials');
  if (result.requestedInnerTrials !== computation.innerTrials) mismatches.push('requestedInnerTrials');
  if (result.requestedTrials !== task.requestedTrials) mismatches.push('requestedTrials');
  if (result.completedTrials !== task.completedTrials) mismatches.push('completedTrials');
  if (result.calculationErrors !== task.errorCount) mismatches.push('calculationErrors');
  if (result.seed !== computation.seed || result.seed !== task.randomSeed) mismatches.push('seed');
  if (JSON.stringify(result.uncertaintyAssumptionIds) !== JSON.stringify(computation.uncertaintyAssumptionIds)) mismatches.push('uncertaintyAssumptionIds');
  if (JSON.stringify(result.variabilityAssumptionIds) !== JSON.stringify(computation.variabilityAssumptionIds)) mismatches.push('variabilityAssumptionIds');
  if (mismatches.length) throw new InvalidExecutionResultError(`二维仿真结果与任务合同不一致：${mismatches.join('、')}。`);
}

/** Current Worker writes require a complete, task-bound result identity. */
function assertCurrentResultLineage(result: SimulationResult, task: SimulationTask): void {
  const missing: string[] = [];
  if (typeof result.runId !== 'string' || !result.runId.trim()) missing.push('runId');
  if (result.resultVersion !== SIMULATION_RESULT_VERSION) missing.push('resultVersion');
  if (typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/.test(result.modelHash)) missing.push('modelHash');
  if (typeof result.engineVersion !== 'string' || !result.engineVersion.trim()) missing.push('engineVersion');
  if (typeof result.createdAt !== 'string' || !result.createdAt.trim() || Number.isNaN(Date.parse(result.createdAt))) missing.push('createdAt');
  if (typeof result.modelId !== 'string' || result.modelId !== task.model.id) missing.push('modelId');
  if (!result.runConfiguration || typeof result.runConfiguration !== 'object' || Array.isArray(result.runConfiguration)) {
    missing.push('runConfiguration');
  } else {
    const configuration = result.runConfiguration;
    if (!Number.isSafeInteger(configuration.requestedTrials)) missing.push('runConfiguration.requestedTrials');
    if (!Number.isSafeInteger(configuration.seed)) missing.push('runConfiguration.seed');
    if (configuration.samplingMethod !== 'monte-carlo' && configuration.samplingMethod !== 'latin-hypercube') {
      missing.push('runConfiguration.samplingMethod');
    }
    if (typeof configuration.useSameRandomNumbers !== 'boolean') missing.push('runConfiguration.useSameRandomNumbers');
    if (configuration.percentileDirection !== 'below' && configuration.percentileDirection !== 'above') {
      missing.push('runConfiguration.percentileDirection');
    }
  }
  if (result.samplingMethod !== 'monte-carlo' && result.samplingMethod !== 'latin-hypercube') missing.push('samplingMethod');
  if (result.percentileDirection !== 'below' && result.percentileDirection !== 'above') missing.push('percentileDirection');
  if (missing.length) {
    throw new InvalidExecutionResultError(
      `仿真结果缺少或包含无效的当前运行谱系：${[...new Set(missing)].join('、')}。`,
      'INVALID_TASK_INPUT',
    );
  }
}

function readTaskSampling(task: SimulationTask): {
  method?: 'monte-carlo' | 'latin-hypercube';
  percentileDirection?: 'below' | 'above';
  useSameRandomNumbers?: boolean;
} {
  const value = task.metadata?.sampling;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const sampling = value as Record<string, unknown>;
  return {
    ...(sampling.method === 'monte-carlo' || sampling.method === 'latin-hypercube'
      ? { method: sampling.method }
      : {}),
    ...(sampling.percentileDirection === 'below' || sampling.percentileDirection === 'above'
      ? { percentileDirection: sampling.percentileDirection }
      : {}),
    ...(typeof sampling.useSameRandomNumbers === 'boolean'
      ? { useSameRandomNumbers: sampling.useSameRandomNumbers }
      : {}),
  };
}

function isTerminal(task: SimulationTask): boolean {
  return task.status === 'cancelled' || task.status === 'succeeded' || task.status === 'failed';
}

function isLeaseError(error: unknown): error is PlatformDomainError {
  return error instanceof PlatformDomainError
    && (error.code === 'QUEUE_LEASE_EXPIRED' || error.code === 'QUEUE_LEASE_MISMATCH');
}

function assertWorkerId(workerId: string): void {
  if (typeof workerId !== 'string' || !workerId.trim()) {
    throw new PlatformDomainError('INVALID_QUEUE_INPUT', 'workerId 不能为空。');
  }
}

function assertWorkerOptions(leaseDurationMs: number, pausedRetryDelayMs: number): void {
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1) {
    throw new PlatformDomainError('INVALID_QUEUE_INPUT', 'leaseDurationMs 必须是大于 0 的安全整数。');
  }
  if (!Number.isSafeInteger(pausedRetryDelayMs) || pausedRetryDelayMs < 1) {
    throw new PlatformDomainError('INVALID_QUEUE_INPUT', 'pausedRetryDelayMs 必须是大于 0 的安全整数。');
  }
}
