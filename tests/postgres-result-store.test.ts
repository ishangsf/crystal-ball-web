import { describe, expect, it } from 'vitest';
import { PostgresSimulationResultStore } from '../src/platform';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

function resultRecord() {
  return {
    contractVersion: 'v1' as const,
    taskId: 'task-result-db',
    model: { id: 'model-db', version: '1' },
    createdAt: '2026-08-12T00:00:00.000Z',
    result: {
      engineVersion: '0.1.0', samplingMethod: 'monte-carlo' as const, modelId: 'model-db', modelName: '数据库模型',
      seed: 1, requestedTrials: 2, completedTrials: 2, calculationErrors: 0, durationMs: 1,
      assumptions: {}, forecasts: {},
    },
  };
}

class ScriptedDatabase implements SqlQueryPort {
  readonly calls: Array<{ sql: string; values: unknown[] }> = [];
  rows: Array<Record<string, unknown>> = [];
  async query<TRow extends Record<string, unknown>>(text: string, values: unknown[] = []) {
    this.calls.push({ sql: text.replace(/\s+/g, ' ').trim(), values: structuredClone(values) });
    return { rows: this.rows as TRow[], rowCount: this.rows.length };
  }
}

describe('PostgreSQL/openGauss 仿真结果存储', () => {
  it('使用独立结果表写入 JSON，并读取映射后的结果合同', async () => {
    const database = new ScriptedDatabase();
    const store = new PostgresSimulationResultStore(database);
    const record = resultRecord();
    database.rows = [{
      task_id: record.taskId, model_id: record.model.id, model_version: record.model.version,
      created_at: record.createdAt, result_record: record.result,
    }];

    await expect(store.put(record)).resolves.toMatchObject({ taskId: record.taskId, result: { completedTrials: 2 } });
    expect(database.calls[0].sql).toContain('INSERT INTO cbw_simulation_results');
    expect(database.calls[0].values[0]).toBe('task-result-db');

    await expect(store.get(record.taskId)).resolves.toMatchObject({ model: record.model, result: { requestedTrials: 2 } });
    expect(database.calls[1].sql).toContain('FROM cbw_simulation_results');
  });

  it('迁移脚本包含结果表和任务外键', async () => {
    const { readFile } = await import('node:fs/promises');
    const migration = await readFile(new URL('../server/db/migrations/001_platform.sql', import.meta.url), 'utf8');
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS cbw_simulation_results');
    expect(migration).toContain('cbw_simulation_results_task_fk');
  });
});
