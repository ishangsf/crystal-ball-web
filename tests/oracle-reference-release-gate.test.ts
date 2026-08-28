import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook, type OracleCbDistributionCandidate, type OracleCbSemanticMapping } from '../src/import/oracleCbReader';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const artifactPath = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));
const examplePath = (name: string) => `${examplesRoot}\\${name}`;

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

type ChartGate = {
  status: string;
  recordCount: number;
  blockedCount: number;
  policy: {
    oracleChartEvidenceRequired: boolean;
    productDerivedBinsAreNotOracleGold: boolean;
    productSvgIsNotOracleGold: boolean;
    privateOraclePayloadRead: boolean;
    macrosExecuted: boolean;
    workbookWritten: boolean;
  };
  records: Array<{
    referenceId: string;
    source: {
      workbookPath: string;
      workbookSha256: string;
      workbookReadOnly: boolean;
      workbookMacrosDisabled: boolean;
      externalLinksUpdated: boolean;
    };
    forecast: string;
    runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean };
    trialValuesCount: number;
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
    example: string;
    sourceExists: boolean;
    status: string;
    referenceRun: { status: string; evidenceId?: string };
    productRun?: {
      evidence?: string;
      status?: string;
      runId?: string;
      modelHash?: string;
      completedTrials?: number;
      calculationErrors?: number;
    } | null;
  }>;
};

type ProductComparison = {
  status: string;
  input: { oracleEvidenceId: string; forecastReference: string; trials: number; seed: number; samplingMethod: string };
  productRun: {
    runId: string;
    modelHash: string;
    engineVersion: string;
    resultVersion: string;
    completedTrials: number;
    calculationErrors: number;
    seed: number;
    samplingMethod: string;
  };
};

type GfxEvidence = {
  status: string;
  input: { oracleEvidenceId: string; trials: number; seed: number; samplingMethod: string };
  lineage: {
    reference: { workbookReadOnly: boolean; workbookMacrosDisabled: boolean };
    product: { runId: string; modelHash: string; engineVersion: string; resultVersion: string; completedTrials: number; calculationErrors: number };
  };
  productSelfConsistency: { status: string };
};

type ProductSelfConsistency = {
  status: string;
  oracleComparison: string;
  source: { kind: string; staticDemoData: boolean; privateOraclePayloadRead: boolean; productDerivedDataLabeledOracle: boolean };
};

function loadArtifact<T>(name: string): T {
  return JSON.parse(readFileSync(artifactPath(name), 'utf8')) as T;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function mappingFor(report: ReturnType<typeof recognizeOracleCbWorkbook>, address: string): OracleCbSemanticMapping {
  const mapping = report.semanticMappings.find((candidate) => candidate.address === address);
  expect(mapping, `应找到 Model!${address} 的只读 Oracle 对象映射`).toBeDefined();
  return mapping!;
}

function expectVisibleCandidate(mapping: OracleCbSemanticMapping, expected: Partial<OracleCbDistributionCandidate>) {
  const candidate = mapping.distributionCandidate;
  expect(candidate).toMatchObject(expected);
  expect(candidate.requiresManualConfirmation).toBe(true);
  expect(Object.values(candidate.parameterCells).join(' ')).not.toMatch(/CB_DATA_|GetAssum|私有/i);
  expect(candidate.evidence.join(' ')).not.toMatch(/CB_DATA_|GetAssum|私有载荷|DevKit 私有/i);
  expect(mapping.warnings.join(' ')).toContain('人工确认');
}

describe('Oracle Examples 五份公开参考与真实运行合同', () => {
  it.each(publicReferences)('$workbook 的参考文件、哈希和固定运行配置可追溯', (reference) => {
    const workbookPath = examplePath(reference.workbook);
    expect(existsSync(workbookPath), `缺少 Oracle Examples 参考文件：${workbookPath}`).toBe(true);
    if (!existsSync(workbookPath)) return;

    const evidence = loadArtifact<ReferenceEvidence>(reference.evidence);
    expect(evidence).toMatchObject({
      evidenceId: reference.evidenceId,
      source: {
        workbookSha256: sha256(workbookPath),
        workbookReadOnly: true,
        workbookMacrosDisabled: true,
        externalLinksUpdated: false,
      },
      forecast: { reference: reference.forecast },
      runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true },
      execution: { completedTrials: 1000 },
    });
    expect(evidence.trialValues).toHaveLength(1000);
    expect(evidence.trialValues.every(Number.isFinite)).toBe(true);
  });

  it('任一五份参考或参考运行缺失时，比较清单不得升级为已通过', () => {
    const manifest = loadArtifact<ComparisonManifest>('oracle-examples-comparison.json');
    for (const reference of publicReferences) {
      const record = manifest.records.find((candidate) => candidate.example === reference.workbook);
      expect(record, `比较清单缺少 ${reference.workbook} 记录`).toBeDefined();
      if (!record) continue;
      const referenceAvailable = record.sourceExists && record.referenceRun.status === 'captured';
      if (!referenceAvailable || !record.productRun) {
        expect(record.status, `${reference.workbook} 参考或产品真实运行缺失时必须阻塞`).not.toBe('已通过');
      }
      expect(record.status).not.toBe('已通过');
    }
  });

  it('Cell Phone 产品真实运行合同与派生图形谱系一致，且不冒充 Oracle 黄金', () => {
    const manifest = loadArtifact<ComparisonManifest>('oracle-examples-comparison.json');
    const manifestRecord = manifest.records.find((record) => record.example === 'Cell Phone.xlsx');
    const product = loadArtifact<ProductComparison>('product-cell-phone-comparison.json');
    const gfx = loadArtifact<GfxEvidence>('cell-phone-gfx-evidence.json');
    const selfConsistency = loadArtifact<ProductSelfConsistency>('gfx-001-002-product-self-consistency.json');

    expect(product).toMatchObject({
      status: '有差异',
      input: { oracleEvidenceId: 'EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW', forecastReference: 'Model!D15', trials: 1000, seed: 999, samplingMethod: 'monte-carlo' },
      productRun: { completedTrials: 1000, calculationErrors: 0, seed: 999, samplingMethod: 'monte-carlo' },
    });
    expect(product.productRun.runId).toMatch(/^run-[0-9a-f]+-\d{4}$/);
    expect(product.productRun.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(gfx).toMatchObject({
      status: '有差异',
      input: { oracleEvidenceId: product.input.oracleEvidenceId, trials: product.input.trials, seed: product.input.seed, samplingMethod: product.input.samplingMethod },
      lineage: {
        reference: { workbookReadOnly: true, workbookMacrosDisabled: true },
        product: {
          runId: product.productRun.runId,
          modelHash: product.productRun.modelHash,
          completedTrials: product.productRun.completedTrials,
          calculationErrors: product.productRun.calculationErrors,
        },
      },
      productSelfConsistency: { status: '已通过' },
    });
    expect(manifestRecord?.productRun).toMatchObject({
      evidence: 'artifacts/product-cell-phone-comparison.json',
      status: product.status,
      runId: product.productRun.runId,
      modelHash: product.productRun.modelHash,
      completedTrials: product.productRun.completedTrials,
      calculationErrors: product.productRun.calculationErrors,
    });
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
  });
});

describe('Oracle Chart Bins/SVG 缺失时的黄金门禁', () => {
  it('五份 native 图形证据均 available，但整体产品 parity 仍待复验', () => {
    const gate = loadArtifact<ChartGate>('oracle-chart-trend-evidence-gate.json');
    expect(gate).toMatchObject({ status: '待复验', recordCount: 5, blockedCount: 0 });
    expect(gate.policy).toEqual({
      oracleChartEvidenceRequired: true,
      productDerivedBinsAreNotOracleGold: true,
      productSvgIsNotOracleGold: true,
      privateOraclePayloadRead: false,
      macrosExecuted: false,
      workbookWritten: false,
    });
    expect(gate.records).toHaveLength(publicReferences.length);

    for (const record of gate.records) {
      const reference = publicReferences.find((candidate) => record.source.workbookPath === examplePath(candidate.workbook));
      expect(reference, `门禁出现未登记的 Oracle 参考：${record.source.workbookPath}`).toBeDefined();
      const available = true;
      expect(record).toMatchObject({
        source: { workbookReadOnly: true, workbookMacrosDisabled: true, externalLinksUpdated: false },
        runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true },
        trialValuesCount: 1000,
        productDerivedEvidenceAllowed: true,
        oracleChartEvidence: {
          status: available ? 'available' : 'blocked',
          missing: available ? [] : ['Oracle Chart 配置或结构', 'Oracle Chart Bins 逐箱数据', 'Oracle 图形 SVG/快照'],
          productDerivedBinsMustNotBeLabeledOracle: true,
          productSvgMustNotBeLabeledOracle: true,
        },
      });
    }
  });

  it('产品 SVG/分箱只能证明同一真实运行的自洽性，不得声明 Oracle 黄金', () => {
    const selfConsistency = loadArtifact<ProductSelfConsistency>('gfx-001-002-product-self-consistency.json');
    const snapshot = loadArtifact<{
      sourceTrialStream: string;
      lineage: { runId: string; modelHash: string; completedTrials: number; calculationErrors: number };
      snapshots: Array<{ path: string; rootAttributes: Record<string, string> }>;
    }>('cell-phone-product-svg-snapshot.json');
    const product = loadArtifact<ProductComparison>('product-cell-phone-comparison.json');

    expect(selfConsistency.status).toBe('passed-not-oracle-gold');
    expect(selfConsistency.oracleComparison).toBe('not-run');
    expect(selfConsistency.source.productDerivedDataLabeledOracle).toBe(false);
    expect(snapshot.sourceTrialStream).toBe('productRun.trialValues');
    expect(snapshot.lineage).toMatchObject({
      runId: product.productRun.runId,
      modelHash: product.productRun.modelHash,
      completedTrials: product.productRun.completedTrials,
      calculationErrors: product.productRun.calculationErrors,
    });
    expect(snapshot.snapshots.length).toBeGreaterThan(0);
    for (const item of snapshot.snapshots) {
      const svgPath = item.path.startsWith(`${examplesRoot}`)
        ? item.path
        : fileURLToPath(new URL(`../${item.path.replace(/^.*?artifacts[\\/]/, 'artifacts/')}`, import.meta.url));
      expect(existsSync(svgPath), `产品 SVG 快照缺失：${svgPath}`).toBe(true);
      if (!existsSync(svgPath)) continue;
      const svg = readFileSync(svgPath, 'utf8');
      expect(svg).toContain(`data-run-id="${snapshot.lineage.runId}"`);
      expect(svg).toContain(`data-model-hash="${snapshot.lineage.modelHash}"`);
      expect(svg).not.toMatch(/oracle[-_ ]gold\s*[=:]\s*["']?true/i);
      expect(svg).not.toContain('Oracle Chart Bins');
      expect(item.rootAttributes['data-run-id']).toBe(snapshot.lineage.runId);
      expect(item.rootAttributes['data-model-hash']).toBe(snapshot.lineage.modelHash);
    }
  });
});

describe('Loan Process/Toxic Waste 可见分布候选边界', () => {
  it('Loan Process 解析可见 Lognormal/Triangular/Uniform/Normal，并阻断未见分布', () => {
    const workbookPath = examplePath('Loan Process.xlsx');
    expect(existsSync(workbookPath), `缺少 Oracle Examples 参考文件：${workbookPath}`).toBe(true);
    if (!existsSync(workbookPath)) return;
    const report = recognizeOracleCbWorkbook(readFileSync(workbookPath));
    expect(report).toMatchObject({ recognized: true, hiddenDataSheet: 'CB_DATA_' });

    const lognormal = mappingFor(report, 'C14');
    expectVisibleCandidate(lognormal, {
      status: 'resolved', distributionType: 'lognormal',
      parameterCells: { mean: 'Model!E14', standardDeviation: 'Model!F14' },
      distribution: { type: 'lognormal', location: 0 },
    });
    expect(lognormal.distributionCandidate.distribution?.type === 'lognormal' ? lognormal.distributionCandidate.distribution.logMean : NaN)
      .toBeCloseTo(-0.03031231090821742, 10);
    expect(lognormal.distributionCandidate.evidence.join(' ')).toContain('算术空间参数已转换为开放模型对数空间');

    const triangular = mappingFor(report, 'C16');
    expectVisibleCandidate(triangular, {
      status: 'resolved', distributionType: 'triangular',
      parameterCells: { minimum: 'Model!E16', likeliest: 'Model!F16', maximum: 'Model!G16' },
      distribution: { type: 'triangular', minimum: 8, likeliest: 24, maximum: 40 },
    });
    const uniform = mappingFor(report, 'C20');
    expectVisibleCandidate(uniform, { status: 'resolved', distributionType: 'uniform', parameterCells: { minimum: 'Model!E20', maximum: 'Model!F20' }, distribution: { minimum: 1, maximum: 8 } });
    const normal = mappingFor(report, 'C24');
    expectVisibleCandidate(normal, { status: 'resolved', distributionType: 'normal', parameterCells: { mean: 'Model!E24', standardDeviation: 'Model!F24' }, distribution: { mean: 16, standardDeviation: 4 } });

    for (const address of ['C18', 'C26']) {
      const mapping = mappingFor(report, address);
      expectVisibleCandidate(mapping, { status: 'unresolved', distributionType: null, distribution: null, parameters: null, parameterCells: {} });
    }
  });

  it('Toxic Waste Site 保留三参数 Lognormal 的位置来源，并拒绝从私有载荷补全未知行', () => {
    const workbookPath = examplePath('Toxic Waste Site.xlsx');
    expect(existsSync(workbookPath), `缺少 Oracle Examples 参考文件：${workbookPath}`).toBe(true);
    if (!existsSync(workbookPath)) return;
    const report = recognizeOracleCbWorkbook(readFileSync(workbookPath));
    expect(report).toMatchObject({ recognized: true, hiddenDataSheet: 'CB_DATA_' });

    const locationLognormal = mappingFor(report, 'C7');
    expectVisibleCandidate(locationLognormal, {
      status: 'resolved', distributionType: 'lognormal',
      parameterCells: { location: 'Model!G7', mean: 'Model!H7', standardDeviation: 'Model!I7' },
      distribution: { type: 'lognormal', location: 0 },
    });
    expect(locationLognormal.distributionCandidate.distribution?.type === 'lognormal' ? locationLognormal.distributionCandidate.distribution.logStandardDeviation : NaN)
      .toBeCloseTo(0.3245928459745013, 10);
    expect(locationLognormal.distributionCandidate.evidence.join(' ')).toContain('Model!I7');

    expectVisibleCandidate(mappingFor(report, 'C4'), { status: 'resolved', distributionType: 'normal', parameterCells: { mean: 'Model!G4', standardDeviation: 'Model!H4' }, distribution: { mean: 70, standardDeviation: 10 } });
    expectVisibleCandidate(mappingFor(report, 'C5'), { status: 'resolved', distributionType: 'normal', parameterCells: { mean: 'Model!G5', standardDeviation: 'Model!H5' }, distribution: { mean: 2, standardDeviation: 1 } });
    expectVisibleCandidate(mappingFor(report, 'C6'), { status: 'resolved', distributionType: 'triangular', parameterCells: { minimum: 'Model!G6', likeliest: 'Model!H6', maximum: 'Model!I6' }, distribution: { minimum: 80, likeliest: 110, maximum: 120 } });
    expectVisibleCandidate(mappingFor(report, 'C9'), { status: 'unresolved', distributionType: null, distribution: null, parameters: null, parameterCells: {} });
  });
});
