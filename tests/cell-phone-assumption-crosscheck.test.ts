import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Comparison = {
  level: number;
  oracleValue: number | null;
  definitionValue: number;
  difference: number | null;
  tolerance: number | null;
  status: 'matched' | 'oracle-sentinel' | 'mismatch' | 'missing';
  matched: boolean;
};

type CrosscheckEvidence = {
  status: string;
  conclusion: string;
  diagnostics: {
    statusCounts: Record<string, number>;
    tolerance: { absolute: number; relative: number };
    oracleEndpointPolicy: string;
    interpretation: string;
  };
  assumptions: Record<string, { comparisons: Comparison[]; allMatched: boolean }>;
};

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const scriptPath = resolve(repositoryRoot, 'scripts/build-cell-phone-assumption-crosscheck.ts');
const tsxCliPath = resolve(repositoryRoot, 'node_modules/tsx/dist/cli.mjs');
const outputDir = mkdtempSync(resolve(tmpdir(), 'cbw-test-'));
const outputPath = resolve(outputDir, 'result.json');
afterAll(() => { unlinkSync(outputPath); rmdirSync(outputDir); });

let evidence: CrosscheckEvidence;

beforeAll(() => {
  execFileSync(process.execPath, [tsxCliPath, scriptPath, '--output', outputPath], {
    cwd: repositoryRoot,
    stdio: 'pipe',
  });
  evidence = JSON.parse(readFileSync(outputPath, 'utf8')) as CrosscheckEvidence;
});

function comparison(reference: string, level: number) {
  return evidence.assumptions[reference].comparisons.find((item) => item.level === level)!;
}

describe('Cell Phone 分布定义交叉核对', () => {
  it('接受 Oracle 正态 P0/P100 尾部哨兵，但不把哨兵当作普通理论分位数', () => {
    expect(evidence.status).toBe('已核对分布定义');
    expect(comparison('Model!D11', 0)).toMatchObject({
      oracleValue: -1.11e307,
      tolerance: null,
      status: 'oracle-sentinel',
      matched: true,
    });
    expect(comparison('Model!D11', 100)).toMatchObject({
      oracleValue: 1.11e307,
      tolerance: null,
      status: 'oracle-sentinel',
      matched: true,
    });
    expect(evidence.diagnostics.statusCounts['oracle-sentinel']).toBe(2);
  });

  it('使用显式容差接受正态内部百分位的浮点误差', () => {
    const p10 = comparison('Model!D11', 10);
    const p95 = comparison('Model!D11', 95);

    expect(p10.status).toBe('matched');
    expect(p95.status).toBe('matched');
    expect(Math.abs(p10.difference!)).toBeLessThanOrEqual(p10.tolerance!);
    expect(Math.abs(p95.difference!)).toBeLessThanOrEqual(p95.tolerance!);
    expect(p10.tolerance).toBeGreaterThanOrEqual(evidence.diagnostics.tolerance.absolute);
  });

  it('接受三角分布端点的机器精度误差，同时保留参数边界核对', () => {
    const minimum = comparison('Model!D12', 0);
    const maximum = comparison('Model!D12', 100);

    expect(minimum.status).toBe('matched');
    expect(maximum.status).toBe('matched');
    expect(minimum.oracleValue).toBe(0.1);
    expect(maximum.oracleValue).toBe(0.4);
    expect(Math.abs(minimum.difference!)).toBeLessThanOrEqual(minimum.tolerance!);
    expect(Math.abs(maximum.difference!)).toBeLessThanOrEqual(maximum.tolerance!);
  });

  it('明确声明分布定义核对不等于 Oracle 逐试验 RNG 或图形对标通过', () => {
    expect(evidence.conclusion).toContain('不能证明 Oracle 逐试验输入、随机数序列或 Chart Bins 已一致');
    expect(evidence.diagnostics.interpretation).toContain('不证明 Oracle 逐试验输入');
    expect(evidence.assumptions['Model!D11'].allMatched).toBe(true);
    expect(evidence.assumptions['Model!D12'].allMatched).toBe(true);
  });
});
