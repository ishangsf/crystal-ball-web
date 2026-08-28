import { describe, expect, it } from 'vitest';
import type { SimulationResult } from '../src/engine/types';
import { generateExtraction } from '../src/report/extractionGenerator';
import { inspectReportLineage } from '../src/report/reportGenerator';

function malformedLineageResult(): SimulationResult {
  return {
    resultVersion: 'legacy-result',
    runId: 'not-a-run-id',
    modelHash: 'not-a-hash',
    createdAt: 'not-a-date',
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    percentileDirection: 'below',
    // Deliberately omit runConfiguration: extraction must not infer a current
    // run from a few truthy top-level strings.
    modelId: 'lineage-gap-model',
    modelName: '谱系门禁模型',
    seed: 17,
    requestedTrials: 2,
    completedTrials: 2,
    calculationErrors: 0,
    durationMs: 1,
    assumptions: {},
    forecasts: {
      output: {
        id: 'output',
        name: '输出',
        address: 'B1',
        values: [1, 2],
        statistics: {
          count: 2,
          mean: 1.5,
          median: 1.5,
          standardDeviation: 0.7071067811865476,
          minimum: 1,
          maximum: 2,
          percentiles: { p50: 1.5 },
        },
        histogram: [{
          minimum: 1,
          maximum: 2,
          count: 2,
          probability: 1,
          cumulativeCount: 2,
          cumulativeProbability: 1,
          reverseCumulativeCount: 2,
          reverseCumulativeProbability: 1,
        }],
      },
    },
  };
}

describe('提取结果谱系门禁', () => {
  it('malformed 谱系不得被导出为当前运行谱系', () => {
    const result = malformedLineageResult();
    expect(inspectReportLineage(result).status).toBe('legacy');

    const extraction = generateExtraction({
      result,
      workbookName: '谱系门禁模型',
      types: ['Statistics'],
      percentiles: [],
    });

    expect(extraction.csv).toContain('运行谱系,当前结果,lineageStatus,兼容 legacy 结果：谱系不完整，禁止当作当前运行');
    expect(extraction.csv).not.toContain('运行谱系,当前结果,lineageStatus,当前运行谱系');
    expect(extraction.csv).toContain('not-a-hash');
    expect(extraction.csv).toContain('缺失：runConfiguration');
  });
});
