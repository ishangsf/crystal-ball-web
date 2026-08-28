import { describe, expect, it } from 'vitest';
import { fitDistributions, fitDistributionsBatch, filterOutliers, type SupportedFitDistribution } from '../src/engine/fitting';
import { sampleDistribution } from '../src/engine/distributions';
import { Pcg32 } from '../src/engine/random';
import { percentile } from '../src/engine/statistics';
import type { DistributionDefinition } from '../src/engine/types';

type Ana001Candidate = Extract<SupportedFitDistribution, 'beta' | 'weibull' | 'poisson'>;

function generatedValues(distribution: DistributionDefinition, count: number, seed: number) {
  const random = new Pcg32(seed);
  return Array.from({ length: count }, () => sampleDistribution(distribution, random));
}

function candidates(...ids: SupportedFitDistribution[]) {
  return ids;
}

function findCandidate(values: number[], id: Ana001Candidate, alternatives: SupportedFitDistribution[] = []) {
  return fitDistributions(values, candidates(id, ...alternatives))
    .find((result) => String(result.id) === id);
}

function mean(values: readonly number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function variance(values: readonly number[], center = mean(values)) {
  return values.reduce((total, value) => total + (value - center) ** 2, 0) / values.length;
}

describe('ANA-001 扩展分布拟合', () => {
  it('Beta 使用观测边界和缩放矩估计参数，并在 K-S 排序中优于通用候选', () => {
    const values = generatedValues({ type: 'beta', minimum: -2, maximum: 5, alpha: 0.8, beta: 3.5 }, 4_096, 20260814);
    const results = fitDistributions(values, candidates('beta', 'normal', 'uniform', 'triangular'));
    const beta = results.find((result) => String(result.id) === 'beta');
    const uniform = results.find((result) => result.id === 'uniform');

    expect(results[0]?.id).toBe('beta');
    expect(beta).toBeDefined();
    expect(uniform).toBeDefined();
    expect(beta?.parameters).toHaveLength(4);
    const [minimum, maximum, alpha, shapeBeta] = beta!.parameters;
    const sourceMinimum = Math.min(...values);
    const sourceMaximum = Math.max(...values);
    const normalized = values.map((value) => (value - sourceMinimum) / (sourceMaximum - sourceMinimum));
    const normalizedMean = mean(normalized);
    const normalizedVariance = variance(normalized, normalizedMean);
    const common = normalizedMean * (1 - normalizedMean) / normalizedVariance - 1;

    expect(minimum).toBeCloseTo(sourceMinimum, 12);
    expect(maximum).toBeCloseTo(sourceMaximum, 12);
    expect(alpha).toBeCloseTo(normalizedMean * common, 10);
    expect(shapeBeta).toBeCloseTo((1 - normalizedMean) * common, 10);
    expect(alpha).toBeGreaterThan(0);
    expect(shapeBeta).toBeGreaterThan(0);
    expect(beta?.statistic).toBeLessThan(uniform?.statistic ?? Number.POSITIVE_INFINITY);
    expect(results.every((result, index) => index === 0 || result.statistic >= results[index - 1].statistic)).toBe(true);
  });

  it('Weibull 以 P10/P50/P90 重建位置、尺度和形状，支持有负值的位置平移样本', () => {
    const values = generatedValues({ type: 'weibull', location: -4, scale: 2.25, shape: 1.6 }, 4_096, 20260815);
    const results = fitDistributions(values, candidates('weibull', 'normal', 'uniform'));
    const weibull = results.find((result) => String(result.id) === 'weibull');

    expect(values.some((value) => value < 0)).toBe(true);
    expect(results[0]?.id).toBe('weibull');
    expect(weibull).toBeDefined();
    expect(weibull?.parameters).toHaveLength(3);
    const [location, scale, shape] = weibull!.parameters;
    const sorted = [...values].sort((left, right) => left - right);
    const weibullQuantile = (probability: number) => location + scale * (-Math.log1p(-probability)) ** (1 / shape);

    expect(location).toBeLessThan(sorted[0]);
    expect(scale).toBeGreaterThan(0);
    expect(shape).toBeGreaterThan(0);
    expect(weibullQuantile(0.1)).toBeCloseTo(percentile(sorted, 0.1), 8);
    expect(weibullQuantile(0.5)).toBeCloseTo(percentile(sorted, 0.5), 8);
    expect(weibullQuantile(0.9)).toBeCloseTo(percentile(sorted, 0.9), 8);
    expect(results.every((result, index) => index === 0 || result.statistic >= results[index - 1].statistic)).toBe(true);
  });

  it('Poisson 使用样本均值、离散 K-S 排序，并保留零值计数', () => {
    const values = generatedValues({ type: 'poisson', lambda: 2.5 }, 4_096, 20260816);
    const results = fitDistributions(values, candidates('poisson', 'normal', 'uniform'));
    const poisson = results.find((result) => String(result.id) === 'poisson');

    expect(values).toContain(0);
    expect(values.every((value) => value >= 0 && Number.isInteger(value))).toBe(true);
    expect(results[0]?.id).toBe('poisson');
    expect(poisson).toMatchObject({ id: 'poisson', parameters: [mean(values)], sampleCount: values.length, excludedCount: 0 });
    expect(poisson?.statistic).toBeGreaterThanOrEqual(0);
    expect(poisson?.statistic).toBeLessThanOrEqual(1);
    expect(results.every((result, index) => index === 0 || result.statistic >= results[index - 1].statistic)).toBe(true);
  });

  it('退化、整数边界和样本不足不会伪造扩展分布参数，并保留中文错误合同', () => {
    const constant = [3, 3, 3];
    expect(fitDistributions(constant, candidates('beta', 'weibull'))).toEqual([]);
    expect(fitDistributions(constant, candidates('poisson'))).toMatchObject([{ id: 'poisson', parameters: [3] }]);
    expect(fitDistributions([-2, -1, 0, 1, 2], candidates('beta'))).toMatchObject([{ id: 'beta' }]);
    expect(fitDistributions([-1, 0, 1], candidates('poisson'))).toEqual([]);
    expect(fitDistributions([0, 1, 1.5, 2], candidates('poisson'))).toEqual([]);
    expect(() => fitDistributions([Number.NaN, Number.POSITIVE_INFINITY, 1, 2], candidates('beta', 'weibull', 'poisson')))
      .toThrow('分布拟合至少需要 3 个数值。');
  });

  it('异常值开关会更新 Poisson 参数、参与样本数和排除计数', () => {
    const values = [1, 2, 3, 4, 5, 100];
    const retained = findCandidate(values, 'poisson');
    const excluded = fitDistributions(values, candidates('poisson'), true).at(0);

    expect(filterOutliers(values)).toEqual([1, 2, 3, 4, 5]);
    expect(retained).toMatchObject({ parameters: [mean(values)], sampleCount: 6, excludedCount: 0 });
    expect(excluded).toMatchObject({ id: 'poisson', parameters: [3], sampleCount: 5, excludedCount: 1 });
    expect(excluded?.statistic).not.toBe(retained?.statistic);
  });

  it('批量拟合按列独立计算，不将不同序列的样本混合', () => {
    const results = fitDistributionsBatch([
      { id: 'revenue', name: '收入', values: [10, 11, 12, 13, 14], source: { workbookId: 'book-1', sheet: '模型', range: '模型!B2:B6', seriesId: 'B' } },
      { id: 'quantity', name: '数量', values: [100, 110, 120, 130, 140], source: { workbookId: 'book-1', sheet: '模型', range: '模型!C2:C6', seriesId: 'C' } },
    ], candidates('normal', 'uniform'));

    expect(results).toHaveLength(2);
    expect(results.map((item) => item.id)).toEqual(['revenue', 'quantity']);
    expect(results[0]).toMatchObject({ name: '收入', sourceCount: 5, finiteCount: 5, diagnostics: [], source: { range: '模型!B2:B6', seriesId: 'B' } });
    expect(results[1]).toMatchObject({ name: '数量', sourceCount: 5, finiteCount: 5, diagnostics: [], source: { range: '模型!C2:C6', seriesId: 'C' } });
    expect(results[0].results.find((item) => item.id === 'normal')?.parameters[0]).toBe(12);
    expect(results[1].results.find((item) => item.id === 'normal')?.parameters[0]).toBe(120);
    for (const item of results) {
      expect(item.results.map((candidate) => candidate.statistic)).toEqual([...item.results.map((candidate) => candidate.statistic)].sort((left, right) => left - right));
    }
  });

  it('批量拟合为每列保留非法输入诊断，且不阻断其他合法序列', () => {
    const results = fitDistributionsBatch([
      { id: 'valid', name: '有效列', values: [1, 2, 3, 4] },
      { id: 'missing', name: '缺失列' },
      { id: 'nonfinite', name: '无效列', values: [Number.NaN, Number.POSITIVE_INFINITY] },
      { id: 'short', name: '短列', values: [1, Number.NaN, 2] },
      { id: 'valid', name: '重复列', values: [5, 6, 7] },
      null as never,
    ], candidates('normal'));

    expect(results[0].results).toHaveLength(1);
    expect(results[1]).toMatchObject({ id: 'missing', sourceCount: 0, finiteCount: 0, diagnostics: ['拟合序列缺少数值数组。'] });
    expect(results[2]).toMatchObject({ id: 'nonfinite', sourceCount: 2, finiteCount: 0, diagnostics: ['拟合序列没有可用的有限数值。'] });
    expect(results[3]).toMatchObject({ id: 'short', sourceCount: 3, finiteCount: 2, diagnostics: ['分布拟合至少需要 3 个有限数值。'] });
    expect(results[4]).toMatchObject({ id: 'valid', name: '重复列', diagnostics: ['拟合序列标识重复：valid。'] });
    expect(results[5]).toMatchObject({ id: 'series-6', name: 'series-6', diagnostics: ['拟合序列定义必须是对象。'] });
    expect(() => fitDistributionsBatch(null as never, candidates('normal'))).toThrow('批量分布拟合输入必须是序列数组。');
  });

  it('批量候选排序和列级结果在相同输入下可重复', () => {
    const source = [
      { id: 'first', name: '第一列', values: [0, 1, 2, 3, 4, 5] },
      { id: 'second', name: '第二列', values: [10, 12, 15, 19, 24, 30] },
    ];
    const first = fitDistributionsBatch(source, candidates('normal', 'uniform', 'triangular'), false, 0.95);
    const repeated = fitDistributionsBatch(source, candidates('normal', 'uniform', 'triangular'), false, 0.95);

    expect(repeated).toEqual(first);
    expect(first.every((item) => item.results.every((candidate, index) => index === 0 || candidate.statistic >= item.results[index - 1].statistic))).toBe(true);
  });

  it('固定种子大样本基准确认 Beta/Weibull/Poisson 参数估计收敛且结果可复验', () => {
    const betaValues = generatedValues({ type: 'beta', minimum: 2, maximum: 9, alpha: 2, beta: 5 }, 12_000, 20260819);
    const beta = findCandidate(betaValues, 'beta');
    expect(beta).toBeDefined();
    expect(beta?.statistic).toBeLessThan(0.02);
    expect(beta?.acceptedAtConfidence).toBe(true);
    expect(beta?.parameters[0]).toBeGreaterThan(1.9);
    expect(beta?.parameters[0]).toBeLessThan(2.2);
    expect(beta?.parameters[1]).toBeGreaterThan(8.0);
    expect(beta?.parameters[1]).toBeLessThan(8.7);
    expect(beta?.parameters[2]).toBeGreaterThan(1.5);
    expect(beta?.parameters[2]).toBeLessThan(2.3);
    expect(beta?.parameters[3]).toBeGreaterThan(3.2);
    expect(beta?.parameters[3]).toBeLessThan(5.0);

    const weibullValues = generatedValues({ type: 'weibull', location: -3, scale: 4, shape: 1.8 }, 30_000, 20260820);
    const weibull = findCandidate(weibullValues, 'weibull');
    expect(weibull).toBeDefined();
    expect(weibull?.statistic).toBeLessThan(0.02);
    expect(weibull?.acceptedAtConfidence).toBe(true);
    expect(weibull?.parameters[0]).toBeCloseTo(-3, 0);
    expect(weibull?.parameters[1]).toBeCloseTo(4, 0);
    expect(weibull?.parameters[2]).toBeCloseTo(1.8, 0);

    const poissonValues = generatedValues({ type: 'poisson', lambda: 7.25 }, 12_000, 20260821);
    const poisson = findCandidate(poissonValues, 'poisson');
    expect(poisson).toBeDefined();
    expect(poisson?.parameters[0]).toBeCloseTo(7.25, 1);
    expect(poisson?.statistic).toBeLessThan(0.02);
    expect(poisson?.acceptedAtConfidence).toBe(true);
  });

  it('离散 K-S 在重复取值处同时检查跳点两侧，并保持全量计数', () => {
    const result = fitDistributions([0, 0, 1, 1, 2, 2], ['poisson'], false, 0.9).at(0);
    expect(result).toMatchObject({ sampleCount: 6, excludedCount: 0, confidenceLevel: 0.9 });
    expect(result?.statistic).toBeGreaterThanOrEqual(0);
    expect(result?.statistic).toBeLessThanOrEqual(1);
    expect(result?.pValue).toBeGreaterThanOrEqual(0);
    expect(result?.pValue).toBeLessThanOrEqual(1);
  });

  it('Poisson 率参数返回确定性的精确 Garwood 区间并包含点估计', () => {
    const values = [0, 1, 1, 2, 2, 3, 4, 5];
    const first = fitDistributions(values, ['poisson'], false, 0.95).at(0);
    const repeated = fitDistributions(values, ['poisson'], false, 0.95).at(0);
    const interval = first?.parameterConfidenceIntervals[0];

    expect(first).toEqual(repeated);
    expect(first?.parameterConfidenceDiagnostic).toBeNull();
    expect(interval).not.toBeNull();
    expect(Number.isFinite(interval?.[0])).toBe(true);
    expect(Number.isFinite(interval?.[1])).toBe(true);
    expect(interval?.[0]).toBeLessThanOrEqual(first?.parameters[0] ?? Number.NaN);
    expect(interval?.[1]).toBeGreaterThanOrEqual(first?.parameters[0] ?? Number.NaN);
  });

  it('Poisson 零总计数的 Garwood 下界为零且上界符合闭式结果', () => {
    const result = fitDistributions([0, 0, 0, 0], ['poisson'], false, 0.95).at(0);
    const interval = result?.parameterConfidenceIntervals[0];

    expect(interval?.[0]).toBe(0);
    expect(interval?.[1]).toBeCloseTo(-Math.log(0.025) / 4, 8);
    expect(result?.parameterConfidenceDiagnostic).toBeNull();
  });

  it('Poisson 极大安全总计数仍返回有限非负且包含点估计的区间', () => {
    const values = [1_000_000_000_000, 1_000_000_000_001, 999_999_999_999];
    const result = fitDistributions(values, ['poisson'], false, 0.999999).at(0);
    const interval = result?.parameterConfidenceIntervals[0];

    expect(result).toBeDefined();
    expect(interval).not.toBeNull();
    expect(Number.isFinite(interval?.[0])).toBe(true);
    expect(Number.isFinite(interval?.[1])).toBe(true);
    expect(interval?.[0]).toBeGreaterThanOrEqual(0);
    expect(interval?.[0]).toBeLessThanOrEqual(result?.parameters[0] ?? Number.NaN);
    expect(interval?.[1]).toBeGreaterThanOrEqual(result?.parameters[0] ?? Number.NaN);
  });

  it('无可靠解析区间的候选返回逐参数空区间和可审计中文诊断', () => {
    const cases: Array<[SupportedFitDistribution, number[]]> = [
      ['uniform', [0, 1, 2, 3, 4, 5]],
      ['triangular', [0, 0, 1, 1, 2, 3, 4]],
      ['beta', [-2, -1, 0, 1, 2, 3]],
      ['weibull', generatedValues({ type: 'weibull', location: -1, scale: 2, shape: 1.5 }, 128, 20260822)],
    ];

    for (const [id, values] of cases) {
      const result = fitDistributions(values, [id]).at(0);
      expect(result).toBeDefined();
      expect(result?.parameterConfidenceIntervals).toEqual(result?.parameters.map(() => null));
      expect(result?.parameterConfidenceDiagnostic).toMatch(/没有可靠|没有稳定/);
    }
  });
});
