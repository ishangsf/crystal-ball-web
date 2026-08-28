import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const artifactPath = 'artifacts/critical-path-product-comparison.json';
const builderPath = 'scripts/compare-critical-path-product.ts';
const artifactSha = 'B32D1A5ED72809CA87FB528E237C87BC1E85FF98C2C6F4EBBBEB02295A150159';
const workbookSha = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';

function sha256(bytes: Uint8Array | string) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function load() {
  return JSON.parse(readFileSync(artifactPath, 'utf8')) as any;
}

function audit(candidate: any) {
  const run = candidate.productRun;
  if (candidate.status !== '有差异' || candidate.differenceCategory !== 'RNG'
    || JSON.stringify(candidate.differenceCategories) !== JSON.stringify(['RNG', 'CORR'])) throw new Error('差异状态不得升级。');
  if (candidate.oracleReference.workbookSha256 !== workbookSha || candidate.oracleReference.forecastReference !== 'Model!U4') throw new Error('来源谱系不一致。');
  if (run.status !== 'completed' || !/^run-[0-9a-f]{16}-\d{4}$/.test(run.runId)
    || !/^run-[0-9a-f]{16}-\d{4}$/.test(run.repeatRunId) || run.runId === run.repeatRunId
    || !/^fnv1a64:[0-9a-f]{16}$/.test(run.modelHash) || run.resultVersion !== '1.1.0' || run.engineVersion !== '0.2.0') throw new Error('自主运行谱系不完整。');
  if (run.requestedTrials !== 1000 || run.completedTrials !== 1000 || run.calculationErrors !== 0
    || run.seed !== 999 || run.samplingMethod !== 'monte-carlo' || !run.useSameRandomNumbers || run.percentileDirection !== 'below') throw new Error('运行配置不一致。');
  if (!Array.isArray(run.trialIndexes) || run.trialIndexes.length !== 1000 || run.trialIndexes.some((value: unknown, index: number) => value !== index)) throw new Error('trialIndexes 必须完整且连续。');
  for (const values of [run.trialValues, run.forecastSequence]) {
    if (!Array.isArray(values) || values.length !== 1000 || values.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error('U4 序列必须完整且有限。');
  }
  const assumptions = Object.values(run.assumptionSequences ?? {});
  if (assumptions.length !== 20 || assumptions.some((values) => !Array.isArray(values) || values.length !== 1000
    || values.some((value) => typeof value !== 'number' || !Number.isFinite(value)))) throw new Error('假设序列必须是 20×1000 有限值。');
  if (!run.repeat.trialValuesIdentical || !run.repeat.assumptionSequencesIdentical
    || !run.repeat.statisticsIdentical || !run.repeat.percentilesIdentical) throw new Error('自主 A/B 必须逐值一致。');
  if (candidate.contracts.visibleFormulaReplay.status !== 'ready'
    || candidate.contracts.visibleFormulaReplay.exactMatchCount !== 1000
    || candidate.contracts.visibleFormulaReplay.replayedTrialCount !== 1000) throw new Error('可见公式重放必须 1000/1000 exact。');
  if (candidate.contracts.correlation.status !== 'unresolved' || candidate.contracts.correlation.coefficientParity
    || candidate.contracts.autonomousRng.status !== 'independent-product-baseline'
    || candidate.contracts.autonomousRng.oracleParity || candidate.contracts.autonomousRng.oracleRuntimeDependency) throw new Error('不得升级 correlation/RNG/Oracle parity。');
  if (/external-sequence/i.test(JSON.stringify(run))) throw new Error('自主运行不得冒充 external-sequence。');
  return true;
}

describe('Critical Path 自主产品对比门禁', () => {
  it('绑定 artifact SHA、Oracle 只读来源与完整自主 A/B 谱系', () => {
    const bytes = readFileSync(artifactPath);
    const evidence = load();
    expect(sha256(bytes)).toBe(artifactSha);
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'critical-path-product-binding-comparison', status: '有差异',
      differenceCategory: 'RNG', differenceCategories: ['RNG', 'CORR'],
      oracleReference: { workbookSha256: workbookSha, forecastReference: 'Model!U4', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      productRun: { status: 'completed', runId: 'run-82a881a3e6472b0b-0003', repeatRunId: 'run-82a886a3e647338a-0004', modelHash: 'fnv1a64:5fcb1e7cec9c4df0', resultVersion: '1.1.0', engineVersion: '0.2.0', completedTrials: 1000, calculationErrors: 0 },
    });
    expect(audit(evidence)).toBe(true);
    expect(evidence.productRun.privateDataPolicy).toMatch(/不读取|不解释/);
  });

  it('公式 exact 与自主 RNG 差异分层，不得误报 Oracle parity', () => {
    const evidence = load();
    expect(evidence.contracts).toEqual({
      visibleFormulaReplay: { status: 'ready', exactMatchCount: 1000, replayedTrialCount: 1000, sequenceSha256: '186B4FDE22278CED39918E5AEDF587FB2F7FC72ADCB4347B2D8C40E4F959249A' },
      correlation: { status: 'unresolved', coefficientParity: false },
      autonomousRng: { status: 'independent-product-baseline', oracleParity: false, oracleRuntimeDependency: false },
    });
    expect(evidence.differences.sequence).toMatchObject({ exactMatchCount: 521, differentCount: 479, maximumAbsoluteDifference: 1 });
    expect(evidence.differences.sequence.exactMatchCount + evidence.differences.sequence.differentCount).toBe(1000);
    expect(evidence.diagnostics.join('\n')).toMatch(/未注入 Oracle 假设序列/);
    expect(evidence.diagnostics.join('\n')).toMatch(/不将公开公式 exact 误报/);
  });

  it('谱系、序列和 parity 篡改全部 fail closed', () => {
    const original = load();
    const cases: Array<[any, RegExp]> = [];
    const missingLineage = structuredClone(original); missingLineage.productRun.runId = null; cases.push([missingLineage, /谱系/]);
    const indexes = structuredClone(original); indexes.productRun.trialIndexes[9] = 8; cases.push([indexes, /trialIndexes/]);
    const shortSequence = structuredClone(original); shortSequence.productRun.assumptionSequences[Object.keys(shortSequence.productRun.assumptionSequences)[0]].pop(); cases.push([shortSequence, /20×1000/]);
    const nonfinite = structuredClone(original); nonfinite.productRun.trialValues[0] = Number.POSITIVE_INFINITY; cases.push([nonfinite, /U4/]);
    const external = structuredClone(original); external.productRun.executionMode = 'external-sequence'; cases.push([external, /external-sequence/]);
    const promoted = structuredClone(original); promoted.status = '已通过'; cases.push([promoted, /差异状态/]);
    const parity = structuredClone(original); parity.contracts.autonomousRng.oracleParity = true; cases.push([parity, /parity/i]);
    const dependency = structuredClone(original); dependency.contracts.autonomousRng.oracleRuntimeDependency = true; cases.push([dependency, /parity/i]);
    for (const [candidate, message] of cases) expect(() => audit(candidate)).toThrow(message);
  });

  it('builder 保持自主运行，禁止 Oracle 序列注入和运行时依赖', () => {
    const source = readFileSync(builderPath, 'utf8');
    expect(source.match(/runSimulation\(runtime, TRIALS, SEED, 'monte-carlo', undefined, 'below', true\)/g)).toHaveLength(2);
    expect(source).not.toMatch(/oracleTrialValues\s*:\s*product|executionMode\s*:\s*['"]external-sequence/i);
    expect(source).toMatch(/!\/\^\(CB_\|CBCR_\)\/i\.test\(name\.name\)/);
    expect(source).toMatch(/oracleRuntimeDependency\s*:\s*false/);
  });
});
