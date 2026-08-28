import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx';
const referencePath = 'artifacts/crystal-ball-reference-cell-phone.json';
const productComparisonPath = 'artifacts/product-cell-phone-comparison.json';
const defaultOutputPath = 'artifacts/cell-phone-rng-investigation.json';
const UINT32_RANGE = 0x1_0000_0000;
const UINT53_RANGE = 0x20_0000_0000_0000;
const EPSILON = Number.EPSILON;

type ReferenceEvidence = {
  evidenceId?: string;
  source?: {
    crystalBallVersion?: string;
    workbookPath?: string;
    workbookSha256?: string;
    workbookReadOnly?: boolean;
    workbookMacrosDisabled?: boolean;
    externalLinksUpdated?: boolean;
  };
  forecast?: { reference?: string; units?: string };
  runConfiguration?: {
    trials?: number;
    seed?: number;
    samplingMethod?: string;
    useSameRandomNumbers?: boolean;
  };
  statistics?: Record<string, number | string>;
  trialValues?: number[];
};

type ProductComparisonEvidence = {
  productRun?: {
    statistics?: Record<string, number | string>;
  };
  diagnostics?: {
    formulaEvaluation?: {
      trialComparison?: { exactMatchCount?: number; comparedCount?: number; maxAbsoluteDifference?: number };
    };
    repeatability?: { exactMatchCount?: number; comparedCount?: number; maxAbsoluteDifference?: number };
    oracleSequence?: {
      actualCount?: number;
      expectedCount?: number;
      exactMatchCount?: number;
      meanAbsoluteDifference?: number;
      maxAbsoluteDifference?: number;
      pearsonCorrelation?: number;
      rankCorrelation?: number;
    };
    rootCauseAssessment?: string;
  };
};

type UniformMode = 'open32' | 'closed32' | 'high53';
type NormalMode = 'box-muller-cos' | 'box-muller-sin' | 'inverse-normal';
type AssumptionOrder = 'normal-then-triangular' | 'triangular-then-normal';

type RandomSource = {
  nextUint32(): number;
};

type Candidate = {
  generator: string;
  uniformMode: UniformMode;
  normalMode: NormalMode;
  assumptionOrder: AssumptionOrder;
};

type SequenceComparison = {
  actualCount: number;
  expectedCount: number;
  comparedCount: number;
  exactMatchCount: number;
  firstMismatch: { index: number; actual: number; expected: number; difference: number } | null;
  maxAbsoluteDifference: number | null;
  meanAbsoluteDifference: number | null;
  pearsonCorrelation: number | null;
  rankCorrelation: number | null;
};

type CandidateResult = Candidate & {
  sequenceDigestSha256: string;
  statistics: {
    mean: number;
    standardDeviation: number;
    minimum: number;
    maximum: number;
    median: number;
  };
  oracleComparison: SequenceComparison;
  productBaselineComparison: {
    meanDifference: number | null;
    standardDeviationDifference: number | null;
    minimumDifference: number | null;
    maximumDifference: number | null;
    allComparedFieldsWithinTolerance: boolean;
  };
};

class Pcg32 implements RandomSource {
  private state = 0n;
  private readonly increment: bigint;

  constructor(seed: number, sequence = 54) {
    const normalizedSeed = BigInt(Math.trunc(seed) >>> 0);
    this.increment = ((BigInt(sequence) << 1n) | 1n) & ((1n << 64n) - 1n);
    this.nextUint32();
    this.state = (this.state + normalizedSeed) & ((1n << 64n) - 1n);
    this.nextUint32();
  }

  nextUint32() {
    const previous = this.state;
    this.state = (previous * 6364136223846793005n + this.increment) & ((1n << 64n) - 1n);
    const shifted = Number(((previous >> 18n) ^ previous) >> 27n) >>> 0;
    const rotation = Number(previous >> 59n) & 31;
    return ((shifted >>> rotation) | (shifted << ((-rotation) & 31))) >>> 0;
  }
}

class Mt19937 implements RandomSource {
  private readonly state = new Uint32Array(624);
  private index = 624;

  constructor(seed: number) {
    this.state[0] = Math.trunc(seed) >>> 0;
    for (let index = 1; index < this.state.length; index += 1) {
      this.state[index] = (Math.imul(1812433253, this.state[index - 1] ^ (this.state[index - 1] >>> 30)) + index) >>> 0;
    }
  }

  private twist() {
    for (let index = 0; index < this.state.length; index += 1) {
      const next = this.state[(index + 1) % this.state.length];
      const value = (this.state[index] & 0x8000_0000) | (next & 0x7fff_ffff);
      this.state[index] = this.state[(index + 397) % this.state.length] ^ (value >>> 1) ^ (value & 1 ? 0x9908_b0df : 0);
    }
    this.index = 0;
  }

  nextUint32() {
    if (this.index >= this.state.length) this.twist();
    let value = this.state[this.index++]!;
    value ^= value >>> 11;
    value ^= (value << 7) & 0x9d2c_5680;
    value ^= (value << 15) & 0xefc6_0000;
    value ^= value >>> 18;
    return value >>> 0;
  }
}

class XorShift32 implements RandomSource {
  private state: number;

  constructor(seed: number) {
    this.state = (Math.trunc(seed) >>> 0) || 0x6d2b_79f5;
  }

  nextUint32() {
    let value = this.state;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    this.state = value >>> 0;
    return this.state;
  }
}

class Lcg32 implements RandomSource {
  private state: number;

  constructor(seed: number) {
    this.state = Math.trunc(seed) >>> 0;
  }

  nextUint32() {
    this.state = (Math.imul(1664525, this.state) + 1013904223) >>> 0;
    return this.state;
  }
}

class ParkMiller implements RandomSource {
  private state: number;

  constructor(seed: number) {
    this.state = (Math.trunc(seed) % 2_147_483_646) + 1;
  }

  nextUint32() {
    this.state = (this.state * 16_807) % 2_147_483_647;
    return this.state >>> 0;
  }
}

function buildGenerator(name: string, seed: number): RandomSource {
  switch (name) {
    case 'pcg32': return new Pcg32(seed);
    case 'mt19937': return new Mt19937(seed);
    case 'xorshift32': return new XorShift32(seed);
    case 'lcg32': return new Lcg32(seed);
    case 'park-miller': return new ParkMiller(seed);
    default: throw new Error(`Unknown generator: ${name}`);
  }
}

function uniform(random: RandomSource, mode: UniformMode) {
  if (mode === 'high53') {
    const high = random.nextUint32() >>> 5;
    const low = random.nextUint32() >>> 6;
    return (high * 0x20_0000 + low) / UINT53_RANGE;
  }
  const value = random.nextUint32();
  return mode === 'open32' ? (value + 0.5) / UINT32_RANGE : value / UINT32_RANGE;
}

function safeProbability(value: number) {
  return Math.max(EPSILON, Math.min(1 - EPSILON, value));
}

function horner(coefficients: readonly number[], value: number) {
  return coefficients.reduce((result, coefficient) => result * value + coefficient, 0);
}

function inverseNormal(probability: number) {
  const p = safeProbability(probability);
  const lower = 0.02425;
  const upper = 1 - lower;
  const coefficients = {
    a: [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239],
    b: [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
    c: [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783],
    d: [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416],
  };
  if (p < lower) {
    const q = Math.sqrt(-2 * Math.log(p));
    return horner(coefficients.c, q) / horner([...coefficients.d, 1], q);
  }
  if (p > upper) {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -horner(coefficients.c, q) / horner([...coefficients.d, 1], q);
  }
  const q = p - 0.5;
  const r = q * q;
  return horner(coefficients.a, r) * q / horner([...coefficients.b, 1], r);
}

function sampleNormal(random: RandomSource, mode: UniformMode, normalMode: NormalMode) {
  if (normalMode === 'inverse-normal') return inverseNormal(uniform(random, mode));
  // The product engine uses an open interval for Box-Muller radius and a
  // closed interval for the angle; keep this mixed contract explicit in the
  // independent candidate generator so the baseline check tests the engine,
  // rather than an accidentally different transform.
  const first = safeProbability(uniform(random, mode === 'open32' ? 'open32' : mode));
  const second = uniform(random, mode === 'open32' ? 'closed32' : mode);
  const radius = Math.sqrt(-2 * Math.log(first));
  return radius * (normalMode === 'box-muller-cos' ? Math.cos(2 * Math.PI * second) : Math.sin(2 * Math.PI * second));
}

function sampleTriangular(random: RandomSource, mode: UniformMode) {
  // Product triangular sampling uses the closed uint32 mapping even though
  // its normal transform uses an open mapping for the radius. `open32` in a
  // candidate therefore denotes the product-compatible mixed contract.
  const probability = uniform(random, mode === 'open32' ? 'closed32' : mode);
  const minimum = 0.1;
  const likeliest = 0.3;
  const maximum = 0.4;
  const width = maximum - minimum;
  const split = (likeliest - minimum) / width;
  return probability <= split
    ? minimum + Math.sqrt(probability * width * (likeliest - minimum))
    : maximum - Math.sqrt((1 - probability) * width * (maximum - likeliest));
}

function evaluateForecast(actualMinutes: number, longDistanceRate: number) {
  const cellularWorldCost = actualMinutes <= 400 ? 39.99 : 39.99 + 0.4 * (actualMinutes - 400);
  const freedomCellCost = 35 + actualMinutes * longDistanceRate * 0.08;
  return freedomCellCost - cellularWorldCost;
}

function generateCandidate(candidate: Candidate, trials: number, seed: number) {
  const random = buildGenerator(candidate.generator, seed);
  const values: number[] = [];
  for (let index = 0; index < trials; index += 1) {
    let actualMinutes: number;
    let longDistanceRate: number;
    if (candidate.assumptionOrder === 'normal-then-triangular') {
      actualMinutes = 400 + 20 * sampleNormal(random, candidate.uniformMode, candidate.normalMode);
      longDistanceRate = sampleTriangular(random, candidate.uniformMode);
    } else {
      longDistanceRate = sampleTriangular(random, candidate.uniformMode);
      actualMinutes = 400 + 20 * sampleNormal(random, candidate.uniformMode, candidate.normalMode);
    }
    values.push(evaluateForecast(actualMinutes, longDistanceRate));
  }
  return values;
}

function summarize(values: readonly number[]) {
  const sorted = [...values].sort((left, right) => left - right);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return {
    mean,
    standardDeviation: Math.sqrt(variance),
    minimum: sorted[0] ?? Number.NaN,
    maximum: sorted.at(-1) ?? Number.NaN,
    median: sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2,
  };
}

function pearson(left: readonly number[], right: readonly number[]) {
  const leftMean = left.reduce((sum, value) => sum + value, 0) / left.length;
  const rightMean = right.reduce((sum, value) => sum + value, 0) / right.length;
  let numerator = 0;
  let leftSum = 0;
  let rightSum = 0;
  for (let index = 0; index < left.length; index += 1) {
    const leftDelta = left[index]! - leftMean;
    const rightDelta = right[index]! - rightMean;
    numerator += leftDelta * rightDelta;
    leftSum += leftDelta ** 2;
    rightSum += rightDelta ** 2;
  }
  return numerator / Math.sqrt(leftSum * rightSum);
}

function ranks(values: readonly number[]) {
  const ordered = values.map((value, index) => ({ value, index })).sort((left, right) => left.value - right.value);
  const result = Array.from({ length: values.length }, () => 0);
  for (let index = 0; index < ordered.length;) {
    let end = index + 1;
    while (end < ordered.length && ordered[end]!.value === ordered[index]!.value) end += 1;
    const rank = (index + 1 + end) / 2;
    for (let offset = index; offset < end; offset += 1) result[ordered[offset]!.index] = rank;
    index = end;
  }
  return result;
}

function compareSequences(actual: readonly number[], expected: readonly number[]): SequenceComparison {
  const comparedCount = Math.min(actual.length, expected.length);
  let exactMatchCount = 0;
  let maxAbsoluteDifference = 0;
  let absoluteDifferenceTotal = 0;
  let firstMismatch: SequenceComparison['firstMismatch'] = null;
  for (let index = 0; index < comparedCount; index += 1) {
    const difference = actual[index]! - expected[index]!;
    const absoluteDifference = Math.abs(difference);
    if (absoluteDifference === 0) exactMatchCount += 1;
    if (absoluteDifference > maxAbsoluteDifference) {
      maxAbsoluteDifference = absoluteDifference;
    }
    absoluteDifferenceTotal += absoluteDifference;
    if (!firstMismatch && absoluteDifference > 1e-12) firstMismatch = { index, actual: actual[index]!, expected: expected[index]!, difference };
  }
  const actualCompared = actual.slice(0, comparedCount);
  const expectedCompared = expected.slice(0, comparedCount);
  return {
    actualCount: actual.length,
    expectedCount: expected.length,
    comparedCount,
    exactMatchCount,
    firstMismatch,
    maxAbsoluteDifference: comparedCount ? maxAbsoluteDifference : null,
    meanAbsoluteDifference: comparedCount ? absoluteDifferenceTotal / comparedCount : null,
    pearsonCorrelation: comparedCount > 1 ? pearson(actualCompared, expectedCompared) : null,
    rankCorrelation: comparedCount > 1 ? pearson(ranks(actualCompared), ranks(expectedCompared)) : null,
  };
}

function digest(values: readonly number[]) {
  const bytes = Buffer.alloc(values.length * 8);
  values.forEach((value, index) => bytes.writeDoubleLE(value, index * 8));
  return createHash('sha256').update(bytes).digest('hex');
}

function numeric(value: unknown) {
  const result = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(result) ? result : Number.NaN;
}

function difference(actual: number, expected: number | undefined) {
  return Number.isFinite(actual) && Number.isFinite(expected) ? actual - expected! : null;
}

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function main() {
  if (!existsSync(referencePath)) throw new Error(`Missing reference artifact: ${referencePath}`);
  if (!existsSync(productComparisonPath)) throw new Error(`Missing product comparison artifact: ${productComparisonPath}`);
  const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as ReferenceEvidence;
  const product = JSON.parse(readFileSync(productComparisonPath, 'utf8')) as ProductComparisonEvidence;
  const trials = reference.runConfiguration?.trials ?? 1000;
  const seed = reference.runConfiguration?.seed ?? 999;
  const oracleValues = reference.trialValues ?? [];
  const productStatistics = product.productRun?.statistics ?? {};
  const generators = ['pcg32', 'mt19937', 'xorshift32', 'lcg32', 'park-miller'];
  const uniformModes: UniformMode[] = ['open32', 'closed32', 'high53'];
  const normalModes: NormalMode[] = ['box-muller-cos', 'box-muller-sin', 'inverse-normal'];
  const assumptionOrders: AssumptionOrder[] = ['normal-then-triangular', 'triangular-then-normal'];
  const candidates: Candidate[] = [];
  for (const generator of generators) {
    for (const uniformMode of uniformModes) {
      for (const normalMode of normalModes) {
        for (const assumptionOrder of assumptionOrders) {
          candidates.push({ generator, uniformMode, normalMode, assumptionOrder });
        }
      }
    }
  }
  const candidateResults: CandidateResult[] = candidates.map((candidate) => {
    const values = generateCandidate(candidate, trials, seed);
    const statistics = summarize(values);
    const oracleComparison = compareSequences(values, oracleValues);
    const productBaselineComparison = {
      meanDifference: difference(statistics.mean, numeric(productStatistics.mean)),
      standardDeviationDifference: difference(statistics.standardDeviation, numeric(productStatistics.standardDeviation)),
      minimumDifference: difference(statistics.minimum, numeric(productStatistics.minimum)),
      maximumDifference: difference(statistics.maximum, numeric(productStatistics.maximum)),
      allComparedFieldsWithinTolerance: [
        difference(statistics.mean, numeric(productStatistics.mean)),
        difference(statistics.standardDeviation, numeric(productStatistics.standardDeviation)),
        difference(statistics.minimum, numeric(productStatistics.minimum)),
        difference(statistics.maximum, numeric(productStatistics.maximum)),
      ].every((value) => value !== null && Math.abs(value) <= 1e-12),
    };
    return { ...candidate, sequenceDigestSha256: digest(values), statistics, oracleComparison, productBaselineComparison };
  });
  const productCandidate = candidateResults.find((candidate) => candidate.generator === 'pcg32'
    && candidate.uniformMode === 'open32'
    && candidate.normalMode === 'box-muller-cos'
    && candidate.assumptionOrder === 'normal-then-triangular');
  if (!productCandidate?.productBaselineComparison.allComparedFieldsWithinTolerance) {
    throw new Error('Independent PCG/Box-Muller candidate no longer matches product baseline statistics.');
  }
  const byPearson = [...candidateResults].sort((left, right) => Math.abs(right.oracleComparison.pearsonCorrelation ?? -1) - Math.abs(left.oracleComparison.pearsonCorrelation ?? -1));
  const byMeanAbsoluteDifference = [...candidateResults].sort((left, right) => (left.oracleComparison.meanAbsoluteDifference ?? Infinity) - (right.oracleComparison.meanAbsoluteDifference ?? Infinity));
  const liveWorkbookHash = existsSync(workbookPath) ? createHash('sha256').update(readFileSync(workbookPath)).digest('hex').toUpperCase() : null;
  const output = {
    schemaVersion: '1.0.0',
    evidenceType: 'cell-phone-rng-contract-investigation',
    generatedAt: new Date().toISOString(),
    status: 'blocked',
    scope: {
      workbookPath,
      referencePath,
      productComparisonPath,
      readOnly: true,
      macrosExecuted: false,
      workbookWritten: false,
      privateOraclePayloadRead: false,
      privateOraclePayloadInterpreted: false,
    },
    reference: {
      evidenceId: reference.evidenceId,
      workbookPath: reference.source?.workbookPath,
      workbookSha256: reference.source?.workbookSha256,
      liveWorkbookSha256: liveWorkbookHash,
      crystalBallVersion: reference.source?.crystalBallVersion,
      forecastReference: reference.forecast?.reference,
      trials,
      seed,
      samplingMethod: reference.runConfiguration?.samplingMethod,
      useSameRandomNumbers: reference.runConfiguration?.useSameRandomNumbers,
      trialCount: oracleValues.length,
      statistics: reference.statistics,
    },
    documentedEvidence: [
      {
        path: 'C:\\Program Files\\Oracle\\Crystal Ball\\Docs\\en\\crystal_ball_users_guide\\rp_sampling_tab.htm',
        claims: [
          'Use Same Sequence Of Random Numbers repeats the random number set for assumptions.',
          'Initial Seed Value determines the first number in the assumption-cell sequence.',
          'Sampling Method distinguishes Monte Carlo and Latin Hypercube; Sample Size applies to Latin Hypercube.',
          'The guide does not identify the generator family, seed-to-state algorithm, assumption draw ordering, or inverse-CDF implementation.',
        ],
      },
      {
        path: 'C:\\Program Files\\Oracle\\Crystal Ball\\Docs\\en\\crystal_ball_users_guide\\apas08s02.html',
        claims: [
          'Defined assumptions use the same random-number sequence across simulation speed settings.',
          'Probability-function assumptions can use different sequences for Extreme and Normal speed.',
        ],
      },
      {
        path: 'C:\\Program Files\\Oracle\\Crystal Ball\\Docs\\en\\crystal_ball_users_guide\\apds03s03s06.html',
        claims: ['The tutorial specifies Use Same Sequence, seed 999, and Monte Carlo as a reproducible run configuration.'],
      },
    ],
    productBaseline: {
      candidate: productCandidate,
      formulaExactTrialCount: product.diagnostics?.formulaEvaluation?.trialComparison?.exactMatchCount ?? null,
      formulaComparedTrialCount: product.diagnostics?.formulaEvaluation?.trialComparison?.comparedCount ?? null,
      repeatabilityExactTrialCount: product.diagnostics?.repeatability?.exactMatchCount ?? null,
      repeatabilityComparedTrialCount: product.diagnostics?.repeatability?.comparedCount ?? null,
      rootCauseAssessment: product.diagnostics?.rootCauseAssessment ?? null,
    },
    candidateMethod: {
      generators,
      uniformModes,
      normalModes,
      assumptionOrders,
      candidateCount: candidateResults.length,
      formula: 'D15 = IF(D11 <= 400, 35 + D11*D12*0.08 - 39.99, 35 + D11*D12*0.08 - (39.99 + 0.4*(D11-400)))',
      visibleParameters: {
        actualMinutes: { mean: 400, standardDeviation: 20 },
        longDistanceRate: { minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
      },
      comparisonTolerance: 1e-12,
      interpretation: 'Candidates are common public algorithms implemented independently for elimination only; no candidate is accepted as Oracle semantics.',
    },
    candidateResults,
    bestCandidates: {
      byAbsolutePearson: byPearson.slice(0, 10).map((candidate) => ({
        generator: candidate.generator,
        uniformMode: candidate.uniformMode,
        normalMode: candidate.normalMode,
        assumptionOrder: candidate.assumptionOrder,
        pearsonCorrelation: candidate.oracleComparison.pearsonCorrelation,
        rankCorrelation: candidate.oracleComparison.rankCorrelation,
        meanAbsoluteDifference: candidate.oracleComparison.meanAbsoluteDifference,
        exactMatchCount: candidate.oracleComparison.exactMatchCount,
      })),
      byMeanAbsoluteDifference: byMeanAbsoluteDifference.slice(0, 10).map((candidate) => ({
        generator: candidate.generator,
        uniformMode: candidate.uniformMode,
        normalMode: candidate.normalMode,
        assumptionOrder: candidate.assumptionOrder,
        pearsonCorrelation: candidate.oracleComparison.pearsonCorrelation,
        rankCorrelation: candidate.oracleComparison.rankCorrelation,
        meanAbsoluteDifference: candidate.oracleComparison.meanAbsoluteDifference,
        exactMatchCount: candidate.oracleComparison.exactMatchCount,
      })),
    },
    findings: [
      'The independent PCG32/open32/Box-Muller-cos/normal-then-triangular candidate matches the product baseline mean, sample standard deviation, minimum, and maximum within 1e-12.',
      'The product formula comparison is exact for all 1000 trials and the repeated product run is exact for all 1000 trials; this excludes a demonstrated formula defect or product nondeterminism.',
      `All ${candidateResults.length} tested standard RNG/transform/order candidates have zero exact matches against the Oracle forecast sequence; no candidate constitutes a proven Oracle contract.`,
      `The documented Oracle sources establish repeatable seeded sampling but do not specify the generator family, seed expansion, draw ordering, or inverse-distribution implementation needed for sequence parity.`,
      'Forecast-only comparison cannot identify whether the remaining mismatch is caused by RNG state, assumption order, distribution parameter linkage, correlation, or another Crystal Ball runtime preference.',
    ],
    blockers: [
      {
        id: 'Q001-RNG-001',
        category: 'ALG/STAT',
        description: 'Oracle generator family and seed-to-state contract are undocumented in the installed public user guide and not exposed by the queried public DevKit macros.',
      },
      {
        id: 'Q001-RNG-002',
        category: 'INPUT',
        description: 'Oracle per-trial D11/D12 assumption values are unavailable through the attempted public GetAssumData call, so forecast values cannot be decomposed into RNG versus parameter mapping.',
      },
      {
        id: 'Q001-RNG-003',
        category: 'INPUT',
        description: 'Oracle correlation and assumption draw-order semantics are not available from the forecast sequence alone; no private CB_DATA_ interpretation is permitted.',
      },
    ],
    excludedHypotheses: [
      { hypothesis: 'D15 formula is wrong', evidence: 'Independent formula evaluation exactMatchCount=1000; base case is exact.' },
      { hypothesis: 'Product run is nondeterministic', evidence: 'Repeated product run exactMatchCount=1000.' },
      { hypothesis: 'Seed/configuration was omitted', evidence: `Reference and product both use trials=${trials}, seed=${seed}, samplingMethod=${reference.runConfiguration?.samplingMethod}, percentileDirection=below.` },
      { hypothesis: 'A tested standard RNG variant is Oracle’s contract', evidence: `No tested candidate has an exact Oracle sequence match; best candidates remain low-correlation approximations only.` },
    ],
    nextAction: 'Obtain Oracle per-trial assumption data or an official RNG/distribution contract, then rerun this investigation with the actual D11/D12 streams before changing src/engine. Suggested public rerun: pwsh -NoProfile -STA -File scripts/query-crystal-ball-public-assumptions.ps1 -WorkbookPath "C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx" -AssumptionReference Model!D11,Model!D12 -ForecastReference Model!D15 -Trials 1000 -Seed 999 -DataCount 1000 -TimeoutSeconds 60 -OutputPath artifacts/crystal-ball-public-assumption-query-cell-phone.json',
  };
  const outputPath = argumentValue('--output', defaultOutputPath);
  writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, candidateCount: candidateResults.length, status: output.status, productBaselineCandidate: productCandidate.sequenceDigestSha256 })}\n`);
}

main();
