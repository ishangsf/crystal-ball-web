import { readArtifactJson } from './helpers/artifactJson';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ORACLE_CONFORMANCE_RESULT_VERSION,
  runOracleConformanceReplay,
  type OracleConformanceMapping,
  type OracleTrialMatrix,
} from '../src/engine/oracleConformance';
import { hashRuntimeModel } from '../src/engine/lineage';
import { oracleGjbReference } from './helpers/oracleGjbReference';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const rawPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-trial-matrix-raw.json', import.meta.url));
const conformancePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-conformance.json', import.meta.url));
const expectedTrialCount = 1000;
const expectedTrialIndexes = Array.from({ length: expectedTrialCount }, (_, index) => index);

type RawSequence = {
  reference: string;
  name: string;
  values: number[];
};

type RawEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  capturedAt: string;
  source: {
    product: string;
    crystalBallVersion: string;
    workbookPath: string;
    workbookSha256: string;
    disposableDerivedWorkbook: boolean;
    workbookReadOnly: boolean;
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    automationSecurity: number;
    externalLinksUpdated: boolean;
  };
  runConfiguration: {
    trials: number;
    seed: number;
    useSameRandomNumbers: boolean;
    samplingMethod: string;
    percentileDirection: string;
    runUserMacros: boolean;
  };
  definitionAudit: {
    assumptions: unknown[];
    forecasts: unknown[];
  };
  trialMatrix: {
    status: string;
    executionMode: string;
    extractCommands: Array<{ index: number; value?: unknown; value2?: unknown; name: string }>;
    worksheets: Array<{ name: string; rowCount: number; columnCount: number }>;
    trialIndexes: number[];
    assumptions: Record<string, RawSequence>;
    forecasts: Record<string, RawSequence>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
};

type TrialSequence = {
  trialIndexes: number[];
  values: number[];
};

type ConformanceTrialMatrix = Omit<OracleTrialMatrix, 'trialIndexes' | 'assumptions' | 'expectedForecasts'> & {
  trialIndexes: number[];
  assumptions: Record<string, TrialSequence>;
  expectedForecasts: Record<string, TrialSequence>;
};

type ConformanceComparison = {
  forecastId: string;
  externalId: string;
  status: string;
  expectedAvailable: boolean;
  exactMatches: number;
  firstDifferentTrial: number | null;
  maxAbsoluteDifference: number | null;
  sequenceIdentical: boolean | null;
};

type ConformanceEvidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  generatedAt: string;
  sourceArtifact: { path: string; sha256: string };
  safety: {
    sourceWorkbookModified: boolean;
    sourceWorkbookVbaExecuted: boolean;
    privatePayloadPersisted: boolean;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
  trialMatrix: ConformanceTrialMatrix;
  mapping: OracleConformanceMapping;
  replay: {
    executionMode: string;
    conformanceVersion: string;
    runId: string;
    modelHash: string;
    resultVersion: string;
    simulationResultVersion: string;
    engineVersion: string;
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
    status: string;
    comparisons: Record<string, ConformanceComparison>;
    forecasts: Record<string, TrialSequence & { name: string; address: string }>;
  };
  diagnostics: string[];
};

function loadJson<T>(path: string): T {
  expect(existsSync(path), path).toBe(true);
  return readArtifactJson(path) as T;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function expectContiguousTrialIndexes(indexes: readonly number[], expectedLength: number): void {
  expect(indexes).toHaveLength(expectedLength);
  expect(indexes).toEqual(expectedTrialIndexes);
}

function expectFiniteSequence(sequence: { values: readonly number[] }, expectedLength: number): void {
  expect(sequence.values).toHaveLength(expectedLength);
  expect(sequence.values.every(Number.isFinite)).toBe(true);
}

function runtimeForGjb() {
  const workbook = oracleGjbReference();
  expect(workbook).toBeDefined();
  return buildRuntimeModel(workbook!, workbook!.cells);
}

describe('GJB 5000B Oracle 外部逐试验证据门禁', () => {
  it('raw Oracle DevKit 证据完整覆盖 1000 个连续试验、3 个假设和 3 个预测，并保持只读安全状态', () => {
    const raw = loadJson<RawEvidence>(rawPath);

    expect(raw).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-public-devkit-run',
      status: 'completed',
      source: {
        product: 'Oracle Crystal Ball',
        crystalBallVersion: '11.1.4323.0',
        disposableDerivedWorkbook: true,
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        automationSecurity: 3,
        externalLinksUpdated: false,
      },
      runConfiguration: {
        trials: expectedTrialCount,
        seed: 999,
        useSameRandomNumbers: true,
        samplingMethod: 'monte-carlo',
        percentileDirection: 'below',
        runUserMacros: false,
      },
      trialMatrix: {
        status: 'completed',
        executionMode: 'external-sequence',
        sourceWorkbookSaved: false,
        extractionWorkbookSaved: false,
      },
    });
    expect(existsSync(raw.source.workbookPath)).toBe(true);
    expect(sha256(raw.source.workbookPath).toUpperCase()).toBe(raw.source.workbookSha256.toUpperCase());
    expect(raw.trialMatrix.trialIndexes).toEqual(expectedTrialIndexes);
    expect(Object.keys(raw.trialMatrix.assumptions)).toHaveLength(3);
    expect(Object.keys(raw.trialMatrix.forecasts)).toHaveLength(3);
    expect(raw.definitionAudit.assumptions).toHaveLength(3);
    expect(raw.definitionAudit.forecasts).toHaveLength(3);

    for (const sequence of Object.values(raw.trialMatrix.assumptions)) expectFiniteSequence(sequence, expectedTrialCount);
    for (const sequence of Object.values(raw.trialMatrix.forecasts)) expectFiniteSequence(sequence, expectedTrialCount);

    const commandNames = raw.trialMatrix.extractCommands.map((command) => command.name);
    expect(commandNames).toEqual(expect.arrayContaining([
      'trial-values-enabled',
      'all-forecasts',
      'all-assumptions',
      'new-workbook',
      'extract',
    ]));
    expect(raw.trialMatrix.extractCommands.find((command) => command.name === 'trial-values-enabled')).toMatchObject({ index: 2, value: 1, value2: true });
    expect(raw.trialMatrix.extractCommands.find((command) => command.name === 'all-forecasts')).toMatchObject({ index: 3, value: 1 });
    expect(raw.trialMatrix.extractCommands.find((command) => command.name === 'all-assumptions')).toMatchObject({ index: 6, value: 1 });
    expect(raw.trialMatrix.extractCommands.find((command) => command.name === 'new-workbook')).toMatchObject({ index: 13, value: 1 });
    expect(raw.trialMatrix.worksheets).toHaveLength(1);
    expect(raw.trialMatrix.worksheets[0]).toMatchObject({ rowCount: expectedTrialCount + 3, columnCount: 7 });
  });

  it('committed conformance artifact 绑定 raw SHA、安全边界和无 Oracle replay 依赖', () => {
    const raw = loadJson<RawEvidence>(rawPath);
    const evidence = loadJson<ConformanceEvidence>(conformancePath);

    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-external-sequence-conformance',
      status: 'matched',
      safety: {
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        sourceWorkbookSaved: false,
        extractionWorkbookSaved: false,
      },
      runtimeDependency: {
        oracleRequiredByProduction: false,
        oracleRequiredToReplayCommittedEvidence: false,
        oracleRequiredToRegenerateGoldenEvidence: true,
      },
      replay: {
        executionMode: 'external-sequence',
        status: 'identical',
        requestedTrials: expectedTrialCount,
        completedTrials: expectedTrialCount,
        calculationErrors: 0,
      },
    });
    expect(Number.isNaN(Date.parse(evidence.generatedAt))).toBe(false);
    expect(evidence.sourceArtifact.path).toBe(rawPath);
    expect(evidence.sourceArtifact.sha256).toBe(sha256(rawPath));
    expect(evidence.trialMatrix.schemaVersion).toBe('oracle-trial-matrix/v1');
    expect(evidence.trialMatrix.source).toMatchObject({
      product: 'Oracle Crystal Ball',
      productVersion: '11.1.4323.0',
      workbookSha256: '0E1B0FF23F11CABE806EE8F59FE30F532437C857A6065E0EEE9C160D2B81764D',
    });
    expect(evidence.trialMatrix.source.workbookSha256).toBe(raw.source.workbookSha256);
    expect(evidence.trialMatrix.source.capturedAt).toBe(raw.capturedAt);
    expect(evidence.trialMatrix.modelIdentity).toMatchObject({
      modelId: 'gjb-defect-density-quantification',
      runtimeModelHash: 'fnv1a64:115180263d709dd1',
    });
    expect(evidence.trialMatrix.runConfiguration).toMatchObject({
      requestedTrials: expectedTrialCount,
      seed: 999,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    });
    expectContiguousTrialIndexes(evidence.trialMatrix.trialIndexes, expectedTrialCount);
    expect(Object.keys(evidence.trialMatrix.assumptions)).toHaveLength(3);
    expect(Object.keys(evidence.trialMatrix.expectedForecasts ?? {})).toHaveLength(3);
    expect(Object.keys(evidence.mapping.assumptions)).toEqual(['gjb-dd-a1', 'gjb-dd-a2', 'gjb-dd-a3']);
    expect(Object.keys(evidence.mapping.forecasts)).toEqual(['gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3']);

    for (const sequence of Object.values(evidence.trialMatrix.assumptions)) {
      expectContiguousTrialIndexes(sequence.trialIndexes, expectedTrialCount);
      expectFiniteSequence(sequence, expectedTrialCount);
    }
    for (const sequence of Object.values(evidence.trialMatrix.expectedForecasts ?? {})) {
      expectContiguousTrialIndexes(sequence.trialIndexes, expectedTrialCount);
      expectFiniteSequence(sequence, expectedTrialCount);
    }
    expect(evidence.replay.conformanceVersion).toBe(ORACLE_CONFORMANCE_RESULT_VERSION);
    expect(evidence.replay.simulationResultVersion).toBe('1.1.0');
    expect(Object.keys(evidence.replay.comparisons)).toHaveLength(3);
    for (const comparison of Object.values(evidence.replay.comparisons)) {
      expect(comparison).toMatchObject({
        status: 'identical',
        expectedAvailable: true,
        exactMatches: expectedTrialCount,
        firstDifferentTrial: null,
        maxAbsoluteDifference: 0,
        sequenceIdentical: true,
      });
    }
    for (const forecast of Object.values(evidence.replay.forecasts)) {
      expectContiguousTrialIndexes(forecast.trialIndexes, expectedTrialCount);
      expectFiniteSequence(forecast, expectedTrialCount);
    }
    expect(evidence.diagnostics.join('')).toMatch(/逐试验|严格相等/);
  });

  it('从 committed evidence 直接调用本地 runtime replay 时三项 Forecast 均 1000/1000 exact、零差异且零错误', () => {
    const evidence = loadJson<ConformanceEvidence>(conformancePath);
    const runtime = runtimeForGjb();
    expect(hashRuntimeModel(runtime)).toBe(evidence.trialMatrix.modelIdentity?.runtimeModelHash);

    const replay = runOracleConformanceReplay(
      runtime,
      evidence.trialMatrix,
      evidence.mapping,
    );
    expect(replay).toMatchObject({
      conformanceVersion: ORACLE_CONFORMANCE_RESULT_VERSION,
      resultVersion: ORACLE_CONFORMANCE_RESULT_VERSION,
      status: 'identical',
      executionMode: 'external-sequence',
      exactMatches: expectedTrialCount,
      sequenceIdentical: true,
      strictValueParity: true,
      firstDifferentTrial: null,
      maxAbsoluteDifference: 0,
      diagnostics: [],
    });

    const simulation = replay.simulation;
    expect(simulation).toBeDefined();
    expect(simulation).toMatchObject({
      resultVersion: '1.1.0',
      engineVersion: '0.2.0',
      samplingMethod: 'monte-carlo',
      modelId: runtime.id,
      seed: 999,
      requestedTrials: expectedTrialCount,
      completedTrials: expectedTrialCount,
      calculationErrors: 0,
      executionMode: 'external-sequence',
    });
    for (const series of Object.values(simulation!.forecasts)) {
      expectContiguousTrialIndexes(series.trialIndexes ?? [], expectedTrialCount);
      expectFiniteSequence(series, expectedTrialCount);
    }
    expect(Object.values(replay.comparisons ?? {})).toHaveLength(3);
    expect(Object.values(replay.comparisons ?? {}).every((comparison) => comparison.exactMatches === expectedTrialCount && comparison.maxAbsoluteDifference === 0)).toBe(true);
  });
});
