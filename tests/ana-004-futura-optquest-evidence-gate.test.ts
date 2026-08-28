import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const examplesRoot = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples';
const sourceWorkbook = `${examplesRoot}\\Futura with OptQuest.xlsx`;
const artifactPath = (name: string) => fileURLToPath(new URL(`../artifacts/${name}`, import.meta.url));

type FuturaComparison = {
  recordId: string;
  example: string;
  relativePath: string;
  sourcePath: string;
  sourceExists: boolean;
  sha256: string;
  validationStatus: string;
  status: string;
  referenceRun: { status: string; evidence: string };
  differenceCounts: Record<string, number>;
  oracleMetadata: { objectCount: number; correlationCount: number; dataBlockCount: number };
  validationWarnings: string[];
  comparisons: Array<{
    comparisonId: string;
    functionId: string;
    expected: string;
    actual: string;
    openItems: string[];
    nextAction: string;
    status: string;
  }>;
};

type ValidationReport = {
  relativePath: string;
  sha256: string;
  status: string;
  oracle: {
    hiddenDataSheet: string;
    objectCount: number;
    correlationCount: number;
    dataBlockCount: number;
  };
  workbook: {
    formulaCount: number;
    matchedCount: number;
    differenceCount: number;
    unsupportedCount: number;
    diagnosticCount: number;
    warnings: string[];
  };
  differences: unknown[];
  warnings: string[];
};

function load<T>(name: string): T {
  return JSON.parse(readFileSync(artifactPath(name), 'utf8')) as T;
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function propertyNames(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  if (Array.isArray(value)) return value.flatMap(propertyNames);
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => [key, ...propertyNames(child)]);
}

describe('ANA-004 Futura with OptQuest Oracle 对标证据门禁', () => {
  const manifest = load<{ records: FuturaComparison[] }>('oracle-examples-comparison.json');
  const validation = load<{ reports: ValidationReport[] }>('oracle-examples-validation.json');
  const comparison = manifest.records.find((record) => record.recordId === 'EX-FUTURA-OPTQUEST-GFX-005');
  const formulaReport = validation.reports.find((report) => report.relativePath === 'Futura with OptQuest.xlsx');

  it('将文件哈希和可见公式重算绑定到同一只读来源，而不是 OptQuest 算法对标', () => {
    expect(comparison).toBeDefined();
    expect(formulaReport).toBeDefined();
    if (!comparison || !formulaReport) return;

    expect(comparison).toMatchObject({
      example: 'Futura with OptQuest.xlsx',
      relativePath: 'Futura with OptQuest.xlsx',
      sourcePath: sourceWorkbook,
      sha256: 'a07ac9f5f4c7dd6817065e2b05129f46148b1afe47ea14cf86f91174f64b4481',
      validationStatus: 'matched',
    });
    expect(formulaReport).toMatchObject({
      relativePath: comparison.relativePath,
      sha256: comparison.sha256,
      status: 'matched',
      workbook: {
        formulaCount: 26,
        matchedCount: 26,
        differenceCount: 0,
        unsupportedCount: 0,
        diagnosticCount: 0,
      },
      differences: [],
    });
    expect(formulaReport.workbook.warnings).toContain('兼容验证已跳过 Oracle 私有数据页 CB_DATA_。');
    if (existsSync(sourceWorkbook)) {
      expect(sha256(sourceWorkbook)).toBe(comparison.sha256);
      expect(sha256(sourceWorkbook)).toBe(formulaReport.sha256);
    }
  });

  it('私有 Oracle 区域只保留结构计数，报告不包含可消费的私有载荷或静态最优数据', () => {
    expect(comparison).toBeDefined();
    expect(formulaReport).toBeDefined();
    if (!comparison || !formulaReport) return;

    expect(comparison.oracleMetadata).toEqual({ objectCount: 5, correlationCount: 1, dataBlockCount: 4 });
    expect(formulaReport.oracle).toMatchObject({
      hiddenDataSheet: 'CB_DATA_', objectCount: 5, correlationCount: 1, dataBlockCount: 4,
    });
    expect(comparison.differenceCounts).toEqual({ privateFunction: 0, numeric: 0, text: 0, unsupportedFormula: 0, totalFormula: 0 });
    expect(comparison.validationWarnings).toContain('私有数据块仅完成结构识别，尚未映射为开放模型对象。');
    expect(formulaReport.warnings).toContain('私有数据块仅完成结构识别，尚未映射为开放模型对象。');

    const forbiddenPropertyNames = propertyNames({ comparison, formulaReport })
      .filter((name) => name !== 'dataBlockCount')
      .filter((name) => /(?:private.*(?:payload|block)|payload|raw(?:Data|Payload)?|dataBlocks?)/i.test(name));
    expect(forbiddenPropertyNames).toEqual([]);
    expect(JSON.stringify({ comparison, formulaReport })).not.toMatch(/CBCR|GetAssum(?:Data)?|OptQuestRunId|static(?:Optimal|Best)/i);
  });

  it('Oracle OptQuest 运行、停止条件和 Pareto 图形黄金缺失时，任何产品比较均不得升级为已通过', () => {
    expect(comparison).toBeDefined();
    if (!comparison) return;

    expect(comparison.referenceRun).toEqual({
      status: 'not-run',
      evidence: '未运行 Crystal Ball/OptQuest 参考结果；不得使用静态最优解。',
    });
    expect(comparison.status).toBe('未开始');
    expect(comparison.comparisons).toHaveLength(1);
    const emptyState = comparison.comparisons[0]!;
    expect(emptyState).toMatchObject({
      comparisonId: 'EX-FUTURA-OPTQUEST-GFX-005-EMPTY',
      functionId: 'GFX-005',
      status: '未开始',
    });
    expect(emptyState.expected).toContain('不得伪造最优解或成功数值');
    expect(emptyState.actual).toContain('未绑定 OptQuest runId');
    expect(emptyState.openItems).toEqual(expect.arrayContaining([
      '未运行 Crystal Ball 参考结果',
      'OptQuest 结果/空状态交互尚未对标',
    ]));
    expect(emptyState.nextAction).toContain('只有真实 OptQuest 运行与双次复验完成后才可更新状态');

    if (comparison.referenceRun.status !== 'captured') {
      expect([comparison.status, ...comparison.comparisons.map((item) => item.status)])
        .not.toEqual(expect.arrayContaining(['已通过', 'passed', 'matched']));
    }
  });
});
