import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';

const evidencePath = fileURLToPath(new URL('../artifacts/predictor-shampoo-public-api-evidence.json', import.meta.url));
const enginePath = fileURLToPath(new URL('../src/engine/timeSeries.ts', import.meta.url));

const shampooValues = [
  15405, 12872, 22852, 15629, 11850, 13376, 19059, 15909, 15671, 16651,
  22208, 24070, 47546, 47714, 44845, 25148, 34960, 34400, 36178, 31586,
  41119, 36598, 44996, 26099, 30495, 37227, 30187, 41903, 50777, 46956,
  51015, 33840, 45262, 49783, 50721, 39621, 62190, 51687, 42225,
];

type OraclePoint = { period: number; value: number; lower: number; upper: number };
type Evidence = {
  parityStatus: string;
  source: { publicApi: { assemblyPath: string } };
  oraclePublicApiRuns: Array<{ result: {
    fittedValues: Array<number | null>;
    residuals: Array<number | null>;
    metrics: { mad: number; mape: number; rmse: number };
    forecasts: OraclePoint[];
  } }>;
  blockers: Array<{ id: string }>;
};

function productResult() {
  return forecastTimeSeries({
    id: 'shampoo-public-numeric-difference',
    name: 'Shampoo Sales',
    values: shampooValues,
    horizon: 14,
    method: 'arima',
    arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false },
    confidenceLevel: 0.95,
    source: { sheet: 'Model', range: 'Model!C4:C42', seriesId: 'C' },
  });
}

function maximumDifference(left: number[], right: number[]) {
  expect(left).toHaveLength(right.length);
  return left.reduce((maximum, value, index) => {
    const absolute = Math.abs(value - right[index]!);
    const relative = absolute / Math.max(Math.abs(value), 1);
    return { absolute: Math.max(maximum.absolute, absolute), relative: Math.max(maximum.relative, relative) };
  }, { absolute: 0, relative: 0 });
}

describe('ANA-005/GFX-004 Shampoo Oracle Predictor.Net 数值差异合同', () => {
  it('从39个公开可见输入调用通用无常数 ARIMA(1,1,2)，不将 Oracle artifact 输出注入产品', () => {
    const product = productResult();
    expect(product.definition.values).toEqual(shampooValues);
    expect(product.definition).toMatchObject({ horizon: 14, method: 'arima', arimaOrder: { p: 1, d: 1, q: 2, includeConstant: false }, confidenceLevel: 0.95 });
    expect(product.selectedMethod).toBe('arima');
    expect(product.metrics.observations).toBe(38);
    expect(product.forecasts).toHaveLength(14);
    expect(product.forecasts.every(({ value, lower, upper }) => [value, lower, upper].every(Number.isFinite) && lower <= value && value <= upper)).toBe(true);

    const engineSource = readFileSync(enginePath, 'utf8');
    expect(engineSource).not.toMatch(/from\s+['"][^'"]*(?:Predictor\.Net|Crystal\s*Ball|Oracle)[^'"]*['"]/i);
    expect(engineSource).not.toMatch(/(?:LoadLibrary|Assembly\.Load|DllImport|Predictor\.Net\.dll)/i);
  });

  it('明确区分 Oracle 首项 unavailable 与产品两点热身语义，并逐项覆盖其余38项', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
    const oracle = evidence.oraclePublicApiRuns[0]!.result;
    const product = productResult();
    expect(oracle.fittedValues).toHaveLength(39);
    expect(oracle.residuals).toHaveLength(39);
    expect(oracle.fittedValues[0]).toBeNull();
    expect(oracle.residuals[0]).toBeNull();
    expect(oracle.fittedValues.slice(1).every(Number.isFinite)).toBe(true);
    expect(oracle.residuals.slice(1).every(Number.isFinite)).toBe(true);

    // 产品首项仍是差分前的结构性 warm-up；index 1 必须使用 y0 加无常数
    // 截距（即 y0），不能再偷看 y1 并产生零残差。
    expect(product.fittedValues.slice(0, 2)).toEqual([shampooValues[0], shampooValues[0]]);
    expect(product.residuals.slice(0, 2)).toEqual([0, shampooValues[1]! - shampooValues[0]!]);
    const fitted = maximumDifference(oracle.fittedValues.slice(1) as number[], product.fittedValues.slice(1));
    const residual = maximumDifference(oracle.residuals.slice(1) as number[], product.residuals.slice(1));
    expect(fitted.absolute).toBeLessThan(281);
    expect(fitted.relative).toBeLessThan(0.018);
    expect(residual.absolute).toBeLessThan(281);
    expect(residual.relative).toBeLessThan(0.1);
  });

  it('锁定当前批准的指标、14期点预测及区间差异上限，同时保持最终位级 parity 阻塞', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
    const oracle = evidence.oraclePublicApiRuns[0]!.result;
    const product = productResult();

    expect(Math.abs(oracle.metrics.mad - product.metrics.mae)).toBeLessThan(11.13);
    expect(Math.abs(oracle.metrics.mape - product.metrics.mape)).toBeLessThan(0.322);
    expect(Math.abs(oracle.metrics.rmse - product.metrics.rmse)).toBeLessThan(1.279);

    const values = maximumDifference(oracle.forecasts.map(({ value }) => value), product.forecasts.map(({ value }) => value));
    const lowers = maximumDifference(oracle.forecasts.map(({ lower }) => lower), product.forecasts.map(({ lower }) => lower));
    const uppers = maximumDifference(oracle.forecasts.map(({ upper }) => upper), product.forecasts.map(({ upper }) => upper));
    expect(values.absolute).toBeLessThan(15.31);
    expect(values.relative).toBeLessThan(0.00033);
    expect(lowers.absolute).toBeLessThan(74.95);
    expect(lowers.relative).toBeLessThan(0.00463);
    expect(uppers.absolute).toBeLessThan(92.27);
    expect(uppers.relative).toBeLessThan(0.001183);

    const valueDeltas = oracle.forecasts.map(({ value }, index) => Math.abs(value - product.forecasts[index]!.value));
    expect(valueDeltas.slice(2).every((delta, index) => index === 0 || delta < valueDeltas[index + 1]!)).toBe(true);
    expect(valueDeltas.some((delta) => delta !== 0)).toBe(true);
    expect(evidence.parityStatus).not.toMatch(/bit-exact|parity-complete|passed/i);
    expect(evidence.blockers.map(({ id }) => id)).toEqual(expect.arrayContaining(['PREDICTOR-UI-001', 'PREDICTOR-RENDER-001', 'PREDICTOR-REPORT-001']));
  });
});
