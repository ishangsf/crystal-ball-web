import { buildDisplayHistogram, percentileForDirection, sensitivityResults } from '../engine/statistics';
import type { SimulationResult, SimulationSeries } from '../engine/types';
import type { PredictorResult } from '../engine/timeSeries';
import type { ScenarioAnalysisResult } from '../engine/scenarios';
import type { BootstrapResult } from '../engine/bootstrap';
import type { DataAnalysisDataset, DataAnalysisResult } from '../engine/dataAnalysis';
import type { TwoDimensionalForecastSeries, TwoDimensionalSimulationResult } from '../engine/twoDimensional';
import type { TornadoAnalysisResult } from '../engine/tornado';
import { auditScenarioMapping } from './scenarioResultContract';
import { auditPredictorResult } from './predictorResultContract';
import { auditBootstrapResult, auditDataAnalysisResult, auditTornadoResult, auditTwoDimensionalResult, inspectReportLineage, type PredictorExecutionLineage } from './reportGenerator';

export type ExtractionType = 'Statistics' | 'Percentiles' | 'Chart Bins' | 'Sensitivity' | 'Values' | 'Scenario analysis' | 'Predictor' | 'Bootstrap' | 'Data Analysis' | 'Data analysis' | 'Two-dimensional simulation' | 'Two-Dimensional Simulation' | '二维仿真' | '数据分析' | '自助法' | 'Tornado analysis' | '龙卷风分析';
export type ChartBinRange = 'displayed' | 'entire';

export type ExtractionInput = {
  result: SimulationResult;
  workbookName: string;
  types: readonly ExtractionType[];
  percentiles: readonly number[];
  chartBinRange?: ChartBinRange;
  /** Optional scenario result to export without inferring it from the simulation result. */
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
  /** Optional current range used to recheck Data Analysis before extraction. */
  dataAnalysisDataset?: DataAnalysisDataset;
  /** Optional completed two-dimensional simulation result. */
  twoDimensionalResult?: TwoDimensionalSimulationResult;
  /** Optional completed Tornado analysis bound to the supplied simulation. */
  tornadoResult?: TornadoAnalysisResult;
};

export type GeneratedExtraction = {
  fileName: string;
  csv: string;
};

type ExtractionRow = [string, string, string, string, string];

function lineageRows(result: SimulationResult): ExtractionRow[] {
  const lineage = inspectReportLineage(result);
  const configuration = result.runConfiguration;
  const field = (value: unknown, name: string) => value === undefined || value === null || value === ''
    ? `缺失：${name}（兼容 legacy 结果）`
    : String(value);
  const configurationJson = configuration
    ? JSON.stringify({
      requestedTrials: configuration.requestedTrials,
      seed: configuration.seed,
      samplingMethod: configuration.samplingMethod,
      useSameRandomNumbers: configuration.useSameRandomNumbers,
      percentileDirection: configuration.percentileDirection,
    })
    : '缺失：runConfiguration（兼容 legacy 结果）';
  const status = lineage.status === 'current'
    ? '当前运行谱系'
    : `兼容 legacy 结果：谱系不完整，禁止当作当前运行。${lineage.diagnostic.replace(/^兼容 legacy 结果：[^。]*。?/, '').trim()}`;
  return [
    ['运行谱系', '当前结果', 'lineageStatus', status, '真实运行结果绑定'],
    ['运行谱系', '当前结果', 'runId', field(result.runId, 'runId'), '当前运行标识'],
    ['运行谱系', '当前结果', 'modelHash', field(result.modelHash, 'modelHash'), '当前模型哈希'],
    ['运行谱系', '当前结果', 'resultVersion', field(result.resultVersion, 'resultVersion'), '结果合同版本'],
    ['运行谱系', '当前结果', 'createdAt', field(result.createdAt, 'createdAt'), '结果生成时间'],
    ['运行谱系', '当前结果', 'runConfiguration', configurationJson, '运行配置快照'],
    ['运行谱系', '当前结果', 'runConfiguration.requestedTrials', field(configuration?.requestedTrials, 'runConfiguration.requestedTrials'), '运行配置'],
    ['运行谱系', '当前结果', 'runConfiguration.seed', field(configuration?.seed, 'runConfiguration.seed'), '运行配置'],
    ['运行谱系', '当前结果', 'runConfiguration.samplingMethod', field(configuration?.samplingMethod, 'runConfiguration.samplingMethod'), '运行配置'],
    ['运行谱系', '当前结果', 'runConfiguration.useSameRandomNumbers', field(configuration?.useSameRandomNumbers, 'runConfiguration.useSameRandomNumbers'), '运行配置'],
    ['运行谱系', '当前结果', 'runConfiguration.percentileDirection', field(configuration?.percentileDirection, 'runConfiguration.percentileDirection'), '运行配置'],
  ];
}

function formatNumber(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function safeBaseName(value: string): string {
  const withoutExtension = value.replace(/\.(?:xlsx|xlsm|cbw\.json)$/i, '');
  return withoutExtension.replace(/[\\/:*?"<>|]/g, '_').trim() || '模型';
}

function allSeries(result: SimulationResult): Array<{ kind: string; series: SimulationSeries }> {
  return [
    ...Object.values(result.assumptions).map((series) => ({ kind: '假设', series })),
    ...Object.values(result.forecasts).map((series) => ({ kind: '预测', series })),
  ];
}

type TrialMapping = {
  indexes?: number[];
  status: 'global' | 'legacy' | 'invalid';
};

function trialMapping(series: SimulationSeries, completedTrials?: number, requestedTrials?: number): TrialMapping {
  if (series.trialIndexes === undefined) return { status: 'legacy' };
  if (series.trialIndexes.length !== series.values.length) return { status: 'invalid' };
  for (let index = 0; index < series.trialIndexes.length; index += 1) {
    const trialIndex = series.trialIndexes[index];
    if (!Number.isSafeInteger(trialIndex) || trialIndex < 0
      || (Number.isSafeInteger(completedTrials) && (completedTrials! < 0 || trialIndex >= completedTrials!))
      || (Number.isSafeInteger(requestedTrials) && (requestedTrials! < 0 || trialIndex >= requestedTrials!))
      || (index > 0 && trialIndex <= series.trialIndexes[index - 1]!)) {
      return { status: 'invalid' };
    }
  }
  return { indexes: [...series.trialIndexes], status: 'global' };
}

function sortedValues(series: SimulationSeries): number[] {
  return [...series.values].sort((left, right) => left - right);
}

function statisticRows(result: SimulationResult): ExtractionRow[] {
  return allSeries(result).flatMap(({ kind, series }) => [
    ['统计量', `${kind}：${series.name}`, '有效试验数', String(series.statistics.count), series.address],
    ['统计量', `${kind}：${series.name}`, '均值', formatNumber(series.statistics.mean), series.address],
    ['统计量', `${kind}：${series.name}`, '中位数', formatNumber(series.statistics.median), series.address],
    ['统计量', `${kind}：${series.name}`, '众数', formatNumber(series.statistics.mode ?? Number.NaN), series.address],
    ['统计量', `${kind}：${series.name}`, '标准差', formatNumber(series.statistics.standardDeviation), series.address],
    ['统计量', `${kind}：${series.name}`, '方差', formatNumber(series.statistics.variance ?? Number.NaN), series.address],
    ['统计量', `${kind}：${series.name}`, '偏度', formatNumber(series.statistics.skewness ?? Number.NaN), series.address],
    ['统计量', `${kind}：${series.name}`, '峰度', formatNumber(series.statistics.kurtosis ?? Number.NaN), series.address],
    ['统计量', `${kind}：${series.name}`, '变异系数', formatNumber(series.statistics.coefficientOfVariation ?? Number.NaN), series.address],
    ['统计量', `${kind}：${series.name}`, '均值标准误', formatNumber(series.statistics.meanStandardError ?? Number.NaN), series.address],
    ['统计量', `${kind}：${series.name}`, '最小值', formatNumber(series.statistics.minimum), series.address],
    ['统计量', `${kind}：${series.name}`, '最大值', formatNumber(series.statistics.maximum), series.address],
    ['统计量', `${kind}：${series.name}`, '极差', formatNumber(series.statistics.range ?? series.statistics.maximum - series.statistics.minimum), series.address],
  ]);
}

function percentileRows(result: SimulationResult, requested: readonly number[]): ExtractionRow[] {
  const probabilities = [...new Set(requested)].sort((left, right) => left - right);
  const directionLabel = result.percentileDirection === 'above' ? '高于某个值' : '低于某个值';
  return allSeries(result).flatMap(({ kind, series }) => {
    const sorted = sortedValues(series);
    return probabilities.map((value) => [
      '百分位数',
      `${kind}：${series.name}`,
      `第 ${value} 百分位（${directionLabel}）`,
      formatNumber(percentileForDirection(sorted, value / 100, result.percentileDirection)),
      series.address,
    ] as ExtractionRow);
  });
}

function histogramRows(result: SimulationResult, range: ChartBinRange): ExtractionRow[] {
  return allSeries(result).flatMap(({ kind, series }) => {
    const display = kind === '预测' && range === 'displayed' ? buildDisplayHistogram(series.values, 50, 2.8) : undefined;
    const bins = display?.bins ?? series.histogram;
    const rangeNote = display
      ? `当前显示范围；显示 ${display.displayedCount}/${display.totalCount}；下界外 ${display.belowRangeCount}；上界外 ${display.aboveRangeCount}`
      : '完整范围（包含极端值）';
    return bins.map((bin, index) => [
    '图表分箱',
    `${kind}：${series.name}`,
    `分箱 ${index + 1}`,
    `${formatNumber(bin.minimum)} 至 ${formatNumber(bin.maximum)}；宽度 ${formatNumber(bin.width ?? bin.maximum - bin.minimum)}；概率 ${formatNumber(bin.probability ?? Number.NaN)}；密度 ${formatNumber(bin.density ?? Number.NaN)}`,
    `${rangeNote}；频数 ${bin.count}；累计 ${bin.cumulativeCount ?? '—'}（${formatNumber(bin.cumulativeProbability ?? Number.NaN)}）；反向累计 ${bin.reverseCumulativeCount ?? '—'}（${formatNumber(bin.reverseCumulativeProbability ?? Number.NaN)}）`,
    ] as ExtractionRow);
  });
}

function sensitivityRows(result: SimulationResult): ExtractionRow[] {
  const target = Object.values(result.forecasts)[0];
  if (!target) return [];

  const targetMapping = trialMapping(target, result.completedTrials, result.requestedTrials);
  const entries = Object.values(result.assumptions).map((assumption, index) => {
    const assumptionMapping = trialMapping(assumption, result.completedTrials, result.requestedTrials);
    if (assumptionMapping.status === 'invalid' || targetMapping.status === 'invalid') {
      return {
        index,
        assumption,
        pairCount: 0,
        reason: '结果序列全局试验索引映射无效，无法对齐',
      };
    }
    // Sensitivity is a cross-series, trial-level calculation.  A legacy
    // result without explicit global indexes cannot prove that retained
    // positions still refer to the same simulation trials, so do not feed
    // the compressed arrays into the correlation kernel as if they aligned.
    if (assumptionMapping.status === 'legacy' || targetMapping.status === 'legacy') {
      return {
        index,
        assumption,
        pairCount: 0,
        reason: '全局试验索引缺失，无法对齐',
      };
    }
    if (assumptionMapping.status !== targetMapping.status
      || (assumptionMapping.status === 'global'
        && targetMapping.status === 'global'
        && JSON.stringify(assumptionMapping.indexes) !== JSON.stringify(targetMapping.indexes))) {
      return {
        index,
        assumption,
        pairCount: 0,
        reason: '假设与目标预测的全局试验索引映射不一致，无法对齐',
      };
    }
    if (assumption.values.length !== target.values.length) {
      return {
        index,
        assumption,
        pairCount: 0,
        reason: '假设与目标预测保留序列长度不一致，无法对齐',
      };
    }
    const pairCount = assumption.values.reduce((count, value, valueIndex) =>
      count + (Number.isFinite(value) && Number.isFinite(target.values[valueIndex]) ? 1 : 0), 0);
    return { index, assumption, pairCount };
  });

  // Crystal Ball's sensitivity view is based on rank correlation, not the
  // raw Pearson correlation of the sampled values. Compute contribution to
  // variance across the same aligned inputs, then retain source order in CSV.
  const aligned = entries.filter((entry): entry is typeof entry & { reason?: undefined } => entry.reason === undefined);
  const metrics = sensitivityResults(
    aligned.map((entry) => ({ label: String(entry.index), values: entry.assumption.values })),
    target.values,
  );
  const metricByIndex = new Map(metrics.map((metric) => [Number(metric.label), metric]));

  return entries.flatMap((entry) => {
    if (entry.reason) {
      return [[
        '敏感性',
        entry.assumption.name,
        '与目标预测的相关系数',
        '—',
        entry.reason,
      ] as ExtractionRow];
    }
    const metric = metricByIndex.get(entry.index);
    const rankCorrelation = metric?.rankCorrelation ?? Number.NaN;
    const contributionToVariance = metric?.contributionToVariance ?? 0;
    const sampleNote = entry.pairCount < 2
      ? `同时有效试验数 ${entry.pairCount}，至少需要 2 个才能计算等级相关`
      : `同时有效试验数 ${entry.pairCount}`;
    return [
      // Keep the historical field for CSV consumers, but its value now has
      // the Crystal Ball rank-correlation meaning rather than Pearson's.
      ['敏感性', entry.assumption.name, '与目标预测的相关系数', formatNumber(rankCorrelation), `${target.name}；${sampleNote}`],
      ['敏感性', entry.assumption.name, 'Rank Correlation（等级相关）', formatNumber(rankCorrelation), `${target.name}；${sampleNote}`],
      ['敏感性', entry.assumption.name, 'Contribution To Variance（方差贡献）', formatNumber(contributionToVariance), `${target.name}；按有效输入平方等级相关归一化`],
    ] as ExtractionRow[];
  });
}

function valueRows(result: SimulationResult): ExtractionRow[] {
  const series = allSeries(result);
  if (!series.length) return [];
  const mappings = series.map(({ series: item }) => ({ item, mapping: trialMapping(item, result.completedTrials, result.requestedTrials) }));
  if (mappings.some(({ mapping }) => mapping.status === 'invalid')) {
    const invalid = mappings.find(({ mapping }) => mapping.status === 'invalid')!.item;
    throw new Error(`序列“${invalid.name}”的全局试验索引映射无效，无法提取逐次值。`);
  }
  const length = mappings[0]!.item.values.length;
  if (mappings.some(({ item }) => item.values.length !== length)) {
    throw new Error('逐次值提取要求所有结果序列长度一致，无法按试验对齐。');
  }
  const explicitMappings = mappings.filter(({ mapping }) => mapping.status === 'global');
  if (explicitMappings.length > 0 && explicitMappings.length !== mappings.length) {
    throw new Error('逐次值提取要求所有结果序列提供统一的全局试验索引映射。');
  }
  if (explicitMappings.length > 1) {
    const expected = JSON.stringify(explicitMappings[0]!.mapping.indexes);
    if (explicitMappings.some(({ mapping }) => JSON.stringify(mapping.indexes) !== expected)) {
      throw new Error('逐次值提取的结果序列全局试验索引映射不一致，无法按试验对齐。');
    }
  }
  const count = length;
  if (!Number.isFinite(count) || count <= 0) return [];
  return Array.from({ length: count }, (_, index) => series.map(({ kind, series: item }) => {
    const mapping = trialMapping(item, result.completedTrials, result.requestedTrials);
    if (mapping.status === 'invalid') {
      throw new Error(`序列“${item.name}”的全局试验索引映射无效，无法提取逐次值。`);
    }
    if (mapping.status === 'global') {
      return [
        '数值',
        `${kind}：${item.name}`,
        `全局试验索引（0-based）${mapping.indexes![index]}`,
        formatNumber(item.values[index]),
        `${item.address}；保留序列位置 ${index + 1}`,
      ] as ExtractionRow;
    }
    return [
      '数值',
      `${kind}：${item.name}`,
      `试验 ${index + 1}`,
      formatNumber(item.values[index]),
      `${item.address}；未提供全局试验映射，仅表示保留序列位置`,
    ] as ExtractionRow;
  })).flat();
}

function scenarioRows(analysis: ScenarioAnalysisResult): ExtractionRow[] {
  const audit = auditScenarioMapping(analysis);
  const name = analysis.definition?.name || '情景分析';
  const rows: ExtractionRow[] = [
    ['情景分析', name, '条件定义', JSON.stringify(analysis.definition), '全部条件同时满足'],
    ['情景分析', name, 'matchedTrials', String(analysis.matchedTrials), `匹配试验数；${analysis.totalTrials} 为已完成试验数`],
    ['情景分析', name, 'totalTrials', String(analysis.totalTrials), '概率分母为已完成试验数'],
    ['情景分析', name, 'probability', formatNumber(analysis.probability), '匹配概率'],
    ['情景分析', name, 'matchingTrialIndexesAreGlobal', audit.status === 'global' ? 'true' : 'false', audit.reason],
  ];
  if (audit.status === 'invalid' || audit.status === 'inconsistent') return rows;
  for (const pair of analysis.matchingTrialPairs) {
    rows.push([
      '情景分析', name, 'matchingTrialPairs',
      audit.status === 'global'
        ? `保留序列位置 ${pair.retainedPosition + 1} → 全局试验号 ${pair.globalTrialIndex}`
        : `保留序列位置 ${pair.retainedPosition + 1} → 全局试验号未知`,
      audit.reason,
    ]);
  }
  return rows;
}

function predictorRows(result: PredictorResult, executionLineage?: PredictorExecutionLineage): ExtractionRow[] {
  const audit = auditPredictorResult(result);
  const name = result && typeof result === 'object' && 'definition' in result && result.definition && typeof result.definition === 'object' && 'name' in result.definition
    ? String(result.definition.name)
    : '时间序列预测';
  if (audit.status === 'invalid' || !audit.result) {
    return [
      ['时间序列预测', name, '结果状态', '不可用或已失效', '不会导出预测数值'],
      ['时间序列预测', name, '中文诊断', audit.diagnostic, '仅保留审计诊断'],
      ['时间序列预测', name, 'Oracle 边界', '产品自主 Predictor 结果；未声明 Oracle parity。', '产品自主结果'],
    ];
  }
  const snapshot = audit.result;
  const definition = snapshot.definition;
  const rows: ExtractionRow[] = [
    ['时间序列预测', definition.name, '结果状态', '当前结果（结构、来源、谱系和自主重算通过）', '产品自主结果'],
    ['时间序列预测', definition.name, 'Oracle 边界', '产品自主 Predictor 结果；未声明 Oracle parity。', '产品自主结果'],
    ['预测谱系', definition.name, 'runId', snapshot.runId, '预测运行标识'],
    ['预测谱系', definition.name, 'modelHash', snapshot.modelHash, '预测定义哈希'],
    ['预测谱系', definition.name, 'resultVersion', snapshot.resultVersion, '结果合同版本'],
    ['预测谱系', definition.name, 'engineVersion', snapshot.engineVersion, '自主引擎版本'],
    ['预测谱系', definition.name, 'createdAt', snapshot.createdAt, '结果生成时间'],
    ['预测来源', definition.name, 'workbookId', snapshot.source.workbookId ?? '—', '来源工作簿'],
    ['预测来源', definition.name, 'sheet', snapshot.source.sheet ?? '—', '来源工作表'],
    ['预测来源', definition.name, 'range', snapshot.source.range ?? '—', '来源区域'],
    ['预测来源', definition.name, 'seriesId', snapshot.source.seriesId ?? '—', '来源序列'],
    ['预测来源', definition.name, 'unit', snapshot.source.unit ?? '数值', '来源单位'],
    ['预测来源', definition.name, 'periodLabels', snapshot.source.periodLabels?.join(' | ') ?? '未提供', '来源期间标签'],
    ['预测定义', definition.name, 'definition', JSON.stringify(definition), '不可变预测定义'],
    ['预测结果', definition.name, 'selectedMethod', snapshot.selectedMethod, '实际选定方法'],
    ['预测结果', definition.name, 'confidenceLevel', formatNumber(snapshot.confidenceLevel), '置信水平'],
    ['预测结果', definition.name, 'seasonalDetected', String(snapshot.seasonalDetected), '季节性标志'],
    ['预测指标', definition.name, 'MAE', formatNumber(snapshot.metrics.mae), '回测误差'],
    ['预测指标', definition.name, 'RMSE', formatNumber(snapshot.metrics.rmse), '回测误差'],
    ['预测指标', definition.name, 'MAPE', `${formatNumber(snapshot.metrics.mape)}%`, '回测误差'],
    ['预测指标', definition.name, 'observations', String(snapshot.metrics.observations), '误差计算观测数'],
  ];
  rows.push(...predictorExecutionRows(definition.name, executionLineage));
  const historicalValues = snapshot.selectedMethod === 'multiple-linear-regression'
    ? snapshot.definition.dependent.values
    : snapshot.definition.values;
  if (snapshot.selectedMethod !== 'multiple-linear-regression' && snapshot.methodComparisons?.length) {
    for (const comparison of snapshot.methodComparisons) {
      const specification = comparison.method === 'arima' && comparison.arimaOrder
        ? `ARIMA(${comparison.arimaOrder.p},${comparison.arimaOrder.d},${comparison.arimaOrder.q})`
        : comparison.method === 'seasonal-arima' && comparison.seasonalArimaOrder
          ? `SARIMA(${comparison.seasonalArimaOrder.p},${comparison.seasonalArimaOrder.d},${comparison.seasonalArimaOrder.q})(${comparison.seasonalArimaOrder.seasonalP},${comparison.seasonalArimaOrder.seasonalD},${comparison.seasonalArimaOrder.seasonalQ})[${comparison.seasonalArimaOrder.seasonLength}]`
          : comparison.method;
      rows.push(['方法比较', definition.name, specification, JSON.stringify(comparison), 'BIC 家族选择、RMSE 比较、参数和拟合诊断']);
    }
  }
  if (snapshot.selectedMethod === 'multiple-linear-regression') {
    rows.push(
      ['预测指标', definition.name, 'R²', formatNumber(snapshot.rSquared), '回归拟合指标'],
      ['预测指标', definition.name, '调整 R²', formatNumber(snapshot.adjustedRSquared), '回归拟合指标'],
      ['预测指标', definition.name, 'residualStandardError', formatNumber(snapshot.residualStandardError), '回归拟合指标'],
      ['预测指标', definition.name, 'degreesOfFreedom', String(snapshot.degreesOfFreedom), '回归自由度'],
    );
    for (const coefficient of snapshot.coefficients) rows.push(['回归系数', definition.name, coefficient.predictorName, JSON.stringify(coefficient), '系数、标准误和 t 统计量']);
    for (const predictor of snapshot.definition.predictors) {
      rows.push(['驱动变量预测', predictor.name, '预测方法', JSON.stringify(snapshot.predictorMethods[predictor.id]), '提供值或自主预测来源']);
      for (const point of snapshot.predictorForecasts[predictor.id] ?? []) rows.push(['驱动变量预测', predictor.name, `期间 ${point.period}`, JSON.stringify(point), '驱动变量预测值和区间']);
    }
  }
  historicalValues.forEach((value, index) => rows.push([
    '历史拟合',
    definition.name,
    `期间 ${index + 1}`,
    JSON.stringify({ actual: value, fitted: snapshot.fittedValues[index], residual: snapshot.residuals[index] }),
    '历史实际值、拟合值和残差',
  ]));
  for (const point of snapshot.forecasts) rows.push(['未来预测', definition.name, `期间 ${point.period}`, JSON.stringify(point), '预测值、下限和上限']);
  return rows;
}

function predictorExecutionRows(name: string, lineage?: PredictorExecutionLineage): ExtractionRow[] {
  if (!lineage) return [];
  if (lineage.executionMode !== 'server') return [['预测任务谱系', name, 'executionMode', lineage.executionMode, '预测执行来源']];
  if (!lineage.taskId.trim() || !lineage.modelVersion.trim()
    || !Number.isSafeInteger(lineage.requestedWorkUnits) || lineage.requestedWorkUnits < 1
    || lineage.completedWorkUnits !== lineage.requestedWorkUnits || lineage.randomSeed !== 0) {
    throw new Error('Predictor 服务端任务谱系无效，拒绝提取结果。');
  }
  return [
    ['预测任务谱系', name, 'executionMode', 'server', '正式服务端任务'],
    ['预测任务谱系', name, 'taskId', lineage.taskId, '任务标识'],
    ['预测任务谱系', name, 'modelVersion', lineage.modelVersion, '锁定模型版本'],
    ['预测任务谱系', name, 'workUnits', `${lineage.completedWorkUnits} / ${lineage.requestedWorkUnits}`, '完成 / 请求工作单元'],
    ['预测任务谱系', name, 'randomSeed', '0（确定性，无随机性）', '任务随机性合同'],
  ];
}

function bootstrapRows(result: BootstrapResult | undefined, source: SimulationResult): ExtractionRow[] {
  const section = '自助法';
  const name = result?.source?.name ?? 'Bootstrap';
  if (!result) return [[section, name, '中文诊断', '没有可用于提取的自助法结果；运行中、失败、空或失效结果不会导出统计数值。', '仅保留诊断']];
  const audit = auditBootstrapResult(result, source);
  if (!audit.valid) return [[section, name, '中文诊断', `自助法结果不可用：${audit.issues.join('；')}；不会导出伪造统计数值。`, '仅保留诊断']];
  return [
    [section, name, '结果状态', '当前结果（谱系、来源和重采样完整）', '产品自主结果'],
    [section, name, 'bootstrapRunId', result.bootstrapRunId, '独立 Bootstrap 运行标识'],
    [section, name, 'sourceRunId', result.sourceRunId, '来源仿真运行标识'],
    [section, name, 'modelHash', result.modelHash, '来源模型哈希'],
    [section, name, 'resultVersion', result.resultVersion, '结果合同版本'],
    [section, name, 'engineVersion', result.engineVersion, '引擎版本'],
    [section, name, 'createdAt', result.createdAt, '结果生成时间'],
    [section, name, 'source', `${result.source.kind}:${result.source.id}；${result.source.address}`, '真实仿真序列来源'],
    [section, name, 'configuration', JSON.stringify(result.configuration), 'Bootstrap 配置'],
    [section, name, 'completedResamples', String(result.completedResamples), '完成重采样数'],
    [section, name, 'failedResamples', String(result.failedResamples), '失败重采样数'],
    [section, name, 'observedStatistic', formatNumber(result.observedStatistic), '原始样本统计量'],
    [section, name, 'bootstrapMean', formatNumber(result.bootstrapMean), 'Bootstrap 均值'],
    [section, name, 'bias', formatNumber(result.bias), '偏差'],
    [section, name, 'standardError', formatNumber(result.standardError), 'Bootstrap 标准误'],
    [section, name, 'confidenceInterval', JSON.stringify(result.confidenceInterval), '百分位法置信区间'],
    [section, name, 'statistics', JSON.stringify(result.statistics), 'Bootstrap 分布统计'],
    ...result.histogram.map((bin, index) => [section, name, `分箱 ${index + 1}`, JSON.stringify(bin), 'Bootstrap 分布分箱'] as ExtractionRow),
    ...result.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic, '产品自主结果边界'] as ExtractionRow),
  ];
}

function dataAnalysisRows(result: DataAnalysisResult | undefined, dataset?: DataAnalysisDataset): ExtractionRow[] {
  const section = '数据分析';
  const name = result?.range ?? '数据分析';
  if (!result) return [[section, name, '中文诊断', '没有可用于提取的数据分析结果；运行中、失败、空或失效结果不会导出统计数值。', '仅保留诊断']];
  const audit = auditDataAnalysisResult(result, dataset);
  if (!audit.valid) return [[section, name, '中文诊断', `数据分析结果不可用：${audit.issues.join('；')}；不会导出伪造统计数值。`, '仅保留诊断']];
  return [
    [section, name, '结果状态', '当前结果（确定性分析谱系完整）', '产品自主结果'],
    [section, name, 'analysisRunId', result.analysisRunId, '独立分析运行标识'],
    [section, name, 'sourceWorkbookId', result.sourceWorkbookId, '来源工作簿'],
    [section, name, 'sourceWorkbookName', result.sourceWorkbookName, '来源工作簿名称'],
    [section, name, 'sourceHash', result.sourceHash, '来源数据哈希'],
    [section, name, 'sheet', result.sheet, '来源工作表'],
    [section, name, 'range', result.range, '来源区域'],
    [section, name, 'resultVersion', result.resultVersion, '结果合同版本'],
    [section, name, 'engineVersion', result.engineVersion, '引擎版本'],
    [section, name, 'randomness', result.randomness, '无随机抽样'],
    [section, name, 'createdAt', result.createdAt, '结果生成时间'],
    [section, name, 'configuration', JSON.stringify(result.configuration), '数据分析配置'],
    ...result.columns.flatMap((column) => [
      [section, column.name, '质量计数', JSON.stringify({ address: column.address, rowCount: column.rowCount, validCount: column.validCount, missingCount: column.missingCount, nonNumericCount: column.nonNumericCount, nonFiniteCount: column.nonFiniteCount, uniqueCount: column.uniqueCount }), '按原始工作表行对齐'] as ExtractionRow,
      [section, column.name, 'statistics', JSON.stringify(column.statistics), '描述统计'] as ExtractionRow,
      [section, column.name, 'outliers', JSON.stringify(column.outliers), 'IQR 异常值'] as ExtractionRow,
      ...column.histogram.map((bin, index) => [section, column.name, `分箱 ${index + 1}`, JSON.stringify(bin), '有限数值频数分箱'] as ExtractionRow),
    ]),
    ...result.correlations.map((correlation) => [section, `${correlation.leftName} / ${correlation.rightName}`, 'correlation', JSON.stringify(correlation), '同时有效样本相关性'] as ExtractionRow),
    ...result.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic, '产品自主结果边界'] as ExtractionRow),
  ];
}

function twoDimensionalRows(result: TwoDimensionalSimulationResult | undefined): ExtractionRow[] {
  const section = '二维仿真';
  const name = '二维仿真';
  if (!result) return [[section, name, '中文诊断', '没有可用于提取的二维仿真结果；运行中、失败、空或失效结果不会导出统计数值。', '仅保留诊断']];
  const series = Object.values(result.forecasts ?? {});
  const audit = auditTwoDimensionalResult(result);
  if (!audit.valid) return [[section, name, '中文诊断', `二维仿真结果不可用：${audit.issues.join('；')}；不会导出伪造统计数值。`, '仅保留诊断']];
  return [
    [section, name, '结果状态', '当前结果（双层运行、统计和索引完整）', '产品自主结果'],
    [section, name, 'runId', result.runId, '二维仿真运行标识'],
    [section, name, 'modelHash', result.modelHash, '模型哈希'],
    [section, name, 'resultVersion', result.resultVersion, '结果合同版本'],
    [section, name, 'engineVersion', result.engineVersion, '引擎版本'],
    [section, name, 'createdAt', result.createdAt, '结果生成时间'],
    [section, name, 'seed', String(result.seed), '固定随机种子'],
    [section, name, 'configuration', JSON.stringify({ requestedOuterTrials: result.requestedOuterTrials, requestedInnerTrials: result.requestedInnerTrials, requestedTrials: result.requestedTrials, uncertaintyAssumptionIds: result.uncertaintyAssumptionIds, variabilityAssumptionIds: result.variabilityAssumptionIds }), '二维分层配置'],
    [section, name, 'completedOuterTrials', String(result.completedOuterTrials), '完成外层试验数'],
    [section, name, 'completedInnerTrials', String(result.completedInnerTrials), '完成内层试验数'],
    [section, name, 'calculationErrors', String(result.calculationErrors), '计算错误数'],
    ...series.flatMap((item: TwoDimensionalForecastSeries) => [
      [section, `${item.name} · 内层`, 'statistics', JSON.stringify(item.statistics), '全部内层预测统计'] as ExtractionRow,
      [section, `${item.name} · 内层`, 'trialIndexes', JSON.stringify(item.trialIndexes), '0-based 全局内层索引'] as ExtractionRow,
      ...item.histogram.map((bin, index) => [section, `${item.name} · 内层`, `分箱 ${index + 1}`, JSON.stringify(bin), '内层预测分箱'] as ExtractionRow),
      [section, `${item.name} · 外层均值`, 'statistics', JSON.stringify(item.outerStatistics), '外层内层均值统计'] as ExtractionRow,
      [section, `${item.name} · 外层均值`, 'outerTrialIndexes', JSON.stringify(item.outerTrialIndexes), '0-based 外层索引'] as ExtractionRow,
      ...item.outerHistogram.map((bin, index) => [section, `${item.name} · 外层均值`, `分箱 ${index + 1}`, JSON.stringify(bin), '外层均值分箱'] as ExtractionRow),
    ]),
    ...result.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic, '产品自主结果边界'] as ExtractionRow),
  ];
}

function tornadoRows(result: TornadoAnalysisResult | undefined, source?: SimulationResult): ExtractionRow[] {
  const section = '龙卷风分析';
  const name = result?.target?.name ?? '龙卷风分析';
  const audit = auditTornadoResult(result, source);
  if (!audit.valid) return [[section, name, '中文诊断', `龙卷风结果不可用：${audit.issues.join('；')}；不会导出伪造影响值。`, '仅保留诊断']];
  return [
    [section, name, '结果状态', '当前结果（分位子集、谱系和全局索引完整）', '产品自主结果'],
    [section, name, 'analysisRunId', result!.analysisRunId, '独立分析运行标识'],
    [section, name, 'sourceRunId', result!.sourceRunId, '来源仿真运行标识'],
    [section, name, 'modelHash', result!.modelHash, '来源模型哈希'],
    [section, name, 'resultVersion', result!.resultVersion, '结果合同版本'],
    [section, name, 'target', JSON.stringify(result!.target), '目标预测'],
    [section, name, 'configuration', JSON.stringify(result!.configuration), '分位子集配置'],
    [section, name, 'trialIndexes', JSON.stringify(result!.trialIndexes), '共同全局试验索引'],
    [section, name, 'baselineTargetMean', formatNumber(result!.baselineTargetMean), '目标预测整体均值'],
    ...result!.items.flatMap((item) => [
      [section, item.assumptionName, 'impact', JSON.stringify({ lowValue: item.lowValue, highValue: item.highValue, lowTargetMean: item.lowTargetMean, highTargetMean: item.highTargetMean, lowDelta: item.lowDelta, highDelta: item.highDelta, impact: item.impact, lowTrialCount: item.lowTrialCount, highTrialCount: item.highTrialCount, lowTrials: item.lowTrials, highTrials: item.highTrials, diagnostic: item.diagnostic }), '低/高分位影响明细'] as ExtractionRow,
    ]),
    ...result!.diagnostics.map((diagnostic, index) => [section, name, `诊断 ${index + 1}`, diagnostic, '产品自主结果边界'] as ExtractionRow),
  ];
}

function buildRows(input: ExtractionInput): ExtractionRow[] {
  const rows: ExtractionRow[] = lineageRows(input.result);
  const types = new Set(input.types);
  if (types.has('Statistics')) rows.push(...statisticRows(input.result));
  if (types.has('Percentiles')) rows.push(...percentileRows(input.result, input.percentiles));
  if (types.has('Chart Bins')) rows.push(...histogramRows(input.result, input.chartBinRange ?? 'entire'));
  if (types.has('Sensitivity')) rows.push(...sensitivityRows(input.result));
  if (types.has('Values')) rows.push(...valueRows(input.result));
  const scenario = input.scenarioResult ?? input.scenarioAnalysis;
  if (scenario && types.has('Scenario analysis')) {
    rows.push(...scenarioRows(scenario));
  }
  if (types.has('Predictor')) {
    if (!input.predictorResult) throw new Error('没有可用于提取的 Predictor 结果。');
    rows.push(...predictorRows(input.predictorResult, input.predictorExecutionLineage));
  }
  if (types.has('Bootstrap') || types.has('自助法')) rows.push(...bootstrapRows(input.bootstrapResult, input.result));
  if (types.has('Data Analysis') || types.has('Data analysis') || types.has('数据分析')) rows.push(...dataAnalysisRows(input.dataAnalysisResult, input.dataAnalysisDataset));
  if (types.has('Two-dimensional simulation') || types.has('Two-Dimensional Simulation') || types.has('二维仿真')) rows.push(...twoDimensionalRows(input.twoDimensionalResult));
  if (types.has('Tornado analysis') || types.has('龙卷风分析')) rows.push(...tornadoRows(input.tornadoResult, input.result));
  return rows;
}

export function generateExtraction(input: ExtractionInput): GeneratedExtraction {
  if (!input.result) throw new Error('没有可用于提取的计算结果。');
  if (!input.types.length) throw new Error('请至少选择一种提取数据类型。');
  const header: ExtractionRow = ['数据类型', '序列', '字段', '值', '备注'];
  const rows = [header, ...buildRows(input)];
  const csv = `\uFEFF${rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}\r\n`;
  return { fileName: `${safeBaseName(input.workbookName)}-提取结果.csv`, csv };
}
