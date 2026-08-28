import type { QueryResult } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  PostgresDatabase,
  createPostgresDatabaseFromEnvironment,
  shouldMigrateOnStart,
  type PgClientPort,
  type PgPoolPort,
} from '../server/db/postgres';
import { createTaskRuntime, requiresDurablePersistence } from '../server/taskRuntime';

function queryResult(rows: Array<Record<string, unknown>> = []): QueryResult {
  return { rows, rowCount: rows.length, command: '', oid: 0, fields: [] };
}

class ScriptedPgClient implements PgClientPort {
  readonly calls: Array<{ sql: string; values: unknown[] }> = [];
  released = false;
  failOn?: string;

  async query(text: string, values: unknown[] = []): Promise<QueryResult> {
    const sql = text.replace(/\s+/g, ' ').trim();
    this.calls.push({ sql, values: structuredClone(values) });
    if (this.failOn && sql.includes(this.failOn)) throw new Error(`失败：${this.failOn}`);
    return queryResult();
  }

  release() {
    this.released = true;
  }
}

class ScriptedPgPool implements PgPoolPort {
  readonly calls: Array<{ sql: string; values: unknown[] }> = [];
  readonly client = new ScriptedPgClient();
  ended = false;
  rows: Array<Record<string, unknown>> = [];
  failure?: Error;

  async query(text: string, values: unknown[] = []): Promise<QueryResult> {
    const sql = text.replace(/\s+/g, ' ').trim();
    this.calls.push({ sql, values: structuredClone(values) });
    if (this.failure) throw this.failure;
    return queryResult(this.rows);
  }

  async connect(): Promise<PgClientPort> {
    return this.client;
  }

  async end(): Promise<void> {
    this.ended = true;
  }
}

describe('PostgreSQL/openGauss 连接与事务适配器', () => {
  it('使用 SERIALIZABLE 事务并在成功后提交、释放连接', async () => {
    const pool = new ScriptedPgPool();
    const database = new PostgresDatabase(pool, { backend: 'opengauss' });

    const result = await database.runInTransaction(async (transaction) => {
      await transaction.query('UPDATE cbw_tasks SET status = $1 WHERE task_id = $2', ['running', 'task-1']);
      return '完成';
    });

    expect(result).toBe('完成');
    expect(pool.client.calls.map((call) => call.sql)).toEqual([
      'BEGIN',
      'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE',
      'UPDATE cbw_tasks SET status = $1 WHERE task_id = $2',
      'COMMIT',
    ]);
    expect(pool.client.calls[2].values).toEqual(['running', 'task-1']);
    expect(pool.client.released).toBe(true);
  });

  it('业务或数据库写入失败时回滚并保留原始错误', async () => {
    const pool = new ScriptedPgPool();
    const database = new PostgresDatabase(pool);
    const failure = new Error('租约检查失败');

    await expect(database.runInTransaction(async () => { throw failure; })).rejects.toBe(failure);

    expect(pool.client.calls.map((call) => call.sql)).toEqual([
      'BEGIN',
      'SET TRANSACTION ISOLATION LEVEL SERIALIZABLE',
      'ROLLBACK',
    ]);
    expect(pool.client.released).toBe(true);
  });

  it('执行版本化平台迁移，并根据迁移表返回健康或降级状态', async () => {
    const pool = new ScriptedPgPool();
    const database = new PostgresDatabase(pool);
    await database.applyPlatformMigration();

    expect(pool.calls[0].sql).toContain('CREATE TABLE IF NOT EXISTS cbw_tasks');
    expect(pool.calls[0].sql).toContain("VALUES ('001_platform')");

    pool.rows = [{ schema_ready: true, migration_ready: true }];
    await expect(database.getHealth()).resolves.toMatchObject({
      backend: 'postgresql', status: 'healthy', details: { schemaReady: true, migrationVersion: '001_platform' },
    });
    pool.rows = [{ schema_ready: false }];
    await expect(database.getHealth()).resolves.toMatchObject({ status: 'degraded', details: { schemaReady: false } });

    pool.failure = new Error('secret database URL');
    const unavailable = await database.getHealth();
    expect(unavailable).toMatchObject({ status: 'unavailable', details: { reason: '数据库连接或健康查询失败。' } });
    expect(JSON.stringify(unavailable)).not.toContain('secret database URL');
  });

  it('关闭连接池并校验数据库环境参数，不在错误中泄露连接串', async () => {
    const pool = new ScriptedPgPool();
    const database = new PostgresDatabase(pool);
    await database.close();
    expect(pool.ended).toBe(true);

    expect(() => createPostgresDatabaseFromEnvironment({ CBW_DATABASE_URL: 'mysql://secret@db/prod' }))
      .toThrow('CBW_DATABASE_URL 只接受 postgres:// 或 postgresql://。');
    expect(() => createPostgresDatabaseFromEnvironment({
      CBW_DATABASE_URL: 'postgres://secret@127.0.0.1/db',
      CBW_DATABASE_KIND: 'oracle',
    })).toThrow('CBW_DATABASE_KIND 只能是 postgresql 或 opengauss。');
    expect(() => createPostgresDatabaseFromEnvironment({
      CBW_DATABASE_URL: 'postgres://secret@127.0.0.1/db',
      CBW_DATABASE_POOL_MAX: '0',
    })).toThrow('CBW_DATABASE_POOL_MAX 必须是大于 0 的整数。');
  });

  it('严格校验启动迁移开关', () => {
    expect(shouldMigrateOnStart({})).toBe(false);
    expect(shouldMigrateOnStart({ CBW_DATABASE_MIGRATE_ON_START: 'true' })).toBe(true);
    expect(shouldMigrateOnStart({ CBW_DATABASE_MIGRATE_ON_START: 'false' })).toBe(false);
    expect(() => shouldMigrateOnStart({ CBW_DATABASE_MIGRATE_ON_START: 'yes' }))
      .toThrow('CBW_DATABASE_MIGRATE_ON_START 只能是 true 或 false。');
  });

  it('没有数据库 URL 时建立可关闭的内存运行时', async () => {
    const runtime = await createTaskRuntime({});
    await expect(runtime.getHealth()).resolves.toMatchObject({
      backend: 'memory', status: 'healthy', details: { durable: false },
    });
    await expect(runtime.close()).resolves.toBeUndefined();
  });

  it('可显式要求持久化运行时，阻止无数据库 URL 的内存降级', async () => {
    expect(requiresDurablePersistence({})).toBe(false);
    expect(requiresDurablePersistence({ CBW_REQUIRE_DURABLE_PERSISTENCE: 'true' })).toBe(true);
    expect(() => requiresDurablePersistence({ CBW_REQUIRE_DURABLE_PERSISTENCE: 'yes' }))
      .toThrow('CBW_REQUIRE_DURABLE_PERSISTENCE 只能是 true 或 false。');
    await expect(createTaskRuntime({ CBW_REQUIRE_DURABLE_PERSISTENCE: 'true' }))
      .rejects.toThrow('CBW_DATABASE_URL 未配置');
  });
});
