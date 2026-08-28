import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type PublicApiInspection = {
  evidenceType: string;
  source: {
    reflectionOnly: boolean;
    workbookOpened: boolean;
    macrosExecuted: boolean;
    workbookWritten: boolean;
    privatePayloadRead: boolean;
  };
  [key: string]: unknown;
};

const artifactsDirectory = resolve(process.cwd(), 'artifacts');
const inspection = JSON.parse(readFileSync(
  resolve(artifactsDirectory, 'crystal-ball-public-api-inspection.json'),
  'utf8',
)) as PublicApiInspection;

describe('ANA-008 Oracle Bootstrap 公开证据阻塞门禁', () => {
  it('反射证据只证明公开 API 名称存在，不能升级为数值、RNG、图形或导出黄金', () => {
    expect(inspection.evidenceType).toBe('crystal-ball-public-api-reflection');
    expect(inspection.source).toEqual(expect.objectContaining({
      reflectionOnly: true,
      workbookOpened: false,
      macrosExecuted: false,
      workbookWritten: false,
      privatePayloadRead: false,
    }));
    const serialized = JSON.stringify(inspection);
    expect(serialized).toContain('"name":"Bootstrap"');
    expect(serialized).toContain('"name":"BootstrapND"');
    expect(serialized).toContain('"name":"GetBootstrapOption"');
    expect(inspection).not.toHaveProperty('bootstrapRuns');
    expect(inspection).not.toHaveProperty('oracleResults');
    expect(inspection).not.toHaveProperty('chartBins');
    expect(inspection).not.toHaveProperty('svg');
    expect(inspection).not.toHaveProperty('exports');
  });

  it('artifact 集合中仍没有可绑定源哈希、配置和双次运行的 Oracle Bootstrap 黄金', () => {
    const bootstrapGoldCandidates = readdirSync(artifactsDirectory)
      .filter((name) => /bootstrap/i.test(name))
      .sort();
    expect(bootstrapGoldCandidates).toEqual([]);
  });
});
