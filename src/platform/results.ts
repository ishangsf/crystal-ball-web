import { validHypergeometric, validHypergeometricOption } from '../engine/hypergeometric';
import { assertRiskRun, RISK_RESULT_VERSION, type RiskRun } from './riskGridContract';
import type { SimulationResult } from '../engine/types';
import { SIMULATION_RESULT_VERSION } from '../engine/lineage';
import { DECISION_TABLE_ENGINE_VERSION, DECISION_TABLE_RESULT_VERSION, validateDefinition as validateDecisionTableDefinition, type DecisionTableRunResult } from '../engine/decisionTable';
import { validNegativeBinomial } from '../engine/negativeBinomial';
import { DISTRIBUTION_FITTING_ENGINE_VERSION, validBinomialFitOption, SUPPORTED_FIT_DISTRIBUTIONS, DISTRIBUTION_FITTING_RESULT_VERSION, type DistributionFittingResult, fitDistributionsBatch, type DistributionFitSeries, type DistributionFittingConfiguration } from '../engine/fitting';
import { TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalSimulationResult } from '../engine/twoDimensional';
import { BOOTSTRAP_RESULT_VERSION, type BootstrapResult } from '../engine/bootstrap';
import { DATA_ANALYSIS_RESULT_VERSION, type DataAnalysisResult } from '../engine/dataAnalysis';
import { analyzeTornado, TORNADO_CANCELLED_RESULT_VERSION, TORNADO_RESULT_VERSION, type TornadoAnalysisResult } from '../engine/tornado';
import { analyzeOptimization, OPTIMIZATION_RESULT_VERSION, type OptimizationEvaluation, type OptimizationEvaluator, type OptimizationResult } from '../engine/optimization';
import { auditPredictorResult } from '../report/predictorResultContract';
import type { PredictorResult } from '../engine/timeSeries';
import { addOnlineStatistics, buildHistogram, createOnlineStatistics, summarizeOnline } from '../engine/statistics';
import { PlatformDomainError } from './errors';
import { cloneSerializable } from './serialization';
import type { IsoTimestamp, TaskId, VersionedEntityReference } from './task';

export const RESULT_CONTRACT_VERSION = 'v1' as const;
export const PREDICTOR_RESULT_VERSION = '1.0.0' as const;
export type TaskComputationKind = 'simulation' | 'two-dimensional-simulation' | 'bootstrap' | 'data-analysis' | 'tornado' | 'distribution-fitting' | 'optimization' | 'predictor' | 'decision-table' | 'risk-grid';
export type TaskComputationResult = SimulationResult | TwoDimensionalSimulationResult | BootstrapResult | DataAnalysisResult | TornadoAnalysisResult | DistributionFittingResult | OptimizationResult | PredictorResult | DecisionTableRunResult | RiskRun;

type TaskResultRecordBase = {
  contractVersion: typeof RESULT_CONTRACT_VERSION;
  taskId: TaskId;
  model: VersionedEntityReference;
  createdAt: IsoTimestamp;
};

export type OrdinarySimulationResultRecord = TaskResultRecordBase & {
  /** Omitted on legacy v1 records, where it means ordinary simulation. */
  computationKind?: 'simulation';
  result: SimulationResult;
};

export type TwoDimensionalResultRecord = TaskResultRecordBase & {
  computationKind: 'two-dimensional-simulation';
  result: TwoDimensionalSimulationResult;
};

export type BootstrapResultRecord = TaskResultRecordBase & {
  computationKind: 'bootstrap';
  result: BootstrapResult;
};

export type DataAnalysisResultRecord = TaskResultRecordBase & {
  computationKind: 'data-analysis';
  result: DataAnalysisResult;
};

export type TornadoResultRecord = TaskResultRecordBase & {
  computationKind: 'tornado';
  result: TornadoAnalysisResult;
};

export type DistributionFittingResultRecord = TaskResultRecordBase & {
  computationKind: 'distribution-fitting';
  result: DistributionFittingResult;
};

export type OptimizationResultRecord = TaskResultRecordBase & {
  computationKind: 'optimization';
  result: OptimizationResult;
};
export type PredictorResultRecord = TaskResultRecordBase & {
  computationKind: 'predictor';
  result: PredictorResult;
};
export type RiskGridResultRecord = TaskResultRecordBase & { computationKind: 'risk-grid'; result: RiskRun };
export type DecisionTableResultRecord = TaskResultRecordBase & {
  computationKind: 'decision-table';
  result: DecisionTableRunResult;
};

export type SimulationResultRecord = OrdinarySimulationResultRecord | TwoDimensionalResultRecord | BootstrapResultRecord | DataAnalysisResultRecord | TornadoResultRecord | DistributionFittingResultRecord | OptimizationResultRecord | PredictorResultRecord | DecisionTableResultRecord | RiskGridResultRecord;

export interface SimulationResultStore {
  get(taskId: TaskId): Promise<SimulationResultRecord | undefined>;
  put(record: SimulationResultRecord): Promise<SimulationResultRecord>;
  delete(taskId: TaskId): Promise<boolean>;
}

/**
 * A replay is valid only when the task and pinned model identity, as well as
 * the result payload, are unchanged. `createdAt` is intentionally excluded:
 * a worker retry may legitimately stage the same result at a later time.
 */
export function isSameSimulationResultRecord(
  left: SimulationResultRecord,
  right: SimulationResultRecord,
): boolean {
  return left.taskId === right.taskId
    && left.model.id === right.model.id
    && left.model.version === right.model.version
    && (left.computationKind ?? 'simulation') === (right.computationKind ?? 'simulation')
    && JSON.stringify(left.result) === JSON.stringify(right.result);
}

/** Process-local result store used for development and single-node deployments. */
export class InMemorySimulationResultStore implements SimulationResultStore {
  private readonly records = new Map<TaskId, SimulationResultRecord>();

  async get(taskId: TaskId): Promise<SimulationResultRecord | undefined> {
    assertTaskId(taskId);
    const record = this.records.get(taskId);
    return record === undefined ? undefined : cloneResultRecord(record);
  }

  async put(record: SimulationResultRecord): Promise<SimulationResultRecord> {
    assertResultRecord(record);
    const existing = this.records.get(record.taskId);
    if (existing) {
      if (!isSameSimulationResultRecord(existing, record)) {
        throw new PlatformDomainError('TASK_ALREADY_EXISTS', `任务“${record.taskId}”已有不同计算结果。`);
      }
      return cloneResultRecord(existing);
    }
    const stored = cloneResultRecord(record);
    this.records.set(record.taskId, stored);
    return cloneResultRecord(stored);
  }

  async delete(taskId: TaskId): Promise<boolean> {
    assertTaskId(taskId);
    return this.records.delete(taskId);
  }
}

export function assertResultRecord(record: SimulationResultRecord): void {
  if (!record || typeof record !== 'object' || record.contractVersion !== RESULT_CONTRACT_VERSION) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果记录合同版本无效。');
  }
  assertTaskId(record.taskId);
  if (!record.model || typeof record.model.id !== 'string' || !record.model.id.trim() || typeof record.model.version !== 'string' || !record.model.version.trim()) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果必须引用有效模型版本。');
  }
  if (typeof record.createdAt !== 'string' || Number.isNaN(Date.parse(record.createdAt))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果 createdAt 必须是有效 ISO 时间戳。');
  }
  if (record.computationKind !== undefined && record.computationKind !== 'simulation' && record.computationKind !== 'two-dimensional-simulation' && record.computationKind !== 'bootstrap' && record.computationKind !== 'data-analysis' && record.computationKind !== 'tornado' && record.computationKind !== 'distribution-fitting' && record.computationKind !== 'optimization' && record.computationKind !== 'predictor' && record.computationKind !== 'decision-table' && record.computationKind !== 'risk-grid') throw new PlatformDomainError('INVALID_TASK_INPUT', '结果记录 computationKind 无效。');
  const kind = (record.computationKind ?? 'simulation') as TaskComputationKind;
  if (kind === 'two-dimensional-simulation') {
    if (record.result.resultVersion !== TWO_DIMENSIONAL_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果记录与结果版本不一致。');
    assertTwoDimensionalResult(record.result);
  } else if (kind === 'bootstrap') {
    if (record.result.resultVersion !== BOOTSTRAP_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 结果记录与结果版本不一致。');
    assertBootstrapResult(record.result);
  } else if (kind === 'data-analysis') {
    if (record.result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析结果记录与结果版本不一致。');
    assertDataAnalysisResult(record.result);
  } else if (kind === 'tornado') {
    if (record.result.resultVersion !== TORNADO_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '龙卷风结果记录与结果版本不一致。');
    assertTornadoResult(record.result);
  } else if (kind === 'distribution-fitting') {
    if (record.result.resultVersion !== DISTRIBUTION_FITTING_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合结果记录与结果版本不一致。');
    assertDistributionFittingResult(record.result);
    const fitting = record.result;
    if (fitting.modelId !== record.model.id || fitting.modelVersion !== record.model.version
      || fitting.source.workbookId !== record.model.id) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合结果的模型、来源工作簿与结果记录谱系不一致。');
    }
  } else if (kind === 'optimization') {
    if (record.result.resultVersion !== OPTIMIZATION_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果记录与结果版本不一致。');
    assertOptimizationResult(record.result);
    const optimization = record.result;
    if (optimization.sourceModelId !== record.model.id) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果的模型与结果记录谱系不一致。');
  } else if (kind === 'predictor') {
    if (record.result.resultVersion !== PREDICTOR_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor 结果记录与结果版本不一致。');
    assertPredictorResult(record.result);
    if (record.result.source.workbookId !== record.model.id) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Predictor 结果来源与结果记录模型不一致。');
  } else if (kind === 'risk-grid') {
    assertRiskRun(record.result as RiskRun, record.taskId, record.model);
  } else if (kind === 'decision-table') {
    if (record.result.resultVersion !== DECISION_TABLE_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果记录与结果版本不一致。');
    assertDecisionTableResult(record.result);
    if (record.result.sourceModelId !== record.model.id || record.result.sourceModelVersion !== record.model.version) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果来源与结果记录模型不一致。');
  } else {
    const resultVersion = (record.result as unknown as { resultVersion?: unknown }).resultVersion;
    if (resultVersion === TWO_DIMENSIONAL_RESULT_VERSION || resultVersion === BOOTSTRAP_RESULT_VERSION || resultVersion === TORNADO_RESULT_VERSION || resultVersion === TORNADO_CANCELLED_RESULT_VERSION || resultVersion === DISTRIBUTION_FITTING_RESULT_VERSION || resultVersion === OPTIMIZATION_RESULT_VERSION || resultVersion === PREDICTOR_RESULT_VERSION || resultVersion === DECISION_TABLE_RESULT_VERSION || resultVersion === RISK_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '普通仿真结果记录不能包含二维、Bootstrap、龙卷风、分布拟合、优化、Predictor 或决策表结果。');
    assertSimulationResultTrialIndexes(record.result as SimulationResult);
  }
  try {
    cloneSerializable(stripUndefined(record.result));
  } catch {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果必须是可安全 JSON 序列化的数据。');
  }
}

export function assertPredictorResult(value: TaskComputationResult): asserts value is PredictorResult {
  const audit = auditPredictorResult(value);
  if (audit.status !== 'current') throw new PlatformDomainError('INVALID_TASK_INPUT', audit.diagnostic);
}

/** Validates the complete, deterministic decision-table payload before storage. */
export function assertDecisionTableResult(value: TaskComputationResult): asserts value is DecisionTableRunResult {
  const result = value as Partial<DecisionTableRunResult> & Record<string, unknown>;
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果必须是 JSON 对象。');
  }
  assertExactKeys(result, ['resultVersion', 'runId', 'modelHash', 'sourceModelId', 'sourceModelVersion', 'createdAt', 'engineVersion', 'definition', 'rows', 'totalCombinations'], '决策表结果');
  if (result.resultVersion !== DECISION_TABLE_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果版本无效。');
  if (!isNonBlankText(result.runId) || !isNonBlankText(result.sourceModelId) || !isNonBlankText(result.sourceModelVersion)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果运行谱系标识无效。');
  }
  if (typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash)) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果 modelHash 无效。');
  if (typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果 createdAt 必须是有效时间戳。');
  if (result.engineVersion !== DECISION_TABLE_ENGINE_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表结果 engineVersion 无效。');
  try {
    const definition = result.definition;
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) throw new Error('definition 必须是对象。');
    assertExactKeys(definition as Record<string, unknown>, ['id', 'name', 'targetForecastId', 'variables'], '决策表 definition');
    validateDecisionTableDefinition(definition as DecisionTableRunResult['definition']);
  } catch (error) {
    if (error instanceof PlatformDomainError) throw error;
    throw new PlatformDomainError('INVALID_TASK_INPUT', error instanceof Error ? `决策表 definition 无效：${error.message}` : '决策表 definition 无效。');
  }
  const totalCombinations = result.totalCombinations as number;
  if (!Number.isSafeInteger(totalCombinations) || totalCombinations < 1 || totalCombinations > 10_000) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 totalCombinations 必须在 1 到 10,000 之间。');
  const definition = result.definition as DecisionTableRunResult['definition'];
  let expectedCombinations = 1;
  for (const variable of definition.variables) {
    if (expectedCombinations > Math.floor(Number.MAX_SAFE_INTEGER / variable.values.length)) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表组合数超过安全整数范围。');
    expectedCombinations *= variable.values.length;
  }
  if (totalCombinations !== expectedCombinations) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 totalCombinations 与 definition 取值数量不一致。');
  if (!Array.isArray(result.rows) || result.rows.length !== totalCombinations) throw new PlatformDomainError('INVALID_TASK_INPUT', '决策表 rows 必须完整覆盖所有组合。');
  const variableIds = definition.variables.map((variable) => variable.id);
  result.rows.forEach((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 rows[${index}] 必须是对象。`);
    const candidate = row as unknown as Record<string, unknown>;
    assertExactKeys(candidate, ['values', 'forecasts', 'targetValue'], `决策表 rows[${index}]`);
    const values = candidate.values;
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 rows[${index}].values 必须是对象。`);
    const valueMap = values as Record<string, unknown>;
    if (Object.keys(valueMap).length !== variableIds.length || variableIds.some((id) => !Object.prototype.hasOwnProperty.call(valueMap, id) || !Number.isFinite(valueMap[id]))) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 rows[${index}].values 必须完整且包含有限数值。`);
    }
    let quotient = index;
    for (let variableIndex = definition.variables.length - 1; variableIndex >= 0; variableIndex -= 1) {
      const variable = definition.variables[variableIndex]!;
      const expected = variable.values[quotient % variable.values.length]!;
      quotient = Math.floor(quotient / variable.values.length);
      if (valueMap[variable.id] !== expected) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 rows[${index}].values 未按规范组合顺序排列。`);
    }
    const forecasts = candidate.forecasts;
    if (!forecasts || typeof forecasts !== 'object' || Array.isArray(forecasts) || !Object.keys(forecasts).length || Object.values(forecasts as Record<string, unknown>).some((item) => !Number.isFinite(item))) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 rows[${index}].forecasts 必须是非空有限数值映射。`);
    }
    const targetForecastId = definition.targetForecastId;
    const target = (forecasts as Record<string, unknown>)[targetForecastId];
    if (!Number.isFinite(target) || !Number.isFinite(candidate.targetValue) || target !== candidate.targetValue) throw new PlatformDomainError('INVALID_TASK_INPUT', `决策表 rows[${index}] 目标预测值无效。`);
  });
}

export function auditPredictorDeterministicPayload(result: PredictorResult, expected: PredictorResult): string[] {
  const left = auditPredictorResult(result);
  if (left.status !== 'current') return [left.diagnostic];
  const right = auditPredictorResult(expected);
  if (right.status !== 'current') return [right.diagnostic];
  return JSON.stringify(stripResultLineage(result)) === JSON.stringify(stripResultLineage(expected)) ? [] : ['Predictor 结果与锁定来源重算结果不一致。'];
}

function stripResultLineage(result: PredictorResult): unknown {
  const clone = structuredClone(result) as Record<string, unknown>;
  delete clone.runId; delete clone.createdAt;
  return clone;
}

export function assertDistributionFittingResult(value: TaskComputationResult): asserts value is DistributionFittingResult {
  const result = value as Partial<DistributionFittingResult>;
  if (!result || result.resultVersion !== DISTRIBUTION_FITTING_RESULT_VERSION
    || typeof result.fittingRunId !== 'string' || !result.fittingRunId.trim()
    || typeof result.modelId !== 'string' || !result.modelId.trim() || typeof result.modelVersion !== 'string' || !result.modelVersion.trim()
    || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))
    || (result.engineVersion !== DISTRIBUTION_FITTING_ENGINE_VERSION && result.engineVersion !== '0.2.3' && result.engineVersion !== '0.2.2' && result.engineVersion !== '0.2.1' && result.engineVersion !== '0.2.0') || result.randomness !== 'none'
    || !result.source || typeof result.source.workbookId !== 'string' || !result.source.workbookId.trim() || typeof result.source.workbookName !== 'string' || !result.source.workbookName.trim()
    || typeof result.source.sheet !== 'string' || !result.source.sheet.trim() || typeof result.source.range !== 'string' || !result.source.range.trim()
    || (result.source.orientation !== '行' && result.source.orientation !== '列') || typeof result.source.hasHeader !== 'boolean' || typeof result.source.sourceHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.source.sourceHash)
    || !result.configuration || !Array.isArray(result.configuration.candidates) || !result.configuration.candidates.length || new Set(result.configuration.candidates).size !== result.configuration.candidates.length
    || result.configuration.candidates.some((candidate) => !(SUPPORTED_FIT_DISTRIBUTIONS as readonly string[]).includes(candidate))
    || (result.engineVersion === '0.2.0' && result.configuration.candidates.includes('binomial'))
    || (result.engineVersion !== DISTRIBUTION_FITTING_ENGINE_VERSION && result.configuration.candidates.some(id =>
      id === 'geometric' || id === 'hypergeometric' || id === 'pareto' || id === 'maximum-extreme' || id === 'minimum-extreme'))
    || (result.engineVersion !== DISTRIBUTION_FITTING_ENGINE_VERSION && result.engineVersion !== '0.2.3' && result.configuration.candidates.some(id =>
      id === 'negative-binomial' || id === 'student-t' || id === 'logistic'))
    || ((result.engineVersion === '0.2.0' || result.engineVersion === '0.2.1') && result.configuration.candidates.some(id => id === 'gamma' || id === 'beta-pert'))
    || !validHypergeometricOption(result.configuration.candidates, result.configuration.hypergeometric)
    || !validBinomialFitOption(result.configuration.candidates, result.configuration.binomialTrials)
    || typeof result.configuration.excludeOutliers !== 'boolean' || !Number.isFinite(result.configuration.confidenceLevel) || result.configuration.confidenceLevel <= 0 || result.configuration.confidenceLevel >= 1
    || !Number.isSafeInteger(result.source.seriesCount) || result.source.seriesCount < 1
    || !Number.isSafeInteger(result.totalSeries) || result.totalSeries !== result.source.seriesCount
    || !Number.isSafeInteger(result.completedSeries) || result.completedSeries !== result.totalSeries
    || !Number.isSafeInteger(result.calculationErrors) || result.calculationErrors !== 0
    || !Array.isArray(result.series) || result.series.length !== result.totalSeries
    || !Array.isArray(result.diagnostics)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合结果不完整或谱系无效。');
  const seriesIds = new Set<string>();
  for (const entry of result.series) {
    if (!entry || typeof entry.id !== 'string' || !entry.id.trim() || typeof entry.name !== 'string' || !entry.name.trim()
      || !Number.isSafeInteger(entry.sourceCount) || entry.sourceCount < 0 || !Number.isSafeInteger(entry.finiteCount) || entry.finiteCount < 0 || entry.finiteCount > entry.sourceCount
      || !Array.isArray(entry.results) || !Array.isArray(entry.diagnostics) || (entry.results.length === 0 && entry.diagnostics.length === 0)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合结果序列无效。');
    if (seriesIds.has(entry.id)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合结果序列标识不能重复。');
    seriesIds.add(entry.id);
    for (const fit of entry.results) {
      if (!fit || !(SUPPORTED_FIT_DISTRIBUTIONS as readonly string[]).includes(fit.id) || !Number.isFinite(fit.statistic) || !Number.isFinite(fit.quality) || !Number.isFinite(fit.rootMeanSquaredError) || !Array.isArray(fit.parameters) || fit.parameters.some((parameter) => !Number.isFinite(parameter)) || !Number.isSafeInteger(fit.sampleCount) || fit.sampleCount < 3 || fit.sampleCount + fit.excludedCount !== entry.finiteCount || (!result.configuration.excludeOutliers && fit.excludedCount !== 0) || !Number.isSafeInteger(fit.excludedCount) || fit.excludedCount < 0 || !Number.isFinite(fit.confidenceLevel) || !Number.isFinite(fit.pValue) || !Number.isFinite(fit.criticalValue) || typeof fit.acceptedAtConfidence !== 'boolean' || !Array.isArray(fit.parameterConfidenceIntervals)) throw new PlatformDomainError('INVALID_TASK_INPUT', '分布拟合统计量或参数无效。');
      if (!result.configuration.candidates.includes(fit.id)) throw new PlatformDomainError('INVALID_TASK_INPUT', '拟合结果包含未请求的候选。');
      const [first, second, third] = fit.parameters;
      if ((fit.id === 'geometric' && (fit.parameters.length !== 1 || !validNegativeBinomial(first, 1)))
        || (fit.id === 'hypergeometric' && (fit.parameters.length !== 3 || !validHypergeometric(first, second, third)
          || second !== result.configuration.hypergeometric?.trials || third !== result.configuration.hypergeometric?.population))
        || (fit.id === 'pareto' && (fit.parameters.length !== 2 || first <= 0 || second <= 0.05 || second >= 1e6))
        || ((fit.id === 'maximum-extreme' || fit.id === 'minimum-extreme') && (fit.parameters.length !== 2 || second <= 0))) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', '几何、超几何、帕累托或极值分布拟合参数无效。');
      }
      if ((fit.id === 'negative-binomial' && (fit.parameters.length !== 2 || !validNegativeBinomial(first, second)))
        || (fit.id === 'logistic' && (fit.parameters.length !== 2 || second <= 0))
        || (fit.id === 'student-t' && (fit.parameters.length !== 3 || second <= 0 || !Number.isInteger(third) || third < 1 || third > 30))) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', '负二项、逻辑斯蒂或学生 t 拟合参数无效。');
      }
      if ((fit.id === 'gamma' || fit.id === 'beta-pert') && (fit.parameters.length !== 3 ||
        (fit.id === 'gamma' ? fit.parameters[0] !== 0 || fit.parameters[1] <= 0 || fit.parameters[2] <= 0.05 || fit.parameters[2] >= 1e6
          : fit.parameters[0] >= fit.parameters[2] || fit.parameters[1] < fit.parameters[0] || fit.parameters[1] > fit.parameters[2]))) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', 'Gamma 或 BetaPERT 拟合参数无效。');
      }
      if (fit.id === 'binomial' && (fit.parameters.length !== 2 || fit.parameters[0] !== result.configuration.binomialTrials
        || fit.parameters[1] < 0 || fit.parameters[1] > 1)) throw new PlatformDomainError('INVALID_TASK_INPUT', '二项分布参数与拟合配置不符。');
    }
  }
}

export function assertOptimizationResult(value: TaskComputationResult): asserts value is OptimizationResult {
  const result = value as Partial<OptimizationResult>;
  if (!result || result.resultVersion !== OPTIMIZATION_RESULT_VERSION
    || typeof result.optimizationRunId !== 'string' || !result.optimizationRunId.trim()
    || typeof result.sourceModelId !== 'string' || !result.sourceModelId.trim()
    || typeof result.sourceModelName !== 'string' || !result.sourceModelName.trim()
    || typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash)
    || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))
    || typeof result.engineVersion !== 'string' || !result.engineVersion.trim() || result.randomness !== 'none'
    || !result.configuration || !Number.isSafeInteger(result.configuration.maximumEvaluations) || result.configuration.maximumEvaluations < 1
    || (result.configuration.algorithm !== 'deterministic-grid' && result.configuration.algorithm !== 'deterministic-adaptive')
    || typeof result.configuration.algorithmVersion !== 'string' || !result.configuration.algorithmVersion.trim()
    || (result.configuration.evaluationOrder !== 'cartesian-model-order' && result.configuration.evaluationOrder !== 'deterministic-anchor-low-discrepancy-refinement')
    || !Array.isArray(result.configuration.variableOrder) || result.configuration.variableOrder.length < 1
    || result.configuration.variableOrder.some((id) => typeof id !== 'string' || !id.trim())
    || !Number.isSafeInteger(result.configuration.objectiveCount) || result.configuration.objectiveCount < 1
    || !result.definition || !Array.isArray(result.definition.variables)
    || !Array.isArray(result.evaluations) || !Number.isSafeInteger(result.totalCombinations) || (result.totalCombinations as number) < 1
    || !Number.isSafeInteger(result.evaluatedCombinations) || result.evaluatedCombinations !== result.evaluations.length || (result.evaluatedCombinations as number) < 1
    || !Number.isSafeInteger(result.feasibleCombinations) || (result.feasibleCombinations as number) < 0 || (result.feasibleCombinations as number) > (result.evaluatedCombinations as number)
    || (result.searchSpaceSize !== null && (!Number.isSafeInteger(result.searchSpaceSize) || (result.searchSpaceSize as number) < 1))
    || typeof result.exhaustive !== 'boolean'
    || !['exhausted-search-space', 'evaluation-budget-reached', 'converged'].includes(result.terminationReason as string)
    || !Array.isArray(result.paretoFrontier) || result.stopped !== false
    || !Array.isArray(result.diagnostics)) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果不完整、已取消或谱系无效。');
  const valid = result as OptimizationResult;
  if (valid.evaluatedCombinations > valid.configuration.maximumEvaluations || valid.feasibleCombinations > valid.evaluatedCombinations) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果评估计数超出任务预算。');
  if (valid.configuration.algorithm === 'deterministic-grid' && (valid.configuration.algorithmVersion !== 'grid-1.0.0' || valid.configuration.evaluationOrder !== 'cartesian-model-order' || !valid.exhaustive || valid.totalCombinations !== valid.searchSpaceSize || valid.evaluatedCombinations !== valid.totalCombinations || valid.terminationReason !== 'exhausted-search-space')) throw new PlatformDomainError('INVALID_TASK_INPUT', 'deterministic-grid 结果未完整覆盖搜索空间。');
  if (valid.configuration.algorithm === 'deterministic-adaptive' && (valid.configuration.algorithmVersion !== 'adaptive-1.0.0' || valid.configuration.evaluationOrder !== 'deterministic-anchor-low-discrepancy-refinement' || valid.exhaustive || valid.terminationReason === 'converged' && valid.evaluatedCombinations >= valid.configuration.maximumEvaluations)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'deterministic-adaptive 结果终止状态或算法版本无效。');
  if (valid.terminationReason === 'evaluation-budget-reached' && valid.evaluatedCombinations !== valid.configuration.maximumEvaluations) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化达到评估预算时实际评估数必须等于 maximumEvaluations。');
  if (valid.terminationReason === 'exhausted-search-space' && (valid.searchSpaceSize === null || valid.evaluatedCombinations !== valid.searchSpaceSize)) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化搜索空间耗尽时实际评估数必须等于 searchSpaceSize。');
  if (valid.terminationReason === 'converged' && (valid.configuration.algorithm !== 'deterministic-adaptive' || valid.evaluatedCombinations >= valid.configuration.maximumEvaluations)) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化 converged 仅适用于提前收敛的 adaptive 结果。');
  const variableIds = valid.configuration.variableOrder;
  const definitionVariableIds = valid.definition.variables.map((variable) => variable.id);
  if (definitionVariableIds.length !== variableIds.length || definitionVariableIds.some((id, index) => id !== variableIds[index])) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 variableOrder 与 definition 不一致。');
  const objectiveCount = 1 + (valid.definition.objectives?.length ?? 0);
  if (valid.configuration.objectiveCount !== objectiveCount) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 objectiveCount 与 definition 不一致。');
  const seenIndexes = new Set<number>();
  valid.evaluations.forEach((evaluation, index) => {
    assertOptimizationEvaluation(evaluation, variableIds, valid.configuration.objectiveCount, index);
    if (seenIndexes.has(evaluation.evaluationIndex ?? index)) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 evaluationIndex 不能重复。');
    seenIndexes.add(evaluation.evaluationIndex ?? index);
  });
  if (valid.feasibleCombinations !== valid.evaluations.filter((evaluation) => evaluation.feasible).length) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 feasibleCombinations 与 evaluations 不一致。');
  if (valid.best !== null) assertOptimizationEvaluation(valid.best, variableIds, valid.configuration.objectiveCount, -1);
  valid.paretoFrontier.forEach((entry) => assertOptimizationEvaluation(entry, variableIds, valid.configuration.objectiveCount, -1));
  const evaluationByIndex = new Map(valid.evaluations.map((entry) => [entry.evaluationIndex!, entry]));
  if (valid.best !== null && (!valid.best.feasible || JSON.stringify(evaluationByIndex.get(valid.best.evaluationIndex!)) !== JSON.stringify(valid.best))) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 best 必须回指 evaluations 中的可行记录。');
  for (const entry of valid.paretoFrontier) if (JSON.stringify(evaluationByIndex.get(entry.evaluationIndex!)) !== JSON.stringify(entry) || !entry.feasible) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 Pareto 前沿必须回指 evaluations 中的可行记录。');
  const frontierIndexes = valid.paretoFrontier.map((entry) => entry.evaluationIndex!);
  if (new Set(frontierIndexes).size !== frontierIndexes.length) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果 Pareto 前沿 evaluationIndex 不能重复。');
  if (valid.feasibleCombinations === 0 && (valid.best !== null || valid.paretoFrontier.length !== 0)) throw new PlatformDomainError('INVALID_TASK_INPUT', '无可行组合时不得提供 best 或 Pareto 前沿。');
  if (valid.feasibleCombinations > 0 && (valid.best === null || valid.paretoFrontier.length === 0)) throw new PlatformDomainError('INVALID_TASK_INPUT', '存在可行组合时必须提供 best 和 Pareto 前沿。');
}

function assertOptimizationEvaluation(value: unknown, variableIds: readonly string[], objectiveCount: number, expectedIndex: number): asserts value is OptimizationEvaluation {
  const evaluation = value as Partial<OptimizationEvaluation>;
  if (!evaluation || !evaluation.values || !evaluation.forecasts || !Number.isFinite(evaluation.objectiveValue)
    || !Array.isArray(evaluation.objectiveValues) || evaluation.objectiveValues.length !== objectiveCount || evaluation.objectiveValues.some((v) => !Number.isFinite(v))
    || typeof evaluation.feasible !== 'boolean' || !Array.isArray(evaluation.violations)
    || !Number.isSafeInteger(evaluation.evaluationIndex) || (expectedIndex >= 0 && evaluation.evaluationIndex !== expectedIndex)
    || Object.keys(evaluation.values).length !== variableIds.length || variableIds.some((id) => typeof evaluation.values![id] !== 'number' || !Number.isFinite(evaluation.values![id]))
    || Object.values(evaluation.forecasts).some((v) => typeof v !== 'number' || !Number.isFinite(v))) throw new PlatformDomainError('INVALID_TASK_INPUT', '优化结果中的评估记录无效。');
}

export function auditOptimizationDeterministicPayload(result: OptimizationResult, evaluate: OptimizationEvaluator): string[] {
  const expected = analyzeOptimization(result.definition, evaluate, { algorithm: result.configuration.algorithm, maximumEvaluations: result.configuration.maximumEvaluations, lineage: { sourceModelId: result.sourceModelId, sourceModelName: result.sourceModelName, modelHash: result.modelHash, engineVersion: result.engineVersion } });
  const mismatches: string[] = [];
  const fields: (keyof OptimizationResult)[] = ['configuration', 'definition', 'best', 'evaluations', 'totalCombinations', 'evaluatedCombinations', 'feasibleCombinations', 'searchSpaceSize', 'exhaustive', 'terminationReason', 'paretoFrontier', 'stopped'];
  for (const field of fields) if (JSON.stringify(result[field]) !== JSON.stringify(expected[field])) mismatches.push(field);
  return mismatches;
}

export function auditDistributionFittingDeterministicPayload(result: DistributionFittingResult, series: readonly DistributionFitSeries[], configuration: DistributionFittingConfiguration): string[] {
  try {
    assertDistributionFittingResult(result);
    const expected = fitDistributionsBatch([...series], configuration.candidates, configuration.excludeOutliers, configuration.confidenceLevel, configuration.binomialTrials, configuration.hypergeometric);
    return JSON.stringify(result.series) === JSON.stringify(expected) ? [] : ['分布拟合结果与当前模型来源的确定性重算结果不一致。'];
  } catch (error) {
    return [error instanceof Error ? error.message : '分布拟合结果无法重算。'];
  }
}

export function assertTornadoResult(value: TaskComputationResult): asserts value is TornadoAnalysisResult {
  const result = value as Partial<TornadoAnalysisResult>;
  if (!result || result.resultVersion !== TORNADO_RESULT_VERSION
    || typeof result.analysisRunId !== 'string' || !result.analysisRunId.trim()
    || typeof result.sourceRunId !== 'string' || !result.sourceRunId.trim()
    || typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash)
    || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))
    || typeof result.engineVersion !== 'string' || !result.engineVersion.trim()
    || result.sourceResultVersion !== SIMULATION_RESULT_VERSION
    || !result.target || typeof result.target.id !== 'string' || !result.target.id.trim() || typeof result.target.name !== 'string' || !result.target.name.trim() || typeof result.target.address !== 'string' || !result.target.address.trim()
    || !result.configuration || result.configuration.targetForecastId !== result.target.id
    || !Number.isFinite(result.configuration.lowPercentile) || !Number.isFinite(result.configuration.highPercentile)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '龙卷风结果运行谱系或配置无效。');
  }
  const complete = result as TornadoAnalysisResult;
  if (complete.configuration.lowPercentile >= complete.configuration.highPercentile || complete.configuration.highPercentile > 1
    || complete.lowPercentile !== complete.configuration.lowPercentile || complete.highPercentile !== complete.configuration.highPercentile
    || complete.stopped !== false || complete.terminationReason !== 'completed'
    || !Number.isSafeInteger(complete.totalTrials) || complete.totalTrials < 1
    || !Number.isSafeInteger(complete.retainedTrials) || complete.retainedTrials < 3 || complete.retainedTrials > complete.totalTrials
    || !Number.isSafeInteger(complete.calculationErrors) || complete.calculationErrors < 0 || complete.calculationErrors > complete.totalTrials
    || complete.retainedTrials !== complete.totalTrials - complete.calculationErrors
    || !Number.isSafeInteger(complete.processedItems) || complete.processedItems !== complete.totalItems!
    || !Number.isSafeInteger(complete.totalItems) || complete.totalItems! < 1
    || !Array.isArray(complete.trialIndexes) || complete.trialIndexes.length !== complete.retainedTrials
    || complete.trialIndexes.some((index, position) => !Number.isSafeInteger(index) || index < 0 || (position > 0 && index <= complete.trialIndexes[position - 1]!))
    || !Array.isArray(complete.items) || complete.items.length !== complete.totalItems!
    || complete.items.some((item) => !item || typeof item.assumptionId !== 'string' || !item.assumptionId.trim()
      || typeof item.assumptionName !== 'string' || !item.assumptionName.trim() || typeof item.assumptionAddress !== 'string' || !item.assumptionAddress.trim()
      || !Number.isSafeInteger(item.modelOrder) || item.modelOrder < 0
      || ![item.lowValue, item.highValue, item.lowTargetMean, item.highTargetMean, item.lowDelta, item.highDelta, item.impact].every(Number.isFinite)
      || !Number.isSafeInteger(item.lowTrialCount) || item.lowTrialCount < 1 || !Number.isSafeInteger(item.highTrialCount) || item.highTrialCount < 1
      || !Array.isArray(item.lowTrials) || item.lowTrials.length !== item.lowTrialCount || !Array.isArray(item.highTrials) || item.highTrials.length !== item.highTrialCount
      || item.lowTrials.some((pair) => !pair || !Number.isSafeInteger(pair.retainedPosition) || pair.retainedPosition < 0 || pair.retainedPosition >= complete.retainedTrials || !Number.isSafeInteger(pair.globalTrialIndex) || pair.globalTrialIndex < 0 || pair.globalTrialIndex >= complete.totalTrials)
      || item.highTrials.some((pair) => !pair || !Number.isSafeInteger(pair.retainedPosition) || pair.retainedPosition < 0 || pair.retainedPosition >= complete.retainedTrials || !Number.isSafeInteger(pair.globalTrialIndex) || pair.globalTrialIndex < 0 || pair.globalTrialIndex >= complete.totalTrials))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '龙卷风结果必须是完整、有限且未取消的结果。');
  }
}

export function auditTornadoDeterministicPayload(result: TornadoAnalysisResult, source: SimulationResult): string[] {
  try {
    assertTornadoResult(result);
    const expected = analyzeTornado(source, { targetForecastId: result.configuration.targetForecastId, lowPercentile: result.configuration.lowPercentile, highPercentile: result.configuration.highPercentile });
    const fields: Array<keyof TornadoAnalysisResult> = ['sourceRunId', 'modelHash', 'engineVersion', 'sourceResultVersion', 'target', 'configuration', 'lowPercentile', 'highPercentile', 'totalTrials', 'retainedTrials', 'calculationErrors', 'baselineTargetMean', 'trialIndexes', 'items', 'diagnostics', 'stopped', 'terminationReason', 'processedItems', 'totalItems'];
    return fields.filter((field) => JSON.stringify(result[field]) !== JSON.stringify(expected[field])).map((field) => String(field));
  } catch (error) {
    return [error instanceof Error ? error.message : '龙卷风结果校验失败。'];
  }
}

export function assertDataAnalysisResult(value: TaskComputationResult): asserts value is DataAnalysisResult {
  const result = value as Partial<DataAnalysisResult>;
  if (!result || result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION || typeof result.analysisRunId !== 'string' || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-data$/i.test(result.analysisRunId) || typeof result.sourceWorkbookId !== 'string' || !result.sourceWorkbookId.trim() || typeof result.sourceWorkbookName !== 'string' || !result.sourceWorkbookName.trim() || typeof result.sourceHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.sourceHash) || typeof result.sheet !== 'string' || !result.sheet.trim() || typeof result.range !== 'string' || !result.range.trim() || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt)) || result.engineVersion !== '0.2.0' || result.randomness !== 'none' || !Array.isArray(result.columns) || result.columns.length < 1 || !Array.isArray(result.correlations) || !Array.isArray(result.diagnostics)) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析结果记录不完整或谱系无效。');
  if (!result.configuration || result.configuration.outlierMethod !== 'iqr' || !Number.isSafeInteger(result.configuration.binCount) || result.configuration.binCount < 1 || result.configuration.binCount > 200 || !Number.isFinite(result.configuration.outlierFenceMultiplier) || result.configuration.outlierFenceMultiplier <= 0 || result.configuration.outlierFenceMultiplier > 100 || !Number.isSafeInteger(result.configuration.rowCount) || result.configuration.rowCount < 1 || !Number.isSafeInteger(result.configuration.columnCount) || result.configuration.columnCount < 1) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析结果配置无效。');
  if (result.columns.length !== result.configuration.columnCount) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析结果列数与配置不一致。');
  for (const column of result.columns) {
    if (!column || typeof column.id !== 'string' || !column.id.trim() || typeof column.name !== 'string' || !column.name.trim() || typeof column.address !== 'string' || !column.address.trim()
      || !Number.isSafeInteger(column.rowCount) || column.rowCount !== result.configuration.rowCount || !Number.isSafeInteger(column.validCount) || column.validCount < 1
      || !Number.isSafeInteger(column.missingCount) || column.missingCount < 0 || !Number.isSafeInteger(column.nonNumericCount) || column.nonNumericCount < 0
      || !Number.isSafeInteger(column.nonFiniteCount) || column.nonFiniteCount < 0 || column.validCount + column.missingCount + column.nonNumericCount + column.nonFiniteCount !== column.rowCount
      || !Number.isSafeInteger(column.uniqueCount) || column.uniqueCount < 1 || column.uniqueCount > column.validCount
      || !column.statistics || !Number.isSafeInteger(column.statistics.count) || column.statistics.count !== column.validCount
      || ![column.statistics.mean, column.statistics.median, column.statistics.minimum, column.statistics.maximum, ...Object.values(column.statistics.percentiles ?? {})].every(Number.isFinite)
      || !Array.isArray(column.histogram) || column.histogram.length < 1 || column.histogram.some((bin) => !bin || !Number.isFinite(bin.minimum) || !Number.isFinite(bin.maximum) || !Number.isSafeInteger(bin.count) || bin.count < 0)
      || column.histogram.reduce((sum, bin) => sum + bin.count, 0) !== column.validCount
      || !column.outliers || column.outliers.method !== 'iqr' || !Number.isFinite(column.outliers.fenceMultiplier) || !Number.isFinite(column.outliers.lowerFence) || !Number.isFinite(column.outliers.upperFence) || column.outliers.lowerFence > column.outliers.upperFence || !Number.isSafeInteger(column.outliers.count) || column.outliers.count < 0 || !Array.isArray(column.outliers.rowNumbers)) throw new PlatformDomainError('INVALID_TASK_INPUT', '数据分析结果列统计或直方图无效。');
  }
}

export function assertBootstrapResult(value: TaskComputationResult): asserts value is BootstrapResult {
  const result = value as Partial<BootstrapResult>;
  if (!result || result.resultVersion !== BOOTSTRAP_RESULT_VERSION || typeof result.bootstrapRunId !== 'string' || !result.bootstrapRunId.trim() || typeof result.sourceRunId !== 'string' || !result.sourceRunId.trim() || typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash) || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt)) || typeof result.engineVersion !== 'string' || !result.engineVersion.trim() || typeof result.sourceResultVersion !== 'string' || !result.sourceResultVersion.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 结果运行谱系无效。');
  if (!result.source || (result.source.kind !== 'forecast' && result.source.kind !== 'assumption') || typeof result.source.id !== 'string' || !result.source.id.trim() || !result.source.name?.trim() || !result.source.address?.trim() || !Array.isArray(result.source.trialIndexes) || result.source.trialIndexes.length !== result.sourceCompletedTrials || result.source.trialIndexes.some((item, index) => !Number.isSafeInteger(item) || item < 0 || (index > 0 && item <= result.source!.trialIndexes[index - 1]!))) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 来源序列谱系无效。');
  const configuration = result.configuration;
  if (!configuration || !Number.isSafeInteger(configuration.seed) || !Number.isSafeInteger(configuration.requestedResamples) || configuration.requestedResamples < 2 || !Number.isSafeInteger(configuration.sampleSize) || configuration.sampleSize < 1 || !['mean', 'median', 'standard-deviation', 'percentile'].includes(configuration.statistic) || (configuration.statistic === 'percentile' && (!Number.isFinite(configuration.percentile) || configuration.percentile! < 0 || configuration.percentile! > 1)) || (configuration.statistic !== 'percentile' && configuration.percentile !== undefined) || !Number.isFinite(configuration.confidenceLevel) || configuration.confidenceLevel <= 0 || configuration.confidenceLevel >= 1 || configuration.confidenceIntervalMethod !== 'percentile') throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 结果配置无效。');
  if (!Number.isSafeInteger(result.completedResamples) || result.completedResamples! < 2 || result.completedResamples !== result.configuration?.requestedResamples || result.failedResamples !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '仅完整且零错误 Bootstrap 结果可以持久化。');
  if (!Array.isArray(result.values) || result.values.length !== result.completedResamples || result.values.some((item) => !Number.isFinite(item))) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 结果 values 必须完整且有限。');
  if (!result.statistics || !Array.isArray(result.histogram) || !result.confidenceInterval || ![result.observedStatistic, result.bootstrapMean, result.bias, result.standardError, result.confidenceInterval.lower, result.confidenceInterval.upper].every(Number.isFinite)) throw new PlatformDomainError('INVALID_TASK_INPUT', 'Bootstrap 结果统计与置信区间必须完整且有限。');
}

export function assertTwoDimensionalResult(value: TaskComputationResult): asserts value is TwoDimensionalSimulationResult {
  const result = value as Partial<TwoDimensionalSimulationResult>;
  if (!result || result.resultVersion !== TWO_DIMENSIONAL_RESULT_VERSION) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果版本无效。');
  if (typeof result.runId !== 'string' || !result.runId.trim() || typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash)) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果运行谱系无效。');
  if (typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt)) || typeof result.engineVersion !== 'string' || !result.engineVersion.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果时间或引擎谱系无效。');
  if (!Number.isSafeInteger(result.requestedOuterTrials) || !Number.isSafeInteger(result.requestedInnerTrials) || !Number.isSafeInteger(result.requestedTrials)
    || result.requestedTrials !== result.requestedOuterTrials! * result.requestedInnerTrials!) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果请求试验配置无效。');
  if (!Number.isSafeInteger(result.completedOuterTrials) || !Number.isSafeInteger(result.completedInnerTrials) || result.completedTrials !== result.completedInnerTrials
    || !Number.isSafeInteger(result.calculationErrors) || result.calculationErrors! < 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果完成计数无效。');
  if (result.completedOuterTrials !== result.requestedOuterTrials || result.completedInnerTrials !== result.requestedTrials || result.calculationErrors !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', '仅完整且零错误的二维仿真结果可以持久化。');
  if (!Array.isArray(result.uncertaintyAssumptionIds) || !result.uncertaintyAssumptionIds.length || !Array.isArray(result.variabilityAssumptionIds) || !result.variabilityAssumptionIds.length) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果假设分组无效。');
  const grouped = [...result.uncertaintyAssumptionIds, ...result.variabilityAssumptionIds];
  if (new Set(grouped).size !== grouped.length || grouped.some((id) => typeof id !== 'string' || !id.trim())) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果假设分组重复或无效。');
  if (!result.forecasts || typeof result.forecasts !== 'object' || Array.isArray(result.forecasts) || !Object.keys(result.forecasts).length) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果预测映射无效。');
  for (const [id, series] of Object.entries(result.forecasts)) {
    const indexes = series?.trialIndexes;
    if (!series || series.id !== id || !Array.isArray(series.values) || !Array.isArray(indexes) || series.values.length !== indexes.length
      || series.values.some((item) => !Number.isFinite(item)) || indexes.some((item, index) => !Number.isSafeInteger(item) || item < 0 || item >= result.requestedTrials! || (index > 0 && item <= indexes[index - 1]!))) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真预测“${id}”内层序列无效。`);
    if (!Array.isArray(series.outerValues) || !Array.isArray(series.outerTrialIndexes) || series.outerValues.length !== series.outerTrialIndexes.length
      || series.outerValues.some((item) => !Number.isFinite(item)) || series.outerTrialIndexes.some((item, index) => !Number.isSafeInteger(item) || item < 0 || item >= result.completedOuterTrials! || (index > 0 && item <= series.outerTrialIndexes[index - 1]!))) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真预测“${id}”外层序列无效。`);
    if (!sameJson(series.statistics, summarizeTwoDimensionalSeries(series.values)) || !sameJson(series.histogram, buildHistogram(series.values))
      || !sameJson(series.outerStatistics, summarizeTwoDimensionalSeries(series.outerValues)) || !sameJson(series.outerHistogram, buildHistogram(series.outerValues))) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真预测“${id}”统计或直方图与原始值不一致。`);
  }
  if (!Array.isArray(result.perOuter) || result.perOuter.length !== result.completedOuterTrials) throw new PlatformDomainError('INVALID_TASK_INPUT', '二维仿真结果 perOuter 必须完整覆盖外层试验。');
  const forecastIds = Object.keys(result.forecasts);
  result.perOuter.forEach((outer, outerIndex) => {
    if (outer.outerTrialIndex !== outerIndex || outer.successfulInnerTrials !== result.requestedInnerTrials || outer.calculationErrors !== 0) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真 perOuter[${outerIndex}] 完成计数无效。`);
    const uncertaintyKeys = Object.keys(outer.uncertaintyValues ?? {});
    if (uncertaintyKeys.length !== result.uncertaintyAssumptionIds!.length || result.uncertaintyAssumptionIds!.some((id) => !Number.isFinite(outer.uncertaintyValues[id]))) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真 perOuter[${outerIndex}] 外层假设值无效。`);
    if (!outer.forecasts || Object.keys(outer.forecasts).length !== forecastIds.length) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真 perOuter[${outerIndex}] 预测映射无效。`);
    for (const id of forecastIds) {
      const nested = outer.forecasts[id];
      const flat = result.forecasts![id]!;
      const start = outerIndex * result.requestedInnerTrials!;
      const end = start + result.requestedInnerTrials!;
      if (!nested || nested.values.length !== result.requestedInnerTrials || nested.trialIndexes.some((trial, index) => trial !== start + index)
        || !sameJson(nested.values, flat.values.slice(start, end)) || !sameJson(nested.statistics, summarizeTwoDimensionalSeries(nested.values)) || !sameJson(nested.histogram, buildHistogram(nested.values))) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真 perOuter[${outerIndex}] 预测“${id}”无效。`);
      const outerPosition = flat.outerTrialIndexes.indexOf(outerIndex);
      if (outerPosition < 0 || flat.outerValues[outerPosition] !== summarizeTwoDimensionalSeries(nested.values).mean) throw new PlatformDomainError('INVALID_TASK_INPUT', `二维仿真预测“${id}”外层均值与 perOuter 不一致。`);
    }
  });
}

function summarizeTwoDimensionalSeries(values: number[]) {
  const state = createOnlineStatistics();
  values.forEach((value) => addOnlineStatistics(state, value));
  return summarizeOnline(state, values);
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Validates explicit global trial mappings while keeping legacy results that
 * omit the optional field readable. A result with any explicit mapping must
 * provide the same mapping for every assumption and forecast series.
 */
export function assertSimulationResultTrialIndexes(result: SimulationResult): void {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果必须是 JSON 对象。');
  }

  const series = [
    ...readResultSeries(result.assumptions, 'assumptions'),
    ...readResultSeries(result.forecasts, 'forecasts'),
  ];
  const mapped = series.filter((entry) => entry.series?.trialIndexes !== undefined);
  if (!mapped.length) return;

  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 0) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果 requestedTrials 必须是非负安全整数，才能校验全局试验索引。');
  }
  if (mapped.length !== series.length) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果的全局试验索引必须在所有假设和预测序列中保持一致。');
  }

  let expected: number[] | undefined;
  for (const entry of mapped) {
    const indexes = entry.series?.trialIndexes;
    if (!Array.isArray(indexes)) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 必须是数组。`);
    }
    const values = entry.series?.values;
    if (!Array.isArray(values) || indexes.length !== values.length) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 长度必须与 values 一致。`);
    }
    for (let position = 0; position < indexes.length; position += 1) {
      const index = indexes[position];
      if (!Number.isSafeInteger(index) || index < 0 || index >= result.requestedTrials) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 必须是 [0, requestedTrials) 范围内的安全整数。`);
      }
      if (position > 0 && index <= indexes[position - 1]!) {
        throw new PlatformDomainError('INVALID_TASK_INPUT', `${entry.field}.trialIndexes 必须严格递增且不能重复。`);
      }
    }
    if (expected === undefined) {
      expected = [...indexes];
    } else if (expected.length !== indexes.length || expected.some((index, position) => index !== indexes[position])) {
      throw new PlatformDomainError('INVALID_TASK_INPUT', '仿真结果的假设和预测序列必须使用相同的全局试验索引。');
    }
  }
}

function assertTaskId(taskId: TaskId): void {
  if (typeof taskId !== 'string' || !taskId.trim()) throw new PlatformDomainError('INVALID_TASK_INPUT', '结果 taskId 不能为空。');
}

function cloneResultRecord(record: SimulationResultRecord): SimulationResultRecord {
  return cloneSerializable(stripUndefined(record)) as SimulationResultRecord;
}

function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => entry === undefined ? null : stripUndefined(entry));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).flatMap(([key, entry]) => entry === undefined ? [] : [[key, stripUndefined(entry)]]));
  }
  return value;
}

type ResultSeriesEntry = {
  field: string;
  series?: Record<string, unknown>;
};

function readResultSeries(value: unknown, category: string): ResultSeriesEntry[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).map(([id, series]) => ({
    field: `${category}.${id}`,
    series: series && typeof series === 'object' && !Array.isArray(series)
      ? series as Record<string, unknown>
      : undefined,
  }));
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertExactKeys(record: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const keys = Object.keys(record);
  const unknown = keys.filter((key) => !allowed.includes(key));
  const missing = allowed.filter((key) => !Object.prototype.hasOwnProperty.call(record, key));
  if (unknown.length || missing.length) throw new PlatformDomainError('INVALID_TASK_INPUT', `${label} 字段集合无效：${[...unknown, ...missing].join('、')}。`);
}
