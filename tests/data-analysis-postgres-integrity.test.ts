import { describe, expect, it } from 'vitest';
import { analyzeData, auditDataAnalysisDeterministicPayload, type DataAnalysisDataset, type DataAnalysisResult } from '../src/engine/dataAnalysis';
import { runBootstrap } from '../src/engine/bootstrap';
import { runSimulation } from '../src/engine/simulation';
import { runTwoDimensionalSimulation } from '../src/engine/twoDimensional';
import { InMemorySimulationResultStore, PostgresSimulationResultStore } from '../src/platform';
import { assertResultRecord, type SimulationResultRecord } from '../src/platform/results';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

const dataset: DataAnalysisDataset = {
  sourceWorkbookId: 'analysis-model', sourceWorkbookName: 'Analysis.xlsx', sheet: 'Data', range: 'Data!A1:B5', hasHeader: true,
  rowNumbers: [2, 3, 4, 5], columns: [
    { id: 'a', name: 'A', address: 'Data!A2:A5', values: [1, 2, 3, 100] },
    { id: 'b', name: 'B', address: 'Data!B2:B5', values: [10, 20, 30, 40] },
  ],
};
const result = analyzeData(dataset, { binCount: 4, outlierFenceMultiplier: 1.5 });
const record = { contractVersion: 'v1' as const, taskId: 'analysis-store', model: { id: 'analysis-model', version: '1' }, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'data-analysis' as const, result };

class Db implements SqlQueryPort {
  row?: Record<string, unknown>;
  async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) {
    if (/INSERT/.test(sql) && !this.row) this.row = { task_id: values[0], model_id: values[1], model_version: values[2], created_at: values[3], result_record: JSON.parse(String(values[4])) };
    return { rows: (this.row ? [this.row] : []) as T[], rowCount: this.row ? 1 : 0 };
  }
}

describe('数据分析 PostgreSQL 与结果完整性门禁', () => {
  it('in-memory 深拷贝、同 payload 幂等、不同 payload 拒绝', async () => {
    const store = new InMemorySimulationResultStore(); await store.put(record);
    await expect(store.put({ ...record, createdAt: '2026-08-30T01:00:00.000Z' })).resolves.toMatchObject({ createdAt: record.createdAt });
    const copy = await store.get(record.taskId); (copy!.result as DataAnalysisResult).columns[0]!.histogram[0]!.count = 999;
    expect(((await store.get(record.taskId))!.result as DataAnalysisResult).columns[0]!.histogram[0]!.count).not.toBe(999);
    await expect(store.put({ ...record, result: { ...result, sourceHash: 'fnv1a64:0000000000000000' } })).rejects.toThrow(/已有不同计算结果/);
  });

  it('PostgreSQL JSON roundtrip 恢复 data-analysis kind、谱系与深拷贝', async () => {
    const store = new PostgresSimulationResultStore(new Db()); await store.put(record);
    const restored = await store.get(record.taskId); expect(restored).toEqual(record); expect(restored).not.toBe(record); expect(restored!.result).not.toBe(result);
    expect(restored).toMatchObject({ computationKind: 'data-analysis', result: { randomness: 'none', resultVersion: 'data-analysis-1.0.0' } });
  });

  it.each([
    ['column finite', (value: DataAnalysisResult) => { value.columns[0]!.statistics.mean = Number.NaN; }],
    ['row count', (value: DataAnalysisResult) => { value.columns[0]!.rowCount += 1; }],
    ['quality count', (value: DataAnalysisResult) => { value.columns[0]!.missingCount += 1; }],
    ['histogram count', (value: DataAnalysisResult) => { value.columns[0]!.histogram[0]!.count += 1; }],
    ['histogram finite', (value: DataAnalysisResult) => { value.columns[0]!.histogram[0]!.minimum = Number.POSITIVE_INFINITY; }],
    ['correlation finite', (value: DataAnalysisResult) => { value.correlations[0]!.pearson = Number.NaN; }],
    ['randomness', (value: DataAnalysisResult) => { (value as { randomness: string }).randomness = 'seeded'; }],
  ])('拒绝 %s 结构/计数篡改', (_label, mutate) => {
    const tampered = structuredClone(result); mutate(tampered);
    expect(() => assertResultRecord({ ...record, result: tampered })).toThrow();
  });

  it('结构自洽但偏离源区域的统计/直方图/相关性必须由确定性重算审计拒绝', () => {
    const tampered = analyzeData({ ...dataset, columns: dataset.columns.map((column) => ({ ...column, values: column.values.map((value) => typeof value === 'number' ? value + 7 : value) })) }, { binCount: 4, outlierFenceMultiplier: 1.5 });
    expect(() => assertResultRecord({ ...record, result: tampered })).not.toThrow();
    expect(auditDataAnalysisDeterministicPayload(tampered, dataset)).not.toEqual([]);
  });

  it('ordinary/2D/Bootstrap/data-analysis records remain strictly discriminated', () => {
    const runtime = { id: 'm', name: 'm', assumptions: [{ id: 'a', name: 'a', address: 'A1', distribution: { type: 'uniform' as const, minimum: 1, maximum: 2 } }, { id: 'b', name: 'b', address: 'B1', distribution: { type: 'uniform' as const, minimum: 2, maximum: 3 } }], forecasts: [{ id: 'f', name: 'f', address: 'A2' }], evaluate: (a: Record<string, number>) => ({ f: a.a! + a.b! }) };
    const ordinary = runSimulation(runtime, 4, 999); const bootstrap = runBootstrap(ordinary, { sourceKind: 'forecast', sourceSeriesId: 'f', seed: 7, resamples: 4, sampleSize: 4, statistic: 'mean' });
    const twoD = runTwoDimensionalSimulation(runtime, { outerTrials: 2, innerTrials: 2, seed: 999, uncertaintyAssumptionIds: ['a'], variabilityAssumptionIds: ['b'] });
    const base = { contractVersion: 'v1' as const, taskId: 'kind', model: { id: 'm', version: '1' }, createdAt: record.createdAt };
    for (const valid of [{ ...base, result: ordinary }, { ...base, computationKind: 'two-dimensional-simulation' as const, result: twoD }, { ...base, computationKind: 'bootstrap' as const, result: bootstrap }, record] satisfies SimulationResultRecord[]) expect(() => assertResultRecord(valid)).not.toThrow();
    for (const invalid of [{ ...base, computationKind: 'bootstrap' as const, result }, { ...base, computationKind: 'data-analysis' as const, result: bootstrap }]) expect(() => assertResultRecord(invalid as SimulationResultRecord)).toThrow(/结果记录|不能包含|不完整|版本/);
  });
});
