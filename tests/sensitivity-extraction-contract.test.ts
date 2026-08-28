import { describe, expect, it } from 'vitest';
import { pearsonCorrelation, sensitivityResults } from '../src/engine/statistics';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';
import { generateExtraction } from '../src/report/extractionGenerator';

function series(
  id: string,
  name: string,
  values: number[],
  trialIndexes?: number[],
): SimulationSeries {
  const finiteValues = values.filter((value) => Number.isFinite(value));
  const mean = finiteValues.length
    ? finiteValues.reduce((sum, value) => sum + value, 0) / finiteValues.length
    : Number.NaN;
  return {
    id,
    name,
    address: `${id}!A1`,
    values,
    ...(trialIndexes === undefined ? {} : { trialIndexes }),
    statistics: {
      count: finiteValues.length,
      mean,
      median: finiteValues[Math.floor(finiteValues.length / 2)] ?? Number.NaN,
      minimum: finiteValues.length ? Math.min(...finiteValues) : Number.NaN,
      maximum: finiteValues.length ? Math.max(...finiteValues) : Number.NaN,
      percentiles: {},
    },
    histogram: [],
  };
}

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    resultVersion: '1.1.0',
    runId: 'run-0123456789abcdef-0001',
    modelHash: 'fnv1a64:0123456789abcdef',
    createdAt: '2026-08-24T00:00:00.000Z',
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    percentileDirection: 'below',
    runConfiguration: {
      requestedTrials: 5,
      seed: 7,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: true,
      percentileDirection: 'below',
    },
    modelId: 'sensitivity-extraction-contract',
    modelName: '敏感性提取合同',
    seed: 7,
    requestedTrials: 5,
    completedTrials: 5,
    calculationErrors: 0,
    durationMs: 1,
    assumptions: {
      input: series('input', '非线性输入', [1, 2, 3, 4, 5], [0, 1, 2, 3, 4]),
    },
    forecasts: {
      output: series('output', '目标预测', [1, 4, 9, 16, 25], [0, 1, 2, 3, 4]),
    },
    ...overrides,
  };
}

type CsvRow = [string, string, string, string, string];

function csvRows(csv: string): CsvRow[] {
  return csv
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(',') as CsvRow);
}

function rowForField(csv: string, field: string): CsvRow | undefined {
  return csvRows(csv).find((row) => row[2] === field);
}

function rowForSeriesField(csv: string, seriesName: string, field: string): CsvRow | undefined {
  return csvRows(csv).find((row) => row[1] === seriesName && row[2] === field);
}

function formatMetric(value: number): string {
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

describe('敏感性提取 CSV 合同', () => {
  it('保留旧兼容字段，同时导出 Rank Correlation 与 Contribution To Variance', () => {
    const input = [1, 2, 3, 4, 5];
    const forecast = [1, 4, 9, 16, 25];
    const extraction = generateExtraction({
      result: result(),
      workbookName: '敏感性.xlsx',
      types: ['Sensitivity'],
      percentiles: [],
    });
    const expected = sensitivityResults([{ label: '非线性输入', values: input }], forecast)[0]!;
    const pearson = pearsonCorrelation(input, forecast);
    const rows = csvRows(extraction.csv);

    expect(expected.rankCorrelation).toBeCloseTo(1, 12);
    expect(Math.abs(expected.rankCorrelation - pearson)).toBeGreaterThan(0.01);
    expect(rows.map((row) => row[2])).toEqual(expect.arrayContaining([
      '与目标预测的相关系数',
      'Rank Correlation（等级相关）',
      'Contribution To Variance（方差贡献）',
    ]));
    expect(rowForField(extraction.csv, '与目标预测的相关系数')?.[3]).toBe(formatMetric(expected.rankCorrelation));
    expect(rowForField(extraction.csv, '与目标预测的相关系数')?.[3]).not.toBe(formatMetric(pearson));
    expect(rowForField(extraction.csv, 'Rank Correlation（等级相关）')?.[3]).toBe(formatMetric(expected.rankCorrelation));
    expect(Number(rowForField(extraction.csv, 'Contribution To Variance（方差贡献）')?.[3])).toBeCloseTo(expected.contributionToVariance, 12);
    expect(rowForField(extraction.csv, 'lineageStatus')?.[3]).toBe('当前运行谱系');
    expect(rowForField(extraction.csv, 'runId')?.[3]).toBe('run-0123456789abcdef-0001');
    expect(rowForField(extraction.csv, 'modelHash')?.[3]).toBe('fnv1a64:0123456789abcdef');
    expect(rowForField(extraction.csv, 'resultVersion')?.[3]).toBe('1.1.0');
  });

  it('每个假设独立统计有效配对数，并让提取数值与同一内核结果一致', () => {
    const indexes = [0, 1, 2, 3, 4];
    const forecast = [1, 2, 3, 4, 5];
    const first = [1, 2, Number.NaN, 4, 5];
    const second = [5, Number.NaN, 3, Number.POSITIVE_INFINITY, 1];
    const source = result({
      assumptions: {
        first: series('first', '四对输入', first, indexes),
        second: series('second', '三对输入', second, indexes),
      },
      forecasts: { output: series('output', '目标预测', forecast, indexes) },
    });
    const extraction = generateExtraction({ result: source, workbookName: '独立配对', types: ['Sensitivity'], percentiles: [] });
    const expected = sensitivityResults([
      { label: '四对输入', values: first },
      { label: '三对输入', values: second },
    ], forecast);

    expect(rowForSeriesField(extraction.csv, '四对输入', 'Rank Correlation（等级相关）')?.[4]).toContain('同时有效试验数 4');
    expect(rowForSeriesField(extraction.csv, '三对输入', 'Rank Correlation（等级相关）')?.[4]).toContain('同时有效试验数 3');
    for (const metric of expected) {
      expect(rowForSeriesField(extraction.csv, metric.label, 'Rank Correlation（等级相关）')?.[3]).toBe(formatMetric(metric.rankCorrelation));
      expect(rowForSeriesField(extraction.csv, metric.label, 'Contribution To Variance（方差贡献）')?.[3]).toBe(formatMetric(metric.contributionToVariance));
    }
  });

  it('假设与目标都缺失 trialIndexes 时仍 fail-closed，不按压缩数组位置伪造敏感性', () => {
    const missing = result({
      assumptions: { input: series('input', '缺映射输入', [1, 2, 3, 4, 5]) },
      forecasts: { output: series('output', '目标预测', [2, 4, 6, 8, 10]) },
    });
    const csv = generateExtraction({ result: missing, workbookName: '缺失映射', types: ['Sensitivity'], percentiles: [] }).csv;

    expect(csv).toMatch(/全局试验索引.*缺失.*无法对齐/);
    expect(rowForField(csv, '与目标预测的相关系数')?.[3]).toBe('—');
    expect(rowForField(csv, 'Rank Correlation（等级相关）')).toBeUndefined();
    expect(rowForField(csv, 'Contribution To Variance（方差贡献）')).toBeUndefined();
  });

  it('requestedTrials 为 0 时阻断越界的显式全局试验索引', () => {
    const invalid = result({
      requestedTrials: 0,
      completedTrials: 1,
      assumptions: { input: series('input', '输入', [1], [0]) },
      forecasts: { output: series('output', '目标预测', [2], [0]) },
    });
    const csv = generateExtraction({ result: invalid, workbookName: '零试验', types: ['Sensitivity'], percentiles: [] }).csv;

    expect(csv).toContain('结果序列全局试验索引映射无效，无法对齐');
    expect(rowForField(csv, '与目标预测的相关系数')?.[3]).toBe('—');
  });

  it('映射不一致和样本不足时输出中文诊断，不伪造敏感性数值', () => {
    const mismatched = result({
      assumptions: { input: series('input', '错位输入', [1, 2, 3], [0, 2, 4]) },
      forecasts: { output: series('output', '目标预测', [2, 4, 6], [0, 3, 4]) },
    });
    const mismatchCsv = generateExtraction({ result: mismatched, workbookName: '错位映射', types: ['Sensitivity'], percentiles: [] }).csv;
    expect(mismatchCsv).toContain('假设与目标预测的全局试验索引映射不一致，无法对齐');
    expect(rowForField(mismatchCsv, '与目标预测的相关系数')?.[3]).toBe('—');

    const insufficient = result({
      assumptions: { input: series('input', '样本不足输入', [1, Number.NaN], [0, 1]) },
      forecasts: { output: series('output', '目标预测', [2, 4], [0, 1]) },
    });
    const insufficientCsv = generateExtraction({ result: insufficient, workbookName: '样本不足', types: ['Sensitivity'], percentiles: [] }).csv;
    expect(insufficientCsv).toContain('同时有效试验数 1，至少需要 2 个才能计算等级相关');
    expect(rowForField(insufficientCsv, '与目标预测的相关系数')?.[3]).toBe('—');
    expect(rowForField(insufficientCsv, 'Rank Correlation（等级相关）')?.[3]).toBe('—');
    expect(rowForField(insufficientCsv, 'Contribution To Variance（方差贡献）')?.[3]).toBe('0');
  });
});
