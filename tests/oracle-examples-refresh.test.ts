import { describe, expect, it } from 'vitest';
import { mergeComparisonRecord, refreshComparison, stripGeneratedAnnotations } from '../scripts/refresh-oracle-reference-comparison.mjs';

const cellPhoneEvidence = {
  evidenceId: 'EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW',
  source: { crystalBallVersion: '11.1.4323.0', workbookSha256: 'ABC' },
  forecast: { reference: 'Model!D15' },
  runConfiguration: { trials: 1000, seed: 999, samplingMethod: 'monte-carlo' },
  percentileDirection: 'below',
  statistics: { mean: 1, standardDeviation: 2, median: 1, minimum: -1, maximum: 3 },
  percentiles: [{ level: 10, value: -1 }, { level: 50, value: 1 }, { level: 90, value: 3 }],
};

const productEvidence = {
  status: '有差异',
  differenceCategory: 'ALG/STAT',
  input: { seed: 999, samplingMethod: 'monte-carlo' },
  productRun: {
    runId: 'run-abb8b400e5eef481-0001',
    modelHash: 'fnv1a64:325de33c85ca414f',
    engineVersion: '0.2.0',
    resultVersion: '1.1.0',
    completedTrials: 1000,
    calculationErrors: 0,
    statistics: { count: 1000, mean: 0.5 },
    percentiles: { p10: -1, p50: 1, p90: 3 },
  },
  diagnostics: {
    oracleSequence: { comparedCount: 1000, exactMatchCount: 0, firstMismatch: { index: 0 } },
    formulaEvaluation: { trialComparison: { exactMatchCount: 1000, comparedCount: 1000 } },
    repeatability: { exactMatchCount: 1000, comparedCount: 1000 },
  },
};

function comparisonRecord(recordId: string, expected = '待 Crystal Ball 参考运行。', actual = '尚未绑定参考表或 runId。') {
  return {
    recordId,
    status: '待复验',
    comparisons: [{
      comparisonId: `${recordId}-GFX-001`,
      status: '待复验',
      expected,
      actual,
      openItems: ['未运行 Crystal Ball 参考结果', '本产品真实 runId、结构化图形断言和快照尚未绑定'],
      nextAction: '完成真实运行并逐项核对。',
    }],
  };
}

describe('Oracle Examples 对比清单刷新器', () => {
  it('去除历史生成标注并保证重复刷新幂等', () => {
    const generated = '原始说明 已采集参考证据 evidence.json（EVIDENCE）；产品侧仍需绑定同一输入、种子和试验数的真实 runId。';
    expect(stripGeneratedAnnotations(generated)).toBe('原始说明');

    const record = comparisonRecord('EX-SALES-PROJECTION-GFX-002');
    const evidenceByRecord = { 'EX-SALES-PROJECTION-GFX-002': {
      ...cellPhoneEvidence,
      evidenceId: 'EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW',
    } };
    const comparison = { records: [record] };
    refreshComparison(comparison, evidenceByRecord, null);
    const once = JSON.stringify(comparison);
    refreshComparison(comparison, evidenceByRecord, null);
    const twice = JSON.stringify(comparison);

    expect(twice).toBe(once);
    expect(record.comparisons[0].expected.match(/已采集参考证据/g)).toHaveLength(1);
    expect(record.comparisons[0].actual.match(/参考运行已具备/g)).toHaveLength(1);
    expect(record.comparisons[0].openItems).toContain('本产品真实 runId、结构化图形断言和快照尚未绑定');
  });

  it('Cell Phone 已绑定真实运行时清除过期绑定提示但保留差异阻塞', () => {
    const 旧运行标识 = 'run-f9b5635ec65541b4-0001';
    const record = comparisonRecord(
      'EX-CELL-PHONE-GFX-001',
      '待 Crystal Ball 参考运行。',
      `旧证据摘要曾绑定 ${旧运行标识}。`,
    );
    mergeComparisonRecord(record, 'artifacts/crystal-ball-reference-cell-phone.json', cellPhoneEvidence, {
      evidence: 'artifacts/product-cell-phone-comparison.json',
      status: productEvidence.status,
      differenceCategory: productEvidence.differenceCategory,
      runId: productEvidence.productRun.runId,
      modelHash: productEvidence.productRun.modelHash,
      engineVersion: productEvidence.productRun.engineVersion,
      resultVersion: productEvidence.productRun.resultVersion,
      completedTrials: productEvidence.productRun.completedTrials,
      calculationErrors: productEvidence.productRun.calculationErrors,
      seed: 999,
      samplingMethod: 'monte-carlo',
      statistics: productEvidence.productRun.statistics,
      percentiles: productEvidence.productRun.percentiles,
      oracleSequence: productEvidence.diagnostics.oracleSequence,
    });

    const item = record.comparisons[0];
    expect(record.status).toBe('有差异');
    expect(item.status).toBe('有差异');
    expect(productEvidence.diagnostics.oracleSequence).toMatchObject({ comparedCount: 1000, exactMatchCount: 0 });
    expect(item.actual).toContain('run-abb8b400e5eef481-0001');
    expect(item.actual).not.toContain(旧运行标识);
    expect(item.expected).not.toContain('产品侧仍需绑定同一输入');
    expect(item.openItems).not.toContain('未运行 Crystal Ball 参考结果');
    expect(item.openItems).not.toContain('本产品真实 runId、结构化图形断言和快照尚未绑定');
    expect(item.openItems).toContain('算法/统计差异尚未关闭');
  });

  it('Cell Phone 刷新器绑定 GFX 结构化证据但保留官方图形采集阻塞', () => {
    const record = comparisonRecord('EX-CELL-PHONE-GFX-001');
    const productRun = {
      evidence: 'artifacts/product-cell-phone-comparison.json',
      status: productEvidence.status,
      differenceCategory: productEvidence.differenceCategory,
      runId: productEvidence.productRun.runId,
      modelHash: productEvidence.productRun.modelHash,
      engineVersion: productEvidence.productRun.engineVersion,
      resultVersion: productEvidence.productRun.resultVersion,
      completedTrials: productEvidence.productRun.completedTrials,
      calculationErrors: productEvidence.productRun.calculationErrors,
      seed: 999,
      samplingMethod: 'monte-carlo',
      statistics: productEvidence.productRun.statistics,
      percentiles: productEvidence.productRun.percentiles,
      oracleSequence: productEvidence.diagnostics.oracleSequence,
    };
    mergeComparisonRecord(
      record,
      'artifacts/crystal-ball-reference-cell-phone.json',
      cellPhoneEvidence,
      productRun,
      'artifacts/product-cell-phone-comparison.json',
      { status: '有差异' },
    );

    expect(record.productRun).toMatchObject({ gfxEvidence: 'artifacts/cell-phone-gfx-evidence.json' });
    expect(record.comparisons[0].actual).toContain('GFX-001/GFX-002/GFX-003 结构化证据');
    expect(record.comparisons[0].openItems).toContain('Oracle 官方 Chart Bins/SVG 尚未直接采集；当前仅有产品侧快照和派生结构化比较');
    expect(record.status).toBe('有差异');
  });
});
