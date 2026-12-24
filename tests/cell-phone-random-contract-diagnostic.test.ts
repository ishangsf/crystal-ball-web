import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const scriptPath = resolve(repositoryRoot, 'scripts/build-cell-phone-input-contract-evidence.ts');
const tsxCliPath = resolve(repositoryRoot, 'node_modules/tsx/dist/cli.mjs');
const outputDir = mkdtempSync(resolve(tmpdir(), 'cbw-test-'));
const outputPath = resolve(outputDir, 'result.json');
afterAll(() => { unlinkSync(outputPath); rmdirSync(outputDir); });

type Diagnostic = {
  schemaVersion: string;
  status: string;
  scope: { privateOraclePayloadRead: boolean; privateOraclePayloadInterpreted: boolean };
  publicEvidenceCapability: {
    getForeData: { repositoryCaptureUsesPublicMacro: boolean; artifactEmbedsMacroName: boolean; trialCount: number; sequenceDigestSha256: string };
    getAssumPercent: { d11DefinitionMatched: boolean; d12DefinitionMatched: boolean; matchedOrSentinelCount: number };
  };
  sequenceLocalization: {
    oracleForecast: { digestSha256: string };
    productForecast: { digestSha256: string };
    comparisons: {
      productFormulaReplayExactTrials: number;
      productRepeatabilityExactTrials: number;
      oracleSequenceExactTrials: number;
      outputDistributionCompatibleAt95: boolean;
    };
    unresolvedCauses: string[];
    conclusion: string;
  };
  blockers: Array<{ id: string }>;
};

let diagnostic: Diagnostic;

beforeAll(() => {
  execFileSync(process.execPath, [tsxCliPath, scriptPath, '--output', outputPath], { cwd: repositoryRoot, stdio: 'pipe' });
  diagnostic = JSON.parse(readFileSync(outputPath, 'utf8')) as Diagnostic;
});

describe('Q-001 Cell Phone 公开随机流合同诊断', () => {
  it('区分 GetForeData 预测流与 GetAssumPercent 边际定义的证据能力', () => {
    expect(diagnostic.schemaVersion).toBe('1.1.0');
    expect(diagnostic.status).toBe('blocked');
    expect(diagnostic.publicEvidenceCapability.getForeData).toMatchObject({
      repositoryCaptureUsesPublicMacro: true,
      artifactEmbedsMacroName: false,
      trialCount: 1000,
    });
    expect(diagnostic.publicEvidenceCapability.getForeData.sequenceDigestSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(diagnostic.publicEvidenceCapability.getAssumPercent).toMatchObject({
      d11DefinitionMatched: true,
      d12DefinitionMatched: true,
      matchedOrSentinelCount: 22,
    });
  });

  it('只排除有证据的原因，并保留 Oracle 逐试验输入缺口', () => {
    expect(diagnostic.sequenceLocalization.comparisons).toMatchObject({
      productFormulaReplayExactTrials: 1000,
      productRepeatabilityExactTrials: 1000,
      oracleSequenceExactTrials: 0,
      outputDistributionCompatibleAt95: true,
    });
    expect(diagnostic.sequenceLocalization.oracleForecast.digestSha256)
      .not.toBe(diagnostic.sequenceLocalization.productForecast.digestSha256);
    expect(diagnostic.sequenceLocalization.unresolvedCauses).toHaveLength(4);
    expect(diagnostic.sequenceLocalization.conclusion).toContain('无法在该边界内唯一归因');
    expect(diagnostic.blockers.map((item) => item.id)).toContain('Q001-INPUT-001');
    expect(diagnostic.blockers.map((item) => item.id)).toContain('Q001-PROV-001');
  });

  it('诊断明确未读取或解释 Oracle 私有载荷', () => {
    expect(diagnostic.scope.privateOraclePayloadRead).toBe(false);
    expect(diagnostic.scope.privateOraclePayloadInterpreted).toBe(false);
  });
});
