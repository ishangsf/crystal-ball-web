import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const artifactPath = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));

type BrowserAcceptance = {
  recordId: string;
  capturedAt: string;
  url: string;
  model: string;
  targetForecast: string;
  runId: string;
  modelHash: string;
  engineVersion: string;
  resultVersion: string;
  runConfiguration: {
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
    seed: number;
    samplingMethod: string;
    percentileDirection: string;
    useSameRandomNumbers: boolean;
  };
  views: {
    rankCorrelation: { labels: string[]; values: number[]; axisTitle: string };
    contributionToVariance: { labels: string[]; values: number[]; sum: number; axisTitle: string };
    dataTable: { ariaLabel: string; columns: string[]; rowCountIncludingHeader: number; svgCount: number };
  };
  status: string;
  parityStatus: string;
  limitations: string[];
};

type OracleGate = {
  status: string;
  parityStatus?: string;
  oracleScenarioOutputEvidence?: { status: string };
  oraclePredictorOutputEvidence?: { status: string };
  productReplayPolicy?: { oracleParityAllowed: boolean };
  policy?: {
    oracleChartEvidenceRequired: boolean;
    productDerivedBinsAreNotOracleGold: boolean;
    productSvgIsNotOracleGold: boolean;
  };
  recordCount?: number;
  blockedCount?: number;
  records?: Array<{
    oracleChartEvidence?: { status: string; productDerivedBinsMustNotBeLabeledOracle: boolean };
  }>;
};

type ComparisonManifest = {
  statusEnum: string[];
  records: Array<{
    status: string;
    productRun?: { runId?: string; modelHash?: string } | null;
    comparisons: Array<{ functionId: string; status: string }>;
  }>;
};

function load<T>(name: string): T {
  return JSON.parse(readFileSync(artifactPath(name), 'utf8')) as T;
}

describe('ANA-002 浏览器验收与 Oracle 发布门禁', () => {
  it('浏览器验收记录包含完整的产品运行谱系和可复验视图数据', () => {
    const evidence = load<BrowserAcceptance>('ana002-browser-acceptance.json');

    expect(evidence).toMatchObject({
      recordId: 'ANA-002-BROWSER-001',
      url: expect.stringMatching(/^https?:\/\//),
      model: expect.any(String),
      targetForecast: expect.any(String),
      engineVersion: '0.2.0',
      resultVersion: '1.1.0',
      status: 'browser-verified',
      parityStatus: 'oracle-example-reference-pending',
    });
    expect(Number.isNaN(Date.parse(evidence.capturedAt))).toBe(false);
    expect(evidence.runId).toMatch(/^run-[0-9a-f]+-\d{4}$/);
    expect(evidence.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);

    expect(evidence.runConfiguration).toEqual({
      requestedTrials: 24,
      completedTrials: 24,
      calculationErrors: 0,
      seed: 999,
      samplingMethod: '蒙特卡洛',
      percentileDirection: 'above',
      useSameRandomNumbers: true,
    });

    const rank = evidence.views.rankCorrelation;
    const contribution = evidence.views.contributionToVariance;
    expect(rank.labels).toHaveLength(2);
    expect(rank.values).toHaveLength(rank.labels.length);
    expect(rank.values.every(Number.isFinite)).toBe(true);
    expect(contribution.labels).toEqual(rank.labels);
    expect(contribution.values).toHaveLength(rank.labels.length);
    expect(contribution.values.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)).toBe(true);
    expect(contribution.sum).toBeCloseTo(1, 10);
    expect(evidence.views.dataTable).toMatchObject({
      ariaLabel: '敏感性数据表',
      columns: ['假设', '等级相关', '方差贡献'],
      rowCountIncludingHeader: 3,
      svgCount: 0,
    });
  });

  it('浏览器通过只能证明产品自洽性，不能升级 Oracle 场景、Predictor 或 Chart 黄金状态', () => {
    const browser = load<BrowserAcceptance>('ana002-browser-acceptance.json');
    const scenario = load<OracleGate>('ana-003-oracle-example-evidence-gate.json');
    const predictor = load<OracleGate>('ana-005-oracle-predictor-evidence-gate.json');
    const chart = load<OracleGate>('oracle-chart-trend-evidence-gate.json');
    const manifest = load<ComparisonManifest>('oracle-examples-comparison.json');

    expect(browser.status).toBe('browser-verified');
    expect(browser.parityStatus).toBe('oracle-example-reference-pending');
    expect(browser.limitations).toEqual(expect.arrayContaining([
      expect.stringContaining('不代表已取得 Oracle Examples 逐试验黄金输入'),
      expect.stringContaining('仍需绑定至少一个 Oracle Examples'),
    ]));

    expect(scenario).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-scenario-output-golden-missing',
      oracleScenarioOutputEvidence: { status: 'blocked' },
      productReplayPolicy: { oracleParityAllowed: false },
    });
    expect(predictor).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-predictor-output-golden-missing',
      oraclePredictorOutputEvidence: { status: 'blocked' },
      productReplayPolicy: { oracleParityAllowed: false },
    });
    expect(chart).toMatchObject({
      status: '待复验',
      recordCount: 5,
      blockedCount: 0,
      policy: {
        oracleChartEvidenceRequired: true,
        productDerivedBinsAreNotOracleGold: true,
        productSvgIsNotOracleGold: true,
      },
    });
    expect(chart.records).toHaveLength(chart.recordCount);
    expect(chart.records?.filter((record) => record.oracleChartEvidence?.status === 'blocked')).toHaveLength(0);
    expect(chart.records?.filter((record) => record.oracleChartEvidence?.status === 'available')).toHaveLength(5);
    expect(chart.records?.every((record) => record.oracleChartEvidence?.productDerivedBinsMustNotBeLabeledOracle)).toBe(true);

    expect(manifest.statusEnum).toEqual(['未开始', '进行中', '有差异', '待复验', '已通过']);
    for (const record of manifest.records) {
      expect(record.status, '浏览器 smoke 通过不能将 Oracle 比较记录标为已通过').not.toBe('已通过');
      for (const comparison of record.comparisons) {
        if (/^(?:GFX|ANA)-/.test(comparison.functionId)) {
          expect(comparison.status, `${comparison.functionId} 仍受 Oracle 黄金门禁约束`).not.toBe('已通过');
        }
      }
    }

    const browserRunIsReferenced = manifest.records.some(
      (record) => record.productRun?.runId === browser.runId && record.productRun?.modelHash === browser.modelHash,
    );
    if (browserRunIsReferenced) {
      expect(manifest.records.filter((record) => record.productRun?.runId === browser.runId).every((record) => record.status !== '已通过')).toBe(true);
    }
  });
});
