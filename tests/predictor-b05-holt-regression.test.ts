import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { forecastMultipleLinearRegression, forecastTimeSeries } from '../src/engine/timeSeries';

const evidenceRoot = 'artifacts/examples-live-20261224/project';
const tolerance = (oracle: number) => 1e-9 + 1e-7 * Math.abs(oracle);
const readEvidence = (file: string) => JSON.parse(readFileSync(`${evidenceRoot}/${file}`, 'utf8')) as any;

describe('B-05 Predictor.Net Holt and StandardRegression numeric replay', () => {
  it.each(['pred-toledo-holt.json', 'pred-cash-holt.json', 'pred-shampoo-holt.json'])('%s matches point and 95% bands', (file) => {
    const evidence = readEvidence(file);
    const payload = evidence.payload;
    const result = forecastTimeSeries({ id: payload.name, name: payload.name, values: payload.values, horizon: payload.horizon, method: 'holt', confidenceLevel: 0.95 });
    result.forecasts.forEach((point, index) => {
      const oracle = evidence.oracle.result.forecasts[index];
      expect(Math.abs(point.value - oracle.value)).toBeLessThanOrEqual(tolerance(oracle.value));
      expect(Math.abs(point.lower - oracle.lower)).toBeLessThanOrEqual(tolerance(oracle.lower));
      expect(Math.abs(point.upper - oracle.upper)).toBeLessThanOrEqual(tolerance(oracle.upper));
    });
  });

  it.each(['pred-labor-reg.json', 'pred-toledo-reg.json'])('%s matches extrapolated predictors and regression bands', (file) => {
    const evidence = readEvidence(file);
    const payload = evidence.payload;
    const result = forecastMultipleLinearRegression({
      id: payload.name, name: payload.name,
      dependent: { id: 'dependent', name: payload.name, values: payload.values },
      predictors: payload.predictors.map((predictor: any) => ({ id: predictor.column, name: predictor.header, values: predictor.values, method: 'holt' })),
      horizon: payload.horizon, confidenceLevel: 0.95,
    });
    result.forecasts.forEach((point, index) => {
      const oracle = evidence.oracle.result.forecasts[index];
      expect(Math.abs(point.value - oracle.value)).toBeLessThanOrEqual(tolerance(oracle.value));
      expect(Math.abs(point.lower - oracle.lower)).toBeLessThanOrEqual(tolerance(oracle.lower));
      expect(Math.abs(point.upper - oracle.upper)).toBeLessThanOrEqual(tolerance(oracle.upper));
    });
  });

  it.each(['pred-shampoo-arima.json', 'pred-bakery-C.json', 'pred-bakery-D.json', 'pred-bakery-E.json'])(
    '%s matches the official Predictor.Net ARIMA/SARIMA point forecasts and 95% bands',
    (file) => {
      const evidence = readEvidence(file);
      const payload = evidence.payload;
      const seasonal = payload.customArimaOrder.seasonLength !== undefined;
      const result = forecastTimeSeries({
        id: payload.name,
        name: payload.name,
        values: payload.values,
        horizon: payload.horizon,
        method: seasonal ? 'seasonal-arima' : 'arima',
        ...(seasonal ? { seasonalArimaOrder: payload.customArimaOrder } : { arimaOrder: payload.customArimaOrder }),
        confidenceLevel: 0.95,
      });
      result.forecasts.forEach((point, index) => {
        const oracle = evidence.oracle.result.forecasts[index];
        expect(Math.abs(point.value - oracle.value)).toBeLessThanOrEqual(tolerance(oracle.value));
        expect(Math.abs(point.lower - oracle.lower)).toBeLessThanOrEqual(tolerance(oracle.lower));
        expect(Math.abs(point.upper - oracle.upper)).toBeLessThanOrEqual(tolerance(oracle.upper));
      });
    },
  );

  it('covers includeConstant routing boundary and high-dimension (5+ params) unified ULS Nelder-Mead SARIMA', () => {
    const shampoo = readEvidence('pred-shampoo-arima.json').payload;
    const noConst = forecastTimeSeries({
      id: 'shampoo-no-const',
      name: 'Shampoo No Const',
      values: shampoo.values,
      horizon: 4,
      method: 'arima',
      arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false },
      confidenceLevel: 0.95,
    });
    const withConst = forecastTimeSeries({
      id: 'shampoo-with-const',
      name: 'Shampoo With Const',
      values: shampoo.values,
      horizon: 4,
      method: 'arima',
      arimaOrder: { p: 1, d: 1, q: 2, includeConstant: true },
      confidenceLevel: 0.95,
    });
    const defaultConst = forecastTimeSeries({
      id: 'shampoo-default-const',
      name: 'Shampoo Default Const',
      values: shampoo.values,
      horizon: 4,
      method: 'arima',
      arimaOrder: { p: 1, d: 1, q: 2 },
      confidenceLevel: 0.95,
    });
    expect(noConst.forecasts).toHaveLength(4);
    expect(withConst.forecasts).toHaveLength(4);
    expect(defaultConst.forecasts).toHaveLength(4);
    expect(noConst.fittedValues.every(Number.isFinite)).toBe(true);
    expect(withConst.fittedValues.every(Number.isFinite)).toBe(true);
    expect(Math.abs(noConst.forecasts[0]!.value - withConst.forecasts[0]!.value)).toBeGreaterThan(1e-3);

    // 5 dynamic parameters: AR(2) + MA(1) + SAR(1) + SMA(1) with seasonLength=12
    const syntheticSeasonal = Array.from({ length: 72 }, (_, i) => (
      100 + 0.8 * i + 12 * Math.sin((2 * Math.PI * i) / 12) + 3 * Math.cos((4 * Math.PI * i) / 12) + ((i % 5) - 2) * 0.7
    ));
    const highDim = forecastTimeSeries({
      id: 'high-dim-sarima',
      name: 'High Dim SARIMA',
      values: syntheticSeasonal,
      horizon: 6,
      method: 'seasonal-arima',
      seasonalArimaOrder: { p: 2, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 12, includeConstant: false },
      confidenceLevel: 0.95,
    });
    expect(highDim.forecasts).toHaveLength(6);
    expect(highDim.fittedValues.every(Number.isFinite)).toBe(true);
    expect(highDim.residuals.every(Number.isFinite)).toBe(true);
    highDim.forecasts.forEach((pt) => {
      expect(Number.isFinite(pt.value)).toBe(true);
      expect(pt.lower).toBeLessThan(pt.value);
      expect(pt.upper).toBeGreaterThan(pt.value);
    });
  });
});
