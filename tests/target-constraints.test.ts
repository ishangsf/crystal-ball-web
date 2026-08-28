import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type ProductComparisonArtifact = {
  status: string;
  differenceCategory: string | null;
  input: {
    seed: number;
    trials: number;
  };
  productRun: {
    runId: string;
    modelHash: string;
    completedTrials: number;
    calculationErrors: number;
  };
  diagnostics: {
    oracleSequence: {
      comparedCount: number;
      exactMatchCount: number;
      firstMismatch: { index: number } | null;
    };
  };
};

type RngInvestigationArtifact = {
  status: string;
  scope: {
    macrosExecuted: boolean;
    workbookWritten: boolean;
    privateOraclePayloadRead: boolean;
    privateOraclePayloadInterpreted: boolean;
  };
  productBaseline: {
    candidate: {
      productBaselineComparison: { allComparedFieldsWithinTolerance: boolean };
      oracleComparison: { comparedCount: number; exactMatchCount: number };
    };
    formulaExactTrialCount: number;
    formulaComparedTrialCount: number;
    repeatabilityExactTrialCount: number;
    repeatabilityComparedTrialCount: number;
  };
  candidateMethod: { candidateCount: number };
};

const constraintsPath = fileURLToPath(new URL('../docs/TARGET_CONSTRAINTS.md', import.meta.url));
const comparisonPath = fileURLToPath(new URL('../artifacts/product-cell-phone-comparison.json', import.meta.url));
const constraintsAvailable = existsSync(constraintsPath);
const comparisonAvailable = existsSync(comparisonPath);
const rngInvestigationPath = fileURLToPath(new URL('../artifacts/cell-phone-rng-investigation.json', import.meta.url));
const rngInvestigationAvailable = existsSync(rngInvestigationPath);

describe('目标限制与真实运行证据', () => {
  it.skipIf(!constraintsAvailable)('目标限制锁定启动计算后的真实算法与图形主线', () => {
    const constraints = readFileSync(constraintsPath, 'utf8');

    expect(constraints).toContain('P0 先行');
    expect(constraints).toContain('启动计算');
    expect(constraints).toContain('真实抽样、公式重算、统计汇总和分析算法');
    expect(constraints).toContain('图形渲染');
    expect(constraints).toMatch(/至少一个 `CAL`、`ANA` 或 `GFX` 条目/);
    expect(constraints).toContain('真实运行生成的 `SimulationResult` 驱动');
    expect(constraints).toContain('禁止静态演示数据、伪造成功、上一次运行缓存');
    expect(constraints).toContain('未通过即阻断');
    expect(constraints).toContain('阶段状态保持“进行中”');
    expect(constraints).toContain('一个核心对标任务完成后，必须立即进入下一项未完成的核心对标任务');
  });

  it.skipIf(!comparisonAvailable)('Cell Phone artifact 保留真实运行差异与谱系证据', () => {
    const artifact = JSON.parse(readFileSync(comparisonPath, 'utf8')) as ProductComparisonArtifact;
    const sequence = artifact.diagnostics.oracleSequence;

    expect(artifact.status).toBe('有差异');
    expect(artifact.differenceCategory).toBe('ALG/STAT');
    expect(sequence.comparedCount).toBe(1000);
    expect(sequence.exactMatchCount).toBe(0);
    expect(sequence.firstMismatch).toBeTruthy();
    expect(sequence.firstMismatch?.index).toBe(0);
    expect(artifact.productRun.runId).toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(artifact.productRun.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(artifact.input.seed).toBe(999);
    expect(artifact.input.trials).toBe(1000);
    expect(artifact.productRun.completedTrials).toBe(1000);
    expect(artifact.productRun.calculationErrors).toBe(0);
  });

  it.skipIf(!rngInvestigationAvailable)('Cell Phone RNG 调查保留阻塞边界与只读安全证据', () => {
    const artifact = JSON.parse(readFileSync(rngInvestigationPath, 'utf8')) as RngInvestigationArtifact;
    const baseline = artifact.productBaseline;
    const oracle = baseline.candidate.oracleComparison;

    expect(artifact.status).toBe('blocked');
    expect(artifact.candidateMethod.candidateCount).toBe(90);
    expect(baseline.candidate.productBaselineComparison.allComparedFieldsWithinTolerance).toBe(true);
    expect(baseline.formulaExactTrialCount).toBe(1000);
    expect(baseline.formulaComparedTrialCount).toBe(1000);
    expect(baseline.repeatabilityExactTrialCount).toBe(1000);
    expect(baseline.repeatabilityComparedTrialCount).toBe(1000);
    expect(oracle.comparedCount).toBe(1000);
    expect(oracle.exactMatchCount).toBe(0);
    expect(artifact.scope.macrosExecuted).toBe(false);
    expect(artifact.scope.workbookWritten).toBe(false);
    expect(artifact.scope.privateOraclePayloadRead).toBe(false);
    expect(artifact.scope.privateOraclePayloadInterpreted).toBe(false);
  });
});
