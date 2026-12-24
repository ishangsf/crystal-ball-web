import { describe, expect, it } from 'vitest';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';

const value = { apiVersion: 'v1', kind: 'bootstrap', sourceTaskId: 'source', sourceKind: 'forecast', sourceId: 'f', requestedResamples: 20, sampleSize: 4, seed: 999, statistic: 'percentile', percentile: 0.9, confidenceLevel: 0.95, method: 'percentile' } as const;
describe('Bootstrap HTTP computation contract', () => {
  it('accepts an exact bounded percentile contract', () => expect(parseTaskComputationMetadata(value, { requestedTrials: 20, randomSeed: 999 })).toEqual(value));
  it.each([
    [{ ...value, extra: true }, /字段集合/], [{ ...value, requestedResamples: 19 }, /requestedTrials/],
    [{ ...value, seed: 998 }, /randomSeed/], [{ ...value, method: 'bca' }, /仅支持 percentile/],
    [{ ...value, percentile: 1.1 }, /0 到 1/], [{ ...value, confidenceLevel: 1 }, /0 与 1/],
    [{ ...value, statistic: 'mean', percentile: 0.9 }, /不得提供 percentile/],
  ])('rejects malformed config %#', (candidate, diagnostic) => expect(() => parseTaskComputationMetadata(candidate, { requestedTrials: 20, randomSeed: 999 })).toThrow(diagnostic));
});
