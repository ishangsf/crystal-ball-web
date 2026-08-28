import { describe, expect, it } from 'vitest';
import { analyzeData, type DataAnalysisDataset } from '../src/engine/dataAnalysis';
import { buildHistogram } from '../src/engine/statistics';

function dataset(columns: DataAnalysisDataset['columns'], rowNumbers = Array.from({ length: columns[0]?.values.length ?? 0 }, (_, index) => index + 2)): DataAnalysisDataset {
  return {
    sourceWorkbookId: 'workbook-data-analysis',
    sourceWorkbookName: '数据分析合同.xlsx',
    sheet: '数据',
    range: `数据!A1:${String.fromCharCode(64 + columns.length)}${rowNumbers.length + 1}`,
    hasHeader: true,
    rowNumbers,
    columns,
  };
}

function column(id: string, values: Array<string | number | null>, name = id.toUpperCase()) {
  return { id, name, address: `数据!${name}2:${name}${values.length + 1}`, values };
}

describe('确定性数据分析统计与质量合同', () => {
  it('区分 missing/nonNumeric/nonFinite/valid/unique，并保留 IQR 异常值的原始 Excel 行号', () => {
    const result = analyzeData(dataset([
      column('quality', [1, 2, 3, 4, 100, null, '文本', Number.POSITIVE_INFINITY], 'A'),
    ]), { binCount: 5, outlierFenceMultiplier: 1.5 });
    const quality = result.columns[0]!;

    expect(quality).toMatchObject({
      rowCount: 8,
      validCount: 5,
      missingCount: 1,
      nonNumericCount: 1,
      nonFiniteCount: 1,
      uniqueCount: 5,
    });
    expect(quality.outliers).toEqual({
      method: 'iqr',
      fenceMultiplier: 1.5,
      lowerFence: -1,
      upperFence: 7,
      count: 1,
      rowNumbers: [6],
    });
    expect(quality.histogram).toHaveLength(5);
    expect(quality.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(quality.validCount);
    expect(quality.histogram).toEqual(buildHistogram([1, 2, 3, 4, 100], 5));
  });

  it('计算均值、中位数、样本方差/标准差、偏度、Pearson 峰度、极值与 nearest-rank 百分位', () => {
    const result = analyzeData(dataset([column('clean', [1, 2, 3, 4, 5], 'A')]));
    const statistics = result.columns[0]!.statistics;

    expect(statistics.count).toBe(5);
    expect(statistics.mean).toBe(3);
    expect(statistics.median).toBe(3);
    expect(statistics.variance).toBe(2.5);
    expect(statistics.standardDeviation).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(statistics.skewness).toBe(0);
    expect(statistics.kurtosis).toBeCloseTo(1.088, 12);
    expect(statistics.minimum).toBe(1);
    expect(statistics.maximum).toBe(5);
    expect(statistics.percentiles).toEqual({ p10: 1, p25: 2, p50: 3, p75: 4, p90: 5 });
  });

  it('相关性只使用同一原始行同时有限的 pair，不会分别压缩列后错配', () => {
    const result = analyzeData(dataset([
      column('x', [1, null, 3, 4, 5, '缺失', 7, 8], 'A'),
      column('y', [10, 20, null, 40, 50, 60, 70, 80], 'B'),
    ]));
    const correlation = result.correlations[0]!;

    expect(correlation).toMatchObject({ leftId: 'x', rightId: 'y', pairCount: 5 });
    expect(correlation.pearson).toBeCloseTo(1, 12);
    expect(correlation.spearman).toBeCloseTo(1, 12);
    expect(correlation.diagnostic).toBeUndefined();
  });

  it('Spearman 对重复值使用平均秩，并保留正负关系方向', () => {
    const tied = analyzeData(dataset([
      column('x', [1, 2, 2, 4], 'A'),
      column('y', [1, 2, 3, 4], 'B'),
    ])).correlations[0]!;
    expect(tied.pairCount).toBe(4);
    // ranks(x)=[1,2.5,2.5,4]，ranks(y)=[1,2,3,4]
    expect(tied.spearman).toBeCloseTo(0.9486832980505138, 12);

    const negative = analyzeData(dataset([
      column('x', [1, 2, 3, 4], 'A'),
      column('y', [8, 6, 4, 2], 'B'),
    ])).correlations[0]!;
    expect(negative).toMatchObject({ pairCount: 4 });
    expect(negative.pearson).toBeCloseTo(-1, 12);
    expect(negative.spearman).toBeCloseTo(-1, 12);
  });

  it('常量列与同时有效样本不足分别返回 null 和明确诊断', () => {
    const constant = analyzeData(dataset([
      column('x', [1, 2, 3], 'A'),
      column('constant', [5, 5, 5], 'B'),
    ])).correlations[0]!;
    expect(constant).toMatchObject({ pairCount: 3, pearson: null, spearman: null });
    expect(constant.diagnostic).toMatch(/常量或相关系数不可有限表示/);

    const insufficient = analyzeData(dataset([
      column('x', [1, null, null], 'A'),
      column('y', [2, 3, null], 'B'),
    ])).correlations[0]!;
    expect(insufficient).toMatchObject({ pairCount: 1, pearson: null, spearman: null });
    expect(insufficient.diagnostic).toMatch(/同时有效样本少于 2 对/);
  });

  it('同一来源生成固定 sourceHash、独立 analysisRunId，并记录无随机性的完整配置谱系', () => {
    const source = dataset([column('x', [1, 2, 3, 4], 'A')]);
    const first = analyzeData(source, { binCount: 7, outlierFenceMultiplier: 2 });
    const second = analyzeData(structuredClone(source), { binCount: 7, outlierFenceMultiplier: 2 });
    const changed = structuredClone(source);
    changed.columns[0]!.values[0] = 99;

    expect(first.sourceHash).toBe('fnv1a64:31733c9077dec25d');
    expect(second.sourceHash).toBe(first.sourceHash);
    expect(analyzeData(changed).sourceHash).not.toBe(first.sourceHash);
    expect(second.analysisRunId).not.toBe(first.analysisRunId);
    expect(first.analysisRunId).toMatch(/^run-.*-data$/);
    expect(first).toMatchObject({
      resultVersion: 'data-analysis-1.0.0',
      engineVersion: '0.2.0',
      randomness: 'none',
      sourceWorkbookId: source.sourceWorkbookId,
      sourceWorkbookName: source.sourceWorkbookName,
      sheet: source.sheet,
      range: source.range,
      configuration: {
        hasHeader: true,
        binCount: 7,
        outlierMethod: 'iqr',
        outlierFenceMultiplier: 2,
        rowCount: 4,
        columnCount: 1,
      },
    });
    expect(Number.isNaN(Date.parse(first.createdAt))).toBe(false);
  });

  it('极端有限端点导致统计量溢出时明确拒绝，不输出非有限伪结果', () => {
    expect(() => analyzeData(
      dataset([column('extreme', [-Number.MAX_VALUE, 0, Number.MAX_VALUE], 'A')]),
      { binCount: 18 },
    )).toThrow(/统计量或 IQR 异常值边界不能有限表示/);
  });
});

describe('确定性数据分析输入边界', () => {
  const valid = () => dataset([column('x', [1, 2, 3], 'A')]);

  it.each([
    { label: '非对象', mutate: () => null, message: /输入必须是数据集对象/ },
    { label: '空工作簿 id', mutate: () => ({ ...valid(), sourceWorkbookId: '' }), message: /来源工作簿、工作表和区域不能为空/ },
    { label: '空行号', mutate: () => ({ ...valid(), rowNumbers: [] }), message: /行号必须是非空、严格递增/ },
    { label: '零行号', mutate: () => ({ ...valid(), rowNumbers: [0, 2, 3] }), message: /行号必须是非空、严格递增/ },
    { label: '重复行号', mutate: () => ({ ...valid(), rowNumbers: [2, 2, 3] }), message: /行号必须是非空、严格递增/ },
    { label: '倒序行号', mutate: () => ({ ...valid(), rowNumbers: [3, 2, 1] }), message: /行号必须是非空、严格递增/ },
    { label: '非安全行号', mutate: () => ({ ...valid(), rowNumbers: [1, 2, Number.MAX_SAFE_INTEGER + 1] }), message: /行号必须是非空、严格递增/ },
    { label: '空列', mutate: () => ({ ...valid(), columns: [] }), message: /列数必须为 1 到 128/ },
    { label: '空列 id', mutate: () => ({ ...valid(), columns: [{ ...valid().columns[0]!, id: '' }] }), message: /列标识不能为空且不能重复/ },
    { label: '重复列 id', mutate: () => ({ ...valid(), columns: [valid().columns[0]!, { ...valid().columns[0]!, name: 'B', address: '数据!B2:B4' }] }), message: /列标识不能为空且不能重复/ },
    { label: '空列名称', mutate: () => ({ ...valid(), columns: [{ ...valid().columns[0]!, name: '' }] }), message: /列名称和地址不能为空/ },
    { label: '值长度错配', mutate: () => ({ ...valid(), columns: [{ ...valid().columns[0]!, values: [1] }] }), message: /值数量与行号数量不一致/ },
    { label: '不支持类型', mutate: () => ({ ...valid(), columns: [{ ...valid().columns[0]!, values: [1, true, 3] }] }), message: /不受支持的单元格类型/ },
  ])('$label 被拒绝', ({ mutate, message }) => {
    expect(() => analyzeData(mutate() as DataAnalysisDataset)).toThrow(message);
  });

  it('拒绝超过列上限和总单元格上限的数据集', () => {
    const tooManyColumns = Array.from({ length: 129 }, (_, index) => column(`c${index}`, [index], `C${index}`));
    expect(() => analyzeData(dataset(tooManyColumns, [2]))).toThrow(/列数必须为 1 到 128/);

    const rows = Array.from({ length: 1_954 }, (_, index) => index + 1);
    const tooManyCells = Array.from({ length: 128 }, (_, index) => column(`c${index}`, Array.from({ length: rows.length }, () => index), `C${index}`));
    expect(() => analyzeData(dataset(tooManyCells, rows))).toThrow(/不能超过 250,000 个数据单元格/);
  });

  it('所有列均无有限数值时拒绝生成空分析', () => {
    expect(() => analyzeData(dataset([
      column('empty', [null, '', '文本'], 'A'),
      column('nonfinite', [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY], 'B'),
    ]))).toThrow(/没有包含有限数值的列/);
  });

  it.each([
    { label: '零箱', options: { binCount: 0 }, message: /箱数必须是 1 到 200 之间的安全整数/ },
    { label: '超限箱', options: { binCount: 201 }, message: /箱数必须是 1 到 200 之间的安全整数/ },
    { label: '非整数箱', options: { binCount: 1.5 }, message: /箱数必须是 1 到 200 之间的安全整数/ },
    { label: '非有限箱', options: { binCount: Number.NaN }, message: /箱数必须是 1 到 200 之间的安全整数/ },
    { label: '零 fence', options: { outlierFenceMultiplier: 0 }, message: /边界倍数必须是大于 0 且不超过 100/ },
    { label: '超限 fence', options: { outlierFenceMultiplier: 101 }, message: /边界倍数必须是大于 0 且不超过 100/ },
    { label: '非有限 fence', options: { outlierFenceMultiplier: Number.POSITIVE_INFINITY }, message: /边界倍数必须是大于 0 且不超过 100/ },
  ])('$label 配置被拒绝', ({ options, message }) => {
    expect(() => analyzeData(valid(), options)).toThrow(message);
  });
});
