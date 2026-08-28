import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const evidencePath = resolve(process.cwd(), 'artifacts/ana-005-bakery-unconditional-backcast-alignment.json');

type NumericPair = { rmse: number; unconditionalSumOfSquares: number };
type Series = {
  name: string;
  observations: number;
  differencedObservations: number;
  backcastCount: number;
  oracle: NumericPair;
  autonomousReplayAtOraclePublicCoefficients: NumericPair;
  differences: { rmseAbsolute: number; unconditionalSumOfSquaresAbsolute: number; residualMaximumAbsolute: number };
};
type Evidence = {
  schemaVersion: string;
  evidenceType: string;
  status: string;
  algorithm: { estimation: string; residualInitialization: string; backcastCount: string; implementation: string };
  safety: Record<string, boolean>;
  sourceArtifacts: string[];
  tolerances: { rmseAbsolute: number; residualMaximumAbsolute: number; unconditionalSumOfSquaresAbsolute: number };
  series: Series[];
  restrictions: Record<string, boolean>;
};

function loadEvidence(): Evidence {
  return JSON.parse(readFileSync(evidencePath, 'utf8')) as Evidence;
}

describe('ANA-005 Bakery Oracle 公开系数下无条件回推对齐证据', () => {
  it('绑定自主 ULS/全长回推算法、三条来源序列和只读安全边界', () => {
    const evidence = loadEvidence();
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0',
      evidenceType: 'ana-005-bakery-oracle-public-coefficient-unconditional-backcast-alignment',
      status: 'aligned-at-oracle-public-coefficients',
      algorithm: {
        estimation: 'unconditional-least-squares',
        residualInitialization: 'one-pass-full-length-backcast',
        backcastCount: 'number of differenced observations',
        implementation: expect.stringContaining('autonomous TypeScript'),
      },
      safety: {
        oracleRuntimeRequiredByProduct: false,
        oracleCodeCopied: false,
        privatePayloadRead: false,
        sourceWorkbookWritten: false,
      },
    });
    expect(evidence.sourceArtifacts).toEqual([
      'artifacts/ana-005-bakery-predictor-net-parameter-golden.json',
      'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json',
    ]);
    expect(evidence.sourceArtifacts.every((path) => existsSync(resolve(process.cwd(), path)))).toBe(true);
  });

  it('三序列均以172个差分观测回推，RMSE、残差和USS不超过声明的 binary64 容差', () => {
    const evidence = loadEvidence();
    expect(evidence.tolerances).toEqual({
      rmseAbsolute: 1e-9,
      residualMaximumAbsolute: 1e-9,
      unconditionalSumOfSquaresAbsolute: 1e-7,
    });
    expect(evidence.series.map(({ name }) => name)).toEqual(['French Bread', 'Italian Bread', 'Pizza']);
    for (const series of evidence.series) {
      expect(series).toMatchObject({ observations: 173, differencedObservations: 172, backcastCount: 172 });
      expect(series.backcastCount).toBe(series.differencedObservations);
      expect(Object.values(series.oracle).every(Number.isFinite)).toBe(true);
      expect(Object.values(series.autonomousReplayAtOraclePublicCoefficients).every(Number.isFinite)).toBe(true);
      expect(Object.values(series.differences).every(Number.isFinite)).toBe(true);
      expect(series.differences.rmseAbsolute).toBe(Math.abs(
        series.oracle.rmse - series.autonomousReplayAtOraclePublicCoefficients.rmse,
      ));
      expect(series.differences.unconditionalSumOfSquaresAbsolute).toBeCloseTo(Math.abs(
        series.oracle.unconditionalSumOfSquares
          - series.autonomousReplayAtOraclePublicCoefficients.unconditionalSumOfSquares,
      ), 14);
      expect(series.differences.rmseAbsolute).toBeLessThanOrEqual(evidence.tolerances.rmseAbsolute);
      expect(series.differences.residualMaximumAbsolute).toBeLessThanOrEqual(evidence.tolerances.residualMaximumAbsolute);
      expect(series.differences.unconditionalSumOfSquaresAbsolute).toBeLessThanOrEqual(evidence.tolerances.unconditionalSumOfSquaresAbsolute);
    }
  });

  it('仅证明 Oracle 公开系数下的回推一致，不升级参数估计、区间或栅格 parity', () => {
    const evidence = loadEvidence();
    expect(evidence.status).toContain('at-oracle-public-coefficients');
    expect(evidence.restrictions).toEqual({
      parameterEstimatorParityProved: false,
      forecastIntervalParityProved: false,
      rasterParityProved: false,
      oracleOptimizerUsesPureUssToFullStationarityProved: false,
    });
    expect(Object.values(evidence.restrictions).some(Boolean)).toBe(false);
    expect(evidence.evidenceType).not.toMatch(/parity-complete|gfx-004-passed|ana-005-passed/i);
  });
});
