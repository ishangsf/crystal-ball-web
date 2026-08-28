import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const artifactDirectory = fileURLToPath(new URL('../artifacts/', import.meta.url));
const numericPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-numeric-conformance.json', import.meta.url));
const runAPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-a.json', import.meta.url));
const runBPath = fileURLToPath(new URL('../artifacts/gjb5000b-oracle-binary64-run-b.json', import.meta.url));

type NumericField = {
  available: boolean;
  oracleValue: number;
  actual: number;
  expectedHex: string;
  actualHex: string;
  bitExact: boolean;
  ulpDistance: number;
};

type NumericConformanceForecast = {
  productId: string;
  status: string;
  trialValues: {
    available: boolean;
    bitExact: boolean;
    exactMatches: number;
  };
  statistics: {
    bitExact: boolean;
    fields: Record<string, NumericField>;
  };
  percentiles: {
    bitExact: boolean;
    fields: Array<NumericField & { level: number }>;
  };
  chartBins: {
    available: boolean;
    bitExact: boolean;
    comparisons: Array<{
      countsExact: boolean;
      bitExact: boolean;
      minimum: NumericField;
      maximum: NumericField;
    }>;
  };
};

type NumericConformance = {
  status: string;
  sources: Record<string, { path: string; sha256: string }>;
  runConfiguration: {
    requestedTrials: number;
    samplingMethod: string;
    seed: number;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
  };
  numericEncoding: {
    version: string;
    available: boolean;
    strictValueComparison: string;
  };
  acceptance: {
    oracleNumericEncodingAvailable: boolean;
    strictOracleNumericParity: boolean;
    statisticsBitExact: boolean;
    percentilesBitExact: boolean;
    trialValuesBitExact: boolean;
    chartBinBoundariesBitExact: boolean;
  };
  forecasts: NumericConformanceForecast[];
  runtimeDependency: {
    oracleRequiredByProduction: boolean;
    oracleRequiredToReplayCommittedEvidence: boolean;
    oracleRequiredToRegenerateGoldenEvidence: boolean;
  };
};

type OracleRun = {
  status: string;
  runConfiguration: Record<string, unknown>;
  forecasts: Record<string, {
    trialValues: number[];
    numericEncoding: {
      statistics: Record<string, string | null>;
      percentiles: Array<{ level: number; valueHex: string }>;
      trialValues: string[];
    };
  }>;
};

const numeric = JSON.parse(readFileSync(numericPath, 'utf8')) as NumericConformance;
const runA = JSON.parse(readFileSync(runAPath, 'utf8')) as OracleRun;
const runB = JSON.parse(readFileSync(runBPath, 'utf8')) as OracleRun;

describe('GJB 5000B Oracle 同序列严格数值一致性边界', () => {
  it('A/B Oracle 捕获在相同配置下逐位复现 trial values、statistics companion 和 percentiles companion', () => {
    expect(runA.status).toBe('completed');
    expect(runB.status).toBe('completed');
    expect(runB.runConfiguration).toEqual(runA.runConfiguration);
    expect(Object.keys(runA.forecasts).sort()).toEqual(Object.keys(runB.forecasts).sort());

    for (const reference of Object.keys(runA.forecasts)) {
      const a = runA.forecasts[reference]!;
      const b = runB.forecasts[reference]!;
      expect(a.trialValues).toEqual(b.trialValues);
      expect(a.numericEncoding).toEqual(b.numericEncoding);
      expect(a.trialValues).toHaveLength(1000);
      expect(a.trialValues.every(Number.isFinite)).toBe(true);
      expect(a.numericEncoding.trialValues).toHaveLength(1000);
      expect(a.numericEncoding.trialValues.every((value) => /^0x[0-9A-F]{16}$/.test(value))).toBe(true);
    }
  });

  it('原始序列、百分位和分箱边界达到 bit-exact；统计仍有差异，不能升级为整体严格通过', () => {
    expect(numeric).toMatchObject({
      status: 'different',
      runConfiguration: {
        requestedTrials: 1000,
        samplingMethod: 'monte-carlo',
        seed: 999,
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      },
      numericEncoding: {
        version: 'binary64-hex-v1',
        available: true,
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
    expect(numeric.forecasts).toHaveLength(3);
    expect(numeric.runtimeDependency).toEqual({
      oracleRequiredByProduction: false,
      oracleRequiredToReplayCommittedEvidence: false,
      oracleRequiredToRegenerateGoldenEvidence: true,
    });

    for (const forecast of numeric.forecasts) {
      expect(forecast.status).toBe('different');
      expect(forecast.trialValues).toEqual({
        available: true,
        bitExact: true,
        exactMatches: 1000,
      });
      expect(forecast.statistics.bitExact).toBe(false);
      expect(forecast.percentiles.bitExact).toBe(true);
      expect(forecast.chartBins).toMatchObject({ available: true, bitExact: true });
      expect(forecast.chartBins.comparisons).toHaveLength(50);
      expect(forecast.chartBins.comparisons.every((comparison) => comparison.countsExact)).toBe(true);
      expect(forecast.chartBins.comparisons.every((comparison) => comparison.minimum.bitExact
        && comparison.maximum.bitExact && comparison.minimum.ulpDistance === 0
        && comparison.maximum.ulpDistance === 0)).toBe(true);
      expect(Object.values(forecast.statistics.fields).every((field) => field.available
        && Number.isFinite(field.oracleValue)
        && Number.isFinite(field.actual)
        && Number.isFinite(field.ulpDistance)
        && field.ulpDistance >= 0)).toBe(true);
      expect(forecast.statistics.fields.mean.bitExact).toBe(true);
      expect(forecast.statistics.fields.median.bitExact).toBe(true);
      expect(forecast.statistics.fields.minimum.bitExact).toBe(true);
      expect(forecast.statistics.fields.maximum.bitExact).toBe(true);
      expect(forecast.statistics.fields.range.bitExact).toBe(true);
      expect(forecast.percentiles.fields).toHaveLength(5);
      expect(forecast.percentiles.fields.map((field) => field.level)).toEqual([10, 25, 50, 75, 90]);
      expect(forecast.percentiles.fields.every((field) => field.available
        && field.bitExact
        && Number.isFinite(field.ulpDistance)
        && field.ulpDistance === 0)).toBe(true);
    }
  });

  it('numeric evidence 来源指向当前 A 运行且不把 product self-consistency 伪装成 Oracle strict parity', () => {
    expect(numeric.sources.oracleRun.path.endsWith('gjb5000b-oracle-binary64-run-a.json')).toBe(true);
    expect(numeric.sources.oracleRun.sha256).toMatch(/^[0-9a-f]{64}$/i);
    expect(numeric.sources.graphicalEvidence.path.endsWith('gjb5000b-oracle-binary64-run-a.json')).toBe(true);
    expect(numeric.sources.externalSequenceConformance.path.endsWith('gjb5000b-oracle-conformance.json')).toBe(true);
    expect(numeric.acceptance.strictOracleNumericParity).toBe(false);
    expect(artifactDirectory.length).toBeGreaterThan(0);
  });

  it('Statistics 严格标记必须等价于所有 binary64 字段逐项一致；任一字段差异即拒绝 strict parity', () => {
    const perForecastStatistics = numeric.forecasts.map((forecast) => {
      const fields = Object.values(forecast.statistics.fields);
      expect(fields.length).toBeGreaterThan(0);
      expect(fields.every((field) => field.available)).toBe(true);
      expect(fields.every((field) => field.bitExact === (field.ulpDistance === 0))).toBe(true);
      return forecast.statistics.bitExact === fields.every((field) => field.bitExact);
    });

    expect(perForecastStatistics.every(Boolean)).toBe(true);
    expect(numeric.acceptance.statisticsBitExact)
      .toBe(numeric.forecasts.every((forecast) => forecast.statistics.bitExact));
    const hasStatisticsMismatch = numeric.forecasts.some((forecast) => Object.values(forecast.statistics.fields)
      .some((field) => !field.bitExact));
    expect(hasStatisticsMismatch).toBe(true);
    if (hasStatisticsMismatch) {
      expect(numeric.acceptance.statisticsBitExact).toBe(false);
      expect(numeric.acceptance.strictOracleNumericParity).toBe(false);
    }
  });
});
