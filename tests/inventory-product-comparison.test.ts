import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const artifactPath = 'artifacts/inventory-product-comparison.json';
const builderPath = 'scripts/compare-inventory-product.ts';
const artifactSha = '1D56AB2B5AE464C656228F32F1A5128A8F7E56C14501515E63CECDB722A6C816';
const workbookSha = '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83';

function load() { return JSON.parse(readFileSync(artifactPath, 'utf8')) as any; }
function sha256(value: Uint8Array | string) { return createHash('sha256').update(value).digest('hex').toUpperCase(); }

function audit(candidate: any) {
  const run = candidate.productRun;
  if (candidate.status !== '有差异' || candidate.differenceCategory !== 'RNG'
    || JSON.stringify(candidate.differenceCategories) !== JSON.stringify(['RNG', 'CORR'])) throw new Error('差异状态不得升级。');
  if (candidate.oracleReference.workbookSha256 !== workbookSha || candidate.oracleReference.forecastReference !== 'Model!P6') throw new Error('来源谱系不一致。');
  if (run.status !== 'completed' || !/^run-[0-9a-f]{16}-\d{4}$/.test(run.runId)
    || !/^run-[0-9a-f]{16}-\d{4}$/.test(run.repeatRunId) || run.runId === run.repeatRunId
    || !/^fnv1a64:[0-9a-f]{16}$/.test(run.modelHash) || run.resultVersion !== '1.1.0' || run.engineVersion !== '0.2.0') throw new Error('自主运行谱系不完整。');
  if (run.requestedTrials !== 1000 || run.completedTrials !== 1000 || run.calculationErrors !== 0
    || run.seed !== 999 || run.samplingMethod !== 'monte-carlo' || !run.useSameRandomNumbers || run.percentileDirection !== 'below') throw new Error('运行配置不一致。');
  if (!Array.isArray(run.trialIndexes) || run.trialIndexes.length !== 1000 || run.trialIndexes.some((value: unknown, index: number) => value !== index)) throw new Error('trialIndexes 必须完整且连续。');
  for (const values of [run.trialValues, run.forecastSequence]) {
    if (!Array.isArray(values) || values.length !== 1000 || values.some((value: unknown) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error('P6 序列必须完整且有限。');
  }
  const assumptions = Object.values(run.assumptionSequences ?? {});
  if (assumptions.length !== 52 || assumptions.some((values) => !Array.isArray(values) || values.length !== 1000
    || values.some((value) => typeof value !== 'number' || !Number.isFinite(value)))) throw new Error('假设序列必须是 52×1000 有限值。');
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

describe('Inventory System 自主产品对比门禁', () => {
  it('绑定 artifact/source SHA 与完整自主 A/B 谱系', () => {
    const evidence = load();
    expect(sha256(readFileSync(artifactPath))).toBe(artifactSha);
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'inventory-product-binding-comparison', status: '有差异', differenceCategory: 'RNG', differenceCategories: ['RNG', 'CORR'],
      oracleReference: { workbookSha256: workbookSha, forecastReference: 'Model!P6', trials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      productRun: { status: 'completed', runId: 'run-b83bc0ddd4da6b22-0003', repeatRunId: 'run-b83bbbddd4da62a3-0004', modelHash: 'fnv1a64:f167d2d41d2ba0de', resultVersion: '1.1.0', engineVersion: '0.2.0', completedTrials: 1000, calculationErrors: 0 },
    });
    expect(audit(evidence)).toBe(true);
    expect(evidence.productRun.privateDataPolicy).toMatch(/不读取|不解释/);
  });

  it('公式 exact 与自主 RNG 差异分层，不得误报 Oracle parity', () => {
    const evidence = load();
    expect(evidence.contracts).toMatchObject({
      visibleFormulaReplay: { status: 'ready', exactMatchCount: 1000, replayedTrialCount: 1000, sequenceSha256: 'EDC90F8EF01B0FEE895A950F511CADDCC8DB6B68AE05D0667A06CB873B06D104' },
      inputCaptureRepeat: { exact: true, objectIs: true, jointSha256: '61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D' },
      correlation: { status: 'unresolved', coefficientParity: false },
      autonomousRng: { status: 'independent-product-baseline', oracleParity: false, oracleRuntimeDependency: false },
    });
    expect(evidence.differences.sequence).toMatchObject({ exactMatchCount: 0, differentCount: 1000, maximumAbsoluteDifference: 21378.799999999992, maximumUlpDistance: '6367739128892620' });
    expect(evidence.diagnostics.join('\n')).toMatch(/52 个 Model!G11:G62.*Poisson=2.*λ=100/);
    expect(evidence.diagnostics.join('\n')).toMatch(/H\/J\/L.*不作为分布参数/);
    expect(evidence.diagnostics.join('\n')).not.toMatch(/升序归约为三角参数/);
    expect(evidence.diagnostics.join('\n')).toMatch(/未注入 Oracle Trial Values/);
    expect(evidence.diagnostics.join('\n')).toMatch(/不将公开公式 exact 误报/);
  });

  it('谱系、序列和 parity 篡改全部 fail closed', () => {
    const original = load();
    const cases: Array<[any, RegExp]> = [];
    const missingLineage = structuredClone(original); missingLineage.productRun.runId = null; cases.push([missingLineage, /谱系/]);
    const indexes = structuredClone(original); indexes.productRun.trialIndexes[7] = 6; cases.push([indexes, /trialIndexes/]);
    const shortSequence = structuredClone(original); shortSequence.productRun.assumptionSequences[Object.keys(shortSequence.productRun.assumptionSequences)[0]].pop(); cases.push([shortSequence, /52×1000/]);
    const nonfinite = structuredClone(original); nonfinite.productRun.forecastSequence[0] = Number.NaN; cases.push([nonfinite, /P6/]);
    const external = structuredClone(original); external.productRun.executionMode = 'external-sequence'; cases.push([external, /external-sequence/]);
    const promoted = structuredClone(original); promoted.status = '已通过'; cases.push([promoted, /差异状态/]);
    const parity = structuredClone(original); parity.contracts.autonomousRng.oracleParity = true; cases.push([parity, /parity/i]);
    const dependency = structuredClone(original); dependency.contracts.autonomousRng.oracleRuntimeDependency = true; cases.push([dependency, /parity/i]);
    for (const [candidate, message] of cases) expect(() => audit(candidate)).toThrow(message);
  });

  it('builder 两次运行自主引擎，不注入 Oracle 序列', () => {
    const source = readFileSync(builderPath, 'utf8');
    expect(source.match(/runSimulation\(runtime, TRIALS, SEED, 'monte-carlo', undefined, 'below', true\)/g)).toHaveLength(2);
    expect(source).not.toMatch(/oracleTrialValues\s*:\s*product|executionMode\s*:\s*['"]external-sequence/i);
    expect(source).toMatch(/distributionContract\.status === 'confirmed-public-poisson-type-visible-lambda-by-percentiles'/);
    expect(source).toMatch(/distributionComparisons\.length === 52/);
    expect(source).toMatch(/definition\.type === 'poisson' && definition\.lambda === 100/);
    expect(source).toMatch(/distributions\[id\] = \{ type: 'poisson', lambda: 100 \}/);
    expect(source).not.toMatch(/bounds.*\.sort|type:\s*'triangular'.*minimum.*likeliest.*maximum/);
    expect(source).toMatch(/oracleRuntimeDependency\s*:\s*false/);
  });
});
