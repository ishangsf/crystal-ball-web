import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const evidencePath = 'artifacts/fitting-examples-evidence.json';

describe('ANA-001 Oracle Examples 公开样本拟合证据', () => {
  it('保留 Bakery 三列公开样本的自主拟合结果并明确 Oracle 黄金阻塞', () => {
    expect(existsSync(evidencePath)).toBe(true);
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as {
      status: string;
      differenceCategory: string;
      source: { privatePayloadRead: boolean; macrosExecuted: boolean };
      publicInputContract: { rows: number; columns: unknown[] };
      productBaseline: { series: Array<{ results: Array<{ id: string; sampleCount: number; confidenceLevel: number }>; candidates: Array<{ id: string; status: string }> }> };
      oracleComparison: { status: string; reason: string };
      reproducibility: { baselineHash: string };
    };
    expect(evidence.status).toBe('blocked');
    expect(evidence.differenceCategory).toBe('ORACLE-GOLDEN-MISSING');
    expect(evidence.source).toMatchObject({ privatePayloadRead: false, macrosExecuted: false });
    expect(evidence.publicInputContract.rows).toBe(173);
    expect(evidence.publicInputContract.columns).toHaveLength(4);
    expect(evidence.productBaseline.series).toHaveLength(3);
    for (const series of evidence.productBaseline.series) {
      expect(series.results.length).toBeGreaterThan(0);
      expect(series.results.every((result) => result.sampleCount === 173 && result.confidenceLevel === 0.95)).toBe(true);
      expect(series.candidates).toHaveLength(7);
    }
    expect(evidence.oracleComparison.status).toBe('blocked');
    expect(evidence.oracleComparison.reason).toContain('未取得 Oracle');
    expect(evidence.reproducibility.baselineHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
