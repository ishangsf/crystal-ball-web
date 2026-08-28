import { readFileSync, writeFileSync } from 'node:fs';
import { forecastTimeSeries, type ArimaParameterSet, type TimeSeriesDefinition } from '../src/engine/timeSeries';

type CoefficientValue = { coefficient: number } | Record<string, never>;
type OracleModel = {
  nonSeasonalAROrder: number;
  nonSeasonalDifference: number;
  nonSeasonalMAOrder: number;
  seasonalAROrder: number;
  seasonalDifference: number;
  seasonalMAOrder: number;
  seasonality: number;
  includeConstant: boolean;
  constant: CoefficientValue | null;
  nonSeasonalARCoefficients: CoefficientValue | CoefficientValue[];
  nonSeasonalMACoefficients: CoefficientValue | CoefficientValue[];
  seasonalARCoefficients: CoefficientValue | CoefficientValue[];
  seasonalMACoefficients: CoefficientValue | CoefficientValue[];
};

type OracleCapture = {
  name: string;
  first: {
    configuration: { arimaModel: OracleModel };
    result: {
      metrics: { rmse: number };
      residuals: Array<number | null>;
      forecasts: Array<{ period: number; value: number; lower: number; upper: number; standardDeviation: number }>;
    };
  };
};

type ComparisonSeries = {
  name: string;
  product: { definition: TimeSeriesDefinition };
};

function coefficientArray(value: CoefficientValue | CoefficientValue[]): number[] {
  const values = Array.isArray(value) ? value : Object.hasOwn(value, 'coefficient') ? [value] : [];
  return values.map((item) => (item as { coefficient: number }).coefficient);
}

function maximumAbsoluteDifference(left: readonly number[], right: readonly number[]): number {
  if (left.length !== right.length) return Number.POSITIVE_INFINITY;
  return Math.max(0, ...left.map((value, index) => Math.abs(value - right[index]!)));
}

const goldenPath = 'artifacts/ana-005-bakery-predictor-net-parameter-golden.json';
const comparisonPath = 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json';
const outputPath = 'artifacts/ana-005-bakery-fixed-parameter-replay.json';
const golden = JSON.parse(readFileSync(goldenPath, 'utf8')) as { captures: OracleCapture[] };
const comparison = JSON.parse(readFileSync(comparisonPath, 'utf8')) as { series: ComparisonSeries[] };

const series = golden.captures.map((capture) => {
  const source = comparison.series.find(({ name }) => name === capture.name)?.product.definition;
  if (!source) throw new Error(`缺少 ${capture.name} 的自主输入定义。`);
  const oracle = capture.first;
  const model = oracle.configuration.arimaModel;
  const parameters: ArimaParameterSet = {
    intercept: model.constant && Object.hasOwn(model.constant, 'coefficient')
      ? (model.constant as { coefficient: number }).coefficient
      : 0,
    nonSeasonalAr: coefficientArray(model.nonSeasonalARCoefficients),
    nonSeasonalMa: coefficientArray(model.nonSeasonalMACoefficients),
    seasonalAr: coefficientArray(model.seasonalARCoefficients),
    seasonalMa: coefficientArray(model.seasonalMACoefficients),
  };
  const hasSeasonalOrder = model.seasonalAROrder > 0 || model.seasonalDifference > 0 || model.seasonalMAOrder > 0;
  const definition: TimeSeriesDefinition = hasSeasonalOrder
    ? {
        ...source,
        method: 'seasonal-arima',
        seasonLength: model.seasonality,
        seasonalArimaOrder: {
          p: model.nonSeasonalAROrder,
          d: model.nonSeasonalDifference,
          q: model.nonSeasonalMAOrder,
          seasonalP: model.seasonalAROrder,
          seasonalD: model.seasonalDifference,
          seasonalQ: model.seasonalMAOrder,
          seasonLength: model.seasonality,
          includeConstant: model.includeConstant,
          parameters,
        },
        arimaOrder: undefined,
      }
    : {
        ...source,
        method: 'arima',
        arimaOrder: {
          p: model.nonSeasonalAROrder,
          d: model.nonSeasonalDifference,
          q: model.nonSeasonalMAOrder,
          includeConstant: model.includeConstant,
          parameters,
        },
        seasonalArimaOrder: undefined,
      };
  const product = forecastTimeSeries(definition);
  const selectedModel = product.methodComparisons.find(({ selected }) => selected)?.arimaModel;
  if (!selectedModel) throw new Error(`${capture.name} 固定参数复放未生成 ARIMA 诊断。`);
  const oracleResiduals = oracle.result.residuals.filter((value): value is number => value !== null);
  const productResiduals = product.residuals.filter((_, index) => oracle.result.residuals[index] !== null);
  const productForecasts = product.forecasts.map(({ value }) => value);
  const productLower = product.forecasts.map(({ lower }) => lower);
  const productUpper = product.forecasts.map(({ upper }) => upper);
  const oracleForecasts = oracle.result.forecasts.map(({ value }) => value);
  const oracleLower = oracle.result.forecasts.map(({ lower }) => lower);
  const oracleUpper = oracle.result.forecasts.map(({ upper }) => upper);
  const differences = {
    rmseAbsolute: Math.abs(product.metrics.rmse - oracle.result.metrics.rmse),
    residualMaximumAbsolute: maximumAbsoluteDifference(productResiduals, oracleResiduals),
    forecastMaximumAbsolute: maximumAbsoluteDifference(productForecasts, oracleForecasts),
    lowerMaximumAbsolute: maximumAbsoluteDifference(productLower, oracleLower),
    upperMaximumAbsolute: maximumAbsoluteDifference(productUpper, oracleUpper),
  };
  return {
    name: capture.name,
    method: hasSeasonalOrder
      ? `SARIMA(${model.nonSeasonalAROrder},${model.nonSeasonalDifference},${model.nonSeasonalMAOrder})(${model.seasonalAROrder},${model.seasonalDifference},${model.seasonalMAOrder})[${model.seasonality}]`
      : `ARIMA(${model.nonSeasonalAROrder},${model.nonSeasonalDifference},${model.nonSeasonalMAOrder})`,
    parameters,
    product: {
      runId: product.runId,
      modelHash: product.modelHash,
      parameterSource: selectedModel.parameterSource,
      rmse: product.metrics.rmse,
      forecasts: product.forecasts,
    },
    oracle: {
      rmse: oracle.result.metrics.rmse,
      forecasts: oracle.result.forecasts,
    },
    differences,
    alignedWithinBinary64Tolerance: Object.values(differences).every((value) => value <= 1e-9),
  };
});

const aligned = series.every(({ alignedWithinBinary64Tolerance }) => alignedWithinBinary64Tolerance);
const artifact = {
  schemaVersion: '1.0.0',
  evidenceType: 'ana-005-bakery-fixed-arima-parameter-autonomous-replay',
  generatedAt: new Date().toISOString(),
  status: aligned ? 'aligned-with-oracle-public-fixed-parameters' : 'different',
  safety: {
    oracleRuntimeLoadedByProduct: false,
    oracleServiceCalledByProduct: false,
    oraclePrivatePayloadRead: false,
    publicParameterEvidenceOnly: true,
  },
  contract: {
    parameterMode: 'fixed',
    estimationSkipped: true,
    intervalCriticalValue: 'normal-quantile-rounded-to-five-decimals',
    binary64Tolerance: 1e-9,
    automaticParameterEstimationParity: false,
  },
  series,
  releaseGate: {
    fixedParameterNumericReplay: aligned ? 'matched' : 'different',
    automaticParameterEstimation: 'blocked-different-objective-trajectory-or-stopping-contract',
    rasterParity: 'not-evaluated-until-the-selected-parameter-mode-is-explicit',
  },
};

writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ outputPath, status: artifact.status, series: series.map(({ name, differences }) => ({ name, differences })) }, null, 2));
