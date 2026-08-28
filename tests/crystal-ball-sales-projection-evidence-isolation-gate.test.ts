import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type OfficialReference = {
  evidenceId: string;
  captureRole?: 'baseline' | 'repeat';
  repeatOf?: string | null;
  source: {
    workbookPath: string;
    workbookSha256: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
  };
  execution: { completedTrials: number };
  trialValues: number[];
  chart?: null;
  bins?: null;
  svg?: null;
};

type OutputSequenceEvidence = {
  status: string;
  source: {
    evidenceId: string;
    workbookPath: string;
    workbookSha256: string;
    trialValueCount: number;
  };
  interpretation: {
    input: string;
    productModelReplay: boolean;
    productRunId: string | null;
    oracleChartBinsCaptured: boolean;
    oracleSvgCaptured: boolean;
  };
  snapshots: Array<{
    view: string;
    path: string;
    rootAttributes: Record<string, string>;
  }>;
  blockers: string[];
};

function auditAutonomousProductBaseline(candidate: any, oracleValues: number[]): void {
  const run = candidate.productRun;
  if (candidate.status !== '有差异' || candidate.differenceCategory !== 'RNG'
    || JSON.stringify(candidate.differenceCategories) !== JSON.stringify(['RNG', 'CORR'])) throw new Error('自主基线差异分类不得升级。');
  if (run.status !== 'completed' || !/^run-/.test(run.runId) || !/^run-/.test(run.repeatRunId)
    || run.runId === run.repeatRunId || !/^fnv1a64:[0-9a-f]{16}$/.test(run.modelHash)) throw new Error('自主产品谱系无效。');
  if (run.requestedTrials !== 1000 || run.completedTrials !== 1000 || run.calculationErrors !== 0
    || run.seed !== 999 || run.samplingMethod !== 'monte-carlo' || run.useSameRandomNumbers !== true || run.percentileDirection !== 'below') throw new Error('自主产品运行配置无效。');
  if (!Array.isArray(run.trialIndexes) || run.trialIndexes.some((value: number, index: number) => value !== index)) throw new Error('trialIndexes 必须完整连续。');
  if (!Array.isArray(run.trialValues) || run.trialValues.length !== 1000 || !run.trialValues.every(Number.isFinite)) throw new Error('自主 F15 序列必须完整有限。');
  if (!run.trialValues.every((value: number, index: number) => Object.is(value, run.forecastSequence[index]))) throw new Error('F15 forecastSequence 映射错位。');
  const assumptions = Object.entries(run.assumptionSequences ?? {});
  if (assumptions.length !== 12 || assumptions.some(([, values]) => !Array.isArray(values) || values.length !== 1000 || !values.every(Number.isFinite))) throw new Error('12 个自主假设序列必须完整有限。');
  if (!run.repeat?.trialValuesIdentical || !run.repeat?.assumptionSequencesIdentical || !run.repeat?.statisticsIdentical || !run.repeat?.percentilesIdentical) throw new Error('重复自主运行必须逐值一致。');
  if (candidate.contracts.visibleFormulaReplay.status !== 'ready' || candidate.contracts.visibleFormulaReplay.exactMatchCount !== 1000
    || candidate.contracts.visibleFormulaReplay.replayedTrialCount !== 1000) throw new Error('可见公式必须 1000/1000 精确重放。');
  if (candidate.contracts.correlation.status !== 'blocked-public-api-noncoefficient-values' || candidate.contracts.correlation.coefficientParity
    || candidate.contracts.autonomousRng.status !== 'independent-product-baseline' || candidate.contracts.autonomousRng.oracleParity
    || candidate.contracts.autonomousRng.oracleRuntimeDependency) throw new Error('CORR/RNG 未知合同不得升级。');
  const exact = run.trialValues.reduce((count: number, value: number, index: number) => count + Number(Object.is(value, oracleValues[index])), 0);
  if (exact !== 0 || candidate.differences.sequence.exactMatchCount !== 0 || candidate.differences.sequence.differentCount !== 1000
    || candidate.differences.sequence.maximumAbsoluteDifference !== 8364048.428203838
    || candidate.differences.sequence.maximumUlpDistance !== '2436331780471952') throw new Error('自主/Oracle 差异证据无效。');
  if (/external-sequence/i.test(JSON.stringify(run))) throw new Error('不得用 Oracle external-sequence 冒充自主运行。');
}

type ProductSelfConsistency = {
  status: string;
  oracleComparison: string;
  source: {
    kind: string;
    staticDemoData: boolean;
    privateOraclePayloadRead: boolean;
    productDerivedDataLabeledOracle: boolean;
  };
  contracts: {
    gfx001: string;
    gfx002: string;
    runLineage: boolean;
  };
};

type ComparisonManifest = {
  records: Array<{
    recordId: string;
    status: string;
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
const outputEvidencePath = fileURLToPath(new URL('../artifacts/sales-projection-output-sequence-gfx-evidence.json', import.meta.url));
const productComparisonPath = fileURLToPath(new URL('../artifacts/sales-projection-product-comparison.json', import.meta.url));
const productSelfConsistencyPath = fileURLToPath(new URL('../artifacts/gfx-001-002-product-self-consistency.json', import.meta.url));
const manifestPath = fileURLToPath(new URL('../artifacts/oracle-examples-comparison.json', import.meta.url));

function load<T>(path: string): T {
  expect(existsSync(path)).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

describe('Sales Projection GFX-001/002/003 官方序列与产品谱系隔离门禁', () => {
  it('官方 Forecast 序列快照没有当前产品身份，不能被解释为产品运行结果', () => {
    const evidence = load<OutputSequenceEvidence>(outputEvidencePath);
    const reference = load<OfficialReference>(referencePath);
    const repeated = load<OfficialReference>(repeatPath);

    expect(evidence).toMatchObject({
      status: 'passed-output-sequence-contract-not-oracle-chart-gold',
      interpretation: {
        productModelReplay: false,
        productRunId: null,
        oracleChartBinsCaptured: false,
        oracleSvgCaptured: false,
      },
    });
    expect(reference.captureRole).toBe('baseline');
    expect(reference.repeatOf ?? null).toBeNull();
    expect(repeated.captureRole).toBe('repeat');
    expect(repeated.repeatOf).toBe(reference.evidenceId);
    expect(evidence.source).toMatchObject({
      evidenceId: reference.evidenceId,
      workbookPath: reference.source.workbookPath,
      workbookSha256: reference.source.workbookSha256,
      trialValueCount: reference.trialValues.length,
    });
    expect(reference.chart ?? null).toBeNull();
    expect(reference.bins ?? null).toBeNull();
    expect(reference.svg ?? null).toBeNull();
    expect(repeated.chart ?? null).toBeNull();
    expect(repeated.bins ?? null).toBeNull();
    expect(repeated.svg ?? null).toBeNull();

    for (const snapshot of evidence.snapshots) {
      expect(existsSync(snapshot.path)).toBe(true);
      expect(snapshot.rootAttributes).not.toHaveProperty('data-run-id');
      expect(snapshot.rootAttributes).not.toHaveProperty('data-model-hash');
      expect(snapshot.rootAttributes).not.toHaveProperty('data-trial-indexes');
      expect(snapshot.rootAttributes).not.toHaveProperty('data-trial-index-count');
      const markup = readFileSync(snapshot.path, 'utf8');
      expect(markup).not.toMatch(/(?:data-(?:run-id|model-hash|trial-index(?:es)?))=/i);
      expect(markup).not.toMatch(/\b(?:runId|modelHash|trialIndexes)\s*:/);
    }
  });

  it('自主独立抽样必须提供真实完整产品谱系，同时 GFX-001/002/003 清单不得升级通过', () => {
    const comparison = load<any>(productComparisonPath);
    const reference = load<OfficialReference>(referencePath);
    const productSelfConsistency = load<ProductSelfConsistency>(productSelfConsistencyPath);
    const manifest = load<ComparisonManifest>(manifestPath);
    const record = manifest.records.find((item) => item.recordId === 'EX-SALES-PROJECTION-GFX-002');
    const expectedComparisons = [
      'EX-SALES-PROJECTION-GFX-001-FREQUENCY',
      'EX-SALES-PROJECTION-GFX-002-CUMULATIVE',
      'EX-SALES-PROJECTION-GFX-002-REVERSE',
      'EX-SALES-PROJECTION-GFX-003-STATISTICS',
      'EX-SALES-PROJECTION-GFX-003-PERCENTILES',
    ];

    expect(readFileSync(productComparisonPath)).toBeDefined();
    expect(createHash('sha256').update(readFileSync(productComparisonPath)).digest('hex').toUpperCase()).toBe('C356508AC2A16597A6E06B279A223CFA3197EBAADB067F60054D2EDF6D86E084');
    expect(comparison).toMatchObject({
      status: '有差异',
      differenceCategory: 'RNG',
      differenceCategories: ['RNG', 'CORR'],
      oracleReference: { workbookSha256: 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      productRun: {
        status: 'completed',
        runId: 'run-821a50c4d9f9d60f-0003',
        repeatRunId: 'run-821a4dc4d9f9d0f6-0004',
        modelHash: 'fnv1a64:0e3a9f53a1c4f5d8',
        resultVersion: '1.1.0',
        engineVersion: '0.2.0',
      },
    });
    auditAutonomousProductBaseline(comparison, reference.trialValues);
    for (const mutate of [
      (value: any) => { value.productRun.runId = null; },
      (value: any) => { value.productRun.trialIndexes[10] = 9; },
      (value: any) => { value.productRun.trialValues[0] = Number.NaN; },
      (value: any) => { value.productRun.assumptionSequences[Object.keys(value.productRun.assumptionSequences)[0]] = [1]; },
      (value: any) => { value.status = '已通过'; },
      (value: any) => { value.contracts.autonomousRng.oracleParity = true; },
      (value: any) => { value.productRun.executionMode = 'external-sequence'; },
    ]) {
      const tampered = structuredClone(comparison);
      mutate(tampered);
      expect(() => auditAutonomousProductBaseline(tampered, reference.trialValues)).toThrow();
    }
    expect(productSelfConsistency).toMatchObject({
      status: 'passed-not-oracle-gold',
      oracleComparison: 'not-run',
      source: {
        kind: 'runSimulation-to-SimulationResult',
        staticDemoData: false,
        privateOraclePayloadRead: false,
        productDerivedDataLabeledOracle: false,
      },
      contracts: {
        gfx001: 'product-self-consistency',
        gfx002: 'product-self-consistency',
        runLineage: true,
      },
    });

    expect(record).toBeDefined();
    expect(record?.status).not.toBe('已通过');
    expect(record?.comparisons.map((item) => item.comparisonId)).toEqual(expectedComparisons);
    for (const item of record?.comparisons ?? []) {
      expect(item.functionId).toMatch(/^GFX-00[123]$/);
      expect(item.status, item.comparisonId).not.toBe('已通过');
      const text = [item.actual, ...item.openItems].join('\n');
      expect(text.length, item.comparisonId).toBeGreaterThan(0);
    }
  });
});
