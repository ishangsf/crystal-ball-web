import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forecastTimeSeries } from '../src/engine/timeSeries';

const parameterEvidencePath = resolve(process.cwd(), 'artifacts/ana-005-bakery-predictor-net-parameter-golden.json');
const comparisonEvidencePath = resolve(process.cwd(), 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json');

type Capture = {
  name: string;
  order: Record<string, number | boolean>;
  first: {
    configuration: { bestMethod: string; arimaModel: { includeConstant: boolean; nonSeasonalARCoefficients: Array<{ coefficient: number }> | { coefficient: number }; nonSeasonalMACoefficients: Array<{ coefficient: number }> | { coefficient: number } } };
    result: { fittedValues: Array<number | null>; residuals: Array<number | null>; metrics: { rmse: number }; forecasts: Array<{ value: number; lower: number; upper: number }> };
  };
  repeat: { exactConfigurationAndResultMatch: boolean };
};

type ComparisonSeries = {
  name: string;
  product: { definition: { values: number[] } };
  comparison: { methodMatched: boolean; exactNumericMatch: boolean; status: string; differences: { rmseAbsolute: number; forecastMaximumAbsolute: number; lowerMaximumAbsolute: number; upperMaximumAbsolute: number } };
};

function loadArtifacts() {
  const golden = JSON.parse(readFileSync(parameterEvidencePath, 'utf8')) as { parityStatus: string; captures: Capture[]; restrictions: Record<string, boolean> };
  const comparison = JSON.parse(readFileSync(comparisonEvidencePath, 'utf8')) as { parityStatus: string; series: ComparisonSeries[]; releaseGate: { numericParity: string; recoveryConditions: string[] } };
  return { golden, comparison };
}

describe('ANA-005 Bakery Oracle 参数/拟合/残差差异与无前视合同', () => {
  it('Oracle 三个固定模型黄金的首项 unavailable，后续 fitted/residual 严格满足 actual=fitted+residual', () => {
    const { golden, comparison } = loadArtifacts();
    expect(golden.captures).toHaveLength(3);
    for (const capture of golden.captures) {
      const values = comparison.series.find(({ name }) => name === capture.name)!.product.definition.values;
      const { fittedValues, residuals } = capture.first.result;
      expect(fittedValues).toHaveLength(values.length);
      expect(residuals).toHaveLength(values.length);
      expect(fittedValues[0]).toBeNull();
      expect(residuals[0]).toBeNull();
      expect(capture.repeat.exactConfigurationAndResultMatch).toBe(true);
      for (let index = 1; index < values.length; index += 1) {
        expect(fittedValues[index], `${capture.name} fitted ${index}`).toBeTypeOf('number');
        expect(residuals[index], `${capture.name} residual ${index}`).toBeTypeOf('number');
        expect((fittedValues[index] as number) + (residuals[index] as number), `${capture.name} identity ${index}`).toBeCloseTo(values[index]!, 10);
      }
    }
  });

  it('锁定 Oracle 参数黄金并禁止产品将当前近似结果升级为 exact parity', () => {
    const { golden, comparison } = loadArtifacts();
    expect(golden.captures.map(({ name, first }) => ({
      name,
      method: first.configuration.bestMethod,
      includeConstant: first.configuration.arimaModel.includeConstant,
      rmse: first.result.metrics.rmse,
    }))).toEqual([
      { name: 'French Bread', method: 'ARIMA(2,1,1)', includeConstant: false, rmse: 175.13719384051635 },
      { name: 'Italian Bread', method: 'SARIMA(0,1,1)(1,0,0)', includeConstant: false, rmse: 356.02216052837963 },
      { name: 'Pizza', method: 'SARIMA(1,1,1)(1,0,1)', includeConstant: false, rmse: 1.7762867477127189 },
    ]);
    expect(comparison.series.map(({ name, comparison: item }) => ({ name, ...item.differences }))).toEqual([
      { name: 'French Bread', rmseAbsolute: 4.291971436032327e-7, forecastMaximumAbsolute: 0.0003565722036000807, lowerMaximumAbsolute: 0.004113603452424286, upperMaximumAbsolute: 0.00364402985360357 },
      { name: 'Italian Bread', rmseAbsolute: 0.00000128953087141781, forecastMaximumAbsolute: 0.0000174041133504943, lowerMaximumAbsolute: 0.000009307563232141547, upperMaximumAbsolute: 0.00003654810461739544 },
      { name: 'Pizza', rmseAbsolute: 0.004850253568744689, forecastMaximumAbsolute: 0.8546977858229639, lowerMaximumAbsolute: 0.6825700982642502, upperMaximumAbsolute: 1.0268254733816775 },
    ]);
    expect(comparison.series.every(({ comparison: item }) => item.methodMatched && !item.exactNumericMatch)).toBe(true);
    expect(comparison.series.map(({ comparison: item }) => item.status)).toEqual([
      'different', 'matched-within-engineering-tolerance', 'different',
    ]);
    expect(comparison.parityStatus).toBe('oracle-method-selection-aligned-numeric-and-raster-not-aligned');
    expect(comparison.releaseGate.numericParity).toBe('different');
    expect(comparison.releaseGate.recoveryConditions.join('\n')).toMatch(/参数估计|逐值|像素/);
    expect(golden.restrictions.productMayLoadOracleAtRuntime).toBe(false);
  });

  it('ARIMA(2,1,1) warm-up 拟合不得直接复制当前观测并制造零残差', () => {
    const { comparison } = loadArtifacts();
    const french = comparison.series.find(({ name }) => name === 'French Bread')!;
    const result = forecastTimeSeries({
      id: 'bakery-french-no-lookahead', name: french.name,
      values: french.product.definition.values, horizon: 12, method: 'arima',
      arimaOrder: { p: 2, d: 1, q: 1, includeConstant: false }, confidenceLevel: 0.95,
      source: { sheet: 'Operations', range: 'Operations!C41:C213' },
    });
    expect(result.fittedValues[1]).not.toBe(result.definition.values[1]);
    expect(result.residuals[1]).not.toBe(0);
    expect(result.fittedValues[1]! + result.residuals[1]!).toBeCloseTo(result.definition.values[1]!, 12);
    const diagnostics = result.methodComparisons?.find(({ selected }) => selected)?.arimaModel;
    expect(diagnostics).toMatchObject({
      estimation: 'unconditional-least-squares',
      residualInitialization: 'one-pass-full-length-backcast',
      backcastCount: 172,
      effectiveObservations: 172,
      includeConstant: false,
    });
    expect(diagnostics?.unconditionalSumOfSquares).toBeGreaterThan(0);
  });
});
