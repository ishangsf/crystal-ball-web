import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const publicReferences = [
  {
    workbook: 'Cell Phone.xlsx',
    evidence: 'crystal-ball-reference-cell-phone.json',
    evidenceId: 'EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW',
    forecast: 'Model!D15',
  },
  {
    workbook: 'Sales Projection.xlsx',
    evidence: 'crystal-ball-reference-sales-projection.json',
    evidenceId: 'EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW',
    forecast: 'Model!F15',
  },
  {
    workbook: 'Return on Investment.xlsx',
    evidence: 'crystal-ball-reference-roi-irr.json',
    evidenceId: 'EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW',
    forecast: 'ROI Model!D15',
  },
  {
    workbook: 'Inventory System.xlsx',
    evidence: 'crystal-ball-reference-inventory-weeks.json',
    evidenceId: 'EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW',
    forecast: 'Model!P6',
  },
  {
    workbook: 'Critical Path.xlsx',
    evidence: 'crystal-ball-reference-critical-path-start-fs.json',
    evidenceId: 'EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW',
    forecast: 'Model!U4',
  },
] as const;

type ReferenceEvidence = {
  evidenceId: string;
  source: {
    workbookPath: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  forecast: { reference: string };
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
  };
  trialValues: number[];
  execution: { completedTrials: number };
};

type ManifestComparison = {
  comparisonId: string;
  functionId: string;
  status: string;
  actual: string;
  openItems: string[];
};

type ManifestRecord = {
  recordId: string;
  example: string;
  sourceExists: boolean;
  status: string;
  referenceRun: {
    status: string;
    evidenceId?: string;
    workbookSha256?: string;
    forecastReference?: string;
    trials?: number;
    seed?: number;
    samplingMethod?: string;
  };
  productRun?: {
    evidence?: string;
    status?: string;
    runId?: string;
    modelHash?: string;
    completedTrials?: number;
    calculationErrors?: number;
  } | null;
  comparisons: ManifestComparison[];
};

type ComparisonManifest = {
  statusEnum: string[];
  records: ManifestRecord[];
};

type ChartGateRecord = {
  referenceId: string;
  source: {
    workbookPath: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  forecast: string;
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
  };
  trialValuesCount: number;
  oracleChartEvidence: {
    status: string;
    missing: string[];
    productDerivedBinsMustNotBeLabeledOracle: boolean;
    productSvgMustNotBeLabeledOracle: boolean;
  };
};

type ChartGate = {
  status: string;
  recordCount: number;
  blockedCount: number;
  records: ChartGateRecord[];
};

type ProductComparison = {
  status: string;
  input: {
    oracleEvidenceId: string;
    oracleWorkbookSha256: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
  };
  productRun: {
    runId: string;
    modelHash: string;
    completedTrials: number;
    calculationErrors: number;
  };
};

const artifactPath = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));

function load<T>(name: string): T {
  return JSON.parse(readFileSync(artifactPath(name), 'utf8')) as T;
}

function expectReferenceIdentity(reference: (typeof publicReferences)[number], evidence: ReferenceEvidence) {
  expect(evidence.evidenceId).toBe(reference.evidenceId);
  expect(evidence.source.workbookPath).toBe(`${examplesRoot}\\${reference.workbook}`);
  expect(evidence.source.workbookReadOnly).toBe(true);
  expect(evidence.source.workbookMacrosDisabled).toBe(true);
  expect(evidence.source.externalLinksUpdated).toBe(false);
  expect(evidence.forecast.reference).toBe(reference.forecast);
  expect(evidence.runConfiguration).toMatchObject({
    trials: 1000,
    seed: 999,
    samplingMethod: 'monte-carlo',
    useSameRandomNumbers: true,
  });
  expect(evidence.execution.completedTrials).toBe(evidence.trialValues.length);
  expect(evidence.trialValues).toHaveLength(1000);
  expect(evidence.trialValues.every(Number.isFinite)).toBe(true);
}

describe('Oracle Examples 跨证据身份与发布门禁', () => {
  it('五份公开输出的输入身份同时贯穿参考、Chart gate 和 comparison manifest', () => {
    const manifest = load<ComparisonManifest>('oracle-examples-comparison.json');
    const chartGate = load<ChartGate>('oracle-chart-trend-evidence-gate.json');

    expect(chartGate).toMatchObject({ status: '待复验', recordCount: 5, blockedCount: 0 });
    expect(chartGate.records).toHaveLength(chartGate.recordCount);
    for (const reference of publicReferences) {
      const evidence = load<ReferenceEvidence>(reference.evidence);
      expectReferenceIdentity(reference, evidence);

      const chart = chartGate.records.find((record) => record.referenceId === reference.evidenceId);
      expect(chart, `[LINEAGE] Chart gate 缺少 ${reference.evidenceId}`).toBeDefined();
      if (!chart) continue;
      expect(chart.source).toEqual(evidence.source);
      expect(chart.forecast).toBe(evidence.forecast.reference);
      expect(chart.runConfiguration).toEqual(evidence.runConfiguration);
      expect(chart.trialValuesCount).toBe(evidence.trialValues.length);
      const available = true;
      expect(chart.oracleChartEvidence.status).toBe(available ? 'available' : 'blocked');
      expect(chart.oracleChartEvidence.missing).toEqual(available ? [] : [
        'Oracle Chart 配置或结构',
        'Oracle Chart Bins 逐箱数据',
        'Oracle 图形 SVG/快照',
      ]);
      expect(chart.oracleChartEvidence.productDerivedBinsMustNotBeLabeledOracle).toBe(true);
      expect(chart.oracleChartEvidence.productSvgMustNotBeLabeledOracle).toBe(true);

      const record = manifest.records.find((candidate) => candidate.example === reference.workbook);
      expect(record, `[LINEAGE] comparison manifest 缺少 ${reference.workbook}`).toBeDefined();
      if (!record) continue;
      expect(record.referenceRun).toMatchObject({
        status: 'captured',
        evidenceId: evidence.evidenceId,
        workbookSha256: evidence.source.workbookSha256,
        forecastReference: evidence.forecast.reference,
        trials: evidence.runConfiguration.trials,
        seed: evidence.runConfiguration.seed,
        samplingMethod: evidence.runConfiguration.samplingMethod,
      });

      if (!record.productRun?.evidence) continue;
      const product = load<ProductComparison>(record.productRun.evidence.replace(/^artifacts[\\/]/, ''));
      expect(product.status).toBe(record.productRun.status);
      expect(product.input).toMatchObject({
        oracleEvidenceId: evidence.evidenceId,
        oracleWorkbookSha256: evidence.source.workbookSha256,
        forecastReference: evidence.forecast.reference,
        trials: evidence.runConfiguration.trials,
        seed: evidence.runConfiguration.seed,
        samplingMethod: evidence.runConfiguration.samplingMethod,
      });
      expect(product.productRun).toMatchObject({
        runId: record.productRun.runId,
        modelHash: record.productRun.modelHash,
        completedTrials: record.productRun.completedTrials,
        calculationErrors: record.productRun.calculationErrors,
      });
    }
  });

  it('缺少 Oracle 输出或官方图形黄金时，任何产品自洽证据都不能升级为已通过', () => {
    const manifest = load<ComparisonManifest>('oracle-examples-comparison.json');
    const chartGate = load<ChartGate>('oracle-chart-trend-evidence-gate.json');
    const allowedStatuses = new Set(manifest.statusEnum);

    expect(manifest.statusEnum).toEqual(['未开始', '进行中', '有差异', '待复验', '已通过']);
    for (const record of manifest.records) {
      expect(allowedStatuses.has(record.status), `[STATUS] ${record.recordId}`).toBe(true);
      const hasReferenceOutput = record.referenceRun.status === 'captured';
      const hasProductRun = Boolean(record.productRun);
      const recordNarrative = record.comparisons.flatMap((comparison) => [comparison.actual, ...comparison.openItems]).join('\n');

      if (!hasReferenceOutput || !hasProductRun) {
        expect(record.status, `[GATE] ${record.recordId} 缺少参考输出或产品运行`).not.toBe('已通过');
        expect(record.comparisons.every((comparison) => comparison.status !== '已通过'), `[GATE] ${record.recordId} comparison`).toBe(true);
        expect(recordNarrative).toMatch(/未绑定|未运行|尚未|待复验|有差异|阻塞/);
      }
    }

    for (const chart of chartGate.records) {
      const record = manifest.records.find((candidate) => candidate.referenceRun.evidenceId === chart.referenceId);
      expect(record, `[GFX] manifest 缺少 ${chart.referenceId}`).toBeDefined();
      if (!record) continue;
      expect(record.status).not.toBe('已通过');
      for (const comparison of record.comparisons.filter((candidate) => /^GFX-00[1-5]$/.test(candidate.functionId))) {
        expect(comparison.status, `[GFX] ${record.recordId}:${comparison.comparisonId}`).not.toBe('已通过');
        expect([comparison.actual, ...comparison.openItems].join('\n')).toMatch(/未绑定|未完成|尚未|待复验|有差异|阻塞/);
      }
    }
  });

  it('Cell Phone 的产品图形自洽状态与 Oracle 差异状态分离', () => {
    const product = load<ProductComparison>('product-cell-phone-comparison.json');
    const selfConsistency = load<{
      status: string;
      oracleComparison: string;
      source: {
        kind: string;
        staticDemoData: boolean;
        privateOraclePayloadRead: boolean;
        productDerivedDataLabeledOracle: boolean;
      };
    }>('gfx-001-002-product-self-consistency.json');

    expect(product.status).toBe('有差异');
    expect(selfConsistency).toMatchObject({
      status: 'passed-not-oracle-gold',
      oracleComparison: 'not-run',
      source: {
        kind: 'runSimulation-to-SimulationResult',
        staticDemoData: false,
        privateOraclePayloadRead: false,
        productDerivedDataLabeledOracle: false,
      },
    });
    expect(product.productRun.runId).toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(product.productRun.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(product.productRun.completedTrials).toBe(product.input.trials);
    expect(product.productRun.calculationErrors).toBe(0);
  });
});
