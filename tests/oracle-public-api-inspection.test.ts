import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type PublicApiEvidence = {
  evidenceType: string;
  source: {
    reflectionOnly: boolean;
    workbookOpened: boolean;
    macrosExecuted: boolean;
    workbookWritten: boolean;
    privatePayloadRead: boolean;
  };
  assemblies: Record<string, { status: string }>;
  findings: Array<{ id: string; status: string }>;
  crossChecks: {
    privatePayloadInterpreted: boolean;
    values: Array<{ reference: string; observedTypeCode: string; expectedType: string; status: string }>;
  };
  conclusion: string;
};

const evidencePath = fileURLToPath(new URL('../artifacts/crystal-ball-public-api-inspection.json', import.meta.url));
const objectEvidencePath = fileURLToPath(new URL('../artifacts/crystal-ball-object-query-cell-phone-v2.json', import.meta.url));

describe('Oracle 公开 API 反射证据', () => {
  it.skipIf(!existsSync(evidencePath))('保持只读安全边界和公开接口缺口结论', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as PublicApiEvidence;
    const findings = Object.fromEntries(evidence.findings.map((finding) => [finding.id, finding.status]));

    expect(evidence.evidenceType).toBe('crystal-ball-public-api-reflection');
    expect(evidence.source.reflectionOnly).toBe(true);
    expect(evidence.source.workbookOpened).toBe(false);
    expect(evidence.source.macrosExecuted).toBe(false);
    expect(evidence.source.workbookWritten).toBe(false);
    expect(evidence.source.privatePayloadRead).toBe(false);
    expect(Object.values(evidence.assemblies).every((assembly) => assembly.status === 'loaded')).toBe(true);
    expect(findings['API-DISTRIBUTION-TYPES']).toBe('available');
    expect(findings['API-ASSUMPTION-TRIAL-VALUES']).toBe('not-exposed');
    expect(findings['API-FORECAST-AGGREGATES']).toBe('available');
    expect(findings['API-SAVE-ASSUMPTION-VALUES']).toBe('configuration-only');
    expect(findings['API-ASSUM-DATA']).toBe('not-in-managed-surface');
    expect(findings['API-CHART-BINS']).toBe('export-command-only');
    expect(evidence.crossChecks.privatePayloadInterpreted).toBe(false);
    expect(evidence.crossChecks.values).toEqual([
      expect.objectContaining({ reference: 'Model!D11', observedTypeCode: '0', expectedType: 'Normal', status: 'matched' }),
      expect.objectContaining({ reference: 'Model!D12', observedTypeCode: '1', expectedType: 'Triangular', status: 'matched' }),
    ]);
    expect(evidence.conclusion).toContain('继续保持 Q-001 阻塞');
  });

  it.skipIf(!existsSync(evidencePath))('把可比字段与不可比图形字段区分为明确合同', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as PublicApiEvidence;
    const findings = Object.fromEntries(evidence.findings.map((finding) => [finding.id, finding.status]));
    expect(findings['API-FORECAST-AGGREGATES']).toBe('available');
    expect(findings['API-CHART-BINS']).toBe('export-command-only');
    expect(findings['API-ASSUMPTION-TRIAL-VALUES']).toBe('not-exposed');
    expect(evidence.conclusion).toMatch(/分箱|试验输入/);
    expect(evidence.source.privatePayloadRead).toBe(false);
  });

  it.skipIf(!existsSync(evidencePath) || !existsSync(objectEvidencePath))('只用公开枚举解释 Cell Phone 分布类型码，不推断参数或 RNG', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as PublicApiEvidence;
    const objectEvidence = JSON.parse(readFileSync(objectEvidencePath, 'utf8')) as {
      assumptions: Record<string, Record<string, string | null>>;
    };
    const distributionTypes = (evidence as PublicApiEvidence & {
      enums: { CBCOMDevKit: Record<string, { values: Record<string, number> }> };
    }).enums.CBCOMDevKit['Decisioneering.CB.CBCOMDevKit.Simulation.DistributionTypes'].values;

    expect(distributionTypes.Normal).toBe(0);
    expect(distributionTypes.Triangular).toBe(1);
    expect(objectEvidence.assumptions['Model!D11']['2']).toBe('0');
    expect(objectEvidence.assumptions['Model!D12']['2']).toBe('1');
    expect(objectEvidence.assumptions['Model!D11']['3']).toBe('2');
    expect(objectEvidence.assumptions['Model!D12']['3']).toBe('3');
  });
});
