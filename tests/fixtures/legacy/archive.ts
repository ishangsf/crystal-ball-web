import {
  InMemoryTaskQueue, InMemoryTaskRepository, TaskApplicationService, TaskWorkerApplicationService,
  InMemorySimulationResultStore, VersionApplicationService, createInMemoryPlatformPersistence,
  PERSISTENCE_CONTRACT_VERSION, OpenModelTaskExecutor, validateTaskCreateRequest, toTaskCreateInput,
} from './index';
import { readTaskHttpPrincipal } from '../../../server/taskHttpRouter';
import type { TaskRuntime as HistoryRuntime } from '../../../server/taskRuntime';

type FixtureOptions = Record<string, string | undefined>;
export type TaskRuntime = HistoryRuntime & {
  service: TaskApplicationService;
  worker: TaskWorkerApplicationService;
  results: InMemorySimulationResultStore;
  runWorkerOnce(workerId?: string): ReturnType<TaskWorkerApplicationService['runOnce']>;
};

// These in-memory fixtures generate historical records without an HTTP submission route.
export async function seedTask(runtime: TaskRuntime, headers: Record<string, string>, body: unknown) {
  const validation = validateTaskCreateRequest(body);
  if (!validation.ok) return validation;
  const task = await runtime.service.create(readTaskHttpPrincipal(headers), toTaskCreateInput(validation.value));
  return { ok: true as const, task };
}

const workerPrincipal = {
  id: 'cbw-worker',
  roles: ['system_administrator'] as const,
  displayName: '计算工作节点',
};

function createWorker(
  service: TaskApplicationService,
  queue: InMemoryTaskQueue,
  versions: VersionApplicationService,
  environment: FixtureOptions,
  results: InMemorySimulationResultStore,
): TaskWorkerApplicationService {
  const leaseDurationMs = readPositiveInteger(environment.CBW_WORKER_LEASE_MS, 30_000, 'CBW_WORKER_LEASE_MS');
  const pausedRetryDelayMs = readPositiveInteger(environment.CBW_WORKER_PAUSED_RETRY_MS, 1_000, 'CBW_WORKER_PAUSED_RETRY_MS');
  const batchSize = readPositiveInteger(environment.CBW_WORKER_BATCH_SIZE, 100, 'CBW_WORKER_BATCH_SIZE');
  const heartbeatEveryTrials = readPositiveInteger(environment.CBW_WORKER_HEARTBEAT_TRIALS, batchSize, 'CBW_WORKER_HEARTBEAT_TRIALS');
  const maxExecutionMs = readPositiveInteger(environment.CBW_TASK_MAX_EXECUTION_MS, 300_000, 'CBW_TASK_MAX_EXECUTION_MS');
  const executor = new OpenModelTaskExecutor(versions, workerPrincipal, { batchSize, heartbeatEveryTrials, maxExecutionMs });
  return new TaskWorkerApplicationService(service, queue, executor, {
    principal: workerPrincipal,
    resultStore: results,
    versions,
    leaseDurationMs,
    pausedRetryDelayMs,
  });
}

export async function createArchiveFixture(environment: FixtureOptions = {}): Promise<TaskRuntime> {
  const queue = new InMemoryTaskQueue();
  const repository = new InMemoryTaskRepository();
  const persistence = createInMemoryPlatformPersistence();
  const versions = new VersionApplicationService(persistence.projects, persistence.models);
  const results = new InMemorySimulationResultStore();
  const service = new TaskApplicationService(repository, queue, versions, results);
  const worker = createWorker(service, queue, versions, environment, results);
  return {
    service,
    versions,
    worker,
    results,
    runWorkerOnce: (workerId = environment.CBW_WORKER_ID?.trim() || workerPrincipal.id) => worker.runOnce(workerId),
    getHealth: async () => ({
      contractVersion: PERSISTENCE_CONTRACT_VERSION,
      backend: 'memory',
      status: 'healthy',
      checkedAt: new Date().toISOString(),
      details: { durable: false },
    }),
    close: async () => undefined,
  };
}

function readPositiveInteger(value: string | undefined, fallback: number, field: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^\d+$/.test(value.trim())) throw new Error(`${field} 必须是大于 0 的整数。`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${field} 必须是大于 0 的安全整数。`);
  return parsed;
}
