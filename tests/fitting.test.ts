import { describe, expect, it } from 'vitest';
import { fitDistributions, filterOutliers, kolmogorovSmirnovCriticalValue, kolmogorovSmirnovPValue } from '../src/engine/fitting';
import { Pcg32 } from '../src/engine/random';
import { sampleDistribution } from '../src/engine/distributions';

function generatedValues(
  distribution: Parameters<typeof sampleDistribution>[0],
  count: number,
  seed: number,
) {
  const random = new Pcg32(seed);
  return Array.from({ length: count }, () => sampleDistribution(distribution, random));
}

describe('分布拟合', () => {
  it('从正态样本估计参数并优先选择正态分布', () => {
    const random = new Pcg32(2026);
    const values = Array.from({ length: 4_000 }, () => sampleDistribution({
      type: 'normal',
      mean: 50,
      standardDeviation: 8,
    }, random));
    const results = fitDistributions(values, ['normal', 'uniform']);

    expect(results[0].id).toBe('normal');
    expect(results[0].parameters[0]).toBeCloseTo(50, 0);
    expect(results[0].parameters[1]).toBeCloseTo(8, 0);
    expect(results[0].statistic).toBeLessThan(results[1].statistic);
  });

  it('从对数正态样本估计算术均值和标准差，并保留 K-S 质量字段', () => {
    const values = generatedValues({
      type: 'lognormal',
      location: 0,
      logMean: 1,
      logStandardDeviation: 0.25,
    }, 5_000, 20260812);
    const result = fitDistributions(values, ['lognormal']).at(0);

    expect(result?.id).toBe('lognormal');
    expect(result?.parameters[0]).toBe(0);
    expect(result?.parameters[1]).toBeCloseTo(Math.exp(1 + (0.25 ** 2) / 2), 1);
    expect(result?.parameters[2]).toBeCloseTo(
      Math.sqrt((Math.exp(0.25 ** 2) - 1) * Math.exp(2 + 0.25 ** 2)),
      1,
    );
    expect(result?.statistic).toBeGreaterThanOrEqual(0);
    expect(result?.statistic).toBeLessThanOrEqual(1);
    expect(result?.quality).toBeCloseTo(1 - (result?.statistic ?? 1), 12);
    expect(result?.rootMeanSquaredError).toBeGreaterThanOrEqual(0);
  });

  it('均匀和三角估计使用观测边界，三角最可能值遵循均值估计公式', () => {
    const uniformValues = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const uniform = fitDistributions(uniformValues, ['uniform']).at(0);
    // Crystal Ball fitUniform: 以观测边界的中点为中心，按 (max-min)/(n+1)/2 向两端外扩。
    const uniformHalfWidth = (10 - 0) / (uniformValues.length + 1) / 2;
    expect(uniform).toMatchObject({ id: 'uniform' });
    expect(uniform?.parameters[0]).toBeCloseTo(0 - uniformHalfWidth, 12);
    expect(uniform?.parameters[1]).toBeCloseTo(10 + uniformHalfWidth, 12);

    const triangularValues = [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 5];
    const triangular = fitDistributions(triangularValues, ['triangular']).at(0);
    const mean = triangularValues.reduce((sum, value) => sum + value, 0) / triangularValues.length;
    expect(triangular?.id).toBe('triangular');
    expect(triangular?.parameters[0]).toBe(0);
    expect(triangular?.parameters[2]).toBe(5);
    expect(triangular?.parameters[1]).toBeCloseTo(3 * mean - 0 - 5, 12);
  });

  it('结果按 K-S statistic 升序排列，且每个候选结果指标可比较', () => {
    const values = generatedValues({ type: 'normal', mean: 12, standardDeviation: 3 }, 2_000, 321);
    const results = fitDistributions(values, ['normal', 'lognormal', 'uniform', 'triangular']);

    expect(results.map((result) => result.id)).toEqual(expect.arrayContaining(['normal', 'lognormal', 'uniform', 'triangular']));
    for (let index = 1; index < results.length; index += 1) {
      expect(results[index].statistic).toBeGreaterThanOrEqual(results[index - 1].statistic);
    }
    expect(results.every((result) => Number.isFinite(result.statistic)
      && Number.isFinite(result.quality)
      && Number.isFinite(result.rootMeanSquaredError))).toBe(true);
  });

  it('过滤 NaN/无穷值后与直接拟合有限样本一致', () => {
    const finite = [1, 1.5, 2, 2.5, 3, 4, 5, 6];
    const noisy = [Number.NaN, ...finite.slice(0, 2), Number.POSITIVE_INFINITY, ...finite.slice(2), Number.NEGATIVE_INFINITY];
    expect(fitDistributions(noisy, ['normal', 'uniform', 'triangular'])).toEqual(
      fitDistributions(finite, ['normal', 'uniform', 'triangular']),
    );
    expect(filterOutliers(noisy.filter(Number.isFinite))).toEqual(filterOutliers(finite));
  });

  it('异常值开关会改变参与拟合的样本和估计参数', () => {
    const values = [1, 2, 3, 4, 5, 100];
    const retained = fitDistributions(values, ['normal'], false).at(0);
    const excluded = fitDistributions(values, ['normal'], true).at(0);

    expect(filterOutliers(values)).toEqual([1, 2, 3, 4, 5]);
    expect(retained?.parameters[0]).toBeCloseTo(19.1667, 3);
    expect(excluded?.parameters[0]).toBeCloseTo(3, 12);
    expect(excluded?.parameters[1]).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(excluded?.statistic).not.toBe(retained?.statistic);
  });

  it('对数正态候选要求正值，退化/空候选返回明确的空结果或样本不足错误', () => {
    expect(fitDistributions([-2, -1, 0, 1, 2], ['lognormal'])).toEqual([]);
    expect(fitDistributions([1, 1, 1, 1], ['normal', 'lognormal', 'uniform', 'triangular'])).toEqual([]);
    expect(fitDistributions([1, 2, 3], [])).toEqual([]);
    expect(() => fitDistributions([Number.NaN, Number.POSITIVE_INFINITY], ['normal']))
      .toThrow('分布拟合至少需要 3 个数值。');
  });

  it('拒绝样本不足的数据区域', () => {
    expect(() => fitDistributions([1, 2], ['normal'])).toThrow('分布拟合至少需要 3 个数值。');
  });

  it('返回可追溯的样本计数、排除计数、KS显著性和参数置信区间', () => {
    const values = [1, 2, 3, 4, 5, 100];
    const results = fitDistributions(values, ['normal', 'uniform'], true, 0.9);
    const normal = results.find((item) => item.id === 'normal');
    expect(normal).toMatchObject({ sampleCount: 5, excludedCount: 1, confidenceLevel: 0.9 });
    expect(normal?.parameterConfidenceIntervals).toHaveLength(2);
    expect(normal?.parameterConfidenceIntervals.every((interval) => interval && interval[0] <= interval[1])).toBe(true);
    expect(normal?.criticalValue).toBeCloseTo(kolmogorovSmirnovCriticalValue(5, 0.9), 12);
    expect(normal?.pValue).toBeCloseTo(kolmogorovSmirnovPValue(normal?.statistic ?? Number.NaN, 5), 12);
    const uniform = results.find((item) => item.id === 'uniform');
    expect(uniform?.parameterConfidenceIntervals).toEqual([null, null]);
    expect(uniform?.parameterConfidenceDiagnostic).toContain('样本极值');
  });

  it('拒绝不合法的拟合置信水平，避免返回无意义显著性', () => {
    expect(() => fitDistributions([1, 2, 3], ['normal'], false, 0)).toThrow('拟合置信水平必须介于 0 与 1 之间。');
    expect(() => fitDistributions([1, 2, 3], ['normal'], false, 1)).toThrow('拟合置信水平必须介于 0 与 1 之间。');
    expect(() => fitDistributions([1, 2, 3], ['normal'], false, Number.NaN)).toThrow('拟合置信水平必须介于 0 与 1 之间。');
  });
});
