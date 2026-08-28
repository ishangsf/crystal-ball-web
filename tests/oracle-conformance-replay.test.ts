import { describe, expect, it } from 'vitest';
import { hashRuntimeModel } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import {
  ORACLE_CONFORMANCE_RESULT_VERSION,
  runOracleConformanceReplay,
} from '../src/engine/oracleConformance';
import type {
  OracleConformanceMapping,
  OracleTrialMatrix,
} from '../src/engine/oracleConformance';
import type { RuntimeModel } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';

type ReplayMatrix = OracleTrialMatrix;
type ReplayMapping = OracleConformanceMapping;
type ReplayResult = ReturnType<typeof runOracleConformanceReplay>;

const SOURCE_SHA256 = 'A'.repeat(64);
const CAPTURED_AT = '2026-08-25T00:00:00.000Z';

type TrialFixture = {
  model: RuntimeModel;
  matrix: ReplayMatrix;
  mapping: ReplayMapping;
  expectedRows: Array<Record<string, number>>;
};

/**
 * Keep the test fixture readable while the public matrix contract remains a
 * serializable input boundary. The cast deliberately prevents the fixture
 * from depending on implementation-private helper types.
 */
function matrix(value: Record<string, unknown>): ReplayMatrix {
  return value as ReplayMatrix;
}

function mapping(value: Record<string, unknown>): ReplayMapping {
  return value as ReplayMapping;
}

function replaySimulation(result: ReplayResult): Record<string, any> {
  const candidate = result as unknown as { replay?: Record<string, any> };
  expect(candidate.replay, '回放必须返回完整的 replay simulation 谱系。').toBeDefined();
  return candidate.replay!;
}

function conformanceFields(result: ReplayResult): Record<string, any> {
  return result as unknown as Record<string, any>;
}

function metadata(model: RuntimeModel, trialIndexes: number[], overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 'oracle-trial-matrix/v1',
    source: {
      product: 'Oracle Crystal Ball',
      productVersion: '11.1.4323.0',
      workbookSha256: SOURCE_SHA256,
      capturedAt: CAPTURED_AT,
    },
    modelIdentity: {
      modelId: model.id,
      runtimeModelHash: hashRuntimeModel(model),
    },
    runConfiguration: {
      requestedTrials: trialIndexes.length,
      samplingMethod: 'monte-carlo',
      seed: 999,
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    },
    ...overrides,
  };
}

function trialSequence(values: number[], trialIndexes = [0, 1, 2]) {
  return { trialIndexes, values };
}

function minimalFixture(): TrialFixture {
  const expectedRows = [{ input: 2 }, { input: 3 }, { input: 5 }];
  const model: RuntimeModel = {
    id: 'oracle-replay-minimal',
    name: '逐试验回放最小模型',
    assumptions: [{
      id: 'input',
      name: '输入',
      address: 'A1',
      distribution: { type: 'uniform', minimum: 0, maximum: 10 },
    }],
    forecasts: [{ id: 'output', name: '输出', address: 'B1' }],
    evaluate: (assumptions) => ({ output: assumptions.input * 10 }),
  };

  return {
    model,
    expectedRows,
    matrix: matrix({
      ...metadata(model, [0, 1, 2]),
      assumptions: { oracleInput: trialSequence(expectedRows.map((row) => row.input)) },
      expectedForecasts: { oracleOutput: trialSequence([20, 30, 50]) },
    }),
    mapping: mapping({
      assumptions: { input: 'oracleInput' },
      forecasts: { output: 'oracleOutput' },
    }),
  };
}

function gjbFixture(): TrialFixture {
  const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
  if (!workbook) throw new Error('缺少 GJB 5000B 缺陷密度内置模型 fixture。');
  const model = buildRuntimeModel(workbook, workbook.cells);
  const expectedRows: Array<Record<string, number>> = [
    { 'gjb-dd-a1': 10, 'gjb-dd-a2': 20, 'gjb-dd-a3': 30 },
    { 'gjb-dd-a1': 15, 'gjb-dd-a2': 25, 'gjb-dd-a3': 35 },
    { 'gjb-dd-a1': 21, 'gjb-dd-a2': 27, 'gjb-dd-a3': 13 },
  ];
  const expectedForecastRows = expectedRows.map((row) => model.evaluate(row));
  const externalAssumptions = Object.fromEntries(model.assumptions.map((assumption) => [
    `oracle-${assumption.id}`,
    trialSequence(expectedRows.map((row) => row[assumption.id]!)),
  ]));
  const externalForecasts = Object.fromEntries(model.forecasts.map((forecast) => [
    `oracle-${forecast.id}`,
    trialSequence(expectedForecastRows.map((row) => row[forecast.id]!)),
  ]));

  return {
    model,
    expectedRows,
    matrix: matrix({
      ...metadata(model, [0, 1, 2]),
      assumptions: externalAssumptions,
      expectedForecasts: externalForecasts,
    }),
    mapping: mapping({
      assumptions: Object.fromEntries(model.assumptions.map((assumption) => [assumption.id, `oracle-${assumption.id}`])),
      forecasts: Object.fromEntries(model.forecasts.map((forecast) => [forecast.id, `oracle-${forecast.id}`])),
    }),
  };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

describe('Oracle 外部逐试验矩阵严格回放', () => {
  it('按 0-based 外部假设序列逐试验驱动真实 evaluator，并返回完整 simulation lineage', () => {
    const fixture = minimalFixture();
    const calls: Array<Record<string, number>> = [];
    const model: RuntimeModel = {
      ...fixture.model,
      evaluate: (assumptions) => {
        calls.push({ ...assumptions });
        return { output: assumptions.input * 10 };
      },
    };
    const result = runOracleConformanceReplay(model, fixture.matrix, fixture.mapping);
    const simulation = replaySimulation(result);
    const fields = conformanceFields(result);

    expect(calls).toEqual(fixture.expectedRows);
    expect(fields).toMatchObject({
      conformanceVersion: ORACLE_CONFORMANCE_RESULT_VERSION,
      status: 'identical',
      executionMode: 'external-sequence',
      exactMatches: 3,
      sequenceIdentical: true,
      strictValueParity: true,
      firstDifferentTrial: null,
      maxAbsoluteDifference: 0,
      diagnostics: expect.any(Array),
    });
    expect(simulation).toMatchObject({
      resultVersion: '1.1.0',
      runId: expect.stringMatching(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/),
      modelHash: hashRuntimeModel(model),
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      engineVersion: '0.2.0',
      samplingMethod: 'monte-carlo',
      executionMode: 'external-sequence',
      modelId: model.id,
      modelName: model.name,
      seed: 999,
      requestedTrials: 3,
      completedTrials: 3,
      calculationErrors: 0,
      runConfiguration: {
        requestedTrials: 3,
        seed: 999,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
    });
    expect(simulation.source).toEqual({
      product: 'Oracle Crystal Ball',
      productVersion: '11.1.4323.0',
      workbookSha256: SOURCE_SHA256,
      capturedAt: CAPTURED_AT,
    });
    expect(simulation.mapping).toEqual({
      assumptions: { input: 'oracleInput' },
      forecasts: { output: 'oracleOutput' },
    });
    expect(simulation.assumptions.input.values).toEqual([2, 3, 5]);
    expect(simulation.assumptions.input.trialIndexes).toEqual([0, 1, 2]);
    expect(simulation.forecasts.output.values).toEqual([20, 30, 50]);
    expect(simulation.forecasts.output.trialIndexes).toEqual([0, 1, 2]);
    expect(Object.values(simulation.forecasts).every((series: any) => series.values.every(Number.isFinite))).toBe(true);
  });

  it('expected forecasts 完全相同时 exactMatches=N、sequenceIdentical 和 strictValueParity 均为 true', () => {
    const fixture = minimalFixture();
    const result = runOracleConformanceReplay(fixture.model, fixture.matrix, fixture.mapping);
    const fields = conformanceFields(result);

    expect(fields).toMatchObject({
      status: 'identical',
      exactMatches: 3,
      sequenceIdentical: true,
      strictValueParity: true,
      firstDifferentTrial: null,
      maxAbsoluteDifference: 0,
    });
  });

  it('只篡改一个预测值时报告 1-based firstDifferentTrial、有限最大差值且严格对标失败', () => {
    const fixture = minimalFixture();
    const tampered = clone(fixture.matrix) as any;
    tampered.expectedForecasts.oracleOutput.values[1] += 0.25;
    const result = runOracleConformanceReplay(fixture.model, tampered, fixture.mapping);
    const fields = conformanceFields(result);

    expect(fields).toMatchObject({
      status: 'different',
      exactMatches: 2,
      sequenceIdentical: false,
      strictValueParity: false,
      firstDifferentTrial: 2,
    });
    expect(fields.maxAbsoluteDifference).toBe(0.25);
    expect(Number.isFinite(fields.maxAbsoluteDifference)).toBe(true);
    expect(fields.diagnostics.join('')).toMatch(/第\s*2\s*次试验|差异|不一致/);
  });

  it('缺少 expected forecasts 时只能是 unavailable，绝不能判为通过', () => {
    const fixture = minimalFixture();
    const unavailable = clone(fixture.matrix) as any;
    delete unavailable.expectedForecasts;
    const result = runOracleConformanceReplay(fixture.model, unavailable, fixture.mapping);
    const fields = conformanceFields(result);

    expect(fields.status).toBe('unavailable');
    expect(fields.strictValueParity).toBe(false);
    expect(fields.sequenceIdentical).toBe(false);
    expect(fields.exactMatches).toBe(0);
    expect(fields.status).not.toBe('identical');
    expect(fields.diagnostics.join('')).toMatch(/expected|预测|黄金|缺少/i);
  });

  it('GJB 5000B 内置 runtime evaluator 可由外部矩阵重放且所有 Forecast 逐试验一致', () => {
    const fixture = gjbFixture();
    const result = runOracleConformanceReplay(fixture.model, fixture.matrix, fixture.mapping);
    const simulation = replaySimulation(result);
    const fields = conformanceFields(result);

    expect(fields).toMatchObject({
      status: 'identical',
      executionMode: 'external-sequence',
      exactMatches: 3,
      sequenceIdentical: true,
      strictValueParity: true,
    });
    expect(simulation.calculationErrors).toBe(0);
    expect(Object.values(simulation.forecasts)).toHaveLength(fixture.model.forecasts.length);
    for (const forecast of fixture.model.forecasts) {
      expect(simulation.forecasts[forecast.id]?.trialIndexes).toEqual([0, 1, 2]);
      expect(simulation.forecasts[forecast.id]?.values).toEqual(
        (fixture.matrix as any).expectedForecasts[`oracle-${forecast.id}`].values,
      );
    }
  });

  const invalidCases: Array<[string, (matrix: any, mapping: any) => void, RegExp]> = [
    ['模型 id 不匹配', (candidate) => { candidate.modelIdentity.modelId = 'other-model'; }, /模型.*id|模型.*不一致/],
    ['模型 hash 不匹配', (candidate) => { candidate.modelIdentity.runtimeModelHash = 'fnv1a64:0000000000000000'; }, /模型.*hash|哈希|模型.*不一致/i],
    ['SHA 摘要格式非法', (candidate) => { candidate.source.workbookSha256 = 'not-a-sha256'; }, /SHA|sha|摘要/i],
    ['capturedAt 非法', (candidate) => { candidate.source.capturedAt = '不是时间'; }, /capturedAt|时间|采集/i],
    ['samplingMethod 非 monte-carlo', (candidate) => { candidate.runConfiguration.samplingMethod = 'latin-hypercube'; }, /monte|抽样|采样/i],
    ['假设序列长度不一致', (candidate) => { candidate.assumptions.oracleInput.values.pop(); }, /长度|数量|试验/i],
    ['expected forecast 含非有限值', (candidate) => { candidate.expectedForecasts.oracleOutput.values[1] = Number.NaN; }, /有限|NaN|预测/i],
    ['缺少假设映射', (_candidate, candidateMapping) => { delete candidateMapping.assumptions.input; }, /mapping|映射|assumptions|假设/i],
    ['重复假设映射', (_candidate, candidateMapping) => { candidateMapping.assumptions = [{ modelId: 'input', externalId: 'oracleInput' }, { modelId: 'input', externalId: 'oracleOther' }]; }, /重复|映射|一对一/i],
    ['trialIndexes 非连续', (candidate) => { candidate.assumptions.oracleInput.trialIndexes = [0, 2, 3]; }, /trialIndexes|试验索引|连续/i],
  ];

  it.each(invalidCases)('%s 时中文诊断并 fail-closed', (_label, mutate, diagnostic) => {
    const fixture = minimalFixture();
    const candidateMatrix = clone(fixture.matrix) as any;
    const candidateMapping = clone(fixture.mapping) as any;
    mutate(candidateMatrix, candidateMapping);

    expect(() => runOracleConformanceReplay(fixture.model, candidateMatrix, candidateMapping))
      .toThrow(diagnostic);
  });

  it('普通 runSimulation 在严格回放前后保持相同固定种子行为', () => {
    const fixture = minimalFixture();
    const before = runSimulation(fixture.model, 8, 20260825);
    runOracleConformanceReplay(fixture.model, fixture.matrix, fixture.mapping);
    const after = runSimulation(fixture.model, 8, 20260825);

    expect(after.assumptions.input.values).toEqual(before.assumptions.input.values);
    expect(after.forecasts.output.values).toEqual(before.forecasts.output.values);
    expect(after.forecasts.output.trialIndexes).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(after.calculationErrors).toBe(0);
    expect(after.samplingMethod).toBe('monte-carlo');
  });
});
