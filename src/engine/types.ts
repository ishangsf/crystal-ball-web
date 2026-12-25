export type DistributionTruncation = {
  /** Inclusive lower bound; null means the distribution's own lower support. */
  lower: number | null;
  /** Inclusive upper bound; null means the distribution's own upper support. */
  upper: number | null;
};

type DistributionBase =
  | { type: 'normal'; mean: number; standardDeviation: number }
  | { type: 'triangular'; minimum: number; likeliest: number; maximum: number }
  | { type: 'uniform'; minimum: number; maximum: number }
  | { type: 'lognormal'; location: number; logMean: number; logStandardDeviation: number }
  | { type: 'yes-no'; probability: number }
  | { type: 'discrete-uniform'; minimum: number; maximum: number; step: number }
  /**
   * Beta(alpha, beta) scaled from the unit interval to [minimum, maximum].
   * alpha and beta are strictly positive shape parameters.
   */
  | { type: 'beta'; minimum: number; maximum: number; alpha: number; beta: number }
  /**
   * Weibull with a location shift, positive scale, and positive shape.
   * A zero location is the ordinary two-parameter Weibull distribution.
   */
  | { type: 'weibull'; location: number; scale: number; shape: number }
  | { type: 'geometric'; probability: number }
  | { type: 'hypergeometric'; successes: number; trials: number; population: number }
  | { type: 'pareto'; location: number; shape: number }
  | { type: 'maximum-extreme'; likeliest: number; scale: number }
  | { type: 'minimum-extreme'; likeliest: number; scale: number }
  | { type: 'negative-binomial'; probability: number; shape: number }
  | { type: 'student-t'; midpoint: number; scale: number; degreesOfFreedom: number }
  | { type: 'logistic'; mean: number; scale: number }
  | { type: 'gamma'; location: number; scale: number; shape: number }
  | { type: 'beta-pert'; minimum: number; likeliest: number; maximum: number }
  | { type: 'exponential'; mean: number }
  /** Success count in a fixed number of independent Bernoulli trials. */
  | { type: 'binomial'; trials: number; probability: number }
  /** Poisson count distribution with a non-negative rate lambda. */
  | { type: 'poisson'; lambda: number }
  /** Ordered, overlapping uniform components selected by normalized weight. */
  | {
      type: 'piecewise-uniform-mixture';
      components: Array<{ minimum: number; maximum: number; weight: number }>;
    };

export type DistributionDefinition = DistributionBase & {
  /** Optional Crystal Ball "Selected range" truncation bounds. */
  truncation?: DistributionTruncation;
};

export type RuntimeAssumption = {
  id: string;
  name: string;
  address: string;
  distribution: DistributionDefinition;
};

export type RuntimeForecast = {
  id: string;
  name: string;
  address: string;
  sheet?: string;
  unit?: string;
};

/** Serializable workbook inputs consumed by a runtime evaluator. */
export type RuntimeSourceIdentity = {
  sheets: string[];
  activeSheet: string;
  sheetCells: SheetCellMap;
  definedNames: WorkbookDefinedName[];
  calculation?: import('../types').WorkbookCalculation;
  objects: ModelObject[];
};

/** Without a probability source, worksheet distributions return their nominal means (or configured static mode). */
export type CrystalBallContext = {
  nextProbability?: (cell: { sheet: string; address: string; name?: string }) => number;
  runPreferences?: Readonly<Record<number, number | boolean>>;
  forecastStatistic?: (sheet: string, address: string, index: number) => number | undefined;
  staticFunctionMode?: 'mean' | 'median' | 'percentile' | 'p10' | 'p25' | 'p75' | 'p90' | 'random';
  staticFunctionPercentile?: number;
};

export type RuntimeModel = {
  id: string;
  name: string;
  assumptions: RuntimeAssumption[];
  forecasts: RuntimeForecast[];
  /** Present for workbook-backed models; omitted by legacy hand-built models. */
  sourceIdentity?: RuntimeSourceIdentity;
  evaluate: (assumptions: Record<string, number>, context?: CrystalBallContext) => Record<string, number>;
};

export type SamplingMethod = 'monte-carlo' | 'latin-hypercube';

export type RuntimeCorrelationDefinition = {
  metric?: 'spearman';
  ids: string[];
  matrix: number[][];
  repair?: boolean;
};

export type HistogramBin = {
  /** Lower chart boundary; the first bin includes the global minimum. */
  minimum: number;
  /** Upper chart boundary; the final bin includes the global maximum. */
  maximum: number;
  width?: number;
  count: number;
  probability?: number;
  density?: number;
  /** Count/probability accumulated through this bin's upper boundary. */
  cumulativeCount?: number;
  cumulativeProbability?: number;
  /** Count/probability accumulated from this bin's lower boundary. */
  reverseCumulativeCount?: number;
  reverseCumulativeProbability?: number;
};

export type DistributionView = 'frequency' | 'probability' | 'density' | 'cumulative' | 'reverse-cumulative';

export type DistributionViewBin = HistogramBin & {
  value: number;
  displayValue: number;
};

export type DistributionDisplay = {
  bins: HistogramBin[];
  totalCount: number;
  displayedCount: number;
  belowRangeCount: number;
  aboveRangeCount: number;
  minimum: number;
  maximum: number;
  standardDeviations?: number;
};

export type DistributionViewDisplay = Omit<DistributionDisplay, 'bins'> & {
  bins: DistributionViewBin[];
};

export type PercentileDirection = 'below' | 'above';

export type SensitivityMetric = 'rank-correlation' | 'contribution-to-variance' | 'data';

export type SensitivityResult = {
  label: string;
  rankCorrelation: number;
  contributionToVariance: number;
};

export type CertaintyBand = {
  certainty: number;
  lower: number;
  median: number;
  upper: number;
};

export type SummaryStatistics = {
  count: number;
  mean: number;
  median: number;
  /** Undefined for continuous samples without a repeated unique maximum-frequency value. */
  mode?: number;
  /** Crystal Ball sample variance: sum of squared deviations divided by n - 1. */
  variance?: number;
  standardDeviation?: number;
  coefficientOfVariation?: number;
  range?: number;
  skewness?: number;
  /** Pearson kurtosis. A normal distribution has kurtosis 3, not excess kurtosis 0. */
  kurtosis?: number;
  meanStandardError?: number;
  minimum: number;
  maximum: number;
  percentiles: Record<string, number>;
};

export type SimulationSeries = {
  id: string;
  name: string;
  address: string;
  unit?: string;
  values: number[];
  /** 0-based global trial positions for retained successful values. */
  trialIndexes?: number[];
  statistics: SummaryStatistics;
  histogram: HistogramBin[];
  /** Optional real period metadata; ordinary Monte Carlo trials must not be treated as periods. */
  trend?: {
    periods: Array<{
      label: string | number;
      p10: number;
      p50: number;
      p90: number;
    }>;
    unit?: string;
  };
};

/**
 * Public Oracle graphical settings bound to an external-sequence replay.
 * This is descriptive lineage only; it never changes autonomous statistics.
 */
export type OracleChartLayoutProfileId =
  | 'oracle-cb-11.1-forecast-content-654x362-v1'
  | 'oracle-cb-11.1-forecast-content-700x385-v1'
  | 'oracle-cb-11.1-forecast-content-674x364-v1'
  | 'oracle-cb-11.1-forecast-content-708x385-v1';

type OracleChartContractFields = {
  sourceEvidenceId: string;
  bins: 50;
  /** Visible numeric-label format captured from the Oracle chart. */
  valueLabelFormat?: 'auto' | 'percentage';
  /** Optional evidence-bound horizontal-axis major ticks. */
  xAxisTicks?: {
    minimum: number;
    maximum: number;
    step: number;
  };
  /** Optional evidence-bound right frequency-axis major ticks. */
  frequencyAxisTicks?: {
    minimum: 0;
    maximum: number;
    step: number;
  };
  automaticDisplay: {
    standardDeviations: number;
    includeMaximum: boolean;
  };
  nativeContentCrop: {
    width: number;
    height: number;
  };
};

export type OracleChartContract =
  | (OracleChartContractFields & {
      /** Legacy contracts remain parseable but have no versioned layout profile. */
      version: '1.0.0';
      layoutProfileId?: never;
    })
  | (OracleChartContractFields & {
      /** Version 1.1 binds the crop to a known Oracle chart-content profile. */
      version: '1.1.0';
      layoutProfileId: OracleChartLayoutProfileId;
    });

export type OracleChartCompatibility =
  | {
      status: 'unbound';
      reason: 'oracle-chart-golden-missing';
    }
  | {
      status: 'partial';
      reason: 'oracle-chart-endpoint-policy-unresolved';
      sourceEvidenceId: string;
      rendererEvidenceSha256: string;
      layout: {
        version: '1.0.0';
        layoutProfileId: 'oracle-cb-11.1-forecast-content-841x406-v1';
        nativeContentCrop: {
          width: 841;
          height: 406;
        };
      };
      automaticDisplay: {
        standardDeviations: 2.8;
        includeMaximumCandidates: [false, true];
        renderingFallback: true;
      };
      /** Optional versioned presentation evidence for a partial Oracle chart audit. */
      presentation?: OracleChartPresentation;
    };

export type OracleChartPresentation = {
  certainty: {
    lower: number | null;
    upper: number | null;
    intervalBoundary: 'closed';
    probabilityMethod: 'oracle-linear-interpolated-empirical-cdf';
  };
  contentLayout?: OracleContentLayout;
};

export type OracleContentLayout = {
  certaintyFooter: 'excluded';
  plot: {
    x: 74;
    y: 60;
    width: 703;
    height: 242;
    baseline: 302;
  };
  xAxisTicks: {
    minimum: 57;
    maximum: 120;
    step: 3;
  };
  probabilityAxisTicks: {
    minimum: 0;
    maximum: 0.05;
    step: 0.01;
  };
  frequencyAxisTicks: {
    minimum: 0;
    maximum: 45;
    step: 5;
  };
  meanLabelDecimals: 0;
  unit: 'hours';
  legend: '预测值';
};

/**
 * Parameters that define how a simulation result was produced. The engine
 * always emits this for current runs; old persisted results may omit it.
 */
export type SimulationRunConfiguration = {
  requestedTrials: number;
  seed: number;
  samplingMethod: SamplingMethod;
  useSameRandomNumbers: boolean;
  percentileDirection: PercentileDirection;
};

export type SimulationResult = {
  /** Present on results produced by the current engine; optional for old persisted fixtures. */
  resultVersion?: string;
  /**
   * Defines how percentile labels are interpreted in the result views. Legacy
   * results omit this field and use the conventional lower-tail definition.
   */
  percentileDirection?: PercentileDirection;
  runId?: string;
  modelHash?: string;
  createdAt?: string;
  engineVersion: string;
  samplingMethod: SamplingMethod;
  runConfiguration?: SimulationRunConfiguration;
  samplingVersion?: string;
  assumptionOrder?: string[];
  correlation?: {
    metric?: 'spearman' | 'latent';
    requestedMatrix?: number[][];
    ids: string[];
    matrix: number[][];
    repaired: boolean;
  };
  modelId: string;
  modelName: string;
  seed: number;
  requestedTrials: number;
  completedTrials: number;
  calculationErrors: number;
  durationMs: number;
  /** Present only for a formally bound Oracle external-sequence replay. */
  oracleChartContract?: OracleChartContract;
  /** Explicitly records a numerical replay with no captured chart golden. */
  chartCompatibility?: OracleChartCompatibility;
  /** The source of a committed public Oracle sequence, never an autonomous run. */
  executionMode?: 'external-sequence' | 'external-forecast-sequence';
  source?: {
    product: 'Oracle Crystal Ball';
    productVersion: string;
    workbookSha256: string;
    capturedAt: string;
  };
  /** Maps every model object to its public source reference for external replays. */
  mapping?: {
    assumptions: Record<string, string>;
    forecasts: Record<string, string>;
  };
  /** Provenance for direct public-forecast replays; it must not claim formula parity. */
  formulaReplay?: {
    status: 'blocked-non-bit-exact' | 'ready';
    evidenceSha256: string;
    exactMatchCount: number;
    replayedTrialCount: number;
    mismatchCount: number;
    maxAbsoluteDifference: number;
  };
  assumptions: Record<string, SimulationSeries>;
  forecasts: Record<string, SimulationSeries>;
  /** Optional predictor/time-period results attached to this run. */
  timeSeries?: Record<string, {
    periods: Array<{
      label: string | number;
      p10: number;
      p50: number;
      p90: number;
    }>;
    unit?: string;
  }>;
};
import type { ModelObject, SheetCellMap, WorkbookDefinedName } from '../types';
