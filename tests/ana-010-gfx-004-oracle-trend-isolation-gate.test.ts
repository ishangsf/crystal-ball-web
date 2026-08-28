import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { percentileForDirection, summarize } from '../src/engine/statistics';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';

const references = [
  {
    workbook: 'Inventory System.xlsx',
    referenceEvidence: 'crystal-ball-reference-inventory-weeks.json',
    investigationRecordId: 'EX-INVENTORY-GFX-004',
    manifestRecordId: 'EX-INVENTORY-GFX-004',
    evidenceId: 'EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW',
    forecast: 'Model!P6',
    sha256: '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83',
    trialValuesSha256: '2976b91a55aaaaec25e193fa0568ebc337ab3b8f39c7febe4ed486356306d846',
  },
  {
    workbook: 'Critical Path.xlsx',
    referenceEvidence: 'crystal-ball-reference-critical-path-start-fs.json',
    investigationRecordId: 'EX-CRITICAL-PATH-GFX-004',
    manifestRecordId: 'EX-CRITICAL-PATH-GFX-004',
    evidenceId: 'EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW',
    forecast: 'Model!U4',
    sha256: 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04',
    trialValuesSha256: '1701a6c95cba9e1391b2e20856d77874a848380f9e505acd428cce4838d24f9d',
  },
] as const;

type PublicReference = {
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
  statistics: Record<string, number | string>;
  percentileDirection: 'below' | 'above';
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
  execution: { completedTrials: number };
  chart?: unknown;
  bins?: unknown;
  svg?: unknown;
};

type Investigation = {
  status: string;
  records: Array<{
    recordId: string;
    status: string;
    sourceBinding: {
      workbookPath: string;
      workbookSha256: string;
      referenceWorkbookSha256: string;
      hashMatchesReference: boolean;
      readOnly: boolean;
      macrosDisabled: boolean;
      externalLinksUpdated: boolean;
    };
    referenceRun: {
      evidenceId: string;
      forecast: { reference: string };
      trials: number;
      seed: number;
      samplingMethod: string;
      useSameRandomNumbers: boolean;
    };
    readOnlyOracleRecognition: {
      privatePayloadRead: boolean;
      privatePayloadInterpreted: boolean;
      macrosExecuted: boolean;
      workbookWritten: boolean;
    };
    productReplayMaterial: {
      status: string;
      missing: string[];
      prohibition: string;
    };
  }>;
};

type ChartGate = {
  status: string;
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
    runConfiguration: {
      trials: number;
      seed: number;
      samplingMethod: string;
      useSameRandomNumbers: boolean;
    };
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
  statusEnum: string[];
  records: Array<{
    recordId: string;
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

const artifactPath = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));

function load<T>(name: string): T {
  const path = artifactPath(name);
  expect(existsSync(path), `missing artifact ${name}`).toBe(true);
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function expectNoProductIdentity(value: unknown, label: string, seen = new Set<object>()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  for (const [key, child] of Object.entries(value)) {
    expect(key, `${label} must not assign a product runId`).not.toBe('runId');
    expect(key, `${label} must not assign a product modelHash`).not.toBe('modelHash');
    expect(key, `${label} must not assign product trialIndexes`).not.toBe('trialIndexes');
    expectNoProductIdentity(child, `${label}.${key}`, seen);
  }
}

describe('ANA-010/GFX-004 Inventory 与 Critical Path 趋势证据隔离门禁', () => {
  it('公开二元/趋势参考只保留 Oracle 序列，不冒充当前产品趋势运行', () => {
    const investigation = load<Investigation>('inventory-critical-path-input-contract-investigation.json');

    expect(investigation.status).toBe('blocked');
    expect(investigation.records).toHaveLength(references.length);
    for (const reference of references) {
      const evidence = load<PublicReference>(reference.referenceEvidence);
      const record = investigation.records.find((candidate) => candidate.recordId === reference.investigationRecordId);

      expect(evidence).toMatchObject({
        evidenceId: reference.evidenceId,
        source: {
          workbookPath: `${examplesRoot}\\${reference.workbook}`,
          workbookSha256: reference.sha256,
          workbookReadOnly: true,
          workbookMacrosDisabled: true,
          externalLinksUpdated: false,
        },
        forecast: { reference: reference.forecast },
        runConfiguration: {
          trials: 1000,
          seed: 999,
          samplingMethod: 'monte-carlo',
          useSameRandomNumbers: true,
        },
        execution: { completedTrials: 1000 },
      });
      expect(evidence.trialValues).toHaveLength(1000);
      expect(evidence.trialValues.every(Number.isFinite)).toBe(true);
      expect(createHash('sha256').update(JSON.stringify(evidence.trialValues)).digest('hex')).toBe(reference.trialValuesSha256);
      expect(evidence.percentileDirection).toBe('below');
      expect(evidence.percentiles.map((item) => item.level)).toEqual([0, 1, 5, 10, 25, 50, 75, 90, 95, 99, 100]);
      const summary = summarize(evidence.trialValues);
      for (const field of ['mean', 'median', 'standardDeviation', 'variance', 'minimum', 'maximum', 'range'] as const) {
        const expected = Number(evidence.statistics[field]);
        expect(Math.abs(summary[field]! - expected), `${reference.evidenceId}:${field}`)
          .toBeLessThanOrEqual(Math.max(1e-9, Math.abs(expected) * 1e-12));
      }
      const sorted = [...evidence.trialValues].sort((left, right) => left - right);
      for (const percentile of evidence.percentiles) {
        expect(percentileForDirection(sorted, percentile.level / 100, evidence.percentileDirection), `${reference.evidenceId}:P${percentile.level}`)
          .toBe(percentile.value);
      }
      expect(evidence.chart ?? null).toBeNull();
      expect(evidence.bins ?? null).toBeNull();
      expect(evidence.svg ?? null).toBeNull();
      expectNoProductIdentity(evidence, `${reference.evidenceId} reference`);

      expect(record).toBeDefined();
      expect(record).toMatchObject({
        status: 'blocked',
        sourceBinding: {
          workbookPath: evidence.source.workbookPath,
          workbookSha256: evidence.source.workbookSha256,
          referenceWorkbookSha256: evidence.source.workbookSha256,
          hashMatchesReference: true,
          readOnly: true,
          macrosDisabled: true,
          externalLinksUpdated: false,
        },
        referenceRun: {
          evidenceId: evidence.evidenceId,
          forecast: { reference: evidence.forecast.reference },
          trials: 1000,
          seed: 999,
          samplingMethod: 'monte-carlo',
          useSameRandomNumbers: true,
        },
        readOnlyOracleRecognition: {
          privatePayloadRead: false,
          privatePayloadInterpreted: false,
          macrosExecuted: false,
          workbookWritten: false,
        },
        productReplayMaterial: { status: 'not-executable' },
      });
      expect(record).toBeDefined();
      expectNoProductIdentity(record!, `${reference.investigationRecordId} investigation`);
      expect(record?.productReplayMaterial.missing).toEqual(expect.arrayContaining([
        '逐试验输入数据流',
        '相关性系数/分组/顺序合同',
        'Oracle 随机数生成器与抽样顺序合同',
      ]));
      if (record?.recordId === 'EX-INVENTORY-GFX-004') {
        expect(record.productReplayMaterial.missing).not.toContain('Inventory 公开对象类型 ID');
      } else {
        expect(record?.productReplayMaterial.missing).not.toContain('各假设的分布类型与参数合同');
      }
      expect(record?.productReplayMaterial.prohibition).toContain('不得读取或解释 CB_DATA_');
      expect(record?.productReplayMaterial.prohibition).toContain('创建伪造的产品运行');
    }
  });

  it('Oracle native Chart available 后 GFX-004 仍因产品输入/RNG/browser差异不得升级通过', () => {
    const gate = load<ChartGate>('oracle-chart-trend-evidence-gate.json');
    const manifest = load<ComparisonManifest>('oracle-examples-comparison.json');

    expect(gate).toMatchObject({
      status: '待复验',
      policy: {
        oracleChartEvidenceRequired: true,
        productDerivedBinsAreNotOracleGold: true,
        productSvgIsNotOracleGold: true,
        privateOraclePayloadRead: false,
        macrosExecuted: false,
        workbookWritten: false,
      },
    });
    expect(manifest.statusEnum).toEqual(['未开始', '进行中', '有差异', '待复验', '已通过']);

    for (const reference of references) {
      const chart = gate.records.find((record) => record.referenceId === reference.evidenceId);
      const record = manifest.records.find((candidate) => candidate.recordId === reference.manifestRecordId);
      expect(chart, `${reference.evidenceId} chart gate record`).toBeDefined();
      expect(record, `${reference.manifestRecordId} comparison record`).toBeDefined();
      if (!chart || !record) continue;

      expect(chart).toMatchObject({
        source: {
          workbookPath: `${examplesRoot}\\${reference.workbook}`,
          workbookSha256: reference.sha256,
          workbookReadOnly: true,
          workbookMacrosDisabled: true,
          externalLinksUpdated: false,
        },
        forecast: reference.forecast,
        runConfiguration: {
          trials: 1000,
          seed: 999,
          samplingMethod: 'monte-carlo',
          useSameRandomNumbers: true,
        },
        trialValuesCount: 1000,
        productDerivedEvidenceAllowed: true,
        oracleChartEvidence: {
          status: 'available',
          missing: [],
          productDerivedBinsMustNotBeLabeledOracle: true,
          productSvgMustNotBeLabeledOracle: true,
        },
      });
      expect(chart.nextVerification).toMatch(/产品模型\/RNG|浏览器 RGBA/);

      expect(record.status).not.toBe('已通过');
      expect(record.productRun).toBeUndefined();
      const trendComparisons = record.comparisons.filter((comparison) => comparison.functionId === 'GFX-004');
      expect(trendComparisons.length).toBeGreaterThan(0);
      for (const comparison of trendComparisons) {
        expect(comparison.status, comparison.comparisonId).not.toBe('已通过');
        const narrative = [comparison.actual, ...comparison.openItems].join('\n');
        expect(narrative, comparison.comparisonId).toMatch(/未绑定|未完成|尚未|待复验|阻塞/);
        expect(narrative, comparison.comparisonId).toContain('runId');
      }
    }
  });
});
