import { describe, expect, it } from 'vitest';
import {
  fitDistributions,
  fitDistributionsBatch,
  type BatchDistributionFitResult,
  type DistributionFitResult,
  type SupportedFitDistribution,
} from '../src/engine/fitting';

const candidates: SupportedFitDistribution[] = [
  'normal',
  'lognormal',
  'uniform',
  'triangular',
  'beta',
  'weibull',
  'poisson',
];

function expectFiniteFitResult(result: DistributionFitResult) {
  expect(Number.isFinite(result.statistic)).toBe(true);
  expect(Number.isFinite(result.quality)).toBe(true);
  expect(Number.isFinite(result.rootMeanSquaredError)).toBe(true);
  expect(result.parameters.every(Number.isFinite)).toBe(true);
  expect(Number.isSafeInteger(result.sampleCount)).toBe(true);
  expect(Number.isSafeInteger(result.excludedCount)).toBe(true);
  expect(Number.isFinite(result.confidenceLevel)).toBe(true);
  expect(Number.isFinite(result.pValue)).toBe(true);
  expect(Number.isFinite(result.criticalValue)).toBe(true);
  expect(typeof result.acceptedAtConfidence).toBe('boolean');
  for (const interval of result.parameterConfidenceIntervals) {
    if (interval === null) continue;
    expect(interval.every(Number.isFinite)).toBe(true);
    expect(interval[0]).toBeLessThanOrEqual(interval[1]);
  }
}

function expectFiniteBatchResult(result: BatchDistributionFitResult) {
  expect(Number.isSafeInteger(result.sourceCount)).toBe(true);
  expect(Number.isSafeInteger(result.finiteCount)).toBe(true);
  expect(result.finiteCount).toBeLessThanOrEqual(result.sourceCount);
  if (result.results.length === 0) {
    expect(result.diagnostics.length).toBeGreaterThan(0);
    return;
  }
  expect(result.diagnostics).toEqual([]);
  result.results.forEach(expectFiniteFitResult);
}

describe('ANA-001 极端有限浮点拟合边界', () => {
  it('混合最大有限值拟合不返回包含 NaN/Infinity 的 DistributionFitResult', () => {
    const values = [-Number.MAX_VALUE, Number.MAX_VALUE, 0, 1];
    const results = fitDistributions(values, candidates, false, 0.95);

    results.forEach(expectFiniteFitResult);
  });

  it('极小与极大有限序列批量拟合只返回全有限结果，或返回明确诊断的空结果', () => {
    const tinyValues = [
      Number.MIN_VALUE,
      Number.MIN_VALUE * 2,
      Number.MIN_VALUE * 3,
      Number.MIN_VALUE * 4,
    ];
    const hugeValues = [
      Number.MAX_VALUE / 4,
      Number.MAX_VALUE / 3,
      Number.MAX_VALUE / 2,
      Number.MAX_VALUE / 1.1,
    ];
    expect(tinyValues.every(Number.isFinite)).toBe(true);
    expect(hugeValues.every(Number.isFinite)).toBe(true);

    const results = fitDistributionsBatch([
      { id: 'tiny', name: '极小有限序列', values: tinyValues },
      { id: 'huge', name: '极大有限序列', values: hugeValues },
    ], candidates, false, 0.95);

    expect(results).toHaveLength(2);
    results.forEach(expectFiniteBatchResult);
  });
});
