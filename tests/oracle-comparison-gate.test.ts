import { describe, expect, it } from 'vitest';
import {
  compareOracleTrialSequences,
  resolveOracleComparisonStatus,
} from '../src/engine/oracleComparison';

function 评估对标状态(
  实际序列: readonly number[],
  Oracle序列: readonly number[] | undefined,
  统计差异: Record<string, number | null | undefined> = { mean: 0, standardDeviation: 0 },
  百分位差异: Record<string, number | null | undefined> = { p10: 0, p50: 0, p90: 0 },
) {
  return resolveOracleComparisonStatus({
    oracleSequence: compareOracleTrialSequences(实际序列, Oracle序列),
    statisticDiffs: 统计差异,
    percentileDiffs: 百分位差异,
  });
}

describe('Q-001 Oracle 对标状态门禁', () => {
  it('逐试验完全匹配且聚合字段通过时仅允许保持待复验', () => {
    const 评估结果 = 评估对标状态(
      [2.5, -1.25, 9.75],
      [2.5, -1.25, 9.75],
      { mean: 1e-12, standardDeviation: 0, median: -1e-12 },
      { p10: 0, p50: 1e-12, p90: -1e-12 },
    );

    expect(评估结果.status, '完整匹配仍需人工复验，不能自动标记为通过').toBe('待复验');
    expect(评估结果.differenceCategory, '没有差异时不应伪造差异分类').toBeNull();
    expect(评估结果.sequence.matches, '逐试验序列应在容差内完全一致').toBe(true);
    expect(评估结果.aggregates.matches, '全部聚合字段应在容差内').toBe(true);
    expect(评估结果.allEvidenceMatches, '完整证据应标识为一致').toBe(true);
    expect(评估结果.diagnostics, '完整证据不应产生缺失或差异诊断').toEqual([]);
  });

  it('逐试验不匹配但聚合统计相同仍必须判为有差异', () => {
    const 评估结果 = 评估对标状态(
      [10, 20, 30],
      [10, 21, 30],
      { mean: 0, standardDeviation: 0, median: 0 },
      { p10: 0, p50: 0, p90: 0 },
    );

    expect(评估结果.status, '聚合值相同不能掩盖逐试验序列差异').toBe('有差异');
    expect(评估结果.differenceCategory, '逐试验差异应归入算法或统计门禁').toBe('ALG/STAT');
    expect(评估结果.sequence.matches, '出现超容差试验值时序列不得视为匹配').toBe(false);
    expect(评估结果.aggregates.matches, '本用例的聚合字段应保持通过').toBe(true);
    expect(评估结果.sequence.firstMismatch).toMatchObject({ index: 1, actual: 20, expected: 21 });
    expect(评估结果.diagnostics).toContain('Oracle 逐试验序列第 1 次试验超出 1e-12 容差。');
  });

  it('期望逐试验序列缺失时保持待复验并给出明确诊断', () => {
    const 评估结果 = 评估对标状态([1, 2, 3], undefined);

    expect(评估结果.status, '缺少 Oracle 序列不能伪造成通过或差异结论').toBe('待复验');
    expect(评估结果.sequence.expectedSequenceAvailable, '缺失序列应被明确标识').toBe(false);
    expect(评估结果.sequence.matches, '缺失序列不能视为匹配').toBe(false);
    expect(评估结果.diagnostics).toContain('缺少逐试验序列证据；无法验证 Oracle 与产品的逐试验对齐。');
  });

  it('期望逐试验序列为空时保持待复验并给出明确诊断', () => {
    const 评估结果 = 评估对标状态([1, 2, 3], []);

    expect(评估结果.status, '空 Oracle 序列不能伪造成通过或差异结论').toBe('待复验');
    expect(评估结果.sequence.expectedCount, '空序列长度应被保留').toBe(0);
    expect(评估结果.sequence.expectedSequenceAvailable, '空序列应被视为不可用证据').toBe(false);
    expect(评估结果.diagnostics).toContain('缺少逐试验序列证据；无法验证 Oracle 与产品的逐试验对齐。');
  });

  it('逐试验匹配但聚合字段缺失时保持待复验且不视为完整证据', () => {
    const 评估结果 = 评估对标状态(
      [1, 2, 3],
      [1, 2, 3],
      { mean: 0, standardDeviation: undefined },
      { p10: 0, p50: 0, p90: 0 },
    );

    expect(评估结果.status, '缺少聚合字段不能伪造成已通过').toBe('待复验');
    expect(评估结果.aggregates.matches, '已提供的聚合字段仍在容差内').toBe(true);
    expect(评估结果.aggregates.complete, '存在 undefined 聚合字段时证据不得视为完整').toBe(false);
    expect(评估结果.allEvidenceMatches, '聚合证据不完整时不得视为全部证据匹配').toBe(false);
    expect(评估结果.diagnostics).toContain('缺少可比较的聚合字段：statistics.standardDeviation。');
  });

  it('逐试验序列长度不一致时必须判为有差异', () => {
    const 评估结果 = 评估对标状态([1, 2, 3], [1, 2]);

    expect(评估结果.status, '长度不一致不能降级为待复验').toBe('有差异');
    expect(评估结果.sequence.lengthMatches, '长度不同不得视为匹配').toBe(false);
    expect(评估结果.sequence.matches, '长度不同不得视为完整逐试验证据').toBe(false);
    expect(评估结果.sequence.comparedCount, '诊断仍应保留可比较的前缀长度').toBe(2);
    expect(评估结果.diagnostics).toContain('Oracle 逐试验序列长度不一致：产品 3，Oracle 2。');
  });
});
