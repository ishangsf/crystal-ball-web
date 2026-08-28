import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, runSimulation } from '../src/engine/simulation';
import { analyzeTornado, type TornadoAnalysisResult } from '../src/engine/tornado';
import type { SimulationResult } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);

function sourceResult(): SimulationResult {
  return runSimulation(runtime, 24, 20260821);
}

function session(tornadoResult?: TornadoAnalysisResult, tornadoSourceResult?: SimulationResult) {
  return {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    tornadoResult,
    tornadoSourceResult,
  };
}

function createSnapshot(analysis?: TornadoAnalysisResult, source?: SimulationResult) {
  return createOpenModelDocument(workbook, session(analysis, source), new Date('2026-08-21T00:00:00.000Z'));
}

function completedAnalysis() {
  const source = sourceResult();
  const targetForecastId = runtime.forecasts[0]!.id;
  return { source, analysis: analyzeTornado(source, { targetForecastId, lowPercentile: 0.1, highPercentile: 0.9 }) };
}

describe('.cbw.json 龙卷风结果快照', () => {
  it('保存并解析完整真实分析，保留来源/配置/试验配对且深拷贝', () => {
    const { source, analysis } = completedAnalysis();
    const restored = parseOpenModelDocument(JSON.stringify(createSnapshot(analysis, source)));
    const snapshot = restored.results.tornado;

    expect(snapshot).toEqual(analysis);
    expect(snapshot).not.toBe(analysis);
    expect(snapshot?.items).not.toBe(analysis.items);
    expect(snapshot?.trialIndexes).toEqual(source.forecasts[analysis.target.id]!.trialIndexes);
    expect(snapshot).toMatchObject({
      resultVersion: 'tornado-1.0.0',
      sourceRunId: source.runId,
      modelHash: source.modelHash,
      engineVersion: ENGINE_VERSION,
      sourceResultVersion: source.resultVersion,
      sourceRunConfiguration: source.runConfiguration,
      totalTrials: source.completedTrials,
      retainedTrials: source.completedTrials - source.calculationErrors,
    });

    analysis.items[0]!.impact = 999;
    analysis.items[0]!.lowTrials[0]!.globalTrialIndex = 999;
    expect(snapshot?.items[0]?.impact).not.toBe(999);
    expect(snapshot?.items[0]?.lowTrials[0]?.globalTrialIndex).not.toBe(999);
  });

  it('拒绝无效映射、来源谱系、配置、非有限影响及伪造试验对', () => {
    const { source, analysis } = completedAnalysis();
    const cases: Array<[string, TornadoAnalysisResult, SimulationResult, string]> = [
      ['来源 runId', { ...analysis, sourceRunId: 'run-0123456789abcdef-zzzz' }, source, '来源运行标识、模型哈希或结果版本不一致'],
      ['模型哈希', { ...analysis, modelHash: 'fnv1a64:0123456789abcdee' }, source, '来源运行标识、模型哈希或结果版本不一致'],
      ['配置', { ...analysis, sourceRunConfiguration: { ...analysis.sourceRunConfiguration, seed: analysis.sourceRunConfiguration.seed + 1 } }, source, '来源运行配置不一致'],
      ['非有限影响', { ...analysis, items: [{ ...analysis.items[0]!, impact: Number.NaN }, ...analysis.items.slice(1)] }, source, '包含非有限统计值'],
      ['伪造配对', { ...analysis, items: [{ ...analysis.items[0]!, lowTrials: [{ ...analysis.items[0]!.lowTrials[0]!, globalTrialIndex: 999 }, ...analysis.items[0]!.lowTrials.slice(1)] }, ...analysis.items.slice(1)] }, source, '未对应全局 0-based 索引映射'],
    ];

    for (const [name, invalid, matchingSource, diagnostic] of cases) {
      expect(() => createSnapshot(invalid, matchingSource), name).toThrow(diagnostic);
    }
    expect(() => createSnapshot(analysis)).toThrow('缺少来源仿真结果');
    expect(() => createSnapshot(analysis, { ...source, completedTrials: source.completedTrials - 1 })).toThrow('来源试验计数或计算错误数不一致');
  });

  it('允许高分位为 100% 时保留最后一个高分位样本并恢复快照', () => {
    const source = sourceResult();
    const targetForecastId = runtime.forecasts[0]!.id;
    const analysis = analyzeTornado(source, { targetForecastId, lowPercentile: 0.1, highPercentile: 1 });
    expect(analysis.items.every((item) => item.highTrialCount >= 1)).toBe(true);
    const restored = parseOpenModelDocument(JSON.stringify(createSnapshot(analysis, source)));
    expect(restored.results.tornado?.highPercentile).toBe(1);
    expect(restored.results.tornado?.items.every((item) => item.highTrialCount >= 1)).toBe(true);
  });
});
