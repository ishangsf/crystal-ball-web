import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildDisplayDistributionView,
  percentileForDirection,
  summarize,
} from '../src/engine/statistics';

const referencePath = 'artifacts/crystal-ball-reference-sales-projection.json';
const outputPath = 'artifacts/sales-projection-output-sequence-gfx-evidence.json';
const snapshotDirectory = 'artifacts/sales-projection-output-sequence-charts';
const requestedBins = 18;
const standardDeviations = 2.6;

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
  forecast: { reference: string; name: string; units?: string };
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
};

type View = 'frequency' | 'probability' | 'cumulative' | 'reverse-cumulative';

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function numberText(value: number) {
  requireCondition(Number.isFinite(value), '图形证据不能序列化非有限数值。');
  return Number(value.toFixed(9)).toString();
}

function escapeXml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function tolerance(expected: number) {
  return Math.max(1e-9, Math.abs(expected) * 1e-12);
}

function compare(actual: number | undefined, expected: number) {
  const difference = typeof actual === 'number' ? actual - expected : null;
  const allowedDifference = tolerance(expected);
  return {
    actual: actual ?? null,
    expected,
    difference,
    tolerance: allowedDifference,
    matched: difference !== null && Math.abs(difference) <= allowedDifference,
  };
}

function viewLabel(view: View) {
  if (view === 'frequency') return '频数';
  if (view === 'probability') return '概率';
  if (view === 'cumulative') return '累积 P(X≤x)';
  return '反向累积 P(X≥x)';
}

function buildSnapshot(reference: ReferenceEvidence, view: View) {
  const display = buildDisplayDistributionView(reference.trialValues, view, requestedBins, standardDeviations);
  requireCondition(display.bins.length === requestedBins, `${view} 视图没有生成 ${requestedBins} 个分箱。`);
  requireCondition(display.totalCount === reference.trialValues.length, `${view} 视图的完整试验分母不一致。`);
  requireCondition(display.displayedCount + display.belowRangeCount + display.aboveRangeCount === display.totalCount, `${view} 视图的显示范围计数不守恒。`);
  requireCondition(display.bins.every((bin) => [
    bin.minimum,
    bin.maximum,
    bin.width,
    bin.count,
    bin.value,
    bin.probability,
    bin.density,
    bin.cumulativeProbability,
    bin.reverseCumulativeProbability,
  ].every((value) => value === undefined || Number.isFinite(value))), `${view} 视图包含非有限字段。`);

  const monotonic = view === 'cumulative'
    ? display.bins.every((bin, index) => index === 0 || bin.value >= display.bins[index - 1]!.value)
    : view === 'reverse-cumulative'
      ? display.bins.every((bin, index) => index === 0 || bin.value <= display.bins[index - 1]!.value)
      : true;
  requireCondition(monotonic, `${view} 曲线方向不符合定义。`);
  const complementMaximumDifference = Math.max(...display.bins.map((bin) => Math.abs(
    (bin.cumulativeProbability ?? 0) + (bin.reverseCumulativeProbability ?? 0) - 1 - (bin.probability ?? 0),
  )));
  requireCondition(complementMaximumDifference <= 1e-12, `${view} 的正反向累计互补合同不成立。`);

  const maximumValue = Math.max(1e-12, ...display.bins.map((bin) => bin.value));
  const plotWidth = 535 / display.bins.length;
  let geometry: string;
  let rectCount = 0;
  let polylineCount = 0;
  if (view === 'cumulative') {
    const initial = display.belowRangeCount / display.totalCount;
    const points = [
      `65,${numberText(235 - initial * 190)}`,
      ...display.bins.map((bin, index) => `${numberText(65 + (index + 1) * plotWidth)},${numberText(235 - bin.value * 190)}`),
    ].join(' ');
    geometry = `<polyline class="distribution-line" points="${points}" />`;
    polylineCount = 1;
  } else if (view === 'reverse-cumulative') {
    const terminal = display.aboveRangeCount / display.totalCount;
    const points = [
      ...display.bins.map((bin, index) => `${numberText(65 + index * plotWidth)},${numberText(235 - bin.value * 190)}`),
      `${numberText(65 + display.bins.length * plotWidth)},${numberText(235 - terminal * 190)}`,
    ].join(' ');
    geometry = `<polyline class="distribution-line" points="${points}" />`;
    polylineCount = 1;
  } else {
    geometry = display.bins.map((bin, index) => {
      const height = bin.value / maximumValue * 190;
      rectCount += 1;
      return `<rect class="chart-bar" data-bin-index="${index}" data-minimum="${numberText(bin.minimum)}" data-maximum="${numberText(bin.maximum)}" data-count="${bin.count}" data-value="${numberText(bin.value)}" x="${numberText(65 + index * plotWidth)}" y="${numberText(235 - height)}" width="${numberText(Math.max(2, plotWidth - 3))}" height="${numberText(height)}" />`;
    }).join('');
  }

  const relativePath = `${snapshotDirectory}/${view}.svg`;
  const rootAttributes = {
    'data-evidence-source': 'oracle-reference-forecast-trial-values',
    'data-evidence-provenance': 'product-derived',
    'data-oracle-evidence-id': reference.evidenceId,
    'data-oracle-chart-bins-golden': 'missing',
    'data-oracle-svg-golden': 'missing',
    'data-product-model-replay': 'false',
    'data-seed': String(reference.runConfiguration.seed),
    'data-requested-trials': String(reference.runConfiguration.trials),
    'data-completed-trials': String(reference.trialValues.length),
    'data-displayed-trials': String(display.displayedCount),
    'data-below-range': String(display.belowRangeCount),
    'data-above-range': String(display.aboveRangeCount),
    'data-view': view,
  };
  const serializedAttributes = Object.entries(rootAttributes).map(([key, value]) => `${key}="${escapeXml(value)}"`).join(' ');
  const title = `Sales Projection 官方 Forecast 输出序列的${viewLabel(view)}语义快照`;
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 290" role="img" aria-label="${escapeXml(title)}" ${serializedAttributes}><title>${escapeXml(title)}</title><path class="chart-gridline" d="M56 38 H610 M56 88 H610 M56 138 H610 M56 188 H610 M56 238 H610" /><path class="chart-axis" d="M56 26 V238 H615" /><text class="distribution-tail" x="58" y="18">显示范围 ${display.displayedCount} / ${display.totalCount} 次</text>${geometry}<text class="axis-title" x="292" y="278">${escapeXml(viewLabel(view))}</text></svg>`;
  mkdirSync(snapshotDirectory, { recursive: true });
  writeFileSync(relativePath, markup, 'utf8');

  return {
    view,
    path: resolve(relativePath),
    sha256: createHash('sha256').update(markup, 'utf8').digest('hex'),
    rootAttributes,
    elementCounts: { rect: rectCount, polyline: polylineCount, path: 2, text: 2 },
    display: {
      totalCount: display.totalCount,
      displayedCount: display.displayedCount,
      belowRangeCount: display.belowRangeCount,
      aboveRangeCount: display.aboveRangeCount,
      minimum: display.minimum,
      maximum: display.maximum,
      requestedBins,
      actualBins: display.bins.length,
    },
    directionContract: {
      monotonic,
      complementMaximumDifference,
      initialValue: view === 'cumulative'
        ? display.belowRangeCount / display.totalCount
        : view === 'reverse-cumulative'
          ? display.bins[0]!.value
          : null,
      terminalValue: view === 'cumulative'
        ? display.bins.at(-1)!.value
        : view === 'reverse-cumulative'
          ? display.aboveRangeCount / display.totalCount
          : null,
    },
    bins: display.bins.map((bin, index) => ({ index, ...bin })),
  };
}

function main() {
  const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as ReferenceEvidence;
  requireCondition(reference.trialValues.length === reference.runConfiguration.trials, 'Sales Projection 参考试验序列长度与运行配置不一致。');
  requireCondition(reference.trialValues.every(Number.isFinite), 'Sales Projection 参考试验序列包含非有限值。');

  const statistics = summarize(reference.trialValues);
  const statisticFields = [
    'mean',
    'median',
    'standardDeviation',
    'variance',
    'skewness',
    'kurtosis',
    'coefficientOfVariation',
    'minimum',
    'maximum',
    'range',
    'meanStandardError',
  ] as const;
  const statisticComparisons = Object.fromEntries(statisticFields.map((field) => [
    field,
    compare(statistics[field], Number(reference.statistics[field])),
  ]));
  const sorted = [...reference.trialValues].sort((left, right) => left - right);
  const percentileComparisons = Object.fromEntries(reference.percentiles.map(({ level, value }) => [
    `p${level}`,
    compare(percentileForDirection(sorted, level / 100, reference.percentileDirection), value),
  ]));
  requireCondition(Object.values(statisticComparisons).every((item) => item.matched), 'Sales Projection Statistics 口径与公开参考不一致。');
  requireCondition(Object.values(percentileComparisons).every((item) => item.matched), 'Sales Projection Percentiles 口径与公开参考不一致。');

  const snapshots = (['frequency', 'probability', 'cumulative', 'reverse-cumulative'] as const)
    .map((view) => buildSnapshot(reference, view));
  const evidence = {
    schemaVersion: '1.0.0',
    evidenceType: 'sales-projection-oracle-forecast-output-sequence-gfx-semantics',
    generatedAt: new Date().toISOString(),
    status: 'passed-output-sequence-contract-not-oracle-chart-gold',
    source: {
      referenceEvidence: resolve(referencePath),
      evidenceId: reference.evidenceId,
      crystalBallVersion: reference.source.crystalBallVersion,
      workbookPath: reference.source.workbookPath,
      workbookSha256: reference.source.workbookSha256,
      forecast: reference.forecast,
      runConfiguration: reference.runConfiguration,
      percentileDirection: reference.percentileDirection,
      trialValueCount: reference.trialValues.length,
    },
    interpretation: {
      input: 'Oracle 公开 GetForeData Forecast 逐试验输出序列',
      operation: '使用本产品统计与图形数据函数解释同一输出序列',
      evidenceProvenance: 'product-derived',
      productModelReplay: false,
      productRunId: null,
      oracleChartBinsCaptured: false,
      oracleSvgCaptured: false,
      conclusion: '当前证据验证本产品对官方 Forecast 输出序列的 Statistics、Percentiles、显示范围、分箱及正反向累计语义；不证明产品已按 Oracle RNG/逐试验输入重算该模型，也不构成 Oracle Chart Bins 或 SVG 黄金。',
    },
    statistics: statisticComparisons,
    percentiles: percentileComparisons,
    snapshots,
    safety: {
      workbookReadOnly: reference.source.workbookReadOnly,
      macrosExecuted: false,
      workbookWritten: false,
      externalLinksUpdated: reference.source.externalLinksUpdated,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    },
    blockers: [
      'Sales Projection 假设逐试验输入、相关性和 Oracle RNG/抽样顺序合同未取得，不能生成同配置产品真实 runId。',
      'Oracle 官方 Chart Bins、图形结构和 SVG/快照未采集，当前 SVG 仅为产品对官方输出序列的语义快照。',
    ],
    rebuildCommand: 'pnpm exec tsx scripts/build-sales-projection-output-sequence-gfx-evidence.ts',
  };
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, snapshots: snapshots.map((item) => item.view) })}\n`);
}

main();
