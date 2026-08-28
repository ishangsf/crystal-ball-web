import { readFileSync, writeFileSync } from 'node:fs';

type LagCoefficient = { lag: number; coefficient: number };
type CoefficientValue = { coefficient: number } | Record<string, never>;

type OracleCapture = {
  name: string;
  first: {
    configuration: {
      arimaModel: {
        nonSeasonalARCoefficients: CoefficientValue | CoefficientValue[];
        nonSeasonalMACoefficients: CoefficientValue | CoefficientValue[];
        seasonalARCoefficients: CoefficientValue | CoefficientValue[];
        seasonalMACoefficients: CoefficientValue | CoefficientValue[];
        seasonality: number;
        advancedProperties: { unconditionalSumSquared: number };
      };
    };
    result: {
      residuals: Array<number | null>;
      metrics: { rmse: number };
    };
  };
};

type ComparisonSeries = {
  name: string;
  product: {
    definition: { values: number[] };
    methodComparisons: Array<{
      selected: boolean;
      arimaModel?: {
        nonSeasonalAr: number[];
        nonSeasonalMa: number[];
        seasonalAr: number[];
        seasonalMa: number[];
        unconditionalSumOfSquares?: number;
      };
    }>;
  };
};

type ParameterSet = {
  nonSeasonalAr: number[];
  nonSeasonalMa: number[];
  seasonalAr: number[];
  seasonalMa: number[];
};

function coefficientArray(value: CoefficientValue | CoefficientValue[]): number[] {
  const values = Array.isArray(value) ? value : Object.hasOwn(value, 'coefficient') ? [value] : [];
  return values.map((item) => (item as { coefficient: number }).coefficient);
}

function combineCoefficients(nonSeasonal: readonly number[], seasonal: readonly number[], seasonLength: number, crossSign: number): LagCoefficient[] {
  const result = new Map<number, number>();
  const add = (lag: number, coefficient: number) => result.set(lag, (result.get(lag) ?? 0) + coefficient);
  nonSeasonal.forEach((coefficient, index) => add(index + 1, coefficient));
  seasonal.forEach((coefficient, index) => add((index + 1) * seasonLength, coefficient));
  nonSeasonal.forEach((left, leftIndex) => seasonal.forEach((right, rightIndex) => {
    add(leftIndex + 1 + (rightIndex + 1) * seasonLength, crossSign * left * right);
  }));
  return [...result]
    .map(([lag, coefficient]) => ({ lag, coefficient }))
    .filter(({ coefficient }) => Math.abs(coefficient) > 1e-15);
}

/** Independent implementation of the public Box-Jenkins one-pass backcast. */
function unconditionalBackcast(
  observed: readonly number[],
  arLags: readonly LagCoefficient[],
  thetaLags: readonly LagCoefficient[],
  requestedBackcastCount = observed.length,
) {
  const backcastCount = Math.max(1, Math.min(observed.length, Math.floor(requestedBackcastCount)));
  const minimumTime = 1 - backcastCount;
  const maximumTime = observed.length + backcastCount;
  const offset = backcastCount - 1;
  const size = maximumTime - minimumTime + 1;
  const series = new Float64Array(size);
  const backwardInnovations = new Float64Array(size);
  const forwardInnovations = new Float64Array(size);
  const inRange = (time: number) => time >= minimumTime && time <= maximumTime;
  const get = (array: Float64Array, time: number) => inRange(time) ? array[time + offset]! : 0;
  const set = (array: Float64Array, time: number, value: number) => { array[time + offset] = value; };
  observed.forEach((value, index) => set(series, index + 1, value));

  for (let time = maximumTime; time >= 1; time -= 1) {
    let innovation = get(series, time);
    for (const { lag, coefficient } of arLags) innovation -= coefficient * get(series, time + lag);
    for (const { lag, coefficient } of thetaLags) innovation += coefficient * get(backwardInnovations, time + lag);
    set(backwardInnovations, time, innovation);
  }
  for (let time = 0; time >= minimumTime; time -= 1) {
    let value = 0;
    for (const { lag, coefficient } of arLags) value += coefficient * get(series, time + lag);
    for (const { lag, coefficient } of thetaLags) value -= coefficient * get(backwardInnovations, time + lag);
    set(series, time, value);
  }

  let unconditionalSumOfSquares = 0;
  for (let time = minimumTime; time <= observed.length; time += 1) {
    let innovation = get(series, time);
    for (const { lag, coefficient } of arLags) innovation -= coefficient * get(series, time - lag);
    for (const { lag, coefficient } of thetaLags) innovation += coefficient * get(forwardInnovations, time - lag);
    set(forwardInnovations, time, innovation);
    unconditionalSumOfSquares += innovation ** 2;
  }
  const residuals = Array.from({ length: observed.length }, (_, index) => get(forwardInnovations, index + 1));
  return { backcastCount, residuals, unconditionalSumOfSquares };
}

function scoreParameters(observed: readonly number[], seasonLength: number, parameters: ParameterSet): number {
  const arLags = combineCoefficients(parameters.nonSeasonalAr, parameters.seasonalAr, seasonLength, -1);
  const thetaLags = combineCoefficients(parameters.nonSeasonalMa, parameters.seasonalMa, seasonLength, -1);
  return unconditionalBackcast(observed, arLags, thetaLags).unconditionalSumOfSquares;
}

function observedBackcastResidualSumOfSquares(observed: readonly number[], seasonLength: number, parameters: ParameterSet): number {
  const arLags = combineCoefficients(parameters.nonSeasonalAr, parameters.seasonalAr, seasonLength, -1);
  const thetaLags = combineCoefficients(parameters.nonSeasonalMa, parameters.seasonalMa, seasonLength, -1);
  return unconditionalBackcast(observed, arLags, thetaLags).residuals.reduce((sum, residual) => sum + residual ** 2, 0);
}

function scoreParametersWithBackcastCount(
  observed: readonly number[],
  seasonLength: number,
  parameters: ParameterSet,
  backcastCount: number,
): number {
  const arLags = combineCoefficients(parameters.nonSeasonalAr, parameters.seasonalAr, seasonLength, -1);
  const thetaLags = combineCoefficients(parameters.nonSeasonalMa, parameters.seasonalMa, seasonLength, -1);
  return unconditionalBackcast(observed, arLags, thetaLags, backcastCount).unconditionalSumOfSquares;
}

function conditionalSumOfSquares(
  observed: readonly number[],
  seasonLength: number,
  parameters: ParameterSet,
  warmup: number,
): number {
  const arLags = combineCoefficients(parameters.nonSeasonalAr, parameters.seasonalAr, seasonLength, -1);
  const maLags = combineCoefficients(
    parameters.nonSeasonalMa.map((coefficient) => -coefficient),
    parameters.seasonalMa.map((coefficient) => -coefficient),
    seasonLength,
    1,
  );
  const innovations: number[] = [];
  for (let index = 0; index < observed.length; index += 1) {
    let prediction = 0;
    for (const { lag, coefficient } of arLags) if (index >= lag) prediction += coefficient * observed[index - lag]!;
    for (const { lag, coefficient } of maLags) if (index >= lag) prediction += coefficient * (innovations[index - lag] ?? 0);
    innovations.push(observed[index]! - prediction);
  }
  const score = innovations.slice(warmup).reduce((sum, innovation) => sum + innovation ** 2, 0);
  return Number.isFinite(score) ? score : Number.POSITIVE_INFINITY;
}

function schurDeterminant(coefficients: readonly number[]): number {
  const order = coefficients.length;
  if (order === 0) return 1;
  const coefficient = (index: number) => index === 0 ? 1 : index > 0 && index <= order ? coefficients[index - 1]! : 0;
  const matrix = Array.from({ length: order }, (_, row) => Array.from({ length: order }, (_, column) => {
    let value = 0;
    for (let k = 1; k <= Math.min(row + 1, column + 1); k += 1) {
      value += coefficient(row + 1 - k) * coefficient(column + 1 - k)
        - coefficient(order + k - row - 1) * coefficient(order + k - column - 1);
    }
    return value;
  }));
  let determinant = 1;
  for (let pivot = 0; pivot < order; pivot += 1) {
    let selected = pivot;
    for (let row = pivot + 1; row < order; row += 1) if (Math.abs(matrix[row]![pivot]!) > Math.abs(matrix[selected]![pivot]!)) selected = row;
    if (Math.abs(matrix[selected]![pivot]!) < 1e-15) return 0;
    if (selected !== pivot) {
      [matrix[pivot], matrix[selected]] = [matrix[selected]!, matrix[pivot]!];
      determinant *= -1;
    }
    const diagonal = matrix[pivot]![pivot]!;
    determinant *= diagonal;
    for (let row = pivot + 1; row < order; row += 1) {
      const factor = matrix[row]![pivot]! / diagonal;
      for (let column = pivot + 1; column < order; column += 1) matrix[row]![column] = matrix[row]![column]! - factor * matrix[pivot]![column]!;
    }
  }
  return determinant;
}

function armaDeterminantCorrection(ar: readonly number[], ma: readonly number[]): number {
  const arDeterminant = schurDeterminant(ar);
  const maDeterminant = schurDeterminant(ma);
  const leftAdjoint = combineCoefficients(ar, ma, 1, -1).map(({ coefficient }) => coefficient);
  const leftAdjointDeterminant = schurDeterminant(leftAdjoint);
  if (arDeterminant <= 0 || maDeterminant <= 0 || leftAdjointDeterminant <= 0) return Number.NaN;
  return arDeterminant ** 2 * maDeterminant ** 2 / leftAdjointDeterminant;
}

function modifiedSumOfSquares(observed: readonly number[], seasonLength: number, parameters: ParameterSet): number {
  const unconditional = scoreParameters(observed, seasonLength, parameters);
  const regularCorrection = armaDeterminantCorrection(parameters.nonSeasonalAr, parameters.nonSeasonalMa);
  const seasonalCorrection = armaDeterminantCorrection(parameters.seasonalAr, parameters.seasonalMa);
  const logCorrection = Math.log(regularCorrection) + seasonLength * Math.log(seasonalCorrection);
  return unconditional * Math.exp(-logCorrection / observed.length);
}

function numericalGradient(
  observed: readonly number[],
  seasonLength: number,
  parameters: ParameterSet,
  objective: (observed: readonly number[], seasonLength: number, parameters: ParameterSet) => number = scoreParameters,
  step = 1e-6,
) {
  const dimensions: Array<{ group: keyof ParameterSet; index: number; name: string }> = [];
  (Object.keys(parameters) as Array<keyof ParameterSet>).forEach((group) => parameters[group].forEach((_, index) => {
    dimensions.push({ group, index, name: `${group}[${index}]` });
  }));
  const values = dimensions.map(({ group, index, name }) => {
    const lower = Object.fromEntries((Object.keys(parameters) as Array<keyof ParameterSet>).map((key) => [key, [...parameters[key]]])) as ParameterSet;
    const upper = Object.fromEntries((Object.keys(parameters) as Array<keyof ParameterSet>).map((key) => [key, [...parameters[key]]])) as ParameterSet;
    lower[group][index] = lower[group][index]! - step;
    upper[group][index] = upper[group][index]! + step;
    return { name, derivative: (objective(observed, seasonLength, upper) - objective(observed, seasonLength, lower)) / (2 * step) };
  });
  return {
    step,
    values,
    maximumAbsoluteDerivative: Math.max(0, ...values.map(({ derivative }) => Math.abs(derivative))),
    euclideanNorm: Math.sqrt(values.reduce((sum, { derivative }) => sum + derivative ** 2, 0)),
  };
}

function coordinateImprovementProfile(
  observed: readonly number[],
  seasonLength: number,
  parameters: ParameterSet,
) {
  const baseline = scoreParameters(observed, seasonLength, parameters);
  const dimensions: Array<{ group: keyof ParameterSet; index: number; name: string }> = [];
  (Object.keys(parameters) as Array<keyof ParameterSet>).forEach((group) => parameters[group].forEach((_, index) => {
    dimensions.push({ group, index, name: `${group}[${index}]` });
  }));
  return [0.1, 0.05, 0.02, 0.01, 0.005, 0.001, 0.0001, 0.00001].map((step) => {
    let best = { name: '', direction: 0, score: baseline };
    for (const { group, index, name } of dimensions) {
      for (const direction of [-1, 1]) {
        const candidate = Object.fromEntries((Object.keys(parameters) as Array<keyof ParameterSet>).map((key) => [key, [...parameters[key]]])) as ParameterSet;
        candidate[group][index] = candidate[group][index]! + direction * step;
        const score = scoreParameters(observed, seasonLength, candidate);
        if (score < best.score) best = { name, direction, score };
      }
    }
    return { step, bestParameter: best.name, direction: best.direction, improvement: baseline - best.score };
  });
}

const goldenPath = 'artifacts/ana-005-bakery-predictor-net-parameter-golden.json';
const comparisonPath = 'artifacts/ana-005-bakery-operations-oracle-ui-auto-comparison.json';
const outputPath = 'artifacts/ana-005-bakery-unconditional-backcast-alignment.json';
const golden = JSON.parse(readFileSync(goldenPath, 'utf8')) as { captures: OracleCapture[] };
const comparison = JSON.parse(readFileSync(comparisonPath, 'utf8')) as { series: ComparisonSeries[] };

const series = golden.captures.map((capture) => {
  const comparisonSeries = comparison.series.find((item) => item.name === capture.name);
  const values = comparisonSeries?.product.definition.values;
  const productModel = comparisonSeries?.product.methodComparisons.find(({ selected }) => selected)?.arimaModel;
  if (!values || !productModel) throw new Error(`缺少 ${capture.name} 的自主输入序列或参数结果。`);
  const model = capture.first.configuration.arimaModel;
  const oracleParameters: ParameterSet = {
    nonSeasonalAr: coefficientArray(model.nonSeasonalARCoefficients),
    nonSeasonalMa: coefficientArray(model.nonSeasonalMACoefficients),
    seasonalAr: coefficientArray(model.seasonalARCoefficients),
    seasonalMa: coefficientArray(model.seasonalMACoefficients),
  };
  const productParameters: ParameterSet = {
    nonSeasonalAr: productModel.nonSeasonalAr,
    nonSeasonalMa: productModel.nonSeasonalMa,
    seasonalAr: productModel.seasonalAr,
    seasonalMa: productModel.seasonalMa,
  };
  const arLags = combineCoefficients(
    oracleParameters.nonSeasonalAr,
    oracleParameters.seasonalAr,
    model.seasonality,
    -1,
  );
  const thetaLags = combineCoefficients(
    oracleParameters.nonSeasonalMa,
    oracleParameters.seasonalMa,
    model.seasonality,
    -1,
  );
  const transformed = values.slice(1).map((value, index) => value - values[index]!);
  const conditionalWarmup = Math.max(
    1,
    oracleParameters.nonSeasonalAr.length,
    oracleParameters.nonSeasonalMa.length,
    oracleParameters.seasonalAr.length * model.seasonality,
    oracleParameters.seasonalMa.length * model.seasonality,
  );
  const conditionalObjective = (observed: readonly number[], seasonLength: number, parameters: ParameterSet) => (
    conditionalSumOfSquares(observed, seasonLength, parameters, conditionalWarmup)
  );
  const backcastCountScan = Array.from({ length: transformed.length }, (_, index) => index + 1)
    .map((backcastCount) => {
      const objective = (observed: readonly number[], seasonLength: number, parameters: ParameterSet) => (
        scoreParametersWithBackcastCount(observed, seasonLength, parameters, backcastCount)
      );
      const gradient = numericalGradient(transformed, model.seasonality, oracleParameters, objective);
      return {
        backcastCount,
        score: objective(transformed, model.seasonality, oracleParameters),
        maximumAbsoluteDerivative: gradient.maximumAbsoluteDerivative,
        euclideanNorm: gradient.euclideanNorm,
      };
    })
    .sort((left, right) => left.euclideanNorm - right.euclideanNorm)
    .slice(0, 10);
  const result = unconditionalBackcast(transformed, arLags, thetaLags);
  const oracleResiduals = capture.first.result.residuals.slice(1) as number[];
  const rmse = Math.sqrt(result.residuals.reduce((sum, value) => sum + value ** 2, 0) / result.residuals.length);
  return {
    name: capture.name,
    observations: values.length,
    differencedObservations: transformed.length,
    backcastCount: result.backcastCount,
    oracle: {
      rmse: capture.first.result.metrics.rmse,
      unconditionalSumOfSquares: model.advancedProperties.unconditionalSumSquared,
    },
    autonomousReplayAtOraclePublicCoefficients: {
      rmse,
      unconditionalSumOfSquares: result.unconditionalSumOfSquares,
    },
    differences: {
      rmseAbsolute: Math.abs(rmse - capture.first.result.metrics.rmse),
      unconditionalSumOfSquaresAbsolute: Math.abs(result.unconditionalSumOfSquares - model.advancedProperties.unconditionalSumSquared),
      residualMaximumAbsolute: Math.max(...result.residuals.map((value, index) => Math.abs(value - oracleResiduals[index]!))),
    },
    optimizerDiagnostic: {
      oraclePublicParameters: oracleParameters,
      productParameters,
      oracleUnconditionalSumOfSquares: result.unconditionalSumOfSquares,
      productUnconditionalSumOfSquares: scoreParameters(transformed, model.seasonality, productParameters),
      oraclePureUssGradient: numericalGradient(transformed, model.seasonality, oracleParameters),
      productPureUssGradient: numericalGradient(transformed, model.seasonality, productParameters),
      oracleObservedBackcastResidualSumOfSquares: observedBackcastResidualSumOfSquares(transformed, model.seasonality, oracleParameters),
      productObservedBackcastResidualSumOfSquares: observedBackcastResidualSumOfSquares(transformed, model.seasonality, productParameters),
      oracleObservedBackcastResidualGradient: numericalGradient(transformed, model.seasonality, oracleParameters, observedBackcastResidualSumOfSquares),
      productObservedBackcastResidualGradient: numericalGradient(transformed, model.seasonality, productParameters, observedBackcastResidualSumOfSquares),
      oracleModifiedSumOfSquares: modifiedSumOfSquares(transformed, model.seasonality, oracleParameters),
      productModifiedSumOfSquares: modifiedSumOfSquares(transformed, model.seasonality, productParameters),
      oracleModifiedSumOfSquaresGradient: numericalGradient(transformed, model.seasonality, oracleParameters, modifiedSumOfSquares),
      productModifiedSumOfSquaresGradient: numericalGradient(transformed, model.seasonality, productParameters, modifiedSumOfSquares),
      conditionalWarmup,
      oracleConditionalSumOfSquares: conditionalObjective(transformed, model.seasonality, oracleParameters),
      productConditionalSumOfSquares: conditionalObjective(transformed, model.seasonality, productParameters),
      oracleConditionalSumOfSquaresGradient: numericalGradient(transformed, model.seasonality, oracleParameters, conditionalObjective),
      productConditionalSumOfSquaresGradient: numericalGradient(transformed, model.seasonality, productParameters, conditionalObjective),
      bestOracleGradientBackcastCounts: backcastCountScan,
      oracleCoordinateImprovementProfile: coordinateImprovementProfile(transformed, model.seasonality, oracleParameters),
    },
  };
});

const tolerances = {
  rmseAbsolute: 1e-9,
  residualMaximumAbsolute: 1e-9,
  // The squared sum is near 3e7; independent binary64 summation order can
  // differ by a few ulps while every individual residual remains aligned.
  unconditionalSumOfSquaresAbsolute: 1e-7,
};
const aligned = series.every(({ differences }) => differences.rmseAbsolute <= tolerances.rmseAbsolute
  && differences.unconditionalSumOfSquaresAbsolute <= tolerances.unconditionalSumOfSquaresAbsolute
  && differences.residualMaximumAbsolute <= tolerances.residualMaximumAbsolute);
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'ana-005-bakery-oracle-public-coefficient-unconditional-backcast-alignment',
  generatedAt: new Date().toISOString(),
  status: aligned ? 'aligned-at-oracle-public-coefficients' : 'different',
  algorithm: {
    estimation: 'unconditional-least-squares',
    residualInitialization: 'one-pass-full-length-backcast',
    backcastCount: 'number of differenced observations',
    implementation: 'autonomous TypeScript replay of the public Box-Jenkins forward/backward equations',
  },
  safety: {
    oracleRuntimeRequiredByProduct: false,
    oracleCodeCopied: false,
    privatePayloadRead: false,
    sourceWorkbookWritten: false,
  },
  sourceArtifacts: [goldenPath, comparisonPath],
  tolerances,
  series,
  restrictions: {
    parameterEstimatorParityProved: false,
    oracleOptimizerUsesPureUssToFullStationarityProved: false,
    forecastIntervalParityProved: false,
    rasterParityProved: false,
  },
};
writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ outputPath, status: output.status, series: series.map(({ name, differences }) => ({ name, differences })) }, null, 2));
