import { describe, expect, it } from 'vitest';
import {
  fitDistributions,
  fitDistributionsBatch,
  kolmogorovSmirnovCriticalValue,
  type SupportedFitDistribution,
} from '../src/engine/fitting';
import {
  buildDisplayDistributionView,
  buildDisplayHistogram,
  buildDistributionView,
  crystalBallPercentile,
  percentileForDirection,
} from '../src/engine/statistics';

function expectFiniteIntervals(intervals: Array<[number, number] | null>, expectedLength: number) {
  expect(intervals).toHaveLength(expectedLength);
  for (const interval of intervals) {
    expect(interval).not.toBeNull();
    expect(interval?.every(Number.isFinite)).toBe(true);
    expect(interval?.[0]).toBeLessThanOrEqual(interval?.[1] ?? Number.NaN);
  }
}

describe('分布拟合结构化合同', () => {
  it('正态拟合返回有限、单调且包含点估计的参数置信区间', () => {
    const confidenceLevel = 0.9;
    const result = fitDistributions(
      [-2, -1, 0, 1, 2, 3, 4, 5],
      ['normal'],
      false,
      confidenceLevel,
    )[0];

    expect(result).toBeDefined();
    expect(result).toMatchObject({
      id: 'normal',
      sampleCount: 8,
      excludedCount: 0,
      confidenceLevel,
      parameterConfidenceDiagnostic: null,
    });
    expectFiniteIntervals(result!.parameterConfidenceIntervals, result!.parameters.length);
    result!.parameters.forEach((parameter, index) => {
      const interval = result!.parameterConfidenceIntervals[index];
      expect(interval?.[0]).toBeLessThanOrEqual(parameter);
      expect(interval?.[1]).toBeGreaterThanOrEqual(parameter);
    });
    expect(result!.criticalValue).toBeCloseTo(
      kolmogorovSmirnovCriticalValue(result!.sampleCount, confidenceLevel),
      12,
    );
    expect(result!.acceptedAtConfidence).toBe(result!.statistic <= result!.criticalValue);
    expect(Number.isFinite(result!.pValue)).toBe(true);
    expect(result!.pValue).toBeGreaterThanOrEqual(0);
    expect(result!.pValue).toBeLessThanOrEqual(1);
  });

  it('对数正态拟合的算术参数区间字段完整且重复运行稳定', () => {
    const values = [1.2, 1.7, 2.4, 3.1, 4.6, 6.8, 9.2, 13.5];
    const first = fitDistributions(values, ['lognormal'], false, 0.95)[0];
    const repeated = fitDistributions(values, ['lognormal'], false, 0.95)[0];

    expect(first).toEqual(repeated);
    expect(first).toMatchObject({
      id: 'lognormal',
      sampleCount: values.length,
      excludedCount: 0,
      confidenceLevel: 0.95,
      parameterConfidenceDiagnostic: null,
    });
    expectFiniteIntervals(first!.parameterConfidenceIntervals, 3);
    expect(first!.parameterConfidenceIntervals[0]).toEqual([first!.parameters[0], first!.parameters[0]]);
    for (const parameterIndex of [1, 2]) {
      const parameter = first!.parameters[parameterIndex];
      const interval = first!.parameterConfidenceIntervals[parameterIndex];
      expect(interval?.[0]).toBeLessThanOrEqual(parameter);
      expect(interval?.[1]).toBeGreaterThanOrEqual(parameter);
    }
  });

  it('批量拟合保持每个源序列独立，并保留有限数、排除数和来源谱系', () => {
    const source = [
      {
        id: 'revenue',
        name: '收入',
        values: [10, 11, Number.NaN, 12, 13, 14],
        source: { workbookId: 'book-1', sheet: '模型', range: '模型!B2:B7', seriesId: 'B' },
      },
      {
        id: 'quantity',
        name: '数量',
        values: [100, 110, 120, 130, 140],
        source: { workbookId: 'book-1', sheet: '模型', range: '模型!C2:C6', seriesId: 'C' },
      },
    ];

    const results = fitDistributionsBatch(source, ['normal', 'uniform'], false, 0.95);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      id: 'revenue',
      name: '收入',
      sourceCount: 6,
      finiteCount: 5,
      source: source[0].source,
      diagnostics: [],
    });
    expect(results[1]).toMatchObject({
      id: 'quantity',
      name: '数量',
      sourceCount: 5,
      finiteCount: 5,
      source: source[1].source,
      diagnostics: [],
    });
    expect(results[0].results.find((candidate) => candidate.id === 'normal')?.parameters[0]).toBe(12);
    expect(results[1].results.find((candidate) => candidate.id === 'normal')?.parameters[0]).toBe(120);
    // Non-finite source cells are excluded before fitting and are accounted for
    // by the batch finiteCount/sourceCount fields; fit-level excludedCount is
    // reserved for the optional IQR outlier filter.
    expect(results[0].results.every((candidate) => candidate.sampleCount === 5 && candidate.excludedCount === 0)).toBe(true);
    expect(results[1].results.every((candidate) => candidate.excludedCount === 0)).toBe(true);

    // The returned source object must not alias caller-owned metadata.
    source[0].source.range = '被修改的范围';
    expect(results[0].source?.range).toBe('模型!B2:B7');
  });

  it('候选结果按 K-S 升序稳定排序，接受关系与临界值一致', () => {
    const candidates: SupportedFitDistribution[] = ['uniform', 'normal', 'triangular'];
    const first = fitDistributions([0, 1, 2, 3, 4, 5, 6, 7], candidates, false, 0.95);
    const repeated = fitDistributions([0, 1, 2, 3, 4, 5, 6, 7], candidates, false, 0.95);

    expect(first).toEqual(repeated);
    expect(first.every((result, index) => index === 0 || result.statistic >= first[index - 1]!.statistic)).toBe(true);
    for (const result of first) {
      expect(result.acceptedAtConfidence).toBe(result.statistic <= result.criticalValue);
      expect(result.criticalValue).toBeCloseTo(
        kolmogorovSmirnovCriticalValue(result.sampleCount, result.confidenceLevel),
        12,
      );
    }
  });
});

describe('GFX-001~GFX-003 统计图形结构合同', () => {
  it('GFX-001 保留请求空箱、边界包含规则和完整概率分母', () => {
    const values = [0, 0.01, 0.99, 1];
    const bins = buildDistributionView(values, 'probability', 10);

    expect(bins).toHaveLength(10);
    expect(bins[0].minimum).toBe(0);
    expect(bins.at(-1)?.maximum).toBe(1);
    expect(bins.filter((bin) => bin.count === 0).length).toBeGreaterThan(0);
    expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(values.length);
    expect(bins.reduce((sum, bin) => sum + bin.value, 0)).toBeCloseTo(1, 12);
    expect(bins[0].count).toBeGreaterThan(0);
    expect(bins.at(-1)?.count).toBeGreaterThan(0);
    expect(bins.every((bin) => bin.maximum >= bin.minimum && Number.isFinite(bin.width))).toBe(true);
  });

  it('GFX-001/GFX-002 保留上下溢出计数，累积与反向累积方向互补', () => {
    const sample = [-1000, ...Array.from({ length: 100 }, () => 0), 1000];
    const display = buildDisplayHistogram(sample, 8);
    const cumulative = buildDisplayDistributionView(sample, 'cumulative', 8).bins;
    const reverse = buildDisplayDistributionView(sample, 'reverse-cumulative', 8).bins;

    expect(display.totalCount).toBe(102);
    expect(display.belowRangeCount).toBe(1);
    expect(display.aboveRangeCount).toBe(1);
    expect(display.displayedCount + display.belowRangeCount + display.aboveRangeCount).toBe(display.totalCount);
    expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(display.displayedCount);
    expect(cumulative.at(-1)?.value).toBeCloseTo(101 / 102, 12);
    expect(reverse[0]?.value).toBeCloseTo(101 / 102, 12);
    expect(cumulative.every((bin, index) => index === 0 || bin.value >= cumulative[index - 1]!.value)).toBe(true);
    expect(reverse.every((bin, index) => index === 0 || bin.value <= reverse[index - 1]!.value)).toBe(true);
    cumulative.forEach((bin, index) => {
      expect(bin.value + reverse[index]!.value).toBeCloseTo(1 + bin.probability!, 12);
    });
  });

  it('GFX-002 below/above 百分位保持方向定义，GFX-003 统计字段不产生非有限值', () => {
    const sorted = [1, 2, 2, 3, 4, 5];
    expect(crystalBallPercentile(sorted, 0.1)).toBe(1);
    expect(crystalBallPercentile(sorted, 0.9)).toBe(5);
    expect(percentileForDirection(sorted, 0.1, 'below')).toBe(1);
    expect(percentileForDirection(sorted, 0.1, 'above')).toBe(5);
    expect(percentileForDirection(sorted, 0.9, 'below')).toBe(5);
    expect(percentileForDirection(sorted, 0.9, 'above')).toBe(1);

    const views = [
      buildDisplayDistributionView(sorted, 'frequency', 6),
      buildDisplayDistributionView(sorted, 'probability', 6),
      buildDisplayDistributionView(sorted, 'density', 6),
      buildDisplayDistributionView(sorted, 'cumulative', 6),
      buildDisplayDistributionView(sorted, 'reverse-cumulative', 6),
    ];
    for (const view of views) {
      expect(view.totalCount).toBe(sorted.length);
      expect(view.displayedCount).toBe(sorted.length);
      expect(view.belowRangeCount).toBe(0);
      expect(view.aboveRangeCount).toBe(0);
      const geometryValues = view.bins.flatMap((bin) => [
        bin.minimum,
        bin.maximum,
        bin.width,
        bin.count,
        bin.probability,
        bin.density,
        bin.cumulativeCount,
        bin.cumulativeProbability,
        bin.reverseCumulativeCount,
        bin.reverseCumulativeProbability,
        bin.value,
        bin.displayValue,
      ]);
      expect(geometryValues.every((value) => Number.isFinite(value))).toBe(true);
    }
  });
});
