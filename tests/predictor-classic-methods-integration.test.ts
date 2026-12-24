import { describe, expect, it } from 'vitest';
import { forecastTimeSeries, validateTimeSeriesDefinition } from '../src/engine/timeSeries';

const seasonal = Array.from({ length: 24 }, (_, index) => 20 + index * 0.5 + [2, -1, 0, 1][index % 4]!);
const trend = [10, 12, 15, 19, 24, 30, 37];

describe('forecastTimeSeries 接入 Crystal Ball 经典预测法', () => {
  it('单指数平滑返回有限拟合/预测与指标', () => {
    const result = forecastTimeSeries({ id: 'se', name: '单指数', values: trend, horizon: 3, method: 'single-exponential' });
    expect(result.selectedMethod).toBe('single-exponential');
    expect(result.forecasts).toHaveLength(3);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && Number.isFinite(point.lower) && Number.isFinite(point.upper))).toBe(true);
    expect(result.fittedValues).toHaveLength(trend.length);
  });

  it('双重移动平均使用 movingWindow 并外推', () => {
    const values = [1, 2, 3, 4, 5, 6];
    const result = forecastTimeSeries({ id: 'dma', name: '双重移动平均', values, horizon: 2, method: 'double-moving-average', movingWindow: 3 });
    expect(result.selectedMethod).toBe('double-moving-average');
    expect(result.forecasts.map((point) => point.value)).toEqual([7, 8]);
  });

  it('Holt-Winters 加法/乘法均需要季节周期', () => {
    for (const method of ['holt-winters-additive', 'holt-winters-multiplicative'] as const) {
      expect(() => validateTimeSeriesDefinition({ id: method, name: method, values: seasonal, horizon: 4, method })).toThrow();
      const result = forecastTimeSeries({ id: method, name: method, values: seasonal, horizon: 4, method, seasonLength: 4 });
      expect(result.selectedMethod).toBe(method);
      expect(result.forecasts).toHaveLength(4);
      expect(result.forecasts.every((point) => Number.isFinite(point.value))).toBe(true);
    }
  });

  it('阻尼趋势返回有限预测', () => {
    const result = forecastTimeSeries({ id: 'dt', name: '阻尼趋势', values: trend, horizon: 4, method: 'damped-trend' });
    expect(result.selectedMethod).toBe('damped-trend');
    expect(result.forecasts).toHaveLength(4);
    expect(result.forecasts.every((point) => Number.isFinite(point.value))).toBe(true);
  });

  it('自动比较候选集不变（仍为 10 个工作单元，不纳入经典方法）', () => {
    const result = forecastTimeSeries({ id: 'auto', name: '自动比较', values: seasonal, horizon: 2, method: 'auto', seasonLength: 4 });
    expect(result.methodComparisons?.length).toBe(10);
    // 经典方法可显式选择，但不进入半自动候选集。
    expect(result.methodComparisons?.some((comparison) => ['single-exponential', 'double-moving-average', 'holt-winters-additive', 'holt-winters-multiplicative', 'damped-trend'].includes(comparison.method))).toBe(false);
  });
});
