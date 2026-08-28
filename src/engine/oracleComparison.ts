import { pearsonCorrelation, rankValues } from './statistics';

export const ORACLE_TRIAL_TOLERANCE = 1e-12;
export const ORACLE_AGGREGATE_TOLERANCE = 1e-9;

export type TrialSequenceMismatch = {
  index: number;
  actual: number;
  expected: number;
  difference: number | null;
};

export type TrialSequenceComparison = {
  actualCount: number;
  expectedCount: number;
  comparedCount: number;
  expectedSequenceAvailable: boolean;
  lengthMatches: boolean;
  withinTolerance: boolean;
  matches: boolean;
  tolerance: number;
  maxAbsoluteDifference: number | null;
  maxDifferenceIndex: number | null;
  meanAbsoluteDifference: number | null;
  exactMatchCount: number;
  firstMismatch: TrialSequenceMismatch | null;
  pearsonCorrelation: number | null;
  rankCorrelation: number | null;
};

export type AggregateDifferenceMap = Readonly<Record<string, number | null | undefined>>;

export type AggregateDifferenceComparison = {
  tolerance: number;
  comparedFields: string[];
  unavailableFields: string[];
  mismatchedFields: string[];
  matches: boolean;
  complete: boolean;
};

export type OracleComparisonStatus = '待复验' | '有差异';

export type OracleComparisonAssessment = {
  status: OracleComparisonStatus;
  differenceCategory: 'ALG/STAT' | null;
  diagnostics: string[];
  sequence: TrialSequenceComparison;
  aggregates: AggregateDifferenceComparison;
  allEvidenceMatches: boolean;
};

export type EmpiricalDistributionComparison = {
  actualCount: number;
  expectedCount: number;
  status: 'insufficient-data' | 'compatible-at-95%' | 'different-at-95%';
  ksStatistic: number | null;
  ksCriticalValue95: number | null;
  compatibleAt95: boolean | null;
  meanDifference: number | null;
  meanStandardError: number | null;
  meanZScore: number | null;
  varianceRatio: number | null;
  diagnostics: string[];
};

function finiteMetric(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/**
 * Compares ordered trial streams. An absent or empty expected stream is not a
 * match: it is intentionally distinguished from a verified equal sequence.
 */
export function compareTrialSequences(
  actual: readonly number[],
  expected: readonly number[] | undefined | null,
  tolerance = ORACLE_TRIAL_TOLERANCE,
): TrialSequenceComparison {
  const expectedValues = expected ?? [];
  const comparedCount = Math.min(actual.length, expectedValues.length);
  const expectedSequenceAvailable = expectedValues.length > 0;
  let maxAbsoluteDifference = 0;
  let maxDifferenceIndex = -1;
  let absoluteDifferenceTotal = 0;
  let finiteComparisonCount = 0;
  let exactMatchCount = 0;
  let firstMismatch: TrialSequenceMismatch | null = null;

  for (let index = 0; index < comparedCount; index += 1) {
    const actualValue = actual[index];
    const expectedValue = expectedValues[index];
    const finiteValues = Number.isFinite(actualValue) && Number.isFinite(expectedValue);
    const difference = finiteValues ? actualValue - expectedValue : null;
    const absoluteDifference = difference === null ? null : Math.abs(difference);

    if (absoluteDifference !== null) {
      finiteComparisonCount += 1;
      absoluteDifferenceTotal += absoluteDifference;
      if (absoluteDifference === 0) exactMatchCount += 1;
      if (absoluteDifference > maxAbsoluteDifference) {
        maxAbsoluteDifference = absoluteDifference;
        maxDifferenceIndex = index;
      }
    }

    if (!firstMismatch && (absoluteDifference === null || absoluteDifference > tolerance)) {
      firstMismatch = { index, actual: actualValue, expected: expectedValue, difference };
    }
  }

  const actualCompared = actual.slice(0, comparedCount);
  const expectedCompared = expectedValues.slice(0, comparedCount);
  const canCorrelate = comparedCount > 1 && finiteComparisonCount === comparedCount;
  const lengthMatches = expectedSequenceAvailable && actual.length === expectedValues.length;
  const withinTolerance = lengthMatches && firstMismatch === null;

  return {
    actualCount: actual.length,
    expectedCount: expectedValues.length,
    comparedCount,
    expectedSequenceAvailable,
    lengthMatches,
    withinTolerance,
    matches: withinTolerance,
    tolerance,
    maxAbsoluteDifference: finiteComparisonCount ? maxAbsoluteDifference : null,
    maxDifferenceIndex: maxDifferenceIndex < 0 ? null : maxDifferenceIndex,
    meanAbsoluteDifference: finiteComparisonCount ? absoluteDifferenceTotal / finiteComparisonCount : null,
    exactMatchCount,
    firstMismatch,
    pearsonCorrelation: canCorrelate ? finiteMetric(pearsonCorrelation(actualCompared, expectedCompared)) : null,
    rankCorrelation: canCorrelate ? finiteMetric(pearsonCorrelation(rankValues(actualCompared), rankValues(expectedCompared))) : null,
  };
}

export const compareOracleTrialSequences = compareTrialSequences;

export function compareAggregateDifferences(
  statistics: AggregateDifferenceMap,
  percentiles: AggregateDifferenceMap,
  tolerance = ORACLE_AGGREGATE_TOLERANCE,
): AggregateDifferenceComparison {
  const comparedFields: string[] = [];
  const unavailableFields: string[] = [];
  const mismatchedFields: string[] = [];

  for (const [group, differences] of Object.entries({ statistics, percentiles })) {
    for (const [field, value] of Object.entries(differences)) {
      const label = group + '.' + field;
      if (value === null || value === undefined) {
        unavailableFields.push(label);
      } else {
        comparedFields.push(label);
        if (!Number.isFinite(value) || Math.abs(value) > tolerance) mismatchedFields.push(label);
      }
    }
  }

  return {
    tolerance,
    comparedFields,
    unavailableFields,
    mismatchedFields,
    matches: mismatchedFields.length === 0,
    complete: unavailableFields.length === 0,
  };
}

export function resolveOracleComparisonStatus(input: {
  oracleSequence: TrialSequenceComparison;
  statisticDiffs: AggregateDifferenceMap;
  percentileDiffs: AggregateDifferenceMap;
  aggregateTolerance?: number;
}): OracleComparisonAssessment {
  const aggregates = compareAggregateDifferences(
    input.statisticDiffs,
    input.percentileDiffs,
    input.aggregateTolerance,
  );
  const diagnostics: string[] = [];

  if (!input.oracleSequence.expectedSequenceAvailable) {
    diagnostics.push('缺少逐试验序列证据；无法验证 Oracle 与产品的逐试验对齐。');
  } else {
    if (!input.oracleSequence.lengthMatches) {
      diagnostics.push(
        'Oracle 逐试验序列长度不一致：产品 ' + input.oracleSequence.actualCount
        + '，Oracle ' + input.oracleSequence.expectedCount + '。',
      );
    }
    if (input.oracleSequence.firstMismatch) {
      diagnostics.push(
        'Oracle 逐试验序列第 ' + input.oracleSequence.firstMismatch.index
        + ' 次试验超出 ' + input.oracleSequence.tolerance + ' 容差。',
      );
    }
  }
  if (!aggregates.matches) {
    diagnostics.push(
      '统计/百分位字段超出 ' + aggregates.tolerance
      + ' 容差：' + aggregates.mismatchedFields.join('、') + '。',
    );
  }
  if (aggregates.unavailableFields.length) {
    diagnostics.push('缺少可比较的聚合字段：' + aggregates.unavailableFields.join('、') + '。');
  }

  const sequenceMismatch = input.oracleSequence.expectedSequenceAvailable && !input.oracleSequence.matches;
  const status: OracleComparisonStatus = sequenceMismatch || !aggregates.matches ? '有差异' : '待复验';
  return {
    status,
    differenceCategory: status === '有差异' ? 'ALG/STAT' : null,
    diagnostics,
    sequence: input.oracleSequence,
    aggregates,
    allEvidenceMatches: input.oracleSequence.matches && aggregates.matches && aggregates.complete,
  };
}

function sampleMoments(values: readonly number[]): { mean: number; variance: number } {
  const mean = values.reduce((total, value) => total + value, 0) / values.length;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1);
  return { mean, variance };
}

function twoSampleKolmogorovSmirnov(actual: readonly number[], expected: readonly number[]): number {
  const actualSorted = [...actual].sort((left, right) => left - right);
  const expectedSorted = [...expected].sort((left, right) => left - right);
  let actualIndex = 0;
  let expectedIndex = 0;
  let maximumDifference = 0;

  while (actualIndex < actualSorted.length || expectedIndex < expectedSorted.length) {
    const actualValue = actualSorted[actualIndex] ?? Number.POSITIVE_INFINITY;
    const expectedValue = expectedSorted[expectedIndex] ?? Number.POSITIVE_INFINITY;
    const value = Math.min(actualValue, expectedValue);
    while (actualIndex < actualSorted.length && actualSorted[actualIndex] <= value) actualIndex += 1;
    while (expectedIndex < expectedSorted.length && expectedSorted[expectedIndex] <= value) expectedIndex += 1;
    maximumDifference = Math.max(
      maximumDifference,
      Math.abs(actualIndex / actualSorted.length - expectedIndex / expectedSorted.length),
    );
  }

  return maximumDifference;
}

/**
 * Compares two finite output streams as distributions only. This does not
 * establish trial-order, RNG, assumption-input, or rendering parity.
 */
export function compareEmpiricalDistributions(
  actual: readonly number[],
  expected: readonly number[],
): EmpiricalDistributionComparison {
  const diagnostics = ['该诊断仅衡量输出分布相容性，不能证明逐试验随机序列、假设输入、参数映射或图形渲染一致。'];
  if (actual.length < 2 || expected.length < 2) {
    diagnostics.unshift('样本量不足，无法进行双样本分布比较。');
    return {
      actualCount: actual.length,
      expectedCount: expected.length,
      status: 'insufficient-data',
      ksStatistic: null,
      ksCriticalValue95: null,
      compatibleAt95: null,
      meanDifference: null,
      meanStandardError: null,
      meanZScore: null,
      varianceRatio: null,
      diagnostics,
    };
  }
  if (!actual.every(Number.isFinite) || !expected.every(Number.isFinite)) {
    diagnostics.unshift('样本包含非有限数值，无法进行双样本分布比较。');
    return {
      actualCount: actual.length,
      expectedCount: expected.length,
      status: 'insufficient-data',
      ksStatistic: null,
      ksCriticalValue95: null,
      compatibleAt95: null,
      meanDifference: null,
      meanStandardError: null,
      meanZScore: null,
      varianceRatio: null,
      diagnostics,
    };
  }

  const actualMoments = sampleMoments(actual);
  const expectedMoments = sampleMoments(expected);
  const ksStatistic = twoSampleKolmogorovSmirnov(actual, expected);
  const ksCriticalValue95 = 1.36 * Math.sqrt((actual.length + expected.length) / (actual.length * expected.length));
  const meanDifference = actualMoments.mean - expectedMoments.mean;
  const meanStandardError = Math.sqrt(actualMoments.variance / actual.length + expectedMoments.variance / expected.length);
  const meanZScore = meanStandardError > 0 ? meanDifference / meanStandardError : null;
  const varianceRatio = expectedMoments.variance > 0 ? actualMoments.variance / expectedMoments.variance : null;
  const compatibleAt95 = ksStatistic <= ksCriticalValue95;
  diagnostics.unshift(
    compatibleAt95
      ? '双样本 KS 统计量未超过 95% 临界值；输出分布在该检验下相容。'
      : '双样本 KS 统计量超过 95% 临界值；输出分布在该检验下有差异。',
  );

  return {
    actualCount: actual.length,
    expectedCount: expected.length,
    status: compatibleAt95 ? 'compatible-at-95%' : 'different-at-95%',
    ksStatistic,
    ksCriticalValue95,
    compatibleAt95,
    meanDifference,
    meanStandardError,
    meanZScore,
    varianceRatio,
    diagnostics,
  };
}
