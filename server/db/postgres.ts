import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { Pool, type PoolConfig, type QueryResult } from 'pg';
import {
  PERSISTENCE_CONTRACT_VERSION,
  type JsonObject,
  type PersistenceBackendKind,
  type PersistenceHealth,
  type SqlDatabaseTransactionPort,
  type SqlQueryPort,
  type SqlQueryResult,
} from '../../src/platform';

export interface PgClientPort {
  query(text: string, values?: unknown[]): Promise<QueryResult>;
  release(): void;
}

export interface PgPoolPort {
  query(text: string, values?: unknown[]): Promise<QueryResult>;
  connect(): Promise<PgClientPort>;
  end(): Promise<void>;
}

export type PostgresDatabaseOptions = {
  backend?: Extract<PersistenceBackendKind, 'postgresql' | 'opengauss'>;
};

/** Owns the pool and provides serializable transaction-scoped query clients. */
export class PostgresDatabase implements SqlQueryPort, SqlDatabaseTransactionPort {
  readonly backend: Extract<PersistenceBackendKind, 'postgresql' | 'opengauss'>;

  constructor(private readonly pool: PgPoolPort, options: PostgresDatabaseOptions = {}) {
    this.backend = options.backend ?? 'postgresql';
  }

  async query<TRow extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<SqlQueryResult<TRow>> {
    const result = await this.pool.query(text, values);
    return { rows: result.rows as TRow[], rowCount: result.rowCount };
  }

  async runInTransaction<T>(operation: (database: SqlQueryPort) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const database = new PgClientQueryPort(client);
    try {
      await client.query('BEGIN');
      await client.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      const result = await operation(database);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // 保留原始业务/数据库错误，连接池会回收异常连接。
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async applyPlatformMigration(): Promise<void> {
    const migration = await readFile(new URL('./migrations/001_platform.sql', import.meta.url), 'utf8');
    await this.pool.query(migration);
  }

  async getHealth(): Promise<PersistenceHealth> {
    const startedAt = performance.now();
    try {
      const result = await this.pool.query(`
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = current_schema() AND table_name = 'cbw_schema_migrations'
        ) AS schema_ready
      `);
      const migrationTableReady = result.rows[0]?.schema_ready === true;
      const migrationResult = migrationTableReady
        ? await this.pool.query("SELECT EXISTS (SELECT 1 FROM cbw_schema_migrations WHERE version = '001_platform') AS migration_ready")
        : queryResultFalse();
      const schemaReady = migrationTableReady && migrationResult.rows[0]?.migration_ready === true;
      return {
        contractVersion: PERSISTENCE_CONTRACT_VERSION,
        backend: this.backend,
        status: schemaReady ? 'healthy' : 'degraded',
        checkedAt: new Date().toISOString(),
        latencyMs: performance.now() - startedAt,
        details: { schemaReady, migrationVersion: schemaReady ? '001_platform' : null } as JsonObject,
      };
    } catch {
      return {
        contractVersion: PERSISTENCE_CONTRACT_VERSION,
        backend: this.backend,
        status: 'unavailable',
        checkedAt: new Date().toISOString(),
        latencyMs: performance.now() - startedAt,
        details: { reason: '数据库连接或健康查询失败。' },
      };
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

function queryResultFalse(): QueryResult {
  return { rows: [{ migration_ready: false }], rowCount: 1, command: 'SELECT', oid: 0, fields: [] };
}

class PgClientQueryPort implements SqlQueryPort {
  constructor(private readonly client: PgClientPort) {}

  async query<TRow extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<SqlQueryResult<TRow>> {
    const result = await this.client.query(text, values);
    return { rows: result.rows as TRow[], rowCount: result.rowCount };
  }
}

export type PostgresEnvironment = Record<string, string | undefined>;

export function createPostgresDatabaseFromEnvironment(environment: PostgresEnvironment): PostgresDatabase | undefined {
  const connectionString = environment.CBW_DATABASE_URL?.trim();
  if (!connectionString) return undefined;
  const backend = readBackend(environment.CBW_DATABASE_KIND);
  const pool = new Pool(createPoolConfig(connectionString, environment)) as unknown as PgPoolPort;
  return new PostgresDatabase(pool, { backend });
}

export function shouldMigrateOnStart(environment: PostgresEnvironment): boolean {
  const value = environment.CBW_DATABASE_MIGRATE_ON_START?.trim().toLowerCase();
  if (value === undefined || value === '') return false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error('CBW_DATABASE_MIGRATE_ON_START 只能是 true 或 false。');
}

function createPoolConfig(connectionString: string, environment: PostgresEnvironment): PoolConfig {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error('CBW_DATABASE_URL 必须是有效的 PostgreSQL 连接 URL。');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('CBW_DATABASE_URL 只接受 postgres:// 或 postgresql://。');
  }
  const max = readPositiveInteger(environment.CBW_DATABASE_POOL_MAX, 10, 'CBW_DATABASE_POOL_MAX');
  const connectionTimeoutMillis = readPositiveInteger(
    environment.CBW_DATABASE_CONNECT_TIMEOUT_MS,
    5_000,
    'CBW_DATABASE_CONNECT_TIMEOUT_MS',
  );
  const ssl = readSsl(environment.CBW_DATABASE_SSL);
  return {
    connectionString,
    max,
    connectionTimeoutMillis,
    application_name: 'cbw-risk-platform',
    ...(ssl === undefined ? {} : { ssl }),
  };
}

function readBackend(value: string | undefined): 'postgresql' | 'opengauss' {
  const normalized = value?.trim().toLowerCase();
  if (normalized === undefined || normalized === '' || normalized === 'postgresql') return 'postgresql';
  if (normalized === 'opengauss') return 'opengauss';
  throw new Error('CBW_DATABASE_KIND 只能是 postgresql 或 opengauss。');
}

function readSsl(value: string | undefined): PoolConfig['ssl'] | undefined {
  const normalized = value?.trim().toLowerCase();
  if (normalized === undefined || normalized === '') return undefined;
  if (normalized === 'true') return { rejectUnauthorized: true };
  if (normalized === 'false') return false;
  throw new Error('CBW_DATABASE_SSL 只能是 true 或 false。');
}

function readPositiveInteger(value: string | undefined, fallback: number, field: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^[1-9]\d*$/.test(value.trim())) throw new Error(`${field} 必须是大于 0 的整数。`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${field} 必须是大于 0 的安全整数。`);
  return parsed;
}
