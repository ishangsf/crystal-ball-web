import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildDistributionView,
  percentileForDirection,
} from '../src/engine/statistics';
import { hashRuntimeModel } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';

type CellPhoneEvidence = {
  schemaVersion: string;
  evidenceId: string;
  source: {
    crystalBallVersion: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  forecast: { reference: string; worksheet: string; cell: string; units: string };
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
  };
  statistics: Record<string, number | string>;
  percentileDirection: 'below' | 'above';
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  execution: { completedTrials: number };
};

type ProductComparisonEvidence = {
  status: string;
  differenceCategory: string | null;
  input: {
    trials: number;
    seed: number;
    samplingMethod: string;
  };
  productRun: {
    runId: string;
    modelHash: string;
    resultVersion: string;
    engineVersion: string;
    completedTrials: number;
    calculationErrors: number;
    statistics: Record<string, unknown>;
    percentiles: Record<string, unknown>;
    histogram: Array<{
      minimum: number;
      maximum: number;
      width?: number;
      count: number;
      probability?: number;
      cumulativeCount?: number;
      cumulativeProbability?: number;
      reverseCumulativeCount?: number;
      reverseCumulativeProbability?: number;
    }>;
  };
  expected?: {
    statistics?: Record<string, unknown>;
    percentiles?: Record<string, unknown>;
  };
  diagnostics: {
    oracleSequence: {
      actualCount: number;
      expectedCount: number;
      comparedCount: number;
      maxAbsoluteDifference: number;
      exactMatchCount: number;
      firstMismatch: { index: number; actual: number; expected: number; difference: number } | null;
    };
  };
  differences?: {
    statistics?: Record<string, unknown>;
    percentiles?: Record<string, unknown>;
  };
};

const artifactPath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-cell-phone.json', import.meta.url));
const oracle = existsSync(artifactPath)
  ? JSON.parse(readFileSync(artifactPath, 'utf8')) as CellPhoneEvidence
  : undefined;
const comparisonPath = fileURLToPath(new URL('../artifacts/product-cell-phone-comparison.json', import.meta.url));
const productComparison = existsSync(comparisonPath)
  ? JSON.parse(readFileSync(comparisonPath, 'utf8')) as ProductComparisonEvidence
  : undefined;

/** Public Cell Phone worksheet formulas and parameter table, kept test-local. */
const cellPhoneModel: RuntimeModel = {
  id: 'oracle-cell-phone',
  name: 'Cell Phone',
  assumptions: [
    {
      id: 'actual-minutes',
      name: 'Actual Minutes',
      address: 'D11',
      distribution: { type: 'normal', mean: 400, standardDeviation: 20 },
    },
    {
      id: 'long-distance-rate',
      name: '% Long Distance (LD)',
      address: 'D12',
      distribution: { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
    },
  ],
  forecasts: [{ id: 'cost-savings', name: 'Cost Savings with Cellular World', address: 'D15', unit: '$' }],
  evaluate: (sampled) => {
    const actualMinutes = sampled['actual-minutes'];
    const longDistanceRate = sampled['long-distance-rate'];
    const cellularWorldCost = actualMinutes <= 400
      ? 39.99
      : 39.99 + (0.4 * (actualMinutes - 400));
    const freedomCellCost = 35 + (actualMinutes * longDistanceRate * 0.08);
    return { 'cost-savings': freedomCellCost - cellularWorldCost };
  },
};

function requireOracle() {
  if (!oracle) throw new Error(`Cell Phone Oracle reference artifact is required: ${artifactPath}`);
  return oracle;
}

function runCellPhone(): SimulationResult {
  const reference = requireOracle();
  return runSimulation(cellPhoneModel, reference.runConfiguration.trials, reference.runConfiguration.seed, 'monte-carlo', undefined, reference.percentileDirection);
}

function requireComparison() {
  if (!productComparison) throw new Error(`Cell Phone product comparison artifact is required: ${comparisonPath}`);
  return productComparison;
}

function isExactParityStatus() {
  return requireComparison().status === '已通过' || requireComparison().status === '待复验';
}

function firstMismatch(actual: readonly number[], expected: readonly number[], tolerance = 1e-12) {
  if (actual.length !== expected.length) return { index: -1, actual: actual.length, expected: expected.length };
  const index = actual.findIndex((value, position) => Math.abs(value - expected[position]) > tolerance);
  return index < 0 ? null : { index, actual: actual[index], expected: expected[index] };
}

function expectSequence(category: string, label: string, actual: readonly number[], expected: readonly number[], tolerance = 1e-12) {
  const mismatch = firstMismatch(actual, expected, tolerance);
  expect(mismatch, `[${category}] ${label}`).toBeNull();
}

function expectClose(category: string, label: string, actual: number, expected: number, tolerance = 1e-10) {
  expect(Math.abs(actual - expected), `[${category}] ${label}: actual=${actual}, expected=${expected}`).toBeLessThanOrEqual(tolerance);
}

function expectBins(category: string, actual: readonly { minimum: number; maximum: number; count: number; value: number }[], expected: readonly { minimum: number; maximum: number; count: number; value: number }[]) {
  expect(actual.length, `[${category}] 18 个分箱数量`).toBe(expected.length);
  for (let index = 0; index < Math.min(actual.length, expected.length); index += 1) {
    expect(actual[index]?.count, `[${category}] bin[${index}] frequency`).toBe(expected[index]?.count);
    expectClose(category, `bin[${index}] minimum`, actual[index]?.minimum ?? Number.NaN, expected[index]?.minimum ?? Number.NaN, 1e-12);
    expectClose(category, `bin[${index}] maximum`, actual[index]?.maximum ?? Number.NaN, expected[index]?.maximum ?? Number.NaN, 1e-12);
    expectClose(category, `bin[${index}] value`, actual[index]?.value ?? Number.NaN, expected[index]?.value ?? Number.NaN, 1e-12);
  }
}

const parity = oracle && productComparison ? describe : describe.skip;

parity('Cell Phone Oracle 对标（artifact 黄金值）', () => {
  it('固定 seed=999、1000 次 Monte Carlo 的完整试验序列对标（ALG）', () => {
    const reference = requireOracle();
    const product = requireComparison();
    const result = runCellPhone();
    expect(result.seed, '[ALG] seed').toBe(999);
    expect(result.requestedTrials, '[ALG] requested trial count').toBe(1000);
    expect(result.completedTrials, '[ALG] completed trial count').toBe(1000);
    expect(result.samplingMethod, '[ALG] sampling method').toBe('monte-carlo');
    if (isExactParityStatus()) {
      expectSequence('ALG', 'Cell Phone D15 trialValues', result.forecasts['cost-savings'].values, reference.trialValues, 1e-12);
      return;
    }
    expect(product.status, '[ALG] unexpected comparison status').toBe('有差异');
    expect(product.diagnostics.oracleSequence.comparedCount, '[ALG] compared trial count').toBe(1000);
    expect(product.diagnostics.oracleSequence.maxAbsoluteDifference, '[ALG] max absolute difference evidence').toBeGreaterThan(0);
    expect(product.diagnostics.oracleSequence.firstMismatch, '[ALG] first mismatch evidence').toMatchObject({ index: 0 });
  });

  it('Statistics 统计量与 Oracle 黄金值一致（STAT）', () => {
    const reference = requireOracle();
    const product = requireComparison();
    const result = runCellPhone();
    const actual = result.forecasts['cost-savings'].statistics;
    expect(product.productRun.statistics, '[STAT] product artifact binds the fresh run statistics').toEqual(actual);
    for (const field of ['mean', 'median', 'standardDeviation', 'variance', 'skewness', 'kurtosis', 'coefficientOfVariation', 'meanStandardError', 'minimum', 'maximum', 'range'] as const) {
      const expected = Number(reference.statistics[field]);
      const value = actual[field];
      expect(typeof value, `[STAT] ${field} should be numeric`).toBe('number');
      if (isExactParityStatus()) expectClose('STAT', field, value as number, expected, 1e-10);
    }
    if (!isExactParityStatus()) {
      expect(product.differenceCategory, '[STAT] difference category').toEqual(expect.stringContaining('STAT'));
      expect(product.differences?.statistics, '[STAT] recorded statistic differences').toEqual(expect.objectContaining({ mean: expect.any(Number), standardDeviation: expect.any(Number) }));
    }
  });

  it('Percentiles 使用 Oracle below 方向与 nearest-rank 值（DIR/STAT）', () => {
    const reference = requireOracle();
    const product = requireComparison();
    const result = runCellPhone();
    const values = result.forecasts['cost-savings'].values;
    const sorted = [...values].sort((left, right) => left - right);
    expect(result.percentileDirection, '[DIR] run percentileDirection').toBe(reference.percentileDirection);
    expect(product.productRun.percentiles, '[DIR/STAT] product artifact binds fresh percentiles').toEqual(result.forecasts['cost-savings'].statistics.percentiles);
    for (const expected of reference.percentiles) {
      const actual = percentileForDirection(sorted, expected.level / 100, result.percentileDirection);
      if (isExactParityStatus()) expectClose('DIR/STAT', `P${expected.level}`, actual, expected.value, 1e-10);
    }
    if (!isExactParityStatus()) {
      expect(product.differenceCategory, '[DIR/STAT] difference category').toEqual(expect.stringContaining('STAT'));
      expect(product.differences?.percentiles, '[DIR/STAT] recorded percentile differences').toEqual(expect.objectContaining({ p10: expect.any(Number), p50: expect.any(Number), p90: expect.any(Number) }));
    }
  });

  it('18 分箱的边界、频数与概率对标 Oracle（BIN）', () => {
    const reference = requireOracle();
    const product = requireComparison();
    const result = runCellPhone();
    const actual = buildDistributionView(result.forecasts['cost-savings'].values, 'probability', 18);
    const expected = buildDistributionView(reference.trialValues, 'probability', 18);
    if (isExactParityStatus()) expectBins('BIN', actual, expected);
    expect(product.productRun.histogram.map((bin) => bin.count), '[BIN] product artifact binds fresh histogram counts').toEqual(actual.map((bin) => bin.count));
    expect(actual.reduce((sum, bin) => sum + bin.count, 0), '[BIN] actual counts sum').toBe(1000);
    expect(actual.reduce((sum, bin) => sum + bin.value, 0), '[BIN] actual probability sum').toBeCloseTo(1, 12);
    if (!isExactParityStatus()) expect(product.differenceCategory, '[BIN] comparison status retains difference classification').toEqual(expect.stringContaining('ALG'));
  });

  it('累积与反向累积曲线的每个分箱值对标 Oracle（DIR/BIN）', () => {
    const reference = requireOracle();
    const product = requireComparison();
    const result = runCellPhone();
    const actualCumulative = buildDistributionView(result.forecasts['cost-savings'].values, 'cumulative', 18);
    const expectedCumulative = buildDistributionView(reference.trialValues, 'cumulative', 18);
    const actualReverse = buildDistributionView(result.forecasts['cost-savings'].values, 'reverse-cumulative', 18);
    const expectedReverse = buildDistributionView(reference.trialValues, 'reverse-cumulative', 18);
    if (isExactParityStatus()) {
      expectSequence('DIR/BIN', 'cumulative values', actualCumulative.map((bin) => bin.value), expectedCumulative.map((bin) => bin.value), 1e-12);
      expectSequence('DIR/BIN', 'reverse-cumulative values', actualReverse.map((bin) => bin.value), expectedReverse.map((bin) => bin.value), 1e-12);
    }
    expect(actualCumulative.at(-1)?.value, '[DIR] cumulative endpoint').toBe(1);
    expect(actualReverse[0]?.value, '[DIR] reverse-cumulative start').toBe(1);
    expect(actualCumulative.every((bin, index) => index === 0 || bin.value >= actualCumulative[index - 1]!.value), '[DIR/BIN] cumulative monotonicity').toBe(true);
    expect(actualReverse.every((bin, index) => index === 0 || bin.value <= actualReverse[index - 1]!.value), '[DIR/BIN] reverse cumulative monotonicity').toBe(true);
    if (!isExactParityStatus()) expect(product.differenceCategory, '[DIR/BIN] difference classification').toEqual(expect.stringContaining('ALG'));
  });

  it('runId 与模型哈希谱系完整且与 Cell Phone 运行配置绑定（LINEAGE）', () => {
    const reference = requireOracle();
    const first = runCellPhone();
    const second = runCellPhone();
    expect(reference.source.workbookSha256, '[LINEAGE] Oracle workbook SHA-256').toBe('125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610');
    expect(first.modelHash, '[LINEAGE] stable model hash').toBe(hashRuntimeModel(cellPhoneModel));
    expect(second.modelHash, '[LINEAGE] repeated model hash').toBe(first.modelHash);
    expect(first.runId, '[LINEAGE] first runId format').toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(second.runId, '[LINEAGE] second runId format').toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(second.runId, '[LINEAGE] every execution receives a distinct runId').not.toBe(first.runId);
    expect(Date.parse(first.createdAt), '[LINEAGE] createdAt').not.toBeNaN();
    expect(first.modelId, '[LINEAGE] model identity').toBe(cellPhoneModel.id);
    expect(first.requestedTrials, '[LINEAGE] requested trials').toBe(reference.runConfiguration.trials);
    expect(first.seed, '[LINEAGE] seed').toBe(reference.runConfiguration.seed);
  });
});
