import { describe, expect, it } from 'vitest';
import { fitDistributionsBatch, type DistributionFittingResult } from '../src/engine/fitting';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { assertResultRecord, auditDistributionFittingDeterministicPayload, type SimulationResultRecord } from '../src/platform/results';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const series = [{ id: 'series-a', name: 'A', values: [1, 2, 3, 4], source: { workbookId: 'model', sheet: 'Data', range: 'Data!A1:A4', seriesId: 'column-A' } }];
const configuration = { candidates: ['normal' as const], excludeOutliers: false, confidenceLevel: 0.95 };
const result: DistributionFittingResult = { resultVersion: 'distribution-fitting-1.0.0', fittingRunId: 'run-0123456789abcdef-0001-fit', modelId: 'model', modelVersion: '1', source: { workbookId: 'model', workbookName: 'Book.xlsx', sheet: 'Data', range: 'Data!A1:A4', orientation: '列', hasHeader: false, sourceHash: 'fnv1a64:0123456789abcdef', seriesCount: 1 }, configuration, createdAt: '2026-08-30T00:00:00.000Z', engineVersion: '0.2.0', randomness: 'none', completedSeries: 1, totalSeries: 1, calculationErrors: 0, series: fitDistributionsBatch(series, configuration.candidates, false, 0.95), diagnostics: ['自主拟合，不声明 Oracle parity'] };
const record = { contractVersion: 'v1' as const, taskId: 'fit-store', model: { id: 'model', version: '1' }, createdAt: result.createdAt, computationKind: 'distribution-fitting' as const, result };
class Db implements SqlQueryPort { row?: Record<string, unknown>; async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) { if (/INSERT/.test(sql) && !this.row) this.row = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) }; return { rows: (this.row ? [this.row] : []) as T[], rowCount: this.row ? 1 : 0 }; } }

describe('Distribution fitting ResultStore/PostgreSQL integrity', () => {
  it('roundtrips exact kind/lineage, deep clones, and rejects a different payload for one task', async () => {
    const memory = new InMemorySimulationResultStore(); await memory.put(record); const copy = await memory.get(record.taskId); (copy!.result as DistributionFittingResult).series[0]!.results[0]!.statistic += 1; expect((await memory.get(record.taskId))!.result).toEqual(result);
    await expect(memory.put({ ...record, result: { ...result, source: { ...result.source, sourceHash: 'fnv1a64:0000000000000000' } } })).rejects.toThrow(/已有不同计算结果/);
    const postgres = new PostgresSimulationResultStore(new Db()); await postgres.put(record); expect(await postgres.get(record.taskId)).toEqual(record);
  });

  it.each([
    ['nonfinite', (value: DistributionFittingResult) => { value.series[0]!.results[0]!.statistic = Number.NaN; }],
    ['lineage', (value: DistributionFittingResult) => { value.modelVersion = 'wrong'; }],
    ['count', (value: DistributionFittingResult) => { value.completedSeries = 0; }],
    ['duplicate candidate', (value: DistributionFittingResult) => { value.configuration.candidates.push('normal'); }],
    ['randomness', (value: DistributionFittingResult) => { (value as { randomness: string }).randomness = 'seeded'; }],
  ])('rejects %s structural tamper', (_label, mutate) => { const changed = structuredClone(result); mutate(changed); expect(() => assertResultRecord({ ...record, result: changed })).toThrow(); });

  it('detects structurally coherent fit/source tamper by deterministic recomputation', () => {
    const changedSeries = [{ ...series[0]!, values: [10, 20, 30, 40] }]; const coherent = { ...result, series: fitDistributionsBatch(changedSeries, configuration.candidates, false, 0.95) };
    expect(() => assertResultRecord({ ...record, result: coherent })).not.toThrow(); expect(auditDistributionFittingDeterministicPayload(coherent, series, configuration)).not.toEqual([]);
  });

  it('strictly isolates fitting from ordinary and every other computation kind', () => {
    expect(() => assertResultRecord({ ...record, computationKind: undefined } as SimulationResultRecord)).toThrow();
    for (const computationKind of ['simulation', 'two-dimensional-simulation', 'bootstrap', 'data-analysis', 'tornado'] as const) expect(() => assertResultRecord({ ...record, computationKind } as SimulationResultRecord)).toThrow();
  });
});
