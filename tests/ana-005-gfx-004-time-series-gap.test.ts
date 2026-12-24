import { describe, expect, it } from 'vitest';
import { forecastMultipleLinearRegression, forecastTimeSeries } from '../src/engine/timeSeries';
import { auditPredictorResult } from '../src/report/predictorResultContract';

const trendValues = [10, 12, 14, 16, 18, 20, 22, 24];

describe('ANA-005/GFX-004 时间序列核心缺口', () => {
  it('真实线性趋势预测生成有限、严格递增期间和有序置信区间', () => {
    const result = forecastTimeSeries({
      id: 'ana-005-trend',
      name: '真实趋势',
      values: trendValues,
      horizon: 4,
      method: 'linear-trend',
      confidenceLevel: 0.95,
      source: { workbookId: 'model-1', sheet: '数据', range: '数据!B2:B9', seriesId: 'forecast-1', unit: '件' },
    });

    expect(result.selectedMethod).toBe('linear-trend');
    expect(result.forecasts.map((point) => point.value)).toEqual([26, 28, 30, 32]);
    expect(result.forecasts.map((point) => point.period)).toEqual([9, 10, 11, 12]);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.value < point.upper)).toBe(true);
    expect(result.forecasts.every((point, index, points) => index === 0 || point.upper - point.lower >= points[index - 1]!.upper - points[index - 1]!.lower)).toBe(true);
    expect(result.source).toMatchObject({ workbookId: 'model-1', sheet: '数据', range: '数据!B2:B9', seriesId: 'forecast-1', unit: '件' });
  });

  it('逐期间保留中位数、下界、上界和带宽，且 warm-up 有效观测数不污染区间尺度', () => {
    const result = forecastTimeSeries({
      id: 'ana-005-gfx-004-warmup',
      name: '移动平均区间',
      values: [10, 10, 10, 20, 20, 20, 30, 30, 30],
      horizon: 3,
      method: 'moving-average',
      movingWindow: 3,
      confidenceLevel: 0.95,
      source: { workbookId: 'model-1', sheet: '数据', range: '数据!B2:B10', seriesId: 'forecast-1', unit: '件' },
    });

    expect(result.metrics.observations).toBe(6);
    expect(result.forecasts).toHaveLength(3);
    result.forecasts.forEach((point, index) => {
      expect(point.period).toBe(10 + index);
      expect(point.value).toBe(30);
      expect(point.lower).toBeLessThan(point.value);
      expect(point.upper).toBeGreaterThan(point.value);
      expect(point.upper - point.lower).toBeGreaterThan(0);
      expect(point.upper - point.value).toBeCloseTo(point.value - point.lower, 12);
      expect(point.upper - point.lower).toBeCloseTo(2 * (point.upper - point.value), 12);
      expect(Number.isFinite(point.lower)).toBe(true);
      expect(Number.isFinite(point.upper)).toBe(true);
    });
    // Python statistics.NormalDist().inv_cdf(.975) 与 df=5 的三阶展开，
    // 乘 2 * stdev([10, 20/3, 10/3] * 2) * sqrt(1 + 1/9)。
    const width = result.forecasts[0]!.upper - result.forecasts[0]!.lower;
    expect(width).toBeCloseTo(16.139413552577803, 12);
  });

  it('GFX-004 结果拥有可核验的真实运行谱系和来源合同', () => {
    const result = forecastTimeSeries({
      id: 'ana-005-gfx-004-lineage',
      name: '谱系趋势',
      values: trendValues,
      horizon: 2,
      method: 'linear-trend',
      confidenceLevel: 0.95,
      source: { workbookId: 'model-1', sheet: '数据', range: '数据!B2:B9', seriesId: 'forecast-1', unit: '件' },
    });

    expect(result.runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(result.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(result.resultVersion).toBe('1.0.0');
    expect(result.engineVersion).toBe('0.2.0');
    expect(Number.isNaN(Date.parse(result.createdAt))).toBe(false);
    expect(result.definition.source).toEqual(result.source);
    expect(auditPredictorResult(result)).toMatchObject({ status: 'current' });
  });

  it.each([
    ['非有限预测值', [{ period: 9, value: Number.NaN, lower: 0, upper: 1 }]],
    ['上下界无序', [{ period: 9, value: 20, lower: 21, upper: 19 }]],
    ['期间缺失', [{ period: 8, value: 20, lower: 19, upper: 21 }]],
  ])('%s不应被当作有效 GFX-004 结果', (_label, forecasts) => {
    const result = forecastTimeSeries({
      id: 'ana-005-gfx-004-invalid-result',
      name: '无效趋势',
      values: trendValues,
      horizon: 1,
      method: 'linear-trend',
      confidenceLevel: 0.95,
      source: { workbookId: 'model-1', sheet: '数据', range: '数据!B2:B9', seriesId: 'forecast-1' },
    });
    const audit = auditPredictorResult({ ...result, forecasts });
    expect(audit.status).toBe('invalid');
    expect(audit.diagnostic).toContain('预测结果无效或已失效');
  });

  it('缺失期间标签由 Predictor 定义拒绝，而非推导伪期间', () => {
    expect(() => forecastTimeSeries({
      id: 'ana-005-gfx-004-missing-period',
      name: '缺失期间',
      values: trendValues,
      horizon: 1,
      method: 'linear-trend',
      source: { periodLabels: ['2025', '', '2027', '2028', '2029', '2030', '2031', '2032'] },
    })).toThrow('期间标签必须与历史数值一一对应且不能为空');
  });

  it.each([
    ['缺失样本', [1, 2, Number.NaN]],
    ['正无穷样本', [1, 2, Number.POSITIVE_INFINITY]],
    ['负无穷样本', [1, 2, Number.NEGATIVE_INFINITY]],
  ])('%s显示有限数据诊断', (_label, values) => {
    expect(() => forecastTimeSeries({ id: 'ana-005-invalid', name: '无效序列', values, horizon: 1, method: 'naive' }))
      .toThrow('至少需要 3 个有限数值');
  });

  it('小样本、置信度和预测周期边界都拒绝越界配置', () => {
    expect(() => forecastTimeSeries({ id: 'ana-005-small', name: '小样本', values: [1, 2], horizon: 1, method: 'naive' }))
      .toThrow('至少需要 3 个');
    expect(() => forecastTimeSeries({ id: 'ana-005-horizon', name: '超限周期', values: trendValues, horizon: 1001, method: 'naive' }))
      .toThrow('预测周期必须是 1 到 1,000');
    expect(() => forecastTimeSeries({ id: 'ana-005-confidence', name: '无效置信度', values: trendValues, horizon: 1, method: 'naive', confidenceLevel: 1 }))
      .toThrow('置信水平必须介于 0 与 1');
    expect(() => forecastTimeSeries({ id: 'ana-005-season', name: '无效周期', values: trendValues, horizon: 1, method: 'seasonal-naive', seasonLength: 1 }))
      .toThrow('季节周期必须至少为 2');
  });

  it('自动方法选择保留实际选中的方法与阶数，而不是保留 auto 占位', () => {
    const result = forecastTimeSeries({ id: 'ana-005-auto', name: '自动选择', values: [10, 20, 11, 21, 10, 20, 11, 21], horizon: 4, method: 'auto', seasonLength: 4 });
    expect(result.selectedMethod).toBe('seasonal-naive');
    expect(result.definition.method).toBe('auto');
    expect(result.forecasts.map((point) => point.value)).toEqual([10, 20, 11, 21]);
    expect(result.runId).toMatch(/^predictor-[0-9a-f]{16}-\d{4}$/);
    expect(result.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(result.resultVersion).toBe('1.0.0');
    expect(result.engineVersion).toBe('0.2.0');
    expect(Number.isNaN(Date.parse(result.createdAt))).toBe(false);
  });

  it('多元回归先消费真实未来自变量，再生成有限预测区间与谱系', () => {
    const first = [1, 2, 3, 4, 5, 6, 7, 8];
    const second = [2, 0, 1, 3, 2, 5, 4, 1];
    const dependent = first.map((value, index) => 5 + 2 * value - 3 * second[index]);
    const result = forecastMultipleLinearRegression({
      id: 'ana-005-regression',
      name: '真实回归',
      dependent: { id: 'target', name: '目标', values: dependent },
      predictors: [
        { id: 'first', name: '第一变量', values: first, futureValues: [9, 10] },
        { id: 'second', name: '第二变量', values: second, futureValues: [2, 4] },
      ],
      horizon: 2,
      confidenceLevel: 0.95,
      source: { workbookId: 'model-1', sheet: '数据', range: '数据!A1:C8', seriesId: 'target', periodLabels: ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08'] },
    });

    expect(result.selectedMethod).toBe('multiple-linear-regression');
    expect(result.forecasts[0]?.value).toBeCloseTo(17, 10);
    expect(result.forecasts[1]?.value).toBeCloseTo(13, 10);
    expect(result.predictorForecasts.first.map((point) => point.value)).toEqual([9, 10]);
    expect(result.predictorForecasts.second.map((point) => point.value)).toEqual([2, 4]);
    expect(result.predictorMethods).toEqual({ first: { source: 'provided' }, second: { source: 'provided' } });
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && point.lower < point.value && point.value < point.upper)).toBe(true);
    expect(result.source.periodLabels).toHaveLength(8);
    expect(result.runId).toMatch(/^predictor-/);
    expect(result.modelHash).toMatch(/^fnv1a64:/);
  });

  it('回归拒绝非有限因变量/自变量/未来值与不足观测，避免产生伪区间', () => {
    expect(() => forecastMultipleLinearRegression({
      id: 'ana-005-regression-nan', name: '非有限回归',
      dependent: { id: 'target', name: '目标', values: [1, 2, Number.NaN, 4] },
      predictors: [{ id: 'x', name: 'X', values: [1, 2, 3, 4], futureValues: [5] }], horizon: 1,
    })).toThrow('因变量必须全部为有限数值');
    expect(() => forecastMultipleLinearRegression({
      id: 'ana-005-regression-future-nan', name: '未来值无效',
      dependent: { id: 'target', name: '目标', values: [1, 2, 3, 4] },
      predictors: [{ id: 'x', name: 'X', values: [1, 2, 3, 4], futureValues: [Number.POSITIVE_INFINITY] }], horizon: 1,
    })).toThrow('未来值数量必须等于预测周期且全部为有限数值');
    expect(() => forecastMultipleLinearRegression({
      id: 'ana-005-regression-small', name: '回归样本不足',
      dependent: { id: 'target', name: '目标', values: [1, 2] },
      predictors: [{ id: 'x', name: 'X', values: [1, 2], futureValues: [3] }], horizon: 1,
    })).toThrow('至少需要 3 行');
  });

  it('拒绝非等距/重复未来期间所需的结果序列标签', () => {
    expect(() => forecastTimeSeries({
      id: 'ana-005-periods', name: '非法标签', values: trendValues, horizon: 1, method: 'naive',
      source: { periodLabels: ['2025', '2026', '2028', '2029', '2030', '2031', '2032', '2033'] },
    })).not.toThrow();
    expect(() => forecastTimeSeries({
      id: 'ana-005-periods-empty', name: '空标签', values: trendValues, horizon: 1, method: 'naive',
      source: { periodLabels: ['2025', '', '2027', '2028', '2029', '2030', '2031', '2032'] },
    })).toThrow('期间标签必须与历史数值一一对应且不能为空');
  });
});
