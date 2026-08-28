import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  runOracleConformanceReplay,
  type OracleConformanceMapping,
  type OracleTrialMatrix,
} from '../src/engine/oracleConformance';
import { buildDisplayDistributionView, buildDisplayHistogram } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';
import { runSimulation } from '../src/engine/simulation';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const oracleRunPath = 'artifacts/gjb5000b-oracle-binary64-run-a.json';
const oracleConformancePath = 'artifacts/gjb5000b-oracle-conformance.json';
const oracleRefreshPath = 'artifacts/gjb5000b-oracle-5000-refresh-20260826.json';
const externalReplayPath = 'artifacts/gjb5000b-oracle-external-sequence-replay-5000.cbw.json';
const trialCount = 5_000;
const seed = 999;

type OracleRun = {
  status: string;
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
  };
  forecasts: Record<string, {
    trialValues: number[];
  }>;
};

type OracleConformance = {
  trialMatrix: OracleTrialMatrix;
  mapping: OracleConformanceMapping;
};

type OracleStatistics = {
  trials: number;
  mean: number;
  median: number;
  standardDeviation: number;
  variance: number;
  coefficientOfVariation: number;
  range: number;
  skewness: number;
  kurtosis: number;
  meanStandardError: number;
  minimum: number;
  maximum: number;
};

type OracleRefresh = {
  status: string;
  runConfiguration: OracleRun['runConfiguration'];
  forecasts: Record<string, {
    trialValues: number[];
    statistics: OracleStatistics;
    percentiles: Array<{ level: number; value: number }>;
  }>;
  graphicalAnalysis?: {
    chartBins?: number;
    displayedRangeExtraction?: {
      worksheets?: Array<{ rows?: Array<{ values?: unknown[] }> }>;
      totalCounts?: Array<{ reference: string; count: number }>;
    };
  };
  trialMatrix?: { trialIndexes?: number[] };
};

function readJson<T>(path: string): T {
  expect(existsSync(path), path).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function runtimeForGjb() {
  const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
  expect(workbook).toBeDefined();
  return buildRuntimeModel(workbook!, workbook!.cells);
}

function sequenceDigest(values: readonly number[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

function expectDisplayContract(values: readonly number[], expectedTotal: number) {
  const display = buildDisplayHistogram(values, 50, 2.8);
  expect(display.totalCount).toBe(expectedTotal);
  expect(display.bins).toHaveLength(50);
  expect(display.bins.every((bin) => (
    Number.isFinite(bin.minimum)
    && Number.isFinite(bin.maximum)
    && Number.isFinite(bin.width)
    && Number.isFinite(bin.count)
    && Number.isFinite(bin.probability)
    && Number.isFinite(bin.cumulativeProbability)
    && Number.isFinite(bin.reverseCumulativeProbability)
  ))).toBe(true);
  expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(display.displayedCount);
  expect(display.displayedCount + display.belowRangeCount + display.aboveRangeCount).toBe(expectedTotal);
  return display;
}

function expectWithinTolerance(actual: number, expected: number, relativeTolerance = 1e-12) {
  expect(Number.isFinite(actual)).toBe(true);
  expect(Number.isFinite(expected)).toBe(true);
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(
    relativeTolerance * Math.max(1, Math.abs(expected)),
  );
}

describe('GJB 5000B 5,000 次 Oracle/产品图形差异诊断门禁', () => {
  it('产品自主 RNG 在 5,000 次、seed 999 下可重复，并以完整分母生成 50 箱显示范围', () => {
    const runtime = runtimeForGjb();
    const first = runSimulation(runtime, trialCount, seed, 'monte-carlo', undefined, 'below', true);
    const repeat = runSimulation(runtime, trialCount, seed, 'monte-carlo', undefined, 'below', true);

    expect(first).toMatchObject({
      requestedTrials: trialCount,
      completedTrials: trialCount,
      calculationErrors: 0,
      seed,
      samplingMethod: 'monte-carlo',
      percentileDirection: 'below',
    });
    expect(Object.keys(first.forecasts)).toEqual(['gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3']);
    for (const forecastId of Object.keys(first.forecasts)) {
      const values = first.forecasts[forecastId]!.values;
      const repeatValues = repeat.forecasts[forecastId]!.values;
      expect(values).toHaveLength(trialCount);
      expect(values.every(Number.isFinite)).toBe(true);
      expect(repeatValues).toEqual(values);
      expect(sequenceDigest(values)).toMatch(/^[0-9a-f]{64}$/);
      const display = expectDisplayContract(values, trialCount);
      if (forecastId === 'gjb-dd-f1') {
        // Native product fingerprint for the current 2.8-sigma rule. This is
        // not an Oracle golden value; it makes the reported 4,966/4,985
        // figures distinguishable from the current engine's 4,974 result.
        expect(display).toMatchObject({
          displayedCount: 4_974,
          belowRangeCount: 13,
          aboveRangeCount: 13,
        });
      }
    }

    // This is a diagnostic fingerprint, not an Oracle golden value. It makes
    // a UI run that silently changes the native product sequence observable.
    expect(first.forecasts['gjb-dd-f1']!.values[0]).toBe(0.05809834900879261);
  });

  it('同一个 seed 不等于同一随机序列：native 产品运行与 Oracle 序列不同，但 external replay 可逐值复现', () => {
    const runtime = runtimeForGjb();
    const native = runSimulation(runtime, 1_000, seed, 'monte-carlo', undefined, 'below', true);
    const oracleRun = readJson<OracleRun>(oracleRunPath);
    expect(oracleRun).toMatchObject({
      status: 'completed',
      runConfiguration: {
        trials: 1_000,
        seed,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
    });

    const oracleC13 = oracleRun.forecasts['项目策划模拟!C13']!.trialValues;
    const nativeC13 = native.forecasts['gjb-dd-f1']!.values;
    expect(nativeC13).toHaveLength(1_000);
    expect(oracleC13).toHaveLength(1_000);
    expect(nativeC13).not.toEqual(oracleC13);
    expect(nativeC13[0]).not.toBe(oracleC13[0]);
    expect(sequenceDigest(nativeC13)).not.toBe(sequenceDigest(oracleC13));

    const conformance = readJson<OracleConformance>(oracleConformancePath);
    const replay = runOracleConformanceReplay(runtime, conformance.trialMatrix, conformance.mapping);
    expect(replay).toMatchObject({
      status: 'identical',
      sequenceIdentical: true,
      strictValueParity: true,
      exactMatches: 1_000,
      firstDifferentTrial: null,
      maxAbsoluteDifference: 0,
      diagnostics: [],
    });
    expect(replay.simulation?.forecasts['gjb-dd-f1']?.values).toEqual(oracleC13);
    expectDisplayContract(replay.simulation!.forecasts['gjb-dd-f1']!.values, 1_000);
  });

  it('5,000 次 Oracle 黄金未落盘时保持阻塞；若存在则必须绑定同一配置、完整序列和 50 箱证据', () => {
    if (!existsSync(oracleRefreshPath)) {
      // The screenshot numbers alone are not enough to establish a 5,000
      // trial Oracle comparison. Do not invent bins, pixels, or RNG output.
      expect({ status: 'blocked', reason: 'oracle-5000-refresh-artifact-missing' }).toEqual({
        status: 'blocked',
        reason: 'oracle-5000-refresh-artifact-missing',
      });
      return;
    }

    const refresh = readJson<OracleRun & {
      graphicalAnalysis?: { chartBins?: number; worksheets?: Array<{ rows?: unknown[] }> };
      trialMatrix?: { trialIndexes?: number[]; forecasts?: Record<string, { values: number[] }> };
    }>(oracleRefreshPath);
    expect(refresh).toMatchObject({
      status: 'completed',
      runConfiguration: {
        trials: trialCount,
        seed,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
    });
    expect(refresh.graphicalAnalysis?.chartBins).toBe(50);
    expect(refresh.trialMatrix?.trialIndexes).toHaveLength(trialCount);
    expect(refresh.trialMatrix?.trialIndexes).toEqual(Array.from({ length: trialCount }, (_, index) => index));
    for (const forecast of Object.values(refresh.forecasts)) {
      expect(forecast.trialValues).toHaveLength(trialCount);
      expect(forecast.trialValues.every(Number.isFinite)).toBe(true);
      expectDisplayContract(forecast.trialValues, trialCount);
    }
  });

  it('5,000 次 Oracle 序列经 external replay 后逐值、统计近似和 50 箱频数保持一致，统计仍不冒充 bit-exact', () => {
    const oracle = readJson<OracleRefresh>(oracleRefreshPath);
    expect(existsSync(externalReplayPath), externalReplayPath).toBe(true);
    const replayDocument = parseOpenModelDocument(readFileSync(externalReplayPath, 'utf8'));
    const replay = replayDocument.results.simulation;
    expect(replay).toBeDefined();
    expect(replay).toMatchObject({
      executionMode: 'external-sequence',
      requestedTrials: trialCount,
      completedTrials: trialCount,
      calculationErrors: 0,
      seed,
      samplingMethod: 'monte-carlo',
      percentileDirection: 'below',
      runConfiguration: {
        requestedTrials: trialCount,
        seed,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
    });
    expect(oracle).toMatchObject({
      status: 'completed',
      runConfiguration: {
        trials: trialCount,
        seed,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
    });
    expect(oracle.graphicalAnalysis?.chartBins).toBe(50);
    expect(oracle.trialMatrix?.trialIndexes).toEqual(
      Array.from({ length: trialCount }, (_, index) => index),
    );

    const forecastMapping = [
      { oracleReference: '项目策划模拟!C14', productId: 'gjb-dd-f2', oracleColumn: 1 },
      { oracleReference: '项目策划模拟!C15', productId: 'gjb-dd-f3', oracleColumn: 4 },
      { oracleReference: '项目策划模拟!C13', productId: 'gjb-dd-f1', oracleColumn: 7 },
    ] as const;
    const rows = oracle.graphicalAnalysis?.displayedRangeExtraction?.worksheets?.[0]?.rows;
    expect(rows).toBeDefined();
    const binRows = rows!.slice(32, 32 + 50);
    expect(binRows).toHaveLength(50);

    for (const { oracleReference, productId, oracleColumn } of forecastMapping) {
      const oracleForecast = oracle.forecasts[oracleReference];
      const productForecast = replay!.forecasts[productId];
      expect(oracleForecast).toBeDefined();
      expect(productForecast).toBeDefined();
      expect(productForecast!.values).toHaveLength(trialCount);
      expect(productForecast!.values).toEqual(oracleForecast!.trialValues);
      expect(sequenceDigest(productForecast!.values)).toBe(sequenceDigest(oracleForecast!.trialValues));

      const productStats = productForecast!.statistics;
      const oracleStats = oracleForecast!.statistics;
      for (const field of [
        'mean', 'median', 'standardDeviation', 'variance', 'coefficientOfVariation',
        'range', 'skewness', 'kurtosis', 'meanStandardError', 'minimum', 'maximum',
      ] as const) {
        const productValue = productStats[field];
        expect(productValue).toEqual(expect.any(Number));
        expectWithinTolerance(productValue!, oracleStats[field]);
      }
      const percentileFields = [
        ['p10', 10], ['p25', 25], ['p50', 50], ['p75', 75], ['p90', 90],
      ] as const;
      for (const [field, level] of percentileFields) {
        const oraclePercentile = oracleForecast!.percentiles.find((item) => item.level === level);
        expect(oraclePercentile).toBeDefined();
        expectWithinTolerance(productStats.percentiles[field], oraclePercentile!.value);
      }

      const productDisplay = buildDisplayDistributionView(productForecast!.values, 'frequency', 50, 2.8);
      expect(productDisplay.totalCount).toBe(trialCount);
      expect(productDisplay.bins).toHaveLength(50);
      const oracleBinCounts = binRows.map((row) => Number(row.values?.[oracleColumn + 2]));
      const oracleBinMinimums = binRows.map((row) => Number(row.values?.[oracleColumn]));
      const oracleBinMaximums = binRows.map((row) => Number(row.values?.[oracleColumn + 1]));
      expect(productDisplay.bins.map((bin) => bin.count)).toEqual(oracleBinCounts);
      expect(productDisplay.bins.map((bin) => bin.probability)).toEqual(
        oracleBinCounts.map((count) => count / trialCount),
      );
      productDisplay.bins.forEach((bin, index) => {
        expectWithinTolerance(bin.minimum, oracleBinMinimums[index]!, 2e-14);
        expectWithinTolerance(bin.maximum, oracleBinMaximums[index]!, 2e-14);
      });
      const oracleDisplayedCount = oracle.graphicalAnalysis?.displayedRangeExtraction?.totalCounts
        ?.find((item) => item.reference === oracleReference)?.count;
      expect(oracleDisplayedCount).toBe(productDisplay.displayedCount);
      expect(productDisplay.displayedCount + productDisplay.belowRangeCount + productDisplay.aboveRangeCount)
        .toBe(trialCount);
    }

    // The exact sequence and bin counts are parity evidence. Summary moments
    // still differ by IEEE-754 reduction order, so strict statistics parity is
    // intentionally not inferred from an external replay.
    expect(oracle.forecasts['项目策划模拟!C13']!.statistics.mean)
      .not.toBe(replay!.forecasts['gjb-dd-f1']!.statistics.mean);
  });
});
