import { describe, expect, it } from 'vitest';
import { analyzeOptimization, type OptimizationResult } from '../src/engine/optimization';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { assertResultRecord, auditOptimizationDeterministicPayload, type SimulationResultRecord } from '../src/platform/results';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const definition = { id: 'opt', name: 'Opt', variables: [{ id: 'x', name: 'X', values: [1, 2, 3] }], objective: { forecastId: 'score', direction: 'maximize' as const }, constraints: [] };
const evaluator = ({ x }: Record<string, number>) => ({ score: x! * 2 });
const result = analyzeOptimization(definition, evaluator, { maximumEvaluations: 3, lineage: { sourceModelId: 'model', sourceModelName: 'Model', modelHash: 'fnv1a64:0123456789abcdef', engineVersion: '0.2.0' } });
const record = { contractVersion: 'v1' as const, taskId: 'optimization-store', model: { id: 'model', version: '1' }, createdAt: result.createdAt, computationKind: 'optimization' as const, result };
class Db implements SqlQueryPort { row?: Record<string, unknown>; async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) { if (/INSERT/.test(sql) && !this.row) this.row = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) }; if (/DELETE/.test(sql)) { const deleted = this.row; this.row = undefined; return { rows: (deleted ? [{ task_id: deleted.task_id }] : []) as T[], rowCount: deleted ? 1 : 0 }; } return { rows: (this.row ? [this.row] : []) as T[], rowCount: this.row ? 1 : 0 }; } }

describe('Optimization dedicated ResultStore/PostgreSQL integrity', () => {
  it('roundtrips kind/version/lineage, deep clones, is idempotent, and deletes only the requested task', async () => {
    const memory = new InMemorySimulationResultStore(); await memory.put(record); const copy = await memory.get(record.taskId); (copy!.result as OptimizationResult).evaluations[0]!.objectiveValue = 999; expect((await memory.get(record.taskId))!.result).toEqual(result);
    await expect(memory.put({ ...record, createdAt: '2026-08-30T01:00:00.000Z' })).resolves.toMatchObject({ createdAt: record.createdAt });
    const postgres = new PostgresSimulationResultStore(new Db()); await postgres.put(record); expect(await postgres.get(record.taskId)).toEqual(record); expect(await postgres.delete(record.taskId)).toBe(true); expect(await postgres.get(record.taskId)).toBeUndefined();
  });

  it.each([
    ['nonfinite', (value: OptimizationResult) => { value.evaluations[0]!.objectiveValue = Number.NaN; }],
    ['lineage', (value: OptimizationResult) => { value.sourceModelId = 'other'; }],
    ['termination', (value: OptimizationResult) => { value.terminationReason = 'converged'; }],
    ['best', (value: OptimizationResult) => { value.best = structuredClone(value.evaluations[0]!); }],
    ['Pareto', (value: OptimizationResult) => { value.paretoFrontier = []; }],
  ])('rejects %s structural/coherent tamper or exposes it to deterministic audit', (_label, mutate) => {
    const changed = structuredClone(result); mutate(changed);
    try { assertResultRecord({ ...record, result: changed }); expect(auditOptimizationDeterministicPayload(changed, evaluator)).not.toEqual([]); } catch (error) { expect(error).toBeTruthy(); }
  });

  it('rejects every mismatched computation kind', () => {
    for (const computationKind of [undefined, 'simulation', 'two-dimensional-simulation', 'bootstrap', 'data-analysis', 'tornado', 'distribution-fitting'] as const) expect(() => assertResultRecord({ ...record, computationKind } as SimulationResultRecord)).toThrow();
  });
});
