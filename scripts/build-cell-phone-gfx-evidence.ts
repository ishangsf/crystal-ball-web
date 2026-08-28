import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildDisplayDistributionView, buildDistributionView } from '../src/engine/statistics';

const referencePath = 'artifacts/crystal-ball-reference-cell-phone.json';
const productPath = 'artifacts/product-cell-phone-comparison.json';
const defaultOutputPath = 'artifacts/cell-phone-gfx-evidence.json';
const productSvgDirectory = 'artifacts/cell-phone-product-charts';
const productSvgManifestPath = 'artifacts/cell-phone-product-svg-snapshot.json';
const COMPARISON_TOLERANCE = 1e-12;

type ReferenceEvidence = {
  evidenceId: string;
  source: {
    crystalBallVersion: string;
    workbookPath: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  forecast: { reference: string; units?: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string };
  statistics: Record<string, number | string>;
  percentileDirection: 'below' | 'above';
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};

type ProductHistogramBin = {
  minimum: number;
  maximum: number;
  width?: number;
  count: number;
  probability?: number;
  density?: number;
  cumulativeCount?: number;
  cumulativeProbability?: number;
  reverseCumulativeCount?: number;
  reverseCumulativeProbability?: number;
};

type ProductEvidence = {
  status: string;
  differenceCategory: string | null;
  input: {
    oracleEvidenceId: string;
    oracleWorkbookSha256: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  productRun: {
    runId: string;
    modelHash: string;
    engineVersion: string;
    resultVersion: string;
    completedTrials: number;
    calculationErrors: number;
    runConfiguration: {
      requestedTrials: number;
      seed: number;
      samplingMethod: string;
      useSameRandomNumbers: boolean;
      percentileDirection: 'below' | 'above';
    };
    trialIndexes: number[];
    statistics: Record<string, number | string | undefined>;
    percentiles: Record<string, number | undefined>;
    histogram: ProductHistogramBin[];
    trialValues?: number[];
    assumptionTrialValues?: Record<string, number[]>;
  };
  diagnostics?: {
    oracleSequence?: {
      actualCount: number;
      expectedCount: number;
      comparedCount: number;
      exactMatchCount: number;
      maxAbsoluteDifference: number;
    };
  };
};

type NumericComparison = {
  actual: number | string | null;
  expected: number | string | null;
  difference: number | null;
  withinTolerance: boolean;
};

type BinComparison = {
  expectedCount: number;
  actualCount: number;
  comparedCount: number;
  exactBinCount: number;
  exactFrequencyCount: number;
  maxBoundaryDifference: number | null;
  maxValueDifference: number | null;
  countsSumExpected: number;
  countsSumActual: number;
  status: '已通过' | '有差异';
};

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function numberOrNull(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function difference(actual: unknown, expected: unknown): NumericComparison {
  const actualNumber = numberOrNull(actual);
  const expectedNumber = numberOrNull(expected);
  const delta = actualNumber !== null && expectedNumber !== null ? actualNumber - expectedNumber : null;
  return {
    actual: actualNumber ?? (typeof actual === 'string' ? actual : null),
    expected: expectedNumber ?? (typeof expected === 'string' ? expected : null),
    difference: delta,
    withinTolerance: delta !== null && Math.abs(delta) <= COMPARISON_TOLERANCE,
  };
}

function displayBins(histogram: ProductHistogramBin[], view: 'frequency' | 'probability' | 'cumulative' | 'reverse-cumulative') {
  return histogram.map((bin) => ({
    ...bin,
    width: bin.width ?? bin.maximum - bin.minimum,
    value: view === 'frequency'
      ? bin.count
      : view === 'probability'
        ? bin.probability ?? 0
        : view === 'cumulative'
          ? bin.cumulativeProbability ?? 0
          : bin.reverseCumulativeProbability ?? 0,
  }));
}

function compareBins(actual: ReturnType<typeof displayBins>, expected: ReturnType<typeof buildDistributionView>): BinComparison {
  const comparedCount = Math.min(actual.length, expected.length);
  let exactBinCount = 0;
  let exactFrequencyCount = 0;
  let maxBoundaryDifference = 0;
  let maxValueDifference = 0;
  for (let index = 0; index < comparedCount; index += 1) {
    const actualBin = actual[index]!;
    const expectedBin = expected[index]!;
    const boundaryDifference = Math.max(
      Math.abs(actualBin.minimum - expectedBin.minimum),
      Math.abs(actualBin.maximum - expectedBin.maximum),
      Math.abs(actualBin.width - expectedBin.width),
    );
    const valueDifference = Math.abs(actualBin.value - expectedBin.value);
    maxBoundaryDifference = Math.max(maxBoundaryDifference, boundaryDifference);
    maxValueDifference = Math.max(maxValueDifference, valueDifference);
    if (boundaryDifference <= COMPARISON_TOLERANCE) exactBinCount += 1;
    if (actualBin.count === expectedBin.count) exactFrequencyCount += 1;
  }
  const countsSumActual = actual.reduce((sum, bin) => sum + bin.count, 0);
  const countsSumExpected = expected.reduce((sum, bin) => sum + bin.count, 0);
  const exact = actual.length === expected.length
    && exactBinCount === expected.length
    && exactFrequencyCount === expected.length
    && maxValueDifference <= COMPARISON_TOLERANCE;
  return {
    expectedCount: expected.length,
    actualCount: actual.length,
    comparedCount,
    exactBinCount,
    exactFrequencyCount,
    maxBoundaryDifference: comparedCount ? maxBoundaryDifference : null,
    maxValueDifference: comparedCount ? maxValueDifference : null,
    countsSumExpected,
    countsSumActual,
    status: exact ? '已通过' : '有差异',
  };
}

function buildStatisticsComparison(reference: ReferenceEvidence, product: ProductEvidence) {
  const fields = ['mean', 'median', 'standardDeviation', 'variance', 'skewness', 'kurtosis', 'coefficientOfVariation', 'meanStandardError', 'minimum', 'maximum', 'range'];
  return Object.fromEntries(fields.map((field) => [field, difference(product.productRun.statistics[field], reference.statistics[field])]));
}

function buildPercentileComparison(reference: ReferenceEvidence, product: ProductEvidence) {
  return Object.fromEntries(reference.percentiles.map(({ level, value }) => [
    `p${level}`,
    difference(product.productRun.percentiles[`p${level}`], value),
  ]));
}

function buildProductSelfConsistency(product: ProductEvidence, requestedBins: number) {
  const values = (product.productRun.trialValues ?? []).filter(Number.isFinite);
  const views = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'] as const;
  if (!values.length || !product.productRun.histogram.length) {
    return {
      status: '不可判定' as const,
      diagnostic: '缺少产品真实 trialValues 或 histogram，不能验证产品分箱自洽性。',
      comparisons: Object.fromEntries(views.map((view) => [view, null])),
    };
  }
  const actualByView = Object.fromEntries(views.map((view) => [view, displayBins(product.productRun.histogram, view)]));
  const expectedByView = Object.fromEntries(views.map((view) => [view, buildDistributionView(values, view, requestedBins)]));
  const comparisons = Object.fromEntries(views.map((view) => [view, compareBins(actualByView[view]!, expectedByView[view]!)]));
  const allMatch = Object.values(comparisons).every((item) => item.status === '已通过');
  return {
    status: allMatch ? '已通过' as const : '有差异' as const,
    diagnostic: allMatch
      ? '产品 histogram 可由同一 productRun.trialValues 按当前分箱合同零差异重建。'
      : '产品 histogram 与同一 productRun.trialValues 重建结果不一致。',
    comparisons,
  };
}

type ProductChartView = 'frequency' | 'probability' | 'cumulative' | 'reverse-cumulative';

type ProductSvgSnapshot = {
  view: ProductChartView;
  path: string;
  sha256: string;
  rootAttributes: Record<string, string>;
  elementCounts: { rect: number; polyline: number; path: number; text: number };
  data: {
    totalTrials: number;
    displayedTrials: number;
    belowRangeCount: number;
    aboveRangeCount: number;
    binCount: number;
    bins: Array<{
      index: number;
      minimum: number;
      maximum: number;
      count: number;
      value: number;
      cumulativeProbability: number;
      reverseCumulativeProbability: number;
    }>;
  };
};

export type ProductSvgEvidence = {
  schemaVersion: '1.0.0';
  evidenceType: 'cell-phone-product-svg-snapshot';
  generatedAt: string;
  manifestPath: string;
  sourceTrialStream: 'productRun.trialValues';
  lineage: {
    runId: string;
    modelHash: string;
    resultVersion: string;
    engineVersion: string;
    seed: number;
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
  };
  snapshots: ProductSvgSnapshot[];
  rebuildCommand: string;
};

type ProductSvgSnapshotWithMarkup = ProductSvgSnapshot & { markup: string };

function xmlEscape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function svgNumber(value: number) {
  if (!Number.isFinite(value)) return '0';
  return Number(value.toFixed(9)).toString();
}

function chartViewLabel(view: ProductChartView) {
  return view === 'frequency'
    ? '频数'
    : view === 'probability'
      ? '概率'
      : view === 'cumulative'
        ? '累积'
        : '反向累积';
}

function chartAxisLabel(view: ProductChartView) {
  return view === 'frequency'
    ? '试验频数'
    : view === 'probability'
      ? '概率'
      : view === 'cumulative'
        ? 'P(X <= x)'
        : 'P(X >= x)';
}

function buildProductSvgSnapshot(product: ProductEvidence, view: ProductChartView, path: string): ProductSvgSnapshotWithMarkup | null {
  const values = (product.productRun.trialValues ?? []).filter(Number.isFinite);
  if (!values.length) return null;
  const mode = view === 'frequency'
    ? 'frequency'
    : view === 'probability'
      ? 'probability'
      : view;
  const display = buildDisplayDistributionView(values, mode, 18, 2.6);
  const bins = display.bins;
  const distributionMaximum = Math.max(1e-12, ...bins.map((bin) => Number.isFinite(bin.value) ? bin.value : 0));
  const distributionWidth = bins.length ? 535 / bins.length : 1;
  const rootAttributes = {
    'data-run-id': product.productRun.runId,
    'data-model-hash': product.productRun.modelHash,
    'data-result-version': product.productRun.resultVersion,
    'data-engine-version': product.productRun.engineVersion,
    'data-seed': String(product.input.seed),
    'data-requested-trials': String(product.input.trials),
    'data-completed-trials': String(product.productRun.completedTrials),
    'data-displayed-trials': String(display.displayedCount),
    'data-below-range': String(display.belowRangeCount),
    'data-above-range': String(display.aboveRangeCount),
    'data-view': view,
  };
  const serializedAttributes = Object.entries(rootAttributes)
    .map(([key, value]) => `${key}="${xmlEscape(value)}"`)
    .join(' ');
  const grid = '<path class="chart-gridline" d="M56 38 H610 M56 88 H610 M56 138 H610 M56 188 H610 M56 238 H610" />';
  const axis = '<path class="chart-axis" d="M56 26 V238 H615" />';
  const tail = `<text class="distribution-tail" x="58" y="18">显示范围 ${display.displayedCount} / ${display.totalCount} 次</text>`;
  let chartMarkup: string;
  let rectangleCount = 0;
  let polylineCount = 0;
  if (view === 'cumulative') {
    const initialProbability = display.totalCount ? display.belowRangeCount / display.totalCount : 0;
    const points = [
      `65,${svgNumber(235 - initialProbability * 190)}`,
      ...bins.map((bin, index) => `${svgNumber(65 + (index + 1) * distributionWidth)},${svgNumber(235 - (Number.isFinite(bin.value) ? bin.value : 0) * 190)}`),
    ].join(' ');
    chartMarkup = `<polyline class="distribution-line" points="${points}" />`;
    polylineCount = 1;
  } else if (view === 'reverse-cumulative') {
    const finalProbability = display.totalCount ? display.aboveRangeCount / display.totalCount : 0;
    const points = [
      ...bins.map((bin, index) => `${svgNumber(65 + index * distributionWidth)},${svgNumber(235 - (Number.isFinite(bin.value) ? bin.value : 0) * 190)}`),
      `${svgNumber(65 + bins.length * distributionWidth)},${svgNumber(235 - finalProbability * 190)}`,
    ].join(' ');
    chartMarkup = `<polyline class="distribution-line" points="${points}" />`;
    polylineCount = 1;
  } else {
    chartMarkup = bins.map((bin, index) => {
      const value = Number.isFinite(bin.value) ? bin.value : 0;
      const height = (value / distributionMaximum) * 190;
      rectangleCount += 1;
      return `<rect class="chart-bar" data-bin-index="${index}" data-minimum="${svgNumber(bin.minimum)}" data-maximum="${svgNumber(bin.maximum)}" data-count="${bin.count}" data-value="${svgNumber(value)}" x="${svgNumber(65 + index * distributionWidth)}" y="${svgNumber(235 - height)}" width="${svgNumber(Math.max(2, distributionWidth - 3))}" height="${svgNumber(height)}" />`;
    }).join('');
  }
  const axisTitle = xmlEscape(chartAxisLabel(view));
  const title = xmlEscape(`Crystal Ball 语义图形：${chartViewLabel(view)}`);
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 290" role="img" aria-label="${title}" ${serializedAttributes}><title>${title}</title>${grid}${axis}${tail}${chartMarkup}<text class="axis-title" x="292" y="278">${axisTitle}</text></svg>`;
  const binsData = bins.map((bin, index) => ({
    index,
    minimum: bin.minimum,
    maximum: bin.maximum,
    count: bin.count,
    value: bin.value,
    cumulativeProbability: bin.cumulativeProbability ?? 0,
    reverseCumulativeProbability: bin.reverseCumulativeProbability ?? 0,
  }));
  return {
    view,
    path: resolve(path),
    sha256: createHash('sha256').update(markup, 'utf8').digest('hex'),
    rootAttributes,
    elementCounts: { rect: rectangleCount, polyline: polylineCount, path: 2, text: 2 },
    data: {
      totalTrials: display.totalCount,
      displayedTrials: display.displayedCount,
      belowRangeCount: display.belowRangeCount,
      aboveRangeCount: display.aboveRangeCount,
      binCount: bins.length,
      bins: binsData,
    },
    markup,
  };
}

export function writeProductSvgEvidence(product: ProductEvidence, outputDirectory = productSvgDirectory, manifestPath = productSvgManifestPath): ProductSvgEvidence | null {
  const views: ProductChartView[] = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'];
  const snapshots = views
    .map((view) => buildProductSvgSnapshot(product, view, `${outputDirectory}/${view}.svg`))
    .filter((snapshot): snapshot is ProductSvgSnapshotWithMarkup => Boolean(snapshot));
  if (!snapshots.length) return null;
  mkdirSync(resolve(outputDirectory), { recursive: true });
  for (const snapshot of snapshots) writeFileSync(snapshot.path, snapshot.markup, 'utf8');
  const evidence: ProductSvgEvidence = {
    schemaVersion: '1.0.0',
    evidenceType: 'cell-phone-product-svg-snapshot',
    generatedAt: new Date().toISOString(),
    manifestPath: resolve(manifestPath),
    sourceTrialStream: 'productRun.trialValues',
    lineage: {
      runId: product.productRun.runId,
      modelHash: product.productRun.modelHash,
      resultVersion: product.productRun.resultVersion,
      engineVersion: product.productRun.engineVersion,
      seed: product.input.seed,
      requestedTrials: product.input.trials,
      completedTrials: product.productRun.completedTrials,
      calculationErrors: product.productRun.calculationErrors,
    },
    snapshots: snapshots.map((snapshot) => ({
      view: snapshot.view,
      path: snapshot.path,
      sha256: snapshot.sha256,
      rootAttributes: snapshot.rootAttributes,
      elementCounts: snapshot.elementCounts,
      data: snapshot.data,
    })),
    rebuildCommand: 'pnpm exec tsx scripts/compare-cell-phone-product.ts --accept-visible-parameter-candidate && pnpm run compare:cell-phone-gfx',
  };
  writeFileSync(resolve(manifestPath), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  return evidence;
}

export function buildCellPhoneGfxEvidence(reference: ReferenceEvidence, product: ProductEvidence, productSvgEvidence: ProductSvgEvidence | null = null) {
  validateProductRunLineage(product);
  const views = ['frequency', 'probability', 'cumulative', 'reverse-cumulative'] as const;
  const actualByView = Object.fromEntries(views.map((view) => [view, displayBins(product.productRun.histogram, view)]));
  const expectedByView = Object.fromEntries(views.map((view) => [view, buildDistributionView(reference.trialValues, view, 18)]));
  const binComparisons = Object.fromEntries(views.map((view) => [view, compareBins(actualByView[view]!, expectedByView[view]!)]));
  const statistics = buildStatisticsComparison(reference, product);
  const percentiles = buildPercentileComparison(reference, product);
  const allStatisticsMatch = Object.values(statistics).every((item) => item.withinTolerance);
  const allPercentilesMatch = Object.values(percentiles).every((item) => item.withinTolerance);
  const allBinsMatch = Object.values(binComparisons).every((item) => item.status === '已通过');
  const productSelfConsistency = buildProductSelfConsistency(product, 18);
  const oracleSequence = product.diagnostics?.oracleSequence;
  const oracleStreamAligned = Boolean(oracleSequence
    && oracleSequence.comparedCount > 0
    && oracleSequence.exactMatchCount === oracleSequence.comparedCount
    && oracleSequence.maxAbsoluteDifference === 0);

  return {
    schemaVersion: '1.0.0',
    evidenceType: 'cell-phone-gfx-structured-comparison',
    generatedAt: new Date().toISOString(),
    status: product.status,
    differenceCategory: product.differenceCategory,
    input: {
      oracleEvidenceId: reference.evidenceId,
      oracleWorkbookSha256: reference.source.workbookSha256,
      forecastReference: reference.forecast.reference,
      trials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
      percentileDirection: reference.percentileDirection,
      requestedBins: 18,
      comparisonTolerance: COMPARISON_TOLERANCE,
    },
    lineage: {
      reference: {
        evidence: resolve(referencePath),
        crystalBallVersion: reference.source.crystalBallVersion,
        workbookReadOnly: reference.source.workbookReadOnly,
        workbookMacrosDisabled: reference.source.workbookMacrosDisabled,
        externalLinksUpdated: reference.source.externalLinksUpdated,
      },
      product: {
        evidence: resolve(productPath),
        runId: product.productRun.runId,
        modelHash: product.productRun.modelHash,
        engineVersion: product.productRun.engineVersion,
        resultVersion: product.productRun.resultVersion,
        completedTrials: product.productRun.completedTrials,
        calculationErrors: product.productRun.calculationErrors,
      },
    },
    streamAlignment: {
      status: oracleStreamAligned ? '已对齐' : '未对齐',
      oracleSequence: oracleSequence ?? null,
      interpretation: oracleStreamAligned
        ? 'Oracle 与产品逐试验序列已对齐，可继续解释跨流图形差异。'
        : 'Oracle 与产品逐试验序列尚未对齐；跨流分箱/曲线差异不能单独归因于 BIN 或 RENDER。',
    },
    productSelfConsistency,
    comparisons: [
      {
        comparisonId: 'EX-CELL-PHONE-GFX-001-BINS',
        functionId: 'GFX-001',
        view: 'Frequency / Probability / Chart Bins',
        expectedEvidenceLevel: '由 Oracle 逐次试验值派生；官方 Chart Bins 尚未直接采集',
        actualEvidenceLevel: '本产品真实运行 histogram',
        expected: { bins: expectedByView.probability },
        actual: { bins: actualByView.probability },
        metrics: binComparisons.probability,
        status: binComparisons.probability.status,
        rootCauses: ['ALG/STAT', 'BIN'],
        interpretation: '当前 Oracle/产品试验序列未对齐，跨流分箱差异不可归因于 BIN；产品自身分箱自洽性见 productSelfConsistency。',
        nextAction: '取得同一次 Oracle 运行的官方 Chart Bins 或 SVG 结构，并先完成逐试验输入对齐，再确认分箱口径。',
      },
      {
        comparisonId: 'EX-CELL-PHONE-GFX-001-CUMULATIVE',
        functionId: 'GFX-002',
        view: 'Cumulative / Reverse Cumulative',
        expectedEvidenceLevel: '由 Oracle 逐次试验值派生；官方 SVG 点列尚未直接采集',
        actualEvidenceLevel: '本产品真实运行 histogram 的累积字段',
        expected: { cumulative: expectedByView.cumulative, reverseCumulative: expectedByView['reverse-cumulative'] },
        actual: { cumulative: actualByView.cumulative, reverseCumulative: actualByView['reverse-cumulative'] },
        metrics: { cumulative: binComparisons.cumulative, reverseCumulative: binComparisons['reverse-cumulative'] },
        status: binComparisons.cumulative.status === '已通过' && binComparisons['reverse-cumulative'].status === '已通过' ? '已通过' : '有差异',
        rootCauses: ['ALG/STAT', 'DIR', 'BIN'],
        interpretation: '当前跨流曲线差异受逐试验序列未对齐影响，不能单独判定 DIR/BIN；产品自身方向合同仍由 self-consistency 与单元测试覆盖。',
        nextAction: '在同一输入下采集 Oracle 正向/反向曲线点列、端点和游标读数，并先完成逐试验输入对齐。',
      },
      {
        comparisonId: 'EX-CELL-PHONE-GFX-003-STATISTICS',
        functionId: 'GFX-003',
        view: 'Statistics / Percentiles',
        expectedEvidenceLevel: 'Oracle Statistics/Percentiles 官方结构化统计',
        actualEvidenceLevel: '本产品真实运行 statistics/percentiles',
        expected: { statistics: reference.statistics, percentiles: Object.fromEntries(reference.percentiles.map((item) => [`p${item.level}`, item.value])) },
        actual: { statistics: product.productRun.statistics, percentiles: product.productRun.percentiles },
        metrics: { statistics, percentiles },
        status: allStatisticsMatch && allPercentilesMatch ? '已通过' : '有差异',
        rootCauses: ['ALG/STAT', 'DIR'],
        interpretation: 'Statistics/Percentiles 的跨流数值差异仍受 Oracle 抽样序列差异影响；当前不能据此判定产品统计实现错误。',
        nextAction: '取得 Oracle 与产品各两次固定输入结果，逐字段核对样本口径、百分位方向、精度和错误标记。',
      },
    ],
    rendering: {
      status: '待复验',
      referenceChartBinsCaptured: false,
      referenceSvgCaptured: false,
      productSvgSnapshotCaptured: Boolean(productSvgEvidence),
      productSvgSnapshot: productSvgEvidence ? {
        manifestPath: productSvgEvidence.manifestPath,
        sourceTrialStream: productSvgEvidence.sourceTrialStream,
        lineage: productSvgEvidence.lineage,
        snapshots: productSvgEvidence.snapshots.map((snapshot) => ({
          view: snapshot.view,
          path: snapshot.path,
          sha256: snapshot.sha256,
          elementCounts: snapshot.elementCounts,
          data: snapshot.data,
        })),
      } : null,
      derivedDataComparisonComplete: oracleStreamAligned && allBinsMatch && allStatisticsMatch && allPercentilesMatch,
      productSelfConsistencyComplete: productSelfConsistency.status === '已通过',
      diagnostic: productSvgEvidence
        ? '产品 SVG 已由当前真实运行 trialValues 生成并绑定谱系；产品自身分箱可重建，但 Oracle 官方 Chart Bins/SVG 和逐试验序列仍未对齐，产品侧快照不能替代 Oracle 参考证据。'
        : '当前已完成产品自身分箱自洽检查；Oracle 逐试验序列、官方 Chart Bins/SVG 和同配置图形证据仍缺失，不能宣称图形语义已通过。',
    },
    safety: {
      workbookReadOnly: true,
      macrosExecuted: false,
      workbookWritten: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    },
  };
}

function validateProductRunLineage(product: ProductEvidence): void {
  const run = product.productRun;
  if (!/^run-[0-9a-f]+-[0-9a-z]{4}$/i.test(run.runId)
    || !/^fnv1a64:[0-9a-f]{16}$/i.test(run.modelHash)
    || run.resultVersion !== '1.1.0'
    || run.engineVersion !== '0.2.0'
    || run.runConfiguration.requestedTrials !== product.input.trials
    || run.runConfiguration.seed !== product.input.seed
    || run.runConfiguration.samplingMethod !== product.input.samplingMethod
    || run.runConfiguration.percentileDirection !== 'below'
    || run.completedTrials !== run.runConfiguration.requestedTrials
    || run.calculationErrors !== 0
    || !Array.isArray(run.trialIndexes)
    || run.trialIndexes.length !== (run.trialValues?.length ?? -1)
    || run.trialIndexes.some((index, position) => !Number.isSafeInteger(index)
      || index < 0
      || index >= run.completedTrials
      || (position > 0 && index <= run.trialIndexes[position - 1]!))) {
    throw new Error('Cell Phone 产品图形证据的运行谱系、配置、完成状态或全局 trialIndexes 无效。');
  }
}

function main() {
  const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as ReferenceEvidence;
  const product = JSON.parse(readFileSync(productPath, 'utf8')) as ProductEvidence;
  const outputPath = argumentValue('--output', defaultOutputPath);
  const productSvgEvidence = writeProductSvgEvidence(product);
  const evidence = buildCellPhoneGfxEvidence(reference, product, productSvgEvidence);
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, renderingStatus: evidence.rendering.status })}\n`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === resolve(fileURLToPath(import.meta.url))) main();
