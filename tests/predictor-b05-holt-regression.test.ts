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
});
