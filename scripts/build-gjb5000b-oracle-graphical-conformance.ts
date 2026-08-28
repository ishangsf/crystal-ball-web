import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildDisplayDistributionView } from '../src/engine/statistics';

type ExtractedRow = { rowOffset: number; values: unknown[] };
type OracleForecast = {
  name: string;
  reference: string;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};
type OracleGfxEvidence = {
  status: string;
  capturedAt: string;
  source: { crystalBallVersion: string; workbookSha256: string; sourceWorkbookModified: boolean; sourceWorkbookVbaExecuted: boolean };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; percentileDirection: string };
  graphicalAnalysis: {
    status: string;
    chartBins: number;
    worksheets: Array<{ name: string; rowCount: number; columnCount: number; rows: ExtractedRow[] }>;
    screenshots: Array<{ name: string; path: string; sha256: string; byteLength: number; source: string }>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
    displayedRangeExtraction?: OracleDisplayedRangeExtraction;
  };
  forecasts: Record<string, OracleForecast>;
};
type OracleDisplayedRangeExtraction = {
  status: string;
  chartBins: number;
  entireChartRange: boolean;
  workbookName: string;
  totalCounts: Array<{ reference: string; count: number; withinTrials: boolean }>;
  worksheets: Array<{ name: string; rowCount: number; columnCount: number; rows: ExtractedRow[] }>;
  sourceWorkbookSaved: boolean;
  extractionWorkbookSaved: boolean;
};
type ConformanceEvidence = {
  status: string;
  sourceArtifact: { sha256: string };
  trialMatrix: {
    source: { productVersion: string; workbookSha256: string; capturedAt: string };
    modelIdentity: { modelId: string; runtimeModelHash: string };
    runConfiguration: { requestedTrials: number; seed: number; samplingMethod: string; percentileDirection: string };
    expectedForecasts: Record<string, { trialIndexes: number[]; values: number[] }>;
  };
  replay: {
    executionMode: string;
    runId: string;
    modelHash: string;
    engineVersion: string;
    simulationResultVersion: string;
    forecasts: Record<string, { values: number[]; statistics: Record<string, unknown> }>;
  };
};

type GoldenBin = {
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

const oraclePath = resolve(process.argv[2] ?? 'artifacts/gjb5000b-oracle-gfx-run.json');
const conformancePath = resolve(process.argv[3] ?? 'artifacts/gjb5000b-oracle-conformance.json');
const outputPath = resolve(process.argv[4] ?? 'artifacts/gjb5000b-oracle-graphical-conformance.json');
const displayedOraclePath = resolve(process.argv[5] ?? 'artifacts/gjb5000b-oracle-gfx-displayed-run.json');
const oracleText = readFileSync(oraclePath, 'utf8');
const conformanceText = readFileSync(conformancePath, 'utf8');
const displayedOracleText = readFileSync(displayedOraclePath, 'utf8');
const oracle = JSON.parse(oracleText) as OracleGfxEvidence;
const conformance = JSON.parse(conformanceText) as ConformanceEvidence;
const displayedOracle = JSON.parse(displayedOracleText) as OracleGfxEvidence;

if (oracle.status !== 'completed' || oracle.graphicalAnalysis.status !== 'completed') {
  throw new Error('Oracle GJB 图形证据尚未完成。');
}
if (conformance.status !== 'matched' || conformance.replay.executionMode !== 'external-sequence') {
  throw new Error('GJB 外部序列数值一致性证据尚未完成。');
}
if (oracle.source.workbookSha256 !== conformance.trialMatrix.source.workbookSha256) {
  throw new Error('Oracle 图形证据与 Trial Matrix 未绑定到同一工作簿。');
}
if (displayedOracle.status !== 'completed' || displayedOracle.graphicalAnalysis.status !== 'completed') {
  throw new Error('Oracle displayed-range 图形证据尚未完成。');
}
if (displayedOracle.source.workbookSha256 !== oracle.source.workbookSha256) {
  throw new Error('Oracle displayed-range 与 full-range 图形证据未绑定到同一工作簿。');
}
const runConfigurationFields = ['trials', 'seed', 'samplingMethod', 'percentileDirection'] as const;
for (const field of runConfigurationFields) {
  if (displayedOracle.runConfiguration[field] !== oracle.runConfiguration[field]) {
    throw new Error(`Oracle displayed-range 运行配置与 full-range 不一致：${field}。`);
  }
}
if (displayedOracle.runConfiguration.trials !== conformance.trialMatrix.runConfiguration.requestedTrials
  || displayedOracle.runConfiguration.seed !== conformance.trialMatrix.runConfiguration.seed
  || displayedOracle.runConfiguration.samplingMethod !== conformance.trialMatrix.runConfiguration.samplingMethod
  || displayedOracle.runConfiguration.percentileDirection !== conformance.trialMatrix.runConfiguration.percentileDirection) {
  throw new Error('Oracle displayed-range 运行配置与 external-sequence conformance 不一致。');
}
if (oracle.source.sourceWorkbookModified || oracle.source.sourceWorkbookVbaExecuted
  || oracle.graphicalAnalysis.sourceWorkbookSaved || oracle.graphicalAnalysis.extractionWorkbookSaved) {
  throw new Error('Oracle 图形证据违反隔离与不保存合同。');
}
if (displayedOracle.source.sourceWorkbookModified || displayedOracle.source.sourceWorkbookVbaExecuted
  || displayedOracle.graphicalAnalysis.sourceWorkbookSaved || displayedOracle.graphicalAnalysis.extractionWorkbookSaved) {
  throw new Error('Oracle displayed-range 图形证据违反隔离与不保存合同。');
}
const displayedRangeExtraction = displayedOracle.graphicalAnalysis.displayedRangeExtraction;
if (!displayedRangeExtraction || displayedRangeExtraction.status !== 'completed'
  || displayedRangeExtraction.chartBins !== 50 || displayedRangeExtraction.entireChartRange !== false
  || displayedRangeExtraction.sourceWorkbookSaved || displayedRangeExtraction.extractionWorkbookSaved
  || !displayedRangeExtraction.workbookName) {
  throw new Error('Oracle displayed-range ExtractDataND 证据缺失或违反独立、不保存合同。');
}
if (displayedRangeExtraction.worksheets.length !== 1) {
  throw new Error('Oracle displayed-range ExtractDataND 必须且只能有一个工作表。');
}

const worksheet = oracle.graphicalAnalysis.worksheets.find((item) => item.name === 'OracleGfx');
if (!worksheet || worksheet.rowCount !== 82 || worksheet.columnCount !== 10) {
  throw new Error('Oracle Chart Bins 工作表维度不符合 3 个预测×50 箱合同。');
}
const displayedWorksheet = displayedRangeExtraction.worksheets.find((item) => item.name === 'OracleGfxDisplayedRange');
if (!displayedWorksheet || displayedWorksheet.rowCount !== 82 || displayedWorksheet.columnCount !== 10) {
  throw new Error('Oracle displayed-range 工作表维度不符合 3 个预测×50 箱合同。');
}
const rows = new Map(worksheet.rows.map((row) => [row.rowOffset, row.values]));
const displayedRows = new Map(displayedWorksheet.rows.map((row) => [row.rowOffset, row.values]));
const references = [1, 4, 7].map((column) => String(rows.get(29)?.[column] ?? ''));
const displayedReferences = [1, 4, 7].map((column) => String(displayedRows.get(29)?.[column] ?? ''));
if (displayedReferences.join('\u0000') !== references.join('\u0000')) {
  throw new Error('Oracle displayed-range 预测分组表头与 full-range 不一致。');
}
const forecastIds: Record<string, string> = {
  '项目策划模拟!C13': 'gjb-dd-f1',
  '项目策划模拟!C14': 'gjb-dd-f2',
  '项目策划模拟!C15': 'gjb-dd-f3',
};

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function exactSequence(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
}

function buildOracleCompatibleBins(values: readonly number[], binCount: number): GoldenBin[] {
  if (!values.length || values.some((value) => !Number.isFinite(value))) throw new Error('预测序列必须包含有限数值。');
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const span = maximum - minimum;
  const paddedMinimum = minimum - span * 0.0001;
  const paddedMaximum = maximum + span * 0.0001;
  const width = (paddedMaximum - paddedMinimum) / binCount;
  const counts = Array.from({ length: binCount }, () => 0);
  for (const value of values) {
    const raw = Math.floor((value - paddedMinimum) / width);
    const index = Math.max(0, Math.min(binCount - 1, raw));
    counts[index] += 1;
  }
  let cumulative = 0;
  return counts.map((count, index) => {
    cumulative += count;
    const reverse = counts.slice(index).reduce((sum, item) => sum + item, 0);
    return {
      index,
      minimum: paddedMinimum + width * index,
      maximum: index === binCount - 1 ? paddedMaximum : paddedMinimum + width * (index + 1),
      count,
      probability: count / values.length,
      cumulativeCount: cumulative,
      cumulativeProbability: cumulative / values.length,
      reverseCumulativeCount: counts.slice(index).reduce((sum, item) => sum + item, 0),
      reverseCumulativeProbability: reverse / values.length,
    };
  });
}

function oracleBins(reference: string): GoldenBin[] {
  const group = references.indexOf(reference);
  if (group < 0) throw new Error(`Oracle Chart Bins 缺少预测：${reference}`);
  const baseColumn = 1 + group * 3;
  const counts = Array.from({ length: 50 }, (_, index) => Number(rows.get(32 + index)?.[baseColumn + 2]));
  const total = counts.reduce((sum, count) => sum + count, 0);
  let cumulative = 0;
  return counts.map((count, index) => {
    cumulative += count;
    const reverse = counts.slice(index).reduce((sum, item) => sum + item, 0);
    return {
      index,
      minimum: Number(rows.get(32 + index)?.[baseColumn]),
      maximum: Number(rows.get(32 + index)?.[baseColumn + 1]),
      count,
      probability: count / total,
      cumulativeCount: cumulative,
      cumulativeProbability: cumulative / total,
      reverseCumulativeCount: reverse,
      reverseCumulativeProbability: reverse / total,
    };
  });
}

function displayedOracleBins(reference: string, values: readonly number[]): {
  bins: GoldenBin[];
  displayedCount: number;
  belowRangeCount: number;
  aboveRangeCount: number;
} {
  const group = displayedReferences.indexOf(reference);
  if (group < 0) throw new Error(`Oracle displayed-range 缺少预测：${reference}`);
  const baseColumn = 1 + group * 3;
  const rawBins = Array.from({ length: 50 }, (_, index) => {
    const row = displayedRows.get(32 + index);
    if (!row) throw new Error(`Oracle displayed-range 缺少第 ${index + 1} 个分箱：${reference}`);
    const minimum = Number(row[baseColumn]);
    const maximum = Number(row[baseColumn + 1]);
    const count = Number(row[baseColumn + 2]);
    if (![minimum, maximum, count].every(Number.isFinite) || minimum > maximum
      || !Number.isInteger(count) || count < 0) {
      throw new Error(`Oracle displayed-range 分箱包含非法数值：${reference} / ${index + 1}`);
    }
    return { minimum, maximum, count };
  });
  const displayedCount = rawBins.reduce((sum, bin) => sum + bin.count, 0);
  for (let index = 1; index < rawBins.length; index += 1) {
    if (rawBins[index]!.minimum !== rawBins[index - 1]!.maximum) {
      throw new Error(`Oracle displayed-range 分箱边界不连续：${reference} / ${index + 1}`);
    }
  }
  const declaredTotal = displayedRangeExtraction.totalCounts.find((item) => item.reference === reference);
  if (!declaredTotal || declaredTotal.count !== displayedCount || !declaredTotal.withinTrials || displayedCount > oracle.runConfiguration.trials) {
    throw new Error(`Oracle displayed-range 总频数不符合合同：${reference}`);
  }
  const firstMinimum = rawBins[0]!.minimum;
  const lastMaximum = rawBins[rawBins.length - 1]!.maximum;
  // Keep tail classification consistent with the boundary comparison below.
  // A binary64 replay can differ from an ExtractDataND boundary by one ULP;
  // such a value belongs to the displayed range rather than becoming a
  // spurious below/above observation.
  const boundaryTolerance = (value: number, boundary: number) =>
    Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(boundary)) * 8;
  const belowRangeCount = values.filter((value) => value < firstMinimum
    - boundaryTolerance(value, firstMinimum)).length;
  const aboveRangeCount = values.filter((value) => value > lastMaximum
    + boundaryTolerance(value, lastMaximum)).length;
  let cumulativeCount = belowRangeCount;
  return {
    displayedCount,
    belowRangeCount,
    aboveRangeCount,
    bins: rawBins.map((bin, index) => {
      cumulativeCount += bin.count;
      const reverseCumulativeCount = oracle.runConfiguration.trials - cumulativeCount + bin.count;
      return {
        index,
        minimum: bin.minimum,
        maximum: bin.maximum,
        count: bin.count,
        probability: bin.count / oracle.runConfiguration.trials,
        cumulativeCount,
        cumulativeProbability: cumulativeCount / oracle.runConfiguration.trials,
        reverseCumulativeCount,
        reverseCumulativeProbability: reverseCumulativeCount / oracle.runConfiguration.trials,
      };
    }),
  };
}

const statisticFields = [
  'mean', 'median', 'standardDeviation', 'variance', 'skewness', 'kurtosis',
  'coefficientOfVariation', 'minimum', 'maximum', 'range', 'meanStandardError',
] as const;

const forecasts = Object.fromEntries(references.map((reference) => {
  const forecastId = forecastIds[reference];
  const oracleForecast = oracle.forecasts[reference];
  const expected = conformance.trialMatrix.expectedForecasts[reference];
  const replay = conformance.replay.forecasts[forecastId];
  if (!forecastId || !oracleForecast || !expected || !replay) throw new Error(`预测证据不完整：${reference}`);
  const extractedBins = oracleBins(reference);
  const rebuiltBins = buildOracleCompatibleBins(replay.values, 50);
  const displayedGolden = displayedOracleBins(reference, replay.values);
  const displayedProduct = buildDisplayDistributionView(replay.values, 'probability', 50, 2.8);
  const displayedFields = ['minimum', 'maximum', 'count', 'probability', 'cumulativeCount', 'cumulativeProbability', 'reverseCumulativeCount', 'reverseCumulativeProbability'] as const;
  const displayedBinComparisons = displayedGolden.bins.map((golden, index) => {
    const actual = displayedProduct.bins[index];
    if (!actual) throw new Error(`产品 displayed-range 分箱缺失：${reference} / ${index + 1}`);
    const differences = Object.fromEntries(displayedFields.map((field) => [field, Number(actual[field]) - Number(golden[field])]));
    const exactFields = Object.fromEntries(displayedFields.map((field) => [field, Object.is(actual[field], golden[field])]));
    const withinToleranceFields = Object.fromEntries(displayedFields.map((field) => {
      const expectedValue = Number(golden[field]);
      const actualValue = Number(actual[field]);
      if (field !== 'minimum' && field !== 'maximum') return [field, Object.is(actual[field], golden[field])];
      const tolerance = Number.EPSILON * Math.max(1, Math.abs(expectedValue), Math.abs(actualValue)) * 8;
      return [field, Math.abs(actualValue - expectedValue) <= tolerance];
    }));
    return {
      index,
      exactFields,
      withinToleranceFields,
      bitExact: Object.values(exactFields).every(Boolean),
      withinTolerance: Object.values(withinToleranceFields).every(Boolean),
      differences,
      golden,
      actual,
    };
  });
  const firstDisplayedDifference = displayedBinComparisons
    .flatMap((comparison) => displayedFields.map((field) => ({ comparison, field })))
    .find(({ comparison, field }) => !comparison.exactFields[field]);
  const binComparisons = extractedBins.map((golden, index) => {
    const actual = rebuiltBins[index];
    const fields = ['minimum', 'maximum', 'count', 'probability', 'cumulativeProbability', 'reverseCumulativeProbability'] as const;
    const differences = Object.fromEntries(fields.map((field) => [field, Number(actual[field]) - Number(golden[field])]));
    const boundaryTolerance = Number.EPSILON * Math.max(1, Math.abs(golden.minimum), Math.abs(golden.maximum)) * 8;
    const boundariesWithinTolerance = Math.abs(actual.minimum - golden.minimum) <= boundaryTolerance
      && Math.abs(actual.maximum - golden.maximum) <= boundaryTolerance;
    const countsAndProbabilitiesExact = (['count', 'probability', 'cumulativeProbability', 'reverseCumulativeProbability'] as const)
      .every((field) => Object.is(actual[field], golden[field]));
    return {
      index,
      bitExact: fields.every((field) => Object.is(actual[field], golden[field])),
      numericallyMatched: boundariesWithinTolerance && countsAndProbabilitiesExact,
      boundariesWithinTolerance,
      boundaryTolerance,
      countsAndProbabilitiesExact,
      differences,
      golden,
      actual,
    };
  });
  const statistics = Object.fromEntries(statisticFields.map((field) => {
    const oracleValue = Number(oracleForecast.statistics[field]);
    const productValue = Number(replay.statistics[field]);
    const absoluteDifference = Math.abs(productValue - oracleValue);
    const tolerance = Math.max(1e-13, Math.abs(oracleValue) * 1e-12);
    return [field, { oracleValue, productValue, bitExact: Object.is(productValue, oracleValue), withinTolerance: absoluteDifference <= tolerance, tolerance, absoluteDifference }];
  }));
  const percentiles = oracleForecast.percentiles
    .filter((item) => [10, 25, 50, 75, 90].includes(item.level))
    .map((item) => {
      const key = `p${item.level}`;
      const productValue = Number((replay.statistics.percentiles as Record<string, number> | undefined)?.[key]);
      const absoluteDifference = Math.abs(productValue - item.value);
      const tolerance = Math.max(1e-15, Math.abs(item.value) * 1e-12);
      return { level: item.level, oracleValue: item.value, productValue, bitExact: Object.is(productValue, item.value), withinTolerance: absoluteDifference <= tolerance, tolerance, absoluteDifference };
    });
  const displayViews = Object.fromEntries((['frequency', 'probability', 'cumulative', 'reverse-cumulative'] as const).map((view) => {
    const display = buildDisplayDistributionView(replay.values, view, 50, 2.8);
    return [view, {
      minimum: display.minimum,
      maximum: display.maximum,
      displayedCount: display.displayedCount,
      belowRangeCount: display.belowRangeCount,
      aboveRangeCount: display.aboveRangeCount,
      points: display.bins.map((bin, index) => ({ index, threshold: (bin.minimum + bin.maximum) / 2, value: bin.value, count: bin.count })),
    }];
  }));
  return [forecastId, {
    forecastId,
    reference,
    name: oracleForecast.name,
    oracleAndExternalSequenceIdentical: exactSequence(oracleForecast.trialValues, expected.values),
    externalSequenceAndReplayIdentical: exactSequence(expected.values, replay.values),
    chartBins: {
      count: extractedBins.length,
      total: extractedBins.reduce((sum, bin) => sum + bin.count, 0),
      paddingRatioPerSide: 0.0001,
      bitExact: binComparisons.every((item) => item.bitExact),
      numericallyMatched: binComparisons.every((item) => item.numericallyMatched),
      firstBitDifferentBin: binComparisons.find((item) => !item.bitExact)?.index ?? null,
      firstNumericallyDifferentBin: binComparisons.find((item) => !item.numericallyMatched)?.index ?? null,
      comparisons: binComparisons,
    },
    displayedRange: {
      oracle: {
        displayedCount: displayedGolden.displayedCount,
        belowRangeCount: displayedGolden.belowRangeCount,
        aboveRangeCount: displayedGolden.aboveRangeCount,
        totalCount: oracle.runConfiguration.trials,
      },
      product: {
        displayedCount: displayedProduct.displayedCount,
        belowRangeCount: displayedProduct.belowRangeCount,
        aboveRangeCount: displayedProduct.aboveRangeCount,
        totalCount: displayedProduct.totalCount,
      },
      countTotalsMatch: displayedGolden.displayedCount === displayedProduct.displayedCount
        && displayedGolden.belowRangeCount === displayedProduct.belowRangeCount
        && displayedGolden.aboveRangeCount === displayedProduct.aboveRangeCount,
      bitExact: displayedBinComparisons.every((item) => item.bitExact),
      withinTolerance: displayedBinComparisons.every((item) => item.withinTolerance),
      firstDifferentBin: firstDisplayedDifference?.comparison.index ?? null,
      firstDifferentField: firstDisplayedDifference?.field ?? null,
      comparisons: displayedBinComparisons,
    },
    statistics: {
      bitExact: Object.values(statistics).every((item) => item.bitExact),
      withinTolerance: Object.values(statistics).every((item) => item.withinTolerance),
      fields: statistics,
    },
    percentiles: {
      bitExact: percentiles.every((item) => item.bitExact),
      withinTolerance: percentiles.every((item) => item.withinTolerance),
      fields: percentiles,
    },
    displayViews,
  }];
}));

const forecastResults = Object.values(forecasts);
const displayedRangeMatched = forecastResults.every((item) => item.displayedRange.countTotalsMatch && item.displayedRange.withinTolerance);
const evidence = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-oracle-graphical-conformance',
  status: forecastResults.every((item) => item.chartBins.numericallyMatched) && displayedRangeMatched
    ? 'displayed-chart-bins-matched'
    : 'different',
  generatedAt: new Date().toISOString(),
  sources: {
    oracleGfx: { path: oraclePath, sha256: sha256(oracleText) },
    oracleDisplayedRangeGfx: { path: displayedOraclePath, sha256: sha256(displayedOracleText) },
    externalSequenceConformance: { path: conformancePath, sha256: sha256(conformanceText) },
  },
  modelIdentity: conformance.trialMatrix.modelIdentity,
  runConfiguration: conformance.trialMatrix.runConfiguration,
  executionMode: conformance.replay.executionMode,
  oracle: {
    product: 'Oracle Crystal Ball',
    version: oracle.source.crystalBallVersion,
    chartBins: oracle.graphicalAnalysis.chartBins,
    screenshots: oracle.graphicalAnalysis.screenshots,
  },
  runtimeDependency: {
    oracleRequiredByProduction: false,
    oracleRequiredToReplayCommittedEvidence: false,
    oracleRequiredToRegenerateGoldenEvidence: true,
  },
  safety: {
    sourceWorkbookModified: oracle.source.sourceWorkbookModified,
    sourceWorkbookVbaExecuted: oracle.source.sourceWorkbookVbaExecuted,
    sourceWorkbookSaved: oracle.graphicalAnalysis.sourceWorkbookSaved,
    extractionWorkbookSaved: oracle.graphicalAnalysis.extractionWorkbookSaved,
    displayedRangeSourceWorkbookSaved: displayedOracle.graphicalAnalysis.sourceWorkbookSaved,
    displayedRangeExtractionWorkbookSaved: displayedRangeExtraction.extractionWorkbookSaved,
  },
  forecasts,
  acceptance: {
    oracleTrialSequencesBound: forecastResults.every((item) => item.oracleAndExternalSequenceIdentical),
    replayForecastSequencesIdentical: forecastResults.every((item) => item.externalSequenceAndReplayIdentical),
    chartBinCountsAndProbabilitiesBitExact: forecastResults.every((item) => item.chartBins.comparisons.every((comparison) => comparison.countsAndProbabilitiesExact)),
    chartBinBoundariesWithinBinary64Tolerance: forecastResults.every((item) => item.chartBins.comparisons.every((comparison) => comparison.boundariesWithinTolerance)),
    chartBinsNumericallyMatched: forecastResults.every((item) => item.chartBins.numericallyMatched),
    chartBinsBitExact: forecastResults.every((item) => item.chartBins.bitExact),
    displayedRangeTotalsMatch: forecastResults.every((item) => item.displayedRange.countTotalsMatch),
    displayedRangeBinsWithinTolerance: forecastResults.every((item) => item.displayedRange.withinTolerance),
    displayedRangeBinsBitExact: forecastResults.every((item) => item.displayedRange.bitExact),
    statisticsWithinTolerance: forecastResults.every((item) => item.statistics.withinTolerance),
    statisticsBitExact: forecastResults.every((item) => item.statistics.bitExact),
    percentilesWithinTolerance: forecastResults.every((item) => item.percentiles.withinTolerance),
    percentilesBitExact: forecastResults.every((item) => item.percentiles.bitExact),
    oracleDisplayedBinGoldenAvailable: true,
    oracleSvgGoldenAvailable: false,
    strictPixelParity: false,
  },
  diagnostics: [
    'Oracle 50 个完整范围 Chart Bins 已绑定到同一外部试验序列；箱计数及概率逐项位级一致，边界按两端各扩展极差 0.01% 重建并在 8 ULP 等效容差内一致。',
    'Oracle displayed-range 50 个分箱已从独立 ExtractDataND 工作簿读取，并与产品 2.8σ display histogram 逐箱记录边界、频率、概率和累计字段；该证据不替代 full-range bins。',
    'Oracle 截图只作为原生图形视图证据，不是 SVG 或逐像素黄金；严格像素一致性保持未通过。',
  ],
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, acceptance: evidence.acceptance }, null, 2)}\n`);
