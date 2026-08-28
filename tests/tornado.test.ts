import { describe, expect, it } from 'vitest';
import { analyzeTornado } from '../src/engine/tornado';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel, SimulationResult, SimulationSeries } from '../src/engine/types';

const runtimeModel: RuntimeModel = {
  id: 'tornado-contract', name: '龙卷风分析合同',
  assumptions: [
    { id: 'positive', name: 'Alpha 正向', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 1 } },
    { id: 'negative', name: 'Beta 反向', address: 'A2', distribution: { type: 'uniform', minimum: 0, maximum: 1 } },
    { id: 'constant', name: 'Gamma 常量', address: 'A3', distribution: { type: 'constant', value: 5 } },
  ],
  forecasts: [{ id: 'target', name: '目标预测', address: 'B1', unit: '元' }],
  evaluate: (sampled) => ({ target: sampled.positive - sampled.negative }),
};

const retainedIndexes = [0, 1, 3, 4, 6, 7];

function setSeries(series: SimulationSeries, values: number[], indexes = retainedIndexes) {
  series.values = [...values];
  series.trialIndexes = [...indexes];
}

function currentResult(): SimulationResult {
  const result = runSimulation(runtimeModel, 8, 20260821, 'monte-carlo', undefined, 'below', true);
  result.calculationErrors = 2;
  setSeries(result.assumptions.positive, [1, 2, 3, 4, 5, 6]);
  setSeries(result.assumptions.negative, [6, 5, 4, 3, 2, 1]);
  setSeries(result.assumptions.constant, [5, 5, 5, 5, 5, 5]);
  setSeries(result.forecasts.target, [10, 20, 30, 40, 50, 60]);
  return result;
}

function clone(): SimulationResult {
  return structuredClone(currentResult());
}

describe('ANA-010 龙卷风确定性分析合同', () => {
  it('按压缩成功序列的共同全局试验索引计算低/高分位子集、双向差值和排序', () => {
    const result = analyzeTornado(currentResult(), { targetForecastId: 'target', lowPercentile: 0.2, highPercentile: 0.8 });

    expect(result).toMatchObject({ totalTrials: 8, retainedTrials: 6, calculationErrors: 2, baselineTargetMean: 35 });
    expect(result.trialIndexes).toEqual(retainedIndexes);
    expect(result.items.map((item) => item.assumptionId)).toEqual(['positive', 'negative', 'constant']);
    expect(result.items[0]).toMatchObject({
      lowValue: 1.5, highValue: 5.5, lowTargetMean: 15, highTargetMean: 55,
      lowDelta: -20, highDelta: 20, impact: 40, lowTrialCount: 2, highTrialCount: 2,
      lowTrials: [{ retainedPosition: 0, globalTrialIndex: 0 }, { retainedPosition: 1, globalTrialIndex: 1 }],
      highTrials: [{ retainedPosition: 4, globalTrialIndex: 6 }, { retainedPosition: 5, globalTrialIndex: 7 }],
      diagnostic: null,
    });
    expect(result.items[1]).toMatchObject({ lowTargetMean: 55, highTargetMean: 15, lowDelta: 20, highDelta: -20, impact: -40 });
  });

  it('绝对影响 tie 按模型原始假设顺序稳定排序，不受名称或 id 字典序影响', () => {
    const source = currentResult();
    source.assumptions.positive.name = '同名';
    source.assumptions.negative.name = '同名';
    source.assumptions.positive.id = 'z-id';
    source.assumptions.negative.id = 'a-id';
    const result = analyzeTornado(source, { targetForecastId: 'target', lowPercentile: 0.2, highPercentile: 0.8 });
    expect(result.items.slice(0, 2).map((item) => ({ id: item.assumptionId, modelOrder: item.modelOrder }))).toEqual([
      { id: 'z-id', modelOrder: 0 },
      { id: 'a-id', modelOrder: 1 },
    ]);
  });

  it('常量假设使用全部同时有效试验并给出零影响诊断', () => {
    const result = analyzeTornado(currentResult(), { targetForecastId: 'target', lowPercentile: 0.2, highPercentile: 0.8 });
    const constant = result.items.find((item) => item.assumptionId === 'constant')!;
    expect(constant).toMatchObject({
      lowValue: 5, highValue: 5, lowTargetMean: 35, highTargetMean: 35,
      lowDelta: 0, highDelta: 0, impact: 0, lowTrialCount: 6, highTrialCount: 6,
    });
    const allPairs = retainedIndexes.map((globalTrialIndex, retainedPosition) => ({ retainedPosition, globalTrialIndex }));
    expect(constant.lowTrials).toEqual(allPairs);
    expect(constant.highTrials).toEqual(allPairs);
    expect(constant.diagnostic).toMatch(/常量.*影响按 0 处理/);
  });

  it('允许 0/100% 分位边界，并保留极端子集的全局试验索引谱系', () => {
    const result = analyzeTornado(currentResult(), { targetForecastId: 'target', lowPercentile: 0, highPercentile: 1 });
    const positive = result.items.find((item) => item.assumptionId === 'positive')!;
    const negative = result.items.find((item) => item.assumptionId === 'negative')!;

    expect(positive).toMatchObject({
      lowTrialCount: 1,
      highTrialCount: 1,
      lowValue: 1,
      highValue: 6,
      lowTrials: [{ retainedPosition: 0, globalTrialIndex: 0 }],
      highTrials: [{ retainedPosition: 5, globalTrialIndex: 7 }],
    });
    expect(negative).toMatchObject({
      lowTrialCount: 1,
      highTrialCount: 1,
      lowValue: 1,
      highValue: 6,
      lowTrials: [{ retainedPosition: 5, globalTrialIndex: 7 }],
      highTrials: [{ retainedPosition: 0, globalTrialIndex: 0 }],
    });
    expect(result.items.every((item) => item.lowTrials.every((trial) => Number.isSafeInteger(trial.globalTrialIndex)))).toBe(true);
    expect(result.items.every((item) => item.highTrials.every((trial) => Number.isSafeInteger(trial.globalTrialIndex)))).toBe(true);
  });

  it('大幅有限目标值使用稳定均值，不因求和溢出生成 Infinity', () => {
    const source = currentResult();
    setSeries(source.forecasts.target, Array.from({ length: 6 }, () => 1e308));
    const result = analyzeTornado(source, { targetForecastId: 'target', lowPercentile: 0.2, highPercentile: 0.8 });
    expect(result.baselineTargetMean).toBe(1e308);
    result.items.forEach((item) => {
      expect(item.lowTargetMean).toBe(1e308);
      expect(item.highTargetMean).toBe(1e308);
      expect([item.lowDelta, item.highDelta, item.impact]).toEqual([0, 0, 0]);
    });
  });

  it('生成独立分析谱系并完整复制当前来源运行配置', () => {
    const source = currentResult();
    const first = analyzeTornado(source, { targetForecastId: 'target', lowPercentile: 0.1, highPercentile: 0.9 });
    const second = analyzeTornado(source, { targetForecastId: 'target', lowPercentile: 0.1, highPercentile: 0.9 });
    expect(first.resultVersion).toBe('tornado-1.0.0');
    expect(first.analysisRunId).toMatch(/^run-.*-tornado$/);
    expect(first.analysisRunId).not.toBe(first.sourceRunId);
    expect(second.analysisRunId).not.toBe(first.analysisRunId);
    expect(first.sourceRunId).toBe(source.runId);
    expect(first.modelHash).toBe(source.modelHash);
    expect(first.sourceResultVersion).toBe(source.resultVersion);
    expect(first.engineVersion).toBe(source.engineVersion);
    expect(first.sourceRunConfiguration).toEqual(source.runConfiguration);
    expect(first.sourceRunConfiguration).not.toBe(source.runConfiguration);
    expect(first.target).toEqual({ id: 'target', name: '目标预测', address: 'B1', unit: '元' });
    expect(first.configuration).toEqual({ targetForecastId: 'target', lowPercentile: 0.1, highPercentile: 0.9 });
    expect(Number.isNaN(Date.parse(first.createdAt))).toBe(false);
    expect(first.diagnostics.join(' ')).toMatch(/未采集 Oracle.*SVG 黄金，不声明 Oracle 一致/);
  });
});

describe('ANA-010 来源状态与输入门禁', () => {
  it.each([
    { label: '缺失 resultVersion', mutate: (result: SimulationResult) => { result.resultVersion = undefined; } },
    { label: '缺失 runId', mutate: (result: SimulationResult) => { result.runId = undefined; } },
    { label: '非法 modelHash', mutate: (result: SimulationResult) => { result.modelHash = 'bad'; } },
    { label: '缺失 createdAt', mutate: (result: SimulationResult) => { result.createdAt = undefined; } },
    { label: '缺失 runConfiguration', mutate: (result: SimulationResult) => { result.runConfiguration = undefined; } },
    { label: '配置 seed 冲突', mutate: (result: SimulationResult) => { result.runConfiguration!.seed += 1; } },
  ])('$label 时拒绝不完整当前谱系', ({ mutate }) => {
    const source = clone();
    mutate(source);
    expect(() => analyzeTornado(source, { targetForecastId: 'target' })).toThrow(/完整且一致的运行谱系/);
  });

  it.each([
    { label: '未完成', mutate: (result: SimulationResult) => { result.completedTrials = 7; }, message: /已完成全部请求试验/ },
    { label: 'requested 非安全', mutate: (result: SimulationResult) => { result.requestedTrials = Number.MAX_SAFE_INTEGER + 1; }, message: /完整且一致的运行谱系|已完成全部请求试验/ },
    { label: '负计算错误数', mutate: (result: SimulationResult) => { result.calculationErrors = -1; }, message: /计算错误数无效/ },
    { label: '错误数超过完成数', mutate: (result: SimulationResult) => { result.calculationErrors = 9; }, message: /计算错误数无效/ },
    { label: '非整数错误数', mutate: (result: SimulationResult) => { result.calculationErrors = 1.5; }, message: /计算错误数无效/ },
    { label: '空 engineVersion', mutate: (result: SimulationResult) => { result.engineVersion = ''; }, message: /缺少引擎版本/ },
  ])('$label 来源状态被拒绝', ({ mutate, message }) => {
    const source = clone();
    mutate(source);
    expect(() => analyzeTornado(source, { targetForecastId: 'target' })).toThrow(message);
  });

  it.each([
    { label: '配置非对象', options: null, message: /配置必须是对象/ },
    { label: '空目标 id', options: { targetForecastId: '' }, message: /目标预测不能为空/ },
    { label: '缺失目标', options: { targetForecastId: 'missing' }, message: /目标预测不存在/ },
    { label: '反向分位', options: { targetForecastId: 'target', lowPercentile: 0.9, highPercentile: 0.1 }, message: /0 ≤ 低分位 < 高分位 ≤ 1/ },
    { label: 'NaN 低分位', options: { targetForecastId: 'target', lowPercentile: Number.NaN }, message: /均为有限数值/ },
    { label: 'Infinity 高分位', options: { targetForecastId: 'target', highPercentile: Number.POSITIVE_INFINITY }, message: /均为有限数值/ },
  ])('$label 被拒绝', ({ options, message }) => {
    expect(() => analyzeTornado(currentResult(), options as never)).toThrow(message);
  });

  it('没有假设或同时有效试验不足时拒绝分析', () => {
    const noAssumptions = clone();
    noAssumptions.assumptions = {};
    expect(() => analyzeTornado(noAssumptions, { targetForecastId: 'target' })).toThrow(/至少需要一个假设序列/);
    const insufficient = clone();
    insufficient.calculationErrors = 6;
    Object.values(insufficient.assumptions).forEach((series) => setSeries(series, [1, 2], [0, 7]));
    setSeries(insufficient.forecasts.target, [10, 20], [0, 7]);
    expect(() => analyzeTornado(insufficient, { targetForecastId: 'target' })).toThrow(/至少需要 3 次同时有效/);
  });

  it.each([
    { label: '缺失', indexes: undefined, message: /缺少与值等长的全局试验索引/ },
    { label: '长度不一致', indexes: [0, 1], message: /缺少与值等长的全局试验索引/ },
    { label: '重复', indexes: [0, 1, 3, 3, 6, 7], message: /无效的全局试验索引映射/ },
    { label: '非递增', indexes: [0, 1, 4, 3, 6, 7], message: /无效的全局试验索引映射/ },
    { label: '越界', indexes: [0, 1, 3, 4, 6, 8], message: /无效的全局试验索引映射/ },
    { label: '非安全', indexes: [0, 1, 3, 4, 6, Number.MAX_SAFE_INTEGER + 1], message: /无效的全局试验索引映射/ },
  ])('trialIndexes $label 被拒绝', ({ indexes, message }) => {
    const source = clone();
    source.assumptions.positive.trialIndexes = indexes;
    expect(() => analyzeTornado(source, { targetForecastId: 'target' })).toThrow(message);
  });

  it('序列 mapping 彼此不一致时拒绝位置配对', () => {
    const source = clone();
    source.assumptions.negative.trialIndexes = [0, 1, 2, 4, 6, 7];
    expect(() => analyzeTornado(source, { targetForecastId: 'target' })).toThrow(/全局试验索引不一致/);
  });

  it('值长度与压缩成功数或其他序列不一致时拒绝分析', () => {
    const wrongSuccessfulCount = clone();
    wrongSuccessfulCount.calculationErrors = 1;
    expect(() => analyzeTornado(wrongSuccessfulCount, { targetForecastId: 'target' })).toThrow(/与 8 次已完成试验及 1 个计算错误不一致/);
    const wrongSeriesLength = clone();
    wrongSeriesLength.assumptions.negative.values.pop();
    wrongSeriesLength.assumptions.negative.trialIndexes!.pop();
    expect(() => analyzeTornado(wrongSeriesLength, { targetForecastId: 'target' })).toThrow(/结果序列长度不一致/);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])('序列非有限值 %s 被拒绝', (value) => {
    const source = clone();
    source.forecasts.target.values[2] = value;
    expect(() => analyzeTornado(source, { targetForecastId: 'target' })).toThrow(/包含非有限值/);
  });
});
