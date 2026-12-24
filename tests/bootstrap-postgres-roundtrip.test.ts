import { describe, expect, it } from 'vitest';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { runBootstrap, type BootstrapResult } from '../src/engine/bootstrap';
import { runSimulation } from '../src/engine/simulation';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const source = runSimulation({ id: 'm', name: 'm', assumptions: [{ id: 'a', name: 'a', address: 'A1', distribution: { type: 'uniform', minimum: 1, maximum: 2 } }], forecasts: [{ id: 'f', name: 'f', address: 'A2' }], evaluate: (a) => ({ f: a.a! }) }, 4, 999);
const result = runBootstrap(source, { sourceKind: 'forecast', sourceSeriesId: 'f', seed: 7, resamples: 4, sampleSize: 4, statistic: 'mean' });
const record = { contractVersion: 'v1' as const, taskId: 'bootstrap-store', model: { id: 'm', version: '1' }, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'bootstrap' as const, result };
class Db implements SqlQueryPort { row?: Record<string, unknown>; async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) { if (/INSERT/.test(sql) && !this.row) this.row = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) }; return { rows: (this.row ? [this.row] : []) as T[], rowCount: this.row ? 1 : 0 }; } }
describe('Bootstrap result stores', () => {
  it('in-memory deep clones, idempotently accepts same payload and rejects changed result', async () => {
    const store = new InMemorySimulationResultStore(); await store.put(record); await expect(store.put({ ...record, createdAt: '2026-08-30T01:00:00.000Z' })).resolves.toMatchObject({ createdAt: record.createdAt });
    const copy = await store.get(record.taskId); (copy!.result as BootstrapResult).values[0] = 999; expect(((await store.get(record.taskId))!.result as BootstrapResult).values[0]).not.toBe(999);
    await expect(store.put({ ...record, result: { ...result, observedStatistic: result.observedStatistic + 1 } })).rejects.toThrow(/已有不同计算结果/);
  });
  it('Postgres JSON roundtrip restores bootstrap kind and payload', async () => { const store = new PostgresSimulationResultStore(new Db()); await store.put(record); await expect(store.get(record.taskId)).resolves.toEqual(record); });
});
