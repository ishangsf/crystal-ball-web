import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Gate = {
  schemaVersion: string;
  gateId: string;
  status: string;
  parityStatus: string;
  recordId: string;
  example: string;
  sourcePath: string;
  sourceWorkbookSha256: string;
  referenceRun: {
    status: string;
    evidence: string;
    evidenceId: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    percentileDirection: string;
    workbookReadOnly: boolean;
    workbookMacrosDisabled: boolean;
    externalLinksUpdated: boolean;
  };
  publicInputEvidence: {
    status: string;
    available: string[];
    confirmed: string;
    missing: string[];
    publicTrialInputProbe: {
      macro: string;
      requestedAssumptionCount: number;
      availableReferenceCount: number;
      unavailableReferenceCount: number;
      status: string;
    };
    correlationContract: { status: string; structuralReferenceCount: number };
    randomNumberGenerationContract: { status: string };
  };
  productRun: { status: string; runId: string | null; modelHash: string | null; productModelReplay: boolean; reason: string };
  safety: {
    sourceWorkbookReadOnly: boolean;
    sourceWorkbookWritten: boolean;
    sourceWorkbookMacrosDisabled: boolean;
    vbaExecuted: boolean;
    externalLinksUpdated: boolean;
    privateOraclePayloadRead: boolean;
    privateOraclePayloadInterpreted: boolean;
  };
  blockers: Array<{ id: string; category: string; evidence: string }>;
  nextAction: { requiredExternalEvidence: string; rebuildInvestigation: string; referenceEvidence: string; promotionCondition: string };
};

type Comparison = {
  recordId: string;
  example: string;
  status: string;
  referenceRun: { status: string; evidence: string; evidenceId: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; percentileDirection: string; workbookSha256: string };
  productRun?: { status: string; runId: string | null; modelHash: string | null };
  comparisons: Array<{ status: string; openItems: string[]; nextAction: string }>;
};

type Investigation = {
  status: string;
  scope: { recordId: string; sourceWorkbookReadOnly: boolean; sourceWorkbookMacrosDisabled: boolean; sourceWorkbookWritten: boolean; privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean };
  confirmedReferenceContract: { forecast: { reference: string }; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; publicReadOnlyRun: { status: string; completedTrials: number } };
  partialInputContract: { status: string; assumptions: Array<{ reference: string; definition: { type: string }; allMatched: boolean; publicTrialData: { valueCount: number; status: string } }> };
  publicTrialInputAccess: { availableReferenceCount: number; unavailableReferenceCount: number; sharedFailure: string | null };
  unresolvedSamplingContract: { correlation: { status: string; structuralReferenceCount: number }; randomNumberGeneration: { status: string }; perTrialValues: { status: string } };
  productReplayMaterial: { status: string; missing: string[]; prohibition: string };
};

const gatePath = fileURLToPath(new URL('../artifacts/oracle-examples-sales-projection-product-run-gate.json', import.meta.url));
const comparisonPath = fileURLToPath(new URL('../artifacts/oracle-examples-comparison.json', import.meta.url));
const referencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const investigationPath = fileURLToPath(new URL('../artifacts/sales-projection-input-contract-investigation.json', import.meta.url));
const productComparisonPath = fileURLToPath(new URL('../artifacts/sales-projection-product-comparison.json', import.meta.url));

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

describe('Oracle Examples Sales Projection productRun 公开输入门禁', () => {
  it('公开参考存在且来源安全属性可验证', () => {
    const gate = load<Gate>(gatePath);
    const reference = load<{ evidenceId: string; source: { workbookSha256: string; workbookReadOnly: boolean; workbookMacrosDisabled: boolean; externalLinksUpdated: boolean }; forecast: { reference: string }; runConfiguration: { trials: number; seed: number; samplingMethod: string }; percentileDirection: string; execution: { completedTrials: number }; trialValues: number[] }>(referencePath);

    expect(existsSync(gate.sourcePath)).toBe(true);
    expect(createHash('sha256').update(readFileSync(gate.sourcePath)).digest('hex').toUpperCase()).toBe(gate.sourceWorkbookSha256);
    expect(gate.referenceRun).toMatchObject({
      status: 'captured',
      evidence: 'artifacts/crystal-ball-reference-sales-projection.json',
      evidenceId: reference.evidenceId,
      forecastReference: reference.forecast.reference,
      trials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
      percentileDirection: reference.percentileDirection,
      workbookReadOnly: true,
      workbookMacrosDisabled: true,
      externalLinksUpdated: false,
    });
    expect(reference.source.workbookSha256).toBe(gate.sourceWorkbookSha256);
    expect(reference.source.workbookReadOnly).toBe(true);
    expect(reference.source.workbookMacrosDisabled).toBe(true);
    expect(reference.source.externalLinksUpdated).toBe(false);
    expect(reference.execution.completedTrials).toBe(reference.runConfiguration.trials);
    expect(reference.trialValues).toHaveLength(reference.execution.completedTrials);
  });

  it('将 Oracle 输入 parity 缺口与已完成的自主产品基线严格区分', () => {
    const gate = load<Gate>(gatePath);
    const comparison = load<{ records: Comparison[] }>(comparisonPath).records.find((record) => record.recordId === gate.recordId);
    const investigation = load<Investigation>(investigationPath);
    const productEvidence = load<any>(productComparisonPath);

    expect(gate).toMatchObject({
      schemaVersion: '1.0.0',
      gateId: 'oracle-examples-sales-projection-product-run',
      status: 'blocked',
      parityStatus: 'oracle-product-run-input-contract-missing',
      recordId: 'EX-SALES-PROJECTION-GFX-002',
      example: 'Sales Projection.xlsx',
    });
    expect(comparison).toBeDefined();
    expect(comparison).toMatchObject({
      recordId: gate.recordId,
      example: gate.example,
      status: '待复验',
      referenceRun: {
        status: 'captured',
        evidence: gate.referenceRun.evidence,
        evidenceId: gate.referenceRun.evidenceId,
        forecastReference: gate.referenceRun.forecastReference,
        trials: gate.referenceRun.trials,
        seed: gate.referenceRun.seed,
        samplingMethod: gate.referenceRun.samplingMethod,
        percentileDirection: gate.referenceRun.percentileDirection,
        workbookSha256: gate.sourceWorkbookSha256,
      },
    });
    expect(comparison?.comparisons.every((item) => item.status === '待复验')).toBe(true);
    expect(productEvidence).toMatchObject({
      status: '有差异',
      differenceCategory: 'RNG',
      differenceCategories: ['RNG', 'CORR'],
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
      differences: { sequence: { exactMatchCount: 0, differentCount: 1000, maximumAbsoluteDifference: 8364048.428203838, maximumUlpDistance: '2436331780471952' } },
    });

    expect(investigation).toMatchObject({
      status: 'blocked',
      scope: {
        recordId: gate.recordId,
        sourceWorkbookReadOnly: true,
        sourceWorkbookMacrosDisabled: true,
        sourceWorkbookWritten: false,
        privateOraclePayloadRead: false,
        privateOraclePayloadInterpreted: false,
      },
      confirmedReferenceContract: {
        forecast: { reference: gate.referenceRun.forecastReference },
        trials: gate.referenceRun.trials,
        seed: gate.referenceRun.seed,
        samplingMethod: gate.referenceRun.samplingMethod,
        publicReadOnlyRun: { status: 'completed', completedTrials: gate.referenceRun.trials },
      },
      productReplayMaterial: { status: 'not-executable' },
    });
    expect(investigation.productReplayMaterial.missing).toEqual(expect.arrayContaining(gate.publicInputEvidence.missing));
    expect(investigation.productReplayMaterial.prohibition).toContain('不得创建产品运行');
    expect(investigation.publicTrialInputAccess).toMatchObject({ availableReferenceCount: 0, unavailableReferenceCount: 12 });
    expect(investigation.unresolvedSamplingContract).toMatchObject({
      correlation: { status: 'unresolved', structuralReferenceCount: 48 },
      randomNumberGeneration: { status: 'unresolved' },
      perTrialValues: { status: 'unavailable-through-attempted-public-GetAssumData' },
    });
    expect(investigation.partialInputContract.status).toBe('all-visible-univariate-normal-definitions-crosschecked-not-trial-stream-confirmed');
    expect(investigation.partialInputContract.assumptions).toHaveLength(12);
    expect(investigation.partialInputContract.assumptions.every((item) => item.definition.type === 'normal' && item.allMatched && item.publicTrialData.valueCount === 0 && item.publicTrialData.status === 'unavailable')).toBe(true);

    expect(gate.safety).toEqual({
      sourceWorkbookReadOnly: true,
      sourceWorkbookWritten: false,
      sourceWorkbookMacrosDisabled: true,
      vbaExecuted: false,
      externalLinksUpdated: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    });
  });

  it('缺口与下一动作明确指向受支持的公开证据，不允许读取私有载荷升级状态', () => {
    const gate = load<Gate>(gatePath);
    expect(gate.publicInputEvidence.publicTrialInputProbe).toMatchObject({
      macro: 'GetAssumData',
      requestedAssumptionCount: 12,
      availableReferenceCount: 0,
      unavailableReferenceCount: 12,
      status: 'unavailable',
    });
    expect(gate.blockers.map((item) => item.id)).toEqual(['Q002-INPUT-003', 'Q002-INPUT-004', 'Q002-RNG-001']);
    expect(gate.nextAction.requiredExternalEvidence).toContain('受支持的 Oracle 公开逐试验输入导出');
    expect(gate.nextAction.requiredExternalEvidence).toContain('不得读取 CB_DATA_、CBCR_');
    expect(gate.nextAction.promotionCondition).toContain('runId/modelHash');
    expect(gate.status).toBe('blocked');
    expect(gate.safety.privateOraclePayloadRead).toBe(false);
    expect(gate.safety.privateOraclePayloadInterpreted).toBe(false);
  });
});
