import {
  InMemoryTaskQueue,
  InMemoryTaskRepository,
  PostgresTaskQueue,
  PostgresTaskRepository,
  PostgresVersionPersistence,
  TaskApplicationService,
  TaskWorkerApplicationService,
  InMemorySimulationResultStore,
  PostgresSimulationResultStore,
  VersionApplicationService,
  createInMemoryPlatformPersistence,
  type PersistenceHealth,
  PERSISTENCE_CONTRACT_VERSION,
} from '../src/platform';
import { OpenModelTaskExecutor } from '../src/platform/application/openModelTaskExecutor';
import {
  createPostgresDatabaseFromEnvironment,
  shouldMigrateOnStart,
  type PostgresEnvironment,
} from './db/postgres';

export type TaskRuntime = {
  service: TaskApplicationService;
  versions: VersionApplicationService;
  worker: TaskWorkerApplicationService;
  results: InMemorySimulationResultStore | PostgresSimulationResultStore;
  runWorkerOnce(workerId?: string): ReturnType<TaskWorkerApplicationService['runOnce']>;
  getHealth(): Promise<PersistenceHealth>;
  close(): Promise<void>;
};

const workerPrincipal = {
  id: 'cbw-worker',
  roles: ['system_administrator'] as const,
  displayName: '计算工作节点',
};

function createWorker(
  service: TaskApplicationService,
  queue: InMemoryTaskQueue | PostgresTaskQueue,
  versions: VersionApplicationService,
  environment: PostgresEnvironment,
  results: InMemorySimulationResultStore | PostgresSimulationResultStore,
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

export async function createTaskRuntime(environment: PostgresEnvironment): Promise<TaskRuntime> {
  const database = createPostgresDatabaseFromEnvironment(environment);
  if (!database) {
    if (requiresDurablePersistence(environment)) {
      throw new Error('CBW_DATABASE_URL 未配置；当前运行模式要求使用持久化数据库。');
    }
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

  if (shouldMigrateOnStart(environment)) await database.applyPlatformMigration();
  const queue = new PostgresTaskQueue(database);
  const repository = new PostgresTaskRepository(database, database);
  const persistence = new PostgresVersionPersistence(database, database);
  const versions = new VersionApplicationService(persistence.projects, persistence.models);
  const results = new PostgresSimulationResultStore(database);
  const service = new TaskApplicationService(repository, queue, versions, results);
  const worker = createWorker(service, queue, versions, environment, results);
  return {
    service,
    versions,
    worker,
    results,
    runWorkerOnce: (workerId = environment.CBW_WORKER_ID?.trim() || workerPrincipal.id) => worker.runOnce(workerId),
    getHealth: () => database.getHealth(),
    close: () => database.close(),
  };
}

/** Production/container deployments can fail closed while local development keeps memory mode. */
export function requiresDurablePersistence(environment: PostgresEnvironment): boolean {
  const value = environment.CBW_REQUIRE_DURABLE_PERSISTENCE?.trim().toLowerCase();
  if (value === undefined || value === '') return false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('CBW_REQUIRE_DURABLE_PERSISTENCE 只能是 true 或 false。');
}

function readPositiveInteger(value: string | undefined, fallback: number, field: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^\d+$/.test(value.trim())) throw new Error(`${field} 必须是大于 0 的整数。`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${field} 必须是大于 0 的安全整数。`);
  return parsed;
}
