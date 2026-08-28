import type {
  CertaintyBand,
  DistributionDisplay,
  DistributionView,
  DistributionViewBin,
  DistributionViewDisplay,
  HistogramBin,
  PercentileDirection,
  SensitivityResult,
  SummaryStatistics,
} from './types';

export type OnlineStatistics = {
  count: number;
  mean: number;
  m2: number;
  /** Sum of cubed deviations from the running mean. Optional for legacy callers. */
  m3?: number;
  /** Sum of fourth-power deviations from the running mean. Optional for legacy callers. */
  m4?: number;
  minimum: number;
  maximum: number;
};

export function createOnlineStatistics(): OnlineStatistics {
  return { count: 0, mean: 0, m2: 0, m3: 0, m4: 0, minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY };
}

/** Pébay/Welford accumulator: the first four central moments update once per valid trial. */
export function addOnlineStatistics(state: OnlineStatistics, value: number): OnlineStatistics {
  if (!Number.isFinite(value)) return state;
  const previousCount = state.count;
  const count = previousCount + 1;
  const delta = value - state.mean;
  if (!Number.isFinite(delta)) {
    // Opposite-signed finite endpoints can overflow their subtraction even
    // though their weighted mean is representable (for example +/-MAX_VALUE).
    // Keep the mean finite; the spread itself is beyond finite M2 precision.
    state.count = count;
    state.mean = state.mean * (previousCount / count) + value / count;
    state.m2 = Number.POSITIVE_INFINITY;
    state.m3 = Number.NaN;
    state.m4 = Number.NaN;
    state.minimum = Math.min(state.minimum, value);
    state.maximum = Math.max(state.maximum, value);
    return state;
  }
  const normalizedDelta = delta / count;
  const normalizedDeltaSquared = normalizedDelta ** 2;
  const term = delta * normalizedDelta * previousCount;
  const mean = state.mean + normalizedDelta;
  const deltaAfterMean = value - mean;
  const previousM2 = state.m2;
  const previousM3 = state.m3 ?? (previousCount === 0 ? 0 : Number.NaN);
  const previousM4 = state.m4 ?? (previousCount === 0 ? 0 : Number.NaN);
  state.count = count;
  state.mean = mean;
  state.m4 = previousM4
    + term * normalizedDeltaSquared * (count ** 2 - 3 * count + 3)
    + 6 * normalizedDeltaSquared * previousM2
    - 4 * normalizedDelta * previousM3;
  state.m3 = previousM3
    + term * normalizedDelta * (count - 2)
    - 3 * normalizedDelta * previousM2;
  // Preserve the original sequential Welford rounding path used by existing
  // result artifacts; `term` remains the algebraic quantity for M3/M4.
  state.m2 = previousM2 + delta * deltaAfterMean;
  state.minimum = Math.min(state.minimum, value);
  state.maximum = Math.max(state.maximum, value);
  return state;
}

export function mergeOnlineStatistics(left: OnlineStatistics, right: OnlineStatistics): OnlineStatistics {
  if (right.count === 0) return left;
  if (left.count === 0) {
    left.count = right.count;
    left.mean = right.mean;
    left.m2 = right.m2;
    left.m3 = right.m3;
    left.m4 = right.m4;
    left.minimum = right.minimum;
    left.maximum = right.maximum;
    return left;
  }
  const leftCount = left.count;
  const rightCount = right.count;
  const total = leftCount + rightCount;
  const delta = right.mean - left.mean;
  if (!Number.isFinite(delta)) {
    // As in the sequential path, avoid an overflowing mean update when two
    // finite partitions have opposite-signed extreme means.
    left.mean = left.mean * (leftCount / total) + right.mean * (rightCount / total);
    left.m2 = Number.POSITIVE_INFINITY;
    left.m3 = Number.NaN;
    left.m4 = Number.NaN;
    left.count = total;
    left.minimum = Math.min(left.minimum, right.minimum);
    left.maximum = Math.max(left.maximum, right.maximum);
    return left;
  }
  const deltaSquared = delta ** 2;
  const leftM2 = left.m2;
  const rightM2 = right.m2;
  const leftM3 = left.m3 ?? Number.NaN;
  const rightM3 = right.m3 ?? Number.NaN;
  const leftM4 = left.m4 ?? Number.NaN;
  const rightM4 = right.m4 ?? Number.NaN;
  left.m4 = leftM4 + rightM4
    + deltaSquared ** 2 * leftCount * rightCount * (leftCount ** 2 - leftCount * rightCount + rightCount ** 2) / total ** 3
    + 6 * deltaSquared * (leftCount ** 2 * rightM2 + rightCount ** 2 * leftM2) / total ** 2
    + 4 * delta * (leftCount * rightM3 - rightCount * leftM3) / total;
  left.m3 = leftM3 + rightM3
    + delta ** 3 * leftCount * rightCount * (leftCount - rightCount) / total ** 2
    + 3 * delta * (leftCount * rightM2 - rightCount * leftM2) / total;
  left.m2 = leftM2 + rightM2 + deltaSquared * leftCount * rightCount / total;
  left.mean += delta * rightCount / total;
  left.count = total;
  left.minimum = Math.min(left.minimum, right.minimum);
  left.maximum = Math.max(left.maximum, right.maximum);
  return left;
}

export function summarizeOnline(
  state: OnlineStatistics,
  valuesForPercentiles: readonly number[] = [],
  direction: PercentileDirection = 'below',
): SummaryStatistics {
  if (state.count === 0) return summarize([]);
  const sorted = [...valuesForPercentiles].filter(Number.isFinite).sort((left, right) => left - right);
  const variance = state.count > 1 ? Math.max(0, state.m2) / (state.count - 1) : undefined;
  const standardDeviation = variance === undefined ? undefined : Math.sqrt(Math.max(0, variance));
  const shape = distributionShape(sorted, state.mean, standardDeviation);
  const onlineShape = onlineDistributionShape(state, standardDeviation);
  const hasCompleteValues = sorted.length === state.count;
  const percentiles: Record<string, number> = sorted.length ? {
    p10: percentileForDirection(sorted, 0.1, direction),
    p25: percentileForDirection(sorted, 0.25, direction),
    p50: percentileForDirection(sorted, 0.5, direction),
    p75: percentileForDirection(sorted, 0.75, direction),
    p90: percentileForDirection(sorted, 0.9, direction),
  } : {};
  return {
    count: state.count,
    mean: state.mean,
    // Crystal Ball reports the descriptive-statistics median separately from
    // the Percentiles table. For an even number of trials the median averages
    // the two middle observations, while the 50th percentile uses the lower
    // nearest-rank observation.
    median: sorted.length ? percentile(sorted, 0.5) : Number.NaN,
    ...(shape.mode === undefined ? {} : { mode: shape.mode }),
    variance,
    standardDeviation,
    coefficientOfVariation: state.mean === 0 || standardDeviation === undefined ? undefined : standardDeviation / state.mean,
    range: state.maximum - state.minimum,
    skewness: hasCompleteValues ? shape.skewness : onlineShape.skewness ?? shape.skewness,
    kurtosis: hasCompleteValues ? shape.kurtosis : onlineShape.kurtosis ?? shape.kurtosis,
    meanStandardError: standardDeviation === undefined ? undefined : standardDeviation / Math.sqrt(state.count),
    minimum: state.minimum,
    maximum: state.maximum,
    percentiles,
  };
}

function onlineDistributionShape(state: OnlineStatistics, standardDeviation?: number) {
  if (standardDeviation === undefined || !(standardDeviation > 0)
    || !Number.isFinite(state.m3) || !Number.isFinite(state.m4)) {
    return { skewness: undefined, kurtosis: undefined };
  }
  const thirdMoment = state.m3! / state.count;
  const fourthMoment = Math.max(0, state.m4!) / state.count;
  const skewness = thirdMoment / standardDeviation ** 3;
  const kurtosis = fourthMoment / standardDeviation ** 4;
  return {
    skewness: Number.isFinite(skewness) ? skewness : undefined,
    kurtosis: Number.isFinite(kurtosis) ? kurtosis : undefined,
  };
}

export function percentile(sortedValues: number[], probability: number): number {
  if (!sortedValues.length) return Number.NaN;
  const bounded = Math.max(0, Math.min(1, probability));
  const position = (sortedValues.length - 1) * bounded;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedValues[lower];
  const weight = position - lower;
  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

/**
 * Crystal Ball's Percentiles table uses an observed trial value rather than
 * linearly interpolating between trials: rank = ceil(N * p), with the 0th and
 * 100th percentiles pinned to the sample minimum and maximum.
 */
export function crystalBallPercentile(sortedValues: readonly number[], probability: number): number {
  if (!sortedValues.length) return Number.NaN;
  const bounded = Math.max(0, Math.min(1, probability));
  if (bounded <= 0) return sortedValues[0];
  const rank = Math.ceil(sortedValues.length * bounded);
  return sortedValues[Math.min(sortedValues.length - 1, rank - 1)];
}

/**
 * Crystal Ball can label percentiles by the lower or upper tail probability.
 * Keep the nearest-rank observation rule and only mirror the probability for
 * the upper-tail display mode.
 */
export function percentileForDirection(
  sortedValues: number[],
  probability: number,
  direction: PercentileDirection = 'below',
): number {
  return crystalBallPercentile(sortedValues, direction === 'above' ? 1 - probability : probability);
}

/**
 * Returns an empirical probability for a threshold. Crystal Ball's statistics
 * dialog exposes both "below a value" and "above a value" directions; the
 * boundary sample belongs to both closed-tail queries.
 */
export function probabilityAtValue(
  values: readonly number[],
  value: number,
  direction: PercentileDirection = 'below',
): number {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length || !Number.isFinite(value)) return Number.NaN;
  const lowerBound = findFirstAtLeast(sorted, value);
  const upperBound = findFirstGreaterThan(sorted, value);
  return direction === 'below' ? upperBound / sorted.length : (sorted.length - lowerBound) / sorted.length;
}

/**
 * Returns the empirical probability inside a closed certainty range over the
 * extended real line. Finite and infinite endpoints are valid when ordered;
 * only finite observations contribute to either the match count or denominator.
 * Boundary observations are included, matching the closed-tail queries.
 */
export function probabilityBetweenValues(
  values: readonly number[],
  minimum: number,
  maximum: number,
): number {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length || Number.isNaN(minimum) || Number.isNaN(maximum) || minimum > maximum) return Number.NaN;
  const first = findFirstAtLeast(sorted, minimum);
  const afterLast = findFirstGreaterThan(sorted, maximum);
  return (afterLast - first) / sorted.length;
}

/**
 * Returns a finite-safe empirical range probability using linear interpolation
 * between adjacent ordered observations. Unlike probabilityBetweenValues, this
 * preserves the closed interval at observed lower endpoints while interpolating
 * through gaps between observations. Infinite bounds are supported for the
 * unbounded certainty presentation; invalid input returns NaN.
 */
export function probabilityBetweenValuesInterpolated(
  values: readonly number[],
  minimum: number | null,
  maximum: number | null,
): number {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  const lowerBound = minimum === null ? Number.NEGATIVE_INFINITY : minimum;
  const upperBound = maximum === null ? Number.POSITIVE_INFINITY : maximum;
  if (!sorted.length || Number.isNaN(lowerBound) || Number.isNaN(upperBound) || lowerBound > upperBound) return Number.NaN;
  const upperCdf = interpolatedEmpiricalCdfAtOrBelow(sorted, upperBound);
  const lowerExclusiveCdf = interpolatedEmpiricalCdfStrictlyBelow(sorted, lowerBound);
  const probability = upperCdf - lowerExclusiveCdf;
  return Number.isFinite(probability) ? Math.min(1, Math.max(0, probability)) : Number.NaN;
}

/** Descriptive alias for callers that name the CDF operation first. */
export const interpolatedProbabilityBetweenValues = probabilityBetweenValuesInterpolated;

function interpolatedEmpiricalCdfAtOrBelow(sorted: readonly number[], value: number): number {
  if (value === Number.NEGATIVE_INFINITY) return 0;
  if (value === Number.POSITIVE_INFINITY) return 1;
  const afterLast = findFirstGreaterThan(sorted, value);
  if (afterLast === 0) return 0;
  if (afterLast === sorted.length) return 1;
  const lower = sorted[afterLast - 1]!;
  const upper = sorted[afterLast]!;
  return (afterLast + interpolateFiniteFraction(lower, upper, value)) / sorted.length;
}

function interpolatedEmpiricalCdfStrictlyBelow(sorted: readonly number[], value: number): number {
  if (value === Number.NEGATIVE_INFINITY) return 0;
  if (value === Number.POSITIVE_INFINITY) return 1;
  const first = findFirstAtLeast(sorted, value);
  if (first === 0) return 0;
  if (first === sorted.length) return 1;
  if (sorted[first] === value) return first / sorted.length;
  return (first + interpolateFiniteFraction(sorted[first - 1]!, sorted[first]!, value)) / sorted.length;
}

function interpolateFiniteFraction(lower: number, upper: number, value: number): number {
  const span = upper - lower;
  if (Number.isFinite(span) && span > 0) return Math.min(1, Math.max(0, (value - lower) / span));
  const scale = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(value));
  if (!Number.isFinite(scale) || scale === 0) return 0;
  const scaledLower = lower / scale;
  const scaledUpper = upper / scale;
  const scaledSpan = scaledUpper - scaledLower;
  if (!Number.isFinite(scaledSpan) || scaledSpan <= 0) return 0;
  return Math.min(1, Math.max(0, (value / scale - scaledLower) / scaledSpan));
}

function findFirstAtLeast(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sorted[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

function findFirstGreaterThan(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sorted[middle] <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function summarize(values: number[]): SummaryStatistics {
  const finiteValues = values.filter(Number.isFinite);
  if (!finiteValues.length) {
    return {
      count: 0,
      mean: Number.NaN,
      median: Number.NaN,
      minimum: Number.NaN,
      maximum: Number.NaN,
      percentiles: {},
    };
  }
  const sorted = [...finiteValues].sort((a, b) => a - b);
  const mean = stableMean(finiteValues);
  const squaredDeviations = finiteValues.reduce((sum, value) => sum + (value - mean) ** 2, 0);
  const variance = finiteValues.length > 1 ? squaredDeviations / (finiteValues.length - 1) : undefined;
  const standardDeviation = variance === undefined ? undefined : Math.sqrt(Math.max(0, variance));
  const shape = distributionShape(sorted, mean, standardDeviation);
  return {
    count: finiteValues.length,
    mean,
    median: percentile(sorted, 0.5),
    ...(shape.mode === undefined ? {} : { mode: shape.mode }),
    variance,
    standardDeviation,
    coefficientOfVariation: mean === 0 || standardDeviation === undefined ? undefined : standardDeviation / mean,
    range: sorted[sorted.length - 1] - sorted[0],
    skewness: shape.skewness,
    kurtosis: shape.kurtosis,
    meanStandardError: standardDeviation === undefined ? undefined : standardDeviation / Math.sqrt(finiteValues.length),
    minimum: sorted[0],
    maximum: sorted[sorted.length - 1],
    percentiles: {
      p10: percentileForDirection(sorted, 0.1),
      p25: percentileForDirection(sorted, 0.25),
      p50: percentileForDirection(sorted, 0.5),
      p75: percentileForDirection(sorted, 0.75),
      p90: percentileForDirection(sorted, 0.9),
    },
  };
}

/**
 * Compute the mean without first summing values into an overflowing total.
 * The weighted fallback also handles opposite-signed finite endpoints whose
 * direct subtraction is not representable while their mean still is.
 */
function stableMean(values: readonly number[]): number {
  // Preserve the ordinary finite-sum rounding used by the reference data,
  // then fall back to weighted accumulation only when the sum overflows.
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    const corrected = value - compensation;
    const next = sum + corrected;
    compensation = (next - sum) - corrected;
    sum = next;
    if (!Number.isFinite(sum)) break;
  }
  if (Number.isFinite(sum)) return sum / values.length;

  let mean = 0;
  for (let index = 0; index < values.length; index += 1) {
    const count = index + 1;
    const value = values[index]!;
    const delta = value - mean;
    mean = Number.isFinite(delta)
      ? mean + delta / count
      : mean * (index / count) + value / count;
  }
  return mean;
}

/**
 * Crystal Ball defines skewness and Pearson kurtosis from the third and
 * fourth central moments divided by powers of its sample standard deviation.
 */
function distributionShape(sortedValues: readonly number[], mean: number, standardDeviation?: number) {
  let mode: number | undefined;
  let maximumFrequency = 1;
  let maximumFrequencyOccurrences = 0;
  for (let index = 0; index < sortedValues.length;) {
    let end = index + 1;
    while (end < sortedValues.length && sortedValues[end] === sortedValues[index]) end += 1;
    const frequency = end - index;
    if (frequency > maximumFrequency) {
      mode = sortedValues[index];
      maximumFrequency = frequency;
      maximumFrequencyOccurrences = 1;
    } else if (frequency === maximumFrequency && frequency > 1) {
      maximumFrequencyOccurrences += 1;
    }
    index = end;
  }
  if (maximumFrequencyOccurrences !== 1) mode = undefined;
  if (!sortedValues.length || standardDeviation === undefined || !(standardDeviation > 0)) {
    return { mode, skewness: undefined, kurtosis: undefined };
  }
  let thirdMoment = 0;
  let fourthMoment = 0;
  for (const value of sortedValues) {
    const deviation = value - mean;
    thirdMoment += deviation ** 3;
    fourthMoment += deviation ** 4;
  }
  thirdMoment /= sortedValues.length;
  fourthMoment /= sortedValues.length;
  return {
    mode,
    skewness: thirdMoment / standardDeviation ** 3,
    kurtosis: fourthMoment / standardDeviation ** 4,
  };
}

export function buildHistogram(values: number[], requestedBins = 18): HistogramBin[] {
  const finiteValues = values.filter(Number.isFinite);
  if (!finiteValues.length) return [];
  // Avoid spreading the full trial vector into Math.min/Math.max. Large
  // Crystal Ball runs can exceed the JavaScript argument-stack limit.
  let minimum = finiteValues[0];
  let maximum = finiteValues[0];
  for (let index = 1; index < finiteValues.length; index += 1) {
    const value = finiteValues[index];
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  return buildHistogramRange(finiteValues, requestedBins, minimum, maximum, 0);
}

/**
 * Crystal Ball's automatic forecast-chart range is mean ± 2.6 sample standard
 * deviations (about 99%). Values outside that range remain in all statistics
 * and in the probability denominator, but are not assigned to visible bins.
 */
export function buildDisplayHistogram(
  values: readonly number[],
  requestedBins = 18,
  standardDeviations = 2.6,
  includeMaximum = true,
): DistributionDisplay {
  const finiteValues = values.filter(Number.isFinite);
  if (!finiteValues.length) return {
    bins: [], totalCount: 0, displayedCount: 0, belowRangeCount: 0, aboveRangeCount: 0,
    minimum: Number.NaN, maximum: Number.NaN,
  };
  const statistics = summarize(finiteValues);
  const sampleMinimum = statistics.minimum;
  const sampleMaximum = statistics.maximum;
  const deviation = statistics.standardDeviation;
  if (!(standardDeviations > 0) || deviation === undefined || !(deviation > 0)
    || !Number.isFinite(statistics.mean) || !Number.isFinite(deviation)) {
    return {
      bins: buildHistogramRange(finiteValues, requestedBins, sampleMinimum, sampleMaximum, 0),
      totalCount: finiteValues.length,
      displayedCount: finiteValues.length,
      belowRangeCount: 0,
      aboveRangeCount: 0,
      minimum: sampleMinimum,
      maximum: sampleMaximum,
    };
  }
  // Oracle forecast charts do not extend the automatic sigma window beyond
  // the observed forecast extrema. Clamping here avoids rendering empty bins
  // past the sample range while preserving the complete-series denominator
  // and the below/above tail counts when either sigma bound falls inside it.
  const minimum = Math.max(sampleMinimum, statistics.mean - standardDeviations * deviation);
  const maximum = Math.min(sampleMaximum, statistics.mean + standardDeviations * deviation);
  const belowRangeCount = finiteValues.filter((value) => value < minimum).length;
  // Most product and GJB display contracts keep the right edge closed. A
  // caller with an explicitly observed upper-exclusive Oracle display can
  // opt into that contract without changing full-range or legacy callers.
  const aboveRangeCount = finiteValues.filter((value) => includeMaximum ? value > maximum : value >= maximum).length;
  const displayedCount = finiteValues.length - belowRangeCount - aboveRangeCount;
  return {
    bins: buildHistogramRange(finiteValues, requestedBins, minimum, maximum, belowRangeCount, includeMaximum),
    totalCount: finiteValues.length,
    displayedCount,
    belowRangeCount,
    aboveRangeCount,
    minimum,
    maximum,
    standardDeviations,
  };
}

function buildHistogramRange(
  finiteValues: readonly number[],
  requestedBins: number,
  minimum: number,
  maximum: number,
  belowRangeCount: number,
  includeMaximum = true,
): HistogramBin[] {
  if (minimum === maximum) {
    return [{
      minimum,
      maximum,
      width: 0,
      count: finiteValues.length,
      probability: 1,
      // A point mass has no finite density. Persist zero instead of Infinity
      // so result records remain JSON-safe; the zero-width bin still carries
      // the complete probability mass for frequency and probability views.
      density: 0,
      cumulativeCount: finiteValues.length,
      cumulativeProbability: 1,
      reverseCumulativeCount: finiteValues.length,
      reverseCumulativeProbability: 1,
    }];
  }
  // Crystal Ball's chart-bin preference is part of the result contract. Keep
  // the requested number of bins, including empty bins, so the visual and
  // cumulative views do not silently change with trial count.
  const normalizedBins = Number.isFinite(requestedBins) ? Math.floor(requestedBins) : 1;
  const binCount = Math.max(1, normalizedBins);
  const span = maximum - minimum;
  if (!Number.isFinite(span)) return buildExtremeHistogramRange(finiteValues, binCount, minimum, maximum, belowRangeCount, includeMaximum);
  const width = span / binCount;
  // A subnormal span can underflow when divided into the requested number of
  // bins. In that case quotient-based indexing becomes 0 / 0 and silently
  // drops every sample; use monotone boundary comparisons instead.
  if (!(width > 0)) return buildUnderflowHistogramRange(finiteValues, binCount, minimum, maximum, belowRangeCount, includeMaximum);
  const counts = Array.from({ length: binCount }, () => 0);
  for (const value of finiteValues) {
    if (value < minimum || value > maximum || (!includeMaximum && value >= maximum)) continue;
    const index = Math.min(binCount - 1, Math.floor((value - minimum) / width));
    counts[index] += 1;
  }
  let cumulativeCount = belowRangeCount;
  return counts.map((count, index) => {
    cumulativeCount += count;
    const binMinimum = minimum + index * width;
    const binMaximum = index === binCount - 1 ? maximum : minimum + (index + 1) * width;
    return {
      minimum: binMinimum,
      maximum: binMaximum,
      width: binMaximum - binMinimum,
      count,
      probability: count / finiteValues.length,
      density: safeDensity(count / finiteValues.length, width),
      cumulativeCount,
      cumulativeProbability: cumulativeCount / finiteValues.length,
      reverseCumulativeCount: finiteValues.length - cumulativeCount + count,
      reverseCumulativeProbability: (finiteValues.length - cumulativeCount + count) / finiteValues.length,
    };
  });
}

function buildUnderflowHistogramRange(
  finiteValues: readonly number[],
  binCount: number,
  minimum: number,
  maximum: number,
  belowRangeCount: number,
  includeMaximum: boolean,
): HistogramBin[] {
  const boundaries = Array.from({ length: binCount + 1 }, (_, index) => index === 0
    ? minimum
    : index === binCount
      ? maximum
      : finiteInterpolate(minimum, maximum, index / binCount));
  const counts = Array.from({ length: binCount }, () => 0);
  for (const value of finiteValues) {
    if (value < minimum || value > maximum || (!includeMaximum && value >= maximum)) continue;
    let index = 0;
    while (index < binCount - 1 && value > boundaries[index + 1]!) index += 1;
    counts[index] += 1;
  }
  let cumulativeCount = belowRangeCount;
  return counts.map((count, index) => {
    cumulativeCount += count;
    const binMinimum = boundaries[index]!;
    const binMaximum = boundaries[index + 1]!;
    const width = finiteWidth(binMinimum, binMaximum);
    return {
      minimum: binMinimum,
      maximum: binMaximum,
      width,
      count,
      probability: count / finiteValues.length,
      density: safeDensity(count / finiteValues.length, width),
      cumulativeCount,
      cumulativeProbability: cumulativeCount / finiteValues.length,
      reverseCumulativeCount: finiteValues.length - cumulativeCount + count,
      reverseCumulativeProbability: (finiteValues.length - cumulativeCount + count) / finiteValues.length,
    };
  });
}

/**
 * A simulation can legally yield finite values near both Number limits. Their
 * subtraction overflows although both endpoints are serializable. Preserve the
 * full-domain bin contract without emitting NaN/Infinity into result JSON.
 */
function buildExtremeHistogramRange(
  finiteValues: readonly number[],
  binCount: number,
  minimum: number,
  maximum: number,
  belowRangeCount: number,
  includeMaximum: boolean,
): HistogramBin[] {
  const boundaries = Array.from({ length: binCount + 1 }, (_, index) => index === 0
    ? minimum
    : index === binCount
      ? maximum
      : finiteInterpolate(minimum, maximum, index / binCount));
  const counts = Array.from({ length: binCount }, () => 0);
  for (const value of finiteValues) {
    if (value < minimum || value > maximum || (!includeMaximum && value >= maximum)) continue;
    let index = 0;
    while (index < binCount - 1 && value > boundaries[index + 1]) index += 1;
    counts[index] += 1;
  }
  let cumulativeCount = belowRangeCount;
  return counts.map((count, index) => {
    cumulativeCount += count;
    const binMinimum = boundaries[index];
    const binMaximum = boundaries[index + 1];
    const width = finiteWidth(binMinimum, binMaximum);
    return {
      minimum: binMinimum,
      maximum: binMaximum,
      width,
      count,
      probability: count / finiteValues.length,
      // The exact width is outside IEEE-754's finite range; zero avoids a
      // misleading non-finite density while counts/probabilities stay exact.
      density: safeDensity(count / finiteValues.length, width),
      cumulativeCount,
      cumulativeProbability: cumulativeCount / finiteValues.length,
      reverseCumulativeCount: finiteValues.length - cumulativeCount + count,
      reverseCumulativeProbability: (finiteValues.length - cumulativeCount + count) / finiteValues.length,
    };
  });
}

function safeDensity(probability: number, width: number): number {
  if (!(width > 0) || !Number.isFinite(width)) return 0;
  const density = probability / width;
  return Number.isFinite(density) ? density : 0;
}

function finiteInterpolate(minimum: number, maximum: number, ratio: number): number {
  const span = maximum - minimum;
  return Number.isFinite(span)
    ? minimum + span * ratio
    : minimum * (1 - ratio) + maximum * ratio;
}

function finiteWidth(minimum: number, maximum: number): number {
  const width = maximum - minimum;
  return Number.isFinite(width) && width >= 0 ? width : Number.MAX_VALUE;
}

/**
 * Builds the data consumed by Crystal Ball-style frequency and cumulative
 * distribution views from one immutable trial sequence.
 */
export function buildDistributionView(
  values: readonly number[],
  view: DistributionView = 'probability',
  requestedBins = 18,
): DistributionViewBin[] {
  const bins = buildHistogram([...values], requestedBins);
  return bins.map((bin) => {
    const value = view === 'frequency'
      ? bin.count
      : view === 'probability'
        ? bin.probability ?? 0
        : view === 'density'
          ? Number.isFinite(bin.density) ? bin.density! : 0
        : view === 'cumulative'
          ? bin.cumulativeProbability ?? 0
          : bin.reverseCumulativeProbability ?? 0;
    return { ...bin, value, displayValue: value };
  });
}

export function buildDisplayDistributionView(
  values: readonly number[],
  view: DistributionView = 'probability',
  requestedBins = 18,
  standardDeviations = 2.6,
  includeMaximum = true,
): DistributionViewDisplay {
  const display = buildDisplayHistogram(values, requestedBins, standardDeviations, includeMaximum);
  return {
    ...display,
    bins: display.bins.map((bin) => {
      const value = view === 'frequency'
        ? bin.count
        : view === 'probability'
          ? bin.probability ?? 0
          : view === 'density'
            ? Number.isFinite(bin.density) ? bin.density! : 0
            : view === 'cumulative'
              ? bin.cumulativeProbability ?? 0
              : bin.reverseCumulativeProbability ?? 0;
      return { ...bin, value, displayValue: value };
    }),
  };
}

/** Average ranks make the metric stable for repeated discrete values. */
export function rankValues(values: readonly number[]): number[] {
  const entries = values.map((value, index) => ({ value, index })).filter((entry) => Number.isFinite(entry.value));
  const ranked = Array.from({ length: values.length }, () => Number.NaN);
  entries.sort((left, right) => left.value - right.value);
  let index = 0;
  while (index < entries.length) {
    let end = index + 1;
    while (end < entries.length && entries[end].value === entries[index].value) end += 1;
    const averageRank = (index + 1 + end) / 2;
    for (let cursor = index; cursor < end; cursor += 1) ranked[entries[cursor].index] = averageRank;
    index = end;
  }
  return ranked;
}

export function spearmanRankCorrelation(left: readonly number[], right: readonly number[]): number {
  const count = Math.min(left.length, right.length);
  const pairedLeft: number[] = [];
  const pairedRight: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (Number.isFinite(left[index]) && Number.isFinite(right[index])) {
      pairedLeft.push(left[index]);
      pairedRight.push(right[index]);
    }
  }
  if (pairedLeft.length < 2) return Number.NaN;
  const correlation = pearsonCorrelation(rankValues(pairedLeft), rankValues(pairedRight));
  return Number.isFinite(correlation) ? Math.max(-1, Math.min(1, correlation)) : Number.NaN;
}

/**
 * Estimates Crystal Ball's variance-contribution view from rank sensitivities.
 * Squared rank correlations are normalized so visible contributions sum to
 * one, while preserving each input's relative share of forecast variance.
 */
export function sensitivityResults(
  inputs: readonly { label: string; values: readonly number[] }[],
  forecastValues: readonly number[],
): SensitivityResult[] {
  const raw = inputs.map((input) => {
    const rankCorrelation = spearmanRankCorrelation(input.values, forecastValues);
    const squaredCorrelation = Number.isFinite(rankCorrelation) ? rankCorrelation ** 2 : 0;
    return { label: input.label, rankCorrelation, contributionToVariance: Number.isFinite(squaredCorrelation) ? squaredCorrelation : 0 };
  });
  const total = raw.reduce((sum, item) => sum + item.contributionToVariance, 0);
  return raw.map((item) => ({
    ...item,
    contributionToVariance: Number.isFinite(total) && total > 0 ? item.contributionToVariance / total : 0,
  })).sort((left, right) => {
    const leftMagnitude = Number.isFinite(left.rankCorrelation) ? Math.abs(left.rankCorrelation) : -1;
    const rightMagnitude = Number.isFinite(right.rankCorrelation) ? Math.abs(right.rankCorrelation) : -1;
    return rightMagnitude - leftMagnitude;
  });
}

export function buildCertaintyBands(
  values: readonly number[],
  certainties: readonly number[] = [0.5, 0.8, 0.95],
): CertaintyBand[] {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  if (!sorted.length) return [];
  return certainties
    .filter((certainty) => Number.isFinite(certainty) && certainty > 0 && certainty <= 1)
    .map((certainty) => {
      const tail = (1 - certainty) / 2;
      return {
        certainty,
        lower: percentileForDirection(sorted, tail),
        median: percentile(sorted, 0.5),
        upper: percentileForDirection(sorted, 1 - tail),
      };
    });
}

export function pearsonCorrelation(left: number[], right: number[]): number {
  const count = Math.min(left.length, right.length);
  if (count < 2) return Number.NaN;
  const leftMean = left.slice(0, count).reduce((sum, value) => sum + value, 0) / count;
  const rightMean = right.slice(0, count).reduce((sum, value) => sum + value, 0) / count;
  let numerator = 0;
  let leftSquares = 0;
  let rightSquares = 0;
  for (let index = 0; index < count; index += 1) {
    const leftDelta = left[index] - leftMean;
    const rightDelta = right[index] - rightMean;
    numerator += leftDelta * rightDelta;
    leftSquares += leftDelta ** 2;
    rightSquares += rightDelta ** 2;
  }
  const denominator = Math.sqrt(leftSquares * rightSquares);
  return denominator === 0 ? 0 : numerator / denominator;
}
