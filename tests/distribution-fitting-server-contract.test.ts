import { describe, expect, it } from 'vitest';
import { buildDistributionFittingSeries, distributionFittingSourceHash, fitDistributionsBatchAsync } from '../src/engine/fitting';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';
import { createTaskApiClient } from '../src/platform/client/taskApi';

const source = { workbookId: 'w', workbookName: 'Book.xlsx', sheet: 'Data', range: 'Data!A1:C4', hasHeader: true };
const table = { sheet: 'Data', range: 'Data!A1:C4', rowNumbers: [1, 2, 3, 4], columns: [
  { id: 'a', column: 'A', header: 'A', address: 'Data!A1:A4', values: ['row', 'r2', 'r3', 'r4'] },
  { id: 'b', column: 'B', header: 'B', address: 'Data!B1:B4', values: ['Series B', 1, '', 3] },
  { id: 'c', column: 'C', header: 'C', address: 'Data!C1:C4', values: ['Series C', 4, Number.POSITIVE_INFINITY, 6] },
] };

describe('Distribution fitting orientation/raw-source contract', () => {
  it('列+header uses first row as names; 行+header uses first column as names', () => {
    const columns = buildDistributionFittingSeries(table, '列', source);
    expect(columns.map(({ name, values }) => ({ name, values }))).toEqual([{ name: 'row', values: [] }, { name: 'Series B', values: [1, 3] }, { name: 'Series C', values: [4, 6] }]);
    const rows = buildDistributionFittingSeries(table, '行', source);
    expect(rows.map(({ name, values }) => ({ name, values }))).toEqual([{ name: 'row', values: [] }, { name: 'r2', values: [1, 4] }, { name: 'r3', values: [] }, { name: 'r4', values: [3, 6] }]);
  });

  it('blank/text/nonfinite remain in raw hash while fit population filters them', () => {
    const series = buildDistributionFittingSeries(table, '列', source);
    const hash = distributionFittingSourceHash({ ...source, orientation: '列' }, series, table);
    const changed = structuredClone(table); changed.columns[1]!.values[2] = 'different text';
    expect(buildDistributionFittingSeries(changed, '列', source).map((item) => item.values)).toEqual(series.map((item) => item.values));
    expect(distributionFittingSourceHash({ ...source, orientation: '列' }, series, changed)).not.toBe(hash);
  });

  it('source property insertion order does not change the canonical raw hash', () => {
    const series = buildDistributionFittingSeries(table, '列', source);
    const normalOrder = { workbookId: 'w', workbookName: 'Book.xlsx', sheet: 'Data', range: 'Data!A1:C4', orientation: '列' as const, hasHeader: true };
    const reverseOrder = { hasHeader: true, orientation: '列' as const, range: 'Data!A1:C4', sheet: 'Data', workbookName: 'Book.xlsx', workbookId: 'w' };
    expect(distributionFittingSourceHash(normalOrder, series, table)).toBe(distributionFittingSourceHash(reverseOrder, series, table));
  });

  it('mixed valid and unfittable series completes with per-series diagnostic', async () => {
    const series = [{ id: 'valid', name: 'valid', values: [1, 2, 3, 4, 5] }, { id: 'short', name: 'short', values: [1, 2] }];
    const progress: number[] = [];
    const completed = await fitDistributionsBatchAsync(series, ['normal'], false, 0.95, { onProgress: async (value) => { await Promise.resolve(); progress.push(value.completedSeries); } });
    expect(completed.cancelled).toBe(false); expect(completed.results).toHaveLength(2); expect(completed.results[0]!.results.length).toBeGreaterThan(0); expect(completed.results[1]!.results).toEqual([]); expect(completed.results[1]!.diagnostics.join(' ')).toMatch(/至少需要 3 个/); expect(progress).toEqual([0, 1, 2, 2]);
  });
});

const metadata = { apiVersion: 'v1', kind: 'distribution-fitting', sourceWorkbookId: 'w', sourceWorkbookName: 'Book.xlsx', sheet: 'Data', range: 'Data!A1:C4', orientation: '列', hasHeader: true, sourceHash: 'fnv1a64:0123456789abcdef', candidates: ['normal', 'uniform'], excludeOutliers: false, confidenceLevel: 0.95 } as const;
describe('Distribution fitting HTTP/client contract', () => {
  it('accepts exact closed metadata and rejects unknown/duplicate/range/hash/seed', () => {
    expect(parseTaskComputationMetadata(metadata, { requestedTrials: 3, randomSeed: 0 })).toEqual(metadata);
    for (const bad of [{ ...metadata, extra: true }, { ...metadata, candidates: ['normal', 'normal'] }, { ...metadata, orientation: 'diagonal' }, { ...metadata, sourceHash: 'bad' }, { ...metadata, confidenceLevel: 1 }]) expect(() => parseTaskComputationMetadata(bad, { requestedTrials: 3, randomSeed: 0 })).toThrow();
    expect(() => parseTaskComputationMetadata(metadata, { requestedTrials: 3, randomSeed: 1 })).toThrow(/randomSeed/);
  });

  it('不暴露旧计算入口 createDistributionFittingTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createDistributionFittingTask');
  });

});
