import { describe, expect, it } from 'vitest';
import { analyzeScenario, type ScenarioAnalysisResult } from '../src/engine/scenarios';
import { ENGINE_VERSION, runSimulation } from '../src/engine/simulation';
import type { SimulationResult } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);

function sourceResult(): SimulationResult {
  return runSimulation(runtime, 24, 20260821);
}

function session(simulationResult: SimulationResult, scenarioResult?: ScenarioAnalysisResult, scenarioSourceResult?: SimulationResult) {
  return {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    simulationResult,
    scenarioResult,
    scenarioSourceResult,
  };
}

function definition() {
  return {
    id: 'scenario-open-model',
    name: '收入增长率有效',
    targetForecastId: runtime.forecasts[0]!.id,
    conditions: [{ seriesId: runtime.assumptions[0]!.id, operator: 'greater-than-or-equal' as const, value: -1 }],
  };
}

function completedScenario() {
  const source = sourceResult();
  const analysis = analyzeScenario(source, definition());
  return { source, analysis };
}

function createSnapshot(analysis?: ScenarioAnalysisResult, source?: SimulationResult, simulationResult = source) {
  return createOpenModelDocument(
    workbook,
    session(simulationResult!, analysis, source),
    new Date('2026-08-21T00:00:00.000Z'),
  );
}

describe('.cbw.json 情景结果快照', () => {
  it('保存并解析真实完整零错误仿真绑定的情景，保留谱系、配置、映射且深拷贝', () => {
    const { source, analysis } = completedScenario();
    const restored = parseOpenModelDocument(JSON.stringify(createSnapshot(analysis, source)));
    const snapshot = restored.results.scenario;

    expect(snapshot).toEqual({
      ...analysis,
      sourceRunId: source.runId,
      modelHash: source.modelHash,
      resultVersion: source.resultVersion,
      runConfiguration: source.runConfiguration,
    });
    expect(snapshot).not.toBe(analysis);
    expect(snapshot?.definition).not.toBe(analysis.definition);
    expect(snapshot?.forecast).not.toBe(analysis.forecast);
    expect(snapshot?.forecast.values).not.toBe(analysis.forecast.values);
    expect(snapshot).toMatchObject({
      sourceRunId: source.runId,
      modelHash: source.modelHash,
      resultVersion: '1.1.0',
      runConfiguration: source.runConfiguration,
      totalTrials: source.completedTrials,
      matchedTrials: source.completedTrials,
      probability: 1,
      matchingTrialIndexesAreGlobal: true,
    });
    expect(snapshot?.matchingTrialPairs).toEqual(source.forecasts[runtime.forecasts[0]!.id]!.trialIndexes!.map((globalTrialIndex) => ({
      retainedPosition: globalTrialIndex,
      globalTrialIndex,
    })));

    analysis.forecast.values[0] = 999;
    analysis.matchingTrialPairs[0]!.globalTrialIndex = 999;
    expect(snapshot?.forecast.values[0]).not.toBe(999);
    expect(snapshot?.matchingTrialPairs[0]?.globalTrialIndex).not.toBe(999);
    expect(restored.runtime.engineVersion).toBe(ENGINE_VERSION);
  });

  it('拒绝伪造来源、配置、统计、映射、匹配数以及非完整仿真分母', () => {
    const { source, analysis } = completedScenario();
    const firstPair = analysis.matchingTrialPairs[0]!;
    const cases: Array<[string, ScenarioAnalysisResult, SimulationResult, string]> = [
      ['来源 runId', { ...analysis, sourceRunId: 'run-0123456789abcdef-zzzz' } as ScenarioAnalysisResult, source, 'sourceRunId 与来源仿真不一致'],
      ['模型哈希', { ...analysis, modelHash: 'fnv1a64:0123456789abcdee' } as ScenarioAnalysisResult, source, 'modelHash 与来源仿真不一致'],
      ['结果版本', { ...analysis, resultVersion: '0.0.0' } as ScenarioAnalysisResult, source, 'resultVersion 与来源仿真不一致'],
      ['运行配置', { ...analysis, runConfiguration: { ...source.runConfiguration!, seed: source.seed + 1 } } as ScenarioAnalysisResult, source, 'runConfiguration 与来源仿真不一致'],
      ['非有限统计', { ...analysis, forecast: { ...analysis.forecast, statistics: { ...analysis.forecast.statistics, mean: Number.NaN } } }, source, '必须仅包含有限的 JSON 安全值'],
      ['伪造目标值', { ...analysis, forecast: { ...analysis.forecast, values: [999, ...analysis.forecast.values.slice(1)] } }, source, '目标值与来源仿真重算结果不一致'],
      ['伪造配对', { ...analysis, matchingTrialPairs: [{ ...firstPair, retainedPosition: 1 }, ...analysis.matchingTrialPairs.slice(1)] }, source, 'matchingTrialPairs 必须按保留位置和全局试验号严格递增'],
      ['伪造匹配概率', { ...analysis, probability: 0.5 }, source, '匹配数量、概率或全局映射标记与来源仿真重算结果不一致'],
    ];

    for (const [name, invalid, matchingSource, diagnostic] of cases) {
      expect(() => createSnapshot(invalid, matchingSource), name).toThrow(diagnostic);
    }
    expect(() => createSnapshot(analysis)).toThrow('缺少来源仿真结果');
    expect(() => createSnapshot(analysis, { ...source, calculationErrors: 1 })).toThrow('仿真结果快照不能保存');
    expect(() => createSnapshot(analysis, { ...source, completedTrials: source.completedTrials - 1 })).toThrow('仿真结果快照不能保存');

    const zeroMatch = analyzeScenario(source, {
      ...definition(),
      id: 'scenario-zero',
      name: '无匹配',
      conditions: [{ seriesId: runtime.assumptions[0]!.id, operator: 'greater-than', value: Number.MAX_SAFE_INTEGER }],
    });
    expect(zeroMatch.matchedTrials).toBe(0);
    expect(() => createSnapshot(zeroMatch, source)).toThrow('零匹配结果不得保存');
  });

  it('拒绝情景与仿真不同源、目标或条件重算不一致', () => {
    const first = completedScenario();
    const otherSource = runSimulation(runtime, 24, 20260822);
    expect(() => createSnapshot(first.analysis, otherSource)).toThrow(/来源仿真不一致|来源仿真重算/);

    const renamedAnalysis = {
      ...first.analysis,
      forecast: { ...first.analysis.forecast, name: '被篡改的预测' },
    };
    expect(() => createSnapshot(renamedAnalysis, first.source)).toThrow('目标预测与来源模型对象不一致');

    const changedDefinition = {
      ...first.analysis,
      definition: {
        ...first.analysis.definition,
        conditions: [{ ...first.analysis.definition.conditions[0]!, value: Number.MAX_SAFE_INTEGER }],
      },
    };
    expect(() => createSnapshot(changedDefinition, first.source)).toThrow(/匹配数量|目标值|零匹配/);
  });
});
