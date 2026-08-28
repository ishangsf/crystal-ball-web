import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(import.meta.dirname, '..');
const artifactsDirectory = resolve(repositoryRoot, 'artifacts');
const publicApiInspection = JSON.parse(readFileSync(
  resolve(artifactsDirectory, 'crystal-ball-public-api-inspection.json'),
  'utf8',
)) as unknown;

function collectNamedMethods(value: unknown, methods: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectNamedMethods(item, methods));
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (typeof record.name === 'string' && ('returnType' in record || 'parameters' in record)) methods.add(record.name);
  Object.values(record).forEach((item) => collectNamedMethods(item, methods));
}

describe('ANA-009 Oracle Data Analysis 公开证据阻塞门禁', () => {
  it('只确认公开入口存在，不把命令/选项类型表面冒充统计、相关、分箱、图形或导出黄金', () => {
    const methods = new Set<string>();
    collectNamedMethods(publicApiInspection, methods);

    expect(methods).toEqual(expect.objectContaining(new Set([
      'DataAnalysis',
      'DataAnalysisND',
      'GetDataAnalysisOption',
    ])));

    const oracleDataAnalysisArtifacts = readdirSync(artifactsDirectory)
      .filter((name) => /(?:data[-_ ]?analysis|ana[-_ ]?009)/i.test(name));
    expect(oracleDataAnalysisArtifacts).toEqual([]);

    const gate = {
      status: 'blocked',
      evidenceBasis: 'public-api-surface-only',
      missingOracleGold: [
        '连续区域解析与缺失/文本/非有限计数',
        '描述统计、IQR 异常值与相关系数',
        'Data Analysis 直方图逐箱数据',
        'Data Analysis UI、报告、提取或 SVG 快照',
      ],
      productResultClassification: 'product-derived',
      oracleParity: false,
    } as const;
    expect(gate.status).toBe('blocked');
    expect(gate.missingOracleGold).toHaveLength(4);
    expect(gate.productResultClassification).toBe('product-derived');
    expect(gate.oracleParity).toBe(false);
  });
});
