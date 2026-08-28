import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDisplayHistogram } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const BUILDER = 'scripts/build-loan-process-oracle-sequence-renderer-conformance.ts';
const OUTPUT = 'artifacts/loan-process-oracle-sequence-renderer-conformance.json';
const REPLAY = 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json';
const INPUT = 'artifacts/loan-process-public-trial-input-evidence.json';
const GOLDEN = 'artifacts/loan-process-oracle-chart-golden.json';
const BASELINE = 'artifacts/crystal-ball-loan-process-graphical-reference-a.json';
const EXPECTED = {
  inputSha256: 'C5C2CB06FC50657E16AE7E8548A0EB32C56495F0E511DDF33A9DF4DFF80268B6',
  goldenSha256: '64F06B6CF8A39A00631FF14C5B4BF2B82DF67CA76A802BE811227D6B9EFACC6F',
  sourceSha256: '6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19',
  evidenceId: 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW',
  runId: 'run-76e88a028c012f9c-0002',
  modelHash: 'fnv1a64:40d98fa5d1774264',
  resultVersion: '1.1.0',
  forecastSequenceSha256: '5C4141F1FC238D5E010271529D1498BFE4E785D40E94DB74EB12F2418622F0AC',
} as const;

type OracleRow = { values: Array<number | string | null> };
type Baseline = {
  status: string;
  evidenceId: string;
  source: { workbookSha256: string };
  forecast: { reference: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: string };
  forecasts: Record<string, { trialValues: number[] }>;
  graphicalAnalysis: {
    chartBins: number;
    displayedRangeExtraction: { frequencyTotal: number; rows: OracleRow[] };
    fullRangeExtraction: { frequencyTotal: number; rows: OracleRow[] };
  };
};

type Candidate = {
  standardDeviations: number;
  includeMaximum: boolean;
  status: string;
  displayedCount: number;
  belowRangeCount: number;
  aboveRangeCount: number;
  binCount: number;
  countsExact: boolean;
  boundariesExact: boolean;
};

type Conformance = {
  status: string;
  sources: {
    replay: { path: string; runId: string; modelHash: string; resultVersion: string; forecastSequenceSha256: string; completedTrials: number; sha256?: never };
    publicInputEvidence: { path: string; sha256: string };
    stableOracleChartGolden: { path: string; sha256: string };
    baseline: { path: string; evidenceId: string };
    workbookSha256: string;
    forecastReference: string;
  };
  replayContract: {
    executionMode: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: string;
    bins: number;
    selectedStandardDeviations: number;
    includeMaximumIdentifiability: string;
    matchingCandidates: boolean[];
    oracleChartContractReady: boolean;
  };
  oracleDisplayedRange: { displayedCount: number; belowRangeCount: number; aboveRangeCount: number; totalCount: number };
  candidates: Candidate[];
  goldenViews: { names: string[]; stableContentEqual: boolean };
  acceptance: {
    exactExternalSequenceBound: boolean;
    oracleBinsMatched: boolean;
    endpointPolicyResolved: boolean;
    productPixelComparisonStatus: string;
    browserRgbaPixelParityProven: boolean;
    autonomousRngParityProven: boolean;
  };
  runtimeDependency: { oracleRequiredByProduction: boolean; oracleRequiredToReplayCommittedEvidence: boolean; oracleRequiredToRegenerateEvidence: boolean };
};

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Baseline;
const values = baseline.forecasts['Model!C26']!.trialValues;
const displayedBins = baseline.graphicalAnalysis.displayedRangeExtraction.rows.slice(32, 82);

function auditCandidate(includeMaximum: boolean) {
  const display = buildDisplayHistogram(values, 50, 2.8, includeMaximum);
  const countsExact = display.bins.every((bin, index) => bin.count === displayedBins[index]?.values[3]);
  const boundariesExact = display.bins.every((bin, index) => Math.abs(bin.minimum - Number(displayedBins[index]?.values[1])) <= 1e-12
    && Math.abs(bin.maximum - Number(displayedBins[index]?.values[2])) <= 1e-12);
  return { display, countsExact, boundariesExact };
}

function auditConformance(value: Conformance): void {
  const matching = value.candidates.filter((candidate) => candidate.status === 'matched');
  if (value.status !== 'blocked-chart-endpoint-policy-unresolved'
    || Object.prototype.hasOwnProperty.call(value.sources.replay, 'sha256')
    || value.sources.replay.path.length === 0 || value.sources.replay.runId !== EXPECTED.runId
    || value.sources.replay.modelHash !== EXPECTED.modelHash || value.sources.replay.resultVersion !== EXPECTED.resultVersion
    || value.sources.replay.forecastSequenceSha256 !== EXPECTED.forecastSequenceSha256 || value.sources.replay.completedTrials !== 1000
    || value.sources.publicInputEvidence.sha256 !== EXPECTED.inputSha256 || value.sources.publicInputEvidence.sha256 !== sha256(value.sources.publicInputEvidence.path)
    || value.sources.stableOracleChartGolden.sha256 !== EXPECTED.goldenSha256 || value.sources.stableOracleChartGolden.sha256 !== sha256(value.sources.stableOracleChartGolden.path)
    || value.sources.baseline.evidenceId !== EXPECTED.evidenceId || value.sources.workbookSha256 !== EXPECTED.sourceSha256
    || value.sources.forecastReference !== 'Model!C26'
    || JSON.stringify(value.replayContract) !== JSON.stringify({ executionMode: 'external-sequence-renderer-audit', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', bins: 50, selectedStandardDeviations: 2.8, includeMaximumIdentifiability: 'indistinguishable-no-sample-at-upper-boundary', matchingCandidates: [true, false], oracleChartContractReady: false })
    || JSON.stringify(value.oracleDisplayedRange) !== JSON.stringify({ displayedCount: 997, belowRangeCount: 1, aboveRangeCount: 2, totalCount: 1000 })
    || value.candidates.length !== 2 || matching.length !== 2
    || matching.some((candidate) => candidate.standardDeviations !== 2.8 || candidate.displayedCount !== 997
      || candidate.belowRangeCount !== 1 || candidate.aboveRangeCount !== 2 || candidate.binCount !== 50
      || !candidate.countsExact || !candidate.boundariesExact)
    || matching.map(({ includeMaximum }) => includeMaximum).join('|') !== 'true|false'
    || value.goldenViews.names.join('|') !== 'frequency-column|frequency-area|frequency-outline|cumulative-outline|reverse-cumulative-outline'
    || !value.goldenViews.stableContentEqual || !value.acceptance.exactExternalSequenceBound || !value.acceptance.oracleBinsMatched
    || value.acceptance.endpointPolicyResolved || value.acceptance.productPixelComparisonStatus !== 'blocked-chart-endpoint-policy-unresolved'
    || value.acceptance.browserRgbaPixelParityProven || value.acceptance.autonomousRngParityProven
    || value.runtimeDependency.oracleRequiredByProduction || value.runtimeDependency.oracleRequiredToReplayCommittedEvidence
    || !value.runtimeDependency.oracleRequiredToRegenerateEvidence) {
    throw new Error('Loan renderer conformance 未诚实保持端点策略不可识别与非 parity 边界。');
  }
}

describe('Loan Process external-sequence renderer conformance', () => {
  it('要求独立 builder 与 blocked conformance artifact', () => {
    expect(existsSync(BUILDER), `${BUILDER} 尚未生成`).toBe(true);
    expect(existsSync(OUTPUT), `${OUTPUT} 尚未生成`).toBe(true);
  });

  it('2.8σ 的 includeMaximum true/false 都精确复现 997/1/2 与 Oracle 50箱', () => {
    expect(sha256(INPUT)).toBe(EXPECTED.inputSha256);
    expect(sha256(GOLDEN)).toBe(EXPECTED.goldenSha256);
    const replay = parseOpenModelDocument(readFileSync(REPLAY, 'utf8')).results.simulation!;
    const forecast = Object.values(replay.forecasts)[0]!;
    expect(replay).toMatchObject({ runId: EXPECTED.runId, modelHash: EXPECTED.modelHash, resultVersion: EXPECTED.resultVersion, completedTrials: 1000 });
    const encoded = forecast.values.map((value) => {
      const bytes = new ArrayBuffer(8);
      const view = new DataView(bytes);
      view.setFloat64(0, value, false);
      return view.getBigUint64(0, false).toString(16).padStart(16, '0');
    }).join('\n') + '\n';
    expect(createHash('sha256').update(encoded).digest('hex').toUpperCase()).toBe(EXPECTED.forecastSequenceSha256);
    expect(baseline).toMatchObject({ status: 'completed', evidenceId: EXPECTED.evidenceId, source: { workbookSha256: EXPECTED.sourceSha256 }, forecast: { reference: 'Model!C26' }, runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' }, graphicalAnalysis: { chartBins: 50, displayedRangeExtraction: { frequencyTotal: 997 }, fullRangeExtraction: { frequencyTotal: 1000 } } });
    expect(values).toHaveLength(1000);
    expect(displayedBins).toHaveLength(50);
    for (const includeMaximum of [true, false]) {
      const { display, countsExact, boundariesExact } = auditCandidate(includeMaximum);
      expect(display).toMatchObject({ totalCount: 1000, displayedCount: 997, belowRangeCount: 1, aboveRangeCount: 2 });
      expect(countsExact).toBe(true);
      expect(boundariesExact).toBe(true);
    }
  });

  it('replay 单向绑定 renderer 的 SHA，builder 不得就地写入或冒充已绑定 oracleChartContract', () => {
    const replay = parseOpenModelDocument(readFileSync(REPLAY, 'utf8'));
    expect(replay.results.simulation?.oracleChartContract).toBeUndefined();
    expect(replay.results.simulation?.chartCompatibility).toMatchObject({
      status: 'partial',
      reason: 'oracle-chart-endpoint-policy-unresolved',
      rendererEvidenceSha256: sha256(OUTPUT),
      automaticDisplay: { includeMaximumCandidates: [false, true], renderingFallback: true },
    });
    if (!existsSync(BUILDER)) return;
    const script = readFileSync(BUILDER, 'utf8');
    expect(script).not.toMatch(/writeFileSync\([^,]*(loan-process-oracle-external-sequence-replay|REPLAY)/i);
    expect(script).not.toMatch(/replay\s*:\s*\{[^}]*sha256/s);
    expect(script).not.toMatch(/oracleChartContractReady:\s*true|browserRgbaPixelParityProven:\s*true|autonomousRngParityProven:\s*true/);
    expect(script).toMatch(/indistinguishable-no-sample-at-upper-boundary/);
  });

  it('artifact 绑定三份输入 SHA，并以 endpoint unresolved 阻断产品像素比较与合同升级', () => {
    if (!existsSync(OUTPUT)) return;
    const artifact = JSON.parse(readFileSync(OUTPUT, 'utf8')) as Conformance;
    expect(() => auditConformance(artifact)).not.toThrow();
    const mutations: Array<(copy: Conformance) => void> = [
      (copy) => { copy.sources.replay.runId = 'run-tampered'; },
      (copy) => { copy.sources.replay.forecastSequenceSha256 = '0'.repeat(64); },
      (copy) => { copy.replayContract.matchingCandidates = [true]; },
      (copy) => { copy.replayContract.oracleChartContractReady = true; },
      (copy) => { copy.candidates[1]!.status = 'different'; },
      (copy) => { copy.acceptance.endpointPolicyResolved = true; },
      (copy) => { copy.acceptance.browserRgbaPixelParityProven = true; },
      (copy) => { copy.status = 'renderer-bin-parity-matched'; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(artifact);
      mutate(copy);
      expect(() => auditConformance(copy)).toThrow(/端点策略不可识别与非 parity/);
    }
  });
});
