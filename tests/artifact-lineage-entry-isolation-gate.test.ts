import { readArtifactJson } from './helpers/artifactJson';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { workbooks } from '../src/fixtures';

const artifactPath = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));

function load<T>(name: string): T {
  const path = artifactPath(name);
  expect(existsSync(path), `[ARTIFACT] 缺少 ${name}`).toBe(true);
  return readArtifactJson(path) as T;
}

type ProductComparison = {
  status: string;
  input: {
    workbookPath: string;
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
    runConfiguration: {
      requestedTrials: number;
      seed: number;
      samplingMethod: string;
      useSameRandomNumbers: boolean;
      percentileDirection: string;
    };
    seed: number;
    samplingMethod: string;
    completedTrials: number;
    calculationErrors: number;
  };
};

type GfxEvidence = {
  input: {
    oracleEvidenceId: string;
    oracleWorkbookSha256: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    percentileDirection: string;
  };
  lineage: {
    product: { runId: string; modelHash: string; completedTrials: number; calculationErrors: number };
  };
  rendering: {
    productSvgSnapshotCaptured: boolean;
    productSvgSnapshot: {
      manifestPath: string;
      sourceTrialStream: string;
      lineage: {
        runId: string;
        modelHash: string;
        seed: number;
        requestedTrials: number;
        completedTrials: number;
        calculationErrors: number;
      };
      snapshots: Array<{ path: string; data: { totalTrials: number } }>;
    };
  };
};

type SvgSnapshot = {
  sourceTrialStream: string;
  lineage: {
    runId: string;
    modelHash: string;
    seed: number;
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
  };
  snapshots: Array<{ path: string; data: { totalTrials: number } }>;
};

type Manifest = {
  records: Array<{
    example: string;
    sha256: string;
    status: string;
    referenceRun: {
      evidenceId?: string;
      workbookSha256?: string;
      forecastReference?: string;
      trials?: number;
      seed?: number;
      samplingMethod?: string;
      percentileDirection?: string;
    };
    productRun?: {
      evidence?: string;
      status?: string;
      runId?: string;
      modelHash?: string;
      completedTrials?: number;
      calculationErrors?: number;
      requestedTrials?: number;
      seed?: number;
      samplingMethod?: string;
      oracleWorkbookSha256?: string;
      forecastReference?: string;
    } | null;
  }>;
};

type OracleReference = {
  evidenceId: string;
  source: { workbookPath: string; workbookSha256: string };
  forecast: { reference: string };
  runConfiguration: {
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
  };
  percentileDirection: string;
  execution: { completedTrials: number };
};

describe('artifact 跨文件谱系与 GJB 入口隔离门禁', () => {
  it('Cell Phone product comparison、GFX、SVG snapshot 和 comparison manifest 共享同一运行身份', () => {
    const reference = load<OracleReference>('crystal-ball-reference-cell-phone.json');
    const product = load<ProductComparison>('product-cell-phone-comparison.json');
    const gfx = load<GfxEvidence>('cell-phone-gfx-evidence.json');
    const snapshot = load<SvgSnapshot>('cell-phone-product-svg-snapshot.json');
    const manifest = load<Manifest>('oracle-examples-comparison.json');
    const record = manifest.records.find((item) => item.example === 'Cell Phone.xlsx');

    const identity = {
      runId: product.productRun.runId,
      modelHash: product.productRun.modelHash,
      seed: product.productRun.seed,
      trialCount: product.productRun.completedTrials,
      samplingMethod: product.productRun.samplingMethod,
    };
    expect(existsSync(reference.source.workbookPath), '[SOURCE] 缺少 Cell Phone.xlsx').toBe(true);
    const actualWorkbookSha256 = createHash('sha256')
      .update(readFileSync(reference.source.workbookPath))
      .digest('hex')
      .toUpperCase();
    expect(reference.source.workbookSha256).toBe(actualWorkbookSha256);
    expect(reference.execution.completedTrials).toBe(reference.runConfiguration.trials);
    expect(product.status).toBe('有差异');
    expect(product.input).toMatchObject({
      workbookPath: reference.source.workbookPath,
      oracleEvidenceId: reference.evidenceId,
      oracleWorkbookSha256: reference.source.workbookSha256,
      forecastReference: reference.forecast.reference,
      trials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
    });
    expect(product.productRun.runConfiguration).toMatchObject({
      requestedTrials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration.useSameRandomNumbers,
      percentileDirection: reference.percentileDirection,
    });
    expect(product.productRun.calculationErrors).toBe(0);
    expect(gfx.input).toMatchObject({
      oracleEvidenceId: reference.evidenceId,
      oracleWorkbookSha256: reference.source.workbookSha256,
      forecastReference: reference.forecast.reference,
      trials: identity.trialCount,
      seed: identity.seed,
      samplingMethod: identity.samplingMethod,
      percentileDirection: reference.percentileDirection,
    });
    expect(gfx.lineage.product).toMatchObject({
      runId: identity.runId,
      modelHash: identity.modelHash,
      completedTrials: identity.trialCount,
      calculationErrors: product.productRun.calculationErrors,
    });
    expect(gfx.rendering.productSvgSnapshotCaptured).toBe(true);
    expect(gfx.rendering.productSvgSnapshot.manifestPath).toBe(artifactPath('cell-phone-product-svg-snapshot.json'));
    expect(gfx.rendering.productSvgSnapshot.sourceTrialStream).toBe('productRun.trialValues');
    expect(gfx.rendering.productSvgSnapshot.lineage).toMatchObject({
      runId: identity.runId,
      modelHash: identity.modelHash,
      seed: identity.seed,
      requestedTrials: identity.trialCount,
      completedTrials: identity.trialCount,
      calculationErrors: product.productRun.calculationErrors,
    });
    expect(snapshot.sourceTrialStream).toBe('productRun.trialValues');
    expect(snapshot.lineage).toEqual(gfx.rendering.productSvgSnapshot.lineage);
    expect(snapshot.snapshots.map((item) => item.path)).toEqual(gfx.rendering.productSvgSnapshot.snapshots.map((item) => item.path));
    for (const item of snapshot.snapshots) {
      expect(existsSync(item.path), `[SVG] 缺少 ${item.path}`).toBe(true);
      expect(item.data.totalTrials).toBe(identity.trialCount);
    }

    expect(record).toBeDefined();
    expect(record?.status).toBe(product.status);
    expect(record?.sha256.toUpperCase()).toBe(reference.source.workbookSha256);
    expect(record?.referenceRun).toMatchObject({
      evidenceId: reference.evidenceId,
      workbookSha256: reference.source.workbookSha256,
      forecastReference: reference.forecast.reference,
      trials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
      percentileDirection: reference.percentileDirection,
    });
    expect(record?.productRun).toMatchObject({
      evidence: 'artifacts/product-cell-phone-comparison.json',
      status: product.status,
      runId: identity.runId,
      modelHash: identity.modelHash,
      completedTrials: identity.trialCount,
      calculationErrors: product.productRun.calculationErrors,
      requestedTrials: reference.runConfiguration.trials,
      seed: identity.seed,
      samplingMethod: identity.samplingMethod,
      oracleWorkbookSha256: reference.source.workbookSha256,
      forecastReference: reference.forecast.reference,
    });
  });

  it('Sales Projection 自主无相关性运行具有完整谱系，但不得冒充 external-sequence 或 Oracle parity', () => {
    const product = load<any>('sales-projection-product-comparison.json');
    const manifest = load<Manifest>('oracle-examples-comparison.json');
    const record = manifest.records.find((item) => item.example === 'Sales Projection.xlsx');

    const audit = (candidate: any) => {
      const run = candidate.productRun;
      if (candidate.status !== '有差异' || candidate.differenceCategory !== 'RNG'
        || JSON.stringify(candidate.differenceCategories) !== JSON.stringify(['RNG', 'CORR'])) throw new Error('Sales 差异状态不得升级。');
      if (run.status !== 'completed' || !/^run-/.test(run.runId) || !/^run-/.test(run.repeatRunId) || run.runId === run.repeatRunId
        || !/^fnv1a64:[0-9a-f]{16}$/.test(run.modelHash) || !/^\d+\.\d+\.\d+$/.test(run.resultVersion)
        || !/^\d+\.\d+\.\d+$/.test(run.engineVersion)) throw new Error('Sales 自主运行谱系无效。');
      if (run.requestedTrials !== 1000 || run.completedTrials !== 1000 || run.calculationErrors !== 0
        || run.seed !== 999 || run.samplingMethod !== 'monte-carlo' || !run.useSameRandomNumbers || run.percentileDirection !== 'below') throw new Error('Sales 运行配置无效。');
      if (!Array.isArray(run.trialIndexes) || run.trialIndexes.some((value: number, index: number) => value !== index)
        || !Array.isArray(run.trialValues) || run.trialValues.length !== 1000 || !run.trialValues.every(Number.isFinite)) throw new Error('Sales 逐试验谱系无效。');
      if (Object.values(run.assumptionSequences ?? {}).length !== 12
        || Object.values(run.assumptionSequences).some((values) => !Array.isArray(values) || values.length !== 1000 || !values.every(Number.isFinite))) throw new Error('Sales 假设序列谱系无效。');
      if (!run.repeat.trialValuesIdentical || !run.repeat.assumptionSequencesIdentical) throw new Error('Sales A/B 自主重复性无效。');
      if (candidate.contracts.correlation.status !== 'blocked-public-api-noncoefficient-values' || candidate.contracts.correlation.coefficientParity
        || candidate.contracts.autonomousRng.status !== 'independent-product-baseline' || candidate.contracts.autonomousRng.oracleParity
        || candidate.contracts.autonomousRng.oracleRuntimeDependency || candidate.differences.sequence.exactMatchCount !== 0
        || candidate.differences.sequence.differentCount !== 1000) throw new Error('Sales CORR/RNG 非 parity 边界无效。');
      if (/external-sequence/i.test(JSON.stringify(run))) throw new Error('Sales 自主运行不得冒充 external-sequence。');
    };

    expect(product).toMatchObject({
      status: '有差异', differenceCategory: 'RNG', differenceCategories: ['RNG', 'CORR'],
      oracleReference: { workbookSha256: 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E', trials: 1000, seed: 999 },
      productRun: {
        status: 'completed', runId: 'run-821a50c4d9f9d60f-0003', repeatRunId: 'run-821a4dc4d9f9d0f6-0004',
        modelHash: 'fnv1a64:0e3a9f53a1c4f5d8', resultVersion: '1.1.0', engineVersion: '0.2.0',
      },
      contracts: {
        visibleFormulaReplay: { status: 'ready', exactMatchCount: 1000, replayedTrialCount: 1000 },
        correlation: { status: 'blocked-public-api-noncoefficient-values', coefficientParity: false },
        autonomousRng: { status: 'independent-product-baseline', oracleParity: false, oracleRuntimeDependency: false },
      },
    });
    audit(product);
    const external = structuredClone(product); external.productRun.executionMode = 'external-sequence';
    expect(() => audit(external)).toThrow(/external-sequence/);
    const promoted = structuredClone(product); promoted.status = '已通过';
    expect(() => audit(promoted)).toThrow(/不得升级/);
    const rng = structuredClone(product); rng.contracts.autonomousRng.oracleParity = true;
    expect(() => audit(rng)).toThrow(/非 parity/);
    const lineage = structuredClone(product); lineage.productRun.runId = null;
    expect(() => audit(lineage)).toThrow(/谱系/);
    expect(record).toBeDefined();
    expect(record?.status).not.toBe('已通过');
  });

  it('七个 GJB 5000B 内置入口目录不包含旧商业示例或 Oracle 来源文案', () => {
    const legacyExampleTerms = /Cell Phone|Sales Projection|Return on Investment|Inventory System|Critical Path|Loan Process|Toxic Waste|Shampoo|Cash Flow|现金流|房地产|油田|Oracle|Crystal Ball|OptQuest|兼容来源|产品预测|项目成本/i;
    expect(workbooks).toHaveLength(7);
    expect(workbooks.map((book) => book.id)).toEqual([
      'gjb-requirement-change',
      'gjb-schedule-risk',
      'gjb-quality-defects',
      'gjb-effort-cost',
      'gjb-baseline-integrity',
      'gjb-review-vv',
      'gjb-defect-density-quantification',
    ]);

    for (const book of workbooks) {
      const catalogText = [
        book.id,
        book.name,
        book.file,
        book.category,
        book.description,
        ...book.sheets,
        ...book.objects.map((item) => item.name),
      ].join(' | ');
      expect(catalogText, `[CATALOG] ${book.id}`).not.toMatch(legacyExampleTerms);
      expect(book.name).toMatch(/^GJB 5000B /);
      expect(book.category).toMatch(/^GJB 5000B /);
      expect(book.source).toBeUndefined();
      expect(book.sourceFile).toBeUndefined();
      expect(book.sourceFocus).toBeUndefined();
    }
  });
});
