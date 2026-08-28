import { describe, expect, it } from 'vitest';
import {
  ORACLE_GRAPHICAL_BIN_COUNT,
  ORACLE_GRAPHICAL_CONFORMANCE_VERSION,
  ORACLE_GRAPHICAL_EXECUTION_MODE,
  ORACLE_GRAPHICAL_TRIAL_COUNT,
  compareOracleGraphicalConformance,
  type OracleGraphicalConformanceInput,
  type OracleGraphicalGolden,
  type OracleGraphicalLineage,
} from '../src/engine/oracleGraphicalConformance';
import type { HistogramBin, SimulationSeries, SummaryStatistics } from '../src/engine/types';

type GoldenAvailability = {
  oracleDisplayedBinGoldenAvailable: boolean;
  oracleSvgGoldenAvailable: boolean;
  strictPixelParity: boolean;
};

type CompleteGolden = OracleGraphicalGolden & { acceptance: GoldenAvailability };

const forecastIds = ['gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3'] as const;

function buildCounts(): number[] {
  return Array.from({ length: ORACLE_GRAPHICAL_BIN_COUNT }, () => ORACLE_GRAPHICAL_TRIAL_COUNT / ORACLE_GRAPHICAL_BIN_COUNT);
}

function buildBins(counts = buildCounts(), shift = 0): HistogramBin[] {
  let cumulativeCount = 0;
  return counts.map((count, index) => {
    cumulativeCount += count;
    return {
      minimum: shift + index,
      maximum: shift + index + 1,
      count,
      probability: count / ORACLE_GRAPHICAL_TRIAL_COUNT,
      cumulativeCount,
      cumulativeProbability: cumulativeCount / ORACLE_GRAPHICAL_TRIAL_COUNT,
      reverseCumulativeCount: ORACLE_GRAPHICAL_TRIAL_COUNT - cumulativeCount + count,
      reverseCumulativeProbability: (ORACLE_GRAPHICAL_TRIAL_COUNT - cumulativeCount + count) / ORACLE_GRAPHICAL_TRIAL_COUNT,
    };
  });
}

function buildStatistics(shift = 0): SummaryStatistics {
  return {
    count: ORACLE_GRAPHICAL_TRIAL_COUNT,
    mean: shift + 25,
    median: shift + 25,
    variance: 208.25,
    standardDeviation: Math.sqrt(208.25),
    coefficientOfVariation: Math.sqrt(208.25) / (shift + 25),
    range: 49,
    skewness: 0,
    kurtosis: 1.8,
    meanStandardError: Math.sqrt(208.25 / ORACLE_GRAPHICAL_TRIAL_COUNT),
    minimum: shift + 0.5,
    maximum: shift + 49.5,
    percentiles: {
      p10: shift + 5,
      p25: shift + 12.5,
      p50: shift + 25,
      p75: shift + 37.5,
      p90: shift + 45,
    },
  };
}

function buildLineage(forecastIndex = 0): OracleGraphicalLineage {
  return {
    modelHash: 'fnv1a64:115180263d709dd1',
    runId: `oracle-gfx-kernel-run-${forecastIndex}`,
    sourceHash: `sha256:oracle-public-external-sequence-${forecastIndex}`,
    resultVersion: 'simulation-1.0.0',
    executionMode: ORACLE_GRAPHICAL_EXECUTION_MODE,
    requestedTrials: ORACLE_GRAPHICAL_TRIAL_COUNT,
    completedTrials: ORACLE_GRAPHICAL_TRIAL_COUNT,
  };
}

function buildFixture(forecastIndex = 0): OracleGraphicalConformanceInput & { golden: CompleteGolden; product: SimulationSeries } {
  const shift = forecastIndex * 100;
  const bins = buildBins(undefined, shift);
  const statistics = buildStatistics(shift);
  const lineage = buildLineage(forecastIndex);
  const values = bins.flatMap((bin) => Array.from({ length: bin.count }, () => (bin.minimum + bin.maximum) / 2));
  return {
    golden: {
      conformanceVersion: ORACLE_GRAPHICAL_CONFORMANCE_VERSION,
      status: 'matched',
      executionMode: ORACLE_GRAPHICAL_EXECUTION_MODE,
      chartBins: ORACLE_GRAPHICAL_BIN_COUNT,
      trialCount: ORACLE_GRAPHICAL_TRIAL_COUNT,
      lineage,
      bins: structuredClone(bins),
      statistics: structuredClone(statistics),
      percentiles: structuredClone(statistics.percentiles),
      acceptance: {
        oracleDisplayedBinGoldenAvailable: true,
        oracleSvgGoldenAvailable: true,
        strictPixelParity: true,
      },
    },
    product: {
      id: forecastIds[forecastIndex]!,
      name: `Forecast ${forecastIndex + 1}`,
      address: `项目策划模拟!C${13 + forecastIndex}`,
      values,
      trialIndexes: Array.from({ length: ORACLE_GRAPHICAL_TRIAL_COUNT }, (_, index) => index),
      statistics: structuredClone(statistics),
      histogram: structuredClone(bins),
    },
    productLineage: structuredClone(lineage),
  };
}

function expectUnavailable(result: ReturnType<typeof compareOracleGraphicalConformance>) {
  expect(result).toMatchObject({
    status: 'unavailable',
    available: false,
    oracleParity: false,
    matched: false,
    strictOracleParity: false,
    strictValueParity: false,
    exactValueFlags: { lineage: false, bins: false, statistics: false, percentiles: false, all: false },
    firstDifference: null,
    compared: null,
  });
}

describe('Oracle graphical conformance browser-safe kernel', () => {
  it('三项 Forecast 的 external-sequence 1000 trials / 50 full-range bins 逐字段完全一致时才返回 parity', () => {
    for (let index = 0; index < forecastIds.length; index += 1) {
      const result = compareOracleGraphicalConformance(buildFixture(index));
      expect(result).toEqual(expect.objectContaining({
        conformanceVersion: ORACLE_GRAPHICAL_CONFORMANCE_VERSION,
        executionMode: ORACLE_GRAPHICAL_EXECUTION_MODE,
        status: 'parity',
        available: true,
        oracleParity: true,
        matched: true,
        strictOracleParity: true,
        strictValueParity: true,
        exactValueFlags: { lineage: true, bins: true, statistics: true, percentiles: true, all: true },
        exactValues: { lineage: true, bins: true, statistics: true, percentiles: true, all: true },
        firstDifference: null,
        firstDifferingBin: null,
        firstDifferingField: null,
        compared: expect.objectContaining({
          binCount: ORACLE_GRAPHICAL_BIN_COUNT,
          totalCount: ORACLE_GRAPHICAL_TRIAL_COUNT,
          percentileFields: ['p10', 'p25', 'p50', 'p75', 'p90'],
        }),
      }));
    }
  });

  it.each([
    {
      label: '首箱边界',
      mutate: (fixture: ReturnType<typeof buildFixture>) => { fixture.product.histogram[0]!.minimum -= 0.25; },
      difference: { scope: 'bin', index: 0, field: 'lower', expected: 0, actual: -0.25 },
    },
    {
      label: '首箱 count',
      mutate: (fixture: ReturnType<typeof buildFixture>) => {
        const counts = buildCounts();
        counts[0] = 19;
        counts[1] = 21;
        fixture.product.histogram = buildBins(counts);
      },
      difference: { scope: 'bin', index: 0, field: 'count', expected: 20, actual: 19 },
    },
    {
      label: '首个统计字段差异',
      mutate: (fixture: ReturnType<typeof buildFixture>) => { fixture.product.statistics.mean += 0.001; },
      difference: { scope: 'statistics', field: 'mean', expected: 25, actual: 25.001 },
    },
    {
      label: '首个百分位差异',
      mutate: (fixture: ReturnType<typeof buildFixture>) => { fixture.product.statistics.percentiles.p10! += 0.001; },
      difference: { scope: 'percentile', field: 'p10', expected: 5, actual: 5.001 },
    },
  ])('$label 产生 deterministic firstDifference，绝不保留 parity', ({ mutate, difference }) => {
    const fixture = buildFixture();
    mutate(fixture);
    const result = compareOracleGraphicalConformance(fixture);
    expect(result).toMatchObject({
      status: 'mismatch',
      available: true,
      oracleParity: false,
      matched: false,
      strictOracleParity: false,
      strictValueParity: false,
      firstDifference: difference,
      firstDifferingBin: difference.scope === 'bin' ? 0 : null,
      firstDifferingField: difference.field,
    });
  });

  it('缺失或非法 lineage 时 fail closed 为 unavailable', () => {
    const missing = buildFixture();
    missing.productLineage = { ...missing.productLineage, sourceHash: undefined };
    const invalid = buildFixture();
    invalid.golden.lineage = { ...invalid.golden.lineage, modelHash: 'not-a-model-hash' };
    for (const result of [
      compareOracleGraphicalConformance(missing),
      compareOracleGraphicalConformance(invalid),
    ]) {
      expectUnavailable(result);
      expect(result.diagnostics.join(' ')).toMatch(/sourceHash|modelHash/);
    }
  });

  it('没有 Oracle displayed-bin 或 SVG golden 时证据不可用，不能把 full-range bins 冒充严格图形 parity', () => {
    for (const unavailableField of ['oracleDisplayedBinGoldenAvailable', 'oracleSvgGoldenAvailable'] as const) {
      const fixture = buildFixture();
      fixture.golden.acceptance[unavailableField] = false;
      const result = compareOracleGraphicalConformance(fixture);
      expect(result).toMatchObject({
        status: 'unavailable',
        available: false,
        oracleParity: false,
        matched: false,
        strictOracleParity: false,
        // Full-range ExtractDataND values may remain exactly auditable even
        // though the absent graphical golden forbids a parity conclusion.
        strictValueParity: true,
        exactValueFlags: { lineage: true, bins: true, statistics: true, percentiles: true, all: true },
        compared: { binCount: ORACLE_GRAPHICAL_BIN_COUNT, totalCount: ORACLE_GRAPHICAL_TRIAL_COUNT },
      });
      expect(result.diagnostics.join(' ')).toMatch(/display|SVG|图形|黄金/i);
    }
    const absent = buildFixture();
    delete (absent.golden as Partial<CompleteGolden>).acceptance;
    const absentResult = compareOracleGraphicalConformance(absent);
    expect(absentResult).toMatchObject({
      status: 'unavailable',
      available: false,
      oracleParity: false,
      matched: false,
      strictOracleParity: false,
      strictValueParity: true,
    });
    expect(absentResult.diagnostics.join(' ')).toMatch(/acceptance 缺失|displayed-bin|SVG|pixel/i);
  });

  it.each([
    {
      label: '非有限 probability',
      mutate: (fixture: ReturnType<typeof buildFixture>) => { fixture.product.histogram[0]!.probability = Number.NaN; },
      diagnostic: /完整分箱|有限|图形数据/,
    },
    {
      label: '越界 probability',
      mutate: (fixture: ReturnType<typeof buildFixture>) => { fixture.product.histogram[0]!.probability = 1.01; },
      diagnostic: /概率超出 \[0,1\]/,
    },
    {
      label: '零 denominator',
      mutate: (fixture: ReturnType<typeof buildFixture>) => { fixture.golden.trialCount = 0; },
      diagnostic: /trialCount 必须为 1000/,
    },
  ])('$label 被拒绝为 unavailable', ({ mutate, diagnostic }) => {
    const fixture = buildFixture();
    mutate(fixture);
    const result = compareOracleGraphicalConformance(fixture);
    expectUnavailable(result);
    expect(result.diagnostics.join(' ')).toMatch(diagnostic);
  });

  it('产品 2.8σ 显示 bins 不能替代 Oracle ExtractDataND 全范围 50 bins', () => {
    const fixture = buildFixture();
    fixture.product.histogram[0]!.count = 17;
    fixture.product.histogram[0]!.probability = 17 / ORACLE_GRAPHICAL_TRIAL_COUNT;
    const result = compareOracleGraphicalConformance(fixture);
    expectUnavailable(result);
    expect(result.oracleParity).toBe(false);
    expect(result.diagnostics.join(' ')).toMatch(/累计 count|count 总和|probability 总和/);
  });
});
