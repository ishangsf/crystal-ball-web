import { describe, expect, it } from 'vitest';
import { runBootstrap, type BootstrapOptions } from '../src/engine/bootstrap';
import { runSimulation } from '../src/engine/simulation';
import { buildHistogram, crystalBallPercentile, summarize } from '../src/engine/statistics';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';

const bootstrapModel: RuntimeModel = {
  id: 'bootstrap-contract',
  name: 'Bootstrap 当前真实结果合同',
  assumptions: [{
    id: 'input',
    name: '离散输入',
    address: 'A1',
    distribution: { type: 'discrete-uniform', minimum: 1, maximum: 8, step: 1 },
  }],
  forecasts: [{ id: 'output', name: '两倍输出', address: 'B1', unit: '元' }],
  evaluate: (sampled) => ({ output: sampled.input * 2 }),
};

const defaultOptions: BootstrapOptions = {
  sourceKind: 'forecast',
  sourceSeriesId: 'output',
  seed: 20260821,
  resamples: 80,
  sampleSize: 8,
  statistic: 'mean',
  confidenceLevel: 0.9,
};

function currentResult(trials = 8): SimulationResult {
  return runSimulation(bootstrapModel, trials, 314159, 'monte-carlo', undefined, 'below', true);
}

function clone(result: SimulationResult): SimulationResult {
  return structuredClone(result);
}

describe('Bootstrap 确定性算法合同', () => {
  it('固定来源、配置和种子复现同一有放回重采样序列，同时产生独立 Bootstrap 谱系', () => {
    const source = currentResult();
    const first = runBootstrap(source, defaultOptions);
    const second = runBootstrap(source, defaultOptions);

    expect(second.values).toEqual(first.values);
    expect(new Set(first.values).size).toBeGreaterThan(1);
    expect(first.values.some((value) => !source.forecasts.output.values.includes(value))).toBe(true);
    expect(first.sourceRunId).toBe(source.runId);
    expect(first.modelHash).toBe(source.modelHash);
    expect(first.sourceResultVersion).toBe(source.resultVersion);
    expect(first.sourceRunConfiguration).toEqual(source.runConfiguration);
    expect(first.sourceRunConfiguration).not.toBe(source.runConfiguration);
    expect(first.sourceCompletedTrials).toBe(source.completedTrials);
    expect(first.source.trialIndexes).toEqual(source.forecasts.output.trialIndexes);
    expect(first.source.trialIndexes).not.toBe(source.forecasts.output.trialIndexes);
    expect(first.bootstrapRunId).not.toBe(first.sourceRunId);
    expect(second.bootstrapRunId).not.toBe(first.bootstrapRunId);
    expect(first.resultVersion).toBe('bootstrap-1.0.0');
  });

  it.each([
    { statistic: 'mean' as const },
    { statistic: 'median' as const },
    { statistic: 'standard-deviation' as const },
    { statistic: 'percentile' as const, percentile: 0.75 },
  ])('为 $statistic 计算正确观测统计量及有限汇总', ({ statistic, percentile }) => {
    const source = currentResult();
    const values = source.forecasts.output.values;
    const result = runBootstrap(source, { ...defaultOptions, statistic, ...(percentile === undefined ? {} : { percentile }) });
    const sorted = [...values].sort((left, right) => left - right);
    const expected = statistic === 'mean' ? values.reduce((sum, value) => sum + value, 0) / values.length
      : statistic === 'median' ? summarize(values).median
        : statistic === 'standard-deviation' ? summarize(values).standardDeviation
          : crystalBallPercentile(sorted, percentile!);

    expect(result.observedStatistic).toBeCloseTo(expected!, 12);
    expect(result.statistics.count).toBe(defaultOptions.resamples);
    expect(result.bootstrapMean).toBeCloseTo(summarize(result.values).mean, 12);
    expect(result.standardError).toBeCloseTo(summarize(result.values).standardDeviation!, 12);
    expect(result.bias).toBeCloseTo(result.bootstrapMean - result.observedStatistic, 12);
    expect([
      result.observedStatistic,
      result.bootstrapMean,
      result.bias,
      result.standardError,
      result.confidenceInterval.lower,
      result.confidenceInterval.upper,
    ].every(Number.isFinite)).toBe(true);
    expect(result.confidenceInterval).toMatchObject({ level: 0.9, method: 'percentile' });
    expect(result.confidenceInterval.lower).toBeLessThanOrEqual(result.confidenceInterval.upper);
    const sortedBootstrapValues = [...result.values].sort((left, right) => left - right);
    expect(result.confidenceInterval.lower).toBe(crystalBallPercentile(sortedBootstrapValues, 0.05));
    expect(result.confidenceInterval.upper).toBe(crystalBallPercentile(sortedBootstrapValues, 0.95));
    expect(result.statistics).toEqual(summarize(result.values));
    expect(result.histogram).toEqual(buildHistogram(result.values, 18));
  });

  it('输出固定 18 箱且箱计数完整覆盖全部重采样值', () => {
    const result = runBootstrap(currentResult(), { ...defaultOptions, resamples: 120 });

    expect(result.histogram).toHaveLength(18);
    expect(result.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(result.completedResamples);
    expect(result.completedResamples).toBe(120);
    expect(result.failedResamples).toBe(0);
    expect(result.configuration).toEqual({
      seed: 20260821,
      requestedResamples: 120,
      sampleSize: 8,
      statistic: 'mean',
      confidenceLevel: 0.9,
      confidenceIntervalMethod: 'percentile',
    });
  });

  it('可从当前真实 Assumption 序列运行并保留来源身份', () => {
    const source = currentResult();
    const result = runBootstrap(source, {
      ...defaultOptions,
      sourceKind: 'assumption',
      sourceSeriesId: 'input',
      statistic: 'median',
    });

    expect(result.source).toMatchObject({ kind: 'assumption', id: 'input', name: '离散输入', address: 'A1' });
    expect(result.source.trialIndexes).toEqual(source.assumptions.input.trialIndexes);
  });

  it('省略样本量和置信水平时使用完整来源序列与 95% 百分位法区间', () => {
    const source = currentResult();
    const result = runBootstrap(source, {
      sourceKind: 'forecast',
      sourceSeriesId: 'output',
      seed: 7,
      resamples: 20,
      statistic: 'mean',
    });
    expect(result.configuration.sampleSize).toBe(source.forecasts.output.values.length);
    expect(result.configuration.confidenceLevel).toBe(0.95);
    expect(result.confidenceInterval).toMatchObject({ level: 0.95, method: 'percentile' });
  });
});

describe('Bootstrap 输入与来源结果门禁', () => {
  it.each([
    { label: '非安全种子', options: { seed: Number.MAX_SAFE_INTEGER + 1 }, message: /随机种子必须是安全整数/ },
    { label: '零重采样', options: { resamples: 0 }, message: /重采样次数必须是大于 0 的安全整数/ },
    { label: '一次重采样', options: { resamples: 1 }, message: /重采样次数至少为 2/ },
    { label: '超限重采样', options: { resamples: 100_001 }, message: /重采样次数不能超过 100,000/ },
    { label: '非整数样本量', options: { sampleSize: 1.5 }, message: /每次样本量必须是大于 0 的安全整数/ },
    { label: '零样本量', options: { sampleSize: 0 }, message: /每次样本量必须是大于 0 的安全整数/ },
    { label: '样本标准差单样本', options: { sampleSize: 1, statistic: 'standard-deviation' }, message: /每次样本量至少为 2/ },
    { label: '非法置信水平', options: { confidenceLevel: 1 }, message: /置信水平必须是 0 与 1 之间/ },
    { label: '非有限百分位', options: { statistic: 'percentile', percentile: Number.NaN }, message: /百分位必须是 0 到 1 之间/ },
    { label: '越界百分位', options: { statistic: 'percentile', percentile: 1.1 }, message: /百分位必须是 0 到 1 之间/ },
    { label: '不支持统计量', options: { statistic: 'variance' }, message: /统计量不受支持/ },
    { label: '样本量超过来源', options: { sampleSize: 9 }, message: /每次样本量不能超过来源序列/ },
  ])('$label 被拒绝', ({ options, message }) => {
    expect(() => runBootstrap(currentResult(), { ...defaultOptions, ...options } as BootstrapOptions)).toThrow(message);
  });

  it('拒绝超过安全总 draws 上限的配置', () => {
    const source = currentResult(60);
    expect(() => runBootstrap(source, { ...defaultOptions, resamples: 100_000, sampleSize: 51 })).toThrow(/总抽样次数不能超过 5,000,000/);
  });

  it('来源少于两个有效试验时 fail-closed', () => {
    expect(() => runBootstrap(currentResult(1), { ...defaultOptions, sampleSize: 1 }))
      .toThrow(/来源序列必须包含与已完成试验数一致的至少 2 个值/);
  });

  it.each([
    { label: '空来源 id', options: { sourceSeriesId: '' }, message: /来源序列不能为空/ },
    { label: '缺失 Forecast', options: { sourceSeriesId: 'missing' }, message: /来源预测不存在/ },
    { label: '缺失 Assumption', options: { sourceKind: 'assumption', sourceSeriesId: 'missing' }, message: /来源假设不存在/ },
    { label: '非法来源类型', options: { sourceKind: 'other' }, message: /来源类型不受支持/ },
  ])('$label 被拒绝', ({ options, message }) => {
    expect(() => runBootstrap(currentResult(), { ...defaultOptions, ...options } as BootstrapOptions)).toThrow(message);
  });

  it.each([
    { label: '缺失 runConfiguration', mutate: (result: SimulationResult) => { result.runConfiguration = undefined; } },
    { label: 'requestedTrials 配置冲突', mutate: (result: SimulationResult) => { result.runConfiguration!.requestedTrials += 1; } },
    { label: 'seed 配置冲突', mutate: (result: SimulationResult) => { result.runConfiguration!.seed += 1; } },
    { label: 'samplingMethod 配置冲突', mutate: (result: SimulationResult) => { result.runConfiguration!.samplingMethod = 'latin-hypercube'; } },
    { label: 'percentileDirection 配置冲突', mutate: (result: SimulationResult) => { result.runConfiguration!.percentileDirection = 'above'; } },
  ])('$label 时拒绝不完整谱系', ({ mutate }) => {
    const source = clone(currentResult());
    mutate(source);
    expect(() => runBootstrap(source, defaultOptions)).toThrow(/完整且一致的运行谱系/);
  });

  it.each([
    { label: '未完成', mutate: (result: SimulationResult) => { result.completedTrials -= 1; }, message: /已完成全部请求试验/ },
    { label: '计算错误', mutate: (result: SimulationResult) => { result.calculationErrors = 1; }, message: /存在计算错误/ },
    { label: '缺失引擎版本', mutate: (result: SimulationResult) => { result.engineVersion = ''; }, message: /缺少引擎版本/ },
    { label: '非有限来源值', mutate: (result: SimulationResult) => { result.forecasts.output.values[0] = Number.NaN; }, message: /包含非有限值/ },
  ])('$label 来源结果被拒绝', ({ mutate, message }) => {
    const source = clone(currentResult());
    mutate(source);
    expect(() => runBootstrap(source, defaultOptions)).toThrow(message);
  });

  it.each([
    { label: '缺失', indexes: undefined },
    { label: '长度不一致', indexes: [0, 1, 2] },
    { label: '重复', indexes: [0, 1, 2, 3, 3, 5, 6, 7] },
    { label: '越界', indexes: [0, 1, 2, 3, 4, 5, 6, 8] },
    { label: '非递增', indexes: [0, 1, 2, 4, 3, 5, 6, 7] },
  ])('trialIndexes $label 时拒绝来源序列', ({ indexes }) => {
    const source = clone(currentResult());
    source.forecasts.output.trialIndexes = indexes;
    expect(() => runBootstrap(source, defaultOptions)).toThrow(/trialIndexes 必须与 values 等长、0-based、严格递增且不越过/);
  });
});
