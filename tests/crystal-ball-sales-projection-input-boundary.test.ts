import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type SalesProjectionReference = {
  evidenceId: string;
  source: {
    workbookPath: string;
    workbookSha256: string;
    crystalBallVersion: string;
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
  execution: { completedTrials: number };
  trialValues: number[];
};

type PublicAssumption = {
  reference: string;
  definition: { type: string; mean: number; standardDeviation: number };
  visibleParameterCells: { mean: string; standardDeviation: string };
  comparisons: Array<{
    level: number;
    oracleValue: number;
    tolerance: number | null;
    status: 'matched' | 'oracle-sentinel' | 'mismatch' | 'missing';
    matched: boolean;
  }>;
  allMatched: boolean;
  publicTrialData: {
    macro: string;
    requestedCount: number;
    valueCount: number;
    errorCount: number;
    status: string;
    firstError: string | null;
  };
};

type Investigation = {
  status: string;
  scope: {
    queueId: string;
    recordId: string;
    sourceWorkbookReadOnly: boolean;
    sourceWorkbookMacrosDisabled: boolean;
    sourceWorkbookWritten: boolean;
    privateOraclePayloadRead: boolean;
    privateOraclePayloadInterpreted: boolean;
  };
  confirmedReferenceContract: {
    workbookPath: string;
    workbookSha256: string;
    liveWorkbookSha256: string;
    crystalBallVersion: string;
    forecast: { reference: string };
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    publicReadOnlyRun: { status: string; completedTrials: number };
  };
  partialInputContract: {
    status: string;
    comparisonStatusCounts: Record<string, number>;
    assumptions: PublicAssumption[];
  };
  formulaContract: {
    target: { reference: string; formula: string; cachedBaseCase: number };
    recurrence: Array<{
      growthCell: string;
      endingSalesFormula: string;
    }>;
  };
  publicTrialInputAccess: {
    requestedReferences: string[];
    requestedValuesPerAssumption: number;
    availableReferenceCount: number;
    unavailableReferenceCount: number;
    sharedFailure: string | null;
  };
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
  blockers: Array<{ id: string; category: string }>;
};

const referencePath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-sales-projection.json', import.meta.url));
const investigationPath = fileURLToPath(new URL('../artifacts/sales-projection-input-contract-investigation.json', import.meta.url));
const enabled = existsSync(referencePath) && existsSync(investigationPath);

function load<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

describe('Sales Projection GFX-002 公开输入边界', () => {
  it.skipIf(!enabled)('只确认公开边际分布和公式合同，逐试验输入/RNG 仍保持 blocked', () => {
    const reference = load<SalesProjectionReference>(referencePath);
    const investigation = load<Investigation>(investigationPath);
    const expectedReferences = Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`);

    expect(reference.evidenceId).toBe('EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW');
    expect(reference.source).toMatchObject({
      crystalBallVersion: '11.1.4323.0',
      workbookReadOnly: true,
      workbookMacrosDisabled: true,
      externalLinksUpdated: false,
    });
    expect(reference.forecast.reference).toBe('Model!F15');
    expect(reference.runConfiguration).toMatchObject({
      trials: 1000,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
    });
    expect(reference.execution.completedTrials).toBe(1000);
    expect(reference.trialValues).toHaveLength(1000);

    expect(investigation.status).toBe('blocked');
    expect(investigation.scope).toMatchObject({
      queueId: 'Q-002',
      recordId: 'EX-SALES-PROJECTION-GFX-002',
      sourceWorkbookReadOnly: true,
      sourceWorkbookMacrosDisabled: true,
      sourceWorkbookWritten: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    });
    expect(investigation.confirmedReferenceContract).toMatchObject({
      workbookPath: reference.source.workbookPath,
      workbookSha256: reference.source.workbookSha256,
      liveWorkbookSha256: reference.source.workbookSha256,
      crystalBallVersion: reference.source.crystalBallVersion,
      forecast: reference.forecast,
      trials: reference.runConfiguration.trials,
      seed: reference.runConfiguration.seed,
      samplingMethod: reference.runConfiguration.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration.useSameRandomNumbers,
      publicReadOnlyRun: { status: 'completed', completedTrials: reference.execution.completedTrials },
    });

    expect(investigation.partialInputContract.status).toBe('all-visible-univariate-normal-definitions-crosschecked-not-trial-stream-confirmed');
    expect(investigation.partialInputContract.comparisonStatusCounts).toEqual({
      matched: 108,
      'oracle-sentinel': 24,
      mismatch: 0,
      missing: 0,
    });
    expect(investigation.partialInputContract.assumptions).toHaveLength(12);
    expect(investigation.partialInputContract.assumptions.map((assumption) => assumption.reference)).toEqual(expectedReferences);
    expect(investigation.formulaContract.target.reference).toBe(reference.forecast.reference);
    expect(investigation.formulaContract.recurrence).toHaveLength(12);
    expect(investigation.formulaContract.recurrence.map((entry) => entry.growthCell)).toEqual(expectedReferences);
    expect(investigation.formulaContract.recurrence.every((entry) => entry.endingSalesFormula === '=C4+C4*D4' || /^=C\d+\+C\d+\*D\d+$/.test(entry.endingSalesFormula))).toBe(true);

    for (const assumption of investigation.partialInputContract.assumptions) {
      expect(assumption.definition).toMatchObject({ type: 'normal' });
      expect(Number.isFinite(assumption.definition.mean)).toBe(true);
      expect(assumption.definition.standardDeviation).toBeGreaterThan(0);
      expect(assumption.visibleParameterCells.mean).toBe(assumption.reference);
      expect(assumption.visibleParameterCells.standardDeviation).toBe(assumption.reference.replace('D', 'E'));
      expect(assumption.allMatched).toBe(true);
      expect(assumption.comparisons.filter((comparison) => comparison.status === 'matched')).toHaveLength(9);
      expect(assumption.comparisons.filter((comparison) => comparison.status === 'oracle-sentinel')).toEqual([
        expect.objectContaining({ level: 0, oracleValue: -1.11e307, tolerance: null, matched: true }),
        expect.objectContaining({ level: 100, oracleValue: 1.11e307, tolerance: null, matched: true }),
      ]);
      expect(assumption.comparisons.every((comparison) => comparison.status !== 'mismatch' && comparison.status !== 'missing')).toBe(true);
      expect(assumption.publicTrialData).toMatchObject({
        macro: 'GetAssumData',
        requestedCount: 1,
        valueCount: 0,
        errorCount: 1,
        status: 'unavailable',
      });
      expect(assumption.publicTrialData.firstError).toContain('GetAssumData');
    }

    expect(investigation.publicTrialInputAccess).toMatchObject({
      requestedReferences: expectedReferences,
      requestedValuesPerAssumption: 1,
      availableReferenceCount: 0,
      unavailableReferenceCount: 12,
    });
    expect(investigation.publicTrialInputAccess.sharedFailure).toContain('GetAssumData');
    expect(investigation.unresolvedSamplingContract).toMatchObject({
      correlation: { status: 'unresolved' },
      randomNumberGeneration: { status: 'unresolved' },
      perTrialValues: { status: 'unavailable-through-attempted-public-GetAssumData' },
    });
    expect(investigation.productReplayMaterial).toMatchObject({ status: 'not-executable' });
    expect(investigation.productReplayMaterial.missing).toEqual(expect.arrayContaining([
      'D4:D15 逐试验数据流',
      '相关系数/分组/顺序合同',
      'Oracle 随机数生成器与分布抽样合同',
    ]));
    expect(investigation.productReplayMaterial.prohibition).toContain('不得创建产品运行');
    expect(investigation.blockers).toEqual([
      expect.objectContaining({ id: 'Q002-INPUT-003', category: 'INPUT' }),
      expect.objectContaining({ id: 'Q002-INPUT-004', category: 'INPUT' }),
      expect.objectContaining({ id: 'Q002-RNG-001', category: 'ALG/STAT' }),
    ]);
  });
});
