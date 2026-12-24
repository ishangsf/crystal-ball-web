import { describe, expect, it } from 'vitest';
import { analyzeTornado } from '../src/engine/tornado';
import { runSimulation } from '../src/engine/simulation';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { assertResultRecord, auditTornadoDeterministicPayload, type SimulationResultRecord } from '../src/platform/results';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const runtime = { id: 'm', name: 'm', assumptions: [{ id: 'a', name: 'A', address: 'A1', distribution: { type: 'uniform' as const, minimum: 1, maximum: 2 } }], forecasts: [{ id: 'f', name: 'F', address: 'A2' }], evaluate: (a: Record<string, number>) => ({ f: a.a! * 2 }) };
const source = runSimulation(runtime, 20, 999);
const tornado = analyzeTornado(source, { targetForecastId: 'f', lowPercentile: 0.1, highPercentile: 0.9 });
const record = { contractVersion: 'v1' as const, taskId: 'tornado-store', model: { id: 'm', version: '1' }, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'tornado' as const, result: tornado };

class Db implements SqlQueryPort {
  row?: Record<string, unknown>;
  async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) {
    if (/INSERT/.test(sql) && !this.row) this.row = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) };
    return { rows: (this.row ? [this.row] : []) as T[], rowCount: this.row ? 1 : 0 };
  }
}

describe('Tornado ResultStore/PostgreSQL integrity', () => {
  it('roundtrips kind/lineage and returns deep copies with idempotent same payload', async () => {
    const memory = new InMemorySimulationResultStore(); await memory.put(record);
    await expect(memory.put({ ...record, createdAt: '2026-08-30T01:00:00.000Z' })).resolves.toMatchObject({ createdAt: record.createdAt });
    const copy = await memory.get(record.taskId); copy!.result.items[0]!.impact = 999;
    expect((await memory.get(record.taskId))!.result.items[0]!.impact).not.toBe(999);
    const postgres = new PostgresSimulationResultStore(new Db()); await postgres.put(record);
    expect(await postgres.get(record.taskId)).toEqual(record);
  });

  it.each([
    ['nonfinite', (value: typeof tornado) => { value.items[0]!.impact = Number.NaN; }],
    ['count', (value: typeof tornado) => { value.processedItems += 1; }],
    ['indexes', (value: typeof tornado) => { value.trialIndexes[1] = value.trialIndexes[0]!; }],
    ['cancelled', (value: typeof tornado) => { value.stopped = true; value.terminationReason = 'cancelled'; }],
  ])('rejects %s structural tamper', (_label, mutate) => {
    const value = structuredClone(tornado); mutate(value);
    expect(() => assertResultRecord({ ...record, result: value })).toThrow();
  });

  it('detects structurally valid but source-incoherent deterministic payload', () => {
    const changedSource = runSimulation(runtime, 20, 998);
    expect(() => assertResultRecord(record)).not.toThrow();
    expect(auditTornadoDeterministicPayload(tornado, changedSource)).not.toEqual([]);
  });

  it('rejects mismatched computation kinds', () => {
    expect(() => assertResultRecord({ ...record, computationKind: 'bootstrap' } as SimulationResultRecord)).toThrow();
    expect(() => assertResultRecord({ ...record, computationKind: undefined } as SimulationResultRecord)).toThrow();
  });
});
