import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseOpenModelDocument } from '../src/model/openModel';

const artifact = JSON.parse(readFileSync('artifacts/cell-phone-same-sequence-comparison.json', 'utf8')) as any;
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function ulpDistance(left: number, right: number): string {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  const ordered = (value: number) => {
    view.setFloat64(0, value, false);
    const raw = view.getBigInt64(0, false);
    return raw < 0n ? 0x8000000000000000n - raw : raw + 0x8000000000000000n;
  };
  const delta = ordered(left) - ordered(right);
  return (delta < 0n ? -delta : delta).toString();
}

describe('Cell Phone same-sequence 数值/统计/图形证据', () => {
  it('绑定全部输入 SHA、A/B evidenceId 与 external replay 谱系', () => {
    expect(artifact).toMatchObject({ schemaVersion: '1.0.0', evidenceType: 'cell-phone-same-sequence-numeric-statistics-chart-comparison', status: 'completed' });
    for (const source of ['oracleTrialInputs', 'oracleGraphicalBaseline', 'oracleGraphicalRepeat', 'oracleChartGolden', 'rendererConformance', 'externalReplay']) {
      expect(artifact.sources[source].sha256).toBe(sha256(artifact.sources[source].path));
    }
    expect(artifact.sources.oracleGraphicalRepeat.repeatOf).toBe(artifact.sources.oracleGraphicalBaseline.evidenceId);
    expect(artifact.sources.oracleGraphicalBaseline.evidenceId).toBe('EX-CELL-PHONE-GFX-BASELINE-MODEL-D15-1000-SEED-999-BELOW');
    const replay = parseOpenModelDocument(readFileSync(artifact.sources.externalReplay.path, 'utf8')).results.simulation!;
    expect(artifact.sources.externalReplay).toMatchObject({ runId: replay.runId, modelHash: replay.modelHash });
    expect(artifact.sources).toMatchObject({ workbookSha256: replay.source!.workbookSha256, forecastReference: 'Model!D15' });
  });

  it('D15 1000 values 与 Oracle baseline 逐项 Object.is', () => {
    const replay = parseOpenModelDocument(readFileSync(artifact.sources.externalReplay.path, 'utf8')).results.simulation!;
    const baseline = JSON.parse(readFileSync(artifact.sources.oracleGraphicalBaseline.path, 'utf8'));
    const product = replay.forecasts['cell-phone-forecast-Model-D15']!.values;
    const oracle = baseline.forecasts['Model!D15'].trialValues as number[];
    expect(product).toHaveLength(1000);
    expect(oracle).toHaveLength(1000);
    expect(product.every((value, index) => Object.is(value, oracle[index]))).toBe(true);
    expect(artifact.forecast).toMatchObject({ reference: 'Model!D15', oracleTrialCount: 1000, productTrialCount: 1000, trialValuesObjectIsExact: true });
  });

  it('统计 product/oracle/delta/ULP 自洽，且只有公开 exact 字段可标 binary exact', () => {
    const exactFields = new Set(['median', 'minimum', 'maximum', 'range']);
    for (const [field, comparison] of Object.entries(artifact.forecast.statistics) as Array<[string, any]>) {
      expect(comparison.absoluteDelta).toBe(Math.abs(comparison.product - comparison.oracle));
      expect(comparison.ulpDistance).toBe(ulpDistance(comparison.product, comparison.oracle));
      expect(comparison.binaryExact).toBe(Object.is(comparison.product, comparison.oracle));
      expect(comparison.binaryExact).toBe(exactFields.has(field));
    }
    expect(artifact.forecast.statisticsBinaryExact).toBe(false);
    expect(artifact.acceptance.statisticsBinaryExact).toBe(false);
  });

  it('五项百分位逐项自洽，p50 保持非位级一致且整体不得升级 exact', () => {
    expect(Object.keys(artifact.forecast.percentiles)).toEqual(['p10', 'p25', 'p50', 'p75', 'p90']);
    for (const [field, comparison] of Object.entries(artifact.forecast.percentiles) as Array<[string, any]>) {
      expect(comparison.absoluteDelta).toBe(Math.abs(comparison.product - comparison.oracle));
      expect(comparison.ulpDistance).toBe(ulpDistance(comparison.product, comparison.oracle));
      expect(comparison.binaryExact).toBe(field !== 'p50');
    }
    expect(artifact.forecast.percentilesBinaryExact).toBe(false);
    expect(artifact.acceptance.percentilesBinaryExact).toBe(false);
  });

  it('四视图共享 980/19/1/1000、50箱和 exact counts/points，但边界仅 extraction precision', () => {
    expect(artifact.chart.displayedRange).toEqual({ displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1, totalCount: 1000 });
    expect(artifact.chart.views.map((item: any) => item.view)).toEqual(['frequency', 'probability', 'cumulative', 'reverse-cumulative']);
    for (const view of artifact.chart.views) {
      expect(view).toMatchObject({ status: 'matched', displayedCount: 980, belowRangeCount: 19, aboveRangeCount: 1, totalCount: 1000, countsExact: true, boundariesWithinOracleExtractionPrecision: true, pointValuesExact: true });
      expect(view.bins).toHaveLength(50);
      expect(view.bins.every((bin: any, index: number) => bin.index === index && bin.countExact && bin.boundaryWithinOracleExtractionPrecision)).toBe(true);
      expect(view.boundariesBinary64Exact).not.toBe(true);
    }
    const renderer = JSON.parse(readFileSync(artifact.sources.rendererConformance.path, 'utf8'));
    expect(renderer.acceptance.fiftyBinBoundariesBinary64Exact).toBe(false);
    expect(artifact.chart).toMatchObject({ fiftyBinCountsExact: true, frequencyProbabilityCumulativeReverseValuesExact: true });
  });

  it('native/product 尺寸不相等，RGBA、自主 RNG 与生产 Oracle 依赖继续阻塞', () => {
    expect(artifact.chart).toMatchObject({ nativeOracleCrop: { width: 700, height: 385 }, productViewBox: { width: 674, height: 364 }, strictRgbaParity: { status: 'blocked' } });
    expect(artifact.acceptance).toMatchObject({ nativeRgbaParity: false, autonomousRngParity: false, oracleProductionDependency: false, oracleEvidenceRegenerationRequired: true });
    expect(artifact.lineage).toMatchObject({ executionMode: 'external-sequence', forecastValuesExact: true, autonomousRngParity: false, oracleProductionDependency: false, oracleEvidenceRegenerationRequired: true });
  });

  it('builder 对所有来源失败闭合，generatedAt 绑定 baseline 且 package 命令固定', () => {
    const script = readFileSync('scripts/build-cell-phone-same-sequence-comparison.ts', 'utf8');
    expect(script).toMatch(/function requireCondition/);
    expect(script.match(/requireCondition\(/g)?.length).toBeGreaterThanOrEqual(10);
    expect(script).toMatch(/generatedAt:\s*oracleBaseline\.capturedAt/);
    expect(script).not.toMatch(/generatedAt:\s*new Date|Date\.now|Math\.random/);
    expect(script).toMatch(/exactSequence\(replayForecast\.values, oracleValues\)/);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.scripts['compare:cell-phone-same-sequence']).toBe('tsx scripts/build-cell-phone-same-sequence-comparison.ts');
  });
});
