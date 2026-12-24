import {
  InMemoryTaskRepository,
  PostgresTaskRepository,
  PostgresVersionPersistence,
  TaskApplicationService,
  InMemorySimulationResultStore,
  PostgresSimulationResultStore,
  VersionApplicationService,
  createInMemoryPlatformPersistence,
  type PersistenceHealth,
  PERSISTENCE_CONTRACT_VERSION,
} from '../src/platform';
import {
  createPostgresDatabaseFromEnvironment,
  shouldMigrateOnStart,
  type PostgresEnvironment,
} from './db/postgres';

export type TaskHistory = Pick<TaskApplicationService, 'list' | 'get' | 'getWithAuditTrail'>;

// Never expose task submission or lifecycle methods, even to other API routes.
function historyOnly(service: TaskApplicationService): TaskHistory {
  return {
    list: service.list.bind(service),
    get: service.get.bind(service),
    getWithAuditTrail: service.getWithAuditTrail.bind(service),
  };
}

export type TaskRuntime = {
  service: TaskHistory;
  versions: VersionApplicationService;
  results: InMemorySimulationResultStore | PostgresSimulationResultStore;
  getHealth(): Promise<PersistenceHealth>;
  close(): Promise<void>;
};

export async function createTaskRuntime(environment: PostgresEnvironment): Promise<TaskRuntime> {
  const database = createPostgresDatabaseFromEnvironment(environment);
  if (!database) {
    if (requiresDurablePersistence(environment)) {
      throw new Error('CBW_DATABASE_URL 未配置；当前运行模式要求使用持久化数据库。');
    }
    const repository = new InMemoryTaskRepository();
    const persistence = createInMemoryPlatformPersistence();
    const versions = new VersionApplicationService(persistence.projects, persistence.models);
    const results = new InMemorySimulationResultStore();
    const service = historyOnly(new TaskApplicationService(repository, undefined, versions, results));
    return {
      service,
      versions,
      results,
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
  const repository = new PostgresTaskRepository(database, database);
  const persistence = new PostgresVersionPersistence(database, database);
  const versions = new VersionApplicationService(persistence.projects, persistence.models);
  const results = new PostgresSimulationResultStore(database);
  const service = historyOnly(new TaskApplicationService(repository, undefined, versions, results));
  return {
    service,
    versions,
    results,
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
