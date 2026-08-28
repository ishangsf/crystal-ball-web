import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildDisplayDistributionView } from '../src/engine/statistics';

const graphicalPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-a.json', import.meta.url));
const displayedGraphicalPath = graphicalPath;
const conformancePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-conformance.json', import.meta.url));
const graphicalConformancePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-graphical-conformance.json', import.meta.url));
const rawMatrixPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-trial-matrix-raw.json', import.meta.url));
const trialCount = 1000;

type OracleBin = { minimum: number; maximum: number; count: number };
type OracleForecast = {
  name: string;
  reference: string;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  trialValuesStatus?: string;
  finiteCount: number;
  sampleCount: number;
};
type GraphicalEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  capturedAt: string;
  source: {
    product: string;
    crystalBallVersion: string;
    workbookSha256: string;
    disposableDerivedWorkbook: boolean;
    workbookReadOnly: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    useSameRandomNumbers: boolean;
    samplingMethod: string;
    percentileDirection: string;
    precisionControl: boolean;
    runUserMacros: boolean;
    skipForecastTrialValues?: boolean;
  };
  definitionAudit: { assumptions: unknown[]; forecasts: unknown[] };
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    chartPreferences: Array<{ name: string; value: unknown; meaning: string }>;
    extractCommands: Array<{ index: number; value: unknown; name: string }>;
    worksheets: Array<{ rowCount: number; columnCount: number; rows: Array<{ rowOffset: number; values: unknown[] }> }>;
    screenshots: Array<{ name: string; path: string; sha256: string; byteLength: number; source: string }>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
    extractionWorkbookName?: string;
    displayedRangeExtraction?: {
      status: string;
      chartBins: number;
      entireChartRange: boolean;
      workbookName: string;
      extractCommands: Array<{ index: number; value: unknown; name: string }>;
      totalCounts: Array<{ reference: string; count: number; withinTrials: boolean }>;
      worksheets: Array<{ name: string; rowCount: number; columnCount: number; rows: Array<{ rowOffset: number; values: unknown[] }> }>;
      sourceWorkbookSaved: boolean;
      extractionWorkbookSaved: boolean;
    };
  };
  forecasts: Record<string, OracleForecast>;
};
type ReplayForecast = {
  name: string;
  address: string;
  trialIndexes: number[];
  values: number[];
  statistics: {
    count: number;
    mean: number;
    median: number;
    variance?: number;
    standardDeviation?: number;
    coefficientOfVariation?: number;
    range?: number;
    skewness?: number;
    kurtosis?: number;
    meanStandardError?: number;
    minimum: number;
    maximum: number;
    percentiles: Record<'p10' | 'p25' | 'p50' | 'p75' | 'p90', number>;
  };
};
type ConformanceEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  sourceArtifact: { path: string; sha256: string };
  safety: Record<string, boolean>;
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
  trialMatrix: {
    source: { product: string; productVersion: string; workbookSha256: string };
    modelIdentity: { modelId: string; runtimeModelHash: string };
    runConfiguration: { requestedTrials: number; samplingMethod: string; seed: number; useSameRandomNumbers: boolean; percentileDirection: string };
    trialIndexes: number[];
  };
  mapping: { forecasts: Record<string, string> };
  replay: {
    executionMode: string;
    runId: string;
    modelHash: string;
    resultVersion: string;
    simulationResultVersion: string;
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
    status: string;
    comparisons: Record<string, { exactMatches: number; firstDifferentTrial: number | null; maxAbsoluteDifference: number; sequenceIdentical: boolean }>;
    forecasts: Record<string, ReplayForecast>;
  };
};
type NumericToleranceComparison = {
  oracleValue: number;
  productValue: number;
  bitExact: boolean;
  withinTolerance: boolean;
  tolerance: number;
  absoluteDifference: number;
};
type GraphicalConformanceEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  generatedAt: string;
  sources: {
    oracleGfx: { path: string; sha256: string };
    oracleDisplayedRangeGfx: { path: string; sha256: string };
    externalSequenceConformance: { path: string; sha256: string };
  };
  modelIdentity: { modelId: string; runtimeModelHash: string };
  runConfiguration: {
    requestedTrials: number;
    samplingMethod: string;
    seed: number;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
  };
  executionMode: string;
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
  safety: {
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
    displayedRangeSourceWorkbookSaved: boolean;
    displayedRangeExtractionWorkbookSaved: boolean;
  };
  forecasts: Record<string, {
    forecastId: string;
    reference: string;
    oracleAndExternalSequenceIdentical: boolean;
    externalSequenceAndReplayIdentical: boolean;
    chartBins: {
      count: number;
      total: number;
      bitExact: boolean;
      numericallyMatched: boolean;
      firstBitDifferentBin: number | null;
      firstNumericallyDifferentBin: number | null;
      comparisons: Array<{
        index: number;
        bitExact: boolean;
        numericallyMatched: boolean;
        boundariesWithinTolerance: boolean;
        boundaryTolerance: number;
        countsAndProbabilitiesExact: boolean;
        differences: {
          minimum: number;
          maximum: number;
          count: number;
          probability: number;
          cumulativeProbability: number;
          reverseCumulativeProbability: number;
        };
        golden: OracleBin & { index: number; probability: number; cumulativeProbability: number; reverseCumulativeProbability: number };
        actual: OracleBin & { index: number; probability: number; cumulativeProbability: number; reverseCumulativeProbability: number };
      }>;
    };
    displayedRange: {
      oracle: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
      product: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
      countTotalsMatch: boolean;
      bitExact: boolean;
      withinTolerance: boolean;
      firstDifferentBin: number | null;
      firstDifferentField: string | null;
      comparisons: Array<{
        index: number;
        exactFields: Record<'minimum' | 'maximum' | 'count' | 'probability' | 'cumulativeCount' | 'cumulativeProbability' | 'reverseCumulativeCount' | 'reverseCumulativeProbability', boolean>;
        withinToleranceFields: Record<'minimum' | 'maximum' | 'count' | 'probability' | 'cumulativeCount' | 'cumulativeProbability' | 'reverseCumulativeCount' | 'reverseCumulativeProbability', boolean>;
        bitExact: boolean;
        withinTolerance: boolean;
        differences: Record<'minimum' | 'maximum' | 'count' | 'probability' | 'cumulativeCount' | 'cumulativeProbability' | 'reverseCumulativeCount' | 'reverseCumulativeProbability', number>;
        golden: OracleBin & {
          index: number;
          probability: number;
          cumulativeCount: number;
          cumulativeProbability: number;
          reverseCumulativeCount: number;
          reverseCumulativeProbability: number;
        };
        actual: OracleBin & {
          probability: number;
          cumulativeCount: number;
          cumulativeProbability: number;
          reverseCumulativeCount: number;
          reverseCumulativeProbability: number;
        };
      }>;
    };
    statistics: { bitExact: boolean; withinTolerance: boolean; fields: Record<string, NumericToleranceComparison> };
    percentiles: { bitExact: boolean; withinTolerance: boolean; fields: Array<NumericToleranceComparison & { level: number }> };
    displayViews: Record<'frequency' | 'probability' | 'cumulative' | 'reverse-cumulative', {
      minimum: number;
      maximum: number;
      displayedCount: number;
      belowRangeCount: number;
      aboveRangeCount: number;
      points: Array<{ index: number; threshold: number; value: number; count: number }>;
    }>;
  }>;
  acceptance: {
    oracleTrialSequencesBound: boolean;
    replayForecastSequencesIdentical: boolean;
    chartBinCountsAndProbabilitiesBitExact: boolean;
    chartBinBoundariesWithinBinary64Tolerance: boolean;
    chartBinsNumericallyMatched: boolean;
    chartBinsBitExact: boolean;
    displayedRangeTotalsMatch: boolean;
    displayedRangeBinsWithinTolerance: boolean;
    displayedRangeBinsBitExact: boolean;
    statisticsWithinTolerance: boolean;
    statisticsBitExact: boolean;
    percentilesWithinTolerance: boolean;
    percentilesBitExact: boolean;
    oracleDisplayedBinGoldenAvailable: boolean;
    oracleSvgGoldenAvailable: boolean;
    strictPixelParity: boolean;
  };
};

const graphical = JSON.parse(readFileSync(graphicalPath, 'utf8')) as GraphicalEvidence;
const displayedGraphical = JSON.parse(readFileSync(displayedGraphicalPath, 'utf8')) as GraphicalEvidence;
const conformance = JSON.parse(readFileSync(conformancePath, 'utf8')) as ConformanceEvidence;
const graphicalConformance = JSON.parse(readFileSync(graphicalConformancePath, 'utf8')) as GraphicalConformanceEvidence;
const forecastColumns: Record<string, number> = {
  '项目策划模拟!C14': 1,
  '项目策划模拟!C15': 4,
  '项目策划模拟!C13': 7,
};

function sha256(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function binsFromWorksheet(
  reference: string,
  worksheet: { rows: Array<{ rowOffset: number; values: unknown[] }> },
): OracleBin[] {
  const column = forecastColumns[reference];
  expect(column, reference).toBeDefined();
  const rows = worksheet.rows.filter((row) => row.rowOffset >= 32 && row.rowOffset < 82);
  return rows.map((row) => ({
    minimum: row.values[column] as number,
    maximum: row.values[column + 1] as number,
    count: row.values[column + 2] as number,
  }));
}

function binsFor(reference: string): OracleBin[] {
  return binsFromWorksheet(reference, graphical.graphicalAnalysis.worksheets[0]!);
}

function countByOracleBins(values: readonly number[], bins: readonly OracleBin[]) {
  return bins.map((bin, index) => values.reduce((count, value) => count + (
    value >= bin.minimum && (index === bins.length - 1 ? value <= bin.maximum : value < bin.maximum) ? 1 : 0
  ), 0));
}

describe('GJB 5000B Oracle 图形与外部序列对标门禁', () => {
  it('绑定同一 Oracle 版本、工作簿哈希、运行配置和隔离安全边界', () => {
    expect(graphical).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-public-devkit-run',
      status: 'completed',
      source: {
        product: 'Oracle Crystal Ball',
        crystalBallVersion: '11.1.4323.0',
        disposableDerivedWorkbook: true,
        workbookReadOnly: false,
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        automationSecurity: 3,
        externalLinksUpdated: false,
      },
      runConfiguration: {
        trials: trialCount,
        seed: 999,
        useSameRandomNumbers: true,
        samplingMethod: 'monte-carlo',
        percentileDirection: 'below',
        precisionControl: false,
        runUserMacros: false,
      },
      graphicalAnalysis: {
        status: 'completed',
        chartBins: 50,
        sourceWorkbookSaved: false,
        extractionWorkbookSaved: false,
      },
    });
    expect(Number.isNaN(Date.parse(graphical.capturedAt))).toBe(false);
    expect(graphical.definitionAudit.assumptions).toHaveLength(3);
    expect(graphical.definitionAudit.forecasts).toHaveLength(3);
    expect(Object.keys(graphical.forecasts)).toHaveLength(3);
    expect(conformance.trialMatrix.source).toMatchObject({
      product: graphical.source.product,
      productVersion: graphical.source.crystalBallVersion,
      workbookSha256: graphical.source.workbookSha256,
    });
    expect(conformance.trialMatrix.runConfiguration).toMatchObject({
      requestedTrials: graphical.runConfiguration.trials,
      samplingMethod: graphical.runConfiguration.samplingMethod,
      seed: graphical.runConfiguration.seed,
      useSameRandomNumbers: graphical.runConfiguration.useSameRandomNumbers,
      percentileDirection: graphical.runConfiguration.percentileDirection,
    });
    expect(conformance.sourceArtifact.path).toBe(rawMatrixPath);
    expect(conformance.sourceArtifact.sha256).toBe(sha256(rawMatrixPath));
    expect(Object.values(conformance.safety).every((value) => value === false)).toBe(true);

    expect(graphical.graphicalAnalysis.screenshots.map((item) => item.name)).toEqual([
      'frequency-column',
      'frequency-area',
      'frequency-outline',
      'cumulative-outline',
      'reverse-cumulative-outline',
      'statistics-table',
      'percentiles-table',
    ]);
    for (const screenshot of graphical.graphicalAnalysis.screenshots) {
      expect(existsSync(screenshot.path), screenshot.name).toBe(true);
      expect(readFileSync(screenshot.path)).toHaveLength(screenshot.byteLength);
      expect(sha256(screenshot.path).toUpperCase()).toBe(screenshot.sha256.toUpperCase());
      expect(screenshot.source).toMatch(/Oracle Crystal Ball/);
    }
  });

  it('三项 Forecast 的外部序列严格相等，并逐项复验 Statistics 与 below Percentiles', () => {
    expect(conformance).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-external-sequence-conformance',
      status: 'matched',
      runtimeDependency: {
        oracleRequiredByProduction: false,
        oracleRequiredToReplayCommittedEvidence: false,
        oracleRequiredToRegenerateGoldenEvidence: true,
      },
      replay: {
        executionMode: 'external-sequence',
        status: 'identical',
        requestedTrials: trialCount,
        completedTrials: trialCount,
        calculationErrors: 0,
      },
    });
    expect(conformance.trialMatrix.trialIndexes).toEqual(Array.from({ length: trialCount }, (_, index) => index));

    const statisticMapping = {
      mean: 'mean', median: 'median', variance: 'variance', standardDeviation: 'standardDeviation',
      coefficientOfVariation: 'coefficientOfVariation', range: 'range', skewness: 'skewness',
      kurtosis: 'kurtosis', meanStandardError: 'meanStandardError', minimum: 'minimum', maximum: 'maximum',
    } as const;
    for (const [productId, reference] of Object.entries(conformance.mapping.forecasts)) {
      const oracle = graphical.forecasts[reference]!;
      const replay = conformance.replay.forecasts[productId]!;
      const comparison = conformance.replay.comparisons[productId]!;
      expect(oracle.reference).toBe(reference);
      expect(replay.name).toBe(oracle.name);
      expect(replay.values).toEqual(oracle.trialValues);
      expect(replay.trialIndexes).toEqual(conformance.trialMatrix.trialIndexes);
      expect(oracle).toMatchObject({ finiteCount: trialCount, sampleCount: trialCount });
      expect(comparison).toEqual({
        forecastId: productId,
        externalId: reference,
        status: 'identical',
        expectedAvailable: true,
        exactMatches: trialCount,
        firstDifferentTrial: null,
        maxAbsoluteDifference: 0,
        sequenceIdentical: true,
      });
      expect(replay.statistics.count).toBe(oracle.statistics.trials);
      for (const [productKey, oracleKey] of Object.entries(statisticMapping)) {
        expect(replay.statistics[productKey as keyof ReplayForecast['statistics']], `${productId}.${productKey}`)
          .toBeCloseTo(oracle.statistics[oracleKey] as number, 12);
      }
      for (const level of [10, 25, 50, 75, 90] as const) {
        const oraclePercentile = oracle.percentiles.find((item) => item.level === level)?.value;
        expect(oraclePercentile, `${productId}.P${level}`).toBeDefined();
        expect(replay.statistics.percentiles[`p${level}`]).toBeCloseTo(oraclePercentile!, 12);
      }
    }
  });

  it('官方 50 个 Chart Bins 完整覆盖 1000 次序列，且累计/反向累计满足闭区间互补合同', () => {
    const worksheet = graphical.graphicalAnalysis.worksheets[0]!;
    expect(worksheet).toMatchObject({ rowCount: 82, columnCount: 10 });
    expect(graphical.graphicalAnalysis.chartPreferences).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'chart-type', meaning: 'column' }),
      expect.objectContaining({ name: 'distribution-type', meaning: 'frequency' }),
      expect.objectContaining({ name: 'chart-groups', meaning: '50-groups' }),
    ]));

    for (const [productId, reference] of Object.entries(conformance.mapping.forecasts)) {
      const values = conformance.replay.forecasts[productId]!.values;
      const bins = binsFor(reference);
      expect(bins).toHaveLength(50);
      expect(bins.every((bin) => Number.isFinite(bin.minimum) && Number.isFinite(bin.maximum)
        && Number.isSafeInteger(bin.count) && bin.count >= 0 && bin.minimum < bin.maximum)).toBe(true);
      expect(bins.every((bin, index) => index === 0 || bin.minimum === bins[index - 1]!.maximum)).toBe(true);
      expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(trialCount);
      expect(countByOracleBins(values, bins)).toEqual(bins.map((bin) => bin.count));

      let cumulativeCount = 0;
      bins.forEach((bin) => {
        const countBeforeBin = cumulativeCount;
        cumulativeCount += bin.count;
        const reverseCumulativeCount = trialCount - countBeforeBin;
        expect(cumulativeCount + reverseCumulativeCount).toBe(trialCount + bin.count);
        expect(cumulativeCount / trialCount + reverseCumulativeCount / trialCount)
          .toBeCloseTo(1 + bin.count / trialCount, 12);
      });
      expect(cumulativeCount).toBe(trialCount);
    }
  });

  it('displayed-range Oracle 捕获绑定同一源与运行配置，并保持独立提取、不保存和 3×50 bins', () => {
    const extraction = displayedGraphical.graphicalAnalysis.displayedRangeExtraction;
    expect(displayedGraphical).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-public-devkit-run',
      status: 'completed',
      source: {
        product: 'Oracle Crystal Ball',
        crystalBallVersion: graphical.source.crystalBallVersion,
        workbookSha256: graphical.source.workbookSha256,
        disposableDerivedWorkbook: true,
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        automationSecurity: 3,
        externalLinksUpdated: false,
      },
      runConfiguration: {
        trials: trialCount,
        seed: graphical.runConfiguration.seed,
        useSameRandomNumbers: graphical.runConfiguration.useSameRandomNumbers,
        samplingMethod: graphical.runConfiguration.samplingMethod,
        percentileDirection: graphical.runConfiguration.percentileDirection,
        precisionControl: false,
        runUserMacros: false,
        skipForecastTrialValues: false,
      },
      graphicalAnalysis: {
        status: 'completed',
        chartBins: 50,
        sourceWorkbookSaved: false,
        extractionWorkbookSaved: false,
        displayedRangeExtraction: {
          status: 'completed',
          chartBins: 50,
          entireChartRange: false,
          sourceWorkbookSaved: false,
          extractionWorkbookSaved: false,
        },
      },
    });
    expect(extraction).toBeDefined();
    expect(displayedGraphical.graphicalAnalysis.extractionWorkbookName).not.toBe(extraction!.workbookName);
    expect(displayedGraphical.graphicalAnalysis.worksheets[0]).toMatchObject({ rowCount: 82, columnCount: 10 });
    expect(extraction!.worksheets).toHaveLength(1);
    expect(extraction!.worksheets[0]).toMatchObject({ rowCount: 82, columnCount: 10 });
    expect(displayedGraphical.graphicalAnalysis.extractCommands)
      .toEqual(expect.arrayContaining([expect.objectContaining({ index: 28, value: true })]));
    expect(extraction!.extractCommands)
      .toEqual(expect.arrayContaining([expect.objectContaining({ index: 28, value: false })]));

    const expectedTotals: Record<string, number> = {
      '项目策划模拟!C13': 997,
      '项目策划模拟!C14': 994,
      '项目策划模拟!C15': 994,
    };
    expect(Object.fromEntries(extraction!.totalCounts.map((item) => [item.reference, item.count])))
      .toEqual(expectedTotals);
    expect(extraction!.totalCounts.every((item) => item.withinTrials)).toBe(true);
    for (const [reference, expectedTotal] of Object.entries(expectedTotals)) {
      const bins = binsFromWorksheet(reference, extraction!.worksheets[0]!);
      expect(bins).toHaveLength(50);
      expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(expectedTotal);
      expect(bins.every((bin, index) => Number.isFinite(bin.minimum) && Number.isFinite(bin.maximum)
        && Number.isSafeInteger(bin.count) && bin.count >= 0 && bin.minimum < bin.maximum
        && (index === 0 || bin.minimum === bins[index - 1]!.maximum))).toBe(true);
      expect(displayedGraphical.forecasts[reference]).toMatchObject({
        reference,
        trialValuesStatus: 'completed',
        finiteCount: trialCount,
        sampleCount: trialCount,
      });
      expect(displayedGraphical.forecasts[reference]!.trialValues).toHaveLength(trialCount);
      expect(Object.keys(displayedGraphical.forecasts[reference]!.statistics).length).toBeGreaterThan(0);
      expect(displayedGraphical.forecasts[reference]!.percentiles.length).toBeGreaterThan(0);
    }
  });

  it('图形 conformance artifact 绑定三份来源 SHA，并区分数值、displayed-range 与 blocked SVG/pixel 黄金', () => {
    expect(graphicalConformance).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-graphical-conformance',
      status: 'displayed-chart-bins-matched',
      modelIdentity: conformance.trialMatrix.modelIdentity,
      runConfiguration: conformance.trialMatrix.runConfiguration,
      executionMode: 'external-sequence',
      runtimeDependency: {
        oracleRequiredByProduction: false,
        oracleRequiredToReplayCommittedEvidence: false,
        oracleRequiredToRegenerateGoldenEvidence: true,
      },
      acceptance: {
        oracleTrialSequencesBound: true,
        replayForecastSequencesIdentical: true,
        chartBinCountsAndProbabilitiesBitExact: true,
        chartBinBoundariesWithinBinary64Tolerance: true,
        chartBinsNumericallyMatched: true,
        chartBinsBitExact: false,
        displayedRangeTotalsMatch: true,
        displayedRangeBinsWithinTolerance: true,
        displayedRangeBinsBitExact: false,
        statisticsWithinTolerance: true,
        statisticsBitExact: false,
        percentilesWithinTolerance: true,
        percentilesBitExact: false,
        oracleDisplayedBinGoldenAvailable: true,
        oracleSvgGoldenAvailable: false,
        strictPixelParity: false,
      },
    });
    expect(Number.isNaN(Date.parse(graphicalConformance.generatedAt))).toBe(false);
    expect(graphicalConformance.sources.oracleGfx).toEqual({ path: graphicalPath, sha256: sha256(graphicalPath) });
    expect(graphicalConformance.sources.oracleDisplayedRangeGfx)
      .toEqual({ path: displayedGraphicalPath, sha256: sha256(displayedGraphicalPath) });
    expect(graphicalConformance.sources.externalSequenceConformance)
      .toEqual({ path: conformancePath, sha256: sha256(conformancePath) });
    expect(graphicalConformance.safety).toEqual({
      sourceWorkbookModified: false,
      sourceWorkbookVbaExecuted: false,
      sourceWorkbookSaved: false,
      extractionWorkbookSaved: false,
      displayedRangeSourceWorkbookSaved: false,
      displayedRangeExtractionWorkbookSaved: false,
    });
    expect(Object.keys(graphicalConformance.forecasts).sort()).toEqual(Object.keys(conformance.replay.forecasts).sort());

    for (const [forecastId, forecast] of Object.entries(graphicalConformance.forecasts)) {
      expect(forecast).toMatchObject({
        forecastId,
        reference: conformance.mapping.forecasts[forecastId],
        oracleAndExternalSequenceIdentical: true,
        externalSequenceAndReplayIdentical: true,
        chartBins: {
          count: 50,
          total: trialCount,
          bitExact: false,
          numericallyMatched: true,
          firstNumericallyDifferentBin: null,
        },
        statistics: { bitExact: false, withinTolerance: true },
        percentiles: { bitExact: false, withinTolerance: true },
      });
      expect(forecast.chartBins.firstBitDifferentBin).not.toBeNull();
      expect(forecast.chartBins.comparisons).toHaveLength(50);
      for (const comparison of forecast.chartBins.comparisons) {
        expect(comparison).toMatchObject({
          numericallyMatched: true,
          boundariesWithinTolerance: true,
          countsAndProbabilitiesExact: true,
          differences: {
            count: 0,
            probability: 0,
            cumulativeProbability: 0,
            reverseCumulativeProbability: 0,
          },
        });
        expect(Math.abs(comparison.differences.minimum)).toBeLessThanOrEqual(comparison.boundaryTolerance);
        expect(Math.abs(comparison.differences.maximum)).toBeLessThanOrEqual(comparison.boundaryTolerance);
        expect(comparison.actual.count).toBe(comparison.golden.count);
        expect(comparison.actual.probability).toBe(comparison.golden.probability);
        expect(comparison.actual.cumulativeProbability).toBe(comparison.golden.cumulativeProbability);
        expect(comparison.actual.reverseCumulativeProbability).toBe(comparison.golden.reverseCumulativeProbability);
      }
      expect(Object.values(forecast.statistics.fields).every((field) => field.withinTolerance
        && field.absoluteDifference <= field.tolerance)).toBe(true);
      expect(forecast.percentiles.fields).toHaveLength(5);
      expect(forecast.percentiles.fields.every((field) => field.withinTolerance
        && field.absoluteDifference <= field.tolerance)).toBe(true);
    }
  });

  it('产品 2.8σ displayed-range 由同一 external sequence 重建，并与 Oracle C13/C14/C15 的 50 bins 一致', () => {
    const extraction = displayedGraphical.graphicalAnalysis.displayedRangeExtraction!;
    const expectedProductCounts: Record<string, { displayed: number; below: number; above: number }> = {
      'gjb-dd-f1': { displayed: 997, below: 3, above: 0 },
      'gjb-dd-f2': { displayed: 994, below: 4, above: 2 },
      'gjb-dd-f3': { displayed: 994, below: 3, above: 3 },
    };
    expect(graphicalConformance.modelIdentity.runtimeModelHash).toBe(conformance.replay.modelHash);
    expect(conformance.replay.executionMode).toBe('external-sequence');

    for (const [forecastId, reference] of Object.entries(conformance.mapping.forecasts)) {
      const evidence = graphicalConformance.forecasts[forecastId]!;
      const replay = conformance.replay.forecasts[forecastId]!;
      const derived = buildDisplayDistributionView(replay.values, 'probability', 50, 2.8);
      const expected = expectedProductCounts[forecastId]!;
      const oracleBins = binsFromWorksheet(reference, extraction.worksheets[0]!);
      expect(derived).toMatchObject({
        totalCount: trialCount,
        displayedCount: expected.displayed,
        belowRangeCount: expected.below,
        aboveRangeCount: expected.above,
        standardDeviations: 2.8,
      });
      expect(evidence.displayedRange.product).toEqual({
        displayedCount: derived.displayedCount,
        belowRangeCount: derived.belowRangeCount,
        aboveRangeCount: derived.aboveRangeCount,
        totalCount: derived.totalCount,
      });
      expect(evidence.displayedRange.oracle).toEqual(evidence.displayedRange.product);
      expect(evidence.displayedRange.countTotalsMatch).toBe(true);
      expect(evidence.displayViews.frequency).toMatchObject({
        minimum: derived.minimum,
        maximum: derived.maximum,
        displayedCount: derived.displayedCount,
        belowRangeCount: derived.belowRangeCount,
        aboveRangeCount: derived.aboveRangeCount,
      });
      expect(evidence.displayedRange.comparisons).toHaveLength(50);
      expect(evidence.displayedRange.withinTolerance).toBe(true);
      expect(evidence.displayedRange.comparisons.every((item) => item.withinTolerance)).toBe(true);
      expect(oracleBins).toHaveLength(50);

      evidence.displayedRange.comparisons.forEach((comparison, index) => {
        const productBin = derived.bins[index]!;
        const oracleBin = oracleBins[index]!;
        expect(comparison.index).toBe(index);
        expect(comparison.golden).toMatchObject(oracleBin);
        expect(comparison.actual).toMatchObject({
          minimum: productBin.minimum,
          maximum: productBin.maximum,
          count: productBin.count,
          probability: productBin.probability,
          cumulativeCount: productBin.cumulativeCount,
          cumulativeProbability: productBin.cumulativeProbability,
          reverseCumulativeCount: productBin.reverseCumulativeCount,
          reverseCumulativeProbability: productBin.reverseCumulativeProbability,
        });
        expect(comparison.exactFields).toMatchObject({
          count: true,
          probability: true,
          cumulativeCount: true,
          cumulativeProbability: true,
          reverseCumulativeCount: true,
          reverseCumulativeProbability: true,
        });
        expect(comparison.withinToleranceFields).toEqual({
          minimum: true,
          maximum: true,
          count: true,
          probability: true,
          cumulativeCount: true,
          cumulativeProbability: true,
          reverseCumulativeCount: true,
          reverseCumulativeProbability: true,
        });
        const minimumTolerance = Number.EPSILON
          * Math.max(1, Math.abs(comparison.golden.minimum), Math.abs(comparison.actual.minimum)) * 8;
        const maximumTolerance = Number.EPSILON
          * Math.max(1, Math.abs(comparison.golden.maximum), Math.abs(comparison.actual.maximum)) * 8;
        expect(Math.abs(comparison.differences.minimum)).toBeLessThanOrEqual(minimumTolerance);
        expect(Math.abs(comparison.differences.maximum)).toBeLessThanOrEqual(maximumTolerance);
        expect(comparison.actual.count).toBe(comparison.golden.count);
        expect(comparison.actual.probability).toBe(comparison.golden.probability);
        expect(comparison.actual.cumulativeCount).toBe(comparison.golden.cumulativeCount);
        expect(comparison.actual.cumulativeProbability).toBe(comparison.golden.cumulativeProbability);
        expect(comparison.actual.reverseCumulativeCount).toBe(comparison.golden.reverseCumulativeCount);
        expect(comparison.actual.reverseCumulativeProbability).toBe(comparison.golden.reverseCumulativeProbability);
      });

      // Regression for the C13 upper-bound defect: the 2.8σ maximum is
      // clamped to the observed maximum and still matches Oracle's final bin.
      expect(derived.minimum).toBe(derived.bins[0]!.minimum);
      expect(derived.maximum).toBe(derived.bins[49]!.maximum);
      expect(derived.minimum).toBeCloseTo(oracleBins[0]!.minimum, 14);
      expect(derived.maximum).toBeCloseTo(oracleBins[49]!.maximum, 14);
      if (forecastId === 'gjb-dd-f1') {
        expect(derived.maximum).toBe(replay.statistics.maximum);
        expect(derived).toMatchObject({ displayedCount: 997, belowRangeCount: 3, aboveRangeCount: 0 });
      }
    }

    expect(graphicalConformance.acceptance).toMatchObject({
      oracleDisplayedBinGoldenAvailable: true,
      displayedRangeBinsWithinTolerance: true,
      displayedRangeBinsBitExact: false,
      oracleSvgGoldenAvailable: false,
      strictPixelParity: false,
    });
  });

  it('精确结论只覆盖已提交 external-sequence 与官方逐箱数据，不升级 native RNG 或跨渲染器像素一致', () => {
    const proven = {
      externalForecastSequences: 'exact',
      oracleChartBins: 'exact-from-public-extraction',
      statisticsAndPercentiles: 'numeric-match',
    } as const;
    const stillBlocked = {
      nativeProductRngSequence: 'not-compared',
      oraclePngVersusProductSvgPixels: 'different-renderers-no-pixel-golden',
      oracleRuntimeForCommittedReplay: conformance.runtimeDependency.oracleRequiredToReplayCommittedEvidence,
    } as const;
    expect(proven).toEqual({
      externalForecastSequences: 'exact',
      oracleChartBins: 'exact-from-public-extraction',
      statisticsAndPercentiles: 'numeric-match',
    });
    expect(stillBlocked).toEqual({
      nativeProductRngSequence: 'not-compared',
      oraclePngVersusProductSvgPixels: 'different-renderers-no-pixel-golden',
      oracleRuntimeForCommittedReplay: false,
    });
    expect(conformance.replay.executionMode).toBe('external-sequence');
    expect(graphical.graphicalAnalysis.screenshots.every((item) => item.path.endsWith('.png'))).toBe(true);
    expect(JSON.stringify(graphical)).not.toMatch(/productSvgSha|pixelParity|nativeProductRng/i);
  });
});
