import { validateDistribution } from '../engine/distributions';
import { SAMPLING_VERSION, prepareCorrelation } from '../engine/samplingPlan';
import { assertObjectDefinition, assertDecisionValue } from './businessValidation';
import { ENGINE_VERSION } from '../engine/simulation';
import type { DecisionTableRunResult } from '../engine/decisionTable';
import { auditDecisionTableSnapshot } from './decisionTableSnapshot';
import { hasCompleteSimulationLineage, hashRuntimeModel, SIMULATION_RESULT_VERSION } from '../engine/lineage';
import { analyzeScenario, type ScenarioAnalysisResult, type ScenarioCondition, type ScenarioOperator } from '../engine/scenarios';
import { TORNADO_CANCELLED_RESULT_VERSION, TORNADO_RESULT_VERSION, type TornadoAnalysisResult, type TornadoItem } from '../engine/tornado';
import { auditBootstrapDeterministicPayload, BOOTSTRAP_RESULT_VERSION, type BootstrapResult } from '../engine/bootstrap';
import { DATA_ANALYSIS_RESULT_VERSION, analyzeData, type DataAnalysisResult } from '../engine/dataAnalysis';
import { addOnlineStatistics, buildHistogram, createOnlineStatistics, percentileForDirection, summarize, summarizeOnline } from '../engine/statistics';
import { forecastMultipleLinearRegression, forecastTimeSeries, type HoltModelDiagnostics, type MultipleLinearRegressionResult, type PredictorResult, type TimeSeriesResult } from '../engine/timeSeries';
import { TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalForecastSeries, type TwoDimensionalSimulationResult } from '../engine/twoDimensional';
import type { DistributionDefinition, HistogramBin, OracleChartCompatibility, OracleChartContract, RuntimeModel, SimulationResult, SimulationRunConfiguration, SimulationSeries, SummaryStatistics } from '../engine/types';
import { createAdaptivePolicy, OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION, OPTIMIZATION_GRID_ALGORITHM_VERSION, OPTIMIZATION_RESULT_VERSION, validateOptimizationDefinition, type OptimizationConstraint, type OptimizationConstraintEvaluation, type OptimizationEvaluation, type OptimizationObjective, type OptimizationResult } from '../engine/optimization';
import type { CellData, ModelObject, SheetCellMap, SheetMergedRangeMap, WorkbookDefinedName, WorkbookModel, XlsxPreservation } from '../types';
import { normalizeCellAddress } from './formulaEngine';
import { excelColumnName, extractAnalysisRangeTable, parseCellRange } from './rangeData';

export const OPEN_MODEL_FORMAT = 'cbw';
export const OPEN_MODEL_VERSION = '1.4.0';
// Old workers must reject models whose execution semantics they would silently ignore.
export const STANDARD_OPEN_MODEL_VERSION = '1.10.0';
export const EXTENDED_OPEN_MODEL_VERSION = '1.9.0';
export const CONTINUOUS_OPEN_MODEL_VERSION = '1.8.0';
export const BINOMIAL_OPEN_MODEL_VERSION = '1.7.0';
export const EXPONENTIAL_OPEN_MODEL_VERSION = '1.6.0';
export const TYPED_OPEN_MODEL_VERSION = '1.5.0';
export const PREVIOUS_OPEN_MODEL_VERSION = '1.3.0';
export const CORRELATION_OPEN_MODEL_VERSION = '1.2.0';
export const INTEROPERABILITY_OPEN_MODEL_VERSION = '1.1.0';
export const LEGACY_OPEN_MODEL_VERSION = '1.0.0';
const supportedVersions = [OPEN_MODEL_VERSION, TYPED_OPEN_MODEL_VERSION, EXPONENTIAL_OPEN_MODEL_VERSION,
  BINOMIAL_OPEN_MODEL_VERSION, CONTINUOUS_OPEN_MODEL_VERSION, EXTENDED_OPEN_MODEL_VERSION, STANDARD_OPEN_MODEL_VERSION] as const;
const isCurrentVersion = (version: unknown) => supportedVersions.some(item => item === version);
function distributionVersion(type?: string) {
  switch (type) {
    case 'geometric':
    case 'hypergeometric':
    case 'pareto':
    case 'minimum-extreme':
    case 'maximum-extreme': return STANDARD_OPEN_MODEL_VERSION;
    case 'negative-binomial':
    case 'student-t':
    case 'logistic': return EXTENDED_OPEN_MODEL_VERSION;
    case 'gamma':
    case 'beta-pert': return CONTINUOUS_OPEN_MODEL_VERSION;
    case 'binomial': return BINOMIAL_OPEN_MODEL_VERSION;
    case 'exponential': return EXPONENTIAL_OPEN_MODEL_VERSION;
    default: return OPEN_MODEL_VERSION;
  }
}



export type CorrelationPairDefinition = {
  metric?: 'spearman';
  assumptionIds: [string, string];
  coefficient: number;
};

/** Scenario analysis has no lineage fields in the engine contract, so the open-model snapshot binds it explicitly. */
export type OpenModelScenarioResult = ScenarioAnalysisResult & {
  sourceRunId: string;
  modelHash: string;
  resultVersion: string;
  runConfiguration: SimulationRunConfiguration;
};

/** Analysis result snapshots persisted by the 1.4.0 open-model contract. */
export type OpenModelBootstrapResult = BootstrapResult;
export type OpenModelDataAnalysisResult = DataAnalysisResult;
export type OpenModelTwoDimensionalResult = TwoDimensionalSimulationResult;

export type OpenModelOracleSource = {
  product: 'Oracle Crystal Ball';
  productVersion: string;
  workbookSha256: string;
  capturedAt: string;
};

export type OpenModelDocument = {
  format: typeof OPEN_MODEL_FORMAT;
  /** 1.3.0 remains accepted in typed import fixtures; parsed documents are always 1.4.0. */
  schemaVersion: typeof supportedVersions[number] | typeof PREVIOUS_OPEN_MODEL_VERSION;
  metadata: {
    id: string;
    name: string;
    createdAt: string;
    updatedAt: string;
    source: 'native' | 'xlsx' | 'oracle-cb';
    /** Present only when the document contains an external-sequence Oracle replay. */
    oracleSource?: OpenModelOracleSource;
  };
  workbook: {
    fileName: string;
    sheets: string[];
    activeSheet: string;
    sheetCells: SheetCellMap;
    definedNames: WorkbookDefinedName[];
    mergedRanges: SheetMergedRangeMap;
    xlsxPreservation?: XlsxPreservation;
  };
  model: {
    objects: ModelObject[];
    assumptionDistributions: Record<string, DistributionDefinition>;
    correlations: CorrelationPairDefinition[];
  };
  runtime: {
    engineVersion: string;
  };
  results: {
    /** Completed decision combinations, re-evaluated on import. */
    decisionTable?: DecisionTableRunResult;
    /** Completed, lineage-complete simulation audit snapshot. */
    simulation?: SimulationResult;
    /** Completed predictor forecast snapshot bound to its workbook source range. */
    predictor?: PredictorResult;
    /** Completed scenario subset-impact audit snapshot bound to its source run. */
    scenario?: OpenModelScenarioResult;
    /** Completed product-owned deterministic optimization audit snapshot. */
    optimization?: OptimizationResult;
    /** Completed product-owned tornado subset-impact audit snapshot. */
    tornado?: TornadoAnalysisResult;
    /** Completed Bootstrap result bound to a persisted simulation source. */
    bootstrap?: OpenModelBootstrapResult;
    /** Completed deterministic data-analysis result bound to workbook cells. */
    dataAnalysis?: OpenModelDataAnalysisResult;
    /** Completed two-dimensional simulation bound to the workbook runtime model. */
    twoDimensional?: OpenModelTwoDimensionalResult;
  };
};

type LegacyOpenModelDocument = Omit<OpenModelDocument, 'schemaVersion' | 'workbook' | 'results'> & {
  schemaVersion: typeof LEGACY_OPEN_MODEL_VERSION;
  workbook: {
    fileName: string;
    sheets: string[];
    activeSheet: string;
    cells: Record<string, CellData>;
  };
};

type ExternalSequenceSimulation = SimulationResult & {
  executionMode: 'external-sequence';
  source?: OpenModelOracleSource;
  mapping?: unknown;
  oracleChartContract?: OracleChartContract;
  chartCompatibility?: SimulationResult['chartCompatibility'];
};

type ExternalForecastSequenceSimulation = SimulationResult & {
  executionMode: 'external-forecast-sequence';
  source?: OpenModelOracleSource;
  mapping?: unknown;
  oracleChartContract?: OracleChartContract;
  chartCompatibility?: SimulationResult['chartCompatibility'];
  formulaReplay?: SimulationResult['formulaReplay'];
};

function isExternalSequenceSimulation(value: unknown): value is ExternalSequenceSimulation {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && (value as { executionMode?: unknown }).executionMode === 'external-sequence');
}

function isExternalForecastSequenceSimulation(value: unknown): value is ExternalForecastSequenceSimulation {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && (value as { executionMode?: unknown }).executionMode === 'external-forecast-sequence');
}

function isOracleExternalSimulation(value: unknown): value is ExternalSequenceSimulation | ExternalForecastSequenceSimulation {
  return isExternalSequenceSimulation(value) || isExternalForecastSequenceSimulation(value);
}

type InteroperabilityOpenModelDocument = Omit<OpenModelDocument, 'schemaVersion' | 'workbook' | 'model' | 'results'> & {
  schemaVersion: typeof INTEROPERABILITY_OPEN_MODEL_VERSION;
  workbook: {
    fileName: string;
    sheets: string[];
    activeSheet: string;
    sheetCells: SheetCellMap;
  };
  model: Omit<OpenModelDocument['model'], 'correlations'>;
};

type PreviousOpenModelDocument = Omit<OpenModelDocument, 'schemaVersion' | 'model' | 'results'> & {
  schemaVersion: typeof CORRELATION_OPEN_MODEL_VERSION;
  model: Omit<OpenModelDocument['model'], 'correlations'>;
};

function needsTypedModel(objects: ModelObject[], correlations: CorrelationPairDefinition[], distributions: Record<string, DistributionDefinition>, sheetCells: SheetCellMap) {
  if (correlations.some(pair => pair.metric === 'spearman')) return true;
  let previousId = '';
  for (const item of objects) {
    if (item.unit !== undefined || item.decisionDomain !== undefined) return true;
    if (item.id === 'gjb-sr-f2' && sheetCells[item.sheet]?.[item.address]?.formula === '=C8+C10') return true;
    if (item.kind !== 'assumption') continue;
    const type = distributions[item.id]?.type;
    if (type === 'yes-no' || type === 'piecewise-uniform-mixture' || item.id < previousId) return true;
    previousId = item.id;
  }
  return false;
}

export function createOpenModelDocument(
  workbook: WorkbookModel,
  session: { sheetCells: SheetCellMap; objects: ModelObject[]; assumptionDistributions: Record<string, DistributionDefinition>; correlations?: CorrelationPairDefinition[]; definedNames?: WorkbookDefinedName[]; mergedRanges?: SheetMergedRangeMap; activeSheet?: string; simulationResult?: SimulationResult; scenarioResult?: ScenarioAnalysisResult; scenarioSourceResult?: SimulationResult; predictorResult?: PredictorResult; optimizationResult?: OptimizationResult; tornadoResult?: TornadoAnalysisResult; tornadoSourceResult?: SimulationResult; bootstrapResult?: BootstrapResult; bootstrapSourceResult?: SimulationResult; dataAnalysisResult?: DataAnalysisResult; twoDimensionalResult?: TwoDimensionalSimulationResult; decisionTableResult?: DecisionTableRunResult },
  now = new Date(),
): OpenModelDocument {
  const timestamp = now.toISOString();
  const externalSimulation = session.simulationResult && isOracleExternalSimulation(session.simulationResult)
    ? session.simulationResult
    : undefined;
  const simulation = session.simulationResult === undefined
    ? undefined
    : cloneCompletedSimulationSnapshot(session.simulationResult, workbook, session.objects, session.assumptionDistributions, ENGINE_VERSION, {
      sheets: workbook.sheets,
      activeSheet: session.activeSheet ?? workbook.activeSheet,
      sheetCells: session.sheetCells,
      definedNames: session.definedNames ?? workbook.definedNames ?? [],
      oracleSource: externalSimulation?.source,
    });
  const scenario = session.scenarioResult === undefined
    ? undefined
    : cloneCompletedScenarioSnapshot(session.scenarioResult, session.scenarioSourceResult, workbook, session.objects, session.assumptionDistributions, ENGINE_VERSION, {
      sheets: workbook.sheets,
      activeSheet: session.activeSheet ?? workbook.activeSheet,
      sheetCells: session.sheetCells,
      definedNames: session.definedNames ?? workbook.definedNames ?? [],
    });
  const predictor = session.predictorResult === undefined
    ? undefined
    : cloneCompletedPredictorSnapshot(session.predictorResult, workbook, session.objects, session.sheetCells, ENGINE_VERSION);
  const bootstrap = session.bootstrapResult === undefined
    ? undefined
    : cloneCompletedBootstrapSnapshot(session.bootstrapResult, session.bootstrapSourceResult ?? simulation, workbook, session.objects, session.assumptionDistributions, ENGINE_VERSION, {
      sheets: workbook.sheets,
      activeSheet: session.activeSheet ?? workbook.activeSheet,
      sheetCells: session.sheetCells,
      definedNames: session.definedNames ?? workbook.definedNames ?? [],
    });
  const dataAnalysis = session.dataAnalysisResult === undefined
    ? undefined
    : cloneCompletedDataAnalysisSnapshot(session.dataAnalysisResult, workbook, session.sheetCells);
  const twoDimensional = session.twoDimensionalResult === undefined
    ? undefined
    : cloneCompletedTwoDimensionalSnapshot(session.twoDimensionalResult, workbook, session.sheetCells, session.assumptionDistributions, ENGINE_VERSION);
  if (simulation && scenario) {
    const errors = validateScenarioSnapshotAgainstSimulation(scenario, simulation);
    if (errors.length) throw new Error(`情景结果快照不能保存：${errors.join('\n')}`);
  }
  if (simulation && session.tornadoResult && session.tornadoSourceResult) {
    const errors = validateTornadoSnapshotAgainstSimulation(session.tornadoResult, simulation);
    if (errors.length) throw new Error(`龙卷风结果快照不能保存：${errors.join('\n')}`);
  }
  if (session.bootstrapResult !== undefined && (simulation === undefined || session.bootstrapSourceResult === undefined)) {
    throw new Error('Bootstrap 结果快照必须与同一份完整仿真结果一起保存。');
  }
  const baseVersion = !externalSimulation && (simulation?.samplingVersion ||
    needsTypedModel(session.objects, session.correlations ?? [], session.assumptionDistributions, session.sheetCells))
    ? TYPED_OPEN_MODEL_VERSION : OPEN_MODEL_VERSION;
  const versionIndex = Object.values(session.assumptionDistributions).reduce((index, d) =>
    Math.max(index, supportedVersions.indexOf(distributionVersion(d?.type))), supportedVersions.indexOf(baseVersion));
  const document: OpenModelDocument = {
    format: OPEN_MODEL_FORMAT,
    schemaVersion: supportedVersions[versionIndex],
    metadata: {
      id: workbook.id,
      name: workbook.name,
      createdAt: timestamp,
      updatedAt: timestamp,
      source: externalSimulation ? 'oracle-cb' : 'native',
      ...(externalSimulation ? { oracleSource: structuredClone(externalSimulation.source) } : {}),
    },
    workbook: {
      fileName: workbook.file,
      sheets: [...workbook.sheets],
      activeSheet: session.activeSheet ?? workbook.activeSheet,
      sheetCells: structuredClone(session.sheetCells),
      definedNames: structuredClone(session.definedNames ?? workbook.definedNames ?? []),
      mergedRanges: structuredClone(session.mergedRanges ?? workbook.mergedRanges ?? Object.fromEntries(workbook.sheets.map((sheet) => [sheet, []]))),
      xlsxPreservation: structuredClone(workbook.xlsxPreservation),
    },
    model: {
      objects: structuredClone(session.objects),
      assumptionDistributions: structuredClone(session.assumptionDistributions),
      correlations: structuredClone(session.correlations ?? []),
    },
    runtime: { engineVersion: ENGINE_VERSION },
    results: {
      ...(session.decisionTableResult === undefined ? {} : { decisionTable: structuredClone(session.decisionTableResult) }),
      ...(simulation === undefined ? {} : { simulation }),
      ...(scenario === undefined ? {} : { scenario }),
      ...(predictor === undefined ? {} : { predictor }),
      ...(session.optimizationResult === undefined ? {} : { optimization: cloneCompletedOptimizationSnapshot(session.optimizationResult, workbook, session.objects, session.assumptionDistributions, ENGINE_VERSION, { sheets: workbook.sheets, activeSheet: session.activeSheet ?? workbook.activeSheet, sheetCells: session.sheetCells, definedNames: session.definedNames ?? workbook.definedNames ?? [] }) }),
      ...(session.tornadoResult === undefined ? {} : { tornado: cloneCompletedTornadoSnapshot(session.tornadoResult, session.tornadoSourceResult, workbook, ENGINE_VERSION) }),
      ...(bootstrap === undefined ? {} : { bootstrap }),
      ...(dataAnalysis === undefined ? {} : { dataAnalysis }),
      ...(twoDimensional === undefined ? {} : { twoDimensional }),
    },
  };
  if (session.decisionTableResult !== undefined) {
    const errors = auditDecisionTableSnapshot(session.decisionTableResult, document);
    if (errors.length) throw new Error(errors.join('\n'));
  }
  return document;
}

export function validateOpenModelDocument(value: unknown): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object') return ['模型文件必须是 JSON 对象。'];
  const document = value as Partial<OpenModelDocument>;
  if (document.format !== OPEN_MODEL_FORMAT) errors.push(`format 必须为“${OPEN_MODEL_FORMAT}”。`);
  if (!isCurrentVersion(document.schemaVersion)) {
    errors.push('当前仅支持模型规范 ' + supportedVersions.slice(0, -1).join('、') + ' 和 ' + STANDARD_OPEN_MODEL_VERSION + '。');
  }
  for (const distribution of Object.values(document.model?.assumptionDistributions ?? {})) {
    const minimum = distributionVersion(distribution?.type);
    if (minimum === OPEN_MODEL_VERSION) continue;
    if (supportedVersions.findIndex(v => v === document.schemaVersion) < supportedVersions.indexOf(minimum)) {
      errors.push('该分布须使用模型规范 ' + minimum + ' 或更高版本。');
    }
    if (distribution?.type !== 'exponential') {
      errors.push(...validateDistribution(distribution));
      continue;
    }
    if (!Number.isFinite(distribution.mean) || distribution.mean <= 0) errors.push('指数分布均值无效。');
  }
  if (document.schemaVersion === OPEN_MODEL_VERSION && (
    (Array.isArray(document.model?.correlations) && document.model.correlations.some(pair => pair?.metric === 'spearman'))
    || (Array.isArray(document.model?.objects) && document.model.objects.some(item => item?.decisionDomain !== undefined))
    || document.results?.simulation?.samplingVersion !== undefined)) {
    errors.push('新抽样结果、目标秩相关及决策范围须使用模型规范 1.5.0，不能降版。');
  }
  if (!document.metadata?.id || !document.metadata.name) errors.push('metadata.id 和 metadata.name 不能为空。');
  if (document.metadata?.source !== 'native' && document.metadata?.source !== 'xlsx' && document.metadata?.source !== 'oracle-cb') errors.push('metadata.source 无效。');
  if (!Array.isArray(document.workbook?.sheets) || !document.workbook?.sheets.length) errors.push('workbook.sheets 至少需要一个工作表。');
  if (!document.workbook?.activeSheet || !document.workbook.sheets?.includes(document.workbook.activeSheet)) errors.push('activeSheet 必须存在于工作表列表中。');
  if (!document.workbook?.sheetCells || typeof document.workbook.sheetCells !== 'object') errors.push('workbook.sheetCells 必须是工作表单元格映射。');
  if (!Array.isArray(document.workbook?.definedNames)) errors.push('workbook.definedNames 必须是数组。');
  if (!document.workbook?.mergedRanges || typeof document.workbook.mergedRanges !== 'object') errors.push('workbook.mergedRanges 必须是工作表合并区域映射。');
  for (const definition of document.workbook?.definedNames ?? []) {
    if (!definition || typeof definition !== 'object' || !definition.name || !definition.formula) errors.push('定义名称必须包含 name 和 formula。');
    else if (definition.scopeSheet && !document.workbook?.sheets?.includes(definition.scopeSheet)) errors.push(`定义名称“${definition.name}”的工作表作用域不存在。`);
  }
  for (const sheet of document.workbook?.sheets ?? []) {
    if (!document.workbook?.sheetCells?.[sheet] || typeof document.workbook.sheetCells[sheet] !== 'object') errors.push(`工作表“${sheet}”缺少单元格映射。`);
    if (!Array.isArray(document.workbook?.mergedRanges?.[sheet])) errors.push(`工作表“${sheet}”缺少合并区域列表。`);
    for (const range of document.workbook?.mergedRanges?.[sheet] ?? []) {
      const [start, end, extra] = String(range).split(':');
      if (extra || !end || !normalizeCellAddress(start) || !normalizeCellAddress(end)) errors.push(`工作表“${sheet}”的合并区域“${range}”无效。`);
    }
    for (const [address, cell] of Object.entries(document.workbook?.sheetCells?.[sheet] ?? {})) {
      if (cell.formulaType === 'array' && (!cell.formula?.startsWith('=') || !cell.formulaRef)) errors.push(`工作表“${sheet}”的 ${address} 数组公式元数据无效。`);
    }
  }
  if (!Array.isArray(document.model?.objects)) errors.push('model.objects 必须是数组。');
  if (!document.model?.assumptionDistributions || typeof document.model.assumptionDistributions !== 'object') errors.push('model.assumptionDistributions 必须是对象。');
  if (!Array.isArray(document.model?.correlations)) errors.push('model.correlations 必须是数组。');
  if (!document.results || typeof document.results !== 'object' || Array.isArray(document.results)) errors.push('results 必须是对象。');
  else {
    const externalSimulation = isOracleExternalSimulation(document.results.simulation);
    if (document.results.decisionTable !== undefined) errors.push(...auditDecisionTableSnapshot(document.results.decisionTable, document));
    if (externalSimulation && document.metadata?.source !== 'oracle-cb') errors.push('Oracle external 仿真必须使用 metadata.source=oracle-cb。');
    if (externalSimulation && !document.metadata?.oracleSource) errors.push('Oracle external 仿真必须包含 metadata.oracleSource。');
    if (!externalSimulation && document.metadata?.source === 'oracle-cb') errors.push('metadata.source=oracle-cb 必须绑定 Oracle external 仿真。');
    if (!externalSimulation && document.metadata?.oracleSource !== undefined) errors.push('普通仿真不得夹带 metadata.oracleSource。');
    if (document.results.simulation !== undefined) errors.push(...validateSimulationSnapshot(document.results.simulation, document.metadata, document.runtime, document.model?.objects ?? [], document.model?.assumptionDistributions, document.workbook));
    if (document.results.scenario !== undefined) errors.push(...validateScenarioSnapshot(document.results.scenario, document.metadata, document.runtime, document.model?.objects ?? []));
    if (document.results.predictor !== undefined) errors.push(...validatePredictorSnapshot(document.results.predictor, document.metadata, document.runtime, document.model?.objects ?? [], document.workbook?.sheetCells));
    if (document.results.optimization !== undefined) errors.push(...validateOptimizationSnapshot(document.results.optimization, document.metadata, document.runtime, document.model?.objects ?? [], document.model?.assumptionDistributions, document.workbook));
    if (document.results.bootstrap !== undefined) errors.push(...validateBootstrapSnapshot(document.results.bootstrap, document.runtime));
    if (document.results.dataAnalysis !== undefined) errors.push(...validateDataAnalysisSnapshot(document.results.dataAnalysis, document.metadata, document.workbook?.sheetCells));
    if (document.results.twoDimensional !== undefined) errors.push(...validateTwoDimensionalSnapshot(document.results.twoDimensional, document.metadata, document.model?.objects ?? [], document.model?.assumptionDistributions, document.workbook));
  }
  if (document.results?.tornado !== undefined) errors.push(...validateTornadoSnapshot(document.results.tornado, document.runtime));
  if (document.results?.simulation !== undefined && document.results.tornado !== undefined) errors.push(...validateTornadoSnapshotAgainstSimulation(document.results.tornado, document.results.simulation));
  if (document.results?.simulation !== undefined && document.results.scenario !== undefined) errors.push(...validateScenarioSnapshotAgainstSimulation(document.results.scenario, document.results.simulation));
  if (document.results?.scenario !== undefined && document.results.simulation === undefined) errors.push('情景结果快照必须与同一份完整仿真结果一起保存。');
  if (document.results?.bootstrap !== undefined && document.results.simulation === undefined) errors.push('Bootstrap 结果快照必须与同一份仿真结果一起保存。');
  if (document.results?.bootstrap !== undefined && document.results.simulation !== undefined) errors.push(...validateBootstrapSnapshotAgainstSimulation(document.results.bootstrap, document.results.simulation));
  const assumptionIds = new Set((document.model?.objects ?? []).filter((item) => item.kind === 'assumption').map((item) => item.id));
  for (const item of document.model?.objects ?? []) {
    try {
      assertObjectDefinition(item);
      if (item.kind === 'decision') assertDecisionValue(item, document.workbook?.sheetCells?.[item.sheet]?.[item.address]?.value);
    } catch (error) { errors.push((error as Error).message); }
  }
  const correlationPairs = new Set<string>();
  for (const correlation of document.model?.correlations ?? []) {
    if (!Array.isArray(correlation.assumptionIds) || correlation.assumptionIds.length !== 2) {
      errors.push('相关性定义必须包含两个假设标识。');
      continue;
    }
    if (correlation.metric !== undefined && correlation.metric !== 'spearman') errors.push('相关性口径无效。');
    if (correlation.metric !== document.model?.correlations?.[0]?.metric) errors.push('相关性口径不能混用。');
    const [firstId, secondId] = correlation.assumptionIds;
    if (typeof firstId !== 'string' || typeof secondId !== 'string' || !firstId || !secondId || firstId === secondId) {
      errors.push('相关性定义必须引用两个不同的假设。');
      continue;
    }
    if (!assumptionIds.has(firstId) || !assumptionIds.has(secondId)) errors.push(`相关性定义“${firstId} / ${secondId}”引用了不存在的假设。`);
    if (!Number.isFinite(correlation.coefficient) || correlation.coefficient < -1 || correlation.coefficient > 1) errors.push(`相关性定义“${firstId} / ${secondId}”的系数必须介于 -1 与 1。`);
    const pairKey = correlationPairKey(firstId, secondId);
    if (correlationPairs.has(pairKey)) errors.push(`相关性定义“${firstId} / ${secondId}”重复。`);
    correlationPairs.add(pairKey);
  }
  return errors;
}

export function correlationPairKey(firstId: string, secondId: string) {
  return [firstId, secondId].sort().join('::');
}

export function correlationValuesToDefinitions(values: Record<string, number>, metric?: 'spearman'): CorrelationPairDefinition[] {
  return Object.entries(values).map(([key, coefficient]) => {
    const [firstId, secondId, extra] = key.split('::');
    if (!firstId || !secondId || extra) throw new Error(`相关性键“${key}”无效。`);
    return { assumptionIds: [firstId, secondId], coefficient, ...(metric ? {metric} : {}) };
  });
}

export function correlationDefinitionsToValues(definitions: readonly CorrelationPairDefinition[]): Record<string, number> {
  return Object.fromEntries(definitions.map((definition) => [
    correlationPairKey(definition.assumptionIds[0], definition.assumptionIds[1]),
    definition.coefficient,
  ]));
}

export function parseOpenModelDocument(json: string): OpenModelDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('模型文件不是有效的 JSON。');
  }
  const migrated = migrateOpenModelDocument(parsed);
  const errors = validateOpenModelDocument(migrated);
  if (errors.length) throw new Error(errors.join('\n'));
  return migrated as OpenModelDocument;
}

function migrateOptimizationResultFields(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const result = structuredClone(value) as Record<string, unknown>;
  const legacyVersion = result.resultVersion === 'optimization-1.0.0';
  const configuration = result.configuration;
  const definition = result.definition;
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration) || !definition || typeof definition !== 'object' || Array.isArray(definition)) return value;
  const config = configuration as Record<string, unknown>;
  if (config.algorithm !== 'deterministic-grid') return value;
  const variables = (definition as { variables?: unknown }).variables;
  const evaluations = result.evaluations;
  if (!Array.isArray(variables) || !Array.isArray(evaluations) || variables.some((variable) => !variable || typeof variable !== 'object' || Array.isArray(variable) || !('values' in variable || 'range' in variable) || ('range' in variable && typeof (variable as { range?: { step?: unknown } }).range?.step !== 'number'))) return value;
  const constraints = (definition as { constraints?: unknown }).constraints;
  if (!Array.isArray(constraints)) return value;
  if (legacyVersion && !isCanonicalGridOrder(variables, evaluations)) return value;
  const normalizedEvaluations = evaluations.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const evaluation = item as Record<string, unknown>;
    const details = constraints.map((constraint) => buildConstraintDetail(constraint as OptimizationConstraint, evaluation.forecasts));
    const totalViolation = details.reduce((sum, detail) => Math.min(Number.MAX_VALUE, sum + detail.violation), 0);
    return { ...evaluation, evaluationIndex: index, phase: 'exhaustive-fill', constraintDetails: details, totalViolation };
  });
  const byKey = new Map(normalizedEvaluations.map((item) => [optimizationEvaluationKey(item as OptimizationEvaluation), item]));
  const normalizeReference = (item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return byKey.get(optimizationEvaluationKey(item as OptimizationEvaluation)) ?? item;
  };
  result.resultVersion = OPTIMIZATION_RESULT_VERSION;
  result.evaluations = normalizedEvaluations;
  result.best = normalizeReference(result.best);
  result.paretoFrontier = Array.isArray(result.paretoFrontier) ? result.paretoFrontier.map(normalizeReference) : result.paretoFrontier;
  config.algorithmVersion = OPTIMIZATION_GRID_ALGORITHM_VERSION;
  config.evaluationOrder = 'cartesian-model-order';
  if (result.searchSpaceSize === undefined) result.searchSpaceSize = result.totalCombinations;
  if (result.exhaustive === undefined) result.exhaustive = result.stopped === false;
  if (result.terminationReason === undefined) result.terminationReason = result.stopped === true ? 'cancelled' : 'exhausted-search-space';
  return result;
}

function migrateOpenModelDocument(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const document = value as { schemaVersion?: unknown };
  if (isCurrentVersion(document.schemaVersion)) {
    const current = value as OpenModelDocument;
    return { ...current, results: migrateOptimizationResults(current.results) };
  }
  let previous: PreviousOpenModelDocument | OpenModelDocument;
  if (document.schemaVersion === LEGACY_OPEN_MODEL_VERSION) {
    const legacy = document as LegacyOpenModelDocument;
    const sheetCells = Object.fromEntries(legacy.workbook.sheets.map((sheet) => [
      sheet,
      sheet === legacy.workbook.activeSheet ? structuredClone(legacy.workbook.cells) : {},
    ]));
    const interoperability = {
      ...legacy,
      schemaVersion: INTEROPERABILITY_OPEN_MODEL_VERSION,
      workbook: {
        fileName: legacy.workbook.fileName,
        sheets: [...legacy.workbook.sheets],
        activeSheet: legacy.workbook.activeSheet,
        sheetCells,
      },
    } satisfies InteroperabilityOpenModelDocument;
    previous = migrateInteroperabilityDocument(interoperability);
  } else if (document.schemaVersion === INTEROPERABILITY_OPEN_MODEL_VERSION) {
    previous = migrateInteroperabilityDocument(value as InteroperabilityOpenModelDocument);
  } else if (document.schemaVersion === PREVIOUS_OPEN_MODEL_VERSION) {
    previous = value as OpenModelDocument;
  } else if (document.schemaVersion === CORRELATION_OPEN_MODEL_VERSION) previous = value as PreviousOpenModelDocument;
  else return value;
  return {
    ...previous,
    schemaVersion: OPEN_MODEL_VERSION,
    model: 'correlations' in previous.model ? previous.model : { ...previous.model, correlations: [] },
    results: {} as OpenModelDocument['results'],
  } satisfies OpenModelDocument;
}

function migrateOptimizationResults(results: unknown): unknown {
  if (!results || typeof results !== 'object' || Array.isArray(results)) return results;
  const value = results as Record<string, unknown>;
  return value.optimization === undefined ? results : { ...value, optimization: migrateOptimizationResultFields(value.optimization) };
}

function migrateInteroperabilityDocument(document: InteroperabilityOpenModelDocument): PreviousOpenModelDocument {
  return {
    ...document,
    schemaVersion: CORRELATION_OPEN_MODEL_VERSION,
    workbook: {
      ...document.workbook,
      definedNames: [],
      mergedRanges: Object.fromEntries(document.workbook.sheets.map((sheet) => [sheet, []])),
    },
  };
}

/** Model-layer validator kept independent of report/export modules to avoid a persistence/report cycle. */
function cloneCompletedOptimizationSnapshot(result: OptimizationResult, workbook: WorkbookModel, objects: readonly ModelObject[], distributions: Record<string, DistributionDefinition>, engineVersion: string, source: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[] }): OptimizationResult {
  const normalized = migrateOptimizationResultFields(result) as OptimizationResult;
  const errors = validateOptimizationSnapshot(normalized, { id: workbook.id, name: workbook.name }, { engineVersion }, objects, distributions, source);
  if (errors.length) throw new Error(`优化结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(normalized);
}

function validateOptimizationSnapshot(
  result: unknown,
  metadata: { id?: unknown; name?: unknown } | undefined,
  runtime: { engineVersion?: unknown } | undefined,
  objects: readonly ModelObject[] = [],
  distributions: unknown = {},
  workbookSource?: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[] },
): string[] {
  const errors: string[] = [];
  if (!result || typeof result !== 'object' || Array.isArray(result)) return ['results.optimization 必须是对象。'];
  const snapshot = result as Partial<OptimizationResult>;
  for (const [field, value] of [
    ['resultVersion', snapshot.resultVersion], ['optimizationRunId', snapshot.optimizationRunId], ['sourceModelId', snapshot.sourceModelId], ['sourceModelName', snapshot.sourceModelName], ['modelHash', snapshot.modelHash], ['engineVersion', snapshot.engineVersion],
  ] as const) {
    if (typeof value !== 'string' || !value.trim()) errors.push(`优化快照 ${field} 不能为空。`);
  }
  if (snapshot.resultVersion !== OPTIMIZATION_RESULT_VERSION) errors.push(`优化快照 resultVersion 必须为 ${OPTIMIZATION_RESULT_VERSION}。`);
  if (typeof snapshot.optimizationRunId !== 'string' || !/^optimization-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(snapshot.optimizationRunId)) errors.push('优化快照 optimizationRunId 格式无效。');
  if (typeof snapshot.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(snapshot.modelHash)) errors.push('优化快照 modelHash 必须是有效的 fnv1a64 标识。');
  else {
    const expectedModelHash = simulationModelHash(metadata, objects, distributions, workbookSource);
    if (expectedModelHash && snapshot.modelHash !== expectedModelHash) errors.push('优化快照 modelHash 与文档模型对象、分布和工作簿来源不一致。');
  }
  if (typeof snapshot.createdAt !== 'string' || Number.isNaN(Date.parse(snapshot.createdAt))) errors.push('优化快照 createdAt 必须是有效 ISO 时间戳。');
  if (snapshot.sourceModelId !== metadata?.id || snapshot.sourceModelName !== metadata?.name) errors.push('优化快照来源模型必须与文档 metadata 一致。');
  if (snapshot.engineVersion !== runtime?.engineVersion) errors.push('优化快照引擎版本必须与文档 runtime 一致。');
  if (snapshot.randomness !== 'none') errors.push('优化快照必须声明无随机性。');
  if (snapshot.stopped !== false) errors.push('已取消或未完成的优化结果不得保存为快照。');
  if (!Array.isArray(snapshot.diagnostics) || snapshot.diagnostics.some((value) => typeof value !== 'string')) errors.push('优化快照 diagnostics 必须是文本数组。');
  if (!snapshot.definition || typeof snapshot.definition !== 'object') {
    errors.push('优化快照缺少定义。');
    return errors;
  }
  if ((snapshot.resultVersion as string) === 'optimization-1.0.0' && snapshot.configuration?.algorithm === 'deterministic-grid' && Array.isArray(snapshot.evaluations) && !isCanonicalGridOrder(snapshot.definition.variables, snapshot.evaluations)) errors.push('旧优化快照无法迁移：评估顺序不是笛卡尔顺序。');
  try {
    validateOptimizationDefinition(snapshot.definition, snapshot.configuration?.algorithm ?? 'deterministic-grid');
  } catch (error) {
    errors.push(`优化快照定义无效：${error instanceof Error ? error.message : '未知错误。'}`);
    return errors;
  }
  const variables = snapshot.definition.variables.map((variable) => variable.id);
  const objectives = effectiveOptimizationObjectives(snapshot.definition.objective, snapshot.definition.objectives);
  const configuration = snapshot.configuration;
  const algorithm = configuration?.algorithm;
  const adaptive = algorithm === 'deterministic-adaptive';
  if (!configuration || typeof configuration !== 'object') errors.push('优化快照缺少配置。');
  else {
    const expectedOrder = adaptive ? 'deterministic-anchor-low-discrepancy-refinement' : 'cartesian-model-order';
    const expectedAlgorithmVersion = adaptive ? OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION : OPTIMIZATION_GRID_ALGORITHM_VERSION;
    if (algorithm !== 'deterministic-grid' && algorithm !== 'deterministic-adaptive') errors.push('优化快照算法无效。');
    if (configuration.algorithmVersion !== expectedAlgorithmVersion) errors.push('优化快照算法版本与算法不一致。');
    if (configuration.evaluationOrder !== expectedOrder) errors.push('优化快照评估顺序与算法不一致。');
    if (!Number.isSafeInteger(configuration.maximumEvaluations) || configuration.maximumEvaluations < 1) errors.push('优化快照 maximumEvaluations 无效。');
    if (!Array.isArray(configuration.variableOrder) || configuration.variableOrder.length !== variables.length || configuration.variableOrder.some((id, index) => id !== variables[index])) errors.push('优化快照变量顺序与定义不一致。');
    if (!Number.isSafeInteger(configuration.objectiveCount) || configuration.objectiveCount !== objectives.length) errors.push('优化快照目标数量与定义不一致。');
    if (adaptive) validateAdaptivePolicy(configuration.adaptivePolicy, errors, configuration.maximumEvaluations, variables.length);
    else if (configuration.adaptivePolicy !== undefined) errors.push('网格快照不得携带 adaptivePolicy。');
  }
  let expectedTotal: number | null = null;
  try { expectedTotal = adaptive ? definitionCombinationCountIfDiscrete(snapshot.definition.variables) : definitionCombinationCount(snapshot.definition.variables); } catch (error) { errors.push(error instanceof Error ? error.message : '优化快照组合数无效。'); }
  const hasContinuous = snapshot.definition.variables.some((variable) => variable.range && variable.range.step === undefined);
  const expectedSearchSpace = adaptive && hasContinuous ? null : expectedTotal;
  if (snapshot.searchSpaceSize !== expectedSearchSpace) errors.push('优化快照 searchSpaceSize 与定义不一致。');
  if (adaptive && snapshot.exhaustive !== false) errors.push('adaptive 快照不得声明 exhaustive。');
  if (!adaptive && snapshot.exhaustive !== true) errors.push('完整网格快照必须声明 exhaustive。');
  if (!Number.isSafeInteger(snapshot.totalCombinations) || snapshot.totalCombinations !== (expectedTotal ?? (configuration?.maximumEvaluations ?? -1))) errors.push('优化快照组合总数与定义不一致。');
  const evaluatedCount = snapshot.evaluatedCombinations;
  const totalCount = snapshot.totalCombinations;
  if (!Number.isSafeInteger(evaluatedCount) || !Number.isSafeInteger(totalCount) || (evaluatedCount as number) < 0 || (evaluatedCount as number) > (totalCount as number)) errors.push('优化快照已评估数量无效。');
  const allowedTermination = adaptive ? ['evaluation-budget-reached', 'converged', 'exhausted-search-space'] : ['exhausted-search-space'];
  if (!allowedTermination.includes(snapshot.terminationReason ?? '')) errors.push('优化快照终止原因不允许保存为完成结果。');
  if (snapshot.terminationReason === 'evaluation-budget-reached' && snapshot.evaluatedCombinations !== configuration?.maximumEvaluations) errors.push('预算终态的已评估数量必须等于 maximumEvaluations。');
  if (snapshot.terminationReason === 'exhausted-search-space' && (snapshot.searchSpaceSize === null || snapshot.evaluatedCombinations !== snapshot.searchSpaceSize)) errors.push('空间耗尽终态的已评估数量必须等于有限搜索空间规模。');
  if (snapshot.terminationReason === 'converged' && (!adaptive || (configuration?.maximumEvaluations !== undefined && (snapshot.evaluatedCombinations as number) >= configuration.maximumEvaluations))) errors.push('收敛终态必须来自 adaptive 且尚未达到评估预算。');
  if (!adaptive && snapshot.evaluatedCombinations !== expectedTotal) errors.push('网格快照尚未完成全部组合评估。');
  if (!Array.isArray(snapshot.evaluations) || snapshot.evaluations.length !== snapshot.evaluatedCombinations) errors.push('优化快照评估明细数量与已评估组合数不一致。');
  const evaluationKeys = new Set<string>();
  let feasibleCount = 0;
  for (const [index, evaluation] of (snapshot.evaluations ?? []).entries()) {
    const evaluationErrors = validateOptimizationEvaluation(evaluation, variables, objectives, `第 ${index + 1} 组评估`, snapshot.definition.constraints, adaptive, index);
    errors.push(...evaluationErrors);
    if (!evaluationErrors.length) {
      const key = optimizationEvaluationKey(evaluation);
      if (evaluationKeys.has(key)) errors.push(`第 ${index + 1} 组评估重复。`);
      evaluationKeys.add(key);
      if (evaluation.feasible) feasibleCount += 1;
    }
  }
  if (!Number.isSafeInteger(snapshot.feasibleCombinations) || snapshot.feasibleCombinations !== feasibleCount) errors.push('优化快照可行组合数与评估明细不一致。');
  if (feasibleCount === 0) {
    if (snapshot.best !== null) errors.push('无可行组合时不得保存最优解。');
    if (!Array.isArray(snapshot.paretoFrontier) || snapshot.paretoFrontier.length !== 0) errors.push('无可行组合时不得保存 Pareto 前沿。');
    return errors;
  }
  if (!snapshot.best) errors.push('存在可行组合时必须保存最优解。');
  else {
    const bestErrors = validateOptimizationEvaluation(snapshot.best, variables, objectives, '最优解', snapshot.definition.constraints, adaptive);
    errors.push(...bestErrors);
    const bestSource = Number.isSafeInteger(snapshot.best.evaluationIndex) ? snapshot.evaluations?.[snapshot.best.evaluationIndex as number] : undefined;
    if (!bestErrors.length && (!snapshot.best.feasible || !evaluationKeys.has(optimizationEvaluationKey(snapshot.best)) || !bestSource || optimizationEvaluationKey(bestSource) !== optimizationEvaluationKey(snapshot.best))) errors.push('最优解必须是同一优化运行中的可行评估。');
  }
  if (!Array.isArray(snapshot.paretoFrontier) || !snapshot.paretoFrontier.length) errors.push('存在可行组合时必须保存 Pareto 前沿。');
  else {
    const frontierKeys = new Set<string>();
    const frontierIndexes = new Set<number>();
    for (const [index, evaluation] of snapshot.paretoFrontier.entries()) {
      const evaluationErrors = validateOptimizationEvaluation(evaluation, variables, objectives, `Pareto 前沿第 ${index + 1} 组`, snapshot.definition.constraints, adaptive);
      errors.push(...evaluationErrors);
      if (!evaluationErrors.length) {
        const key = optimizationEvaluationKey(evaluation);
        const source = Number.isSafeInteger(evaluation.evaluationIndex) ? snapshot.evaluations?.[evaluation.evaluationIndex as number] : undefined;
        if (!evaluation.feasible || !evaluationKeys.has(key) || !source || optimizationEvaluationKey(source) !== key || frontierIndexes.has(evaluation.evaluationIndex as number)) errors.push('Pareto 前沿必须由同一优化运行中的可行评估组成。');
        if (frontierKeys.has(key)) errors.push('Pareto 前沿不得包含重复评估。');
        frontierKeys.add(key);
        if (Number.isSafeInteger(evaluation.evaluationIndex)) frontierIndexes.add(evaluation.evaluationIndex as number);
      }
    }
  }
  return errors;
}

function validateOptimizationEvaluation(evaluation: unknown, variableIds: string[], objectives: OptimizationObjective[], label: string, constraints: OptimizationConstraint[], adaptive: boolean, expectedIndex?: number): string[] {
  const errors: string[] = [];
  if (!evaluation || typeof evaluation !== 'object' || Array.isArray(evaluation)) return [`${label}必须是对象。`];
  const candidate = evaluation as Partial<OptimizationEvaluation>;
  if (typeof candidate.feasible !== 'boolean') errors.push(`${label}的可行状态无效。`);
  if (!Number.isFinite(candidate.objectiveValue)) errors.push(`${label}的主目标值必须是有限数值。`);
  if (!Array.isArray(candidate.objectiveValues) || candidate.objectiveValues.length !== objectives.length || candidate.objectiveValues.some((value) => !Number.isFinite(value))) errors.push(`${label}的目标值不完整或包含非有限数值。`);
  else if (candidate.objectiveValues[0] !== candidate.objectiveValue) errors.push(`${label}的主目标值与第一个目标值不一致。`);
  if (!isFiniteRecord(candidate.values)) errors.push(`${label}的决策变量必须全部为有限数值。`);
  else {
    const ids = Object.keys(candidate.values).sort();
    if (ids.length !== variableIds.length || ids.some((id, index) => id !== [...variableIds].sort()[index])) errors.push(`${label}的决策变量集合与定义不一致。`);
  }
  if (!isFiniteRecord(candidate.forecasts)) errors.push(`${label}的预测必须全部为有限数值。`);
  else if (Array.isArray(candidate.objectiveValues) && objectives.some((objective, index) => candidate.forecasts![objective.forecastId] !== candidate.objectiveValues![index])) errors.push(`${label}的目标值与预测值不一致。`);
  if (!Array.isArray(candidate.violations) || candidate.violations.some((value) => typeof value !== 'string')) errors.push(`${label}的约束诊断必须是文本数组。`);
  else if (candidate.feasible === true && candidate.violations.length) errors.push(`${label}标记为可行但包含约束诊断。`);
  if (!Number.isSafeInteger(candidate.evaluationIndex) || (expectedIndex !== undefined && candidate.evaluationIndex !== expectedIndex)) errors.push(`${label}的 evaluationIndex 必须与评估数组位置一致。`);
  if (!['anchor', 'exploration', 'refinement', 'exhaustive-fill'].includes(candidate.phase ?? '') || (!adaptive && candidate.phase !== 'exhaustive-fill')) errors.push(`${label}的评估阶段无效。`);
  if (!Array.isArray(candidate.constraintDetails) || candidate.constraintDetails.length !== constraints.length) errors.push(`${label}的约束明细不完整。`);
  else {
    let totalViolation = 0;
    candidate.constraintDetails.forEach((detail, index) => {
      const constraint = constraints[index]!;
      if (!detail || detail.forecastId !== constraint.forecastId || detail.operator !== constraint.operator || detail.value !== constraint.value || detail.upperValue !== constraint.upperValue) errors.push(`${label}的约束明细与定义不一致。`);
      if (detail.actualValue !== null && !Number.isFinite(detail.actualValue)) errors.push(`${label}的约束实际值必须有限或为 null。`);
      if (typeof detail.satisfied !== 'boolean' || !Number.isFinite(detail.violation) || detail.violation < 0) errors.push(`${label}的约束违约量无效。`);
      const expected = buildConstraintDetail(constraint, candidate.forecasts);
      if (detail.actualValue !== expected.actualValue || detail.satisfied !== expected.satisfied || detail.violation !== expected.violation) errors.push(`${label}的约束明细计算不一致。`);
      totalViolation = Math.min(Number.MAX_VALUE, totalViolation + detail.violation);
    });
    if (!Number.isFinite(candidate.totalViolation) || candidate.totalViolation !== totalViolation) errors.push(`${label}的 totalViolation 不一致。`);
  }
  return errors;
}

function validateAdaptivePolicy(policy: unknown, errors: string[], maximumEvaluations: number, dimensionCount: number): void {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) { errors.push('adaptive 快照缺少 adaptivePolicy。'); return; }
  const candidate = policy as Record<string, unknown>;
  const finite = (key: string) => typeof candidate[key] === 'number' && Number.isFinite(candidate[key]);
  for (const key of ['explorationQuota', 'initialRefinementScale', 'shrinkFactor', 'minimumScale', 'improvementTolerance']) if (!finite(key)) errors.push(`adaptivePolicy.${key} 必须是有限数值。`);
  if (finite('explorationQuota') && !((candidate.explorationQuota as number) > 0 && (candidate.explorationQuota as number) <= 1)) errors.push('adaptivePolicy explorationQuota 无效。');
  if (finite('initialRefinementScale') && !((candidate.initialRefinementScale as number) > 0 && (candidate.initialRefinementScale as number) <= 1)) errors.push('adaptivePolicy 初始细化尺度无效。');
  if (finite('shrinkFactor') && !((candidate.shrinkFactor as number) > 0 && (candidate.shrinkFactor as number) < 1)) errors.push('adaptivePolicy 收缩因子无效。');
  if (finite('minimumScale') && !((candidate.minimumScale as number) > 0 && (candidate.minimumScale as number) <= (candidate.initialRefinementScale as number))) errors.push('adaptivePolicy 最小尺度无效。');
  if (finite('improvementTolerance') && (candidate.improvementTolerance as number) < 0) errors.push('adaptivePolicy 改进容差无效。');
  if (!Number.isSafeInteger(candidate.startCount) || (candidate.startCount as number) < 1) errors.push('adaptivePolicy startCount 无效。');
  const expected = createAdaptivePolicy(maximumEvaluations, dimensionCount);
  for (const key of Object.keys(expected) as Array<keyof typeof expected>) if (candidate[key] !== expected[key]) errors.push(`adaptivePolicy.${key} 与 adaptive-1.0.0 固定策略不一致。`);
}

function effectiveOptimizationObjectives(primary: OptimizationObjective, additional: OptimizationObjective[] | undefined): OptimizationObjective[] {
  const objectives = [primary];
  for (const candidate of additional ?? []) {
    if (!objectives.some((item) => item.forecastId === candidate.forecastId && item.direction === candidate.direction && item.targetValue === candidate.targetValue)) objectives.push(candidate);
  }
  return objectives;
}

function definitionCombinationCount(variables: OptimizationResult['definition']['variables']) {
  let total = 1;
  for (const variable of variables) {
    if (!variable.values && variable.range?.step === undefined) throw new Error('连续范围只能由 adaptive 结果声明。');
    const count = variable.values ? variable.values.length : deterministicRangeCount(variable.range!.lower, variable.range!.upper, variable.range!.step!);
    if (!Number.isSafeInteger(count) || count < 1 || total > Math.floor(Number.MAX_SAFE_INTEGER / count)) throw new Error('优化快照组合数超过安全整数范围。');
    total *= count;
  }
  return total;
}

function definitionCombinationCountIfDiscrete(variables: OptimizationResult['definition']['variables']) {
  if (variables.some((variable) => variable.range?.step === undefined && !variable.values)) return null;
  return definitionCombinationCount(variables);
}

function isCanonicalGridOrder(variables: unknown[], evaluations: unknown[]): boolean {
  const expected: Record<string, number>[] = [];
  const definitions = variables as Array<{ id: string; values?: number[]; range?: { lower: number; upper: number; step?: number } }>;
  const values = definitions.map((variable) => variable.values ?? expandLegacyRange(variable.range!));
  const visit = (index: number, current: Record<string, number>) => {
    if (index === definitions.length) { expected.push({ ...current }); return; }
    values[index]!.forEach((value) => visit(index + 1, { ...current, [definitions[index]!.id]: value }));
  };
  visit(0, {});
  return expected.length === evaluations.length && evaluations.every((item, index) => {
    const actual = item && typeof item === 'object' && !Array.isArray(item) ? (item as { values?: unknown }).values : undefined;
    return JSON.stringify(actual) === JSON.stringify(expected[index]);
  });
}

function expandLegacyRange(range: { lower: number; upper: number; step?: number }): number[] {
  if (range.step === undefined) return [];
  const count = deterministicRangeCount(range.lower, range.upper, range.step);
  return Array.from({ length: count }, (_, index) => range.lower + index * range.step!);
}

function deterministicRangeCount(lower: number, upper: number, step: number) {
  const scale = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(step));
  const raw = (upper / scale - lower / scale) / (step / scale);
  const rounded = Math.round(raw);
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(raw)) * 32;
  return (Math.abs(raw - rounded) <= tolerance ? rounded : Math.floor(raw)) + 1;
}

function isFiniteRecord(value: unknown): value is Record<string, number> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([key, item]) => key.trim() && Number.isFinite(item)));
}

function optimizationEvaluationKey(evaluation: OptimizationEvaluation) {
  const record = (value: Record<string, number>) => Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right, 'en-US')));
  return JSON.stringify({ values: record(evaluation.values), forecasts: record(evaluation.forecasts), objectiveValue: evaluation.objectiveValue, objectiveValues: evaluation.objectiveValues, feasible: evaluation.feasible, violations: evaluation.violations });
}

function buildConstraintDetail(constraint: OptimizationConstraint, forecasts: unknown): OptimizationConstraintEvaluation {
  const actual = forecasts && typeof forecasts === 'object' && !Array.isArray(forecasts)
    ? (forecasts as Record<string, unknown>)[constraint.forecastId]
    : undefined;
  const actualValue = typeof actual === 'number' && Number.isFinite(actual) ? actual : null;
  const violation = actualValue === null ? Number.MAX_VALUE : constraintViolationAmount(constraint, actualValue);
  return {
    forecastId: constraint.forecastId,
    operator: constraint.operator,
    actualValue,
    value: constraint.value,
    ...(constraint.upperValue === undefined ? {} : { upperValue: constraint.upperValue }),
    satisfied: violation <= 1e-10,
    violation,
  };
}

function constraintViolationAmount(constraint: OptimizationConstraint, value: number): number {
  if (constraint.operator === 'less-than-or-equal') return Math.max(0, value - constraint.value);
  if (constraint.operator === 'greater-than-or-equal') return Math.max(0, constraint.value - value);
  if (constraint.operator === 'equal') return Math.abs(value - constraint.value);
  return Math.max(0, constraint.value - value, value - Number(constraint.upperValue));
}

function cloneCompletedBootstrapSnapshot(
  result: BootstrapResult,
  source: SimulationResult | undefined,
  workbook: WorkbookModel,
  objects: readonly ModelObject[],
  distributions: Record<string, DistributionDefinition>,
  engineVersion: string,
  sourceWorkbook: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[] },
): BootstrapResult {
  if (!source) throw new Error('Bootstrap 结果快照缺少来源仿真结果，无法确认运行谱系。');
  const sourceErrors = validateSimulationSnapshot(source, { id: workbook.id, name: workbook.name }, { engineVersion }, objects, distributions, sourceWorkbook);
  const errors = [
    ...sourceErrors.map((error) => `Bootstrap 来源仿真无效：${error}`),
    ...validateBootstrapSnapshot(result, { engineVersion }),
    ...validateBootstrapSnapshotAgainstSimulation(result, source),
  ];
  if (errors.length) throw new Error(`Bootstrap 结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(result);
}

function validateBootstrapSnapshot(value: unknown, runtime: { engineVersion?: unknown } | undefined): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['results.bootstrap 必须是对象。'];
  if (!isJsonSafeFinite(value)) errors.push('Bootstrap 结果快照必须仅包含有限的 JSON 安全值。');
  const result = value as Partial<BootstrapResult>;
  if (result.resultVersion !== BOOTSTRAP_RESULT_VERSION) errors.push(`Bootstrap 快照 resultVersion 必须为 ${BOOTSTRAP_RESULT_VERSION}。`);
  if (!isNonBlankText(result.bootstrapRunId) || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-bootstrap$/i.test(result.bootstrapRunId ?? '')) errors.push('Bootstrap 快照 bootstrapRunId 格式无效。');
  if (!isNonBlankText(result.sourceRunId) || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(result.sourceRunId ?? '')) errors.push('Bootstrap 快照 sourceRunId 格式无效。');
  if (!isNonBlankText(result.modelHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash ?? '')) errors.push('Bootstrap 快照 modelHash 格式无效。');
  if (!isNonBlankText(result.engineVersion) || result.engineVersion !== runtime?.engineVersion) errors.push('Bootstrap 快照 engineVersion 必须与文档 runtime 一致。');
  if (!isNonBlankText(result.sourceResultVersion) || result.sourceResultVersion !== SIMULATION_RESULT_VERSION) errors.push('Bootstrap 快照 sourceResultVersion 无效。');
  if (!isNonBlankText(result.createdAt) || Number.isNaN(Date.parse(result.createdAt ?? ''))) errors.push('Bootstrap 快照 createdAt 必须是有效 ISO 时间戳。');
  if (!isValidRunConfiguration(result.sourceRunConfiguration)) errors.push('Bootstrap 快照 sourceRunConfiguration 无效。');
  if (!Number.isSafeInteger(result.sourceCompletedTrials) || (result.sourceCompletedTrials ?? 0) < 2) errors.push('Bootstrap 快照 sourceCompletedTrials 必须至少为 2。');
  if (!result.source || typeof result.source !== 'object' || Array.isArray(result.source)) errors.push('Bootstrap 快照来源无效。');
  else {
    const source = result.source as Partial<BootstrapResult['source']>;
    if (source.kind !== 'forecast' && source.kind !== 'assumption') errors.push('Bootstrap 快照来源类型无效。');
    if (!isNonBlankText(source.id) || !isNonBlankText(source.name) || !isNonBlankText(source.address)) errors.push('Bootstrap 快照来源必须包含 id、name 和 address。');
    if (source.unit !== undefined && !isNonBlankText(source.unit)) errors.push('Bootstrap 快照来源 unit 无效。');
    if (!Array.isArray(source.trialIndexes) || source.trialIndexes.length !== result.sourceCompletedTrials || source.trialIndexes.some((index, position) => !Number.isSafeInteger(index) || index !== position)) errors.push('Bootstrap 快照来源 trialIndexes 必须是完整连续的 0-based 索引。');
  }
  const configuration = result.configuration;
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) errors.push('Bootstrap 快照 configuration 无效。');
  else {
    if (!Number.isSafeInteger(configuration.seed)) errors.push('Bootstrap 快照 configuration.seed 必须是安全整数。');
    if (!Number.isSafeInteger(configuration.requestedResamples) || configuration.requestedResamples < 2) errors.push('Bootstrap 快照 requestedResamples 必须至少为 2。');
    if (!Number.isSafeInteger(configuration.sampleSize) || configuration.sampleSize < 1 || configuration.sampleSize > (result.sourceCompletedTrials ?? 0)) errors.push('Bootstrap 快照 sampleSize 超出来源序列范围。');
    if (!['mean', 'median', 'standard-deviation', 'percentile'].includes(configuration.statistic)) errors.push('Bootstrap 快照统计量不受支持。');
    if (configuration.statistic === 'percentile' && (!Number.isFinite(configuration.percentile) || (configuration.percentile ?? -1) < 0 || (configuration.percentile ?? 2) > 1)) errors.push('Bootstrap 快照 percentile 必须介于 0 与 1。');
    if (configuration.statistic !== 'percentile' && configuration.percentile !== undefined) errors.push('非百分位 Bootstrap 快照不得保存 percentile。');
    if (!Number.isFinite(configuration.confidenceLevel) || configuration.confidenceLevel <= 0 || configuration.confidenceLevel >= 1) errors.push('Bootstrap 快照 confidenceLevel 必须介于 0 与 1。');
    if (configuration.confidenceIntervalMethod !== 'percentile') errors.push('Bootstrap 快照置信区间方法无效。');
    if (configuration.statistic === 'standard-deviation' && configuration.sampleSize < 2) errors.push('Bootstrap 快照标准差样本量至少为 2。');
  }
  const completedResamples = typeof result.completedResamples === 'number' ? result.completedResamples : -1;
  if (!Number.isSafeInteger(completedResamples) || completedResamples !== configuration?.requestedResamples || completedResamples < 2) errors.push('Bootstrap 快照 completedResamples 与配置不一致。');
  if (result.failedResamples !== 0) errors.push('存在失败重采样的 Bootstrap 结果不得保存为快照。');
  if (!Array.isArray(result.values) || result.values.length !== completedResamples || result.values.some((item) => !Number.isFinite(item))) errors.push('Bootstrap 快照 values 必须是完整的有限数值序列。');
  if (!Number.isFinite(result.observedStatistic) || !Number.isFinite(result.bootstrapMean) || !Number.isFinite(result.bias) || result.bias !== result.bootstrapMean! - result.observedStatistic! || !Number.isFinite(result.standardError)) errors.push('Bootstrap 快照汇总统计量无效或相互不一致。');
  if (!result.confidenceInterval || typeof result.confidenceInterval !== 'object' || result.confidenceInterval.level !== configuration?.confidenceLevel || result.confidenceInterval.method !== configuration?.confidenceIntervalMethod || !Number.isFinite(result.confidenceInterval.lower) || !Number.isFinite(result.confidenceInterval.upper) || result.confidenceInterval.lower > result.confidenceInterval.upper) errors.push('Bootstrap 快照置信区间无效或与配置不一致。');
  errors.push(...validateSummaryStatistics(result.statistics, result.values, 'Bootstrap 快照统计值'));
  errors.push(...validateHistogram(result.histogram, result.values, 'Bootstrap 快照直方图'));
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((item) => typeof item !== 'string')) errors.push('Bootstrap 快照 diagnostics 必须是文本数组。');
  return errors;
}

function validateBootstrapSnapshotAgainstSimulation(result: BootstrapResult, source: SimulationResult): string[] {
  const errors: string[] = [];
  if (!hasCompleteSimulationLineage(source)) errors.push('Bootstrap 来源仿真缺少完整且一致的运行谱系。');
  if (result.sourceRunId !== source.runId || result.modelHash !== source.modelHash || result.sourceResultVersion !== source.resultVersion || result.sourceCompletedTrials !== source.completedTrials) errors.push('Bootstrap 快照来源运行谱系与仿真结果不一致。');
  if (!source.runConfiguration || !result.sourceRunConfiguration || !sameRunConfiguration(result.sourceRunConfiguration, source.runConfiguration)) errors.push('Bootstrap 快照来源运行配置与仿真结果不一致。');
  const currentSource = result.source?.kind === 'forecast' ? source.forecasts[result.source.id] : result.source?.kind === 'assumption' ? source.assumptions[result.source.id] : undefined;
  if (!currentSource || currentSource.name !== result.source?.name || currentSource.address !== result.source?.address || currentSource.unit !== result.source?.unit || !Array.isArray(currentSource.trialIndexes) || !sameNumberArray(result.source?.trialIndexes ?? [], currentSource.trialIndexes)) errors.push('Bootstrap 快照来源序列与仿真结果不一致。');
  errors.push(...auditBootstrapDeterministicPayload(result, source).map((error) => `Bootstrap 快照自主重算校验失败：${error}`));
  return errors;
}

function cloneCompletedDataAnalysisSnapshot(result: DataAnalysisResult, workbook: WorkbookModel, sheetCells: SheetCellMap): DataAnalysisResult {
  const errors = validateDataAnalysisSnapshot(result, { id: workbook.id, name: workbook.name }, sheetCells);
  if (errors.length) throw new Error(`数据分析结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(result);
}

function validateDataAnalysisSnapshot(value: unknown, metadata: { id?: unknown; name?: unknown } | undefined, sheetCells: SheetCellMap | undefined): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['results.dataAnalysis 必须是对象。'];
  if (!isJsonSafeFinite(value)) errors.push('数据分析结果快照必须仅包含有限的 JSON 安全值。');
  const result = value as Partial<DataAnalysisResult>;
  if (result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION) errors.push(`数据分析快照 resultVersion 必须为 ${DATA_ANALYSIS_RESULT_VERSION}。`);
  if (!isNonBlankText(result.analysisRunId) || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-data$/i.test(result.analysisRunId ?? '')) errors.push('数据分析快照 analysisRunId 格式无效。');
  if (result.sourceWorkbookId !== metadata?.id || result.sourceWorkbookName !== metadata?.name) errors.push('数据分析快照来源工作簿必须与文档 metadata 一致。');
  if (!isNonBlankText(result.sourceHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.sourceHash ?? '')) errors.push('数据分析快照 sourceHash 格式无效。');
  if (!isNonBlankText(result.sheet) || !isNonBlankText(result.range) || !sheetCells?.[result.sheet]) errors.push('数据分析快照来源工作表或区域无效。');
  if (!isNonBlankText(result.createdAt) || Number.isNaN(Date.parse(result.createdAt ?? ''))) errors.push('数据分析快照 createdAt 必须是有效 ISO 时间戳。');
  if (result.engineVersion !== '0.2.0') errors.push('数据分析快照 engineVersion 必须为 0.2.0。');
  if (result.randomness !== 'none') errors.push('数据分析快照必须声明 randomness=none。');
  const configuration = result.configuration;
  if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) errors.push('数据分析快照 configuration 无效。');
  else {
    if (typeof configuration.hasHeader !== 'boolean' || configuration.outlierMethod !== 'iqr' || !Number.isSafeInteger(configuration.binCount) || configuration.binCount < 1 || configuration.binCount > 200 || !Number.isFinite(configuration.outlierFenceMultiplier) || configuration.outlierFenceMultiplier <= 0 || configuration.outlierFenceMultiplier > 100 || !Number.isSafeInteger(configuration.rowCount) || configuration.rowCount < 1 || !Number.isSafeInteger(configuration.columnCount) || configuration.columnCount < 1) errors.push('数据分析快照 configuration 参数无效。');
  }
  if (!Array.isArray(result.columns) || !result.columns.length) errors.push('数据分析快照至少需要一个数值列。');
  if (!Array.isArray(result.correlations)) errors.push('数据分析快照 correlations 必须是数组。');
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((item) => typeof item !== 'string')) errors.push('数据分析快照 diagnostics 必须是文本数组。');
  if (result.columns) errors.push(...validateDataAnalysisColumns(result.columns, configuration?.rowCount));
  if (result.correlations) errors.push(...validateDataAnalysisCorrelations(result.correlations, result.columns));
  if (!errors.length && sheetCells && result.sheet && result.range && configuration) {
    try {
      const table = extractAnalysisRangeTable(sheetCells, result.range, configuration.hasHeader);
      if (!table) errors.push('数据分析快照来源区域无法从当前工作表重建。');
      else {
        const recomputed = analyzeData({
          sourceWorkbookId: result.sourceWorkbookId as string,
          sourceWorkbookName: result.sourceWorkbookName as string,
          sheet: table.sheet,
          range: table.range,
          hasHeader: configuration.hasHeader,
          rowNumbers: table.rowNumbers,
          columns: table.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })),
        }, { binCount: configuration.binCount, outlierFenceMultiplier: configuration.outlierFenceMultiplier });
        if (!sameDataAnalysisPayload(result as DataAnalysisResult, recomputed)) errors.push('数据分析快照与当前工作表区域重算结果不一致。');
      }
    } catch (error) {
      errors.push(`数据分析快照无法由当前工作表区域重算：${error instanceof Error ? error.message : '未知错误。'}`);
    }
  }
  return errors;
}

function validateDataAnalysisColumns(columns: unknown[], rowCount: unknown): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const [index, value] of columns.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) { errors.push(`数据分析快照第 ${index + 1} 列无效。`); continue; }
    const column = value as DataAnalysisResult['columns'][number];
    if (!isNonBlankText(column.id) || ids.has(column.id) || !isNonBlankText(column.name) || !isNonBlankText(column.address)) errors.push(`数据分析快照第 ${index + 1} 列标识或元数据无效。`);
    ids.add(column.id);
    if (!Number.isSafeInteger(column.rowCount) || column.rowCount !== rowCount || !Number.isSafeInteger(column.validCount) || column.validCount < 1 || !Number.isSafeInteger(column.missingCount) || !Number.isSafeInteger(column.nonNumericCount) || !Number.isSafeInteger(column.nonFiniteCount) || column.validCount + column.missingCount + column.nonNumericCount + column.nonFiniteCount !== column.rowCount || !Number.isSafeInteger(column.uniqueCount) || column.uniqueCount < 1 || column.uniqueCount > column.validCount) errors.push(`数据分析快照列“${column.name}”质量计数无效。`);
    if (!column.statistics || typeof column.statistics !== 'object' || !Number.isSafeInteger(column.statistics.count) || column.statistics.count !== column.validCount || !Number.isFinite(column.statistics.mean) || !Number.isFinite(column.statistics.median) || !Number.isFinite(column.statistics.minimum) || !Number.isFinite(column.statistics.maximum) || !column.statistics.percentiles || Object.values(column.statistics.percentiles).some((item) => !Number.isFinite(item))) errors.push(`数据分析快照列“${column.name}”统计值无效。`);
    if (!Array.isArray(column.histogram) || !column.histogram.length || column.histogram.some((bin) => !bin || !Number.isFinite(bin.minimum) || !Number.isFinite(bin.maximum) || !Number.isSafeInteger(bin.count) || bin.count < 0) || column.histogram.reduce((sum, bin) => sum + bin.count, 0) !== column.validCount) errors.push(`数据分析快照列“${column.name}”直方图无效。`);
    if (!column.outliers || column.outliers.method !== 'iqr' || !Number.isFinite(column.outliers.fenceMultiplier) || !Number.isFinite(column.outliers.lowerFence) || !Number.isFinite(column.outliers.upperFence) || column.outliers.lowerFence > column.outliers.upperFence || !Number.isSafeInteger(column.outliers.count) || !Array.isArray(column.outliers.rowNumbers) || column.outliers.count !== column.outliers.rowNumbers.length || column.outliers.rowNumbers.some((row) => !Number.isSafeInteger(row) || row < 1)) errors.push(`数据分析快照列“${column.name}”异常值结果无效。`);
  }
  return errors;
}

function validateDataAnalysisCorrelations(correlations: unknown[], columns: unknown[] | undefined): string[] {
  const errors: string[] = [];
  const ids = new Set((columns ?? []).flatMap((column) => column && typeof column === 'object' && 'id' in column && typeof column.id === 'string' ? [column.id] : []));
  for (const [index, value] of correlations.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) { errors.push(`数据分析快照第 ${index + 1} 个相关性结果无效。`); continue; }
    const correlation = value as DataAnalysisResult['correlations'][number];
    if (!ids.has(correlation.leftId) || !ids.has(correlation.rightId) || correlation.leftId === correlation.rightId || !isNonBlankText(correlation.leftName) || !isNonBlankText(correlation.rightName) || !Number.isSafeInteger(correlation.pairCount) || correlation.pairCount < 0 || (correlation.pearson !== null && !Number.isFinite(correlation.pearson)) || (correlation.spearman !== null && !Number.isFinite(correlation.spearman)) || (correlation.pearson !== null && (correlation.pearson < -1 || correlation.pearson > 1)) || (correlation.spearman !== null && (correlation.spearman < -1 || correlation.spearman > 1)) || (correlation.diagnostic !== undefined && !isNonBlankText(correlation.diagnostic))) errors.push(`数据分析快照第 ${index + 1} 个相关性结果无效。`);
  }
  return errors;
}

function sameDataAnalysisPayload(left: DataAnalysisResult, right: DataAnalysisResult): boolean {
  const normalize = (value: DataAnalysisResult) => JSON.stringify(value, (key, nested) => key === 'analysisRunId' || key === 'createdAt' ? undefined : nested);
  return normalize(left) === normalize(right);
}

function cloneCompletedTwoDimensionalSnapshot(result: TwoDimensionalSimulationResult, workbook: WorkbookModel, sheetCells: SheetCellMap, distributions: Record<string, DistributionDefinition>, engineVersion: string): TwoDimensionalSimulationResult {
  const errors = validateTwoDimensionalSnapshot(result, { id: workbook.id, name: workbook.name }, workbook.objects, distributions, { sheets: workbook.sheets, activeSheet: workbook.activeSheet, sheetCells, definedNames: workbook.definedNames ?? [] }, engineVersion);
  if (errors.length) throw new Error(`二维仿真结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(result);
}

function validateTwoDimensionalSnapshot(value: unknown, metadata: { id?: unknown; name?: unknown } | undefined, objects: readonly ModelObject[], distributions: unknown, workbookSource: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[] } | undefined, engineVersion = ENGINE_VERSION): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['results.twoDimensional 必须是对象。'];
  if (!isJsonSafeFinite(value)) errors.push('二维仿真结果快照必须仅包含有限的 JSON 安全值。');
  const result = value as Partial<TwoDimensionalSimulationResult>;
  if (result.resultVersion !== TWO_DIMENSIONAL_RESULT_VERSION) errors.push(`二维仿真快照 resultVersion 必须为 ${TWO_DIMENSIONAL_RESULT_VERSION}。`);
  if (!isNonBlankText(result.runId) || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-2d-[0-9]+x[0-9]+$/i.test(result.runId ?? '')) errors.push('二维仿真快照 runId 格式无效。');
  if (!isNonBlankText(result.modelHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash ?? '')) errors.push('二维仿真快照 modelHash 格式无效。');
  if (result.engineVersion !== engineVersion) errors.push('二维仿真快照 engineVersion 必须与文档 runtime 一致。');
  if (!isNonBlankText(result.createdAt) || Number.isNaN(Date.parse(result.createdAt ?? ''))) errors.push('二维仿真快照 createdAt 必须是有效 ISO 时间戳。');
  const assumptions = objects.filter((item) => item.kind === 'assumption');
  const forecasts = objects.filter((item) => item.kind === 'forecast');
  if (!Array.isArray(result.uncertaintyAssumptionIds) || !Array.isArray(result.variabilityAssumptionIds)) errors.push('二维仿真快照假设分组必须是数组。');
  else {
    const allIds = [...result.uncertaintyAssumptionIds, ...result.variabilityAssumptionIds];
    if (!result.uncertaintyAssumptionIds.length || !result.variabilityAssumptionIds.length || new Set(allIds).size !== allIds.length || allIds.length !== assumptions.length || allIds.some((id) => !assumptions.some((item) => item.id === id))) errors.push('二维仿真快照假设必须不重复且完整覆盖模型假设。');
  }
  const requestedOuterTrials = typeof result.requestedOuterTrials === 'number' ? result.requestedOuterTrials : -1;
  const requestedInnerTrials = typeof result.requestedInnerTrials === 'number' ? result.requestedInnerTrials : -1;
  if (!Number.isSafeInteger(requestedOuterTrials) || requestedOuterTrials < 1 || !Number.isSafeInteger(requestedInnerTrials) || requestedInnerTrials < 1 || !Number.isSafeInteger(result.requestedTrials) || result.requestedTrials !== requestedOuterTrials * requestedInnerTrials) errors.push('二维仿真快照请求试验配置无效。');
  if (!Number.isSafeInteger(result.completedOuterTrials) || result.completedOuterTrials !== result.requestedOuterTrials || !Number.isSafeInteger(result.completedInnerTrials) || result.completedInnerTrials !== result.requestedTrials || result.completedTrials !== result.completedInnerTrials || result.calculationErrors !== 0) errors.push('未完整、无错误完成的二维仿真不得保存为快照。');
  if (!Number.isSafeInteger(result.seed)) errors.push('二维仿真快照 seed 必须是安全整数。');
  if (!Array.isArray(result.diagnostics) || result.diagnostics.some((item) => typeof item !== 'string')) errors.push('二维仿真快照 diagnostics 必须是文本数组。');
  const expectedHash = simulationModelHash(metadata, objects, distributions, workbookSource);
  if (!expectedHash || result.modelHash !== expectedHash) errors.push('二维仿真快照 modelHash 与文档模型对象、分布和工作簿来源不一致。');
  if (!result.forecasts || typeof result.forecasts !== 'object' || Array.isArray(result.forecasts)) errors.push('二维仿真快照 forecasts 必须是对象映射。');
  else {
    const ids = Object.keys(result.forecasts);
    if (ids.length !== forecasts.length || forecasts.some((forecast) => !ids.includes(forecast.id))) errors.push('二维仿真快照预测序列必须与模型预测对象完全一致。');
    for (const forecast of forecasts) errors.push(...validateTwoDimensionalSeries(result.forecasts[forecast.id], forecast, result));
  }
  if (result.perOuter !== undefined) errors.push(...validateTwoDimensionalPerOuter(result, forecasts, requestedInnerTrials));
  return errors;
}

function validateTwoDimensionalSeries(value: unknown, forecast: ModelObject, result: Partial<TwoDimensionalSimulationResult>): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`二维仿真快照预测“${forecast.id}”无效。`];
  const series = value as Partial<TwoDimensionalForecastSeries>;
  const label = `二维仿真快照预测“${forecast.id}”`;
  if (series.id !== forecast.id || series.name !== forecast.name || series.address !== forecast.address) errors.push(`${label}元数据与模型对象不一致。`);
  if (!Array.isArray(series.values) || series.values.length !== result.completedTrials || series.values.some((item) => !Number.isFinite(item))) errors.push(`${label}内层值序列无效。`);
  if (!Array.isArray(series.trialIndexes) || series.trialIndexes.length !== series.values?.length || series.trialIndexes.some((item, index) => item !== index)) errors.push(`${label}内层全局索引无效。`);
  if (!Array.isArray(series.outerValues) || series.outerValues.length !== result.completedOuterTrials || series.outerValues.some((item) => !Number.isFinite(item))) errors.push(`${label}外层值序列无效。`);
  if (!Array.isArray(series.outerTrialIndexes) || series.outerTrialIndexes.length !== series.outerValues?.length || series.outerTrialIndexes.some((item, index) => item !== index)) errors.push(`${label}外层索引无效。`);
  errors.push(...validateSummaryStatistics(series.statistics, series.values, `${label}内层统计值`));
  errors.push(...validateHistogram(series.histogram, series.values, `${label}内层直方图`));
  errors.push(...validateSummaryStatistics(series.outerStatistics, series.outerValues, `${label}外层统计值`));
  errors.push(...validateHistogram(series.outerHistogram, series.outerValues, `${label}外层直方图`));
  return errors;
}

function validateTwoDimensionalPerOuter(
  result: Partial<TwoDimensionalSimulationResult>,
  forecasts: readonly ModelObject[],
  requestedInnerTrials: number,
): string[] {
  const errors: string[] = [];
  const records = result.perOuter;
  if (!Array.isArray(records) || records.length !== result.completedOuterTrials) {
    return ['二维仿真快照 perOuter 必须与 completedOuterTrials 等长。'];
  }
  const uncertaintyIds = Array.isArray(result.uncertaintyAssumptionIds) ? result.uncertaintyAssumptionIds : [];
  const forecastIds = forecasts.map((forecast) => forecast.id);
  for (const [recordIndex, value] of records.entries()) {
    const label = `二维仿真快照 perOuter[${recordIndex}]`;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      errors.push(`${label}无效。`);
      continue;
    }
    const record = value as NonNullable<TwoDimensionalSimulationResult['perOuter']>[number];
    if (!Number.isSafeInteger(record.outerTrialIndex) || record.outerTrialIndex !== recordIndex) errors.push(`${label} outerTrialIndex 必须按 0-based 顺序连续。`);
    if (!record.uncertaintyValues || typeof record.uncertaintyValues !== 'object' || Array.isArray(record.uncertaintyValues)) {
      errors.push(`${label} uncertaintyValues 无效。`);
    } else {
      const keys = Object.keys(record.uncertaintyValues);
      if (keys.length !== uncertaintyIds.length || uncertaintyIds.some((id) => !Object.prototype.hasOwnProperty.call(record.uncertaintyValues, id))) {
        errors.push(`${label} uncertaintyValues 必须精确覆盖不确定性假设。`);
      }
      if (keys.some((id) => !Number.isFinite(record.uncertaintyValues[id]))) errors.push(`${label} uncertaintyValues 必须全部有限。`);
    }
    if (!Number.isSafeInteger(record.successfulInnerTrials) || record.successfulInnerTrials < 0
      || !Number.isSafeInteger(record.calculationErrors) || record.calculationErrors < 0
      || record.successfulInnerTrials + record.calculationErrors !== requestedInnerTrials) {
      errors.push(`${label} successfulInnerTrials 与 calculationErrors 必须合计 requestedInnerTrials。`);
    }
    if (result.calculationErrors === 0
      && (record.successfulInnerTrials !== requestedInnerTrials || record.calculationErrors !== 0)) {
      errors.push(`${label} 在完整零错误快照中必须包含全部成功内层试验。`);
    }
    if (!record.forecasts || typeof record.forecasts !== 'object' || Array.isArray(record.forecasts)) {
      errors.push(`${label} forecasts 无效。`);
      continue;
    }
    const recordForecastIds = Object.keys(record.forecasts);
    if (recordForecastIds.length !== forecastIds.length || forecastIds.some((id) => !recordForecastIds.includes(id))) {
      errors.push(`${label} forecasts 必须精确覆盖模型预测。`);
      continue;
    }
    for (const forecast of forecasts) {
      const nested = record.forecasts[forecast.id];
      const series = result.forecasts?.[forecast.id];
      const nestedLabel = `${label} forecast“${forecast.id}”`;
      if (!nested || typeof nested !== 'object' || Array.isArray(nested) || !series) {
        errors.push(`${nestedLabel}无效。`);
        continue;
      }
      const outerStart = recordIndex * requestedInnerTrials;
      const outerEnd = outerStart + requestedInnerTrials;
      const expectedValues: number[] = [];
      const expectedIndexes: number[] = [];
      if (Array.isArray(series.values) && Array.isArray(series.trialIndexes)) {
        for (let index = 0; index < series.trialIndexes.length; index += 1) {
          const trialIndex = series.trialIndexes[index];
          if (trialIndex >= outerStart && trialIndex < outerEnd) {
            expectedIndexes.push(trialIndex);
            expectedValues.push(series.values[index]!);
          }
        }
      }
      if (!Array.isArray(nested.values) || !nested.values.every((item) => Number.isFinite(item))
        || !sameNumberArray(nested.values, expectedValues)) errors.push(`${nestedLabel} values 必须与扁平序列按 outerIndex 分组一致。`);
      if (!Array.isArray(nested.trialIndexes) || nested.trialIndexes.length !== nested.values?.length
        || nested.trialIndexes.some((item, index) => !Number.isSafeInteger(item) || item !== expectedIndexes[index] || item < outerStart || item >= outerEnd || (index > 0 && item <= nested.trialIndexes[index - 1]!))) {
        errors.push(`${nestedLabel} trialIndexes 必须严格递增且属于对应外层范围。`);
      }
      if (Array.isArray(nested.values) && nested.values.length !== record.successfulInnerTrials) errors.push(`${nestedLabel} values 数量必须等于 successfulInnerTrials。`);
      errors.push(...validateSummaryStatistics(nested.statistics, nested.values, `${nestedLabel} statistics`));
      if (Array.isArray(nested.values) && !sameSummaryStatistics(nested.statistics, summarizeTwoDimensionalValues(nested.values))) errors.push(`${nestedLabel} statistics 与内层值重算结果不一致。`);
      errors.push(...validateHistogram(nested.histogram, nested.values, `${nestedLabel} histogram`));
      if (Array.isArray(nested.values) && !sameHistogram(nested.histogram, buildHistogram(nested.values))) errors.push(`${nestedLabel} histogram 与内层值重算结果不一致。`);

      if (series && Array.isArray(series.outerValues) && Array.isArray(series.outerTrialIndexes)) {
        const expectedOuterValues: number[] = [];
        const expectedOuterIndexes: number[] = [];
        for (const [outerIndex, outer] of records.entries()) {
          const outerForecast = outer && typeof outer === 'object' && !Array.isArray(outer)
            ? (outer as NonNullable<TwoDimensionalSimulationResult['perOuter']>[number]).forecasts?.[forecast.id]
            : undefined;
          if (outerForecast && Array.isArray(outerForecast.values) && outerForecast.values.length > 0) {
            expectedOuterIndexes.push(outerIndex);
            expectedOuterValues.push(summarizeTwoDimensionalValues(outerForecast.values).mean);
          }
        }
        if (!sameNumberArray(series.outerTrialIndexes, expectedOuterIndexes) || !sameNumberArray(series.outerValues, expectedOuterValues)) {
          errors.push(`二维仿真快照预测“${forecast.id}”外层均值必须由 perOuter 内层样本派生。`);
        }
        if (!sameSummaryStatistics(series.outerStatistics, summarizeTwoDimensionalValues(series.outerValues))) {
          errors.push(`二维仿真快照预测“${forecast.id}”外层统计值与外层均值重算结果不一致。`);
        }
        if (!sameHistogram(series.outerHistogram, buildHistogram(series.outerValues))) {
          errors.push(`二维仿真快照预测“${forecast.id}”外层直方图与外层均值重算结果不一致。`);
        }
      }
    }
  }
  return errors;
}

function sameHistogram(left: unknown, right: unknown): boolean {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  const fields: Array<keyof HistogramBin> = ['minimum', 'maximum', 'width', 'count', 'probability', 'density', 'cumulativeCount', 'cumulativeProbability', 'reverseCumulativeCount', 'reverseCumulativeProbability'];
  return left.every((value, index) => {
    const actual = value as HistogramBin;
    const expected = right[index] as HistogramBin;
    return fields.every((field) => actual?.[field] === expected?.[field]);
  });
}

function summarizeTwoDimensionalValues(values: readonly number[]): SummaryStatistics {
  const state = createOnlineStatistics();
  for (const value of values) addOnlineStatistics(state, value);
  return summarizeOnline(state, values);
}

/** Current simulation snapshots are deliberately strict: they are later used as numerical audit evidence. */
function cloneCompletedSimulationSnapshot(result: SimulationResult, workbook: WorkbookModel, objects: readonly ModelObject[], distributions: Record<string, DistributionDefinition>, engineVersion: string, source: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[]; oracleSource?: OpenModelOracleSource }): SimulationResult {
  const errors = validateSimulationSnapshot(result, { id: workbook.id, name: workbook.name, source: isOracleExternalSimulation(result) ? 'oracle-cb' : 'native', oracleSource: source.oracleSource }, { engineVersion }, objects, distributions, {
    sheets: source.sheets,
    activeSheet: source.activeSheet,
    sheetCells: source.sheetCells,
    definedNames: source.definedNames,
  });
  if (errors.length) throw new Error(`仿真结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(result);
}

function validateSimulationSnapshot(
  result: unknown,
  metadata: { id?: unknown; name?: unknown; source?: unknown; oracleSource?: unknown } | undefined,
  runtime: { engineVersion?: unknown } | undefined,
  objects: readonly ModelObject[],
  distributions: unknown,
  workbookSource?: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[]; },
): string[] {
  const errors: string[] = [];
  if (!result || typeof result !== 'object' || Array.isArray(result)) return ['results.simulation 必须是对象。'];
  if (!isJsonSafeFinite(result)) errors.push('仿真结果快照必须仅包含有限的 JSON 安全值。');
  const snapshot = result as Partial<SimulationResult>;
  const externalSimulation = isOracleExternalSimulation(result);
  if (externalSimulation) errors.push(...validateExternalSequenceBinding(snapshot, metadata, objects, isExternalForecastSequenceSimulation(result)));
  else if (['executionMode', 'source', 'mapping', 'oracleChartContract', 'chartCompatibility', 'formulaReplay'].some((key) => Object.prototype.hasOwnProperty.call(snapshot, key))) errors.push('普通仿真结果不得夹带 Oracle external executionMode、source、mapping、formulaReplay、chartCompatibility 或 oracleChartContract。');
  if (snapshot.resultVersion !== SIMULATION_RESULT_VERSION) errors.push(`仿真结果快照 resultVersion 必须为 ${SIMULATION_RESULT_VERSION}。`);
  if (!hasCompleteSimulationLineage(snapshot as SimulationResult)) errors.push('仿真结果快照缺少完整且一致的运行谱系。');
  if (snapshot.modelId !== metadata?.id || snapshot.modelName !== metadata?.name) errors.push('仿真结果快照来源模型必须与文档 metadata 一致。');
  if (snapshot.engineVersion !== runtime?.engineVersion) errors.push('仿真结果快照引擎版本必须与文档 runtime 一致。');
  if (typeof snapshot.runId !== 'string' || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(snapshot.runId)) errors.push('仿真结果快照 runId 格式无效。');
  if (typeof snapshot.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(snapshot.modelHash)) errors.push('仿真结果快照 modelHash 必须是有效的 fnv1a64 标识。');
  else {
    const expectedModelHash = simulationModelHash(metadata, objects, distributions, workbookSource);
    if (!expectedModelHash) errors.push('仿真结果快照无法由文档模型对象和假设分布重建模型哈希。');
    else if (snapshot.modelHash !== expectedModelHash) errors.push(`仿真结果快照 modelHash 与文档模型对象和假设分布不一致（结果 ${snapshot.modelHash}，当前 ${expectedModelHash}）。`);
  }
  if (typeof snapshot.createdAt !== 'string' || Number.isNaN(Date.parse(snapshot.createdAt))) errors.push('仿真结果快照 createdAt 必须是有效 ISO 时间戳。');
  if (!Number.isSafeInteger(snapshot.requestedTrials) || (snapshot.requestedTrials ?? 0) < 1 || snapshot.completedTrials !== snapshot.requestedTrials) errors.push('仿真结果快照必须完成全部请求试验。');
  if (snapshot.calculationErrors !== 0) errors.push('存在计算错误的仿真结果不得保存为快照。');
  if (!Number.isFinite(snapshot.durationMs) || (snapshot.durationMs ?? -1) < 0) errors.push('仿真结果快照 durationMs 必须是非负有限数值。');
  if (!Number.isSafeInteger(snapshot.seed)) errors.push('仿真结果快照 seed 必须是安全整数。');
  if (snapshot.samplingMethod !== 'monte-carlo' && snapshot.samplingMethod !== 'latin-hypercube') errors.push('仿真结果快照 samplingMethod 无效。');
  if (snapshot.percentileDirection !== 'below' && snapshot.percentileDirection !== 'above') errors.push('仿真结果快照 percentileDirection 无效。');
  if (!isValidRunConfiguration(snapshot.runConfiguration) || !sameRunConfiguration(snapshot.runConfiguration, {
    requestedTrials: snapshot.requestedTrials as number,
    seed: snapshot.seed as number,
    samplingMethod: snapshot.samplingMethod as SimulationRunConfiguration['samplingMethod'],
    useSameRandomNumbers: snapshot.runConfiguration?.useSameRandomNumbers as boolean,
    percentileDirection: snapshot.percentileDirection as SimulationRunConfiguration['percentileDirection'],
  })) errors.push('仿真结果快照运行配置与顶层字段不一致。');
  errors.push(...validateSimulationSeriesCollection(snapshot.assumptions, objects, 'assumption', snapshot.completedTrials, '假设', externalSimulation));
  errors.push(...validateSimulationSeriesCollection(snapshot.forecasts, objects, 'forecast', snapshot.completedTrials, '预测', externalSimulation));
  if (snapshot.correlation !== undefined) errors.push(...validateSimulationCorrelation(snapshot.correlation, objects));
  if (snapshot.samplingVersion !== undefined) {
    const ids = objects.filter(o => o.kind === 'assumption').map(o => o.id).sort();
    if (snapshot.samplingVersion !== SAMPLING_VERSION || JSON.stringify(snapshot.assumptionOrder) !== JSON.stringify(ids)) {
      errors.push('仿真结果抽样版本或变量顺序不一致。');
    }
    const corr = snapshot.correlation;
    if (corr) {
      try {
        if (!corr.requestedMatrix || (corr.metric !== 'spearman' && corr.metric !== 'latent')) throw new Error('相关性来源缺失。');
        const assumptions = ids.map(id => ({id,distribution:(distributions as Record<string,DistributionDefinition>)[id]}));
        const effective = prepareCorrelation(assumptions,{ids:corr.ids,matrix:corr.requestedMatrix,
          metric:corr.metric === 'spearman' ? 'spearman' : undefined,repair:corr.repaired});
        if (!effective || effective.repaired !== corr.repaired || JSON.stringify(effective.matrix) !== JSON.stringify(corr.matrix)) {
          errors.push('仿真结果相关性矩阵与声明配置不一致。');
        }
      } catch { errors.push('仿真结果相关性配置不可复核。'); }
    }
  }
  if (snapshot.timeSeries !== undefined) errors.push(...validateSimulationTimeSeries(snapshot.timeSeries, snapshot.forecasts));
  return errors;
}

function validateExternalSequenceBinding(
  snapshot: Partial<SimulationResult> & { source?: unknown; mapping?: unknown },
  metadata: { id?: unknown; source?: unknown; oracleSource?: unknown } | undefined,
  objects: readonly ModelObject[],
  directForecastSequence = false,
): string[] {
  const errors: string[] = [];
  const source = snapshot.source;
  if (!source || typeof source !== 'object' || Array.isArray(source)) errors.push('external-sequence 仿真必须包含 Oracle source。');
  else {
    const candidate = source as Record<string, unknown>;
    if (candidate.product !== 'Oracle Crystal Ball' || !isNonBlankText(candidate.productVersion)) errors.push('Oracle external source 的 product/productVersion 无效。');
    if (!isNonBlankText(candidate.workbookSha256) || !/^[0-9a-f]{64}$/i.test(candidate.workbookSha256)) errors.push('Oracle external source 的 workbookSha256 无效。');
    if (!isNonBlankText(candidate.capturedAt) || Number.isNaN(Date.parse(candidate.capturedAt))) errors.push('Oracle external source 的 capturedAt 无效。');
  }
  if (!metadata || metadata.source !== 'oracle-cb') errors.push('external-sequence 仿真必须绑定 metadata.source=oracle-cb。');
  if (!metadata?.oracleSource || JSON.stringify(metadata.oracleSource) !== JSON.stringify(source)) errors.push('metadata.oracleSource 必须与 external-sequence 仿真的 source 完全一致。');
  const mapping = snapshot.mapping;
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) errors.push('external-sequence 仿真必须包含 mapping。');
  else {
    const map = mapping as Record<string, unknown>;
    for (const kind of ['assumptions', 'forecasts'] as const) {
      const expected = objects.filter((item) => item.kind === (kind === 'assumptions' ? 'assumption' : 'forecast'));
      const values = map[kind];
      if (!values || typeof values !== 'object' || Array.isArray(values)) { errors.push(`external-sequence mapping.${kind} 必须是对象。`); continue; }
      const entries = values as Record<string, unknown>;
      if (Object.keys(entries).length !== expected.length || expected.some((item) => typeof entries[item.id] !== 'string')) errors.push(`external-sequence mapping.${kind} 必须完整覆盖模型对象。`);
      for (const item of expected) if (entries[item.id] !== `${item.sheet}!${item.address}`) errors.push(`external-sequence mapping.${kind}.${item.id} 必须绑定 ${item.sheet}!${item.address}。`);
    }
    if (Object.keys(map).some((key) => key !== 'assumptions' && key !== 'forecasts')) errors.push('external-sequence mapping 不得包含未知字段。');
  }
  const chartContract = (snapshot as ExternalSequenceSimulation).oracleChartContract;
  const chartCompatibility = (snapshot as ExternalSequenceSimulation).chartCompatibility;
  if (chartContract !== undefined) {
    if (chartCompatibility !== undefined) errors.push('Oracle external 仿真不得同时包含 oracleChartContract 与 chartCompatibility。');
    else if (!isValidOracleChartContract(chartContract)) errors.push('Oracle external 仿真必须包含有效的 oracleChartContract。');
  } else if (!isValidOracleChartCompatibility(chartCompatibility)) {
    errors.push('无 oracleChartContract 的 external 仿真必须声明有效的 chartCompatibility=unbound 或严格 partial 图形兼容合同。');
  }
  if (directForecastSequence) errors.push(...validateExternalForecastProvenance(snapshot));
  else if (Object.prototype.hasOwnProperty.call(snapshot, 'formulaReplay')) errors.push('external-sequence 不得携带 external-forecast-sequence formulaReplay provenance。');
  return errors;
}

function isValidOracleChartCompatibility(value: unknown): value is OracleChartCompatibility {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const compatibility = value as Record<string, unknown>;
  if (compatibility.status === 'unbound') {
    return Object.keys(compatibility).length === 2 && compatibility.reason === 'oracle-chart-golden-missing';
  }
  if (compatibility.status !== 'partial' || compatibility.reason !== 'oracle-chart-endpoint-policy-unresolved'
    || (Object.keys(compatibility).length !== 6 && Object.keys(compatibility).length !== 7)
    || compatibility.sourceEvidenceId !== 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW'
    || compatibility.rendererEvidenceSha256 !== '72DAC3AC7111BB81BE3F79FFE1BDDB89E90E33A4FB1FB203B65D3B9A908F6D82') return false;
  const layout = compatibility.layout;
  if (!layout || typeof layout !== 'object' || Array.isArray(layout)) return false;
  const layoutRecord = layout as Record<string, unknown>;
  const crop = layoutRecord.nativeContentCrop;
  if (Object.keys(layoutRecord).length !== 3 || layoutRecord.version !== '1.0.0'
    || layoutRecord.layoutProfileId !== 'oracle-cb-11.1-forecast-content-841x406-v1'
    || !crop || typeof crop !== 'object' || Array.isArray(crop)) return false;
  const cropRecord = crop as Record<string, unknown>;
  if (Object.keys(cropRecord).length !== 2 || cropRecord.width !== 841 || cropRecord.height !== 406) return false;
  const display = compatibility.automaticDisplay;
  if (!display || typeof display !== 'object' || Array.isArray(display)) return false;
  const displayRecord = display as Record<string, unknown>;
  const candidates = displayRecord.includeMaximumCandidates;
  if (Object.keys(displayRecord).length !== 3
    || !Object.is(displayRecord.standardDeviations, 2.8)
    || !Array.isArray(candidates) || candidates.length !== 2
    || candidates[0] !== false || candidates[1] !== true
    || displayRecord.renderingFallback !== true) return false;
  const hasPresentation = Object.prototype.hasOwnProperty.call(compatibility, 'presentation');
  if (Object.keys(compatibility).length !== (hasPresentation ? 7 : 6)) return false;
  return !hasPresentation || isValidOracleChartPresentation(compatibility.presentation);
}

function isValidOracleChartPresentation(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const presentation = value as Record<string, unknown>;
  if (Object.keys(presentation).length !== 1 && Object.keys(presentation).length !== 2) return false;
  const certainty = presentation.certainty;
  if (!certainty || typeof certainty !== 'object' || Array.isArray(certainty)) return false;
  const certaintyRecord = certainty as Record<string, unknown>;
  if (Object.keys(certaintyRecord).length !== 4
    || (certaintyRecord.lower !== null && (typeof certaintyRecord.lower !== 'number' || !Number.isFinite(certaintyRecord.lower)))
    || (certaintyRecord.upper !== null && (typeof certaintyRecord.upper !== 'number' || !Number.isFinite(certaintyRecord.upper)))
    || (certaintyRecord.lower === null && certaintyRecord.upper === null)
    || (typeof certaintyRecord.lower === 'number' && typeof certaintyRecord.upper === 'number' && certaintyRecord.lower > certaintyRecord.upper)
    || certaintyRecord.intervalBoundary !== 'closed'
    || certaintyRecord.probabilityMethod !== 'oracle-linear-interpolated-empirical-cdf') return false;
  if (!(certaintyRecord.lower === null && Object.is(certaintyRecord.upper, 96))) return false;
  if (!Object.prototype.hasOwnProperty.call(presentation, 'contentLayout')) return Object.keys(presentation).length === 1;
  return Object.keys(presentation).length === 2 && isValidOracleContentLayout(presentation.contentLayout);
}

function isValidOracleContentLayout(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const layout = value as Record<string, unknown>;
  if (Object.keys(layout).length !== 8 || layout.certaintyFooter !== 'excluded' || layout.meanLabelDecimals !== 0
    || layout.unit !== 'hours' || layout.legend !== '预测值') return false;
  const plot = layout.plot;
  if (!plot || typeof plot !== 'object' || Array.isArray(plot)) return false;
  const plotRecord = plot as Record<string, unknown>;
  if (Object.keys(plotRecord).length !== 5
    || !Object.is(plotRecord.x, 74) || !Object.is(plotRecord.y, 60)
    || !Object.is(plotRecord.width, 703) || !Object.is(plotRecord.height, 242)
    || !Object.is(plotRecord.baseline, 302)) return false;
  const xAxisTicks = layout.xAxisTicks;
  if (!isExactAxisTicks(xAxisTicks, 57, 120, 3)) return false;
  const probabilityAxisTicks = layout.probabilityAxisTicks;
  if (!isExactAxisTicks(probabilityAxisTicks, 0, 0.05, 0.01)) return false;
  return isExactAxisTicks(layout.frequencyAxisTicks, 0, 45, 5);
}

function isExactAxisTicks(value: unknown, minimum: number, maximum: number, step: number): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ticks = value as Record<string, unknown>;
  return Object.keys(ticks).length === 3
    && Object.is(ticks.minimum, minimum)
    && Object.is(ticks.maximum, maximum)
    && Object.is(ticks.step, step);
}

function validateExternalForecastProvenance(snapshot: Partial<SimulationResult>): string[] {
  const errors: string[] = [];
  const provenance = snapshot.formulaReplay;
  if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) return ['external-forecast-sequence 必须包含 formulaReplay provenance。'];
  if (provenance.status !== 'blocked-non-bit-exact') errors.push('external-forecast-sequence formulaReplay 必须保持 blocked-non-bit-exact。');
  if (!isNonBlankText(provenance.evidenceSha256) || !/^[0-9a-f]{64}$/i.test(provenance.evidenceSha256)) errors.push('external-forecast-sequence formulaReplay evidenceSha256 无效。');
  if (!Number.isSafeInteger(provenance.replayedTrialCount) || provenance.replayedTrialCount !== snapshot.completedTrials) errors.push('external-forecast-sequence formulaReplay replayedTrialCount 必须覆盖全部试验。');
  if (!Number.isSafeInteger(provenance.exactMatchCount) || !Number.isSafeInteger(provenance.mismatchCount) || provenance.exactMatchCount + provenance.mismatchCount !== provenance.replayedTrialCount) errors.push('external-forecast-sequence formulaReplay 计数不一致。');
  if (!Number.isFinite(provenance.maxAbsoluteDifference) || provenance.maxAbsoluteDifference < 0) errors.push('external-forecast-sequence formulaReplay maxAbsoluteDifference 无效。');
  return errors;
}

function isValidOracleChartContract(value: unknown): value is OracleChartContract {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const contract = value as Record<string, unknown>;
  const display = contract.automaticDisplay;
  const crop = contract.nativeContentCrop;
  const version = contract.version;
  if ((version !== '1.0.0' && version !== '1.1.0') || !isNonBlankText(contract.sourceEvidenceId) || contract.bins !== 50) return false;
  if (contract.valueLabelFormat !== undefined && contract.valueLabelFormat !== 'auto' && contract.valueLabelFormat !== 'percentage') return false;
  if (contract.xAxisTicks !== undefined && !isValidOracleAxisTicks(contract.xAxisTicks, false)) return false;
  if (contract.frequencyAxisTicks !== undefined && !isValidOracleAxisTicks(contract.frequencyAxisTicks, true)) return false;
  const hasLayoutProfile = Object.prototype.hasOwnProperty.call(contract, 'layoutProfileId');
  if (version === '1.0.0' && hasLayoutProfile) return false;
  const layoutProfile = contract.layoutProfileId;
  if (version === '1.1.0'
    && layoutProfile !== 'oracle-cb-11.1-forecast-content-654x362-v1'
    && layoutProfile !== 'oracle-cb-11.1-forecast-content-700x385-v1'
    && layoutProfile !== 'oracle-cb-11.1-forecast-content-674x364-v1'
    && layoutProfile !== 'oracle-cb-11.1-forecast-content-708x385-v1') return false;
  if (!display || typeof display !== 'object' || Array.isArray(display) || !Object.is((display as Record<string, unknown>).standardDeviations, 2.8) || typeof (display as Record<string, unknown>).includeMaximum !== 'boolean') return false;
  if (!crop || typeof crop !== 'object' || Array.isArray(crop)) return false;
  const width = (crop as Record<string, unknown>).width;
  const height = (crop as Record<string, unknown>).height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || (width as number) < 1 || (width as number) > 10000 || (height as number) < 1 || (height as number) > 10000) return false;
  if (version === '1.1.0') {
    const expectedCropByProfile: Record<string, readonly [number, number]> = {
      'oracle-cb-11.1-forecast-content-654x362-v1': [654, 362],
      'oracle-cb-11.1-forecast-content-700x385-v1': [700, 385],
      'oracle-cb-11.1-forecast-content-674x364-v1': [674, 364],
      'oracle-cb-11.1-forecast-content-708x385-v1': [708, 385],
    };
    const expectedCrop = expectedCropByProfile[String(layoutProfile)];
    if (!expectedCrop) return false;
    if (width !== expectedCrop[0] || height !== expectedCrop[1]) return false;
  }
  return true;
}

const MAX_ORACLE_AXIS_TICK_INTERVALS = 1_000;

function isValidOracleAxisTicks(value: unknown, requireZeroMinimum: boolean): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ticks = value as Record<string, unknown>;
  const keys = Object.keys(ticks);
  if (keys.length !== 3 || keys.some((key) => key !== 'minimum' && key !== 'maximum' && key !== 'step')) return false;
  const { minimum, maximum, step } = ticks;
  if (![minimum, maximum, step].every((item) => typeof item === 'number' && Number.isFinite(item))) return false;
  if (requireZeroMinimum && minimum !== 0) return false;
  if ((maximum as number) <= (minimum as number) || (step as number) <= 0) return false;
  const intervalCount = ((maximum as number) - (minimum as number)) / (step as number);
  if (!Number.isFinite(intervalCount) || intervalCount < 1 || intervalCount > MAX_ORACLE_AXIS_TICK_INTERVALS) return false;
  const minimumStep = (minimum as number) / (step as number);
  const maximumStep = (maximum as number) / (step as number);
  const isIntegral = (item: number) => Math.abs(item - Math.round(item)) <= 1e-9 * Math.max(1, Math.abs(item));
  return isIntegral(intervalCount) && isIntegral(minimumStep) && isIntegral(maximumStep);
}

function validateSimulationSeriesCollection(value: unknown, objects: readonly ModelObject[], kind: ModelObject['kind'], completedTrials: unknown, label: string, strictDerived = false): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`仿真结果快照${label}序列必须是对象映射。`];
  const series = value as Record<string, SimulationSeries>;
  const expected = objects.filter((item) => item.kind === kind);
  const expectedIds = new Set(expected.map((item) => item.id));
  const ids = Object.keys(series);
  if (ids.length !== expectedIds.size || ids.some((id) => !expectedIds.has(id))) errors.push(`仿真结果快照${label}序列必须与模型对象完全一致。`);
  for (const object of expected) errors.push(...validateSimulationSeries(series[object.id], object, completedTrials, label, strictDerived));
  return errors;
}

function validateSimulationSeries(value: unknown, object: ModelObject, completedTrials: unknown, label: string, strictDerived = false): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`仿真结果快照${label}“${object.id}”无效。`];
  const series = value as Partial<SimulationSeries>;
  if (series.id !== object.id || series.name !== object.name || series.address !== object.address || series.unit !== object.unit) errors.push(`仿真结果快照${label}“${object.id}”元数据与模型对象不一致。`);
  if (!Array.isArray(series.values) || series.values.length !== completedTrials || series.values.some((item) => !Number.isFinite(item))) errors.push(`仿真结果快照${label}“${object.id}”试验值必须是完整的有限数值序列。`);
  if (!Array.isArray(series.trialIndexes) || series.trialIndexes.length !== completedTrials || series.trialIndexes.some((item, index) => !Number.isSafeInteger(item) || item !== index)) errors.push(`仿真结果快照${label}“${object.id}”全局试验索引必须完整且连续。`);
  errors.push(...validateSummaryStatistics(series.statistics, series.values, `仿真结果快照${label}“${object.id}”统计值`));
  errors.push(...validateHistogram(series.histogram, series.values, `仿真结果快照${label}“${object.id}”直方图`));
  if (strictDerived && Array.isArray(series.values) && series.statistics && typeof series.statistics === 'object' && !Array.isArray(series.statistics) && Array.isArray(series.histogram)) {
    if (!sameSummaryStatistics(series.statistics as SummaryStatistics, summarize(series.values))) errors.push(`external-sequence 仿真${label}“${object.id}”统计值必须与 summarize 重算结果位级一致。`);
    if (!sameHistogram(series.histogram, buildHistogram(series.values))) errors.push(`external-sequence 仿真${label}“${object.id}”直方图必须与 buildHistogram 重算结果位级一致。`);
  }
  if (series.trend !== undefined) errors.push(...validateTrend(series.trend, `仿真结果快照${label}“${object.id}”趋势`));
  return errors;
}

function validateSummaryStatistics(value: unknown, values: unknown, label: string): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(values) || values.some((item) => !Number.isFinite(item))) return [`${label}无效。`];
  const statistics = value as Partial<SummaryStatistics>;
  if (!Number.isSafeInteger(statistics.count) || statistics.count !== values.length) errors.push(`${label}的 count 与试验值数量不一致。`);
  const required = [statistics.mean, statistics.median, statistics.minimum, statistics.maximum];
  if (required.some((item) => !Number.isFinite(item)) || !statistics.percentiles || typeof statistics.percentiles !== 'object' || Array.isArray(statistics.percentiles)) errors.push(`${label}包含无效的必填统计值。`);
  const numericOptional = [statistics.mode, statistics.variance, statistics.standardDeviation, statistics.coefficientOfVariation, statistics.range, statistics.skewness, statistics.kurtosis, statistics.meanStandardError];
  if (numericOptional.some((item) => item !== undefined && !Number.isFinite(item))) errors.push(`${label}包含非有限可选统计值。`);
  const percentiles = statistics.percentiles ?? {};
  if (['p10', 'p25', 'p50', 'p75', 'p90'].some((key) => !Number.isFinite(percentiles[key]))) errors.push(`${label}缺少有限的标准分位数。`);
  if (Object.values(percentiles).some((item) => !Number.isFinite(item))) errors.push(`${label}包含非有限分位数。`);
  let minimum = Infinity; let maximum = -Infinity;
  for (const item of values as number[]) { minimum = Math.min(minimum, item); maximum = Math.max(maximum, item); }
  if (statistics.minimum !== minimum || statistics.maximum !== maximum || (Number.isFinite(statistics.median) && (statistics.median! < minimum || statistics.median! > maximum)) || (Number.isFinite(statistics.mean) && (statistics.mean! < minimum || statistics.mean! > maximum))) errors.push(`${label}与试验值范围不一致。`);
  return errors;
}

function validateHistogram(value: unknown, values: unknown, label: string): string[] {
  const errors: string[] = [];
  if (!Array.isArray(value) || !value.length || !Array.isArray(values)) return [`${label}必须是非空数组。`];
  let count = 0; let previousMaximum: number | undefined;
  for (const bin of value as HistogramBin[]) {
    if (!bin || typeof bin !== 'object' || !Number.isFinite(bin.minimum) || !Number.isFinite(bin.maximum) || bin.minimum > bin.maximum || !Number.isSafeInteger(bin.count) || bin.count < 0) { errors.push(`${label}包含无效分箱。`); continue; }
    if (previousMaximum !== undefined && bin.minimum < previousMaximum) errors.push(`${label}分箱不得重叠。`);
    previousMaximum = bin.maximum; count += bin.count;
    for (const field of ['width', 'probability', 'density', 'cumulativeCount', 'cumulativeProbability', 'reverseCumulativeCount', 'reverseCumulativeProbability'] as const) if (bin[field] !== undefined && !Number.isFinite(bin[field])) errors.push(`${label}包含非有限分箱统计值。`);
    if ((bin.probability !== undefined && (bin.probability < 0 || bin.probability > 1)) || (bin.cumulativeProbability !== undefined && (bin.cumulativeProbability < 0 || bin.cumulativeProbability > 1)) || (bin.reverseCumulativeProbability !== undefined && (bin.reverseCumulativeProbability < 0 || bin.reverseCumulativeProbability > 1))) errors.push(`${label}包含范围外概率。`);
  }
  if (count !== values.length) errors.push(`${label}计数与试验值数量不一致。`);
  return errors;
}

function validateTrend(value: unknown, label: string): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${label}无效。`];
  const trend = value as NonNullable<SimulationSeries['trend']>;
  const errors: string[] = [];
  if (!Array.isArray(trend.periods) || !trend.periods.length) errors.push(`${label}至少需要一个期间。`);
  for (const period of trend.periods ?? []) if ((!isNonBlankText(period.label) && !Number.isFinite(period.label)) || !Number.isFinite(period.p10) || !Number.isFinite(period.p50) || !Number.isFinite(period.p90) || period.p10 > period.p50 || period.p50 > period.p90) errors.push(`${label}包含无效期间。`);
  if (trend.unit !== undefined && !isNonBlankText(trend.unit)) errors.push(`${label}单位无效。`);
  return errors;
}

function validateSimulationTimeSeries(value: unknown, forecasts: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !forecasts || typeof forecasts !== 'object' || Array.isArray(forecasts)) return ['仿真结果快照时间序列无效。'];
  const errors: string[] = [];
  for (const [id, trend] of Object.entries(value as Record<string, unknown>)) {
    if (!(forecasts as Record<string, unknown>)[id]) errors.push(`仿真结果快照时间序列“${id}”未对应预测序列。`);
    errors.push(...validateTrend(trend, `仿真结果快照时间序列“${id}”`));
  }
  return errors;
}

function validateSimulationCorrelation(value: unknown, objects: readonly ModelObject[]): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['仿真结果快照相关性矩阵无效。'];
  const correlation = value as NonNullable<SimulationResult['correlation']>;
  const expectedIds = new Set(objects.filter((item) => item.kind === 'assumption').map((item) => item.id));
  if (!Array.isArray(correlation.ids) || !correlation.ids.length || new Set(correlation.ids).size !== correlation.ids.length || correlation.ids.some((id) => !expectedIds.has(id))) errors.push('仿真结果快照相关性标识无效。');
  if (!Array.isArray(correlation.matrix) || correlation.matrix.length !== correlation.ids?.length || typeof correlation.repaired !== 'boolean') errors.push('仿真结果快照相关性矩阵结构无效。');
  else for (let row = 0; row < correlation.matrix.length; row += 1) for (let column = 0; column < correlation.matrix.length; column += 1) {
    const item = correlation.matrix[row]?.[column];
    if (!Number.isFinite(item) || item < -1 || item > 1 || correlation.matrix[row]?.length !== correlation.matrix.length || (row === column && item !== 1) || (correlation.matrix[column]?.[row] !== item)) errors.push('仿真结果快照相关性矩阵必须为有限、对称且对角为 1 的方阵。');
  }
  return errors;
}

function cloneCompletedScenarioSnapshot(
  analysis: ScenarioAnalysisResult,
  source: SimulationResult | undefined,
  workbook: WorkbookModel,
  objects: readonly ModelObject[],
  distributions: Record<string, DistributionDefinition>,
  engineVersion: string,
  sourceWorkbook?: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[] },
): OpenModelScenarioResult {
  if (!source) throw new Error('情景结果快照缺少来源仿真结果，无法确认运行谱系和共同试验映射。');
  const sourceErrors = validateSimulationSnapshot(source, { id: workbook.id, name: workbook.name }, { engineVersion }, objects, distributions, {
    sheets: sourceWorkbook?.sheets ?? workbook.sheets,
    activeSheet: sourceWorkbook?.activeSheet ?? workbook.activeSheet,
    sheetCells: sourceWorkbook?.sheetCells ?? workbook.sheetCells ?? { [workbook.activeSheet]: workbook.cells },
    definedNames: sourceWorkbook?.definedNames ?? workbook.definedNames ?? [],
  });
  if (sourceErrors.length) throw new Error(`情景结果快照来源仿真不能保存：${sourceErrors.join('\n')}`);
  const candidate = analysis as ScenarioAnalysisResult & Partial<OpenModelScenarioResult>;
  const lineageErrors: string[] = [];
  if (candidate.sourceRunId !== undefined && candidate.sourceRunId !== source.runId) lineageErrors.push('情景结果快照 sourceRunId 与来源仿真不一致。');
  if (candidate.modelHash !== undefined && candidate.modelHash !== source.modelHash) lineageErrors.push('情景结果快照 modelHash 与来源仿真不一致。');
  if (candidate.resultVersion !== undefined && candidate.resultVersion !== source.resultVersion) lineageErrors.push('情景结果快照 resultVersion 与来源仿真不一致。');
  if (candidate.runConfiguration !== undefined && (!source.runConfiguration || !sameRunConfiguration(candidate.runConfiguration, source.runConfiguration))) lineageErrors.push('情景结果快照 runConfiguration 与来源仿真不一致。');
  if (lineageErrors.length) throw new Error(`情景结果快照不能保存：${lineageErrors.join('\n')}`);
  const snapshot = {
    ...analysis,
    sourceRunId: source.runId,
    modelHash: source.modelHash,
    resultVersion: source.resultVersion,
    runConfiguration: structuredClone(source.runConfiguration),
  } as OpenModelScenarioResult;
  const errors = [
    ...validateScenarioSnapshot(snapshot, { id: workbook.id, name: workbook.name }, { engineVersion }, objects),
    ...validateScenarioSnapshotAgainstSimulation(snapshot, source),
  ];
  if (errors.length) throw new Error(`情景结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(snapshot);
}

function validateScenarioSnapshot(
  value: unknown,
  metadata: { id?: unknown; name?: unknown } | undefined,
  runtime: { engineVersion?: unknown } | undefined,
  objects: readonly ModelObject[],
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['results.scenario 必须是对象。'];
  if (!isJsonSafeFinite(value)) errors.push('情景结果快照必须仅包含有限的 JSON 安全值。');
  const snapshot = value as Partial<OpenModelScenarioResult>;
  if (!isNonBlankText(snapshot.sourceRunId) || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(snapshot.sourceRunId ?? '')) errors.push('情景结果快照 sourceRunId 格式无效。');
  if (!isNonBlankText(snapshot.modelHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(snapshot.modelHash ?? '')) errors.push('情景结果快照 modelHash 格式无效。');
  if (snapshot.resultVersion !== SIMULATION_RESULT_VERSION) errors.push(`情景结果快照 resultVersion 必须为 ${SIMULATION_RESULT_VERSION}。`);
  if (!isValidRunConfiguration(snapshot.runConfiguration)) errors.push('情景结果快照 runConfiguration 无效。');
  const totalTrials = typeof snapshot.totalTrials === 'number' ? snapshot.totalTrials : -1;
  const matchedTrials = typeof snapshot.matchedTrials === 'number' ? snapshot.matchedTrials : -1;
  if (!snapshot.definition || typeof snapshot.definition !== 'object' || Array.isArray(snapshot.definition)) {
    errors.push('情景结果快照缺少有效定义。');
  } else {
    errors.push(...validateScenarioDefinitionSnapshot(snapshot.definition, objects));
  }
  const targetObject = snapshot.definition && typeof snapshot.definition === 'object' && !Array.isArray(snapshot.definition)
    ? objects.find((item) => item.kind === 'forecast' && item.id === (snapshot.definition as Partial<OpenModelScenarioResult['definition']>).targetForecastId)
    : undefined;
  if (snapshot.forecast === undefined || !snapshot.forecast || typeof snapshot.forecast !== 'object' || Array.isArray(snapshot.forecast)) {
    errors.push('情景结果快照缺少目标预测结果。');
  } else {
    const forecast = snapshot.forecast;
    if (!isNonBlankText(forecast.id) || !isNonBlankText(forecast.name) || forecast.id !== snapshot.definition?.targetForecastId || !targetObject || forecast.name !== targetObject.name) errors.push('情景结果快照目标预测与来源模型对象不一致。');
    if (!Array.isArray(forecast.values) || !forecast.values.length || forecast.values.some((item) => !Number.isFinite(item))) errors.push('情景结果快照目标值必须是非空有限数值序列。');
    if (Array.isArray(forecast.values) && Number.isSafeInteger(matchedTrials) && forecast.values.length !== matchedTrials) errors.push('情景结果快照目标值数量必须与 matchedTrials 一致。');
    const statisticErrors = validateSummaryStatistics(forecast.statistics, forecast.values, '情景结果快照目标统计值');
    errors.push(...statisticErrors);
    if (!statisticErrors.length && Array.isArray(forecast.values) && forecast.values.length && forecast.statistics && isValidRunConfiguration(snapshot.runConfiguration)) {
      const expectedStatistics = summarize(forecast.values);
      if (snapshot.runConfiguration.percentileDirection === 'above') {
        const sorted = [...forecast.values].sort((left, right) => left - right);
        expectedStatistics.percentiles = {
          p10: percentileForDirection(sorted, 0.1, 'above'),
          p25: percentileForDirection(sorted, 0.25, 'above'),
          p50: percentileForDirection(sorted, 0.5, 'above'),
          p75: percentileForDirection(sorted, 0.75, 'above'),
          p90: percentileForDirection(sorted, 0.9, 'above'),
        };
      }
      if (!sameSummaryStatistics(expectedStatistics, forecast.statistics)) errors.push('情景结果快照目标统计值与目标值序列不一致。');
    }
  }
  if (!Number.isSafeInteger(totalTrials) || totalTrials < 1) errors.push('情景结果快照 totalTrials 必须是正安全整数。');
  if (isValidRunConfiguration(snapshot.runConfiguration) && snapshot.runConfiguration.requestedTrials !== totalTrials) errors.push('情景结果快照 totalTrials 必须与来源运行配置 requestedTrials 一致。');
  if (!Number.isSafeInteger(matchedTrials) || matchedTrials < 1 || matchedTrials > totalTrials) errors.push('情景结果快照 matchedTrials 必须是正整数且不超过 totalTrials；零匹配结果不得保存。');
  if (!Number.isFinite(snapshot.probability) || snapshot.probability! < 0 || snapshot.probability! > 1 || snapshot.probability !== (totalTrials > 0 ? matchedTrials / totalTrials : Number.NaN)) errors.push('情景结果快照 probability 与匹配数和完整分母不一致。');
  if (snapshot.matchingTrialIndexesAreGlobal !== true) errors.push('情景结果快照必须提供真实全局试验索引映射。');
  const indexes = Array.isArray(snapshot.matchingTrialIndexes) ? snapshot.matchingTrialIndexes : [];
  const pairs = Array.isArray(snapshot.matchingTrialPairs) ? snapshot.matchingTrialPairs : [];
  if (indexes.length !== matchedTrials || pairs.length !== matchedTrials) errors.push('情景结果快照匹配索引/配对数量必须与 matchedTrials 一致。');
  let previousRetained = -1;
  let previousGlobal = -1;
  for (let position = 0; position < pairs.length; position += 1) {
    const pair = pairs[position];
    const retained = pair && typeof pair === 'object' ? pair.retainedPosition : undefined;
    const global = pair && typeof pair === 'object' ? pair.globalTrialIndex : undefined;
    const retainedValue = typeof retained === 'number' ? retained : -1;
    const globalValue = typeof global === 'number' ? global : -1;
    if (!Number.isSafeInteger(retained) || retainedValue < 0 || retainedValue >= totalTrials || retainedValue <= previousRetained
      || !Number.isSafeInteger(global) || globalValue < 0 || globalValue >= totalTrials || globalValue <= previousGlobal || retainedValue !== globalValue || globalValue !== indexes[position]) {
      errors.push('情景结果快照 matchingTrialPairs 必须按保留位置和全局试验号严格递增且一一对应。');
      break;
    }
    previousRetained = retainedValue;
    previousGlobal = globalValue;
  }
  if (indexes.some((index) => !Number.isSafeInteger(index) || index < 0 || index >= totalTrials)) errors.push('情景结果快照 matchingTrialIndexes 超出完整试验范围。');
  return errors;
}

function validateScenarioDefinitionSnapshot(value: unknown, objects: readonly ModelObject[]): string[] {
  const errors: string[] = [];
  const definition = value as Partial<ScenarioAnalysisResult['definition']>;
  if (!isNonBlankText(definition.id) || !isNonBlankText(definition.name) || !isNonBlankText(definition.targetForecastId)) errors.push('情景结果快照定义标识、名称和目标预测不能为空。');
  const targetMatches = objects.filter((item) => item.kind === 'forecast' && item.id === definition.targetForecastId);
  if (targetMatches.length !== 1) errors.push('情景结果快照定义目标预测必须唯一对应来源模型对象。');
  if (!Array.isArray(definition.conditions) || definition.conditions.length < 1) {
    errors.push('情景结果快照定义至少需要一个条件。');
    return errors;
  }
  const keys = new Set<string>();
  for (const condition of definition.conditions) {
    if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
      errors.push('情景结果快照条件必须是对象。');
      continue;
    }
    const candidate = condition as Partial<ScenarioCondition>;
    if (!isNonBlankText(candidate.seriesId)) errors.push('情景结果快照条件序列标识不能为空。');
    if (!isScenarioOperator(candidate.operator)) errors.push('情景结果快照条件运算符无效。');
    const seriesMatches = objects.filter((item) => item.id === candidate.seriesId && (item.kind === 'assumption' || item.kind === 'forecast'));
    if (seriesMatches.length !== 1) errors.push(`情景结果快照条件序列“${String(candidate.seriesId)}”必须唯一对应来源模型对象。`);
    if (!Number.isFinite(candidate.value)) errors.push('情景结果快照条件下限必须是有限数值。');
    if (candidate.operator === 'between' && (!Number.isFinite(candidate.upperValue) || candidate.upperValue! < candidate.value!)) errors.push('情景结果快照区间条件上限必须不小于下限。');
    if (candidate.operator !== 'between' && candidate.upperValue !== undefined) errors.push('非区间情景条件不得携带上限。');
    const key = `${candidate.seriesId}\u0000${candidate.operator}\u0000${candidate.value}\u0000${candidate.upperValue ?? ''}`;
    if (keys.has(key)) errors.push('情景结果快照条件不能重复。');
    keys.add(key);
  }
  return errors;
}

function validateScenarioSnapshotAgainstSimulation(snapshot: OpenModelScenarioResult, source: SimulationResult): string[] {
  const errors: string[] = [];
  if (snapshot.sourceRunId !== source.runId || snapshot.modelHash !== source.modelHash || snapshot.resultVersion !== source.resultVersion) errors.push('情景结果快照来源运行标识、模型哈希或结果版本与仿真不一致。');
  if (!source.runConfiguration || !sameRunConfiguration(snapshot.runConfiguration, source.runConfiguration)) errors.push('情景结果快照 runConfiguration 与仿真不一致。');
  if (snapshot.totalTrials !== source.completedTrials || source.completedTrials !== source.requestedTrials || source.calculationErrors !== 0) errors.push('情景结果快照必须绑定完整零错误的仿真分母。');
  if (!snapshot.definition || typeof snapshot.definition !== 'object' || Array.isArray(snapshot.definition)
    || !snapshot.forecast || typeof snapshot.forecast !== 'object' || Array.isArray(snapshot.forecast)) {
    return [...errors, '情景结果快照定义或目标预测结构无效，无法由来源仿真重算。'];
  }
  const snapshotStatistics = snapshot.forecast.statistics;
  if (!snapshotStatistics || typeof snapshotStatistics !== 'object' || Array.isArray(snapshotStatistics)
    || !snapshotStatistics.percentiles || typeof snapshotStatistics.percentiles !== 'object' || Array.isArray(snapshotStatistics.percentiles)) {
    return [...errors, '情景结果快照目标统计结构无效，无法由来源仿真重算。'];
  }
  const target = source.forecasts[snapshot.definition.targetForecastId];
  if (!target || target.id !== snapshot.forecast.id || target.name !== snapshot.forecast.name) errors.push('情景结果快照目标预测与来源仿真不一致。');
  let expected: ScenarioAnalysisResult;
  try {
    expected = analyzeScenario(source, snapshot.definition);
  } catch (error) {
    errors.push(`情景结果快照条件无法由来源仿真重算：${error instanceof Error ? error.message : '未知错误。'}`);
    return errors;
  }
  if (expected.matchedTrials !== snapshot.matchedTrials || expected.probability !== snapshot.probability || expected.matchingTrialIndexesAreGlobal !== snapshot.matchingTrialIndexesAreGlobal) errors.push('情景结果快照匹配数量、概率或全局映射标记与来源仿真重算结果不一致。');
  if (!sameNumberArray(expected.matchingTrialIndexes, snapshot.matchingTrialIndexes) || !sameScenarioPairs(expected.matchingTrialPairs, snapshot.matchingTrialPairs) || !sameNumberArray(expected.forecast.values, snapshot.forecast.values)) errors.push('情景结果快照匹配试验、配对或目标值与来源仿真重算结果不一致。');
  if (!sameSummaryStatistics(expected.forecast.statistics, snapshot.forecast.statistics)) errors.push('情景结果快照目标统计值与来源仿真重算结果不一致。');
  return errors;
}

function isScenarioOperator(value: unknown): value is ScenarioOperator {
  return value === 'greater-than' || value === 'greater-than-or-equal' || value === 'less-than' || value === 'less-than-or-equal' || value === 'equal' || value === 'between';
}

function sameNumberArray(left: readonly number[], right: readonly number[]): boolean {
  return Array.isArray(right) && left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameScenarioPairs(left: readonly { retainedPosition: number; globalTrialIndex: number | null }[], right: readonly { retainedPosition: number; globalTrialIndex: number | null }[]): boolean {
  return Array.isArray(right) && left.length === right.length && left.every((pair, index) => pair.retainedPosition === right[index]?.retainedPosition && pair.globalTrialIndex === right[index]?.globalTrialIndex);
}

function sameSummaryStatistics(left: SummaryStatistics, right: SummaryStatistics): boolean {
  const fields: Array<keyof SummaryStatistics> = ['count', 'mean', 'median', 'mode', 'variance', 'standardDeviation', 'coefficientOfVariation', 'range', 'skewness', 'kurtosis', 'meanStandardError', 'minimum', 'maximum'];
  return fields.every((field) => left[field] === right[field])
    && Object.keys(left.percentiles).length === Object.keys(right.percentiles).length
    && Object.entries(left.percentiles).every(([key, value]) => right.percentiles[key] === value);
}

function cloneCompletedPredictorSnapshot(
  result: PredictorResult,
  workbook: WorkbookModel,
  objects: readonly ModelObject[],
  sheetCells: SheetCellMap,
  engineVersion: string,
): PredictorResult {
  const errors = validatePredictorSnapshot(result, { id: workbook.id, name: workbook.name }, { engineVersion }, objects, sheetCells);
  if (errors.length) throw new Error(`预测结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(result);
}

function validatePredictorSnapshot(
  value: unknown,
  metadata: { id?: unknown; name?: unknown } | undefined,
  runtime: { engineVersion?: unknown } | undefined,
  objects: readonly ModelObject[],
  sheetCells: SheetCellMap | undefined,
): string[] {
  const errors: string[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['results.predictor 必须是对象。'];
  if (!isJsonSafeFinite(value)) errors.push('预测结果快照必须仅包含有限的 JSON 安全值。');
  const result = value as Partial<PredictorResult>;
  if (!isNonBlankText(result.runId) || !/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(result.runId ?? '')) errors.push('预测结果快照 runId 格式无效。');
  if (!isNonBlankText(result.modelHash) || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash ?? '')) errors.push('预测结果快照 modelHash 格式无效。');
  if (result.resultVersion !== '1.0.0') errors.push('预测结果快照 resultVersion 必须为 1.0.0。');
  if (result.engineVersion !== runtime?.engineVersion) errors.push('预测结果快照 engineVersion 必须与文档 runtime 一致。');
  if (result.engineVersion !== ENGINE_VERSION) errors.push(`预测结果快照 engineVersion 必须为 ${ENGINE_VERSION}。`);
  if (!isNonBlankText(result.createdAt) || Number.isNaN(Date.parse(result.createdAt ?? ''))) errors.push('预测结果快照 createdAt 必须是有效 ISO 时间戳。');
  if (!result.definition || typeof result.definition !== 'object' || Array.isArray(result.definition)) errors.push('预测结果快照缺少有效定义。');
  if (!result.source || typeof result.source !== 'object' || Array.isArray(result.source)) errors.push('预测结果快照缺少有效来源。');
  if (result.definition && result.source && typeof result.definition === 'object' && typeof result.source === 'object') {
    errors.push(...validatePredictorSource(result.source, result.definition, metadata, objects, sheetCells));
  }
  if (result.selectedMethod === 'multiple-linear-regression') errors.push(...validateRegressionPredictorStructure(result));
  else errors.push(...validateTimeSeriesPredictorStructure(result));
  if (!errors.length) {
    try {
      const recomputed = recomputePredictorResult(result);
      if (recomputed.modelHash !== result.modelHash) errors.push('预测结果快照 modelHash 与定义不一致。');
      errors.push(...comparePredictorResult(result, recomputed));
    } catch (error) {
      errors.push(`预测结果快照无法由定义重算：${error instanceof Error ? error.message : '未知错误。'}`);
    }
  }
  return errors;
}

function validatePredictorSource(
  sourceValue: unknown,
  definitionValue: unknown,
  metadata: { id?: unknown } | undefined,
  objects: readonly ModelObject[],
  sheetCells: SheetCellMap | undefined,
): string[] {
  const errors: string[] = [];
  if (!sourceValue || typeof sourceValue !== 'object' || Array.isArray(sourceValue)) return ['预测结果快照来源必须是对象。'];
  const source = sourceValue as NonNullable<TimeSeriesResult['source']>;
  if (source.workbookId !== metadata?.id) errors.push('预测结果快照来源 workbookId 必须与文档 metadata.id 一致。');
  if (!isNonBlankText(source.sheet) || !isNonBlankText(source.range) || !isNonBlankText(source.seriesId)) errors.push('预测结果快照来源必须包含 workbook、sheet、range 和 series 标识。');
  // Predictor ranges may come from independent Excel data rather than a
  // simulation model object; seriesId identifies that source series and is
  // bound by the source/definition/range checks below instead.
  if (source.unit !== undefined && !isNonBlankText(source.unit)) errors.push('预测结果快照来源 unit 无效。');
  if (source.periodLabels !== undefined && (!Array.isArray(source.periodLabels) || source.periodLabels.some((label) => !isNonBlankText(label)))) errors.push('预测结果快照来源 periodLabels 必须是非空文本数组。');
  const definition = definitionValue as Partial<TimeSeriesResult['definition'] & MultipleLinearRegressionResult['definition']>;
  const definitionSource = definition.source;
  if (!definitionSource) errors.push('预测结果快照 definition.source 与结果 source 不一致。');
  else if (JSON.stringify(definitionSource) !== JSON.stringify(source)) {
    errors.push('预测结果快照 definition.source 与结果 source 不一致。');
    if (definitionSource.seriesId !== source.seriesId) errors.push('预测结果快照来源 seriesId 必须对应模型对象或独立来源序列定义。');
  }
  const parsed = parseCellRange(source.range ?? '');
  if (!parsed || parsed.sheet !== source.sheet || !sheetCells?.[parsed.sheet]) {
    errors.push('预测结果快照来源 range 必须是文档工作表中的有效区域。');
    return errors;
  }
  if (source.periodLabels !== undefined) {
    const labels = source.periodLabels;
    const expectedRows = isMultipleLinearRegressionDefinition(definition) ? parsed.endRow - parsed.startRow : parsed.endRow - parsed.startRow + 1;
    if (labels.length !== expectedRows) errors.push('预测结果快照来源 periodLabels 与工作表观测行数不一致。');
  }
  if (isMultipleLinearRegressionDefinition(definition)) {
    errors.push(...validateRegressionSourceRange(sheetCells, parsed, definition));
  } else if (isTimeSeriesDefinition(definition)) {
    const values = readSingleNumericColumn(sheetCells, parsed);
    if (!values || !sameNumberArray(values, definition.values)) errors.push('预测结果快照来源 range 与时间序列定义观测值不一致。');
  }
  return errors;
}

function validateTimeSeriesPredictorStructure(result: Partial<PredictorResult>): string[] {
  const errors: string[] = [];
  if (!result.definition || !isTimeSeriesDefinition(result.definition)) return ['预测结果快照时间序列定义无效。'];
  const definition = result.definition;
  if (definition.holtParameters !== undefined) {
    if (definition.method !== 'holt') errors.push('预测结果快照固定 Holt 参数只能用于显式 Holt 方法；auto 不得携带固定参数。');
    else if (!Number.isFinite(definition.holtParameters.alpha) || !Number.isFinite(definition.holtParameters.beta)
      || definition.holtParameters.alpha < 0 || definition.holtParameters.alpha > 1
      || definition.holtParameters.beta < 0 || definition.holtParameters.beta > 1) errors.push('预测结果快照固定 Holt 参数 alpha/beta 必须是 0 到 1 之间的有限数值。');
  }
  if (!Array.isArray(definition.values) || definition.values.length < 3 || definition.values.some((value) => !Number.isFinite(value))) errors.push('预测结果快照历史观测必须至少包含 3 个有限数值。');
  if (!Number.isSafeInteger(definition.horizon) || definition.horizon < 1 || definition.horizon > 1000) errors.push('预测结果快照 horizon 无效。');
  if (!isNonBlankText(definition.id) || !isNonBlankText(definition.name)) errors.push('预测结果快照时间序列定义标识和名称不能为空。');
  if (!Number.isFinite(result.confidenceLevel) || (result.confidenceLevel ?? 0) <= 0 || (result.confidenceLevel ?? 1) >= 1 || result.confidenceLevel !== (definition.confidenceLevel ?? 0.95)) errors.push('预测结果快照置信水平与定义不一致。');
  if (!isNonBlankText(result.selectedMethod) || !['naive', 'moving-average', 'linear-trend', 'holt', 'seasonal-naive', 'arima', 'seasonal-arima', 'single-exponential', 'double-moving-average', 'holt-winters-additive', 'holt-winters-multiplicative', 'damped-trend'].includes(result.selectedMethod)) errors.push('预测结果快照 selectedMethod 无效。');
  if (!Array.isArray(result.fittedValues) || result.fittedValues.length !== definition.values.length || result.fittedValues.some((value) => !Number.isFinite(value))) errors.push('预测结果快照 fittedValues 长度或数值无效。');
  if (!Array.isArray(result.residuals) || result.residuals.length !== definition.values.length || result.residuals.some((value) => !Number.isFinite(value))) errors.push('预测结果快照 residuals 长度或数值无效。');
  errors.push(...validatePredictorMetrics(result.metrics, definition.values.length, true));
  errors.push(...validatePredictorForecastPoints(result.forecasts, definition.values.length, definition.horizon));
  if (typeof result.seasonalDetected !== 'boolean') errors.push('预测结果快照 seasonalDetected 必须是布尔值。');
  const holtModel = (result as Partial<TimeSeriesResult>).holtModel;
  if (result.selectedMethod !== 'holt') {
    if (holtModel !== undefined) errors.push('预测结果快照非 Holt 结果不得携带 holtModel。');
  } else if (!isValidHoltModel(holtModel)) {
    errors.push('预测结果快照 Holt 结果必须包含有效的 alpha、beta、parameterSource 和 estimation。');
  } else {
    const fixed = definition.holtParameters;
    if ((fixed !== undefined) !== (holtModel.parameterSource === 'fixed')) errors.push('预测结果快照 Holt parameterSource 与定义中的固定参数不一致。');
    if (fixed !== undefined && (holtModel.alpha !== fixed.alpha || holtModel.beta !== fixed.beta || holtModel.estimation !== 'fixed-parameters')) errors.push('预测结果快照 Holt 固定参数诊断与定义不一致。');
    if (fixed === undefined && holtModel.estimation !== 'least-squares') errors.push('预测结果快照 Holt 自主估计必须标记 estimation=least-squares。');
  }
  return errors;
}

function isValidHoltModel(value: unknown): value is HoltModelDiagnostics {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const model = value as Partial<HoltModelDiagnostics>;
  return Number.isFinite(model.alpha) && Number.isFinite(model.beta)
    && (model.alpha ?? -1) >= 0 && (model.alpha ?? 2) <= 1
    && (model.beta ?? -1) >= 0 && (model.beta ?? 2) <= 1
    && (model.parameterSource === 'fixed' || model.parameterSource === 'estimated')
    && (model.estimation === 'fixed-parameters' || model.estimation === 'least-squares');
}

function validateRegressionPredictorStructure(result: Partial<PredictorResult>): string[] {
  const errors: string[] = [];
  if (!result.definition || !isMultipleLinearRegressionDefinition(result.definition)) return ['预测结果快照多元回归定义无效。'];
  const regression = result as Partial<MultipleLinearRegressionResult>;
  const definition = result.definition;
  const observationCount = definition.dependent.values.length;
  const parameterCount = definition.predictors.length + (definition.includeIntercept === false ? 0 : 1);
  if (!isNonBlankText(definition.id) || !isNonBlankText(definition.name)) errors.push('预测结果快照回归定义标识和名称不能为空。');
  if (!Number.isSafeInteger(definition.horizon) || definition.horizon < 1 || definition.horizon > 1000) errors.push('预测结果快照 horizon 无效。');
  if (observationCount <= parameterCount) errors.push('预测结果快照回归观测数必须大于参数数量。');
  if (definition.dependent.values.some((value) => !Number.isFinite(value))) errors.push('预测结果快照因变量必须全部为有限数值。');
  const ids = new Set<string>();
  for (const predictor of definition.predictors) {
    if (!isNonBlankText(predictor.id) || !isNonBlankText(predictor.name) || ids.has(predictor.id)) errors.push('预测结果快照自变量标识/名称无效或重复。');
    ids.add(predictor.id);
    if (predictor.values.length !== observationCount || predictor.values.some((value) => !Number.isFinite(value))) errors.push(`预测结果快照自变量“${predictor.id}”观测值无效。`);
    if (predictor.futureValues !== undefined && (predictor.futureValues.length !== definition.horizon || predictor.futureValues.some((value) => !Number.isFinite(value)))) errors.push(`预测结果快照自变量“${predictor.id}”未来值无效。`);
  }
  if (!Number.isFinite(result.confidenceLevel) || (result.confidenceLevel ?? 0) <= 0 || (result.confidenceLevel ?? 1) >= 1 || result.confidenceLevel !== (definition.confidenceLevel ?? 0.95)) errors.push('预测结果快照回归置信水平与定义不一致。');
  if (!Array.isArray(regression.coefficients) || regression.coefficients.length !== parameterCount) errors.push('预测结果快照回归系数数量无效。');
  else for (const coefficient of regression.coefficients) {
    if (!isNonBlankText(coefficient.predictorId) || !isNonBlankText(coefficient.predictorName) || !Number.isFinite(coefficient.value) || !Number.isFinite(coefficient.standardError)) errors.push('预测结果快照回归系数包含无效值。');
    if (!Number.isFinite(coefficient.tStatistic)) errors.push('预测结果快照回归 tStatistic 为非有限值（可能是完美拟合），无法保存 JSON 安全快照。');
  }
  if (!Array.isArray(result.fittedValues) || result.fittedValues.length !== observationCount || result.fittedValues.some((value) => !Number.isFinite(value))) errors.push('预测结果快照回归 fittedValues 长度或数值无效。');
  if (!Array.isArray(result.residuals) || result.residuals.length !== observationCount || result.residuals.some((value) => !Number.isFinite(value))) errors.push('预测结果快照回归 residuals 长度或数值无效。');
  errors.push(...validatePredictorMetrics(result.metrics, observationCount, false));
  for (const field of ['rSquared', 'adjustedRSquared', 'residualStandardError'] as const) if (!Number.isFinite(regression[field])) errors.push(`预测结果快照 ${field} 必须是有限数值。`);
  if (!Number.isSafeInteger(regression.degreesOfFreedom) || (regression.degreesOfFreedom ?? 0) < 1) errors.push('预测结果快照 degreesOfFreedom 无效。');
  errors.push(...validatePredictorForecastPoints(result.forecasts, observationCount, definition.horizon));
  if (!regression.predictorForecasts || typeof regression.predictorForecasts !== 'object' || Array.isArray(regression.predictorForecasts)) errors.push('预测结果快照 predictorForecasts 无效。');
  else for (const predictor of definition.predictors) errors.push(...validatePredictorForecastPoints(regression.predictorForecasts[predictor.id], observationCount, definition.horizon, `自变量“${predictor.id}”`));
  if (!regression.predictorMethods || typeof regression.predictorMethods !== 'object' || Array.isArray(regression.predictorMethods)) errors.push('预测结果快照 predictorMethods 无效。');
  else for (const predictor of definition.predictors) {
    const method = regression.predictorMethods[predictor.id];
    if (!method || (method.source !== 'provided' && method.source !== 'forecast') || (method.source === 'forecast' && !isNonBlankText(method.selectedMethod))) errors.push(`预测结果快照自变量“${predictor.id}”预测方法无效。`);
  }
  if (result.seasonalDetected !== false) errors.push('预测结果快照回归 seasonalDetected 必须为 false。');
  return errors;
}

function validatePredictorMetrics(value: unknown, observations: number, skipFirst: boolean): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['预测结果快照 metrics 无效。'];
  const metrics = value as Partial<{ mae: number; rmse: number; mape: number; observations: number }>;
  const observationsValid = skipFirst
    ? typeof metrics.observations === 'number' && metrics.observations >= 1 && metrics.observations <= observations
    : metrics.observations === observations;
  return !Number.isFinite(metrics.mae) || !Number.isFinite(metrics.rmse) || !Number.isFinite(metrics.mape) || !Number.isSafeInteger(metrics.observations) || !observationsValid
    ? ['预测结果快照 metrics 与观测数量不一致。']
    : [];
}

function validatePredictorForecastPoints(value: unknown, observationCount: number, horizon: number, label = '预测'): string[] {
  if (!Array.isArray(value) || value.length !== horizon) return [`预测结果快照${label}期间数量无效。`];
  const errors: string[] = [];
  for (const [index, point] of value.entries()) {
    if (!point || typeof point !== 'object' || !Number.isSafeInteger(point.period) || point.period !== observationCount + index + 1 || !Number.isFinite(point.value) || !Number.isFinite(point.lower) || !Number.isFinite(point.upper) || point.lower > point.value || point.value > point.upper) errors.push(`预测结果快照${label}期间或区间无效。`);
  }
  return errors;
}

function validateRegressionSourceRange(sheetCells: SheetCellMap, parsed: NonNullable<ReturnType<typeof parseCellRange>>, definition: MultipleLinearRegressionResult['definition']): string[] {
  if (parsed.startRow === parsed.endRow) return ['预测结果快照回归来源区域缺少观测行。'];
  const columns = readSourceColumns(sheetCells, parsed);
  const errors: string[] = [];
  const dependent = findSourceColumn(columns, definition.dependent.id, definition.dependent.name);
  if (!dependent || !sameNumberArray(dependent.values, definition.dependent.values)) errors.push('预测结果快照回归来源区域与因变量观测值不一致。');
  for (const predictor of definition.predictors) {
    const column = findSourceColumn(columns, predictor.id, predictor.name);
    if (!column || !sameNumberArray(column.values, predictor.values)) errors.push(`预测结果快照回归来源区域与自变量“${predictor.id}”观测值不一致。`);
  }
  return errors;
}

function readSingleNumericColumn(sheetCells: SheetCellMap, parsed: NonNullable<ReturnType<typeof parseCellRange>>): number[] | undefined {
  if (parsed.startColumn !== parsed.endColumn) return undefined;
  const cells = sheetCells[parsed.sheet] ?? {};
  const column = excelColumnName(parsed.startColumn);
  const values: number[] = [];
  for (let row = parsed.startRow; row <= parsed.endRow; row += 1) {
    const value = cells[`${column}${row}`]?.value;
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    values.push(value);
  }
  return values;
}

function readSourceColumns(sheetCells: SheetCellMap, parsed: NonNullable<ReturnType<typeof parseCellRange>>) {
  const cells = sheetCells[parsed.sheet] ?? {};
  return Array.from({ length: parsed.endColumn - parsed.startColumn + 1 }, (_, offset) => {
    const columnNumber = parsed.startColumn + offset;
    const column = excelColumnName(columnNumber);
    const header = String(cells[`${column}${parsed.startRow}`]?.value ?? '').trim();
    const values: number[] = [];
    for (let row = parsed.startRow + 1; row <= parsed.endRow; row += 1) {
      const value = cells[`${column}${row}`]?.value;
      if (typeof value !== 'number' || !Number.isFinite(value)) return { column, header, values: [] as number[], valid: false };
      values.push(value);
    }
    return { column, header, values, valid: true };
  });
}

function findSourceColumn(columns: ReturnType<typeof readSourceColumns>, id: string, name: string) {
  return columns.find((column) => column.valid && (column.column === id || column.header === id || column.header === name));
}

function recomputePredictorResult(result: Partial<PredictorResult>): PredictorResult {
  if (result.selectedMethod === 'multiple-linear-regression' && isMultipleLinearRegressionDefinition(result.definition)) return forecastMultipleLinearRegression(result.definition);
  if (isTimeSeriesDefinition(result.definition)) return forecastTimeSeries(result.definition);
  throw new Error('预测结果快照定义类型无法识别。');
}

function comparePredictorResult(actual: Partial<PredictorResult>, expected: PredictorResult): string[] {
  const errors: string[] = [];
  if (actual.selectedMethod !== expected.selectedMethod || JSON.stringify(actual.definition) !== JSON.stringify(expected.definition) || JSON.stringify(actual.source) !== JSON.stringify(expected.source) || actual.seriesId !== expected.seriesId || actual.confidenceLevel !== expected.confidenceLevel || actual.seasonalDetected !== expected.seasonalDetected) errors.push('预测结果快照定义、来源或主结果字段与重算结果不一致。');
  if (JSON.stringify((actual as Partial<TimeSeriesResult>).holtModel) !== JSON.stringify((expected as Partial<TimeSeriesResult>).holtModel)) errors.push('预测结果快照 Holt 参数诊断与重算结果不一致。');
  if (!sameNumberArray(actual.fittedValues ?? [], expected.fittedValues) || !sameNumberArray(actual.residuals ?? [], expected.residuals) || JSON.stringify(actual.metrics) !== JSON.stringify(expected.metrics) || JSON.stringify(actual.forecasts) !== JSON.stringify(expected.forecasts)) errors.push('预测结果快照拟合值、残差、指标或预测区间与重算结果不一致。');
  if (expected.selectedMethod === 'multiple-linear-regression' && actual.selectedMethod === 'multiple-linear-regression') {
    if (JSON.stringify(actual.coefficients) !== JSON.stringify(expected.coefficients) || actual.rSquared !== expected.rSquared || actual.adjustedRSquared !== expected.adjustedRSquared || actual.residualStandardError !== expected.residualStandardError || actual.degreesOfFreedom !== expected.degreesOfFreedom || JSON.stringify(actual.predictorForecasts) !== JSON.stringify(expected.predictorForecasts) || JSON.stringify(actual.predictorMethods) !== JSON.stringify(expected.predictorMethods)) errors.push('预测结果快照回归系数、拟合指标或自变量预测与重算结果不一致。');
  }
  return errors;
}

function isTimeSeriesDefinition(value: unknown): value is TimeSeriesResult['definition'] {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'values' in value && 'method' in value && !('dependent' in value));
}

function isMultipleLinearRegressionDefinition(value: unknown): value is MultipleLinearRegressionResult['definition'] {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'dependent' in value && 'predictors' in value);
}

/** hashRuntimeModel intentionally consumes only this serializable identity subset. */
function simulationModelHash(metadata: { id?: unknown; name?: unknown } | undefined, objects: readonly ModelObject[], distributions: unknown, workbookSource?: { sheets: string[]; activeSheet: string; sheetCells: SheetCellMap; definedNames: WorkbookDefinedName[] }): string | undefined {
  if (!isNonBlankText(metadata?.id) || !isNonBlankText(metadata?.name) || !distributions || typeof distributions !== 'object' || Array.isArray(distributions)) return undefined;
  const definitions = distributions as Record<string, DistributionDefinition>;
  const assumptions = objects.filter((item) => item.kind === 'assumption').map((item) => {
    const distribution = definitions[item.id];
    return distribution === undefined ? undefined : { id: item.id, name: item.name, address: item.address, distribution };
  });
  if (assumptions.some((item) => item === undefined)) return undefined;
  const forecasts = objects.filter((item) => item.kind === 'forecast').map((item) => ({ id: item.id, name: item.name, address: item.address, ...(item.unit ? {unit:item.unit} : {}) }));
  const normalizedSheetCells = workbookSource
    ? Object.fromEntries(workbookSource.sheets.map((sheet) => [sheet, structuredClone(workbookSource.sheetCells[sheet] ?? {})]))
    : undefined;
  return hashRuntimeModel({
    id: metadata.id,
    name: metadata.name,
    assumptions: assumptions as RuntimeModel['assumptions'],
    forecasts,
    ...(workbookSource ? {
      sourceIdentity: {
        sheets: structuredClone(workbookSource.sheets),
        activeSheet: workbookSource.activeSheet,
        sheetCells: normalizedSheetCells!,
        definedNames: structuredClone(workbookSource.definedNames),
        objects: [...structuredClone(objects)],
      },
    } : {}),
    evaluate: () => ({}),
  });
}

function isJsonSafeFinite(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonSafeFinite);
  // JSON.stringify omits undefined object properties (the engine emits optional fields this way),
  // but undefined array elements would serialize as null and are therefore rejected above.
  return typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Object.values(value as Record<string, unknown>).every((item) => item === undefined || isJsonSafeFinite(item));
}

/** A tornado snapshot is accepted only with its completed, lineage-complete source run. */
function cloneCompletedTornadoSnapshot(
  analysis: TornadoAnalysisResult,
  source: SimulationResult | undefined,
  workbook: WorkbookModel,
  engineVersion: string,
): TornadoAnalysisResult {
  if (!source) throw new Error('龙卷风结果快照缺少来源仿真结果，无法确认运行谱系和全局试验映射。');
  const errors = [
    ...validateTornadoSnapshot(analysis, { engineVersion }),
    ...validateTornadoSourceMatch(analysis, source, workbook),
  ];
  if (errors.length) throw new Error(`龙卷风结果快照不能保存：${errors.join('\n')}`);
  return structuredClone(analysis);
}

/**
 * Validates the persisted analysis itself. Source-run cross checks occur in
 * the creator because a .cbw snapshot deliberately does not duplicate trial
 * streams or simulation-result payloads.
 */
function validateTornadoSnapshot(result: unknown, runtime: { engineVersion?: unknown } | undefined): string[] {
  const errors: string[] = [];
  if (!result || typeof result !== 'object' || Array.isArray(result)) return ['results.tornado 必须是对象。'];
  const snapshot = result as Partial<TornadoAnalysisResult>;
  for (const [field, value] of [
    ['resultVersion', snapshot.resultVersion], ['analysisRunId', snapshot.analysisRunId], ['sourceRunId', snapshot.sourceRunId], ['modelHash', snapshot.modelHash], ['engineVersion', snapshot.engineVersion], ['sourceResultVersion', snapshot.sourceResultVersion],
  ] as const) {
    if (typeof value !== 'string' || !value.trim()) errors.push(`龙卷风快照 ${field} 不能为空。`);
  }
  if (snapshot.resultVersion !== TORNADO_RESULT_VERSION) errors.push(`龙卷风快照 resultVersion 必须为 ${TORNADO_RESULT_VERSION}。`);
  if (snapshot.resultVersion === TORNADO_CANCELLED_RESULT_VERSION || snapshot.stopped === true || snapshot.terminationReason === 'cancelled') errors.push('已取消或部分龙卷风结果不得保存为快照。');
  if (snapshot.stopped === false || snapshot.terminationReason === 'completed' || snapshot.processedItems !== undefined || snapshot.totalItems !== undefined) {
    if (snapshot.stopped !== false || snapshot.terminationReason !== 'completed' || !Number.isSafeInteger(snapshot.processedItems) || !Number.isSafeInteger(snapshot.totalItems) || snapshot.processedItems !== snapshot.totalItems || snapshot.totalItems !== snapshot.items?.length) errors.push('龙卷风快照完成状态或处理项计数无效。');
  }
  if (typeof snapshot.analysisRunId !== 'string' || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-tornado$/i.test(snapshot.analysisRunId)) errors.push('龙卷风快照 analysisRunId 格式无效。');
  if (typeof snapshot.sourceRunId !== 'string' || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}$/i.test(snapshot.sourceRunId)) errors.push('龙卷风快照 sourceRunId 格式无效。');
  if (snapshot.analysisRunId === snapshot.sourceRunId) errors.push('龙卷风快照 analysisRunId 不得与 sourceRunId 相同。');
  if (typeof snapshot.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(snapshot.modelHash)) errors.push('龙卷风快照 modelHash 必须是有效的 fnv1a64 标识。');
  if (typeof snapshot.createdAt !== 'string' || Number.isNaN(Date.parse(snapshot.createdAt))) errors.push('龙卷风快照 createdAt 必须是有效 ISO 时间戳。');
  if (snapshot.engineVersion !== runtime?.engineVersion) errors.push('龙卷风快照引擎版本必须与文档 runtime 一致。');
  if (snapshot.sourceResultVersion !== SIMULATION_RESULT_VERSION) errors.push(`龙卷风快照 sourceResultVersion 必须为 ${SIMULATION_RESULT_VERSION}。`);
  if (!isValidRunConfiguration(snapshot.sourceRunConfiguration)) errors.push('龙卷风快照 sourceRunConfiguration 无效。');
  if (!snapshot.target || typeof snapshot.target !== 'object' || !isNonBlankText(snapshot.target.id) || !isNonBlankText(snapshot.target.name) || !isNonBlankText(snapshot.target.address) || (snapshot.target.unit !== undefined && !isNonBlankText(snapshot.target.unit))) errors.push('龙卷风快照目标预测无效。');
  if (!snapshot.configuration || typeof snapshot.configuration !== 'object' || snapshot.configuration.targetForecastId !== snapshot.target?.id) errors.push('龙卷风快照目标配置与目标预测不一致。');
  if (!isValidPercentilePair(snapshot.lowPercentile, snapshot.highPercentile)
    || !snapshot.configuration
    || snapshot.configuration.lowPercentile !== snapshot.lowPercentile
    || snapshot.configuration.highPercentile !== snapshot.highPercentile) errors.push('龙卷风快照低/高分位配置无效或不一致。');
  const totalTrials = typeof snapshot.totalTrials === 'number' ? snapshot.totalTrials : 0;
  const calculationErrors = typeof snapshot.calculationErrors === 'number' ? snapshot.calculationErrors : -1;
  const retainedTrials = typeof snapshot.retainedTrials === 'number' ? snapshot.retainedTrials : 0;
  if (!Number.isSafeInteger(totalTrials) || totalTrials < 1
    || !Number.isSafeInteger(calculationErrors) || calculationErrors < 0 || calculationErrors > totalTrials
    || !Number.isSafeInteger(retainedTrials) || retainedTrials !== totalTrials - calculationErrors || retainedTrials < 3) errors.push('龙卷风快照试验计数与计算错误数不一致。');
  if (!Number.isFinite(snapshot.baselineTargetMean)) errors.push('龙卷风快照目标基准均值必须是有限数值。');
  const indexes = validateTornadoIndexes(snapshot.trialIndexes, retainedTrials, totalTrials);
  errors.push(...indexes.errors);
  if (!Array.isArray(snapshot.diagnostics) || snapshot.diagnostics.some((value) => typeof value !== 'string')) errors.push('龙卷风快照 diagnostics 必须是文本数组。');
  if (!Array.isArray(snapshot.items) || !snapshot.items.length) {
    errors.push('龙卷风快照至少需要一个假设影响项。');
    return errors;
  }
  const ids = new Set<string>();
  const orders = new Set<number>();
  let previous: TornadoItem | undefined;
  for (const [index, item] of snapshot.items.entries()) {
    errors.push(...validateTornadoItem(item, indexes.values, retainedTrials, snapshot.lowPercentile!, snapshot.highPercentile!, `龙卷风影响项 ${index + 1}`));
    if (!item || typeof item !== 'object') continue;
    if (ids.has(item.assumptionId)) errors.push(`龙卷风影响项 ${index + 1} 的假设标识重复。`);
    ids.add(item.assumptionId);
    if (orders.has(item.modelOrder)) errors.push(`龙卷风影响项 ${index + 1} 的模型顺序重复。`);
    orders.add(item.modelOrder);
    if (previous && tornadoItemOrder(previous, item) > 0) errors.push('龙卷风影响项未按影响绝对值和模型顺序稳定排序。');
    previous = item;
  }
  if (orders.size === snapshot.items.length && [...orders].sort((left, right) => left - right).some((value, index) => value !== index)) errors.push('龙卷风影响项 modelOrder 必须从 0 连续编号。');
  return errors;
}

function validateTornadoSourceMatch(analysis: TornadoAnalysisResult, source: SimulationResult, workbook: WorkbookModel): string[] {
  const errors: string[] = [];
  if (!hasCompleteSimulationLineage(source)) return ['龙卷风快照来源仿真结果缺少完整且一致的运行谱系。'];
  if (source.modelId !== workbook.id || source.modelName !== workbook.name) errors.push('龙卷风快照来源模型必须与文档 metadata 一致。');
  if (source.engineVersion !== ENGINE_VERSION || source.engineVersion !== analysis.engineVersion) errors.push('龙卷风快照来源引擎版本与分析结果不一致。');
  if (source.runId !== analysis.sourceRunId || source.modelHash !== analysis.modelHash || source.resultVersion !== analysis.sourceResultVersion) errors.push('龙卷风快照来源运行标识、模型哈希或结果版本不一致。');
  if (source.completedTrials !== source.requestedTrials || source.completedTrials !== analysis.totalTrials || source.calculationErrors !== analysis.calculationErrors) errors.push('龙卷风快照来源试验计数或计算错误数不一致。');
  if (!sameRunConfiguration(source.runConfiguration!, analysis.sourceRunConfiguration)) errors.push('龙卷风快照来源运行配置不一致。');
  const target = source.forecasts[analysis.target.id];
  if (!target || target.name !== analysis.target.name || target.address !== analysis.target.address || target.unit !== analysis.target.unit) errors.push('龙卷风快照目标预测与来源运行不一致。');
  const sourceAssumptions = Object.values(source.assumptions);
  if (sourceAssumptions.length !== analysis.items.length) errors.push('龙卷风快照影响项数量与来源假设数量不一致。');
  const expectedIndexes = validateTornadoIndexes(analysis.trialIndexes, analysis.retainedTrials, analysis.totalTrials);
  if (expectedIndexes.errors.length) return [...errors, ...expectedIndexes.errors];
  for (const series of [target, ...sourceAssumptions]) {
    errors.push(...validateSourceSeriesMapping(series, expectedIndexes.values, analysis.retainedTrials));
  }
  for (const item of analysis.items) {
    const assumption = source.assumptions[item.assumptionId];
    if (!assumption || assumption.name !== item.assumptionName || assumption.address !== item.assumptionAddress) errors.push(`龙卷风快照影响项“${item.assumptionId}”与来源假设不一致。`);
  }
  return errors;
}

/** When both payloads are persisted, the tornado audit must bind to that exact saved simulation. */
function validateTornadoSnapshotAgainstSimulation(analysis: TornadoAnalysisResult, simulation: SimulationResult): string[] {
  const errors: string[] = [];
  if (analysis.sourceRunId !== simulation.runId || analysis.modelHash !== simulation.modelHash || analysis.engineVersion !== simulation.engineVersion || analysis.sourceResultVersion !== simulation.resultVersion) errors.push('龙卷风快照与保存的仿真快照运行谱系不一致。');
  if (!simulation.runConfiguration || !sameRunConfiguration(analysis.sourceRunConfiguration, simulation.runConfiguration)) errors.push('龙卷风快照与保存的仿真快照运行配置不一致。');
  if (analysis.totalTrials !== simulation.completedTrials || analysis.calculationErrors !== simulation.calculationErrors || analysis.retainedTrials !== simulation.completedTrials - simulation.calculationErrors) errors.push('龙卷风快照与保存的仿真快照试验计数不一致。');
  const target = simulation.forecasts[analysis.target.id];
  if (!target || target.name !== analysis.target.name || target.address !== analysis.target.address || target.unit !== analysis.target.unit) errors.push('龙卷风快照目标预测与保存的仿真快照不一致。');
  const expectedIndexes = simulation.forecasts[analysis.target.id]?.trialIndexes;
  if (!expectedIndexes || analysis.trialIndexes.length !== expectedIndexes.length || analysis.trialIndexes.some((index, position) => index !== expectedIndexes[position])) errors.push('龙卷风快照与保存的仿真快照全局试验索引映射不一致。');
  if (analysis.items.length !== Object.keys(simulation.assumptions).length) errors.push('龙卷风快照影响项数量与保存的仿真快照假设数量不一致。');
  for (const item of analysis.items) {
    const assumption = simulation.assumptions[item.assumptionId];
    if (!assumption || assumption.name !== item.assumptionName || assumption.address !== item.assumptionAddress) errors.push(`龙卷风快照影响项“${item.assumptionId}”与保存的仿真快照不一致。`);
  }
  return errors;
}

function validateTornadoItem(item: unknown, trialIndexes: number[], retainedTrials: number, lowPercentile: number, highPercentile: number, label: string): string[] {
  const errors: string[] = [];
  if (!item || typeof item !== 'object' || Array.isArray(item)) return [`${label}必须是对象。`];
  const candidate = item as Partial<TornadoItem>;
  if (!isNonBlankText(candidate.assumptionId) || !isNonBlankText(candidate.assumptionName) || !isNonBlankText(candidate.assumptionAddress)) errors.push(`${label}的假设标识、名称或地址无效。`);
  const modelOrder = typeof candidate.modelOrder === 'number' ? candidate.modelOrder : -1;
  if (!Number.isSafeInteger(modelOrder) || modelOrder < 0) errors.push(`${label}的 modelOrder 无效。`);
  const finiteFields = [candidate.lowValue, candidate.highValue, candidate.lowTargetMean, candidate.highTargetMean, candidate.lowDelta, candidate.highDelta, candidate.impact];
  if (finiteFields.some((value) => !Number.isFinite(value))) errors.push(`${label}包含非有限统计值。`);
  const lowTargetMean = typeof candidate.lowTargetMean === 'number' ? candidate.lowTargetMean : Number.NaN;
  const highTargetMean = typeof candidate.highTargetMean === 'number' ? candidate.highTargetMean : Number.NaN;
  const impact = typeof candidate.impact === 'number' ? candidate.impact : Number.NaN;
  if (Number.isFinite(lowTargetMean) && Number.isFinite(highTargetMean) && Number.isFinite(impact) && impact !== highTargetMean - lowTargetMean) errors.push(`${label}的影响值与低/高目标均值不一致。`);
  if (!Number.isSafeInteger(candidate.lowTrialCount) || !Number.isSafeInteger(candidate.highTrialCount) || candidate.lowTrialCount! < 1 || candidate.highTrialCount! < 1 || candidate.lowTrialCount! > retainedTrials || candidate.highTrialCount! > retainedTrials) errors.push(`${label}的低/高子集计数无效。`);
  const lowPairs = validateTornadoPairs(candidate.lowTrials, candidate.lowTrialCount, trialIndexes, label, '低');
  const highPairs = validateTornadoPairs(candidate.highTrials, candidate.highTrialCount, trialIndexes, label, '高');
  errors.push(...lowPairs, ...highPairs);
  const isConstant = candidate.lowTrialCount === retainedTrials && candidate.highTrialCount === retainedTrials;
  if (isConstant) {
    if (!isNonBlankText(candidate.diagnostic) || candidate.lowValue !== candidate.highValue || candidate.lowDelta !== 0 || candidate.highDelta !== 0 || candidate.impact !== 0) errors.push(`${label}的常量假设子集或影响合同无效。`);
  } else {
    const expectedLow = Math.max(1, Math.ceil(retainedTrials * lowPercentile));
    // The engine clamps the high slice to at least the final retained
    // observation when highPercentile reaches 1.0. Keep snapshot validation
    // aligned with that runtime contract instead of rejecting valid results
    // with a zero-sized high subset.
    const expectedHigh = Math.max(1, retainedTrials - Math.floor(retainedTrials * highPercentile));
    if (candidate.lowTrialCount !== expectedLow || candidate.highTrialCount !== expectedHigh || candidate.diagnostic !== null) errors.push(`${label}的分位子集计数或诊断与配置不一致。`);
  }
  return errors;
}

function validateTornadoIndexes(value: unknown, retainedTrials: unknown, totalTrials: unknown): { errors: string[]; values: number[] } {
  const errors: string[] = [];
  if (typeof retainedTrials !== 'number' || typeof totalTrials !== 'number' || !Array.isArray(value) || value.length !== retainedTrials) return { errors: ['龙卷风快照全局试验索引映射长度无效。'], values: [] };
  const values = value as number[];
  for (let position = 0; position < values.length; position += 1) {
    const index = values[position]!;
    if (!Number.isSafeInteger(index) || index < 0 || index >= totalTrials || (position > 0 && index <= values[position - 1]!)) errors.push('龙卷风快照全局试验索引必须是已完成范围内严格递增的 0-based 安全整数。');
  }
  return { errors, values: errors.length ? [] : [...values] };
}

function validateTornadoPairs(value: unknown, count: unknown, indexes: readonly number[], label: string, side: string): string[] {
  if (!Array.isArray(value) || value.length !== count) return [`${label}的${side}子集试验对数量无效。`];
  const positions = new Set<number>();
  const errors: string[] = [];
  for (const pair of value) {
    if (!pair || typeof pair !== 'object' || Array.isArray(pair)) {
      errors.push(`${label}的${side}子集试验对无效。`);
      continue;
    }
    const candidate = pair as { retainedPosition?: unknown; globalTrialIndex?: unknown };
    const retainedPosition = candidate.retainedPosition;
    if (typeof retainedPosition !== 'number' || !Number.isSafeInteger(retainedPosition) || retainedPosition < 0 || retainedPosition >= indexes.length || candidate.globalTrialIndex !== indexes[retainedPosition]) errors.push(`${label}的${side}子集试验对未对应全局 0-based 索引映射。`);
    else if (positions.has(retainedPosition)) errors.push(`${label}的${side}子集试验对包含重复保留位置。`);
    else positions.add(retainedPosition);
  }
  return errors;
}

function validateSourceSeriesMapping(series: SimulationSeries | undefined, indexes: readonly number[], retainedTrials: number): string[] {
  if (!series || !Array.isArray(series.values) || series.values.length !== retainedTrials || series.values.some((value) => !Number.isFinite(value)) || !Array.isArray(series.trialIndexes) || series.trialIndexes.length !== retainedTrials || series.trialIndexes.some((index, position) => index !== indexes[position])) {
    return ['龙卷风快照来源序列与全局试验索引映射不一致。'];
  }
  return [];
}

function isValidRunConfiguration(value: unknown): value is SimulationRunConfiguration {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const configuration = value as Partial<SimulationRunConfiguration>;
  return typeof configuration.requestedTrials === 'number' && Number.isSafeInteger(configuration.requestedTrials) && configuration.requestedTrials >= 1
    && Number.isSafeInteger(configuration.seed)
    && (configuration.samplingMethod === 'monte-carlo' || configuration.samplingMethod === 'latin-hypercube')
    && typeof configuration.useSameRandomNumbers === 'boolean'
    && (configuration.percentileDirection === 'below' || configuration.percentileDirection === 'above');
}

function sameRunConfiguration(left: SimulationRunConfiguration, right: SimulationRunConfiguration) {
  return left.requestedTrials === right.requestedTrials
    && left.seed === right.seed
    && left.samplingMethod === right.samplingMethod
    && left.useSameRandomNumbers === right.useSameRandomNumbers
    && left.percentileDirection === right.percentileDirection;
}

function isValidPercentilePair(low: unknown, high: unknown) {
  return Number.isFinite(low) && Number.isFinite(high) && (low as number) >= 0 && (low as number) < (high as number) && (high as number) <= 1;
}

function tornadoItemOrder(left: TornadoItem, right: TornadoItem) {
  return Math.abs(right.impact) - Math.abs(left.impact)
    || left.modelOrder - right.modelOrder
    || left.assumptionId.localeCompare(right.assumptionId, 'en-US');
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
