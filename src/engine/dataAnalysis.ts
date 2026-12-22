import { createSimulationRunId } from './lineage';
import { buildHistogram, crystalBallPercentile, pearsonCorrelation, spearmanRankCorrelation, summarize } from './statistics';
import type { HistogramBin, SummaryStatistics } from './types';

export const DATA_ANALYSIS_RESULT_VERSION = 'data-analysis-1.0.0' as const;
const DATA_ANALYSIS_ENGINE_VERSION = '0.2.0' as const;
const MAXIMUM_COLUMNS = 128;
const MAXIMUM_CELLS = 250_000;

export type DataAnalysisDataset = {
  sourceWorkbookId: string;
  sourceWorkbookName: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  rowNumbers: number[];
  columns: Array<{
    id: string;
    name: string;
    address: string;
    values: Array<string | number | null>;
  }>;
};

export type DataAnalysisOptions = {
  binCount?: number;
  outlierFenceMultiplier?: number;
};

export type DataAnalysisColumnResult = {
  id: string;
  name: string;
  address: string;
  rowCount: number;
  validCount: number;
  missingCount: number;
  nonNumericCount: number;
  nonFiniteCount: number;
  uniqueCount: number;
  statistics: SummaryStatistics;
  histogram: HistogramBin[];
  outliers: {
    method: 'iqr';
    fenceMultiplier: number;
    lowerFence: number;
    upperFence: number;
    count: number;
    rowNumbers: number[];
  };
};

export type DataAnalysisCorrelationResult = {
  leftId: string;
  leftName: string;
  rightId: string;
  rightName: string;
  pairCount: number;
  pearson: number | null;
  spearman: number | null;
  diagnostic?: string;
};

export type DataAnalysisResult = {
  resultVersion: typeof DATA_ANALYSIS_RESULT_VERSION;
  analysisRunId: string;
  sourceWorkbookId: string;
  sourceWorkbookName: string;
  sourceHash: string;
  sheet: string;
  range: string;
  createdAt: string;
  engineVersion: typeof DATA_ANALYSIS_ENGINE_VERSION;
  randomness: 'none';
  configuration: {
    hasHeader: boolean;
    binCount: number;
    outlierMethod: 'iqr';
    outlierFenceMultiplier: number;
    rowCount: number;
    columnCount: number;
  };
  columns: DataAnalysisColumnResult[];
  correlations: DataAnalysisCorrelationResult[];
  diagnostics: string[];
};

export function analyzeData(dataset: DataAnalysisDataset, options: DataAnalysisOptions = {}): DataAnalysisResult {
  validateDataset(dataset);
  const binCount = normalizeInteger(options.binCount ?? 18, '数据分析直方图箱数', 1, 200);
  const fenceMultiplier = options.outlierFenceMultiplier ?? 1.5;
  if (!Number.isFinite(fenceMultiplier) || fenceMultiplier <= 0 || fenceMultiplier > 100) {
    throw new Error('数据分析 IQR 异常值边界倍数必须是大于 0 且不超过 100 的有限数值。');
  }

  const finiteByColumn = new Map<string, Array<number | null>>();
  const columns = dataset.columns.map((column) => {
    let missingCount = 0;
    let nonNumericCount = 0;
    let nonFiniteCount = 0;
    const aligned = column.values.map((value) => {
      if (value === null || (typeof value === 'string' && value.trim() === '')) {
        missingCount += 1;
        return null;
      }
      if (typeof value !== 'number') {
        nonNumericCount += 1;
        return null;
      }
      if (!Number.isFinite(value)) {
        nonFiniteCount += 1;
        return null;
      }
      return value;
    });
    finiteByColumn.set(column.id, aligned);
    const values = aligned.filter((value): value is number => value !== null);
    if (!values.length) return null;
    const statistics = summarize(values);
    const sorted = [...values].sort((left, right) => left - right);
    const q1 = crystalBallPercentile(sorted, 0.25);
    const q3 = crystalBallPercentile(sorted, 0.75);
    const iqr = q3 - q1;
    const lowerFence = q1 - fenceMultiplier * iqr;
    const upperFence = q3 + fenceMultiplier * iqr;
    const outlierRows = aligned.flatMap((value, index) => value !== null && (value < lowerFence || value > upperFence) ? [dataset.rowNumbers[index]!] : []);
    const histogram = buildHistogram(values, binCount);
    const columnResult = {
      id: column.id,
      name: column.name,
      address: column.address,
      rowCount: dataset.rowNumbers.length,
      validCount: values.length,
      missingCount,
      nonNumericCount,
      nonFiniteCount,
      uniqueCount: new Set(values).size,
      statistics,
      histogram,
      outliers: {
        method: 'iqr',
        fenceMultiplier,
        lowerFence,
        upperFence,
        count: outlierRows.length,
        rowNumbers: outlierRows,
      },
    } satisfies DataAnalysisColumnResult;
    validateColumnResult(columnResult);
    return columnResult;
  }).filter((column): column is DataAnalysisColumnResult => column !== null);

  if (!columns.length) throw new Error('数据分析区域中没有包含有限数值的列。');
  const resultIds = new Set(columns.map((column) => column.id));
  const correlations: DataAnalysisCorrelationResult[] = [];
  for (let leftIndex = 0; leftIndex < dataset.columns.length; leftIndex += 1) {
    const leftColumn = dataset.columns[leftIndex]!;
    if (!resultIds.has(leftColumn.id)) continue;
    for (let rightIndex = leftIndex + 1; rightIndex < dataset.columns.length; rightIndex += 1) {
      const rightColumn = dataset.columns[rightIndex]!;
      if (!resultIds.has(rightColumn.id)) continue;
      const leftAligned = finiteByColumn.get(leftColumn.id)!;
      const rightAligned = finiteByColumn.get(rightColumn.id)!;
      const left: number[] = [];
      const right: number[] = [];
      for (let row = 0; row < dataset.rowNumbers.length; row += 1) {
        const leftValue = leftAligned[row];
        const rightValue = rightAligned[row];
        if (leftValue !== null && rightValue !== null) {
          left.push(leftValue!);
          right.push(rightValue!);
        }
      }
      const hasConstantColumn = left.length >= 2 && (new Set(left).size < 2 || new Set(right).size < 2);
      const pearson = left.length >= 2 && !hasConstantColumn ? finiteCorrelation(pearsonCorrelation(left, right)) : null;
      const spearman = left.length >= 2 && !hasConstantColumn ? finiteCorrelation(spearmanRankCorrelation(left, right)) : null;
      correlations.push({
        leftId: leftColumn.id,
        leftName: leftColumn.name,
        rightId: rightColumn.id,
        rightName: rightColumn.name,
        pairCount: left.length,
        pearson,
        spearman,
        ...((pearson === null || spearman === null)
          ? { diagnostic: left.length < 2 ? '同时有效样本少于 2 对，不能计算相关系数。' : '至少一列为常量或相关系数不可有限表示。' }
          : {}),
      });
    }
  }

  const sourceHash = dataAnalysisSourceHash(dataset);
  const createdAt = new Date().toISOString();
  return {
    resultVersion: DATA_ANALYSIS_RESULT_VERSION,
    analysisRunId: `${createSimulationRunId(sourceHash, createdAt, 0, dataset.rowNumbers.length, 'data-analysis')}-data`,
    sourceWorkbookId: dataset.sourceWorkbookId,
    sourceWorkbookName: dataset.sourceWorkbookName,
    sourceHash,
    sheet: dataset.sheet,
    range: dataset.range,
    createdAt,
    engineVersion: DATA_ANALYSIS_ENGINE_VERSION,
    randomness: 'none',
    configuration: {
      hasHeader: dataset.hasHeader,
      binCount,
      outlierMethod: 'iqr',
      outlierFenceMultiplier: fenceMultiplier,
      rowCount: dataset.rowNumbers.length,
      columnCount: dataset.columns.length,
    },
    columns,
    correlations,
    diagnostics: ['当前结果为产品自主确定性数据分析证据；未采集 Oracle Data Analysis 统计口径、图形或导出黄金，不声明 Oracle 一致。'],
  };
}

/**
 * Recomputes the deterministic analysis payload against the caller's current
 * range. The recomputation's generated identity and timestamp are intentionally
 * excluded because consumers use this helper only to detect coherent result
 * tampering.
 */
export function auditDataAnalysisDeterministicPayload(
  result: DataAnalysisResult,
  dataset: DataAnalysisDataset,
): string[] {
  try {
    const expected = analyzeData(dataset, {
      binCount: result.configuration.binCount,
      outlierFenceMultiplier: result.configuration.outlierFenceMultiplier,
    });
    const normalize = (value: DataAnalysisResult) => JSON.stringify(value, (key, nested) => (
      key === 'analysisRunId' || key === 'createdAt' ? undefined : nested
    ));
    return normalize(result) === normalize(expected)
      ? []
      : ['数据分析结果与当前区域的确定性重算结果不一致。'];
  } catch (error) {
    return [`数据分析结果无法由当前区域重算：${error instanceof Error ? error.message : '未知错误'}。`];
  }
}

function validateDataset(dataset: DataAnalysisDataset): void {
  if (!dataset || typeof dataset !== 'object') throw new Error('数据分析输入必须是数据集对象。');
  if (![dataset.sourceWorkbookId, dataset.sourceWorkbookName, dataset.sheet, dataset.range].every((value) => typeof value === 'string' && value.trim())) {
    throw new Error('数据分析来源工作簿、工作表和区域不能为空。');
  }
  if (!Array.isArray(dataset.rowNumbers) || !dataset.rowNumbers.length || dataset.rowNumbers.some((row, index) => !Number.isSafeInteger(row) || row < 1 || (index > 0 && row <= dataset.rowNumbers[index - 1]!))) {
    throw new Error('数据分析行号必须是非空、严格递增的 Excel 正整数。');
  }
  if (!Array.isArray(dataset.columns) || !dataset.columns.length || dataset.columns.length > MAXIMUM_COLUMNS) {
    throw new Error(`数据分析列数必须为 1 到 ${MAXIMUM_COLUMNS}。`);
  }
  const cellCount = dataset.rowNumbers.length * dataset.columns.length;
  if (!Number.isSafeInteger(cellCount) || cellCount > MAXIMUM_CELLS) throw new Error(`数据分析区域不能超过 ${MAXIMUM_CELLS.toLocaleString('zh-CN')} 个数据单元格。`);
  const ids = new Set<string>();
  for (const column of dataset.columns) {
    if (!column || typeof column.id !== 'string' || !column.id.trim() || ids.has(column.id)) throw new Error('数据分析列标识不能为空且不能重复。');
    ids.add(column.id);
    if (typeof column.name !== 'string' || !column.name.trim() || typeof column.address !== 'string' || !column.address.trim()) throw new Error('数据分析列名称和地址不能为空。');
    if (!Array.isArray(column.values) || column.values.length !== dataset.rowNumbers.length) throw new Error(`数据分析列“${column.name}”的值数量与行号数量不一致。`);
    if (column.values.some((value) => value !== null && typeof value !== 'number' && typeof value !== 'string')) throw new Error(`数据分析列“${column.name}”包含不受支持的单元格类型。`);
  }
}

function normalizeInteger(value: number, label: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error(`${label}必须是 ${minimum} 到 ${maximum} 之间的安全整数。`);
  return value;
}

function validateColumnResult(column: DataAnalysisColumnResult): void {
  const statistics = column.statistics;
  const required = [statistics.count, statistics.mean, statistics.median, statistics.minimum, statistics.maximum, ...Object.values(statistics.percentiles)];
  const optional = [statistics.mode, statistics.variance, statistics.standardDeviation, statistics.coefficientOfVariation, statistics.range, statistics.skewness, statistics.kurtosis, statistics.meanStandardError]
    .filter((value): value is number => value !== undefined);
  if (![...required, ...optional, column.outliers.lowerFence, column.outliers.upperFence].every(Number.isFinite)
    || column.outliers.lowerFence > column.outliers.upperFence) {
    throw new Error(`数据分析列“${column.name}”的统计量或 IQR 异常值边界不能有限表示。`);
  }
  if (!column.histogram.length
    || column.histogram.some((bin) => ![bin.minimum, bin.maximum, bin.count].every(Number.isFinite))
    || column.histogram.reduce((total, bin) => total + bin.count, 0) !== column.validCount) {
    throw new Error(`数据分析列“${column.name}”的直方图无效或计数与有效样本数不一致。`);
  }
}

function finiteCorrelation(value: number): number | null {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : null;
}

/**
 * Computes the stable source identity for a data-analysis dataset without
 * running any statistics. Consumers may use this to bind a queued analysis
 * request to the exact workbook range that will later be recomputed.
 */
export function dataAnalysisSourceHash(dataset: DataAnalysisDataset): string {
  validateDataset(dataset);
  // JSON.stringify coerces NaN and +/-Infinity to null.  Preserve an explicit
  // typed marker for non-finite cells so missing values and non-finite values
  // cannot share a sourceHash, while finite-input hashes remain unchanged.
  const serialized = JSON.stringify({
    sourceWorkbookId: dataset.sourceWorkbookId,
    sourceWorkbookName: dataset.sourceWorkbookName,
    sheet: dataset.sheet,
    range: dataset.range,
    hasHeader: dataset.hasHeader,
    rowNumbers: dataset.rowNumbers,
    columns: dataset.columns,
  }, (_key, value: unknown) => {
    if (typeof value !== 'number' || Number.isFinite(value)) return value;
    return { __dataAnalysisNumber: Number.isNaN(value) ? 'NaN' : value < 0 ? '-Infinity' : 'Infinity' };
  });
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(serialized)) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `fnv1a64:${hash.toString(16).padStart(16, '0')}`;
}
