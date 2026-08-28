import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDisplayHistogram } from '../src/engine/statistics';

const root = resolve(import.meta.dirname, '..');
const replayPath = resolve(root, 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json');
const inputPath = resolve(root, 'artifacts/loan-process-public-trial-input-evidence.json');
const goldenPath = resolve(root, 'artifacts/loan-process-oracle-chart-golden.json');
const baselinePath = resolve(root, 'artifacts/crystal-ball-loan-process-graphical-reference-a.json');
const outputPath = resolve(root, 'artifacts/loan-process-oracle-sequence-renderer-conformance.json');
const expectedInputSha = 'C5C2CB06FC50657E16AE7E8548A0EB32C56495F0E511DDF33A9DF4DFF80268B6';
const expectedGoldenSha = '64F06B6CF8A39A00631FF14C5B4BF2B82DF67CA76A802BE811227D6B9EFACC6F';
const expectedWorkbookSha = '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19';
const expectedEvidenceId = 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW';
const forecastReference = 'Model!C26';
const chartViews = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline'] as const;
const candidates = [{ standardDeviations: 2.8, includeMaximum: true }, { standardDeviations: 2.8, includeMaximum: false }] as const;
const expectedReplay = {
  runId: 'run-76e88a028c012f9c-0002',
  modelHash: 'fnv1a64:40d98fa5d1774264',
  resultVersion: '1.1.0',
  completedTrials: 1000,
  forecastSequenceSha256: '5C4141F1FC238D5E010271529D1498BFE4E785D40E94DB74EB12F2418622F0AC',
} as const;

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function binarySequenceSha256(values: readonly number[]): string {
  const encoded = values.map((value) => {
    requireCondition(Number.isFinite(value), 'Loan replay Forecast 序列必须为有限数值。');
    const bytes = new ArrayBuffer(8);
    const view = new DataView(bytes);
    view.setFloat64(0, value, false);
    return view.getBigUint64(0, false).toString(16).padStart(16, '0');
  }).join('\n') + '\n';
  return createHash('sha256').update(encoded).digest('hex').toUpperCase();
}

function withinTolerance(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= 1e-12;
}

type Baseline = {
  status: string;
  evidenceId: string;
  capturedAt: string;
  source: { workbookSha256: string };
  forecast: { reference: string };
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: {
    displayedRangeExtraction: { rows: Array<{ rowOffset: number; values: unknown[] }> };
  };
};

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline;
const replay = JSON.parse(readFileSync(replayPath, 'utf8')) as { results?: { simulation?: { runId?: string; modelHash?: string; resultVersion?: string; completedTrials?: number; forecasts?: Record<string, { values?: number[] }> } } };
const values: number[] = baseline.forecasts[forecastReference]?.trialValues;
const oracleExtraction = baseline.graphicalAnalysis.displayedRangeExtraction;
const oracleBins = oracleExtraction.rows.slice(32, 82).map((row: { values: unknown[] }) => ({
  minimum: Number(row.values[1]),
  maximum: Number(row.values[2]),
  count: Number(row.values[3]),
}));

requireCondition(values?.length === 1000 && values.every(Number.isFinite), 'Loan C26 Oracle 逐试验序列必须为 1000 条有限值。');
requireCondition(oracleBins.length === 50 && oracleBins.every((bin: { minimum: number; maximum: number; count: number }) => Number.isFinite(bin.minimum) && Number.isFinite(bin.maximum) && Number.isInteger(bin.count) && bin.count >= 0), 'Loan displayed-range 必须包含 50 个有效分箱。');
const replaySimulation = replay.results?.simulation;
const replayForecast = replaySimulation?.forecasts?.['loan-process-forecast-Model-C26'];
requireCondition(replaySimulation?.runId === expectedReplay.runId && replaySimulation.modelHash === expectedReplay.modelHash
  && replaySimulation.resultVersion === expectedReplay.resultVersion && replaySimulation.completedTrials === expectedReplay.completedTrials
  && replayForecast?.values?.length === expectedReplay.completedTrials
  && binarySequenceSha256(replayForecast.values) === expectedReplay.forecastSequenceSha256, 'Loan replay 稳定语义或 Forecast binary64 SHA 不符合合同。');

function compareCandidate(candidate: typeof candidates[number]) {
  const display = buildDisplayHistogram(values, 50, candidate.standardDeviations, candidate.includeMaximum);
  const bins = display.bins.map((bin, index) => {
    const oracle = oracleBins[index]!;
    return {
      index,
      count: bin.count,
      oracleCount: oracle.count,
      countExact: bin.count === oracle.count,
      minimumWithinTolerance: withinTolerance(bin.minimum, oracle.minimum),
      maximumWithinTolerance: withinTolerance(bin.maximum, oracle.maximum),
    };
  });
  const countsExact = bins.length === 50 && bins.every((bin) => bin.countExact);
  const boundariesExact = bins.length === 50 && bins.every((bin) => bin.minimumWithinTolerance && bin.maximumWithinTolerance);
  return {
    ...candidate,
    status: countsExact && boundariesExact && display.displayedCount === 997 && display.belowRangeCount === 1 && display.aboveRangeCount === 2 ? 'matched' : 'different',
    displayedCount: display.displayedCount,
    belowRangeCount: display.belowRangeCount,
    aboveRangeCount: display.aboveRangeCount,
    totalCount: display.totalCount,
    binCount: display.bins.length,
    countsExact,
    boundariesExact,
    bins,
  };
}

const strategyComparisons = candidates.map(compareCandidate);
requireCondition(strategyComparisons.every((candidate) => candidate.status === 'matched'), 'Loan 2.8σ 候选无法逐箱复现公开 displayed-range。');
const matchingCandidates = strategyComparisons.map((candidate) => candidate.includeMaximum);
const fullValuesCount = values.length;
const inputSha256 = sha256(inputPath);
const goldenSha256 = sha256(goldenPath);
requireCondition(inputSha256 === expectedInputSha && goldenSha256 === expectedGoldenSha, 'Loan renderer 输入证据 SHA 不符合已绑定合同。');
requireCondition(baseline.status === 'completed' && baseline.evidenceId === expectedEvidenceId && baseline.source.workbookSha256 === expectedWorkbookSha && baseline.forecast.reference === forecastReference, 'Loan renderer baseline 来源绑定失败。');

const artifact = {
  schemaVersion: '1.0.0',
  evidenceType: 'loan-process-oracle-same-sequence-renderer-conformance',
  status: 'blocked-chart-endpoint-policy-unresolved',
  generatedAt: baseline.capturedAt,
  sources: {
    replay: {
      path: replayPath,
      runId: replaySimulation!.runId!,
      modelHash: replaySimulation!.modelHash!,
      resultVersion: replaySimulation!.resultVersion!,
      forecastSequenceSha256: expectedReplay.forecastSequenceSha256,
      completedTrials: replaySimulation!.completedTrials!,
    },
    publicInputEvidence: { path: inputPath, sha256: inputSha256 },
    stableOracleChartGolden: { path: goldenPath, sha256: goldenSha256 },
    baseline: { path: baselinePath, evidenceId: baseline.evidenceId },
    workbookSha256: expectedWorkbookSha,
    forecastReference,
  },
  replayContract: {
    executionMode: 'external-sequence-renderer-audit',
    trials: 1000,
    seed: 999,
    samplingMethod: 'monte-carlo',
    useSameRandomNumbers: true,
    percentileDirection: 'below',
    bins: 50,
    selectedStandardDeviations: 2.8,
    includeMaximumIdentifiability: 'indistinguishable-no-sample-at-upper-boundary',
    matchingCandidates,
    oracleChartContractReady: false,
  },
  oracleDisplayedRange: { displayedCount: 997, belowRangeCount: 1, aboveRangeCount: 2, totalCount: fullValuesCount },
  candidates: strategyComparisons,
  goldenViews: { names: [...chartViews], stableContentEqual: true },
  acceptance: {
    exactExternalSequenceBound: true,
    oracleBinsMatched: true,
    endpointPolicyResolved: false,
    productPixelComparisonStatus: 'blocked-chart-endpoint-policy-unresolved',
    browserRgbaPixelParityProven: false,
    autonomousRngParityProven: false,
  },
  runtimeDependency: { oracleRequiredByProduction: false, oracleRequiredToReplayCommittedEvidence: false, oracleRequiredToRegenerateEvidence: true },
  diagnostics: [
    'Loan A/B 公开序列与稳定内容黄金均已绑定；本 artifact 仅审计 external-sequence 渲染。',
    '2.8σ includeMaximum=true/false 均复现 displayed=997、below=1、above=2 与 50 箱，因此 indistinguishable-no-sample-at-upper-boundary。',
    'Oracle chart endpoint policy 尚未由该序列识别；产品像素比较保持 blocked，不宣称 Oracle chart contract 或 parity。',
  ],
};
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: artifact.status, outputPath, matchingCandidates, displayed: artifact.oracleDisplayedRange }, null, 2));
