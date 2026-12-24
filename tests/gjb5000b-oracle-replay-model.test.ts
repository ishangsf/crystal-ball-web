import { readArtifactJson } from './helpers/artifactJson';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hashRuntimeModel, SIMULATION_RESULT_VERSION } from '../src/engine/lineage';
import { oracleGjbReference } from './helpers/oracleGjbReference';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const replayPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json', import.meta.url));
const conformancePath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-conformance.json', import.meta.url));
const rawMatrixPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-trial-matrix-raw.json', import.meta.url));
const trialCount = 1000;
const trialIndexes = Array.from({ length: trialCount }, (_, index) => index);

type TrialSeries = { values: number[]; trialIndexes: number[] };
type RawTrialSeries = { values: number[] };

type RawMatrixArtifact = {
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
    precisionControl: boolean;
    runUserMacros: boolean;
  };
  trialMatrix: {
    status: string;
    executionMode: string;
    trialIndexes: number[];
    forecasts: Record<string, RawTrialSeries>;
    sourceWorkbookSaved: boolean;
    extractionWorkbookSaved: boolean;
  };
};

type ConformanceArtifact = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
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
  trialMatrix: {
    schemaVersion: string;
    source: { product: string; productVersion: string; workbookSha256: string; capturedAt: string };
    modelIdentity: { modelId: string; runtimeModelHash: string };
    runConfiguration: {
      requestedTrials: number;
      samplingMethod: string;
      seed: number;
      useSameRandomNumbers: boolean;
      percentileDirection: string;
    };
    expectedForecasts: Record<string, TrialSeries>;
    trialIndexes: number[];
  };
  mapping: { forecasts: Record<string, string> };
  replay: {
    executionMode: string;
    modelHash: string;
    simulationResultVersion: string;
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
    status: string;
  };
};

function loadJson<T>(path: string): T {
  expect(existsSync(path), path).toBe(true);
  return readArtifactJson(path) as T;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function gjbRuntimeHashes() {
  const workbook = oracleGjbReference();
  expect(workbook).toBeDefined();
  const sourceSheetCells = Object.fromEntries(workbook!.sheets.map((sheet) => [
    sheet,
    sheet === workbook!.activeSheet ? workbook!.cells : (workbook!.sheetCells?.[sheet] ?? {}),
  ]));
  const recalculated = recalculateWorkbookCells(structuredClone(sourceSheetCells), {
    preserveValuesOnEvaluationError: false,
    definedNames: workbook!.definedNames,
  });
  expect(recalculated.diagnostics).toEqual([]);
  const normalizedWorkbook = {
    ...workbook!,
    cells: structuredClone(recalculated.sheetCells[workbook!.activeSheet] ?? {}),
    sheetCells: structuredClone(recalculated.sheetCells),
  };
  return {
    sourceFixtureHash: hashRuntimeModel(buildRuntimeModel(workbook!, workbook!.cells)),
    normalizedHash: hashRuntimeModel(buildRuntimeModel(normalizedWorkbook, normalizedWorkbook.cells)),
  };
}

describe('GJB 5000B Oracle external-sequence replay 开放模型', () => {
  it('通过真实 open-model parser，并绑定采集时锁定的 GJB 模型哈希与完整 1000 次成功谱系', () => {
    const document = parseOpenModelDocument(readFileSync(replayPath, 'utf8'));
    const simulation = document.results.simulation;
    expect(simulation).toBeDefined();

    const { normalizedHash } = gjbRuntimeHashes();
    expect(simulation).toMatchObject({
      resultVersion: SIMULATION_RESULT_VERSION,
      modelId: 'gjb-defect-density-quantification',
      modelName: 'GJB 5000B 质量目标与缺陷密度量化',
      modelHash: normalizedHash,
      engineVersion: '0.2.0',
      executionMode: 'external-sequence',
      samplingMethod: 'monte-carlo',
      percentileDirection: 'below',
      seed: 999,
      requestedTrials: trialCount,
      completedTrials: trialCount,
      calculationErrors: 0,
      runConfiguration: {
        requestedTrials: trialCount,
        seed: 999,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
    });
    expect(simulation!.runId).toMatch(/^run-[0-9a-f]{16}-\d{4}$/);
    expect(Object.keys(simulation!.forecasts)).toEqual(['gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3']);
    expect(Object.values(simulation!.forecasts).every((forecast) => forecast.values.length === trialCount)).toBe(true);
    expect(Object.values(simulation!.forecasts).every((forecast) => forecast.values.every(Number.isFinite))).toBe(true);
  });

  it('逐项回查 raw trial matrix SHA、连续索引和三项 Forecast 原始序列', () => {
    const raw = loadJson<RawMatrixArtifact>(rawMatrixPath);
    const conformance = loadJson<ConformanceArtifact>(conformancePath);
    const simulation = parseOpenModelDocument(readFileSync(replayPath, 'utf8')).results.simulation!;
    const { sourceFixtureHash, normalizedHash } = gjbRuntimeHashes();

    expect(conformance.sourceArtifact).toEqual({ path: rawMatrixPath, sha256: sha256(rawMatrixPath) });
    expect(conformance).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-external-sequence-conformance',
      status: 'matched',
      trialMatrix: {
        schemaVersion: 'oracle-trial-matrix/v1',
        modelIdentity: {
          modelId: simulation.modelId,
          runtimeModelHash: sourceFixtureHash,
        },
      },
      replay: {
        executionMode: 'external-sequence',
        modelHash: sourceFixtureHash,
        simulationResultVersion: simulation.resultVersion,
        requestedTrials: trialCount,
        completedTrials: trialCount,
        calculationErrors: 0,
        status: 'identical',
      },
    });
    expect(simulation.modelHash).toBe(normalizedHash);
    expect(simulation.modelHash).not.toBe(sourceFixtureHash);
    expect(raw.trialMatrix.trialIndexes).toEqual(trialIndexes);
    expect(conformance.trialMatrix.trialIndexes).toEqual(trialIndexes);

    for (const [forecastId, externalReference] of Object.entries(conformance.mapping.forecasts)) {
      const restored = simulation.forecasts[forecastId]!;
      const expected = conformance.trialMatrix.expectedForecasts[externalReference]!;
      const rawSequence = raw.trialMatrix.forecasts[externalReference]!;
      expect(restored.id).toBe(forecastId);
      expect(restored.trialIndexes).toEqual(trialIndexes);
      expect(restored.trialIndexes).toEqual(expected.trialIndexes);
      expect(restored.trialIndexes).toEqual(raw.trialMatrix.trialIndexes);
      expect(restored.values).toEqual(expected.values);
      expect(restored.values).toEqual(rawSequence.values);
    }
  });

  it('保留公开 DevKit 来源安全边界，并明确仅重建 golden 时依赖 Oracle', () => {
    const raw = loadJson<RawMatrixArtifact>(rawMatrixPath);
    const conformance = loadJson<ConformanceArtifact>(conformancePath);
    const replayText = readFileSync(replayPath, 'utf8');
    const simulation = parseOpenModelDocument(replayText).results.simulation!;

    expect(raw).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'gjb5000b-oracle-public-devkit-run',
      status: 'completed',
      source: {
        product: 'Oracle Crystal Ball',
        crystalBallVersion: '11.1.4323.0',
        disposableDerivedWorkbook: true,
        workbookReadOnly: false,
        sourceWorkbookModified: false,
        sourceWorkbookVbaExecuted: false,
        privatePayloadPersisted: false,
        automationSecurity: 3,
        externalLinksUpdated: false,
      },
      runConfiguration: {
        trials: trialCount,
        seed: 999,
        useSameRandomNumbers: true,
        samplingMethod: 'monte-carlo',
        percentileDirection: 'below',
        precisionControl: false,
        runUserMacros: false,
      },
      trialMatrix: {
        status: 'completed',
        executionMode: 'external-sequence',
        sourceWorkbookSaved: false,
        extractionWorkbookSaved: false,
      },
    });
    expect(conformance.safety).toEqual({
      sourceWorkbookModified: false,
      sourceWorkbookVbaExecuted: false,
      privatePayloadPersisted: false,
      sourceWorkbookSaved: false,
      extractionWorkbookSaved: false,
    });
    expect(conformance.runtimeDependency).toEqual({
      oracleRequiredByProduction: false,
      oracleRequiredToReplayCommittedEvidence: false,
      oracleRequiredToRegenerateGoldenEvidence: true,
    });
    expect(simulation.source).toEqual({
      product: conformance.trialMatrix.source.product,
      productVersion: conformance.trialMatrix.source.productVersion,
      workbookSha256: conformance.trialMatrix.source.workbookSha256,
      capturedAt: conformance.trialMatrix.source.capturedAt,
    });
    expect(simulation.mapping.forecasts).toEqual(conformance.mapping.forecasts);
    expect(replayText).not.toMatch(/CB_DATA_|CB_[A-Z0-9_]+/);
    expect(replayText).not.toMatch(/CBDevKit\.xla|Program Files[\\/]Oracle/i);
  });
});
