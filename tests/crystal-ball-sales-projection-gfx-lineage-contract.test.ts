import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSalesProjectionComparisonEvidence } from '../scripts/compare-example-product';
import {
  buildDisplayDistributionView,
  percentileForDirection,
  probabilityAtValue,
  summarize,
} from '../src/engine/statistics';

type SalesProjectionReference = {
  evidenceId: string;
  source: {
    workbookPath: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
  statistics: Record<string, number | string>;
  percentileDirection: 'below' | 'above';
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  execution: { completedTrials: number };
  chart?: unknown;
  bins?: unknown;
  svg?: unknown;
};

type InputInvestigation = {
  status: string;
  unresolvedSamplingContract: {
    correlation: { status: string };
    randomNumberGeneration: { status: string };
    perTrialValues: { status: string };
  };
  productReplayMaterial: {
    status: string;
    missing: string[];
    prohibition: string;
  };
};

type ChartGate = {
  records: Array<{
    referenceId: string;
    productDerivedEvidenceAllowed: boolean;
    oracleChartEvidence: {
      status: string;
      missing: string[];
      productDerivedBinsMustNotBeLabeledOracle: boolean;
      productSvgMustNotBeLabeledOracle: boolean;
    };
  }>;
};

type ComparisonManifest = {
  records: Array<{
    recordId: string;
    status: string;
    productRun?: unknown;
    comparisons: Array<{
      comparisonId: string;
      functionId: string;
      status: string;
      actual: string;
      openItems: string[];
    }>;
  }>;
};

const referencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const repeatPath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection-repeat.json', import.meta.url));
const investigationPath = fileURLToPath(new URL('../artifacts/sales-projection-input-contract-investigation.json', import.meta.url));
const chartGatePath = fileURLToPath(new URL('../artifacts/oracle-chart-trend-evidence-gate.json', import.meta.url));
const manifestPath = fileURLToPath(new URL('../artifacts/oracle-examples-comparison.json', import.meta.url));
const enabled = [referencePath, repeatPath, investigationPath, chartGatePath, manifestPath].every(existsSync);

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function expectClose(actual: number, expected: number, label: string) {
  expect(Math.abs(actual - expected), label)
    .toBeLessThanOrEqual(Math.max(1e-9, Math.abs(expected) * 1e-12));
}

describe('Sales Projection GFX-001~003 公开序列与谱系门禁', () => {
  it.skipIf(!enabled)('GFX-001 固定 2.6sigma 分箱边界、尾部和完整概率分母', () => {
    const reference = load<SalesProjectionReference>(referencePath);
    const repeated = load<SalesProjectionReference>(repeatPath);
    const first = buildDisplayDistributionView(reference.trialValues, 'probability', 18, 2.6);
    const second = buildDisplayDistributionView(repeated.trialValues, 'probability', 18, 2.6);

    expect(second).toEqual(first);
    expect(first).toMatchObject({
      totalCount: 1000,
      displayedCount: 993,
      belowRangeCount: 3,
      aboveRangeCount: 4,
      standardDeviations: 2.6,
    });
    expectClose(first.minimum, 15_544_285.375103105, '[GFX-001] minimum');
    expectClose(first.maximum, 24_403_233.399235945, '[GFX-001] maximum');
    expect(first.bins).toHaveLength(18);
    expect(first.bins.map((bin) => bin.count)).toEqual([
      6, 8, 17, 36, 50, 79, 93, 116, 109, 98, 112, 69, 73, 49, 35, 24, 12, 7,
    ]);
    expect(first.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(first.displayedCount);
    expect(first.bins.reduce((sum, bin) => sum + (bin.probability ?? 0), 0))
      .toBeCloseTo(first.displayedCount / first.totalCount, 12);
    expect(first.bins[0]?.cumulativeCount).toBe(first.belowRangeCount + first.bins[0]!.count);
    expect(first.bins.at(-1)?.cumulativeCount).toBe(first.totalCount - first.aboveRangeCount);
    expect(first.bins[0]?.minimum).toBe(first.minimum);
    expect(first.bins.at(-1)?.maximum).toBe(first.maximum);
    for (let index = 1; index < first.bins.length; index += 1) {
      expect(first.bins[index]?.minimum).toBe(first.bins[index - 1]?.maximum);
    }
  });

  it.skipIf(!enabled)('GFX-002 固定正反向累积的闭尾方向、端点和逐箱互补关系', () => {
    const reference = load<SalesProjectionReference>(referencePath);
    const cumulative = buildDisplayDistributionView(reference.trialValues, 'cumulative', 18, 2.6);
    const reverse = buildDisplayDistributionView(reference.trialValues, 'reverse-cumulative', 18, 2.6);

    expect(cumulative.bins.map((bin) => bin.value)).toEqual([
      0.009, 0.017, 0.034, 0.07, 0.12, 0.199, 0.292, 0.408, 0.517,
      0.615, 0.727, 0.796, 0.869, 0.918, 0.953, 0.977, 0.989, 0.996,
    ]);
    expect(reverse.bins.map((bin) => bin.value)).toEqual([
      0.997, 0.991, 0.983, 0.966, 0.93, 0.88, 0.801, 0.708, 0.592,
      0.483, 0.385, 0.273, 0.204, 0.131, 0.082, 0.047, 0.023, 0.011,
    ]);
    for (let index = 1; index < cumulative.bins.length; index += 1) {
      expect(cumulative.bins[index]!.value).toBeGreaterThanOrEqual(cumulative.bins[index - 1]!.value);
      expect(reverse.bins[index]!.value).toBeLessThanOrEqual(reverse.bins[index - 1]!.value);
    }
    cumulative.bins.forEach((bin, index) => {
      expect(bin.value + reverse.bins[index]!.value)
        .toBeCloseTo(1 + (bin.probability ?? 0), 12);
    });
    expect(probabilityAtValue(reference.trialValues, cumulative.minimum, 'below')).toBe(0.003);
    expect(probabilityAtValue(reference.trialValues, cumulative.minimum, 'above')).toBe(0.997);
    expect(cumulative.bins.at(-1)?.value).toBe(0.996);
    expect(reverse.bins.at(-1)?.value).toBe(0.011);
  });

  it.skipIf(!enabled)('GFX-003 绑定同一公开试验序列的 Statistics、Percentiles 与 Above/Below 镜像', () => {
    const reference = load<SalesProjectionReference>(referencePath);
    const statistics = summarize(reference.trialValues);
    const sorted = [...reference.trialValues].sort((left, right) => left - right);

    expect(statistics.count).toBe(reference.execution.completedTrials);
    for (const field of [
      'mean', 'median', 'variance', 'standardDeviation', 'skewness', 'kurtosis',
      'coefficientOfVariation', 'range', 'meanStandardError', 'minimum', 'maximum',
    ] as const) {
      expectClose(statistics[field]!, Number(reference.statistics[field]), `[GFX-003] ${field}`);
    }
    expect(statistics.mode).toBeUndefined();
    expect(reference.statistics.mode).toBe('#NUM!');
    for (const item of reference.percentiles) {
      expectClose(
        percentileForDirection(sorted, item.level / 100, reference.percentileDirection),
        item.value,
        `[GFX-003] below P${item.level}`,
      );
      expect(percentileForDirection(sorted, item.level / 100, 'above'))
        .toBe(percentileForDirection(sorted, 1 - item.level / 100, 'below'));
    }
    const p50 = reference.percentiles.find((item) => item.level === 50)!.value;
    expect(p50).toBe(sorted[499]);
    expect(Number(reference.statistics.median)).toBe((sorted[499] + sorted[500]) / 2);
  });

  it.skipIf(!enabled)('自主产品基线具有真实 runId，但 CORR/RNG 未知时 native 图形清单仍不得通过', () => {
    const reference = load<SalesProjectionReference>(referencePath);
    const investigation = load<InputInvestigation>(investigationPath);
    const chartGate = load<ChartGate>(chartGatePath);
    const manifest = load<ComparisonManifest>(manifestPath);
    const comparison = buildSalesProjectionComparisonEvidence(referencePath);
    const chartRecord = chartGate.records.find((item) => item.referenceId === reference.evidenceId);
    const manifestRecord = manifest.records.find((item) => item.recordId === 'EX-SALES-PROJECTION-GFX-002');

    expect(comparison).toMatchObject({
      status: '有差异',
      differenceCategory: 'RNG',
      differenceCategories: ['RNG', 'CORR'],
      oracleReference: {
        evidenceId: reference.evidenceId,
        forecastReference: reference.forecast.reference,
        trials: reference.runConfiguration.trials,
        seed: reference.runConfiguration.seed,
        samplingMethod: reference.runConfiguration.samplingMethod,
        trialValuesCount: reference.trialValues.length,
      },
      productRun: {
        status: 'completed', runId: 'run-821a50c4d9f9d60f-0003', repeatRunId: 'run-821a4dc4d9f9d0f6-0004',
        modelHash: 'fnv1a64:0e3a9f53a1c4f5d8', resultVersion: '1.1.0', engineVersion: '0.2.0',
        completedTrials: 1000, calculationErrors: 0,
      },
      contracts: {
        visibleFormulaReplay: { status: 'ready', exactMatchCount: 1000, replayedTrialCount: 1000 },
        correlation: { status: 'blocked-public-api-noncoefficient-values', coefficientParity: false },
        autonomousRng: { status: 'independent-product-baseline', oracleParity: false, oracleRuntimeDependency: false },
      },
    });
    expect(comparison.productRun.privateDataPolicy).toContain('不读取或解释 CB_DATA_');
    expect(investigation).toMatchObject({
      status: 'blocked',
      unresolvedSamplingContract: {
        correlation: { status: 'unresolved' },
        randomNumberGeneration: { status: 'unresolved' },
        perTrialValues: { status: 'unavailable-through-attempted-public-GetAssumData' },
      },
      productReplayMaterial: { status: 'not-executable' },
    });
    expect(investigation.productReplayMaterial.missing).toEqual(expect.arrayContaining([
      'D4:D15 逐试验数据流',
      '相关系数/分组/顺序合同',
      'Oracle 随机数生成器与分布抽样合同',
    ]));
    expect(investigation.productReplayMaterial.prohibition).toContain('不得创建产品运行');
    expect(reference.chart).toBeUndefined();
    expect(reference.bins).toBeUndefined();
    expect(reference.svg).toBeUndefined();
    expect(chartRecord).toMatchObject({
      productDerivedEvidenceAllowed: true,
      oracleChartEvidence: {
        status: 'available',
        missing: [],
        productDerivedBinsMustNotBeLabeledOracle: true,
        productSvgMustNotBeLabeledOracle: true,
      },
    });
    expect(manifestRecord?.status).not.toBe('已通过');
    expect(manifestRecord?.comparisons.map((item) => item.comparisonId)).toEqual([
      'EX-SALES-PROJECTION-GFX-001-FREQUENCY',
      'EX-SALES-PROJECTION-GFX-002-CUMULATIVE',
      'EX-SALES-PROJECTION-GFX-002-REVERSE',
      'EX-SALES-PROJECTION-GFX-003-STATISTICS',
      'EX-SALES-PROJECTION-GFX-003-PERCENTILES',
    ]);
    for (const item of manifestRecord?.comparisons ?? []) {
      expect(item.status, item.comparisonId).not.toBe('已通过');
      expect([item.actual, ...item.openItems].join('\n').length, item.comparisonId).toBeGreaterThan(0);
    }
  });
});
