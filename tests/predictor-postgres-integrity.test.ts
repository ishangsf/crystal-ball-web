import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { assertResultRecord, auditPredictorDeterministicPayload, type SimulationResultRecord } from '../src/platform/results';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const result = forecastTimeSeries({ id: 'sales', name: 'Sales', values: [10, 12, 11, 14, 15, 17], horizon: 2, method: 'linear-trend', source: { workbookId: 'model', sheet: 'Data', range: 'Data!B2:B7', seriesId: 'sales' } });
const record = { contractVersion: 'v1' as const, taskId: 'predictor-store', model: { id: 'model', version: '1' }, createdAt: result.createdAt, computationKind: 'predictor' as const, result };
class Db implements SqlQueryPort { row?: Record<string, unknown>; async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) { if (/INSERT/.test(sql) && !this.row) this.row = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) }; return { rows: (this.row ? [this.row] : []) as T[], rowCount: this.row ? 1 : 0 }; } }

describe('Predictor dedicated ResultStore/PostgreSQL integrity', () => {
  it('roundtrips dedicated kind/lineage and returns deep copies', async () => { const memory = new InMemorySimulationResultStore(); await memory.put(record); const copy = await memory.get(record.taskId); copy!.result.forecasts[0]!.value = 999; expect((await memory.get(record.taskId))!.result).toEqual(result); const postgres = new PostgresSimulationResultStore(new Db()); await postgres.put(record); expect(await postgres.get(record.taskId)).toEqual(record); });
  it.each([['nonfinite', (value: typeof result) => { value.forecasts[0]!.value = Number.NaN; }], ['source', (value: typeof result) => { value.source.workbookId = 'other'; }], ['count', (value: typeof result) => { value.forecasts.pop(); }]])('rejects %s structural tamper', (_label, mutate) => { const changed = structuredClone(result); mutate(changed); expect(() => assertResultRecord({ ...record, result: changed })).toThrow(); });
  it('detects coherent forecast/statistic tamper by deterministic comparison', () => { const changed = structuredClone(result); changed.forecasts[0]!.value += 1; changed.forecasts[0]!.lower += 1; changed.forecasts[0]!.upper += 1; expect(auditPredictorDeterministicPayload(changed, result)).not.toEqual([]); });
  it('isolates predictor from every other computation kind', () => { for (const computationKind of [undefined, 'simulation', 'two-dimensional-simulation', 'bootstrap', 'data-analysis', 'tornado', 'distribution-fitting', 'optimization'] as const) expect(() => assertResultRecord({ ...record, computationKind } as SimulationResultRecord)).toThrow(); });
});
