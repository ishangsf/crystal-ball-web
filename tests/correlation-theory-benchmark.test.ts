import { describe, expect, it } from 'vitest';
import {
  factorCorrelationMatrix,
  validateCorrelationMatrix,
} from '../src/engine/correlation';
import { sampleCorrelatedAssumptions } from '../src/engine/sampling';
import { pearsonCorrelation, sensitivityResults } from '../src/engine/statistics';
import type { RuntimeAssumption } from '../src/engine/types';

const normalAssumptions: RuntimeAssumption[] = [
  { id: 'x', name: '正态 X', address: 'A1', distribution: { type: 'normal', mean: 10, standardDeviation: 2 } },
  { id: 'y', name: '正态 Y', address: 'A2', distribution: { type: 'normal', mean: -4, standardDeviation: 3 } },
  { id: 'z', name: '正态 Z', address: 'A3', distribution: { type: 'normal', mean: 50, standardDeviation: 5 } },
];

function mean(values: readonly number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function populationVariance(values: readonly number[]) {
  const average = mean(values);
  return values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
}

describe('CAL-004 correlated sampling theory and chart-data contract', () => {
  it('reproduces a two- and three-dimensional normal target correlation with finite, correctly centered marginals', () => {
    const matrix = [
      [1, 0.6, -0.35],
      [0.6, 1, 0.2],
      [-0.35, 0.2, 1],
    ];
    const samples = sampleCorrelatedAssumptions(normalAssumptions, 24_000, 20_260_904, 'monte-carlo', {
      ids: ['x', 'y', 'z'], matrix,
    });

    expect(Object.values(samples).every((values) => values.length === 24_000 && values.every(Number.isFinite))).toBe(true);
    expect(Math.abs(mean(samples.x) - 10)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(mean(samples.y) + 4)).toBeLessThanOrEqual(0.07);
    expect(Math.abs(mean(samples.z) - 50)).toBeLessThanOrEqual(0.12);
    expect(Math.abs(populationVariance(samples.x) - 4)).toBeLessThanOrEqual(0.14);
    expect(Math.abs(populationVariance(samples.y) - 9)).toBeLessThanOrEqual(0.28);
    expect(Math.abs(populationVariance(samples.z) - 25)).toBeLessThanOrEqual(0.75);
    expect(Math.abs(pearsonCorrelation(samples.x, samples.y) - 0.6)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(pearsonCorrelation(samples.x, samples.z) + 0.35)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(pearsonCorrelation(samples.y, samples.z) - 0.2)).toBeLessThanOrEqual(0.02);
  });

  it('repairs only non-positive-definite matrices when requested and otherwise rejects them', () => {
    const nonPositiveDefinite = [
      [1, 0.9, 0.9],
      [0.9, 1, -0.9],
      [0.9, -0.9, 1],
    ];
    expect(validateCorrelationMatrix(['x', 'y', 'z'], nonPositiveDefinite))
      .toContain('相关矩阵不是正定矩阵，无法直接用于联合抽样。');
    expect(() => factorCorrelationMatrix(nonPositiveDefinite)).toThrow('相关矩阵不是正定矩阵，无法直接用于联合抽样。');

    const repaired = factorCorrelationMatrix(nonPositiveDefinite, { repair: true });
    expect(repaired.repaired).toBe(true);
    expect(repaired.matrix.every((row, index) => row[index] === 1)).toBe(true);
    expect(repaired.matrix.flat().every(Number.isFinite)).toBe(true);
    expect(repaired.factor.flat().every(Number.isFinite)).toBe(true);
    expect(repaired.matrix).not.toEqual(nonPositiveDefinite);
    repaired.matrix.forEach((row, rowIndex) => row.forEach((value, columnIndex) => {
      expect(value).toBeCloseTo(repaired.matrix[columnIndex][rowIndex], 12);
    }));
  });

  it('retains LHS strata after correlation while preserving non-normal marginal support and approximate moments', () => {
    const assumptions: RuntimeAssumption[] = [
      { id: 'normal', name: '正态', address: 'B1', distribution: { type: 'normal', mean: 12, standardDeviation: 3 } },
      { id: 'beta', name: '贝塔', address: 'B2', distribution: { type: 'beta', minimum: -2, maximum: 4, alpha: 2, beta: 3 } },
      { id: 'poisson', name: '泊松', address: 'B3', distribution: { type: 'poisson', lambda: 6.5 } },
    ];
    const trials = 1_024;
    const samples = sampleCorrelatedAssumptions(assumptions, trials, 20_260_905, 'latin-hypercube', {
      ids: ['normal', 'beta', 'poisson'],
      matrix: [[1, 0.45, -0.2], [0.45, 1, 0.15], [-0.2, 0.15, 1]],
    });

    expect(samples.normal.every(Number.isFinite)).toBe(true);
    expect(samples.beta.every((value) => value >= -2 && value <= 4)).toBe(true);
    expect(samples.poisson.every((value) => value >= 0 && Number.isInteger(value))).toBe(true);
    expect(Math.abs(mean(samples.normal) - 12)).toBeLessThanOrEqual(0.03);
    expect(Math.abs(mean(samples.beta) - 0.4)).toBeLessThanOrEqual(0.04);
    expect(Math.abs(mean(samples.poisson) - 6.5)).toBeLessThanOrEqual(0.12);

    // The continuous marginals are a permutation of exactly one sampled value per LHS stratum.
    for (const values of [samples.normal, samples.beta]) {
      const sorted = [...values].sort((left, right) => left - right);
      expect(new Set(sorted).size).toBe(trials);
      expect(sorted[0]).toBeLessThan(sorted[sorted.length - 1]);
    }
  });

  it('is deterministic for a seed, remains finite near +/- 1 correlation, and supplies paired sensitivity/scatter series', () => {
    const positive = sampleCorrelatedAssumptions(normalAssumptions.slice(0, 2), 8_000, 20_260_906, 'monte-carlo', {
      ids: ['x', 'y'], matrix: [[1, 0.999], [0.999, 1]],
    });
    const repeated = sampleCorrelatedAssumptions(normalAssumptions.slice(0, 2), 8_000, 20_260_906, 'monte-carlo', {
      ids: ['x', 'y'], matrix: [[1, 0.999], [0.999, 1]],
    });
    const negative = sampleCorrelatedAssumptions(normalAssumptions.slice(0, 2), 8_000, 20_260_907, 'monte-carlo', {
      ids: ['x', 'y'], matrix: [[1, -0.999], [-0.999, 1]],
    });

    expect(repeated).toEqual(positive);
    expect(Object.values(positive).flat().every(Number.isFinite)).toBe(true);
    expect(Object.values(negative).flat().every(Number.isFinite)).toBe(true);
    expect(pearsonCorrelation(positive.x, positive.y)).toBeGreaterThan(0.998);
    expect(pearsonCorrelation(negative.x, negative.y)).toBeLessThan(-0.998);

    const scatterPairCount = Math.min(positive.x.length, positive.y.length);
    expect(scatterPairCount).toBe(8_000);
    expect(Array.from({ length: scatterPairCount }, (_, index) => [positive.x[index], positive.y[index]])
      .every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    const sensitivity = sensitivityResults([{ label: '正态 X', values: positive.x }], positive.y);
    expect(sensitivity).toEqual([expect.objectContaining({ label: '正态 X', rankCorrelation: expect.any(Number) })]);
    expect(sensitivity[0].contributionToVariance).toBeCloseTo(1, 12);
  });
});
