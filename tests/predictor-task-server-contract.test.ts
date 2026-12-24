import { describe, expect, it } from 'vitest';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';
import { createTaskApiClient } from '../src/platform/client/taskApi';

const source = { workbookId: 'book', workbookName: 'Book.xlsx', sheet: 'Data', range: 'Data!A1:C20', sourceHash: 'fnv1a64:0123456789abcdef' };
const timeSeries = { apiVersion: 'v1', kind: 'predictor', mode: 'time-series', source, valueColumn: 'B', period: { kind: 'range', sheet: 'Data', range: 'Data!A1:A20', sourceHash: 'fnv1a64:1111111111111111' }, seriesId: 'sales', seriesName: 'Sales', unit: 'units', horizon: 12, confidenceLevel: 0.95, specification: { method: 'naive' } } as const;
const regression = { apiVersion: 'v1', kind: 'predictor', mode: 'regression', source, hasHeader: true, periodColumn: 'A', dependentColumn: 'B', predictorColumns: [{ column: 'C', id: 'driver-c', name: 'Driver', forecast: { method: 'auto' } }], includeIntercept: true, horizon: 4, confidenceLevel: 0.95, period: { kind: 'range', sheet: 'Data', range: 'Data!A2:A20', sourceHash: 'fnv1a64:1111111111111111' } } as const;

describe('Predictor strict metadata/client contract', () => {
  it('accepts exact time-series/regression metadata with method work units', () => {
    expect(parseTaskComputationMetadata(timeSeries, { requestedTrials: 1, randomSeed: 0 })).toEqual(timeSeries);
    expect(parseTaskComputationMetadata({ ...timeSeries, specification: { method: 'auto' } }, { requestedTrials: 10, randomSeed: 0 })).toMatchObject({ specification: { method: 'auto' } });
    expect(parseTaskComputationMetadata(regression, { requestedTrials: 2, randomSeed: 0 })).toEqual(regression);
  });

  it('accepts the public fixed-Holt parameter contract without ARIMA order fields', () => {
    const holt = { ...timeSeries, specification: { method: 'holt', parameters: { source: 'fixed', parameters: { alpha: 0.4, beta: 0.1 } } } } as const;
    expect(parseTaskComputationMetadata(holt, { requestedTrials: 1, randomSeed: 0 })).toEqual(holt);
    const estimated = { ...holt, specification: { method: 'holt', parameters: { source: 'estimated' } } } as const;
    expect(parseTaskComputationMetadata(estimated, { requestedTrials: 1, randomSeed: 0 })).toEqual(estimated);
    for (const specification of [{ method: 'holt', order: {}, parameters: { source: 'estimated' } }, { method: 'holt', parameters: { source: 'fixed', parameters: { alpha: Number.NaN, beta: 0.1 } } }, { method: 'holt', parameters: { source: 'fixed', parameters: { alpha: 1.1, beta: 0.1 } } }, { method: 'holt', parameters: { source: 'fixed', parameters: { alpha: 0.4 } } }, { method: 'holt', parameters: { source: 'fixed', parameters: { alpha: 0.4, beta: 0.1, extra: true } } }]) expect(() => parseTaskComputationMetadata({ ...timeSeries, specification }, { requestedTrials: 1, randomSeed: 0 })).toThrow();
  });

  it('requires the stable ten-entry auto comparison work plan', () => {
    const auto = { ...timeSeries, specification: { method: 'auto' } } as const;
    expect(parseTaskComputationMetadata(auto, { requestedTrials: 10, randomSeed: 0 })).toMatchObject({ specification: { method: 'auto' } });
    expect(() => parseTaskComputationMetadata(auto, { requestedTrials: 9, randomSeed: 0 })).toThrow(/工作单元/);
    expect(() => parseTaskComputationMetadata(auto, { requestedTrials: 11, randomSeed: 0 })).toThrow(/工作单元/);
  });

  it('rejects unknown/mixed/result keys and invalid source, periods, counts, or randomness', () => {
    const invalid = [{ ...timeSeries, values: [1, 2] }, { ...timeSeries, results: [] }, { ...timeSeries, dependentColumn: 'B' }, { ...timeSeries, source: { ...source, extra: true } }, { ...timeSeries, source: { ...source, sourceHash: 'bad' } }, { ...timeSeries, period: { ...timeSeries.period, extra: true } }, { ...timeSeries, specification: { ...timeSeries.specification, extra: true } }, { ...regression, valueColumn: 'B' }, { ...regression, predictorColumns: [{ ...regression.predictorColumns[0], extra: true }] }, { ...regression, periodColumn: null }, { ...regression, period: { kind: 'none' } }, { ...regression, period: { ...regression.period, range: 'Data!B2:B20' } }];
    invalid.forEach((value, index) => expect(() => parseTaskComputationMetadata(value, { requestedTrials: value.mode === 'regression' ? 2 : 1, randomSeed: 0 }), `invalid predictor metadata ${index}`).toThrow());
    expect(() => parseTaskComputationMetadata(timeSeries, { requestedTrials: 2, randomSeed: 0 })).toThrow(/工作单元/); expect(() => parseTaskComputationMetadata(regression, { requestedTrials: 2, randomSeed: 1 })).toThrow(/randomSeed/);
  });

  it('不暴露旧计算入口 createPredictorTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createPredictorTask');
  });

});
