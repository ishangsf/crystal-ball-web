import { PlatformDomainError } from '../errors';
import { requirePermission, type TaskApplicationService, type TaskServicePrincipal } from './taskService';
import type { QueueLease, TaskQueuePort } from '../queue';
import type { SimulationResult } from '../../engine/types';
import { SIMULATION_RESULT_VERSION } from '../../engine/lineage';
import { assertSimulationResultTrialIndexes, RESULT_CONTRACT_VERSION, type SimulationResultStore } from '../results';
import {
  assertValidTaskErrorDiagnosticInput,
  type SimulationTask,
  type TaskErrorDiagnosticInput,
  type TaskId,
} from '../task';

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
  saveResult?(result: SimulationResult): Promise<void>;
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
    let stagedResult: SimulationResult | undefined;
    const deletePersistedResult = async () => {
      if (!this.resultStore) return;
      await this.resultStore.delete(taskId);
    };
    try {
      await this.executor.execute({
        task,
        heartbeat,
        isCancellationRequested: async () => (await readCurrentTask()).status === 'cancelled',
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
        assertExecutionResultMatchesTask(stagedResult, task);
        await this.resultStore.put({
          contractVersion: RESULT_CONTRACT_VERSION,
          taskId,
          model: pinnedModel,
          createdAt: this.clock(),
          result: stagedResult,
        });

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

function assertExecutionResultMatchesTask(result: SimulationResult, task: SimulationTask): void {
  if (!result || typeof result !== 'object') {
    throw new InvalidExecutionResultError('执行器提交的仿真结果必须是对象。', 'INVALID_TASK_INPUT');
  }
  assertCurrentResultLineage(result, task);
  const mismatches: string[] = [];
  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials !== task.requestedTrials) mismatches.push('requestedTrials');
  if (!Number.isSafeInteger(result.completedTrials) || result.completedTrials !== task.completedTrials) mismatches.push('completedTrials');
  if (!Number.isSafeInteger(result.calculationErrors) || result.calculationErrors !== task.errorCount) mismatches.push('calculationErrors');
  if (!Number.isSafeInteger(result.seed) || result.seed !== task.randomSeed) mismatches.push('seed');
  try {
    assertSimulationResultTrialIndexes(result);
  } catch (error) {
    if (error instanceof PlatformDomainError) throw new InvalidExecutionResultError(error.message);
    throw error;
  }

  const configuration = result.runConfiguration;
  if (configuration!.requestedTrials !== task.requestedTrials) mismatches.push('runConfiguration.requestedTrials');
  if (configuration!.seed !== task.randomSeed) mismatches.push('runConfiguration.seed');
  if (configuration!.samplingMethod !== result.samplingMethod) mismatches.push('runConfiguration.samplingMethod');
  if (configuration!.percentileDirection !== result.percentileDirection) mismatches.push('runConfiguration.percentileDirection');

  const sampling = readTaskSampling(task);
  if (sampling.method !== undefined && result.samplingMethod !== sampling.method) mismatches.push('samplingMethod');
  if (sampling.percentileDirection !== undefined
    && (result.percentileDirection ?? 'below') !== sampling.percentileDirection) {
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
