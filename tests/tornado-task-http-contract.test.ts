import { describe, expect, it } from 'vitest';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';

const metadata = {
  apiVersion: 'v1', kind: 'tornado', sourceTaskId: 'ordinary-source',
  targetForecastId: 'forecast-1', lowPercentile: 0.1, highPercentile: 0.9,
} as const;

describe('Tornado HTTP computation metadata', () => {
  it('accepts only the closed, deterministic contract', () => {
    expect(parseTaskComputationMetadata(metadata, { requestedTrials: 3, randomSeed: 0 })).toEqual(metadata);
  });

  it.each([
    [{ ...metadata, extra: true }, /字段集合/],
    [{ ...metadata, sourceTaskId: '' }, /sourceTaskId/],
    [{ ...metadata, targetForecastId: '' }, /targetForecastId/],
    [{ ...metadata, lowPercentile: Number.NaN }, /0 ≤ low < high ≤ 1/],
    [{ ...metadata, lowPercentile: -0.01 }, /0 ≤ low < high ≤ 1/],
    [{ ...metadata, lowPercentile: 0.9 }, /0 ≤ low < high ≤ 1/],
    [{ ...metadata, highPercentile: 1.01 }, /0 ≤ low < high ≤ 1/],
  ])('rejects malformed metadata %#', (candidate, diagnostic) => {
    expect(() => parseTaskComputationMetadata(candidate, { requestedTrials: 3, randomSeed: 0 })).toThrow(diagnostic);
  });

  it('rejects a nondeterministic task seed', () => {
    expect(() => parseTaskComputationMetadata(metadata, { requestedTrials: 3, randomSeed: 999 })).toThrow(/randomSeed/);
  });
});
