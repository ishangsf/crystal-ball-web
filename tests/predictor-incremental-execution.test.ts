import { describe, expect, it, vi } from 'vitest';
import {
  forecastMultipleLinearRegression,
  forecastMultipleLinearRegressionCooperatively,
  forecastTimeSeries,
  forecastTimeSeriesCooperatively,
  PredictorCancellationObserved,
  type PredictorWorkProgress,
} from '../src/engine/timeSeries';

const series = Array.from({ length: 24 }, (_, index) => 120 + index * 1.7 + Math.sin(index / 3) * 8);
const withoutDynamicIdentity = <T>(value: T): T => {
  const copy = structuredClone(value) as Record<string, unknown>;
  delete copy.runId;
  delete copy.createdAt;
  return copy as T;
};

describe('Predictor cooperative work-unit execution', () => {
  it('runs the frozen ten automatic slots in order and counts unavailable slots exactly once', async () => {
    const progress: PredictorWorkProgress[] = [];
    const definition = { id: 'auto', name: 'auto', values: series, method: 'auto' as const, horizon: 4 };
    const result = await forecastTimeSeriesCooperatively(definition, { onProgress: (item) => progress.push(structuredClone(item)), yieldControl: vi.fn() });
    expect(progress).toHaveLength(10);
    expect(progress.map((item) => item.completedWorkUnits)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(progress.every((item) => item.totalWorkUnits === 10 && item.completedUnit.kind === 'time-series-candidate')).toBe(true);
    expect(progress.map((item) => item.completedUnit.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(progress.map((item) => item.completedUnit.status)).toEqual(result.methodComparisons!.map((item) => item.status));
    expect(withoutDynamicIdentity(result)).toEqual(withoutDynamicIdentity(forecastTimeSeries(definition)));
  });

  it.each([
    ['naive', {}], ['linear-trend', {}], ['moving-average', { movingWindow: 3 }],
    ['holt', { holtParameters: { alpha: 0.4, beta: 0.2 } }],
    ['arima', { arimaOrder: { p: 0, d: 1, q: 1, includeConstant: false, parameters: { intercept: 0, nonSeasonalAr: [], nonSeasonalMa: [0.2], seasonalAr: [], seasonalMa: [] } } }],
    ['seasonal-naive', { seasonLength: 12 }],
    ['seasonal-arima', { seasonalArimaOrder: { p: 0, d: 1, q: 0, seasonalP: 0, seasonalD: 0, seasonalQ: 0, seasonLength: 4, includeConstant: false, parameters: { intercept: 0, nonSeasonalAr: [], nonSeasonalMa: [], seasonalAr: [], seasonalMa: [] } } }],
  ] as const)('reports one unit for explicit %s and stays bit-for-bit equal to the synchronous result', async (method, options) => {
    const definition = { id: `explicit-${method}`, name: method, values: series, method, horizon: 3, ...options } as Parameters<typeof forecastTimeSeries>[0];
    const progress: PredictorWorkProgress[] = [];
    const result = await forecastTimeSeriesCooperatively(definition, { onProgress: (item) => progress.push(item), yieldControl: vi.fn() });
    expect(progress).toEqual([{ completedWorkUnits: 1, totalWorkUnits: 1, completedUnit: { kind: 'explicit-time-series', index: 0, status: 'completed' } }]);
    expect(withoutDynamicIdentity(result)).toEqual(withoutDynamicIdentity(forecastTimeSeries(definition)));
  });

  it('uses predictors plus one top-level regression units without expanding an internal auto forecast', async () => {
    const first = series.slice(0, 24); const second = first.map((value, index) => value / 3 + index % 4);
    const definition = {
      id: 'regression', name: 'regression', dependent: { id: 'target', name: 'target', values: first.map((value, index) => 5 + value * 2 - second[index]!) },
      predictors: [{ id: 'first', name: 'first', values: first, method: 'auto' as const, seasonLength: 4 }, { id: 'second', name: 'second', values: second, futureValues: [60, 61] }], horizon: 2,
    };
    const progress: PredictorWorkProgress[] = [];
    const result = await forecastMultipleLinearRegressionCooperatively(definition, { onProgress: (item) => progress.push(item), yieldControl: vi.fn() });
    expect(progress).toEqual([
      { completedWorkUnits: 1, totalWorkUnits: 3, completedUnit: { kind: 'regression-predictor', index: 0, status: 'completed' } },
      { completedWorkUnits: 2, totalWorkUnits: 3, completedUnit: { kind: 'regression-predictor', index: 1, status: 'completed' } },
      { completedWorkUnits: 3, totalWorkUnits: 3, completedUnit: { kind: 'regression-ols', index: 2, status: 'completed' } },
    ]);
    expect(withoutDynamicIdentity(result)).toEqual(withoutDynamicIdentity(forecastMultipleLinearRegression(definition)));
  });

  it('observes an already-aborted signal at zero and boundary cancellation never starts the next unit or returns a result', async () => {
    const aborted = new AbortController(); aborted.abort();
    const noProgress = vi.fn();
    await expect(forecastTimeSeriesCooperatively({ id: 'aborted', name: 'aborted', values: series, method: 'auto', horizon: 2 }, { signal: aborted.signal, onProgress: noProgress })).rejects.toBeInstanceOf(PredictorCancellationObserved);
    expect(noProgress).not.toHaveBeenCalled();

    let cancel = false; const progress: PredictorWorkProgress[] = []; const yields = vi.fn();
    await expect(forecastTimeSeriesCooperatively({ id: 'cancel', name: 'cancel', values: series, method: 'auto', horizon: 2 }, {
      shouldCancel: () => cancel,
      onProgress: (item) => { progress.push(item); if (item.completedWorkUnits === 3) cancel = true; },
      yieldControl: yields,
    })).rejects.toBeInstanceOf(PredictorCancellationObserved);
    expect(progress.map((item) => item.completedWorkUnits)).toEqual([1, 2, 3]);
    expect(yields).toHaveBeenCalledTimes(3);
  });

  it('fails closed when cancellation or progress callbacks throw', async () => {
    await expect(forecastTimeSeriesCooperatively({ id: 'callback', name: 'callback', values: series, method: 'naive', horizon: 2 }, { shouldCancel: () => { throw new Error('cancel probe failed'); } })).rejects.toThrow('cancel probe failed');
    await expect(forecastTimeSeriesCooperatively({ id: 'progress', name: 'progress', values: series, method: 'naive', horizon: 2 }, { onProgress: () => { throw new Error('progress persistence failed'); } })).rejects.toThrow('progress persistence failed');
  });
});
