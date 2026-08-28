import { describe, expect, it } from 'vitest';
import { getRunResultDiagnostic } from '../src/App';
import { analyzeScenario } from '../src/engine/scenarios';
import { createSimulationRun, advanceSimulation, snapshotSimulation } from '../src/engine/simulation';
import type { RuntimeModel, SimulationResult, SimulationSeries } from '../src/engine/types';
import { generateExtraction } from '../src/report/extractionGenerator';
import { generateReport } from '../src/report/reportGenerator';

function createBatchedErrorModel(): RuntimeModel {
  let trial = 0;
  return {
    id: 'trial-index-batched-errors',
    name: '试验索引批处理错误模型',
    assumptions: [{
      id: 'input',
      name: '输入',
      address: 'A1',
      distribution: { type: 'uniform', minimum: 0, maximum: 1 },
    }],
    forecasts: [{ id: 'output', name: '输出', address: 'B1' }],
    evaluate: () => {
      const current = trial++;
      if ([1, 4, 7].includes(current)) throw new Error(`计算错误 ${current}`);
      return { output: current };
    },
  };
}

function series(id: string, values: number[], trialIndexes?: number[]): SimulationSeries {
  return {
    id,
    name: id,
    address: `${id}!A1`,
    values,
    ...(trialIndexes === undefined ? {} : { trialIndexes }),
    statistics: {
      count: values.length,
      mean: values.reduce((sum, value) => sum + value, 0) / values.length,
      median: values[Math.floor(values.length / 2)] ?? Number.NaN,
      minimum: Math.min(...values),
      maximum: Math.max(...values),
      percentiles: {},
    },
    histogram: [],
  };
}

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    modelId: 'trial-index-consumer',
    modelName: '试验索引消费合同',
    seed: 7,
    requestedTrials: 5,
    completedTrials: 5,
    calculationErrors: 0,
    durationMs: 1,
    assumptions: { input: series('input', [1, 2, 3, 4, 5]) },
    forecasts: { output: series('output', [10, 20, 30, 40, 50]) },
    ...overrides,
  };
}

describe('trialIndexes 下游消费合同', () => {
  it('分批运行遇到多次计算错误时保留 0-based 全局索引，并供情景分析消费', () => {
    const run = createSimulationRun(createBatchedErrorModel(), 8, 7);
    advanceSimulation(run, 3);
    advanceSimulation(run, 2);
    advanceSimulation(run, 20);
    const snapshot = snapshotSimulation(run);

    expect(snapshot.completedTrials).toBe(8);
    expect(snapshot.calculationErrors).toBe(3);
    expect(snapshot.forecasts.output.values).toEqual([0, 2, 3, 5, 6]);
    expect(snapshot.forecasts.output.trialIndexes).toEqual([0, 2, 3, 5, 6]);
    expect(snapshot.assumptions.input.trialIndexes).toEqual([0, 2, 3, 5, 6]);

    const analysis = analyzeScenario(snapshot, {
      id: 'global-index-consumer',
      name: '全局索引消费',
      targetForecastId: 'output',
      conditions: [{ seriesId: 'output', operator: 'greater-than', value: 2 }],
    });
    expect(analysis.matchingTrialIndexes).toEqual([3, 5, 6]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(true);
    expect(analysis.totalTrials).toBe(8);
  });

  it('停止后的未完成快照保留映射但不得被图形解释为完整结果', () => {
    const run = createSimulationRun(createBatchedErrorModel(), 8, 7);
    advanceSimulation(run, 3);
    const stopped = snapshotSimulation(run);

    expect(stopped.completedTrials).toBe(3);
    expect(stopped.forecasts.output.trialIndexes).toEqual([0, 2]);
    expect(getRunResultDiagnostic(stopped)).toContain('不能展示数值图形');
  });

  it('拒绝条件序列与目标序列的错位映射，而不是按压缩数组位置对齐', () => {
    const mismatched = result({
      calculationErrors: 2,
      assumptions: { input: series('input', [1, 2, 3], [0, 2, 4]) },
      forecasts: { output: series('output', [10, 20, 30], [0, 3, 4]) },
    });

    expect(() => analyzeScenario(mismatched, {
      id: 'inconsistent-mapping',
      name: '错位映射',
      targetForecastId: 'output',
      conditions: [{ seriesId: 'input', operator: 'greater-than', value: 0 }],
    })).toThrow('情景分析结果序列的全局试验索引不一致，无法按试验索引对齐。');
  });

  it('旧结果缺少映射时明确标记非全局索引，不把保留序列位置冒充全局编号', () => {
    const legacy = result({
      completedTrials: 5,
      assumptions: { input: series('input', [1, 2, 3, 4, 5]) },
      forecasts: { output: series('output', [10, 20, 30, 40, 50]) },
    });
    const analysis = analyzeScenario(legacy, {
      id: 'legacy-indexes',
      name: '旧结果',
      targetForecastId: 'output',
      conditions: [{ seriesId: 'input', operator: 'greater-than', value: 1 }],
    });

    expect(analysis.matchingTrialIndexes).toEqual([1, 2, 3, 4]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(false);
    expect(generateReport({ result: legacy, workbookName: '旧结果', reportType: 'Full', sections: ['Forecasts'] }).csv)
      .toContain('未提供（仅可解释为保留序列位置）');
    const extraction = generateExtraction({ result: legacy, workbookName: '旧结果', types: ['Values'], percentiles: [] });
    expect(extraction.csv).toContain('试验 1');
    expect(extraction.csv).toContain('未提供全局试验映射，仅表示保留序列位置');
    expect(extraction.csv).not.toContain('全局试验索引（0-based）');
  });

  it('逐次值提取拒绝部分映射和不一致映射，避免伪造统一索引', () => {
    const partial = result({
      assumptions: { input: series('input', [1, 2], [0, 2]) },
      forecasts: { output: series('output', [10, 20]) },
      completedTrials: 3,
      calculationErrors: 1,
    });
    expect(() => generateExtraction({ result: partial, workbookName: '部分映射', types: ['Values'], percentiles: [] }))
      .toThrow('逐次值提取要求所有结果序列提供统一的全局试验索引映射。');

    const inconsistent = result({
      assumptions: { input: series('input', [1, 2], [0, 2]) },
      forecasts: { output: series('output', [10, 20], [0, 3]) },
      completedTrials: 4,
      calculationErrors: 2,
    });
    expect(() => generateExtraction({ result: inconsistent, workbookName: '不一致映射', types: ['Values'], percentiles: [] }))
      .toThrow('逐次值提取的结果序列全局试验索引映射不一致，无法按试验对齐。');
    const sensitivity = generateExtraction({ result: inconsistent, workbookName: '不一致映射', types: ['Sensitivity'], percentiles: [] });
    expect(sensitivity.csv).toContain('全局试验索引映射不一致，无法对齐');
  });
});
