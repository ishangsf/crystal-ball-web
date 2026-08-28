import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';

const values = Array.from({ length: 48 }, (_, index) =>
  100 + index * 1.8 + Math.sin(index / 2) * 8 + (index % 4) * 2,
);

function assertFiniteForecast(result: ReturnType<typeof forecastTimeSeries>, horizon: number) {
  expect(result.forecasts).toHaveLength(horizon);
  expect(result.fittedValues).toHaveLength(result.definition.values.length);
  expect(result.residuals).toHaveLength(result.definition.values.length);
  expect(result.fittedValues.every(Number.isFinite)).toBe(true);
  expect(result.residuals.every(Number.isFinite)).toBe(true);
  expect(result.forecasts.every((point) => Number.isFinite(point.value)
    && Number.isFinite(point.lower)
    && Number.isFinite(point.upper)
    && point.lower < point.value
    && point.value < point.upper)).toBe(true);
}

describe('通用 ARIMA/SARIMA 自主阶数', () => {
  it('支持非季节性 p/q 为 2 的 ARIMA 组合并保持确定性', () => {
    const definition = {
      id: 'general-arima-202',
      name: '通用 ARIMA(2,0,2)',
      values,
      horizon: 6,
      method: 'arima' as const,
      arimaOrder: { p: 2, d: 0, q: 2 },
      confidenceLevel: 0.95,
    };
    const first = forecastTimeSeries(definition);
    const second = forecastTimeSeries(definition);

    expect(first.definition.arimaOrder).toEqual({ p: 2, d: 0, q: 2 });
    expect(second.fittedValues).toEqual(first.fittedValues);
    expect(second.residuals).toEqual(first.residuals);
    expect(second.forecasts).toEqual(first.forecasts);
    assertFiniteForecast(first, 6);
  });

  it('支持非季节性差分 ARIMA(2,1,1) 并恢复原始水平', () => {
    const result = forecastTimeSeries({
      id: 'general-arima-211',
      name: '通用差分 ARIMA',
      values,
      horizon: 5,
      method: 'arima',
      arimaOrder: { p: 2, d: 1, q: 1 },
      confidenceLevel: 0.95,
    });

    expect(result.definition.arimaOrder).toMatchObject({ p: 2, d: 1, q: 1 });
    expect(result.forecasts[0]!.period).toBe(values.length + 1);
    expect(result.forecasts[0]!.value).toBeGreaterThan(values[values.length - 1]! - 20);
    assertFiniteForecast(result, 5);
  });

  it('支持非季节与季节 p/q/P/Q 为 2、d/D 为 1 的 SARIMA 组合', () => {
    const result = forecastTimeSeries({
      id: 'general-sarima-211-212-4',
      name: '通用 SARIMA',
      values,
      horizon: 6,
      method: 'seasonal-arima',
      seasonalArimaOrder: {
        p: 2,
        d: 1,
        q: 1,
        seasonalP: 2,
        seasonalD: 1,
        seasonalQ: 2,
        seasonLength: 4,
      },
      confidenceLevel: 0.95,
    });

    expect(result.definition.seasonalArimaOrder).toMatchObject({
      p: 2, d: 1, q: 1, seasonalP: 2, seasonalD: 1, seasonalQ: 2, seasonLength: 4,
    });
    expect(typeof result.seasonalDetected).toBe('boolean');
    assertFiniteForecast(result, 6);
  });

  it('合理规模的高阶 ARIMA/SARIMA 全长回推在有界时间内完成且保留 ULS 谱系', () => {
    const startedAt = performance.now();
    const arima = forecastTimeSeries({
      id: 'general-arima-performance', name: '通用 ARIMA 性能合同', values, horizon: 3,
      method: 'arima', arimaOrder: { p: 2, d: 0, q: 2 }, confidenceLevel: 0.95,
    });
    const sarima = forecastTimeSeries({
      id: 'general-sarima-performance', name: '通用 SARIMA 性能合同', values, horizon: 3,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 2, d: 1, q: 1, seasonalP: 2, seasonalD: 1, seasonalQ: 2, seasonLength: 4 },
      confidenceLevel: 0.95,
    });
    const elapsedMilliseconds = performance.now() - startedAt;

    for (const result of [arima, sarima]) {
      assertFiniteForecast(result, 3);
      const diagnostics = result.methodComparisons?.find(({ selected }) => selected)?.arimaModel;
      expect(diagnostics).toMatchObject({
        estimation: 'unconditional-least-squares',
        residualInitialization: 'one-pass-full-length-backcast',
      });
      const differencedSampleCount = result.definition.values.length
        - (result.definition.arimaOrder?.d ?? result.definition.seasonalArimaOrder?.d ?? 0)
        - (result.definition.seasonalArimaOrder?.seasonalD
          ? result.definition.seasonalArimaOrder.seasonLength
          : 0);
      expect(diagnostics?.backcastCount).toBe(differencedSampleCount);
      expect(diagnostics?.effectiveObservations).toBe(differencedSampleCount);
    }

    // 本机修复后该组合通常不足 500ms；4s 为全量并发预留宽裕空间，
    // 仍会阻断此前单项超过 15s 的数量级回退。
    expect(elapsedMilliseconds).toBeLessThan(4_000);
  });

  it('对超出阶数、季节周期和小样本输入给出受控中文诊断', () => {
    expect(() => forecastTimeSeries({
      id: 'general-arima-invalid-order', name: '阶数超限', values, horizon: 1, method: 'arima',
      arimaOrder: { p: 3, d: 0, q: 0 },
    })).toThrow('当前自主实现仅支持非季节性 ARIMA');

    expect(() => forecastTimeSeries({
      id: 'general-arima-invalid-d', name: '差分超限', values, horizon: 1, method: 'arima',
      arimaOrder: { p: 1, d: 2, q: 0 },
    })).toThrow('当前自主实现仅支持非季节性 ARIMA');

    expect(() => forecastTimeSeries({
      id: 'general-sarima-invalid-season', name: '周期无效', values, horizon: 1, method: 'seasonal-arima',
      seasonalArimaOrder: { p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 1 },
    })).toThrow('季节性 ARIMA 周期');

    expect(() => forecastTimeSeries({
      id: 'general-sarima-small', name: '样本不足', values: values.slice(0, 16), horizon: 1, method: 'seasonal-arima',
      seasonalArimaOrder: { p: 2, d: 1, q: 2, seasonalP: 2, seasonalD: 1, seasonalQ: 2, seasonLength: 4 },
    })).toThrow('季节性 ARIMA');
  });
});
