import { describe, expect, it } from 'vitest';
import {
  addOnlineStatistics,
  createOnlineStatistics,
  mergeOnlineStatistics,
  summarize,
  summarizeOnline,
  type OnlineStatistics,
} from '../src/engine/statistics';

function accumulate(values: readonly number[]): OnlineStatistics {
  const state = createOnlineStatistics();
  values.forEach((value) => addOnlineStatistics(state, value));
  return state;
}

function copy(state: OnlineStatistics): OnlineStatistics {
  return { ...state };
}

function expectStateClose(actual: OnlineStatistics, expected: OnlineStatistics) {
  expect(actual.count).toBe(expected.count);
  expect(actual.mean).toBeCloseTo(expected.mean, 12);
  expect(actual.m2).toBeCloseTo(expected.m2, 9);
  expect(actual.minimum).toBe(expected.minimum);
  expect(actual.maximum).toBe(expected.maximum);
}

function expectSummaryClose(values: readonly number[], state: OnlineStatistics) {
  const finiteValues = values.filter(Number.isFinite);
  const expected = summarize(finiteValues);
  const actual = summarizeOnline(state, finiteValues);
  expect(actual.count).toBe(expected.count);
  expect(actual.mean).toBeCloseTo(expected.mean, 12);
  expect(actual.median).toBeCloseTo(expected.median, 12);
  expect(actual.mode).toBe(expected.mode);
  expect(actual.variance).toBeCloseTo(expected.variance!, 9);
  expect(actual.standardDeviation).toBeCloseTo(expected.standardDeviation!, 9);
  expect(actual.coefficientOfVariation).toBeCloseTo(expected.coefficientOfVariation!, 9);
  expect(actual.range).toBe(expected.range);
  expect(actual.skewness).toBeCloseTo(expected.skewness!, 9);
  expect(actual.kurtosis).toBeCloseTo(expected.kurtosis!, 9);
  expect(actual.meanStandardError).toBeCloseTo(expected.meanStandardError!, 9);
  expect(actual.minimum).toBe(expected.minimum);
  expect(actual.maximum).toBe(expected.maximum);
  expect(actual.percentiles).toEqual(expected.percentiles);
}

describe('mergeable online statistics', () => {
  it('matches a sequential accumulator and batch summary across two partitions', () => {
    const values = [-20, -3, Number.NaN, -1, 0, Number.POSITIVE_INFINITY, 2, 7, 19, 50, Number.NEGATIVE_INFINITY];
    const sequential = accumulate(values);
    const merged = mergeOnlineStatistics(accumulate(values.slice(0, 5)), accumulate(values.slice(5)));

    expectStateClose(merged, sequential);
    expectSummaryClose(values, merged);
  });

  it('preserves summary statistics across multi-part merge associations and orders', () => {
    const values = [-101, -50, -9, -2, 1, 4, 11, 37, 88, 144, 233, 377];
    const parts = [values.slice(0, 3), values.slice(3, 6), values.slice(6, 9), values.slice(9)];
    const sequential = accumulate(values);
    const leftAssociated = mergeOnlineStatistics(
      mergeOnlineStatistics(mergeOnlineStatistics(accumulate(parts[0]), accumulate(parts[1])), accumulate(parts[2])),
      accumulate(parts[3]),
    );
    const grouped = mergeOnlineStatistics(
      mergeOnlineStatistics(accumulate(parts[3]), mergeOnlineStatistics(accumulate(parts[1]), accumulate(parts[2]))),
      accumulate(parts[0]),
    );

    expectStateClose(leftAssociated, sequential);
    expectStateClose(grouped, sequential);
    expectSummaryClose(values, leftAssociated);
    expectSummaryClose(values, grouped);
  });

  it('treats empty accumulators as merge identities and ignores non-finite inputs', () => {
    const populated = accumulate([-3, 4, 10]);
    const fromLeftEmpty = mergeOnlineStatistics(createOnlineStatistics(), copy(populated));
    const fromRightEmpty = mergeOnlineStatistics(copy(populated), createOnlineStatistics());
    const nonFiniteOnly = accumulate([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]);

    expectStateClose(fromLeftEmpty, populated);
    expectStateClose(fromRightEmpty, populated);
    expect(nonFiniteOnly).toEqual(createOnlineStatistics());
    const emptySummary = summarizeOnline(nonFiniteOnly);
    expect(emptySummary.count).toBe(0);
    expect(emptySummary.mean).toBeNaN();
    expect(emptySummary.minimum).toBeNaN();
    expect(emptySummary.maximum).toBeNaN();
    expect(emptySummary.percentiles).toEqual({});
  });

  it('retains singleton and constant-data statistical boundaries after merging', () => {
    const singleton = summarizeOnline(accumulate([42]), [42]);
    expect(singleton).toMatchObject({ count: 1, mean: 42, minimum: 42, maximum: 42 });
    expect(singleton.variance).toBeUndefined();
    expect(singleton.standardDeviation).toBeUndefined();
    expect(singleton.skewness).toBeUndefined();
    expect(singleton.kurtosis).toBeUndefined();

    const mergedConstant = mergeOnlineStatistics(accumulate([5, 5]), accumulate([5, 5]));
    const constant = summarizeOnline(mergedConstant, [5, 5, 5, 5]);
    expect(mergedConstant.m2).toBe(0);
    expect(constant).toMatchObject({
      count: 4,
      mean: 5,
      variance: 0,
      standardDeviation: 0,
      minimum: 5,
      maximum: 5,
    });
    expect(constant.skewness).toBeUndefined();
    expect(constant.kurtosis).toBeUndefined();
  });

  it('mirrors Crystal Ball percentile ranks for the above-tail direction', () => {
    const values = [1, 2, 2, 4, 7];
    const state = accumulate(values);

    expect(summarizeOnline(state, values, 'below').percentiles).toEqual({
      p10: 1,
      p25: 2,
      p50: 2,
      p75: 4,
      p90: 7,
    });
    expect(summarizeOnline(state, values, 'above').percentiles).toEqual({
      p10: 7,
      p25: 4,
      p50: 2,
      p75: 2,
      p90: 1,
    });
  });
});
