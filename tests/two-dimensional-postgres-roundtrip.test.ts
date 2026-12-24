import { describe, expect, it } from 'vitest';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { runTwoDimensionalSimulation } from '../src/engine/twoDimensional';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const result = runTwoDimensionalSimulation({ id: 'm', name: 'm', assumptions: [
  { id: 'u', name: 'u', address: 'A1', distribution: { type: 'uniform', minimum: 1, maximum: 2 } },
  { id: 'v', name: 'v', address: 'A2', distribution: { type: 'uniform', minimum: 3, maximum: 4 } },
], forecasts: [{ id: 'f', name: 'f', address: 'A3' }], evaluate: (a) => ({ f: a.u! + a.v! }) }, { outerTrials: 2, innerTrials: 2, seed: 999, uncertaintyAssumptionIds: ['u'], variabilityAssumptionIds: ['v'] });
const record = { contractVersion: 'v1' as const, taskId: 'task-2d-store', model: { id: 'm', version: '1' }, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'two-dimensional-simulation' as const, result };

class Db implements SqlQueryPort {
  stored?: Record<string, unknown>;
  async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) {
    if (/INSERT INTO/.test(sql) && !this.stored) this.stored = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) };
    if (/DELETE FROM/.test(sql)) { const old = this.stored; this.stored = undefined; return { rows: (old ? [{ task_id: old.task_id }] : []) as unknown as T[], rowCount: old ? 1 : 0 }; }
    return { rows: (this.stored ? [this.stored] : []) as T[], rowCount: this.stored ? 1 : 0 };
  }
}

describe('二维结果存储 roundtrip', () => {
  it('in-memory 保留 kind、深拷贝且同内容幂等，异内容拒绝', async () => {
    const store = new InMemorySimulationResultStore();
    await expect(store.put(record)).resolves.toMatchObject({ computationKind: 'two-dimensional-simulation' });
    await expect(store.put({ ...record, createdAt: '2026-08-30T01:00:00.000Z' })).resolves.toMatchObject({ createdAt: record.createdAt });
    const copy = await store.get(record.taskId);
    copy!.result.forecasts.f!.values[0] = 999;
    expect((await store.get(record.taskId))!.result.forecasts.f!.values[0]).not.toBe(999);
    await expect(store.put({ ...record, result: { ...result, seed: 998 } })).rejects.toThrow(/已有不同计算结果/);
  });

  it('Postgres JSON roundtrip 恢复二维 kind，并对相同写入幂等', async () => {
    const database = new Db();
    const store = new PostgresSimulationResultStore(database);
    await expect(store.put(record)).resolves.toMatchObject({ computationKind: 'two-dimensional-simulation', result: { seed: 999 } });
    await expect(store.get(record.taskId)).resolves.toEqual(record);
    await expect(store.put(record)).resolves.toEqual(record);
  });
});
