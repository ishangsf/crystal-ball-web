import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, runSimulation } from '../src/engine/simulation';
import type { SimulationResult } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);

function result() {
  return runSimulation(runtime, 24, 20260821);
}

function documentWith(simulationResult?: SimulationResult) {
  return createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    simulationResult,
  }, new Date('2026-08-21T00:00:00.000Z'));
}

describe('.cbw.json simulation 结果快照', () => {
  it('保存并解析完整零错误的真实运行，保留系列/谱系且深拷贝', () => {
    const original = result();
    const restored = parseOpenModelDocument(JSON.stringify(documentWith(original)));
    const snapshot = restored.results.simulation;

    expect(snapshot).toEqual(original);
    expect(snapshot).not.toBe(original);
    expect(snapshot?.forecasts).not.toBe(original.forecasts);
    expect(snapshot).toMatchObject({
      modelId: workbook.id,
      modelName: workbook.name,
      engineVersion: ENGINE_VERSION,
      requestedTrials: 24,
      completedTrials: 24,
      calculationErrors: 0,
      runConfiguration: { requestedTrials: 24, seed: 20260821 },
    });
    for (const series of [...Object.values(snapshot!.assumptions), ...Object.values(snapshot!.forecasts)]) {
      expect(series.values).toHaveLength(24);
      expect(series.trialIndexes).toEqual(Array.from({ length: 24 }, (_, index) => index));
    }

    original.forecasts[runtime.forecasts[0]!.id]!.values[0] = 999;
    expect(snapshot?.forecasts[runtime.forecasts[0]!.id]!.values[0]).not.toBe(999);
  });

  it('拒绝伪谱系、模型/引擎/配置不一致、非有限统计或分箱、错误及未完成结果', () => {
    const complete = result();
    const forecastId = runtime.forecasts[0]!.id;
    const assumptionId = runtime.assumptions[0]!.id;
    const cases: Array<[string, SimulationResult, string]> = [
      ['伪 runId', { ...complete, runId: 'run-invalid' }, 'runId 格式无效'],
      ['伪模型哈希', { ...complete, modelHash: 'fnv1a64:0123456789abcdee' }, 'modelHash 与文档模型对象和假设分布不一致'],
      ['引擎不一致', { ...complete, engineVersion: 'other-engine' }, '引擎版本必须与文档 runtime 一致'],
      ['配置不一致', { ...complete, runConfiguration: { ...complete.runConfiguration!, seed: 7 } }, '运行配置与顶层字段不一致'],
      ['非有限统计', { ...complete, forecasts: { ...complete.forecasts, [forecastId]: { ...complete.forecasts[forecastId]!, statistics: { ...complete.forecasts[forecastId]!.statistics, mean: Number.NaN } } } }, '必须仅包含有限的 JSON 安全值'],
      ['非有限分箱', { ...complete, assumptions: { ...complete.assumptions, [assumptionId]: { ...complete.assumptions[assumptionId]!, histogram: [{ ...complete.assumptions[assumptionId]!.histogram[0]!, density: Number.POSITIVE_INFINITY }, ...complete.assumptions[assumptionId]!.histogram.slice(1)] } } }, '必须仅包含有限的 JSON 安全值'],
      ['索引映射错误', { ...complete, forecasts: { ...complete.forecasts, [forecastId]: { ...complete.forecasts[forecastId]!, trialIndexes: [1, ...complete.forecasts[forecastId]!.trialIndexes!.slice(1)] } } }, '全局试验索引必须完整且连续'],
      ['存在错误', { ...complete, calculationErrors: 1 }, '存在计算错误的仿真结果不得保存为快照'],
      ['未完成', { ...complete, completedTrials: 23 }, '必须完成全部请求试验'],
    ];

    for (const [name, invalid, diagnostic] of cases) {
      expect(() => documentWith(invalid), name).toThrow(diagnostic);
    }
  });
});
