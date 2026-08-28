import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const parameterPath = resolve(process.cwd(), 'artifacts/ana-005-bakery-predictor-net-parameter-golden.json');
const comparisonPath = resolve(process.cwd(), 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json');
const alignmentPath = resolve(process.cwd(), 'artifacts/ana-005-bakery-unconditional-backcast-alignment.json');
const sharedMathPath = resolve(process.cwd(), 'artifacts/ana-005-pizza-sharedmath-public-optimizer.json');
const enginePath = resolve(process.cwd(), 'src/engine/timeSeries.ts');

function artifact<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

describe('ANA-005 Bakery Pizza objective replay 与 optimizer basin 隔离合同', () => {
  it('Oracle 公开参数下回推目标函数已对齐到 binary64 容差', () => {
    const alignment = artifact<{
      status: string;
      tolerances: { rmseAbsolute: number; residualMaximumAbsolute: number; unconditionalSumOfSquaresAbsolute: number };
      series: Array<{ name: string; backcastCount: number; oracle: { unconditionalSumOfSquares: number }; autonomousReplayAtOraclePublicCoefficients: { unconditionalSumOfSquares: number }; differences: { rmseAbsolute: number; residualMaximumAbsolute: number; unconditionalSumOfSquaresAbsolute: number } }>;
      restrictions: Record<string, boolean>;
    }>(alignmentPath);
    const pizza = alignment.series.find(({ name }) => name === 'Pizza')!;
    expect(alignment.status).toBe('aligned-at-oracle-public-coefficients');
    expect(pizza.backcastCount).toBe(172);
    expect(pizza.oracle.unconditionalSumOfSquares).toBe(614.7461017944697);
    expect(pizza.autonomousReplayAtOraclePublicCoefficients.unconditionalSumOfSquares).toBe(614.746101794465);
    expect(pizza.differences.rmseAbsolute).toBeLessThanOrEqual(alignment.tolerances.rmseAbsolute);
    expect(pizza.differences.residualMaximumAbsolute).toBeLessThanOrEqual(alignment.tolerances.residualMaximumAbsolute);
    expect(pizza.differences.unconditionalSumOfSquaresAbsolute).toBeLessThanOrEqual(alignment.tolerances.unconditionalSumOfSquaresAbsolute);
    expect(alignment.restrictions.parameterEstimatorParityProved).toBe(false);
  });

  it('产品优化器落入更低 USS 的另一 basin，不得把目标更低误标为 Oracle optimizer parity', () => {
    const golden = artifact<{ captures: Array<{ name: string; first: { configuration: { arimaModel: { advancedProperties: { unconditionalSumSquared: number }; nonSeasonalARCoefficients: { coefficient: number }; nonSeasonalMACoefficients: { coefficient: number }; seasonalARCoefficients: { coefficient: number }; seasonalMACoefficients: { coefficient: number } } } } }> }>(parameterPath);
    const comparison = artifact<{ parityStatus: string; series: Array<{ name: string; product: { methodComparisons: Array<{ selected: boolean; arimaModel?: { unconditionalSumOfSquares: number; nonSeasonalAr: number[]; nonSeasonalMa: number[]; seasonalAr: number[]; seasonalMa: number[] } }> }; comparison: { exactNumericMatch: boolean; status: string } }>; releaseGate: { numericParity: string; productPixelParity: string } }>(comparisonPath);
    const oracle = golden.captures.find(({ name }) => name === 'Pizza')!.first.configuration.arimaModel;
    const pizza = comparison.series.find(({ name }) => name === 'Pizza')!;
    const product = pizza.product.methodComparisons.find(({ selected }) => selected)!.arimaModel!;

    expect(product.unconditionalSumOfSquares).toBe(611.3828353123046);
    expect(product.unconditionalSumOfSquares).toBeLessThan(oracle.advancedProperties.unconditionalSumSquared);
    expect({ ar: product.nonSeasonalAr[0], ma: product.nonSeasonalMa[0], seasonalAr: product.seasonalAr[0], seasonalMa: product.seasonalMa[0] }).not.toEqual({
      ar: oracle.nonSeasonalARCoefficients.coefficient,
      ma: oracle.nonSeasonalMACoefficients.coefficient,
      seasonalAr: oracle.seasonalARCoefficients.coefficient,
      seasonalMa: oracle.seasonalMACoefficients.coefficient,
    });
    expect(pizza.comparison).toEqual({ exactNumericMatch: false, status: 'different', methodMatched: true, differences: expect.any(Object) });
    expect(comparison.parityStatus).toBe('oracle-method-selection-aligned-numeric-and-raster-not-aligned');
    expect(comparison.releaseGate).toMatchObject({ numericParity: 'different', productPixelParity: 'not-evaluated-until-numeric-geometry-aligns' });
  });

  it('产品内核不按 Bakery/Pizza 数据集身份分支，也不加载 Oracle runtime', () => {
    const source = readFileSync(enginePath, 'utf8');
    expect(source).not.toMatch(/if\s*\([^)]*(?:Bakery|Pizza|C81DA7B73E9D70ED)/i);
    expect(source).not.toMatch(/(?:Bakery|Pizza).*(?:===|includes\(|startsWith\()/i);
    expect(source).not.toMatch(/from\s+['"][^'"]*(?:Oracle|Predictor\.Net|Crystal\s*Ball)[^'"]*['"]/i);
    expect(source).not.toMatch(/(?:LoadLibrary|DllImport|Assembly\.Load|Predictor\.Net\.dll)/i);
    expect(source).not.toContain('0.2148113382545615');
    expect(source).not.toContain('-0.4647024673337558');
    expect(source).not.toContain('0.8999444605825462');
    expect(source).not.toContain('-0.4099806091000874');
  });

  it('SharedMath 仅作为隔离比较证据；从 Oracle 参数出发仍离开该端点并到达产品较低 USS basin', () => {
    const evidence = artifact<{
      schemaVersion: string;
      status: string;
      source: { assembly: string; sha256: string; publicType: string; variableCount: number; productionRuntimeDependency: boolean };
      contract: { series: string; model: string; objective: string; oraclePublicParameters: number[]; oraclePublicUnconditionalSumOfSquares: number };
      runs: Array<{ start: string; iterationLimit: number; unconditionalSumOfSquares: number; parameters: number[]; oracleParameterEuclideanDistance: number; termination: string }>;
      conclusion: { publicOptimizerReachesProductPureUssOptimum: boolean; publicOptimizerReproducesOracleParameterEndpoint: boolean; finding: string };
      restriction: string;
    }>(sharedMathPath);
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0',
      status: 'comparison-only-not-production-dependency',
      source: {
        assembly: expect.stringMatching(/SharedMath\.dll$/),
        publicType: 'Decisioneering.SharedMath.XMathKernel.NLOpt.NLOptimizer',
        variableCount: 4,
        productionRuntimeDependency: false,
      },
      contract: {
        series: 'Bakery Operations / Pizza',
        model: 'SARIMA(1,1,1)(1,0,1)[52]',
        objective: 'autonomous one-pass full-length-backcast unconditional sum of squares',
        oraclePublicUnconditionalSumOfSquares: 614.7461017944697,
      },
      conclusion: {
        publicOptimizerReachesProductPureUssOptimum: true,
        publicOptimizerReproducesOracleParameterEndpoint: false,
      },
    });
    expect(evidence.source.sha256).toMatch(/^[0-9A-F]{64}$/);
    expect(evidence.contract.oraclePublicParameters).toHaveLength(4);

    const oracleStarts = evidence.runs.filter(({ start }) => start === 'oracle-public-parameters');
    expect(oracleStarts.length).toBeGreaterThan(1);
    expect(oracleStarts.every(({ parameters, unconditionalSumOfSquares, oracleParameterEuclideanDistance, termination }) =>
      parameters.length === 4
      && parameters.every(Number.isFinite)
      && Number.isFinite(unconditionalSumOfSquares)
      && oracleParameterEuclideanDistance > 0
      && termination === 'completed')).toBe(true);
    expect(oracleStarts[0]!.unconditionalSumOfSquares).toBeLessThan(evidence.contract.oraclePublicUnconditionalSumOfSquares);
    const converged = oracleStarts.at(-1)!;
    expect(converged.unconditionalSumOfSquares).toBeCloseTo(611.38283531230218, 10);
    expect(converged.unconditionalSumOfSquares).toBeLessThan(evidence.contract.oraclePublicUnconditionalSumOfSquares);
    expect(converged.parameters).not.toEqual(evidence.contract.oraclePublicParameters);
    expect(evidence.conclusion.finding).toMatch(/different objective, trajectory, or stopping contract/);
    expect(evidence.restriction).toMatch(/must not load or call SharedMath\.dll/);
    expect(evidence.restriction).toMatch(/lower USS is not Oracle parameter parity/);
  });
});
