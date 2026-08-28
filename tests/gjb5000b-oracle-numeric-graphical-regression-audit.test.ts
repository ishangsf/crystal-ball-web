import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ORACLE_COMPATIBILITY_RULES,
  ORACLE_COMPATIBILITY_VERSION,
  binary64Hex,
  buildOracleCompatibilityBins,
  summarizeOracleCompatibility,
} from '../src/engine/oracleCompatibility';
import { parseOpenModelDocument } from '../src/model/openModel';

const artifact = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));
const numericPath = artifact('gjb5000b-oracle-numeric-conformance.json');
const pixelPath = artifact('gjb5000b-product-oracle-pixel-comparison.json');
const replayPath = artifact('gjb5000b-oracle-external-sequence-replay.cbw.json');
const appPath = fileURLToPath(new URL('../src/App.tsx', import.meta.url));
const stylesPath = fileURLToPath(new URL('../src/styles.css', import.meta.url));

type NumericField = {
  available: boolean;
  oracleValue: number;
  actual: number;
  expectedHex: string;
  actualHex: string;
  bitExact: boolean;
  ulpDistance: number;
};

type NumericForecast = {
  productId: string;
  reference: string;
  status: string;
  statistics: { bitExact: boolean; fields: Record<string, NumericField> };
  percentiles: { bitExact: boolean; fields: Array<NumericField & { level: number }> };
  trialValues: { available: boolean; bitExact: boolean; exactMatches: number };
  chartBins: {
    available: boolean;
    bitExact: boolean;
    comparisons: Array<{
      index: number;
      available: boolean;
      minimum: Pick<NumericField, 'expectedHex' | 'actualHex' | 'bitExact' | 'ulpDistance'>;
      maximum: Pick<NumericField, 'expectedHex' | 'actualHex' | 'bitExact' | 'ulpDistance'>;
      countsExact: boolean;
      bitExact: boolean;
    }>;
  };
  diagnostic: string;
};

type NumericEvidence = {
  status: string;
  sources: Record<string, { path: string; sha256: string }>;
  runConfiguration: {
    requestedTrials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
  };
  compatibilityKernel: { version: string; rules: typeof ORACLE_COMPATIBILITY_RULES };
  numericEncoding: { version: string; available: boolean; strictValueComparison: string };
  acceptance: {
    oracleNumericEncodingAvailable: boolean;
    strictOracleNumericParity: boolean;
    statisticsBitExact: boolean;
    percentilesBitExact: boolean;
    trialValuesBitExact: boolean;
    chartBinBoundariesBitExact: boolean;
  };
  forecasts: NumericForecast[];
  diagnostics: string[];
  runtimeDependency: Record<string, boolean>;
};

type PixelComparison = {
  name: string;
  product: {
    path: string;
    sha256: string;
    byteLength: number;
    width: number;
    height: number;
    deviceScale: number;
    renderProfile: string;
    valueLabelFormat: string;
  };
  productRepeat: {
    path: string;
    sha256: string;
    byteLength: number;
    pixels: PixelMetrics;
  };
  oracle: { width: number; height: number };
  strictCrossRendererPixels: PixelMetrics;
};

type PixelMetrics = {
  status: string;
  width: number;
  height: number;
  pixelCount: number;
  differingPixels: number;
  exactPixelRatio: number;
  meanAbsoluteChannelError: number;
  rootMeanSquareChannelError: number;
  maximumChannelError: number;
};

type PixelEvidence = {
  status: string;
  sources: {
    browserEvidence: { path: string; sha256: string };
    oraclePixelEvidence: { path: string; sha256: string };
    oracleWindowEvidence: { path: string; sha256: string };
    replaySha256: string;
    runId: string;
    modelHash: string;
    completedTrials: number;
  };
  comparisons: PixelComparison[];
  acceptance: Record<string, boolean>;
  runtimeDependency: Record<string, boolean>;
};

const numeric = JSON.parse(readFileSync(numericPath, 'utf8')) as NumericEvidence;
const pixel = JSON.parse(readFileSync(pixelPath, 'utf8')) as PixelEvidence;
const replay = parseOpenModelDocument(readFileSync(replayPath, 'utf8')).results.simulation!;
const appSource = readFileSync(appPath, 'utf8');
const stylesSource = readFileSync(stylesPath, 'utf8');

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function assertHex(field: Pick<NumericField, 'expectedHex' | 'actualHex'>) {
  expect(field.expectedHex).toMatch(/^0x[0-9a-f]{16}$/i);
  expect(field.actualHex).toMatch(/^0x[0-9a-f]{16}$/i);
}

describe('GJB 5000B Oracle 数值与兼容图形独立回归审计', () => {
  it('同一 external-sequence 的 trial values、公开百分位与 3×50 分箱边界保持 bit-exact', () => {
    expect(numeric).toMatchObject({
      status: 'different',
      runConfiguration: {
        requestedTrials: 1000,
        seed: 999,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
      compatibilityKernel: { version: ORACLE_COMPATIBILITY_VERSION, rules: ORACLE_COMPATIBILITY_RULES },
      numericEncoding: {
        version: 'binary64-hex-v1',
        available: true,
        strictValueComparison: 'Object.is on decoded IEEE-754 binary64; missing encoding is unavailable',
      },
      acceptance: {
        oracleNumericEncodingAvailable: true,
        strictOracleNumericParity: false,
        statisticsBitExact: false,
        percentilesBitExact: true,
        trialValuesBitExact: true,
        chartBinBoundariesBitExact: true,
      },
    });
    expect(numeric.diagnostics).toEqual([]);
    expect(numeric.forecasts.map((forecast) => forecast.productId).sort())
      .toEqual(['gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3']);

    for (const forecast of numeric.forecasts) {
      const series = replay.forecasts[forecast.productId]!;
      expect(series.values).toHaveLength(1000);
      expect(forecast.trialValues).toEqual({ available: true, bitExact: true, exactMatches: 1000 });
      expect(forecast.percentiles.bitExact).toBe(true);
      expect(forecast.percentiles.fields).toHaveLength(5);
      expect(forecast.percentiles.fields.every((field) => {
        assertHex(field);
        return field.available && field.bitExact && field.ulpDistance === 0
          && field.expectedHex === field.actualHex && binary64Hex(field.actual) === field.actualHex;
      })).toBe(true);

      expect(forecast.chartBins).toMatchObject({ available: true, bitExact: true });
      expect(forecast.chartBins.comparisons).toHaveLength(50);
      expect(forecast.chartBins.comparisons.every((bin, index) => {
        assertHex(bin.minimum);
        assertHex(bin.maximum);
        return bin.index === index && bin.available && bin.bitExact && bin.countsExact
          && bin.minimum.bitExact && bin.minimum.ulpDistance === 0 && bin.minimum.expectedHex === bin.minimum.actualHex
          && bin.maximum.bitExact && bin.maximum.ulpDistance === 0 && bin.maximum.expectedHex === bin.maximum.actualHex;
      })).toBe(true);

      const rebuilt = buildOracleCompatibilityBins(series.values, 50);
      expect(rebuilt).toHaveLength(50);
      rebuilt.forEach((bin, index) => {
        expect(binary64Hex(bin.minimum)).toBe(forecast.chartBins.comparisons[index]!.minimum.actualHex);
        expect(binary64Hex(bin.maximum)).toBe(forecast.chartBins.comparisons[index]!.maximum.actualHex);
      });
    }
  });

  it('Statistics 只有全部公开字段 bit-exact 才能升级；当前逐 Forecast 明确保留非零 ULP', () => {
    const expectedMaximumUlp: Record<string, { field: string; ulp: number }> = {
      'gjb-dd-f1': { field: 'skewness', ulp: 65 },
      'gjb-dd-f2': { field: 'skewness', ulp: 312 },
      'gjb-dd-f3': { field: 'variance', ulp: 14 },
    };
    expect(numeric.acceptance.statisticsBitExact).toBe(false);
    expect(numeric.acceptance.strictOracleNumericParity).toBe(false);
    expect(numeric.status).toBe('different');

    for (const forecast of numeric.forecasts) {
      const fields = Object.entries(forecast.statistics.fields);
      const allPublicFieldsExact = fields.every(([, field]) => field.available && field.bitExact
        && field.ulpDistance === 0 && field.expectedHex === field.actualHex);
      expect(forecast.statistics.bitExact).toBe(allPublicFieldsExact);
      expect(allPublicFieldsExact).toBe(false);
      expect(forecast.status).toBe('different');
      expect(forecast.diagnostic).toContain('不得宣称 parity');
      expect(fields.every(([, field]) => Number.isSafeInteger(field.ulpDistance) && field.ulpDistance >= 0)).toBe(true);
      fields.forEach(([, field]) => assertHex(field));

      const maximum = fields.reduce((left, right) => right[1].ulpDistance > left[1].ulpDistance ? right : left);
      expect({ field: maximum[0], ulp: maximum[1].ulpDistance }).toEqual(expectedMaximumUlp[forecast.productId]);

      const rebuilt = summarizeOracleCompatibility(replay.forecasts[forecast.productId]!.values, 'below');
      expect(rebuilt.mean).toBe(forecast.statistics.fields.mean.actual);
      expect(rebuilt.median).toBe(forecast.statistics.fields.median.actual);
      expect(rebuilt.variance).toBe(forecast.statistics.fields.variance.actual);
      expect(rebuilt.skewness).toBe(forecast.statistics.fields.skewness.actual);
    }
  });

  it('五种兼容 PNG 绑定同一 1000 次/50 箱谱系且产品重复像素严格一致', () => {
    expect(pixel).toMatchObject({
      status: 'strict-pixel-parity-blocked',
      sources: {
        runId: replay.runId,
        modelHash: replay.modelHash,
        completedTrials: 1000,
      },
      acceptance: {
        productSameSequencePixelEvidenceAvailable: true,
        productPixelsRepeatable: true,
        oraclePixelGoldenAvailable: true,
        sameTrialSequenceBound: true,
        sameBinCountsBound: true,
        viewportComparable: true,
        strictCrossRendererPixelParity: false,
      },
    });
    expect(pixel.sources.replaySha256.toLowerCase()).toBe(sha256(replayPath));
    expect(pixel.comparisons.map((item) => item.name)).toEqual([
      'frequency-column',
      'frequency-area',
      'frequency-outline',
      'cumulative-outline',
      'reverse-cumulative-outline',
    ]);
    for (const comparison of pixel.comparisons) {
      expect(comparison.product).toMatchObject({
        width: 674,
        height: 364,
        deviceScale: 1,
        renderProfile: 'oracle-crystal-ball-11.1',
        valueLabelFormat: 'percentage',
      });
      expect(comparison.oracle).toMatchObject({ width: 674, height: 364 });
      expect(sha256(comparison.product.path).toUpperCase()).toBe(comparison.product.sha256);
      expect(sha256(comparison.productRepeat.path).toUpperCase()).toBe(comparison.productRepeat.sha256);
      expect(readFileSync(comparison.product.path)).toHaveLength(comparison.product.byteLength);
      expect(readFileSync(comparison.productRepeat.path)).toHaveLength(comparison.productRepeat.byteLength);
      expect(comparison.productRepeat.sha256).toBe(comparison.product.sha256);
      expect(comparison.productRepeat.pixels).toEqual(expect.objectContaining({
        status: 'matched', width: 674, height: 364, pixelCount: 674 * 364,
        differingPixels: 0, exactPixelRatio: 1, meanAbsoluteChannelError: 0,
        rootMeanSquareChannelError: 0, maximumChannelError: 0,
      }));
    }
  });

  it('浏览器与 Oracle 任一非零 RGBA 差异都必须保持 blocked，不能标记为通过', () => {
    expect(pixel.acceptance.strictCrossRendererPixelParity).toBe(false);
    expect(pixel.status).toBe('strict-pixel-parity-blocked');
    for (const { strictCrossRendererPixels: metrics } of pixel.comparisons) {
      expect(metrics.status).toBe('different');
      expect(metrics).toMatchObject({ width: 674, height: 364, pixelCount: 674 * 364 });
      expect(metrics.differingPixels).toBeGreaterThan(0);
      expect(metrics.exactPixelRatio).toBeGreaterThan(0);
      expect(metrics.exactPixelRatio).toBeLessThan(1);
      expect(metrics.meanAbsoluteChannelError).toBeGreaterThan(0);
      expect(metrics.rootMeanSquareChannelError).toBeGreaterThan(0);
      expect(metrics.maximumChannelError).toBeGreaterThan(0);
      expect(Object.values(metrics).filter((value): value is number => typeof value === 'number').every(Number.isFinite)).toBe(true);
    }
    expect(pixel.runtimeDependency).toEqual({
      oracleRequiredByProduction: false,
      oracleRequiredToReplayCommittedEvidence: false,
      oracleRequiredToRegenerateGoldenEvidence: true,
    });
  });

  it('兼容渲染仍由显式 Oracle profile/数据源属性控制，默认路径未被替换', () => {
    expect(appSource).toMatch(/type ChartRenderProfile = 'default' \| 'oracle-crystal-ball-11\.1'/);
    expect(appSource).toMatch(/const renderProfile: ChartRenderProfile = oracleReferenceSequenceLoaded \? 'oracle-crystal-ball-11\.1' : 'default'/);
    expect(appSource).toMatch(/const valueLabelFormat: ChartValueLabelFormat = oracleChartContract\?\.valueLabelFormat \?\? \(externalSequenceReplayLoaded && isGjbDefectDensityForecast \? 'percentage' : 'auto'\)/);
    expect(appSource).toMatch(/const renderDataSource = externalForecastSequenceLoaded \? 'oracle-external-forecast-sequence-reference' : externalSequenceReplayLoaded \? 'oracle-external-replay' : 'product-runtime'/);
    expect(appSource).toMatch(/data-render-profile=\{effectiveRenderProfile\}/);
    expect(appSource).toMatch(/data-render-data-source=\{renderDataSource\}/);
    expect(appSource).toMatch(/data-oracle-replay-available=\{String\(oracleReferenceSequenceLoaded\)\}/);
    expect(appSource).toMatch(/data-bin-count=\{distributionBins\.length\}/);
    expect(stylesSource).toMatch(/\.result-chart\[data-render-profile="oracle-crystal-ball-11\.1"\]/);
    expect(stylesSource).toMatch(/aspect-ratio:\s*674\s*\/\s*364/);
    expect(stylesSource).toMatch(/\.result-chart\[data-render-profile="oracle-crystal-ball-11\.1"\] \.distribution-profile-title/);
    expect(numeric.runtimeDependency).toEqual(pixel.runtimeDependency);
  });
});
