import type { PercentileDirection } from './types';

/**
 * Opt-in numerical rules used when comparing a replay with Crystal Ball
 * 11.1 public evidence.  The default simulation/statistics path does not
 * import or call this module.
 */
export const ORACLE_COMPATIBILITY_VERSION = 'crystal-ball-11.1-numeric-v2' as const;

export const ORACLE_COMPATIBILITY_RULES = {
  mean: 'left-to-right-finite-sum-divided-by-count',
  variance: 'two-pass-sample-variance-n-minus-one',
  standardDeviation: 'sqrt-sample-variance',
  moments: 'two-pass-central-moments-divided-by-count-and-sample-standard-deviation',
  median: 'linear-middle-observation-average',
  percentiles: 'nearest-rank-ceil-count-probability-rounded-to-15-decimal-places',
  histogram: 'padded-observed-extrema-0.01-percent-with-sequential-boundaries-and-clamped-index',
  displayRange: 'mean-plus-minus-2.8-sample-standard-deviations-clamped-to-extrema',
} as const;

export type OracleCompatibilityStatistics = {
  count: number;
  mean: number;
  median: number;
  mode?: number;
  variance?: number;
  standardDeviation?: number;
  coefficientOfVariation?: number;
  minimum: number;
  maximum: number;
  range: number;
  skewness?: number;
  kurtosis?: number;
  meanStandardError?: number;
  percentiles: Record<string, number>;
};

export type OracleCompatibilityBin = {
  index: number;
  minimum: number;
  maximum: number;
  count: number;
  probability: number;
  cumulativeCount: number;
  cumulativeProbability: number;
  reverseCumulativeCount: number;
  reverseCumulativeProbability: number;
};

export type OracleCompatibilityDisplay = {
  bins: OracleCompatibilityBin[];
  totalCount: number;
  displayedCount: number;
  belowRangeCount: number;
  aboveRangeCount: number;
  minimum: number;
  maximum: number;
};

function requireFiniteValues(values: readonly number[]): number[] {
  if (!values.length || values.some((value) => !Number.isFinite(value))) {
    throw new Error('Crystal Ball 11.1 兼容核要求非空且全部有限的 binary64 试验序列。');
  }
  return [...values];
}

function extrema(values: readonly number[]): { minimum: number; maximum: number } {
  let minimum = values[0]!;
  let maximum = values[0]!;
  for (let index = 1; index < values.length; index += 1) {
    const value = values[index]!;
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  return { minimum, maximum };
}

/** Returns the canonical unsigned 64-bit IEEE-754 bit pattern. */
export function binary64Hex(value: number): string {
  if (!Number.isFinite(value)) throw new Error('Crystal Ball 11.1 兼容核拒绝非有限 binary64。');
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, false);
  return `0x${view.getBigUint64(0, false).toString(16).padStart(16, '0')}`;
}

export function binary64FromHex(hex: string): number {
  if (!/^0x[0-9a-f]{16}$/i.test(hex)) throw new Error('Crystal Ball 11.1 兼容核拒绝非法 binary64 十六进制。');
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setBigUint64(0, BigInt(hex), false);
  const value = view.getFloat64(0, false);
  if (!Number.isFinite(value)) throw new Error('Crystal Ball 11.1 兼容核拒绝非有限 binary64 十六进制。');
  return value;
}

function orderedBits(value: number): bigint {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, false);
  const bits = view.getBigUint64(0, false);
  const sign = 1n << 63n;
  const mask = (1n << 64n) - 1n;
  return (bits & sign) !== 0n ? (~bits + 1n) & mask : bits + sign;
}

export type Binary64Comparison = {
  expectedHex: string;
  actualHex: string;
  bitExact: boolean;
  ulpDistance: number;
};

export function compareBinary64(expected: number, actual: number): Binary64Comparison {
  const expectedHex = binary64Hex(expected);
  const actualHex = binary64Hex(actual);
  const left = orderedBits(expected);
  const right = orderedBits(actual);
  const distance = left >= right ? left - right : right - left;
  return {
    expectedHex,
    actualHex,
    bitExact: Object.is(expected, actual),
    ulpDistance: distance > BigInt(Number.MAX_SAFE_INTEGER) ? Number.POSITIVE_INFINITY : Number(distance),
  };
}

/**
 * Crystal Ball's public Percentiles table uses a nearest-rank observation.
 *
 * The 11.1 DevKit returns the selected percentile through a public COM
 * number whose value is rounded to fifteen decimal places.  Keeping that
 * conversion in the opt-in compatibility kernel is important: rounding the
 * value only while rendering a table would still leave the binary64 evidence
 * and downstream chart labels different from Crystal Ball.
 */
export function oracleCompatibilityPercentile(
  sortedValues: readonly number[],
  probability: number,
  direction: PercentileDirection = 'below',
): number {
  if (!sortedValues.length) return Number.NaN;
  const bounded = Math.max(0, Math.min(1, probability));
  const effective = direction === 'above' ? 1 - bounded : bounded;
  if (effective <= 0) return roundOraclePercentile(sortedValues[0]!);
  const rank = Math.ceil(sortedValues.length * effective);
  return roundOraclePercentile(sortedValues[Math.min(sortedValues.length - 1, rank - 1)]!);
}

function roundOraclePercentile(value: number): number {
  // Number#toFixed intentionally falls back to exponential notation for
  // values >= 1e21; converting that notation back to Number preserves the
  // finite binary64 value instead of manufacturing an overflow.
  const rounded = Number(value.toFixed(15));
  if (!Number.isFinite(rounded)) throw new Error('Crystal Ball 11.1 兼容核百分位数舍入产生非有限结果。');
  return rounded;
}

function mode(sortedValues: readonly number[]): number | undefined {
  let selected: number | undefined;
  let maximumFrequency = 1;
  let tiedModes = 0;
  for (let index = 0; index < sortedValues.length;) {
    let end = index + 1;
    while (end < sortedValues.length && sortedValues[end] === sortedValues[index]) end += 1;
    const frequency = end - index;
    if (frequency > maximumFrequency) {
      selected = sortedValues[index];
      maximumFrequency = frequency;
      tiedModes = 1;
    } else if (frequency === maximumFrequency && frequency > 1) {
      tiedModes += 1;
    }
    index = end;
  }
  return tiedModes === 1 ? selected : undefined;
}

/**
 * Replays the numerical rules independently from the default online
 * accumulator.  It is intended for explicit Crystal Ball evidence comparison
 * only; it does not alter runtime simulation results.
 */
export function summarizeOracleCompatibility(
  inputValues: readonly number[],
  direction: PercentileDirection = 'below',
): OracleCompatibilityStatistics {
  const values = requireFiniteValues(inputValues);
  const sorted = [...values].sort((left, right) => left - right);
  const { minimum, maximum } = extrema(values);
  let total = 0;
  for (const value of values) {
    total += value;
    if (!Number.isFinite(total)) throw new Error('Crystal Ball 11.1 兼容核求和产生非有限结果。');
  }
  const count = values.length;
  const mean = total / count;
  if (!Number.isFinite(mean)) throw new Error('Crystal Ball 11.1 兼容核均值不是有限结果。');
  let squaredDeviationSum = 0;
  let cubedDeviationSum = 0;
  let fourthDeviationSum = 0;
  for (const value of values) {
    const deviation = value - mean;
    squaredDeviationSum += deviation ** 2;
    cubedDeviationSum += deviation ** 3;
    fourthDeviationSum += deviation ** 4;
  }
  const variance = count > 1 ? squaredDeviationSum / (count - 1) : undefined;
  const standardDeviation = variance === undefined ? undefined : Math.sqrt(Math.max(0, variance));
  const median = count % 2 === 0
    ? (sorted[count / 2 - 1]! + sorted[count / 2]!) / 2
    : sorted[Math.floor(count / 2)]!;
  const statistics: OracleCompatibilityStatistics = {
    count,
    mean,
    median,
    ...(mode(sorted) === undefined ? {} : { mode: mode(sorted) }),
    variance,
    standardDeviation,
    coefficientOfVariation: mean === 0 || standardDeviation === undefined ? undefined : standardDeviation / mean,
    minimum,
    maximum,
    range: maximum - minimum,
    skewness: standardDeviation && standardDeviation > 0
      ? (cubedDeviationSum / count) / standardDeviation ** 3
      : undefined,
    kurtosis: standardDeviation && standardDeviation > 0
      ? (fourthDeviationSum / count) / standardDeviation ** 4
      : undefined,
    meanStandardError: standardDeviation === undefined ? undefined : standardDeviation / Math.sqrt(count),
    percentiles: {
      p10: oracleCompatibilityPercentile(sorted, 0.1, direction),
      p25: oracleCompatibilityPercentile(sorted, 0.25, direction),
      p50: oracleCompatibilityPercentile(sorted, 0.5, direction),
      p75: oracleCompatibilityPercentile(sorted, 0.75, direction),
      p90: oracleCompatibilityPercentile(sorted, 0.9, direction),
    },
  };
  for (const [name, value] of Object.entries(statistics)) {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`Crystal Ball 11.1 兼容核统计量非有限：${name}。`);
  }
  return statistics;
}

export function buildOracleCompatibilityBins(
  inputValues: readonly number[],
  binCount = 50,
  paddingRatio = 0.0001,
): OracleCompatibilityBin[] {
  const values = requireFiniteValues(inputValues);
  if (!Number.isSafeInteger(binCount) || binCount < 1 || !Number.isFinite(paddingRatio) || paddingRatio < 0) {
    throw new Error('Crystal Ball 11.1 兼容核分箱配置无效。');
  }
  const { minimum, maximum } = extrema(values);
  const span = maximum - minimum;
  const paddedMinimum = minimum - span * paddingRatio;
  const paddedMaximum = maximum + span * paddingRatio;
  if (!Number.isFinite(paddedMinimum) || !Number.isFinite(paddedMaximum)) throw new Error('Crystal Ball 11.1 兼容核分箱边界非有限。');
  const width = (paddedMaximum - paddedMinimum) / binCount;
  const boundaries = sequentialBoundaries(paddedMinimum, paddedMaximum, width, binCount);
  const counts = Array.from({ length: binCount }, () => 0);
  if (width === 0) counts[0] = values.length;
  else for (const value of values) {
    const rawIndex = findSequentialBinIndex(value, boundaries, binCount);
    counts[rawIndex] += 1;
  }
  let cumulative = 0;
  return counts.map((count, index) => {
    cumulative += count;
    const reverse = values.length - cumulative + count;
    const binMinimum = boundaries[index]!;
    const binMaximum = boundaries[index + 1]!;
    return {
      index,
      minimum: binMinimum,
      maximum: binMaximum,
      count,
      probability: count / values.length,
      cumulativeCount: cumulative,
      cumulativeProbability: cumulative / values.length,
      reverseCumulativeCount: reverse,
      reverseCumulativeProbability: reverse / values.length,
    };
  });
}

export function buildOracleCompatibilityDisplay(
  inputValues: readonly number[],
  binCount = 50,
  standardDeviations = 2.8,
): OracleCompatibilityDisplay {
  const values = requireFiniteValues(inputValues);
  if (!Number.isFinite(standardDeviations) || standardDeviations <= 0) throw new Error('Crystal Ball 11.1 兼容核显示标准差倍数无效。');
  const statistics = summarizeOracleCompatibility(values);
  const minimum = Math.max(statistics.minimum, statistics.mean - standardDeviations * (statistics.standardDeviation ?? 0));
  const maximum = Math.min(statistics.maximum, statistics.mean + standardDeviations * (statistics.standardDeviation ?? 0));
  const belowRangeCount = values.filter((value) => value < minimum).length;
  const aboveRangeCount = values.filter((value) => value > maximum).length;
  const displayedValues = values.filter((value) => value >= minimum && value <= maximum);
  const bins = buildOracleCompatibilityBinsInRange(values, displayedValues.length, binCount, minimum, maximum, belowRangeCount);
  return { bins, totalCount: values.length, displayedCount: displayedValues.length, belowRangeCount, aboveRangeCount, minimum, maximum };
}

function buildOracleCompatibilityBinsInRange(
  values: readonly number[],
  displayedCount: number,
  binCount: number,
  minimum: number,
  maximum: number,
  belowRangeCount: number,
): OracleCompatibilityBin[] {
  if (!Number.isSafeInteger(binCount) || binCount < 1 || minimum > maximum) throw new Error('Crystal Ball 11.1 兼容核显示分箱配置无效。');
  const width = (maximum - minimum) / binCount;
  const boundaries = sequentialBoundaries(minimum, maximum, width, binCount);
  const counts = Array.from({ length: binCount }, () => 0);
  for (const value of values) {
    if (value < minimum || value > maximum) continue;
    const rawIndex = width === 0 ? 0 : findSequentialBinIndex(value, boundaries, binCount);
    counts[rawIndex] += 1;
  }
  if (counts.reduce((sum, value) => sum + value, 0) !== displayedCount) throw new Error('Crystal Ball 11.1 兼容核显示分箱计数不一致。');
  let cumulative = belowRangeCount;
  return counts.map((count, index) => {
    cumulative += count;
    const reverse = values.length - cumulative + count;
    return {
      index,
      minimum: boundaries[index]!,
      maximum: boundaries[index + 1]!,
      count,
      probability: count / values.length,
      cumulativeCount: cumulative,
      cumulativeProbability: cumulative / values.length,
      reverseCumulativeCount: reverse,
      reverseCumulativeProbability: reverse / values.length,
    };
  });
}

/**
 * Crystal Ball emits each next chart boundary from the preceding boundary
 * plus the computed width.  `minimum + index * width` is mathematically
 * equivalent but can drift by several ULPs as the index grows.  The public
 * ExtractDataND evidence uses the sequential form for every boundary,
 * including the last one; it does not replace the accumulated last boundary
 * with the independently computed padded maximum.
 */
function sequentialBoundaries(
  minimum: number,
  maximum: number,
  width: number,
  binCount: number,
): number[] {
  const boundaries = [minimum];
  for (let index = 1; index <= binCount; index += 1) {
    const previous = boundaries[index - 1]!;
    const sequential = previous + width;
    if (Number.isFinite(sequential) && sequential > previous) {
      boundaries.push(sequential);
      continue;
    }
    const ratio = index / binCount;
    const span = maximum - minimum;
    const interpolated = Number.isFinite(span)
      ? minimum + span * ratio
      : minimum * (1 - ratio) + maximum * ratio;
    boundaries.push(Number.isFinite(interpolated) ? interpolated : previous);
  }
  return boundaries;
}

function findSequentialBinIndex(value: number, boundaries: readonly number[], binCount: number): number {
  let index = 0;
  while (index < binCount - 1 && value >= boundaries[index + 1]!) index += 1;
  return index;
}
