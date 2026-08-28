import { describe, expect, it } from 'vitest';
import { sampleDistribution, validateDistribution } from '../src/engine/distributions';
import { Pcg32 } from '../src/engine/random';
import { runSimulation } from '../src/engine/simulation';
import { addOnlineStatistics, createOnlineStatistics, crystalBallPercentile, mergeOnlineStatistics, percentileForDirection, summarize, summarizeOnline } from '../src/engine/statistics';
import type { DistributionDefinition, RuntimeModel } from '../src/engine/types';

const model: RuntimeModel = {
  id: 'engine-test',
  name: '计算内核测试模型',
  assumptions: [{
    id: 'input',
    name: '输入',
    address: 'A1',
    distribution: { type: 'normal', mean: 10, standardDeviation: 2 },
  }],
  forecasts: [{ id: 'output', name: '输出', address: 'B1' }],
  evaluate: (sampled) => ({ output: sampled.input * 3 + 5 }),
};

describe('自主仿真计算内核', () => {
  it('在线矩与分片合并结果与批量统计一致', () => {
    const values = [1, 2, 4, 8, 16];
    const first = createOnlineStatistics();
    const second = createOnlineStatistics();
    values.slice(0, 2).forEach((value) => addOnlineStatistics(first, value));
    values.slice(2).forEach((value) => addOnlineStatistics(second, value));
    const merged = mergeOnlineStatistics(first, second);
    const expected = summarize(values);
    expect(summarizeOnline(merged, values)).toMatchObject({
      count: expected.count,
      mean: expected.mean,
      median: expected.median,
      minimum: expected.minimum,
      maximum: expected.maximum,
      percentiles: expected.percentiles,
    });
    expect(summarizeOnline(merged, values).standardDeviation).toBeCloseTo(expected.standardDeviation!, 12);
    expect(merged.count).toBe(values.length);
    expect(merged.m2 / (merged.count - 1)).toBeCloseTo(expected.standardDeviation! ** 2, 12);
  });

  it('描述统计遵循 Crystal Ball Statistical Guide 的样本口径', () => {
    const statistics = summarize([1, 3, 6, 7, 9]);
    expect(statistics.variance).toBeCloseTo(10.2, 12);
    expect(statistics.standardDeviation).toBeCloseTo(Math.sqrt(10.2), 12);
    expect(statistics.coefficientOfVariation).toBeCloseTo(Math.sqrt(10.2) / 5.2, 12);
    expect(statistics.range).toBe(8);
    expect(statistics.meanStandardError).toBeCloseTo(Math.sqrt(10.2) / Math.sqrt(5), 12);
    expect(statistics.mode).toBeUndefined();
    const deviations = [1, 3, 6, 7, 9].map((value) => value - 5.2);
    expect(statistics.skewness).toBeCloseTo(deviations.reduce((sum, value) => sum + value ** 3, 0) / 5 / Math.sqrt(10.2) ** 3, 12);
    expect(statistics.kurtosis).toBeCloseTo(deviations.reduce((sum, value) => sum + value ** 4, 0) / 5 / Math.sqrt(10.2) ** 4, 12);

    expect(summarize([1, 1, 2, 3]).mode).toBe(1);
    expect(summarize([1, 1, 2, 2]).mode).toBeUndefined();
    expect(summarize([5]).standardDeviation).toBeUndefined();
  });

  it('同一随机种子生成完全一致的结果', () => {
    const first = runSimulation(model, 2_000, 999);
    const second = runSimulation(model, 2_000, 999);

    expect(first.assumptions.input.values).toEqual(second.assumptions.input.values);
    expect(first.forecasts.output.values).toEqual(second.forecasts.output.values);
    expect(first.forecasts.output.statistics.mean).toBe(second.forecasts.output.statistics.mean);
  });

  it('计算错误压缩成功值时保留全局试验索引', () => {
    let calls = 0;
    const errorModel: RuntimeModel = {
      ...model,
      id: 'engine-trial-indexes',
      evaluate: () => {
        const trial = calls++;
        if (trial === 1 || trial === 3) throw new Error('测试计算错误');
        return { output: trial };
      },
    };
    const result = runSimulation(errorModel, 5, 999);
    expect(result.completedTrials).toBe(5);
    expect(result.calculationErrors).toBe(2);
    expect(result.forecasts.output.values).toEqual([0, 2, 4]);
    expect(result.forecasts.output.trialIndexes).toEqual([0, 2, 4]);
    expect(result.assumptions.input.trialIndexes).toEqual([0, 2, 4]);
  });

  it('正态抽样统计量收敛到配置参数并生成直方图', () => {
    const result = runSimulation(model, 20_000, 20260811);
    const assumption = result.assumptions.input;

    expect(assumption.statistics.mean).toBeCloseTo(10, 1);
    expect(assumption.statistics.standardDeviation).toBeCloseTo(2, 1);
    expect(assumption.histogram.length).toBeGreaterThan(5);
    expect(assumption.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(20_000);
    expect(result.calculationErrors).toBe(0);
  });

  it('既有六种第一阶段概率分布保持可采样并拒绝无效参数', () => {
    const random = new Pcg32(42);
    const samples = [
      sampleDistribution({ type: 'normal', mean: 0, standardDeviation: 1 }, random),
      sampleDistribution({ type: 'triangular', minimum: 0, likeliest: 2, maximum: 4 }, random),
      sampleDistribution({ type: 'uniform', minimum: -1, maximum: 1 }, random),
      sampleDistribution({ type: 'lognormal', location: 0, logMean: 0, logStandardDeviation: 0.2 }, random),
      sampleDistribution({ type: 'yes-no', probability: 0.5 }, random),
      sampleDistribution({ type: 'discrete-uniform', minimum: 2, maximum: 8, step: 2 }, random),
    ];

    expect(samples.every(Number.isFinite)).toBe(true);
    expect(validateDistribution({ type: 'uniform', minimum: 1, maximum: 1 })).toContain(
      '均匀分布的最小值必须小于最大值。',
    );
  });

  it('Beta、Weibull 和 Poisson 在固定种子下可复现、有限且符合支持域', () => {
    const 新增分布: Array<{
      名称: string;
      定义: DistributionDefinition;
      在支持域内: (value: number) => boolean;
    }> = [
      {
        名称: '贝塔分布',
        定义: { type: 'beta', minimum: -2, maximum: 3, alpha: 0.5, beta: 2.5 },
        在支持域内: (value) => value >= -2 && value <= 3,
      },
      {
        名称: '威布尔分布',
        定义: { type: 'weibull', location: -5, scale: 2, shape: 0.75 },
        在支持域内: (value) => value >= -5,
      },
      {
        名称: '泊松分布',
        定义: { type: 'poisson', lambda: 42 },
        在支持域内: (value) => value >= 0 && Number.isInteger(value),
      },
    ];

    for (const { 名称, 定义, 在支持域内 } of 新增分布) {
      const 采样 = (seed: number) => {
        const random = new Pcg32(seed);
        return Array.from({ length: 64 }, () => sampleDistribution(定义, random));
      };
      const 首次 = 采样(20260814);
      const 重复 = 采样(20260814);

      expect(重复, `${名称}固定种子必须生成相同序列`).toEqual(首次);
      expect(首次.every(Number.isFinite), `${名称}采样值必须都是有限数值`).toBe(true);
      expect(首次.every(在支持域内), `${名称}采样值必须落在声明的支持域内`).toBe(true);
    }
  });

  it('Beta、Weibull 和 Poisson 的非法参数返回中文诊断并拒绝采样', () => {
    const 非法贝塔: DistributionDefinition = { type: 'beta', minimum: 3, maximum: 3, alpha: 0, beta: 1 };
    const 非法威布尔: DistributionDefinition = { type: 'weibull', location: Number.NaN, scale: 0, shape: 1 };
    const 非法泊松: DistributionDefinition = { type: 'poisson', lambda: -1 };

    expect(validateDistribution(非法贝塔)).toEqual([
      '贝塔分布的最小值必须小于最大值，且两者必须是有限数值。',
      '贝塔分布的形状参数 alpha 和 beta 必须是大于 0 的有限数值。',
    ]);
    expect(validateDistribution(非法威布尔)).toEqual([
      '威布尔分布的位置参数必须是有限数值，尺度和形状必须是大于 0 的有限数值。',
    ]);
    expect(validateDistribution(非法泊松)).toEqual([
      '泊松分布的 lambda 必须是介于 0 与 1000000000000 的有限数值。',
    ]);
    expect(() => sampleDistribution(非法贝塔, new Pcg32(7))).toThrow('贝塔分布的最小值必须小于最大值，且两者必须是有限数值。');
    expect(() => sampleDistribution(非法威布尔, new Pcg32(7))).toThrow('威布尔分布的位置参数必须是有限数值，尺度和形状必须是大于 0 的有限数值。');
    expect(() => sampleDistribution(非法泊松, new Pcg32(7))).toThrow('泊松分布的 lambda 必须是介于 0 与 1000000000000 的有限数值。');
  });

  it('百分位方向按 Crystal Ball nearest-rank 规则互为反向查询并保留运行谱系', () => {
    const sorted = [1, 2, 3, 4, 5];
    expect(crystalBallPercentile(sorted, 0)).toBe(1);
    expect(crystalBallPercentile(sorted, 1)).toBe(5);
    expect(percentileForDirection(sorted, 0.1, 'below')).toBe(1);
    expect(percentileForDirection(sorted, 0.1, 'above')).toBe(5);
    expect(percentileForDirection(sorted, 0.1, 'below')).toBe(sorted[0]);
    expect(percentileForDirection(sorted, 0.1, 'above')).toBe(sorted.at(-1));
    const below = runSimulation(model, 48, 20260813, 'monte-carlo', undefined, 'below');
    const above = runSimulation(model, 48, 20260813, 'monte-carlo', undefined, 'above');
    expect(below.forecasts.output.values).toEqual(above.forecasts.output.values);
    expect(below.percentileDirection).toBe('below');
    expect(above.percentileDirection).toBe('above');
    expect(below.forecasts.output.statistics.percentiles.p10).toBeCloseTo(above.forecasts.output.statistics.percentiles.p90, 12);
    expect(below.forecasts.output.statistics.percentiles.p90).toBeCloseTo(above.forecasts.output.statistics.percentiles.p10, 12);
  });

  it('区分偶数试验的统计中位数与 Crystal Ball 第 50 百分位', () => {
    const statistics = summarize([10, 20, 30, 40]);
    expect(statistics.median).toBe(25);
    expect(statistics.percentiles.p50).toBe(20);
  });
});
