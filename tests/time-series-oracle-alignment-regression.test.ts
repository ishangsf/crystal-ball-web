import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';

// Crystal Ball Examples/CB Predictor Examples/Shampoo Sales.xlsx 中公开的
// Model!C4:C42 数值。这里只绑定公开输入与固定配置，不读取 CB_DATA_ 私有载荷。
const shampooSales = [
  15405, 12872, 22852, 15629, 11850, 13376, 19059, 15909, 15671, 16651,
  22208, 24070, 47546, 47714, 44845, 25148, 34960, 34400, 36178, 31586,
  41119, 36598, 44996, 26099, 30495, 37227, 30187, 41903, 50777, 46956,
  51015, 33840, 45262, 49783, 50721, 39621, 62190, 51687, 42225,
];

describe('ANA-005 Shampoo ARIMA 公开配置回归', () => {
  it('无常数 Custom ARIMA 会拟合有界 AR/MA 系数，而不是退化为均值差分', () => {
    const result = forecastTimeSeries({
      id: 'shampoo-public',
      name: 'Shampoo Sales',
      values: shampooSales,
      horizon: 14,
      method: 'arima',
      arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false },
      confidenceLevel: 0.95,
    });

    expect(result.metrics.observations).toBe(38);
    expect(result.forecasts[0]?.value).toBeCloseTo(46086.26809264968, 6);
    expect(result.forecasts.at(-1)?.value).toBeCloseTo(47120.594462402885, 6);
    expect(result.forecasts[0]?.value).not.toBeCloseTo(42985.10729928595, 0);
  });

  it('95% 预测区间使用正确尾部正态分位数并与公开 API 区间量级一致', () => {
    const result = forecastTimeSeries({
      id: 'shampoo-public-interval',
      name: 'Shampoo Sales',
      values: shampooSales,
      horizon: 14,
      method: 'arima',
      arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false },
      confidenceLevel: 0.95,
    });
    const first = result.forecasts[0]!;
    const last = result.forecasts.at(-1)!;
    const normal95 = 1.95996;

    // Oracle Predictor.Net 公开 API：首期约 46071.08，区间 29039.31–63102.86。
    // Oracle Predictor 报告按五位临界值生成区间。
    expect(((first.upper - first.lower) / 2) / result.metrics.rmse).toBeCloseTo(normal95, 10);
    expect(first.lower).toBeGreaterThan(27_000);
    expect(first.upper).toBeLessThan(65_000);
    expect(first.lower).toBeLessThan(first.value);
    expect(first.upper).toBeGreaterThan(first.value);
    expect(first.upper - first.lower).toBeGreaterThan(30_000);

    // ARIMA(1,1,2) 的 MA(2) 冲击只在 lag 1/2 注入；后续 psi 仅由 AR(1)
    // 传播。这个尺度断言防止把 theta2 * psi[t-2] 错误延伸到所有后续滞后。
    expect((((last.upper - last.lower) / 2) / result.metrics.rmse) / normal95).toBeCloseTo(1.8200810952055537, 8);
  });

  it('ARIMA(0,1,1) 的 MA(1) 误差冲击不会形成错误的几何尾项', () => {
    const result = forecastTimeSeries({
      id: 'arima-011-error-scale',
      name: 'ARIMA(0,1,1) error scale',
      values: [100, 103, 108, 111, 117, 119, 126, 130, 136, 141, 145, 151],
      horizon: 4,
      method: 'arima',
      arimaOrder: { p: 0, d: 1, q: 1 },
      confidenceLevel: 0.95,
    });
    const halfWidths = result.forecasts.map((point) => (point.upper - point.lower) / 2);
    const relativeVariances = halfWidths.map((width) => (width / halfWidths[0]!) ** 2);
    const firstInnovationVariance = relativeVariances[1]! - relativeVariances[0]!;
    expect(relativeVariances[2]! - relativeVariances[1]!).toBeCloseTo(firstInnovationVariance, 10);
    expect(relativeVariances[3]! - relativeVariances[2]!).toBeCloseTo(firstInnovationVariance, 10);
  });

  it('ARIMA(0,1,1) 拟合只消费上一期残差，不把当前观测泄漏进自身预测', () => {
    const values = [100, 103, 108, 111, 117, 119, 126, 130, 136, 141, 145, 151];
    const result = forecastTimeSeries({
      id: 'arima-011-no-lookahead',
      name: 'ARIMA(0,1,1) no lookahead',
      values,
      horizon: 2,
      method: 'arima',
      arimaOrder: { p: 0, d: 1, q: 1, includeConstant: false },
    });
    expect(result.fittedValues[1]).toBe(values[0]);
    expect(result.residuals[1]).toBe(values[1]! - values[0]!);
    expect(result.residuals[1]).not.toBe(0);
    expect(result.metrics.observations).toBe(values.length - 1);
    expect(result.methodComparisons?.[0]?.arimaModel).toMatchObject({
      informationCriterion: 'BIC', effectiveObservations: values.length - 1, parameterCount: 1,
    });
  });

  it('legacy SARIMA 的 seasonalQ=0 与 seasonalQ=1 具有不同的季节 MA 语义', () => {
    const values = Array.from({ length: 32 }, (_, index) => 100 + (index % 4) * 10 + Math.floor(index / 4) * 4);
    const make = (seasonalQ: 0 | 1) => forecastTimeSeries({
      id: `sarima-q-${seasonalQ}`,
      name: `SARIMA seasonalQ=${seasonalQ}`,
      values,
      horizon: 4,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ, seasonLength: 4 },
      confidenceLevel: 0.95,
    });
    const q0 = make(0);
    const q1 = make(1);
    expect(q1.forecasts.map((point) => point.value)).not.toEqual(q0.forecasts.map((point) => point.value));
    expect(q1.forecasts.every((point) => Number.isFinite(point.lower) && point.lower < point.value && point.value < point.upper)).toBe(true);
  });
});
