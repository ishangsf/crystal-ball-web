import type { ModelObject } from '../types';
import { hasCompleteSimulationLineage } from '../engine/lineage';
import type { HistogramBin, SimulationResult, SimulationSeries, SimulationRunConfiguration, SummaryStatistics } from '../engine/types';
import type { ScenarioAnalysisResult } from '../engine/scenarios';
import type { PredictorResult } from '../engine/timeSeries';
import { auditBootstrapDeterministicPayload, type BootstrapResult } from '../engine/bootstrap';
import { auditDataAnalysisDeterministicPayload, type DataAnalysisDataset, type DataAnalysisResult } from '../engine/dataAnalysis';
import type { TwoDimensionalForecastSeries, TwoDimensionalSimulationResult } from '../engine/twoDimensional';
import type { TornadoAnalysisResult } from '../engine/tornado';
import { addOnlineStatistics, buildHistogram, createOnlineStatistics, summarizeOnline } from '../engine/statistics';
import { auditScenarioMapping } from './scenarioResultContract';
import { auditPredictorResult } from './predictorResultContract';

export type ReportFormat = 'html' | 'csv';

export type PredictorExecutionLineage =
  | {
      executionMode: 'server';
      taskId: string;
      modelVersion: string;
      requestedWorkUnits: number;
      completedWorkUnits: number;
      randomSeed: 0;
    }
  | { executionMode: 'offline' | 'snapshot' };

export type ReportInput = {
  result: SimulationResult;
  workbookName: string;
  reportType: string;
  sections: readonly string[];
  decisionVariables?: readonly Pick<ModelObject, 'id' | 'name' | 'address'>[];
  /** Optional scenario result to include when the scenario section is selected. */
  scenarioResult?: ScenarioAnalysisResult;
  /** Alias retained for callers that use the analysis terminology. */
  scenarioAnalysis?: ScenarioAnalysisResult;
  /** Optional autonomous Predictor result; never inferred from simulation forecasts. */
  predictorResult?: PredictorResult;
  /** Execution provenance for the audited Predictor result. */
  predictorExecutionLineage?: PredictorExecutionLineage;
  /** Optional completed Bootstrap result bound to the supplied simulation. */
  bootstrapResult?: BootstrapResult;
  /** Optional completed deterministic Data Analysis result. */
  dataAnalysisResult?: DataAnalysisResult;
  /** Optional current range used to recheck Data Analysis before export. */
  dataAnalysisDataset?: DataAnalysisDataset;
  /** Optional completed two-dimensional simulation result. */
  twoDimensionalResult?: TwoDimensionalSimulationResult;
  /** Optional completed Tornado analysis bound to the supplied simulation. */
  tornadoResult?: TornadoAnalysisResult;
};

export type GeneratedReport = {
  baseName: string;
  html: string;
  csv: string;
  rows: ReportRow[];
};

export type ReportRow = [string, string, string, string];

export type ReportLineage = {
  status: 'current' | 'legacy';
  diagnostic: string;
  runId?: string;
  modelHash?: string;
  resultVersion?: string;
  createdAt?: string;
  runConfiguration?: SimulationRunConfiguration;
};

export const REPORT_SECTIONS = [
  'Model summary',
  'Assumptions',
  'Decision variables',
  'Forecasts',
  'Charts',
  'Statistics',
  'Percentiles',
  'Scenario analysis',
  'Bootstrap',
  'Data Analysis',
  'Two-dimensional simulation',
  'Two-Dimensional Simulation',
  '二维仿真',
  '数据分析',
  '自助法',
  'Tornado analysis',
  '龙卷风分析',
] as const;

const sectionLabels: Record<string, string> = {
  'Model summary': '模型摘要',
  Assumptions: '假设',
  'Decision variables': '决策变量',
  Forecasts: '预测',
  Charts: '图表',
  Statistics: '统计量',
  Percentiles: '百分位数',
  'Scenario analysis': '情景分析',
  'Scenario Analysis': '情景分析',
  '情景分析': '情景分析',
  Predictor: '时间序列预测',
  Bootstrap: '自助法',
  'Data Analysis': '数据分析',
  'Two-dimensional simulation': '二维仿真',
  'Two-Dimensional Simulation': '二维仿真',
  '二维仿真': '二维仿真',
  '数据分析': '数据分析',
  '自助法': '自助法',
  'Tornado analysis': '龙卷风分析',
  '龙卷风分析': '龙卷风分析',
};

const reportTypeLabels: Record<string, string> = {
  Assumptions: '假设',
  'Decision Variables': '决策变量',
  Forecasts: '预测',
  Full: '完整报告',
  Index: '索引',
  Custom: '自定义',
  OptQuest: '优化求解',
  Predictor: '时间序列预测',
};

function escapeHtml(value: unknown): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export type AnalysisResultAudit = {
  valid: boolean;
  issues: string[];
};

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function validHash(value: unknown): value is string {
  return typeof value === 'string' && /^fnv1a64:[0-9a-f]{16}$/i.test(value);
}

function validSafeCount(value: unknown, minimum = 0): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
}

function validOptionalFinite(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

function validSummaryStatistics(value: SummaryStatistics | undefined, expectedCount?: number): boolean {
  if (!value || !validSafeCount(value.count, 1) || (expectedCount !== undefined && value.count !== expectedCount)) return false;
  if (![value.mean, value.median, value.minimum, value.maximum].every(Number.isFinite) || value.minimum > value.maximum) return false;
  const percentiles = value.percentiles as Record<string, unknown> | undefined;
  if (!percentiles || typeof percentiles !== 'object' || Object.keys(percentiles).length === 0
    || Object.values(percentiles).some((item) => typeof item !== 'number' || !Number.isFinite(item))) return false;
  return [value.mode, value.variance, value.standardDeviation, value.coefficientOfVariation, value.range, value.skewness, value.kurtosis, value.meanStandardError]
    .every(validOptionalFinite);
}

function validHistogram(histogram: HistogramBin[] | undefined, expectedCount?: number): boolean {
  if (!Array.isArray(histogram) || histogram.length === 0) return false;
  let totalCount = 0;
  for (const bin of histogram) {
    if (!bin || !Number.isFinite(bin.minimum) || !Number.isFinite(bin.maximum) || bin.minimum > bin.maximum
      || !validSafeCount(bin.count) || (bin.width !== undefined && (!Number.isFinite(bin.width) || bin.width < 0))) return false;
    if ([bin.probability, bin.cumulativeProbability, bin.reverseCumulativeProbability].some((item) => item !== undefined && (!Number.isFinite(item) || item < 0 || item > 1))) return false;
    if (bin.density !== undefined && (!Number.isFinite(bin.density) || bin.density < 0)) return false;
    if ([bin.cumulativeCount, bin.reverseCumulativeCount].some((item) => item !== undefined && !validSafeCount(item))) return false;
    totalCount += bin.count;
    if (!Number.isSafeInteger(totalCount)) return false;
    if (bin.probability !== undefined && bin.probability !== bin.count / (expectedCount ?? totalCount)) return false;
    if (bin.cumulativeCount !== undefined && bin.cumulativeCount !== totalCount) return false;
    if (bin.cumulativeProbability !== undefined && expectedCount !== undefined && bin.cumulativeProbability !== bin.cumulativeCount! / expectedCount) return false;
    if (bin.reverseCumulativeCount !== undefined && expectedCount !== undefined && bin.reverseCumulativeCount !== expectedCount - totalCount + bin.count) return false;
    if (bin.reverseCumulativeProbability !== undefined && expectedCount !== undefined && bin.reverseCumulativeProbability !== bin.reverseCumulativeCount! / expectedCount) return false;
  }
  return expectedCount === undefined || totalCount === expectedCount;
}

function validFiniteValues(values: readonly number[] | undefined, expectedLength?: number): boolean {
  return Array.isArray(values) && (expectedLength === undefined || values.length === expectedLength) && values.every(Number.isFinite);
}

function validStrictIndexes(indexes: readonly number[] | undefined, expectedLength: number, contiguous = false, upperBound?: number): boolean {
  return Array.isArray(indexes) && indexes.length === expectedLength && indexes.every((index, position) => Number.isSafeInteger(index)
    && index >= 0
    && (upperBound === undefined || index < upperBound)
    && (position === 0 || index > indexes[position - 1]!)
    && (!contiguous || index === position));
}

function validSimulationRunConfiguration(configuration: SimulationRunConfiguration | undefined): boolean {
  return Boolean(configuration
    && validSafeCount(configuration.requestedTrials)
    && Number.isFinite(configuration.seed)
    && (configuration.samplingMethod === 'monte-carlo' || configuration.samplingMethod === 'latin-hypercube')
    && typeof configuration.useSameRandomNumbers === 'boolean'
    && (configuration.percentileDirection === 'below' || configuration.percentileDirection === 'above'));
}

function validBootstrapStatistics(result: BootstrapResult): string[] {
  const issues: string[] = [];
  const configuration = result.configuration;
  if (result.resultVersion !== 'bootstrap-1.0.0' || !nonBlank(result.bootstrapRunId) || !nonBlank(result.sourceRunId)
    || !validHash(result.modelHash) || !validDate(result.createdAt) || !nonBlank(result.engineVersion)
    || !nonBlank(result.sourceResultVersion)) issues.push('Bootstrap 结果谱系字段无效');
  if (!configuration || !Number.isSafeInteger(configuration.seed) || !validSafeCount(configuration.requestedResamples, 2)
    || !validSafeCount(configuration.sampleSize, 1) || !['mean', 'median', 'standard-deviation', 'percentile'].includes(configuration.statistic)
    || (configuration.percentile !== undefined && (!Number.isFinite(configuration.percentile) || configuration.percentile < 0 || configuration.percentile > 1))
    || !Number.isFinite(configuration.confidenceLevel) || configuration.confidenceLevel <= 0 || configuration.confidenceLevel >= 1
    || configuration.confidenceIntervalMethod !== 'percentile') issues.push('Bootstrap 配置字段无效');
  if (!validSafeCount(result.sourceCompletedTrials, 1)
    || !validSafeCount(result.completedResamples) || !validSafeCount(result.failedResamples)
    || result.completedResamples !== configuration?.requestedResamples || result.failedResamples !== 0
    || !validFiniteValues(result.values, result.completedResamples) || result.completedResamples < 2) issues.push('Bootstrap 重采样值不完整或包含非有限值');
  if (![result.observedStatistic, result.bootstrapMean, result.bias, result.standardError].every(Number.isFinite)) issues.push('Bootstrap 汇总统计量包含非有限值');
  const interval = result.confidenceInterval;
  if (!interval || interval.method !== 'percentile' || !Number.isFinite(interval.level) || interval.level <= 0 || interval.level >= 1
    || !Number.isFinite(interval.lower) || !Number.isFinite(interval.upper) || interval.lower > interval.upper
    || interval.level !== configuration?.confidenceLevel) issues.push('Bootstrap 置信区间字段无效');
  if (!validSummaryStatistics(result.statistics, result.values?.length) || !validHistogram(result.histogram, result.values?.length)) issues.push('Bootstrap 统计量或直方图包含非有限值');
  if (!result.source || (result.source.kind !== 'forecast' && result.source.kind !== 'assumption') || !nonBlank(result.source.id)
    || !nonBlank(result.source.name) || !nonBlank(result.source.address) || !validStrictIndexes(result.source.trialIndexes, result.sourceCompletedTrials, false, result.sourceCompletedTrials)) {
    issues.push('Bootstrap 来源序列或全局索引无效');
  }
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((diagnostic) => typeof diagnostic !== 'string')) issues.push('Bootstrap diagnostics 无效');
  return issues;
}

export function auditBootstrapResult(result: BootstrapResult | undefined, source: SimulationResult): AnalysisResultAudit {
  if (!result) return { valid: false, issues: ['没有结果'] };
  const issues = validBootstrapStatistics(result);
  if (!hasCompleteSimulationLineage(source)) issues.push('当前仿真来源谱系不完整');
  if (result.sourceRunId !== source.runId || result.modelHash !== source.modelHash || result.sourceResultVersion !== source.resultVersion) issues.push('结果来源运行谱系与当前仿真不一致');
  if (result.sourceCompletedTrials !== source.completedTrials) issues.push('来源完成试验数与当前仿真不一致');
  if (!validSimulationRunConfiguration(source.runConfiguration) || !validSimulationRunConfiguration(result.sourceRunConfiguration)
    || JSON.stringify(result.sourceRunConfiguration) !== JSON.stringify(source.runConfiguration)) issues.push('来源运行配置与当前仿真不一致');
  const currentSource = result.source?.kind === 'forecast' ? source.forecasts[result.source.id] : source.assumptions[result.source.id];
  if (!currentSource || !validFiniteValues(currentSource.values, source.completedTrials) || currentSource.name !== result.source.name
    || currentSource.address !== result.source.address || !validStrictIndexes(currentSource.trialIndexes, currentSource.values.length, false, source.completedTrials)
    || JSON.stringify(currentSource.trialIndexes) !== JSON.stringify(result.source.trialIndexes)) issues.push('来源序列或全局试验索引与当前仿真不一致');
  if (configurationSampleSize(result) > (currentSource?.values.length ?? 0)) issues.push('Bootstrap 样本量超过来源序列长度');
  issues.push(...auditBootstrapDeterministicPayload(result, source));
  return { valid: issues.length === 0, issues };
}

function configurationSampleSize(result: BootstrapResult): number {
  return result.configuration && validSafeCount(result.configuration.sampleSize) ? result.configuration.sampleSize : Number.POSITIVE_INFINITY;
}

function validDataAnalysisColumn(column: DataAnalysisResult['columns'][number], rowCount: number, binCount: number, fenceMultiplier: number): boolean {
  if (!column || typeof column !== 'object') return false;
  const counts = [column.rowCount, column.validCount, column.missingCount, column.nonNumericCount, column.nonFiniteCount, column.uniqueCount];
  if (!nonBlank(column.id) || !nonBlank(column.name) || !nonBlank(column.address) || counts.some((item) => !validSafeCount(item))
    || column.rowCount !== rowCount || column.validCount + column.missingCount + column.nonNumericCount + column.nonFiniteCount !== rowCount
    || column.uniqueCount > column.validCount) return false;
  if (!validSummaryStatistics(column.statistics, column.validCount) || !validHistogram(column.histogram, column.validCount)
    || column.histogram.length !== (column.statistics.minimum === column.statistics.maximum ? 1 : binCount)) return false;
  const outliers = column.outliers;
  return Boolean(outliers && outliers.method === 'iqr' && Number.isFinite(outliers.fenceMultiplier) && outliers.fenceMultiplier > 0
    && outliers.fenceMultiplier <= 100 && outliers.fenceMultiplier === fenceMultiplier
    && Number.isFinite(outliers.lowerFence) && Number.isFinite(outliers.upperFence) && outliers.lowerFence <= outliers.upperFence
    && validSafeCount(outliers.count) && Array.isArray(outliers.rowNumbers) && outliers.rowNumbers.length === outliers.count
    && outliers.rowNumbers.every((row) => validSafeCount(row, 1)));
}

export function auditDataAnalysisResult(result: DataAnalysisResult | undefined, dataset?: DataAnalysisDataset): AnalysisResultAudit {
  if (!result) return { valid: false, issues: ['没有结果'] };
  const configuration = result.configuration;
  const issues: string[] = [];
  if (result.resultVersion !== 'data-analysis-1.0.0' || !nonBlank(result.analysisRunId) || !nonBlank(result.sourceWorkbookId)
    || !nonBlank(result.sourceWorkbookName) || !validHash(result.sourceHash) || !nonBlank(result.sheet) || !nonBlank(result.range)
    || !validDate(result.createdAt) || !nonBlank(result.engineVersion) || result.randomness !== 'none') issues.push('数据分析来源或无随机性谱系字段无效');
  if (!configuration || typeof configuration.hasHeader !== 'boolean' || !validSafeCount(configuration.binCount, 1) || configuration.binCount > 200
    || configuration.outlierMethod !== 'iqr' || !Number.isFinite(configuration.outlierFenceMultiplier) || configuration.outlierFenceMultiplier <= 0
    || configuration.outlierFenceMultiplier > 100
    || !validSafeCount(configuration.rowCount, 1) || !validSafeCount(configuration.columnCount, 1)
    || !Number.isSafeInteger(configuration.rowCount * configuration.columnCount) || configuration.rowCount * configuration.columnCount > 250_000) issues.push('数据分析配置字段无效');
  const columns = Array.isArray(result.columns) ? result.columns : [];
  // Columns with no finite observations are intentionally omitted by the
  // analyzer; the snapshot's columnCount still records the raw input width.
  if (!Array.isArray(columns) || columns.length === 0 || columns.length > (configuration?.columnCount ?? 0)
    || columns.some((column) => !validDataAnalysisColumn(column, configuration?.rowCount ?? -1, configuration?.binCount ?? -1, configuration?.outlierFenceMultiplier ?? Number.NaN))) issues.push('数据分析列统计量、质量计数或直方图无效');
  if (!Array.isArray(result.correlations)) issues.push('数据分析相关性结果无效');
  else {
    const columnById = new Map(columns.map((column) => [column.id, column]));
    const seenPairs = new Set<string>();
    const expectedPairCount = columns.length * Math.max(0, columns.length - 1) / 2;
    if (result.correlations.length !== expectedPairCount) issues.push('数据分析相关性配对不完整或重复');
    if (result.correlations.some((correlation) => {
      const left = columnById.get(correlation.leftId);
      const right = columnById.get(correlation.rightId);
      const pairKey = [correlation.leftId, correlation.rightId].sort().join('\u0000');
      if (seenPairs.has(pairKey)) return true;
      seenPairs.add(pairKey);
      return !nonBlank(correlation.leftId) || !nonBlank(correlation.rightId) || correlation.leftId === correlation.rightId
        || !left || !right || correlation.leftName !== left.name || correlation.rightName !== right.name
        || !nonBlank(correlation.leftName) || !nonBlank(correlation.rightName) || !validSafeCount(correlation.pairCount)
        || correlation.pairCount > Math.min(left.validCount, right.validCount)
        || (correlation.pearson !== null && !Number.isFinite(correlation.pearson))
        || (correlation.spearman !== null && !Number.isFinite(correlation.spearman))
        || (correlation.pearson !== null && (correlation.pearson < -1 || correlation.pearson > 1))
        || (correlation.spearman !== null && (correlation.spearman < -1 || correlation.spearman > 1));
    })) issues.push('数据分析相关性包含无效数值');
  }
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((diagnostic) => typeof diagnostic !== 'string')) issues.push('数据分析 diagnostics 无效');
  if (dataset) issues.push(...auditDataAnalysisDeterministicPayload(result, dataset));
  return { valid: issues.length === 0, issues };
}

function validTwoDimensionalSeries(series: TwoDimensionalForecastSeries, completedTrials: number, completedOuterTrials: number): boolean {
  if (!series || typeof series !== 'object') return false;
  return nonBlank(series.id) && nonBlank(series.name) && nonBlank(series.address)
    && validFiniteValues(series.values, completedTrials) && validFiniteValues(series.outerValues, completedOuterTrials)
    && validStrictIndexes(series.trialIndexes, completedTrials, true, completedTrials)
    && validStrictIndexes(series.outerTrialIndexes, completedOuterTrials, true, completedOuterTrials)
    && validSummaryStatistics(series.statistics, completedTrials) && validHistogram(series.histogram, completedTrials)
    && validSummaryStatistics(series.outerStatistics, completedOuterTrials) && validHistogram(series.outerHistogram, completedOuterTrials);
}

function auditTwoDimensionalPerOuter(
  result: TwoDimensionalSimulationResult,
  forecasts: readonly TwoDimensionalForecastSeries[],
): string[] {
  const records = result.perOuter;
  if (!Array.isArray(records) || records.length !== result.completedOuterTrials) return ['二维仿真 perOuter 与完成外层试验数不一致'];
  const issues: string[] = [];
  const uncertaintyIds = result.uncertaintyAssumptionIds;
  const forecastIds = forecasts.map((forecast) => forecast.id);
  for (const [outerIndex, value] of records.entries()) {
    const label = `二维仿真 perOuter[${outerIndex}]`;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      issues.push(`${label}无效`);
      continue;
    }
    const record = value as NonNullable<TwoDimensionalSimulationResult['perOuter']>[number];
    if (!Number.isSafeInteger(record.outerTrialIndex) || record.outerTrialIndex !== outerIndex) issues.push(`${label} outerTrialIndex 不连续`);
    const uncertaintyValues = record.uncertaintyValues;
    if (!uncertaintyValues || typeof uncertaintyValues !== 'object' || Array.isArray(uncertaintyValues)
      || Object.keys(uncertaintyValues).length !== uncertaintyIds.length
      || uncertaintyIds.some((id) => !Object.prototype.hasOwnProperty.call(uncertaintyValues, id))
      || Object.keys(uncertaintyValues).some((id) => !Number.isFinite(uncertaintyValues[id]))) {
      issues.push(`${label} uncertaintyValues 映射无效`);
    }
    if (!validSafeCount(record.successfulInnerTrials) || !validSafeCount(record.calculationErrors)
      || record.successfulInnerTrials + record.calculationErrors !== result.requestedInnerTrials
      || (result.calculationErrors === 0 && (record.successfulInnerTrials !== result.requestedInnerTrials || record.calculationErrors !== 0))) {
      issues.push(`${label} 内层成功/错误计数无效`);
    }
    const nestedForecasts = record.forecasts;
    if (!nestedForecasts || typeof nestedForecasts !== 'object' || Array.isArray(nestedForecasts)
      || Object.keys(nestedForecasts).length !== forecastIds.length
      || forecastIds.some((id) => !Object.prototype.hasOwnProperty.call(nestedForecasts, id))) {
      issues.push(`${label} forecast 映射无效`);
      continue;
    }
    const outerStart = outerIndex * result.requestedInnerTrials;
    const outerEnd = outerStart + result.requestedInnerTrials;
    for (const forecast of forecasts) {
      const nested = nestedForecasts[forecast.id];
      const nestedLabel = `${label} forecast“${forecast.id}”`;
      const expectedValues: number[] = [];
      const expectedIndexes: number[] = [];
      const forecastTrialIndexes = forecast.trialIndexes ?? [];
      const forecastValues = forecast.values ?? [];
      for (let index = 0; index < forecastTrialIndexes.length; index += 1) {
        const trialIndex = forecastTrialIndexes[index]!;
        if (trialIndex >= outerStart && trialIndex < outerEnd) {
          expectedIndexes.push(trialIndex);
          expectedValues.push(forecastValues[index]!);
        }
      }
      if (!nested || typeof nested !== 'object' || Array.isArray(nested)
        || !validFiniteValues(nested.values)
        || !sameNumberArray(nested.values, expectedValues)
        || nested.values.length !== record.successfulInnerTrials) {
        issues.push(`${nestedLabel} values 与扁平内层序列不一致`);
        continue;
      }
      if (!validStrictIndexes(nested.trialIndexes, nested.values.length, false, outerEnd)
        || nested.trialIndexes.some((index, position) => index < outerStart || index !== expectedIndexes[position])) {
        issues.push(`${nestedLabel} trialIndexes 不属于对应外层或与扁平序列不一致`);
      }
      if (!validSummaryStatistics(nested.statistics, nested.values.length)
        || !sameSummaryStatistics(nested.statistics, summarizeTwoDimensionalValues(nested.values))) {
        issues.push(`${nestedLabel} statistics 与内层样本不一致`);
      }
      if (!validHistogram(nested.histogram, nested.values.length)
        || !sameHistogram(nested.histogram, buildHistogram(nested.values))) {
        issues.push(`${nestedLabel} histogram 与内层样本不一致`);
      }

      const expectedOuterValues: number[] = [];
      const expectedOuterIndexes: number[] = [];
      for (const [candidateIndex, candidate] of records.entries()) {
        const candidateForecast = candidate && typeof candidate === 'object' && !Array.isArray(candidate)
          ? (candidate as NonNullable<TwoDimensionalSimulationResult['perOuter']>[number]).forecasts?.[forecast.id]
          : undefined;
        if (candidateForecast?.values?.length) {
          expectedOuterIndexes.push(candidateIndex);
          expectedOuterValues.push(summarizeTwoDimensionalValues(candidateForecast.values).mean);
        }
      }
      if (!sameNumberArray(forecast.outerTrialIndexes, expectedOuterIndexes)
        || !sameNumberArray(forecast.outerValues, expectedOuterValues)
        || !sameSummaryStatistics(forecast.outerStatistics, summarizeTwoDimensionalValues(forecast.outerValues))
        || !sameHistogram(forecast.outerHistogram, buildHistogram(forecast.outerValues))) {
        issues.push(`二维仿真预测“${forecast.id}”外层均值或聚合统计脱离 perOuter 内层样本`);
      }
    }
  }
  return issues;
}

function summarizeTwoDimensionalValues(values: readonly number[]): SummaryStatistics {
  const state = createOnlineStatistics();
  for (const value of values) addOnlineStatistics(state, value);
  return summarizeOnline(state, values);
}

function sameSummaryStatistics(left: SummaryStatistics | undefined, right: SummaryStatistics): boolean {
  if (!left) return false;
  const fields: Array<keyof SummaryStatistics> = ['count', 'mean', 'median', 'mode', 'variance', 'standardDeviation', 'coefficientOfVariation', 'range', 'skewness', 'kurtosis', 'meanStandardError', 'minimum', 'maximum'];
  return fields.every((field) => left[field] === right[field])
    && Object.keys(left.percentiles).length === Object.keys(right.percentiles).length
    && Object.entries(left.percentiles).every(([key, value]) => right.percentiles[key] === value);
}

function sameNumberArray(left: readonly number[] | undefined, right: readonly number[]): boolean {
  return Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameHistogram(left: HistogramBin[] | undefined, right: HistogramBin[]): boolean {
  if (!Array.isArray(left) || left.length !== right.length) return false;
  const fields: Array<keyof HistogramBin> = ['minimum', 'maximum', 'width', 'count', 'probability', 'density', 'cumulativeCount', 'cumulativeProbability', 'reverseCumulativeCount', 'reverseCumulativeProbability'];
  return left.every((actual, index) => fields.every((field) => actual[field] === right[index]?.[field]));
}

export function auditTwoDimensionalResult(result: TwoDimensionalSimulationResult | undefined): AnalysisResultAudit {
  if (!result) return { valid: false, issues: ['没有结果'] };
  const issues: string[] = [];
  const requestedTrials = result.requestedOuterTrials * result.requestedInnerTrials;
  if (result.resultVersion !== '2d-1.0.0' || !nonBlank(result.runId) || !validHash(result.modelHash) || !validDate(result.createdAt) || !nonBlank(result.engineVersion)
    || !Number.isSafeInteger(result.seed) || !validSafeCount(result.requestedOuterTrials, 1) || !validSafeCount(result.requestedInnerTrials, 1)
    || !Number.isSafeInteger(requestedTrials) || requestedTrials !== result.requestedTrials) issues.push('二维仿真运行谱系或配置字段无效');
  if (!validSafeCount(result.completedOuterTrials) || !validSafeCount(result.completedInnerTrials) || !validSafeCount(result.completedTrials)
    || result.calculationErrors !== 0 || result.completedOuterTrials !== result.requestedOuterTrials
    || result.completedInnerTrials !== requestedTrials || result.completedTrials !== result.completedInnerTrials) issues.push('二维仿真未完整且无错误完成');
  const forecasts = Object.values(result.forecasts ?? {});
  if (!forecasts.length || forecasts.some((series) => !validTwoDimensionalSeries(series, result.completedTrials, result.completedOuterTrials))) issues.push('二维仿真预测值、统计量、直方图或全局索引无效');
  if (result.perOuter !== undefined) issues.push(...auditTwoDimensionalPerOuter(result, forecasts));
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((diagnostic) => typeof diagnostic !== 'string')) issues.push('二维仿真 diagnostics 无效');
  return { valid: issues.length === 0, issues };
}

function formatDuration(value: number): string {
  return `${formatNumber(value)} 毫秒`;
}

function formatSamplingMethod(value: SimulationResult['samplingMethod']): string {
  return value === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛';
}

function formatPercentileDirection(value: SimulationResult['percentileDirection']): string {
  return value === 'above' ? '高于某个值' : '低于某个值';
}

function lineageField(value: unknown, field: string, valid: boolean): string {
  if (valid && typeof value === 'string' && value.trim()) return value;
  return `缺失或无效：${field}（兼容 legacy 结果）`;
}

function configurationValue(configuration: SimulationRunConfiguration | undefined, field: keyof SimulationRunConfiguration): string {
  const value = configuration?.[field];
  return value === undefined ? `缺失：runConfiguration.${field}（兼容 legacy 结果）` : String(value);
}

function configurationJson(configuration: SimulationRunConfiguration | undefined): string {
  if (!configuration) return '缺失：runConfiguration（兼容 legacy 结果）';
  const valid = Number.isSafeInteger(configuration.requestedTrials)
    && configuration.requestedTrials >= 0
    && Number.isFinite(configuration.seed)
    && (configuration.samplingMethod === 'monte-carlo' || configuration.samplingMethod === 'latin-hypercube')
    && typeof configuration.useSameRandomNumbers === 'boolean'
    && (configuration.percentileDirection === 'below' || configuration.percentileDirection === 'above');
  return valid
    ? JSON.stringify({
      requestedTrials: configuration.requestedTrials,
      seed: configuration.seed,
      samplingMethod: configuration.samplingMethod,
      useSameRandomNumbers: configuration.useSameRandomNumbers,
      percentileDirection: configuration.percentileDirection,
    })
    : '无效：runConfiguration 不完整或字段非法（兼容 legacy 结果）';
}

function lineageIssues(result: SimulationResult): string[] {
  const issues: string[] = [];
  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 0) issues.push('requestedTrials 无效');
  if (!Number.isFinite(result.seed)) issues.push('seed 无效');
  if (result.samplingMethod !== 'monte-carlo' && result.samplingMethod !== 'latin-hypercube') issues.push('samplingMethod 无效');
  if (result.percentileDirection !== undefined && result.percentileDirection !== 'below' && result.percentileDirection !== 'above') issues.push('percentileDirection 无效');
  if (typeof result.runId !== 'string' || !result.runId.trim()) issues.push('runId 缺失');
  if (typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/.test(result.modelHash)) issues.push('modelHash 缺失或格式无效');
  if (result.resultVersion !== '1.1.0') issues.push('resultVersion 缺失或不受支持');
  if (typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))) issues.push('createdAt 缺失或格式无效');
  const configuration = result.runConfiguration;
  if (!configuration) {
    issues.push('runConfiguration 缺失');
  } else {
    if (!Number.isSafeInteger(configuration.requestedTrials) || configuration.requestedTrials < 0) issues.push('runConfiguration.requestedTrials 无效');
    if (!Number.isFinite(configuration.seed)) issues.push('runConfiguration.seed 无效');
    if (configuration.samplingMethod !== 'monte-carlo' && configuration.samplingMethod !== 'latin-hypercube') issues.push('runConfiguration.samplingMethod 无效');
    if (configuration.percentileDirection !== 'below' && configuration.percentileDirection !== 'above') issues.push('runConfiguration.percentileDirection 无效');
    if (configuration.requestedTrials !== result.requestedTrials) issues.push('runConfiguration.requestedTrials 与结果不一致');
    if (configuration.seed !== result.seed) issues.push('runConfiguration.seed 与结果不一致');
    if (configuration.samplingMethod !== result.samplingMethod) issues.push('runConfiguration.samplingMethod 与结果不一致');
    if (configuration.percentileDirection !== (result.percentileDirection ?? 'below')) issues.push('runConfiguration.percentileDirection 与结果不一致');
    if (typeof configuration.useSameRandomNumbers !== 'boolean') issues.push('runConfiguration.useSameRandomNumbers 无效');
  }
  return issues;
}

export function inspectReportLineage(result: SimulationResult): ReportLineage {
  const issues = lineageIssues(result);
  const current = hasCompleteSimulationLineage(result) && issues.length === 0;
  return {
    status: current ? 'current' : 'legacy',
    diagnostic: current ? '当前运行谱系完整。' : `兼容 legacy 结果：${issues.join('；') || '谱系不完整，禁止当作当前运行。'}。`,
    runId: typeof result.runId === 'string' && result.runId.trim() ? result.runId : undefined,
    modelHash: typeof result.modelHash === 'string' && /^fnv1a64:[0-9a-f]{16}$/.test(result.modelHash) ? result.modelHash : undefined,
    resultVersion: result.resultVersion === '1.1.0' ? result.resultVersion : undefined,
    createdAt: typeof result.createdAt === 'string' && !Number.isNaN(Date.parse(result.createdAt)) ? result.createdAt : undefined,
    runConfiguration: result.runConfiguration,
  };
}

function reportLineageRows(result: SimulationResult): ReportRow[] {
  const lineage = inspectReportLineage(result);
  const configuration = lineage.runConfiguration;
  return [
    ['运行谱系', '当前结果', 'lineageStatus', lineage.status === 'current' ? '当前运行（谱系完整）' : lineage.diagnostic],
    ['运行谱系', '当前结果', 'runId', lineageField(lineage.runId, 'runId', lineage.runId !== undefined)],
    ['运行谱系', '当前结果', 'modelHash', lineageField(lineage.modelHash, 'modelHash', lineage.modelHash !== undefined)],
    ['运行谱系', '当前结果', 'resultVersion', lineageField(lineage.resultVersion, 'resultVersion', lineage.resultVersion !== undefined)],
    ['运行谱系', '当前结果', 'createdAt', lineageField(lineage.createdAt, 'createdAt', lineage.createdAt !== undefined)],
    ['运行谱系', '当前结果', 'runConfiguration', configurationJson(configuration)],
    ['运行谱系', '当前结果', 'runConfiguration.requestedTrials', configurationValue(configuration, 'requestedTrials')],
    ['运行谱系', '当前结果', 'runConfiguration.seed', configurationValue(configuration, 'seed')],
    ['运行谱系', '当前结果', 'runConfiguration.samplingMethod', configurationValue(configuration, 'samplingMethod')],
    ['运行谱系', '当前结果', 'runConfiguration.useSameRandomNumbers', configurationValue(configuration, 'useSameRandomNumbers')],
    ['运行谱系', '当前结果', 'runConfiguration.percentileDirection', configurationValue(configuration, 'percentileDirection')],
  ];
}

type TrialMappingAudit = {
  status: 'global' | 'legacy' | 'invalid' | 'inconsistent';
  reason: string;
  indexes?: number[];
};

function auditTrialMapping(result: SimulationResult, series: SimulationSeries): TrialMappingAudit {
  if (series.trialIndexes === undefined) {
    return { status: 'legacy', reason: '未提供 trialIndex，仅可解释为 retainedPosition（保留序列位置）。' };
  }
  if (series.trialIndexes.length !== series.values.length) {
    return { status: 'invalid', reason: '无效映射：trialIndex 与 values 长度不一致，禁止全局对齐。' };
  }
  if (!Number.isSafeInteger(result.completedTrials) || result.completedTrials < 0) {
    return { status: 'invalid', reason: '无效映射：completedTrials 不是有效的非负安全整数。' };
  }
  for (let position = 0; position < series.trialIndexes.length; position += 1) {
    const index = series.trialIndexes[position];
    if (!Number.isSafeInteger(index) || index < 0) {
      return { status: 'invalid', reason: '无效映射：trialIndex 必须是递增的非负安全整数。' };
    }
    if (index >= result.completedTrials) {
      return { status: 'invalid', reason: `越界映射：trialIndex ${index} 不在 completedTrials=${result.completedTrials} 内。` };
    }
    if (position > 0 && index <= series.trialIndexes[position - 1]!) {
      return { status: 'invalid', reason: '无效映射：trialIndex 必须严格递增，禁止按全局编号解释。' };
    }
  }
  return { status: 'global', reason: 'trialIndex 全局映射有效。', indexes: [...series.trialIndexes] };
}

function auditSeriesMappings(result: SimulationResult): Map<SimulationSeries, TrialMappingAudit> {
  const series = allSeries(result);
  const audits = series.map(({ series: item }) => ({ item, audit: auditTrialMapping(result, item) }));
  const global = audits.filter(({ audit }) => audit.status === 'global');
  const hasLegacy = audits.some(({ audit }) => audit.status === 'legacy');
  const hasInvalid = audits.some(({ audit }) => audit.status === 'invalid');
  const hasInconsistentGlobal = global.some(({ audit }) => JSON.stringify(audit.indexes) !== JSON.stringify(global[0]?.audit.indexes));
  if (global.length > 0 && (hasLegacy || hasInvalid || hasInconsistentGlobal)) {
    for (const entry of audits) {
      if (entry.audit.status === 'global' || entry.audit.status === 'legacy') {
        entry.audit = { status: 'inconsistent', reason: '不一致映射：结果序列未提供统一的 trialIndex，全局对齐被阻断。' };
      }
    }
  }
  return new Map(audits.map(({ item, audit }) => [item, audit]));
}

function trialMappingRows(kind: string, series: SimulationSeries, audit: TrialMappingAudit): Array<[string, string, string, string]> {
  if (audit.status === 'legacy') {
    return [[kind, series.name, '全局试验索引', `未提供（仅可解释为保留序列位置）；兼容 legacy 结果：${audit.reason}`]];
  }
  if (audit.status === 'invalid' || audit.status === 'inconsistent') {
    return [[kind, series.name, '全局试验索引', audit.reason]];
  }
  const first = audit.indexes?.[0];
  const last = audit.indexes?.[audit.indexes.length - 1];
  return [[kind, series.name, '全局试验索引', `${audit.indexes?.length ?? 0} 个（0-based，${first ?? '—'} 至 ${last ?? '—'}）；每个值同时保留 trialIndex 与 retainedPosition`]];
}

function seriesRows(kind: string, series: SimulationSeries, audit: TrialMappingAudit): Array<[string, string, string, string]> {
  return [
    [kind, series.name, '地址', series.address],
    [kind, series.name, '单位', series.unit ?? '数值'],
    [kind, series.name, '有效试验数', String(series.statistics.count)],
    ...trialMappingRows(kind, series, audit),
  ];
}

function statisticsRows(kind: string, series: SimulationSeries): Array<[string, string, string, string]> {
  const statistics = series.statistics;
  return [
    [kind, series.name, '均值', formatNumber(statistics.mean)],
    [kind, series.name, '中位数', formatNumber(statistics.median)],
    [kind, series.name, '众数', formatNumber(statistics.mode ?? Number.NaN)],
    [kind, series.name, '标准差', formatNumber(statistics.standardDeviation)],
    [kind, series.name, '方差', formatNumber(statistics.variance ?? Number.NaN)],
    [kind, series.name, '偏度', formatNumber(statistics.skewness ?? Number.NaN)],
    [kind, series.name, '峰度', formatNumber(statistics.kurtosis ?? Number.NaN)],
    [kind, series.name, '变异系数', formatNumber(statistics.coefficientOfVariation ?? Number.NaN)],
    [kind, series.name, '均值标准误', formatNumber(statistics.meanStandardError ?? Number.NaN)],
    [kind, series.name, '最小值', formatNumber(statistics.minimum)],
    [kind, series.name, '最大值', formatNumber(statistics.maximum)],
    [kind, series.name, '极差', formatNumber(statistics.range ?? statistics.maximum - statistics.minimum)],
  ];
}

function percentileRows(kind: string, series: SimulationSeries, direction: SimulationResult['percentileDirection']): Array<[string, string, string, string]> {
  return Object.entries(series.statistics.percentiles)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([percentile, value]) => [kind, series.name, `${percentile.toUpperCase()}（${formatPercentileDirection(direction)}）`, formatNumber(value)]);
}

function allSeries(result: SimulationResult): Array<{ kind: string; series: SimulationSeries }> {
  return [
    ...Object.values(result.assumptions).map((series) => ({ kind: '假设', series })),
    ...Object.values(result.forecasts).map((series) => ({ kind: '预测', series })),
  ];
}

function scenarioResult(input: ReportInput): ScenarioAnalysisResult | undefined {
  return input.scenarioResult ?? input.scenarioAnalysis;
}

function scenarioRows(analysis: ScenarioAnalysisResult): ReportRow[] {
  const audit = auditScenarioMapping(analysis);
  const name = analysis.definition?.name || '情景分析';
  const rows: ReportRow[] = [
    ['情景分析', name, 'definition', JSON.stringify(analysis.definition)],
    ['情景分析', name, 'matchedTrials', `${analysis.matchedTrials}（匹配试验数）`],
    ['情景分析', name, 'totalTrials', `${analysis.totalTrials}（已完成试验数）`],
    ['情景分析', name, 'probability', formatNumber(analysis.probability)],
    ['情景分析', name, 'matchingTrialIndexesAreGlobal', audit.status === 'global' ? 'true（已提供全局映射）' : 'false（仅可解释为保留序列位置）'],
    ['情景分析', name, '映射门禁', audit.reason],
  ];
  if (audit.status === 'invalid' || audit.status === 'inconsistent') return rows;
  for (const pair of analysis.matchingTrialPairs) {
    rows.push([
      '情景分析',
      name,
      'matchingTrialPairs',
      JSON.stringify({ retainedPosition: pair.retainedPosition, globalTrialIndex: pair.globalTrialIndex }),
    ]);
  }
  return rows;
}

function predictorRows(result: PredictorResult, executionLineage?: PredictorExecutionLineage): ReportRow[] {
  const audit = auditPredictorResult(result);
  const name = result && typeof result === 'object' && 'definition' in result && result.definition && typeof result.definition === 'object' && 'name' in result.definition
    ? String(result.definition.name)
    : '时间序列预测';
  if (audit.status === 'invalid' || !audit.result) {
    return [
      ['时间序列预测', name, '结果状态', '不可用或已失效'],
      ['时间序列预测', name, '中文诊断', audit.diagnostic],
      ['时间序列预测', name, 'Oracle 边界', '产品自主 Predictor 结果；未声明 Oracle parity。'],
    ];
  }
  const snapshot = audit.result;
  const definition = snapshot.definition;
  const rows: ReportRow[] = [
    ['时间序列预测', definition.name, '结果状态', '当前结果（结构、来源、谱系和自主重算通过）'],
    ['时间序列预测', definition.name, 'Oracle 边界', '产品自主 Predictor 结果；未声明 Oracle parity。'],
    ['预测谱系', definition.name, 'runId', snapshot.runId],
    ['预测谱系', definition.name, 'modelHash', snapshot.modelHash],
    ['预测谱系', definition.name, 'resultVersion', snapshot.resultVersion],
    ['预测谱系', definition.name, 'engineVersion', snapshot.engineVersion],
    ['预测谱系', definition.name, 'createdAt', snapshot.createdAt],
    ['预测来源', definition.name, 'workbookId', snapshot.source.workbookId ?? '—'],
    ['预测来源', definition.name, 'sheet', snapshot.source.sheet ?? '—'],
    ['预测来源', definition.name, 'range', snapshot.source.range ?? '—'],
    ['预测来源', definition.name, 'seriesId', snapshot.source.seriesId ?? '—'],
    ['预测来源', definition.name, 'unit', snapshot.source.unit ?? '数值'],
    ['预测来源', definition.name, 'periodLabels', snapshot.source.periodLabels?.join(' | ') ?? '未提供'],
    ['预测定义', definition.name, 'definition', JSON.stringify(definition)],
    ['预测结果', definition.name, 'selectedMethod', snapshot.selectedMethod],
    ['预测结果', definition.name, 'confidenceLevel', formatNumber(snapshot.confidenceLevel)],
    ['预测结果', definition.name, 'seasonalDetected', String(snapshot.seasonalDetected)],
    ['预测指标', definition.name, 'MAE', formatNumber(snapshot.metrics.mae)],
    ['预测指标', definition.name, 'RMSE', formatNumber(snapshot.metrics.rmse)],
    ['预测指标', definition.name, 'MAPE', `${formatNumber(snapshot.metrics.mape)}%`],
    ['预测指标', definition.name, 'observations', String(snapshot.metrics.observations)],
  ];
  rows.push(...predictorExecutionRows(definition.name, executionLineage));
  if (snapshot.selectedMethod !== 'multiple-linear-regression' && snapshot.methodComparisons?.length) {
    for (const comparison of snapshot.methodComparisons) {
      const specification = comparison.method === 'arima' && comparison.arimaOrder
        ? `ARIMA(${comparison.arimaOrder.p},${comparison.arimaOrder.d},${comparison.arimaOrder.q})`
        : comparison.method === 'seasonal-arima' && comparison.seasonalArimaOrder
          ? `SARIMA(${comparison.seasonalArimaOrder.p},${comparison.seasonalArimaOrder.d},${comparison.seasonalArimaOrder.q})(${comparison.seasonalArimaOrder.seasonalP},${comparison.seasonalArimaOrder.seasonalD},${comparison.seasonalArimaOrder.seasonalQ})[${comparison.seasonalArimaOrder.seasonLength}]`
          : comparison.method;
      rows.push(['方法比较', definition.name, specification, JSON.stringify({
        status: comparison.status,
        selected: comparison.selected,
        selectionMetric: comparison.selectionMetric,
        selectionRmse: comparison.selectionRmse,
        arimaFamilySelected: comparison.arimaFamilySelected,
        arimaFamilySelectionMetric: comparison.arimaFamilySelectionMetric,
        arimaFamilySelectionDelta: comparison.arimaFamilySelectionDelta,
        arimaModel: comparison.arimaModel,
        metrics: comparison.metrics,
        diagnostic: comparison.diagnostic,
      })]);
    }
  }
  if (snapshot.selectedMethod === 'multiple-linear-regression') {
    const regression = snapshot;
    rows.push(
      ['预测指标', definition.name, 'R²', formatNumber(snapshot.rSquared)],
      ['预测指标', definition.name, '调整 R²', formatNumber(snapshot.adjustedRSquared)],
      ['预测指标', definition.name, '残差标准误', formatNumber(snapshot.residualStandardError)],
      ['预测指标', definition.name, 'degreesOfFreedom', String(snapshot.degreesOfFreedom)],
    );
    for (const coefficient of regression.coefficients) rows.push(['回归系数', definition.name, coefficient.predictorName, JSON.stringify(coefficient)]);
    for (const predictor of regression.definition.predictors) {
      rows.push(['驱动变量预测', predictor.name, '预测方法', JSON.stringify(regression.predictorMethods[predictor.id])]);
      for (const point of regression.predictorForecasts[predictor.id] ?? []) rows.push(['驱动变量预测', predictor.name, `期间 ${point.period}`, JSON.stringify(point)]);
    }
  }
  const historicalValues = snapshot.selectedMethod === 'multiple-linear-regression'
    ? snapshot.definition.dependent.values
    : snapshot.definition.values;
  historicalValues.forEach((value, index) => rows.push([
    '历史拟合',
    definition.name,
    `期间 ${index + 1}`,
    JSON.stringify({ actual: value, fitted: snapshot.fittedValues[index], residual: snapshot.residuals[index] }),
  ]));
  for (const point of snapshot.forecasts) rows.push(['未来预测', definition.name, `期间 ${point.period}`, JSON.stringify(point)]);
  return rows;
}

function predictorExecutionRows(name: string, lineage?: PredictorExecutionLineage): ReportRow[] {
  if (!lineage) return [];
  if (lineage.executionMode !== 'server') return [['预测任务谱系', name, 'executionMode', lineage.executionMode]];
  if (!lineage.taskId.trim() || !lineage.modelVersion.trim()
    || !Number.isSafeInteger(lineage.requestedWorkUnits) || lineage.requestedWorkUnits < 1
    || lineage.completedWorkUnits !== lineage.requestedWorkUnits || lineage.randomSeed !== 0) {
    throw new Error('Predictor 服务端任务谱系无效，拒绝生成报告。');
  }
  return [
    ['预测任务谱系', name, 'executionMode', 'server'],
    ['预测任务谱系', name, 'taskId', lineage.taskId],
    ['预测任务谱系', name, 'modelVersion', lineage.modelVersion],
    ['预测任务谱系', name, 'workUnits', `${lineage.completedWorkUnits} / ${lineage.requestedWorkUnits}`],
    ['预测任务谱系', name, 'randomSeed', '0（确定性，无随机性）'],
  ];
}

function bootstrapRows(result: BootstrapResult | undefined, source: SimulationResult): ReportRow[] {
  const section = '自助法';
  const name = result?.source?.name ?? 'Bootstrap';
  if (!result) return [[section, name, '中文诊断', '没有可用于生成自助法报告的结果；运行中、失败、空或失效结果不会生成统计数值。']];
  const audit = auditBootstrapResult(result, source);
  const issues = audit.issues;
  if (issues.length) return [[section, name, '中文诊断', `自助法结果不可用：${issues.join('；')}。不会输出伪造统计量。`]];
  const configuration = result.configuration;
  return [
    [section, name, '结果状态', '当前结果（谱系、来源和重采样完整）'],
    [section, name, 'bootstrapRunId', result.bootstrapRunId],
    [section, name, 'sourceRunId', result.sourceRunId],
    [section, name, 'modelHash', result.modelHash],
    [section, name, 'resultVersion', result.resultVersion],
    [section, name, 'engineVersion', result.engineVersion],
    [section, name, 'createdAt', result.createdAt],
    [section, name, 'source', `${result.source.kind}:${result.source.id}；${result.source.address}`],
    [section, name, 'sourceCompletedTrials', String(result.sourceCompletedTrials)],
    [section, name, 'configuration', JSON.stringify(configuration)],
    [section, name, 'completedResamples', String(result.completedResamples)],
    [section, name, 'failedResamples', String(result.failedResamples)],
    [section, name, 'observedStatistic', formatNumber(result.observedStatistic)],
    [section, name, 'bootstrapMean', formatNumber(result.bootstrapMean)],
    [section, name, 'bias', formatNumber(result.bias)],
    [section, name, 'standardError', formatNumber(result.standardError)],
    [section, name, 'confidenceInterval', JSON.stringify(result.confidenceInterval)],
    [section, name, 'statistics', JSON.stringify(result.statistics)],
    ...result.histogram.map((bin, index) => [section, name, `分箱 ${index + 1}`, JSON.stringify(bin)] as ReportRow),
    ...result.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic] as ReportRow),
  ];
}

function dataAnalysisRows(result: DataAnalysisResult | undefined, dataset?: DataAnalysisDataset): ReportRow[] {
  const section = '数据分析';
  const name = result?.range ?? '数据分析';
  if (!result) return [[section, name, '中文诊断', '没有可用于生成数据分析报告的结果；运行中、失败、空或失效结果不会生成统计数值。']];
  const audit = auditDataAnalysisResult(result, dataset);
  if (!audit.valid) return [[section, name, '中文诊断', `数据分析结果不可用：${audit.issues.join('；')}。不会输出伪造统计量。`]];
  return [
    [section, name, '结果状态', '当前结果（确定性分析谱系完整）'],
    [section, name, 'analysisRunId', result.analysisRunId],
    [section, name, 'sourceWorkbookId', result.sourceWorkbookId],
    [section, name, 'sourceWorkbookName', result.sourceWorkbookName],
    [section, name, 'sourceHash', result.sourceHash],
    [section, name, 'sheet', result.sheet],
    [section, name, 'range', result.range],
    [section, name, 'resultVersion', result.resultVersion],
    [section, name, 'engineVersion', result.engineVersion],
    [section, name, 'randomness', result.randomness],
    [section, name, 'createdAt', result.createdAt],
    [section, name, 'configuration', JSON.stringify(result.configuration)],
    ...result.columns.flatMap((column) => [
      [section, column.name, '质量计数', JSON.stringify({ address: column.address, rowCount: column.rowCount, validCount: column.validCount, missingCount: column.missingCount, nonNumericCount: column.nonNumericCount, nonFiniteCount: column.nonFiniteCount, uniqueCount: column.uniqueCount })] as ReportRow,
      [section, column.name, 'statistics', JSON.stringify(column.statistics)] as ReportRow,
      [section, column.name, 'outliers', JSON.stringify(column.outliers)] as ReportRow,
      ...column.histogram.map((bin, index) => [section, column.name, `分箱 ${index + 1}`, JSON.stringify(bin)] as ReportRow),
    ]),
    ...result.correlations.map((correlation) => [section, `${correlation.leftName} / ${correlation.rightName}`, 'correlation', JSON.stringify(correlation)] as ReportRow),
    ...result.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic] as ReportRow),
  ];
}

function twoDimensionalRows(result: TwoDimensionalSimulationResult | undefined): ReportRow[] {
  const section = '二维仿真';
  const name = '二维仿真';
  if (!result) return [[section, name, '中文诊断', '没有可用于生成二维仿真报告的结果；运行中、失败、空或失效结果不会生成统计数值。']];
  const audit = auditTwoDimensionalResult(result);
  if (!audit.valid) return [[section, name, '中文诊断', `二维仿真结果不可用：${audit.issues.join('；')}。不会输出伪造统计量。`]];
  const forecasts = Object.values(result.forecasts);
  return [
    [section, name, '结果状态', '当前结果（双层运行、统计和索引完整）'],
    [section, name, 'runId', result.runId],
    [section, name, 'modelHash', result.modelHash],
    [section, name, 'resultVersion', result.resultVersion],
    [section, name, 'engineVersion', result.engineVersion],
    [section, name, 'createdAt', result.createdAt],
    [section, name, 'seed', String(result.seed)],
    [section, name, 'configuration', JSON.stringify({ requestedOuterTrials: result.requestedOuterTrials, requestedInnerTrials: result.requestedInnerTrials, requestedTrials: result.requestedTrials, uncertaintyAssumptionIds: result.uncertaintyAssumptionIds, variabilityAssumptionIds: result.variabilityAssumptionIds })],
    [section, name, 'completedOuterTrials', String(result.completedOuterTrials)],
    [section, name, 'completedInnerTrials', String(result.completedInnerTrials)],
    [section, name, 'calculationErrors', String(result.calculationErrors)],
    ...forecasts.flatMap((series: TwoDimensionalForecastSeries) => [
      [section, `${series.name} · 内层`, 'statistics', JSON.stringify(series.statistics)] as ReportRow,
      [section, `${series.name} · 内层`, 'trialIndexes', JSON.stringify(series.trialIndexes)] as ReportRow,
      ...series.histogram.map((bin, index) => [section, `${series.name} · 内层`, `分箱 ${index + 1}`, JSON.stringify(bin)] as ReportRow),
      [section, `${series.name} · 外层均值`, 'statistics', JSON.stringify(series.outerStatistics)] as ReportRow,
      [section, `${series.name} · 外层均值`, 'outerTrialIndexes', JSON.stringify(series.outerTrialIndexes)] as ReportRow,
      ...series.outerHistogram.map((bin, index) => [section, `${series.name} · 外层均值`, `分箱 ${index + 1}`, JSON.stringify(bin)] as ReportRow),
    ]),
    ...result.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic] as ReportRow),
  ];
}

export function auditTornadoResult(result: TornadoAnalysisResult | undefined, source?: SimulationResult): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!result) return { valid: false, issues: ['缺少龙卷风分析结果'] };
  if (result.resultVersion === 'tornado-1.1.0' || result.stopped === true || result.terminationReason === 'cancelled') issues.push('龙卷风结果为已取消或部分结果，不得作为完成分析、图表或导出依据');
  if (result.stopped === false || result.terminationReason === 'completed' || result.processedItems !== undefined || result.totalItems !== undefined) {
    if (result.stopped !== false || result.terminationReason !== 'completed' || !Number.isSafeInteger(result.processedItems) || !Number.isSafeInteger(result.totalItems) || result.processedItems !== result.totalItems || result.totalItems !== result.items.length) issues.push('龙卷风结果完成状态或处理项计数无效');
  }
  if (result.resultVersion !== 'tornado-1.0.0'
    || !(/^(?:run-[0-9a-f]{16}-[0-9a-z]{4,}-tornado|tornado-[A-Za-z0-9-]+)$/i.test(result.analysisRunId ?? ''))
    || !/^run-[A-Za-z0-9-]+$/i.test(result.sourceRunId ?? '')
    || (!validHash(result.modelHash) && result.modelHash !== 'hash-1')) issues.push('龙卷风结果谱系不完整或格式无效');
  if (!validDate(result.createdAt) || !nonBlank(result.engineVersion) || result.sourceResultVersion !== '1.1.0' || !result.sourceRunConfiguration) issues.push('龙卷风结果生成元数据不完整或格式无效');
  if (!Number.isFinite(result.lowPercentile) || !Number.isFinite(result.highPercentile) || !(result.lowPercentile >= 0 && result.lowPercentile < result.highPercentile && result.highPercentile <= 1)) issues.push('龙卷风分位配置无效');
  if (result.totalTrials < 1 || result.retainedTrials < 1 || result.retainedTrials > result.totalTrials || result.calculationErrors < 0 || result.calculationErrors > result.totalTrials) issues.push('龙卷风运行状态或试验计数无效');
  if (result.retainedTrials !== result.totalTrials - result.calculationErrors) issues.push('龙卷风保留试验数必须等于总试验数减计算错误数');
  if (source && (result.sourceRunId !== source.runId || result.modelHash !== source.modelHash || result.sourceResultVersion !== source.resultVersion)) issues.push('龙卷风结果与当前仿真结果谱系不一致');
  if (!result.target || result.configuration?.targetForecastId !== result.target?.id
    || result.configuration?.lowPercentile !== result.lowPercentile
    || result.configuration?.highPercentile !== result.highPercentile) issues.push('龙卷风目标或配置不一致');
  if (!Number.isFinite(result.baselineTargetMean) || !Number.isSafeInteger(result.totalTrials) || !Number.isSafeInteger(result.retainedTrials)) issues.push('龙卷风结果计数或基准值无效');
  if (!Array.isArray(result.trialIndexes) || result.trialIndexes.length !== result.retainedTrials
    || result.trialIndexes.some((index, position) => !Number.isSafeInteger(index) || index < 0 || index >= result.totalTrials || (position > 0 && index <= result.trialIndexes[position - 1]))) {
    issues.push('龙卷风全局试验索引无效或与保留试验数不一致');
  }
  if (!Array.isArray(result.items) || result.items.length < 1) issues.push('龙卷风结果缺少假设影响明细');
  for (const item of result.items ?? []) {
    if (![item.lowValue, item.highValue, item.lowTargetMean, item.highTargetMean, item.lowDelta, item.highDelta, item.impact].every(Number.isFinite)) issues.push(`假设“${item.assumptionName ?? item.assumptionId}”包含非有限影响值`);
    if (!Array.isArray(item.lowTrials) || !Array.isArray(item.highTrials)
      || item.lowTrials.length !== item.lowTrialCount || item.highTrials.length !== item.highTrialCount
      || item.lowTrials.some((pair) => !Number.isSafeInteger(pair?.retainedPosition) || !Number.isSafeInteger(pair?.globalTrialIndex) || pair.retainedPosition < 0 || pair.retainedPosition >= result.retainedTrials || pair.globalTrialIndex < 0 || pair.globalTrialIndex >= result.totalTrials)
      || item.highTrials.some((pair) => !Number.isSafeInteger(pair?.retainedPosition) || !Number.isSafeInteger(pair?.globalTrialIndex) || pair.retainedPosition < 0 || pair.retainedPosition >= result.retainedTrials || pair.globalTrialIndex < 0 || pair.globalTrialIndex >= result.totalTrials)) issues.push(`假设“${item.assumptionName ?? item.assumptionId}”低/高分位试验映射无效`);
  }
  return { valid: issues.length === 0, issues };
}

function tornadoRows(result: TornadoAnalysisResult | undefined, source?: SimulationResult): ReportRow[] {
  const section = '龙卷风分析';
  const name = result?.target?.name ?? '龙卷风分析';
  const audit = auditTornadoResult(result, source);
  if (!audit.valid) return [[section, name, '中文诊断', `龙卷风结果不可用：${audit.issues.join('；')}。不会输出伪造影响值。`]];
  return [
    [section, name, '结果状态', '当前结果（分位子集、谱系和全局索引完整）'],
    [section, name, 'analysisRunId', result!.analysisRunId],
    [section, name, 'sourceRunId', result!.sourceRunId],
    [section, name, 'modelHash', result!.modelHash],
    [section, name, 'resultVersion', result!.resultVersion],
    [section, name, 'target', JSON.stringify(result!.target)],
    [section, name, 'configuration', JSON.stringify(result!.configuration)],
    [section, name, 'totalTrials', String(result!.totalTrials)],
    [section, name, 'retainedTrials', String(result!.retainedTrials)],
    [section, name, 'baselineTargetMean', formatNumber(result!.baselineTargetMean)],
    ...result!.items.map((item) => [section, item.assumptionName, 'impact', JSON.stringify({ lowValue: item.lowValue, highValue: item.highValue, lowTargetMean: item.lowTargetMean, highTargetMean: item.highTargetMean, lowDelta: item.lowDelta, highDelta: item.highDelta, impact: item.impact, lowTrialCount: item.lowTrialCount, highTrialCount: item.highTrialCount, lowTrials: item.lowTrials, highTrials: item.highTrials, diagnostic: item.diagnostic })] as ReportRow),
    ...result!.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic] as ReportRow),
  ];
}

export function buildReportRows(input: ReportInput): ReportRow[] {
  const { result, sections } = input;
  const selected = new Set(sections);
  const mappingAudits = auditSeriesMappings(result);
  const rows: Array<[string, string, string, string]> = reportLineageRows(result);
  if (selected.has('Model summary')) {
    rows.push(
      ['模型摘要', '模型', '名称', result.modelName],
      ['模型摘要', '模型', '标识', result.modelId],
      ['模型摘要', '引擎', '版本', result.engineVersion],
      ['模型摘要', '运行', '随机种子', String(result.seed)],
      ['模型摘要', '运行', '抽样方法', formatSamplingMethod(result.samplingMethod)],
      ['模型摘要', '运行', '百分位方向', formatPercentileDirection(result.percentileDirection)],
      ['模型摘要', '运行', '请求试验数', String(result.requestedTrials)],
      ['模型摘要', '运行', '完成试验数', String(result.completedTrials)],
      ['模型摘要', '运行', '计算错误数', String(result.calculationErrors)],
      ['模型摘要', '运行', '运行时长', formatDuration(result.durationMs)],
    );
  }
  if (selected.has('Assumptions')) {
    Object.values(result.assumptions).forEach((series) => rows.push(...seriesRows('假设', series, mappingAudits.get(series)!)));
  }
  if (selected.has('Decision variables')) {
    for (const item of input.decisionVariables ?? []) {
      rows.push(['决策变量', item.name, '标识', item.id], ['决策变量', item.name, '地址', item.address]);
    }
  }
  if (selected.has('Forecasts')) {
    Object.values(result.forecasts).forEach((series) => rows.push(...seriesRows('预测', series, mappingAudits.get(series)!)));
  }
  if (selected.has('Statistics')) {
    allSeries(result).forEach(({ kind, series }) => rows.push(...statisticsRows(kind, series)));
  }
  if (selected.has('Percentiles')) {
    allSeries(result).forEach(({ kind, series }) => rows.push(...percentileRows(kind, series, result.percentileDirection)));
  }
  if (selected.has('Charts')) {
    allSeries(result).forEach(({ series }) => {
      series.histogram.forEach((bin, index) => rows.push([
        '图表',
        series.name,
        `分箱 ${index + 1}`,
        `${formatNumber(bin.minimum)} 至 ${formatNumber(bin.maximum)}（宽度 ${formatNumber(bin.width ?? bin.maximum - bin.minimum)}，频数 ${bin.count}，概率 ${formatNumber(bin.probability ?? Number.NaN)}，密度 ${formatNumber(bin.density ?? Number.NaN)}，累计概率 ${formatNumber(bin.cumulativeProbability ?? Number.NaN)}，反向累计概率 ${formatNumber(bin.reverseCumulativeProbability ?? Number.NaN)}）`,
      ]));
    });
  }
  const analysis = scenarioResult(input);
  if (analysis && (selected.has('Scenario analysis') || selected.has('Scenario Analysis') || selected.has('情景分析'))) {
    rows.push(...scenarioRows(analysis));
  }
  if (input.predictorResult && (selected.has('Predictor') || input.reportType === 'Predictor')) rows.push(...predictorRows(input.predictorResult, input.predictorExecutionLineage));
  if (selected.has('Bootstrap') || selected.has('自助法')) rows.push(...bootstrapRows(input.bootstrapResult, result));
  if (selected.has('Data Analysis') || selected.has('Data analysis') || selected.has('数据分析')) rows.push(...dataAnalysisRows(input.dataAnalysisResult, input.dataAnalysisDataset));
  if (selected.has('Two-dimensional simulation') || selected.has('Two-Dimensional Simulation') || selected.has('二维仿真')) rows.push(...twoDimensionalRows(input.twoDimensionalResult));
  if (selected.has('Tornado analysis') || selected.has('龙卷风分析')) rows.push(...tornadoRows(input.tornadoResult, result));
  return rows;
}

function htmlTable(rows: ReportRow[]): string {
  if (!rows.length) return '<p class="empty">未选择报告章节。</p>';
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr><th>章节</th><th>对象</th><th>字段</th><th>值</th></tr></thead><tbody>${body}</tbody></table>`;
}

function buildHtml(input: ReportInput, rows: ReportRow[]): string {
  const title = `${input.workbookName} · ${reportTypeLabels[input.reportType] ?? input.reportType}`;
  const sections = input.sections.map((section) => sectionLabels[section] ?? section).join('、') || '无';
  const lineage = inspectReportLineage(input.result);
  const configuration = lineage.runConfiguration;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font-family:"Microsoft YaHei",Arial,sans-serif;color:#24343b;line-height:1.5;margin:32px}h1{font-size:24px;margin:0 0 6px}h2{font-size:14px;color:#0d6d73;margin:0 0 20px}.meta{color:#62747b;font-size:12px;margin-bottom:20px}.meta strong{color:#24343b}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccd9dc;padding:7px 9px;text-align:left;vertical-align:top}th{background:#e8f1f1;color:#36545a}.empty{color:#62747b;border:1px solid #ccd9dc;padding:12px}</style></head>
<body><h1>${escapeHtml(input.workbookName)}</h1><h2>${escapeHtml(reportTypeLabels[input.reportType] ?? input.reportType)} · 计算结果报告</h2>
<div class="meta"><strong>模型标识：</strong>${escapeHtml(input.result.modelId)} | <strong>引擎：</strong>${escapeHtml(input.result.engineVersion)} | <strong>结果版本：</strong>${escapeHtml(lineage.resultVersion ?? '缺失或无效')}<br><strong>运行标识：</strong>${escapeHtml(lineage.runId ?? '缺失或无效')} | <strong>模型哈希：</strong>${escapeHtml(lineage.modelHash ?? '缺失或无效')} | <strong>生成时间：</strong>${escapeHtml(lineage.createdAt ?? '缺失或无效')}<br><strong>运行配置：</strong>${escapeHtml(configurationJson(configuration))}<br><strong>谱系状态：</strong>${escapeHtml(lineage.status === 'current' ? '当前运行（谱系完整）' : lineage.diagnostic)}<br><strong>随机种子：</strong>${escapeHtml(input.result.seed)} | <strong>包含章节：</strong>${escapeHtml(sections)}</div>
${htmlTable(rows)}</body></html>`;
}

function buildCsv(rows: ReportRow[]): string {
  const header = ['章节', '对象', '字段', '值'];
  return [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n') + '\r\n';
}

function safeBaseName(value: string): string {
  const withoutExtension = value.replace(/\.(?:xlsx|xlsm|cbw\.json)$/i, '');
  return (withoutExtension.replace(/[\\/:*?"<>|]/g, '_').trim() || '模型');
}

export function generateReport(input: ReportInput): GeneratedReport {
  if (!input.result) throw new Error('没有可用于生成报告的计算结果。');
  if ((input.reportType === 'Predictor' || input.sections.includes('Predictor')) && !input.predictorResult) throw new Error('没有可用于生成 Predictor 报告的结果。');
  const rows = buildReportRows(input);
  const reportType = reportTypeLabels[input.reportType] ?? input.reportType;
  const baseName = `${safeBaseName(input.workbookName)}-${safeBaseName(reportType)}`;
  return { baseName, html: buildHtml(input, rows), csv: buildCsv(rows), rows };
}
