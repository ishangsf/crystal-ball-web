import { MigrationWizard } from './components/MigrationWizard';
import { RiskGridPanel } from './components/RiskGridPanel';
import { assertDecisionValue, assertWorkbookBusinessInputs, decisionDefaults, scheduleAttainment } from './model/businessValidation';
import { SAMPLING_VERSION } from './engine/samplingPlan';
import { correlationFromPairs, prepareCorrelation } from './engine/samplingPlan';
import { readWorkspaceDraft, writeWorkspaceDraft, restorePreferences, WORKSPACE_DRAFT_KEY, type WorkbookSession } from './state/workspaceDraft';
import { hashModelDocument } from './engine/lineage';
import { hostAuthHeaders } from './platform/client/hostAuthentication';
import ServerLibrary, { type PublishedModelRecord } from './components/ServerLibrary';
import { GRID_MAX_ROWS, GRID_MAX_COLUMNS, GRID_RANGE_LABEL } from './components/gridLimits';
import { createStageSnapshot, isFrozenStage, auditStageSnapshot } from './model/stageSnapshot';
import { assertWorksheetCanDelete, renameWorksheet, validateSheetName } from './model/worksheetManagement';
import {
  Activity,
  BarChart3,
  BookOpen,
  Box,
  Calculator,
  ChartNoAxesCombined,
  Check,
  Clock3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  CircleHelp,
  ClipboardList,
  Copy,
  FileBarChart,
  FileDown,
  FolderOpen,
  Gauge,
  Grid2X2,
  HelpCircle,
  Info,
  Layers3,
  LineChart,
  Minus,
  MonitorDown,
  MoreHorizontal,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Redo2,
  RefreshCcw,
  RotateCcw,
  Save,
  Server,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  StepForward,
  Table2,
  Target,
  TrendingUp,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  cloneElement,
  lazy,
  Suspense,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  isValidElement,
  useEffect,
  useCallback,
  useMemo,
  useReducer,
  useRef,
  useState,
  useId,
} from 'react';
import { colLabels, distributions, workbooks } from './fixtures';
import { extremeDensity, paretoDensity } from './engine/extremes';
import { hypergeometricPmf, validDesign } from './engine/hypergeometric';
import { logisticDensity, studentDensity } from './engine/locationScale';
import { negativeBinomialPmf } from './engine/negativeBinomial';
import { gammaDensity, pertDensity, validGammaShape } from './engine/continuous';
import { binomialPmf, validBinomialTrials } from './engine/binomial';
import { SUPPORTED_FIT_DISTRIBUTIONS, buildDistributionFittingSeries, distributionFittingSourceHash, DISTRIBUTION_FITTING_RESULT_VERSION, fitDistributionsBatch, type BatchDistributionFitResult, type DistributionFitResult, type DistributionFitSeries, type DistributionFittingTable, type SupportedFitDistribution } from './engine/fitting';
import { analyzeDecisionTable, DECISION_TABLE_ENGINE_VERSION, DECISION_TABLE_RESULT_VERSION, generateDecisionValues, type DecisionTableDefinition, type DecisionTableResult, type DecisionTableRunResult } from './engine/decisionTable';
import {
  analyzeOptimizationAsync,
  createAdaptivePolicy,
  OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION,
  OPTIMIZATION_GRID_ALGORITHM_VERSION,
  OPTIMIZATION_RESULT_VERSION,
  type AdaptiveOptimizationDefinition,
  type OptimizationAsyncProgress,
  type OptimizationEvaluation,
  type OptimizationResult,
  type OptimizationTerminationReason,
} from './engine/optimization';
import { forecastMultipleLinearRegression, forecastTimeSeries, type ArimaOrder, type PredictorResult, type SeasonalArimaOrder, type TimeSeriesMethod, type TimeSeriesResult } from './engine/timeSeries';
import { analyzeScenario, type ScenarioAnalysisResult, type ScenarioOperator, type ScenarioTrialPair } from './engine/scenarios';
import {
  analyzeTornadoAsync,
  TORNADO_CANCELLED_RESULT_VERSION,
  TORNADO_RESULT_VERSION,
  type TornadoAnalysisResult,
  type TornadoAsyncProgress,
} from './engine/tornado';
import { auditBootstrapDeterministicPayload, runBootstrap, type BootstrapResult, type BootstrapSourceKind, type BootstrapStatistic } from './engine/bootstrap';
import { analyzeData, auditDataAnalysisDeterministicPayload, dataAnalysisSourceHash, type DataAnalysisDataset, type DataAnalysisResult } from './engine/dataAnalysis';
import { MAX_INNER_TRIALS, MAX_OUTER_TRIALS, MAX_TOTAL_TRIALS, runTwoDimensionalSimulation, TWO_DIMENSIONAL_RESULT_VERSION, type TwoDimensionalForecastSeries, type TwoDimensionalSimulationOptions, type TwoDimensionalSimulationResult } from './engine/twoDimensional';
import { recognizeOracleCbWorkbook, type OracleCbRecognitionReport } from './import/oracleCbReader';
import { exportStandardXlsx, importStandardXlsx } from './io/standardXlsx';
import { validateBusinessMapping } from './platform/businessIntegration';
import { advanceSimulation, createSimulationRun, ENGINE_VERSION, snapshotSimulation, type SimulationRun } from './engine/simulation';
import { hasCompleteSimulationLineage, hashRuntimeModel } from './engine/lineage';
import { expectedDistributionValue, validateDistribution } from './engine/distributions';
import { buildDisplayDistributionView, buildDistributionView, buildHistogram, probabilityBetweenValues, probabilityBetweenValuesInterpolated, sensitivityResults, summarize } from './engine/statistics';
import type { DistributionDefinition, DistributionView, OracleChartContract, RuntimeCorrelationDefinition, SensitivityMetric, SensitivityResult, SimulationResult, SimulationSeries, SimulationRunConfiguration } from './engine/types';
import { buildRuntimeModel } from './model/runtimeModels';
import { inferModelObjects } from './model/modelObjectInference';
import { correlationDefinitionsToValues, correlationValuesToDefinitions, createOpenModelDocument, parseOpenModelDocument, type OpenModelScenarioResult } from './model/openModel';
import { auditDecisionTableSnapshot } from './model/decisionTableSnapshot';
import { recalculateWorkbookCells } from './model/formulaEngine';
import { excelColumnName, extractAnalysisRangeTable, extractNumericRange, extractNumericRangeTable, extractPeriodLabels, parseCellRange, predictorPeriodSourceHash, predictorSourceHash } from './model/rangeData';
import type { CellKind, DialogId, ModelObject, SheetCellMap, SimulationStatus, WorkbookModel } from './types';
import CorrelationMatrixEditor from './components/CorrelationMatrixEditor';
import RunStatusPanel, { type RunStatus } from './components/RunStatusPanel';
import WorkbookNavigator from './components/WorkbookNavigator';
import GridRendererBoundary from './components/GridRendererBoundary';
import { resolveMergedCellAddress, type WorkbookCellChange, type WorkbookCommitContext } from './components/workbookGridContract';
import WorkbookSheetTabs from './components/WorkbookSheetTabs';
import { createProjectState, getSelectedProject, projectStateReducer } from './state/projectState';
import { createRunState, runStateReducer } from './state/runState';
import { generateReport, type PredictorExecutionLineage } from './report/reportGenerator';
import { generateReportXlsx } from './report/reportXlsx';
import { generateReportPdf } from './report/reportPdf';
import { generateOptimizationExport } from './report/optimizationExport';
import { generateExtraction, type ChartBinRange, type ExtractionType } from './report/extractionGenerator';
import { auditPredictorResult } from './report/predictorResultContract';
import { createTaskApiClient, TaskApiError, type TaskApiClient } from './platform/client/taskApi';
import { parseTaskComputationMetadata, type PredictorTimeSeriesMethodConfig } from './platform/httpContract';
import { auditDistributionFittingDeterministicPayload } from './platform/results';
import type { SimulationTask, TaskStatus } from './platform/task';
import type { JsonObject } from './platform/serialization';

const UniverWorkbookGrid = lazy(() => import('./components/UniverWorkbookGrid'));

export { expectedDistributionValue };

declare global {
  interface ImportMeta {
    readonly env: {
      readonly DEV: boolean;
      readonly VITE_CBW_TASK_API_BASE_URL?: string;
      readonly VITE_CBW_PRINCIPAL_ID?: string;
      readonly VITE_CBW_PRINCIPAL_ROLES?: string;
      readonly VITE_CBW_PRINCIPAL_NAME?: string;
    };
  }
}


type Toast = { id: number; message: string; tone: 'info' | 'success' | 'warning' | 'error' };
type ExecutionMode = 'server' | 'offline';
type DecisionTableResultOrigin = 'server' | 'offline' | 'snapshot';
type DecisionTableUiStatus = 'idle' | 'preparing' | 'running' | 'cancelling' | 'failed' | 'completed' | 'cancelled';
type ServerReadinessState = {
  status: 'unchecked' | 'checking' | 'ready' | 'unavailable';
  message: string;
};
const adoptedServerSimulationTasks = new WeakMap<SimulationResult, SimulationTask>();

function auditDecisionTableForWorkbook(result: DecisionTableRunResult, workbook: WorkbookModel, session: Pick<WorkbookSession, 'sheetCells' | 'definedNames' | 'mergedRanges' | 'assumptionDistributions' | 'correlations' | 'correlationMetric'>, activeSheet = workbook.activeSheet): string {
  try {
    const draft = createOpenModelDocument(workbook, {
      sheetCells: session.sheetCells,
      objects: workbook.objects,
      assumptionDistributions: session.assumptionDistributions,
      correlations: correlationValuesToDefinitions(session.correlations, session.correlationMetric),
      definedNames: session.definedNames,
      mergedRanges: session.mergedRanges,
      activeSheet,
    });
    return auditDecisionTableSnapshot(result, draft).join('；');
  } catch (error) {
    return error instanceof Error ? error.message : '决策表结果快照无法审计。';
  }
}

/**
 * Production always starts in formal server mode.  The test-only seam lets
 * legacy browser-flow tests opt into offline execution without exposing a
 * runtime switch that could silently weaken the production default.
 */
function resolveInitialExecutionMode(): ExecutionMode {
  if ((import.meta.env as { MODE?: unknown }).MODE !== 'test') return 'server';
  const requested = (globalThis as typeof globalThis & { __CBW_TEST_EXECUTION_MODE__?: unknown }).__CBW_TEST_EXECUTION_MODE__;
  return requested === 'offline' || requested === 'server' ? requested : 'server';
}

type ScenarioConditionForm = {
  id: string;
  seriesId: string;
  operator: ScenarioOperator;
  lower: string;
  upper: string;
};
type ChartType = 'Forecast' | 'Assumption' | 'Overlay' | 'Trend' | 'Sensitivity' | 'Scatter' | 'Comparison';
type ChartRenderProfile = 'default' | 'oracle-crystal-ball-11.1';
type ChartValueLabelFormat = 'auto' | 'percentage';


const kindLabels: Record<Exclude<CellKind, 'normal'>, string> = {
  assumption: '假设',
  decision: '决策变量',
  forecast: '预测',
};

const kindShort: Record<Exclude<CellKind, 'normal'>, string> = {
  assumption: '假',
  decision: '决',
  forecast: '预',
};

const oracleMappingKindLabels = {
  assumption: '假设候选',
  decision: '决策候选',
  forecast: '预测候选',
  unknown: '待确认',
} as const;

const oracleDistributionTypeLabels = {
  normal: '正态分布',
  triangular: '三角分布',
  uniform: '均匀分布',
  lognormal: '对数正态分布',
  'yes-no': '是非分布',
  'discrete-uniform': '离散均匀分布',
  beta: '贝塔分布',
  weibull: '威布尔分布',
  exponential: '指数分布',
  poisson: '泊松分布',
  binomial: '二项分布',
  'negative-binomial': '负二项分布',
  'student-t': '学生 t 分布',
  logistic: '逻辑斯蒂分布',
  geometric: '几何分布',
  hypergeometric: '超几何分布',
  pareto: '帕累托分布',
  'maximum-extreme': '最大极值分布',
  'minimum-extreme': '最小极值分布',
  gamma: '伽马分布',
  'beta-pert': 'BetaPERT 分布',
  'piecewise-uniform-mixture': '分段均匀混合分布',
} as const;

const oracleAdapterStatusLabels = {
  supported: '兼容矩阵内',
  partial: '部分兼容',
  unsupported: '待适配',
} as const;

const chartTypes: ChartType[] = ['Forecast', 'Assumption', 'Overlay', 'Trend', 'Sensitivity', 'Scatter', 'Comparison'];

const chartTypeLabels: Record<ChartType, string> = {
  Forecast: '预测',
  Assumption: '假设',
  Overlay: '叠加',
  Trend: '趋势',
  Sensitivity: '敏感性',
  Scatter: '散点',
  Comparison: '对比',
};

const ribbonTabLabels: Record<string, string> = {
  File: '文件',
  Home: '主页',
  'Crystal Ball': '水晶球',
  Data: '数据',
  View: '视图',
  Tools: '工具',
  Help: '帮助',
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
  Bootstrap: 'Bootstrap 自助法',
  'Data analysis': '数据分析',
  'Two-dimensional simulation': '二维仿真',
  'Tornado analysis': '龙卷风分析',
  '龙卷风分析': '龙卷风分析',
};

const reportSectionLabels: Record<string, string> = {
  'Model summary': '模型摘要',
  Assumptions: '假设',
  'Decision variables': '决策变量',
  Forecasts: '预测',
  Charts: '图表',
  Statistics: '统计量',
  Percentiles: '百分位数',
  'Scenario analysis': '情景分析',
  Predictor: '时间序列预测',
  Bootstrap: 'Bootstrap 自助法',
  'Data Analysis': '数据分析',
  'Data analysis': '数据分析',
  'Two-Dimensional Simulation': '二维仿真',
  'Two-dimensional simulation': '二维仿真',
  'Tornado analysis': '龙卷风分析',
  '龙卷风分析': '龙卷风分析',
};

const extractTypeLabels: Record<string, string> = {
  Statistics: '统计量',
  Percentiles: '百分位数',
  'Chart Bins': '图表分箱',
  Sensitivity: '敏感性',
  Values: '数值',
  'Scenario analysis': '情景分析',
  Predictor: '时间序列预测',
  Bootstrap: 'Bootstrap 自助法',
  'Data Analysis': '数据分析',
  'Data analysis': '数据分析',
  'Two-Dimensional Simulation': '二维仿真',
  'Two-dimensional simulation': '二维仿真',
  'Tornado analysis': '龙卷风分析',
};

const toolLabels: Record<string, string> = {
  'Batch Fit': '分布拟合',
  Bootstrap: '自助法',
  'Decision Table': '决策表',
  'Two-Dimensional Simulation': '二维仿真',
  'Scenario Analysis': '情景分析',
  Tornado: '龙卷风图',
  'Data Analysis': '数据分析',
  EPM: '企业绩效管理',
};

type PredictorExportAudit = {
  result?: PredictorResult;
  diagnostic: string;
};

type PredictorSourceWithPeriodRange = NonNullable<PredictorResult['source']> & {
  periodLabelRange?: string;
};

function sameFiniteNumberArray(left: readonly number[] | undefined, right: readonly number[] | undefined): boolean {
  return Boolean(left && right && left.length === right.length && left.every((value, index) => value === right[index]));
}

type PredictorMethodComparison = NonNullable<TimeSeriesResult['methodComparisons']>[number];

/**
 * Keep the UI's BEST badge tied to the actual method-comparison contract.
 * Persisted/hand-built results can contain a method table that is structurally
 * valid JSON but has zero or multiple selected rows; displaying those rows as
 * a real BEST choice would make the trend and report surfaces misleading.
 */
function predictorMethodComparisonDiagnostic(result: PredictorResult): string | undefined {
  if (result.selectedMethod === 'multiple-linear-regression') return undefined;
  const comparisons = result.methodComparisons;
  if (!comparisons?.length) {
    return result.definition.method === 'auto' ? '自动比较结果缺少候选方法，不能确认 BEST 方法。' : undefined;
  }
  const selected = comparisons.filter((comparison) => comparison.selected);
  if (selected.length !== 1) return `预测方法比较结果必须且只能有一个 BEST 方法；当前标记 ${selected.length} 个。`;
  const best = selected[0];
  if (best.status !== 'available' || !best.metrics || !Number.isFinite(best.metrics.rmse)) return 'BEST 方法没有可用的有限回测 RMSE，不能展示比较结果。';
  if (best.method !== result.selectedMethod) return 'BEST 方法与结果选定方法不一致，不能展示比较结果。';
  if (result.definition.method === 'auto') {
    const available = comparisons.filter((comparison) => comparison.status === 'available' && comparison.metrics && Number.isFinite(comparison.metrics.rmse));
    if (!available.length) return '自动比较没有可用的有限回测候选，不能展示 BEST 方法。';
    const arima = available.filter((comparison) => comparison.method === 'arima' || comparison.method === 'seasonal-arima');
    const arimaFamilySelected = arima.filter((comparison) => comparison.arimaFamilySelected);
    if (arima.length && arimaFamilySelected.length !== 1) return `Automatic ARIMA 家族必须且只能有一个 BIC 代表；当前标记 ${arimaFamilySelected.length} 个。`;
    if (arima.some((comparison) => !comparison.arimaModel || comparison.arimaFamilySelectionMetric !== 'BIC')) return 'Automatic ARIMA 候选缺少有限的 BIC 参数诊断。';
    const eligible = available.filter((comparison) => comparison.method !== 'arima' && comparison.method !== 'seasonal-arima').concat(arimaFamilySelected);
    const minimumRmse = Math.min(...eligible.map((comparison) => comparison.metrics!.rmse));
    if (best.metrics.rmse !== minimumRmse) return 'BEST 方法未按回测 RMSE 取得最优结果，不能展示比较结果。';
    if ((best.method === 'arima' || best.method === 'seasonal-arima') && !best.arimaFamilySelected) return 'BEST ARIMA 方法不是 BIC 选出的家族代表。';
  }
  return undefined;
}

function sortPredictorMethodComparisons(comparisons: readonly PredictorMethodComparison[]): Array<{ comparison: PredictorMethodComparison; rank: number }> {
  const ranked = comparisons.map((comparison, index) => ({ comparison, index }))
    .sort((left, right) => {
      const leftAvailable = left.comparison.status === 'available' && left.comparison.metrics && Number.isFinite(left.comparison.metrics.rmse);
      const rightAvailable = right.comparison.status === 'available' && right.comparison.metrics && Number.isFinite(right.comparison.metrics.rmse);
      if (leftAvailable !== rightAvailable) return leftAvailable ? -1 : 1;
      if (leftAvailable && rightAvailable && left.comparison.metrics!.rmse !== right.comparison.metrics!.rmse) {
        return left.comparison.metrics!.rmse - right.comparison.metrics!.rmse;
      }
      // Preserve engine candidate order for ties and unavailable diagnostics.
      return left.index - right.index;
    });
  let rank = 0;
  return ranked.map(({ comparison }) => ({ comparison, rank: comparison.status === 'available' && comparison.metrics && Number.isFinite(comparison.metrics.rmse) ? ++rank : 0 }));
}

function auditPredictorForCurrentWorkbook(result: PredictorResult | null, workbook: WorkbookModel, sheetCells: SheetCellMap): PredictorExportAudit {
  if (!result) return { diagnostic: '尚未生成时间序列预测结果。' };
  const audit = auditPredictorResult(result);
  if (audit.status !== 'current' || !audit.result) return { diagnostic: audit.diagnostic };
  const auditedResult = audit.result;
  const methodComparisonDiagnostic = predictorMethodComparisonDiagnostic(auditedResult);
  if (methodComparisonDiagnostic) return { diagnostic: `预测结果无效或已失效：${methodComparisonDiagnostic}` };
  const source = auditedResult.source;
  if (source.workbookId !== workbook.id || !workbook.sheets.includes(source.sheet ?? '')) {
    return { diagnostic: '当前 Predictor 结果来源工作簿或工作表与当前模型不一致。' };
  }
  if (auditedResult.selectedMethod === 'multiple-linear-regression') {
    const table = extractNumericRangeTable(sheetCells, source.range ?? '', true);
    if (!table) return { diagnostic: '当前 Predictor 结果来源区域无法在当前工作簿中读取。' };
    const definition = auditedResult.definition;
    const columns = new Map(table.columns.map((column) => [column.column, column.values]));
    if (!sameFiniteNumberArray(columns.get(definition.dependent.id), definition.dependent.values)
      || definition.predictors.some((predictor) => !sameFiniteNumberArray(columns.get(predictor.id), predictor.values))) {
      return { diagnostic: '当前 Predictor 结果来源区域已变化，结果已失效。' };
    }
  } else {
    const values = extractNumericRange(sheetCells, source.range ?? '');
    if (!sameFiniteNumberArray(values, auditedResult.definition.values)) return { diagnostic: '当前 Predictor 结果来源区域已变化，结果已失效。' };
  }
  const sourceWithPeriodRange = source as PredictorSourceWithPeriodRange;
  if (auditedResult.source.periodLabels !== undefined) {
    if (!sourceWithPeriodRange.periodLabelRange) return { diagnostic: '当前 Predictor 结果缺少期间标签来源区域，无法核验结果是否仍然有效。' };
    const periodLabels = extractPeriodLabels(sheetCells, sourceWithPeriodRange.periodLabelRange);
    // Keep label comparison exact; labels may be business periods rather than numbers.
    if (!Array.isArray(periodLabels) || periodLabels.length !== auditedResult.source.periodLabels.length || periodLabels.some((label, index) => label !== auditedResult.source.periodLabels?.[index])) {
      return { diagnostic: '当前 Predictor 结果期间标签来源区域已变化，结果已失效。' };
    }
  }
  return { result: auditedResult, diagnostic: audit.diagnostic };
}

const wizardTabLabels: Record<string, string> = {
  Welcome: '欢迎',
  'Decision Variables': '决策变量',
  Objectives: '目标',
  Constraints: '约束',
  Options: '选项',
  Results: '结果',
  'Input Data': '输入数据',
  Methods: '方法',
};

const helpTabLabels: Record<string, string> = {
  About: '关于',
  'Quick reference': '快速参考',
  Keyboard: '键盘快捷键',
  License: '许可说明',
};

const runTabLabels: Record<string, string> = {
  Trials: '试验',
  Sampling: '抽样',
  Speed: '速度',
  Options: '选项',
  Statistics: '统计量',
};

const forecastTabLabels: Record<string, string> = {
  Window: '窗口',
  Precision: '精度',
  Filter: '筛选',
  'Auto Extract': '自动提取',
};

const fitTabLabels: Record<string, string> = {
  Data: '数据源',
  Candidates: '候选分布',
  Options: '排序设置',
  Results: '结果预览',
};

const cellPrefTabLabels: Record<string, string> = {
  Assumptions: '假设',
  'Decision Variables': '决策变量',
  Forecasts: '预测',
};

const tabLabels: Record<string, string> = {
  Basic: '基础',
  All: '全部',
  Favorites: '收藏',
  List: '列表',
  Matrix: '矩阵',
  ...runTabLabels,
  ...forecastTabLabels,
  ...fitTabLabels,
  ...cellPrefTabLabels,
};

const distributionAriaLabels: Record<string, string> = {
  normal: '正态分布',
  triangular: '三角分布',
  uniform: '均匀分布',
  lognormal: '对数正态分布',
  'yes-no': '是-否分布',
  'discrete-uniform': '离散均匀分布',
  beta: '贝塔分布',
  weibull: '威布尔分布',
  exponential: '指数分布',
  poisson: '泊松分布',
  binomial: '二项分布',
  'negative-binomial': '负二项分布',
  'student-t': '学生 t 分布',
  logistic: '逻辑斯蒂分布',
  geometric: '几何分布',
  hypergeometric: '超几何分布',
  pareto: '帕累托分布',
  'maximum-extreme': '最大极值分布',
  'minimum-extreme': '最小极值分布',
  gamma: '伽马分布',
  'beta-pert': 'BetaPERT 分布',
  'piecewise-uniform-mixture': '分段均匀混合分布',
};

const distributionDefaults: Record<string, string[]> = {
  normal: ['0', '1'],
  triangular: ['0', '0.5', '1'],
  uniform: ['0', '1'],
  lognormal: ['0', '1', '0.25'],
  'yes-no': ['0.5'],
  'discrete-uniform': ['0', '10', '1'],
  beta: ['0', '1', '2', '2'],
  weibull: ['0', '1', '1.5'],
  exponential: ['1'],
  poisson: ['1'],
  binomial: ['10', '0.5'],
  'negative-binomial': ['0.5', '3'],
  'student-t': ['0', '1', '5'],
  logistic: ['0', '1'],
  geometric: ['0.5'],
  hypergeometric: ['30', '20', '40'],
  pareto: ['1', '3'],
  'maximum-extreme': ['0', '1'],
  'minimum-extreme': ['0', '1'],
  gamma: ['0', '1', '2'],
  'beta-pert': ['0', '0.5', '1'],
  'piecewise-uniform-mixture': ['16', '32', '0.8', '32', '48', '0.2'],
};

const supplementalDistributions = [
  { id: 'piecewise-uniform-mixture', name: '分段均匀混合分布', zh: '分段均匀混合分布', group: 'Basic', description: '按正权重混合一个或多个均匀区间；区间可以重叠，权重会自动归一化。', params: [] },
  { id: 'beta', name: '贝塔分布', zh: '贝塔分布', group: 'All', description: '使用最小值、最大值和两个形状参数描述有界随机变量。', params: ['最小值', '最大值', '阿尔法参数', '贝塔参数'] },
  { id: 'weibull', name: '威布尔分布', zh: '威布尔分布', group: 'All', description: '使用位置、尺度和形状参数描述寿命、故障时间或正偏变量。', params: ['位置', '尺度', '形状'] },
  { id: 'exponential', name: '指数分布', zh: '指数分布', group: 'All', description: '用平均等待时间描述非负的事件间隔，起点固定为零。', params: ['均值'] },
  { id: 'poisson', name: '泊松分布', zh: '泊松分布', group: 'All', description: '使用发生率描述给定区间内离散事件的计数。', params: ['发生率'] },
  { id: 'binomial', name: '二项分布', zh: '二项分布', group: 'All', description: '在固定次数的独立试验中统计成功次数，每次成功概率相同。', params: ['试验次数', '成功概率'] },
  { id: 'negative-binomial', name: '负二项分布', zh: '负二项分布', group: 'All', description: '达到指定成功次数所需的总试验次数，包含成功和失败。', params: ['成功概率', '目标成功次数'] },
  { id: 'student-t', name: '学生 t 分布', zh: '学生 t 分布', group: 'All', description: 'Student’s t 描述对称厚尾数据。自由度为 1 时没有期望值。', params: ['中点', '尺度', '自由度'] },
  { id: 'logistic', name: '逻辑斯蒂分布', zh: '逻辑斯蒂分布', group: 'All', description: 'Logistic 用均值和尺度描述对称连续数据。', params: ['均值', '尺度'] },
  { id: 'geometric', name: '几何分布', zh: '几何分布', group: 'All', description: '首次成功所需的总试验次数，最小值为 1。', params: ['成功概率'] },
  { id: 'hypergeometric', name: '超几何分布', zh: '超几何分布', group: 'All', description: '在有限总体中不放回抽取，统计抽中的成功个数。', params: ['总体成功个数', '抽取次数', '总体数量'] },
  { id: 'pareto', name: '帕累托分布', zh: '帕累托分布', group: 'All', description: 'Pareto 描述有正下界的重尾数据，形状不大于 1 时无有限均值。', params: ['下界', '形状'] },
  { id: 'maximum-extreme', name: '最大极值分布', zh: '最大极值分布', group: 'All', description: 'Gumbel 最大值模型，用于分期最大观测值。', params: ['最可能值', '尺度'] },
  { id: 'minimum-extreme', name: '最小极值分布', zh: '最小极值分布', group: 'All', description: 'Gumbel 最小值模型，用于分期最小观测值。', params: ['最可能值', '尺度'] },
  { id: 'gamma', name: '伽马分布', zh: '伽马分布', group: 'All', description: 'Gamma 可描述等待时间或正偏成本。自动拟合时位置固定为 0。', params: ['位置', '尺度', '形状'] },
  { id: 'beta-pert', name: 'BetaPERT 分布', zh: 'BetaPERT 分布', group: 'All', description: '用三点估计描述工期或成本，最可能值的权重为 4。', params: ['最小值', '最可能值', '最大值'] },
];

const distributionCatalog = [
  ...distributions,
  ...supplementalDistributions.filter((candidate) => !distributions.some((item) => item.id === candidate.id)),
];

const supportedFitIds = SUPPORTED_FIT_DISTRIBUTIONS;
const defaultFitIds: SupportedFitDistribution[] = ['normal', 'triangular', 'uniform', 'lognormal', 'beta', 'weibull', 'poisson', 'exponential'];



const cx = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ');

function RibbonButton({
  icon,
  label,
  sublabel,
  onClick,
  disabled,
  split,
  compact,
  accessibleLabel,
}: {
  icon: ReactNode;
  label: string;
  sublabel?: string;
  onClick: () => void;
  disabled?: boolean;
  split?: boolean;
  compact?: boolean;
  accessibleLabel?: string;
}) {
  return (
    <button
      className={cx('ribbon-command', compact && 'ribbon-command--compact')}
      onClick={onClick}
      disabled={disabled}
      type="button"
      title={`${label}${sublabel ? ` - ${sublabel}` : ''}`}
      aria-label={accessibleLabel ?? `${label}${sublabel ? `，${sublabel}` : ''}`}
    >
      <span className="ribbon-command__icon" aria-hidden="true">{icon}</span>
      <span className="ribbon-command__label">{label}</span>
      {sublabel && <span className="ribbon-command__sub">{sublabel}</span>}
      {split && <ChevronDown className="ribbon-command__split" size={12} aria-hidden="true" />}
    </button>
  );
}

function IconButton({
  label,
  children,
  onClick,
  disabled,
  active,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      className={cx('icon-button', active && 'is-active')}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      type="button"
      aria-pressed={active === undefined ? undefined : active}
    >
      {children}
    </button>
  );
}

function Modal({
  title,
  subtitle,
  icon,
  children,
  footer,
  onClose,
  size = 'medium',
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  size?: 'small' | 'medium' | 'wide' | 'large';
}) {
  const modalRef = useRef<HTMLElement>(null);
  // Every dialog gets its own heading id so assistive technology never has to
  // resolve a duplicate `dialog-title` when a dialog is mounted alongside a
  // transition or host shell.
  const dialogTitleId = useId();
  const closeHandlerRef = useRef(onClose);
  closeHandlerRef.current = onClose;
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = modalRef.current;
    const focusableSelector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';
    modal?.querySelector<HTMLElement>(focusableSelector)?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeHandlerRef.current();
        return;
      }
      if (event.key !== 'Tab' || !modal) return;
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelector));
      if (focusable.length === 0) {
        event.preventDefault();
        modal.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, []);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={modalRef} className={cx('modal', `modal--${size}`, title === '水晶球网页版' ? 'modal--welcome' : 'modal--oracle')} role="dialog" aria-modal="true" aria-labelledby={dialogTitleId} tabIndex={-1}>
        <header className="modal__header">
          <div className="modal__identity">
            {icon && <span className="modal__icon">{icon}</span>}
            <div>
              <h2 id={dialogTitleId}>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </div>
          <IconButton label="关闭窗口" onClick={onClose}><X size={18} /></IconButton>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </section>
    </div>
  );
}

function Button({
  children,
  onClick,
  variant = 'secondary',
  disabled,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return <button className={cx('button', `button--${variant}`)} onClick={onClick} disabled={disabled} type={type}>{children}</button>;
}

function navigateTabList<T extends string>(event: KeyboardEvent<HTMLButtonElement>, index: number, items: readonly T[], onChange: (value: T) => void) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const nextIndex = event.key === 'Home'
    ? 0
    : event.key === 'End'
      ? items.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
  onChange(items[nextIndex]);
  const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
  tabs?.[nextIndex]?.focus();
}

function Tabs({ items, value, onChange, label }: { items: string[]; value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((item) => (
        <button
          key={item}
          type="button"
          role="tab"
          aria-selected={value === item}
          tabIndex={value === item ? 0 : -1}
          className={cx('tab', value === item && 'is-active')}
          onClick={() => onChange(item)}
          onKeyDown={(event) => navigateTabList(event, items.indexOf(item), items, onChange)}
        >
          {tabLabels[item] ?? item}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children, error, hint, wide }: { label: string; children: ReactNode; error?: string; hint?: string; wide?: boolean }) {
  const labelledChildren = (label === '季节差分' || label === '季节移动平均') && isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, { 'aria-label': label })
    : children;
  return (
    <label className={cx('field', wide && 'field--wide')}>
      <span className="field__label">{label}</span>
      {labelledChildren}
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error" role="alert">{error}</span>}
    </label>
  );
}

function ResultBadge({ result, label, showSeed = true }: { result?: SimulationResult | null; label?: string; showSeed?: boolean }) {
  const text = label ?? (result ? (showSeed ? `计算结果 · 种子 ${result.seed}` : '计算结果') : '结果配置');
  return <span className="result-badge">{text}</span>;
}

type ResultLineageSource = SimulationResult & {
  runId?: string;
  modelHash?: string;
  resultVersion?: string;
};

type ResultLineageValues = {
  runId: string;
  modelHash: string;
  resultVersion: string;
  createdAt: string;
};

function getResultLineage(result: SimulationResult): ResultLineageValues {
  const source = result as ResultLineageSource;
  return {
    runId: typeof source.runId === 'string' && source.runId.trim() ? source.runId : '未提供谱系',
    modelHash: typeof source.modelHash === 'string' && source.modelHash.trim() ? source.modelHash : '未提供谱系',
    resultVersion: typeof source.resultVersion === 'string' && source.resultVersion.trim() ? source.resultVersion : '未提供谱系',
    createdAt: typeof source.createdAt === 'string' && !Number.isNaN(Date.parse(source.createdAt)) ? source.createdAt : '未提供谱系',
  };
}

function formatResultCount(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('zh-CN') : '—';
}

function samplingMethodLabel(method: SimulationResult['samplingMethod']) {
  return method === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛';
}

function percentileDirectionLabel(direction: SimulationResult['percentileDirection'] = 'below') {
  return direction === 'above' ? '高于某个值' : '低于某个值';
}

function percentileResultLabel(percentile: number, direction: SimulationResult['percentileDirection'] = 'below') {
  return `P${percentile}（${percentileDirectionLabel(direction)}）`;
}

function ResultLineage({ result, compact = false }: { result: SimulationResult; compact?: boolean }) {
  const lineage = getResultLineage(result);
  const missingIdentity = lineage.runId === '未提供谱系' || lineage.modelHash === '未提供谱系';
  return <section className={cx('result-lineage', compact && 'result-lineage--compact')} aria-label="运行结果谱系" data-run-id={lineage.runId} data-model-hash={lineage.modelHash} data-result-version={lineage.resultVersion} data-created-at={lineage.createdAt}>
    <div className="result-lineage__heading"><strong>运行结果谱系</strong>{missingIdentity && <span className="result-lineage__diagnostic">未提供谱系</span>}</div>
    <dl>
      <div><dt>运行标识</dt><dd title={lineage.runId}>{lineage.runId}</dd></div>
      <div><dt>模型哈希</dt><dd title={lineage.modelHash}>{lineage.modelHash}</dd></div>
      <div><dt>引擎版本</dt><dd>{result.engineVersion || '未提供'}</dd></div>
      <div><dt>结果版本</dt><dd>{lineage.resultVersion}</dd></div>
      <div><dt>生成时间</dt><dd title={lineage.createdAt}>{lineage.createdAt}</dd></div>
      <div><dt>抽样方法</dt><dd>{samplingMethodLabel(result.samplingMethod)}</dd></div>
      <div><dt>百分位方向</dt><dd>{percentileDirectionLabel(result.percentileDirection)}</dd></div>
      <div><dt>随机序列</dt><dd>{result.runConfiguration?.useSameRandomNumbers === false ? '每次重新生成' : '使用相同序列'}</dd></div>
       <div><dt>随机种子</dt><dd>{formatResultCount(result.seed)}</dd></div>
       <div><dt>试验数</dt><dd>{formatResultCount(result.completedTrials)} / {formatResultCount(result.requestedTrials)}</dd></div>
       <div><dt>计算错误</dt><dd>{formatResultCount(result.calculationErrors)}</dd></div>
    </dl>
  </section>;
}

const predictorMethodDisplayNames: Record<PredictorResult['selectedMethod'], string> = {
  naive: '朴素法',
  'moving-average': '移动平均',
  'linear-trend': '线性趋势',
  holt: 'Holt 双指数',
  'seasonal-naive': '季节性朴素',
  arima: 'ARIMA',
  'seasonal-arima': '季节 ARIMA',
  'single-exponential': '单指数平滑',
  'double-moving-average': '双重移动平均',
  'holt-winters-additive': 'Holt-Winters 加法',
  'holt-winters-multiplicative': 'Holt-Winters 乘法',
  'damped-trend': '阻尼趋势',
  'multiple-linear-regression': '多元线性回归',
};

function predictorModelSpecification(result: PredictorResult): string {
  if (result.selectedMethod === 'multiple-linear-regression') {
    return `OLS · ${result.definition.predictors.length} 个驱动变量`;
  }
  if (result.selectedMethod === 'arima') {
    const order = result.definition.arimaOrder;
    const constantLabel = order?.includeConstant === false ? '不估计差分常数项' : '估计差分常数项';
    return `ARIMA(${order?.p ?? 1},${order?.d ?? 0},${order?.q ?? 0}) · ${constantLabel}`;
  }
  if (result.selectedMethod === 'seasonal-arima') {
    const order = result.definition.seasonalArimaOrder;
    return order
      ? `SARIMA(${order.p},${order.d},${order.q})(${order.seasonalP},${order.seasonalD},${order.seasonalQ})[${order.seasonLength}]`
      : '季节 ARIMA';
  }
  if (result.selectedMethod === 'holt') {
    const model = result.holtModel;
    return model ? `Holt 双指数 · alpha=${formatResultNumber(model.alpha)} · beta=${formatResultNumber(model.beta)}` : 'Holt 双指数';
  }
  return predictorMethodDisplayNames[result.selectedMethod];
}

function predictorSelectionDiagnostic(result: PredictorResult): { label: string; detail: string; mode: string } {
  if (result.selectedMethod === 'multiple-linear-regression') {
    return {
      label: '指定模型',
      detail: '因变量使用当前区域的含截距 OLS 回归；驱动变量预测方法记录在结果定义中。',
      mode: 'regression',
    };
  }
  if (result.definition.method === 'auto') {
    return {
      label: '最佳方法',
      detail: `自动比较候选方法，并按回测 RMSE 选出“${predictorMethodDisplayNames[result.selectedMethod]}”。当前 RMSE：${formatResultNumber(result.metrics.rmse)}。`,
      mode: 'auto',
    };
  }
  return {
    label: '指定方法',
    detail: `按配置执行“${predictorMethodDisplayNames[result.selectedMethod]}”，未执行自动候选比较。`,
    mode: 'explicit',
  };
}

function PredictorLineage({ result }: { result: PredictorResult }) {
  const selection = predictorSelectionDiagnostic(result);
  const definitionMethod = result.selectedMethod === 'multiple-linear-regression' ? 'multiple-linear-regression' : result.definition.method;
  const selectedComparison = result.selectedMethod === 'multiple-linear-regression' ? undefined : result.methodComparisons?.find((comparison) => comparison.selected);
  const arimaParameterSource = selectedComparison?.arimaModel?.parameterSource;
  const holtModel = result.selectedMethod === 'holt' ? result.holtModel : selectedComparison?.holtModel;
  return <section className="result-lineage result-lineage--compact" aria-label="预测运行谱系" data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion} data-selected-method={result.selectedMethod} data-definition-method={definitionMethod} data-method-selection={selection.mode} data-arima-parameter-source={arimaParameterSource} data-holt-parameter-source={holtModel?.parameterSource} data-holt-alpha={holtModel?.alpha} data-holt-beta={holtModel?.beta}>
    <div className="result-lineage__heading"><strong>预测运行谱系</strong></div>
    <div className="predictor-lineage__method" data-method-selection={selection.mode} data-selected-method={result.selectedMethod}>
      <span className="predictor-lineage__method-badge">{selection.label}</span>
      <strong>{predictorModelSpecification(result)}</strong>
      <p>{selection.detail}</p>
      {arimaParameterSource && <p>参数来源：{arimaParameterSource === 'fixed' ? '固定参数复放（不等于自动估计 parity）' : '自主估计'}。</p>}
      {holtModel && <p>Holt 参数来源：{holtModel.parameterSource === 'fixed' ? '固定参数复放（不等于自动优化器 parity）' : '自主估计'}；alpha={formatResultNumber(holtModel.alpha)}，beta={formatResultNumber(holtModel.beta)}。</p>}
    </div>
    <dl>
      <div><dt>运行标识</dt><dd title={result.runId}>{result.runId}</dd></div>
      <div><dt>模型哈希</dt><dd title={result.modelHash}>{result.modelHash}</dd></div>
      <div><dt>引擎版本</dt><dd>{result.engineVersion}</dd></div>
      <div><dt>生成时间</dt><dd title={result.createdAt}>{result.createdAt}</dd></div>
    </dl>
  </section>;
}

function PredictorMethodGallery({ result }: { result: PredictorResult }) {
  if (result.selectedMethod === 'multiple-linear-regression' || !result.methodComparisons?.length) return null;
  const specification = (comparison: PredictorMethodComparison) => {
    if (comparison.method === 'holt' && comparison.holtModel) return `Holt 双指数 · alpha=${formatResultNumber(comparison.holtModel.alpha)} · beta=${formatResultNumber(comparison.holtModel.beta)} · ${comparison.holtModel.parameterSource === 'fixed' ? '固定参数复放' : '自主估计'}`;
    if (comparison.method === 'arima' && comparison.arimaOrder) {
      const order = comparison.arimaOrder;
      return `ARIMA(${order.p},${order.d},${order.q})${order.includeConstant === false ? ' · 不估计差分常数项' : ''}`;
    }
    if (comparison.method === 'seasonal-arima' && comparison.seasonalArimaOrder) {
      const order = comparison.seasonalArimaOrder;
      return `SARIMA(${order.p},${order.d},${order.q})(${order.seasonalP},${order.seasonalD},${order.seasonalQ})[${order.seasonLength}]`;
    }
    return predictorMethodDisplayNames[comparison.method];
  };
  const rows = sortPredictorMethodComparisons(result.methodComparisons);
  return <section className="predictor-method-gallery" aria-label="预测方法比较" data-method-gallery-count={result.methodComparisons.length} data-selected-method={result.selectedMethod} data-method-sort="rmse-ascending">
    <div className="result-lineage__heading"><strong>方法比较</strong><span>Automatic ARIMA 先按 BIC 选家族代表，再按 RMSE 与其他方法比较</span></div>
    <div className="predictor-method-gallery__scroll">
      <table className="statistics-table predictor-method-table">
        <caption>表格按回测 RMSE 展示；ARIMA/SARIMA 的最终候选由 BIC 家族选择确定，无法拟合的方法保留中文诊断。</caption>
        <thead><tr><th>排名</th><th>方法</th><th>状态</th><th>MAE</th><th>RMSE</th><th>MAPE</th><th>BIC</th><th>ARIMA 家族</th><th>选择</th></tr></thead>
        <tbody>{rows.map(({ comparison, rank }, index) => <tr key={`${comparison.method}-${index}`} data-method={comparison.method} data-method-status={comparison.status} data-method-selected={comparison.selected} data-arima-family-selected={comparison.arimaFamilySelected} data-holt-parameter-source={comparison.holtModel?.parameterSource} data-holt-alpha={comparison.holtModel?.alpha} data-holt-beta={comparison.holtModel?.beta} data-method-rank={rank}>
          <td>{rank || '—'}</td><th scope="row">{specification(comparison)}</th>
          <td>{comparison.status === 'available' ? '可比较' : <span title={comparison.diagnostic}>不可用：{comparison.diagnostic}</span>}</td>
          <td>{comparison.metrics ? formatResultNumber(comparison.metrics.mae) : '—'}</td>
          <td>{comparison.metrics ? formatResultNumber(comparison.metrics.rmse) : '—'}</td>
          <td>{comparison.metrics ? `${formatResultNumber(comparison.metrics.mape)}%` : '—'}</td>
          <td>{comparison.arimaModel ? formatResultNumber(comparison.arimaModel.bic) : '—'}</td>
          <td>{comparison.arimaFamilySelected ? 'BIC 代表' : comparison.arimaModel ? '候选' : '—'}</td>
          <td>{comparison.selected ? '最佳方法' : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

type TrialIndexAuditStatus = 'provided' | 'missing' | 'invalid' | 'inconsistent';

type TrialIndexAudit = {
  status: TrialIndexAuditStatus;
  label: string;
  detail: string;
  count: number;
  indexes?: number[];
};

function inspectTrialIndexMapping(series: SimulationSeries | undefined, completedTrials: number): TrialIndexAudit {
  if (!series) {
    return {
      status: 'missing',
      label: '未提供全局试验映射',
      detail: '旧结果或当前序列未提供 0-based 全局试验位置；不能将序列位置解释为全局试验编号。',
      count: 0,
    };
  }
  if (!Array.isArray(series.values)) {
    return {
      status: 'invalid',
      label: '结果序列值无效',
      detail: '当前结果序列缺少 values 数组，不能核验试验位置映射。',
      count: 0,
    };
  }
  if (!Array.isArray(series.trialIndexes)) {
    return {
      status: 'missing',
      label: '未提供全局试验映射',
      detail: '旧结果或当前序列未提供 0-based 全局试验位置；不能将序列位置解释为全局试验编号。',
      count: series.values.length,
    };
  }
  const indexes = series.trialIndexes;
  const valid = indexes.length === series.values.length
    && indexes.every((index, position) => Number.isSafeInteger(index)
      && index >= 0
      && index < completedTrials
      && (position === 0 || index > indexes[position - 1]!));
  if (!valid) {
    return {
      status: 'invalid',
      label: '全局试验映射无效',
      detail: '全局试验位置映射缺失、长度不一致、越界或未严格递增；不能核验结果来源。',
      count: series.values.length,
    };
  }
  return {
    status: 'provided',
    label: '已提供全局试验映射',
    detail: `${indexes.length.toLocaleString('zh-CN')} 条保留序列值对应 0-based 全局试验位置。`,
    count: indexes.length,
    indexes: [...indexes],
  };
}

function inspectTrialIndexMappings(series: SimulationSeries[], completedTrials: number): TrialIndexAudit {
  if (!series.length) return inspectTrialIndexMapping(undefined, completedTrials);
  const audits = series.map((item) => inspectTrialIndexMapping(item, completedTrials));
  const invalid = audits.find((audit) => audit.status === 'invalid');
  if (invalid) return invalid;
  if (audits.every((audit) => audit.status === 'missing')) {
    return {
      status: 'missing',
      label: '未提供全局试验映射',
      detail: '所选结果序列均未提供 0-based 全局试验位置；图表和表格按保留序列位置消费，不能解释为全局试验编号。',
      count: audits.reduce((maximum, audit) => Math.max(maximum, audit.count), 0),
    };
  }
  if (audits.some((audit) => audit.status !== 'provided')) {
    return {
      status: 'inconsistent',
      label: '全局试验映射不完整',
      detail: '所选结果序列只有部分提供全局试验位置，不能按全局试验位置对齐。',
      count: audits.reduce((maximum, audit) => Math.max(maximum, audit.count), 0),
    };
  }
  const first = audits[0].indexes ?? [];
  if (audits.some((audit) => audit.indexes?.length !== first.length || audit.indexes?.some((index, position) => index !== first[position]))) {
    return {
      status: 'inconsistent',
      label: '全局试验映射不一致',
      detail: '所选结果序列的全局试验位置不同，不能按同一试验索引对齐。',
      count: first.length,
    };
  }
  return {
    status: 'provided',
    label: '已提供全局试验映射',
    detail: `${first.length.toLocaleString('zh-CN')} 条保留序列值对应一致的 0-based 全局试验位置。`,
    count: first.length,
    indexes: [...first],
  };
}

function TrialIndexAuditNotice({ audit, announce = true }: { audit: TrialIndexAudit; announce?: boolean }) {
  const Icon = audit.status === 'provided' ? Check : Info;
  return <div className={cx('trial-index-audit', `trial-index-audit--${audit.status}`)} role={announce && audit.status !== 'provided' ? 'status' : undefined} data-trial-index-status={audit.status} data-trial-index-count={audit.count}><Icon size={14} /><span><strong>{audit.label}</strong><small>{audit.detail}</small></span></div>;
}

type ScenarioMappingStatus = 'global' | 'missing' | 'invalid' | 'inconsistent';

type ScenarioMappingAudit = {
  status: ScenarioMappingStatus;
  label: string;
  detail: string;
  indexes: number[];
};

const scenarioOperatorLabels: Record<ScenarioOperator, string> = {
  'greater-than': '大于',
  'greater-than-or-equal': '大于等于',
  'less-than': '小于',
  'less-than-or-equal': '小于等于',
  equal: '等于',
  between: '介于',
};

function inspectScenarioMapping(series: SimulationSeries[], result: SimulationResult): ScenarioMappingAudit {
  if (!series.length) return { status: 'invalid', label: '结果序列不可用', detail: '情景分析没有可用于对齐的目标或条件序列。', indexes: [] };
  const lengths = new Set(series.map((item) => item.values.length));
  if (lengths.size !== 1) return { status: 'inconsistent', label: '序列长度不一致', detail: '目标预测和条件序列长度不同，不能生成匹配试验映射。', indexes: [] };
  const mappings = series.map((item) => item.trialIndexes);
  if (mappings.every((mapping) => mapping === undefined)) {
    return {
      status: 'missing',
      label: '未提供全局试验映射',
      detail: result.calculationErrors > 0
        ? `结果序列因 ${result.calculationErrors} 个计算错误压缩；仅能记录“保留序列位置 → 全局试验号未知”。`
        : '旧结果未提供全局试验索引；匹配项仅能解释为保留序列位置。',
      indexes: [],
    };
  }
  if (mappings.some((mapping) => mapping === undefined)) {
    return { status: 'inconsistent', label: '全局试验映射不完整', detail: '目标预测与条件序列没有全部提供统一的全局试验索引。', indexes: [] };
  }
  const first = mappings[0]!;
  const valid = mappings.every((mapping) => mapping!.length === first.length
    && mapping!.every((index, position) => Number.isSafeInteger(index)
      && index >= 0
      && index < result.completedTrials
      && (position === 0 || index > mapping![position - 1]!)));
  if (!valid) return { status: 'invalid', label: '全局试验映射无效', detail: '全局试验索引存在长度不一致、越界或未严格递增，不能核验匹配来源。', indexes: [] };
  if (mappings.some((mapping) => mapping!.some((index, position) => index !== first[position]))) {
    return { status: 'inconsistent', label: '全局试验映射不一致', detail: '目标预测与条件序列的全局试验索引不同，不能按同一试验对齐。', indexes: [] };
  }
  return { status: 'global', label: '已提供全局试验映射', detail: `${first.length.toLocaleString('zh-CN')} 个保留序列位置已映射到一致的 0-based 全局试验号。`, indexes: [...first] };
}

function sameScenarioRunConfiguration(left: SimulationRunConfiguration | undefined, right: SimulationRunConfiguration | undefined): boolean {
  return Boolean(left && right)
    && left!.requestedTrials === right!.requestedTrials
    && left!.seed === right!.seed
    && left!.samplingMethod === right!.samplingMethod
    && left!.useSameRandomNumbers === right!.useSameRandomNumbers
    && left!.percentileDirection === right!.percentileDirection;
}

function scenarioResultLineageMatches(result: SimulationResult, analysis: ScenarioAnalysisResult): boolean {
  const source = analysis as ScenarioAnalysisResult & Partial<OpenModelScenarioResult> & { runId?: unknown };
  if (source.runId !== undefined && source.runId !== result.runId) return false;
  if (source.sourceRunId !== undefined && source.sourceRunId !== result.runId) return false;
  if (source.modelHash !== undefined && source.modelHash !== result.modelHash) return false;
  if (source.resultVersion !== undefined && source.resultVersion !== result.resultVersion) return false;
  if (source.runConfiguration !== undefined && !sameScenarioRunConfiguration(source.runConfiguration, result.runConfiguration)) return false;
  return analysis.totalTrials === result.completedTrials;
}

function scenarioDefinitionMatchesForm(
  definition: ScenarioAnalysisResult['definition'],
  name: string,
  targetForecastId: string,
  conditions: readonly ScenarioConditionForm[],
): boolean {
  if (definition.name !== name.trim() || definition.targetForecastId !== targetForecastId || definition.conditions.length !== conditions.length) return false;
  return definition.conditions.every((condition, index) => {
    const form = conditions[index];
    if (!form || condition.seriesId !== form.seriesId || condition.operator !== form.operator || condition.value !== Number(form.lower)) return false;
    return condition.operator === 'between'
      ? condition.upperValue === Number(form.upper)
      : condition.upperValue === undefined;
  });
}

function scenarioSeriesForDefinition(result: SimulationResult, definition: ScenarioAnalysisResult['definition']): SimulationSeries[] {
  return [
    result.forecasts[definition.targetForecastId],
    ...definition.conditions.map((condition) => result.forecasts[condition.seriesId] ?? result.assumptions[condition.seriesId]),
  ].filter((series): series is SimulationSeries => Boolean(series));
}

function scenarioSnapshotDiagnostic(snapshot: ScenarioAnalysisResult, source: SimulationResult): string | undefined {
  const boundSnapshot = snapshot as ScenarioAnalysisResult & Partial<OpenModelScenarioResult>;
  if (boundSnapshot.sourceRunId !== undefined && boundSnapshot.sourceRunId !== source.runId) return '情景分析快照来源运行标识、模型哈希或结果版本与当前仿真不一致。';
  if (boundSnapshot.modelHash !== undefined && boundSnapshot.modelHash !== source.modelHash) return '情景分析快照来源运行标识、模型哈希或结果版本与当前仿真不一致。';
  if (boundSnapshot.resultVersion !== undefined && boundSnapshot.resultVersion !== source.resultVersion) return '情景分析快照来源运行标识、模型哈希或结果版本与当前仿真不一致。';
  if (boundSnapshot.runConfiguration !== undefined && !sameScenarioRunConfiguration(boundSnapshot.runConfiguration, source.runConfiguration)) return '情景分析快照记录的来源运行配置与当前仿真不一致。';
  const series = scenarioSeriesForDefinition(source, snapshot.definition);
  if (series.length !== snapshot.definition.conditions.length + 1) return '情景分析快照定义引用了当前模型中不存在的结果序列。';
  const mappingAudit = inspectScenarioMapping(series, source);
  if (mappingAudit.status !== 'global') return `情景分析快照来源序列不可核验：${mappingAudit.detail}`;
  const audit = inspectScenarioAnalysis(snapshot, source, mappingAudit);
  return audit.status === 'global' ? undefined : audit.detail;
}

function inspectScenarioAnalysis(analysis: ScenarioAnalysisResult, result: SimulationResult, audit: ScenarioMappingAudit): ScenarioMappingAudit {
  if (!scenarioResultLineageMatches(result, analysis)) {
    return { status: 'invalid', label: '情景结果谱系不匹配', detail: `情景结果不是当前运行 ${getResultLineage(result).runId} 的结果，或其匹配/已完成分母不等于当前已完成试验数。`, indexes: [] };
  }
  if (analysis.matchedTrials < 0 || analysis.matchedTrials > analysis.totalTrials) {
    return { status: 'invalid', label: '情景匹配数量无效', detail: 'matchingTrialPairs 数量与匹配试验数不一致，不能展示或导出情景映射。', indexes: [] };
  }
  const rawPairs = (analysis as ScenarioAnalysisResult & { matchingTrialPairs?: unknown }).matchingTrialPairs;
  if (!Array.isArray(rawPairs)) {
    return { status: 'missing', label: 'matchingTrialPairs 未提供', detail: '当前是旧情景结果；未提供 retainedPosition → globalTrialIndex 映射，不从旧索引推断全局试验号。', indexes: [] };
  }
  if (rawPairs.length !== analysis.matchedTrials) {
    return { status: 'invalid', label: '情景匹配数量无效', detail: 'matchingTrialPairs 数量与匹配试验数不一致，不能展示或导出情景映射。', indexes: [] };
  }
  const pairs = scenarioPairsForDisplay(analysis);
  if (pairs.length !== rawPairs.length) {
    return { status: 'invalid', label: 'matchingTrialPairs 无效', detail: '匹配试验映射包含无效的保留位置或全局试验号，不能核验来源。', indexes: [] };
  }
  const retainedLimit = analysis.forecast.values.length;
  const seenRetained = new Set<number>();
  for (const pair of pairs) {
    if (pair.retainedPosition < 0 || pair.retainedPosition >= retainedLimit || seenRetained.has(pair.retainedPosition)) {
      return { status: 'invalid', label: 'matchingTrialPairs 保留位置无效', detail: '匹配试验映射的 retainedPosition 重复、越界或不是 0-based 保留序列位置。', indexes: [] };
    }
    seenRetained.add(pair.retainedPosition);
    if (pair.globalTrialIndex !== null && (pair.globalTrialIndex < 0 || pair.globalTrialIndex >= result.completedTrials)) {
      return { status: 'invalid', label: 'matchingTrialPairs 全局试验号无效', detail: '匹配试验映射的 globalTrialIndex 越界，不能核验当前运行来源。', indexes: [] };
    }
  }
  if (pairs.length > 1 && pairs.some((pair, index) => index > 0 && pair.retainedPosition <= pairs[index - 1]!.retainedPosition)) {
    return { status: 'invalid', label: 'matchingTrialPairs 顺序无效', detail: '匹配试验映射的 retainedPosition 未严格递增，不能按保留序列位置展示。', indexes: [] };
  }
  return scenarioPairAudit(analysis, audit);
}

function scenarioMappingNotice(audit: ScenarioMappingAudit) {
  const tone = audit.status === 'global' ? 'notice--success' : audit.status === 'missing' ? 'notice--warning' : 'notice--danger';
  return <div className={cx('notice', tone, 'scenario-mapping-notice')} role={audit.status === 'global' ? undefined : 'status'} data-matching-trial-pairs-status={audit.status} data-mapping-status={audit.status}><Info size={16} /><span><strong>{audit.label}</strong><small>{audit.detail}</small></span></div>;
}

function scenarioPairsForDisplay(analysis: ScenarioAnalysisResult): ScenarioTrialPair[] {
  const candidate = (analysis as ScenarioAnalysisResult & { matchingTrialPairs?: unknown }).matchingTrialPairs;
  if (!Array.isArray(candidate)) return [];
  return candidate.filter((pair): pair is ScenarioTrialPair => Boolean(pair)
    && Number.isSafeInteger((pair as ScenarioTrialPair).retainedPosition)
    && ((pair as ScenarioTrialPair).globalTrialIndex === null || Number.isSafeInteger((pair as ScenarioTrialPair).globalTrialIndex)));
}

function scenarioPairAudit(analysis: ScenarioAnalysisResult, audit: ScenarioMappingAudit): ScenarioMappingAudit {
  const rawPairs = (analysis as ScenarioAnalysisResult & { matchingTrialPairs?: unknown }).matchingTrialPairs;
  if (!Array.isArray(rawPairs)) {
    return { status: 'missing', label: 'matchingTrialPairs 未提供', detail: '当前是旧情景结果；未提供 retainedPosition → globalTrialIndex 映射，不从旧索引推断全局试验号。', indexes: [] };
  }
  const pairs = scenarioPairsForDisplay(analysis);
  if (pairs.length !== rawPairs.length) {
    return { status: 'invalid', label: 'matchingTrialPairs 无效', detail: '匹配试验映射包含无效的保留位置或全局试验号，不能核验来源。', indexes: [] };
  }
  if (!pairs.length) return audit;
  const hasUnknown = pairs.some((pair) => pair.globalTrialIndex === null);
  const hasGlobal = pairs.some((pair) => pair.globalTrialIndex !== null);
  if (hasUnknown && hasGlobal) return { status: 'inconsistent', label: 'matchingTrialPairs 映射不一致', detail: '匹配结果同时包含已知和未知全局试验号，不能宣称完整全局对齐。', indexes: [] };
  if (hasUnknown) return { status: 'missing', label: '全局试验号未知', detail: 'matchingTrialPairs 仅保留 retainedPosition；globalTrialIndex 为 null，不能从位置推断全局试验号。', indexes: [] };
  return audit.status === 'global'
    ? audit
    : { status: audit.status, label: audit.label, detail: audit.detail, indexes: [] };
}

function scenarioConditionText(condition: ScenarioAnalysisResult['definition']['conditions'][number]) {
  return condition.operator === 'between'
    ? `${scenarioOperatorLabels[condition.operator]} ${formatResultNumber(condition.value)} 至 ${formatResultNumber(condition.upperValue)}`
    : `${scenarioOperatorLabels[condition.operator]} ${formatResultNumber(condition.value)}`;
}

function scenarioSummaryCsv(workbookName: string, result: SimulationResult, analysis: ScenarioAnalysisResult, audit: ScenarioMappingAudit) {
  const escape = (value: unknown) => {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lineage = getResultLineage(result);
  const pairAudit = inspectScenarioAnalysis(analysis, result, audit);
  const matchingTrialPairs = scenarioPairsForDisplay(analysis);
  const rows: string[][] = [
    ['字段', '值', '备注'],
    ['情景名称', analysis.definition.name, '全部条件同时满足'],
    ['目标预测', analysis.forecast.name, analysis.forecast.id],
    ['匹配试验数', String(analysis.matchedTrials), `已完成试验 ${analysis.totalTrials}`],
    ['匹配概率', `${(analysis.probability * 100).toFixed(6)}%`, '分母为已完成试验'],
    ['试验映射状态', pairAudit.label, pairAudit.detail],
    ['运行标识', lineage.runId, '当前真实仿真结果'],
    ['模型哈希', lineage.modelHash, '当前真实仿真结果'],
    ['Oracle 黄金状态', '未提供', '自主结果不代表 Crystal Ball 一致'],
  ];
  analysis.definition.conditions.forEach((condition, index) => rows.push([`条件 ${index + 1}`, condition.seriesId, scenarioConditionText(condition)]));
  matchingTrialPairs.forEach((pair) => rows.push([
    'matchingTrialPairs',
    pair.globalTrialIndex === null ? '' : String(pair.globalTrialIndex),
    pair.globalTrialIndex === null
      ? `保留序列位置 ${pair.retainedPosition + 1}；全局试验号未知（globalTrialIndex=null）`
      : `保留序列位置 ${pair.retainedPosition + 1}；0-based 全局试验号`,
  ]));
  if (!matchingTrialPairs.length && analysis.matchedTrials > 0) rows.push(['matchingTrialPairs', '', '旧结果未提供映射，未从 matchingTrialIndexes 推断全局试验号']);
  if (analysis.matchedTrials > 0) {
    rows.push(['目标均值', formatResultNumber(analysis.forecast.statistics.mean), '仅匹配试验'], ['P90', formatResultNumber(analysis.forecast.statistics.percentiles.p90), '仅匹配试验']);
  }
  const base = workbookName.replace(/\.(?:xlsx|xlsm|cbw\.json)$/i, '').replace(/[\\/:*?"<>|]/g, '_').trim() || '模型';
  return { fileName: `${base}-${analysis.definition.name}-情景摘要.csv`, csv: `\uFEFF${rows.map((row) => row.map(escape).join(',')).join('\r\n')}\r\n` };
}

type OptimizationUiStatus = 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
type PredictorUiStatus = 'idle' | 'running' | 'completed' | 'cancelled' | 'failed';
type PredictorResultOrigin = 'server' | 'offline' | 'snapshot';
type OptimizationAlgorithm = OptimizationResult['configuration']['algorithm'];
type OptimizationPhase = NonNullable<OptimizationEvaluation['phase']>;

type OptimizationVariableForm = {
  lower: string;
  upper: string;
  /** Empty means a true continuous range and requires deterministic-adaptive. */
  step: string;
  /** Preserved even when the UI presents it as a read-only anchor. */
  initialValue: string;
};

type OptimizationProgress = {
  evaluated: number;
  feasible: number;
  phase: OptimizationPhase | 'preparing';
  maximum: number;
  kind?: 'actual-evaluations' | 'task-work-units';
};

type OptimizationResultAudit = {
  status: 'empty' | 'running' | 'completed' | 'cancelled' | 'no-feasible' | 'invalid';
  label: string;
  detail: string;
};

type OptimizationResultContext = {
  sourceModelId: string;
  sourceModelName: string;
  modelHash: string;
  engineVersion: string;
  maximumEvaluations: number;
  algorithm: OptimizationAlgorithm;
};

type OptimizationUiSnapshotConfig = {
  name: string;
  targetId: string;
  direction: 'maximize' | 'minimize' | 'target';
  targetValue: string;
  additionalTargetId: string;
  additionalDirection: 'maximize' | 'minimize';
  algorithm: OptimizationAlgorithm;
  ranges: Record<string, OptimizationVariableForm>;
  maximumEvaluations: string;
  constraintEnabled: boolean;
  constraintForecastId: string;
  constraintOperator: 'less-than-or-equal' | 'greater-than-or-equal' | 'equal' | 'between';
  constraintValue: string;
  constraintUpper: string;
};

function optimizationSnapshotUiConfig(result: OptimizationResult, decisions: ModelObject[], forecasts: ModelObject[]): OptimizationUiSnapshotConfig | string {
  const variables = result.definition.variables;
  if (variables.length !== decisions.length || variables.some((variable, index) => variable.id !== decisions[index]?.id || variable.name !== decisions[index]?.name)) return '优化快照的决策变量与当前工作簿不一致。';
  const forecastIds = new Set(forecasts.map((forecast) => forecast.id));
  const objectives = [result.definition.objective, ...(result.definition.objectives ?? []).filter((candidate) => candidate.forecastId !== result.definition.objective.forecastId || candidate.direction !== result.definition.objective.direction || candidate.targetValue !== result.definition.objective.targetValue)];
  if (objectives.length > 2 || !objectives.every((objective) => forecastIds.has(objective.forecastId))) return '优化快照的目标预测与当前工作簿不一致。';
  const additional = objectives[1];
  if (additional && additional.direction === 'target') return '优化快照的第二目标方向不能恢复到当前界面。';
  if (result.definition.constraints.length > 1 || result.definition.constraints.some((constraint) => !forecastIds.has(constraint.forecastId))) return '优化快照的约束与当前工作簿不一致或超过当前界面支持范围。';
  const constraint = result.definition.constraints[0];
  const ranges: OptimizationUiSnapshotConfig['ranges'] = {};
  for (const variable of variables) {
    const range = variable.range as { lower: number; upper: number; step?: number } | undefined;
    let lower: number;
    let upper: number;
    let step: number | undefined;
    if (range) {
      lower = range.lower;
      upper = range.upper;
      step = range.step;
    } else {
      if (result.configuration.algorithm !== 'deterministic-grid') return `优化快照变量“${variable.name}”缺少可恢复的自适应范围。`;
      const values = variable.values;
      if (!values?.length || values.some((value) => !Number.isFinite(value))) return `优化快照变量“${variable.name}”不能恢复为当前界面范围。`;
      lower = values[0]!;
      upper = values[values.length - 1]!;
      step = values.length === 1 ? 1 : values[1]! - lower;
      const generated = generateDecisionValues(lower, upper, step);
      if (step <= 0 || generated.length !== values.length || generated.some((value, index) => value !== values[index])) return `优化快照变量“${variable.name}”不是可无歧义迁移的等步长 legacy 网格。`;
    }
    if (![lower, upper].every(Number.isFinite) || lower > upper || (step !== undefined && (!Number.isFinite(step) || step <= 0))) return `优化快照变量“${variable.name}”范围无效。`;
    if (step === undefined && result.configuration.algorithm !== 'deterministic-adaptive') return `优化快照变量“${variable.name}”是连续范围，但算法不是 deterministic-adaptive。`;
    if (variable.initialValue !== undefined && !Number.isFinite(variable.initialValue)) return `优化快照变量“${variable.name}”初始锚点无效。`;
    ranges[variable.id] = {
      lower: String(lower),
      upper: String(upper),
      step: step === undefined ? '' : String(step),
      initialValue: variable.initialValue === undefined ? '' : String(variable.initialValue),
    };
  }
  return {
    name: result.definition.name,
    targetId: result.definition.objective.forecastId,
    direction: result.definition.objective.direction,
    targetValue: String(result.definition.objective.targetValue ?? 0),
    additionalTargetId: additional?.forecastId ?? '',
    additionalDirection: additional?.direction === 'maximize' ? 'maximize' : 'minimize',
    algorithm: result.configuration.algorithm,
    ranges,
    maximumEvaluations: String(result.configuration.maximumEvaluations),
    constraintEnabled: Boolean(constraint),
    constraintForecastId: constraint?.forecastId ?? '',
    constraintOperator: constraint?.operator ?? 'less-than-or-equal',
    constraintValue: String(constraint?.value ?? 0),
    constraintUpper: String(constraint?.upperValue ?? 100),
  };
}

const successfulOptimizationTerminationReasons = new Set<OptimizationTerminationReason>(['exhausted-search-space', 'evaluation-budget-reached', 'converged']);

function optimizationAlgorithmLabel(algorithm: OptimizationAlgorithm) {
  return algorithm === 'deterministic-grid' ? '确定性网格搜索' : '确定性自适应搜索';
}

function optimizationTerminationLabel(reason: OptimizationTerminationReason) {
  const labels: Record<OptimizationTerminationReason, string> = {
    'exhausted-search-space': '搜索空间已完成',
    'evaluation-budget-reached': '达到评估预算',
    converged: '细化已收敛',
    cancelled: '用户取消',
    'evaluator-error': '求值器错误',
    'invalid-configuration': '配置无效',
  };
  return labels[reason];
}

function optimizationPhaseLabel(phase: OptimizationProgress['phase']) {
  const labels: Record<OptimizationProgress['phase'], string> = {
    preparing: '准备候选',
    anchor: '确定性锚点',
    exploration: '低差异探索',
    refinement: '局部细化',
    'exhaustive-fill': '离散空间补全',
  };
  return labels[phase];
}

function inspectOptimizationResult(result: OptimizationResult | null, status: OptimizationUiStatus = 'idle', context?: OptimizationResultContext): OptimizationResultAudit {
  if (status === 'running') return { status: 'running', label: '正在求解', detail: '正在使用当前工作簿 evaluator 评估确定性候选；尚未生成可消费结果。' };
  if (!result) {
    return status === 'error'
      ? { status: 'invalid', label: '未生成优化结果', detail: '优化计算失败或配置未通过校验，未生成 best、Pareto 前沿或伪造评估结果。' }
      : status === 'cancelled'
        ? { status: 'cancelled', label: '优化已取消', detail: '优化在候选边界停止；不展示 best 或 Pareto 前沿。' }
        : { status: 'empty', label: '尚未运行优化', detail: '完成配置后运行优化，结果将来自当前工作簿 evaluator。' };
  }
  if (!result.optimizationRunId.trim() || result.resultVersion !== OPTIMIZATION_RESULT_VERSION || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash) || Number.isNaN(Date.parse(result.createdAt)) || !result.engineVersion.trim() || result.randomness !== 'none') {
    return { status: 'invalid', label: '优化结果谱系无效', detail: '优化运行标识、模型哈希、版本、生成时间或无随机性标记不完整。' };
  }
  if (context && (result.sourceModelId !== context.sourceModelId || result.sourceModelName !== context.sourceModelName || result.modelHash !== context.modelHash || result.engineVersion !== context.engineVersion || result.configuration.maximumEvaluations !== context.maximumEvaluations || result.configuration.algorithm !== context.algorithm)) {
    return { status: 'invalid', label: '优化结果来源不一致', detail: '优化结果与当前工作簿、模型定义或最大评估次数不一致，或算法配置已变化。' };
  }
  const objectives = [result.definition.objective, ...(result.definition.objectives ?? []).filter((candidate) => candidate.forecastId !== result.definition.objective.forecastId || candidate.direction !== result.definition.objective.direction || candidate.targetValue !== result.definition.objective.targetValue)];
  const variableIds = result.definition.variables.map((variable) => variable.id);
  if (objectives.length < 1 || objectives.length > 2
    || objectives.some((objective) => !objective.forecastId?.trim() || !['maximize', 'minimize', 'target'].includes(objective.direction) || (objective.direction === 'target' && !Number.isFinite(objective.targetValue)))
    || variableIds.length < 1 || new Set(variableIds).size !== variableIds.length
    || result.definition.variables.some((variable) => !variable.id.trim() || !variable.name.trim())
    || !Array.isArray(result.definition.constraints)
    || result.definition.constraints.some((constraint) => !constraint.forecastId?.trim() || !['less-than-or-equal', 'greater-than-or-equal', 'equal', 'between'].includes(constraint.operator) || !Number.isFinite(constraint.value) || (constraint.operator === 'between' && (!Number.isFinite(constraint.upperValue) || constraint.upperValue! < constraint.value)))) {
    return { status: 'invalid', label: '优化定义无效', detail: '变量、目标或约束定义不完整，不能消费该结果。' };
  }
  type AuditedDomain = { contains: (value: number) => boolean; count: number | null };
  const domains = new Map<string, AuditedDomain>();
  let expectedSearchSpace: number | null = 1;
  for (const variable of result.definition.variables) {
    const hasValues = Array.isArray(variable.values);
    const hasRange = variable.range !== undefined;
    if (hasValues === hasRange) return { status: 'invalid', label: '优化变量定义无效', detail: `变量“${variable.name}”必须且只能提供离散值或范围。` };
    let domain: AuditedDomain;
    if (hasValues) {
      const values = variable.values!;
      if (!values.length || values.some((value) => !Number.isFinite(value)) || new Set(values).size !== values.length) return { status: 'invalid', label: '优化变量定义无效', detail: `变量“${variable.name}”的离散值无效。` };
      const allowed = new Set(values);
      domain = { contains: (value) => allowed.has(value), count: values.length };
    } else {
      const { lower, upper, step } = variable.range!;
      if (![lower, upper].every(Number.isFinite) || lower > upper || (step !== undefined && (!Number.isFinite(step) || step <= 0)) || (step === undefined && result.configuration.algorithm !== 'deterministic-adaptive')) return { status: 'invalid', label: '优化变量范围无效', detail: `变量“${variable.name}”的上下限或步长与算法不兼容。` };
      if (step === undefined) {
        domain = { contains: (value) => Number.isFinite(value) && value >= lower && value <= upper, count: null };
      } else {
        const scale = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(step));
        const normalizedStep = step / scale;
        const rawCount = (upper / scale - lower / scale) / normalizedStep;
        const roundedCount = Math.round(rawCount);
        const tolerance = Number.EPSILON * Math.max(1, Math.abs(rawCount)) * 32;
        const count = (Math.abs(rawCount - roundedCount) <= tolerance ? roundedCount : Math.floor(rawCount)) + 1;
        if (!Number.isSafeInteger(count) || count < 1 || count > 1_000_000) return { status: 'invalid', label: '优化变量范围无效', detail: `变量“${variable.name}”的离散范围大小无效。` };
        domain = { contains: (value) => {
          if (!Number.isFinite(value) || value < lower || value > upper) return false;
          const position = (value / scale - lower / scale) / normalizedStep;
          return Math.abs(position - Math.round(position)) <= 1e-9 * Math.max(1, Math.abs(position));
        }, count };
      }
    }
    if (variable.initialValue !== undefined && (!Number.isFinite(variable.initialValue) || !domain.contains(variable.initialValue))) return { status: 'invalid', label: '优化初始锚点无效', detail: `变量“${variable.name}”的初始锚点不属于定义域。` };
    domains.set(variable.id, domain);
    if (expectedSearchSpace !== null) {
      if (domain.count === null || expectedSearchSpace > Math.floor(Number.MAX_SAFE_INTEGER / domain.count)) expectedSearchSpace = null;
      else expectedSearchSpace *= domain.count;
    }
  }
  const expectedVersion = result.configuration.algorithm === 'deterministic-grid' ? OPTIMIZATION_GRID_ALGORITHM_VERSION : OPTIMIZATION_ADAPTIVE_ALGORITHM_VERSION;
  const expectedOrder = result.configuration.algorithm === 'deterministic-grid' ? 'cartesian-model-order' : 'deterministic-anchor-low-discrepancy-refinement';
  const policy = result.configuration.adaptivePolicy;
  const expectedAdaptivePolicy = result.configuration.algorithm === 'deterministic-adaptive'
    ? createAdaptivePolicy(result.configuration.maximumEvaluations, result.definition.variables.length)
    : undefined;
  const invalidAdaptivePolicy = result.configuration.algorithm === 'deterministic-adaptive' && (!policy
    || !Number.isFinite(policy.explorationQuota) || policy.explorationQuota <= 0 || policy.explorationQuota > 1
    || !Number.isSafeInteger(policy.startCount) || policy.startCount < 1
    || !Number.isFinite(policy.initialRefinementScale) || policy.initialRefinementScale <= 0
    || !Number.isFinite(policy.shrinkFactor) || policy.shrinkFactor <= 0 || policy.shrinkFactor >= 1
    || !Number.isFinite(policy.minimumScale) || policy.minimumScale <= 0 || policy.minimumScale > policy.initialRefinementScale
    || !Number.isFinite(policy.improvementTolerance) || policy.improvementTolerance < 0
    || Object.entries(expectedAdaptivePolicy!).some(([key, value]) => policy[key as keyof typeof policy] !== value));
  if (result.configuration.algorithmVersion !== expectedVersion
    || result.configuration.evaluationOrder !== expectedOrder
    || (result.configuration.algorithm === 'deterministic-grid' && policy !== undefined)
    || invalidAdaptivePolicy
    || result.configuration.objectiveCount !== objectives.length
    || result.configuration.variableOrder.length !== variableIds.length
    || result.configuration.variableOrder.some((id, index) => id !== variableIds[index])) {
    return { status: 'invalid', label: '优化运行配置无效', detail: '优化算法版本、评估顺序、adaptive policy、变量顺序或目标数量与结果定义不一致。' };
  }
  if (![result.totalCombinations, result.evaluatedCombinations, result.feasibleCombinations, result.configuration.maximumEvaluations].every((value) => Number.isSafeInteger(value) && value >= 0)
    || result.configuration.maximumEvaluations < 1
    || result.evaluatedCombinations > result.configuration.maximumEvaluations
    || result.feasibleCombinations > result.evaluatedCombinations
    || result.evaluations.length !== result.evaluatedCombinations
    || (result.searchSpaceSize !== null && (!Number.isSafeInteger(result.searchSpaceSize) || result.searchSpaceSize < 1))) {
    return { status: 'invalid', label: '优化结果计数无效', detail: '搜索空间、预算、评估数、可行评估数或评估明细不一致，不能展示 best 或 Pareto 前沿。' };
  }
  if (result.searchSpaceSize !== expectedSearchSpace) {
    return { status: 'invalid', label: '优化搜索空间无效', detail: '结果声明的搜索空间与变量定义域不一致。' };
  }
  if (result.configuration.algorithm === 'deterministic-grid' && (result.searchSpaceSize === null || result.totalCombinations !== result.searchSpaceSize || result.evaluatedCombinations > result.searchSpaceSize)) {
    return { status: 'invalid', label: '网格搜索空间无效', detail: '确定性网格结果必须提供一致的离散搜索空间和已评估候选计数。' };
  }
  if (result.configuration.algorithm === 'deterministic-adaptive' && result.exhaustive) {
    return { status: 'invalid', label: '自适应结果错误标记为穷举', detail: 'deterministic-adaptive 永远是非穷举结果，不能声明全局最优。' };
  }
  if (result.configuration.algorithm === 'deterministic-adaptive' && result.totalCombinations !== (result.searchSpaceSize ?? result.configuration.maximumEvaluations)) {
    return { status: 'invalid', label: '自适应搜索边界无效', detail: '自适应结果的搜索空间或评估预算边界与运行配置不一致。' };
  }
  const invalidEvaluation = result.evaluations.find((evaluation, index) => evaluation.evaluationIndex !== index
    || !Number.isFinite(evaluation.objectiveValue)
    || !Array.isArray(evaluation.objectiveValues)
    || evaluation.objectiveValues.length !== result.configuration.objectiveCount
    || evaluation.objectiveValues.some((value) => !Number.isFinite(value))
    || Object.values(evaluation.values).some((value) => !Number.isFinite(value))
    || Object.values(evaluation.forecasts).some((value) => !Number.isFinite(value))
    || variableIds.some((id) => !Number.isFinite(evaluation.values[id]) || !domains.get(id)!.contains(evaluation.values[id]!))
    || Object.keys(evaluation.values).some((id) => !variableIds.includes(id))
    || !objectives.every((objective, objectiveIndex) => evaluation.forecasts[objective.forecastId] === evaluation.objectiveValues[objectiveIndex])
    || evaluation.objectiveValue !== evaluation.objectiveValues[0]
    || typeof evaluation.feasible !== 'boolean'
    || !Array.isArray(evaluation.violations)
    || evaluation.feasible !== (evaluation.violations.length === 0)
    || !evaluation.phase
    || (result.configuration.algorithm === 'deterministic-grid' && evaluation.phase !== 'exhaustive-fill')
    || (evaluation.parentEvaluationIndex !== undefined && (!Number.isSafeInteger(evaluation.parentEvaluationIndex) || evaluation.parentEvaluationIndex < 0 || evaluation.parentEvaluationIndex >= index))
    || (evaluation.startId !== undefined && (!Number.isSafeInteger(evaluation.startId) || evaluation.startId < 0))
    || !Array.isArray(evaluation.constraintDetails)
    || evaluation.constraintDetails.length !== result.definition.constraints.length
    || !Number.isFinite(evaluation.totalViolation) || evaluation.totalViolation! < 0
    || evaluation.constraintDetails.some((detail, constraintIndex) => {
      const constraint = result.definition.constraints[constraintIndex]!;
      const forecastValue = evaluation.forecasts[constraint.forecastId];
      const expectedActualValue = Number.isFinite(forecastValue) ? Number(forecastValue) : null;
      const expectedViolation = expectedActualValue === null
        ? Number.MAX_VALUE
        : constraint.operator === 'less-than-or-equal'
          ? Math.max(0, expectedActualValue - constraint.value)
          : constraint.operator === 'greater-than-or-equal'
            ? Math.max(0, constraint.value - expectedActualValue)
            : constraint.operator === 'equal'
              ? Math.abs(expectedActualValue - constraint.value)
              : Math.max(0, constraint.value - expectedActualValue, expectedActualValue - Number(constraint.upperValue));
      return detail.forecastId !== constraint.forecastId || detail.operator !== constraint.operator || detail.value !== constraint.value || detail.upperValue !== constraint.upperValue || detail.actualValue !== expectedActualValue || detail.violation !== expectedViolation || detail.satisfied !== (expectedViolation <= 1e-10);
    })
    || evaluation.totalViolation !== evaluation.constraintDetails.reduce((sum, detail) => Math.min(Number.MAX_VALUE, sum + detail.violation), 0)
    || evaluation.violations.length !== evaluation.constraintDetails.filter((detail) => !detail.satisfied).length
    || evaluation.feasible !== evaluation.constraintDetails.every((detail) => detail.satisfied));
  if (invalidEvaluation) {
    return { status: 'invalid', label: '优化评估结果无效', detail: '评估索引、阶段、目标、决策值或约束状态不完整，不能展示伪造最优解。' };
  }
  const countedFeasible = result.evaluations.filter((evaluation) => evaluation.feasible).length;
  if (countedFeasible !== result.feasibleCombinations) {
    return { status: 'invalid', label: '约束统计不一致', detail: '可行评估数与逐候选 evaluator 返回的约束状态不一致，不能展示最优解。' };
  }
  const successful = successfulOptimizationTerminationReasons.has(result.terminationReason);
  if (result.stopped !== (result.terminationReason === 'cancelled') || (!successful && (result.best !== null || result.paretoFrontier.length > 0))) {
    return { status: 'invalid', label: '优化终态门禁无效', detail: '停止原因与 best/Pareto 门禁不一致，非成功运行不能展示最优结果。' };
  }
  if (result.configuration.algorithm === 'deterministic-grid' && successful && (result.exhaustive !== true || result.terminationReason !== 'exhausted-search-space' || result.evaluatedCombinations !== result.searchSpaceSize)) {
    return { status: 'invalid', label: '网格成功终态无效', detail: '成功的确定性网格运行必须完整评估全部离散搜索空间。' };
  }
  if (result.configuration.algorithm === 'deterministic-grid' && result.terminationReason === 'cancelled' && (result.exhaustive || result.evaluatedCombinations >= result.searchSpaceSize!)) {
    return { status: 'invalid', label: '网格取消终态无效', detail: '取消的网格运行必须在候选边界提前停止，并保持 best/Pareto 为空。' };
  }
  if (result.terminationReason === 'evaluation-budget-reached' && result.evaluatedCombinations !== result.configuration.maximumEvaluations) {
    return { status: 'invalid', label: '评估预算终态无效', detail: '预算终态的评估数必须等于最大评估次数。' };
  }
  if (result.terminationReason === 'exhausted-search-space' && (result.searchSpaceSize === null || result.evaluatedCombinations !== result.searchSpaceSize)) {
    return { status: 'invalid', label: '搜索空间终态无效', detail: '空间耗尽终态必须提供并完成全部有限离散候选。' };
  }
  if (!successful) {
    return result.terminationReason === 'cancelled'
      ? { status: 'cancelled', label: '优化已取消', detail: `已评估 ${result.evaluatedCombinations.toLocaleString('zh-CN')} / ${result.configuration.maximumEvaluations.toLocaleString('zh-CN')} 次；不展示 best 或 Pareto 前沿。` }
      : { status: 'invalid', label: optimizationTerminationLabel(result.terminationReason), detail: '本次运行不是成功终态；仅保留审计信息，不展示 best 或 Pareto 前沿。' };
  }
  const evaluationsByIndex = new Map(result.evaluations.map((evaluation) => [evaluation.evaluationIndex!, evaluation]));
  const belongsToRun = (evaluation: OptimizationEvaluation) => {
    if (!Number.isSafeInteger(evaluation.evaluationIndex)) return false;
    const source = evaluationsByIndex.get(evaluation.evaluationIndex!);
    return Boolean(source && optimizationEvaluationKey(source, variableIds) === optimizationEvaluationKey(evaluation, variableIds));
  };
  if (result.paretoFrontier.some((evaluation) => !evaluation.feasible || !belongsToRun(evaluation)) || new Set(result.paretoFrontier.map((evaluation) => evaluation.evaluationIndex)).size !== result.paretoFrontier.length) {
    return { status: 'invalid', label: 'Pareto 前沿无效', detail: 'Pareto 前沿包含不可行候选、重复索引或不属于当前运行的评估，不能展示。' };
  }
  if (!result.best) {
    return result.feasibleCombinations === 0 && result.paretoFrontier.length === 0
      ? { status: 'no-feasible', label: '没有可行评估', detail: `已评估 ${result.evaluatedCombinations.toLocaleString('zh-CN')} 次，预算内没有候选满足当前约束。` }
      : { status: 'invalid', label: '最优结果缺失', detail: '评估明细包含可行候选但未提供 best，不能展示伪造的最优变量或目标值。' };
  }
  if (!result.best.feasible || !belongsToRun(result.best)) {
    return { status: 'invalid', label: 'best 结果无效', detail: 'best 不是当前运行中已评估的可行候选，不能展示。' };
  }
  if (result.configuration.objectiveCount === 2 && !result.paretoFrontier.length) {
    return { status: 'invalid', label: 'Pareto 前沿缺失', detail: '双目标成功运行包含可行评估，但没有同源 Pareto 前沿。' };
  }
  const scope = result.exhaustive ? '已完成全部离散搜索空间' : '已完成预算内确定性搜索（非穷举）';
  return { status: 'completed', label: '优化已完成', detail: `${scope}，共评估 ${result.evaluatedCombinations.toLocaleString('zh-CN')} 次并找到当前最佳可行候选。` };
}

function optimizationAttributes(result: OptimizationResult) {
  return {
    'data-optimization-run-id': result.optimizationRunId,
    'data-source-model-id': result.sourceModelId,
    'data-source-model-name': result.sourceModelName,
    'data-model-hash': result.modelHash,
    'data-result-version': result.resultVersion,
    'data-created-at': result.createdAt,
    'data-engine-version': result.engineVersion,
    'data-maximum-evaluations': result.configuration.maximumEvaluations,
    'data-algorithm': result.configuration.algorithm,
    'data-algorithm-version': result.configuration.algorithmVersion,
    'data-evaluation-order': result.configuration.evaluationOrder,
    'data-objective-count': result.configuration.objectiveCount,
    'data-search-space-size': result.searchSpaceSize ?? 'continuous',
    'data-exhaustive': String(result.exhaustive),
    'data-termination-reason': result.terminationReason,
    'data-evaluated-combinations': result.evaluatedCombinations,
    'data-evaluated-count': result.evaluatedCombinations,
    'data-feasible-combinations': result.feasibleCombinations,
    'data-feasible-count': result.feasibleCombinations,
    'data-randomness': result.randomness,
  };
}

function optimizationDirectionLabel(direction: OptimizationResult['definition']['objective']['direction']) {
  return direction === 'maximize' ? '最大化' : direction === 'minimize' ? '最小化' : '接近目标值';
}

function optimizationEvaluationKey(evaluation: OptimizationEvaluation, variableIds: string[]) {
  return JSON.stringify([
    evaluation.evaluationIndex,
    variableIds.map((id) => evaluation.values[id]),
    Object.entries(evaluation.forecasts).sort(([left], [right]) => left.localeCompare(right)),
    evaluation.objectiveValue,
    evaluation.objectiveValues,
    evaluation.feasible,
    evaluation.violations,
    evaluation.phase,
    evaluation.startId,
    evaluation.parentEvaluationIndex,
    evaluation.constraintDetails,
    evaluation.totalViolation,
  ]);
}

function OptimizationParetoChart({ result, forecasts }: { result: OptimizationResult; forecasts: ModelObject[] }) {
  const objectives = [result.definition.objective, ...(result.definition.objectives ?? []).filter((candidate) => candidate.forecastId !== result.definition.objective.forecastId || candidate.direction !== result.definition.objective.direction || candidate.targetValue !== result.definition.objective.targetValue)];
  if (objectives.length !== 2) return null;
  const points = result.evaluations.filter((evaluation) => evaluation.feasible);
  if (!points.length) return null;
  const [horizontal, vertical] = objectives;
  let minimumX = Number.POSITIVE_INFINITY;
  let maximumX = Number.NEGATIVE_INFINITY;
  let minimumY = Number.POSITIVE_INFINITY;
  let maximumY = Number.NEGATIVE_INFINITY;
  for (const evaluation of points) {
    const horizontalValue = evaluation.objectiveValues[0]!;
    const verticalValue = evaluation.objectiveValues[1]!;
    minimumX = Math.min(minimumX, horizontalValue);
    maximumX = Math.max(maximumX, horizontalValue);
    minimumY = Math.min(minimumY, verticalValue);
    maximumY = Math.max(maximumY, verticalValue);
  }
  if (![minimumX, maximumX, minimumY, maximumY].every(Number.isFinite)) return null;
  const x = (value: number) => 62 + normalizeFiniteValue(value, minimumX, maximumX) * 520;
  const y = (value: number) => 250 - normalizeFiniteValue(value, minimumY, maximumY) * 210;
  const horizontalName = forecasts.find((item) => item.id === horizontal.forecastId)?.name ?? horizontal.forecastId;
  const verticalName = forecasts.find((item) => item.id === vertical.forecastId)?.name ?? vertical.forecastId;
  const frontierIndexes = new Set(result.paretoFrontier.map((evaluation) => evaluation.evaluationIndex));
  return <svg className="optimization-pareto-chart" viewBox="0 0 640 300" role="img" aria-label="二目标 Pareto 散点图" {...optimizationAttributes(result)} data-horizontal-objective-id={horizontal.forecastId} data-horizontal-direction={horizontal.direction} data-vertical-objective-id={vertical.forecastId} data-vertical-direction={vertical.direction} data-point-count={points.length} data-frontier-count={result.paretoFrontier.length}><title>{horizontalName}与{verticalName}的真实可行评估及 Pareto 前沿</title><path className="chart-gridline" d="M62 40 H582 M62 92 H582 M62 145 H582 M62 198 H582 M62 250 H582" /><path className="chart-axis" d="M62 32 V250 H590" />{points.map((evaluation) => { const evaluationIndex = evaluation.evaluationIndex!; const isFrontier = frontierIndexes.has(evaluationIndex); return <circle key={evaluationIndex} className={isFrontier ? 'pareto-point pareto-point--frontier' : 'pareto-point'} cx={x(evaluation.objectiveValues[0]!)} cy={y(evaluation.objectiveValues[1]!)} r={isFrontier ? 4.5 : 3} data-evaluation-index={evaluationIndex} data-objective-x={evaluation.objectiveValues[0]} data-objective-y={evaluation.objectiveValues[1]} data-frontier={String(isFrontier)}><title>{`评估 ${evaluationIndex + 1}：${formatResultNumber(evaluation.objectiveValues[0])}，${formatResultNumber(evaluation.objectiveValues[1])}${isFrontier ? '；Pareto 前沿' : ''}`}</title></circle>; })}<text x="322" y="290" textAnchor="middle">{horizontalName} · {optimizationDirectionLabel(horizontal.direction)}</text><text className="pareto-y-axis-label" transform="translate(16 146) rotate(-90)" textAnchor="middle">{verticalName} · {optimizationDirectionLabel(vertical.direction)}</text><text x="62" y="266">{formatResultNumber(minimumX)}</text><text x="582" y="266" textAnchor="end">{formatResultNumber(maximumX)}</text><text x="56" y="250" textAnchor="end">{formatResultNumber(minimumY)}</text><text x="56" y="44" textAnchor="end">{formatResultNumber(maximumY)}</text></svg>;
}

function OptimizationResultPanel({ result, error, status, progress, context, forecasts, onExport }: { result: OptimizationResult | null; error: string; status: OptimizationUiStatus; progress: OptimizationProgress | null; context: OptimizationResultContext; forecasts: ModelObject[]; onExport: (format: 'csv' | 'html') => void }) {
  const audit = inspectOptimizationResult(result, status, context);
  if (status === 'error') {
    return <div className="optimization-result" data-optimization-source="current-workbook-evaluator"><div className="notice notice--danger" role="alert"><Info size={16} /><span><strong>优化计算失败</strong><small>{error || audit.detail}</small></span></div><EmptyState icon={<ClipboardList size={28} />} title="未生成优化结果" text="错误、非有限目标或组合上限会阻断 best、Pareto 前沿和评估结果展示。" /><h4 className="optimization-result-state">优化失败</h4></div>;
  }
  if (audit.status === 'empty') return <div className="optimization-result" data-optimization-source="current-workbook-evaluator"><EmptyState icon={<ClipboardList size={28} />} title="尚未运行优化" text={audit.detail} /><small className="optimization-result-legacy-copy">完成配置后点击“运行优化”，系统将执行真实确定性搜索。</small></div>;
  if (audit.status === 'running') {
    const evaluated = progress?.evaluated ?? 0;
    const maximum = progress?.maximum ?? context.maximumEvaluations;
    const percent = maximum > 0 ? Math.min(100, evaluated / maximum * 100) : 0;
    const taskWorkUnits = progress?.kind === 'task-work-units';
    return <div className="optimization-result" role="status" data-optimization-source={taskWorkUnits ? 'formal-server-task' : 'current-workbook-evaluator'} data-optimization-status="running" data-progress-kind={progress?.kind ?? 'actual-evaluations'} data-algorithm={context.algorithm} data-progress-phase={progress?.phase ?? 'preparing'} data-evaluated-count={taskWorkUnits ? undefined : evaluated} data-feasible-count={taskWorkUnits ? undefined : progress?.feasible ?? 0} data-completed-work-units={taskWorkUnits ? evaluated : undefined} data-requested-work-units={taskWorkUnits ? maximum : undefined} data-maximum-evaluations={context.maximumEvaluations}><div className="notice notice--info"><Info size={16} /><span><strong>{taskWorkUnits ? '正式服务端优化任务运行中' : `${audit.label} · ${optimizationPhaseLabel(progress?.phase ?? 'preparing')}`}</strong><small>{taskWorkUnits ? '这里显示任务工作单元 / 预算进度；实际评估组合数仅在成功结果通过审计后显示。' : audit.detail}</small></span></div><div className="progress-track" aria-label={taskWorkUnits ? '优化任务预算进度' : '优化评估进度'} aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={evaluated} role="progressbar"><i style={{ width: `${percent}%` }} /></div><div className="control-metrics"><div><span>{taskWorkUnits ? '任务状态' : '当前阶段'}</span><strong>{taskWorkUnits ? '服务端执行' : optimizationPhaseLabel(progress?.phase ?? 'preparing')}</strong></div><div><span>{taskWorkUnits ? '已完成工作单元' : '已评估'}</span><strong>{evaluated.toLocaleString('zh-CN')}</strong></div><div><span>{taskWorkUnits ? '请求工作单元' : '可行评估'}</span><strong>{(taskWorkUnits ? maximum : progress?.feasible ?? 0).toLocaleString('zh-CN')}</strong></div><div><span>预算进度</span><strong>{percent.toFixed(1)}%</strong></div></div></div>;
  }
  if (result && audit.status === 'no-feasible') {
    return <div className="optimization-result" data-testid="optimization-audit-result" data-optimization-source="current-workbook-evaluator" data-optimization-status={audit.status} {...optimizationAttributes(result)}><div className="section-heading"><div><span className="eyebrow">优化审计结果</span><h3>{audit.label}</h3></div><div className="optimization-export-actions" aria-label="优化审计导出"><Button onClick={() => onExport('csv')}><FileDown size={14} /> 导出 CSV</Button><Button onClick={() => onExport('html')}><FileDown size={14} /> 导出 HTML</Button></div><ResultBadge label={`${result.evaluatedCombinations.toLocaleString('zh-CN')} 次评估`} /></div><div className="notice notice--warning" role="status"><Info size={16} /><span><strong>{audit.label}</strong><small>{audit.detail} 当前仅提供同源审计导出，不展示 best、Pareto 或目标数值。</small></span></div><section className="result-lineage optimization-lineage" aria-label="优化运行谱系" {...optimizationAttributes(result)}><div className="result-lineage__heading"><strong>优化运行谱系</strong><span>{result.resultVersion}</span></div><dl><div><dt>优化运行标识</dt><dd title={result.optimizationRunId}>{result.optimizationRunId}</dd></div><div><dt>算法 / 版本</dt><dd>{optimizationAlgorithmLabel(result.configuration.algorithm)} / {result.configuration.algorithmVersion}</dd></div><div><dt>停止原因</dt><dd>{optimizationTerminationLabel(result.terminationReason)}</dd></div><div><dt>评估 / 可行</dt><dd>{result.evaluatedCombinations} / {result.feasibleCombinations}</dd></div></dl></section></div>;
  }
  if (result && audit.status === 'cancelled') {
    return <div className="optimization-result" data-testid="optimization-cancelled-audit" data-optimization-source="current-workbook-evaluator" data-optimization-status={audit.status} {...optimizationAttributes(result)}><div className="notice notice--warning" role="status"><Info size={16} /><span><strong>{audit.label}</strong><small>{audit.detail} 已保留运行身份和候选边界前的评估审计，但不展示 best、Pareto 或导出入口。</small></span></div><section className="result-lineage optimization-lineage" aria-label="优化运行谱系" {...optimizationAttributes(result)}><div className="result-lineage__heading"><strong>已取消运行审计</strong><span>{result.resultVersion}</span></div><dl><div><dt>优化运行标识</dt><dd title={result.optimizationRunId}>{result.optimizationRunId}</dd></div><div><dt>算法 / 版本</dt><dd>{optimizationAlgorithmLabel(result.configuration.algorithm)} / {result.configuration.algorithmVersion}</dd></div><div><dt>停止原因</dt><dd>{optimizationTerminationLabel(result.terminationReason)}</dd></div><div><dt>评估 / 可行</dt><dd>{result.evaluatedCombinations} / {result.feasibleCombinations}</dd></div></dl></section>{result.evaluations.length > 0 ? <div className="optimization-evaluations" data-optimization-evaluation-count={result.evaluations.length}><div><span>评估</span><span>决策值</span><span>阶段 / 约束</span></div>{result.evaluations.slice(0, 40).map((evaluation) => <div key={evaluation.evaluationIndex} data-evaluation-index={evaluation.evaluationIndex}><span>{evaluation.evaluationIndex! + 1}</span><strong>{result.definition.variables.map((variable) => `${variable.name}=${formatResultNumber(evaluation.values[variable.id])}`).join(' · ')}</strong><span className={evaluation.feasible ? 'positive' : 'negative'}>{evaluation.phase ? `${optimizationPhaseLabel(evaluation.phase)} · ` : ''}{evaluation.feasible ? '可行' : evaluation.violations.join('；') || '不满足约束'}</span></div>)}</div> : <EmptyState icon={<ClipboardList size={28} />} title={audit.label} text="运行在首个候选前取消，没有已评估明细；不展示 best 或 Pareto 图。" />}</div>;
  }
  if (!result || audit.status === 'invalid') {
    const tone = audit.status === 'invalid' ? 'danger' : 'warning';
    return <div className="optimization-result" data-optimization-source="current-workbook-evaluator" data-optimization-status={audit.status}><div className={`notice notice--${tone}`} role={audit.status === 'invalid' ? 'alert' : 'status'}><Info size={16} /><span><strong>{audit.label}</strong><small>{audit.detail}</small></span></div><EmptyState icon={<ClipboardList size={28} />} title={audit.status === 'invalid' ? '未生成优化结果' : audit.label} text="当前状态不展示 best、Pareto 图或数值统计。" /></div>;
  }
  const evaluations = result.evaluations;
  const hasBest = Boolean(result.best);
  return <div className="optimization-result" data-testid="optimization-result" data-optimization-source="current-workbook-evaluator" data-optimization-status={audit.status} {...optimizationAttributes(result)}>
    <div className="section-heading"><div><span className="eyebrow">优化结果</span><h3>当前最佳可行候选</h3></div><div className="optimization-export-actions" aria-label="优化结果导出"><Button onClick={() => onExport('csv')}><FileDown size={14} /> 导出 CSV</Button><Button onClick={() => onExport('html')}><FileDown size={14} /> 导出 HTML</Button></div><ResultBadge label={`${result.evaluatedCombinations.toLocaleString('zh-CN')} 次评估`} /></div>
    <div className="notice notice--success"><Info size={16} /><span><strong>{audit.label}</strong><small>{audit.detail}</small></span></div>
    {!result.exhaustive && <div className="notice notice--warning" role="status"><Info size={16} /><span><strong>本次结果不是穷举证明</strong><small>当前最佳候选仅来自已完成的 {result.evaluatedCombinations.toLocaleString('zh-CN')} 次确定性评估，不声明全局最优或 Oracle OptQuest 一致。</small></span></div>}
    <section className="result-lineage optimization-lineage" aria-label="优化运行谱系" {...optimizationAttributes(result)}><div className="result-lineage__heading"><strong>优化运行谱系</strong><span>{result.resultVersion}</span></div><dl><div><dt>优化运行标识</dt><dd title={result.optimizationRunId}>{result.optimizationRunId}</dd></div><div><dt>来源模型</dt><dd>{result.sourceModelName}</dd></div><div><dt>模型哈希</dt><dd title={result.modelHash}>{result.modelHash}</dd></div><div><dt>生成时间</dt><dd title={result.createdAt}>{result.createdAt}</dd></div><div><dt>引擎 / 结果版本</dt><dd>{result.engineVersion} / {result.resultVersion}</dd></div><div><dt>算法 / 版本</dt><dd>{optimizationAlgorithmLabel(result.configuration.algorithm)} / {result.configuration.algorithmVersion}</dd></div><div><dt>停止原因</dt><dd>{optimizationTerminationLabel(result.terminationReason)}</dd></div><div><dt>搜索空间 / 穷举</dt><dd>{result.searchSpaceSize === null ? '连续或不可枚举' : result.searchSpaceSize.toLocaleString('zh-CN')} / {result.exhaustive ? '是' : '否'}</dd></div><div><dt>评估 / 可行</dt><dd>{result.evaluatedCombinations} / {result.feasibleCombinations}</dd></div><div><dt>目标数量</dt><dd>{result.configuration.objectiveCount}</dd></div></dl></section>
    {hasBest && result.best && <dl className="optimization-summary"><dt>目标值</dt><dd>{formatResultNumber(result.best.objectiveValue)}</dd><dt>可行评估</dt><dd>{result.feasibleCombinations.toLocaleString('zh-CN')}</dd><dt>{result.configuration.objectiveCount === 2 ? 'Pareto 前沿' : '目标结果'}</dt><dd>{result.configuration.objectiveCount === 2 ? `${result.paretoFrontier.length.toLocaleString('zh-CN')} 个候选` : '单目标当前最佳候选'}</dd><dt>当前最佳变量</dt><dd>{result.definition.variables.map((item) => `${item.name}=${formatResultNumber(result.best?.values[item.id])}`).join('；')}</dd><dt>结果来源</dt><dd>当前工作簿 evaluator 逐候选重算</dd></dl>}
    {hasBest && result.configuration.objectiveCount === 2 && <OptimizationParetoChart result={result} forecasts={forecasts} />}
    <div className="optimization-evaluations" data-optimization-evaluation-count={evaluations.length}><div><span>评估</span><span>evaluator 目标 / 预测</span><span>阶段 / 约束</span></div>{evaluations.slice(0, 40).map((evaluation) => <div key={evaluation.evaluationIndex} data-evaluation-index={evaluation.evaluationIndex}><span>{evaluation.evaluationIndex! + 1}</span><strong>{formatResultNumber(evaluation.objectiveValue)}{Object.entries(evaluation.forecasts).slice(0, 3).map(([id, value]) => ` · ${id}=${formatResultNumber(value)}`).join('')}</strong><span className={evaluation.feasible ? 'positive' : 'negative'}>{evaluation.phase ? `${optimizationPhaseLabel(evaluation.phase)} · ` : ''}{evaluation.feasible ? '可行' : evaluation.violations.join('；') || '不满足约束'}</span></div>)}</div>
    {evaluations.length > 40 && <small className="optimization-evaluation-note">仅显示前 40 次；评估计数仍以当前 evaluator 返回的 {evaluations.length.toLocaleString('zh-CN')} 次为准。</small>}
    <div className="notice notice--neutral"><Info size={16} /><span>{result.diagnostics.join('；')}</span></div>
  </div>;
}

function ScenarioResultPanel({ result, analysis, error, audit, retainedTrials, status }: { result: SimulationResult; analysis: ScenarioAnalysisResult | null; error: string; audit: ScenarioMappingAudit; retainedTrials: number; status: 'idle' | 'running' | 'completed' | 'failed' }) {
  if (status === 'running') return <div className="notice notice--info" role="status"><Activity size={16} /><span><strong>服务端正在执行情景分析</strong><small>正在使用当前已完成仿真任务的试验序列；返回结果通过谱系复验前不会展示或导出。</small></span></div>;
  if (error) return <div className="notice notice--danger" role="alert"><Info size={16} /><span>{error}</span></div>;
  if (!analysis) return <><h3>分析说明</h3><p className="detail-copy">系统仅保留全部条件同时满足的试验，再重新汇总目标预测的统计量。</p><dl><dt>已完成试验</dt><dd>{result.completedTrials.toLocaleString('zh-CN')}</dd><dt>可对齐序列值</dt><dd>{retainedTrials.toLocaleString('zh-CN')}</dd><dt>计算错误</dt><dd>{result.calculationErrors.toLocaleString('zh-CN')}</dd></dl>{scenarioMappingNotice(audit)}<div className="notice notice--info"><Info size={16} /><span>Oracle 敏感性/情景黄金结果尚未提供；当前自主结果不代表 Crystal Ball 一致。</span></div></>;
  const pairAudit = inspectScenarioAnalysis(analysis, result, audit);
  const matchingTrialPairs = scenarioPairsForDisplay(analysis);
  const conditionRows = analysis.definition.conditions.map((condition, index) => <div key={`${condition.seriesId}-${index}`}><span>条件 {index + 1}</span><strong>{condition.seriesId}</strong><small>{scenarioConditionText(condition)}</small></div>);
  const pairRows = matchingTrialPairs.slice(0, 24).map((pair) => <div key={`${pair.retainedPosition}-${pair.globalTrialIndex ?? 'unknown'}`}><span>{pair.retainedPosition + 1}</span><code>{pair.globalTrialIndex === null ? '未知' : `全局 ${pair.globalTrialIndex}`}</code><small>{pair.globalTrialIndex === null ? `保留位置 ${pair.retainedPosition + 1} → 全局试验号未知` : `保留位置 ${pair.retainedPosition + 1} → 0-based 全局试验号`}</small></div>);
  return <>
    <ResultLineage result={result} compact />
    <h3>{analysis.matchedTrials === 0 ? '没有匹配试验' : '分析结果'}</h3>
    <dl><dt>条件数量</dt><dd>{analysis.definition.conditions.length} 个（AND）</dd><dt>目标预测</dt><dd>{analysis.forecast.name}</dd><dt>匹配 / 已完成</dt><dd>{analysis.matchedTrials.toLocaleString('zh-CN')} / {analysis.totalTrials.toLocaleString('zh-CN')}</dd><dt>发生概率</dt><dd>{(analysis.probability * 100).toFixed(2)}%</dd>{analysis.matchedTrials > 0 && <><dt>目标均值</dt><dd>{formatResultNumber(analysis.forecast.statistics.mean)}</dd><dt>第 90 百分位</dt><dd>{formatResultNumber(analysis.forecast.statistics.percentiles.p90)}</dd></>}</dl>
    <section className="scenario-result-section"><span className="eyebrow">条件定义</span><div className="scenario-condition-summary">{conditionRows}</div></section>
    {scenarioMappingNotice(pairAudit)}
    <section className="scenario-result-section" data-testid="matching-trial-pairs" data-matching-trial-pairs-count={matchingTrialPairs.length} data-mapping-status={pairAudit.status}><div className="section-heading"><div><span className="eyebrow">matchingTrialPairs</span><h4>匹配试验映射</h4></div><span data-testid="matching-trial-pairs-count">{matchingTrialPairs.length.toLocaleString('zh-CN')} 条</span></div>{pairRows.length ? <div className="scenario-pair-table"><div className="scenario-pair-table__head"><span>保留位置</span><span>全局试验号</span><span>位置说明</span></div>{pairRows}</div> : <div className="scenario-empty-pairs">{analysis.matchedTrials === 0 ? '没有匹配试验，不生成伪造的映射或统计量。' : '旧结果未提供 matchingTrialPairs；不从旧 matchingTrialIndexes 推断全局试验号。'}</div>}</section>
    {analysis.matchedTrials === 0 ? <div className="notice notice--warning" role="status"><Info size={16} /><span>当前条件没有匹配试验，因此不提供均值、百分位数或成功结果。请调整筛选条件后重新执行分析。</span></div> : <div className="notice notice--success"><Check size={16} /><span>匹配数以已完成试验为分母计算；统计量仅来自 {analysis.matchedTrials.toLocaleString('zh-CN')} 条匹配记录，结果来自当前运行的真实试验序列。</span></div>}
    <div className="notice notice--neutral"><Info size={16} /><span>Oracle Examples 情景黄金结果尚未提供；当前自主结果保留为产品分析证据，不标记为 Crystal Ball 一致。</span></div>
  </>;
}

export function getRunResultDiagnostic({ calculationErrors, completedTrials, requestedTrials }: Pick<SimulationResult, 'calculationErrors' | 'completedTrials' | 'requestedTrials'>): string | undefined {
  if (calculationErrors > 0) {
    return `当前运行出现 ${calculationErrors.toLocaleString('zh-CN')} 个计算错误，不能展示数值图形。请在控制面板中重置后重新启动计算。`;
  }
  if (completedTrials !== requestedTrials) {
    return `当前运行仅完成 ${completedTrials.toLocaleString('zh-CN')} / ${requestedTrials.toLocaleString('zh-CN')} 次试验，不能展示数值图形。请在控制面板中继续运行，或重置后重新启动计算。`;
  }
  return undefined;
}

function DistributionCurve({ type, large = false }: { type: string; large?: boolean }) {
  const path = type === 'uniform'
    ? 'M10 78 L28 78 L28 32 L132 32 L132 78 L150 78'
    : type === 'triangular'
      ? 'M10 78 L35 78 L91 20 L136 78 L150 78'
      : type === 'lognormal'
        ? 'M10 78 C35 78 35 23 63 21 C91 20 91 65 150 78'
        : type === 'yes-no'
          ? 'M10 78 L35 78 L35 40 L48 40 L48 78 M108 78 L108 24 L121 24 L121 78 L150 78'
          : type === 'discrete-uniform'
            ? 'M20 78 L20 45 M45 78 L45 45 M70 78 L70 45 M95 78 L95 45 M120 78 L120 45 M145 78 L145 45'
            : type === 'beta' || type === 'beta-pert'
              ? 'M10 78 C28 78 41 68 54 43 C67 21 88 16 105 30 C122 44 132 66 150 78'
              : type === 'weibull' || type === 'gamma'
                ? 'M10 78 C33 78 44 52 59 33 C74 14 94 17 109 38 C124 58 135 71 150 78'
                : type === 'exponential'
                  ? 'M10 78 L10 16 C30 62 65 76 150 78'
                : type === 'pareto'
                  ? 'M10 78 L28 78 L28 15 C35 52 48 74 150 78'
                : type === 'maximum-extreme'
                  ? 'M10 78 C30 78 27 18 54 18 C83 18 90 75 150 78'
                : type === 'minimum-extreme'
                  ? 'M10 78 C70 75 77 18 106 18 C133 18 130 78 150 78'
                : type === 'geometric'
                  ? 'M20 78 V16 M42 78 V40 M64 78 V55 M86 78 V63 M108 78 V69 M130 78 V73'
                : type === 'poisson' || type === 'binomial' || type === 'negative-binomial' || type === 'hypergeometric'
                  ? 'M20 78 L20 62 M43 78 L43 42 M66 78 L66 26 M89 78 L89 38 M112 78 L112 57 M135 78 L135 68'
                  : type === 'piecewise-uniform-mixture'
                    ? 'M10 78 L25 78 L25 28 L82 28 L82 78 M82 78 L82 50 L140 50 L140 78 L150 78'
                  : 'M10 78 C28 78 43 69 54 49 C65 27 76 18 85 18 C98 18 109 33 120 54 C130 71 141 78 150 78';
  return (
    <svg className={cx('distribution-curve', large && 'distribution-curve--large')} viewBox="0 0 160 90" role="img" aria-label={`${distributionAriaLabels[type] ?? '概率分布'}${type === 'piecewise-uniform-mixture' ? '示意' : '曲线'}`}>
      <path className="curve-axis" d="M8 78 H152" />
      <path className="curve-fill" d={`${path} L150 78 L10 78 Z`} />
      <path className="curve-line" d={path} />
    </svg>
  );
}

function FitParameterIntervals({ distribution, result }: { distribution: { params: string[] }; result?: DistributionFitResult }) {
  if (!result) return null;
  return <div className="fit-parameter-intervals"><div className="fit-parameter-intervals__heading"><strong>参数置信区间</strong><span>{Number(result.confidenceLevel * 100).toFixed(0)}%</span></div>{result.parameterConfidenceIntervals.map((interval, index) => <div key={`${distribution.params[index] ?? 'parameter'}-${index}`}><span>{distribution.params[index] ?? `参数 ${index + 1}`}</span><code>{interval ? `${formatResultNumber(interval[0])} 至 ${formatResultNumber(interval[1])}` : (result.id === 'binomial' && index === 0) || (result.id === 'hypergeometric' && index > 0) ? '固定值 ' + result.parameters[index] : '不可可靠计算'}</code></div>)}{result.parameterConfidenceDiagnostic && <small>{result.parameterConfidenceDiagnostic}</small>}</div>;
}

function FitPreview({ type, values, fitResult, requestedBins = 14 }: { type: string; values: number[]; fitResult?: DistributionFitResult; requestedBins?: number }) {
  const finiteValues = values.filter(Number.isFinite);
  const supportsFitCurve = supportedFitIds.includes(type as SupportedFitDistribution);
  const histogram = buildHistogram(finiteValues, requestedBins);
  const maximum = histogram.reduce((current, bin) => Math.max(current, bin.count), 1);
  const sampleExtent = finiteValues.reduce(({ minimum, maximum }, value) => ({ minimum: Math.min(minimum, value), maximum: Math.max(maximum, value) }), { minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY });
  const sampleMinimum = finiteValues.length ? sampleExtent.minimum : 0;
  const sampleMaximum = finiteValues.length ? sampleExtent.maximum : 1;
  const fittedDistribution = fitResult?.id === type
    ? toDistributionDefinition(fitResult.id, fitResult.parameters.map(String))
    : undefined;
  let curveMinimum = sampleMinimum;
  let curveMaximum = sampleMaximum;
  if (fittedDistribution?.type === 'normal') {
    curveMinimum = Math.min(sampleMinimum, fittedDistribution.mean - 4 * fittedDistribution.standardDeviation);
    curveMaximum = Math.max(sampleMaximum, fittedDistribution.mean + 4 * fittedDistribution.standardDeviation);
  } else if (fittedDistribution?.type === 'lognormal') {
    const arithmeticMean = expectedDistributionValue(fittedDistribution);
    const arithmeticStandardDeviation = Math.sqrt((Math.exp(fittedDistribution.logStandardDeviation ** 2) - 1) * Math.exp(2 * fittedDistribution.logMean + fittedDistribution.logStandardDeviation ** 2));
    curveMinimum = Math.min(sampleMinimum, fittedDistribution.location);
    curveMaximum = Math.max(sampleMaximum, arithmeticMean + 4 * arithmeticStandardDeviation);
  } else if (fittedDistribution?.type === 'uniform') {
    curveMinimum = Math.min(sampleMinimum, fittedDistribution.minimum);
    curveMaximum = Math.max(sampleMaximum, fittedDistribution.maximum);
  } else if (fittedDistribution?.type === 'triangular') {
    curveMinimum = Math.min(sampleMinimum, fittedDistribution.minimum);
    curveMaximum = Math.max(sampleMaximum, fittedDistribution.maximum);
  } else if (fittedDistribution?.type === 'beta' || fittedDistribution?.type === 'beta-pert') {
    curveMinimum = Math.min(sampleMinimum, fittedDistribution.minimum);
    curveMaximum = Math.max(sampleMaximum, fittedDistribution.maximum);
  } else if (fittedDistribution?.type === 'gamma') {
    const { location, shape, scale } = fittedDistribution;
    curveMinimum = location;
    curveMaximum = Math.max(sampleMaximum, location + scale * (shape + 4 * Math.sqrt(shape)));
  } else if (fittedDistribution?.type === 'weibull') {
    const upperTail = fittedDistribution.location
      + fittedDistribution.scale * (-Math.log(0.001)) ** (1 / fittedDistribution.shape);
    curveMinimum = Math.min(sampleMinimum, fittedDistribution.location);
    curveMaximum = Math.max(sampleMaximum, upperTail);
  } else if (fittedDistribution?.type === 'exponential') {
    curveMinimum = 0;
    curveMaximum = Math.max(sampleMaximum, -fittedDistribution.mean * Math.log(0.001));
  } else if (fittedDistribution?.type === 'hypergeometric') {
    const { population, successes, trials } = fittedDistribution;
    const p = successes / population;
    const spread = 4 * Math.sqrt(trials * p * (1 - p) * (population - trials) / (population - 1));
    curveMinimum = Math.max(0, trials + successes - population, Math.floor(Math.min(sampleMinimum, trials * p - spread)));
    curveMaximum = Math.min(trials, successes, Math.ceil(Math.max(sampleMaximum, trials * p + spread)));
  } else if (fittedDistribution?.type === 'pareto') {
    curveMinimum = fittedDistribution.location;
    curveMaximum = sampleMaximum;
  } else if (fittedDistribution?.type === 'maximum-extreme' || fittedDistribution?.type === 'minimum-extreme') {
    const { likeliest, scale } = fittedDistribution;
    curveMinimum = Math.min(sampleMinimum, likeliest - 5 * scale);
    curveMaximum = Math.max(sampleMaximum, likeliest + 5 * scale);
  } else if (fittedDistribution?.type === 'negative-binomial' || fittedDistribution?.type === 'geometric') {
    const { probability } = fittedDistribution;
    const shape = fittedDistribution.type === 'geometric' ? 1 : fittedDistribution.shape;
    const mean = shape / probability;
    const spread = Math.max(1, 4 * Math.sqrt(shape * (1 - probability)) / probability);
    curveMinimum = Math.max(shape, Math.floor(Math.min(sampleMinimum, mean - spread)));
    curveMaximum = Math.ceil(Math.max(sampleMaximum, mean + spread));
  } else if (fittedDistribution?.type === 'student-t' || fittedDistribution?.type === 'logistic') {
    const center = fittedDistribution.type === 'student-t' ? fittedDistribution.midpoint : fittedDistribution.mean;
    curveMinimum = Math.min(sampleMinimum, center - 5 * fittedDistribution.scale);
    curveMaximum = Math.max(sampleMaximum, center + 5 * fittedDistribution.scale);
  } else if (fittedDistribution?.type === 'binomial') {
    const { trials, probability } = fittedDistribution;
    const mean = trials * probability;
    const spread = Math.max(1, 4 * Math.sqrt(mean * (1 - probability)));
    curveMinimum = Math.max(0, Math.floor(Math.min(sampleMinimum, mean - spread)));
    curveMaximum = Math.min(trials, Math.ceil(Math.max(sampleMaximum, mean + spread)));
  } else if (fittedDistribution?.type === 'poisson') {
    const spread = 4 * Math.sqrt(fittedDistribution.lambda + 1);
    curveMinimum = Math.max(0, Math.floor(Math.min(sampleMinimum, fittedDistribution.lambda - spread)));
    curveMaximum = Math.ceil(Math.max(sampleMaximum, fittedDistribution.lambda + spread));
  }
  if (!(curveMaximum > curveMinimum)) curveMaximum = curveMinimum + 1;
  const isCountFit = fittedDistribution?.type === 'poisson' || fittedDistribution?.type === 'binomial' || fittedDistribution?.type === 'negative-binomial'
    || fittedDistribution?.type === 'geometric' || fittedDistribution?.type === 'hypergeometric';
  const pointValues = isCountFit
    ? (() => {
      const minimum = Math.max(0, Math.ceil(curveMinimum));
      const maximum = Math.max(minimum, Math.floor(curveMaximum));
      const pointCount = Math.min(81, maximum - minimum + 1);
      if (pointCount <= 1) return [minimum];
      return Array.from({ length: pointCount }, (_, index) => Math.round(minimum + (maximum - minimum) * index / (pointCount - 1)));
    })()
    : Array.from({ length: 100 }, (_, index) => curveMinimum + (curveMaximum - curveMinimum) * index / 99);
  const densityPoints = supportsFitCurve && fittedDistribution && finiteValues.length
    ? pointValues.map((value) => ({ value, density: distributionDensityAt(fittedDistribution, value) ?? Number.NaN }))
    : [];
  const finiteDensities = densityPoints.map((point) => point.density).filter(Number.isFinite);
  const maximumDensity = Math.max(Number.EPSILON, ...finiteDensities);
  const curve = finiteDensities.length
    ? isCountFit
      ? densityPoints.flatMap((point, index) => {
        if (!Number.isFinite(point.density)) return [];
        const x = 44 + (491 * index) / Math.max(1, densityPoints.length - 1);
        const y = 185 - point.density / maximumDensity * 145;
        return [`M${x.toFixed(2)} 185 L${x.toFixed(2)} ${y.toFixed(2)}`];
      }).join(' ')
      : densityPoints.reduce<string>((path, point, index) => {
        if (!Number.isFinite(point.density)) return path;
        const x = 44 + (491 * index) / Math.max(1, densityPoints.length - 1);
        const y = 185 - point.density / maximumDensity * 145;
        return `${path}${path ? ' L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
      }, '')
    : '';
  const diagnostic = !finiteValues.length
    ? '没有可用于拟合的有限数值。'
    : !supportsFitCurve
      ? '当前拟合曲线暂不支持该分布'
      : !fitResult
        ? '尚未生成拟合参数。'
        : fitResult.id !== type
          ? '当前拟合结果与所选分布不一致，无法生成曲线。'
          : !fittedDistribution
            ? '当前拟合参数无法生成密度曲线。'
        : !curve
          ? '当前拟合参数无法生成密度曲线。'
          : undefined;
  return <svg className="fit-chart" viewBox="0 0 570 225" role="img" aria-label={`${distributionAriaLabels[type] ?? '概率分布'}拟合结果`} data-fit-id={fitResult?.id ?? type} data-fit-statistic={fitResult?.statistic ?? ''} data-fit-curve-kind={isCountFit ? 'probability-mass' : 'density'}><title>{fitResult ? `${distributionAriaLabels[type] ?? '概率分布'}拟合结果，K-S 统计量 ${fitResult.statistic.toFixed(4)}` : '尚未生成拟合结果'}</title><path className="fit-chart__grid" d="M44 38 H535 M44 87 H535 M44 136 H535 M44 185 H535" /><path className="fit-chart__axis" d="M44 22 V185 H538" />{histogram.map((bin, index) => { const height = bin.count / maximum * 145; const width = 470 / Math.max(1, histogram.length); return <rect key={`${bin.minimum}-${index}`} x={55 + index * width} y={185 - height} width={Math.max(4, width - 5)} height={height} />; })}{curve && <path className="fit-chart__curve" d={curve} />}{diagnostic && <text className="fit-chart__diagnostic" x="285" y="112" textAnchor="middle">{diagnostic}</text>}<text x="252" y="213">样本值</text><text x="5" y="32">频率</text></svg>;
}

function parseAddress(address: string) {
  const match = /^([A-Z]+)(\d{1,4})$/.exec(address.toUpperCase());
  if (!match) return null;
  const col = colLabels.indexOf(match[1]);
  const row = Number(match[2]) - 1;
  if (col < 0 || col >= GRID_MAX_COLUMNS || row < 0 || row >= GRID_MAX_ROWS) return null;
  return { col, row, address: `${match[1]}${row + 1}` };
}

type SupportedArimaOrderValue = `${0 | 1 | 2},${0 | 1},${0 | 1 | 2}`;

/**
 * Predictor 配置页公开自主内核支持的全部低阶 ARIMA 组合。
 * 旧版 Oracle Shampoo 常用规格保留在列表中，其余组合进入同一真实
 * 条件最小二乘内核，不以静态结果或未实现的高阶阶数填充界面。
 */
const predictorArimaOrderOptions = [
  '0,0,0', '0,0,1', '0,0,2', '1,0,0', '1,0,1', '1,0,2', '2,0,0', '2,0,1', '2,0,2',
  '0,1,0', '0,1,1', '0,1,2', '1,1,0', '1,1,1', '1,1,2', '2,1,0', '2,1,1', '2,1,2',
] as const satisfies readonly SupportedArimaOrderValue[];

function parseArimaOrder(value: SupportedArimaOrderValue, includeConstant = true): ArimaOrder {
  const [p, d, q] = value.split(',').map(Number);
  return { p, d, q, includeConstant };
}

function minimumPredictorArimaSamples(value: SupportedArimaOrderValue): number {
  const [p, d, q] = value.split(',').map(Number);
  // Keep the UI gate aligned with the engine's generic-order contract.
  // Legacy differenced specifications retain their stricter historical
  // warm-up requirement so a click cannot enter a known failing run.
  if ((p === 0 && d === 1 && q === 1) || (p === 1 && d === 1 && q === 2)) return 12;
  return Math.max(6, d + Math.max(1, p, q) + 6 + p + q);
}

type SeasonalArimaOrderForm = {
  p?: number;
  d?: number;
  q?: number;
  seasonalP?: number;
  seasonalD?: number;
  seasonalQ?: number;
};

function supportedSeasonalArimaOrder(seasonLength: number, form: SeasonalArimaOrderForm = {}): SeasonalArimaOrder {
  // Keep the historical UI specification SARIMA(1,0,0)(1,0,0)[s] as the
  // default while allowing every low-order parameter supported by the engine
  // to be supplied from the Predictor form.
  return {
    p: form.p ?? 1,
    d: form.d ?? 0,
    q: form.q ?? 0,
    seasonalP: form.seasonalP ?? 1,
    seasonalD: form.seasonalD ?? 0,
    seasonalQ: form.seasonalQ ?? 0,
    seasonLength,
  };
}

const distributionParameterLabels = {
  normal: ['均值', '标准差'],
  triangular: ['最小值', '最可能值', '最大值'],
  uniform: ['最小值', '最大值'],
  lognormal: ['位置', '均值', '标准差'],
  'yes-no': ['“是”的概率'],
  'discrete-uniform': ['最小值', '最大值', '步长'],
  beta: ['最小值', '最大值', '阿尔法参数', '贝塔参数'],
  weibull: ['位置', '尺度', '形状'],
  exponential: ['均值'],
  poisson: ['发生率'],
  binomial: ['试验次数', '成功概率'],
  'negative-binomial': ['成功概率', '目标成功次数'],
  'student-t': ['中点', '尺度', '自由度'],
  logistic: ['均值', '尺度'],
  geometric: ['成功概率'],
  hypergeometric: ['总体成功个数', '抽取次数', '总体数量'],
  pareto: ['下界', '形状'],
  'maximum-extreme': ['最可能值', '尺度'],
  'minimum-extreme': ['最可能值', '尺度'],
  gamma: ['位置', '尺度', '形状'],
  'beta-pert': ['最小值', '最可能值', '最大值'],
  'piecewise-uniform-mixture': [],
} satisfies Record<DistributionDefinition['type'], string[]>;

type DistributionParameterDiagnostic = { index: number; message: string };

function getPiecewiseUniformMixtureDiagnostic(parameters: readonly string[]): DistributionParameterDiagnostic | undefined {
  if (parameters.length === 0) return { index: 0, message: '分段均匀混合分布至少需要一段。' };
  if (parameters.length % 3 !== 0) return { index: 0, message: '每段都必须提供最小值、最大值和权重。' };
  const componentCount = parameters.length / 3;
  if (componentCount > 64) return { index: 0, message: '分段数量不能超过 64 段。' };
  for (let componentIndex = 0; componentIndex < componentCount; componentIndex += 1) {
    const offset = componentIndex * 3;
    const values = parameters.slice(offset, offset + 3).map(Number);
    if (parameters.slice(offset, offset + 3).some((value) => value.trim() === '') || values.some((value) => !Number.isFinite(value))) {
      return { index: offset + Math.max(0, values.findIndex((value) => !Number.isFinite(value))), message: `第 ${componentIndex + 1} 段的最小值、最大值和权重必须是有限数值。` };
    }
    if (!(values[0]! < values[1]!)) return { index: offset, message: `第 ${componentIndex + 1} 段的最小值必须小于最大值。` };
    if (!(values[2]! > 0)) return { index: offset + 2, message: `第 ${componentIndex + 1} 段的权重必须大于 0。` };
  }
  return undefined;
}

function isDistributionType(id: string): id is DistributionDefinition['type'] {
  return Object.prototype.hasOwnProperty.call(distributionParameterLabels, id);
}

function readDistributionParameters(parameters: readonly string[], expectedCount: number): number[] | undefined {
  if (parameters.length !== expectedCount || parameters.some((value) => value.trim() === '')) return undefined;
  const values = parameters.map(Number);
  return values.every(Number.isFinite) ? values : undefined;
}

function getDistributionParameterDiagnostic(id: DistributionDefinition['type'], values: readonly number[]): DistributionParameterDiagnostic | undefined {
  switch (id) {
    case 'normal':
      return values[1] > 0 ? undefined : { index: 1, message: '标准差必须大于 0。' };
    case 'beta-pert':
    case 'triangular':
      if (!(values[0] < values[2])) return { index: 0, message: values[0] === values[2] ? '最小值必须小于最大值。' : '最小值不能大于最大值。' };
      return values[1] >= values[0] && values[1] <= values[2] ? undefined : { index: 1, message: '最可能值必须位于最小值与最大值之间。' };
    case 'uniform':
      return values[0] < values[1] ? undefined : { index: 0, message: values[0] === values[1] ? '最小值必须小于最大值。' : '最小值不能大于最大值。' };
    case 'lognormal':
      if (!(values[1] > values[0])) return { index: 1, message: '均值必须大于位置参数。' };
      return values[2] > 0 ? undefined : { index: 2, message: '标准差必须大于 0。' };
    case 'yes-no':
      return values[0] >= 0 && values[0] <= 1 ? undefined : { index: 0, message: '概率必须介于 0 与 1。' };
    case 'discrete-uniform':
      if (values[0] > values[1]) return { index: 0, message: '最小值不能大于最大值。' };
      return values[2] > 0 ? undefined : { index: 2, message: '步长必须大于 0。' };
    case 'beta':
      if (!(values[0] < values[1])) return { index: 0, message: values[0] === values[1] ? '最小值必须小于最大值。' : '最小值不能大于最大值。' };
      if (!(values[2] > 0)) return { index: 2, message: '阿尔法参数必须大于 0。' };
      return values[3] > 0 ? undefined : { index: 3, message: '贝塔参数必须大于 0。' };
    case 'gamma':
      if (values[1] <= 0) return { index: 1, message: '尺度必须大于 0。' };
      return validGammaShape(values[2]) ? undefined : { index: 2, message: '形状须大于 0.05 且小于 1000000。' };
    case 'weibull':
      if (!(values[1] > 0)) return { index: 1, message: '尺度必须大于 0。' };
      return values[2] > 0 ? undefined : { index: 2, message: '形状必须大于 0。' };
    case 'exponential':
      return values[0] > 0 ? undefined : { index: 0, message: '均值必须大于 0。' };
    case 'geometric':
      return values[0] >= 1e-6 && values[0] <= 1 ? undefined : { index: 0, message: '成功概率须为 0.000001 至 1。' };
    case 'hypergeometric':
      if (!Number.isInteger(values[2]) || values[2] < 2 || values[2] >= 100000) return { index: 2, message: '总体数量须为 2 至 99999 的整数。' };
      if (!Number.isInteger(values[1]) || values[1] < 1 || values[1] >= values[2]) return { index: 1, message: '抽取次数须为小于总体数量的正整数。' };
      return Number.isInteger(values[0]) && values[0] >= 0 && values[0] <= values[2] ? undefined : { index: 0, message: '成功个数须为 0 至总体数量的整数。' };
    case 'pareto':
      if (values[0] <= 0) return { index: 0, message: '下界必须大于 0。' };
      return validGammaShape(values[1]) ? undefined : { index: 1, message: '形状须大于 0.05 且小于 1000000。' };
    case 'maximum-extreme':
    case 'minimum-extreme':
      return values[1] > 0 ? undefined : { index: 1, message: '尺度必须大于 0。' };
    case 'negative-binomial':
      if (values[0] < 1e-6 || values[0] > 1) return { index: 0, message: '成功概率须为 0.000001 至 1。' };
      return Number.isInteger(values[1]) && values[1] >= 1 && values[1] < 1e6 ? undefined : { index: 1, message: '目标成功次数须为 1 至 999999 的整数。' };
    case 'logistic':
    case 'student-t':
      if (values[1] <= 0) return { index: 1, message: '尺度必须大于 0。' };
      return id === 'logistic' || (Number.isInteger(values[2]) && values[2] >= 1 && values[2] <= 30)
        ? undefined : { index: 2, message: '自由度须为 1 至 30 的整数。' };
    case 'binomial':
      if (!validBinomialTrials(values[0])) return { index: 0, message: '试验次数须为 1 至 100000 的整数。' };
      return values[1] >= 0 && values[1] <= 1 ? undefined : { index: 1, message: '成功概率须在 0 至 1 之间。' };
    case 'poisson':
      if (!(values[0] >= 0)) return { index: 0, message: '发生率必须大于或等于 0。' };
      return values[0] <= 1e12 ? undefined : { index: 0, message: '发生率不能大于 1000000000000。' };
  }
}

export function toDistributionDefinition(id: string, parameters: readonly string[]): DistributionDefinition | undefined {
  if (!isDistributionType(id)) return undefined;
  if (id === 'piecewise-uniform-mixture') {
    if (getPiecewiseUniformMixtureDiagnostic(parameters)) return undefined;
    const components = Array.from({ length: parameters.length / 3 }, (_, index) => ({
      minimum: Number(parameters[index * 3]),
      maximum: Number(parameters[index * 3 + 1]),
      weight: Number(parameters[index * 3 + 2]),
    }));
    const distribution: DistributionDefinition = { type: 'piecewise-uniform-mixture', components };
    return validateDistribution(distribution).length === 0 ? distribution : undefined;
  }
  const values = readDistributionParameters(parameters, distributionParameterLabels[id].length);
  if (!values || getDistributionParameterDiagnostic(id, values)) return undefined;

  let distribution: DistributionDefinition;
  switch (id) {
    case 'normal':
      distribution = { type: 'normal', mean: values[0], standardDeviation: values[1] };
      break;
    case 'beta-pert':
    case 'triangular':
      distribution = { type: id, minimum: values[0], likeliest: values[1], maximum: values[2] };
      break;
    case 'uniform':
      distribution = { type: 'uniform', minimum: values[0], maximum: values[1] };
      break;
    case 'lognormal': {
      const shiftedMean = values[1] - values[0];
      const varianceRatio = (values[2] / shiftedMean) ** 2;
      const logStandardDeviation = Math.sqrt(Math.log1p(varianceRatio));
      distribution = { type: 'lognormal', location: values[0], logMean: Math.log(shiftedMean) - logStandardDeviation ** 2 / 2, logStandardDeviation };
      break;
    }
    case 'yes-no':
      distribution = { type: 'yes-no', probability: values[0] };
      break;
    case 'discrete-uniform':
      distribution = { type: 'discrete-uniform', minimum: values[0], maximum: values[1], step: values[2] };
      break;
    case 'beta':
      distribution = { type: 'beta', minimum: values[0], maximum: values[1], alpha: values[2], beta: values[3] };
      break;
    case 'gamma':
    case 'weibull':
      distribution = { type: id, location: values[0], scale: values[1], shape: values[2] };
      break;
    case 'exponential':
      distribution = { type: 'exponential', mean: values[0] };
      break;
    case 'geometric':
      distribution = { type: id, probability: values[0] };
      break;
    case 'hypergeometric':
      distribution = { type: id, successes: values[0], trials: values[1], population: values[2] };
      break;
    case 'pareto':
      distribution = { type: id, location: values[0], shape: values[1] };
      break;
    case 'maximum-extreme':
    case 'minimum-extreme':
      distribution = { type: id, likeliest: values[0], scale: values[1] };
      break;
    case 'negative-binomial':
      distribution = { type: id, probability: values[0], shape: values[1] };
      break;
    case 'student-t':
      distribution = { type: id, midpoint: values[0], scale: values[1], degreesOfFreedom: values[2] };
      break;
    case 'logistic':
      distribution = { type: id, mean: values[0], scale: values[1] };
      break;
    case 'binomial':
      distribution = { type: 'binomial', trials: values[0], probability: values[1] };
      break;
    case 'poisson':
      distribution = { type: 'poisson', lambda: values[0] };
      break;
  }
  return validateDistribution(distribution).length === 0 ? distribution : undefined;
}

export function getDistributionDefinitionDiagnostic(id: string, parameters: readonly string[]): string | undefined {
  if (!isDistributionType(id)) return `不支持的概率分布“${id}”，无法保存。`;
  if (id === 'piecewise-uniform-mixture') {
    const diagnostic = getPiecewiseUniformMixtureDiagnostic(parameters);
    if (diagnostic) return diagnostic.message;
    const distribution = toDistributionDefinition(id, parameters);
    return distribution ? validateDistribution(distribution)[0] : '分段均匀混合分布参数无法生成有效定义。';
  }
  const labels = distributionParameterLabels[id];
  if (parameters.length !== labels.length) return `${distributionAriaLabels[id]}需要 ${labels.length} 个参数。`;
  const invalidIndex = parameters.findIndex((value) => value.trim() === '' || !Number.isFinite(Number(value)));
  if (invalidIndex >= 0) return `请输入有效的${labels[invalidIndex]}。`;
  const values = parameters.map(Number);
  const parameterDiagnostic = getDistributionParameterDiagnostic(id, values);
  if (parameterDiagnostic) return parameterDiagnostic.message;
  const distribution = toDistributionDefinition(id, parameters);
  if (!distribution) return `${distributionAriaLabels[id]}参数无法生成有效定义。`;
  return validateDistribution(distribution)[0];
}

export function fromDistributionDefinition(distribution: DistributionDefinition): string[] {
  switch (distribution.type) {
    case 'normal':
      return [String(distribution.mean), String(distribution.standardDeviation)];
    case 'beta-pert':
    case 'triangular':
      return [String(distribution.minimum), String(distribution.likeliest), String(distribution.maximum)];
    case 'uniform':
      return [String(distribution.minimum), String(distribution.maximum)];
    case 'lognormal': {
      const mean = distribution.location + Math.exp(distribution.logMean + distribution.logStandardDeviation ** 2 / 2);
      const standardDeviation = Math.sqrt((Math.exp(distribution.logStandardDeviation ** 2) - 1) * Math.exp(2 * distribution.logMean + distribution.logStandardDeviation ** 2));
      return [String(distribution.location), String(mean), String(standardDeviation)];
    }
    case 'yes-no':
      return [String(distribution.probability)];
    case 'discrete-uniform':
      return [String(distribution.minimum), String(distribution.maximum), String(distribution.step)];
    case 'beta':
      return [String(distribution.minimum), String(distribution.maximum), String(distribution.alpha), String(distribution.beta)];
    case 'gamma':
    case 'weibull':
      return [String(distribution.location), String(distribution.scale), String(distribution.shape)];
    case 'exponential':
      return [String(distribution.mean)];
    case 'geometric':
      return [String(distribution.probability)];
    case 'hypergeometric':
      return [String(distribution.successes), String(distribution.trials), String(distribution.population)];
    case 'pareto':
      return [String(distribution.location), String(distribution.shape)];
    case 'maximum-extreme':
    case 'minimum-extreme':
      return [String(distribution.likeliest), String(distribution.scale)];
    case 'negative-binomial':
      return [String(distribution.probability), String(distribution.shape)];
    case 'student-t':
      return [String(distribution.midpoint), String(distribution.scale), String(distribution.degreesOfFreedom)];
    case 'logistic':
      return [String(distribution.mean), String(distribution.scale)];
    case 'binomial':
      return [String(distribution.trials), String(distribution.probability)];
    case 'poisson':
      return [String(distribution.lambda)];
    case 'piecewise-uniform-mixture':
      return distribution.components.flatMap((component) => [String(component.minimum), String(component.maximum), String(component.weight)]);
  }
}

const lanczosCoefficients = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
];

function logGamma(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return Number.NaN;
  if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const shifted = value - 1;
  let sum = lanczosCoefficients[0];
  for (let index = 1; index < lanczosCoefficients.length; index += 1) sum += lanczosCoefficients[index] / (shifted + index);
  const scale = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(scale) - scale + Math.log(sum);
}

export function distributionDensityAt(distribution: DistributionDefinition, value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  switch (distribution.type) {
    case 'normal': {
      const standardized = (value - distribution.mean) / distribution.standardDeviation;
      return Math.exp(-0.5 * standardized ** 2) / (distribution.standardDeviation * Math.sqrt(2 * Math.PI));
    }
    case 'triangular': {
      if (value < distribution.minimum || value > distribution.maximum) return 0;
      const width = distribution.maximum - distribution.minimum;
      return value <= distribution.likeliest
        ? 2 * (value - distribution.minimum) / (width * (distribution.likeliest - distribution.minimum || Number.EPSILON))
        : 2 * (distribution.maximum - value) / (width * (distribution.maximum - distribution.likeliest || Number.EPSILON));
    }
    case 'uniform':
      return value >= distribution.minimum && value <= distribution.maximum ? 1 / (distribution.maximum - distribution.minimum) : 0;
    case 'lognormal': {
      if (!(value > distribution.location)) return 0;
      const standardized = (Math.log(value - distribution.location) - distribution.logMean) / distribution.logStandardDeviation;
      return Math.exp(-0.5 * standardized ** 2) / ((value - distribution.location) * distribution.logStandardDeviation * Math.sqrt(2 * Math.PI));
    }
    case 'yes-no':
      return value === 1 ? distribution.probability : value === 0 ? 1 - distribution.probability : 0;
    case 'discrete-uniform': {
      const count = Math.floor((distribution.maximum - distribution.minimum) / distribution.step) + 1;
      const offset = (value - distribution.minimum) / distribution.step;
      return offset >= 0 && offset < count && Math.abs(offset - Math.round(offset)) < 1e-10 ? 1 / count : 0;
    }
    case 'gamma':
      return gammaDensity(distribution, value);
    case 'beta-pert':
      return pertDensity(distribution, value);
    case 'beta': {
      const scaled = (value - distribution.minimum) / (distribution.maximum - distribution.minimum);
      if (!(scaled > 0 && scaled < 1)) return 0;
      const logarithmicDensity = (distribution.alpha - 1) * Math.log(scaled)
        + (distribution.beta - 1) * Math.log1p(-scaled)
        - (logGamma(distribution.alpha) + logGamma(distribution.beta) - logGamma(distribution.alpha + distribution.beta))
        - Math.log(distribution.maximum - distribution.minimum);
      return Math.exp(logarithmicDensity);
    }
    case 'weibull': {
      if (value < distribution.location) return 0;
      const scaled = (value - distribution.location) / distribution.scale;
      if (scaled === 0) return distribution.shape === 1 ? 1 / distribution.scale : distribution.shape > 1 ? 0 : Number.POSITIVE_INFINITY;
      const density = distribution.shape / distribution.scale * scaled ** (distribution.shape - 1) * Math.exp(-(scaled ** distribution.shape));
      return Number.isFinite(density) ? density : undefined;
    }
    case 'exponential':
      return value < 0 ? 0 : Math.exp(-value / distribution.mean) / distribution.mean;
    case 'geometric':
      return negativeBinomialPmf(value, distribution.probability, 1);
    case 'hypergeometric':
      return hypergeometricPmf(value, distribution.successes, distribution.trials, distribution.population);
    case 'pareto':
      return paretoDensity(value, distribution.location, distribution.shape);
    case 'maximum-extreme':
    case 'minimum-extreme':
      return extremeDensity(distribution.type, value, distribution.likeliest, distribution.scale);
    case 'negative-binomial':
      return negativeBinomialPmf(value, distribution.probability, distribution.shape);
    case 'student-t':
      return studentDensity(value, distribution.midpoint, distribution.scale, distribution.degreesOfFreedom);
    case 'logistic':
      return logisticDensity(value, distribution.mean, distribution.scale);
    case 'binomial':
      return binomialPmf(value, distribution.trials, distribution.probability);
    case 'poisson': {
      if (!Number.isInteger(value) || value < 0) return 0;
      if (distribution.lambda === 0) return value === 0 ? 1 : 0;
      return Math.exp(value * Math.log(distribution.lambda) - distribution.lambda - logGamma(value + 1));
    }
    case 'piecewise-uniform-mixture': {
      const totalWeight = distribution.components.reduce((sum, component) => sum + component.weight, 0);
      return distribution.components.reduce((density, component) => value >= component.minimum && value <= component.maximum
        ? density + component.weight / totalWeight / (component.maximum - component.minimum)
        : density, 0);
    }
  }
}

type DistributionPreview = {
  expectedValue: number | null;
  densityValue: number;
  densityPoint: number;
  densityLabel: string;
};

function getDistributionPreview(distribution: DistributionDefinition): DistributionPreview | undefined {
  if (distribution.type === 'pareto' && distribution.shape <= 1) {
    return { expectedValue: null, densityPoint: distribution.location, densityLabel: '密度预览',
      densityValue: distribution.shape / distribution.location };
  }
  if (distribution.type === 'student-t' && distribution.degreesOfFreedom === 1) {
    return { expectedValue: null, densityPoint: distribution.midpoint, densityLabel: '密度预览',
      densityValue: studentDensity(distribution.midpoint, distribution.midpoint, distribution.scale, 1) };
  }
  const expectedValue = expectedDistributionValue(distribution);
  const isMassDistribution = distribution.type === 'yes-no' || distribution.type === 'discrete-uniform' || distribution.type === 'poisson' || distribution.type === 'binomial' || distribution.type === 'negative-binomial'
    || distribution.type === 'geometric' || distribution.type === 'hypergeometric';
  const densityPoint = distribution.type === 'geometric' ? 1
    : distribution.type === 'hypergeometric' ? Math.floor((distribution.trials + 1) * (distribution.successes + 1) / (distribution.population + 2))
    : distribution.type === 'negative-binomial'
    ? distribution.shape + Math.floor((distribution.shape - 1) * (1 - distribution.probability) / distribution.probability)
    : distribution.type === 'binomial'
    ? Math.min(distribution.trials, Math.floor((distribution.trials + 1) * distribution.probability))
    : distribution.type === 'poisson'
    ? Math.floor(distribution.lambda)
    : distribution.type === 'yes-no'
      ? distribution.probability >= 0.5 ? 1 : 0
      : distribution.type === 'discrete-uniform'
        ? distribution.minimum
        : expectedValue;
  const densityValue = distributionDensityAt(distribution, densityPoint);
  if (typeof densityValue !== 'number') return undefined;
  if (!Number.isFinite(expectedValue) || !Number.isFinite(densityValue)) return undefined;
  return {
    expectedValue,
    densityValue,
    densityPoint,
    densityLabel: isMassDistribution ? '概率质量预览' : '密度预览',
  };
}

function tornadoAttributes(result: TornadoAnalysisResult) {
  const sourceConfiguration = result.sourceRunConfiguration;
  return {
    'data-result-origin': 'tornado-analysis',
    'data-evidence-provenance': 'product-derived',
    'data-chart-contract': 'tornado-bidirectional-impact',
    'data-oracle-chart-bins-golden': 'missing',
    'data-oracle-svg-golden': 'missing',
    'data-product-model-replay': 'false',
    'data-analysis-run-id': result.analysisRunId,
    'data-source-run-id': result.sourceRunId,
    'data-model-hash': result.modelHash,
    'data-result-version': result.resultVersion,
    'data-source-result-version': result.sourceResultVersion,
    'data-created-at': result.createdAt,
    'data-engine-version': result.engineVersion,
    'data-source-seed': sourceConfiguration?.seed,
    'data-source-requested-trials': sourceConfiguration?.requestedTrials,
    'data-source-sampling-method': sourceConfiguration?.samplingMethod,
    'data-source-percentile-direction': sourceConfiguration?.percentileDirection,
    'data-source-same-random-numbers': sourceConfiguration ? String(sourceConfiguration.useSameRandomNumbers) : undefined,
    'data-target-forecast-id': result.configuration.targetForecastId,
    'data-low-percentile': result.configuration.lowPercentile,
    'data-high-percentile': result.configuration.highPercentile,
    'data-total-trials': result.totalTrials,
    'data-retained-trials': result.retainedTrials,
    'data-calculation-errors': result.calculationErrors,
    'data-termination-reason': result.terminationReason,
    'data-processed-items': result.processedItems,
    'data-total-items': result.totalItems,
    'data-trial-index-status': 'provided',
    'data-trial-index-count': result.trialIndexes.length,
    'data-source-trial-index-status': 'provided',
    'data-source-trial-index-count': result.trialIndexes.length,
  };
}

function approximatelyEqual(left: number, right: number) {
  return Math.abs(left - right) <= Number.EPSILON * Math.max(1, Math.abs(left), Math.abs(right)) * 8;
}

function approximatelyEqualDerivedStatistic(left: number, right: number) {
  return Math.abs(left - right) <= 1e-12 * Math.max(1, Math.abs(left), Math.abs(right));
}

function persistedHistogramDiagnostic(series: Pick<SimulationSeries, 'values' | 'histogram'>): string | undefined {
  if (!Array.isArray(series.values) || !series.values.length || series.values.some((value) => !Number.isFinite(value))) return '试验值序列为空或包含非有限值。';
  if (!Array.isArray(series.histogram) || !series.histogram.length) return '结果分箱缺失。';
  const expectedHistogram = buildHistogram(series.values, series.histogram.length);
  if (expectedHistogram.length !== series.histogram.length) return '结果分箱数量无法由试验值重建。';
  const derivedFields = ['minimum', 'maximum', 'width', 'probability', 'density', 'cumulativeProbability', 'reverseCumulativeProbability'] as const;
  const invalid = series.histogram.some((bin, index) => {
    const expected = expectedHistogram[index];
    if (!expected || !Number.isSafeInteger(bin.count) || bin.count < 0
      || !Number.isSafeInteger(bin.cumulativeCount) || !Number.isSafeInteger(bin.reverseCumulativeCount)
      || bin.count !== expected.count || bin.cumulativeCount !== expected.cumulativeCount || bin.reverseCumulativeCount !== expected.reverseCumulativeCount) return true;
    return derivedFields.some((field) => {
      const actualValue = bin[field];
      const expectedValue = expected[field];
      return typeof actualValue !== 'number' || typeof expectedValue !== 'number'
        || !Number.isFinite(actualValue) || !Number.isFinite(expectedValue)
        || !approximatelyEqual(actualValue, expectedValue);
    });
  });
  return invalid ? '结果分箱与试验值派生结果不一致。' : undefined;
}

function tornadoSourceDiagnostic(source: SimulationResult | null | undefined, targetId?: string) {
  if (!source) return '请先完成一次仿真运行。';
  if (!hasCompleteSimulationLineage(source)) return '当前仿真结果谱系不完整。';
  if (source.completedTrials !== source.requestedTrials) return '当前仿真尚未完成全部请求试验。';
  if (!Number.isSafeInteger(source.calculationErrors) || source.calculationErrors < 0 || source.calculationErrors > source.completedTrials) return '当前仿真计算错误计数无效。';
  if (!Object.keys(source.assumptions).length || !Object.keys(source.forecasts).length) return '龙卷风分析需要至少一个假设和一个预测。';
  const target = targetId ? source.forecasts[targetId] : Object.values(source.forecasts)[0];
  if (!target) return '当前选择的目标预测不存在。';
  const series = [...Object.values(source.assumptions), target];
  const expected = source.completedTrials - source.calculationErrors;
  const audits = series.map((item) => inspectTrialIndexMapping(item, source.completedTrials));
  if (audits.some((audit) => audit.status !== 'provided' || audit.count !== expected)) return '当前假设或预测序列缺少与成功试验等长的全局试验索引。';
  const indexes = audits[0]!.indexes!;
  if (audits.some((audit) => audit.indexes?.some((index, position) => index !== indexes[position]))) return '当前假设与预测序列的全局试验索引不一致。';
  return undefined;
}

function simulationSnapshotDiagnostic(result: SimulationResult | null | undefined, workbook: WorkbookModel, cells: SheetCellMap, distributions: Record<string, DistributionDefinition>) {
  if (!result) return '仿真结果快照缺失。';
  if (!hasCompleteSimulationLineage(result)) return '仿真结果快照谱系不完整。';
  if (result.modelId !== workbook.id || result.modelName !== workbook.name) return '仿真结果快照与当前工作簿不一致。';
  if (result.engineVersion !== ENGINE_VERSION) return '仿真结果快照引擎版本与当前运行时不一致。';
  if (result.completedTrials !== result.requestedTrials || result.calculationErrors !== 0) return '仿真结果快照未完整完成或包含计算错误。';
  const runtime = buildRuntimeModel(workbook, cells[workbook.activeSheet] ?? {}, distributions);
  if (result.modelHash !== hashRuntimeModel(runtime)) {
    return '仿真结果快照模型哈希与当前工作簿计算模型不一致。';
  }
  const expectedAssumptions = runtime.assumptions.map((item) => item.id).sort();
  const expectedForecasts = runtime.forecasts.map((item) => item.id).sort();
  const matchesSeries = (series: Record<string, SimulationSeries>, expected: string[]) => {
    const ids = Object.keys(series).sort();
    return ids.length === expected.length && ids.every((id, index) => id === expected[index])
      && Object.values(series).every((item) => inspectTrialIndexMapping(item, result.completedTrials).status === 'provided');
  };
  if (!matchesSeries(result.assumptions, expectedAssumptions) || !matchesSeries(result.forecasts, expectedForecasts)) return '仿真结果快照序列与当前模型对象或全局试验映射不一致。';
  const invalidHistogramSeries = [...Object.values(result.assumptions), ...Object.values(result.forecasts)]
    .find((series) => persistedHistogramDiagnostic(series));
  if (invalidHistogramSeries) return `仿真结果快照序列“${invalidHistogramSeries.name}”的结果分箱与试验值不一致。`;
  return undefined;
}

function tornadoResultDiagnostic(analysis: TornadoAnalysisResult, source: SimulationResult, targetId: string, lowPercentile: number, highPercentile: number) {
  const sourceDiagnostic = tornadoSourceDiagnostic(source, targetId);
  if (sourceDiagnostic) return sourceDiagnostic;
  if (!analysis || analysis.resultVersion !== TORNADO_RESULT_VERSION || typeof analysis.analysisRunId !== 'string' || !analysis.analysisRunId.trim() || analysis.sourceRunId !== source.runId || analysis.modelHash !== source.modelHash || analysis.sourceResultVersion !== source.resultVersion || analysis.engineVersion !== source.engineVersion || typeof analysis.createdAt !== 'string' || Number.isNaN(Date.parse(analysis.createdAt))) return '龙卷风分析谱系与当前仿真运行不一致。';
  if (!analysis.target || typeof analysis.target !== 'object' || !analysis.configuration || typeof analysis.configuration !== 'object' || !Array.isArray(analysis.items) || !Array.isArray(analysis.trialIndexes) || !Array.isArray(analysis.diagnostics) || analysis.items.some((item) => !item || !Array.isArray(item.lowTrials) || !Array.isArray(item.highTrials))) return '龙卷风分析结果缺少逐项影响或全局试验索引。';
  if (!/^fnv1a64:[0-9a-f]{16}$/i.test(analysis.modelHash)
    || !Number.isSafeInteger(analysis.totalTrials) || analysis.totalTrials < 1
    || !Number.isSafeInteger(analysis.retainedTrials) || analysis.retainedTrials < 1 || analysis.retainedTrials > analysis.totalTrials
    || !Number.isSafeInteger(analysis.calculationErrors) || analysis.calculationErrors < 0 || analysis.calculationErrors > analysis.totalTrials
    || analysis.trialIndexes.length !== analysis.retainedTrials
    || analysis.trialIndexes.some((index, position) => !Number.isSafeInteger(index) || index < 0 || index >= analysis.totalTrials || (position > 0 && index <= analysis.trialIndexes[position - 1]!))
    || !Number.isFinite(analysis.configuration.lowPercentile) || !Number.isFinite(analysis.configuration.highPercentile)
    || !(analysis.configuration.lowPercentile >= 0 && analysis.configuration.lowPercentile < analysis.configuration.highPercentile && analysis.configuration.highPercentile <= 1)
    || analysis.configuration.lowPercentile !== analysis.lowPercentile || analysis.configuration.highPercentile !== analysis.highPercentile
    || analysis.diagnostics.some((item) => typeof item !== 'string')) return '龙卷风分析结果的计数、分位配置或全局试验索引无效。';
  const sourceConfiguration = source.runConfiguration;
  const recordedConfiguration = analysis.sourceRunConfiguration;
  if (!sourceConfiguration || !recordedConfiguration || recordedConfiguration.requestedTrials !== sourceConfiguration.requestedTrials || recordedConfiguration.seed !== sourceConfiguration.seed || recordedConfiguration.samplingMethod !== sourceConfiguration.samplingMethod || recordedConfiguration.useSameRandomNumbers !== sourceConfiguration.useSameRandomNumbers || recordedConfiguration.percentileDirection !== sourceConfiguration.percentileDirection) return '龙卷风分析记录的来源运行配置不一致。';
  if (analysis.configuration.targetForecastId !== targetId || analysis.target.id !== targetId || analysis.configuration.lowPercentile !== lowPercentile || analysis.configuration.highPercentile !== highPercentile || analysis.lowPercentile !== lowPercentile || analysis.highPercentile !== highPercentile) return '龙卷风分析结果与当前目标或分位配置不一致。';
  const target = source.forecasts[targetId];
  const sourceAssumptions = Object.values(source.assumptions);
  if (analysis.stopped !== false
    || analysis.terminationReason !== 'completed'
    || analysis.processedItems !== sourceAssumptions.length
    || analysis.totalItems !== sourceAssumptions.length) return '龙卷风完成结果的停止状态或已处理假设计数无效。';
  if (!target || analysis.target.name !== target.name || analysis.target.address !== target.address || analysis.totalTrials !== source.completedTrials || analysis.retainedTrials !== source.completedTrials - source.calculationErrors || analysis.calculationErrors !== source.calculationErrors || !Number.isFinite(analysis.baselineTargetMean)) return '龙卷风分析来源目标或试验计数不一致。';
  const mappings = [target, ...sourceAssumptions].map((series) => inspectTrialIndexMapping(series, source.completedTrials));
  if (mappings.some((audit) => audit.status !== 'provided')) return '龙卷风分析来源序列缺少有效的全局试验索引。';
  const indexes = mappings[0]!.indexes!;
  if (mappings.some((audit) => audit.indexes?.length !== indexes.length || audit.indexes?.some((index, position) => index !== indexes[position])) || analysis.trialIndexes.length !== indexes.length || analysis.trialIndexes.some((index, position) => index !== indexes[position])) return '龙卷风分析来源序列的全局试验索引不一致。';
  if (analysis.items.length !== sourceAssumptions.length || new Set(analysis.items.map((item) => item.assumptionId)).size !== analysis.items.length) return '龙卷风分析项目与当前假设集合不一致。';
  const expectedLowCount = Math.max(1, Math.ceil(analysis.retainedTrials * lowPercentile));
  const expectedHighCount = analysis.retainedTrials - Math.min(analysis.retainedTrials - 1, Math.floor(analysis.retainedTrials * highPercentile));
  for (let position = 0; position < analysis.items.length; position += 1) {
    const item = analysis.items[position]!;
    const assumption = source.assumptions[item.assumptionId];
    const modelOrder = sourceAssumptions.findIndex((candidate) => candidate.id === item.assumptionId);
    if (!assumption || modelOrder < 0 || item.modelOrder !== modelOrder || item.assumptionName !== assumption.name || item.assumptionAddress !== assumption.address) return '龙卷风分析项目身份或模型顺序与当前假设不一致。';
    if (![item.lowValue, item.highValue, item.lowTargetMean, item.highTargetMean, item.lowDelta, item.highDelta, item.impact].every(Number.isFinite)) return '龙卷风分析包含非有限结果字段。';
    if (!approximatelyEqual(item.lowDelta, item.lowTargetMean - analysis.baselineTargetMean) || !approximatelyEqual(item.highDelta, item.highTargetMean - analysis.baselineTargetMean) || !approximatelyEqual(item.impact, item.highTargetMean - item.lowTargetMean)) return '龙卷风分析影响值与目标均值不一致。';
    if (position > 0) {
      const previous = analysis.items[position - 1]!;
      const tied = approximatelyEqual(Math.abs(item.impact), Math.abs(previous.impact));
      if (!tied && Math.abs(item.impact) > Math.abs(previous.impact)) return '龙卷风分析项目未按绝对影响降序排列。';
      if (tied && (item.modelOrder < previous.modelOrder || (item.modelOrder === previous.modelOrder && item.assumptionId.localeCompare(previous.assumptionId, 'en-US') < 0))) return '龙卷风分析同影响项目未按模型顺序和标识排序。';
    }
    const requiredLowCount = item.diagnostic ? analysis.retainedTrials : expectedLowCount;
    const requiredHighCount = item.diagnostic ? analysis.retainedTrials : expectedHighCount;
    if (item.lowTrialCount !== requiredLowCount || item.highTrialCount !== requiredHighCount || item.lowTrials.length !== item.lowTrialCount || item.highTrials.length !== item.highTrialCount) return '龙卷风分析低高分位样本数与配置不一致。';
    for (const pairs of [item.lowTrials, item.highTrials]) {
      if (new Set(pairs.map((pair) => pair?.retainedPosition)).size !== pairs.length || pairs.some((pair) => !pair || !Number.isSafeInteger(pair.retainedPosition) || pair.retainedPosition < 0 || pair.retainedPosition >= analysis.retainedTrials || !Number.isSafeInteger(pair.globalTrialIndex) || pair.globalTrialIndex !== analysis.trialIndexes[pair.retainedPosition])) return '龙卷风分析低高分位试验映射无效。';
    }
  }
  return undefined;
}

type TornadoUiStatus = 'idle' | 'running' | 'cancelling' | 'cancelled' | 'completed' | 'failed';

function tornadoCancelledResultDiagnostic(analysis: TornadoAnalysisResult, source: SimulationResult, targetId: string, lowPercentile: number, highPercentile: number) {
  const sourceDiagnostic = tornadoSourceDiagnostic(source, targetId);
  if (sourceDiagnostic) return sourceDiagnostic;
  if (!analysis
    || analysis.resultVersion !== TORNADO_CANCELLED_RESULT_VERSION
    || analysis.stopped !== true
    || analysis.terminationReason !== 'cancelled'
    || typeof analysis.analysisRunId !== 'string'
    || !analysis.analysisRunId.trim()
    || analysis.sourceRunId !== source.runId
    || analysis.modelHash !== source.modelHash
    || analysis.sourceResultVersion !== source.resultVersion
    || analysis.engineVersion !== source.engineVersion
    || typeof analysis.createdAt !== 'string'
    || Number.isNaN(Date.parse(analysis.createdAt))) return '已取消龙卷风分析的运行身份或停止原因无效。';
  if (!analysis.target || typeof analysis.target !== 'object'
    || !analysis.configuration || typeof analysis.configuration !== 'object'
    || !Array.isArray(analysis.items)
    || !Array.isArray(analysis.trialIndexes)
    || !Array.isArray(analysis.diagnostics)
    || analysis.items.some((item) => !item || !Array.isArray(item.lowTrials) || !Array.isArray(item.highTrials))) return '已取消龙卷风分析缺少部分审计字段。';
  const sourceAssumptions = Object.values(source.assumptions);
  if (!Number.isSafeInteger(analysis.processedItems)
    || !Number.isSafeInteger(analysis.totalItems)
    || analysis.processedItems! < 0
    || analysis.totalItems !== sourceAssumptions.length
    || analysis.processedItems! > analysis.totalItems!
    || analysis.items.length !== analysis.processedItems
    || new Set(analysis.items.map((item) => item.assumptionId)).size !== analysis.items.length) return '已取消龙卷风分析的已处理假设计数无效。';
  if (!/^fnv1a64:[0-9a-f]{16}$/i.test(analysis.modelHash)
    || !Number.isSafeInteger(analysis.totalTrials) || analysis.totalTrials < 1
    || !Number.isSafeInteger(analysis.retainedTrials) || analysis.retainedTrials < 1 || analysis.retainedTrials > analysis.totalTrials
    || !Number.isSafeInteger(analysis.calculationErrors) || analysis.calculationErrors < 0 || analysis.calculationErrors > analysis.totalTrials
    || analysis.trialIndexes.length !== analysis.retainedTrials
    || analysis.trialIndexes.some((index, position) => !Number.isSafeInteger(index) || index < 0 || index >= analysis.totalTrials || (position > 0 && index <= analysis.trialIndexes[position - 1]!))
    || !Number.isFinite(analysis.configuration.lowPercentile) || !Number.isFinite(analysis.configuration.highPercentile)
    || !(analysis.configuration.lowPercentile >= 0 && analysis.configuration.lowPercentile < analysis.configuration.highPercentile && analysis.configuration.highPercentile <= 1)
    || analysis.configuration.lowPercentile !== analysis.lowPercentile || analysis.configuration.highPercentile !== analysis.highPercentile
    || analysis.diagnostics.some((item) => typeof item !== 'string')) return '已取消龙卷风分析的计数、分位配置或试验索引无效。';
  const sourceConfiguration = source.runConfiguration;
  const recordedConfiguration = analysis.sourceRunConfiguration;
  if (!sourceConfiguration || !recordedConfiguration
    || recordedConfiguration.requestedTrials !== sourceConfiguration.requestedTrials
    || recordedConfiguration.seed !== sourceConfiguration.seed
    || recordedConfiguration.samplingMethod !== sourceConfiguration.samplingMethod
    || recordedConfiguration.useSameRandomNumbers !== sourceConfiguration.useSameRandomNumbers
    || recordedConfiguration.percentileDirection !== sourceConfiguration.percentileDirection) return '已取消龙卷风分析记录的来源运行配置不一致。';
  if (analysis.configuration.targetForecastId !== targetId
    || analysis.target.id !== targetId
    || analysis.configuration.lowPercentile !== lowPercentile
    || analysis.configuration.highPercentile !== highPercentile
    || analysis.lowPercentile !== lowPercentile
    || analysis.highPercentile !== highPercentile) return '已取消龙卷风分析与当前目标或分位配置不一致。';
  const target = source.forecasts[targetId];
  if (!target
    || analysis.target.name !== target.name
    || analysis.target.address !== target.address
    || analysis.totalTrials !== source.completedTrials
    || analysis.retainedTrials !== source.completedTrials - source.calculationErrors
    || analysis.calculationErrors !== source.calculationErrors
    || !Number.isFinite(analysis.baselineTargetMean)) return '已取消龙卷风分析的来源目标或试验计数不一致。';
  const mappings = [target, ...sourceAssumptions].map((series) => inspectTrialIndexMapping(series, source.completedTrials));
  if (mappings.some((audit) => audit.status !== 'provided')) return '已取消龙卷风分析来源缺少有效试验索引。';
  const indexes = mappings[0]!.indexes!;
  if (mappings.some((audit) => audit.indexes?.length !== indexes.length || audit.indexes?.some((index, position) => index !== indexes[position]))
    || analysis.trialIndexes.length !== indexes.length
    || analysis.trialIndexes.some((index, position) => index !== indexes[position])) return '已取消龙卷风分析来源的试验索引不一致。';
  const processedIds = new Set(sourceAssumptions.slice(0, analysis.processedItems).map((item) => item.id));
  if (analysis.items.some((item) => !processedIds.has(item.assumptionId))) return '已取消龙卷风分析未保留候选边界前的假设前缀。';
  const expectedLowCount = Math.max(1, Math.ceil(analysis.retainedTrials * lowPercentile));
  const expectedHighCount = analysis.retainedTrials - Math.min(analysis.retainedTrials - 1, Math.floor(analysis.retainedTrials * highPercentile));
  for (let position = 0; position < analysis.items.length; position += 1) {
    const item = analysis.items[position]!;
    const assumption = source.assumptions[item.assumptionId];
    const modelOrder = sourceAssumptions.findIndex((candidate) => candidate.id === item.assumptionId);
    if (!assumption || modelOrder < 0 || modelOrder >= analysis.processedItems! || item.modelOrder !== modelOrder || item.assumptionName !== assumption.name || item.assumptionAddress !== assumption.address) return '已取消龙卷风分析的假设身份或模型顺序不一致。';
    if (![item.lowValue, item.highValue, item.lowTargetMean, item.highTargetMean, item.lowDelta, item.highDelta, item.impact].every(Number.isFinite)) return '已取消龙卷风分析包含非有限部分结果。';
    if (!approximatelyEqual(item.lowDelta, item.lowTargetMean - analysis.baselineTargetMean)
      || !approximatelyEqual(item.highDelta, item.highTargetMean - analysis.baselineTargetMean)
      || !approximatelyEqual(item.impact, item.highTargetMean - item.lowTargetMean)) return '已取消龙卷风分析的部分影响值不一致。';
    if (position > 0) {
      const previous = analysis.items[position - 1]!;
      const tied = approximatelyEqual(Math.abs(item.impact), Math.abs(previous.impact));
      if (!tied && Math.abs(item.impact) > Math.abs(previous.impact)) return '已取消龙卷风分析项目未按绝对影响降序排列。';
      if (tied && (item.modelOrder < previous.modelOrder || (item.modelOrder === previous.modelOrder && item.assumptionId.localeCompare(previous.assumptionId, 'en-US') < 0))) return '已取消龙卷风分析同影响项目排序无效。';
    }
    const requiredLowCount = item.diagnostic ? analysis.retainedTrials : expectedLowCount;
    const requiredHighCount = item.diagnostic ? analysis.retainedTrials : expectedHighCount;
    if (item.lowTrialCount !== requiredLowCount || item.highTrialCount !== requiredHighCount || item.lowTrials.length !== item.lowTrialCount || item.highTrials.length !== item.highTrialCount) return '已取消龙卷风分析的低高分位样本计数无效。';
    for (const pairs of [item.lowTrials, item.highTrials]) {
      if (new Set(pairs.map((pair) => pair?.retainedPosition)).size !== pairs.length || pairs.some((pair) => !pair || !Number.isSafeInteger(pair.retainedPosition) || pair.retainedPosition < 0 || pair.retainedPosition >= analysis.retainedTrials || !Number.isSafeInteger(pair.globalTrialIndex) || pair.globalTrialIndex !== analysis.trialIndexes[pair.retainedPosition])) return '已取消龙卷风分析的低高分位试验映射无效。';
    }
  }
  return undefined;
}

function TornadoChart({ analysis }: { analysis: TornadoAnalysisResult }) {
  const maximumDelta = Math.max(Number.EPSILON, analysis.items.reduce((maximum, item) => Math.max(maximum, Math.abs(item.lowDelta), Math.abs(item.highDelta)), 0));
  const zeroX = 335;
  const halfWidth = 195;
  const scale = (value: number) => zeroX + value / maximumDelta * halfWidth;
  const height = 72 + analysis.items.length * 48;
  return <svg className="tornado-chart" viewBox={`0 0 560 ${height}`} role="img" aria-label="龙卷风双向影响图" {...tornadoAttributes(analysis)} data-zero-axis={zeroX} data-maximum-absolute-delta={maximumDelta} data-trial-index-count={analysis.trialIndexes.length}><title>{analysis.target.name} 相对基准均值的低高分位双向影响</title><line className="tornado-zero-axis" x1={zeroX} x2={zeroX} y1="28" y2={height - 30} /><line className="tornado-scale-axis" x1={zeroX - halfWidth} x2={zeroX + halfWidth} y1={height - 29} y2={height - 29} /><text x={zeroX - halfWidth} y={height - 10}>{formatResultNumber(-maximumDelta)}</text><text x={zeroX} y={height - 10} textAnchor="middle">0</text><text x={zeroX + halfWidth} y={height - 10} textAnchor="end">+{formatResultNumber(maximumDelta)}</text>{analysis.items.map((item, index) => { const y = 32 + index * 48; const lowX = scale(item.lowDelta); const highX = scale(item.highDelta); return <g className="tornado-impact-row" key={item.assumptionId} data-assumption-id={item.assumptionId} data-model-order={item.modelOrder} data-low-delta={item.lowDelta} data-high-delta={item.highDelta} data-impact={item.impact} data-low-trial-count={item.lowTrialCount} data-high-trial-count={item.highTrialCount} data-low-global-trial-index-count={item.lowTrials.length} data-high-global-trial-index-count={item.highTrials.length}><text className="tornado-label" x="8" y={y + 14}>{item.assumptionName}</text><rect className="tornado-bar tornado-bar--low" x={Math.min(zeroX, lowX)} y={y} width={Math.abs(lowX - zeroX)} height="13" /><rect className="tornado-bar tornado-bar--high" x={Math.min(zeroX, highX)} y={y + 16} width={Math.abs(highX - zeroX)} height="13" /><text className="tornado-value" x={lowX + (item.lowDelta < 0 ? -4 : 4)} y={y + 11} textAnchor={item.lowDelta < 0 ? 'end' : 'start'}>{formatResultNumber(item.lowDelta)}</text><text className="tornado-value" x={highX + (item.highDelta < 0 ? -4 : 4)} y={y + 27} textAnchor={item.highDelta < 0 ? 'end' : 'start'}>{formatResultNumber(item.highDelta)}</text></g>; })}<g className="tornado-legend"><rect x="8" y={height - 22} width="9" height="9" className="tornado-bar--low" /><text x="21" y={height - 14}>低分位目标偏差</text><rect x="100" y={height - 22} width="9" height="9" className="tornado-bar--high" /><text x="113" y={height - 14}>高分位目标偏差</text></g></svg>;
}

function TornadoResultView({ analysis, source, targetId, lowPercentile, highPercentile, status, error, progress }: { analysis: TornadoAnalysisResult | null; source: SimulationResult; targetId: string; lowPercentile: number; highPercentile: number; status: TornadoUiStatus; error: string; progress: TornadoAsyncProgress | null }) {
  if (status === 'running' || status === 'cancelling') {
    const completedItems = progress?.completedItems ?? 0;
    const totalItems = progress?.totalItems ?? Object.keys(source.assumptions).length;
    const percent = progress?.percent ?? 0;
    const phaseLabel = progress?.phase === 'items' ? '处理假设' : progress?.phase === 'cancelled' ? '取消完成' : progress?.phase === 'completed' ? '完成审计' : '校验来源';
    return <div className="tornado-state tornado-progress" role="status" aria-live="polite" data-tornado-status={status} data-progress-phase={progress?.phase ?? 'validating'} data-completed-items={completedItems} data-processed-items={completedItems} data-total-items={totalItems} data-progress-percent={percent}><Activity size={28} /><strong>{status === 'cancelling' ? '正在取消龙卷风分析' : '龙卷风分析运行中'}</strong><span>{phaseLabel} · 已处理假设 {completedItems} / {totalItems}</span><div className="tornado-progress__metrics"><span>{percent.toFixed(1)}%</span><span>按假设边界更新</span></div><div className="progress-track" role="progressbar" aria-label="龙卷风分析进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`已处理假设 ${completedItems} / ${totalItems}`}><i style={{ width: `${percent}%` }} /></div><small>完成或取消审计返回前不显示图形、统计表或导出结果。</small></div>;
  }
  if (status === 'cancelled') {
    if (!analysis) return <div className="tornado-result-gate" role="alert" data-tornado-status="cancelled"><div className="notice notice--danger"><Info size={16} /><span><strong>取消审计不可用</strong><small>{error || '取消运行未返回可核验的部分审计。'}</small></span></div></div>;
    const diagnostic = tornadoCancelledResultDiagnostic(analysis, source, targetId, lowPercentile, highPercentile);
    if (diagnostic) return <div className="tornado-result-gate" role="alert" data-tornado-status="cancelled"><div className="notice notice--danger"><Info size={16} /><span><strong>取消审计不可用</strong><small>{diagnostic}</small></span></div></div>;
    return <div className="tornado-cancelled-audit" data-testid="tornado-cancelled-audit" data-tornado-status="cancelled" {...tornadoAttributes(analysis)}><div className="notice notice--warning" role="status"><Info size={16} /><span><strong>龙卷风分析已取消</strong><small>已保留同一运行在假设边界前的部分审计；不展示完成图表、影响统计，也不允许导出或持久化。</small></span></div><section className="result-lineage tornado-lineage" aria-label="已取消龙卷风分析审计" {...tornadoAttributes(analysis)} data-tornado-status="cancelled"><div className="result-lineage__heading"><strong>已取消运行审计</strong><span>{analysis.resultVersion}</span></div><dl><div><dt>分析运行标识</dt><dd title={analysis.analysisRunId}>{analysis.analysisRunId}</dd></div><div><dt>来源运行标识</dt><dd title={analysis.sourceRunId}>{analysis.sourceRunId}</dd></div><div><dt>停止原因</dt><dd>用户取消（假设边界）</dd></div><div><dt>已处理 / 总假设</dt><dd>{analysis.processedItems} / {analysis.totalItems}</dd></div><div><dt>模型哈希</dt><dd title={analysis.modelHash}>{analysis.modelHash}</dd></div><div><dt>生成时间</dt><dd title={analysis.createdAt}>{analysis.createdAt}</dd></div></dl></section><div className="notice notice--neutral"><Info size={16} /><span>{analysis.diagnostics.join('；')}</span></div></div>;
  }
  if (status === 'failed') return <div className="tornado-result-gate" role="alert" data-tornado-status="failed"><div className="notice notice--danger"><Info size={16} /><span><strong>龙卷风结果不可用</strong><small>{error || '分析未返回完整结果。'}</small></span></div><p>失败、不完整或谱系不可核验时不会生成图形与统计表。</p></div>;
  if (!analysis) return <div className="tornado-state tornado-idle" data-tornado-status={status}><h3>分析说明</h3><p className="detail-copy">龙卷风图仅使用当前运行的真实假设序列与目标预测序列。</p><div className="notice notice--neutral"><Info size={16} /><span>配置低高分位后执行分析；运行前不显示图形或统计表。</span></div></div>;
  const diagnostic = tornadoResultDiagnostic(analysis, source, targetId, lowPercentile, highPercentile);
  if (diagnostic) return <div className="tornado-result-gate" role="alert" data-tornado-status={status}><div className="notice notice--danger"><Info size={16} /><span><strong>龙卷风结果不可用</strong><small>{diagnostic}</small></span></div></div>;
  const attributes = tornadoAttributes(analysis);
  return <div className="tornado-results" data-testid="tornado-result" data-tornado-status="completed" {...attributes}><div className="section-heading"><div><span className="eyebrow">真实分位子集影响</span><h3>{analysis.target.name}</h3></div><ResultBadge label="自主分析结果" /></div><section className="result-lineage tornado-lineage" aria-label="龙卷风分析谱系" {...attributes}><div className="result-lineage__heading"><strong>龙卷风分析谱系</strong><span>{analysis.resultVersion}</span></div><dl><div><dt>分析运行标识</dt><dd title={analysis.analysisRunId}>{analysis.analysisRunId}</dd></div><div><dt>来源运行标识</dt><dd title={analysis.sourceRunId}>{analysis.sourceRunId}</dd></div><div><dt>模型哈希</dt><dd title={analysis.modelHash}>{analysis.modelHash}</dd></div><div><dt>生成时间</dt><dd title={analysis.createdAt}>{analysis.createdAt}</dd></div><div><dt>引擎 / 结果版本</dt><dd>{analysis.engineVersion} / {analysis.resultVersion}</dd></div><div><dt>来源结果版本</dt><dd>{analysis.sourceResultVersion}</dd></div><div><dt>完成 / 保留 / 错误</dt><dd>{analysis.totalTrials} / {analysis.retainedTrials} / {analysis.calculationErrors}</dd></div><div><dt>目标基准均值</dt><dd>{formatResultNumber(analysis.baselineTargetMean)}</dd></div></dl></section><TornadoChart analysis={analysis} /><div className="tornado-table-wrap"><table className="statistics-table tornado-result-table" aria-label="龙卷风影响明细" {...attributes}><thead><tr><th>假设</th><th>低 / 高假设值</th><th>低 / 高目标均值</th><th>低 / 高样本数</th><th>影响</th><th>诊断</th></tr></thead><tbody>{analysis.items.map((item) => <tr key={item.assumptionId} data-assumption-id={item.assumptionId} data-model-order={item.modelOrder} data-low-delta={item.lowDelta} data-high-delta={item.highDelta} data-impact={item.impact} data-diagnostic={item.diagnostic ?? ''}><th scope="row">{item.assumptionName}<small>{item.assumptionAddress}</small></th><td>{formatResultNumber(item.lowValue)} / {formatResultNumber(item.highValue)}</td><td>{formatResultNumber(item.lowTargetMean)} / {formatResultNumber(item.highTargetMean)}</td><td>{item.lowTrialCount} / {item.highTrialCount}</td><td className={item.impact >= 0 ? 'positive' : 'negative'}>{item.impact >= 0 ? '+' : ''}{formatResultNumber(item.impact)}</td><td>{item.diagnostic ?? '低高分位子集有效'}</td></tr>)}</tbody></table></div><div className="notice notice--neutral"><Info size={16} /><span>{analysis.diagnostics.join('；')}</span></div></div>;
}

function App() {
  const [workspaceStorageKey] = useState(() => window.cbwHost ? (window.cbwHost.workspaceScope ? `${WORKSPACE_DRAFT_KEY}:${hashModelDocument(window.cbwHost.workspaceScope)}` : null) : WORKSPACE_DRAFT_KEY);
  const [restoredWorkspace] = useState(() => { try { return workspaceStorageKey ? readWorkspaceDraft(window.localStorage, workspaceStorageKey) : null; } catch { return null; } });
  const [projectState, dispatchProject] = useReducer(projectStateReducer, undefined, () => createProjectState(restoredWorkspace?.projects ?? workbooks, restoredWorkspace?.selectedProjectId));
  const availableWorkbooks = projectState.projects;
  const [sessions, setSessions] = useState<Record<string, WorkbookSession>>(() => restoredWorkspace?.sessions ?? Object.fromEntries(workbooks.map((book) => {
    const sourceSheetCells = book.sheetCells ?? Object.fromEntries(book.sheets.map((sheet) => [sheet, sheet === book.activeSheet ? book.cells : {}]));
    const definedNames = structuredClone(book.definedNames ?? []);
    const mergedRanges = structuredClone(book.mergedRanges ?? Object.fromEntries(book.sheets.map((sheet) => [sheet, []])));
    const sheetCells = recalculateWorkbookCells(sourceSheetCells, { preserveValuesOnEvaluationError: true, definedNames }).sheetCells;
    const cells = sheetCells[book.activeSheet] ?? {};
    const runtime = buildRuntimeModel(book, cells);
    return [book.id, {
      sheetCells,
      definedNames,
      mergedRanges,
      xlsxPreservation: book.xlsxPreservation,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      correlations: {},
    }];
  })));
  const selectedWorkbook = getSelectedProject(projectState) ?? availableWorkbooks[0];
  const workbookId = selectedWorkbook.id;
  const session = sessions[selectedWorkbook.id] ?? {
    sheetCells: selectedWorkbook.sheetCells ?? Object.fromEntries(selectedWorkbook.sheets.map((sheet) => [sheet, {}])),
    definedNames: selectedWorkbook.definedNames ?? [],
    mergedRanges: selectedWorkbook.mergedRanges ?? Object.fromEntries(selectedWorkbook.sheets.map((sheet) => [sheet, []])),
    assumptionDistributions: {},
    correlations: {},
  } satisfies WorkbookSession;
  const workbook = useMemo(() => ({ ...selectedWorkbook, sheetCells: session.sheetCells, definedNames: session.definedNames, mergedRanges: session.mergedRanges, xlsxPreservation: session.xlsxPreservation, cells: session.sheetCells[selectedWorkbook.activeSheet] ?? {} }), [selectedWorkbook, session]);
  const [editHistory, setEditHistory] = useState<{ past: Array<{ projectState: typeof projectState; sessions: typeof sessions }>; future: Array<{ projectState: typeof projectState; sessions: typeof sessions }> }>({ past: [], future: [] });
  const previousEdit = useRef({ projectState, sessions });
  const restoringEdit = useRef(false);
  useEffect(() => {
    if (previousEdit.current.projectState === projectState && previousEdit.current.sessions === sessions) return;
    const previous = previousEdit.current;
    previousEdit.current = { projectState, sessions };
    if (restoringEdit.current) { restoringEdit.current = false; return; }
    setEditHistory((history) => ({ past: [...history.past, previous].slice(-20), future: [] }));
  }, [projectState, sessions]);
  const activeSheet = workbook.activeSheet;
  const [selectedAddress, setSelectedAddress] = useState('C5');
  const [dialog, setDialog] = useState<DialogId>('welcome');
  const [discardedImportedSimulation, setDiscardedImportedSimulation] = useState<{ modelId: string; diagnostic: string } | null>(null);
  const [ribbonTab, setRibbonTab] = useState('Crystal Ball');
  const [sideOpen, setSideOpen] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);
  const [runState, dispatchRun] = useReducer(runStateReducer, undefined, createRunState);
  const [executionMode, setExecutionMode] = useState<ExecutionMode>(() => restoredWorkspace?.executionMode ?? resolveInitialExecutionMode());
  const [serverTaskState, setServerTaskState] = useState<{ task: SimulationTask | null; loading: boolean; error: string }>({ task: null, loading: false, error: '' });
  const [hostBusinessContext] = useState(() => window.cbwHost?.businessContext ? structuredClone(window.cbwHost.businessContext) : undefined);
  const [serverLibraryOpen, setServerLibraryOpen] = useState(false);
  const [publishedBinding, setPublishedBinding] = useState<{ workbookId: string; modelReference: SimulationTask['model']; projectReference: SimulationTask['project']; fingerprint?: string } | null>(null);
  const [pendingHistoryTask, setPendingHistoryTask] = useState<SimulationTask | null>(null);
  const [serverReadiness, setServerReadiness] = useState<ServerReadinessState>({ status: 'checking', message: '' });
  const taskApi = useMemo<TaskApiClient>(() => createTaskApiClient({
    baseUrl: import.meta.env.VITE_CBW_TASK_API_BASE_URL?.trim() || '/api/v1',
    getAuthHeaders: async () => {
      if (window.cbwHost) return hostAuthHeaders();
      if (!import.meta.env.DEV) return {};
      const id = import.meta.env.VITE_CBW_PRINCIPAL_ID?.trim();
      const roles = import.meta.env.VITE_CBW_PRINCIPAL_ROLES?.trim();
      const name = import.meta.env.VITE_CBW_PRINCIPAL_NAME?.trim();
      if (!id || !roles) return {};
      return {
        'x-principal-id': id,
        'x-principal-roles': roles,
        ...(name ? { 'x-principal-name': encodeURIComponent(name) } : {}),
      };
    },
    refreshAuthHeaders: () => hostAuthHeaders(true),
  }), []);
  const serverTaskAbortRef = useRef<AbortController | null>(null);
  const serverTaskGenerationRef = useRef(0);
  const serverReadinessAbortRef = useRef<AbortController | null>(null);
  const serverReadinessGenerationRef = useRef(0);
  const checkServerReadiness = useCallback(() => {
    const generation = serverReadinessGenerationRef.current + 1;
    serverReadinessGenerationRef.current = generation;
    serverReadinessAbortRef.current?.abort();
    const controller = new AbortController();
    serverReadinessAbortRef.current = controller;
    setServerReadiness({ status: 'checking', message: '' });
    void taskApi.getReadiness({ signal: controller.signal }).then(() => {
      if (controller.signal.aborted || serverReadinessGenerationRef.current !== generation) return;
      setServerReadiness({ status: 'ready', message: '' });
    }).catch((error) => {
      if (controller.signal.aborted || serverReadinessGenerationRef.current !== generation) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '无法检查任务服务就绪状态。';
      setServerReadiness({ status: 'unavailable', message });
    }).finally(() => {
      if (serverReadinessAbortRef.current === controller) serverReadinessAbortRef.current = null;
    });
  }, [taskApi]);
  useEffect(() => {
    if (executionMode !== 'server') {
      serverReadinessGenerationRef.current += 1;
      serverReadinessAbortRef.current?.abort();
      serverReadinessAbortRef.current = null;
      setServerReadiness({ status: 'unchecked', message: '' });
      return;
    }
    checkServerReadiness();
    return () => {
      serverReadinessGenerationRef.current += 1;
      serverReadinessAbortRef.current?.abort();
      serverReadinessAbortRef.current = null;
    };
  }, [checkServerReadiness, executionMode]);
  // State updates are asynchronous: guard the submission pipeline itself so
  // two immediate clicks cannot enqueue duplicate server tasks.
  const serverTaskLaunchRef = useRef(false);
  const [chartType, setChartType] = useState<ChartType>('Forecast');
  const [zoom, setZoom] = useState(100);
  const [distributionId, setDistributionId] = useState('normal');
  const [galleryCategory, setGalleryCategory] = useState('Basic');
  const [gallerySearch, setGallerySearch] = useState('');
  const [favorites, setFavorites] = useState<string[]>(['normal', 'triangular']);
  const [fitTab, setFitTab] = useState('Data');
  const [fitRange, setFitRange] = useState('需求影响模型!C5:C7');
  const [fitOrientation, setFitOrientation] = useState('列');
  const [fitHasHeader, setFitHasHeader] = useState(false);
  const [fitCandidates, setFitCandidates] = useState<string[]>(() => [...defaultFitIds]);
  const [fitBinomialTrials, setFitBinomialTrials] = useState('');
  const [fitPopulation, setFitPopulation] = useState('');
  const [fitDraws, setFitDraws] = useState('');
  const [fitMetric, setFitMetric] = useState('柯尔莫哥洛夫-斯米尔诺夫');
  const [fitConfidence, setFitConfidence] = useState('0.95');
  const [fitParameterMode, setFitParameterMode] = useState('自动估计');
  const [fitBinCount, setFitBinCount] = useState('12');
  const [fitExcludeOutliers, setFitExcludeOutliers] = useState(false);
  const [fitPreviewReady, setFitPreviewReady] = useState(false);
  const [fitResultId, setFitResultId] = useState('normal');
  const [fitResults, setFitResults] = useState<DistributionFitResult[]>([]);
  const [fitBatchResults, setFitBatchResults] = useState<BatchDistributionFitResult[]>([]);
  const [fitSeriesId, setFitSeriesId] = useState('');
  const [fitResultSignature, setFitResultSignature] = useState('');
  const [fitServerTask, setFitServerTask] = useState<SimulationTask | null>(null);
  const [fitExecutionStatus, setFitExecutionStatus] = useState<'idle' | 'running' | 'cancelling' | 'failed' | 'completed'>('idle');
  const [fitExecutionError, setFitExecutionError] = useState('');
  const fitServerTaskRef = useRef<SimulationTask | null>(null);
  const fitServerAbortRef = useRef<AbortController | null>(null);
  const fitExecutionGenerationRef = useRef(0);
  const fitExecutionContextRef = useRef('');
  const [scenarioName, setScenarioName] = useState('新建情景');
  const [scenarioTargetId, setScenarioTargetId] = useState('');
  const [scenarioConditions, setScenarioConditions] = useState<ScenarioConditionForm[]>([]);
  const [scenarioResult, setScenarioResult] = useState<ScenarioAnalysisResult | null>(null);
  const [scenarioAnalysisError, setScenarioAnalysisError] = useState('');
  const [scenarioAnalysisStatus, setScenarioAnalysisStatus] = useState<'idle' | 'running' | 'completed' | 'failed'>('idle');
  const scenarioRequestTokenRef = useRef(0);
  const scenarioRequestContextRef = useRef('');
  const [pendingScenarioRestore, setPendingScenarioRestore] = useState<{ result: OpenModelScenarioResult; configurationApplied: boolean } | null>(null);
  const [tornadoTargetId, setTornadoTargetId] = useState('');
  const [tornadoLowPercentile, setTornadoLowPercentile] = useState('10');
  const [tornadoHighPercentile, setTornadoHighPercentile] = useState('90');
  const [tornadoResult, setTornadoResult] = useState<TornadoAnalysisResult | null>(null);
  const [tornadoUiStatus, setTornadoUiStatus] = useState<TornadoUiStatus>('idle');
  const [tornadoProgress, setTornadoProgress] = useState<TornadoAsyncProgress | null>(null);
  const [tornadoAnalysisError, setTornadoAnalysisError] = useState('');
  const [tornadoServerTask, setTornadoServerTask] = useState<SimulationTask | null>(null);
  const [pendingTornadoRestore, setPendingTornadoRestore] = useState<TornadoAnalysisResult | null>(null);
  const tornadoRunTokenRef = useRef(0);
  const tornadoCancelRef = useRef(false);
  const tornadoServerAbortRef = useRef<AbortController | null>(null);
  const tornadoServerTaskRef = useRef<SimulationTask | null>(null);
  const restoringTornadoSourceRef = useRef<string | null>(null);
  const restoringScenarioSourceRef = useRef<string | null>(null);
  useEffect(() => {
    const sourceKey = runState.result
      ? `${runState.result.runId}|${runState.result.modelHash}|${runState.result.resultVersion}|${runState.result.completedTrials}|${runState.result.calculationErrors}`
      : null;
    if (sourceKey && restoringTornadoSourceRef.current === sourceKey) {
      restoringTornadoSourceRef.current = null;
      return;
    }
    tornadoCancelRef.current = true;
    tornadoRunTokenRef.current += 1;
    tornadoServerAbortRef.current?.abort();
    const activeTornadoTask = tornadoServerTaskRef.current;
    if (activeTornadoTask && ['queued', 'running', 'paused'].includes(activeTornadoTask.status)) void taskApi.cancelTask(activeTornadoTask.id, { reason: '龙卷风来源任务或执行模式已变化。' }).catch(() => undefined);
    tornadoServerTaskRef.current = null;
    setTornadoServerTask(null);
    setPendingTornadoRestore(null);
    setTornadoResult(null);
    setTornadoProgress(null);
    setTornadoUiStatus('idle');
    setTornadoAnalysisError('');
  }, [executionMode, serverTaskState.task?.id, serverTaskState.task?.status, runState.status, runState.result?.runId, runState.result?.modelHash, runState.result?.resultVersion, runState.result?.completedTrials, runState.result?.calculationErrors]);
  useEffect(() => {
    if (!pendingTornadoRestore || runState.status !== 'completed' || !runState.result) return;
    const { targetForecastId, lowPercentile, highPercentile } = pendingTornadoRestore.configuration;
    const diagnostic = tornadoResultDiagnostic(pendingTornadoRestore, runState.result, targetForecastId, lowPercentile, highPercentile);
    setPendingTornadoRestore(null);
    if (diagnostic) return;
    setTornadoTargetId(targetForecastId);
    setTornadoLowPercentile(String(lowPercentile * 100));
    setTornadoHighPercentile(String(highPercentile * 100));
    setTornadoResult(structuredClone(pendingTornadoRestore));
    setTornadoProgress(null);
    tornadoCancelRef.current = false;
    setTornadoUiStatus('completed');
    setTornadoAnalysisError('');
  }, [pendingTornadoRestore, runState.result, runState.status]);
  useEffect(() => {
    const source = runState.result;
    const sourceKey = source ? `${source.runId}|${source.modelHash}|${source.resultVersion}|${source.completedTrials}|${source.calculationErrors}` : null;
    if (!source) {
      if (pendingScenarioRestore || restoringScenarioSourceRef.current) return;
      setScenarioResult(null);
      setScenarioAnalysisError('');
      return;
    }
    if (sourceKey && restoringScenarioSourceRef.current === sourceKey) {
      restoringScenarioSourceRef.current = null;
      return;
    }
    setPendingScenarioRestore(null);
    setScenarioResult(null);
    setScenarioAnalysisError('');
  }, [runState.result?.runId, runState.result?.modelHash, runState.result?.resultVersion, runState.result?.completedTrials, runState.result?.calculationErrors]);
  const [oracleReport, setOracleReport] = useState<OracleCbRecognitionReport | null>(null);
  const [oracleFileName, setOracleFileName] = useState('');
  const [assumptionName, setAssumptionName] = useState('新建假设');
  const [assumptionParams, setAssumptionParams] = useState<Record<string, string[]>>(() => ({ ...distributionDefaults }));
  const [definitionMore, setDefinitionMore] = useState(false);
  const [decisionName, setDecisionName] = useState('新建决策变量');
  const [decisionLower, setDecisionLower] = useState('0');
  const [decisionUpper, setDecisionUpper] = useState('100');
  const [decisionType, setDecisionType] = useState<'Continuous' | 'Discrete'>('Continuous');
  const [decisionStep, setDecisionStep] = useState('1');
  const [forecastName, setForecastName] = useState('新建预测');
  const [forecastUnits, setForecastUnits] = useState('数值');
  const [forecastTab, setForecastTab] = useState('Window');

  const [runTab, setRunTab] = useState('Trials');
  const [runPrefs, setRunPrefs] = useState<RunPrefs>(() => restorePreferences({
    trials: '5000', seed: '999', sampleSize: '500', method: 'Monte Carlo', speed: 'Normal',
    stopErrors: true, precision: false, sameSequence: true, storeValues: true, correlations: true,
    assumeZeroes: false, macros: false, showPanel: true, leaveOpen: false, percentile: 'Above a value', format: 'Percentile', capability: false,
  }, restoredWorkspace?.runPrefs));
  const editSignatures = useMemo(() => Object.fromEntries(projectState.projects.map((book) => [book.id, hashModelDocument({ book, session: sessions[book.id] })])), [projectState.projects, sessions]);
  const initialEditSignatures = useRef(editSignatures);
  const [exportedSignatures, setExportedSignatures] = useState<Record<string, string>>(restoredWorkspace ? {} : initialEditSignatures.current);
  const hasUnsavedEdits = Object.entries(editSignatures).some(([id, signature]) => exportedSignatures[id] !== signature);
  const [draftError, setDraftError] = useState('');
  useEffect(() => {
    const save = () => { try { if (!workspaceStorageKey) throw new Error('主平台尚未提供用户草稿范围，请导出开放模型保存。'); writeWorkspaceDraft(window.localStorage, projectState, sessions, runPrefs, executionMode, workspaceStorageKey); setDraftError(''); } catch (error) { setDraftError(error instanceof Error ? error.message : '自动草稿保存失败，请导出开放模型。'); } };
    const timer = window.setTimeout(save, 300);
    window.addEventListener('pagehide', save);
    return () => { window.clearTimeout(timer); window.removeEventListener('pagehide', save); };
  }, [projectState, sessions, runPrefs, executionMode, workspaceStorageKey]);
  const configuredTrials = Math.max(1, Number(runPrefs.trials) || 5000);
  const simulation = {
    status: (runState.status === 'completed' || runState.status === 'failed' ? 'stopped' : runState.status) as SimulationStatus,
    trial: runState.trial,
    maxTrials: runState.requestedTrials || configuredTrials,
    hasResults: Boolean(runState.result),
    result: runState.result,
  };
  const serverTaskActive = executionMode === 'server' && Boolean(serverTaskState.task && (serverTaskState.task.status === 'queued' || serverTaskState.task.status === 'running' || serverTaskState.task.status === 'paused'));
  const displayedTrial = executionMode === 'server' ? serverTaskState.task?.completedTrials ?? 0 : simulation.trial;
  const displayedMaxTrials = executionMode === 'server' ? serverTaskState.task?.requestedTrials ?? configuredTrials : simulation.maxTrials;
  const displayedErrors = executionMode === 'server' ? serverTaskState.task?.errorCount ?? 0 : runState.errors;
  const simulationResultDiagnostic = runState.result
    ? !hasCompleteSimulationLineage(runState.result)
      ? '当前结果谱系不完整，不能作为可用计算结果。'
      : getRunResultDiagnostic(runState.result)
        ?? undefined
    : undefined;
  const hasUsableSimulationResult = runState.status === 'completed'
    && Boolean(runState.result)
    && !simulationResultDiagnostic;
  const durationObject = workbook.objects.find(o => o.id === 'gjb-sr-f2');
  const durationSheet = durationObject && session.sheetCells[durationObject.sheet];
  const schedule = durationObject && durationSheet?.[durationObject.address]?.formula === '=C8+C10'
    && hasUsableSimulationResult && runState.result?.samplingVersion === SAMPLING_VERSION && !runState.result.calculationErrors
    && runState.result.completedTrials === runState.result.requestedTrials
    ? scheduleAttainment(runState.result.forecasts[durationObject.id]?.values ?? [],durationSheet.C9?.value) : undefined;
  const runContextLabel = executionMode === 'server' && serverTaskState.task
    ? serverTaskStatusLabels[serverTaskState.task.status]
    : executionMode === 'server' && serverTaskState.error
      ? '服务端任务失败'
      : executionMode === 'server' && serverReadiness.status === 'checking'
        ? '正在检查服务端'
        : executionMode === 'server' && serverReadiness.status === 'unavailable'
          ? '服务端不可用'
      : runState.status === 'running'
    ? `运行中 ${runState.trial.toLocaleString('zh-CN')}`
    : runState.status === 'paused'
      ? '运行已暂停'
      : runState.status === 'failed'
        ? '运行失败'
        : hasUsableSimulationResult
          ? '计算结果可用'
          : runState.result
            ? '计算结果不可用'
            : runState.status === 'stopped'
              ? '运行已停止'
              : '模型编辑';
  const statusbarRunLabel = executionMode === 'server' && serverTaskState.task
    ? serverTaskStatusLabels[serverTaskState.task.status]
    : executionMode === 'server' && serverTaskState.error
      ? '服务端任务失败'
      : executionMode === 'server' && serverReadiness.status === 'checking'
        ? '检查服务端'
        : executionMode === 'server' && serverReadiness.status === 'unavailable'
          ? '服务端不可用'
      : runState.status === 'idle'
    ? '就绪'
    : runState.status === 'running'
      ? '计算中'
      : runState.status === 'paused'
        ? '已暂停 / 单步'
        : runState.status === 'failed'
          ? '计算失败'
          : hasUsableSimulationResult
            ? '计算完成'
            : runState.result
              ? '结果不可用'
              : '已停止';
  const [controlMore, setControlMore] = useState(true);
  const [cellPrefTab, setCellPrefTab] = useState('Assumptions');
  const [cellColor, setCellColor] = useState('#dbeafe');
  const [cellPattern, setCellPattern] = useState('Solid');
  const [addComment, setAddComment] = useState(true);
  const [reportType, setReportType] = useState('Full');
  const [reportSections, setReportSections] = useState(['Model summary', 'Assumptions', 'Decision variables', 'Forecasts', 'Charts', 'Statistics', 'Percentiles']);
  const [extractTypes, setExtractTypes] = useState(['Statistics', 'Percentiles']);
  const [percentiles, setPercentiles] = useState('10, 25, 50, 75, 90');
  const [chartBinRange, setChartBinRange] = useState<ChartBinRange>('displayed');
  const [toolSelection, setToolSelection] = useState('Batch Fit');
  const [decisionTableName, setDecisionTableName] = useState('新建决策表');
  const [decisionTableTargetId, setDecisionTableTargetId] = useState('');
  const [decisionTableRanges, setDecisionTableRanges] = useState<Record<string, { lower: string; upper: string; step: string }>>({});
  const [decisionTableMaximumCombinations, setDecisionTableMaximumCombinations] = useState('10000');
  const [decisionTableResult, setDecisionTableResult] = useState<DecisionTableResult | null>(null);
  const [decisionTableResultOrigin, setDecisionTableResultOrigin] = useState<DecisionTableResultOrigin | null>(null);
  const [decisionTableServerTask, setDecisionTableServerTask] = useState<SimulationTask | null>(null);
  const [decisionTableUiStatus, setDecisionTableUiStatus] = useState<DecisionTableUiStatus>('idle');
  const [decisionTableExecutionError, setDecisionTableExecutionError] = useState('');
  const decisionTableServerTaskRef = useRef<SimulationTask | null>(null);
  const decisionTableServerAbortRef = useRef<AbortController | null>(null);
  const decisionTableRunTokenRef = useRef(0);
  const decisionTableLaunchRef = useRef(false);
  const decisionTableRequestRef = useRef<{ definition: DecisionTableDefinition; maximumCombinations: number; modelHash: string; modelVersion: string; projectReference: SimulationTask['project'] } | null>(null);
  const [optimizationName, setOptimizationName] = useState('新建优化');
  const [optimizationTargetId, setOptimizationTargetId] = useState('');
  const [optimizationDirection, setOptimizationDirection] = useState<'maximize' | 'minimize' | 'target'>('maximize');
  const [optimizationTargetValue, setOptimizationTargetValue] = useState('0');
  const [optimizationAdditionalTargetId, setOptimizationAdditionalTargetId] = useState('');
  const [optimizationAdditionalDirection, setOptimizationAdditionalDirection] = useState<'maximize' | 'minimize'>('minimize');
  const [optimizationAlgorithm, setOptimizationAlgorithm] = useState<OptimizationAlgorithm>('deterministic-grid');
  const [optimizationRanges, setOptimizationRanges] = useState<Record<string, OptimizationVariableForm>>({});
  const [optimizationMaxEvaluations, setOptimizationMaxEvaluations] = useState('100000');
  const [optimizationConstraintEnabled, setOptimizationConstraintEnabled] = useState(false);
  const [optimizationConstraintForecastId, setOptimizationConstraintForecastId] = useState('');
  const [optimizationConstraintOperator, setOptimizationConstraintOperator] = useState<'less-than-or-equal' | 'greater-than-or-equal' | 'equal' | 'between'>('less-than-or-equal');
  const [optimizationConstraintValue, setOptimizationConstraintValue] = useState('0');
  const [optimizationConstraintUpper, setOptimizationConstraintUpper] = useState('100');
  const [optimizationResult, setOptimizationResult] = useState<OptimizationResult | null>(null);
  const [optimizationResultSignature, setOptimizationResultSignature] = useState('');
  const [optimizationUiStatus, setOptimizationUiStatus] = useState<OptimizationUiStatus>('idle');
  const [optimizationError, setOptimizationError] = useState('');
  const [optimizationProgress, setOptimizationProgress] = useState<OptimizationProgress | null>(null);
  const [pendingOptimizationRestore, setPendingOptimizationRestore] = useState<{ result: OptimizationResult; configurationApplied: boolean } | null>(null);
  const optimizationCancelRef = useRef(false);
  const optimizationRunTokenRef = useRef(0);
  const [optimizationServerTask, setOptimizationServerTask] = useState<SimulationTask | null>(null);
  const optimizationServerTaskRef = useRef<SimulationTask | null>(null);
  const optimizationServerAbortRef = useRef<AbortController | null>(null);
  const [optTab, setOptTab] = useState('Welcome');
  const [predictorTab, setPredictorTab] = useState('Welcome');
  const [predictorMode, setPredictorMode] = useState<'time-series' | 'regression'>('time-series');
  const [predictorName, setPredictorName] = useState('新建时间序列预测');
  const [predictorRange, setPredictorRange] = useState('');
  const [predictorRangeTouched, setPredictorRangeTouched] = useState(false);
  const [predictorPeriodLabelRange, setPredictorPeriodLabelRange] = useState('');
  const [predictorPeriodColumn, setPredictorPeriodColumn] = useState('');
  const [predictorDependentColumn, setPredictorDependentColumn] = useState('');
  const [predictorDriverColumns, setPredictorDriverColumns] = useState<string[]>([]);
  const [predictorHorizon, setPredictorHorizon] = useState('12');
  const [predictorMethod, setPredictorMethod] = useState<TimeSeriesMethod>('auto');
  const [predictorArimaOrder, setPredictorArimaOrder] = useState<SupportedArimaOrderValue>('1,1,2');
  const [predictorArimaIncludeConstant, setPredictorArimaIncludeConstant] = useState(true);
  const [predictorArimaParameterMode, setPredictorArimaParameterMode] = useState<'estimated' | 'fixed'>('estimated');
  const [predictorHoltParameterMode, setPredictorHoltParameterMode] = useState<'estimated' | 'fixed'>('estimated');
  const [predictorHoltAlpha, setPredictorHoltAlpha] = useState('0.5');
  const [predictorHoltBeta, setPredictorHoltBeta] = useState('0.5');
  const [predictorFixedIntercept, setPredictorFixedIntercept] = useState('0');
  const [predictorFixedNonSeasonalAr, setPredictorFixedNonSeasonalAr] = useState<string[]>(['0']);
  const [predictorFixedNonSeasonalMa, setPredictorFixedNonSeasonalMa] = useState<string[]>(['0', '0']);
  const [predictorFixedSeasonalAr, setPredictorFixedSeasonalAr] = useState<string[]>([]);
  const [predictorFixedSeasonalMa, setPredictorFixedSeasonalMa] = useState<string[]>([]);
  const [predictorSeasonLength, setPredictorSeasonLength] = useState('4');
  // SARIMA defaults intentionally preserve the previous seasonal form:
  // SARIMA(1,0,0)(1,0,0)[s].  The six independent controls below expose the
  // complete low-order contract without changing legacy defaults.
  const [predictorSeasonalAr, setPredictorSeasonalAr] = useState<'0' | '1' | '2'>('1');
  const [predictorSeasonalDifferenceOrder, setPredictorSeasonalDifferenceOrder] = useState<'0' | '1'>('0');
  const [predictorSeasonalMa, setPredictorSeasonalMa] = useState<'0' | '1' | '2'>('0');
  const [predictorSeasonalP, setPredictorSeasonalP] = useState<'0' | '1' | '2'>('1');
  const [predictorSeasonalDifference, setPredictorSeasonalDifference] = useState<'0' | '1'>('0');
  const [predictorSeasonalMovingAverage, setPredictorSeasonalMovingAverage] = useState<'0' | '1' | '2'>('0');
  const [predictorConfidence, setPredictorConfidence] = useState('0.95');
  const [predictorMovingWindow, setPredictorMovingWindow] = useState('3');
  const [predictorResult, setPredictorResult] = useState<PredictorResult | null>(null);
  const [predictorResultOrigin, setPredictorResultOrigin] = useState<PredictorResultOrigin | null>(null);
  const [predictorUiStatus, setPredictorUiStatus] = useState<PredictorUiStatus>('idle');
  const [predictorExecutionError, setPredictorExecutionError] = useState('');
  const [predictorServerTask, setPredictorServerTask] = useState<SimulationTask | null>(null);
  const predictorServerTaskRef = useRef<SimulationTask | null>(null);
  const predictorServerAbortRef = useRef<AbortController | null>(null);
  const predictorRunTokenRef = useRef(0);
  const [bootstrapResult, setBootstrapResult] = useState<BootstrapResult | null>(null);
  const [dataAnalysisResult, setDataAnalysisResult] = useState<DataAnalysisResult | null>(null);
  const [twoDimensionalResult, setTwoDimensionalResult] = useState<TwoDimensionalSimulationResult | null>(null);
  const [formulaDraft, setFormulaDraft] = useState('');
  const dialogRef = useRef<DialogId>(dialog);
  const ownsHistoryEntry = useRef(false);
  const simulationRunRef = useRef<SimulationRun | null>(null);
  const recentlySavedAssumptionRef = useRef<string | null>(null);
  const runPrefsSignature = [runPrefs.trials, runPrefs.seed, runPrefs.sampleSize, runPrefs.method, runPrefs.stopErrors, runPrefs.precision, runPrefs.sameSequence, runPrefs.storeValues, runPrefs.correlations, runPrefs.assumeZeroes, runPrefs.macros, runPrefs.percentile, runPrefs.format, runPrefs.capability].join('|');
  const previousRunPrefsSignature = useRef(runPrefsSignature);

  useEffect(() => {
    if (previousRunPrefsSignature.current === runPrefsSignature) return;
    previousRunPrefsSignature.current = runPrefsSignature;
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    setScenarioResult(null);
    setScenarioAnalysisError('');
  }, [runPrefsSignature]);

  const cells = session.sheetCells[activeSheet] ?? {};
  const hiddenGridCellCount = useMemo(() => Object.keys(cells).filter((address) => !parseAddress(address) && !(isFrozenStage(cells) && /^XFA[1-8]$/.test(address))).length, [cells]);
  const selectedCell = cells[selectedAddress];
  const assumptions = workbook.objects.filter((item) => item.kind === 'assumption');
  const decisions = workbook.objects.filter((item) => item.kind === 'decision');
  const forecasts = workbook.objects.filter((item) => item.kind === 'forecast');
  const currentModelHash = useMemo(() => hashRuntimeModel(buildRuntimeModel(workbook, cells, session.assumptionDistributions)), [workbook, cells, session.assumptionDistributions]);
  const invalidateDecisionTableExecution = (reason = '决策表上下文已变化。', options: { clearResult?: boolean; notifyUser?: boolean } = {}) => {
    const clearResult = options.clearResult ?? true;
    const task = decisionTableServerTaskRef.current;
    const active = Boolean(task && ['queued', 'running', 'paused'].includes(task.status));
    decisionTableRunTokenRef.current += 1;
    decisionTableServerAbortRef.current?.abort();
    decisionTableServerAbortRef.current = null;
    if (active && task) void taskApi.cancelTask(task.id, { reason }).catch(() => undefined);
    if (active || clearResult) {
      decisionTableServerTaskRef.current = null;
      setDecisionTableServerTask(null);
    }
    if (clearResult || active) {
      setDecisionTableUiStatus('idle');
      setDecisionTableExecutionError('');
    }
    if (clearResult) {
      setDecisionTableResult(null);
      setDecisionTableResultOrigin(null);
      decisionTableRequestRef.current = null;
    }
    if (options.notifyUser) notify(`决策表任务已失效：${reason}`, 'warning');
  };
  const invalidateServerTask = (reason = '当前模型已变化。', notifyUser = false) => {
    invalidateDecisionTableExecution(reason);
    const task = serverTaskState.task;
    serverTaskGenerationRef.current += 1;
    serverTaskAbortRef.current?.abort();
    serverTaskAbortRef.current = null;
    if (task && (task.status === 'queued' || task.status === 'running' || task.status === 'paused')) {
      void taskApi.cancelTask(task.id, { reason }).catch(() => {
        // The local result is already invalidated; a failed best-effort cancel
        // is surfaced only when the user explicitly requests task control.
      });
    }
    setServerTaskState({ task: null, loading: false, error: '' });
    if (notifyUser) notify(`服务端任务已失效：${reason}`, 'warning');
  };
  const previousServerExecutionSignature = useRef(`${executionMode}|${runPrefsSignature}`);
  useEffect(() => {
    const signature = `${executionMode}|${runPrefsSignature}`;
    if (previousServerExecutionSignature.current === signature) return;
    previousServerExecutionSignature.current = signature;
    if (serverTaskState.task || serverTaskState.loading) invalidateServerTask(executionMode === 'server' ? '运行配置已变化。' : '已切换到离线浏览器模式。');
    else invalidateDecisionTableExecution(executionMode === 'server' ? '运行配置已变化。' : '已切换到离线浏览器模式。');
  }, [executionMode, runPrefsSignature]);
  useEffect(() => () => {
    const task = decisionTableServerTaskRef.current;
    decisionTableRunTokenRef.current += 1;
    decisionTableServerAbortRef.current?.abort();
    decisionTableServerAbortRef.current = null;
    if (task && ['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '决策表界面已卸载。' }).catch(() => undefined);
  }, [taskApi]);
  const predictorExportAudit = auditPredictorForCurrentWorkbook(predictorResult, workbook, session.sheetCells);
  const predictorResultForExport = predictorExportAudit.result;
  const hasUsablePredictorResult = Boolean(predictorResultForExport);
  const predictorExecutionLineage: PredictorExecutionLineage | undefined = predictorResultForExport
    ? predictorResultOrigin === 'offline'
      ? { executionMode: 'offline' }
      : predictorResultOrigin === 'server' && predictorServerTask?.status === 'succeeded'
        ? {
            executionMode: 'server',
            taskId: predictorServerTask.id,
            modelVersion: predictorServerTask.model.version,
            requestedWorkUnits: predictorServerTask.requestedTrials,
            completedWorkUnits: predictorServerTask.completedTrials,
            randomSeed: 0,
          }
        : { executionMode: 'snapshot' }
    : undefined;
  useEffect(() => {
    if (hasUsablePredictorResult) return;
    setReportSections((current) => current.includes('Predictor') ? current.filter((section) => section !== 'Predictor') : current);
    setExtractTypes((current) => current.includes('Predictor') ? current.filter((type) => type !== 'Predictor') : current);
  }, [hasUsablePredictorResult]);
  const bootstrapResultForExport = hasUsableSimulationResult && simulation.result && bootstrapResult && !bootstrapResultDiagnostic(bootstrapResult, simulation.result)
    ? bootstrapResult
    : undefined;
  const dataAnalysisAuditDataset = dataAnalysisDatasetForResult(workbook.id, workbook.name, session.sheetCells, dataAnalysisResult);
  const dataAnalysisResultForExport = dataAnalysisResult && !dataAnalysisResultDiagnostic(dataAnalysisResult, dataAnalysisAuditDataset)
    ? dataAnalysisResult
    : undefined;
  const twoDimensionalResultForExport = twoDimensionalResult && !twoDimensionalResultDiagnostic(twoDimensionalResult, currentModelHash, assumptions.map((item) => item.id), forecasts.map((item) => item.id))
    ? twoDimensionalResult
    : undefined;
  const decisionTableResultForExport = decisionTableResult && decisionTableResultOrigin !== 'offline' && decisionTableUiStatus === 'completed'
    ? decisionTableResult as DecisionTableRunResult
    : undefined;
  const tornadoResultForExport = tornadoUiStatus === 'completed' && tornadoResult && simulation.result && runState.status === 'completed' && !tornadoResultDiagnostic(tornadoResult, simulation.result, tornadoTargetId, Number(tornadoLowPercentile) / 100, Number(tornadoHighPercentile) / 100)
    ? tornadoResult
    : undefined;
  const analysisResultDiagnostics = {
    bootstrap: bootstrapResult ? (bootstrapResultForExport ? '' : 'Bootstrap 结果缺少当前完整仿真来源，无法导出。') : '尚未运行 Bootstrap。',
    dataAnalysis: dataAnalysisResult ? (dataAnalysisResultForExport ? '' : '数据分析结果与当前工作簿区域不一致，无法导出。') : '尚未运行数据分析。',
    twoDimensional: twoDimensionalResult ? (twoDimensionalResultForExport ? '' : '二维仿真结果未完整无错完成，无法导出。') : '尚未运行二维仿真。',
    tornado: tornadoResult ? (tornadoResultForExport ? '' : tornadoUiStatus === 'cancelled' ? '龙卷风分析已取消；部分审计不可导出或持久化。' : '龙卷风结果与当前仿真谱系或配置不一致，无法导出。') : '尚未运行龙卷风分析。',
    decisionTable: decisionTableResult ? (decisionTableResultForExport ? '' : decisionTableResultOrigin === 'offline' ? '离线决策表结果只保留在当前会话，不会写入开放模型。' : decisionTableExecutionError || '决策表结果未完成当前模型审计，无法导出。') : '尚未运行决策表。',
  };
  const optimizationModelHash = currentModelHash;
  const correlationInitialValues = useMemo(() => Object.fromEntries(
    assumptions.flatMap((first, firstIndex) => assumptions.slice(firstIndex + 1).map((second) => {
      const key = [first.id, second.id].sort().join('::');
      return [key, session.correlations[key] ?? 0];
    })),
  ), [session.correlations, workbook.objects]);
  const correlationDefinition = useMemo<RuntimeCorrelationDefinition | undefined>(() =>
    runPrefs.correlations ? correlationFromPairs(correlationValuesToDefinitions(session.correlations, session.correlationMetric)) : undefined,
    [runPrefs.correlations, session.correlations, session.correlationMetric]);

  const notify = (message: string, tone: Toast['tone'] = 'info') => setToast({ id: Date.now(), message, tone });

  const clearScenarioAnalysis = () => {
    scenarioRequestTokenRef.current += 1;
    setScenarioResult(null);
    setScenarioAnalysisError('');
    setScenarioAnalysisStatus('idle');
  };

  const optimizationConfigurationSignature = JSON.stringify({
    executionMode,
    workbookId: workbook.id,
    workbookName: workbook.name,
    modelHash: optimizationModelHash,
    decisionSources: decisions.map((item) => [item.id, item.address, cells[item.address]?.value]),
    optimizationName,
    optimizationTargetId,
    optimizationDirection,
    optimizationTargetValue,
    optimizationAdditionalTargetId,
    optimizationAdditionalDirection,
    optimizationAlgorithm,
    optimizationRanges,
    optimizationMaxEvaluations,
    optimizationConstraintEnabled,
    optimizationConstraintForecastId,
    optimizationConstraintOperator,
    optimizationConstraintValue,
    optimizationConstraintUpper,
  });
  const previousOptimizationConfigurationSignature = useRef(optimizationConfigurationSignature);

  useEffect(() => {
    if (previousOptimizationConfigurationSignature.current === optimizationConfigurationSignature) return;
    previousOptimizationConfigurationSignature.current = optimizationConfigurationSignature;
    optimizationCancelRef.current = true;
    optimizationRunTokenRef.current += 1;
    optimizationServerAbortRef.current?.abort();
    optimizationServerAbortRef.current = null;
    const activeTask = optimizationServerTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '优化配置、模型或执行模式已变化。' }).catch(() => undefined);
    optimizationServerTaskRef.current = null;
    setOptimizationServerTask(null);
    setOptimizationResult(null);
    setOptimizationResultSignature('');
    setOptimizationError('');
    setOptimizationProgress(null);
    setOptimizationUiStatus('idle');
  }, [optimizationConfigurationSignature, taskApi]);

  const downloadOptimizationExport = (format: 'csv' | 'html') => {
    if (optimizationResultSignature !== optimizationConfigurationSignature || optimizationUiStatus !== 'completed' || !optimizationResult) {
      notify('当前配置没有可导出的已完成优化结果。', 'error');
      return;
    }
    const audit = inspectOptimizationResult(optimizationResult, optimizationUiStatus, optimizationResultContext);
    if (audit.status !== 'completed' && audit.status !== 'no-feasible') {
      notify(audit.detail, 'error');
      return;
    }
    try {
      const artifact = generateOptimizationExport({ result: optimizationResult, workbookName: workbook.name });
      const isHtml = format === 'html';
      const blob = new Blob([isHtml ? artifact.html : artifact.csv], { type: isHtml ? 'text/html;charset=utf-8' : 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = isHtml ? artifact.htmlFileName : artifact.csvFileName;
      anchor.click();
      URL.revokeObjectURL(url);
      notify(`已生成 ${anchor.download}。`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '优化结果导出失败。', 'error');
    }
  };

  const scenarioConfigSignature = JSON.stringify({ scenarioName, scenarioTargetId, scenarioConditions });
  scenarioRequestContextRef.current = JSON.stringify({
    executionMode,
    taskId: serverTaskState.task?.id ?? null,
    taskStatus: serverTaskState.task?.status ?? null,
    source: runState.result ? [runState.result.runId, runState.result.modelHash, runState.result.resultVersion, runState.result.completedTrials, runState.result.calculationErrors] : null,
    configuration: scenarioConfigSignature,
  });
  const previousScenarioConfigSignature = useRef(scenarioConfigSignature);

  useEffect(() => {
    if (previousScenarioConfigSignature.current === scenarioConfigSignature) return;
    previousScenarioConfigSignature.current = scenarioConfigSignature;
    clearScenarioAnalysis();
  }, [scenarioConfigSignature]);

  useEffect(() => {
    clearScenarioAnalysis();
  }, [executionMode, serverTaskState.task?.id, serverTaskState.task?.status]);

  useEffect(() => {
    if (!pendingScenarioRestore || runState.status !== 'completed' || !runState.result) return;
    const snapshot = pendingScenarioRestore.result;
    const source = runState.result;
    const sourceDiagnostic = scenarioSnapshotDiagnostic(snapshot, source);
    if (sourceDiagnostic) {
      setPendingScenarioRestore(null);
      setScenarioResult(null);
      notify(`情景分析快照未恢复：${sourceDiagnostic}`, 'warning');
      return;
    }
     const restoredConditions: ScenarioConditionForm[] = snapshot.definition.conditions.map((condition, index) => ({
      id: `restored-scenario-condition-${index}`,
      seriesId: condition.seriesId,
      operator: condition.operator,
      lower: String(condition.value),
       upper: condition.upperValue === undefined ? '100' : String(condition.upperValue),
    }));
    if (!pendingScenarioRestore.configurationApplied) {
       setScenarioName(snapshot.definition.name);
       setScenarioTargetId(snapshot.definition.targetForecastId);
       setScenarioConditions(restoredConditions);
       // Keep the restored definition authoritative while React applies the form state.
       // The signature effect must not clear the pending snapshot during this turn.
      previousScenarioConfigSignature.current = JSON.stringify({
        scenarioName: snapshot.definition.name,
        scenarioTargetId: snapshot.definition.targetForecastId,
        scenarioConditions: restoredConditions,
      });
      setPendingScenarioRestore({ ...pendingScenarioRestore, configurationApplied: true });
      return;
    }
    if (!scenarioDefinitionMatchesForm(snapshot.definition, scenarioName, scenarioTargetId, scenarioConditions)) {
      setPendingScenarioRestore(null);
      setScenarioResult(null);
      notify('情景分析快照未恢复：情景界面配置与快照定义不一致。', 'warning');
      return;
    }
    setScenarioResult(structuredClone(snapshot));
    setScenarioAnalysisError('');
    setPendingScenarioRestore(null);
     previousScenarioConfigSignature.current = JSON.stringify({ scenarioName: snapshot.definition.name, scenarioTargetId: snapshot.definition.targetForecastId, scenarioConditions: restoredConditions });
     notify('已恢复仿真及自主情景分析结果快照。', 'success');
  }, [pendingScenarioRestore, runState.result, runState.status, scenarioConfigSignature, scenarioName, scenarioTargetId, scenarioConditions]);

  const exportCurrentModel = () => {
    try {
      const audit = inspectOptimizationResult(optimizationResult, optimizationUiStatus, optimizationResultContext);
      const optimizationSnapshot = optimizationResultSignature === optimizationConfigurationSignature
        && optimizationUiStatus === 'completed'
        && (audit.status === 'completed' || audit.status === 'no-feasible')
        ? optimizationResult ?? undefined
        : undefined;
      const simulationDiagnostic = simulationSnapshotDiagnostic(simulation.result, workbook, session.sheetCells, session.assumptionDistributions);
      const simulationSnapshot = hasUsableSimulationResult && !simulationDiagnostic && simulation.result
        ? simulation.result
        : undefined;
      let discardedPredictorSnapshot = false;
      let discardedBootstrapSnapshot = false;
      let discardedDataAnalysisSnapshot = false;
      let discardedTwoDimensionalSnapshot = false;
      let discardedDecisionTableSnapshot = false;
      const scenarioSource = simulationSnapshot ?? null;
      const scenarioSeries = scenarioSource && scenarioResult ? scenarioSeriesForDefinition(scenarioSource, scenarioResult.definition) : [];
      const scenarioMappingAudit = scenarioSource && scenarioResult ? inspectScenarioMapping(scenarioSeries, scenarioSource) : { status: 'invalid', label: '尚无运行结果', detail: '情景分析缺少当前完成的仿真来源。', indexes: [] } satisfies ScenarioMappingAudit;
      const scenarioDiagnostic = scenarioResult && scenarioSource && scenarioMappingAudit.status === 'global'
        ? scenarioSnapshotDiagnostic(scenarioResult, scenarioSource)
        : '情景结果缺少当前完成的仿真来源或有效全局试验映射。';
      const scenarioSnapshot = scenarioResult && scenarioSource && !scenarioDiagnostic && scenarioDefinitionMatchesForm(scenarioResult.definition, scenarioName, scenarioTargetId, scenarioConditions)
        ? scenarioResult
        : undefined;
      const tornadoSource = simulationSnapshot ?? null;
      const tornadoLow = Number(tornadoLowPercentile) / 100;
      const tornadoHigh = Number(tornadoHighPercentile) / 100;
      const tornadoDiagnostic = tornadoResult && tornadoSource && Number.isFinite(tornadoLow) && Number.isFinite(tornadoHigh)
        ? tornadoResultDiagnostic(tornadoResult, tornadoSource, tornadoTargetId, tornadoLow, tornadoHigh)
        : '龙卷风结果缺少当前完成的仿真来源或有效配置。';
      const tornadoSnapshot = tornadoUiStatus === 'completed' && !tornadoDiagnostic ? tornadoResult ?? undefined : undefined;
      const bootstrapSnapshot = bootstrapResult && simulationSnapshot && !bootstrapResultDiagnostic(bootstrapResult, simulationSnapshot)
        ? bootstrapResult
        : undefined;
      const dataAnalysisSnapshot = dataAnalysisResultForExport;
      const twoDimensionalSnapshot = twoDimensionalResult && !twoDimensionalResultDiagnostic(twoDimensionalResult, currentModelHash, assumptions.map((item) => item.id), forecasts.map((item) => item.id))
        ? twoDimensionalResult
        : undefined;
      discardedBootstrapSnapshot = Boolean(bootstrapResult && !bootstrapSnapshot);
      discardedDataAnalysisSnapshot = Boolean(dataAnalysisResult && !dataAnalysisSnapshot);
      discardedTwoDimensionalSnapshot = Boolean(twoDimensionalResult && !twoDimensionalSnapshot);
      discardedDecisionTableSnapshot = Boolean(decisionTableResult && !decisionTableResultForExport);
      const documentSession = {
        ...session,
        objects: workbook.objects,
        correlations: correlationValuesToDefinitions(session.correlations, session.correlationMetric),
        activeSheet,
        simulationResult: simulationSnapshot,
        scenarioResult: scenarioSnapshot,
        scenarioSourceResult: scenarioSnapshot && scenarioSource ? scenarioSource : undefined,
        predictorResult: predictorResult ?? undefined,
        optimizationResult: optimizationSnapshot,
        tornadoResult: tornadoSnapshot,
        tornadoSourceResult: tornadoSnapshot ? tornadoSource ?? undefined : undefined,
        bootstrapResult: bootstrapSnapshot,
        bootstrapSourceResult: bootstrapSnapshot && simulationSnapshot ? simulationSnapshot : undefined,
        dataAnalysisResult: dataAnalysisSnapshot,
        twoDimensionalResult: twoDimensionalSnapshot,
        decisionTableResult: decisionTableResultForExport,
      };
      let document: ReturnType<typeof createOpenModelDocument> | undefined;
      let exportSession = documentSession;
      for (let attempt = 0; !document && attempt < 6; attempt += 1) {
        try {
          document = createOpenModelDocument(workbook, exportSession);
        } catch (error) {
          const message = error instanceof Error ? error.message : '';
          if (exportSession.predictorResult !== undefined && message.includes('预测结果快照')) {
            discardedPredictorSnapshot = true;
            exportSession = { ...exportSession, predictorResult: undefined };
            continue;
          }
          if (exportSession.bootstrapResult !== undefined && message.includes('Bootstrap 结果快照')) {
            discardedBootstrapSnapshot = true;
            exportSession = { ...exportSession, bootstrapResult: undefined, bootstrapSourceResult: undefined };
            continue;
          }
          if (exportSession.dataAnalysisResult !== undefined && message.includes('数据分析结果快照')) {
            discardedDataAnalysisSnapshot = true;
            exportSession = { ...exportSession, dataAnalysisResult: undefined };
            continue;
          }
          if (exportSession.twoDimensionalResult !== undefined && message.includes('二维仿真结果快照')) {
            discardedTwoDimensionalSnapshot = true;
            exportSession = { ...exportSession, twoDimensionalResult: undefined };
            continue;
          }
          if (exportSession.decisionTableResult !== undefined && (message.includes('决策表') || message.includes('decision table'))) {
            discardedDecisionTableSnapshot = true;
            exportSession = { ...exportSession, decisionTableResult: undefined };
            continue;
          }
          throw error;
        }
      }
      if (!document) throw new Error('开放模型导出失败：无法创建可验证的模型文档。');
      const blob = new Blob([JSON.stringify(document, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      setExportedSignatures((current) => ({ ...current, [workbook.id]: editSignatures[workbook.id] }));
      anchor.download = `${workbook.name}.cbw.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      if ((simulation.result && !simulationSnapshot) || (scenarioResult && !scenarioSnapshot) || discardedPredictorSnapshot || (optimizationResult && !optimizationSnapshot) || (tornadoResult && !tornadoSnapshot) || discardedBootstrapSnapshot || discardedDataAnalysisSnapshot || discardedTwoDimensionalSnapshot || discardedDecisionTableSnapshot) notify('部分分析结果未通过快照保存校验，已仅导出可验证的模型与结果。', 'warning');
      else notify(`已生成 ${anchor.download}。`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '开放模型导出失败。', 'error');
    }
  };

  const exportCurrentWorkbookXlsx = () => {
    try {
      const bytes = exportStandardXlsx({ title: workbook.name, sheets: workbook.sheets, activeSheet, sheetCells: session.sheetCells, definedNames: session.definedNames, mergedRanges: session.mergedRanges, xlsxPreservation: session.xlsxPreservation });
      const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = `${workbook.name}.xlsx`;
      anchor.click();
      URL.revokeObjectURL(url);
      notify(`已生成 ${anchor.download}。`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Excel 工作簿导出失败。', 'error');
    }
  };

  const downloadReport = async (format: 'html' | 'csv' | 'xlsx' | 'pdf') => {
    if (!simulation.result || !hasUsableSimulationResult) {
      notify(simulationResultDiagnostic ?? '没有可用于生成报告的计算结果。', 'error');
      return;
    }
    if (!reportSections.length) {
      notify('请至少选择一个报告章节。', 'error');
      return;
    }
    const predictorRequested = reportType === 'Predictor' || reportSections.includes('Predictor');
    if (predictorRequested && !predictorResultForExport) {
      notify(predictorExportAudit.diagnostic, 'error');
      return;
    }
    const reportSnapshotRequirements: Array<[string, unknown, string]> = [
      ['Bootstrap', bootstrapResultForExport, analysisResultDiagnostics.bootstrap],
      ['Data analysis', dataAnalysisResultForExport, analysisResultDiagnostics.dataAnalysis],
      ['Two-dimensional simulation', twoDimensionalResultForExport, analysisResultDiagnostics.twoDimensional],
      ['Tornado analysis', tornadoResultForExport, analysisResultDiagnostics.tornado],
    ];
    const missingReportSnapshot = reportSnapshotRequirements.find(([section, value]) => reportSections.includes(section) && !value);
    if (missingReportSnapshot) {
      notify(`无法生成报告：${missingReportSnapshot[0]}结果不可用。${missingReportSnapshot[2]}`, 'error');
      return;
    }
    try {
      const input = {
        result: simulation.result,
        workbookName: workbook.name,
        reportType,
        sections: reportSections.map((section) => section === 'Two-dimensional simulation' ? 'Two-Dimensional Simulation' : section),
        decisionVariables: decisions,
        scenarioResult: scenarioResult ?? undefined,
        predictorResult: predictorResultForExport,
        predictorExecutionLineage,
        bootstrapResult: bootstrapResultForExport,
        dataAnalysisResult: dataAnalysisResultForExport,
        twoDimensionalResult: twoDimensionalResultForExport,
        tornadoResult: tornadoResultForExport,
      } as const;
      const report = generateReport(input);
      const extension = format === 'html' ? 'html' : format === 'xlsx' ? 'xlsx' : format === 'pdf' ? 'pdf' : 'csv';
      const mimeType = format === 'html' ? 'text/html;charset=utf-8' : format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : format === 'pdf' ? 'application/pdf' : 'text/csv;charset=utf-8';
      const blob = format === 'xlsx'
        ? new Blob([generateReportXlsx(input).bytes.slice().buffer as ArrayBuffer], { type: mimeType })
        : format === 'pdf'
          ? new Blob([(await generateReportPdf(input)).bytes.slice().buffer as ArrayBuffer], { type: mimeType })
          : new Blob([format === 'html' ? report.html : `\uFEFF${report.csv}`], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = `${report.baseName}.${extension}`;
      anchor.click();
      URL.revokeObjectURL(url);
      notify(`已生成 ${anchor.download}。`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '报告生成失败。', 'error');
    }
  };

  const downloadExtraction = () => {
    if (!simulation.result || !hasUsableSimulationResult) {
      notify(simulationResultDiagnostic ?? '没有可用于提取的计算结果。', 'error');
      return;
    }
    if (!extractTypes.length) {
      notify('请至少选择一种提取数据类型。', 'error');
      return;
    }
    if (percentileError) {
      notify(percentileError, 'error');
      return;
    }
    if (extractTypes.includes('Predictor') && !predictorResultForExport) {
      notify(predictorExportAudit.diagnostic, 'error');
      return;
    }
    const extractionSnapshotRequirements: Array<[string, unknown, string]> = [
      ['Bootstrap', bootstrapResultForExport, analysisResultDiagnostics.bootstrap],
      ['Data analysis', dataAnalysisResultForExport, analysisResultDiagnostics.dataAnalysis],
      ['Two-dimensional simulation', twoDimensionalResultForExport, analysisResultDiagnostics.twoDimensional],
      ['Tornado analysis', tornadoResultForExport, analysisResultDiagnostics.tornado],
    ];
    const missingExtractionSnapshot = extractionSnapshotRequirements.find(([type, value]) => extractTypes.includes(type) && !value);
    if (missingExtractionSnapshot) {
      notify(`无法生成提取文件：${missingExtractionSnapshot[0]}结果不可用。${missingExtractionSnapshot[2]}`, 'error');
      return;
    }
    try {
      const extraction = generateExtraction({
        result: simulation.result,
        workbookName: workbook.name,
        types: extractTypes.map((type) => type === 'Data analysis' ? 'Data Analysis' : type === 'Two-dimensional simulation' ? 'Two-Dimensional Simulation' : type) as ExtractionType[],
        percentiles: percentiles.split(',').map((value) => Number(value.trim())),
        chartBinRange,
        scenarioResult: scenarioResult ?? undefined,
        predictorResult: predictorResultForExport,
        predictorExecutionLineage,
        bootstrapResult: bootstrapResultForExport,
        dataAnalysisResult: dataAnalysisResultForExport,
        twoDimensionalResult: twoDimensionalResultForExport,
        tornadoResult: tornadoResultForExport,
      });
      const blob = new Blob([extraction.csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = extraction.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
      notify(`已生成 ${anchor.download}。`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '提取结果生成失败。', 'error');
    }
  };

  const importOpenModelFile = async (file: File) => {
    invalidateServerTask('正在导入新的开放模型。');
    try {
      const json = await file.text();
      let document: ReturnType<typeof parseOpenModelDocument>;
      let discardedSimulationSnapshot = false;
      let discardedScenarioSnapshot = false;
      let discardedPredictorSnapshot = false;
      let discardedOptimizationSnapshot = false;
      let discardedTornadoSnapshot = false;
      let discardedBootstrapSnapshot = false;
      let discardedDataAnalysisSnapshot = false;
      let discardedTwoDimensionalSnapshot = false;
      let discardedDecisionTableSnapshot = false;
      try {
        document = parseOpenModelDocument(json);
      } catch (parseError) {
        let parsed: { results?: unknown };
        try {
          parsed = JSON.parse(json) as { results?: unknown };
        } catch {
          throw parseError;
        }
        if (!parsed.results || typeof parsed.results !== 'object' || Array.isArray(parsed.results)) throw parseError;
        const snapshots = parsed.results as Record<string, unknown>;
        const hasSimulation = Object.prototype.hasOwnProperty.call(snapshots, 'simulation');
        const hasScenario = Object.prototype.hasOwnProperty.call(snapshots, 'scenario');
        const hasPredictor = Object.prototype.hasOwnProperty.call(snapshots, 'predictor');
        const hasOptimization = Object.prototype.hasOwnProperty.call(snapshots, 'optimization');
        const hasTornado = Object.prototype.hasOwnProperty.call(snapshots, 'tornado');
        const hasBootstrap = Object.prototype.hasOwnProperty.call(snapshots, 'bootstrap');
        const hasDataAnalysis = Object.prototype.hasOwnProperty.call(snapshots, 'dataAnalysis');
        const hasTwoDimensional = Object.prototype.hasOwnProperty.call(snapshots, 'twoDimensional');
        const hasDecisionTable = Object.prototype.hasOwnProperty.call(snapshots, 'decisionTable');
        if (!hasSimulation && !hasScenario && !hasPredictor && !hasOptimization && !hasTornado && !hasBootstrap && !hasDataAnalysis && !hasTwoDimensional && !hasDecisionTable) throw parseError;
        const parseWithout = (keys: string[]) => {
          const results = { ...snapshots };
          keys.forEach((key) => delete results[key]);
          return parseOpenModelDocument(JSON.stringify({ ...parsed, results }));
        };
        const presentKeys = ['simulation', 'scenario', 'predictor', 'optimization', 'tornado', 'bootstrap', 'dataAnalysis', 'twoDimensional', 'decisionTable']
          .filter((key) => Object.prototype.hasOwnProperty.call(snapshots, key));
        const candidates: string[][] = [];
        const collectRemovalSets = (start: number, targetSize: number, current: string[]) => {
          if (current.length === targetSize) {
            candidates.push([...current]);
            return;
          }
          for (let index = start; index <= presentKeys.length - (targetSize - current.length); index += 1) {
            collectRemovalSets(index + 1, targetSize, [...current, presentKeys[index]]);
          }
        };
        // Remove the smallest possible invalid subset so valid sibling snapshots survive import.
        for (let size = 1; size <= presentKeys.length; size += 1) collectRemovalSets(0, size, []);
        let recovered: ReturnType<typeof parseOpenModelDocument> | null = null;
        let removed: string[] = [];
        for (const keys of candidates) {
          try {
            recovered = parseWithout(keys);
            removed = keys;
            break;
          } catch {
            // Try the next independent snapshot combination.
          }
        }
        if (!recovered) throw parseError;
        document = recovered;
        discardedSimulationSnapshot = removed.includes('simulation') && hasSimulation;
        discardedScenarioSnapshot = removed.includes('scenario') && hasScenario;
        discardedPredictorSnapshot = removed.includes('predictor') && hasPredictor;
        discardedOptimizationSnapshot = removed.includes('optimization') && hasOptimization;
        discardedTornadoSnapshot = removed.includes('tornado') && hasTornado;
        discardedBootstrapSnapshot = removed.includes('bootstrap') && hasBootstrap;
        discardedDataAnalysisSnapshot = removed.includes('dataAnalysis') && hasDataAnalysis;
        discardedTwoDimensionalSnapshot = removed.includes('twoDimensional') && hasTwoDimensional;
        discardedDecisionTableSnapshot = removed.includes('decisionTable') && hasDecisionTable;
      }
      const formulaResult = recalculateWorkbookCells(structuredClone(document.workbook.sheetCells), { preserveValuesOnEvaluationError: false, definedNames: document.workbook.definedNames });
      const imported: WorkbookModel = {
        id: document.metadata.id,
        name: document.metadata.name,
        file: `${document.metadata.name}.cbw.json`,
        category: '开放模型',
        description: `从 ${file.name} 导入的开放模型。`,
        sheets: [...document.workbook.sheets],
        activeSheet: document.workbook.activeSheet,
        cells: structuredClone(formulaResult.sheetCells[document.workbook.activeSheet] ?? {}),
        sheetCells: structuredClone(formulaResult.sheetCells),
        definedNames: structuredClone(document.workbook.definedNames),
        mergedRanges: structuredClone(document.workbook.mergedRanges),
        xlsxPreservation: structuredClone(document.workbook.xlsxPreservation),
        objects: structuredClone(document.model.objects),
      };
      dispatchProject({ type: 'upsert-project', project: imported, select: true });
      setSessions((current) => ({
        ...current,
        [imported.id]: {
          sheetCells: structuredClone(formulaResult.sheetCells),
          definedNames: structuredClone(document.workbook.definedNames),
          mergedRanges: structuredClone(document.workbook.mergedRanges),
          xlsxPreservation: structuredClone(document.workbook.xlsxPreservation),
          assumptionDistributions: structuredClone(document.model.assumptionDistributions),
          correlationMetric: document.model.correlations[0]?.metric, correlations: correlationDefinitionsToValues(document.model.correlations),
        },
      }));
      setSelectedAddress(imported.objects[0]?.address ?? 'A1');
      simulationRunRef.current = null;
      dispatchRun({ type: 'reset' });
      const simulationDiagnostic = simulationSnapshotDiagnostic(document.results.simulation, imported, formulaResult.sheetCells, document.model.assumptionDistributions);
      const restoredSimulation = !simulationDiagnostic && document.results.simulation ? structuredClone(document.results.simulation) : null;
      if (document.results.simulation && !restoredSimulation) discardedSimulationSnapshot = true;
      setDiscardedImportedSimulation(document.results.simulation && !restoredSimulation
        ? { modelId: imported.id, diagnostic: simulationDiagnostic || '导入的仿真结果未通过图形合同校验。' }
        : null);
      const restoredPredictor = document.results.predictor ? structuredClone(document.results.predictor) : null;
      setPredictorResult(restoredPredictor);
      setPredictorResultOrigin(restoredPredictor ? 'snapshot' : null);
      if (restoredPredictor) {
        const definition = restoredPredictor.definition;
        setPredictorMode(restoredPredictor.selectedMethod === 'multiple-linear-regression' ? 'regression' : 'time-series');
        setPredictorName(definition.name);
        setPredictorRange(restoredPredictor.source.range ?? definition.source?.range ?? '');
        setPredictorRangeTouched(false);
        setPredictorHorizon(String(definition.horizon));
        setPredictorConfidence(String(restoredPredictor.confidenceLevel));
        if (restoredPredictor.selectedMethod !== 'multiple-linear-regression') {
          setPredictorMethod('method' in definition ? definition.method : 'auto');
          setPredictorHoltParameterMode('estimated');
          setPredictorHoltAlpha('0.5');
          setPredictorHoltBeta('0.5');
          setPredictorArimaOrder('1,1,2');
          setPredictorArimaIncludeConstant(true);
          setPredictorSeasonLength('4');
          setPredictorSeasonalAr('1');
          setPredictorSeasonalDifferenceOrder('0');
          setPredictorSeasonalMa('0');
          setPredictorSeasonalP('1');
          setPredictorSeasonalDifference('0');
          setPredictorSeasonalMovingAverage('0');
          if ('arimaOrder' in definition && definition.arimaOrder) {
            const order = definition.arimaOrder;
            const orderValue = `${order.p},${order.d},${order.q}`;
            if ((predictorArimaOrderOptions as readonly string[]).includes(orderValue)) setPredictorArimaOrder(orderValue as SupportedArimaOrderValue);
            setPredictorArimaIncludeConstant(order.includeConstant !== false);
          }
          if ('holtParameters' in definition && definition.holtParameters) {
            setPredictorHoltParameterMode('fixed');
            setPredictorHoltAlpha(String(definition.holtParameters.alpha));
            setPredictorHoltBeta(String(definition.holtParameters.beta));
          }
          if ('seasonalArimaOrder' in definition && definition.seasonalArimaOrder) {
            const order = definition.seasonalArimaOrder;
            setPredictorSeasonLength(String(order.seasonLength));
            if (Number.isSafeInteger(order.p) && order.p >= 0 && order.p <= 2) setPredictorSeasonalAr(String(order.p) as '0' | '1' | '2');
            if (Number.isSafeInteger(order.d) && order.d >= 0 && order.d <= 1) setPredictorSeasonalDifferenceOrder(String(order.d) as '0' | '1');
            if (Number.isSafeInteger(order.q) && order.q >= 0 && order.q <= 2) setPredictorSeasonalMa(String(order.q) as '0' | '1' | '2');
            if (Number.isSafeInteger(order.seasonalP) && order.seasonalP >= 0 && order.seasonalP <= 2) setPredictorSeasonalP(String(order.seasonalP) as '0' | '1' | '2');
            if (Number.isSafeInteger(order.seasonalD) && order.seasonalD >= 0 && order.seasonalD <= 1) setPredictorSeasonalDifference(String(order.seasonalD) as '0' | '1');
            if (Number.isSafeInteger(order.seasonalQ) && order.seasonalQ >= 0 && order.seasonalQ <= 2) setPredictorSeasonalMovingAverage(String(order.seasonalQ) as '0' | '1' | '2');
          }
          setPredictorPeriodLabelRange('');
          setPredictorTab('Results');
        } else {
          setPredictorPeriodColumn('');
          if ('dependent' in definition && 'predictors' in definition) {
            setPredictorDependentColumn(definition.dependent.id);
            setPredictorDriverColumns(definition.predictors.map((item) => item.id));
          }
          setPredictorTab('Results');
        }
      }
      if (document.results.predictor && !restoredPredictor) discardedPredictorSnapshot = true;
      const restoredBootstrap = document.results.bootstrap && restoredSimulation && !bootstrapResultDiagnostic(document.results.bootstrap, restoredSimulation)
        ? structuredClone(document.results.bootstrap)
        : null;
      if (document.results.bootstrap && !restoredBootstrap) discardedBootstrapSnapshot = true;
      const restoredDataAnalysisDataset = dataAnalysisDatasetForResult(imported.id, imported.name, formulaResult.sheetCells, document.results.dataAnalysis);
      const restoredDataAnalysis = document.results.dataAnalysis && !dataAnalysisResultDiagnostic(document.results.dataAnalysis, restoredDataAnalysisDataset)
        ? structuredClone(document.results.dataAnalysis)
        : null;
      if (document.results.dataAnalysis && !restoredDataAnalysis) discardedDataAnalysisSnapshot = true;
      const restoredTwoDimensional = document.results.twoDimensional ? structuredClone(document.results.twoDimensional) : null;
      if (document.results.twoDimensional && !restoredTwoDimensional) discardedTwoDimensionalSnapshot = true;
      const importedDecisionTableSession = {
        sheetCells: formulaResult.sheetCells,
        definedNames: document.workbook.definedNames,
        mergedRanges: document.workbook.mergedRanges,
        assumptionDistributions: document.model.assumptionDistributions,
        correlationMetric: document.model.correlations[0]?.metric, correlations: correlationDefinitionsToValues(document.model.correlations),
      };
      const decisionTableSnapshot = document.results.decisionTable;
      const decisionTableSnapshotDiagnostic = decisionTableSnapshot
        ? auditDecisionTableForWorkbook(decisionTableSnapshot, imported, importedDecisionTableSession, document.workbook.activeSheet)
        : '';
      const restoredDecisionTable = decisionTableSnapshot && !decisionTableSnapshotDiagnostic ? structuredClone(decisionTableSnapshot) : null;
      if (decisionTableSnapshot && !restoredDecisionTable) discardedDecisionTableSnapshot = true;
      setBootstrapResult(restoredBootstrap);
      setDataAnalysisResult(restoredDataAnalysis);
      setTwoDimensionalResult(restoredTwoDimensional);
      decisionTableServerAbortRef.current?.abort();
      decisionTableServerAbortRef.current = null;
      decisionTableServerTaskRef.current = null;
      setDecisionTableServerTask(null);
      decisionTableRequestRef.current = null;
      if (restoredDecisionTable) {
        setDecisionTableResult(restoredDecisionTable);
        setDecisionTableResultOrigin('snapshot');
        setDecisionTableName(restoredDecisionTable.definition.name);
        setDecisionTableTargetId(restoredDecisionTable.definition.targetForecastId);
        setDecisionTableRanges(Object.fromEntries(restoredDecisionTable.definition.variables.map((variable) => [variable.id, decisionTableRangeFromValues(variable.values)])));
        setDecisionTableMaximumCombinations(String(restoredDecisionTable.totalCombinations));
        setDecisionTableUiStatus('completed');
        setDecisionTableExecutionError('');
      } else {
        setDecisionTableResult(null);
        setDecisionTableResultOrigin(null);
        setDecisionTableUiStatus('idle');
        setDecisionTableExecutionError(decisionTableSnapshotDiagnostic || '');
      }
      clearScenarioAnalysis();
      setPendingScenarioRestore(null);
      const scenarioSnapshot = document.results.scenario;
      const scenarioDiagnostic = scenarioSnapshot && restoredSimulation
        ? scenarioSnapshotDiagnostic(scenarioSnapshot, restoredSimulation)
        : scenarioSnapshot ? '情景分析快照缺少已恢复的同源仿真结果。' : undefined;
      if (scenarioSnapshot && scenarioDiagnostic) discardedScenarioSnapshot = true;
      if (scenarioSnapshot && !scenarioDiagnostic) setPendingScenarioRestore({ result: structuredClone(scenarioSnapshot), configurationApplied: false });
      setOptimizationResult(null);
      setOptimizationResultSignature('');
      setOptimizationError('');
      setOptimizationProgress(null);
      setOptimizationUiStatus('idle');
      optimizationCancelRef.current = true;
      optimizationRunTokenRef.current += 1;
      optimizationServerAbortRef.current?.abort();
      optimizationServerAbortRef.current = null;
      const activeOptimizationTask = optimizationServerTaskRef.current;
      if (activeOptimizationTask && ['queued', 'running', 'paused'].includes(activeOptimizationTask.status)) void taskApi.cancelTask(activeOptimizationTask.id, { reason: '导入新工作簿后优化上下文已失效。' }).catch(() => undefined);
      optimizationServerTaskRef.current = null;
      setOptimizationServerTask(null);
      setPendingOptimizationRestore(document.results.optimization ? { result: structuredClone(document.results.optimization), configurationApplied: false } : null);
      tornadoCancelRef.current = true;
      tornadoRunTokenRef.current += 1;
      setTornadoResult(null);
      setTornadoProgress(null);
      setTornadoUiStatus('idle');
      setTornadoAnalysisError('');
      const tornadoSnapshot = document.results.tornado;
      const tornadoDiagnostic = tornadoSnapshot && restoredSimulation
        ? tornadoResultDiagnostic(tornadoSnapshot, restoredSimulation, tornadoSnapshot.configuration.targetForecastId, tornadoSnapshot.configuration.lowPercentile, tornadoSnapshot.configuration.highPercentile)
        : tornadoSnapshot ? '龙卷风分析快照缺少已恢复的同源仿真结果。' : undefined;
      if (tornadoSnapshot && tornadoDiagnostic) discardedTornadoSnapshot = true;
      setPendingTornadoRestore(tornadoSnapshot && !tornadoDiagnostic ? structuredClone(tornadoSnapshot) : null);
      if (restoredSimulation) {
        const restoringSourceKey = `${restoredSimulation.runId}|${restoredSimulation.modelHash}|${restoredSimulation.resultVersion}|${restoredSimulation.completedTrials}|${restoredSimulation.calculationErrors}`;
        restoringScenarioSourceRef.current = scenarioSnapshot && !scenarioDiagnostic ? restoringSourceKey : null;
        restoringTornadoSourceRef.current = tornadoSnapshot && !tornadoDiagnostic
          ? `${restoredSimulation.runId}|${restoredSimulation.modelHash}|${restoredSimulation.resultVersion}|${restoredSimulation.completedTrials}|${restoredSimulation.calculationErrors}`
          : null;
        dispatchRun({ type: 'restore-completed', modelId: imported.id, result: restoredSimulation });
      }
      setDialog(null);
       const discardedLabels = [discardedSimulationSnapshot ? '仿真结果' : '', discardedScenarioSnapshot ? '情景分析' : '', discardedPredictorSnapshot ? '预测结果' : '', discardedOptimizationSnapshot ? '优化结果' : '', discardedTornadoSnapshot ? '龙卷风分析' : '', discardedBootstrapSnapshot ? 'Bootstrap' : '', discardedDataAnalysisSnapshot ? '数据分析' : '', discardedTwoDimensionalSnapshot ? '二维仿真' : '', discardedDecisionTableSnapshot ? '决策表' : ''].filter(Boolean);
      const snapshotWarning = discardedLabels.length > 1
        ? `已导入 ${file.name}，但${discardedLabels.join('、')}快照未通过校验，已丢弃。`
        : discardedSimulationSnapshot
          ? `已导入 ${file.name}，但仿真结果快照未通过当前模型校验，已丢弃。`
        : discardedScenarioSnapshot
           ? `已导入 ${file.name}，但情景分析快照未通过校验，已丢弃。`
         : discardedPredictorSnapshot
           ? `已导入 ${file.name}，但时间序列预测快照未通过当前模型校验，已丢弃。`
         : discardedOptimizationSnapshot
          ? `已导入 ${file.name}，但优化结果快照未通过校验，已丢弃。`
         : discardedTornadoSnapshot
            ? `已导入 ${file.name}，但龙卷风分析快照未通过当前仿真来源校验，已丢弃。`
            : discardedDecisionTableSnapshot
              ? `已导入 ${file.name}，但决策表结果快照未通过当前模型校验，已丢弃。`
            : '';
       const restoredSnapshotParts = [
         restoredSimulation ? '仿真结果快照' : '',
         restoredPredictor ? '时间序列预测结果' : '',
         tornadoSnapshot && !tornadoDiagnostic ? '同源龙卷风分析快照' : '',
         restoredBootstrap ? 'Bootstrap 结果' : '',
         restoredDataAnalysis ? '数据分析结果' : '',
         restoredTwoDimensional ? '二维仿真结果' : '',
         restoredDecisionTable ? '决策表结果快照' : '',
       ].filter(Boolean);
       const restoredSnapshotNotice = restoredSnapshotParts.length
         ? `已导入 ${file.name}，已恢复${restoredSnapshotParts.join('、')}。`
         : '';
      notify(
        snapshotWarning
          ? snapshotWarning
          : restoredSnapshotNotice
          ? restoredSnapshotNotice
          : formulaResult.diagnostics.length
          ? `已导入 ${file.name}，发现 ${formulaResult.diagnostics.length} 个公式问题。`
          : `已导入 ${file.name}，全部公式已重新计算。`,
         discardedSimulationSnapshot || discardedScenarioSnapshot || discardedPredictorSnapshot || discardedOptimizationSnapshot || discardedTornadoSnapshot || discardedBootstrapSnapshot || discardedDataAnalysisSnapshot || discardedTwoDimensionalSnapshot || discardedDecisionTableSnapshot || formulaResult.diagnostics.length ? 'warning' : 'success',
      );
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : '开放模型导入失败。', 'error');
      return false;
    }
  };

  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return;
    const currentUrl = new URL(window.location.href);
    const requestedPath = currentUrl.searchParams.get('acceptanceOpenModel');
    if (!requestedPath) return;

    // Consume the request before starting asynchronous work. React StrictMode
    // may replay effects in development, but the acceptance model must still
    // enter the same public import path only once.
    currentUrl.searchParams.delete('acceptanceOpenModel');
    window.history.replaceState(window.history.state, '', `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);

    let acceptanceUrl: URL;
    try {
      acceptanceUrl = new URL(requestedPath, window.location.origin);
      if (!requestedPath.startsWith('/artifacts/') || acceptanceUrl.origin !== window.location.origin || !acceptanceUrl.pathname.startsWith('/artifacts/')) {
        throw new Error('开发验收模型路径必须是同源的 /artifacts/ 相对路径。');
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '开发验收模型路径无效。', 'error');
      return;
    }

    void (async () => {
      try {
        const response = await fetch(acceptanceUrl, { cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error(`开发验收模型加载失败（HTTP ${response.status}）。`);
        const fileName = acceptanceUrl.pathname.split('/').pop() || 'acceptance-open-model.cbw.json';
        const file = new File([await response.blob()], fileName, { type: response.headers.get('content-type') || 'application/json' });
        await importOpenModelFile(file);
      } catch (error) {
        notify(error instanceof Error ? error.message : '开发验收开放模型导入失败。', 'error');
      }
    })();
  }, []);

  const inspectOracleWorkbookFile = async (file: File) => {
    try {
      const report = recognizeOracleCbWorkbook(new Uint8Array(await file.arrayBuffer()));
      setOracleFileName(file.name);
      setOracleReport(report);
      setDialog('oracle-import');
      notify(report.recognized ? `已识别 ${file.name} 中的 Crystal Ball 元数据。` : `${file.name} 中未识别到 Crystal Ball 私有数据。`, report.recognized ? 'success' : 'warning');
    } catch (error) {
      notify(error instanceof Error ? error.message : '工作簿识别失败。', 'error');
    }
  };

  const importStandardXlsxFile = async (file: File) => {
    invalidateServerTask('正在导入新的 Excel 工作簿。');
    try {
      const parsed = importStandardXlsx(new Uint8Array(await file.arrayBuffer()));
      const formulaResult = recalculateWorkbookCells(parsed.sheetCells, { preserveValuesOnEvaluationError: false, definedNames: parsed.definedNames });
      const name = file.name.replace(/\.xlsx$/i, '') || 'Excel 工作簿';
      const id = `xlsx-${Date.now()}`;
      const inference = inferModelObjects(id, parsed.sheets, parsed.activeSheet, formulaResult.sheetCells, parsed.definedNames);
      const inferredSheetCells = structuredClone(formulaResult.sheetCells);
      for (const object of inference.objects) {
        const cell = inferredSheetCells[object.sheet]?.[object.address];
        if (cell) inferredSheetCells[object.sheet][object.address] = { ...cell, kind: object.kind };
      }
      const imported: WorkbookModel = {
        id,
        name,
        file: file.name,
        category: 'Excel 工作簿',
        description: `从 ${file.name} 导入的标准 Excel 工作簿。`,
        sheets: parsed.sheets,
        activeSheet: parsed.activeSheet,
        cells: inferredSheetCells[parsed.activeSheet] ?? {},
        sheetCells: inferredSheetCells,
        definedNames: parsed.definedNames,
        mergedRanges: parsed.mergedRanges,
        xlsxPreservation: parsed.xlsxPreservation,
        objects: inference.objects,
      };
      dispatchProject({ type: 'upsert-project', project: imported, select: true });
      setSessions((current) => ({ ...current, [id]: { sheetCells: inferredSheetCells, definedNames: parsed.definedNames, mergedRanges: parsed.mergedRanges, xlsxPreservation: parsed.xlsxPreservation, assumptionDistributions: inference.assumptionDistributions, correlations: {} } }));
      setSelectedAddress('A1');
      simulationRunRef.current = null;
      dispatchRun({ type: 'reset' });
      setPredictorResult(null);
      clearScenarioAnalysis();
      setDialog(null);
       const issues = parsed.warnings.length + formulaResult.diagnostics.length + inference.diagnostics.length;
      const mergeCount = Object.values(parsed.mergedRanges).reduce((sum, ranges) => sum + ranges.length, 0);
      const preservedPartCount = Object.keys(parsed.xlsxPreservation.parts).length + (parsed.xlsxPreservation.stylesXml ? 1 : 0);
      const structureSummary = `保留 ${parsed.definedNames.length} 个定义名称、${mergeCount} 个合并区域和 ${preservedPartCount} 个 Excel 结构部件`;
       notify(issues
         ? `已导入 ${file.name}，${structureSummary}，识别 ${inference.objects.length} 个模型对象并${formulaResult.diagnostics.length ? `发现 ${formulaResult.diagnostics.length} 个公式问题` : `生成 ${issues} 条兼容诊断`}。`
         : `已导入 ${file.name}，${structureSummary}，识别 ${inference.objects.length} 个模型对象并完成自主重算。`, issues ? 'warning' : 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '标准 Excel 工作簿导入失败。', 'error');
    }
  };

  useEffect(() => {
    setFormulaDraft(selectedCell?.formula ?? String(selectedCell?.value ?? ''));
  }, [selectedAddress, selectedCell?.formula, selectedCell?.value]);

  useEffect(() => {
    if (executionMode !== 'offline' || simulation.status !== 'running') return;
    const timer = window.setInterval(() => {
      const run = simulationRunRef.current;
      if (!run) return;
      const batchSize = Math.max(1, Math.ceil(run.requestedTrials / 24));
      // 计算内核会在当前批次内遇到首个错误后立即跳出，正常运行仍保持批处理吞吐。
      advanceSimulation(run, batchSize, runPrefs.stopErrors);
      const stoppedByError = runPrefs.stopErrors && run.calculationErrors > 0;
      const completed = run.completedTrials >= run.requestedTrials || stoppedByError;
      const result = completed ? snapshotSimulation(run) : null;
      if (completed && result) {
        dispatchRun(stoppedByError
          ? { type: 'fail', message: '计算错误触发停止条件。', result }
          : { type: 'complete', result });
      } else {
        dispatchRun({ type: 'progress', trial: run.completedTrials, errors: run.calculationErrors });
      }
      if (completed) {
        window.clearInterval(timer);
        setToast({
          id: Date.now(),
          message: stoppedByError
            ? `检测到计算错误，任务已在第 ${run.completedTrials.toLocaleString('zh-CN')} 次试验停止。`
            : `计算完成：${run.completedTrials.toLocaleString('zh-CN')} 次试验，${run.calculationErrors} 个计算错误。`,
          tone: run.calculationErrors ? 'warning' : 'success',
        });
      }
    }, 24);
    return () => window.clearInterval(timer);
  }, [executionMode, simulation.status]);

  useEffect(() => {
    dialogRef.current = dialog;
    if (dialog && !ownsHistoryEntry.current) {
      window.history.pushState({ ...window.history.state, crystalBallDialog: true }, '');
      ownsHistoryEntry.current = true;
    } else if (!dialog && ownsHistoryEntry.current && window.history.state?.crystalBallDialog) {
      ownsHistoryEntry.current = false;
      window.history.back();
    }
  }, [dialog]);

  useEffect(() => {
    const closeOnBack = () => {
      if (!dialogRef.current) return;
      ownsHistoryEntry.current = false;
      dialogRef.current = null;
      setDialog(null);
    };
    window.addEventListener('popstate', closeOnBack);
    return () => window.removeEventListener('popstate', closeOnBack);
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (hasUnsavedEdits || (dialog && dialog !== 'welcome' && dialog !== 'control-panel')) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dialog, hasUnsavedEdits]);

  const updateSession = (mutator: (current: WorkbookSession) => WorkbookSession) => {
    setSessions((current) => ({ ...current, [workbook.id]: mutator(current[workbook.id]) }));
  };

  const invalidateTornadoExecution = () => {
    tornadoCancelRef.current = true;
    tornadoRunTokenRef.current += 1;
    tornadoServerAbortRef.current?.abort();
    tornadoServerAbortRef.current = null;
    const activeTask = tornadoServerTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '龙卷风分析配置或来源已变化。' }).catch(() => undefined);
    tornadoServerTaskRef.current = null;
    setTornadoServerTask(null);
    setPendingTornadoRestore(null);
    setTornadoResult(null);
    setTornadoProgress(null);
    setTornadoUiStatus('idle');
    setTornadoAnalysisError('');
  };

  const switchWorkbook = (id: string) => {
    const next = availableWorkbooks.find((book) => book.id === id);
    if (!next) return;
    invalidateServerTask('已切换工作簿。');
    invalidateTornadoExecution();
    dispatchProject({ type: 'select-project', projectId: id });
    setSelectedAddress(next.objects[0]?.address ?? 'A1');
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    notify(`已打开 ${next.file}。`, 'success');
  };

  const selectObject = (item: ModelObject) => {
    dispatchProject({ type: 'select-sheet', sheet: item.sheet });
    setSelectedAddress(item.address);
    notify(`已定位到 ${item.address} · ${item.name}`);
  };

  const renameObject = (item: ModelObject) => {
    const next = window.prompt('输入新的对象名称', item.name)?.trim();
    if (!next || next === item.name) return;
    invalidateServerTask('模型对象已重命名。');
    dispatchProject({ type: 'update-object', objectId: item.id, changes: { name: next } });
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    notify(`对象已重命名为 ${next}。`, 'success');
  };

  const deleteObject = (item: ModelObject) => {
    if (!window.confirm(`删除 ${item.name} 的 ${kindLabels[item.kind]} 定义？单元格值将保留。`)) return;
    invalidateServerTask('模型对象已删除。');
    updateSession((current) => ({
      ...current,
      sheetCells: {
        ...current.sheetCells,
        [item.sheet]: { ...current.sheetCells[item.sheet], [item.address]: { ...current.sheetCells[item.sheet]?.[item.address], kind: 'normal', value: current.sheetCells[item.sheet]?.[item.address]?.value ?? '' } },
      },
      assumptionDistributions: Object.fromEntries(Object.entries(current.assumptionDistributions).filter(([id]) => id !== item.id)),
      correlations: Object.fromEntries(Object.entries(current.correlations).filter(([key]) => !key.split('::').includes(item.id))),
    }));
    dispatchProject({ type: 'delete-object', objectId: item.id });
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    notify(`${item.name} 定义已删除。`, 'success');
  };

  const cellObject = workbook.objects.find(item => item.sheet === activeSheet
    && item.address.replace(/\$/g,'').toUpperCase() === selectedAddress.toUpperCase());
  const selectedObjectKey = JSON.stringify([workbook.id,activeSheet,selectedAddress]);
  const selectedCanBeInput = !selectedCell?.formula && (selectedCell === undefined || selectedCell.value === '' || typeof selectedCell.value === 'number');
  const openInputDefinition = (kind: 'assumption' | 'decision') => {
    if (!selectedCanBeInput) {
      notify(`${selectedAddress} 是文本或公式单元格，不能定义为 ${kindLabels[kind]}。`, 'error');
      return;
    }
    const existing = cellObject?.kind === kind ? cellObject : undefined;
    if (kind === 'assumption') {
      setAssumptionName(existing?.name ?? `${workbook.name} 假设`);
      const existingDistribution = existing ? session.assumptionDistributions[existing.id] : undefined;
      if (existingDistribution) {
        setDistributionId(existingDistribution.type);
        setAssumptionParams((current) => ({ ...current, [existingDistribution.type]: fromDistributionDefinition(existingDistribution) }));
      }
      setDialog(existingDistribution && recentlySavedAssumptionRef.current === selectedObjectKey ? 'assumption' : 'gallery');
    } else {
      const domain = existing && decisionDefaults(existing);
      setDecisionLower(String(domain?.lower ?? 0));
      setDecisionUpper(String(domain?.upper ?? 100));
      setDecisionType(domain?.step === undefined ? 'Continuous' : 'Discrete');
      setDecisionStep(String(domain?.step ?? 1));
      setDecisionName(existing?.name ?? `${workbook.name} 决策变量`);
      setDialog('decision');
    }
  };

  const openForecast = () => {
    if (!selectedCell?.formula && selectedCell?.kind !== 'forecast') {
      notify(`${selectedAddress} 没有公式。预测需要选择公式单元格。`, 'error');
      return;
    }
    setForecastTab('Window');
    const existing = cellObject?.kind === 'forecast' ? cellObject : undefined;
    setForecastUnits(existing?.unit ?? '数值');
    setForecastName(existing?.name ?? `${workbook.name} 预测`);
    setDialog('forecast');
  };

  const saveDefinition = (kind: ModelObject['kind'], name: string) => {
    const parameters = assumptionParams[distributionId] ?? distributionDefaults[distributionId] ?? [];
    const assumptionDiagnostic = kind === 'assumption' ? getDistributionDefinitionDiagnostic(distributionId, parameters) : undefined;
    const assumptionDistribution = kind === 'assumption' ? toDistributionDefinition(distributionId, parameters) : undefined;
    if (kind === 'assumption' && (!assumptionDistribution || assumptionDiagnostic)) {
      notify(assumptionDiagnostic ?? '当前分布参数无法保存。', 'error');
      return false;
    }
    if (!name.trim()) return false;
    if (cellObject && cellObject.kind !== kind) {
      notify('该单元格已有其他类型的对象，请先删除原定义。', 'error');
      return false;
    }
    const existing = cellObject?.kind === kind ? cellObject : undefined;
    const nextObject: ModelObject = existing
      ? { ...existing, name }
      : { id: `${workbook.id}-${kind}-${Date.now()}`, address: selectedAddress, name, kind, sheet: activeSheet };
    if (kind === 'forecast') nextObject.unit = forecastUnits.trim() || '数值';
    if (kind === 'decision') {
      nextObject.decisionDomain = { lower:Number(decisionLower), upper:Number(decisionUpper),
        ...(decisionType === 'Discrete' ? {step:Number(decisionStep)} : {}) };
      try { assertDecisionValue(nextObject, selectedCell?.value ?? 0); }
      catch (error) { notify((error as Error).message, 'error'); return false; }
    }
    invalidateServerTask('模型对象定义已变化。');
    updateSession((current) => {
      return {
        ...current,
        sheetCells: {
          ...current.sheetCells,
          [activeSheet]: { ...current.sheetCells[activeSheet], [selectedAddress]: { ...current.sheetCells[activeSheet]?.[selectedAddress], value: current.sheetCells[activeSheet]?.[selectedAddress]?.value ?? 0, formula: current.sheetCells[activeSheet]?.[selectedAddress]?.formula, kind } },
        },
        assumptionDistributions: kind === 'assumption'
          ? { ...current.assumptionDistributions, [nextObject.id]: assumptionDistribution! }
          : current.assumptionDistributions,
      };
    });
    dispatchProject({ type: 'upsert-object', object: nextObject });
    if (kind === 'assumption') recentlySavedAssumptionRef.current = selectedObjectKey;
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    notify(`${selectedAddress} 已保存为${kindLabels[kind]}，将在下一次计算中生效。`, 'success');
  };

  const startOfflineSimulation = () => {
    invalidateTornadoExecution();
    const max = Math.max(1, Number(runPrefs.trials) || 5000);
    const configuredSeed = Number.isFinite(Number(runPrefs.seed)) ? Number(runPrefs.seed) : 999;
    const seed = runPrefs.sameSequence ? configuredSeed : Date.now() % 0xffff_ffff;
    const samplingMethod = runPrefs.method === 'Latin Hypercube' ? 'latin-hypercube' as const : 'monte-carlo' as const;
    const percentileDirection = runPrefs.percentile === 'Above a value' ? 'above' as const : 'below' as const;
    const currentRun = simulationRunRef.current;
    const canContinue = currentRun
      && currentRun.model.id === workbook.id
      && currentRun.requestedTrials === max
      && currentRun.samplingMethod === samplingMethod
      && currentRun.percentileDirection === percentileDirection
      && currentRun.useSameRandomNumbers === runPrefs.sameSequence
      && JSON.stringify(currentRun.correlation?.ids ?? []) === JSON.stringify(correlationDefinition?.ids ?? [])
      && JSON.stringify(currentRun.correlation?.matrix ?? []) === JSON.stringify(correlationDefinition?.matrix ?? [])
      && currentRun.completedTrials > 0
      && currentRun.completedTrials < currentRun.requestedTrials;
    if (!canContinue) {
      simulationRunRef.current = createSimulationRun(buildRuntimeModel(workbook, cells, session.assumptionDistributions), max, seed, samplingMethod, correlationDefinition, percentileDirection, runPrefs.sameSequence);
      setPredictorResult(null);
      clearScenarioAnalysis();
    }
    const run = simulationRunRef.current;
    dispatchRun({
      type: 'start',
      modelId: workbook.id,
      requestedTrials: max,
      completedTrials: run?.completedTrials ?? 0,
      errors: run?.calculationErrors ?? 0,
      seed,
      samplingMethod,
      engineVersion: ENGINE_VERSION,
    });
    if (runPrefs.showPanel) setDialog('control-panel');
    notify(`${samplingMethod === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛'}计算已启动，采用${correlationDefinition ? '相关联合抽样' : '独立抽样'}，随机种子为 ${seed}。`);
  };

  const serverModelDocument = useMemo(() => createOpenModelDocument(workbook, {
    sheetCells: structuredClone(session.sheetCells),
    objects: structuredClone(workbook.objects),
    assumptionDistributions: structuredClone(session.assumptionDistributions),
    correlations: runPrefs.correlations ? correlationValuesToDefinitions(session.correlations, session.correlationMetric) : [],
    definedNames: structuredClone(session.definedNames),
    mergedRanges: structuredClone(session.mergedRanges),
    activeSheet,
    // Version data must be stable for an immutable model version. Results are
    // deliberately omitted so a task can never inherit an old browser result.
  }, new Date(0)), [workbook, session, activeSheet, runPrefs.correlations]);
  const localModelVersion = hashModelDocument(hostBusinessContext ? { document: serverModelDocument, businessContext: hostBusinessContext } : serverModelDocument);
  const usesPublishedVersion = publishedBinding?.workbookId === workbook.id && (!publishedBinding.fingerprint || publishedBinding.fingerprint === localModelVersion);
  const currentModelVersion = usesPublishedVersion ? publishedBinding.modelReference.version : localModelVersion;
  useEffect(() => {
    if (publishedBinding?.workbookId === workbook.id && !publishedBinding.fingerprint) setPublishedBinding({ ...publishedBinding, fingerprint: localModelVersion });
  }, [publishedBinding, workbook.id, localModelVersion]);
  const buildServerModelDocument = () => serverModelDocument;

  const buildServerRunConfiguration = () => {
    const requestedTrials = Number(runPrefs.trials);
    const seed = Number(runPrefs.seed);
    if (!Number.isSafeInteger(requestedTrials) || requestedTrials < 1) throw new Error('服务端任务的试验次数必须是大于 0 的安全整数。');
    if (runPrefs.sameSequence && !Number.isSafeInteger(seed)) throw new Error('服务端任务的固定随机种子必须是安全整数。');
    const samplingMethod = runPrefs.method === 'Latin Hypercube' ? 'latin-hypercube' as const : 'monte-carlo' as const;
    const randomSeed = runPrefs.sameSequence ? seed : Math.trunc(Date.now() % 0xffff_ffff);
    const percentileDirection = runPrefs.percentile === 'Above a value' ? 'above' as const : 'below' as const;
    return { requestedTrials, randomSeed, samplingMethod, percentileDirection };
  };

  const ensureServerModelVersion = async () => {
    if (usesPublishedVersion) return { projectReference: publishedBinding.projectReference, modelReference: publishedBinding.modelReference };
    const document = buildServerModelDocument();
    const businessContext = hostBusinessContext ? validateBusinessMapping(hostBusinessContext, hostBusinessContext.project, document) : undefined;
    const projectReference = businessContext?.project ?? { id: `project-${workbook.id}`, version: currentModelVersion };
    const modelReference = { id: workbook.id, version: currentModelVersion };
    const serializedDocument = JSON.parse(JSON.stringify(document)) as JsonObject;
    if (businessContext) {
      if (!await taskApi.getProjectVersion(projectReference)) throw new Error('主平台项目版本尚未建立，请先发布项目归属与成员权限。');
    } else await taskApi.ensureProjectVersion(projectReference, {
      kind: 'cbw-project', workbookId: workbook.id, workbookName: workbook.name,
      modelHash: currentModelHash, schemaVersion: document.schemaVersion,
    });
    await taskApi.ensureModelVersion(modelReference, projectReference, {
      kind: 'cbw-model', modelHash: currentModelHash, document: serializedDocument,
      ...(businessContext ? { businessContext: JSON.parse(JSON.stringify(businessContext)) as JsonObject } : {}),
    });
    return { projectReference, modelReference };
  };

  const createTwoDimensionalServerTask = async (options: TwoDimensionalSimulationOptions) => {
    const { projectReference, modelReference } = await ensureServerModelVersion();
    return taskApi.createTwoDimensionalTask({
      project: projectReference,
      model: modelReference,
      outerTrials: options.outerTrials,
      innerTrials: options.innerTrials,
      seed: options.seed,
      uncertaintyAssumptionIds: [...options.uncertaintyAssumptionIds],
      variabilityAssumptionIds: [...options.variabilityAssumptionIds],
      stopOnError: options.stopOnError ?? true,
      metadata: { kind: 'cbw-open-model-two-dimensional-simulation', modelHash: currentModelHash },
    });
  };

  const createDataAnalysisServerTask = async (input: Omit<Parameters<TaskApiClient['createDataAnalysisTask']>[0], 'project' | 'model'>) => {
    const { projectReference, modelReference } = await ensureServerModelVersion();
    return taskApi.createDataAnalysisTask({ ...input, project: projectReference, model: modelReference });
  };

  const createTornadoServerTask = async (input: Omit<Parameters<TaskApiClient['createTornadoTask']>[0], 'project' | 'model'>) => {
    const { projectReference, modelReference } = await ensureServerModelVersion();
    return taskApi.createTornadoTask({ ...input, project: projectReference, model: modelReference });
  };

  const createDistributionFittingServerTask = async (input: Omit<Parameters<TaskApiClient['createDistributionFittingTask']>[0], 'project' | 'model'>) => {
    const { projectReference, modelReference } = await ensureServerModelVersion();
    return taskApi.createDistributionFittingTask({ ...input, project: projectReference, model: modelReference });
  };

  const createOptimizationServerTask = async (input: Omit<Parameters<TaskApiClient['createOptimizationTask']>[0], 'project' | 'model'>) => {
    const { projectReference, modelReference } = await ensureServerModelVersion();
    return taskApi.createOptimizationTask({ ...input, project: projectReference, model: modelReference });
  };

  const createPredictorServerTask = async (input: Omit<Parameters<TaskApiClient['createPredictorTask']>[0], 'project' | 'model'>) => {
    const { projectReference, modelReference } = await ensureServerModelVersion();
    return taskApi.createPredictorTask({ ...input, project: projectReference, model: modelReference });
  };

  const serverResultDiagnostic = (task: SimulationTask, record: Awaited<ReturnType<TaskApiClient['getResult']>>) => {
    const result = record.result;
    if (record.taskId !== task.id || record.model.id !== task.model.id || record.model.version !== task.model.version) return '服务端结果任务或模型版本谱系不一致。';
    if (result.modelId !== workbook.id || result.modelName !== workbook.name) return '服务端结果与当前工作簿身份不一致。';
    if (result.modelHash !== currentModelHash) return '服务端结果模型哈希与当前工作簿不一致。';
    if (result.requestedTrials !== task.requestedTrials || result.completedTrials !== task.completedTrials || result.calculationErrors !== task.errorCount || result.seed !== task.randomSeed) return '服务端结果试验计数、错误数或随机种子与任务不一致。';
    const configuration = result.runConfiguration;
    if (!configuration || configuration.requestedTrials !== task.requestedTrials || configuration.seed !== task.randomSeed || configuration.samplingMethod !== result.samplingMethod || configuration.percentileDirection !== (result.percentileDirection ?? 'below')) return '服务端结果运行配置与任务不一致。';
    if (!hasCompleteSimulationLineage(result)) return '服务端结果谱系不完整。';
    return simulationSnapshotDiagnostic(result, workbook, session.sheetCells, session.assumptionDistributions);
  };

  const watchServerTask = (task: SimulationTask, generation: number) => {
    serverTaskAbortRef.current?.abort();
    const controller = new AbortController();
    serverTaskAbortRef.current = controller;
    void (async () => {
      try {
        const watched = await taskApi.watchTask(task.id, {
          signal: controller.signal,
          onTask: (next) => {
            if (serverTaskGenerationRef.current !== generation) return;
            setServerTaskState((current) => ({ ...current, task: next, loading: true, error: '' }));
          },
        });
        if (serverTaskGenerationRef.current !== generation) return;
        setServerTaskState((current) => ({ ...current, task: watched.task, loading: watched.task.status === 'queued' || watched.task.status === 'running' || watched.task.status === 'paused' }));
        if (watched.task.status === 'cancelled') {
          dispatchRun({ type: 'reset' });
          notify('服务端任务已取消；不保留部分结果。', 'warning');
          return;
        }
        if (watched.task.status === 'failed') {
          dispatchRun({ type: 'reset' });
          const message = watched.task.error?.message ?? '服务端任务执行失败。';
          setServerTaskState((current) => ({ ...current, loading: false, error: message }));
          notify(message, 'error');
          return;
        }
        if (watched.task.status !== 'succeeded') return;
        const record = await taskApi.getResult(watched.task.id);
        if (serverTaskGenerationRef.current !== generation) return;
        const diagnostic = serverResultDiagnostic(watched.task, record);
        if (diagnostic) {
          dispatchRun({ type: 'reset' });
          setServerTaskState((current) => ({ ...current, loading: false, error: diagnostic }));
          notify(`服务端结果未采用：${diagnostic}`, 'error');
          return;
        }
        const adoptedResult = structuredClone(record.result);
        adoptedServerSimulationTasks.set(adoptedResult, watched.task);
        dispatchRun({ type: 'restore-completed', modelId: workbook.id, result: adoptedResult });
        setServerTaskState((current) => ({ ...current, loading: false, error: '' }));
        notify(`服务端计算完成：${record.result.completedTrials.toLocaleString('zh-CN')} 次试验，结果已通过谱系校验。`, 'success');
      } catch (error) {
        if (serverTaskGenerationRef.current !== generation || controller.signal.aborted) return;
        const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端任务监听失败。';
        setServerTaskState((current) => ({ ...current, loading: false, error: message }));
        dispatchRun({ type: 'reset' });
        notify(message, 'error');
      } finally {
        if (serverTaskGenerationRef.current === generation && serverTaskAbortRef.current === controller) serverTaskAbortRef.current = null;
      }
    })();
  };

  const startServerSimulation = async () => {
    invalidateTornadoExecution();
    if (serverTaskLaunchRef.current) return;
    const existing = serverTaskState.task;
    if (existing && (existing.status === 'queued' || existing.status === 'running' || existing.status === 'paused')) {
      notify('已有服务端任务正在执行，请等待完成或先取消。', 'warning');
      return;
    }
    serverTaskLaunchRef.current = true;
    const generation = serverTaskGenerationRef.current + 1;
    serverTaskGenerationRef.current = generation;
    serverTaskAbortRef.current?.abort();
    serverTaskAbortRef.current = null;
    setServerTaskState({ task: null, loading: true, error: '' });
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    try {
      const configuration = buildServerRunConfiguration();
      const { projectReference, modelReference } = await ensureServerModelVersion();
      if (serverTaskGenerationRef.current !== generation) return;
      const task = await taskApi.createTask({
        project: projectReference,
        model: modelReference,
        randomSeed: configuration.randomSeed,
        requestedTrials: configuration.requestedTrials,
        metadata: {
          kind: 'cbw-open-model-simulation',
          modelHash: currentModelHash,
          sampling: {
            method: configuration.samplingMethod,
            percentileDirection: configuration.percentileDirection,
            useSameRandomNumbers: runPrefs.sameSequence,
            stopOnError: runPrefs.stopErrors,
          },
          runOptions: {
            sampleSize: Number(runPrefs.sampleSize),
            precisionControl: runPrefs.precision,
            storeValues: runPrefs.storeValues,
            assumeZeroes: runPrefs.assumeZeroes,
            macros: false,
            speed: runPrefs.speed,
          },
        } as JsonObject,
      });
      if (serverTaskGenerationRef.current !== generation) {
        if (task.status === 'queued' || task.status === 'running' || task.status === 'paused') void taskApi.cancelTask(task.id, { reason: '任务已被新的模型状态取代。' }).catch(() => undefined);
        return;
      }
      setServerTaskState({ task, loading: true, error: '' });
      if (runPrefs.showPanel) setDialog('control-panel');
      notify(`已提交服务端计算任务（${configuration.samplingMethod === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛'}，${configuration.randomSeed}）。`);
      watchServerTask(task, generation);
    } catch (error) {
      if (serverTaskGenerationRef.current !== generation) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端任务提交失败。';
      setServerTaskState({ task: null, loading: false, error: message });
      dispatchRun({ type: 'reset' });
      notify(message, 'error');
    } finally {
      serverTaskLaunchRef.current = false;
    }
  };

  const startSimulation = () => {
    if (executionMode === 'server') {
      void startServerSimulation();
      return;
    }
    try { assertWorkbookBusinessInputs(workbook,session.sheetCells); startOfflineSimulation(); }
    catch (error) { notify((error as Error).message, 'error'); }
  };

  const stopSimulation = () => {
    if (executionMode === 'server') {
      const task = serverTaskState.task;
      if (!task || (task.status !== 'queued' && task.status !== 'running' && task.status !== 'paused')) return;
      serverTaskAbortRef.current?.abort();
      serverTaskAbortRef.current = null;
      void taskApi.cancelTask(task.id, { reason: '用户取消服务端仿真任务。' }).then((cancelled) => {
        setServerTaskState({ task: cancelled, loading: false, error: '' });
        dispatchRun({ type: 'reset' });
        notify('服务端任务已取消；不保留部分结果。', 'warning');
      }).catch((error) => {
        const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端任务取消失败。';
        setServerTaskState((current) => ({ ...current, loading: false, error: message }));
        notify(message, 'error');
      });
      return;
    }
    const run = simulationRunRef.current;
    const result = run && run.completedTrials > 0 ? snapshotSimulation(run) : null;
    dispatchRun({ type: 'stop', result });
    notify(result ? `计算已停止，保留 ${result.completedTrials.toLocaleString('zh-CN')} 次有效试验。` : '计算已停止。', 'warning');
  };

  const singleStep = () => {
    if (executionMode === 'server') {
      notify('正式服务端模式不支持单步，请在运行偏好中明确切换到离线浏览器模式。', 'warning');
      return;
    }
    invalidateTornadoExecution();
    const max = Math.max(1, Number(runPrefs.trials) || 5000);
    const configuredSeed = Number.isFinite(Number(runPrefs.seed)) ? Number(runPrefs.seed) : 999;
    const seed = runPrefs.sameSequence ? configuredSeed : Date.now() % 0xffff_ffff;
    const samplingMethod = runPrefs.method === 'Latin Hypercube' ? 'latin-hypercube' as const : 'monte-carlo' as const;
    const percentileDirection = runPrefs.percentile === 'Above a value' ? 'above' as const : 'below' as const;
    let run = simulationRunRef.current;
    if (!run || run.model.id !== workbook.id || run.samplingMethod !== samplingMethod || run.completedTrials >= run.requestedTrials) {
      try {
        assertWorkbookBusinessInputs(workbook,session.sheetCells);
        run = createSimulationRun(buildRuntimeModel(workbook, cells, session.assumptionDistributions), max, seed, samplingMethod, correlationDefinition, percentileDirection, runPrefs.sameSequence);
      } catch (error) { notify((error as Error).message, 'error'); return; }
      simulationRunRef.current = run;
      clearScenarioAnalysis();
    }
    advanceSimulation(run, 1);
    const result = snapshotSimulation(run);
    dispatchRun({
      type: 'start',
      modelId: workbook.id,
      requestedTrials: run.requestedTrials,
      completedTrials: run.completedTrials,
      errors: run.calculationErrors,
      seed: run.seed,
      samplingMethod: run.samplingMethod,
      engineVersion: ENGINE_VERSION,
      result,
    });
    dispatchRun({ type: 'pause' });
    setDialog('control-panel');
    notify('已完成 1 次实际抽样与模型计算。', 'success');
  };

  const resetSimulation = () => {
    if (executionMode === 'server') {
      const task = serverTaskState.task;
      const active = task && (task.status === 'queued' || task.status === 'running' || task.status === 'paused');
      if ((active || task || serverTaskState.error) && !window.confirm('重置将清除服务端任务状态和当前结果，但保留所有模型定义。继续吗？')) return;
      invalidateServerTask('用户重置服务端任务。');
      invalidateTornadoExecution();
      simulationRunRef.current = null;
      dispatchRun({ type: 'reset' });
      setPredictorResult(null);
      clearScenarioAnalysis();
      notify('服务端运行状态和计算结果已重置；模型定义仍保留。', 'success');
      return;
    }
    if ((simulation.trial > 0 || simulation.hasResults) && !window.confirm('重置将清除本次计算结果，但保留所有模型定义。继续吗？')) return;
    invalidateTornadoExecution();
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    notify('运行状态和计算结果已重置；模型定义仍保留。', 'success');
  };

  const retryServerSimulation = () => {
    if (executionMode !== 'server') {
      notify('重试仅适用于服务端任务；离线模式请重新开始计算。', 'warning');
      return;
    }
    const previous = serverTaskState.task;
    if (!previous || (previous.status !== 'failed' && previous.status !== 'cancelled')) {
      notify('当前没有可重试的服务端任务。', 'warning');
      return;
    }
    const generation = serverTaskGenerationRef.current + 1;
    serverTaskGenerationRef.current = generation;
    serverTaskAbortRef.current?.abort();
    const controller = new AbortController();
    serverTaskAbortRef.current = controller;
    setServerTaskState({ task: null, loading: true, error: '' });
    dispatchRun({ type: 'reset' });
    void taskApi.retryTask(previous.id).then((task) => {
      if (serverTaskGenerationRef.current !== generation || controller.signal.aborted) {
        if (task.status === 'queued' || task.status === 'running' || task.status === 'paused') void taskApi.cancelTask(task.id, { reason: '重试任务已被当前模型状态取代。' }).catch(() => undefined);
        return;
      }
      setServerTaskState({ task, loading: true, error: '' });
      notify('已重新提交服务端任务。');
      watchServerTask(task, generation);
    }).catch((error) => {
      if (serverTaskGenerationRef.current !== generation) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端任务重试失败。';
      setServerTaskState({ task: previous, loading: false, error: message });
      notify(message, 'error');
    });
  };

  const openPublishedModel = async (record: PublishedModelRecord) => {
    if (!record.project || !record.data.document) throw new Error('该版本不包含可运行的开放模型。');
    const document = parseOpenModelDocument(JSON.stringify(record.data.document));
    if (document.metadata.id !== record.entity.id) throw new Error('模型文档标识与服务端版本不一致。');
    const imported = await importOpenModelFile(new File([JSON.stringify(document)], `${record.entity.id}.cbw.json`, { type: 'application/json' }));
    if (!imported) throw new Error('模型版本未成功打开。');
    setPublishedBinding({ workbookId: record.entity.id, projectReference: record.project, modelReference: record.entity });
    setExecutionMode('server');
    setServerLibraryOpen(false);
  };
  const restoreHistoryTask = async (task: SimulationTask) => {
    if (parseTaskComputationMetadata(task.metadata?.computation, task).kind !== 'simulation') throw new Error('此类派生分析请打开模型后重新执行。');
    const record = await taskApi.getModelVersion(task.model);
    if (!record) throw new Error('任务引用的模型版本不存在。');
    await openPublishedModel(record);
    setPendingHistoryTask(task);
  };
  useEffect(() => {
    if (!pendingHistoryTask || !publishedBinding?.fingerprint || !usesPublishedVersion || workbook.id !== pendingHistoryTask.model.id) return;
    const generation = ++serverTaskGenerationRef.current;
    setPendingHistoryTask(null);
    setServerTaskState({ task: pendingHistoryTask, loading: true, error: '' });
    watchServerTask(pendingHistoryTask, generation);
  }, [pendingHistoryTask, publishedBinding, usesPublishedVersion, workbook.id]);

  const commitWorksheetChanges = (changes: WorkbookCellChange[], context: WorkbookCommitContext) => {
    if (!changes.length) return;
    if (isFrozenStage(cells)) { notify('阶段快照为只读记录，请切换到阶段草稿编辑。', 'warning'); return; }
    invalidateServerTask('工作表单元格已编辑。');
    const nextSheetCells = { ...session.sheetCells, [activeSheet]: { ...cells } };
    for (const change of changes) {
      const currentCell = nextSheetCells[activeSheet][change.address];
      const normalized = change.rawValue.trim();
      const parsedValue = normalized !== '' && Number.isFinite(Number(normalized)) ? Number(normalized) : change.rawValue;
      nextSheetCells[activeSheet][change.address] = normalized.startsWith('=')
        ? { ...currentCell, value: currentCell?.value ?? 0, formula: normalized }
        : { ...currentCell, value: parsedValue, formula: undefined, formulaType: undefined, formulaRef: undefined, kind: currentCell?.kind };
    }
    const formulaResult = recalculateWorkbookCells(nextSheetCells, { preserveValuesOnEvaluationError: false, definedNames: session.definedNames });
    try {
      for (const change of changes) {
        const decision = decisions.find(item => item.sheet === activeSheet && item.address === change.address);
        if (decision) {
          if (formulaResult.sheetCells[activeSheet][change.address]?.formula) throw new Error('决策变量必须为数值输入。');
          assertDecisionValue(decision, formulaResult.sheetCells[activeSheet][change.address]?.value);
        }
      }
    } catch (error) {
      notify((error as Error).message, 'error');
      setFormulaDraft(String(selectedCell?.formula ?? selectedCell?.value ?? ''));
      return;
    }
    updateSession((current) => ({ ...current, sheetCells: formulaResult.sheetCells }));
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
    const selectedDiagnostic = changes.length === 1
      ? formulaResult.diagnostics.find((item) => item.sheet === activeSheet && item.address === changes[0].address)
      : undefined;
    const hasWarning = formulaResult.diagnostics.length > 0 || context.clipped || (context.skippedMergedCellCount ?? 0) > 0;
    const changeSummary = context.mode === 'paste'
      ? `${changes.length} 个单元格已粘贴`
      : `${changes[0]?.address ?? selectedAddress} 已更新`;
    const detail = selectedDiagnostic
      ? `，但公式存在问题：${selectedDiagnostic.message}`
      : formulaResult.diagnostics.length
        ? `；依赖链中有 ${formulaResult.diagnostics.length} 个公式问题`
        : context.clipped
          ? `；超出 ${GRID_RANGE_LABEL} 的内容已裁剪`
          : (context.skippedMergedCellCount ?? 0) > 0
            ? `；${context.skippedMergedCellCount} 个合并覆盖单元格已合并写入`
            : '并完成依赖重算';
    notify(`${changeSummary}${detail}。`, selectedDiagnostic ? 'error' : hasWarning ? 'warning' : 'success');
  };

  const restoreEdit = (direction: 'undo' | 'redo') => {
    const source = direction === 'undo' ? editHistory.past : editHistory.future;
    const target = source[source.length - 1];
    if (!target) return;
    invalidateServerTask('工作簿编辑已撤销或重做。');
    invalidateTornadoExecution();
    restoringEdit.current = true;
    const current = { projectState, sessions };
    setEditHistory(direction === 'undo' ? { past: source.slice(0, -1), future: [...editHistory.future, current] } : { past: [...editHistory.past, current], future: source.slice(0, -1) });
    dispatchProject({ type: 'restore-state', state: target.projectState });
    setSessions(target.sessions);
    simulationRunRef.current = null;
    dispatchRun({ type: 'reset' });
    setPredictorResult(null);
    clearScenarioAnalysis();
  };

  const manageWorksheet = (action: 'add' | 'rename' | 'delete' | 'freeze') => {
    try {
      if (action === 'rename') {
        const name = window.prompt('输入新的工作表名称', activeSheet)?.trim();
        if (!name || name === activeSheet) return;
        const next = renameWorksheet(workbook, session, name);
        updateSession(() => next.session);
        dispatchProject({ type: 'upsert-project', project: next.book });
      } else if (action === 'delete') {
        assertWorksheetCanDelete(workbook, session);
        if (!window.confirm(`删除工作表“${activeSheet}”？可通过撤销恢复。`)) return;
        const sheetCells = { ...session.sheetCells }; delete sheetCells[activeSheet];
        const mergedRanges = { ...session.mergedRanges }; delete mergedRanges[activeSheet];
        const sheets = workbook.sheets.filter((sheet) => sheet !== activeSheet);
        updateSession((current) => ({ ...current, sheetCells, mergedRanges }));
        dispatchProject({ type: 'upsert-project', project: { ...workbook, sheets, activeSheet: sheets[0] } });
      } else {
        const name = window.prompt('输入新工作表名称', action === 'freeze' ? `阶段快照-${Date.now().toString(36)}` : `工作表${workbook.sheets.length + 1}`)?.trim();
        if (!name) return;
        validateSheetName(name, workbook.sheets);
        const responsible = action === 'freeze' ? window.prompt('填写本次快照记录责任人（审批与签署由主平台完成）')?.trim() : '';
        if (action === 'freeze' && !responsible) return;
        const sheetCells = action === 'freeze' ? createStageSnapshot(session.sheetCells, activeSheet, currentModelVersion, responsible!) : {};
        updateSession((current) => ({ ...current, sheetCells: { ...current.sheetCells, [name]: sheetCells }, mergedRanges: { ...current.mergedRanges, [name]: action === 'freeze' ? current.mergedRanges[activeSheet] ?? [] : [] } }));
        dispatchProject({ type: 'upsert-project', project: { ...workbook, sheets: [...workbook.sheets, name], activeSheet: name } });
      }
      invalidateServerTask('工作表结构已变化。');
      simulationRunRef.current = null; dispatchRun({ type: 'reset' }); setPredictorResult(null); clearScenarioAnalysis();
    } catch (error) { notify(error instanceof Error ? error.message : '工作表操作失败。', 'error'); }
  };

  const updateSelectedCell = () => {
    commitWorksheetChanges([{ address: selectedAddress, rawValue: formulaDraft.trim() }], { mode: 'edit' });
  };

  const handleAddressInput = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    const parsed = parseAddress(event.currentTarget.value);
    if (!parsed) {
      notify(`请输入 ${GRID_RANGE_LABEL} 范围内的单元格地址。`, 'error');
      event.currentTarget.value = selectedAddress;
      return;
    }
    setSelectedAddress(resolveMergedCellAddress(session.mergedRanges[activeSheet] ?? [], parsed.address, colLabels));
  };

  const renderRibbon = () => {
    const ribbonGroup = (name: string, commands: ReactNode, className?: string) => (
      <div className={cx('ribbon-group', className)} role="group" aria-label={`${name}命令`}>
        <div className="ribbon-group__commands">{commands}</div>
        <span className="ribbon-group__name">{name}</span>
      </div>
    );

    if (ribbonTab === 'Home') {
      return (
        <div className="ribbon-groups" aria-label="主页命令">
          {ribbonGroup('工作簿', <>
            <RibbonButton icon={<FolderOpen size={25} />} label="打开工作簿" sublabel="项目入口" onClick={() => setDialog('welcome')} />
            <RibbonButton icon={<Save size={25} />} label="保存模型" sublabel="开放模型格式" onClick={exportCurrentModel} />
            <RibbonButton icon={<FileDown size={25} />} label="导出 Excel" sublabel="标准工作簿" onClick={exportCurrentWorkbookXlsx} />
          </>)}
          {ribbonGroup('编辑', <>
            <RibbonButton icon={<Undo2 size={24} />} label="撤销" onClick={() => restoreEdit('undo')} disabled={!editHistory.past.length} />
            <RibbonButton icon={<Redo2 size={24} />} label="重做" onClick={() => restoreEdit('redo')} disabled={!editHistory.future.length} />
            <RibbonButton icon={<RefreshCcw size={24} />} label="重新计算" sublabel="刷新公式结果" onClick={() => notify('工作簿公式已使用当前会话数据刷新。', 'success')} />
          </>)}
          {ribbonGroup('显示', <>
            <RibbonButton icon={<PanelLeftOpen size={24} />} label="导航器" sublabel={sideOpen ? '当前显示' : '显示工作簿树'} onClick={() => setSideOpen(true)} />
            <RibbonButton icon={<Settings2 size={24} />} label="单元格偏好" sublabel="对象标记外观" onClick={() => setDialog('cell-preferences')} />
          </>)}
        </div>
      );
    }
    if (ribbonTab === 'Data') {
      return (
        <div className="ribbon-groups" aria-label="数据命令">
          {ribbonGroup('获取数据', <>
            <RibbonButton icon={<FileDown size={25} />} label="导入 Excel" sublabel="标准工作簿" onClick={() => setDialog('welcome')} />
            <RibbonButton icon={<ClipboardList size={25} />} label="识别 Oracle" sublabel="只读兼容报告" onClick={() => setDialog('welcome')} />
          </>)}
          {ribbonGroup('模型对象', <>
            <RibbonButton icon={<Sparkles size={24} />} label="假设" sublabel="概率分布" onClick={() => openInputDefinition('assumption')} />
            <RibbonButton icon={<SlidersHorizontal size={24} />} label="决策变量" sublabel="范围与步长" onClick={() => openInputDefinition('decision')} />
            <RibbonButton icon={<Target size={24} />} label="预测" sublabel="结果对象" onClick={openForecast} />
          </>)}
          {ribbonGroup('数据分析', <>
            <RibbonButton icon={<Calculator size={24} />} label="数据分析" sublabel="描述统计与图表" onClick={() => setDialog('more-tools')} />
            <RibbonButton icon={<Activity size={24} />} label="分布拟合" sublabel="拟合候选分布" onClick={() => setDialog('distribution-fit')} />
            <RibbonButton icon={<Layers3 size={24} />} label="相关性" sublabel="相关系数矩阵" onClick={() => setDialog('correlations')} />
          </>)}
        </div>
      );
    }
    if (ribbonTab === 'View') {
      return (
        <div className="ribbon-groups" aria-label="视图命令">
          {ribbonGroup('工作区', <>
            <RibbonButton icon={<PanelLeftOpen size={24} />} label="导航器" sublabel={sideOpen ? '隐藏/显示' : '显示导航器'} onClick={() => setSideOpen((value) => !value)} />
            <RibbonButton icon={<Grid2X2 size={24} />} label="工作表" sublabel={`${activeSheet} · 网格`} onClick={() => setDialog(null)} />
            <RibbonButton icon={<Calculator size={24} />} label="公式栏" sublabel="当前单元格公式" onClick={() => notify('公式栏已位于工作表上方。', 'info')} />
          </>)}
          {ribbonGroup('结果窗口', <>
            <RibbonButton icon={<Activity size={25} />} label="控制面板" sublabel="运行状态" onClick={() => setDialog('control-panel')} />
            <RibbonButton icon={<BarChart3 size={25} />} label="图表" sublabel="预测与敏感性" onClick={() => setDialog('charts')} />
            <RibbonButton icon={<FileBarChart size={24} />} label="报告" sublabel="结果摘要" onClick={() => setDialog('report')} />
          </>)}
          {ribbonGroup('缩放', <>
            <RibbonButton icon={<ZoomOut size={24} />} label="缩小" sublabel={`${zoom}%`} onClick={() => setZoom((value) => Math.max(80, value - 10))} />
            <RibbonButton icon={<ZoomIn size={24} />} label="放大" sublabel={`${zoom}%`} onClick={() => setZoom((value) => Math.min(130, value + 10))} />
          </>)}
        </div>
      );
    }
    if (ribbonTab === 'Tools') {
      return (
        <div className="ribbon-groups" aria-label="工具命令">
          {ribbonGroup('分析工具', <>
            <RibbonButton icon={<Box size={24} />} label="更多工具" sublabel="分析工具库" onClick={() => setDialog('more-tools')} />
            <RibbonButton icon={<Target size={24} />} label="优化求解" sublabel="确定性搜索" onClick={openOptimization} />
            <RibbonButton icon={<TrendingUp size={24} />} label="预测器" sublabel="时间序列预测" onClick={openPredictor} />
          </>)}
          {ribbonGroup('运行配置', <>
            <RibbonButton icon={<Gauge size={24} />} label="运行偏好" sublabel="试验与抽样" onClick={() => setDialog('run-preferences')} />
            <RibbonButton icon={<Settings2 size={24} />} label="单元格偏好" sublabel="对象显示设置" onClick={() => setDialog('cell-preferences')} />
            <RibbonButton icon={<Layers3 size={24} />} label="相关性" sublabel="联合抽样设置" onClick={() => setDialog('correlations')} />
          </>)}
          {ribbonGroup('扩展', <>
            <RibbonButton icon={<MoreHorizontal size={24} />} label="脚本与扩展" sublabel="安全边界说明" onClick={() => setDialog('help')} />
          </>, 'ribbon-group--tools')}
        </div>
      );
    }
    if (ribbonTab === 'Help') {
      return (
        <div className="ribbon-groups" aria-label="帮助命令">
          {ribbonGroup('帮助', <>
            <RibbonButton icon={<CircleHelp size={25} />} label="帮助中心" sublabel="功能说明" onClick={() => setDialog('help')} />
            <RibbonButton icon={<BookOpen size={25} />} label="快速参考" sublabel="常用工作流" onClick={() => setDialog('help')} />
          </>)}
          {ribbonGroup('产品', <>
            <RibbonButton icon={<Sparkles size={25} />} label="关于水晶球" sublabel="版本与许可" onClick={() => setDialog('help')} />
            <RibbonButton icon={<FolderOpen size={24} />} label="GJB5000B 模型库" sublabel="业务场景模板" onClick={() => setDialog('welcome')} />
          </>)}
        </div>
      );
    }
    if (ribbonTab !== 'Crystal Ball') {
      const placeholder = ribbonTab === 'Help' ? '帮助与产品信息' : `${ribbonTabLabels[ribbonTab] ?? ribbonTab}工作表工具`;
      return (
        <div className="ribbon-placeholder">
          <RibbonButton icon={<FolderOpen size={25} />} label="项目" sublabel="项目入口" onClick={() => setDialog('welcome')} />
          <RibbonButton icon={<Settings2 size={25} />} label="偏好设置" sublabel="界面设置" onClick={() => setDialog('cell-preferences')} />
          <RibbonButton icon={<CircleHelp size={25} />} label={placeholder} sublabel="查看说明" onClick={() => setDialog('help')} />
        </div>
      );
    }
    return (
        <div className="ribbon-groups" aria-label="水晶球命令">
        <div className="ribbon-group ribbon-group--definition" role="group" aria-label="定义命令">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<Sparkles size={25} />} label="定义假设" sublabel="配置概率分布" onClick={() => openInputDefinition('assumption')} />
            <RibbonButton icon={<SlidersHorizontal size={25} />} label="定义决策变量" sublabel="设置上下限" onClick={() => openInputDefinition('decision')} />
            <RibbonButton icon={<Target size={25} />} label="定义预测" sublabel="配置预测对象" onClick={openForecast} />
            <RibbonButton icon={<Layers3 size={25} />} label="相关性" sublabel="设置相关系数" onClick={() => setDialog('correlations')} compact />
          </div>
          <span className="ribbon-group__name">定义</span>
        </div>
        <div className="ribbon-group ribbon-group--run" role="group" aria-label="运行命令">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<Play size={26} />} label={executionMode === 'server' ? serverTaskActive ? '运行中' : serverTaskState.task?.status === 'succeeded' ? '重新运行' : '开始' : simulation.status === 'paused' || (simulation.status === 'stopped' && !simulation.hasResults) ? '继续' : simulation.hasResults ? '重新运行' : '开始'} sublabel={executionMode === 'server' ? '服务端任务' : '蒙特卡洛计算'} onClick={startSimulation} disabled={executionMode === 'server' ? serverTaskActive : simulation.status === 'running'} />
            <RibbonButton icon={<StepForward size={25} />} label="单步" sublabel={executionMode === 'server' ? '服务端模式不可用' : '逐步运行'} onClick={singleStep} disabled={executionMode === 'server' || simulation.status === 'running'} />
            <RibbonButton icon={<Square size={25} />} label={executionMode === 'server' ? '取消任务' : '停止'} sublabel={executionMode === 'server' ? '取消服务端计算' : '停止运行'} onClick={stopSimulation} disabled={executionMode === 'server' ? !serverTaskActive : simulation.status !== 'running'} />
            <RibbonButton icon={<RotateCcw size={24} />} label="重置" sublabel="清除本次结果" onClick={resetSimulation} disabled={executionMode === 'server' ? !serverTaskState.task && !serverTaskState.error && !runState.result : simulation.trial === 0 && !simulation.hasResults} compact />
            <RibbonButton icon={<Gauge size={24} />} label="运行偏好" sublabel="运行设置" onClick={() => setDialog('run-preferences')} compact />
          </div>
          <span className="ribbon-group__name">运行</span>
        </div>
        <div className="ribbon-group ribbon-group--analysis" role="group" aria-label="分析命令">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<BarChart3 size={26} />} label="查看图表" sublabel="查看结果图表" split onClick={() => {
              if (discardedImportedSimulation?.modelId === workbook.id && !hasUsableSimulationResult && !hasUsablePredictorResult) {
                notify(`图表未打开：${discardedImportedSimulation.diagnostic}`, 'warning');
                return;
              }
              setDialog('charts');
            }} />
            <RibbonButton icon={<FileBarChart size={25} />} label="创建报告" sublabel="生成结果报告" onClick={() => setDialog('report')} />
            <RibbonButton icon={<FileDown size={25} />} label="提取数据" sublabel="提取结果数据" onClick={() => setDialog('extract-data')} />
          </div>
          <span className="ribbon-group__name">分析</span>
        </div>
        <div className="ribbon-group ribbon-group--tools ribbon-group--crystal-tools" role="group" aria-label="工具命令">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<Target size={25} />} label="优化求解" sublabel="优化工作流" onClick={openOptimization} />
            <RibbonButton icon={<TrendingUp size={25} />} label="时间序列" sublabel="预测工作流" accessibleLabel="时间序列预测，预测工作流" onClick={openPredictor} />
            <RibbonButton icon={<Box size={24} />} label="更多工具" sublabel="扩展工具" onClick={() => setDialog('more-tools')} compact />
            <RibbonButton icon={<Settings2 size={24} />} label="单元格偏好" sublabel="对象显示设置" onClick={() => setDialog('cell-preferences')} compact />
          </div>
          <span className="ribbon-group__name">工具</span>
        </div>
        <div className="ribbon-group ribbon-group--help ribbon-group--crystal-help" role="group" aria-label="帮助命令">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<CircleHelp size={25} />} label="帮助" sublabel="帮助与关于" onClick={() => setDialog('help')} />
          </div>
          <span className="ribbon-group__name">帮助</span>
        </div>
      </div>
    );
  };

  const decisionErrors = {
    bounds: Number(decisionLower) > Number(decisionUpper) ? '下界不能大于上界。' : '',
    lower: decisionLower.trim() === '' || !Number.isFinite(Number(decisionLower)) ? '请输入有效下界。' : '',
    upper: decisionUpper.trim() === '' || !Number.isFinite(Number(decisionUpper)) ? '请输入有效上界。' : '',
    step: decisionType === 'Discrete' && (!(Number(decisionStep) > 0)) ? '离散步长必须大于 0。' : '',
  };
  const decisionValid = decisionName.trim() !== '' && !Object.values(decisionErrors).some(Boolean);
  const percentileError = extractTypes.includes('Percentiles') && percentiles.split(',').some((item) => item.trim() === '' || !Number.isFinite(Number(item.trim())) || Number(item.trim()) < 0 || Number(item.trim()) > 100)
    ? '使用逗号分隔 0 到 100 的数字。'
    : '';
  const fitRangeError = /^[^!]+![A-Z]+\d+:[A-Z]+\d+$/i.test(fitRange.trim()) ? '' : '请输入“工作表!A1:A100”格式的连续区域。';
  const fitTabs = Object.keys(fitTabLabels);
  const fitTabIndex = fitTabs.indexOf(fitTab);
  const fitSource = (() => {
    try {
      const table = extractAnalysisRangeTable(session.sheetCells, fitRange, false) as DistributionFittingTable | null;
      if (!table) return { table: null, series: [] as DistributionFitSeries[], sourceHash: '', error: '' };
      const orientation = fitOrientation as '行' | '列';
      const identity = { workbookId: workbook.id, workbookName: workbook.name, sheet: table.sheet, range: table.range, orientation, hasHeader: fitHasHeader };
      const series = buildDistributionFittingSeries(table, orientation, identity);
      return { table, series, sourceHash: distributionFittingSourceHash(identity, series, table), error: '' };
    } catch (error) {
      return { table: null, series: [] as DistributionFitSeries[], sourceHash: '', error: error instanceof Error ? error.message : '分布拟合来源区域无效。' };
    }
  })();
  const fitSeries = fitSource.series;
  const fitSeriesWithEnoughValues = fitSeries.filter((series) => (series.values?.length ?? 0) >= 3);
  const fitDataError = !fitRangeError && fitSeriesWithEnoughValues.length === 0 ? '所选区域中至少需要有一个行或列包含 3 个有限数值。' : '';
  const fitBinCountNumber = Number(fitBinCount);
  const binomialTrials = fitCandidates.includes('binomial') ? Number(fitBinomialTrials) : undefined;
  const hypergeometric = fitCandidates.includes('hypergeometric')
    ? { trials: Number(fitDraws), population: Number(fitPopulation) } : undefined;
  const designError = hypergeometric && !validDesign(hypergeometric)
    ? '总体数量须为 2 至 99999 的整数，每组抽取次数须为小于总体数量的正整数。' : '';
  const fitTrialsError = binomialTrials !== undefined && !validBinomialTrials(binomialTrials)
    ? '请填写每组固定的试验次数，须为 1 至 100000 的整数。' : designError;
  const fitBinCountError = fitBinCount.trim() === '' || !Number.isInteger(fitBinCountNumber) || fitBinCountNumber < 5 || fitBinCountNumber > 50
    ? '请输入 5 到 50 之间的整数。'
    : '';
  const selectedBatchFit = fitBatchResults.find((result) => result.id === fitSeriesId) ?? fitBatchResults[0];
  const selectedFitSeries = fitSeries.find((series) => series.id === selectedBatchFit?.id);
  const selectedFitValues = selectedFitSeries?.values ? [...selectedFitSeries.values] : [];
  const activeFitSignature = JSON.stringify({ range: fitRange, orientation: fitOrientation, hasHeader: fitHasHeader, candidates: fitCandidates, binomialTrials, hypergeometric, metric: fitMetric, parameterMode: fitParameterMode, excludeOutliers: fitExcludeOutliers, confidence: fitConfidence, binCount: fitBinCount, series: fitSeries });
  const fitResultsMatchCurrentInput = fitPreviewReady && fitResultSignature === activeFitSignature;
  const eligibleFitResults = fitResultsMatchCurrentInput
    ? fitResults.filter((result) => fitCandidates.includes(result.id))
    : [];
  const bestFit = eligibleFitResults[0];
  const selectedDistribution = distributionCatalog.find((item) => item.id === distributionId) ?? distributionCatalog[0];
  const currentAssumptionParams = assumptionParams[selectedDistribution.id] ?? distributionDefaults[selectedDistribution.id] ?? selectedDistribution.params.map(() => '0');
  const assumptionDefinitionDiagnostic = getDistributionDefinitionDiagnostic(selectedDistribution.id, currentAssumptionParams);
  const assumptionDiagnosticIndex = (() => {
    if (!assumptionDefinitionDiagnostic || !isDistributionType(selectedDistribution.id)) return undefined;
    if (selectedDistribution.id === 'piecewise-uniform-mixture') return getPiecewiseUniformMixtureDiagnostic(currentAssumptionParams)?.index ?? 0;
    const labels = distributionParameterLabels[selectedDistribution.id];
    if (currentAssumptionParams.length !== labels.length) return 0;
    const invalidIndex = currentAssumptionParams.findIndex((value) => value.trim() === '' || !Number.isFinite(Number(value)));
    if (invalidIndex >= 0) return invalidIndex;
    return getDistributionParameterDiagnostic(selectedDistribution.id, currentAssumptionParams.map(Number))?.index ?? 0;
  })();
  const assumptionParamErrors = selectedDistribution.params.map((_, index) => index === assumptionDiagnosticIndex ? assumptionDefinitionDiagnostic ?? '' : '');
  const currentAssumptionDefinition = assumptionDefinitionDiagnostic ? undefined : toDistributionDefinition(selectedDistribution.id, currentAssumptionParams);
  const assumptionPreview = currentAssumptionDefinition ? getDistributionPreview(currentAssumptionDefinition) : undefined;
  const assumptionValid = assumptionName.trim() !== '' && !assumptionDefinitionDiagnostic;
  const forecastValid = forecastName.trim() !== '' && forecastUnits.trim() !== '';

  const invalidateDistributionFittingExecution = (reason = '分布拟合配置、来源或执行模式已变化。') => {
    fitExecutionGenerationRef.current += 1;
    fitServerAbortRef.current?.abort();
    fitServerAbortRef.current = null;
    const activeTask = fitServerTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason }).catch(() => undefined);
    fitServerTaskRef.current = null;
    setFitServerTask(null);
    setFitExecutionStatus('idle');
    setFitExecutionError('');
    setFitPreviewReady(false);
    setFitBatchResults([]);
    setFitResults([]);
  };

  const fitExecutionContext = `${executionMode}|${currentModelHash}|${dialog === 'distribution-fit' ? 'open' : 'closed'}|${activeFitSignature}`;
  useEffect(() => {
    if (!fitExecutionContextRef.current) {
      fitExecutionContextRef.current = fitExecutionContext;
      return;
    }
    if (fitExecutionContextRef.current === fitExecutionContext) return;
    fitExecutionContextRef.current = fitExecutionContext;
    fitExecutionGenerationRef.current += 1;
    fitServerAbortRef.current?.abort();
    fitServerAbortRef.current = null;
    const activeTask = fitServerTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '分布拟合配置、来源、模型、模式或对话框状态已变化。' }).catch(() => undefined);
    fitServerTaskRef.current = null;
    setFitServerTask(null);
    setFitExecutionStatus('idle');
    setFitExecutionError('');
    setFitPreviewReady(false);
    setFitBatchResults([]);
    setFitResults([]);
  }, [fitExecutionContext, taskApi]);

  const generateDistributionFit = async () => {
    if (fitRangeError || fitDataError || fitCandidates.length === 0 || fitTrialsError || fitBinCountError) {
      notify(fitRangeError || fitDataError || fitTrialsError || fitBinCountError || '至少选择一个候选分布。', 'error');
      return;
    }
    const candidates = fitCandidates.filter((id): id is SupportedFitDistribution => supportedFitIds.includes(id as SupportedFitDistribution));
    const configuration = { candidates, excludeOutliers: fitExcludeOutliers, confidenceLevel: Number(fitConfidence), ...(binomialTrials === undefined ? {} : { binomialTrials }), ...(hypergeometric ? { hypergeometric } : {}) };
    if (executionMode === 'server') {
      if (!fitSource.table || !fitSource.sourceHash || fitSource.error) {
        notify(fitSource.error || '正式服务端分布拟合来源无法规范化。', 'error');
        return;
      }
      const token = ++fitExecutionGenerationRef.current;
      setFitExecutionStatus('running');
      setFitExecutionError('');
      setFitPreviewReady(false);
      setFitBatchResults([]);
      setFitResults([]);
      try {
        const previousTask = fitServerTaskRef.current;
        const task = previousTask && ['failed', 'cancelled'].includes(previousTask.status)
          ? await taskApi.retryTask(previousTask.id)
          : await createDistributionFittingServerTask({ sourceWorkbookId: workbook.id, sourceWorkbookName: workbook.name, sheet: fitSource.table.sheet, range: fitSource.table.range, orientation: fitOrientation as '行' | '列', hasHeader: fitHasHeader, sourceHash: fitSource.sourceHash, ...configuration, requestedTrials: fitSeries.length, metadata: { kind: 'cbw-open-model-distribution-fitting', modelHash: currentModelHash } });
        if (token !== fitExecutionGenerationRef.current) {
          if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '分布拟合任务已被新的上下文取代。' }).catch(() => undefined);
          return;
        }
        fitServerTaskRef.current = task;
        setFitServerTask(task);
        const controller = new AbortController();
        fitServerAbortRef.current = controller;
        const watched = await taskApi.watchTask(task.id, { signal: controller.signal, onTask: (nextTask) => {
          if (token !== fitExecutionGenerationRef.current) return;
          fitServerTaskRef.current = nextTask;
          setFitServerTask(nextTask);
        } });
        if (token !== fitExecutionGenerationRef.current) return;
        fitServerTaskRef.current = watched.task;
        setFitServerTask(watched.task);
        if (watched.task.status === 'cancelled') throw new Error('正式服务端分布拟合已取消；未采用部分排名。');
        if (watched.task.status === 'failed') throw new Error(watched.task.error?.message ?? '正式服务端分布拟合失败。');
        if (watched.task.status !== 'succeeded') throw new Error('正式服务端分布拟合任务未进入成功终态。');
        const record = await taskApi.getDistributionFittingResult(watched.task.id);
        if (token !== fitExecutionGenerationRef.current) return;
        const next = record.result;

        const lineageInvalid = record.taskId !== watched.task.id || record.model.id !== watched.task.model.id || record.model.version !== watched.task.model.version || watched.task.model.id !== workbook.id || watched.task.model.version !== currentModelVersion || watched.task.randomSeed !== 0 || watched.task.requestedTrials !== fitSeries.length || watched.task.completedTrials !== fitSeries.length || watched.task.errorCount !== 0 || next.resultVersion !== DISTRIBUTION_FITTING_RESULT_VERSION || next.modelId !== workbook.id || next.modelVersion !== currentModelVersion || next.source.workbookId !== workbook.id || next.source.workbookName !== workbook.name || next.source.sheet !== fitSource.table.sheet || next.source.range !== fitSource.table.range || next.source.orientation !== fitOrientation || next.source.hasHeader !== fitHasHeader || next.source.sourceHash !== fitSource.sourceHash || next.source.seriesCount !== fitSeries.length || next.totalSeries !== fitSeries.length || next.completedSeries !== fitSeries.length || next.calculationErrors !== 0 || JSON.stringify(next.configuration) !== JSON.stringify(configuration);
        const deterministicDiagnostics = lineageInvalid ? ['服务端分布拟合结果的任务、模型、来源、配置或计数不一致。'] : auditDistributionFittingDeterministicPayload(next, fitSeries, configuration);
        if (deterministicDiagnostics.length) throw new Error(deterministicDiagnostics.join('；'));
        const selected = next.series.find((item) => item.results.length > 0) ?? next.series[0];
        const results = selected?.results ?? [];
        setFitBatchResults(next.series);
        setFitSeriesId(selected?.id ?? '');
        setFitResults(results);
        setFitResultId(results[0]?.id ?? 'normal');
        setFitResultSignature(activeFitSignature);
        setFitPreviewReady(true);
        setFitExecutionStatus('completed');
        setFitTab('Results');
        notify(`正式服务端已完成 ${next.completedSeries} / ${next.totalSeries} 个独立序列拟合。`, 'success');
      } catch (error) {
        if (token !== fitExecutionGenerationRef.current) return;
        const message = error instanceof Error ? error.message : '正式服务端分布拟合失败。';
        setFitPreviewReady(false);
        setFitBatchResults([]);
        setFitResults([]);
        setFitExecutionError(message);
        setFitExecutionStatus('failed');
        notify(message, 'error');
      }
      return;
    }
    try {
      const batchResults = fitDistributionsBatch(fitSeries, candidates, fitExcludeOutliers, Number(fitConfidence), binomialTrials, hypergeometric);
      const selected = batchResults.find((item) => item.results.length > 0) ?? batchResults[0];
      const results = selected?.results ?? [];
      setFitBatchResults(batchResults);
      setFitSeriesId(selected?.id ?? '');
      setFitResults(results);
      setFitResultId(results[0]?.id ?? 'normal');
      setFitResultSignature(activeFitSignature);
      setFitPreviewReady(true);
      setFitExecutionStatus('completed');
      setFitTab('Results');
      const successfulSeries = batchResults.filter((item) => item.results.length > 0).length;
      notify(`已完成 ${batchResults.length} 个独立序列的统计拟合，其中 ${successfulSeries} 个序列产生候选结果。`, successfulSeries ? 'success' : 'warning');
    } catch (error) {
      notify(error instanceof Error ? error.message : '分布拟合失败。', 'error');
    }
  };

  const cancelDistributionFitting = () => {
    const task = fitServerTaskRef.current;
    if (executionMode !== 'server' || !task || !['queued', 'running', 'paused'].includes(task.status)) return;
    fitExecutionGenerationRef.current += 1;
    fitServerAbortRef.current?.abort();
    fitServerAbortRef.current = null;
    setFitExecutionStatus('cancelling');
    setFitExecutionError('正在取消正式服务端分布拟合；不会采用迟到结果。');
    setFitPreviewReady(false);
    setFitBatchResults([]);
    setFitResults([]);
    void taskApi.cancelTask(task.id, { reason: '用户取消正式服务端分布拟合任务。' }).then((cancelled) => {
      if (fitServerTaskRef.current?.id !== task.id) return;
      fitServerTaskRef.current = cancelled;
      setFitServerTask(cancelled);
      setFitExecutionStatus('failed');
      setFitExecutionError('正式服务端分布拟合已取消；未采用部分排名。');
    }).catch((error) => {
      if (fitServerTaskRef.current?.id !== task.id) return;
      fitServerTaskRef.current = null;
      setFitServerTask(null);
      setFitExecutionStatus('failed');
      setFitExecutionError(error instanceof Error ? error.message : '取消正式服务端分布拟合失败；当前任务已失效。');
    });
  };

  const selectFitSeries = (seriesId: string) => {
    const selected = fitBatchResults.find((item) => item.id === seriesId);
    setFitSeriesId(seriesId);
    setFitResults(selected?.results ?? []);
    setFitResultId(selected?.results[0]?.id ?? '');
  };

  const applyBestFit = () => {
    if (!bestFit || !selectedBatchFit?.results.length) return;
    const fittedParameters = bestFit.parameters.map(String);
    const fittedDistribution = toDistributionDefinition(bestFit.id, fittedParameters);
    if (!fittedDistribution) {
      notify(`当前${distributionCatalog.find((item) => item.id === bestFit.id)?.name ?? '分布'}的拟合参数无法保存。`, 'error');
      return;
    }
    setDistributionId(fittedDistribution.type);
    setAssumptionParams((current) => ({
      ...current,
      [fittedDistribution.type]: fittedParameters,
    }));
    setDialog('assumption');
    notify(`已采用${distributionCatalog.find((item) => item.id === bestFit.id)?.name ?? '排名第一的分布'}及其估计参数。`, 'success');
  };

  const getDecisionTableRange = (item: ModelObject) => {
    const source = session.sheetCells[item.sheet]?.[item.address]?.value;
    const currentValue = typeof source === 'number' && Number.isFinite(source) ? source : 0;
    const domain = decisionDefaults(item);
    if (domain && !item.decisionDomain && domain.step === undefined) {
      const mid = Math.max(0.05, Math.min(0.95,currentValue));
      return {lower:String(Number((mid-0.05).toPrecision(12))), upper:String(Number((mid+0.05).toPrecision(12))),step:'0.05'};
    }
    if (domain) {
      const step = domain.step ?? ((domain.upper - domain.lower) / 10 || 1);
      return {lower:String(domain.lower),upper:String(domain.upper),step:String(step)};
    }
    const step = Math.max(Math.abs(currentValue) * 0.1, 0.01);
    return { lower: String(currentValue), upper: String(Number((currentValue + step * 2).toPrecision(12))), step: String(Number(step.toPrecision(12))) };
  };

  const getOptimizationRange = (item: ModelObject): OptimizationVariableForm => {
    const range = getDecisionTableRange(item);
    const value = session.sheetCells[item.sheet]?.[item.address]?.value;
    const position = (Number(value) - Number(range.lower)) / Number(range.step);
    return { ...range, initialValue: typeof value === 'number' && Math.abs(position - Math.round(position)) < 1e-8 ? String(value) : '' };
  };

  const decisionTableRangeFromValues = (values: readonly number[]) => {
    const first = values[0] ?? 0;
    const second = values[1];
    const step = second === undefined ? Math.max(Math.abs(first) * 0.1, 0.01) : Math.abs(second - first) || 0.01;
    const last = values[values.length - 1] ?? first;
    return { lower: String(first), upper: String(last), step: String(step) };
  };

  const openDecisionTable = () => {
    if (decisionTableResult) {
      const definition = decisionTableResult.definition;
      setDecisionTableName(definition.name);
      setDecisionTableTargetId(definition.targetForecastId);
      setDecisionTableRanges(Object.fromEntries(definition.variables.map((variable) => [variable.id, decisionTableRangeFromValues(variable.values)])));
      setDecisionTableMaximumCombinations(String(Math.max(1, decisionTableResult.totalCombinations)));
      setDecisionTableUiStatus(decisionTableResultOrigin === 'snapshot' || decisionTableResultOrigin === 'server' || decisionTableResultOrigin === 'offline' ? 'completed' : 'idle');
      setDecisionTableExecutionError('');
      setDialog('decision-table');
      return;
    }
    setDecisionTableName('新建决策表');
    setDecisionTableTargetId(forecasts[0]?.id ?? '');
    setDecisionTableRanges(Object.fromEntries(decisions.map((item) => [item.id, getDecisionTableRange(item)])));
    setDecisionTableMaximumCombinations('10000');
    setDecisionTableResultOrigin(null);
    setDecisionTableUiStatus('idle');
    setDecisionTableExecutionError('');
    setDialog('decision-table');
  };

  const decisionTableErrors = {
    name: decisionTableName.trim() ? '' : '名称不能为空。',
    target: decisionTableTargetId ? '' : '请选择目标预测。',
    variables: decisions.length ? '' : '当前模型没有决策变量。',
    maximum: !Number.isSafeInteger(Number(decisionTableMaximumCombinations)) || Number(decisionTableMaximumCombinations) < 1 ? '组合上限必须是大于 0 的整数。' : '',
  };

  const buildDecisionTableRequest = (): { definition: DecisionTableDefinition; maximumCombinations: number } => {
    const variables = decisions.map((item) => {
      const range = decisionTableRanges[item.id] ?? getDecisionTableRange(item);
      const lower = Number(range.lower);
      const upper = Number(range.upper);
      const step = Number(range.step);
      return { id: item.id, name: item.name, values: generateDecisionValues(lower, upper, step) };
    });
    const definition: DecisionTableDefinition = {
      id: `${workbook.id}-decision-table-${Date.now()}`,
      name: decisionTableName.trim(),
      targetForecastId: decisionTableTargetId,
      variables,
    };
    return { definition, maximumCombinations: Number(decisionTableMaximumCombinations) };
  };

  const evaluateDecisionTableWithFormulaEngine = (values: Record<string, number>): Record<string, number> => {
    const runtime = buildRuntimeModel(workbook, cells, session.assumptionDistributions);
    const sampledAssumptions = Object.fromEntries(runtime.assumptions.map((item) => [item.id, expectedDistributionValue(item.distribution)]));
    const recalculationInput = structuredClone(session.sheetCells);
    recalculationInput[activeSheet] = structuredClone(cells);
    for (const item of workbook.objects) {
      if (item.kind !== 'assumption' && item.kind !== 'decision') continue;
      const value = item.kind === 'decision' ? values[item.id] : sampledAssumptions[item.id];
      if (!Number.isFinite(value)) throw new Error(`模型对象“${item.name}”未能得到有限的决策或假设取值。`);
      const sheet = recalculationInput[item.sheet] ?? {};
      const current = sheet[item.address];
      if (!current) throw new Error(`模型对象“${item.name}”引用的单元格“${item.sheet}!${item.address}”不存在。`);
      sheet[item.address] = { ...current, value };
      recalculationInput[item.sheet] = sheet;
    }
    assertWorkbookBusinessInputs(workbook, recalculationInput);
    const recalculated = recalculateWorkbookCells(recalculationInput, {
      definedNames: session.definedNames,
      preserveValuesOnEvaluationError: false,
    });
    if (recalculated.diagnostics.length) throw new Error(recalculated.diagnostics[0].message);
    return Object.fromEntries(forecasts.map((item) => {
      const value = recalculated.sheetCells[item.sheet]?.[item.address]?.value;
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`预测单元格“${item.name}”未返回有限数值。`);
      return [item.id, value];
    }));
  };

  const decisionTableTaskDiagnostic = (task: SimulationTask, record: { taskId: string; model: { id: string; version: string }; result: DecisionTableRunResult }, request: { definition: DecisionTableDefinition; maximumCombinations: number; modelHash: string; modelVersion: string; projectReference: SimulationTask['project'] }): string => {
    const result = record.result;
    const expectedCount = request.definition.variables.reduce((total, variable) => total * variable.values.length, 1);
    if (record.taskId !== task.id) return '结果任务标识与当前任务不一致。';
    if (record.model.id !== task.model.id || record.model.version !== task.model.version) return '结果模型版本与当前任务不一致。';
    if (task.model.id !== workbook.id || task.model.version !== request.modelVersion) return '当前服务端任务不是当前模型版本。';
    if (task.project.id !== request.projectReference.id || task.project.version !== request.projectReference.version) return '当前服务端任务不是当前项目版本。';
    if (task.randomSeed !== 0) return '决策表任务随机种子必须固定为 0。';
    if (task.status !== 'succeeded' || task.completedTrials !== task.requestedTrials || task.errorCount !== 0) return '决策表任务未以完整、无错误状态结束。';
    if (result.resultVersion !== DECISION_TABLE_RESULT_VERSION || result.engineVersion !== DECISION_TABLE_ENGINE_VERSION) return '结果版本或引擎版本不受支持。';
    if (result.sourceModelId !== task.model.id || result.sourceModelVersion !== task.model.version) return '结果来源模型谱系与当前任务不一致。';
    if (result.modelHash !== request.modelHash) return '结果模型哈希与提交时模型不一致。';
    if (task.requestedTrials !== expectedCount || result.totalCombinations !== expectedCount || result.rows.length !== expectedCount) return '结果组合计数与提交配置不一致。';
    if (expectedCount > request.maximumCombinations || expectedCount > 10_000) return '结果组合数超出当前组合上限。';
    if (JSON.stringify(result.definition) !== JSON.stringify(request.definition)) return '结果定义与提交配置不一致。';
    const computation = task.metadata?.computation;
    if (computation && typeof computation === 'object' && !Array.isArray(computation)) {
      const candidate = computation as Record<string, unknown>;
      if (candidate.kind !== 'decision-table' || candidate.maximumCombinations !== request.maximumCombinations || JSON.stringify(candidate.definition) !== JSON.stringify(request.definition)) return '任务元数据与当前决策表配置不一致。';
    }
    const audit = auditDecisionTableForWorkbook(result, workbook, session, activeSheet);
    return audit || '';
  };

  const watchDecisionTableTask = (task: SimulationTask, generation: number, request: { definition: DecisionTableDefinition; maximumCombinations: number; modelHash: string; modelVersion: string; projectReference: SimulationTask['project'] }) => {
    const controller = new AbortController();
    decisionTableServerAbortRef.current = controller;
    void taskApi.watchTask(task.id, {
      signal: controller.signal,
      onTask: (next) => {
        if (decisionTableRunTokenRef.current !== generation || controller.signal.aborted) return;
        decisionTableServerTaskRef.current = next;
        setDecisionTableServerTask(next);
        if (['queued', 'running', 'paused'].includes(next.status)) setDecisionTableUiStatus('running');
      },
    }).then(async (watched) => {
      if (decisionTableRunTokenRef.current !== generation || controller.signal.aborted) return;
      decisionTableServerTaskRef.current = watched.task;
      setDecisionTableServerTask(watched.task);
      if (watched.task.id !== task.id) {
        const diagnostic = 'SSE 终态任务标识与提交任务不一致。';
        setDecisionTableUiStatus('failed');
        setDecisionTableExecutionError(diagnostic);
        notify(`服务端决策表结果未采用：${diagnostic}`, 'error');
        return;
      }
      if (watched.task.status === 'cancelled') {
        setDecisionTableUiStatus('cancelled');
        setDecisionTableExecutionError('服务端决策表任务已取消；未采用部分结果。');
        return;
      }
      if (watched.task.status === 'failed') {
        const message = watched.task.error?.message ?? '服务端决策表任务执行失败。';
        setDecisionTableUiStatus('failed');
        setDecisionTableExecutionError(message);
        notify(message, 'error');
        return;
      }
      if (watched.task.status !== 'succeeded') return;
      const record = await taskApi.getDecisionTableResult(watched.task.id);
      if (decisionTableRunTokenRef.current !== generation || controller.signal.aborted) return;
      const diagnostic = decisionTableTaskDiagnostic(watched.task, record, request);
      if (diagnostic) {
        setDecisionTableUiStatus('failed');
        setDecisionTableExecutionError(`服务端结果未采用：${diagnostic}`);
        setDecisionTableResult(null);
        setDecisionTableResultOrigin(null);
        notify(`服务端决策表结果未采用：${diagnostic}`, 'error');
        return;
      }
      setDecisionTableResult(structuredClone(record.result));
      setDecisionTableResultOrigin('server');
      setDecisionTableUiStatus('completed');
      setDecisionTableExecutionError('');
      notify(`服务端决策表已完成 ${record.result.totalCombinations.toLocaleString('zh-CN')} 组真实组合计算。`, 'success');
    }).catch((error) => {
      if (decisionTableRunTokenRef.current !== generation || controller.signal.aborted) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端决策表任务监听失败。';
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(message);
      notify(message, 'error');
    }).finally(() => {
      if (decisionTableRunTokenRef.current === generation && decisionTableServerAbortRef.current === controller) decisionTableServerAbortRef.current = null;
    });
  };

  const startServerDecisionTable = async () => {
    if (decisionTableLaunchRef.current) return;
    const active = decisionTableServerTaskRef.current;
    if (active && ['queued', 'running', 'paused'].includes(active.status)) {
      notify('已有决策表服务端任务正在执行，请等待完成或先取消。', 'warning');
      return;
    }
    if (serverReadiness.status === 'unavailable') {
      const message = serverReadiness.message || '服务端当前不可用，请检查就绪状态后重试。';
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(message);
      notify(message, 'error');
      return;
    }
    decisionTableLaunchRef.current = true;
    const generation = decisionTableRunTokenRef.current + 1;
    decisionTableRunTokenRef.current = generation;
    decisionTableServerAbortRef.current?.abort();
    decisionTableServerAbortRef.current = null;
    setDecisionTableServerTask(null);
    decisionTableServerTaskRef.current = null;
    setDecisionTableResult(null);
    setDecisionTableResultOrigin(null);
    setDecisionTableUiStatus('preparing');
    setDecisionTableExecutionError('');
    try {
      const request = buildDecisionTableRequest();
      decisionTableRequestRef.current = { ...request, modelHash: currentModelHash, modelVersion: currentModelVersion, projectReference: usesPublishedVersion ? publishedBinding.projectReference : { id: `project-${workbook.id}`, version: currentModelVersion } };
      const { projectReference, modelReference } = await ensureServerModelVersion();
      if (decisionTableRunTokenRef.current !== generation) return;
      const task = await taskApi.createDecisionTableTask({ project: projectReference, model: modelReference, definition: request.definition, maximumCombinations: request.maximumCombinations });
      if (decisionTableRunTokenRef.current !== generation) {
        if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '决策表任务已被当前模型状态取代。' }).catch(() => undefined);
        return;
      }
      decisionTableServerTaskRef.current = task;
      setDecisionTableServerTask(task);
      setDecisionTableUiStatus('running');
      notify(`已提交服务端决策表任务（${task.requestedTrials.toLocaleString('zh-CN')} 组组合）。`);
      watchDecisionTableTask(task, generation, { ...request, modelHash: currentModelHash, modelVersion: currentModelVersion, projectReference });
    } catch (error) {
      if (decisionTableRunTokenRef.current !== generation) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端决策表提交失败。';
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(message);
      notify(message, 'error');
    } finally {
      decisionTableLaunchRef.current = false;
    }
  };

  const cancelDecisionTable = () => {
    const task = decisionTableServerTaskRef.current;
    if (!task || !['queued', 'running', 'paused'].includes(task.status)) return;
    const generation = decisionTableRunTokenRef.current;
    decisionTableServerAbortRef.current?.abort();
    decisionTableServerAbortRef.current = null;
    setDecisionTableUiStatus('cancelling');
    setDecisionTableExecutionError('正在取消正式服务端决策表；不会采用迟到结果。');
    void taskApi.cancelTask(task.id, { reason: '用户取消服务端决策表任务。' }).then((cancelled) => {
      if (decisionTableRunTokenRef.current !== generation || decisionTableServerTaskRef.current?.id !== task.id) return;
      const merged = { ...task, ...cancelled, status: 'cancelled' as const };
      decisionTableServerTaskRef.current = merged;
      setDecisionTableServerTask(merged);
      setDecisionTableUiStatus('cancelled');
      setDecisionTableExecutionError('服务端决策表已取消；未采用部分结果。');
      notify('服务端决策表已取消；不保留部分结果。', 'warning');
    }).catch((error) => {
      if (decisionTableRunTokenRef.current !== generation || decisionTableServerTaskRef.current?.id !== task.id) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '取消服务端决策表失败。';
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(message);
    });
  };

  const retryServerDecisionTable = () => {
    const previous = decisionTableServerTaskRef.current;
    const request = decisionTableRequestRef.current;
    if (!previous || !request || !['failed', 'cancelled'].includes(previous.status)) {
      notify('当前没有可重试的服务端决策表任务。', 'warning');
      return;
    }
    const generation = decisionTableRunTokenRef.current + 1;
    decisionTableRunTokenRef.current = generation;
    decisionTableServerAbortRef.current?.abort();
    const controller = new AbortController();
    decisionTableServerAbortRef.current = controller;
    setDecisionTableUiStatus('preparing');
    setDecisionTableExecutionError('');
    setDecisionTableResult(null);
    setDecisionTableResultOrigin(null);
    void taskApi.retryTask(previous.id).then((task) => {
      if (decisionTableRunTokenRef.current !== generation || controller.signal.aborted) {
        if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '决策表重试已被当前模型状态取代。' }).catch(() => undefined);
        return;
      }
      decisionTableServerTaskRef.current = task;
      setDecisionTableServerTask(task);
      setDecisionTableUiStatus('running');
      watchDecisionTableTask(task, generation, request);
    }).catch((error) => {
      if (decisionTableRunTokenRef.current !== generation || controller.signal.aborted) return;
      const message = error instanceof TaskApiError ? error.message : error instanceof Error ? error.message : '服务端决策表重试失败。';
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(message);
    });
  };

  const runDecisionTable = () => {
    if (Object.values(decisionTableErrors).some(Boolean)) return;
    let request: { definition: DecisionTableDefinition; maximumCombinations: number };
    try {
      request = buildDecisionTableRequest();
    } catch (error) {
      setDecisionTableResult(null);
      setDecisionTableResultOrigin(null);
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(error instanceof Error ? error.message : '决策表配置无效。');
      return;
    }
    if (executionMode === 'server') {
      void startServerDecisionTable();
      return;
    }
    invalidateDecisionTableExecution('已开始新的离线决策表计算。');
    try {
      const result = analyzeDecisionTable(request.definition, evaluateDecisionTableWithFormulaEngine, { maximumCombinations: request.maximumCombinations });
      setDecisionTableResult(result);
      setDecisionTableResultOrigin('offline');
      setDecisionTableUiStatus('completed');
      setDecisionTableExecutionError('');
      notify(`决策表已完成 ${result.totalCombinations.toLocaleString('zh-CN')} 组真实组合计算。`, 'success');
    } catch (error) {
      setDecisionTableResult(null);
      setDecisionTableResultOrigin(null);
      setDecisionTableUiStatus('failed');
      setDecisionTableExecutionError(error instanceof Error ? error.message : '决策表计算失败。');
      notify(error instanceof Error ? error.message : '决策表计算失败。', 'error');
    }
  };

  const openOptimization = () => {
    const audit = inspectOptimizationResult(optimizationResult, optimizationUiStatus, optimizationResultContext);
    if (optimizationResultSignature === optimizationConfigurationSignature && (audit.status === 'completed' || audit.status === 'no-feasible' || audit.status === 'cancelled')) {
      optimizationCancelRef.current = false;
      setOptTab('Results');
      setDialog('optquest');
      return;
    }
    setOptimizationName('新建优化');
    setOptimizationTargetId(forecasts[0]?.id ?? '');
    setOptimizationDirection('maximize');
    setOptimizationTargetValue('0');
    setOptimizationAdditionalTargetId('');
    setOptimizationAdditionalDirection('minimize');
    setOptimizationAlgorithm('deterministic-grid');
    setOptimizationRanges(Object.fromEntries(decisions.map((item) => [item.id, getOptimizationRange(item)])));
    setOptimizationMaxEvaluations('100000');
    setOptimizationConstraintEnabled(false);
    setOptimizationConstraintForecastId(forecasts[0]?.id ?? '');
    setOptimizationConstraintOperator('less-than-or-equal');
    setOptimizationConstraintValue('0');
    setOptimizationConstraintUpper('100');
    setOptimizationResult(null);
    setOptimizationResultSignature('');
    setOptimizationError('');
    setOptimizationProgress(null);
    setOptimizationUiStatus('idle');
    optimizationCancelRef.current = false;
    optimizationRunTokenRef.current += 1;
    optimizationServerAbortRef.current?.abort();
    optimizationServerAbortRef.current = null;
    const activeTask = optimizationServerTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '优化界面已重置。' }).catch(() => undefined);
    optimizationServerTaskRef.current = null;
    setOptimizationServerTask(null);
    setOptTab('Welcome');
    setDialog('optquest');
  };

  const openPredictor = () => {
    if (predictorResult) {
      setPredictorTab('Results');
      setChartType('Trend');
      setDialog('predictor');
      return;
    }
    const column = selectedAddress.replace(/\d+$/, '');
    const startRow = Number(selectedAddress.match(/\d+$/)?.[0] ?? 1);
    setPredictorMode('time-series');
    setPredictorName('新建时间序列预测');
    setPredictorRange(`${activeSheet}!${column}${Math.max(1, startRow)}:${column}${Math.max(startRow + 11, 12)}`);
    setPredictorRangeTouched(false);
    setPredictorPeriodLabelRange('');
    setPredictorHorizon('12');
    setPredictorMethod('auto');
    setPredictorArimaOrder('1,1,2');
    setPredictorArimaIncludeConstant(true);
    setPredictorHoltParameterMode('estimated');
    setPredictorHoltAlpha('0.5');
    setPredictorHoltBeta('0.5');
    setPredictorSeasonLength('4');
    setPredictorSeasonalAr('1');
    setPredictorSeasonalDifferenceOrder('0');
    setPredictorSeasonalMa('0');
    setPredictorSeasonalP('1');
    setPredictorSeasonalDifference('0');
    setPredictorSeasonalMovingAverage('0');
    setPredictorConfidence('0.95');
    setPredictorMovingWindow('3');
    setPredictorPeriodColumn('');
    setPredictorDependentColumn('');
    setPredictorDriverColumns([]);
    setPredictorResult(null);
    setPredictorTab('Welcome');
    setDialog('predictor');
  };

  const predictorRangeError = parseCellRange(predictorRange) ? '' : '请输入“工作表!A1:A100”格式的连续区域。';
  const predictorRangeParsed = parseCellRange(predictorRange);
  const predictorValues = extractNumericRange(session.sheetCells, predictorRange);
  const predictorRangeHasInteriorInvalidCells = (() => {
    if (!predictorRangeParsed || predictorMode !== 'time-series') return false;
    // The built-in model opens with a broad convenience range containing
    // intentionally separated forecast cells. Keep that untouched default
    // usable, but enforce continuity for every user-edited series selection
    // (or whenever period metadata is supplied), regardless of range length.
    const explicitSeriesSelection = predictorRangeTouched
      || predictorPeriodLabelRange.trim().length > 0;
    if (!explicitSeriesSelection) return false;
    const cells = session.sheetCells[predictorRangeParsed.sheet] ?? {};
    const present: Array<{ row: number; column: number }> = [];
    for (let row = predictorRangeParsed.startRow; row <= predictorRangeParsed.endRow; row += 1) {
      for (let column = predictorRangeParsed.startColumn; column <= predictorRangeParsed.endColumn; column += 1) {
        const value = cells[`${excelColumnName(column)}${row}`]?.value;
        if (typeof value === 'number' && Number.isFinite(value)) present.push({ row, column });
      }
    }
    if (present.length < 2) return false;
    const first = present[0];
    const last = present[present.length - 1];
    const expectedInterior = (last.row - first.row + 1) * (last.column - first.column + 1);
    return present.length !== expectedInterior;
  })();
  const predictorPeriodLabelRangeParsed = parseCellRange(predictorPeriodLabelRange);
  const predictorPeriodLabels = predictorPeriodLabelRange.trim() ? extractPeriodLabels(session.sheetCells, predictorPeriodLabelRange) : [];
  const predictorPeriodLabelError = predictorMode !== 'time-series' || !predictorPeriodLabelRange.trim()
    ? ''
    : !predictorPeriodLabelRangeParsed || predictorPeriodLabelRangeParsed.startColumn !== predictorPeriodLabelRangeParsed.endColumn
      ? '期间标签区域必须是“工作表!A1:A100”格式的单列连续区域。'
      : predictorPeriodLabels.length !== predictorValues.length
        ? '期间标签区域必须包含与历史数值区域相同数量的非空可见单元格。'
        : '';
  const predictorTable = predictorMode === 'regression' ? extractNumericRangeTable(session.sheetCells, predictorRange, true) : null;
  const predictorTableColumns = predictorTable?.columns ?? [];
  const selectedPeriodColumn = predictorTableColumns.some((item) => item.column === predictorPeriodColumn) ? predictorPeriodColumn : predictorTableColumns[0]?.column ?? '';
  const selectedDependentColumn = predictorTableColumns.some((item) => item.column === predictorDependentColumn) ? predictorDependentColumn : predictorTableColumns[1]?.column ?? '';
  const defaultDriverColumns = predictorTableColumns.filter((item) => item.column !== selectedPeriodColumn && item.column !== selectedDependentColumn).map((item) => item.column);
  const selectedDriverColumns = predictorDriverColumns.filter((column) => defaultDriverColumns.includes(column));
  const activeDriverColumns = selectedDriverColumns.length ? selectedDriverColumns : defaultDriverColumns;
  const predictorObservationCount = predictorMode === 'regression' ? predictorTable?.rowCount ?? 0 : predictorValues.length;
  const seasonalArimaP = Number(predictorSeasonalAr);
  const seasonalArimaD = Number(predictorSeasonalDifferenceOrder);
  const seasonalArimaQ = Number(predictorSeasonalMa);
  const seasonalArimaSeasonalP = Number(predictorSeasonalP);
  const seasonalDifference = Number(predictorSeasonalDifference);
  const seasonalMovingAverage = Number(predictorSeasonalMovingAverage);
  const [fixedArimaP, , fixedArimaQ] = predictorArimaOrder.split(',').map(Number);
  const resizeParameterDraft = (values: string[], size: number) => Array.from({ length: size }, (_, index) => values[index] ?? '0');
  useEffect(() => {
    const p = predictorMethod === 'arima' ? fixedArimaP : seasonalArimaP;
    const q = predictorMethod === 'arima' ? fixedArimaQ : seasonalArimaQ;
    const seasonalP = predictorMethod === 'seasonal-arima' ? seasonalArimaSeasonalP : 0;
    const seasonalQ = predictorMethod === 'seasonal-arima' ? seasonalMovingAverage : 0;
    setPredictorFixedNonSeasonalAr((values) => resizeParameterDraft(values, p));
    setPredictorFixedNonSeasonalMa((values) => resizeParameterDraft(values, q));
    setPredictorFixedSeasonalAr((values) => resizeParameterDraft(values, seasonalP));
    setPredictorFixedSeasonalMa((values) => resizeParameterDraft(values, seasonalQ));
  }, [predictorMethod, fixedArimaP, fixedArimaQ, seasonalArimaP, seasonalArimaQ, seasonalArimaSeasonalP, seasonalMovingAverage]);
  const fixedParameterValues = [predictorFixedIntercept, ...predictorFixedNonSeasonalAr, ...predictorFixedNonSeasonalMa, ...predictorFixedSeasonalAr, ...predictorFixedSeasonalMa];
  const fixedParameterLengthsValid = predictorFixedNonSeasonalAr.length === (predictorMethod === 'arima' ? fixedArimaP : seasonalArimaP)
    && predictorFixedNonSeasonalMa.length === (predictorMethod === 'arima' ? fixedArimaQ : seasonalArimaQ)
    && predictorFixedSeasonalAr.length === (predictorMethod === 'seasonal-arima' ? seasonalArimaSeasonalP : 0)
    && predictorFixedSeasonalMa.length === (predictorMethod === 'seasonal-arima' ? seasonalMovingAverage : 0);
  const fixedParameterError = ['arima', 'seasonal-arima'].includes(predictorMethod) && predictorArimaParameterMode === 'fixed'
    ? !fixedParameterLengthsValid
      ? '固定 ARIMA 参数数量必须与当前 p、q、P、Q 阶数严格一致。'
      : fixedParameterValues.some((value) => !value.trim() || !Number.isFinite(Number(value)))
        ? '固定 ARIMA 参数不能为空，且必须全部为有限数值。'
        : ''
    : '';
  const fixedParameters = {
    intercept: predictorArimaIncludeConstant ? Number(predictorFixedIntercept) : 0,
    nonSeasonalAr: predictorFixedNonSeasonalAr.map(Number),
    nonSeasonalMa: predictorFixedNonSeasonalMa.map(Number),
    seasonalAr: predictorFixedSeasonalAr.map(Number),
    seasonalMa: predictorFixedSeasonalMa.map(Number),
  };
  const seasonalArimaOrderError = predictorMethod === 'seasonal-arima' && (
    ![seasonalArimaP, seasonalArimaQ, seasonalArimaSeasonalP, seasonalMovingAverage].every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 2)
    || ![seasonalArimaD, seasonalDifference].every((value) => Number.isSafeInteger(value) && value >= 0 && value <= 1)
  )
    ? 'SARIMA 阶数范围无效：p、q、P、Q 必须为 0 到 2 的整数，d、D 必须为 0 或 1。'
    : '';
  const seasonalArimaSeasonLengthValue = Number(predictorSeasonLength);
  const seasonalArimaEffectiveSamples = predictorObservationCount - seasonalArimaD - seasonalDifference * seasonalArimaSeasonLengthValue;
  const seasonalArimaMaximumLag = Math.max(1, seasonalArimaP, seasonalArimaQ, seasonalArimaSeasonalP * seasonalArimaSeasonLengthValue, seasonalMovingAverage * seasonalArimaSeasonLengthValue);
  const seasonalArimaPeriodTooLong = Number.isSafeInteger(seasonalArimaSeasonLengthValue)
    && seasonalArimaSeasonLengthValue >= 2
    && seasonalArimaSeasonLengthValue > Math.floor(Math.max(0, seasonalArimaEffectiveSamples - 1) / 2);
  const seasonalArimaSeasonError = predictorMethod === 'seasonal-arima' && (
    !Number.isSafeInteger(seasonalArimaSeasonLengthValue)
    || seasonalArimaSeasonLengthValue < 2
    || seasonalArimaPeriodTooLong
    || seasonalArimaEffectiveSamples <= seasonalArimaMaximumLag + 5
  )
    ? seasonalDifference === 1 && (seasonalArimaPeriodTooLong || seasonalArimaEffectiveSamples < 2 * seasonalArimaSeasonLengthValue + 1)
      ? '季节差分后样本至少包含两个完整季节，且季节周期必须至少为 2。'
      : seasonalArimaPeriodTooLong
        ? '季节周期必须至少为 2 且不超过样本数的一半。'
        : seasonalArimaEffectiveSamples <= seasonalArimaMaximumLag + 5 && seasonalArimaSeasonLengthValue >= 2
        ? '季节 ARIMA 当前阶数组合需要更多季节差分后有限样本；请降低阶数或增加历史数据。'
        : '季节周期必须至少为 2 且不超过样本数的一半。'
    : '';
  const regressionRangeError = predictorMode === 'regression'
    ? !predictorTable || predictorTableColumns.length < 3
      ? '多元回归区域必须包含标题行、期间列、因变量和至少一个驱动变量。'
      : predictorTableColumns.some((item) => item.values.length !== predictorTable.rowCount)
        ? '多元回归区域不能包含空值、文本数据或非有限数值。'
        : !selectedPeriodColumn || !selectedDependentColumn || selectedPeriodColumn === selectedDependentColumn || activeDriverColumns.length < 1
          ? '请选择不同的期间列、因变量和至少一个驱动变量。'
          : ''
    : '';
  const regressionPeriodLabels = (() => {
    if (predictorMode !== 'regression' || !predictorTable || !selectedPeriodColumn) return [];
    const parsed = parseCellRange(predictorRange);
    if (!parsed) return [];
    return extractPeriodLabels(session.sheetCells, `${parsed.sheet}!${selectedPeriodColumn}${parsed.startRow + 1}:${selectedPeriodColumn}${parsed.endRow}`);
  })();
  const regressionPeriodLabelError = predictorMode === 'regression' && regressionPeriodLabels.length !== (predictorTable?.rowCount ?? 0)
    ? '期间列必须包含与回归观测相同数量的非空可见标签。'
    : '';
  const holtParameterError = predictorMode === 'time-series' && predictorMethod === 'holt' && predictorHoltParameterMode === 'fixed'
    ? !predictorHoltAlpha.trim() || !predictorHoltBeta.trim() || !Number.isFinite(Number(predictorHoltAlpha)) || !Number.isFinite(Number(predictorHoltBeta))
      ? '固定 Holt 参数 alpha 和 beta 不能为空，且必须是有限数值。'
      : Number(predictorHoltAlpha) < 0 || Number(predictorHoltAlpha) > 1 || Number(predictorHoltBeta) < 0 || Number(predictorHoltBeta) > 1
        ? '固定 Holt 参数 alpha 和 beta 必须介于 0 与 1 之间。'
        : ''
    : '';
  const predictorErrors = {
    name: predictorName.trim() ? '' : '名称不能为空。',
    range: predictorRangeError || regressionRangeError || (predictorMode === 'time-series' && predictorRangeHasInteriorInvalidCells ? '历史数据区域包含空值、文本或非有限值；系统不会静默填补或压缩观测序列。' : '') || (predictorMode === 'time-series' && predictorValues.length < 3 ? '所选区域至少需要 3 个数值。' : ''),
    periodLabels: predictorMode === 'time-series' ? predictorPeriodLabelError : regressionPeriodLabelError,
    horizon: Number.isSafeInteger(Number(predictorHorizon)) && Number(predictorHorizon) > 0 && Number(predictorHorizon) <= 1000 ? '' : '预测周期必须是 1 到 1,000 之间的整数。',
    confidence: Number(predictorConfidence) > 0 && Number(predictorConfidence) < 1 ? '' : '置信水平必须介于 0 与 1 之间。',
    // 自动比较可以在短序列上退化到非季节候选；季节周期仅在明确
    // 选择季节方法时作为启动门禁，避免无关的季节候选阻断真实预测。
    season: predictorMethod === 'seasonal-arima' ? seasonalArimaSeasonError : (predictorMethod === 'seasonal-naive' || predictorMethod === 'holt-winters-additive' || predictorMethod === 'holt-winters-multiplicative') && (!Number.isSafeInteger(Number(predictorSeasonLength)) || Number(predictorSeasonLength) < 2 || Number(predictorSeasonLength) > Math.floor(Math.max(1, predictorObservationCount) / 2)) ? '季节周期必须至少为 2 且不超过样本数的一半。' : '',
    seasonalOrder: seasonalArimaOrderError,
    fixedParameters: fixedParameterError,
    holtParameters: holtParameterError,
    movingWindow: (predictorMethod === 'moving-average' || predictorMethod === 'double-moving-average') && (!Number.isSafeInteger(Number(predictorMovingWindow)) || Number(predictorMovingWindow) < (predictorMethod === 'double-moving-average' ? 2 : 1) || Number(predictorMovingWindow) >= predictorObservationCount) ? '移动平均窗口必须小于样本数且为正整数。' : '',
    arima: predictorMethod === 'arima' && predictorObservationCount < minimumPredictorArimaSamples(predictorArimaOrder)
      ? `ARIMA(${predictorArimaOrder}) 至少需要 ${minimumPredictorArimaSamples(predictorArimaOrder)} 个有限数值。`
      : predictorMethod === 'seasonal-arima' && predictorObservationCount < Math.max(8, Number(predictorSeasonLength) * 3)
        ? '季节 ARIMA 至少需要 3 个完整季节周期且不少于 8 个有限数值。'
        : '',
  };
  // Explicitly selected short series are still useful for a deterministic
  // baseline (for example GJB impact indicators). Let the engine decide which
  // automatic candidate can be fitted instead of blocking the launch on the
  // optional seasonal/ARIMA candidates.
  if (predictorMethod === 'auto' && predictorObservationCount >= 3) {
    predictorErrors.arima = '';
  }
  const predictorFormalRangeError = executionMode === 'server' && predictorMode === 'time-series' && predictorRangeParsed && predictorRangeParsed.startColumn !== predictorRangeParsed.endColumn
    ? '正式服务端单序列预测要求历史数据区域为单列连续区域。'
    : '';
  const canRunPredictor = !predictorFormalRangeError && !Object.entries(predictorErrors).some(([key, value]) => value && !(predictorMethod === 'auto' && key === 'arima'));
  const predictorExecutionContext = [executionMode, currentModelHash, workbook.id, workbook.name, predictorMode, predictorName, predictorRange, predictorPeriodLabelRange, selectedPeriodColumn, selectedDependentColumn, activeDriverColumns.join(','), predictorHorizon, predictorConfidence, predictorMethod, predictorMovingWindow, predictorSeasonLength, predictorArimaOrder, predictorArimaIncludeConstant, predictorArimaParameterMode, predictorHoltParameterMode, predictorHoltAlpha, predictorHoltBeta, predictorSeasonalAr, predictorSeasonalDifferenceOrder, predictorSeasonalMa, predictorSeasonalP, predictorSeasonalDifference, predictorSeasonalMovingAverage, predictorFixedIntercept, predictorFixedNonSeasonalAr.join(','), predictorFixedNonSeasonalMa.join(','), predictorFixedSeasonalAr.join(','), predictorFixedSeasonalMa.join(',')].join('|');
  const previousPredictorExecutionContext = useRef(predictorExecutionContext);
  useEffect(() => {
    if (previousPredictorExecutionContext.current === predictorExecutionContext) return;
    previousPredictorExecutionContext.current = predictorExecutionContext;
    const activeTask = predictorServerTaskRef.current;
    // Import restoration applies the snapshot and its source/method controls in
    // one batch. Those control updates must not erase the audited historical
    // snapshot; subsequent user edits already clear it in their handlers.
    if (predictorResultOrigin === 'snapshot' && !activeTask && predictorUiStatus !== 'running') return;
    if (!activeTask && predictorUiStatus !== 'running' && !predictorResult) return;
    predictorRunTokenRef.current += 1;
    predictorServerAbortRef.current?.abort();
    predictorServerAbortRef.current = null;
    predictorServerTaskRef.current = null;
    setPredictorServerTask(null);
    setPredictorResult(null);
    setPredictorResultOrigin(null);
    setPredictorUiStatus('idle');
    setPredictorExecutionError('');
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: 'Predictor 配置或工作簿上下文已变化。' }).catch(() => undefined);
  }, [predictorExecutionContext]);
  const predictorMethodSpecification = (): PredictorTimeSeriesMethodConfig => {
    if (predictorMethod === 'moving-average' || predictorMethod === 'double-moving-average') return { method: predictorMethod, movingWindow: Number(predictorMovingWindow) };
    if (predictorMethod === 'seasonal-naive' || predictorMethod === 'holt-winters-additive' || predictorMethod === 'holt-winters-multiplicative') return { method: predictorMethod, seasonLength: Number(predictorSeasonLength) };
    if (predictorMethod === 'holt') return { method: predictorMethod, parameters: predictorHoltParameterMode === 'fixed' ? { source: 'fixed', parameters: { alpha: Number(predictorHoltAlpha), beta: Number(predictorHoltBeta) } } : { source: 'estimated' } };
    if (predictorMethod === 'arima') {
      const parsedOrder = parseArimaOrder(predictorArimaOrder, predictorArimaIncludeConstant);
      const order = { p: parsedOrder.p, d: parsedOrder.d, q: parsedOrder.q, includeConstant: parsedOrder.includeConstant };
      return { method: predictorMethod, order, parameters: predictorArimaParameterMode === 'fixed' ? { source: 'fixed', parameters: fixedParameters } : { source: 'estimated' } };
    }
    if (predictorMethod === 'seasonal-arima') {
      const parsedOrder = supportedSeasonalArimaOrder(Number(predictorSeasonLength), { p: seasonalArimaP, d: seasonalArimaD, q: seasonalArimaQ, seasonalP: seasonalArimaSeasonalP, seasonalD: seasonalDifference, seasonalQ: seasonalMovingAverage });
      const order = { p: parsedOrder.p, d: parsedOrder.d, q: parsedOrder.q, seasonalP: parsedOrder.seasonalP, seasonalD: parsedOrder.seasonalD, seasonalQ: parsedOrder.seasonalQ, seasonLength: parsedOrder.seasonLength, includeConstant: predictorArimaIncludeConstant };
      return { method: predictorMethod, order, parameters: predictorArimaParameterMode === 'fixed' ? { source: 'fixed', parameters: fixedParameters } : { source: 'estimated' } };
    }
    return { method: predictorMethod } as PredictorTimeSeriesMethodConfig;
  };
  const cancelPredictor = (close = false) => {
    const activeTask = predictorServerTaskRef.current;
    predictorRunTokenRef.current += 1;
    predictorServerAbortRef.current?.abort();
    predictorServerAbortRef.current = null;
    predictorServerTaskRef.current = null;
    setPredictorServerTask(null);
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: close ? '预测器已关闭。' : '用户取消预测。' }).catch(() => undefined);
    if (!close) {
      setPredictorResult(null);
      setPredictorResultOrigin(null);
      setPredictorUiStatus('cancelled');
      setPredictorExecutionError('正式服务端预测已取消；未采用任何部分结果。');
    }
    if (close) setDialog(null);
  };
  const runPredictor = async () => {
    if (!canRunPredictor) return;
    try {
      const targetForecast = forecasts[0];
      const sourceRange = predictorRange.trim();
      const sourceSheet = parseCellRange(sourceRange)?.sheet ?? activeSheet;
      // Imported workbooks may not contain a legacy Forecast object. Keep an
      // explicit, deterministic source identity so the Predictor result can
      // still pass lineage/export audits without inventing a model object.
      const sourceSeriesId = targetForecast?.id ?? `${workbook.id}:predictor:${sourceSheet}:${sourceRange}`;
      const periodLabelSource = predictorMode === 'time-series' && predictorPeriodLabelRange.trim()
        ? { periodLabelRange: predictorPeriodLabelRange.trim() }
        : predictorMode === 'regression' && regressionPeriodLabels.length
          ? { periodLabelRange: `${sourceSheet}!${selectedPeriodColumn}${(parseCellRange(sourceRange)?.startRow ?? 1) + 1}:${selectedPeriodColumn}${parseCellRange(sourceRange)?.endRow ?? 1}` }
          : {};
      const source = { workbookId: workbook.id, sheet: sourceSheet, range: sourceRange, seriesId: sourceSeriesId, ...periodLabelSource };
      const regressionDependent = predictorTableColumns.find((item) => item.column === selectedDependentColumn);
      if (executionMode === 'server') {
        const parsed = parseCellRange(sourceRange)!;
        const normalizedSourceRange = `${parsed.sheet}!${excelColumnName(parsed.startColumn)}${parsed.startRow}:${excelColumnName(parsed.endColumn)}${parsed.endRow}`;
        const sourceIdentityWithoutHash = { workbookId: workbook.id, workbookName: workbook.name, sheet: parsed.sheet, range: normalizedSourceRange };
        const sourceIdentity = { ...sourceIdentityWithoutHash, sourceHash: predictorSourceHash(session.sheetCells, sourceIdentityWithoutHash) };
        const periodRange = predictorMode === 'time-series' && predictorPeriodLabelRange.trim()
          ? predictorPeriodLabelRange.trim()
          : predictorMode === 'regression' && regressionPeriodLabels.length
            ? `${parsed.sheet}!${selectedPeriodColumn}${parsed.startRow + 1}:${selectedPeriodColumn}${parsed.endRow}`
            : '';
        const parsedPeriod = periodRange ? parseCellRange(periodRange) : null;
        const normalizedPeriodRange = parsedPeriod ? `${parsedPeriod.sheet}!${excelColumnName(parsedPeriod.startColumn)}${parsedPeriod.startRow}:${excelColumnName(parsedPeriod.endColumn)}${parsedPeriod.endRow}` : '';
        const period = parsedPeriod ? { kind: 'range' as const, sheet: parsedPeriod.sheet, range: normalizedPeriodRange, sourceHash: predictorPeriodSourceHash(session.sheetCells, { sheet: parsedPeriod.sheet, range: normalizedPeriodRange }) } : { kind: 'none' as const };
        const specification = predictorMethodSpecification();
        const computation = (predictorMode === 'regression'
          ? {
            mode: 'regression', source: sourceIdentity, hasHeader: true, periodColumn: selectedPeriodColumn || null,
            dependentColumn: selectedDependentColumn,
            predictorColumns: activeDriverColumns.map((column) => ({ column, id: column, name: predictorTableColumns.find((item) => item.column === column)!.header, forecast: specification })),
            includeIntercept: true, horizon: Number(predictorHorizon), confidenceLevel: Number(predictorConfidence), period,
          }
          : { mode: 'time-series', source: sourceIdentity, valueColumn: excelColumnName(parsed.startColumn), period, seriesId: sourceSeriesId, seriesName: predictorName.trim(), horizon: Number(predictorHorizon), confidenceLevel: Number(predictorConfidence), specification }) as Parameters<TaskApiClient['createPredictorTask']>[0]['computation'];
        const token = ++predictorRunTokenRef.current;
        predictorServerAbortRef.current?.abort();
        setPredictorResult(null);
        setPredictorResultOrigin(null);
        setPredictorExecutionError('');
        setPredictorUiStatus('running');
        setPredictorTab('Results');
        let task = predictorServerTaskRef.current;
        if (task && ['failed', 'cancelled'].includes(task.status)) task = await taskApi.retryTask(task.id);
        else task = await createPredictorServerTask({ computation, metadata: { kind: 'cbw-predictor', modelHash: currentModelHash } });
        if (token !== predictorRunTokenRef.current) { if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '预测配置已失效。' }).catch(() => undefined); return; }
        predictorServerTaskRef.current = task;
        setPredictorServerTask(task);
        const controller = new AbortController();
        predictorServerAbortRef.current = controller;
        const watched = await taskApi.watchTask(task.id, { signal: controller.signal, onTask: (next) => { if (token === predictorRunTokenRef.current) { predictorServerTaskRef.current = next; setPredictorServerTask(next); } } });
        if (token !== predictorRunTokenRef.current) return;
        predictorServerTaskRef.current = watched.task;
        setPredictorServerTask(watched.task);
        if (watched.task.status === 'cancelled') throw new Error('正式服务端预测已取消；未采用任何部分结果。');
        if (watched.task.status !== 'succeeded') throw new Error(watched.task.error?.message ?? '正式服务端预测未成功完成。');
        if (watched.task.completedTrials !== watched.task.requestedTrials || watched.task.errorCount !== 0 || watched.task.randomSeed !== 0) throw new Error('服务端预测任务工作单元或错误计数无效。');
        const record = await taskApi.getPredictorResult(watched.task.id);
        if (token !== predictorRunTokenRef.current) return;
        if (record.taskId !== watched.task.id || record.model.id !== workbook.id || record.model.version !== currentModelVersion || watched.task.model.id !== workbook.id || watched.task.model.version !== currentModelVersion) throw new Error('服务端 Predictor 任务或模型版本谱系不一致。');
        const metadataComputation = watched.task.metadata?.computation;
        if (!metadataComputation || typeof metadataComputation !== 'object') throw new Error('服务端 Predictor 请求指纹缺失。');
        const actualComputation = Object.fromEntries(Object.entries(metadataComputation as Record<string, unknown>).filter(([key]) => key !== 'apiVersion' && key !== 'kind'));
        if (JSON.stringify(actualComputation) !== JSON.stringify(computation)) throw new Error('服务端 Predictor 请求配置与当前界面不一致。');
        const audit = auditPredictorForCurrentWorkbook(record.result, workbook, session.sheetCells);
        if (!audit.result) throw new Error(audit.diagnostic || '服务端 Predictor 结果未通过当前工作簿审计。');
        setPredictorResult(audit.result);
        setPredictorResultOrigin('server');
        setPredictorUiStatus('completed');
        setChartType('Trend');
        notify('正式服务端 Predictor 任务已完成并通过来源审计。', 'success');
        return;
      }
      const result = predictorMode === 'regression'
        ? forecastMultipleLinearRegression({
          id: `${workbook.id}-predictor-regression-${Date.now()}`,
          name: predictorName.trim(),
          dependent: { id: regressionDependent!.column, name: regressionDependent!.header, values: regressionDependent!.values },
          predictors: activeDriverColumns.map((columnId) => {
            const item = predictorTableColumns.find((column) => column.column === columnId)!;
            return {
              id: item.column,
              name: item.header,
              values: item.values,
              method: predictorMethod,
              ...(predictorMethod === 'arima' ? { arimaOrder: { ...parseArimaOrder(predictorArimaOrder, predictorArimaIncludeConstant), ...(predictorArimaParameterMode === 'fixed' ? { parameters: fixedParameters } : {}) } } : {}),
               ...(predictorMethod === 'seasonal-arima' ? { seasonalArimaOrder: { ...supportedSeasonalArimaOrder(Number(predictorSeasonLength), { p: seasonalArimaP, d: seasonalArimaD, q: seasonalArimaQ, seasonalP: seasonalArimaSeasonalP, seasonalD: seasonalDifference, seasonalQ: seasonalMovingAverage }), includeConstant: predictorArimaIncludeConstant, ...(predictorArimaParameterMode === 'fixed' ? { parameters: fixedParameters } : {}) } } : {}),
              // Only seasonal methods consume seasonLength; passing it to a
              // non-seasonal method makes the engine validate an irrelevant
              // option and can reject short, otherwise valid series.
              // Automatic comparison may fall back to non-seasonal methods on
              // short GJB indicator series; only explicit seasonal methods
              // should pass the seasonal period into the engine validator.
              ...(['seasonal-naive', 'seasonal-arima', 'holt-winters-additive', 'holt-winters-multiplicative'].includes(predictorMethod) ? { seasonLength: Number(predictorSeasonLength) } : {}),
              ...(['moving-average', 'double-moving-average'].includes(predictorMethod) ? { movingWindow: Number(predictorMovingWindow) } : {}),
            };
          }),
          horizon: Number(predictorHorizon),
          confidenceLevel: Number(predictorConfidence),
          source: {
            ...source,
            ...(regressionPeriodLabels.length ? { periodLabels: regressionPeriodLabels } : {}),
          },
        })
        : forecastTimeSeries({
          id: `${workbook.id}-predictor-${Date.now()}`,
          name: predictorName.trim(),
          values: predictorValues,
          horizon: Number(predictorHorizon),
          method: predictorMethod,
          ...(predictorMethod === 'holt' && predictorHoltParameterMode === 'fixed' ? { holtParameters: { alpha: Number(predictorHoltAlpha), beta: Number(predictorHoltBeta) } } : {}),
          arimaOrder: predictorMethod === 'arima' ? { ...parseArimaOrder(predictorArimaOrder, predictorArimaIncludeConstant), ...(predictorArimaParameterMode === 'fixed' ? { parameters: fixedParameters } : {}) } : undefined,
           seasonalArimaOrder: predictorMethod === 'seasonal-arima' ? { ...supportedSeasonalArimaOrder(Number(predictorSeasonLength), { p: seasonalArimaP, d: seasonalArimaD, q: seasonalArimaQ, seasonalP: seasonalArimaSeasonalP, seasonalD: seasonalDifference, seasonalQ: seasonalMovingAverage }), includeConstant: predictorArimaIncludeConstant, ...(predictorArimaParameterMode === 'fixed' ? { parameters: fixedParameters } : {}) } : undefined,
          // Keep auto comparison usable for short series while preserving the
          // configured period for explicit seasonal methods.
          ...(['seasonal-naive', 'seasonal-arima', 'holt-winters-additive', 'holt-winters-multiplicative'].includes(predictorMethod) ? { seasonLength: Number(predictorSeasonLength) } : {}),
          confidenceLevel: Number(predictorConfidence),
          ...(['moving-average', 'double-moving-average'].includes(predictorMethod) ? { movingWindow: Number(predictorMovingWindow) } : {}),
          source: {
            ...source,
            ...(predictorPeriodLabels.length ? { periodLabels: predictorPeriodLabels } : {}),
          },
        });
      setPredictorResult(result);
      setPredictorResultOrigin('offline');
      setPredictorUiStatus('completed');
      setPredictorTab('Results');
      setChartType('Trend');
            notify(result.selectedMethod === 'multiple-linear-regression' ? '多元线性回归预测已完成。' : `时间序列预测已完成，采用${result.selectedMethod === 'seasonal-arima' ? '季节 ARIMA' : result.selectedMethod === 'linear-trend' ? '线性趋势' : result.selectedMethod === 'moving-average' ? '移动平均' : result.selectedMethod === 'double-moving-average' ? '双重移动平均' : result.selectedMethod === 'single-exponential' ? '单指数平滑' : result.selectedMethod === 'holt-winters-additive' ? 'Holt-Winters 加法' : result.selectedMethod === 'holt-winters-multiplicative' ? 'Holt-Winters 乘法' : result.selectedMethod === 'damped-trend' ? '阻尼趋势' : result.selectedMethod === 'seasonal-naive' ? '季节性朴素' : result.selectedMethod === 'holt' ? 'Holt 双指数' : result.selectedMethod === 'arima' ? 'ARIMA' : '朴素'}方法。`, 'success');
    } catch (error) {
      setPredictorResult(null);
      setPredictorResultOrigin(null);
      const message = error instanceof Error ? error.message : '时间序列预测失败。';
      setPredictorExecutionError(message);
      setPredictorUiStatus(message.includes('已取消') ? 'cancelled' : 'failed');
      predictorServerAbortRef.current = null;
      notify(message, message.includes('已取消') ? 'warning' : 'error');
    }
  };

  const optimizationRangeRows = decisions.map((item) => ({ item, range: optimizationRanges[item.id] ?? getOptimizationRange(item) }));
  const optimizationRangeErrors = optimizationRangeRows.map(({ item, range }) => {
    const lower = Number(range.lower);
    const upper = Number(range.upper);
    const hasStep = range.step.trim() !== '';
    const step = hasStep ? Number(range.step) : undefined;
    const hasInitialValue = range.initialValue.trim() !== '';
    const initialValue = hasInitialValue ? Number(range.initialValue) : undefined;
    if (!Number.isFinite(lower) || !Number.isFinite(upper)) return { id: item.id, message: '上下限必须是有限数值。' };
    if (lower > upper) return { id: item.id, message: '下限不能大于上限。' };
    if (!hasStep && optimizationAlgorithm !== 'deterministic-adaptive') return { id: item.id, message: '连续范围仅可使用确定性自适应搜索。' };
    if (hasStep && (!Number.isFinite(step) || step! <= 0)) return { id: item.id, message: '步长必须大于 0；留空表示连续范围。' };
    if (hasInitialValue && (!Number.isFinite(initialValue) || initialValue! < lower || initialValue! > upper)) return { id: item.id, message: '初始锚点必须是范围内的有限数值。' };
    if (hasInitialValue && hasStep) {
      const scale = Math.max(Math.abs(lower), Math.abs(upper), Math.abs(step!));
      const position = (initialValue! / scale - lower / scale) / (step! / scale);
      if (Math.abs(position - Math.round(position)) > 1e-9 * Math.max(1, Math.abs(position))) return { id: item.id, message: '初始锚点必须落在当前离散步长上。' };
    }
    return { id: item.id, message: '' };
  });
  const optimizationErrors = {
    name: optimizationName.trim() ? '' : '名称不能为空。',
    target: optimizationTargetId ? '' : '请选择目标预测。',
    additionalTarget: optimizationAdditionalTargetId && optimizationAdditionalTargetId === optimizationTargetId ? '第二目标不能与主目标相同。' : '',
    variables: decisions.length ? '' : '当前模型没有决策变量。',
    maximum: !Number.isSafeInteger(Number(optimizationMaxEvaluations)) || Number(optimizationMaxEvaluations) < 1 ? '最大评估次数必须是大于 0 的整数。' : '',
    targetValue: optimizationDirection === 'target' && !Number.isFinite(Number(optimizationTargetValue)) ? '目标值必须是有限数值。' : '',
    constraintForecast: optimizationConstraintEnabled && !optimizationConstraintForecastId ? '请选择约束预测。' : '',
    constraintValue: optimizationConstraintEnabled && !Number.isFinite(Number(optimizationConstraintValue)) ? '约束值必须是有限数值。' : '',
    constraintUpper: optimizationConstraintEnabled && optimizationConstraintOperator === 'between' && (!Number.isFinite(Number(optimizationConstraintUpper)) || Number(optimizationConstraintUpper) < Number(optimizationConstraintValue)) ? '区间上限不能小于下限。' : '',
  };

  const canRunOptimization = !Object.values(optimizationErrors).some(Boolean) && !optimizationRangeErrors.some((item) => item.message);
  const optimizationMaximumEvaluations = Number(optimizationMaxEvaluations);
  const optimizationResultContext: OptimizationResultContext = { sourceModelId: workbook.id, sourceModelName: workbook.name, modelHash: optimizationModelHash, engineVersion: ENGINE_VERSION, maximumEvaluations: optimizationMaximumEvaluations, algorithm: optimizationAlgorithm };

  useEffect(() => {
    if (!pendingOptimizationRestore || pendingOptimizationRestore.result.sourceModelId !== workbook.id || pendingOptimizationRestore.result.sourceModelName !== workbook.name) return;
    const restored = optimizationSnapshotUiConfig(pendingOptimizationRestore.result, decisions, forecasts);
    if (typeof restored === 'string') {
      setPendingOptimizationRestore(null);
      notify(`优化结果快照未恢复：${restored}`, 'warning');
      return;
    }
    if (!pendingOptimizationRestore.configurationApplied) {
      setOptimizationName(restored.name);
      setOptimizationTargetId(restored.targetId);
      setOptimizationDirection(restored.direction);
      setOptimizationTargetValue(restored.targetValue);
      setOptimizationAdditionalTargetId(restored.additionalTargetId);
      setOptimizationAdditionalDirection(restored.additionalDirection);
      setOptimizationAlgorithm(restored.algorithm);
      setOptimizationRanges(restored.ranges);
      setOptimizationMaxEvaluations(restored.maximumEvaluations);
      setOptimizationConstraintEnabled(restored.constraintEnabled);
      setOptimizationConstraintForecastId(restored.constraintForecastId);
      setOptimizationConstraintOperator(restored.constraintOperator);
      setOptimizationConstraintValue(restored.constraintValue);
      setOptimizationConstraintUpper(restored.constraintUpper);
      setPendingOptimizationRestore({ ...pendingOptimizationRestore, configurationApplied: true });
      return;
    }
    const configurationMatches = optimizationName === restored.name
      && optimizationTargetId === restored.targetId
      && optimizationDirection === restored.direction
      && optimizationTargetValue === restored.targetValue
      && optimizationAdditionalTargetId === restored.additionalTargetId
      && optimizationAdditionalDirection === restored.additionalDirection
      && optimizationAlgorithm === restored.algorithm
      && JSON.stringify(optimizationRanges) === JSON.stringify(restored.ranges)
      && optimizationMaxEvaluations === restored.maximumEvaluations
      && optimizationConstraintEnabled === restored.constraintEnabled
      && optimizationConstraintForecastId === restored.constraintForecastId
      && optimizationConstraintOperator === restored.constraintOperator
      && optimizationConstraintValue === restored.constraintValue
      && optimizationConstraintUpper === restored.constraintUpper;
    if (!configurationMatches) {
      setPendingOptimizationRestore(null);
      notify('优化结果快照未恢复：优化界面配置与快照定义不一致。', 'warning');
      return;
    }
    const audit = inspectOptimizationResult(pendingOptimizationRestore.result, 'completed', optimizationResultContext);
    if (audit.status !== 'completed' && audit.status !== 'no-feasible') {
      setPendingOptimizationRestore(null);
      notify(`优化结果快照未恢复：${audit.detail}`, 'warning');
      return;
    }
    // The configuration restore itself changes the signature. Mark it consumed before
    // committing the audited snapshot so only later user edits invalidate the result.
    previousOptimizationConfigurationSignature.current = optimizationConfigurationSignature;
    setOptimizationResult(structuredClone(pendingOptimizationRestore.result));
    setOptimizationResultSignature(optimizationConfigurationSignature);
    setOptimizationProgress(null);
    setOptimizationUiStatus('completed');
    setOptimizationError('');
    setPendingOptimizationRestore(null);
    notify(audit.status === 'completed' ? '已恢复自主优化结果快照。' : '已恢复无可行组合的自主优化审计快照。', audit.status === 'completed' ? 'success' : 'warning');
  }, [decisions, forecasts, optimizationAdditionalDirection, optimizationAdditionalTargetId, optimizationAlgorithm, optimizationConfigurationSignature, optimizationConstraintEnabled, optimizationConstraintForecastId, optimizationConstraintOperator, optimizationConstraintUpper, optimizationConstraintValue, optimizationDirection, optimizationMaxEvaluations, optimizationModelHash, optimizationName, optimizationRanges, optimizationResultContext, optimizationTargetId, optimizationTargetValue, pendingOptimizationRestore, workbook.id, workbook.name]);

  const runOptimization = async () => {
    if (!canRunOptimization) return;
    const progressChunk = 32;
    const token = optimizationRunTokenRef.current + 1;
    optimizationRunTokenRef.current = token;
    optimizationCancelRef.current = false;
    setOptimizationResult(null);
    setOptimizationResultSignature('');
    setOptimizationError('');
    setOptimizationProgress({ evaluated: 0, feasible: 0, phase: 'preparing', maximum: optimizationMaximumEvaluations, kind: executionMode === 'server' ? 'task-work-units' : 'actual-evaluations' });
    setOptimizationUiStatus('running');
    setOptTab('Results');
    try {
      const definition: AdaptiveOptimizationDefinition = {
        id: `${workbook.id}-optimization`,
        name: optimizationName.trim(),
        variables: optimizationRangeRows.map(({ item, range }) => ({
          id: item.id,
          name: item.name,
          range: {
            lower: Number(range.lower),
            upper: Number(range.upper),
            ...(range.step.trim() ? { step: Number(range.step) } : {}),
          },
          ...(range.initialValue.trim() ? { initialValue: Number(range.initialValue) } : {}),
        })),
        objective: {
          forecastId: optimizationTargetId,
          direction: optimizationDirection,
          ...(optimizationDirection === 'target' ? { targetValue: Number(optimizationTargetValue) } : {}),
        },
        ...(optimizationAdditionalTargetId && optimizationAdditionalTargetId !== optimizationTargetId ? {
          objectives: [
            { forecastId: optimizationTargetId, direction: optimizationDirection, ...(optimizationDirection === 'target' ? { targetValue: Number(optimizationTargetValue) } : {}) },
            { forecastId: optimizationAdditionalTargetId, direction: optimizationAdditionalDirection },
          ],
        } : {}),
        constraints: optimizationConstraintEnabled ? [{
          forecastId: optimizationConstraintForecastId,
          operator: optimizationConstraintOperator,
          value: Number(optimizationConstraintValue),
          ...(optimizationConstraintOperator === 'between' ? { upperValue: Number(optimizationConstraintUpper) } : {}),
        }] : [],
      };
      if (executionMode === 'server') {
        const existingTask = optimizationServerTaskRef.current;
        const submitted = existingTask && ['failed', 'cancelled'].includes(existingTask.status)
          ? await taskApi.retryTask(existingTask.id)
          : await createOptimizationServerTask({ algorithm: optimizationAlgorithm, maximumEvaluations: optimizationMaximumEvaluations, definition, metadata: { kind: 'cbw-open-model-optimization', modelHash: optimizationModelHash } });
        if (token !== optimizationRunTokenRef.current) {
          if (['queued', 'running', 'paused'].includes(submitted.status)) void taskApi.cancelTask(submitted.id, { reason: '优化任务已被新的上下文取代。' }).catch(() => undefined);
          return;
        }
        optimizationServerTaskRef.current = submitted;
        setOptimizationServerTask(submitted);
        setOptimizationProgress({ evaluated: submitted.completedTrials, feasible: 0, phase: 'preparing', maximum: submitted.requestedTrials, kind: 'task-work-units' });
        const controller = new AbortController();
        optimizationServerAbortRef.current?.abort();
        optimizationServerAbortRef.current = controller;
        const watched = await taskApi.watchTask(submitted.id, { signal: controller.signal, onTask: (task) => {
          if (token !== optimizationRunTokenRef.current) return;
          optimizationServerTaskRef.current = task;
          setOptimizationServerTask(task);
          setOptimizationProgress({ evaluated: task.completedTrials, feasible: 0, phase: 'preparing', maximum: task.requestedTrials, kind: 'task-work-units' });
        } });
        if (token !== optimizationRunTokenRef.current) return;
        optimizationServerTaskRef.current = watched.task;
        setOptimizationServerTask(watched.task);
        if (watched.task.status === 'cancelled') throw new Error('正式服务端优化已取消；未采用部分评估、best 或 Pareto 前沿。');
        if (watched.task.status === 'failed') throw new Error(watched.task.error?.message ?? '正式服务端优化任务失败。');
        if (watched.task.status !== 'succeeded') throw new Error('正式服务端优化任务未进入成功终态。');
        if (watched.task.completedTrials !== watched.task.requestedTrials || watched.task.errorCount !== 0 || watched.task.randomSeed !== 0) throw new Error('正式服务端优化任务的完成、错误或随机种子计数无效。');
        const record = await taskApi.getOptimizationResult(watched.task.id);
        if (token !== optimizationRunTokenRef.current) return;
        const result = record.result;
        const lineageInvalid = record.computationKind !== 'optimization'
          || record.taskId !== watched.task.id
          || record.model.id !== watched.task.model.id
          || record.model.version !== watched.task.model.version
          || watched.task.model.id !== workbook.id
          || watched.task.model.version !== currentModelVersion
          || result.sourceModelId !== workbook.id
          || result.sourceModelName !== workbook.name
          || result.modelHash !== optimizationModelHash
          || result.engineVersion !== ENGINE_VERSION
          || result.configuration.algorithm !== optimizationAlgorithm
          || result.configuration.maximumEvaluations !== optimizationMaximumEvaluations
          || JSON.stringify(result.definition) !== JSON.stringify(definition);
        const audit = lineageInvalid
          ? { status: 'invalid' as const, label: '优化结果来源不一致', detail: '服务端优化结果的任务、模型、定义或配置与当前运行不一致。' }
          : inspectOptimizationResult(result, 'completed', optimizationResultContext);
        if (audit.status !== 'completed' && audit.status !== 'no-feasible') throw new Error(audit.detail);
        setOptimizationProgress({ evaluated: result.evaluatedCombinations, feasible: result.feasibleCombinations, phase: result.evaluations[result.evaluations.length - 1]?.phase ?? 'preparing', maximum: result.configuration.maximumEvaluations, kind: 'actual-evaluations' });
        setOptimizationResult(result);
        setOptimizationResultSignature(optimizationConfigurationSignature);
        setOptimizationUiStatus('completed');
        notify(audit.detail, audit.status === 'no-feasible' ? 'warning' : 'success');
        return;
      }
      const result = await analyzeOptimizationAsync(definition, (values) => {
        const runtime = buildRuntimeModel(workbook, cells, session.assumptionDistributions, values);
        const sampled = Object.fromEntries(runtime.assumptions.map((item) => [item.id, expectedDistributionValue(item.distribution)]));
        return runtime.evaluate(sampled);
      }, {
        algorithm: optimizationAlgorithm,
        maximumEvaluations: optimizationMaximumEvaluations,
        yieldEvery: progressChunk,
        shouldCancel: () => optimizationCancelRef.current || token !== optimizationRunTokenRef.current,
        onAsyncProgress: (progress: OptimizationAsyncProgress) => {
          if (token !== optimizationRunTokenRef.current || optimizationCancelRef.current) return;
          const isChunkBoundary = progress.evaluatedCount % progressChunk === 0;
          const isDeclaredBoundary = progress.evaluatedCount >= Math.min(progress.maximumEvaluations, progress.totalCombinations);
          if (!isChunkBoundary && !isDeclaredBoundary) return;
          setOptimizationProgress({
            evaluated: progress.evaluatedCount,
            feasible: progress.feasibleCount,
            phase: progress.phase && progress.phase !== 'unknown' ? progress.phase : 'preparing',
            maximum: progress.maximumEvaluations,
          });
        },
        lineage: { sourceModelId: workbook.id, sourceModelName: workbook.name, modelHash: optimizationModelHash, engineVersion: ENGINE_VERSION },
      });
      if (token !== optimizationRunTokenRef.current) return;
      setOptimizationProgress({
        evaluated: result.evaluatedCombinations,
        feasible: result.feasibleCombinations,
        phase: result.evaluations[result.evaluations.length - 1]?.phase ?? 'preparing',
        maximum: result.configuration.maximumEvaluations,
      });
      const terminalStatus: OptimizationUiStatus = result.terminationReason === 'cancelled' ? 'cancelled' : 'completed';
      const audit = inspectOptimizationResult(result, terminalStatus, optimizationResultContext);
      if (audit.status === 'invalid') {
        setOptimizationResult(null);
        setOptimizationResultSignature('');
        setOptimizationProgress(null);
        setOptimizationError(audit.detail);
        setOptimizationUiStatus('error');
        notify(audit.detail, 'error');
        return;
      }
      setOptimizationResult(result);
      setOptimizationResultSignature(optimizationConfigurationSignature);
      setOptimizationUiStatus(terminalStatus);
      notify(audit.detail, terminalStatus === 'cancelled' || !result.best ? 'warning' : 'success');
    } catch (error) {
      if (token !== optimizationRunTokenRef.current) return;
      setOptimizationResult(null);
      setOptimizationResultSignature('');
      setOptimizationProgress(null);
      const message = error instanceof Error ? error.message : '优化计算失败。';
      setOptimizationError(message);
      setOptimizationUiStatus('error');
      notify(message, 'error');
    }
  };

  const cancelOptimization = (closeDialog = false) => {
    optimizationCancelRef.current = true;
    if (executionMode === 'server') {
      const task = optimizationServerTaskRef.current;
      const active = optimizationUiStatus === 'running' || Boolean(task && ['queued', 'running', 'paused'].includes(task.status));
      if (active) {
        optimizationRunTokenRef.current += 1;
        optimizationServerAbortRef.current?.abort();
        optimizationServerAbortRef.current = null;
        setOptimizationResult(null);
        setOptimizationResultSignature('');
        setOptimizationProgress(null);
        setOptimizationUiStatus('cancelled');
        setOptimizationError('正式服务端优化取消请求已发出；不采用任何迟到或部分结果。');
      }
      if (active && task && ['queued', 'running', 'paused'].includes(task.status)) {
        void taskApi.cancelTask(task.id, { reason: closeDialog ? '优化对话框已关闭。' : '用户取消正式服务端优化任务。' }).then((cancelled) => {
          if (optimizationServerTaskRef.current?.id !== task.id) return;
          optimizationServerTaskRef.current = cancelled;
          setOptimizationServerTask(cancelled);
        }).catch((error) => {
          if (optimizationServerTaskRef.current?.id !== task.id) return;
          optimizationServerTaskRef.current = null;
          setOptimizationServerTask(null);
          setOptimizationUiStatus('error');
          setOptimizationError(error instanceof Error ? error.message : '取消正式服务端优化失败；当前运行已失效。');
        });
      }
      if (closeDialog) setDialog(null);
      return;
    }
    if (optimizationUiStatus === 'running') {
      setOptimizationError('');
      setOptimizationUiStatus('cancelled');
      setOptTab('Results');
      if (!closeDialog) notify('已请求在候选边界取消；正在保留本次运行的评估审计。', 'warning');
    }
    if (closeDialog) setDialog(null);
  };

  const footer = (onApply: () => unknown, valid = true, defaults?: () => void) => (
    <>
      {defaults && <Button variant="ghost" onClick={defaults}>默认值</Button>}
      <span className="footer-spacer" />
      <Button onClick={() => setDialog(null)}>取消</Button>
      <Button onClick={onApply} disabled={!valid}>应用</Button>
      <Button variant="primary" disabled={!valid} onClick={() => { if (onApply() !== false) setDialog(null); }}>确定</Button>
    </>
  );

  const renderDialog = () => {
    if (!dialog) return null;
    if (dialog === 'welcome') {
      return (
        <Modal title="水晶球网页版" subtitle="选择项目或业务模型开始建模" icon={<Sparkles size={20} />} onClose={() => setDialog(null)} size="large">
          <Welcome workbooks={availableWorkbooks} selected={workbookId} onOpen={(id) => { switchWorkbook(id); setDialog(null); }} onImport={importOpenModelFile} onImportXlsx={importStandardXlsxFile} onInspectOracle={inspectOracleWorkbookFile} onMigrate={() => setDialog('visible-migration')} onHelp={() => setDialog('help')} />
        </Modal>
      );
    }
    if (dialog === 'visible-migration') {
      const back = () => setDialog('welcome');
      return <Modal title="旧工作簿迁移" subtitle="可见公式预检与开放模型转换" icon={<FileDown size={20} />} size="large" onClose={back}>
        <MigrationWizard onBack={back} />
      </Modal>;
    }
    if (dialog === 'oracle-import') {
      return (
        <Modal title="Oracle 工作簿兼容报告" subtitle={oracleFileName} icon={<FileDown size={20} />} onClose={() => setDialog('welcome')} size="large" footer={<><Button onClick={() => setDialog('welcome')}>返回项目入口</Button><span className="footer-spacer" /><Button variant="primary" disabled>语义映射需确认</Button></>}>
          {!oracleReport ? <EmptyState icon={<FileDown size={28} />} title="尚无识别报告" text="请从项目入口选择 .xlsx 或 .xlsm 文件。" /> : <div className="compatibility-report" data-oracle-compatibility-status="blocked" data-oracle-private-payload-read="false" data-oracle-macros-executed="false" data-oracle-workbook-written="false">
            <div className="compatibility-summary"><div><span>识别结果</span><strong>{oracleReport.recognized ? '已识别 Crystal Ball 数据' : '普通 Excel 工作簿'}</strong>{oracleReport.recognized && <small className="compatibility-summary-note">只读识别，不等同兼容通过</small>}</div><div><span>可信度</span><strong>{oracleReport.confidence === 'high' ? '高' : oracleReport.confidence === 'medium' ? '中' : '无'}</strong></div><div><span>对象引用</span><strong>{oracleReport.objectReferences.length}</strong></div><div><span>私有数据块</span><strong>{oracleReport.dataBlocks.length}</strong></div><div><span>文件类型</span><strong>{oracleReport.sourceType.toUpperCase()}</strong></div><div><span>VBA</span><strong>{oracleReport.hasVbaProject ? '包含但不执行' : '无（不执行）'}</strong></div><div><span>版本适配器</span><strong>{oracleReport.adapter.label}</strong></div><div><span>映射候选</span><strong>{oracleReport.semanticMappings.length}</strong></div></div>
            <section className="oracle-evidence-gate" aria-label="Oracle 兼容证据门禁" data-oracle-chart-bins-golden="missing" data-oracle-svg-golden="missing">
              <div className="section-heading"><div><span className="eyebrow">兼容结论 / 证据门禁</span><h3>当前状态与安全边界</h3></div><ResultBadge label="阻塞：未形成 Oracle 通过结论" /></div>
              {!oracleReport.recognized && <div className="notice notice--danger" role="alert"><Info size={16} /><span>未识别到 Crystal Ball 私有元数据，无法建立兼容结论。</span></div>}
              {oracleReport.adapter.status === 'unsupported' && <div className="notice notice--danger" role="alert"><Info size={16} /><span>版本未知或不在兼容矩阵，兼容结论阻塞；当前不生成可执行对象。</span></div>}
              <div className="notice notice--danger" role="status"><Info size={16} /><span>Oracle Chart Bins 逐箱数据与 SVG/快照黄金证据尚未提供；当前产品分箱和 SVG 仅代表自主结果，不得标记为 Oracle 通过。</span></div>
              <div className="notice notice--neutral" role="note"><Info size={16} /><span>CB_DATA_ 与 CB_* 仅用于只读结构和可见单元格识别；不执行 VBA，不写回 CB_DATA_ 或其他 Oracle 私有格式，也不生成可执行 Oracle 对象。</span></div>
            </section>
            <section><div className="section-heading"><div><span className="eyebrow">格式信息</span><h3>版本与数据载荷</h3></div><ResultBadge label="只读识别" /></div><dl className="compatibility-details"><dt>隐藏数据页</dt><dd>{oracleReport.hiddenDataSheet ?? '未发现'}</dd><dt>版本</dt><dd>{oracleReport.versions.join('、') || '未识别'}</dd><dt>适配器状态</dt><dd>{oracleAdapterStatusLabels[oracleReport.adapter.status]} · {oracleReport.adapter.family}</dd><dt>载荷前缀</dt><dd>{[...new Set(oracleReport.dataBlocks.map((block) => block.prefix))].slice(0, 4).join('、') || '无'}</dd><dt>相关性引用</dt><dd>{oracleReport.correlationReferences.length}</dd><dt>映射可信度</dt><dd>高 {oracleReport.mappingCoverage.high} · 中 {oracleReport.mappingCoverage.medium} · 待确认 {oracleReport.mappingCoverage.unknown}</dd></dl></section>
            {oracleReport.semanticMappings.length > 0 && <section><div className="section-heading"><div><span className="eyebrow">只读语义候选</span><h3>对象、分布候选与可见单元格依据</h3></div><ResultBadge label="需人工确认" /></div><div className="compatibility-table compatibility-table--mapping"><div><strong>对象标识</strong><strong>类型候选</strong><strong>分布候选</strong><strong>参数与来源</strong><strong>证据 / 诊断</strong><strong>人工确认</strong></div>{oracleReport.semanticMappings.slice(0, 12).map((item) => { const candidate = item.distributionCandidate; const parameterSource = Object.entries(candidate.parameterCells).map(([name, cell]) => { const value = candidate.parameters?.[name]; return `${name}${value === undefined ? '' : `=${value}`} · ${cell}`; }).join('；') || '无可见参数来源'; const candidateEvidence = candidate.evidence.join('；') || '无可见依据'; return <div key={item.objectName}><code>{item.objectName}</code><span>{oracleMappingKindLabels[item.kind]}</span><span className={cx('oracle-distribution-candidate', candidate.status === 'unresolved' && 'is-unresolved')}><b>{candidate.status === 'resolved' ? '已解析' : '未解析'}</b><small>{candidate.distributionType ? oracleDistributionTypeLabels[candidate.distributionType] : '分布类型待确认'}</small><small>{candidate.visibleDistributionText ? `可见文本：${candidate.visibleDistributionText}` : '可见文本：未发现'}</small></span><span className="oracle-parameter-source">{parameterSource}</span><span className={cx('oracle-evidence', candidate.status === 'unresolved' && 'is-diagnostic')}><small>{candidateEvidence}</small>{candidate.diagnostic && <small>诊断：{candidate.diagnostic}</small>}</span><span className="oracle-manual-confirmation">必须人工确认</span></div>; })}</div></section>}
            {oracleReport.correlationReferences.length > 0 && <section><span className="eyebrow">相关性引用</span><div className="compatibility-table compatibility-table--correlation"><div><strong>引用标识</strong><strong>目标单元格</strong></div>{oracleReport.correlationReferences.slice(0, 12).map((item) => <div key={item.name}><code>{item.name}</code><span>{item.target}</span></div>)}</div></section>}
            {oracleReport.warnings.map((warning) => <div className="notice notice--warning" key={warning}><Info size={16} /><span>{warning}</span></div>)}
            {oracleReport.recognized && <div className="notice notice--info"><Info size={16} /><span>当前报告包含版本适配器和只读语义候选；任何对象进入开放模型前仍需人工确认。</span></div>}
          </div>}
        </Modal>
      );
    }
    if (dialog === 'gallery') {
      const filtered = distributionCatalog.filter((item) => {
        const inCategory = galleryCategory === 'All' || (galleryCategory === 'Favorites' ? favorites.includes(item.id) : item.group === 'Basic');
        return inCategory && `${item.name} ${item.zh}`.toLowerCase().includes(gallerySearch.toLowerCase());
      });
      const selected = distributionCatalog.find((item) => item.id === distributionId) ?? distributionCatalog[0];
      return (
         <Modal title="分布库" subtitle={`为 ${activeSheet}!${selectedAddress} 选择概率分布`} icon={<Sparkles size={20} />} onClose={() => setDialog(null)} size="large" footer={<><Button onClick={() => { const column = selectedAddress.replace(/\d+$/, ''); const startRow = Number(selectedAddress.match(/\d+$/)?.[0] ?? 1); setFitRange(`${activeSheet}!${selectedAddress}:${column}${Math.max(startRow + 19, 24)}`); setFitTab('Data'); setFitPreviewReady(false); setDialog('distribution-fit'); }}><Activity size={14} /> 拟合…</Button><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>取消</Button><Button variant="primary" onClick={() => setDialog('assumption')}>继续</Button></>}>
          <div className="gallery-layout">
            <aside className="gallery-sidebar">
              <Tabs items={['Basic', 'All', 'Favorites']} value={galleryCategory} onChange={setGalleryCategory} label="分布分类" />
              <label className="search-box"><Search size={15} /><input value={gallerySearch} onChange={(event) => setGallerySearch(event.target.value)} placeholder="搜索概率分布" aria-label="搜索分布" /></label>
              <div className="distribution-grid">
                {filtered.map((item) => (
                  <button key={item.id} className={cx('distribution-card', distributionId === item.id && 'is-selected')} onClick={() => setDistributionId(item.id)}>
                    <DistributionCurve type={item.id} />
                    <strong>{item.name}</strong><span>{item.zh}</span>
                  </button>
                ))}
              </div>
            </aside>
            <section className="gallery-detail">
              <div className="section-heading"><div><span className="eyebrow">已选分布</span><h3>{selected.name}</h3></div><IconButton label={favorites.includes(selected.id) ? '从收藏移除' : '添加到收藏'} active={favorites.includes(selected.id)} onClick={() => setFavorites((current) => current.includes(selected.id) ? current.filter((id) => id !== selected.id) : [...current, selected.id])}><Sparkles size={17} /></IconButton></div>
              <DistributionCurve type={selected.id} large />
              <p className="detail-copy">{selected.description}</p>
              <div className="parameter-list"><strong>参数</strong>{selected.params.map((param, index) => <div key={param}><span>{param}</span><code>{(assumptionParams[selected.id] ?? distributionDefaults[selected.id] ?? [])[index] ?? '—'}</code></div>)}</div>
              <div className="notice notice--info"><Info size={16} /><span>保存假设后，该概率分布将用于下一次蒙特卡洛计算。</span></div>
            </section>
          </div>
        </Modal>
      );
    }
    if (dialog === 'distribution-fit') {
      const selectedFitResult = eligibleFitResults.find((result) => result.id === fitResultId) ?? bestFit;
      const selectedFitDistribution = distributionCatalog.find((item) => item.id === selectedFitResult?.id) ?? distributionCatalog[0];
      const fitResultDiagnostic = selectedBatchFit?.diagnostics.join('；') || (!selectedFitValues.length ? '当前序列没有可用于拟合的有限数值。' : selectedFitValues.length < 3 ? '分布拟合至少需要 3 个有限数值。' : '当前序列未产生候选分布。请选择其他序列或检查数据。');
      const canContinueFit = fitTab === 'Data'
         ? !fitRangeError && !fitDataError
         : fitTab === 'Candidates'
           ? !fitTrialsError && fitCandidates.length > 0
           : fitTab === 'Options'
             ? !fitBinCountError && !fitTrialsError && fitCandidates.length > 0
             : true;
      return (
        <Modal
          title="分布拟合"
          subtitle={`${fitRange || '尚未选择数据'} · 统计拟合`}
          icon={<Activity size={20} />}
          onClose={() => { invalidateDistributionFittingExecution('分布拟合对话框已关闭。'); setDialog(null); }}
          size="large"
          footer={<>
            <Button onClick={() => setDialog('gallery')}><ChevronLeft size={14} /> 返回分布库</Button>
            <span className="footer-spacer" />
            <Button disabled={fitTabIndex <= 0} onClick={() => setFitTab(fitTabs[Math.max(0, fitTabIndex - 1)])}>上一步</Button>
            {fitTabIndex < fitTabs.length - 2 && <Button variant="primary" disabled={!canContinueFit} onClick={() => setFitTab(fitTabs[fitTabIndex + 1])}>下一步 <ChevronRight size={14} /></Button>}
            {executionMode === 'server' && fitExecutionStatus === 'running' && <Button onClick={cancelDistributionFitting}>取消拟合</Button>}
            {fitTab === 'Options' && <Button variant="primary" disabled={!canContinueFit || fitExecutionStatus === 'running' || fitExecutionStatus === 'cancelling'} onClick={() => { void generateDistributionFit(); }}><ChartNoAxesCombined size={14} /> {fitExecutionStatus === 'running' ? '拟合中…' : fitExecutionStatus === 'cancelling' ? '正在取消…' : fitExecutionStatus === 'failed' && fitServerTask ? '重试拟合' : '开始拟合'}</Button>}
            {fitTab === 'Results' && <Button variant="primary" disabled={!fitResultsMatchCurrentInput || !selectedBatchFit?.results.length || !bestFit} onClick={applyBestFit}><Check size={14} /> 采用排名第一</Button>}
          </>}
        >
          <div className="fit-layout" data-execution-mode={executionMode} data-task-source={executionMode === 'server' ? 'formal-server-task' : 'explicit-offline'} data-task-id={fitServerTask?.id ?? ''} data-task-status={fitServerTask?.status ?? fitExecutionStatus} data-completed-series={fitServerTask?.completedTrials ?? 0} data-total-series={fitServerTask?.requestedTrials ?? fitSeries.length} data-source-hash={fitSource.sourceHash}>
            <aside className="fit-steps" role="tablist" aria-label="分布拟合步骤">
              {fitTabs.map((item, index) => <button key={item} type="button" id={`fit-${item.toLowerCase()}-tab`} role="tab" aria-controls="fit-panel" aria-selected={fitTab === item} tabIndex={fitTab === item ? 0 : -1} disabled={item === 'Results' && !fitPreviewReady} className={fitTab === item ? 'is-active' : ''} onClick={() => setFitTab(item)} onKeyDown={(event) => navigateTabList(event, index, fitTabs, setFitTab)}><span>{index + 1}</span><div><strong>{fitTabLabels[item]}</strong><small>{item === 'Data' ? '选择工作表区域' : item === 'Candidates' ? '设置比较范围' : item === 'Options' ? '选择排序方法' : '查看拟合结果'}</small></div></button>)}
            </aside>
            <section className="fit-page" id="fit-panel" role="tabpanel" aria-labelledby={`fit-${fitTab.toLowerCase()}-tab`} tabIndex={0}>
              {fitTab === 'Data' && <>
                <div className="section-heading"><div><span className="eyebrow">步骤 1</span><h3>选择数据源</h3></div><span className="fit-sample-count">已识别 {fitSeries.length} 个独立序列</span></div>
                <div className="form-grid form-grid--2"><Field label="工作表数据区域" error={fitRangeError || fitDataError} hint="读取当前模型区域中的数值"><input value={fitRange} onChange={(event) => { setFitRange(event.target.value); setFitPreviewReady(false); }} /></Field><Field label="数据排列"><select value={fitOrientation} onChange={(event) => setFitOrientation(event.target.value)}><option>列</option><option>行</option></select></Field></div>
                <label className="check-row"><input type="checkbox" checked={fitHasHeader} onChange={(event) => setFitHasHeader(event.target.checked)} /> 数据区域包含标题</label>
                <div className="fit-data-preview"><div className="fit-data-preview__heading"><strong>独立序列预览</strong><span>{fitOrientation === '列' ? '按列读取' : '按行读取'} · {fitHasHeader ? '首项作为标题' : '无标题'}</span></div><div className="fit-values">{fitSeries.map((series) => <span key={series.id}><i>{series.source?.range}</i>{series.name} · {series.values?.length ?? 0} 个有限数值</span>)}</div></div>
              </>}
              {fitTab === 'Candidates' && <>
                <div className="section-heading"><div><span className="eyebrow">步骤 2</span><h3>选择候选分布</h3></div><span className="fit-sample-count">已选择 {fitCandidates.length} 个</span></div>
                <div className="fit-candidate-actions"><Button variant="ghost" onClick={() => setFitCandidates([...supportedFitIds])}>全选</Button><Button variant="ghost" onClick={() => setFitCandidates([])}>清除</Button></div>
                <div className="fit-candidates">{distributionCatalog.filter((item) => supportedFitIds.includes(item.id as SupportedFitDistribution)).map((item) => <label key={item.id} className={fitCandidates.includes(item.id) ? 'is-selected' : ''}><input type="checkbox" checked={fitCandidates.includes(item.id)} onChange={(event) => { setFitCandidates((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id)); setFitPreviewReady(false); }} /><DistributionCurve type={item.id} /><span><strong>{item.name}</strong><small>{item.params.length} 个参数 · 统计拟合</small></span></label>)}</div>
                {fitCandidates.includes('binomial') && <>
                  <Field label="二项分布每组试验次数"><input type="number" min="1" max="100000" step="1" value={fitBinomialTrials}
                    onChange={event => { setFitBinomialTrials(event.target.value); setFitPreviewReady(false); }} /></Field>
                  <small>所有序列共用同一试验次数。每个观测值为该组成功次数，仅估计成功概率。</small>
                  {fitTrialsError && fitTrialsError !== designError && <p className="field__error" role="alert">{fitTrialsError}</p>}
                </>}
                {hypergeometric && <>
                  <div className="form-grid form-grid--2">
                    <Field label="超几何总体数量"><input type="number" min="2" max="99999" step="1" value={fitPopulation}
                      onChange={event => { setFitPopulation(event.target.value); setFitPreviewReady(false); }} /></Field>
                    <Field label="超几何每组抽取次数"><input type="number" min="1" step="1" value={fitDraws}
                      onChange={event => { setFitDraws(event.target.value); setFitPreviewReady(false); }} /></Field>
                  </div>
                  <small>每组从相同组成的总体中不放回抽取，观测值为成功个数。仅估计总体成功个数。</small>
                  {designError && <p className="field__error" role="alert">{designError}</p>}
                </>}
                {fitCandidates.length === 0 && <p className="field__error" role="alert">至少选择一个候选分布。</p>}
              </>}
              {fitTab === 'Options' && <>
                <div className="section-heading"><div><span className="eyebrow">步骤 3</span><h3>设置拟合排序</h3></div><ResultBadge label="拟合设置" /></div>
                <div className="form-grid form-grid--2"><Field label="排序检验"><select value={fitMetric} onChange={(event) => { setFitMetric(event.target.value); setFitPreviewReady(false); }}><option>柯尔莫哥洛夫-斯米尔诺夫</option></select></Field><Field label="检验置信水平"><select value={fitConfidence} onChange={(event) => { setFitConfidence(event.target.value); setFitPreviewReady(false); }}><option value="0.9">90%</option><option value="0.95">95%</option><option value="0.99">99%</option></select></Field><Field label="参数处理"><select value={fitParameterMode} onChange={(event) => setFitParameterMode(event.target.value)}><option>自动估计</option></select></Field><Field label="直方图分箱数" error={fitBinCountError}><input type="number" min="5" max="50" step="1" value={fitBinCount} onChange={(event) => { setFitBinCount(event.target.value); setFitPreviewReady(false); }} /></Field></div>
                <label className="toggle-row"><span><strong>排除极端值</strong><small>使用四分位距规则过滤异常值</small></span><input type="checkbox" checked={fitExcludeOutliers} onChange={(event) => setFitExcludeOutliers(event.target.checked)} /></label>
                <div className="fit-method-summary"><div><span>排序标准</span><strong>{fitMetric}</strong></div><div><span>候选分布</span><strong>{fitCandidates.length}</strong></div><div><span>参数方式</span><strong>{fitParameterMode}</strong></div><div><span>异常值</span><strong>{fitExcludeOutliers ? '排除' : '保留'}</strong></div></div>
                <div className="notice notice--info"><Info size={16} /><span>{executionMode === 'server' ? '正式模式仅提交当前版本化工作簿的区域身份、来源哈希和拟合配置；不上传数值或浏览器拟合结果，也不会回退本地或 Oracle 计算。' : '拟合将估计每个候选分布的参数，并按 K-S 统计量从小到大排序。'}</span></div>
                {executionMode === 'server' && <div className="notice notice--neutral" role={fitExecutionStatus === 'failed' ? 'alert' : 'status'} data-execution-mode="server" data-task-source="formal-server-task" data-task-id={fitServerTask?.id ?? ''} data-task-status={fitServerTask?.status ?? fitExecutionStatus} data-completed-series={fitServerTask?.completedTrials ?? 0} data-total-series={fitServerTask?.requestedTrials ?? fitSeries.length} data-source-hash={fitSource.sourceHash}><Info size={16} /><span>{fitExecutionStatus === 'running' ? `正式服务端已完成 ${fitServerTask?.completedTrials ?? 0} / ${fitServerTask?.requestedTrials ?? fitSeries.length} 个序列；成功前不显示排名或预览。` : fitExecutionStatus === 'cancelling' ? fitExecutionError : fitExecutionStatus === 'failed' ? fitExecutionError : '等待提交正式服务端分布拟合任务。'}</span></div>}
              </>}
              {fitTab === 'Results' && (fitResultsMatchCurrentInput ? <>
                <div className="section-heading"><div><span className="eyebrow">步骤 4</span><h3>拟合结果</h3></div><ResultBadge label="统计拟合结果" /></div>
                <Field label="拟合序列"><select value={selectedBatchFit?.id ?? ''} onChange={(event) => selectFitSeries(event.target.value)}>{fitBatchResults.map((series) => <option key={series.id} value={series.id}>{series.name} · {series.finiteCount} 个有限数值{series.results.length ? ` · ${series.results.length} 个候选结果` : ' · 不可拟合'}</option>)}</select></Field>
                {selectedBatchFit && <div className="notice notice--neutral"><Info size={16} /><span>来源：{selectedBatchFit.source?.range ?? '未提供范围'} · 原始数值 {selectedBatchFit.sourceCount} 个 · 有限数值 {selectedBatchFit.finiteCount} 个。</span></div>}
                {selectedBatchFit?.diagnostics.length ? <div className="notice notice--warning"><Info size={16} /><span>{selectedBatchFit.diagnostics.join('；')}</span></div> : null}
                {selectedBatchFit?.results.length ? <><div className="fit-results"><div className="fit-ranking"><div className="fit-ranking__header"><span>排名</span><span>分布</span><span>K-S 统计量</span></div>{eligibleFitResults.map((result, index) => { const item = distributionCatalog.find((distribution) => distribution.id === result.id); return <button key={result.id} className={selectedFitDistribution.id === result.id ? 'is-active' : ''} onClick={() => setFitResultId(result.id)}><b>{index + 1}</b><span><strong>{item?.name}</strong><small>{fitMetric} · {result.acceptedAtConfidence ? '通过' : '未通过'}</small></span><code>{result.statistic.toFixed(4)}</code></button>; })}</div><div className="fit-preview"><div className="fit-preview__heading"><div><span className="eyebrow">曲线与样本</span><h4>{selectedFitDistribution.name}</h4></div><span>{selectedFitResult?.sampleCount ?? selectedFitValues.length} 个有效数值</span></div><FitPreview type={selectedFitDistribution.id} values={selectedFitValues} fitResult={selectedFitResult} requestedBins={Number(fitBinCount)} /><dl><dt>K-S 统计量</dt><dd>{selectedFitResult?.statistic.toFixed(4)}</dd><dt>拟合质量</dt><dd>{selectedFitResult ? `${(selectedFitResult.quality * 100).toFixed(1)}%` : '—'}</dd><dt>K-S 近似 p 值</dt><dd>{selectedFitResult?.pValue.toFixed(4)}</dd><dt>K-S 临界值</dt><dd>{selectedFitResult?.criticalValue.toFixed(4)}</dd><dt>检验结果</dt><dd>{selectedFitResult?.id === 'binomial' || selectedFitResult?.id === 'negative-binomial' || selectedFitResult?.id === 'geometric' || selectedFitResult?.id === 'hypergeometric' ? '离散检验未校准，仅作排序参考' : selectedFitResult ? `${Number(selectedFitResult.confidenceLevel * 100).toFixed(0)}% 置信水平 · ${selectedFitResult.acceptedAtConfidence ? '未拒绝' : '拒绝'}` : '—'}</dd><dt>排除数值</dt><dd>{selectedFitResult?.excludedCount ?? 0}</dd><dt>均方根误差</dt><dd>{selectedFitResult?.rootMeanSquaredError.toFixed(4)}</dd></dl><FitParameterIntervals distribution={selectedFitDistribution} result={selectedFitResult} /></div></div><div className="notice notice--info"><Info size={16} /><span>采用排名第一会保存当前所选序列的排名第一分布及其估计参数。</span></div></> : <EmptyState icon={<Activity size={29} />} title="当前序列不可拟合" text={fitResultDiagnostic} />}
              </> : <EmptyState icon={<Activity size={29} />} title="尚未生成拟合结果" text="完成数据、候选分布和排序设置后开始统计拟合；修改数据源或拟合设置后需重新执行。" />)}
            </section>
          </div>
        </Modal>
      );
    }
    if (dialog === 'assumption') {
      const selected = selectedDistribution;
      return (
        <Modal title="定义假设" subtitle={`${activeSheet}!${selectedAddress} · ${selected.name}`} icon={<Sparkles size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => saveDefinition('assumption', assumptionName), assumptionValid, () => { setAssumptionName('新建假设'); setAssumptionParams((current) => ({ ...current, [selected.id]: [...(distributionDefaults[selected.id] ?? selected.params.map(() => '0'))] })); })}>
          <div className="definition-layout">
            <section>
              <Field label="名称" error={!assumptionName.trim() ? '名称不能为空。' : undefined}><input value={assumptionName} onChange={(event) => setAssumptionName(event.target.value)} /></Field>
              <div className="distribution-selection"><DistributionCurve type={selected.id} large /><div><span className="eyebrow">概率分布</span><h3>{selected.name}</h3><button className="text-button" onClick={() => setDialog('gallery')}>更改分布</button></div></div>
              {selected.id === 'piecewise-uniform-mixture' ? <div className="form-stack" data-piecewise-component-count={currentAssumptionParams.length / 3}>
                {Array.from({ length: currentAssumptionParams.length / 3 }, (_, componentIndex) => {
                  const offset = componentIndex * 3;
                  const labels = ['最小值', '最大值', '权重'];
                  return <fieldset key={componentIndex} aria-label={`分段 ${componentIndex + 1}`} className="advanced-panel"><legend>分段 {componentIndex + 1}</legend><div className="form-grid form-grid--2">{labels.map((label, parameterIndex) => { const index = offset + parameterIndex; return <Field key={label} label={label} hint="数值参数" error={assumptionDiagnosticIndex === index ? assumptionDefinitionDiagnostic : undefined}><input type="number" aria-label={`分段 ${componentIndex + 1} ${label}`} value={currentAssumptionParams[index] ?? ''} onChange={(event) => setAssumptionParams((current) => { const next = [...(current[selected.id] ?? distributionDefaults[selected.id] ?? [])]; next[index] = event.target.value; return { ...current, [selected.id]: next }; })} /></Field>; })}<button type="button" className="button button--secondary" aria-label={`删除分段 ${componentIndex + 1}`} disabled={currentAssumptionParams.length <= 3} onClick={() => setAssumptionParams((current) => { const next = [...(current[selected.id] ?? distributionDefaults[selected.id] ?? [])]; next.splice(offset, 3); return { ...current, [selected.id]: next }; })}>删除分段</button></div></fieldset>;
                })}
                <Button disabled={currentAssumptionParams.length >= 64 * 3} onClick={() => setAssumptionParams((current) => ({ ...current, [selected.id]: [...(current[selected.id] ?? distributionDefaults[selected.id] ?? []), '', '', ''] }))}>添加分段</Button>
              </div> : <div className="form-grid form-grid--2">
                {selected.params.map((parameter, index) => <Field key={parameter} label={parameter} hint="数值参数" error={assumptionParamErrors[index]}><input type="number" value={currentAssumptionParams[index] ?? ''} onChange={(event) => setAssumptionParams((current) => { const next = [...(current[selected.id] ?? distributionDefaults[selected.id] ?? [])]; next[index] = event.target.value; return { ...current, [selected.id]: next }; })} /></Field>)}
              </div>}
              <button className="more-toggle" onClick={() => setDefinitionMore((value) => !value)}><ChevronRight size={15} className={definitionMore ? 'rotate-90' : ''} /> 更多设置</button>
              {definitionMore && <div className="advanced-panel"><Field label="备用参数"><select><option>标准参数</option><option>百分位数</option></select></Field><label className="check-row"><input type="checkbox" /> 编辑时锁定参数</label><label className="check-row"><input type="checkbox" defaultChecked /> 在单元格中显示分布标记</label></div>}
            </section>
            <aside className="dialog-summary"><h3>假设摘要</h3><dl><dt>单元格</dt><dd>{selectedAddress}</dd><dt>工作表</dt><dd>{activeSheet}</dd><dt>分布</dt><dd>{selected.name}</dd>{assumptionPreview ? <><dt>期望值</dt><dd>{assumptionPreview.expectedValue === null ? '不存在，无法按期望值分析' : formatResultNumber(assumptionPreview.expectedValue)}</dd><dt>{assumptionPreview.densityLabel}</dt><dd>{formatResultNumber(assumptionPreview.densityValue)}（x = {formatResultNumber(assumptionPreview.densityPoint)}）</dd></> : <><dt>参数诊断</dt><dd>{assumptionDefinitionDiagnostic ? '参数校验失败，请查看字段提示。' : '当前参数无法生成密度预览。'}</dd></>}<dt>抽样</dt><dd>在运行偏好中配置</dd></dl><div className="notice notice--neutral"><Info size={16} /><span>应用只保存配置，不会生成样本。</span></div></aside>
          </div>
        </Modal>
      );
    }
    if (dialog === 'decision') {
      return (
        <Modal title="定义决策变量" subtitle={`${activeSheet}!${selectedAddress}`} icon={<SlidersHorizontal size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => saveDefinition('decision', decisionName), decisionValid, () => { setDecisionLower('0'); setDecisionUpper('100'); setDecisionStep('1'); setDecisionType('Continuous'); })}>
          <div className="definition-layout">
            <section>
              <Field label="名称" error={!decisionName.trim() ? '名称不能为空。' : undefined}><input value={decisionName} onChange={(event) => setDecisionName(event.target.value)} /></Field>
              <fieldset className="segmented-field"><legend>类型</legend><div className="segmented"><button className={decisionType === 'Continuous' ? 'is-active' : ''} onClick={() => setDecisionType('Continuous')}>连续</button><button className={decisionType === 'Discrete' ? 'is-active' : ''} onClick={() => setDecisionType('Discrete')}>离散</button></div></fieldset>
              <div className="form-grid form-grid--2">
                <Field label="下限" error={decisionErrors.lower || decisionErrors.bounds}><input type="number" value={decisionLower} onChange={(event) => setDecisionLower(event.target.value)} /></Field>
                <Field label="上限" error={decisionErrors.upper}><input type="number" value={decisionUpper} onChange={(event) => setDecisionUpper(event.target.value)} /></Field>
                {decisionType === 'Discrete' && <Field label="步长" error={decisionErrors.step} hint="必须大于 0"><input type="number" value={decisionStep} onChange={(event) => setDecisionStep(event.target.value)} /></Field>}
                <Field label="初始值" hint="当前单元格值"><input readOnly type="number" defaultValue={typeof selectedCell?.value === 'number' ? selectedCell.value : 0} /></Field>
              </div>
              <p>上下限均包含在范围内。初始值请在工作表中修改。</p>
            </section>
            <aside className="dialog-summary"><h3>范围预览</h3><div className="range-preview"><span>{decisionLower || '—'}</span><div><i style={{ left: '42%' }} /></div><span>{decisionUpper || '—'}</span></div><dl><dt>单元格</dt><dd>{selectedAddress}</dd><dt>变量类型</dt><dd>{decisionType === 'Continuous' ? '连续' : '离散'}</dd><dt>使用范围</dt><dd>优化模型</dd></dl><div className="notice notice--info"><Info size={16} /><span>该变量配置将由优化计算模块读取。</span></div></aside>
          </div>
        </Modal>
      );
    }
    if (dialog === 'forecast') {
      return (
        <Modal title="定义预测" subtitle={`${activeSheet}!${selectedAddress}`} icon={<Target size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => saveDefinition('forecast', forecastName), forecastValid, () => { setForecastName('新建预测'); setForecastUnits('数值'); })}>
          <div className="forecast-head form-grid form-grid--2"><Field label="名称" error={!forecastName.trim() ? '名称不能为空。' : undefined}><input value={forecastName} onChange={(event) => setForecastName(event.target.value)} /></Field><Field label="单位"><input value={forecastUnits} onChange={(event) => setForecastUnits(event.target.value)} /></Field></div>
          <Tabs items={Object.keys(forecastTabLabels)} value={forecastTab} onChange={setForecastTab} label="预测偏好" />
          <div className="tab-page">
            <p className="notice notice--neutral">{forecastTabLabels[forecastTab]}设置暂未接入计算，当前仅保存预测名称和单位。</p>
          </div>
        </Modal>
      );
    }
    if (dialog === 'correlations') {
      return (
        <Modal title="定义相关性" subtitle="设置目标秩相关系数（Spearman），0 表示独立" icon={<Layers3 size={20} />} onClose={() => setDialog(null)} size="large">
          {!session.correlationMetric && Object.values(session.correlations).some(Boolean) && <p role="alert">旧版为潜在高斯相关。请逐项复核，确定后将改用目标秩相关。</p>}
          <CorrelationMatrixEditor
            variables={assumptions.map((item) => ({ id: item.id, name: item.name, address: item.address }))}
            initialValues={correlationInitialValues}
            onApply={(values) => {
              try {
                prepareCorrelation(buildRuntimeModel(workbook, cells, session.assumptionDistributions).assumptions,
                  correlationFromPairs(correlationValuesToDefinitions(values, 'spearman')));
              } catch (error) {
                notify(error instanceof Error ? error.message : '相关性配置无效。', 'error');
                return;
              }
              invalidateServerTask('相关性配置已变化。');
              updateSession((current) => ({ ...current, correlations: values, correlationMetric: 'spearman' }));
              simulationRunRef.current = null;
              dispatchRun({ type: 'reset' });
              setPredictorResult(null);
              clearScenarioAnalysis();
              notify('相关性配置已保存，将用于下一次相关联合抽样。', 'success');
              setDialog(null);
            }}
            onCancel={() => setDialog(null)}
          />
        </Modal>
      );
    }
    if (dialog === 'run-preferences') {
      return (
        <Modal title="运行偏好" subtitle="设置下一次蒙特卡洛计算参数" icon={<Gauge size={20} />} onClose={() => setDialog(null)} size="large" footer={footer(() => { if (executionMode === 'server') invalidateServerTask('运行偏好已应用。'); simulationRunRef.current = null; dispatchRun({ type: 'reset' }); setPredictorResult(null); clearScenarioAnalysis(); notify('运行偏好已应用到下一次计算；旧计算结果已清除。', 'success'); }, Number(runPrefs.trials) > 0, () => setRunPrefs((current) => ({ ...current, trials: '5000', seed: '999', sampleSize: '500', method: 'Monte Carlo', speed: 'Normal' })))}>
          <Tabs items={Object.keys(runTabLabels)} value={runTab} onChange={setRunTab} label="运行偏好页面" />
          <div className="tab-page run-preferences-page">
            {runTab === 'Trials' && <PreferenceTrials prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Sampling' && <PreferenceSampling prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Speed' && <PreferenceSpeed prefs={runPrefs} setPrefs={setRunPrefs} executionMode={executionMode} setExecutionMode={setExecutionMode} />}
            {runTab === 'Options' && <PreferenceOptions prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Statistics' && <PreferenceStatistics prefs={runPrefs} setPrefs={setRunPrefs} />}
          </div>
        </Modal>
      );
    }
    if (dialog === 'control-panel') {
      if (executionMode === 'server') {
        return <Modal title="水晶球控制面板" subtitle={`${workbook.name} · 服务端后台计算`} icon={<Activity size={20} />} onClose={() => setDialog(null)} size="small"><ServerTaskStatusPanel task={serverTaskState.task} loading={serverTaskState.loading} error={serverTaskState.error} readiness={serverReadiness} onStart={startSimulation} onCheckReadiness={checkServerReadiness} onCancel={stopSimulation} onRetry={retryServerSimulation} onReset={resetSimulation} onOpenPreferences={() => setDialog('run-preferences')} /></Modal>;
      }
      const panelStatus: RunStatus = simulation.status === 'idle'
        ? 'queued'
        : simulation.status === 'running'
          ? 'running'
          : simulation.status === 'paused'
            ? 'paused'
            : runState.status === 'failed' || (runState.status === 'completed' && Boolean(simulationResultDiagnostic))
              ? 'failed'
              : hasUsableSimulationResult
                ? 'completed'
                : 'stopped';
      const activeRun = simulationRunRef.current;
      const panelSamplingMethod = simulation.result?.samplingMethod ?? activeRun?.samplingMethod ?? (runPrefs.method === 'Latin Hypercube' ? 'latin-hypercube' : 'monte-carlo');
      return (
        <Modal title="水晶球控制面板" subtitle={`${workbook.name} · 蒙特卡洛计算`} icon={<Activity size={20} />} onClose={() => setDialog(null)} size="small">
          <RunStatusPanel
            status={panelStatus}
            trial={simulation.trial}
            requestedTrials={simulation.result?.requestedTrials ?? simulation.maxTrials}
            errors={simulation.result?.calculationErrors ?? activeRun?.calculationErrors ?? 0}
            seed={simulation.result?.seed ?? activeRun?.seed ?? runPrefs.seed}
            samplingMethod={panelSamplingMethod === 'latin-hypercube' ? '拉丁超立方' : '蒙特卡洛'}
            engineVersion={simulation.result?.engineVersion ?? ENGINE_VERSION}
            actions={{
              primary: { label: simulation.trial && !simulation.hasResults ? '继续' : simulation.hasResults ? '重新运行' : '开始', onClick: startSimulation, disabled: simulation.status === 'running' },
              singleStep: { label: '单步', onClick: singleStep, disabled: simulation.status === 'running' },
              stop: { label: '停止', onClick: stopSimulation, disabled: simulation.status !== 'running' },
              reset: { label: '重置', onClick: resetSimulation, disabled: simulation.trial === 0 && !simulation.hasResults },
            }}
            metrics={[
              { label: '假设', value: assumptions.length },
              { label: '决策变量', value: decisions.length },
              { label: '预测', value: forecasts.length },
              { label: '计算错误', value: simulation.result?.calculationErrors ?? 0 },
            ]}
            moreOpen={controlMore}
            onMoreToggle={() => setControlMore((value) => !value)}
            onOpenPreferences={() => setDialog('run-preferences')}
          />
        </Modal>
      );
    }
    if (dialog === 'charts') {
      // Predictor has an independent result contract. It must remain viewable
      // when no Monte Carlo result exists, while an existing simulation keeps
      // its own chart and lineage contract.
      // Predictor owns the Trend view while a predictor result is active. A
      // Monte Carlo result may remain available for the other chart types, but
      // it must not mask the current predictor lineage and forecast interval.
      const canShowPredictorTrend = chartType === 'Trend' && predictorResult;
      const chartSummary = canShowPredictorTrend
        ? predictorResultForExport
          ? JSON.stringify({ predictor: predictorResultForExport.definition.name, runId: predictorResultForExport.runId, periods: predictorResultForExport.forecasts }, null, 2)
          : ''
        : simulation.result
          ? JSON.stringify({ model: simulation.result.modelName, seed: simulation.result.seed, trials: simulation.result.completedTrials, forecasts: Object.fromEntries(Object.values(simulation.result.forecasts).map((item) => [item.name, item.statistics])) }, null, 2)
          : '';
      return (
        <Modal title="图表" subtitle={`${workbook.name} · ${chartTypeLabels[chartType]}`} icon={<BarChart3 size={20} />} onClose={() => setDialog(null)} size="large" footer={<><Button onClick={() => { void navigator.clipboard?.writeText(chartSummary); notify('当前图表统计摘要已复制。', 'success'); }} disabled={!chartSummary}><Copy size={14} /> 复制摘要</Button><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>关闭</Button></>}>
          {hasUsableSimulationResult && !runState.result?.samplingVersion && !runState.result?.executionMode &&
            <p role="note">历史抽样结果待复核，不能直接归档。请核对输入后使用当前版本重算。</p>}
          {schedule && <p>承诺工期 {String(durationSheet?.C9?.value)} 天 · 按期完成 {schedule.attained} / {schedule.total} · 达标概率 {(100 * schedule.probability).toFixed(2)}%</p>}
          {canShowPredictorTrend ? <PredictorTrendWorkspace type={chartType} setType={setChartType} result={predictorResult} diagnosticOverride={predictorResultForExport ? undefined : predictorExportAudit.diagnostic} /> : !simulation.hasResults || !simulation.result ? <ResultsGate onStart={startSimulation} /> : <ChartWorkspace type={chartType} setType={setChartType} forecasts={forecasts} assumptions={assumptions} result={simulation.result} predictorResult={predictorResult} executionStatus={runState.status} executionMode={executionMode} serverTaskId={serverTaskState.task?.id} serverTaskStatus={serverTaskState.task?.status} requestServerSensitivity={taskApi.analyzeTaskSensitivity} />}
        </Modal>
      );
    }
    if (dialog === 'report') {
      return (
          <Modal title="创建报告" subtitle="选择章节并导出真实计算结果" icon={<FileBarChart size={20} />} onClose={() => setDialog(null)} size="large" footer={<><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>取消</Button><Button disabled={!hasUsableSimulationResult || !reportSections.length} onClick={() => downloadReport('csv')}><FileDown size={14} /> 下载 CSV</Button><Button disabled={!hasUsableSimulationResult || !reportSections.length} onClick={() => downloadReport('xlsx')}><FileDown size={14} /> 下载 XLSX</Button><Button disabled={!hasUsableSimulationResult || !reportSections.length} onClick={() => downloadReport('pdf')}><FileDown size={14} /> 下载 PDF</Button><Button variant="primary" disabled={!hasUsableSimulationResult || !reportSections.length} onClick={() => downloadReport('html')}><FileDown size={14} /> 下载 HTML</Button></>}>
          {!hasUsableSimulationResult ? <SimulationResultGate result={simulation.result} diagnostic={simulationResultDiagnostic} onStart={startSimulation} /> : <ReportBuilder type={reportType} setType={setReportType} sections={reportSections} setSections={setReportSections} workbook={workbook.name} scenarioResult={scenarioResult} hasPredictorResult={hasUsablePredictorResult} predictorDiagnostic={predictorResult ? predictorExportAudit.diagnostic : undefined} hasBootstrapResult={Boolean(bootstrapResultForExport)} bootstrapDiagnostic={analysisResultDiagnostics.bootstrap} hasDataAnalysisResult={Boolean(dataAnalysisResultForExport)} dataAnalysisDiagnostic={analysisResultDiagnostics.dataAnalysis} hasTwoDimensionalResult={Boolean(twoDimensionalResultForExport)} twoDimensionalDiagnostic={analysisResultDiagnostics.twoDimensional} hasTornadoResult={Boolean(tornadoResultForExport)} tornadoDiagnostic={analysisResultDiagnostics.tornado} />}
        </Modal>
      );
    }
    if (dialog === 'extract-data') {
      return (
          <Modal title="提取数据" subtitle="从当前计算结果生成 CSV 数据集" icon={<FileDown size={20} />} onClose={() => setDialog(null)} size="large" footer={<><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>取消</Button><Button variant="primary" disabled={!hasUsableSimulationResult || Boolean(percentileError) || !extractTypes.length} onClick={downloadExtraction}><FileDown size={14} /> 下载 CSV</Button></>}>
          {!hasUsableSimulationResult ? <SimulationResultGate result={simulation.result} diagnostic={simulationResultDiagnostic} onStart={startSimulation} /> : <ExtractBuilder types={extractTypes} setTypes={setExtractTypes} percentiles={percentiles} setPercentiles={setPercentiles} error={percentileError} chartBinRange={chartBinRange} setChartBinRange={setChartBinRange} forecasts={forecasts} result={simulation.result} scenarioResult={scenarioResult} hasPredictorResult={hasUsablePredictorResult} predictorDiagnostic={predictorResult ? predictorExportAudit.diagnostic : undefined} hasBootstrapResult={Boolean(bootstrapResultForExport)} bootstrapDiagnostic={analysisResultDiagnostics.bootstrap} hasDataAnalysisResult={Boolean(dataAnalysisResultForExport)} dataAnalysisDiagnostic={analysisResultDiagnostics.dataAnalysis} hasTwoDimensionalResult={Boolean(twoDimensionalResultForExport)} twoDimensionalDiagnostic={analysisResultDiagnostics.twoDimensional} hasTornadoResult={Boolean(tornadoResultForExport)} tornadoDiagnostic={analysisResultDiagnostics.tornado} />}
        </Modal>
      );
    }
    if (dialog === 'cell-preferences') {
      return (
        <Modal title="单元格偏好" subtitle="设置工作表中的对象标记外观" icon={<Settings2 size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => notify('单元格显示偏好已保存到当前会话。', 'success'), true, () => { setCellColor('#dbeafe'); setCellPattern('Solid'); setAddComment(true); })}>
          <Tabs items={Object.keys(cellPrefTabLabels)} value={cellPrefTab} onChange={setCellPrefTab} label="单元格偏好类型" />
          <div className="cell-pref-layout"><section className="form-stack"><Field label="颜色"><div className="swatches">{['#dbeafe', '#ffedd5', '#dcfce7', '#fef3c7', '#f3e8ff', '#f1f5f9'].map((color) => <button key={color} className={cx('swatch', cellColor === color && 'is-selected')} style={{ background: color }} aria-label={`选择颜色 ${color}`} onClick={() => setCellColor(color)} />)}</div></Field><Field label="图案"><select value={cellPattern} onChange={(event) => setCellPattern(event.target.value)}><option value="Solid">纯色</option><option value="Diagonal hatch">斜线</option><option value="Dots">点状</option><option value="None">无</option></select></Field><label className="toggle-row"><span><strong>为单元格添加批注</strong><small>保存对象名称和类型批注</small></span><input type="checkbox" checked={addComment} onChange={(event) => setAddComment(event.target.checked)} /></label></section><aside className="cell-preview"><span>预览</span><div className="preview-cell" style={{ background: cellColor }}><b>{cellPrefTab === 'Assumptions' ? '假' : cellPrefTab === 'Forecasts' ? '预' : '决'}</b><strong>C5</strong><span>{cellPrefTabLabels[cellPrefTab]}</span></div><p>颜色与字母标记共同区分对象类型。</p></aside></div>
        </Modal>
      );
    }
    if (dialog === 'more-tools') {
      return <Modal title="更多工具" subtitle="水晶球扩展工具入口" icon={<Box size={20} />} onClose={() => setDialog(null)} size="large"><ToolsGallery selection={toolSelection} setSelection={setToolSelection} onBack={() => setDialog(null)} hasResults={hasUsableSimulationResult} simulationResult={simulation.result} canRunDecisionTable={decisions.length > 0 && forecasts.length > 0} assumptions={assumptions} forecasts={forecasts} workbookId={workbook.id} key={currentModelVersion} serverModelVersion={currentModelVersion} twoDimensionalModelKey={currentModelHash} workbookName={workbook.name} activeSheet={activeSheet} selectedAddress={selectedAddress} sheetCells={session.sheetCells} bootstrapResult={bootstrapResult} onBootstrapResult={setBootstrapResult} dataAnalysisResult={dataAnalysisResult} onDataAnalysisResult={setDataAnalysisResult} twoDimensionalResult={twoDimensionalResult} onTwoDimensionalResult={setTwoDimensionalResult} twoDimensionalExecutionMode={executionMode} twoDimensionalTaskApi={taskApi} onCreateTwoDimensionalTask={createTwoDimensionalServerTask} onCreateDataAnalysisTask={createDataAnalysisServerTask} onRunTwoDimensional={(options) => runTwoDimensionalSimulation(buildRuntimeModel(workbook, cells, session.assumptionDistributions), options)} onRunFit={() => { const column = selectedAddress.replace(/\d+$/, ''); const startRow = Number(selectedAddress.match(/\d+$/)?.[0] ?? 1); setFitRange(`${activeSheet}!${selectedAddress}:${column}${Math.max(startRow + 19, 24)}`); setFitTab('Data'); setFitPreviewReady(false); setDialog('distribution-fit'); }} onRunDecisionTable={openDecisionTable} onRunScenario={() => { const initialSeriesId = assumptions[0]?.id ?? forecasts[0]?.id ?? ''; if (!scenarioResult && !pendingScenarioRestore) { setScenarioTargetId(forecasts[0]?.id ?? ''); setScenarioConditions([{ id: `condition-${Date.now()}`, seriesId: initialSeriesId, operator: 'greater-than-or-equal', lower: '0', upper: '100' }]); setScenarioAnalysisError(''); } setDialog('scenario-analysis'); }} onRunTornado={() => { const source = runState.status === 'completed' ? simulation.result : null; const low = Number(tornadoLowPercentile) / 100; const high = Number(tornadoHighPercentile) / 100; const diagnostic = tornadoResult && source && tornadoUiStatus === 'completed' && Number.isFinite(low) && Number.isFinite(high) ? tornadoResultDiagnostic(tornadoResult, source, tornadoTargetId, low, high) : '没有可保留的当前龙卷风结果。'; if (!diagnostic) { setDialog('tornado-analysis'); return; } invalidateTornadoExecution(); setTornadoTargetId(forecasts[0]?.id ?? ''); setDialog('tornado-analysis'); }} /></Modal>;
    }
    if (dialog === 'risk-decision' || dialog === 'risk-optimization') {
      const optimization = dialog === 'risk-optimization';
      const back = () => setDialog(optimization ? 'optquest' : 'decision-table');
      const inputs = optimization ? optimizationRanges : decisionTableRanges;
      const source = { ...workbook, activeSheet, sheetCells: { ...session.sheetCells, [activeSheet]: cells }, definedNames: session.definedNames };
      return <Modal title="随机决策表与风险优化" subtitle={workbook.name} icon={<Table2 size={20} />} size="wide"
        onClose={back} footer={<Button onClick={back}>返回确定性模式</Button>}>
        <RiskGridPanel key={executionMode + currentModelVersion + currentModelHash} decisions={decisions} forecasts={forecasts}
          server={executionMode === 'server' ? {
            api: taskApi, document: serverModelDocument,
            model: usesPublishedVersion ? publishedBinding.modelReference : { id: workbook.id, version: currentModelVersion },
            project: usesPublishedVersion ? publishedBinding.projectReference : hostBusinessContext?.project ?? { id: 'project-' + workbook.id, version: currentModelVersion },
            modelHash: hashRuntimeModel(buildRuntimeModel(source, cells, session.assumptionDistributions)), prepare: ensureServerModelVersion,
          } : undefined}
          target={optimization ? optimizationTargetId : decisionTableTargetId}
          initialDirection={optimization && optimizationDirection === 'maximize' ? 'maximize' : 'minimize'}
          ranges={Object.fromEntries(decisions.map(item => [item.id, inputs[item.id] ?? getDecisionTableRange(item)]))}
          correlation={correlationDefinition} buildModel={values => buildRuntimeModel(source, cells, session.assumptionDistributions, values)} />
      </Modal>;
    }
    if (dialog === 'decision-table') {
      const variableRows = decisions.map((item) => ({ item, range: decisionTableRanges[item.id] ?? getDecisionTableRange(item) }));
      const rangeErrors = variableRows.map(({ item, range }) => {
        const lower = Number(range.lower);
        const upper = Number(range.upper);
        const step = Number(range.step);
        if (!Number.isFinite(lower) || !Number.isFinite(upper)) return { id: item.id, message: '上下限必须是有限数值。' };
        if (lower > upper) return { id: item.id, message: '下限不能大于上限。' };
        if (!Number.isFinite(step) || step <= 0) return { id: item.id, message: '步长必须大于 0。' };
        return { id: item.id, message: '' };
      });
      const canRunDecisionTable = !Object.values(decisionTableErrors).some(Boolean) && !rangeErrors.some((item) => item.message) && !(executionMode === 'server' && serverReadiness.status === 'unavailable');
      const decisionTableTaskActive = Boolean(decisionTableServerTask && ['queued', 'running', 'paused'].includes(decisionTableServerTask.status));
      const decisionTableBusy = executionMode === 'server' && (decisionTableTaskActive || decisionTableUiStatus === 'preparing' || decisionTableUiStatus === 'cancelling');
      const decisionTableStatusLabel = decisionTableUiStatus === 'preparing'
        ? '正在准备版本化模型…'
        : decisionTableUiStatus === 'running'
          ? `服务端已完成 ${decisionTableServerTask?.completedTrials ?? 0} / ${decisionTableServerTask?.requestedTrials ?? 0} 组组合。`
          : decisionTableUiStatus === 'cancelling'
            ? '正在取消服务端决策表…'
            : decisionTableUiStatus === 'completed' && decisionTableResult
              ? decisionTableResultOrigin === 'snapshot'
                ? `已恢复 ${decisionTableResult.totalCombinations} 组已校验结果快照；没有活动任务。`
                : `服务端已完成 ${decisionTableResult.totalCombinations} / ${decisionTableResult.totalCombinations} 组组合。`
            : decisionTableUiStatus === 'failed' || decisionTableUiStatus === 'cancelled'
              ? `${decisionTableUiStatus === 'failed' ? '失败：' : '已取消：'}${decisionTableExecutionError}`
              : '等待提交正式服务端决策表任务。';
      const decisionTablePrimaryLabel = decisionTableBusy
        ? decisionTableUiStatus === 'preparing' ? '准备中…' : decisionTableUiStatus === 'cancelling' ? '正在取消…' : '计算中…'
        : executionMode === 'server' && (decisionTableUiStatus === 'failed' || decisionTableUiStatus === 'cancelled') && decisionTableServerTask
          ? '重试决策表'
          : decisionTableResult ? '重新计算' : '执行决策表';
      return <Modal title="决策表" subtitle={`${workbook.name} · ${executionMode === 'server' ? '正式服务端离散组合重算' : '离线离散组合重算'}`} icon={<Table2 size={20} />} onClose={() => { invalidateDecisionTableExecution('决策表窗口已关闭。', { clearResult: false }); setDialog(null); }} size="large" footer={<><Button onClick={() => { invalidateDecisionTableExecution('决策表窗口已关闭。', { clearResult: false }); setDialog('more-tools'); }}>返回更多工具</Button><span className="footer-spacer" />{decisionTableBusy && executionMode === 'server' && <Button onClick={cancelDecisionTable}>取消计算</Button>}<Button onClick={() => { invalidateDecisionTableExecution('决策表窗口已关闭。', { clearResult: false }); setDialog(null); }}>关闭</Button><Button variant="primary" disabled={!canRunDecisionTable || decisionTableBusy} onClick={() => { if (executionMode === 'server' && (decisionTableUiStatus === 'failed' || decisionTableUiStatus === 'cancelled') && decisionTableServerTask) retryServerDecisionTable(); else runDecisionTable(); }}>{decisionTablePrimaryLabel}</Button></>}>
        <div className="decision-table-layout" data-execution-mode={executionMode} data-task-source={decisionTableResultOrigin === 'snapshot' ? 'historical-snapshot' : executionMode === 'server' ? 'formal-server-task' : 'explicit-offline'} data-task-id={decisionTableServerTask?.id ?? ''} data-task-status={decisionTableServerTask?.status ?? decisionTableUiStatus} data-completed-combinations={decisionTableServerTask?.completedTrials ?? decisionTableResult?.totalCombinations ?? 0} data-requested-combinations={decisionTableServerTask?.requestedTrials ?? decisionTableResult?.totalCombinations ?? ''} data-result-origin={decisionTableResultOrigin ?? ''}>
          <section className="decision-table-config form-stack">
            <div className="section-heading"><div><span className="eyebrow">确定性组合分析</span><h3>配置决策变量范围</h3></div>{decisionTableResult && <ResultBadge label={`${decisionTableResult.totalCombinations.toLocaleString('zh-CN')} 组结果`} />}</div>
            <Button disabled={decisionTableBusy} onClick={() => setDialog('risk-decision')}>切换到逐方案仿真</Button>
            <Field label="决策表名称" error={decisionTableErrors.name}><input value={decisionTableName} onChange={(event) => { invalidateDecisionTableExecution('决策表名称已变化。'); setDecisionTableName(event.target.value); }} /></Field>
            <Field label="目标预测" error={decisionTableErrors.target}><select value={decisionTableTargetId} onChange={(event) => { invalidateDecisionTableExecution('决策表目标预测已变化。'); setDecisionTableTargetId(event.target.value); }}><option value="">请选择</option>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
            <div className="decision-table-variable-grid"><div className="data-row data-row--header"><span>决策变量</span><span>下限</span><span>上限</span><span>步长</span></div>{variableRows.map(({ item, range }, index) => <div className="decision-table-variable-row" key={item.id}><strong>{item.name}</strong><input aria-label={`下限 · ${item.name}`} type="number" value={range.lower} onChange={(event) => { const value = event.target.value; invalidateDecisionTableExecution('决策变量范围已变化。'); setDecisionTableRanges((current) => ({ ...current, [item.id]: { ...range, lower: value } })); }} /><input aria-label={`上限 · ${item.name}`} type="number" value={range.upper} onChange={(event) => { const value = event.target.value; invalidateDecisionTableExecution('决策变量范围已变化。'); setDecisionTableRanges((current) => ({ ...current, [item.id]: { ...range, upper: value } })); }} /><input aria-label={`步长 · ${item.name}`} type="number" min="0" value={range.step} onChange={(event) => { const value = event.target.value; invalidateDecisionTableExecution('决策变量范围已变化。'); setDecisionTableRanges((current) => ({ ...current, [item.id]: { ...range, step: value } })); }} />{rangeErrors[index].message && <span className="field__error" role="alert">{rangeErrors[index].message}</span>}</div>)}</div>
            {!decisions.length && <p className="field__error" role="alert">{decisionTableErrors.variables}</p>}
            <Field label="最大组合数" error={decisionTableErrors.maximum} hint="默认最多计算 10,000 组"><input type="number" min="1" step="1" value={decisionTableMaximumCombinations} onChange={(event) => { invalidateDecisionTableExecution('决策表组合上限已变化。'); setDecisionTableMaximumCombinations(event.target.value); }} /></Field>
            <div className="notice notice--info"><Info size={16} /><span>{executionMode === 'server' ? '正式模式仅提交当前版本化工作簿、决策表定义和组合上限；结果成功前不会展示组合明细，也不会回退到浏览器计算。' : '每组组合使用当前假设分布的期望值，并通过公式引擎重新计算预测；不会读取静态结果。'}</span></div>
            {executionMode === 'server' && <div className="notice notice--neutral" role={decisionTableUiStatus === 'failed' ? 'alert' : 'status'} data-task-status={decisionTableServerTask?.status ?? decisionTableUiStatus}><Info size={16} /><span>{decisionTableStatusLabel || '等待提交正式服务端决策表任务。'}</span></div>}
          </section>
          <aside className="dialog-summary decision-table-summary">{decisionTableResult ? <><h3>真实计算结果</h3><p className="detail-copy">目标预测：{forecasts.find((item) => item.id === decisionTableResult.definition.targetForecastId)?.name ?? decisionTableResult.definition.targetForecastId}</p><div className="decision-table-results" style={{ '--decision-columns': decisionTableResult.definition.variables.length + 1 } as React.CSSProperties}><div className="decision-table-results__head">{decisionTableResult.definition.variables.map((item) => <span key={item.id}>{item.name}</span>)}<span>目标预测</span></div>{decisionTableResult.rows.map((row, index) => <div key={index}>{decisionTableResult.definition.variables.map((item) => <span key={item.id}>{formatResultNumber(row.values[item.id])}</span>)}<strong>{formatResultNumber(row.targetValue)}</strong></div>)}</div><div className="notice notice--success"><Check size={16} /><span>已完成 {decisionTableResult.rows.length.toLocaleString('zh-CN')} 组组合，结果来自{decisionTableResultOrigin === 'server' ? '正式服务端' : decisionTableResultOrigin === 'snapshot' ? '开放模型快照' : '当前工作簿 evaluator'}。</span></div></> : executionMode === 'server' && (decisionTableUiStatus === 'running' || decisionTableUiStatus === 'preparing' || decisionTableUiStatus === 'cancelling' || decisionTableUiStatus === 'failed' || decisionTableUiStatus === 'cancelled') ? <><h3>{decisionTableUiStatus === 'failed' || decisionTableUiStatus === 'cancelled' ? '决策表结果不可用' : '正在计算决策表'}</h3><p className="detail-copy">{decisionTableStatusLabel}</p><div className="notice notice--neutral"><Info size={16} /><span>服务端任务成功完成并通过模型、配置和行级审计前，不展示组合结果。</span></div></> : <><h3>分析说明</h3><p className="detail-copy">决策表适合比较离散取值组合对目标预测的确定性影响。</p><dl><dt>决策变量</dt><dd>{decisions.length}</dd><dt>目标预测</dt><dd>{forecasts.length}</dd><dt>计算方式</dt><dd>期望值 + 逐组合重算</dd></dl></>}</aside>
        </div>
      </Modal>;
    }
    if (dialog === 'scenario-analysis') {
      const result = simulation.result;
      const variableOptions = [...assumptions, ...forecasts];
      const target = result?.forecasts[scenarioTargetId];
      const scenarioSeries = [target, ...scenarioConditions.map((condition) => result?.forecasts[condition.seriesId] ?? result?.assumptions[condition.seriesId])].filter((series): series is SimulationSeries => Boolean(series));
      const scenarioMappingAudit = result ? inspectScenarioMapping(scenarioSeries, result) : { status: 'invalid', label: '尚无运行结果', detail: '请先完成一次仿真计算。', indexes: [] } satisfies ScenarioMappingAudit;
      const scenarioSeriesLengths = [...new Set(scenarioSeries.map((series) => series.values.length))];
      const scenarioAlignmentError = !result || scenarioSeries.length !== scenarioConditions.length + 1
        ? ''
        : scenarioSeriesLengths.length !== 1
          ? '情景分析引用的结果序列长度不一致，无法按试验索引对齐。'
          : scenarioSeriesLengths[0] !== result.completedTrials && scenarioSeriesLengths[0] !== result.completedTrials - result.calculationErrors
            ? `情景分析序列包含 ${scenarioSeriesLengths[0]} 个值，与 ${result.completedTrials} 次已完成试验及 ${result.calculationErrors} 个计算错误不一致。`
            : '';
      const retainedScenarioTrials = scenarioSeriesLengths.length === 1 ? scenarioSeriesLengths[0] : 0;
      const conditionErrors = scenarioConditions.map((condition) => {
        const lower = Number(condition.lower);
        const upper = Number(condition.upper);
        const conditionSeries = result?.forecasts[condition.seriesId] ?? result?.assumptions[condition.seriesId];
        if (!conditionSeries) return '请选择当前运行中存在的假设或预测序列。';
        if (!Number.isFinite(lower)) return '请输入有效的有限数值阈值。';
        if (condition.operator === 'between' && !Number.isFinite(upper)) return '请输入有效的有限数值上限。';
        if (condition.operator === 'between' && upper < lower) return '上限不能小于下限。';
        return '';
      });
      const hasConditions = scenarioConditions.length > 0;
      const scenarioServerGate = executionMode === 'server' && (!serverTaskState.task?.id || serverTaskState.task.status !== 'succeeded')
        ? '正式服务端模式需要当前仿真任务成功完成后才能执行情景分析。'
        : '';
      const canAnalyze = Boolean(result && scenarioName.trim() && target && hasConditions && !conditionErrors.some(Boolean) && !scenarioAlignmentError && !scenarioServerGate && !['invalid', 'inconsistent'].includes(scenarioMappingAudit.status));
      const updateScenarioCondition = (id: string, patch: Partial<ScenarioConditionForm>) => {
        setScenarioConditions((current) => current.map((condition) => condition.id === id ? { ...condition, ...patch } : condition));
        clearScenarioAnalysis();
      };
      const addScenarioCondition = () => {
        const initialSeriesId = variableOptions[0]?.id ?? '';
        setScenarioConditions((current) => [...current, { id: `condition-${Date.now()}-${current.length}`, seriesId: initialSeriesId, operator: 'greater-than-or-equal', lower: '0', upper: '100' }]);
        clearScenarioAnalysis();
      };
      const removeScenarioCondition = (id: string) => {
        setScenarioConditions((current) => current.length > 1 ? current.filter((condition) => condition.id !== id) : current);
        clearScenarioAnalysis();
      };
      const runScenario = async () => {
        if (!result || !canAnalyze) return;
        const definition: ScenarioAnalysisResult['definition'] = {
          id: `${workbook.id}-scenario-${Date.now()}`,
          name: scenarioName.trim(), targetForecastId: scenarioTargetId,
          conditions: scenarioConditions.map((condition) => ({ seriesId: condition.seriesId, operator: condition.operator, value: Number(condition.lower), ...(condition.operator === 'between' ? { upperValue: Number(condition.upper) } : {}) })),
        };
        const token = scenarioRequestTokenRef.current + 1;
        scenarioRequestTokenRef.current = token;
        const requestContext = scenarioRequestContextRef.current;
        setScenarioResult(null);
        setScenarioAnalysisError('');
        setScenarioAnalysisStatus('running');
        try {
          const response = executionMode === 'server'
            ? await taskApi.analyzeTaskScenario(serverTaskState.task!.id, definition)
            : analyzeScenario(result, definition);
          if (scenarioRequestTokenRef.current !== token || scenarioRequestContextRef.current !== requestContext) return;
          let analysis: ScenarioAnalysisResult = response;
          if (executionMode === 'server') {
            if (!scenarioDefinitionMatchesForm(response.definition, definition.name, definition.targetForecastId, scenarioConditions)) throw new Error('服务端情景分析响应定义与当前配置不一致。');
            const responseDiagnostic = scenarioSnapshotDiagnostic(response, result);
            if (responseDiagnostic) throw new Error(`情景分析响应未通过当前仿真复验：${responseDiagnostic}`);
            analysis = {
              ...response,
              sourceRunId: result.runId,
              modelHash: result.modelHash,
              resultVersion: result.resultVersion,
              runConfiguration: structuredClone(result.runConfiguration),
            } as ScenarioAnalysisResult;
            const boundDiagnostic = scenarioSnapshotDiagnostic(analysis, result);
            if (boundDiagnostic) throw new Error(`情景分析绑定结果未通过当前仿真复验：${boundDiagnostic}`);
          }
          setScenarioResult(analysis);
          setScenarioAnalysisError('');
          setScenarioAnalysisStatus('completed');
          notify(analysis.matchedTrials === 0 ? '情景分析完成，但没有匹配试验。' : '情景分析已基于当前仿真试验完成。', analysis.matchedTrials === 0 ? 'warning' : 'success');
        } catch (error) {
          if (scenarioRequestTokenRef.current !== token || scenarioRequestContextRef.current !== requestContext) return;
          const message = error instanceof Error ? error.message : '情景分析失败。';
          setScenarioResult(null);
          setScenarioAnalysisError(message);
          setScenarioAnalysisStatus('failed');
          notify(message, 'error');
        }
      };
      const downloadScenarioSummary = () => {
        if (!result || !scenarioResult) return;
        const extraction = scenarioSummaryCsv(workbook.name, result, scenarioResult, scenarioMappingAudit);
        const blob = new Blob([extraction.csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = window.document.createElement('a');
        anchor.href = url;
        anchor.download = extraction.fileName;
        anchor.click();
        URL.revokeObjectURL(url);
        notify(`已生成 ${anchor.download}。`, 'success');
      };
      return <Modal title="情景分析" subtitle={`${workbook.name} · 基于实际仿真序列`} icon={<Layers3 size={20} />} onClose={() => setDialog(null)} size="wide" footer={<><Button disabled={!scenarioResult || scenarioAnalysisStatus === 'running'} onClick={downloadScenarioSummary}><FileDown size={14} /> 导出情景摘要</Button><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>关闭</Button><Button variant="primary" disabled={!canAnalyze || scenarioAnalysisStatus === 'running'} onClick={() => { void runScenario(); }}>{scenarioAnalysisStatus === 'running' ? '分析中' : '执行分析'}</Button></>}>
        {!hasUsableSimulationResult ? <SimulationResultGate result={result} diagnostic={simulationResultDiagnostic} onStart={startSimulation} /> : <div className="scenario-layout"><section className="form-stack"><Field label="情景名称" error={!scenarioName.trim() ? '名称不能为空。' : undefined}><input value={scenarioName} onChange={(event) => { setScenarioName(event.target.value); clearScenarioAnalysis(); }} /></Field><Field label="目标预测" error={!target ? '请选择当前运行中的目标预测。' : undefined}><select value={scenarioTargetId} onChange={(event) => { setScenarioTargetId(event.target.value); clearScenarioAnalysis(); }}><option value="">请选择</option>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><div className="section-heading"><div><span className="eyebrow">筛选条件</span><h3>全部条件同时满足</h3></div><Button onClick={addScenarioCondition} disabled={!variableOptions.length || scenarioAnalysisStatus === 'running'}>新增条件</Button></div>{!hasConditions && <p className="field__error" role="alert">至少需要一个情景条件。</p>}{scenarioAlignmentError && <p className="field__error" role="alert">{scenarioAlignmentError}</p>}{scenarioServerGate && <p className="field__error" role="alert">{scenarioServerGate}</p>}{scenarioConditions.map((condition, index) => <section className="scenario-condition" key={condition.id} aria-label={`情景条件 ${index + 1}`}><div className="scenario-condition__heading"><strong>条件 {index + 1}</strong>{scenarioConditions.length > 1 && <Button onClick={() => removeScenarioCondition(condition.id)} disabled={scenarioAnalysisStatus === 'running'}>删除</Button>}</div><Field label="筛选序列" error={conditionErrors[index]}><select value={condition.seriesId} onChange={(event) => updateScenarioCondition(condition.id, { seriesId: event.target.value })} disabled={scenarioAnalysisStatus === 'running'}><option value="">请选择</option>{variableOptions.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.kind === 'assumption' ? '假设' : '预测'}</option>)}</select></Field><Field label="比较条件"><select value={condition.operator} onChange={(event) => updateScenarioCondition(condition.id, { operator: event.target.value as ScenarioOperator })} disabled={scenarioAnalysisStatus === 'running'}><option value="greater-than">大于</option><option value="greater-than-or-equal">大于等于</option><option value="less-than">小于</option><option value="less-than-or-equal">小于等于</option><option value="equal">等于</option><option value="between">介于</option></select></Field><div className="form-grid form-grid--2"><Field label={condition.operator === 'between' ? '下限' : '阈值'}><input type="number" value={condition.lower} disabled={scenarioAnalysisStatus === 'running'} onChange={(event) => { setScenarioConditions((current) => current.map((item) => item.id === condition.id ? { ...item, lower: event.target.value } : item)); clearScenarioAnalysis(); }} /></Field>{condition.operator === 'between' && <Field label="上限"><input type="number" value={condition.upper} disabled={scenarioAnalysisStatus === 'running'} onChange={(event) => { setScenarioConditions((current) => current.map((item) => item.id === condition.id ? { ...item, upper: event.target.value } : item)); clearScenarioAnalysis(); }} /></Field>}</div></section>)}</section><aside className="dialog-summary"><ScenarioResultPanel result={result!} analysis={scenarioResult} error={scenarioAnalysisError} audit={scenarioMappingAudit} retainedTrials={retainedScenarioTrials} status={scenarioAnalysisStatus} /></aside></div>}
      </Modal>;
    }
    if (dialog === 'tornado-analysis') {
      const result = simulation.result;
      const low = Number(tornadoLowPercentile) / 100;
      const high = Number(tornadoHighPercentile) / 100;
      const percentileError = !Number.isFinite(low) || !Number.isFinite(high) || !(low >= 0 && low < high && high <= 1)
        ? '请输入满足 0 ≤ 低分位 < 高分位 ≤ 100 的数值。'
        : '';
      const formalSourceTask = executionMode === 'server' ? serverTaskState.task : null;
      const formalSourceError = executionMode === 'server' && (!result || !formalSourceTask || formalSourceTask.status !== 'succeeded' || formalSourceTask.model.version !== currentModelVersion || formalSourceTask.completedTrials !== formalSourceTask.requestedTrials || formalSourceTask.errorCount !== 0 || adoptedServerSimulationTasks.get(result) !== formalSourceTask)
        ? '正式服务端龙卷风分析只能绑定当前已采用、完整成功且模型版本一致的普通服务端仿真任务；导入或离线快照仅可展示和导出。'
        : '';
      const baseTornadoSourceError = runState.status !== 'completed' ? '当前仿真尚未以成功终态完成。' : tornadoSourceDiagnostic(result, tornadoTargetId);
      const tornadoSourceError = baseTornadoSourceError;
      const canAnalyze = Boolean(!formalSourceError && !tornadoSourceError && result && result.assumptions && Object.keys(result.assumptions).length && result.forecasts[tornadoTargetId] && !percentileError && !(executionMode === 'server' && tornadoServerTask && ['queued', 'running', 'paused'].includes(tornadoServerTask.status)));
      const invalidateTornado = () => invalidateTornadoExecution();
      const cancelTornado = () => {
        if (tornadoUiStatus !== 'running') return;
        if (executionMode === 'server') {
          const task = tornadoServerTaskRef.current;
          if (!task) return;
          tornadoRunTokenRef.current += 1;
          tornadoServerAbortRef.current?.abort();
          setTornadoUiStatus('cancelling');
          void taskApi.cancelTask(task.id, { reason: '用户取消正式服务端龙卷风分析任务。' }).then((cancelled) => {
            if (tornadoServerTaskRef.current?.id !== cancelled.id) return;
            tornadoServerTaskRef.current = cancelled;
            setTornadoServerTask(cancelled);
            setTornadoResult(null); setTornadoProgress(null);
            setTornadoAnalysisError('正式服务端龙卷风分析已取消；不采用部分结果。');
            setTornadoUiStatus('failed');
          }).catch((cancelError) => {
            if (tornadoServerTaskRef.current?.id !== task.id) return;
            tornadoServerTaskRef.current = null;
            setTornadoServerTask(null); setTornadoResult(null); setTornadoProgress(null);
            setTornadoAnalysisError(cancelError instanceof Error ? cancelError.message : '取消正式服务端龙卷风分析失败。');
            setTornadoUiStatus('failed');
          });
          return;
        }
        tornadoCancelRef.current = true;
        setTornadoUiStatus('cancelling');
        setTornadoAnalysisError('');
        notify('已请求在当前假设边界取消；正在生成同一运行的部分审计。', 'warning');
      };
      const closeTornado = () => {
        if (tornadoUiStatus === 'running' || tornadoUiStatus === 'cancelling') invalidateTornadoExecution();
        setDialog(null);
      };
      const runTornado = async () => {
        if (!result || !canAnalyze) return;
        const token = ++tornadoRunTokenRef.current;
        const runTargetId = tornadoTargetId;
        const runLow = low;
        const runHigh = high;
        const expectedTotalItems = Object.keys(result.assumptions).length;
        const yieldEvery = Math.max(1, Math.ceil(expectedTotalItems / 50));
        let lastCompletedItems = 0;
        let lastPercent = 0;
        tornadoCancelRef.current = false;
        setTornadoResult(null);
        setTornadoProgress({ completedItems: 0, totalItems: expectedTotalItems, phase: 'validating', percent: 0 });
        setTornadoAnalysisError('');
        setTornadoUiStatus('running');
        if (executionMode === 'server') {
          if (!formalSourceTask) return;
          const existingTask = tornadoServerTaskRef.current;
          const submit = existingTask && ['failed', 'cancelled'].includes(existingTask.status)
            ? taskApi.retryTask(existingTask.id)
            : createTornadoServerTask({ sourceTaskId: formalSourceTask.id, requestedTrials: expectedTotalItems, targetForecastId: runTargetId, lowPercentile: runLow, highPercentile: runHigh, metadata: { kind: 'cbw-open-model-tornado', modelHash: currentModelHash } });
          try {
            const task = await submit;
            if (token !== tornadoRunTokenRef.current) {
              if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '龙卷风任务已被新的上下文取代。' }).catch(() => undefined);
              return;
            }
            tornadoServerTaskRef.current = task;
            setTornadoServerTask(task);
            const controller = new AbortController();
            tornadoServerAbortRef.current?.abort();
            tornadoServerAbortRef.current = controller;
            const watched = await taskApi.watchTask(task.id, { signal: controller.signal, onTask: (nextTask) => {
              if (token !== tornadoRunTokenRef.current) return;
              tornadoServerTaskRef.current = nextTask;
              setTornadoServerTask(nextTask);
              setTornadoProgress({ completedItems: nextTask.completedTrials, totalItems: nextTask.requestedTrials, phase: nextTask.status === 'succeeded' ? 'completed' : 'items', percent: nextTask.requestedTrials ? nextTask.completedTrials / nextTask.requestedTrials * 100 : 0 });
            } });
            if (token !== tornadoRunTokenRef.current) return;
            tornadoServerTaskRef.current = watched.task;
            setTornadoServerTask(watched.task);
            if (watched.task.status === 'cancelled') { setTornadoResult(null); setTornadoAnalysisError('正式服务端龙卷风分析已取消；不采用部分结果。'); setTornadoUiStatus('failed'); return; }
            if (watched.task.status === 'failed') { setTornadoResult(null); setTornadoAnalysisError(watched.task.error?.message ?? '正式服务端龙卷风任务失败。'); setTornadoUiStatus('failed'); return; }
            if (watched.task.status !== 'succeeded') throw new Error('服务端龙卷风任务未进入成功终态。');
            const record = await taskApi.getTornadoResult(watched.task.id);
            if (token !== tornadoRunTokenRef.current) return;
            const next = record.result;
            const lineageDiagnostic = record.taskId !== watched.task.id || record.model.id !== watched.task.model.id || record.model.version !== watched.task.model.version || watched.task.model.version !== currentModelVersion || watched.task.randomSeed !== 0 || watched.task.requestedTrials !== expectedTotalItems || watched.task.completedTrials !== expectedTotalItems || watched.task.errorCount !== 0 || next.sourceRunId !== result.runId || next.configuration.targetForecastId !== runTargetId || next.configuration.lowPercentile !== runLow || next.configuration.highPercentile !== runHigh || next.processedItems !== watched.task.completedTrials || next.totalItems !== watched.task.requestedTrials ? '服务端龙卷风结果的任务、模型、来源、配置或计数不一致。' : undefined;
            const diagnostic = lineageDiagnostic ?? tornadoResultDiagnostic(next, result, runTargetId, runLow, runHigh);
            setTornadoResult(diagnostic ? null : next); setTornadoAnalysisError(diagnostic ?? ''); setTornadoUiStatus(diagnostic ? 'failed' : 'completed');
            if (!diagnostic) setTornadoProgress({ completedItems: expectedTotalItems, totalItems: expectedTotalItems, phase: 'completed', percent: 100 });
          } catch (serverError) {
            if (token !== tornadoRunTokenRef.current) return;
            setTornadoResult(null); setTornadoProgress(null); setTornadoAnalysisError(serverError instanceof Error ? serverError.message : '正式服务端龙卷风分析失败。'); setTornadoUiStatus('failed');
          }
          return;
        }
        try {
          const next = await analyzeTornadoAsync(result, { targetForecastId: runTargetId, lowPercentile: runLow, highPercentile: runHigh }, {
            yieldEvery,
            shouldCancel: () => tornadoCancelRef.current || token !== tornadoRunTokenRef.current,
            onProgress: (candidate) => {
              if (token !== tornadoRunTokenRef.current) return;
              const expectedPercent = candidate.totalItems > 0 ? candidate.completedItems / candidate.totalItems * 100 : 100;
              if (!Number.isSafeInteger(candidate.completedItems)
                || !Number.isSafeInteger(candidate.totalItems)
                || candidate.totalItems !== expectedTotalItems
                || candidate.completedItems < 0
                || candidate.completedItems > candidate.totalItems
                || !Number.isFinite(candidate.percent)
                || candidate.percent < 0
                || candidate.percent > 100
                || !(['validating', 'items', 'completed', 'cancelled'] as const).includes(candidate.phase)
                || !approximatelyEqual(candidate.percent, expectedPercent)
                || candidate.completedItems < lastCompletedItems
                || candidate.percent < lastPercent) throw new Error('龙卷风异步进度不是有限、单调且与已处理假设计数一致的值。');
              lastCompletedItems = candidate.completedItems;
              lastPercent = candidate.percent;
              setTornadoProgress({ ...candidate });
            },
          });
          if (token !== tornadoRunTokenRef.current) return;
          tornadoCancelRef.current = false;
          if (next.stopped === true && next.terminationReason === 'cancelled') {
            const diagnostic = tornadoCancelledResultDiagnostic(next, result, runTargetId, runLow, runHigh);
            setTornadoResult(diagnostic ? null : next);
            setTornadoAnalysisError(diagnostic ?? '');
            setTornadoUiStatus(diagnostic ? 'failed' : 'cancelled');
            notify(diagnostic ?? `龙卷风分析已取消，保留 ${next.processedItems ?? 0} / ${next.totalItems ?? expectedTotalItems} 个假设的运行审计。`, diagnostic ? 'error' : 'warning');
            return;
          }
          const diagnostic = tornadoResultDiagnostic(next, result, runTargetId, runLow, runHigh);
          setTornadoResult(diagnostic ? null : next);
          setTornadoAnalysisError(diagnostic ?? '');
          setTornadoUiStatus(diagnostic ? 'failed' : 'completed');
          notify(diagnostic ?? '龙卷风分析已基于当前仿真试验完成。', diagnostic ? 'error' : 'success');
        } catch (error) {
          if (token !== tornadoRunTokenRef.current) return;
          tornadoCancelRef.current = false;
          const message = error instanceof Error ? error.message : '龙卷风分析失败。';
          setTornadoResult(null);
          setTornadoProgress(null);
          setTornadoAnalysisError(message);
          setTornadoUiStatus('failed');
          notify(message, 'error');
        }
      };
      if (executionMode === 'server' && result && (tornadoUiStatus === 'running' || tornadoUiStatus === 'cancelling')) return <Modal title="龙卷风图" subtitle={`${workbook.name} · 正式服务端任务`} icon={<ChartNoAxesCombined size={20} />} onClose={closeTornado} size="wide" footer={<><Button onClick={cancelTornado} disabled={tornadoUiStatus !== 'running'}>{tornadoUiStatus === 'cancelling' ? '正在取消…' : '取消分析'}</Button><span className="footer-spacer" /><Button onClick={closeTornado}>关闭</Button></>}><div data-execution-mode="server" data-task-source="formal-server-task" data-task-id={tornadoServerTask?.id ?? ''} data-task-status={tornadoServerTask?.status ?? 'preparing'} data-source-task-id={formalSourceTask?.id ?? ''} data-completed-items={tornadoServerTask?.completedTrials ?? 0} data-requested-items={tornadoServerTask?.requestedTrials ?? Object.keys(result.assumptions).length}><TornadoResultView analysis={null} source={result} targetId={tornadoTargetId} lowPercentile={low} highPercentile={high} status={tornadoUiStatus} error={tornadoAnalysisError} progress={tornadoProgress} /></div></Modal>;
      if (executionMode === 'server' && formalSourceError && !(tornadoResult && tornadoUiStatus === 'completed')) return <Modal title="龙卷风图" subtitle={`${workbook.name} · 正式服务端来源门禁`} icon={<ChartNoAxesCombined size={20} />} onClose={closeTornado} size="wide" footer={<><span className="footer-spacer" /><Button onClick={closeTornado}>关闭</Button></>}><div className="notice notice--warning" role="alert" data-execution-mode="server" data-task-source="unavailable"><Info size={16} /><span>{formalSourceError}</span></div></Modal>;
      return <Modal title="龙卷风图" subtitle={`${workbook.name} · 基于真实试验序列`} icon={<ChartNoAxesCombined size={20} />} onClose={closeTornado} size="wide" footer={<><Button onClick={cancelTornado} disabled={tornadoUiStatus !== 'running'}>{tornadoUiStatus === 'cancelling' ? '正在取消…' : '取消分析'}</Button><span className="footer-spacer" /><Button onClick={closeTornado}>关闭</Button><Button variant="primary" disabled={!canAnalyze || tornadoUiStatus === 'running' || tornadoUiStatus === 'cancelling'} onClick={() => { void runTornado(); }}>{tornadoUiStatus === 'running' || tornadoUiStatus === 'cancelling' ? '分析中…' : tornadoUiStatus === 'completed' || tornadoUiStatus === 'cancelled' ? '重新执行分析' : '执行分析'}</Button></>}>
        {tornadoSourceError || !result ? <SimulationResultGate result={result} diagnostic={tornadoSourceError} onStart={startSimulation} /> : <div className="tornado-layout"><section className="form-stack"><Field label="目标预测"><select value={tornadoTargetId} onChange={(event) => { setTornadoTargetId(event.target.value); invalidateTornado(); }}>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><div className="form-grid form-grid--2"><Field label="低分位（%）" error={percentileError}><input type="number" min="0" max="99" value={tornadoLowPercentile} onChange={(event) => { setTornadoLowPercentile(event.target.value); invalidateTornado(); }} /></Field><Field label="高分位（%）"><input type="number" min="1" max="100" value={tornadoHighPercentile} onChange={(event) => { setTornadoHighPercentile(event.target.value); invalidateTornado(); }} /></Field></div>{formalSourceError && <div className="notice notice--warning" role="status" data-execution-mode="server" data-task-source="historical-snapshot"><Info size={16} /><span>{formalSourceError}</span></div>}<div className="notice notice--info"><Info size={16} /><span>每个假设分别取低/高分位试验子集，以目标预测整体均值为零轴，按影响绝对值降序显示。异步执行按假设边界响应取消；自主结果不声明 Oracle 一致。</span></div></section><aside className="dialog-summary tornado-summary"><TornadoResultView analysis={tornadoResult} source={result} targetId={tornadoTargetId} lowPercentile={low} highPercentile={high} status={tornadoUiStatus} error={tornadoAnalysisError} progress={tornadoProgress} /></aside></div>}
      </Modal>;
    }
    if (dialog === 'optquest') {
      const objectiveError = optimizationErrors.targetValue || optimizationErrors.target;
      return <Modal title="优化求解器" subtitle={`${workbook.name} · ${optimizationAlgorithmLabel(optimizationAlgorithm)}`} icon={<Target size={20} />} onClose={() => cancelOptimization(true)} size="large" footer={<><Button onClick={() => cancelOptimization()} disabled={optimizationUiStatus !== 'running'}>取消优化</Button><span className="footer-spacer" /><Button onClick={() => cancelOptimization(true)}>返回工作区</Button><Button variant="primary" disabled={!canRunOptimization || optimizationUiStatus === 'running'} onClick={() => { void runOptimization(); }}>{optimizationUiStatus === 'running' ? '正在求解…' : optimizationResult ? '重新运行优化' : '运行优化'}</Button></>}>
        <div className="optimization-layout">
          <aside className="optimization-steps" role="tablist" aria-label="优化步骤">{['Welcome', 'Decision Variables', 'Objectives', 'Constraints', 'Options', 'Results'].map((item, index, items) => <button key={item} type="button" id={`optimization-${item.toLowerCase().replace(/ /g, '-')}-tab`} role="tab" aria-controls="optimization-panel" aria-selected={optTab === item} tabIndex={optTab === item ? 0 : -1} className={optTab === item ? 'is-active' : ''} onClick={() => setOptTab(item)} onKeyDown={(event) => navigateTabList(event, index, items, setOptTab)}><span>{index + 1}</span>{wizardTabLabels[item]}</button>)}</aside>
          <section className="optimization-page" id="optimization-panel" role="tabpanel" aria-labelledby={`optimization-${optTab.toLowerCase().replace(/ /g, '-')}-tab`} tabIndex={0}>
            {optTab === 'Welcome' && <><span className="module-status">真实确定性计算可用</span><h3>配置优化模型</h3><Button disabled={optimizationUiStatus === 'running'} onClick={() => setDialog('risk-optimization')}>切换到风险网格优化</Button><p className="detail-copy">按假设期望值重算，不评估方案达标概率。使用当前工作簿 evaluator 执行{optimizationAlgorithm === 'deterministic-grid' ? '完整离散网格' : '预算内自适应'}搜索；非穷举运行只报告当前最佳候选。</p><Field label="优化名称" error={optimizationErrors.name}><input value={optimizationName} onChange={(event) => { setOptimizationName(event.target.value); setOptimizationResult(null); }} /></Field><div className="notice notice--info"><Info size={16} /><span>先完成算法、变量、目标、约束和最大评估次数设置，再运行优化。</span></div></>}
            {optTab === 'Decision Variables' && <div className="form-stack"><div className="section-heading"><div><span className="eyebrow">{optimizationAlgorithm === 'deterministic-grid' ? '离散搜索空间' : '离散或连续范围'}</span><h3>决策变量范围</h3></div><span>{decisions.length} 个变量</span></div>{!decisions.length && <p className="field__error" role="alert">{optimizationErrors.variables}</p>}<div className="optimization-variable-table"><div className="data-row data-row--header"><span>变量</span><span>下限</span><span>上限</span><span>步长</span><span>初始锚点</span></div>{optimizationRangeRows.map(({ item, range }, index) => <div className="optimization-variable-row" key={item.id}><strong>{item.name}</strong><input aria-label={`优化下限 · ${item.name}`} type="number" value={range.lower} onChange={(event) => setOptimizationRanges((current) => ({ ...current, [item.id]: { ...range, lower: event.target.value } }))} /><input aria-label={`优化上限 · ${item.name}`} type="number" value={range.upper} onChange={(event) => setOptimizationRanges((current) => ({ ...current, [item.id]: { ...range, upper: event.target.value } }))} /><input aria-label={`优化步长 · ${item.name}`} type="number" min="0" placeholder={optimizationAlgorithm === 'deterministic-adaptive' ? '连续' : undefined} value={range.step} onChange={(event) => setOptimizationRanges((current) => ({ ...current, [item.id]: { ...range, step: event.target.value } }))} /><input aria-label={`优化初始锚点 · ${item.name}`} type="number" value={range.initialValue} onChange={(event) => setOptimizationRanges((current) => ({ ...current, [item.id]: { ...range, initialValue: event.target.value } }))} />{optimizationRangeErrors[index].message && <span className="field__error" role="alert">{optimizationRangeErrors[index].message}</span>}</div>)}</div><div className="notice notice--neutral"><Info size={16} /><span>步长留空表示连续范围，仅确定性自适应搜索支持；初始锚点默认取当前决策单元格的有限值。</span></div></div>}
            {optTab === 'Objectives' && <div className="form-stack"><Field label="目标预测" error={optimizationErrors.target}><select value={optimizationTargetId} onChange={(event) => { setOptimizationTargetId(event.target.value); setOptimizationResult(null); }}><option value="">请选择</option>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="目标方向"><select value={optimizationDirection} onChange={(event) => { setOptimizationDirection(event.target.value as typeof optimizationDirection); setOptimizationResult(null); }}><option value="maximize">最大化</option><option value="minimize">最小化</option><option value="target">接近目标值</option></select></Field>{optimizationDirection === 'target' && <Field label="目标值" error={objectiveError}><input type="number" value={optimizationTargetValue} onChange={(event) => setOptimizationTargetValue(event.target.value)} /></Field>}<div className="section-heading"><div><span className="eyebrow">可选</span><h3>第二目标</h3></div><span>用于 Pareto 前沿</span></div><Field label="第二目标预测" error={optimizationErrors.additionalTarget}><select value={optimizationAdditionalTargetId} onChange={(event) => { setOptimizationAdditionalTargetId(event.target.value); setOptimizationResult(null); }}><option value="">不启用</option>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>{optimizationAdditionalTargetId && <Field label="第二目标方向"><select value={optimizationAdditionalDirection} onChange={(event) => { setOptimizationAdditionalDirection(event.target.value as typeof optimizationAdditionalDirection); setOptimizationResult(null); }}><option value="maximize">最大化</option><option value="minimize">最小化</option></select></Field>}</div>}
            {optTab === 'Constraints' && <div className="form-stack"><label className="toggle-row"><span><strong>启用约束</strong><small>只保留满足约束的组合</small></span><input type="checkbox" checked={optimizationConstraintEnabled} onChange={(event) => setOptimizationConstraintEnabled(event.target.checked)} /></label>{optimizationConstraintEnabled && <><Field label="约束预测" error={optimizationErrors.constraintForecast}><select value={optimizationConstraintForecastId} onChange={(event) => setOptimizationConstraintForecastId(event.target.value)}><option value="">请选择</option>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="运算符"><select value={optimizationConstraintOperator} onChange={(event) => setOptimizationConstraintOperator(event.target.value as typeof optimizationConstraintOperator)}><option value="less-than-or-equal">小于等于</option><option value="greater-than-or-equal">大于等于</option><option value="equal">等于</option><option value="between">介于</option></select></Field><div className="form-grid form-grid--2"><Field label={optimizationConstraintOperator === 'between' ? '下限' : '限制值'} error={optimizationErrors.constraintValue}><input type="number" value={optimizationConstraintValue} onChange={(event) => setOptimizationConstraintValue(event.target.value)} /></Field>{optimizationConstraintOperator === 'between' && <Field label="上限" error={optimizationErrors.constraintUpper}><input type="number" value={optimizationConstraintUpper} onChange={(event) => setOptimizationConstraintUpper(event.target.value)} /></Field>}</div></>}</div>}
            {optTab === 'Options' && <div className="form-stack"><Field label="搜索算法" hint="网格保持旧版默认；自适应支持连续范围与评估预算"><select value={optimizationAlgorithm} onChange={(event) => setOptimizationAlgorithm(event.target.value as OptimizationAlgorithm)}><option value="deterministic-grid">确定性网格搜索（默认）</option><option value="deterministic-adaptive">确定性自适应搜索</option></select></Field><Field label="最大评估次数" error={optimizationErrors.maximum} hint={optimizationAlgorithm === 'deterministic-grid' ? '网格候选数超过上限时不会开始计算' : '自适应搜索达到此预算后正常停止'}><input type="number" min="1" step="1" value={optimizationMaxEvaluations} onChange={(event) => setOptimizationMaxEvaluations(event.target.value)} /></Field><div className="notice notice--neutral"><Info size={16} /><span>最终算法：{optimizationAlgorithmLabel(optimizationAlgorithm)}。{optimizationAlgorithm === 'deterministic-grid' ? '按模型变量顺序完整评估离散网格。' : '按确定性锚点、低差异探索和局部细化顺序评估；结果默认非穷举。'}</span></div></div>}
            {optTab === 'Results' && <div data-execution-mode={executionMode} data-task-source={executionMode === 'server' ? 'formal-server-task' : 'explicit-offline'} data-task-id={optimizationServerTask?.id ?? ''} data-task-status={optimizationServerTask?.status ?? optimizationUiStatus} data-completed-work-units={optimizationServerTask?.completedTrials ?? ''} data-requested-work-units={optimizationServerTask?.requestedTrials ?? ''}><OptimizationResultPanel result={optimizationResultSignature === optimizationConfigurationSignature ? optimizationResult : null} error={optimizationError} status={optimizationResultSignature && optimizationResultSignature !== optimizationConfigurationSignature ? 'idle' : optimizationUiStatus} progress={optimizationProgress} context={optimizationResultContext} forecasts={forecasts} onExport={downloadOptimizationExport} /></div>}
          </section>
        </div>
      </Modal>;
    }
    if (dialog === 'predictor') {
      const methodLabels: Record<TimeSeriesMethod | 'multiple-linear-regression', string> = { auto: '自动比较', naive: '朴素法', 'moving-average': '移动平均', 'linear-trend': '线性趋势', holt: 'Holt 双指数', 'seasonal-naive': '季节性朴素', arima: 'ARIMA', 'seasonal-arima': '季节 ARIMA', 'single-exponential': '单指数平滑', 'double-moving-average': '双重移动平均', 'holt-winters-additive': 'Holt-Winters 加法', 'holt-winters-multiplicative': 'Holt-Winters 乘法', 'damped-trend': '阻尼趋势', 'multiple-linear-regression': '多元线性回归' };
      const predictorHistoryLength = predictorResult
        ? 'dependent' in predictorResult.definition ? predictorResult.definition.dependent.values.length : predictorResult.definition.values.length
        : 0;
      const predictorFuturePeriodLabels = predictorResult
        ? derivePredictorFuturePeriodLabels(predictorResult.source.periodLabels, predictorHistoryLength, predictorResult.forecasts)
        : null;
      const predictorTaskRunning = predictorUiStatus === 'running';
      const predictorTaskCompleted = predictorServerTask?.completedTrials ?? 0;
      const predictorTaskRequested = predictorServerTask?.requestedTrials ?? 0;
      const closePredictor = () => predictorTaskRunning ? cancelPredictor(true) : setDialog(null);
      return <Modal title="时间序列预测器" subtitle={`${workbook.name} · ${executionMode === 'server' ? '正式服务端自主预测' : '离线自主预测算法'}`} icon={<TrendingUp size={20} />} onClose={closePredictor} size="large" footer={<>{predictorTaskRunning && <Button onClick={() => cancelPredictor()}>取消预测</Button>}<span className="footer-spacer" /><Button onClick={closePredictor}>返回工作区</Button><Button variant="primary" disabled={!canRunPredictor || predictorTaskRunning} onClick={() => { void runPredictor(); }}>{predictorTaskRunning ? '预测任务运行中…' : predictorResult ? '重新预测' : '开始预测'}</Button></>}>
        <div className="predictor-layout" data-execution-mode={executionMode} data-task-source={predictorResultOrigin === 'snapshot' ? 'historical-snapshot' : predictorResultOrigin === 'server' || (executionMode === 'server' && predictorServerTask) ? 'formal-server-task' : executionMode === 'server' ? 'formal-server-ready' : 'explicit-offline'} data-task-id={predictorServerTask?.id ?? ''} data-task-status={predictorServerTask?.status ?? predictorUiStatus} data-completed-work-units={predictorTaskCompleted} data-requested-work-units={predictorTaskRequested}>
          <aside className="optimization-steps" role="tablist" aria-label="预测步骤">{['Welcome', 'Input Data', 'Methods', 'Options', 'Results'].map((item, index, items) => <button key={item} type="button" id={`predictor-${item.toLowerCase().replace(/ /g, '-')}-tab`} role="tab" aria-controls="predictor-panel" aria-selected={predictorTab === item} tabIndex={predictorTab === item ? 0 : -1} className={predictorTab === item ? 'is-active' : ''} onClick={() => setPredictorTab(item)} onKeyDown={(event) => navigateTabList(event, index, items, setPredictorTab)}><span>{index + 1}</span>{wizardTabLabels[item]}</button>)}</aside>
          <section className="optimization-page" id="predictor-panel" role="tabpanel" aria-labelledby={`predictor-${predictorTab.toLowerCase().replace(/ /g, '-')}-tab`} tabIndex={0}>
            {predictorTab === 'Results' && predictorTaskRunning && <div className="predictor-result" role="status" aria-live="polite"><div className="section-heading"><div><span className="eyebrow">正式服务端 Predictor</span><h3>{predictorServerTask ? serverTaskStatusLabels[predictorServerTask.status] : '正在准备版本化模型'}</h3></div><ResultBadge label={`${predictorTaskCompleted.toLocaleString('zh-CN')} / ${predictorTaskRequested.toLocaleString('zh-CN')} 工作单元`} /></div><progress aria-label="Predictor 服务端任务工作单元进度" value={predictorTaskCompleted} max={Math.max(1, predictorTaskRequested)} /><div className="notice notice--info"><Activity size={16} /><span>当前显示任务工作单元进度；成功采用结果后才显示实际预测、回测统计和图形。正式模式不会在浏览器执行预测或静默回退。</span></div></div>}
            {predictorTab === 'Results' && predictorExecutionError && !predictorResult && <div className="notice notice--warning" role="alert"><Info size={16} /><span>{predictorExecutionError}</span></div>}
            {predictorTab === 'Welcome' && <><span className="module-status">真实计算能力可用</span><h3>配置预测模型</h3><p className="detail-copy">从当前工作簿读取单序列或多变量历史数据，执行自主预测并生成预测区间。</p><fieldset className="segmented-field"><legend>模型类型</legend><div className="segmented"><button type="button" className={predictorMode === 'time-series' ? 'is-active' : ''} onClick={() => { setPredictorMode('time-series'); setPredictorResult(null); }}>单序列</button><button type="button" className={predictorMode === 'regression' ? 'is-active' : ''} onClick={() => { setPredictorMode('regression'); setPredictorResult(null); setPredictorPeriodColumn(''); setPredictorDependentColumn(''); setPredictorDriverColumns([]); }}>多元回归</button></div></fieldset><Field label="预测名称" error={predictorErrors.name}><input value={predictorName} onChange={(event) => { setPredictorName(event.target.value); setPredictorResult(null); }} /></Field><div className="notice notice--info"><Info size={16} /><span>{predictorMode === 'regression' ? '回归模式先预测各驱动变量，再用真实 OLS 模型计算因变量预测值和预测区间。' : '预测结果包含回测 MAE、RMSE、MAPE 和每个未来周期的上下区间。'}</span></div></>}
            {predictorTab === 'Input Data' && <div className="form-stack"><Field label={predictorMode === 'regression' ? '含标题的多变量区域' : '历史数据区域'} error={predictorErrors.range || predictorFormalRangeError} hint={predictorMode === 'regression' ? `已识别 ${predictorTable?.rowCount ?? 0} 行、${predictorTableColumns.length} 列` : `已识别 ${predictorValues.length} 个数值`}><input value={predictorRange} onChange={(event) => { setPredictorRangeTouched(true); setPredictorRange(event.target.value); setPredictorResult(null); setPredictorPeriodColumn(''); setPredictorDependentColumn(''); setPredictorDriverColumns([]); }} /></Field>{predictorMode === 'time-series' && <Field label="期间标签区域" error={predictorErrors.periodLabels} hint={predictorPeriodLabelRange.trim() ? `已识别 ${predictorPeriodLabels.length} 个标签，须与历史数值逐行对应` : '可选；留空时图表使用连续序号 1、2、3…'}><input value={predictorPeriodLabelRange} placeholder="例如：Sheet1!A2:A13" onChange={(event) => { setPredictorPeriodLabelRange(event.target.value); setPredictorResult(null); }} /></Field>}{predictorMode === 'regression' && predictorTable && predictorTableColumns.length >= 3 ? <><div className="form-grid form-grid--2"><Field label="期间列"><select value={selectedPeriodColumn} onChange={(event) => { setPredictorPeriodColumn(event.target.value); setPredictorDriverColumns([]); setPredictorResult(null); }}>{predictorTableColumns.map((item) => <option key={item.column} value={item.column}>{item.column} · {item.header}</option>)}</select></Field><Field label="因变量"><select value={selectedDependentColumn} onChange={(event) => { setPredictorDependentColumn(event.target.value); setPredictorDriverColumns([]); setPredictorResult(null); }}>{predictorTableColumns.filter((item) => item.column !== selectedPeriodColumn).map((item) => <option key={item.column} value={item.column}>{item.column} · {item.header}</option>)}</select></Field></div><fieldset className="segmented-field"><legend>驱动变量</legend><div className="radio-list">{predictorTableColumns.filter((item) => item.column !== selectedPeriodColumn && item.column !== selectedDependentColumn).map((item) => <label key={item.column}><input type="checkbox" checked={activeDriverColumns.includes(item.column)} onChange={(event) => { const current = activeDriverColumns; setPredictorDriverColumns(event.target.checked ? [...new Set([...current, item.column])] : current.filter((column) => column !== item.column)); setPredictorResult(null); }} />{item.column} · {item.header}</label>)}</div></fieldset><div className="fit-data-preview"><div className="fit-data-preview__heading"><strong>数据列</strong><span>{predictorTable.rowCount} 行完整观测</span></div><div className="fit-values">{predictorTableColumns.map((item) => <span key={item.column}><i>{item.column}</i>{item.header}</span>)}</div></div></> : <div className="fit-data-preview"><div className="fit-data-preview__heading"><strong>数据预览</strong><span>按区域顺序读取</span></div><div className="fit-values">{predictorValues.slice(0, 12).map((value, index) => <span key={`${value}-${index}`}><i>{index + 1}</i>{formatResultNumber(value)}</span>)}</div></div>}</div>}
            {predictorTab === 'Methods' && <div className="form-stack"><Field label={predictorMode === 'regression' ? '驱动变量预测方法' : '预测方法'}><select value={predictorMethod} onChange={(event) => { setPredictorMethod(event.target.value as TimeSeriesMethod); setPredictorResult(null); }}>{(Object.entries(methodLabels) as Array<[string, string]>).filter(([id]) => id !== 'multiple-linear-regression').map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></Field>{predictorMode === 'time-series' && predictorMethod === 'holt' && <div className="form-stack" aria-label="Holt 参数配置"><Field label="参数来源"><select aria-label="Holt 参数来源" value={predictorHoltParameterMode} onChange={(event) => { setPredictorHoltParameterMode(event.target.value as 'estimated' | 'fixed'); setPredictorResult(null); }}><option value="estimated">自主估计</option><option value="fixed">固定参数复放</option></select></Field>{predictorHoltParameterMode === 'fixed' && <><div className="form-grid form-grid--2" aria-label="固定 Holt 参数"><Field label="Alpha" error={predictorErrors.holtParameters}><input aria-label="固定 Holt alpha" type="number" min="0" max="1" step="any" value={predictorHoltAlpha} onChange={(event) => { setPredictorHoltAlpha(event.target.value); setPredictorResult(null); }} /></Field><Field label="Beta"><input aria-label="固定 Holt beta" type="number" min="0" max="1" step="any" value={predictorHoltBeta} onChange={(event) => { setPredictorHoltBeta(event.target.value); setPredictorResult(null); }} /></Field></div><div className="notice notice--neutral"><Info size={16} /><span>固定参数复放会跳过自主 Holt 参数估计；用于可移植复算，不等于自动优化器或 Oracle parity。</span></div></>}</div>}{predictorMethod === 'arima' && <><Field label="ARIMA 阶数"><select value={predictorArimaOrder} onChange={(event) => { setPredictorArimaOrder(event.target.value as SupportedArimaOrderValue); setPredictorResult(null); }}>{predictorArimaOrderOptions.map((order) => <option value={order} key={order}>ARIMA({order})</option>)}</select></Field><label className="check-row"><input type="checkbox" checked={predictorArimaIncludeConstant} onChange={(event) => { setPredictorArimaIncludeConstant(event.target.checked); setPredictorResult(null); }} /> 估计差分常数项</label></>}{predictorMethod === 'seasonal-arima' && <><div className="notice notice--info sarima-order-summary" data-sarima-order={`SARIMA(${seasonalArimaP},${seasonalArimaD},${seasonalArimaQ})(${seasonalArimaSeasonalP},${seasonalDifference},${seasonalMovingAverage})[${predictorSeasonLength}]`}><Info size={16} /><span>当前配置：SARIMA({seasonalArimaP},{seasonalArimaD},{seasonalArimaQ})({seasonalArimaSeasonalP},{seasonalDifference},{seasonalMovingAverage})[{predictorSeasonLength}]。</span><span>非季节 p、q 与季节 P、Q 取 0、1、2；差分 d、D 取 0、1。所有阶数均由自主内核校验。</span></div><div className="form-grid form-grid--2 sarima-order-grid"><Field label="非季节 AR 阶数 p"><select value={predictorSeasonalAr} onChange={(event) => { setPredictorSeasonalAr(event.target.value as '0' | '1' | '2'); setPredictorResult(null); }}><option value="0">0</option><option value="1">1（默认）</option><option value="2">2</option></select></Field><Field label="非季节差分阶数 d"><select value={predictorSeasonalDifferenceOrder} onChange={(event) => { setPredictorSeasonalDifferenceOrder(event.target.value as '0' | '1'); setPredictorResult(null); }}><option value="0">0（默认）</option><option value="1">1</option></select></Field><Field label="非季节 MA 阶数 q"><select value={predictorSeasonalMa} onChange={(event) => { setPredictorSeasonalMa(event.target.value as '0' | '1' | '2'); setPredictorResult(null); }}><option value="0">0</option><option value="1">1</option><option value="2">2</option></select></Field><Field label="季节 AR 阶数 P"><select value={predictorSeasonalP} onChange={(event) => { setPredictorSeasonalP(event.target.value as '0' | '1' | '2'); setPredictorResult(null); }}><option value="0">0</option><option value="1">1（默认）</option><option value="2">2</option></select></Field><Field label="季节差分"><select value={predictorSeasonalDifference} onChange={(event) => { setPredictorSeasonalDifference(event.target.value as '0' | '1'); setPredictorResult(null); }}><option value="0">不使用季节差分 · SARIMA(1,0,0)(1,0,0)[s]</option><option value="1">使用季节差分 · SARIMA(1,0,0)(1,1,0)[s]</option></select></Field><Field label="季节移动平均"><select value={predictorSeasonalMovingAverage} onChange={(event) => { setPredictorSeasonalMovingAverage(event.target.value as '0' | '1' | '2'); setPredictorResult(null); }}><option value="0">不使用季节 MA · SARIMA(1,0,0)(1,D,0)[s]</option><option value="1">使用一阶季节 MA SARIMA(1,0,0)(1,D,1)[s]</option><option value="2">使用二阶季节 MA SARIMA(1,0,0)(1,D,2)[s]</option></select></Field></div>{predictorErrors.seasonalOrder && <div className="notice notice--warning" role="alert"><Info size={16} /><span>{predictorErrors.seasonalOrder}</span></div>}</> }<Field label="季节周期" error={predictorErrors.season} hint="自动比较、季节性朴素法和季节 ARIMA 使用此周期"><input type="number" min="2" value={predictorSeasonLength} onChange={(event) => { setPredictorSeasonLength(event.target.value); setPredictorResult(null); }} /></Field><Field label="移动平均窗口" error={predictorErrors.movingWindow}><input type="number" min="1" value={predictorMovingWindow} onChange={(event) => { setPredictorMovingWindow(event.target.value); setPredictorResult(null); }} /></Field><div className="notice notice--neutral"><Info size={16} />{predictorMethod === 'arima' ? <><span>当前自主实现支持非季节性 ARIMA(1,0,0)、ARIMA(2,0,0)、ARIMA(0,1,1) 和 ARIMA(1,1,2)，使用条件最小二乘拟合并按多步误差累积生成预测区间。</span><span>同时支持 p、q 为 0..2 且 d 为 0..1 的其他低阶组合；超过边界会返回中文诊断。</span><span>关闭常数项可复现无漂移的 Custom ARIMA 配置。</span></> : predictorMethod === 'seasonal-arima' ? <><span>当前自主实现支持季节 ARIMA(1,0,0)(1,0,0)[s]、季节差分 SARIMA(1,0,0)(1,1,0)[s] 和一阶季节移动平均 SARIMA(1,0,0)(1,D,1)[s]；使用显式季节周期和条件最小二乘拟合。</span><span>当前配置的 SARIMA 阶数会原样传入自主通用内核；p、q、P、Q 为 0..2，d、D 为 0..1。</span><span>不支持的高阶规格或季节差分后样本不足会显示中文诊断。</span></> : <span>{predictorMode === 'regression' ? '驱动变量按所选方法分别预测；因变量使用含截距的 OLS 回归及 Student-t 预测区间。' : '自动比较按回测 RMSE 选择方法；季节性检测使用周期自相关。'}</span>}</div>{(predictorMethod === 'arima' || predictorMethod === 'seasonal-arima') && <div className="form-stack" aria-label="ARIMA 参数配置"><Field label="参数来源"><select aria-label="ARIMA 参数来源" value={predictorArimaParameterMode} onChange={(event) => { setPredictorArimaParameterMode(event.target.value as 'estimated' | 'fixed'); setPredictorResult(null); }}><option value="estimated">自主估计</option><option value="fixed">固定参数复放</option></select></Field>{predictorMethod === 'seasonal-arima' && <label className="check-row"><input type="checkbox" checked={predictorArimaIncludeConstant} onChange={(event) => { setPredictorArimaIncludeConstant(event.target.checked); setPredictorResult(null); }} /> 包含常数项</label>}{predictorArimaParameterMode === 'fixed' && <div className="form-grid form-grid--2" aria-label="固定 ARIMA 参数"><Field label="截距" error={predictorErrors.fixedParameters}><input aria-label="固定 ARIMA 截距" type="number" step="any" disabled={!predictorArimaIncludeConstant} value={predictorArimaIncludeConstant ? predictorFixedIntercept : '0'} onChange={(event) => { setPredictorFixedIntercept(event.target.value); setPredictorResult(null); }} /></Field>{predictorFixedNonSeasonalAr.map((value, index) => <Field label={`非季节 AR(${index + 1})`} key={`ar-${index}`}><input aria-label={`固定非季节 AR 参数 ${index + 1}`} type="number" step="any" value={value} onChange={(event) => { setPredictorFixedNonSeasonalAr((values) => values.map((item, itemIndex) => itemIndex === index ? event.target.value : item)); setPredictorResult(null); }} /></Field>)}{predictorFixedNonSeasonalMa.map((value, index) => <Field label={`非季节 MA(${index + 1})`} key={`ma-${index}`}><input aria-label={`固定非季节 MA 参数 ${index + 1}`} type="number" step="any" value={value} onChange={(event) => { setPredictorFixedNonSeasonalMa((values) => values.map((item, itemIndex) => itemIndex === index ? event.target.value : item)); setPredictorResult(null); }} /></Field>)}{predictorFixedSeasonalAr.map((value, index) => <Field label={`季节 AR(${index + 1})`} key={`sar-${index}`}><input aria-label={`固定季节 AR 参数 ${index + 1}`} type="number" step="any" value={value} onChange={(event) => { setPredictorFixedSeasonalAr((values) => values.map((item, itemIndex) => itemIndex === index ? event.target.value : item)); setPredictorResult(null); }} /></Field>)}{predictorFixedSeasonalMa.map((value, index) => <Field label={`季节 MA(${index + 1})`} key={`sma-${index}`}><input aria-label={`固定季节 MA 参数 ${index + 1}`} type="number" step="any" value={value} onChange={(event) => { setPredictorFixedSeasonalMa((values) => values.map((item, itemIndex) => itemIndex === index ? event.target.value : item)); setPredictorResult(null); }} /></Field>)}</div>}{predictorArimaParameterMode === 'fixed' && <div className="notice notice--neutral"><Info size={16} /><span>固定参数复放会跳过自主参数估计；它用于可移植复算，不等于自动估计或 Oracle parity。</span></div>}</div>}</div>}
            {predictorTab === 'Options' && <div className="form-stack"><Field label="预测周期数" error={predictorErrors.horizon}><input type="number" min="1" max="1000" value={predictorHorizon} onChange={(event) => { setPredictorHorizon(event.target.value); setPredictorResult(null); }} /></Field><Field label="置信水平" error={predictorErrors.confidence} hint="使用 0 到 1 之间的小数"><input type="number" min="0.01" max="0.99" step="0.01" value={predictorConfidence} onChange={(event) => { setPredictorConfidence(event.target.value); setPredictorResult(null); }} /></Field></div>}
            {predictorTab === 'Results' && (predictorResult && predictorResultForExport ? <div className="predictor-result"><div className="section-heading"><div><span className="eyebrow">预测结果</span><h3>{predictorResult.selectedMethod === 'arima' ? `ARIMA(${predictorResult.definition.arimaOrder?.p ?? 1},${predictorResult.definition.arimaOrder?.d ?? 0},${predictorResult.definition.arimaOrder?.q ?? 0})` : methodLabels[predictorResult.selectedMethod]}</h3></div><ResultBadge label={`${predictorResult.forecasts.length} 个未来周期`} /></div><dl className="optimization-summary"><dt>MAE</dt><dd>{formatResultNumber(predictorResult.metrics.mae)}</dd><dt>RMSE</dt><dd>{formatResultNumber(predictorResult.metrics.rmse)}</dd><dt>MAPE</dt><dd>{predictorResult.metrics.mape.toFixed(2)}%</dd>{predictorResult.selectedMethod === 'multiple-linear-regression' ? <><dt>R²</dt><dd>{formatResultNumber(predictorResult.rSquared)}</dd><dt>调整 R²</dt><dd>{formatResultNumber(predictorResult.adjustedRSquared)}</dd><dt>残差标准误</dt><dd>{formatResultNumber(predictorResult.residualStandardError)}</dd><dt>残差自由度</dt><dd>{predictorResult.degreesOfFreedom.toLocaleString('zh-CN')}</dd></> : <><dt>季节性</dt><dd>{predictorResult.seasonalDetected ? '已识别' : '未识别'}</dd></>}</dl>{predictorResult.selectedMethod === 'multiple-linear-regression' && <><div className="optimization-evaluations"><div><span>变量</span><span>系数</span><span>t 统计量</span></div>{predictorResult.coefficients.map((coefficient) => <div key={coefficient.predictorId}><span>{coefficient.predictorName}</span><strong>{formatResultNumber(coefficient.value)}</strong><span>{formatResultNumber(coefficient.tStatistic)}</span></div>)}</div><div className="notice notice--neutral"><Info size={16} /><span>系数表与拟合统计均来自当前区域的 OLS 回归；每个未来因变量预测均使用对应驱动变量的真实预测值。</span></div></>}<div className="optimization-evaluations"><div><span>周期</span><span>预测值</span><span>区间</span></div>{predictorResult.forecasts.map((point, index) => <div key={point.period}><span>{predictorFuturePeriodLabels?.[index] ?? point.period}</span><strong>{formatResultNumber(point.value)}</strong><span>{formatResultNumber(point.lower)} 至 {formatResultNumber(point.upper)}</span></div>)}</div><PredictorLineage result={predictorResult} /><div className="notice notice--success"><Check size={16} /><span>{predictorResult.selectedMethod === 'multiple-linear-regression' ? '预测结果来自当前工作簿历史数据和自主多元线性回归算法。' : '预测结果来自当前工作簿历史数据和自主时间序列算法。'}</span></div></div> : predictorResult ? <div className="trend-diagnostic predictor-result-diagnostic" role="status"><TrendingUp size={26} /><p>{predictorExportAudit.diagnostic}</p></div> : <EmptyState icon={<TrendingUp size={28} />} title="尚未生成预测" text="完成数据源、方法和选项配置后点击“开始预测”。" />)}
          </section>
        </div>
      </Modal>;
    }
    return (
      <Modal title="帮助与关于" subtitle="水晶球网页版" icon={<CircleHelp size={20} />} onClose={() => setDialog(null)} size="wide" footer={<><span className="footer-spacer" /><Button variant="primary" onClick={() => setDialog(null)}>关闭</Button></>}>
        <HelpContent />
      </Modal>
    );
  };

  return (
    <div className="app-shell">
      <header className="titlebar">
        <button className="app-mark" onClick={() => setDialog('welcome')} title="打开项目选择"><Sparkles size={16} /><strong>水晶球网页版</strong><span>风险分析与决策平台</span></button>
        <div className="quick-access" aria-label="快速访问工具栏">{draftError && <span role="alert">{draftError}</span>}{restoredWorkspace && <span data-testid="workspace-restored">已恢复本地草稿</span>}<IconButton label="导出开放模型" onClick={exportCurrentModel}><Save size={14} /></IconButton><IconButton label="导出 Excel 工作簿" onClick={exportCurrentWorkbookXlsx}><FileDown size={14} /></IconButton><IconButton label="撤销" disabled={!editHistory.past.length} onClick={() => restoreEdit('undo')}><Undo2 size={14} /></IconButton><IconButton label="重做" disabled={!editHistory.future.length} onClick={() => restoreEdit('redo')}><Redo2 size={14} /></IconButton></div>
        <button type="button" onClick={() => setServerLibraryOpen(true)}>服务端模型与历史任务</button><div className="document-title"><strong>{workbook.file}</strong><span>{hostBusinessContext ? `${hostBusinessContext.project.id} · ${hostBusinessContext.stage.name} · ${hostBusinessContext.baseline.version}` : '开放模型 · 当前项目'}</span></div>
        <div className="window-actions"><IconButton label="帮助" onClick={() => setDialog('help')}><HelpCircle size={15} /></IconButton><IconButton label="最小化" disabled><Minus size={15} /></IconButton><IconButton label="最大化" disabled><Square size={13} /></IconButton><IconButton label="关闭当前项目" onClick={() => setDialog('welcome')}><X size={15} /></IconButton></div>
      </header>
      <nav className="ribbon-tabs" aria-label="功能区选项卡">
        <button className="file-tab" onClick={() => setDialog('welcome')}>文件</button>
        {['Home', 'Crystal Ball', 'Data', 'View', 'Tools', 'Help'].map((tab) => <button key={tab} className={ribbonTab === tab ? 'is-active' : ''} onClick={() => setRibbonTab(tab)}>{ribbonTabLabels[tab]}</button>)}
        <span className="ribbon-tabs__context"><i className={cx('status-dot', runState.status)} />{runContextLabel}</span>
      </nav>
      <section className="ribbon">{renderRibbon()}</section>
      <div className="formula-bar">{hiddenGridCellCount > 0 && <span role="alert">{hiddenGridCellCount} 个单元格超出 {GRID_RANGE_LABEL} 编辑范围，完整数据仍参与计算和导出。</span>}{isFrozenStage(cells) && <span title={`来源阶段：${cells.XFA2?.value}；模型版本：${cells.XFA3?.value}；时间：${cells.XFA4?.value}；记录责任人：${cells.XFA5?.value}`} role="status">{auditStageSnapshot(cells) ? '已冻结阶段快照 · 只读' : '阶段快照校验失败'}</span>}
        <IconButton label={sideOpen ? '收起工作簿导航器' : '展开工作簿导航器'} onClick={() => setSideOpen((value) => !value)}>{sideOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</IconButton>
        <input className="name-box" aria-label="单元格地址" defaultValue={selectedAddress} key={selectedAddress} onKeyDown={handleAddressInput} />
        <span className="formula-fx">公式</span>
        <input className="formula-input" aria-label="公式栏" value={formulaDraft} onChange={(event) => setFormulaDraft(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && updateSelectedCell()} />
        <IconButton label="应用公式栏内容" onClick={updateSelectedCell}><ChevronsRight size={16} /></IconButton>
      </div>
      <main className={cx('workspace', !sideOpen && 'workspace--collapsed')}>
        <WorkbookNavigator
          workbooks={availableWorkbooks}
          workbook={workbook}
          activeSheet={activeSheet}
          selectedAddress={selectedAddress}
          selectedCell={selectedCell}
          kindLabels={kindLabels}
          kindShort={kindShort}
          onCollapse={() => setSideOpen(false)}
          onSelectWorkbook={switchWorkbook}
          onSelectSheet={(sheet) => { if (sheet !== activeSheet) invalidateServerTask('已切换工作表。'); dispatchProject({ type: 'select-sheet', sheet }); }}
          onSelectObject={selectObject}
          onRenameObject={renameObject}
          onDeleteObject={deleteObject}
        />
        <section className="sheet-area" aria-label={`${activeSheet} 工作表`}>
          <div className="grid-scroll grid-scroll--univer" data-grid-renderer="univer-oss">
            <GridRendererBoundary resetKey={`${workbook.id}:${activeSheet}`}>
              <Suspense fallback={<div className="grid-renderer-loading" role="status">正在加载 Univer OSS 工作表…</div>}>
                <UniverWorkbookGrid
                  workbookName={workbook.name}
                  sheetName={activeSheet}
                  cells={cells}
                  mergedRanges={session.mergedRanges[activeSheet] ?? []}
                  selectedAddress={selectedAddress}
                  zoom={zoom}
                  columns={colLabels}
                  onSelectAddress={setSelectedAddress}
                  onCommitCells={commitWorksheetChanges}
                />
              </Suspense>
            </GridRendererBoundary>
          </div>
          <WorkbookSheetTabs onAddSheet={() => manageWorksheet('add')} onRenameSheet={() => manageWorksheet('rename')} onDeleteSheet={() => manageWorksheet('delete')} onFreezeStage={() => manageWorksheet('freeze')} sheets={workbook.sheets} activeSheet={activeSheet} onSelectSheet={(sheet) => { if (sheet !== activeSheet) invalidateServerTask('已切换工作表。'); dispatchProject({ type: 'select-sheet', sheet }); }} />
        </section>
      </main>
      <footer className="statusbar" aria-live="polite"><div><span className={cx('status-dot', executionMode === 'server' ? serverTaskState.task?.status ?? (serverTaskState.error ? 'failed' : 'queued') : runState.status)} />{statusbarRunLabel}{schedule && <strong> · 按期率 {(100*schedule.probability).toFixed(2)}%（{schedule.attained}/{schedule.total}）</strong>}{hasUsableSimulationResult && !runState.result?.samplingVersion && <strong> · 历史结果待复核</strong>}<span className="status-divider" />试验 {displayedTrial.toLocaleString()} / {displayedMaxTrials.toLocaleString()}<span className="status-divider" />错误 {displayedErrors.toLocaleString()}<span className="status-divider" />假设 {assumptions.length} · 决策 {decisions.length} · 预测 {forecasts.length}</div><div className="status-engine">{executionMode === 'server' ? '服务端任务 · 自主计算内核' : '离线自主计算内核'} {simulation.result?.engineVersion ?? ENGINE_VERSION}</div><div className="zoom-control"><IconButton label="缩小" onClick={() => setZoom((value) => Math.max(80, value - 10))}><ZoomOut size={14} /></IconButton><input type="range" min="80" max="130" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} aria-label="工作表缩放" /><span>{zoom}%</span><IconButton label="放大" onClick={() => setZoom((value) => Math.min(130, value + 10))}><ZoomIn size={14} /></IconButton></div></footer>
      {toast && <div className={cx('toast', `toast--${toast.tone}`)} role="status" key={toast.id}><span>{toast.message}</span><IconButton label="关闭通知" onClick={() => setToast(null)}><X size={14} /></IconButton></div>}
      {renderDialog()}{serverLibraryOpen && <Modal title="服务端模型与历史任务" onClose={() => setServerLibraryOpen(false)} size="large"><ServerLibrary api={taskApi} modelId={workbook.id} onModel={openPublishedModel} onTask={restoreHistoryTask} /></Modal>}
    </div>
  );
}

function Welcome({ workbooks: books, selected, onOpen, onImport, onImportXlsx, onInspectOracle, onMigrate, onHelp }: { workbooks: WorkbookModel[]; selected: string; onOpen: (id: string) => void; onImport: (file: File) => void; onImportXlsx: (file: File) => void; onInspectOracle: (file: File) => void; onMigrate: () => void; onHelp: () => void }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [applicationType, setApplicationType] = useState('Quality assurance');
  const [accessibility, setAccessibility] = useState(false);
  const [pendingSelected, setPendingSelected] = useState(selected);
  // Keep imported workbooks available to the workspace, but reserve the
  // welcome catalogue for built-in GJB 5000B entry models.
  const matchingCatalogBooks = books.filter((book) => book.id.startsWith('gjb-') && /^GJB\s*5000B\s*\//i.test(book.category));
  const catalogBooks = matchingCatalogBooks.length ? matchingCatalogBooks : workbooks;
  const categories = ['All', ...Array.from(new Set(catalogBooks.map((book) => book.category.split(' / ')[0])))];
  const visible = catalogBooks.filter((book) => (category === 'All' || book.category.startsWith(category)) && `${book.name} ${book.description}`.toLowerCase().includes(search.toLowerCase()));
  const active = catalogBooks.find((book) => book.id === pendingSelected) ?? catalogBooks[0];
  const gjbPracticeArea = (book: WorkbookModel) => {
    const categoryLabel = book.category.split(' / ')[1];
    if (/GJB\s*5000B/i.test(book.category)) return categoryLabel ? `GJB 5000B · ${categoryLabel}` : 'GJB 5000B';
    if (/GJB\s*5000B/i.test(book.source ?? '') || /GJB\s*5000B/i.test(book.sourceFocus ?? '')) return book.sourceFocus ?? book.source;
    return undefined;
  };
  const activePracticeArea = gjbPracticeArea(active);
  return <div className="welcome-layout"><aside className="welcome-sidebar"><span className="eyebrow">项目入口</span><h3>GJB5000B 业务模型</h3><p>选择一个可计算的 GJB 5000B 业务模型，或导入已有模型文件。</p><label className="import-model-button"><FileDown size={15} /><span>导入 .cbw.json</span><input type="file" accept=".json,.cbw.json,application/json" aria-label="导入开放模型" onChange={(event) => { const file = event.target.files?.[0]; if (file) void onImport(file); event.target.value = ''; }} /></label><label className="import-model-button"><FileDown size={15} /><span>导入标准 Excel</span><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-label="导入标准 Excel 工作簿" onChange={(event) => { const file = event.target.files?.[0]; if (file) void onImportXlsx(file); event.target.value = ''; }} /></label><label className="import-model-button"><FileDown size={15} /><span>识别 Oracle 工作簿</span><input type="file" accept=".xlsx,.xlsm" aria-label="识别 Oracle 工作簿" onChange={(event) => { const file = event.target.files?.[0]; if (file) void onInspectOracle(file); event.target.value = ''; }} /></label><button type="button" className="import-model-button" onClick={onMigrate}><FileDown size={15} />旧工作簿迁移</button><label className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索 GJB5000B 业务模型" /></label><div className="category-list">{categories.map((item) => <button key={item} onClick={() => setCategory(item)} className={category === item ? 'is-active' : ''}>{item === 'All' ? '全部' : item}</button>)}</div><div className="welcome-legal"><Info size={15} /><span>计算内核和开放模型格式均为自主实现。</span></div></aside><section className="welcome-main"><div className="welcome-heading"><div><span className="eyebrow">开始建模</span><h3>GJB5000B 业务模型</h3></div><span>{visible.length} 个模型</span></div><div className="welcome-intro"><div className="welcome-intro__brand"><span className="welcome-intro__mark"><Sparkles size={20} /></span><div><strong>GJB5000B 风险分析工作区</strong><small>质量保证、软件工程与项目管理分析流程</small></div></div><div className="welcome-intro__steps"><span><b>1</b>定义质量、进度与成本对象</span><span><b>2</b>启动仿真与预测</span><span><b>3</b>查看风险与决策结果</span></div></div><div className="welcome-launch-row"><section className="welcome-launch-panel" aria-label="GJB5000B 应用类型与资源"><div className="welcome-launch-panel__heading"><span className="eyebrow">GJB5000B</span><strong>软件工程与质量保证工作区</strong></div><fieldset className="welcome-radio-group"><legend>业务应用类型</legend><label><input type="radio" name="welcome-application-type" checked={applicationType === 'Quality assurance'} onChange={() => setApplicationType('Quality assurance')} /> 软件过程能力与质量保证</label><label><input type="radio" name="welcome-application-type" checked={applicationType === 'Project management'} onChange={() => setApplicationType('Project management')} /> 软件项目进度与成本</label><label><input type="radio" name="welcome-application-type" checked={applicationType === 'Reliability and risk'} onChange={() => setApplicationType('Reliability and risk')} /> 软件产品可靠性与风险</label><label className="welcome-accessibility"><input type="checkbox" checked={accessibility} onChange={(event) => setAccessibility(event.target.checked)} /> 启用辅助功能选项</label></fieldset><div className="welcome-resources"><span>资源</span><button type="button" onClick={onHelp}>GJB5000B 实施参考</button><button type="button" onClick={onHelp}>过程能力评价指南</button><button type="button" onClick={onHelp}>计算与数据安全说明</button></div></section><section className="welcome-quick-actions" aria-label="快速启动"><span className="eyebrow">快速启动</span><button type="button" onClick={() => onOpen(active.id)}><span className="welcome-quick-actions__icon"><Sparkles size={25} /></span><span><strong>启动 GJB5000B 分析</strong><small>打开当前 GJB5000B 业务模型</small></span><ChevronRight size={16} /></button><button type="button" onClick={() => onOpen(active.id)}><span className="welcome-quick-actions__icon"><Table2 size={25} /></span><span><strong>打开工作簿</strong><small>进入工作表与质量对象定义</small></span><ChevronRight size={16} /></button><button type="button" onClick={() => onOpen(active.id)}><span className="welcome-quick-actions__icon"><FolderOpen size={25} /></span><span><strong>打开所选模板</strong><small>进入当前 GJB5000B 业务场景</small></span><ChevronRight size={16} /></button></section></div><div className="workbook-cards">{visible.map((book) => { const practiceArea = gjbPracticeArea(book); return <button className={cx('workbook-card', pendingSelected === book.id && 'is-selected')} key={book.id} onClick={() => setPendingSelected(book.id)} onDoubleClick={() => onOpen(book.id)}><span className="workbook-card__icon"><Table2 size={23} /></span><div className="workbook-card__heading"><strong>{book.name}</strong></div><small>{book.category}</small><p>{book.description}</p><span>{book.sheets.length} 个工作表 · {book.objects.filter((o) => o.kind === 'assumption').length} 个假设 · {book.objects.filter((o) => o.kind === 'decision').length} 个决策 · {book.objects.filter((o) => o.kind === 'forecast').length} 个预测</span>{practiceArea && <small className="workbook-card__source">业务依据：{practiceArea}</small>}</button>; })}</div><div className="welcome-preview"><div><span className="eyebrow">已选模型</span><h3>{active.file}</h3><p>{active.description}</p>{activePracticeArea && <small>业务依据：{activePracticeArea} · 分析重点：{active.sourceFocus}</small>}</div><Button variant="primary" onClick={() => onOpen(active.id)}><FolderOpen size={15} /> 打开模型</Button></div></section></div>;
}

function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="empty-state"><span>{icon}</span><h3>{title}</h3><p>{text}</p>{action && <div>{action}</div>}</div>;
}

function ResultsGate({ onStart }: { onStart: () => void }) {
  return <EmptyState icon={<ChartNoAxesCombined size={32} />} title="尚无计算结果" text="启动蒙特卡洛计算后，可查看预测分布、统计量和百分位数。" action={<Button variant="primary" onClick={onStart}><Play size={15} /> 开始计算</Button>} />;
}

function SimulationResultGate({ result, diagnostic, onStart }: { result?: SimulationResult | null; diagnostic?: string; onStart: () => void }) {
  if (!result) return <ResultsGate onStart={onStart} />;
  return <div className="chart-frame" role="status" aria-live="polite"><ResultLineage result={result} compact /><div className="chart-data-diagnostic"><ChartNoAxesCombined size={26} /><div><strong>当前结果不可用</strong><p>{diagnostic ?? '当前运行没有可用于报告或提取的完整结果。'}</p><small>完成试验 {result.completedTrials.toLocaleString('zh-CN')} / {result.requestedTrials.toLocaleString('zh-CN')} · 计算错误 {result.calculationErrors.toLocaleString('zh-CN')}</small></div></div><div className="result-gate-actions"><Button variant="primary" onClick={onStart}><Play size={15} /> 重新计算</Button></div></div>;
}

const serverTaskStatusLabels: Record<TaskStatus, string> = {
  queued: '排队中',
  running: '运行中',
  paused: '已暂停（服务端）',
  cancelled: '已取消',
  succeeded: '计算完成',
  failed: '执行失败',
};

function ServerTaskStatusPanel({
  task,
  loading,
  error,
  readiness,
  onStart,
  onCheckReadiness,
  onCancel,
  onRetry,
  onReset,
  onOpenPreferences,
}: {
  task: SimulationTask | null;
  loading: boolean;
  error: string;
  readiness: ServerReadinessState;
  onStart: () => void;
  onCheckReadiness: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onReset: () => void;
  onOpenPreferences: () => void;
}) {
  const status = task?.status;
  const active = status === 'queued' || status === 'running' || status === 'paused';
  const progress = task && task.requestedTrials > 0 ? Math.min(100, Math.max(0, task.completedTrials / task.requestedTrials * 100)) : 0;
  const idleLabel = loading ? '正在提交任务' : readiness.status === 'checking' ? '正在检查服务端' : readiness.status === 'ready' ? '服务端就绪' : '服务端不可用';
  const label = status ? serverTaskStatusLabels[status] : error ? '服务端任务不可用' : idleLabel;
  const idleDescription = loading
    ? '正在登记项目与模型版本并提交后台任务。'
    : readiness.status === 'checking'
      ? '正在读取服务端 /ready 状态。'
      : readiness.status === 'ready'
        ? '任务服务及其持久化依赖已通过就绪检查。'
        : '任务服务尚未通过就绪检查；请查看下方诊断。';
  const headerDescription = !task && error ? '服务端任务请求失败；请查看下方诊断后重试。' : idleDescription;
  const idleError = !task && readiness.status === 'unavailable' ? readiness.message || '任务服务尚未就绪。' : '';
  const canStart = !active && !loading && readiness.status === 'ready' && status !== 'failed' && status !== 'cancelled';
  return <section className="server-task-status" aria-label="服务端运行状态" data-server-task-status={status ?? readiness.status}>
    <header className="server-task-status__header"><span className={cx('server-task-status__mark', (active || loading || readiness.status === 'checking') && 'is-active', (status === 'failed' || (!task && readiness.status === 'unavailable')) && 'is-error', (status === 'succeeded' || (!task && readiness.status === 'ready')) && 'is-success')} aria-hidden="true">{active || loading || readiness.status === 'checking' ? <Activity size={25} /> : status === 'succeeded' || (!task && readiness.status === 'ready') ? <Check size={25} /> : status === 'failed' || (!task && readiness.status === 'unavailable') ? <Info size={25} /> : <Clock3 size={25} />}</span><div><h2>{label}</h2><p>{task ? `试验 ${task.completedTrials.toLocaleString('zh-CN')} / ${task.requestedTrials.toLocaleString('zh-CN')} · 错误 ${task.errorCount.toLocaleString('zh-CN')}` : headerDescription}</p></div></header>
    {task && <><div className="server-task-status__progress" role="progressbar" aria-label={`服务端任务进度 ${Math.round(progress)}%`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} aria-valuetext={`已完成 ${task.completedTrials} / ${task.requestedTrials}`}><i style={{ width: `${progress}%` }} /></div><dl className="server-task-status__details"><div><dt>任务标识</dt><dd title={task.id}>{task.id}</dd></div><div><dt>运行谱系</dt><dd>{task.lineage.attempt} / {task.lineage.rootTaskId}</dd></div><div><dt>随机种子</dt><dd>{task.randomSeed}</dd></div><div><dt>状态</dt><dd>{label}</dd></div></dl></>}
    {error && <div className="notice notice--danger" role="alert"><Info size={16} /><span>{error}</span></div>}
    {idleError && !error && <div className="notice notice--danger" role="alert"><Info size={16} /><span>{idleError}</span></div>}
    {status === 'succeeded' && !error && <div className="notice notice--success" role="status"><Check size={16} /><span>服务端结果已通过谱系校验并进入结果区域。</span></div>}
    {status === 'cancelled' && <div className="notice notice--warning" role="status"><Info size={16} /><span>任务已取消，不保留部分结果；如需计算请重新启动或重试。</span></div>}
    {status === 'paused' && <div className="notice notice--info" role="status"><Info size={16} /><span>正式服务端模式不提供暂停/继续或单步控制；请等待任务完成或取消任务。</span></div>}
    <div className="server-task-status__actions">{(status === undefined || status === 'succeeded') && <Button variant="primary" onClick={onStart} disabled={!canStart}><Play size={15} /> {status === 'succeeded' ? '重新计算' : '开始计算'}</Button>}{!task && readiness.status === 'unavailable' && <Button onClick={onCheckReadiness}><RefreshCcw size={15} /> 重新检查</Button>}<Button variant={active ? 'primary' : undefined} onClick={onCancel} disabled={!active}><Square size={15} /> 取消任务</Button><Button variant={status === 'failed' || status === 'cancelled' ? 'primary' : undefined} onClick={onRetry} disabled={status !== 'failed' && status !== 'cancelled'}><RefreshCcw size={15} /> 重试</Button><Button onClick={onReset} disabled={!task && !error}><RotateCcw size={15} /> 重置</Button></div>
    <div className="panel-footer-link"><button type="button" className="text-button" onClick={onOpenPreferences}><Settings2 size={16} /> <span>运行偏好</span></button><span className="server-task-status__mode">服务端正式模式 · 无浏览器静默回退</span></div>
  </section>;
}

type RunPrefs = {
  trials: string; seed: string; sampleSize: string; method: string; speed: string; stopErrors: boolean; precision: boolean; sameSequence: boolean; storeValues: boolean; correlations: boolean; assumeZeroes: boolean; macros: boolean; showPanel: boolean; leaveOpen: boolean; percentile: string; format: string; capability: boolean;
};
type SetRunPrefs = React.Dispatch<React.SetStateAction<RunPrefs>>;

function PreferenceSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="preference-section"><div><h3>{title}</h3><p>{description}</p></div><div className="preference-section__content">{children}</div></section>;
}
function PreferenceTrials({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <><PreferenceSection title="试验控制" description="设置蒙特卡洛计算的最大试验次数。"><Field label="最大试验次数" error={Number(prefs.trials) <= 0 ? '必须大于 0。' : undefined}><input type="number" value={prefs.trials} onChange={(e) => setPrefs((p) => ({ ...p, trials: e.target.value }))} /></Field></PreferenceSection><PreferenceSection title="停止条件" description="计算错误可立即终止当前任务。"><label className="check-row"><input type="checkbox" checked={prefs.stopErrors} onChange={(e) => setPrefs((p) => ({ ...p, stopErrors: e.target.checked }))} /> 计算错误时停止</label><label className="check-row"><input type="checkbox" checked={prefs.precision} disabled /> 精度收敛控制（统计增强阶段）</label></PreferenceSection></>;
}
function PreferenceSampling({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <><PreferenceSection title="抽样方法" description="选择可复现的蒙特卡洛或拉丁超立方抽样。"><fieldset className="radio-list"><label><input type="radio" name="sampling" checked={prefs.method === 'Monte Carlo'} onChange={() => setPrefs((p) => ({ ...p, method: 'Monte Carlo' }))} /> 蒙特卡洛</label><label><input type="radio" name="sampling" checked={prefs.method === 'Latin Hypercube'} onChange={() => setPrefs((p) => ({ ...p, method: 'Latin Hypercube' }))} /> 拉丁超立方</label></fieldset></PreferenceSection><PreferenceSection title="随机序列" description="固定随机种子可使计算结果完全复现。"><div className="form-grid form-grid--2"><Field label="随机种子"><input type="number" value={prefs.seed} disabled={!prefs.sameSequence} onChange={(e) => setPrefs((p) => ({ ...p, seed: e.target.value }))} /></Field><Field label="每批样本数量"><input type="number" value={prefs.sampleSize} disabled /></Field></div><label className="check-row"><input type="checkbox" checked={prefs.sameSequence} onChange={(e) => setPrefs((p) => ({ ...p, sameSequence: e.target.checked }))} /> 使用相同随机数序列</label></PreferenceSection></>;
}
function PreferenceSpeed({ executionMode, setExecutionMode, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs; executionMode: ExecutionMode; setExecutionMode: React.Dispatch<React.SetStateAction<ExecutionMode>> }) {
  return <PreferenceSection title="运行模式" description="正式模式默认提交任务服务；浏览器计算仅在明确选择离线模式后启用。"><div className="option-cards execution-mode-cards"><button type="button" className={executionMode === 'server' ? 'is-selected' : ''} aria-pressed={executionMode === 'server'} onClick={() => { setExecutionMode('server'); setPrefs((p) => ({ ...p, speed: 'Normal' })); }}><Server size={21} /><strong>服务端正式模式</strong><span>版本化模型、后台 Worker、SSE 进度</span></button><button type="button" className={executionMode === 'offline' ? 'is-selected' : ''} aria-pressed={executionMode === 'offline'} onClick={() => { setExecutionMode('offline'); setPrefs((p) => ({ ...p, speed: 'Normal' })); }}><MonitorDown size={21} /><strong>离线浏览器模式</strong><span>仅主动选择后在当前浏览器分批计算</span></button></div><div className="notice notice--info"><Info size={16} /><span>{executionMode === 'server' ? '当前为服务端正式模式。服务不可用、认证失败或谱系不一致时会明确失败，不会静默切换到离线计算。' : '当前为离线模式；结果只保留在本次浏览器会话中，不代表服务端任务结果。'}</span></div></PreferenceSection>;
}
function PreferenceOptions({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <PreferenceSection title="常规选项" description="运行控制和结果存储行为。"><div className="toggle-list"><label className="toggle-row"><span><strong>保留假设值</strong><small>用于敏感性、散点和结果追溯</small></span><input type="checkbox" checked disabled /></label><label className="toggle-row"><span><strong>显示控制面板</strong><small>开始计算时自动打开进度窗口</small></span><input type="checkbox" checked={prefs.showPanel} onChange={(e) => setPrefs((p) => ({ ...p, showPanel: e.target.checked }))} /></label><label className="toggle-row"><span><strong>启用相关性</strong><small>高斯 Copula 支持蒙特卡洛与拉丁超立方抽样</small></span><input type="checkbox" checked={prefs.correlations} onChange={(e) => setPrefs((p) => ({ ...p, correlations: e.target.checked }))} /></label><label className="toggle-row"><span><strong>运行宏</strong><small>为保障安全，网页端不执行 VBA</small></span><input type="checkbox" checked={false} disabled /></label></div></PreferenceSection>;
}
function PreferenceStatistics({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <><PreferenceSection title="百分位数" description="设置结果窗口中的标签方向。"><div className="form-grid form-grid--2"><Field label="方向"><select value={prefs.percentile} onChange={(e) => setPrefs((p) => ({ ...p, percentile: e.target.value }))}><option value="Above a value">高于某个值</option><option value="Below a value">低于某个值</option></select></Field><Field label="格式"><select value={prefs.format} onChange={(e) => setPrefs((p) => ({ ...p, format: e.target.value }))}><option value="Percentile">百分位数</option><option value="Probability">概率</option></select></Field></div></PreferenceSection><PreferenceSection title="过程能力指标" description="过程能力计算将在统计增强阶段提供。"><label className="check-row"><input type="checkbox" checked={false} disabled /> 计算过程能力指标</label></PreferenceSection></>;
}

type TrendPeriod = {
  label: string;
  lower: number;
  median: number;
  upper: number;
};

type TrendSeries = {
  id: string;
  name: string;
  unit?: string;
  intervalLabel: string;
  source: string;
  periods: TrendPeriod[];
};

type TrendChartData = {
  series: TrendSeries[];
  labels: string[];
  unit?: string;
  intervalLabel: string;
  source: 'simulation-series-trend' | 'simulation-result-time-series' | 'simulation-series-and-result-time-series';
};

const trendUnavailableMessage = '当前仿真趋势数据不可用';
type ExplicitSimulationTrend = NonNullable<SimulationSeries['trend']>;

function explicitSimulationTrendsAgree(left: ExplicitSimulationTrend, right: ExplicitSimulationTrend) {
  const leftUnit = left.unit?.trim() || undefined;
  const rightUnit = right.unit?.trim() || undefined;
  return !(left.unit !== undefined && leftUnit === undefined)
    && !(right.unit !== undefined && rightUnit === undefined)
    && leftUnit === rightUnit
    && left.periods.length === right.periods.length
    && left.periods.every((period, index) => {
      const candidate = right.periods[index];
      return candidate !== undefined
        && Object.is(period.label, candidate.label)
        && Object.is(period.p10, candidate.p10)
        && Object.is(period.p50, candidate.p50)
        && Object.is(period.p90, candidate.p90);
    });
}

function normalizeExplicitSimulationTrend(trend: ExplicitSimulationTrend): { periods: TrendPeriod[]; labels: string[]; unit?: string } | null {
  if (!Array.isArray(trend.periods) || trend.periods.length === 0) return null;
  const periods = trend.periods.map((period): TrendPeriod | null => {
    const label = typeof period.label === 'number'
      ? Number.isFinite(period.label) ? String(period.label) : ''
      : typeof period.label === 'string' ? period.label.trim() : '';
    if (!label || !Number.isFinite(period.p10) || !Number.isFinite(period.p50) || !Number.isFinite(period.p90)
      || period.p10 > period.p50 || period.p50 > period.p90) return null;
    return { label, lower: period.p10, median: period.p50, upper: period.p90 };
  });
  if (periods.some((period): period is null => period === null)) return null;
  const resolvedPeriods = periods as TrendPeriod[];
  const labels = resolvedPeriods.map((period) => period.label);
  if (new Set(labels).size !== labels.length) return null;
  const unit = trend.unit?.trim() || undefined;
  if (trend.unit !== undefined && unit === undefined) return null;
  return { periods: resolvedPeriods, labels, unit };
}

function resolveTrendChartData(series: SimulationSeries[], result: SimulationResult): TrendChartData | null {
  if (series.length === 0 || new Set(series.map((item) => item.id)).size !== series.length) return null;
  const intervalLabel = 'P10–P90 确定性区间';
  const resolved = series.map((item): { series: TrendSeries; labels: string[]; source: TrendChartData['source'] } | null => {
    const seriesTrend = item.trend;
    const resultTrend = result.timeSeries?.[item.id];
    if (!seriesTrend && !resultTrend) return null;
    if (seriesTrend && resultTrend && !explicitSimulationTrendsAgree(seriesTrend, resultTrend)) return null;
    const normalized = normalizeExplicitSimulationTrend(seriesTrend ?? resultTrend!);
    if (!normalized) return null;
    const seriesUnit = item.unit?.trim() || undefined;
    if ((item.unit !== undefined && seriesUnit === undefined)
      || (normalized.unit !== undefined && seriesUnit !== undefined && normalized.unit !== seriesUnit)) return null;
    const unit = normalized.unit ?? seriesUnit;
    const source = seriesTrend && resultTrend
      ? 'simulation-series-and-result-time-series'
      : seriesTrend ? 'simulation-series-trend' : 'simulation-result-time-series';
    return {
      series: {
        id: item.id,
        name: item.name,
        unit,
        intervalLabel,
        source,
        periods: normalized.periods,
      },
      labels: normalized.labels,
      source,
    };
  });
  if (resolved.some((item): item is null => item === null)) return null;
  const resolvedSeries = resolved as Array<{ series: TrendSeries; labels: string[]; source: TrendChartData['source'] }>;
  const labels = resolvedSeries[0]?.labels;
  const unit = resolvedSeries[0]?.series.unit;
  if (!labels || resolvedSeries.some((item) => item.series.unit !== unit
    || item.labels.length !== labels.length
    || item.labels.some((label, index) => label !== labels[index]))) return null;
  const sourceKinds = new Set(resolvedSeries.map((item) => item.source));
  const source = sourceKinds.size === 1
    ? resolvedSeries[0].source
    : 'simulation-series-and-result-time-series';
  return {
    series: resolvedSeries.map((item) => item.series),
    labels,
    unit,
    intervalLabel,
    source,
  };
}

function TrendUnavailable() {
  return <div className="trend-diagnostic" role="status"><LineChart size={26} /><p>{trendUnavailableMessage}。当前结果没有可核验且相互兼容的显式期间趋势元数据；系统不会把多个 Forecast、试验顺序或汇总统计当作期间。</p></div>;
}

function PredictorForecastDetailTable({ points, periodLabels, sourceUnit, confidenceLevel }: { points: PredictorResult['forecasts']; periodLabels: string[]; sourceUnit?: string; confidenceLevel: number }) {
  const intervalLabel = `${(confidenceLevel * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}% 置信区间`;
  return <div className="predictor-forecast-details" data-forecast-detail-count={points.length}>
    <table className="statistics-table" aria-label="Predictor 未来期间明细">
      <caption>未来预测期间 · 中位数与{intervalLabel}</caption>
      <thead><tr><th>顺序</th><th>期间</th><th>中位数</th><th>下限</th><th>上限</th><th>带宽</th><th>单位</th></tr></thead>
      <tbody>{points.map((point, index) => {
        const bandwidth = point.upper - point.lower;
        const periodLabel = periodLabels[index] ?? String(point.period);
        return <tr key={`${point.period}-${index}`} data-forecast-order={index + 1} data-period={point.period} data-period-label={periodLabel} data-median={point.value} data-lower={point.lower} data-upper={point.upper} data-bandwidth={bandwidth} data-unit={sourceUnit ?? ''}>
          <td>{index + 1}</td><th scope="row">{periodLabel}</th><td>{formatResultNumber(point.value)}</td><td>{formatResultNumber(point.lower)}</td><td>{formatResultNumber(point.upper)}</td><td>{formatResultNumber(bandwidth)}</td><td>{sourceUnit ?? '—'}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function derivePredictorFuturePeriodLabels(periodLabels: PredictorResult['source']['periodLabels'], historyLength: number, points: PredictorResult['forecasts']): string[] | null {
  if (periodLabels === undefined) return points.map((point) => String(point.period));
  if (!Array.isArray(periodLabels) || periodLabels.length !== historyLength || periodLabels.some((label) => (typeof label !== 'string' || !label.trim()))) return null;
  const numericLabels = periodLabels.map((label) => Number(label.trim()));
  const periodStep = numericLabels.length > 1 ? numericLabels[1]! - numericLabels[0]! : Number.NaN;
  if (!Number.isFinite(periodStep) || !(periodStep > 0)
    || numericLabels.some((label) => !Number.isFinite(label))
    || numericLabels.some((label, index) => index > 0 && !approximatelyEqual(label - numericLabels[index - 1]!, periodStep))) return null;
  const futureLabels = points.map((_, index) => numericLabels[numericLabels.length - 1]! + periodStep * (index + 1));
  return futureLabels.every(Number.isFinite) ? futureLabels.map(String) : null;
}

function formatPredictorPeriodLabel(label: string): string {
  const serial = Number(label);
  // Values such as 2020 are commonly plain period identifiers.  Restrict the
  // automatic date presentation to modern Excel serials to avoid relabeling
  // years and other small ordinal domains as calendar dates.
  if (!Number.isFinite(serial) || !Number.isInteger(serial) || serial < 10_000 || serial > 2_958_465) return label;
  const millisecondsPerDay = 86_400_000;
  const excelEpoch = Date.UTC(1899, 11, 30);
  const date = new Date(excelEpoch + serial * millisecondsPerDay);
  if (Number.isNaN(date.getTime())) return label;
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()];
  return `${date.getUTCDate()}-${month}`;
}

export type PredictorTrendPresentation = 'report-2d' | 'native-3d';

export function PredictorTrendWorkspace({ type, setType, result, diagnosticOverride, initialPresentation = 'report-2d' }: { type: ChartType; setType: (type: ChartType) => void; result: PredictorResult; diagnosticOverride?: string; initialPresentation?: PredictorTrendPresentation }) {
  const [presentation, setPresentation] = useState<PredictorTrendPresentation>(initialPresentation);
  const nativePresentation = presentation === 'native-3d';
  const points = result.forecasts;
  const sourceUnit = result.source.unit;
  const history = 'dependent' in result.definition ? result.definition.dependent.values : result.definition.values;
  const periodLabels = result.source.periodLabels;
  const hasConfiguredPeriodLabels = periodLabels !== undefined;
  const hasValidPeriodLabels = Array.isArray(periodLabels)
    && periodLabels.length === history.length
    && periodLabels.every((label) => (typeof label === 'string' && label.trim().length > 0) || (typeof label === 'number' && Number.isFinite(label)));
  const historicalPeriodLabels = hasValidPeriodLabels
    ? periodLabels.map((label) => typeof label === 'string' ? label.trim() : String(label))
    : history.map((_, index) => String(index + 1));
  const derivedFuturePeriodLabels = hasValidPeriodLabels ? derivePredictorFuturePeriodLabels(periodLabels, history.length, points) : null;
  const canDeriveFuturePeriodLabels = !hasConfiguredPeriodLabels || derivedFuturePeriodLabels !== null;
  const futurePeriodLabels = derivedFuturePeriodLabels ?? points.map((point) => String(point.period));
  const fitted = result.fittedValues;
  const hasLineage = Boolean(result.runId && result.modelHash && result.resultVersion && result.engineVersion && result.createdAt && !Number.isNaN(Date.parse(result.createdAt)));
  const hasValidConfidence = Number.isFinite(result.confidenceLevel) && result.confidenceLevel > 0 && result.confidenceLevel < 1;
  const hasPeriods = points.length > 0 && points.every((point) => Number.isFinite(point.period) && Number.isFinite(point.value) && Number.isFinite(point.lower) && Number.isFinite(point.upper) && point.lower <= point.value && point.value <= point.upper && Number.isFinite(point.upper - point.lower));
  const hasHistory = history.length > 0 && history.every(Number.isFinite);
  const hasFitted = fitted.length === history.length && fitted.length > 0 && fitted.every(Number.isFinite);
  const periodsInOrder = points.every((point, index) => point.period === history.length + index + 1);
  const methodComparisonDiagnostic = predictorMethodComparisonDiagnostic(result);
  const diagnostic = diagnosticOverride ?? (methodComparisonDiagnostic ?? (!hasLineage
    ? '预测结果谱系不完整，不能展示趋势图。请重新运行时间序列预测。'
    : !hasValidConfidence
      ? '预测结果置信水平无效，不能生成可核验的区间带。'
    : !hasHistory
      ? '预测结果缺少有限的历史实际值。'
    : !hasFitted
      ? '历史拟合值缺失或与历史实际值长度不一致。'
      : hasConfiguredPeriodLabels && !hasValidPeriodLabels
        ? '预测结果的期间标签无效或与历史实际值数量不一致。'
        : hasConfiguredPeriodLabels && !canDeriveFuturePeriodLabels
          ? '期间标签为文本或非等距数值，无法可靠推导未来期间；请使用连续等距数值标签，或留空并使用序号。'
    : !hasPeriods
      ? '预测结果缺少有效的期间、预测值或上下区间。'
      : !periodsInOrder
        ? '预测期间不是严格递增且连续的结果序列，不能生成可核验的趋势图。'
        : undefined));
  const valueExtent = [...history, ...fitted, ...points.flatMap((point) => [point.lower, point.value, point.upper])]
    .reduce(({ minimum, maximum }, value) => ({ minimum: Math.min(minimum, value), maximum: Math.max(maximum, value) }), { minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY });
  const minimum = Number.isFinite(valueExtent.minimum) ? valueExtent.minimum : 0;
  const maximum = Number.isFinite(valueExtent.maximum) ? valueExtent.maximum : 1;
  const extent = Math.max(Number.EPSILON, maximum - minimum);
  // Oracle Predictor's native report targets eight vertical intervals.  Using
  // the same target yields the observable Shampoo scale of 10,000..90,000
  // without hard-coding that example's values.
  const roughTickStep = extent / (nativePresentation ? 10 : 8);
  const tickMagnitude = 10 ** Math.floor(Math.log10(roughTickStep));
  const normalizedTickStep = roughTickStep / tickMagnitude;
  const tickStep = (normalizedTickStep <= 1 ? 1 : normalizedTickStep <= 2 ? 2 : normalizedTickStep <= 5 ? 5 : 10) * tickMagnitude;
  const yAxisMinimum = Math.floor(minimum / tickStep) * tickStep;
  const yAxisMaximum = Math.max(yAxisMinimum + tickStep, Math.ceil(maximum / tickStep) * tickStep);
  const yAxisTicks = Array.from({ length: Math.round((yAxisMaximum - yAxisMinimum) / tickStep) + 1 }, (_, index) => yAxisMinimum + index * tickStep);
  const totalPeriods = history.length + points.length;
  const xFor = (index: number) => nativePresentation
    ? index < history.length
      ? 104 + index * (340 / Math.max(1, history.length - 1))
      : 464 + (index - history.length) * (24 / Math.max(1, points.length - 1))
    : 58 + index * (452 / Math.max(1, totalPeriods - 1));
  const yFor = (value: number) => (nativePresentation ? 250 : 250) - normalizeFiniteValue(value, yAxisMinimum, yAxisMaximum) * (nativePresentation ? 208 : 220);
  const forecastStartX = xFor(history.length);
  const forecastBoundaryX = nativePresentation ? 454 : history.length > 0 ? (xFor(history.length - 1) + forecastStartX) / 2 : forecastStartX;
  const historyActualPoints = history.map((value, index) => `${xFor(index)},${yFor(value)}`).join(' ');
  const historyFittedPoints = fitted.map((value, index) => `${xFor(index)},${yFor(value)}`).join(' ');
  const upperPoints = points.map((point, index) => `${xFor(history.length + index)},${yFor(point.upper)}`).join(' ');
  const lowerPoints = [...points].reverse().map((point, reverseIndex) => `${xFor(history.length + points.length - reverseIndex - 1)},${yFor(point.lower)}`).join(' ');
  const forecastPoints = points.map((point, index) => `${xFor(history.length + index)},${yFor(point.value)}`).join(' ');
  const confidence = `${(result.confidenceLevel * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}% 置信区间`;
  const displayedPeriodLabels = [...historicalPeriodLabels, ...futurePeriodLabels];
  // Preserve the exact-label contract for normal Predictor horizons while
  // bounding SVG text nodes for very large imported histories.
  const maximumAxisLabels = displayedPeriodLabels.length <= 24 ? displayedPeriodLabels.length : 8;
  const labelStep = Math.max(1, Math.round(displayedPeriodLabels.length / maximumAxisLabels));
  const labelOffset = displayedPeriodLabels.length <= 24 ? 0 : labelStep - 1;
  const nativeLabelStep = Math.max(1, Math.floor(history.length / 10));
  const visiblePeriodLabels = displayedPeriodLabels.map((period, index) => ({ period: formatPredictorPeriodLabel(period), index })).filter(({ index }) => nativePresentation
    ? index < history.length && (index + 1) % nativeLabelStep === 0
    : (index - labelOffset) % labelStep === 0);
  const forecastMedians = points.map((point) => point.value);
  const forecastLowerBounds = points.map((point) => point.lower);
  const forecastUpperBounds = points.map((point) => point.upper);
  const forecastBandwidths = points.map((point) => point.upper - point.lower);
  const forecastOrders = points.map((_, index) => index + 1);
  const nativeSeasonLength = result.selectedMethod === 'seasonal-arima' && 'seasonalArimaOrder' in result.definition
    ? result.definition.seasonalArimaOrder?.seasonLength ?? 0
    : 0;
  const nativeSeasonWidth = history.length > 1 ? 340 / (history.length - 1) * nativeSeasonLength : 0;
  const nativeSeasonalBands = nativePresentation && Number.isSafeInteger(nativeSeasonLength) && nativeSeasonLength > 1
    && Number.isFinite(nativeSeasonWidth) && nativeSeasonWidth > 0
    ? Array.from({ length: Math.ceil((454 - 101) / (2 * nativeSeasonWidth)) + 1 }, (_, index) => {
      const right = 454 - (index * 2 + 1) * nativeSeasonWidth;
      const left = 454 - (index * 2 + 2) * nativeSeasonWidth;
      const clippedLeft = Math.max(101, left);
      const clippedRight = Math.min(454, right);
      return { index, x: clippedLeft, width: clippedRight - clippedLeft };
    }).filter((band) => Number.isFinite(band.x) && Number.isFinite(band.width) && band.width > 0)
    : [];
  return <div className="chart-workspace">
    <aside className="chart-sidebar">
      <span className="eyebrow">图表类型</span>
      {chartTypes.map((item) => <button key={item} className={type === item ? 'is-active' : ''} onClick={() => setType(item)}>{item === 'Forecast' ? <BarChart3 size={15} /> : item === 'Trend' ? <LineChart size={15} /> : item === 'Scatter' ? <MousePointer2 size={15} /> : <ChartNoAxesCombined size={15} />}{chartTypeLabels[item]}</button>)}
    </aside>
    <section className="chart-main">
      <div className="chart-title">
        <div><span className="eyebrow">趋势图表 · Predictor</span><h3>{diagnostic ? 'Predictor 结果不可用' : result.definition.name}</h3></div>
        {diagnostic ? <span className="result-badge result-badge--error">结果不可用</span> : <span className="result-badge">{points.length} 个未来期间</span>}
      </div>
      {!diagnostic && <><PredictorLineage result={result} /><PredictorMethodGallery result={result} /></>}
      {type === 'Trend' && !diagnostic ? <><label className="chart-render-profile predictor-presentation-control">图形呈现<select aria-label="Predictor 图形呈现" value={presentation} onChange={(event) => setPresentation(event.target.value as PredictorTrendPresentation)}><option value="report-2d">二维报告图</option><option value="native-3d">立体原生图</option></select></label><div className="chart-frame">
        <svg className={cx('result-chart predictor-report-chart', nativePresentation && 'predictor-native-3d-chart')} viewBox="0 0 546 326" role="img" aria-label="趋势计算结果" data-result-origin="predictor" data-evidence-provenance="product-derived" data-chart-contract="predictor-trend" data-render-contract={nativePresentation ? 'oracle-predictor-native-3d-compatible-1.0.0' : 'oracle-predictor-report-compatible-1.1.0'} data-render-profile={nativePresentation ? 'oracle-predictor-native-3d-autonomous' : 'oracle-predictor-report-autonomous'} data-presentation={presentation} data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion} data-series-id={result.seriesId ?? result.source.seriesId ?? ''} data-source-workbook-id={result.source.workbookId ?? ''} data-source-sheet={result.source.sheet ?? ''} data-source-range={result.source.range ?? ''} data-source-series-id={result.source.seriesId ?? ''} data-history-count={history.length} data-fitted-count={fitted.length} data-forecast-count={points.length} data-history-period-labels={JSON.stringify(historicalPeriodLabels)} data-forecast-period-labels={JSON.stringify(futurePeriodLabels)} data-period-labels={JSON.stringify(displayedPeriodLabels)} data-forecast-period-start={points[0]?.period ?? ''} data-forecast-boundary-x={forecastBoundaryX} data-confidence-level={result.confidenceLevel} data-interval-label={confidence} data-unit={sourceUnit ?? ''} data-forecast-orders={JSON.stringify(forecastOrders)} data-forecast-medians={JSON.stringify(forecastMedians)} data-forecast-lower-bounds={JSON.stringify(forecastLowerBounds)} data-forecast-upper-bounds={JSON.stringify(forecastUpperBounds)} data-forecast-bandwidths={JSON.stringify(forecastBandwidths)} data-period-count={displayedPeriodLabels.length} data-rendered-period-label-count={visiblePeriodLabels.length} data-plot-x={nativePresentation ? 101 : 50} data-plot-y={nativePresentation ? 42 : 30} data-plot-width={nativePresentation ? 390 : 465} data-plot-height={nativePresentation ? 208 : 220} data-history-x-minimum={nativePresentation ? 104 : 58} data-history-x-maximum={nativePresentation ? 444 : xFor(history.length - 1)} data-forecast-x-minimum={nativePresentation ? 464 : forecastStartX} data-forecast-x-maximum={nativePresentation ? 488 : xFor(totalPeriods - 1)} data-y-axis-minimum={yAxisMinimum} data-y-axis-maximum={yAxisMaximum} data-y-axis-tick-step={tickStep} data-y-axis-tick-count={yAxisTicks.length}>
          <title>{`${result.definition.name} · 历史实际值、历史拟合、未来期间中位数与${confidence}带`}</title>
          <rect className="predictor-chart-background" x="0.5" y="0.5" width="545" height="325" />
          <rect className="predictor-plot-background" x={nativePresentation ? 101 : 50} y={nativePresentation ? 42 : 30} width={nativePresentation ? 390 : 465} height={nativePresentation ? 208 : 220} />
          {nativeSeasonalBands.length > 0 && <g className="predictor-native-seasonal-bands" aria-hidden="true" data-season-length={nativeSeasonLength} data-season-width={nativeSeasonWidth} data-band-count={nativeSeasonalBands.length + 1}>{nativeSeasonalBands.map((band) => <rect className="predictor-native-seasonal-band" key={band.index} x={band.x} y="42" width={band.width} height="208" data-season-length={nativeSeasonLength} data-band-index={band.index} data-band-scope="history" />)}<rect className="predictor-native-seasonal-band predictor-native-seasonal-band--forecast" x="464" y="42" width="27" height="208" data-season-length={nativeSeasonLength} data-band-index="forecast" data-band-scope="forecast" /></g>}
          {nativePresentation && <g className="predictor-native-3d-plot" data-presentation="native-3d" data-perspective-depth="25" data-plot-left="101" data-plot-right="491" data-plot-top="42" data-plot-bottom="250"><g className="predictor-perspective-frame" aria-hidden="true"><path className="predictor-perspective-wall predictor-perspective-wall--left" d="M101 35 L126 43 V242 L101 250 Z" /><path className="predictor-perspective-wall predictor-perspective-wall--top" d="M101 35 H491 L481 43 H126 Z" /><path className="predictor-perspective-wall predictor-perspective-wall--right" d="M491 35 V250 L481 242 V43 Z" /></g><g className="predictor-native-forecast-gap" data-series="history-forecast-gap" data-boundary-x={forecastBoundaryX}><line x1="444" x2="444" y1="42" y2="250" /><line x1="464" x2="464" y1="42" y2="250" /><path d="M444 42 L464 46 V246 L444 250 Z" /></g></g>}
          <text className="predictor-chart-native-title" x="273" y="15" textAnchor="middle">{result.definition.name}</text>
          <path className="chart-gridline" d={yAxisTicks.map((value) => `M${nativePresentation ? 101 : 50} ${yFor(value)} H${nativePresentation ? 491 : 515}`).join(' ')} />
          <path className="chart-axis" d={nativePresentation ? 'M101 42 V250 H491' : 'M50 30 V250 H515'} />
          <g className="predictor-y-axis" data-axis-kind="numeric-y">{yAxisTicks.map((value) => <g className="chart-axis-tick predictor-y-axis-tick" key={value} data-axis-value={value} data-axis-y={yFor(value)}><line x1={nativePresentation ? 96 : 45} x2={nativePresentation ? 101 : 50} y1={yFor(value)} y2={yFor(value)} /><text x={nativePresentation ? 93 : 42} y={yFor(value) + 3} textAnchor="end">{value.toLocaleString('zh-CN', nativePresentation ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 6 })}</text></g>)}</g>
          <line className="predictor-forecast-boundary" data-series="history-forecast-boundary" x1={forecastBoundaryX} x2={forecastBoundaryX} y1={nativePresentation ? 42 : 30} y2="250" />
          <polygon className="trend-band predictor-forecast-band" data-series="forecast-interval" data-series-role="confidence-region" data-point-count={points.length * 2} points={`${upperPoints} ${lowerPoints}`} />
          <g className="predictor-interval-bars" data-series="forecast-interval-bars">{points.map((point, index) => <line key={point.period} x1={xFor(history.length + index)} x2={xFor(history.length + index)} y1={yFor(point.upper)} y2={yFor(point.lower)} />)}</g>
          <polyline className="trend-median predictor-forecast" data-series="forecast" data-series-role="forecast" data-point-count={points.length} points={forecastPoints} />
          <polyline className="predictor-bound predictor-upper-bound" data-series="upper-bound" data-series-role="upper-97.5-percentile" data-point-count={points.length} points={upperPoints} />
          <polyline className="predictor-bound predictor-lower-bound" data-series="lower-bound" data-series-role="lower-2.5-percentile" data-point-count={points.length} points={points.map((point, index) => `${xFor(history.length + index)},${yFor(point.lower)}`).join(' ')} />
          <polyline className="predictor-actual" data-series="history" data-series-role="history-actual" data-point-count={history.length} points={historyActualPoints} />
          <polyline className="predictor-fitted" data-series="fitted" data-series-role="history-fitted" data-point-count={fitted.length} points={historyFittedPoints} />
          {visiblePeriodLabels.map(({ period, index }) => <text className="trend-period-label" key={`${period}-${index}`} x={xFor(index)} y="270" textAnchor="middle">{period}</text>)}
          <g className="predictor-native-legend" aria-label="Oracle Predictor 报告式图例">
            <rect x={nativePresentation ? 82 : 76} y="285" width={nativePresentation ? 413 : 412} height="26" />
            {nativePresentation ? [
              { label: '拟合', className: 'predictor-native-legend-swatch--fitted', x: 93 },
              { label: '历史', className: 'predictor-native-legend-swatch--history', x: 173 },
              { label: '预测', className: 'predictor-native-legend-swatch--forecast', x: 253 },
              { label: `下限: ${((1 - result.confidenceLevel) / 2 * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`, className: 'predictor-native-legend-swatch--lower', x: 332 },
              { label: `上限: ${((1 + result.confidenceLevel) / 2 * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`, className: 'predictor-native-legend-swatch--upper', x: 414 },
            ].map((item) => <g key={item.label} className="predictor-native-legend-item"><rect className={item.className} x={item.x} y="294" width="9" height="9" /><text x={item.x + 13} y="302">{item.label}</text></g>) : [
              { label: '拟合', className: 'predictor-fitted', x: 87 },
              { label: '历史', className: 'predictor-actual', x: 164 },
              { label: '预测', className: 'predictor-forecast', x: 242 },
              { label: `下限: ${((1 - result.confidenceLevel) / 2 * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`, className: 'predictor-bound', x: 319 },
              { label: `上限: ${((1 + result.confidenceLevel) / 2 * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%`, className: 'predictor-bound', x: 402 },
            ].map((item) => <g key={item.label}><line className={item.className} x1={item.x} x2={item.x + 14} y1="298" y2="298" /><text x={item.x + 18} y="301">{item.label}</text></g>)}
          </g>
          <text className="axis-title predictor-accessibility-axis-title" x="-1000" y="-1000">{confidence}与中位数</text>
        </svg>
        <div className="chart-legend predictor-chart-legend" aria-label="Predictor 趋势图例"><span><i className="legend-color legend-color--predictor-fitted" />拟合</span><span><i className="legend-color legend-color--predictor-actual" />历史</span><span><i className="legend-color legend-color--predictor-forecast" />预测</span><span><i className="legend-color legend-color--predictor-lower" />下限：{((1 - result.confidenceLevel) / 2 * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%</span><span><i className="legend-color legend-color--predictor-upper" />上限：{((1 + result.confidenceLevel) / 2 * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}%</span><span className="chart-summary">运行 {result.runId}</span></div>
        <PredictorForecastDetailTable points={points} periodLabels={futurePeriodLabels} sourceUnit={sourceUnit} confidenceLevel={result.confidenceLevel} />
      </div></> : type === 'Trend' ? <div className="trend-diagnostic" role="status"><LineChart size={26} /><p>{diagnostic}</p></div> : <div className="trend-diagnostic" role="status"><ChartNoAxesCombined size={26} /><p>当前 Predictor 结果仅绑定趋势图；请切换回趋势查看真实预测期间。</p></div>}
      {type === 'Trend' && !diagnostic && <div className="notice notice--neutral"><Info size={16} /><span>已取得 Oracle Predictor 原生报告图作为外部参考；当前图仍使用产品自主 Predictor 数值；“立体原生图”是依据公开截图形成的近似呈现，数值与栅格门禁通过前不声明 Oracle 一致。</span></div>}
    </section>
  </div>;
}

function ChartDataUnavailable({ result, type, selectedSeries, reason, trialIndexAudit }: { result: SimulationResult; type: ChartType; selectedSeries: SimulationSeries[]; reason?: string; trialIndexAudit: TrialIndexAudit }) {
  const selectedIds = selectedSeries.map((item) => item.id).join('、') || '未找到所选序列';
  const hasSeries = selectedSeries.length > 0;
  const hasFiniteValues = hasSeries && selectedSeries.every((item) => item.values.length > 0 && item.values.every((value) => Number.isFinite(value)));
  const detail = reason ?? (!hasSeries
    ? `当前结果未包含${chartTypeLabels[type]}所需的序列。`
    : !hasFiniteValues
      ? '当前结果序列没有可用于绘图的有限试验值。'
      : '当前结果序列无法满足该图形的最小数据要求。');
  return <div className="chart-frame"><ResultLineage result={result} compact /><TrialIndexAuditNotice audit={trialIndexAudit} announce={false} /><div className="chart-data-diagnostic" role="status"><ChartNoAxesCombined size={26} /><div><strong>结果图形数据不可用</strong><p>{detail}</p><small>结果序列：{selectedIds} · 图形类型：{chartTypeLabels[type]}</small></div></div></div>;
}

type ChartDataRequirement = {
  type: ChartType;
  view: string;
};

/**
 * Validate the persisted result contract before deriving any chart geometry.
 * Rendering from values alone would silently repair an incomplete/legacy
 * result and make Oracle comparison evidence look complete when it is not.
 */
function chartSeriesDiagnostic(series: SimulationSeries[], requirement: ChartDataRequirement, percentileDirection: SimulationResult['percentileDirection'] = 'below'): string | undefined {
  if (!series.length) return `当前结果未包含${chartTypeLabels[requirement.type]}所需的序列。`;
  const isStatisticsTable = (requirement.type === 'Forecast' || requirement.type === 'Assumption')
    && (requirement.view === 'Statistics' || requirement.view === 'Percentiles');
  const needsDistributionBins = (requirement.type === 'Forecast' || requirement.type === 'Assumption') && !isStatisticsTable;
  for (const item of series) {
    const source = item as SimulationSeries & { histogram?: SimulationSeries['histogram']; statistics?: SimulationSeries['statistics'] };
    const finiteValues = item.values.filter(Number.isFinite);
    if (!finiteValues.length || finiteValues.length !== item.values.length) return `序列“${item.name}”包含空值或非有限试验值。`;
    if (needsDistributionBins) {
      const histogramDiagnostic = persistedHistogramDiagnostic(item);
      if (histogramDiagnostic) return `序列“${item.name}”${histogramDiagnostic}`;
    }
    const statistics = source.statistics;
    if (!statistics || !Number.isFinite(statistics.mean) || !Number.isFinite(statistics.median) || !Number.isFinite(statistics.minimum) || !Number.isFinite(statistics.maximum)) {
      return `序列“${item.name}”缺少均值、中位数或极值统计量。`;
    }
    if (!Number.isSafeInteger(statistics.count) || statistics.count !== finiteValues.length) return `序列“${item.name}”的统计有效试验数与试验序列不一致。`;
    const minimum = finiteValues.reduce((current, value) => Math.min(current, value), Number.POSITIVE_INFINITY);
    const maximum = finiteValues.reduce((current, value) => Math.max(current, value), Number.NEGATIVE_INFINITY);
    if (statistics.minimum !== minimum || statistics.maximum !== maximum || statistics.mean < minimum || statistics.mean > maximum || statistics.median < minimum || statistics.median > maximum) {
      return `序列“${item.name}”的统计量与试验值范围不一致。`;
    }
    if (requirement.view === 'Statistics' && finiteValues.length > 1 && !Number.isFinite(statistics.standardDeviation)) return `序列“${item.name}”缺少样本标准差统计量。`;
    if (requirement.view === 'Statistics' && finiteValues.length > 1 && statistics.standardDeviation! < 0) return `序列“${item.name}”的样本标准差无效。`;
    if (requirement.view === 'Percentiles') {
      const percentiles = [10, 25, 50, 75, 90].map((percentile) => statistics.percentiles?.[`p${percentile}`]);
      const finitePercentiles = percentiles.filter((value): value is number => Number.isFinite(value));
      if (finitePercentiles.length !== percentiles.length) return `序列“${item.name}”缺少 P10、P25、P50、P75 或 P90 百分位数。`;
      const ordered = finitePercentiles.every((currentPercentile, index) => {
        if (index === 0) return true;
        const previousPercentile = finitePercentiles[index - 1];
        return percentileDirection === 'above'
          ? !(currentPercentile > previousPercentile)
          : !(currentPercentile < previousPercentile);
      });
      const outsideRange = finitePercentiles.some((currentPercentile) => {
        return currentPercentile < minimum || currentPercentile > maximum;
      });
      if (!ordered || outsideRange) return `序列“${item.name}”的百分位数方向、排序或取值范围无效。`;
    }
  }
  return undefined;
}

function isCumulativeViewName(view: string) {
  return view === 'Cumulative' || view === 'Reverse Cumulative';
}

type DevelopmentAcceptanceRasterProps = {
  workspaceRef: RefObject<HTMLDivElement | null>;
  result: SimulationResult;
  view: string;
  chartStyle: string;
  sourceSignature: string;
};

function inlineSvgComputedStyles(source: SVGSVGElement, clone: SVGSVGElement) {
  const sourceElements = [source, ...Array.from(source.querySelectorAll<SVGElement>('*'))];
  const cloneElements = [clone, ...Array.from(clone.querySelectorAll<SVGElement>('*'))];
  if (sourceElements.length !== cloneElements.length) throw new Error('开发验收 SVG 克隆结构不一致，无法生成 PNG。');
  sourceElements.forEach((sourceElement, index) => {
    const targetElement = cloneElements[index];
    const computed = window.getComputedStyle(sourceElement);
    for (let propertyIndex = 0; propertyIndex < computed.length; propertyIndex += 1) {
      const property = computed.item(propertyIndex);
      const value = computed.getPropertyValue(property);
      if (!/url\s*\(/i.test(value)) targetElement.style.setProperty(property, value, computed.getPropertyPriority(property));
    }
  });
}

export function normalizeDevelopmentAcceptanceRasterRootStyle(clone: SVGSVGElement, width: number, height: number) {
  clone.style.setProperty('margin', '0');
  clone.style.setProperty('padding', '0');
  clone.style.setProperty('display', 'block');
  clone.style.setProperty('width', `${width}px`);
  clone.style.setProperty('height', `${height}px`);
  clone.style.setProperty('max-width', 'none');
  clone.style.setProperty('max-height', 'none');
  clone.style.setProperty('aspect-ratio', 'auto');
  clone.style.setProperty('box-sizing', 'border-box');
}

function DevelopmentAcceptanceRaster({ workspaceRef, result, view, chartStyle, sourceSignature }: DevelopmentAcceptanceRasterProps) {
  const [raster, setRaster] = useState<{ source: string; view: string; style: string; width: number; height: number } | null>(null);
  const [diagnostic, setDiagnostic] = useState('');
  const enabled = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('acceptanceRaster') === '1';
  useEffect(() => {
    setRaster(null);
    setDiagnostic('');
  }, [sourceSignature]);
  if (!enabled) return null;

  const generateRaster = async () => {
    setRaster(null);
    setDiagnostic('');
    const source = workspaceRef.current?.querySelector<SVGSVGElement>('svg.result-chart');
    if (!source) {
      setDiagnostic('当前没有可用于开发验收的有效 SVG 图表。');
      return;
    }
    try {
      const viewBox = source.viewBox.baseVal;
      const rasterWidth = viewBox.width;
      const rasterHeight = viewBox.height;
      if (![viewBox.x, viewBox.y, rasterWidth, rasterHeight].every(Number.isFinite)
        || !Number.isSafeInteger(rasterWidth) || !Number.isSafeInteger(rasterHeight)
        || rasterWidth <= 0 || rasterHeight <= 0 || rasterWidth > 4096 || rasterHeight > 4096) {
        throw new Error('当前 SVG 的原生 viewBox 尺寸无效，无法生成 PNG。');
      }
      const clone = source.cloneNode(true) as SVGSVGElement;
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('viewBox', `${viewBox.x} ${viewBox.y} ${rasterWidth} ${rasterHeight}`);
      clone.setAttribute('width', String(rasterWidth));
      clone.setAttribute('height', String(rasterHeight));
      inlineSvgComputedStyles(source, clone);
      normalizeDevelopmentAcceptanceRasterRootStyle(clone, rasterWidth, rasterHeight);
      const serialized = new XMLSerializer().serializeToString(clone);
      const svgUrl = URL.createObjectURL(new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }));
      try {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('自包含 SVG 无法载入浏览器画布。'));
          image.src = svgUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = rasterWidth;
        canvas.height = rasterHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('浏览器未提供二维画布，无法生成 PNG。');
        context.clearRect(0, 0, rasterWidth, rasterHeight);
        context.drawImage(image, 0, 0, rasterWidth, rasterHeight);
        const sourceUrl = canvas.toDataURL('image/png');
        if (!sourceUrl.startsWith('data:image/png')) throw new Error('浏览器未返回无损 PNG 数据。');
        setRaster({ source: sourceUrl, view, style: source.dataset.chartStyle || chartStyle, width: rasterWidth, height: rasterHeight });
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    } catch (error) {
      setDiagnostic(error instanceof Error ? error.message : '开发验收 PNG 生成失败。');
    }
  };

  return <section aria-label="开发验收 PNG 栅格" data-testid="acceptance-raster-surface" data-acceptance-only="development"><div className="notice notice--neutral"><Info size={16} /><span><strong>开发验收工具</strong>：按当前 SVG 原生 viewBox 尺寸、1 倍设备比例生成无损 PNG；不会改变图表数据或几何。</span><Button onClick={() => void generateRaster()}>生成开发验收 PNG</Button></div>{diagnostic && <div className="notice notice--danger" role="alert" data-testid="acceptance-raster-diagnostic"><Info size={16} /><span>{diagnostic}</span></div>}{raster && <figure data-testid="acceptance-raster-result"><img src={raster.source} width={raster.width} height={raster.height} style={{ maxWidth: '100%', height: 'auto' }} alt="开发验收图表 PNG" aria-label="开发验收图表 PNG" data-testid="acceptance-raster-image" data-run-id={result.runId} data-model-hash={result.modelHash} data-chart-view={raster.view} data-chart-style={raster.style} data-raster-width={raster.width} data-raster-height={raster.height} data-device-scale="1" data-media-type="image/png" /><figcaption>当前产品图表 PNG · {raster.view} · {raster.style} · {raster.width}×{raster.height}</figcaption></figure>}</section>;
}

function inspectOracleChartContract(value: unknown): OracleChartContract | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const contract = value as Partial<OracleChartContract>;
  const display = contract.automaticDisplay;
  const crop = contract.nativeContentCrop;
  if ((contract.version !== '1.0.0' && contract.version !== '1.1.0') || typeof contract.sourceEvidenceId !== 'string' || !contract.sourceEvidenceId.trim() || contract.bins !== 50) return undefined;
  if (!display || display.standardDeviations !== 2.8 || typeof display.includeMaximum !== 'boolean') return undefined;
  if (Object.prototype.hasOwnProperty.call(contract, 'valueLabelFormat') && contract.valueLabelFormat !== 'auto' && contract.valueLabelFormat !== 'percentage') return undefined;
  if (contract.xAxisTicks !== undefined && !inspectOracleAxisTicks(contract.xAxisTicks, false)) return undefined;
  if (contract.frequencyAxisTicks !== undefined && !inspectOracleAxisTicks(contract.frequencyAxisTicks, true)) return undefined;
  if (!crop || !Number.isSafeInteger(crop.width) || !Number.isSafeInteger(crop.height) || crop.width < 1 || crop.width > 10_000 || crop.height < 1 || crop.height > 10_000) return undefined;
  if (contract.version === '1.0.0' && Object.prototype.hasOwnProperty.call(contract, 'layoutProfileId')) return undefined;
  if (contract.version === '1.1.0') {
    const profile = contract.layoutProfileId;
    if (profile !== 'oracle-cb-11.1-forecast-content-700x385-v1' && profile !== 'oracle-cb-11.1-forecast-content-674x364-v1' && profile !== 'oracle-cb-11.1-forecast-content-708x385-v1' && profile !== 'oracle-cb-11.1-forecast-content-654x362-v1') return undefined;
    const expectedCrop = profile === 'oracle-cb-11.1-forecast-content-700x385-v1'
      ? [700, 385]
      : profile === 'oracle-cb-11.1-forecast-content-708x385-v1'
        ? [708, 385]
        : profile === 'oracle-cb-11.1-forecast-content-654x362-v1'
          ? [654, 362]
          : [674, 364];
    if (crop.width !== expectedCrop[0] || crop.height !== expectedCrop[1]) return undefined;
  }
  return contract as OracleChartContract;
}

type PartialOracleChartCompatibility = {
  status: 'partial';
  reason: 'oracle-chart-endpoint-policy-unresolved';
  sourceEvidenceId: string;
  rendererEvidenceSha256: string;
  layout: {
    version: '1.0.0';
    layoutProfileId: 'oracle-cb-11.1-forecast-content-841x406-v1';
    nativeContentCrop: { width: 841; height: 406 };
  };
  automaticDisplay: {
    standardDeviations: 2.8;
    includeMaximumCandidates: [false, true];
    renderingFallback: true;
  };
  presentation?: {
    certainty: {
      lower: number | null;
      upper: number | null;
      intervalBoundary: 'closed';
      probabilityMethod: 'oracle-linear-interpolated-empirical-cdf';
    };
    contentLayout?: {
      certaintyFooter: 'excluded';
      plot: { x: 74; y: 60; width: 703; height: 242; baseline: 302 };
      xAxisTicks: { minimum: 57; maximum: 120; step: 3 };
      probabilityAxisTicks: { minimum: 0; maximum: 0.05; step: 0.01 };
      frequencyAxisTicks: { minimum: 0; maximum: 45; step: 5 };
      meanLabelDecimals: 0;
      unit: 'hours';
      legend: '预测值';
    };
  };
};

function inspectPartialOracleChartCompatibility(value: unknown): PartialOracleChartCompatibility | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const compatibility = value as Record<string, unknown>;
  if (Object.keys(compatibility).some((key) => !['status', 'reason', 'sourceEvidenceId', 'rendererEvidenceSha256', 'layout', 'automaticDisplay', 'presentation'].includes(key))) return undefined;
  if (compatibility.status !== 'partial' || compatibility.reason !== 'oracle-chart-endpoint-policy-unresolved') return undefined;
  if (typeof compatibility.sourceEvidenceId !== 'string' || !compatibility.sourceEvidenceId.trim()) return undefined;
  if (typeof compatibility.rendererEvidenceSha256 !== 'string' || !/^[0-9A-F]{64}$/.test(compatibility.rendererEvidenceSha256)) return undefined;
  const layout = compatibility.layout as Record<string, unknown> | undefined;
  const crop = layout?.nativeContentCrop as Record<string, unknown> | undefined;
  const display = compatibility.automaticDisplay as Record<string, unknown> | undefined;
  const candidates = display?.includeMaximumCandidates;
  if (!layout || Object.keys(layout).some((key) => !['version', 'layoutProfileId', 'nativeContentCrop'].includes(key))) return undefined;
  if (!crop || Object.keys(crop).some((key) => key !== 'width' && key !== 'height')) return undefined;
  if (!display || Object.keys(display).some((key) => !['standardDeviations', 'includeMaximumCandidates', 'renderingFallback'].includes(key))) return undefined;
  if (layout?.version !== '1.0.0' || layout.layoutProfileId !== 'oracle-cb-11.1-forecast-content-841x406-v1' || crop?.width !== 841 || crop.height !== 406) return undefined;
  if (display?.standardDeviations !== 2.8 || display.renderingFallback !== true || !Array.isArray(candidates) || candidates.length !== 2 || candidates[0] !== false || candidates[1] !== true) return undefined;
  if (compatibility.presentation !== undefined) {
    if (!compatibility.presentation || typeof compatibility.presentation !== 'object' || Array.isArray(compatibility.presentation)) return undefined;
    const presentation = compatibility.presentation as Record<string, unknown>;
    if (Object.keys(presentation).some((key) => key !== 'certainty' && key !== 'contentLayout') || !Object.prototype.hasOwnProperty.call(presentation, 'certainty') || !presentation.certainty || typeof presentation.certainty !== 'object' || Array.isArray(presentation.certainty)) return undefined;
    const certainty = presentation.certainty as Record<string, unknown>;
    if (Object.keys(certainty).some((key) => !['lower', 'upper', 'intervalBoundary', 'probabilityMethod'].includes(key))) return undefined;
    const lower = certainty.lower;
    const upper = certainty.upper;
    if (!((lower === null || (typeof lower === 'number' && Number.isFinite(lower))) && (upper === null || (typeof upper === 'number' && Number.isFinite(upper))))) return undefined;
    if (lower !== null && upper !== null && lower > upper) return undefined;
    if (certainty.intervalBoundary !== 'closed' || certainty.probabilityMethod !== 'oracle-linear-interpolated-empirical-cdf') return undefined;
    if (presentation.contentLayout !== undefined) {
      const content = presentation.contentLayout as Record<string, unknown> | undefined;
      if (!content || Object.keys(content).length !== 8) return undefined;
      const plot = content.plot as Record<string, unknown> | undefined;
      const xTicks = content.xAxisTicks as Record<string, unknown> | undefined;
      const probabilityTicks = content.probabilityAxisTicks as Record<string, unknown> | undefined;
      const frequencyTicks = content.frequencyAxisTicks as Record<string, unknown> | undefined;
      if (content.certaintyFooter !== 'excluded' || content.meanLabelDecimals !== 0 || content.unit !== 'hours' || content.legend !== '预测值') return undefined;
      if (!plot || plot.x !== 74 || plot.y !== 60 || plot.width !== 703 || plot.height !== 242 || plot.baseline !== 302) return undefined;
      if (!xTicks || xTicks.minimum !== 57 || xTicks.maximum !== 120 || xTicks.step !== 3) return undefined;
      if (!probabilityTicks || probabilityTicks.minimum !== 0 || probabilityTicks.maximum !== 0.05 || probabilityTicks.step !== 0.01) return undefined;
      if (!frequencyTicks || frequencyTicks.minimum !== 0 || frequencyTicks.maximum !== 45 || frequencyTicks.step !== 5) return undefined;
    }
  }
  return value as PartialOracleChartCompatibility;
}

function inspectOracleAxisTicks(value: unknown, requireZeroMinimum: boolean): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ticks = value as Record<string, unknown>;
  const keys = Object.keys(ticks);
  if (keys.length !== 3 || keys.some((key) => key !== 'minimum' && key !== 'maximum' && key !== 'step')) return false;
  const { minimum, maximum, step } = ticks;
  if (![minimum, maximum, step].every((item) => typeof item === 'number' && Number.isFinite(item))) return false;
  if (requireZeroMinimum && minimum !== 0) return false;
  if ((maximum as number) <= (minimum as number) || (step as number) <= 0) return false;
  const intervalCount = ((maximum as number) - (minimum as number)) / (step as number);
  if (!Number.isFinite(intervalCount) || intervalCount < 1 || intervalCount > 1_000) return false;
  const minimumStep = (minimum as number) / (step as number);
  const maximumStep = (maximum as number) / (step as number);
  const isIntegral = (item: number) => Math.abs(item - Math.round(item)) <= 1e-9 * Math.max(1, Math.abs(item));
  return isIntegral(intervalCount) && isIntegral(minimumStep) && isIntegral(maximumStep);
}

type ServerSensitivityResponse = Awaited<ReturnType<TaskApiClient['analyzeTaskSensitivity']>>;
type SensitivityAnalysisStatus = 'idle' | 'running' | 'completed' | 'failed';

function ChartWorkspace({ type, setType, forecasts, assumptions, result, predictorResult, executionStatus = 'completed', executionMode, serverTaskId, serverTaskStatus, requestServerSensitivity }: {
  type: ChartType;
  setType: (type: ChartType) => void;
  forecasts: ModelObject[];
  assumptions: ModelObject[];
  result: SimulationResult;
  predictorResult?: PredictorResult | null;
  executionStatus?: string;
  executionMode: ExecutionMode;
  serverTaskId?: string;
  serverTaskStatus?: TaskStatus;
  requestServerSensitivity: TaskApiClient['analyzeTaskSensitivity'];
}) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState('Probability');
  const [distributionChartStyle, setDistributionChartStyle] = useState<'column' | 'area' | 'outline'>('column');
  const [cursor, setCursor] = useState(false);
  const [cursorIndex, setCursorIndex] = useState<number | null>(null);
  const [chartZoom, setChartZoom] = useState(100);
  const [showMeanMarker, setShowMeanMarker] = useState(true);
  const [certaintyMinimum, setCertaintyMinimum] = useState('-∞');
  const [certaintyMaximum, setCertaintyMaximum] = useState('∞');
  const [primaryId, setPrimaryId] = useState(forecasts[0]?.id ?? assumptions[0]?.id ?? '');
  const [selectedForecastIds, setSelectedForecastIds] = useState(() => forecasts.slice(0, 2).map((item) => item.id));
  const [sensitivityTargetId, setSensitivityTargetId] = useState(forecasts[0]?.id ?? '');
  const [scatterXId, setScatterXId] = useState(assumptions[0]?.id ?? forecasts[0]?.id ?? '');
  const [scatterYId, setScatterYId] = useState(forecasts[0]?.id ?? assumptions[1]?.id ?? '');
  const [comparisonBaseId, setComparisonBaseId] = useState(forecasts[0]?.id ?? '');
  const [comparisonScenarioId, setComparisonScenarioId] = useState(forecasts[1]?.id ?? forecasts[0]?.id ?? '');
  const [sensitivityMetric, setSensitivityMetric] = useState<SensitivityMetric>('contribution-to-variance');
  const [serverSensitivityResponse, setServerSensitivityResponse] = useState<{ context: string; response: ServerSensitivityResponse } | null>(null);
  const [sensitivityAnalysisStatus, setSensitivityAnalysisStatus] = useState<SensitivityAnalysisStatus>('idle');
  const [sensitivityAnalysisError, setSensitivityAnalysisError] = useState('');
  const sensitivityRequestTokenRef = useRef(0);
  const sensitivityRequestContextRef = useRef('');
  const predictorSeriesId = predictorResult?.seriesId ?? predictorResult?.source?.seriesId;
  const resultExecutionMode = (result as SimulationResult & { executionMode?: unknown }).executionMode;
  const externalForecastSequenceLoaded = resultExecutionMode === 'external-forecast-sequence';
  const externalSequenceReplayLoaded = resultExecutionMode === 'external-sequence';
  const oracleReferenceSequenceLoaded = externalSequenceReplayLoaded || externalForecastSequenceLoaded;
  const oracleChartContract = oracleReferenceSequenceLoaded ? inspectOracleChartContract(result.oracleChartContract) : undefined;
  const partialOracleChartCompatibility = oracleReferenceSequenceLoaded && result.oracleChartContract === undefined
    ? inspectPartialOracleChartCompatibility((result as SimulationResult & { chartCompatibility?: unknown }).chartCompatibility)
    : undefined;
  const certaintyPresentation = partialOracleChartCompatibility?.presentation?.certainty;
  const resultIdentity = [result.runId, result.modelHash, result.resultVersion, result.createdAt].join('|');
  const initialCertaintyMinimum = type === 'Forecast' && certaintyPresentation ? certaintyPresentation.lower === null ? '-∞' : String(certaintyPresentation.lower) : '-∞';
  const initialCertaintyMaximum = type === 'Forecast' && certaintyPresentation ? certaintyPresentation.upper === null ? '∞' : String(certaintyPresentation.upper) : '∞';
  useEffect(() => {
    setCertaintyMinimum(initialCertaintyMinimum);
    setCertaintyMaximum(initialCertaintyMaximum);
  }, [resultIdentity, type, initialCertaintyMinimum, initialCertaintyMaximum, certaintyPresentation?.probabilityMethod]);
  const oracleContent700Layout = type === 'Forecast' && oracleChartContract?.version === '1.1.0' && oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-700x385-v1';
  const oracleContent708Layout = type === 'Forecast' && oracleChartContract?.version === '1.1.0' && oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-708x385-v1';
  const oracleContent654Layout = type === 'Forecast' && oracleChartContract?.version === '1.1.0' && oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-654x362-v1';
  const isGjbDefectDensityForecast = type === 'Forecast'
    && result.modelId === 'gjb-defect-density-quantification'
    && /^gjb-dd-f\d+$/.test(primaryId);
  const renderProfile: ChartRenderProfile = oracleReferenceSequenceLoaded ? 'oracle-crystal-ball-11.1' : 'default';
  const valueLabelFormat: ChartValueLabelFormat = oracleChartContract?.valueLabelFormat ?? (externalSequenceReplayLoaded && isGjbDefectDensityForecast ? 'percentage' : 'auto');
  const chartRenderDataSource = externalForecastSequenceLoaded ? 'oracle-external-forecast-sequence-reference' : externalSequenceReplayLoaded ? 'oracle-external-replay' : 'product-runtime';
  const chartForecastValueProvenance = externalForecastSequenceLoaded ? 'oracle-public-captured-output' : externalSequenceReplayLoaded ? 'formula-replay' : 'product-runtime';
  const chartRenderSourceLabel = partialOracleChartCompatibility
    ? 'Oracle 回放 · 布局已绑定 · 端点策略待识别'
    : externalForecastSequenceLoaded ? 'Oracle 外部预测序列参考' : externalSequenceReplayLoaded ? oracleChartContract ? 'Oracle 回放 · 已绑定图形合同' : 'Oracle 回放 · 产品默认显示' : '本应用序列 · 图形样式';
  const chartRenderSourceAriaLabel = partialOracleChartCompatibility
    ? 'Oracle 外部序列回放；已绑定经校验的原生布局、50 桶分箱和 2.8σ 显示范围；最大端点是否纳入仍待识别，当前使用安全回退策略，不声明完整图形合同或逐像素一致。'
    : externalForecastSequenceLoaded
    ? oracleChartContract
      ? 'Oracle 外部预测序列参考；预测值直接来自公开捕获的 Oracle 输出，已绑定经校验的图形显示合同；公式与随机数生成未对齐，生产环境不依赖 Oracle 运行时。'
      : 'Oracle 外部预测序列参考；预测值直接来自公开捕获的 Oracle 输出，但未绑定有效图形显示合同；公式与随机数生成未对齐，生产环境不依赖 Oracle 运行时。'
    : externalSequenceReplayLoaded
      ? oracleChartContract ? 'Oracle 外部序列回放；已绑定经校验的图形显示合同，不改变计算。' : 'Oracle 外部序列回放；未绑定有效图形显示合同，使用产品默认显示策略。'
      : '本应用自主试验序列；仅应用产品图形样式，不改变计算；未载入 Oracle 回放时，柱形与统计值不会与 Oracle 对齐。';
  const chartRenderSourceTitle = partialOracleChartCompatibility
    ? '当前结果只绑定 Oracle 证据中的原生布局、50 桶分箱和 2.8σ 显示范围。最大端点纳入策略尚未识别，因此使用安全回退；这不是完整图形合同，也不代表与 Oracle 图形逐像素一致。'
    : externalForecastSequenceLoaded
    ? oracleChartContract
      ? '预测值直接来自公开捕获的 Oracle 输出并使用经校验的显示合同；公式和随机数生成器并未对齐。产品只消费静态参考数据，生产环境没有 Oracle 运行时依赖，也不自动宣称逐像素一致。'
      : '预测值直接来自公开捕获的 Oracle 输出，但图形显示合同无效，已回退产品默认显示策略；公式和随机数生成器并未对齐，生产环境没有 Oracle 运行时依赖。'
    : externalSequenceReplayLoaded
      ? oracleChartContract ? '当前结果包含已载入的外部序列回放和经校验的图形显示合同。合同只确定分箱与显示边界，不重新采样、不改写序列，也不自动宣称逐像素一致。' : '当前结果包含外部序列回放，但缺少有效图形显示合同；图表已回退到产品默认 50 桶显示策略，不标记为图形证据已绑定。'
      : '当前结果来自本应用自主试验序列。配置只改变图形样式，不改变计算；未载入 Oracle 回放时，柱形与统计值不会与 Oracle 对齐。';
  useEffect(() => {
    if (type !== 'Trend' || !predictorSeriesId || !forecasts.some((item) => item.id === predictorSeriesId)) return;
    setSelectedForecastIds((current) => current.length === 1 && current[0] === predictorSeriesId ? current : [predictorSeriesId]);
  }, [type, predictorSeriesId, forecasts]);
  useEffect(() => setCursorIndex(null), [type, view, primaryId]);
  const variables = type === 'Assumption' ? assumptions : forecasts;
  const allVariables = [...assumptions, ...forecasts];
  const viewLabels: Record<string, string> = {
    Frequency: '频数',
    Probability: '频率',
    Density: '密度',
    Cumulative: '累积',
    'Reverse Cumulative': '反向累积',
    Statistics: '统计量',
    Percentiles: '百分位数',
  };
  const selectedPrimary = variables.find((item) => item.id === primaryId) ?? variables[0];
  const chartTitle = type === 'Sensitivity'
    ? forecasts.find((item) => item.id === sensitivityTargetId)?.name
    : type === 'Trend'
      ? `${selectedForecastIds.length} 个相关预测`
    : type === 'Scatter'
      ? `${allVariables.find((item) => item.id === scatterXId)?.name ?? '横轴'} 与 ${allVariables.find((item) => item.id === scatterYId)?.name ?? '纵轴'}`
      : type === 'Comparison'
        ? `${forecasts.find((item) => item.id === comparisonBaseId)?.name ?? '基准'} 对比 ${forecasts.find((item) => item.id === comparisonScenarioId)?.name ?? '情景'}`
        : selectedPrimary?.name;
  const toggleForecast = (id: string, checked: boolean) => setSelectedForecastIds((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));
  const getSeries = (id: string) => {
    const variable = allVariables.find((item) => item.id === id);
    return variable?.kind === 'forecast' ? result.forecasts[id] : variable?.kind === 'assumption' ? result.assumptions[id] : undefined;
  };
  const primarySeries = selectedPrimary ? getSeries(selectedPrimary.id) : undefined;
  useEffect(() => {
    const firstId = (type === 'Assumption' ? assumptions : forecasts)[0]?.id ?? '';
    setPrimaryId(firstId);
    setCertaintyMinimum(initialCertaintyMinimum);
    setCertaintyMaximum(initialCertaintyMaximum);
  }, [type, initialCertaintyMinimum, initialCertaintyMaximum]);
  useEffect(() => {
    setCertaintyMinimum(initialCertaintyMinimum);
    setCertaintyMaximum(initialCertaintyMaximum);
  }, [primarySeries?.id, primarySeries?.statistics?.minimum, primarySeries?.statistics?.maximum, initialCertaintyMinimum, initialCertaintyMaximum]);
  const sensitivitySeries = result.forecasts[sensitivityTargetId];
  const sensitivityInputSeries = assumptions
    .map((item) => result.assumptions[item.id])
    .filter((item): item is SimulationSeries => Boolean(item));
  const sensitivityMappingAuditBase = !sensitivitySeries || sensitivityInputSeries.length !== assumptions.length
    ? {
      status: 'missing' as const,
      label: '全局试验映射缺失',
      detail: '目标预测或参与假设的结果序列缺失，无法对齐敏感性配对。',
      count: 0,
    }
    : inspectTrialIndexMappings([sensitivitySeries, ...sensitivityInputSeries], result.completedTrials);
  const sensitivityMappingAudit: TrialIndexAudit = sensitivityMappingAuditBase.status === 'provided'
    ? sensitivityMappingAuditBase
    : {
      ...sensitivityMappingAuditBase,
      label: `敏感性全局试验映射${sensitivityMappingAuditBase.status === 'missing' ? '缺失' : sensitivityMappingAuditBase.status === 'invalid' ? '无效' : '不一致'}`,
      detail: `敏感性分析要求目标预测与全部参与假设逐位置共享同一全局试验映射；${sensitivityMappingAuditBase.detail}`,
    };
  const sensitivityRequestContext = JSON.stringify({
    executionMode,
    taskId: serverTaskId ?? null,
    taskStatus: serverTaskStatus ?? null,
    targetForecastId: sensitivityTargetId,
    assumptions: assumptions.map((item) => [item.id, item.name]),
    source: [result.runId, result.modelHash, result.resultVersion, result.createdAt, result.engineVersion, result.completedTrials, result.runConfiguration],
    mappingStatus: sensitivityMappingAudit.status,
  });
  sensitivityRequestContextRef.current = sensitivityRequestContext;
  useEffect(() => {
    const token = ++sensitivityRequestTokenRef.current;
    setServerSensitivityResponse(null);
    setSensitivityAnalysisError('');
    if (executionMode !== 'server' || type !== 'Sensitivity') {
      setSensitivityAnalysisStatus('idle');
      return () => { sensitivityRequestTokenRef.current += 1; };
    }
    if (!serverTaskId || serverTaskStatus !== 'succeeded') {
      setSensitivityAnalysisStatus('failed');
      setSensitivityAnalysisError('服务端敏感性分析要求当前仿真任务已成功完成。');
      return () => { sensitivityRequestTokenRef.current += 1; };
    }
    if (!sensitivityTargetId) {
      setSensitivityAnalysisStatus('failed');
      setSensitivityAnalysisError('请选择有效的目标预测后再执行服务端敏感性分析。');
      return () => { sensitivityRequestTokenRef.current += 1; };
    }
    if (sensitivityMappingAudit.status !== 'provided') {
      setSensitivityAnalysisStatus('idle');
      return () => { sensitivityRequestTokenRef.current += 1; };
    }
    const requestContext = sensitivityRequestContext;
    setSensitivityAnalysisStatus('running');
    void requestServerSensitivity(serverTaskId, sensitivityTargetId).then((response) => {
      if (token !== sensitivityRequestTokenRef.current || sensitivityRequestContextRef.current !== requestContext) return;
      const source = response.source;
      const sourceMatches = source.runId === result.runId
        && source.modelHash === result.modelHash
        && source.resultVersion === result.resultVersion
        && source.createdAt === result.createdAt
        && source.engineVersion === result.engineVersion
        && source.completedTrials === result.completedTrials
        && source.targetForecastId === sensitivityTargetId
        && sameScenarioRunConfiguration(source.runConfiguration, result.runConfiguration);
      if (!sourceMatches) {
        setSensitivityAnalysisStatus('failed');
        setSensitivityAnalysisError('服务端敏感性分析来源谱系与当前仿真结果或目标预测不一致，结果已拒绝。');
        return;
      }
      const expectedLabels = assumptions.map((item) => item.name);
      const responseLabels = response.results.map((item) => item.label);
      const resultContractMatches = responseLabels.length === expectedLabels.length
        && expectedLabels.every((label) => Boolean(label.trim()))
        && new Set(expectedLabels).size === expectedLabels.length
        && new Set(responseLabels).size === responseLabels.length
        && responseLabels.every((label, index) => label === expectedLabels[index]);
      if (!resultContractMatches) {
        setSensitivityAnalysisStatus('failed');
        setSensitivityAnalysisError('服务端敏感性分析结果与当前参与假设的数量或顺序不一致，结果已拒绝。');
        return;
      }
      setServerSensitivityResponse({ context: requestContext, response });
      setSensitivityAnalysisStatus('completed');
    }).catch((error: unknown) => {
      if (token !== sensitivityRequestTokenRef.current || sensitivityRequestContextRef.current !== requestContext) return;
      setSensitivityAnalysisStatus('failed');
      setSensitivityAnalysisError(error instanceof Error ? `服务端敏感性分析失败：${error.message}` : '服务端敏感性分析失败。');
    });
    return () => { sensitivityRequestTokenRef.current += 1; };
  }, [executionMode, type, serverTaskId, serverTaskStatus, sensitivityTargetId, sensitivityRequestContext, sensitivityMappingAudit.status, requestServerSensitivity, result]);
  const selectedSeries = type === 'Overlay' || type === 'Trend'
    ? selectedForecastIds.map(getSeries).filter((item): item is SimulationSeries => Boolean(item))
    : type === 'Scatter'
      ? [getSeries(scatterXId), getSeries(scatterYId)].filter((item): item is SimulationSeries => Boolean(item))
      : type === 'Comparison'
        ? [getSeries(comparisonBaseId), getSeries(comparisonScenarioId)].filter((item): item is SimulationSeries => Boolean(item))
        : type === 'Sensitivity'
          ? sensitivitySeries ? [sensitivitySeries] : []
        : primarySeries ? [primarySeries] : [];
  const sensitivities = executionMode === 'server'
    ? serverSensitivityResponse?.context === sensitivityRequestContext ? serverSensitivityResponse.response.results : []
    : sensitivitySeries && sensitivityMappingAudit.status === 'provided'
      ? sensitivityResults(
        assumptions.map((item) => ({ label: item.name, values: result.assumptions[item.id]!.values })),
        sensitivitySeries.values,
      )
      : [];
  const displayedSensitivities = [...sensitivities].sort((left, right) => sensitivityMetric === 'rank-correlation'
    ? Math.abs(right.rankCorrelation) - Math.abs(left.rankCorrelation)
    : right.contributionToVariance - left.contributionToVariance);
  const renderableSensitivities = displayedSensitivities.filter((item) => Number.isFinite(item.rankCorrelation)
    && (sensitivityMetric !== 'contribution-to-variance'
      || (Number.isFinite(item.contributionToVariance) && item.contributionToVariance >= 0)));
  const summary = selectedSeries[0]?.statistics;
  const certaintyMinimumValue = parseCertaintyBound(certaintyMinimum);
  const certaintyMaximumValue = parseCertaintyBound(certaintyMaximum);
  const certaintyDiagnostic = certaintyMinimum.trim() === '' || certaintyMaximum.trim() === ''
    ? '请输入确定性范围的下界和上界。'
    : certaintyMinimumValue === undefined || certaintyMaximumValue === undefined
      ? '确定性范围上下界必须是数值，或使用 -∞ / ∞ 表示无界。'
      : certaintyMinimumValue > certaintyMaximumValue
        ? '确定性范围下界不能大于上界。'
        : undefined;
  const certaintyProbability = !certaintyDiagnostic && primarySeries
    ? certaintyPresentation?.probabilityMethod === 'oracle-linear-interpolated-empirical-cdf'
      ? probabilityBetweenValuesInterpolated(primarySeries.values, certaintyMinimumValue!, certaintyMaximumValue!)
      : probabilityBetweenValues(primarySeries.values, certaintyMinimumValue!, certaintyMaximumValue!)
    : Number.NaN;
  const certaintyCount = !certaintyDiagnostic && primarySeries
    ? primarySeries.values.reduce((count, value) => count + (Number.isFinite(value) && value >= certaintyMinimumValue! && value <= certaintyMaximumValue! ? 1 : 0), 0)
    : 0;
  const certaintyRange = !certaintyDiagnostic && Number.isFinite(certaintyProbability)
    ? { minimum: certaintyMinimumValue!, maximum: certaintyMaximumValue!, probability: certaintyProbability, count: certaintyCount, totalCount: primarySeries?.values.length ?? 0 }
    : undefined;
  const totalTrials = result.completedTrials;
  const isTableView = (type === 'Forecast' || type === 'Assumption') && (view === 'Statistics' || view === 'Percentiles');
  const useSvgCertaintyControls = (oracleContent654Layout || oracleContent700Layout || oracleContent708Layout || Boolean(partialOracleChartCompatibility && !partialOracleChartCompatibility.presentation?.contentLayout)) && !isTableView;
  const isSensitivityDataView = type === 'Sensitivity' && sensitivityMetric === 'data';
  const lineageComplete = hasCompleteSimulationLineage(result);
  const trendData = type === 'Trend' ? resolveTrendChartData(selectedSeries, result) : null;
  const finiteSeries = type === 'Sensitivity'
    ? Boolean(sensitivitySeries && sensitivitySeries.values.filter(Number.isFinite).length >= 2)
    : selectedSeries.length > 0 && selectedSeries.every((item) => item.values.length > 0 && item.values.every((value) => Number.isFinite(value)));
  const scatterPairCount = type === 'Scatter' && selectedSeries.length >= 2
    ? Math.min(selectedSeries[0].values.length, selectedSeries[1].values.length, 80)
    : 0;
  const sensitivityPairCounts = type === 'Sensitivity' && sensitivitySeries && sensitivityMappingAudit.status === 'provided'
    ? assumptions.map((item) => {
      const inputValues = result.assumptions[item.id]?.values ?? [];
      const pairCount = Math.min(inputValues.length, sensitivitySeries.values.length);
      return Array.from({ length: pairCount }, (_, index) => Number.isFinite(inputValues[index]) && Number.isFinite(sensitivitySeries.values[index]) ? 1 : 0)
        .reduce<number>((total, valid) => total + valid, 0);
    })
    : [];
  const sensitivityPairCountByLabel = Object.fromEntries(assumptions.map((item, index) => [item.name, sensitivityPairCounts[index] ?? 0]));
  const runResultDiagnostic = getRunResultDiagnostic(result)
    ?? (executionStatus === 'failed'
      ? '当前运行状态为失败，不能展示数值图形。请重置后重新启动计算。'
      : executionStatus !== 'completed'
        ? '当前运行尚未完成，不能展示数值图形。请继续运行或重置后重新启动计算。'
        : undefined);
  const trialIndexAudit = type === 'Sensitivity'
    ? sensitivityMappingAudit
    : inspectTrialIndexMappings(selectedSeries, result.completedTrials);
  const overlayDistribution = type === 'Overlay' ? buildOverlayDistributions(selectedSeries) : null;
  const trialIndexReason = trialIndexAudit.status !== 'provided'
    ? `${trialIndexAudit.label}：${trialIndexAudit.detail}`
    : undefined;
  const trendSeriesDiagnostic = type === 'Trend'
    ? chartSeriesDiagnostic(selectedSeries, { type, view: 'Percentiles' }, result.percentileDirection)
    : undefined;
  const chartDataReason = runResultDiagnostic
    ?? trialIndexReason
    ?? (type === 'Scatter' && selectedSeries.length < 2
      ? '散点图至少需要两个当前结果序列。'
      : type === 'Scatter' && new Set(selectedSeries.map((item) => item.id)).size < 2
        ? '散点图的横轴和纵轴必须是两个不同的当前结果序列。'
        : type === 'Scatter' && scatterPairCount < 2
          ? '散点图至少需要两个同时有效的试验点。'
          : type === 'Comparison' && new Set(selectedSeries.map((item) => item.id)).size < 2
            ? '对比图至少需要两个不同的预测结果序列。'
             : type === 'Overlay' && selectedSeries.length < 2
               ? '叠加图至少需要两个当前结果预测序列。'
               : type === 'Overlay' && !overlayDistribution
                 ? '叠加图需要至少两个包含两个以上有限试验值的预测序列，且必须能建立共同数值分布域。'
                : type === 'Trend' && selectedSeries.length < 1
                  ? '仿真趋势图至少需要一个包含显式期间元数据的预测。'
                  : type === 'Trend' && trendSeriesDiagnostic
                    ? trendSeriesDiagnostic
                    : type === 'Trend' && !trendData
                    ? '所选预测缺少显式期间趋势元数据，或其期间标签、P10、中位数、P90、单位彼此不一致，不能生成可核验的趋势图。'
               : type === 'Sensitivity' && executionMode === 'server' && sensitivityAnalysisStatus === 'running'
                ? '服务端正在执行敏感性分析，请稍候。'
                : type === 'Sensitivity' && executionMode === 'server' && sensitivityAnalysisStatus === 'failed'
                  ? sensitivityAnalysisError || '服务端敏感性分析失败。'
               : type === 'Sensitivity' && executionMode === 'server' && sensitivityAnalysisStatus !== 'completed'
                ? '当前尚无已完成且谱系匹配的服务端敏感性分析结果。'
               : type === 'Sensitivity' && !sensitivityPairCounts.some((count) => count >= 2)
                ? '敏感性图至少需要两个同时有效的输入与预测试验值。'
                : type === 'Sensitivity' && sensitivityMetric !== 'data' && renderableSensitivities.length === 0
                  ? '当前敏感性结果缺少可核验的有限等级相关与方差贡献，不能显示方向条形图。'
                  : type === 'Sensitivity' ? undefined : chartSeriesDiagnostic(selectedSeries, { type, view }, result.percentileDirection));
  const chartDataAvailable = finiteSeries && !chartDataReason;
  const canShowCertaintyRange = (type === 'Forecast' || type === 'Assumption') && lineageComplete && chartDataAvailable && !runResultDiagnostic;
  const missingOverlaySelection = type === 'Overlay' && selectedForecastIds.length < 2;
  const hasRenderableSvg = lineageComplete && chartDataAvailable && !missingOverlaySelection && !(type === 'Trend' && !trendData) && !isTableView && !isSensitivityDataView;
  const acceptanceChartStyle = isCumulativeViewName(view) ? 'outline' : (type === 'Forecast' || type === 'Assumption') ? distributionChartStyle : 'default';
  const acceptanceRasterSourceSignature = [result.runId, result.modelHash, type, view, acceptanceChartStyle, renderProfile, valueLabelFormat, chartZoom, cursor, cursorIndex ?? '', primaryId, selectedForecastIds.join(','), sensitivityTargetId, sensitivityMetric, scatterXId, scatterYId, comparisonBaseId, comparisonScenarioId, certaintyMinimum, certaintyMaximum, showMeanMarker].join('|');
  const meanReadoutVisible = Boolean(canShowCertaintyRange && showMeanMarker && !isTableView && summary && Number.isFinite(summary.mean));
  const meanReadoutValue = meanReadoutVisible && summary
    ? renderProfile === 'oracle-crystal-ball-11.1' && valueLabelFormat === 'percentage'
      ? `${(summary.mean * 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
      : formatResultNumber(summary.mean)
    : undefined;
  const meanReadoutLabel = meanReadoutVisible && meanReadoutValue !== undefined
    ? `${renderProfile === 'oracle-crystal-ball-11.1' ? '平均值' : '均值'} = ${meanReadoutValue}`
    : undefined;

  return (
    <div className="chart-workspace" ref={workspaceRef}>
      <aside className="chart-sidebar"><span className="eyebrow">图表类型</span>{chartTypes.map((item) => <button key={item} className={type === item ? 'is-active' : ''} onClick={() => setType(item)}>{item === 'Forecast' ? <BarChart3 size={15} /> : item === 'Trend' ? <LineChart size={15} /> : item === 'Scatter' ? <MousePointer2 size={15} /> : <ChartNoAxesCombined size={15} />}{chartTypeLabels[item]}</button>)}</aside>
      <section className="chart-main">
        <div className="chart-config" aria-label={`${chartTypeLabels[type]}图表配置`}>
          {(type === 'Forecast' || type === 'Assumption') && <Field label={type === 'Forecast' ? '预测变量' : '假设变量'}><select value={selectedPrimary?.id ?? ''} onChange={(event) => setPrimaryId(event.target.value)}>{variables.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>}
          {(type === 'Overlay' || type === 'Trend') && <fieldset className="chart-multi"><legend>{type === 'Trend' ? '选择含显式期间数据的预测' : '选择多个预测'}</legend>{forecasts.map((item) => <label key={item.id}><input type="checkbox" checked={selectedForecastIds.includes(item.id)} onChange={(event) => toggleForecast(item.id, event.target.checked)} /> {item.name}</label>)}{type === 'Overlay' && selectedForecastIds.length < 2 && <small role="alert">至少选择两个预测以形成对比。</small>}{type === 'Trend' && selectedForecastIds.length < 1 && <small role="alert">至少选择一个包含显式期间趋势元数据的预测。</small>}</fieldset>}
          {type === 'Sensitivity' && <><Field label="目标预测"><select value={sensitivityTargetId} onChange={(event) => setSensitivityTargetId(event.target.value)}>{forecasts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><fieldset className="chart-metric"><legend>敏感性指标</legend><div className="segmented compact"><button className={sensitivityMetric === 'contribution-to-variance' ? 'is-active' : ''} onClick={() => setSensitivityMetric('contribution-to-variance')}>方差贡献（Contribution To Variance）</button><button className={sensitivityMetric === 'rank-correlation' ? 'is-active' : ''} onClick={() => setSensitivityMetric('rank-correlation')}>等级相关（Rank Correlation）</button><button className={sensitivityMetric === 'data' ? 'is-active' : ''} onClick={() => setSensitivityMetric('data')}>敏感性数据</button></div></fieldset></>}
          {type === 'Scatter' && <><Field label="横轴变量"><select value={scatterXId} onChange={(event) => setScatterXId(event.target.value)}>{allVariables.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="纵轴变量"><select value={scatterYId} onChange={(event) => setScatterYId(event.target.value)}>{allVariables.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></>}
          {type === 'Comparison' && <><Field label="基准预测"><select value={comparisonBaseId} onChange={(event) => setComparisonBaseId(event.target.value)}>{forecasts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="情景预测"><select value={comparisonScenarioId} onChange={(event) => setComparisonScenarioId(event.target.value)}>{forecasts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></>}
        </div>
        {type === 'Sensitivity' && <div className="notice notice--neutral" role="note" data-sensitivity-guidance data-recommended-trials="10000" data-completed-trials={result.completedTrials}><Info size={16} /><span>方差贡献是等级相关系数平方后归一化得到的近似方差贡献；条形长度表示贡献比例，左右方向沿用等级相关符号。敏感性分析建议至少 10,000 次试验。{result.completedTrials < 10_000 ? `当前运行 ${result.completedTrials.toLocaleString('zh-CN')} 次，低于建议值；仍可查看当前结果。` : ''}</span></div>}
        {type === 'Sensitivity' && <div className="notice notice--neutral" data-sensitivity-analysis-source={executionMode === 'server' ? 'server-task' : 'offline-browser'} data-sensitivity-analysis-status={executionMode === 'server' ? sensitivityAnalysisStatus : sensitivityMappingAudit.status === 'provided' ? 'completed' : 'idle'}><Server size={16} /><span>{executionMode === 'server' ? sensitivityAnalysisStatus === 'running' ? '服务端正在执行敏感性分析。' : sensitivityAnalysisStatus === 'completed' ? '当前图表与数据表来自服务端敏感性分析；结果已与当前任务、运行谱系和目标预测复验，不代表 Oracle 一致。' : sensitivityAnalysisStatus === 'failed' ? sensitivityAnalysisError : '等待有效的服务端敏感性分析条件。' : '当前图表与数据表来自显式离线浏览器敏感性分析；不代表服务端任务结果或 Oracle 一致。'}</span></div>}
        <div className="chart-toolbar">
          {(type === 'Forecast' || type === 'Assumption') && <div className="chart-toolbar__views">
            <div className="segmented compact">{['Frequency', 'Probability', 'Density', 'Cumulative', 'Reverse Cumulative', 'Statistics', 'Percentiles'].map((item) => <button key={item} className={view === item ? 'is-active' : ''} onClick={() => setView(item)}>{viewLabels[item]}</button>)}</div>
            {!isTableView && !isCumulativeViewName(view) && <div className="segmented compact" aria-label="分布图形态"><button className={distributionChartStyle === 'column' ? 'is-active' : ''} onClick={() => setDistributionChartStyle('column')}>柱形</button><button className={distributionChartStyle === 'area' ? 'is-active' : ''} onClick={() => setDistributionChartStyle('area')}>面积</button><button className={distributionChartStyle === 'outline' ? 'is-active' : ''} onClick={() => setDistributionChartStyle('outline')}>轮廓</button></div>}
          </div>}
          {(type === 'Forecast' || type === 'Assumption') && <div className="chart-toolbar__options">
            <span className="chart-render-source" role="note" data-execution-mode={typeof resultExecutionMode === 'string' ? resultExecutionMode : 'product-runtime'} data-render-data-source={chartRenderDataSource} data-forecast-value-provenance={chartForecastValueProvenance} data-oracle-replay-available={String(oracleReferenceSequenceLoaded)} data-oracle-chart-evidence-bound={String(Boolean(oracleChartContract))} data-oracle-layout-evidence-bound={String(Boolean(oracleChartContract || partialOracleChartCompatibility))} data-oracle-chart-endpoint-status={partialOracleChartCompatibility ? 'unresolved' : oracleChartContract ? 'resolved' : 'unbound'} aria-label={chartRenderSourceAriaLabel} title={chartRenderSourceTitle}>{chartRenderSourceLabel}</span>
            {canShowCertaintyRange && !isTableView && <label className="chart-mean-toggle"><input type="checkbox" aria-label="显示均值标记" checked={showMeanMarker} onChange={(event) => setShowMeanMarker(event.target.checked)} /><span>显示均值标记</span></label>}
          </div>}
          <div className="chart-toolbar__actions">
            {(type === 'Forecast' || type === 'Assumption') && !isTableView && <IconButton label={cursor ? '关闭图表游标' : '开启图表游标'} active={cursor} onClick={() => { setCursor((value) => !value); setCursorIndex(null); }}><MousePointer2 size={15} /></IconButton>}
            <IconButton label="缩小图表" onClick={() => setChartZoom((value) => Math.max(80, value - 10))}><ZoomOut size={15} /></IconButton><span>{chartZoom}%</span>
            <IconButton label="放大图表" onClick={() => setChartZoom((value) => Math.min(130, value + 10))}><ZoomIn size={15} /></IconButton>
            <IconButton label="还原图表" onClick={() => setChartZoom(100)}><RefreshCcw size={15} /></IconButton>
          </div>
        </div>
        {canShowCertaintyRange && !useSvgCertaintyControls && <section className={cx('certainty-range', certaintyDiagnostic && 'is-invalid')} aria-label="确定性范围">
          <div className="certainty-range__inputs"><Field label="确定性范围下界"><input type="text" inputMode="decimal" placeholder="-∞" aria-label="确定性范围下界" value={certaintyMinimum} onChange={(event) => setCertaintyMinimum(event.target.value)} /></Field><Field label="确定性范围上界"><input type="text" inputMode="decimal" placeholder="∞" aria-label="确定性范围上界" value={certaintyMaximum} onChange={(event) => setCertaintyMaximum(event.target.value)} /></Field><span className="certainty-range__hint">闭区间；输入 -∞ / ∞ 表示无界</span></div>
          <div className="certainty-range__result" role="status" aria-live="polite" data-testid="certainty-range-result" data-certainty-minimum={certaintyRange?.minimum} data-certainty-maximum={certaintyRange?.maximum} data-certainty-probability={certaintyRange?.probability} data-certainty-count={certaintyRange?.count} data-certainty-total-count={certaintyRange?.totalCount}>{certaintyDiagnostic ? <><strong>范围无效</strong><span>{certaintyDiagnostic}</span></> : <><strong>闭区间确定性 {(certaintyProbability * 100).toFixed(2)}%</strong><span>{formatCertaintyBound(certaintyMinimumValue!)} ≤ X ≤ {formatCertaintyBound(certaintyMaximumValue!)} · {certaintyCount.toLocaleString('zh-CN')} / {(primarySeries?.values.length ?? 0).toLocaleString('zh-CN')} 次有效试验</span></>}</div>
        </section>}
        {missingOverlaySelection ? <EmptyState icon={<ChartNoAxesCombined size={28} />} title="至少选择两个预测" text="请在上方勾选两个或更多预测变量形成对比。" /> : !lineageComplete ? <div className="chart-frame" role="status" aria-live="polite"><ResultLineage result={result} compact /><EmptyState icon={<ChartNoAxesCombined size={28} />} title="结果谱系不完整" text="当前结果缺少运行版本、运行标识、模型哈希或生成时间，不能展示数值图形。请重新启动计算。" /></div> : !chartDataAvailable ? <ChartDataUnavailable result={result} type={type} selectedSeries={selectedSeries} reason={chartDataReason} trialIndexAudit={trialIndexAudit} /> : type === 'Trend' && !trendData ? <div className="chart-frame"><div className="chart-title"><div><span className="eyebrow">{chartTypeLabels[type]}图表</span><h3>{chartTitle ?? '计算输出'}</h3></div><ResultBadge label="当前运行结果" /></div><ResultLineage result={result} compact /><TrialIndexAuditNotice audit={trialIndexAudit} /><TrendUnavailable /></div> : <div className="chart-frame"><div className="chart-title"><div><span className="eyebrow">{chartTypeLabels[type]}图表</span><h3>{chartTitle ?? '计算输出'}</h3></div><ResultBadge label="当前运行结果" /></div>{isTableView && summary ? <StatisticsTable series={selectedSeries[0]} result={result} view={view} /> : isSensitivityDataView ? <SensitivityDataTable sensitivities={displayedSensitivities} pairCounts={sensitivityPairCountByLabel} result={result} /> : <ChartSvg type={type} view={view} distributionChartStyle={distributionChartStyle} renderProfile={renderProfile} valueLabelFormat={valueLabelFormat} zoom={chartZoom} cursor={cursor} cursorIndex={cursorIndex} onCursorIndexChange={setCursorIndex} series={selectedSeries} sensitivities={renderableSensitivities} sensitivityMetric={sensitivityMetric} result={result} trendData={trendData} overlayDistribution={overlayDistribution} certaintyRange={canShowCertaintyRange ? certaintyRange : undefined} showMeanMarker={showMeanMarker} onCertaintyMinimumChange={(value) => setCertaintyMinimum(String(value))} onCertaintyMaximumChange={(value) => setCertaintyMaximum(String(value))} />}<TrialIndexAuditNotice audit={trialIndexAudit} /><div className="chart-legend">{type === 'Trend' ? <>{trendData?.series.map((item, index) => <span key={item.id}><i className={`legend-color ${index === 0 ? 'one' : index === 1 ? 'two' : ''}`} />{item.name}中位数</span>)}<span><i className="legend-color legend-color--trend-band" />{trendData?.intervalLabel}</span><span className="chart-summary">{trendData?.labels.length ?? 0} 个真实期间 · {trendData?.series.length ?? 0} 条显式预测序列</span></> : <>{(type === 'Forecast' || type === 'Assumption') && !isTableView && <><span><i className="legend-color--histogram" />{isCumulativeViewName(view) ? '轮廓' : distributionChartStyle === 'column' ? '柱形' : distributionChartStyle === 'area' ? '面积' : '轮廓'}：{viewLabels[view] ?? view}</span>{view === 'Probability' && <span><i className="legend-color--axis" />右轴：频数</span>}</>}<span><i className="legend-color one" />{selectedSeries[0]?.name ?? '当前序列'}</span>{selectedSeries[1] && <span><i className="legend-color two" />{selectedSeries[1].name}</span>}{meanReadoutVisible && meanReadoutLabel && <span className="chart-mean-readout" data-mean-readout="true" data-mean-readout-value={summary?.mean}>{meanReadoutLabel}</span>}{summary && <span className="chart-summary">有效试验 {summary.count.toLocaleString('zh-CN')} / 总试验 {totalTrials.toLocaleString('zh-CN')} · 均值 {formatResultNumber(summary.mean)} · 中位数 {formatResultNumber(summary.median)} · 标准差 {formatResultNumber(summary.standardDeviation)}</span>}</>}</div><ResultLineage result={result} compact /></div>}
        {import.meta.env.DEV && hasRenderableSvg && <DevelopmentAcceptanceRaster workspaceRef={workspaceRef} result={result} view={view} chartStyle={acceptanceChartStyle} sourceSignature={acceptanceRasterSourceSignature} />}
        {type === 'Trend' && chartDataAvailable && trendData && <div className="notice notice--neutral"><Info size={16} /><span>当前趋势仅消费仿真引擎或结果快照提供的显式期间元数据，共 {trendData.labels.length} 个真实期间、{trendData.series.length} 条预测序列；不会把 Forecast 顺序或汇总统计解释为期间。尚无 Oracle Trend Chart SVG 或快照黄金，不声明 Oracle 一致。</span></div>}
         {lineageComplete && !runResultDiagnostic && type === 'Trend' && trendData && <p className="chart-a11y">趋势图替代摘要：展示 {trendData.labels.length} 个真实期间与 {trendData.series.length} 条显式预测序列，区间口径为 {trendData.intervalLabel}；{trendData.series.map((item) => `${item.name} 的中位数依次为 ${item.periods.map((period) => `${period.label} ${formatResultNumber(period.median)}`).join('，')}`).join('；')}。</p>}
         {lineageComplete && !runResultDiagnostic && type !== 'Trend' && summary && <p className="chart-a11y">图表替代摘要：有效试验 {summary.count.toLocaleString('zh-CN')} / 总试验 {totalTrials.toLocaleString('zh-CN')}，均值 {formatResultNumber(summary.mean)}，{result.percentileDirection === 'above' ? <>高于方向 P10 阈值为 {formatResultNumber(summary.percentiles.p10)}，P90 阈值为 {formatResultNumber(summary.percentiles.p90)}</> : <>第 10 至第 90 百分位区间为 {formatResultNumber(summary.percentiles.p10)} 至 {formatResultNumber(summary.percentiles.p90)}</>}。</p>}
      </section>
    </div>
  );
}

function formatResultNumber(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const absolute = Math.abs(value);
  const digits = absolute > 0 && absolute < 1 ? 4 : absolute < 100 ? 2 : 0;
  return value.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

function parseCertaintyBound(value: string): number | undefined {
  const normalized = value.trim().replace(/^−/, '-');
  if (!normalized) return undefined;
  if (normalized === '-∞' || normalized === '-Infinity') return Number.NEGATIVE_INFINITY;
  if (normalized === '∞' || normalized === '+∞' || normalized === 'Infinity' || normalized === '+Infinity') return Number.POSITIVE_INFINITY;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatCertaintyBound(value: number): string {
  if (value === Number.NEGATIVE_INFINITY) return '-∞';
  if (value === Number.POSITIVE_INFINITY) return '∞';
  return formatResultNumber(value);
}

function normalizeFiniteValue(value: number, minimum: number, maximum: number): number {
  if (![value, minimum, maximum].every(Number.isFinite)) return 0.5;
  if (minimum === maximum) return 0.5;
  // Scaling before subtraction keeps a legal finite range such as
  // [-Number.MAX_VALUE, Number.MAX_VALUE] inside finite SVG coordinates.
  const scale = Math.max(1, Math.abs(minimum), Math.abs(maximum));
  const scaledMinimum = minimum / scale;
  const scaledMaximum = maximum / scale;
  const scaledValue = value / scale;
  const scaledRange = scaledMaximum - scaledMinimum;
  if (!(scaledRange > 0) || !Number.isFinite(scaledRange)) return 0.5;
  return Math.min(1, Math.max(0, (scaledValue - scaledMinimum) / scaledRange));
}

type OverlayDistributionBin = {
  minimum: number;
  maximum: number;
  count: number;
  probability: number;
};

type OverlayDistribution = {
  id: string;
  name: string;
  bins: OverlayDistributionBin[];
};

/** Build all overlay curves on one shared value domain; never fall back to trial-order lines. */
function buildOverlayDistributions(series: SimulationSeries[], requestedBins = 18): { minimum: number; maximum: number; distributions: OverlayDistribution[] } | null {
  const finiteSeries = series.map((item) => ({ ...item, values: item.values.filter(Number.isFinite) }));
  if (finiteSeries.length < 2 || finiteSeries.some((item) => item.values.length < 2)) return null;
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (const item of finiteSeries) {
    for (const value of item.values) {
      if (value < minimum) minimum = value;
      if (value > maximum) maximum = value;
    }
  }
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return null;
  if (minimum === maximum) {
    return {
      minimum,
      maximum,
      distributions: finiteSeries.map((item) => [{
        id: item.id,
        name: item.name,
        bins: [{ minimum, maximum, count: item.values.length, probability: 1 }],
      }]).flat(),
    };
  }
  const binCount = Math.max(1, Number.isFinite(requestedBins) ? Math.floor(requestedBins) : 1);
  const scale = Math.max(1, Math.abs(minimum), Math.abs(maximum));
  const boundaries = Array.from({ length: binCount + 1 }, (_, index) => {
    if (index === 0) return minimum;
    if (index === binCount) return maximum;
    const fraction = index / binCount;
    const value = (minimum / scale + (maximum / scale - minimum / scale) * fraction) * scale;
    return Number.isFinite(value) ? value : minimum + (maximum - minimum) * fraction;
  });
  const distributions = finiteSeries.map((item) => {
    const counts = Array.from({ length: binCount }, () => 0);
    for (const value of item.values) {
      let index = 0;
      if (value >= maximum) index = binCount - 1;
      else {
        while (index < binCount - 1 && value > boundaries[index + 1]!) index += 1;
      }
      counts[index] += 1;
    }
    return {
      id: item.id,
      name: item.name,
      bins: counts.map((count, index) => ({
        minimum: boundaries[index]!,
        maximum: boundaries[index + 1]!,
        count,
        probability: count / item.values.length,
      })),
    };
  });
  return { minimum, maximum, distributions };
}

function downsample(values: number[], count = 24) {
  if (values.length <= count) return values;
  const size = values.length / count;
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * size);
    const end = Math.max(start + 1, Math.floor((index + 1) * size));
    const slice = values.slice(start, end);
    return slice.reduce((sum, value) => sum + value, 0) / slice.length;
  });
}

function StatisticsTable({ series, result, view }: { series?: SimulationSeries; result: SimulationResult; view: string }) {
  // ChartWorkspace owns the single lineage panel for every chart view. Keep
  // the table focused on statistics so switching to table mode does not
  // duplicate the same run metadata.
  if (!series) return <div className="statistics-table-wrap"><EmptyState icon={<ChartNoAxesCombined size={28} />} title="尚无有效数据" text="当前运行没有可用于显示的有效试验。" /></div>;
  const statistics = series.statistics;
  const lineage = getResultLineage(result);
  const trialIndexAudit = inspectTrialIndexMapping(series, result.completedTrials);
  const percentileRows = [[10, statistics.percentiles.p10], [25, statistics.percentiles.p25], [50, statistics.percentiles.p50], [75, statistics.percentiles.p75], [90, statistics.percentiles.p90]] as Array<[number, number]>;
  const rows: Array<[string, string]> = view === 'Percentiles'
    ? percentileRows.map(([percentile, value]) => [percentileResultLabel(percentile, result.percentileDirection), formatResultNumber(value)])
    : [
      ['有效试验数', statistics.count.toLocaleString('zh-CN')],
      ['总试验数', result.completedTrials.toLocaleString('zh-CN')],
      ['均值', formatResultNumber(statistics.mean)],
      ['中位数', formatResultNumber(statistics.median)],
      ['众数', formatResultNumber(statistics.mode ?? Number.NaN)],
      ['标准差', formatResultNumber(statistics.standardDeviation)],
      ['方差', formatResultNumber(statistics.variance ?? Number.NaN)],
      ['偏度', formatResultNumber(statistics.skewness ?? Number.NaN)],
      ['峰度', formatResultNumber(statistics.kurtosis ?? Number.NaN)],
      ['变异系数', formatResultNumber(statistics.coefficientOfVariation ?? Number.NaN)],
      ['均值标准误', formatResultNumber(statistics.meanStandardError ?? Number.NaN)],
      ['最小值', formatResultNumber(statistics.minimum)],
      ['最大值', formatResultNumber(statistics.maximum)],
      ['极差', formatResultNumber(statistics.range ?? statistics.maximum - statistics.minimum)],
    ];
  return <div className="statistics-table-wrap"><TrialIndexAuditNotice audit={trialIndexAudit} /><table className="statistics-table" aria-label={`${series.name}${view === 'Percentiles' ? '百分位数' : '统计量'}表`} data-run-id={lineage.runId} data-model-hash={lineage.modelHash} data-result-version={lineage.resultVersion} data-created-at={lineage.createdAt} data-engine-version={result.engineVersion || '未提供'} data-seed={result.seed} data-requested-trials={result.requestedTrials} data-completed-trials={result.completedTrials} data-calculation-errors={result.calculationErrors} data-sampling-method={result.runConfiguration?.samplingMethod ?? result.samplingMethod} data-percentile-direction={result.runConfiguration?.percentileDirection ?? result.percentileDirection ?? 'below'} data-same-random-numbers={String(result.runConfiguration?.useSameRandomNumbers ?? true)} data-trial-index-status={trialIndexAudit.status} data-trial-index-count={trialIndexAudit.count}><thead><tr><th>指标</th><th>值</th></tr></thead><tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody></table><p className="table-footnote">有效试验数 / 总试验数：{statistics.count.toLocaleString('zh-CN')} / {result.completedTrials.toLocaleString('zh-CN')}；{trialIndexAudit.label}</p></div>;
}

function SensitivityDataTable({ sensitivities, pairCounts, result }: { sensitivities: SensitivityResult[]; pairCounts: Record<string, number>; result: SimulationResult }) {
  const lineage = getResultLineage(result);
  return <div className="statistics-table-wrap"><table className="statistics-table" aria-label="敏感性数据表" data-run-id={lineage.runId} data-model-hash={lineage.modelHash} data-result-version={lineage.resultVersion} data-created-at={lineage.createdAt} data-engine-version={result.engineVersion || '未提供'} data-seed={result.seed} data-requested-trials={result.requestedTrials} data-completed-trials={result.completedTrials} data-calculation-errors={result.calculationErrors} data-sampling-method={result.runConfiguration?.samplingMethod ?? result.samplingMethod} data-percentile-direction={result.runConfiguration?.percentileDirection ?? result.percentileDirection ?? 'below'} data-same-random-numbers={String(result.runConfiguration?.useSameRandomNumbers ?? true)} data-total-trials={result.completedTrials}><thead><tr><th>假设</th><th>有效配对</th><th>等级相关</th><th>方差贡献</th></tr></thead><tbody>{sensitivities.map((item) => <tr key={item.label} data-paired-count={pairCounts[item.label] ?? 0} data-rank-correlation={Number.isFinite(item.rankCorrelation) ? item.rankCorrelation : undefined} data-contribution-to-variance={Number.isFinite(item.contributionToVariance) ? item.contributionToVariance : undefined} data-relationship-direction={item.rankCorrelation < 0 ? 'negative' : item.rankCorrelation > 0 ? 'positive' : 'neutral'}><th scope="row">{item.label}</th><td>{(pairCounts[item.label] ?? 0).toLocaleString('zh-CN')} / {result.completedTrials.toLocaleString('zh-CN')}</td><td>{Number.isFinite(item.rankCorrelation) ? item.rankCorrelation.toFixed(4) : '—'}</td><td>{Number.isFinite(item.contributionToVariance) ? `${(item.contributionToVariance * 100).toFixed(2)}%` : '—'}</td></tr>)}</tbody></table><p className="table-footnote">结果来自当前运行；有效配对按输入与目标预测逐试验成对删除，完整分母为 {result.completedTrials.toLocaleString('zh-CN')} 次试验；运行标识：{lineage.runId}；模型哈希：{lineage.modelHash}；结果版本：{lineage.resultVersion}</p></div>;
}

type DistributionGeometryPoint = {
  index: number;
  binIndex: number | null;
  kind: 'lower-bound' | 'bin-center' | 'bin-lower-bound' | 'bin-upper-bound' | 'upper-bound';
  x: number;
  y: number;
  threshold: number;
  value: number;
  count: number;
  minimum?: number;
  maximum?: number;
  probability?: number;
  density?: number;
};

function ChartSvg({ type, view, distributionChartStyle, renderProfile, valueLabelFormat, zoom, cursor, cursorIndex, onCursorIndexChange, series, sensitivities, sensitivityMetric, result, trendData, overlayDistribution, certaintyRange, showMeanMarker, onCertaintyMinimumChange, onCertaintyMaximumChange }: { type: ChartType; view: string; distributionChartStyle: 'column' | 'area' | 'outline'; renderProfile: ChartRenderProfile; valueLabelFormat: ChartValueLabelFormat; zoom: number; cursor: boolean; cursorIndex: number | null; onCursorIndexChange: (index: number | null) => void; series: SimulationSeries[]; sensitivities: SensitivityResult[]; sensitivityMetric: SensitivityMetric; result: SimulationResult; trendData?: TrendChartData | null; overlayDistribution?: { minimum: number; maximum: number; distributions: OverlayDistribution[] } | null; certaintyRange?: { minimum: number; maximum: number; probability: number; count: number; totalCount: number }; showMeanMarker?: boolean; onCertaintyMinimumChange?: (value: number | string) => void; onCertaintyMaximumChange?: (value: number | string) => void }) {
  const isDistributionChart = (chartType: ChartType) => chartType === 'Forecast' || chartType === 'Assumption';
  const compatibilityProfile = isDistributionChart(type) && renderProfile === 'oracle-crystal-ball-11.1';
  const effectiveRenderProfile: ChartRenderProfile = compatibilityProfile ? 'oracle-crystal-ball-11.1' : 'default';
  const resultExecutionMode = (result as SimulationResult & { executionMode?: unknown }).executionMode;
  const externalForecastSequenceLoaded = resultExecutionMode === 'external-forecast-sequence';
  const externalSequenceReplayLoaded = resultExecutionMode === 'external-sequence';
  const oracleReferenceSequenceLoaded = externalSequenceReplayLoaded || externalForecastSequenceLoaded;
  const oracleChartContract = oracleReferenceSequenceLoaded && type === 'Forecast' ? inspectOracleChartContract(result.oracleChartContract) : undefined;
  const partialOracleChartCompatibility = oracleReferenceSequenceLoaded && type === 'Forecast' && result.oracleChartContract === undefined
    ? inspectPartialOracleChartCompatibility((result as SimulationResult & { chartCompatibility?: unknown }).chartCompatibility)
    : undefined;
  const partialContentLayout = partialOracleChartCompatibility?.presentation?.contentLayout;
  const evidenceXAxisTicks = compatibilityProfile ? oracleChartContract?.xAxisTicks ?? partialContentLayout?.xAxisTicks : undefined;
  const evidenceFrequencyAxisTicks = compatibilityProfile ? oracleChartContract?.frequencyAxisTicks ?? partialContentLayout?.frequencyAxisTicks : undefined;
  const oracleContent700Layout = oracleChartContract?.version === '1.1.0' && oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-700x385-v1';
  const oracleContent708Layout = oracleChartContract?.version === '1.1.0' && oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-708x385-v1';
  const oracleContent654Layout = oracleChartContract?.version === '1.1.0' && oracleChartContract.layoutProfileId === 'oracle-cb-11.1-forecast-content-654x362-v1';
  const oracleContent841PartialLayout = Boolean(partialOracleChartCompatibility);
  const oracleNativeContentLayout = oracleContent654Layout || oracleContent700Layout || oracleContent708Layout || oracleContent841PartialLayout;
  const oracleNativeHeadroomAxisLayout = oracleContent654Layout || oracleContent708Layout;
  const renderDataSource = externalForecastSequenceLoaded ? 'oracle-external-forecast-sequence-reference' : externalSequenceReplayLoaded ? 'oracle-external-replay' : 'product-runtime';
  const forecastValueProvenance = externalForecastSequenceLoaded ? 'oracle-public-captured-output' : externalSequenceReplayLoaded ? 'formula-replay' : 'product-runtime';
  const compatibilityCumulativeGeometry = compatibilityProfile && (view === 'Cumulative' || view === 'Reverse Cumulative');
  const oracleLoan3dColumn = Boolean(partialContentLayout && view === 'Frequency' && distributionChartStyle === 'column');
  const chartGeometry = oracleContent841PartialLayout
    ? partialContentLayout
      ? { svgWidth: 841, svgHeight: 406, frameX: 73, frameY: 59, frameWidth: 705, frameHeight: 244, frameRight: 778, frameBottom: 303, plotX: partialContentLayout.plot.x, plotY: partialContentLayout.plot.y, plotWidth: partialContentLayout.plot.width, plotHeight: partialContentLayout.plot.height, baseline: partialContentLayout.plot.baseline, profileTitleX: 420.5, profileTitleY: 45, axisTitleX: 420.5, axisTitleY: 340 }
      : compatibilityCumulativeGeometry
        ? { svgWidth: 841, svgHeight: 406, frameX: 73, frameY: 16, frameWidth: 679, frameHeight: 304, frameRight: 752, frameBottom: 320, plotX: 74, plotY: 17, plotWidth: 678, plotHeight: 303, baseline: 320, profileTitleX: 412, profileTitleY: 0, axisTitleX: 412, axisTitleY: 366 }
        : { svgWidth: 841, svgHeight: 406, frameX: 73, frameY: 16, frameWidth: 695, frameHeight: 304, frameRight: 768, frameBottom: 320, plotX: 74, plotY: 17, plotWidth: 694, plotHeight: 303, baseline: 320, profileTitleX: 420, profileTitleY: 0, axisTitleX: 420, axisTitleY: 366 }
    : oracleContent708Layout
    ? compatibilityCumulativeGeometry
      ? { svgWidth: 708, svgHeight: 385, frameX: 73, frameY: 12, frameWidth: 554, frameHeight: 301, frameRight: 627, frameBottom: 313, plotX: 74, plotY: 13, plotWidth: 553, plotHeight: 300, baseline: 313, profileTitleX: 350, profileTitleY: 0, axisTitleX: 350, axisTitleY: 345 }
      : { svgWidth: 708, svgHeight: 385, frameX: 73, frameY: 12, frameWidth: 570, frameHeight: 301, frameRight: 643, frameBottom: 313, plotX: 74, plotY: 13, plotWidth: 569, plotHeight: 300, baseline: 313, profileTitleX: 358, profileTitleY: 0, axisTitleX: 358, axisTitleY: 345 }
    : oracleContent654Layout
    ? compatibilityCumulativeGeometry
      ? { svgWidth: 654, svgHeight: 362, frameX: 73, frameY: 15, frameWidth: 500, frameHeight: 275, frameRight: 573, frameBottom: 290, plotX: 74, plotY: 16, plotWidth: 499, plotHeight: 274, baseline: 290, profileTitleX: 323, profileTitleY: 0, axisTitleX: 323, axisTitleY: 322 }
      : { svgWidth: 654, svgHeight: 362, frameX: 73, frameY: 15, frameWidth: 516, frameHeight: 275, frameRight: 589, frameBottom: 290, plotX: 74, plotY: 16, plotWidth: 515, plotHeight: 274, baseline: 290, profileTitleX: 331, profileTitleY: 0, axisTitleX: 331, axisTitleY: 322 }
    : oracleContent700Layout
    ? compatibilityCumulativeGeometry
      ? { svgWidth: 700, svgHeight: 385, frameX: 73, frameY: 16, frameWidth: 546, frameHeight: 283, frameRight: 619, frameBottom: 299, plotX: 74, plotY: 17, plotWidth: 545, plotHeight: 282, baseline: 299, profileTitleX: 346, profileTitleY: 0, axisTitleX: 346, axisTitleY: 331 }
      : { svgWidth: 700, svgHeight: 385, frameX: 73, frameY: 16, frameWidth: 562, frameHeight: 283, frameRight: 635, frameBottom: 299, plotX: 74, plotY: 17, plotWidth: 561, plotHeight: 282, baseline: 299, profileTitleX: 354, profileTitleY: 0, axisTitleX: 354, axisTitleY: 331 }
    : compatibilityProfile
    ? compatibilityCumulativeGeometry
      // Oracle 11.1 narrows cumulative views to make room for the longer
      // bidirectional axis titles. These coordinates come from the licensed
      // A/B 674×364 content captures; frequency views retain their wider frame.
      ? { svgWidth: 674, svgHeight: 364, frameX: 57, frameY: 31, frameWidth: 555, frameHeight: 302, frameRight: 612, frameBottom: 333, plotX: 72, plotY: 46, plotWidth: 540, plotHeight: 287, baseline: 333, profileTitleX: 342.5, profileTitleY: 15, axisTitleX: 337, axisTitleY: 360 }
      : { svgWidth: 674, svgHeight: 364, frameX: 57, frameY: 32, frameWidth: 571, frameHeight: 300, frameRight: 628, frameBottom: 332, plotX: 72, plotY: 41, plotWidth: 540, plotHeight: 291, baseline: 332, profileTitleX: 342.5, profileTitleY: 15, axisTitleX: 337, axisTitleY: 360 }
    : { svgWidth: 640, svgHeight: 290, frameX: 56, frameY: 26, frameWidth: 559, frameHeight: 212, frameRight: 615, frameBottom: 238, plotX: 65, plotY: 45, plotWidth: 535, plotHeight: 190, baseline: 235, profileTitleX: 320, profileTitleY: 18, axisTitleX: 292, axisTitleY: 278 };
  const svgViewBox = `0 0 ${chartGeometry.svgWidth} ${chartGeometry.svgHeight}`;
  const distributionPlot = { x: chartGeometry.plotX, y: chartGeometry.plotY, width: chartGeometry.plotWidth, height: chartGeometry.plotHeight, baseline: chartGeometry.baseline };
  const scale = zoom / 100;
  const lineage = getResultLineage(result);
  const viewLabels: Record<string, string> = { Frequency: '频数', Probability: '频率', Density: '概率密度', Cumulative: '累积', 'Reverse Cumulative': '反向累积', Statistics: '统计量', Percentiles: '百分位数' };
  const primary = series[0];
  const formatSvgCertaintyBound = (value: number | undefined, negative: boolean) => value === Number.NEGATIVE_INFINITY
    ? '-∞'
    : value === Number.POSITIVE_INFINITY
      ? '∞'
      : Number.isFinite(value) ? String(value) : negative ? '-∞' : '∞';
  const [svgCertaintyMinimum, setSvgCertaintyMinimum] = useState(() => formatSvgCertaintyBound(certaintyRange?.minimum, true));
  const [svgCertaintyMaximum, setSvgCertaintyMaximum] = useState(() => formatSvgCertaintyBound(certaintyRange?.maximum, false));
  useEffect(() => {
    if (!certaintyRange) return;
    setSvgCertaintyMinimum(formatSvgCertaintyBound(certaintyRange.minimum, true));
    setSvgCertaintyMaximum(formatSvgCertaintyBound(certaintyRange.maximum, false));
  }, [certaintyRange?.minimum, certaintyRange?.maximum, primary?.id]);
  const trialIndexAudit = inspectTrialIndexMappings(series, result.completedTrials);
  const isCumulativeView = view === 'Cumulative' || view === 'Reverse Cumulative';
  const distributionMode: DistributionView = view === 'Frequency' ? 'frequency' : view === 'Density' ? 'density' : view === 'Cumulative' ? 'cumulative' : view === 'Reverse Cumulative' ? 'reverse-cumulative' : 'probability';
  const validDistributionCount = primary?.values.filter(Number.isFinite).length ?? 0;
  const forecastDisplayBins = oracleChartContract?.bins ?? 50;
  const forecastDisplayStandardDeviations = oracleChartContract?.automaticDisplay.standardDeviations ?? partialOracleChartCompatibility?.automaticDisplay.standardDeviations ?? 2.8;
  const forecastDisplayIncludeMaximum = oracleChartContract?.automaticDisplay.includeMaximum ?? true;
  const distributionDisplay = primary && type === 'Forecast'
    ? buildDisplayDistributionView(primary.values, distributionMode, forecastDisplayBins, forecastDisplayStandardDeviations, forecastDisplayIncludeMaximum)
    : primary && type === 'Assumption'
      ? { bins: buildDistributionView(primary.values, distributionMode, 50), totalCount: validDistributionCount, displayedCount: validDistributionCount, belowRangeCount: 0, aboveRangeCount: 0 }
      : { bins: [], totalCount: 0, displayedCount: 0, belowRangeCount: 0, aboveRangeCount: 0 };
  const distributionBins = distributionDisplay.bins;
  const distributionMaximum = Math.max(1e-12, distributionBins.reduce((maximum, bin) => Math.max(maximum, Number.isFinite(bin.value) ? bin.value : 0), 0));
  const maximumBinCount = distributionBins.reduce((maximum, bin) => Math.max(maximum, bin.count), 0);
  const compatibleCountHeadroomMaximum = maximumBinCount * 1.05;
  const compatibleCountTargetStep = compatibleCountHeadroomMaximum / 6;
  const compatibleCountMagnitude = compatibleCountTargetStep > 0 ? 10 ** Math.floor(Math.log10(compatibleCountTargetStep)) : 1;
  const compatibleCountNormalizedStep = compatibleCountTargetStep / compatibleCountMagnitude;
  const compatibleCountNiceFactor = compatibleCountNormalizedStep <= 1.5 ? 1 : compatibleCountNormalizedStep <= 3 ? 2 : compatibleCountNormalizedStep <= 7 ? 5 : 10;
  const compatibleCountTickStep = evidenceFrequencyAxisTicks?.step ?? (oracleNativeHeadroomAxisLayout
    ? Math.max(1, compatibleCountNiceFactor * compatibleCountMagnitude)
    : Math.max(1, Math.ceil(maximumBinCount / 12)));
  const compatibleCountAxisMaximum = evidenceFrequencyAxisTicks?.maximum ?? (oracleNativeHeadroomAxisLayout
    ? Math.max(compatibleCountTickStep, compatibleCountHeadroomMaximum)
    : Math.max(compatibleCountTickStep, Math.ceil(maximumBinCount / compatibleCountTickStep) * compatibleCountTickStep));
  const compatibleProbabilityAxisMaximum = partialContentLayout?.probabilityAxisTicks.maximum ?? compatibleCountAxisMaximum / Math.max(1, distributionDisplay.totalCount);
  const compatibilityCountAxis = compatibilityProfile && (view === 'Frequency' || view === 'Probability');
  const compatibilityCumulativeAxis = compatibilityProfile && isCumulativeView;
  const compatibleProbabilityTickStep = compatibilityCumulativeAxis
    ? 0.1
    : partialContentLayout
      ? partialContentLayout.probabilityAxisTicks.step
    : oracleNativeHeadroomAxisLayout
      ? compatibleCountTickStep / Math.max(1, distributionDisplay.totalCount)
      : 0.01;
  const cumulativeFrequencyTargetStep = distributionDisplay.totalCount / 10;
  const cumulativeFrequencyMagnitude = cumulativeFrequencyTargetStep > 0 ? 10 ** Math.floor(Math.log10(cumulativeFrequencyTargetStep)) : 1;
  const cumulativeFrequencyNormalizedStep = cumulativeFrequencyTargetStep / cumulativeFrequencyMagnitude;
  const cumulativeFrequencyStepFactor = cumulativeFrequencyNormalizedStep <= 1 ? 1 : cumulativeFrequencyNormalizedStep <= 2 ? 2 : cumulativeFrequencyNormalizedStep <= 5 ? 5 : 10;
  const compatibleCumulativeFrequencyTickStep = Math.max(1, cumulativeFrequencyStepFactor * cumulativeFrequencyMagnitude);
  const compatibleCumulativeFrequencyAxisMaximum = Math.max(compatibleCumulativeFrequencyTickStep, Math.ceil(distributionDisplay.totalCount / compatibleCumulativeFrequencyTickStep) * compatibleCumulativeFrequencyTickStep);
  const distributionGeometryMaximum = compatibilityCountAxis
    ? view === 'Frequency' ? compatibleCountAxisMaximum : compatibleProbabilityAxisMaximum
    : distributionMaximum;
  const distributionWidth = distributionBins.length ? distributionPlot.width / distributionBins.length : 1;
  const distributionMinimum = distributionBins[0]?.minimum;
  const distributionMaximumValue = distributionBins[distributionBins.length - 1]?.maximum;
  const percentageLabels = compatibilityProfile && valueLabelFormat === 'percentage';
  const formatDistributionValue = (value: number, fixedDigits?: number) => percentageLabels
    ? `${(value * 100).toLocaleString('zh-CN', { minimumFractionDigits: fixedDigits ?? 0, maximumFractionDigits: fixedDigits ?? 2 })}%`
    : formatResultNumber(value);
  // Oracle Forecast windows keep two decimal places on percentage x-axis ticks
  // (for example, 4.00% and 5.00%), while the mean/cursor labels use their own
  // precision. Keep this profile-only formatting separate from the product's
  // default display and from the underlying finite numeric values.
  const formatDistributionAxisValue = (value: number) => percentageLabels
    ? `${(value * 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
    : formatDistributionValue(value);
  const certaintyDragRef = useRef<'minimum' | 'maximum' | null>(null);
  const certaintyRangeGeometry = certaintyRange && Number.isFinite(distributionMinimum) && Number.isFinite(distributionMaximumValue) && (type === 'Forecast' || type === 'Assumption')
    ? (() => {
      const minimum = distributionMinimum!;
      const maximum = distributionMaximumValue!;
      const toX = (value: number) => value === Number.NEGATIVE_INFINITY
        ? distributionPlot.x
        : value === Number.POSITIVE_INFINITY
          ? distributionPlot.x + distributionPlot.width
          : distributionPlot.x + normalizeFiniteValue(value, minimum, maximum) * distributionPlot.width;
      return { minimumX: toX(certaintyRange.minimum), maximumX: toX(certaintyRange.maximum), minimum, maximum };
    })()
    : undefined;
  const interpolateCertaintyValue = (minimum: number, maximum: number, fraction: number) => {
    const boundedFraction = Math.min(1, Math.max(0, fraction));
    if (minimum === maximum) return minimum;
    const scale = Math.max(1, Math.abs(minimum), Math.abs(maximum));
    const scaledValue = minimum / scale + (maximum / scale - minimum / scale) * boundedFraction;
    const value = scaledValue * scale;
    return Number.isFinite(value) ? value : boundedFraction < 0.5 ? minimum : maximum;
  };
  const certaintyValueFromPointer = (side: 'minimum' | 'maximum', event: ReactPointerEvent<SVGGElement>) => {
    if (!certaintyRangeGeometry) return undefined;
    const svg = event.currentTarget.ownerSVGElement;
    const bounds = svg?.getBoundingClientRect();
    if (!bounds || !(bounds.width > 0)) return undefined;
    const chartX = (event.clientX - bounds.left) / bounds.width * chartGeometry.svgWidth;
    const unscaledX = (chartX - (1 - scale) * chartGeometry.svgWidth / 2) / scale;
    const rawFraction = (unscaledX - distributionPlot.x) / distributionPlot.width;
    if (side === 'minimum' && rawFraction <= 0) return Number.NEGATIVE_INFINITY;
    if (side === 'maximum' && rawFraction >= 1) return Number.POSITIVE_INFINITY;
    const fraction = Math.min(1, Math.max(0, rawFraction));
    return interpolateCertaintyValue(certaintyRangeGeometry.minimum, certaintyRangeGeometry.maximum, fraction);
  };
  const emitCertaintyRangeValue = (side: 'minimum' | 'maximum', value: number) => {
    const formatted = formatCertaintyBound(value);
    if (side === 'minimum') onCertaintyMinimumChange?.(formatted);
    else onCertaintyMaximumChange?.(formatted);
  };
  const updateCertaintyHandle = (side: 'minimum' | 'maximum', value: number) => {
    if (!certaintyRangeGeometry || Number.isNaN(value)) return;
    const currentMinimum = certaintyRange!.minimum;
    const currentMaximum = certaintyRange!.maximum;
    if (side === 'minimum') {
      if (value === Number.POSITIVE_INFINITY) return;
      if (value === Number.NEGATIVE_INFINITY) {
        emitCertaintyRangeValue(side, value);
        return;
      }
      if (!Number.isFinite(value)) return;
      if (currentMaximum === Number.NEGATIVE_INFINITY) {
        emitCertaintyRangeValue(side, currentMaximum);
        return;
      }
      const upper = Number.isFinite(currentMaximum) ? currentMaximum : certaintyRangeGeometry.maximum;
      emitCertaintyRangeValue(side, Math.min(certaintyRangeGeometry.maximum, Math.min(value, upper)));
    } else {
      if (value === Number.NEGATIVE_INFINITY) return;
      if (value === Number.POSITIVE_INFINITY) {
        emitCertaintyRangeValue(side, value);
        return;
      }
      if (!Number.isFinite(value)) return;
      if (currentMinimum === Number.POSITIVE_INFINITY) {
        emitCertaintyRangeValue(side, currentMinimum);
        return;
      }
      const lower = Number.isFinite(currentMinimum) ? currentMinimum : certaintyRangeGeometry.minimum;
      emitCertaintyRangeValue(side, Math.max(certaintyRangeGeometry.minimum, Math.max(value, lower)));
    }
  };
  const handleCertaintyPointerMove = (event: ReactPointerEvent<SVGGElement>) => {
    const side = certaintyDragRef.current;
    if (!side) return;
    const value = certaintyValueFromPointer(side, event);
    if (value !== undefined) updateCertaintyHandle(side, value);
  };
  const handleCertaintyPointerEnd = (event: ReactPointerEvent<SVGGElement>) => {
    certaintyDragRef.current = null;
    const target = event.target as Element;
    if (target instanceof SVGElement && target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);
  };
  const handleCertaintyPointerDown = (side: 'minimum' | 'maximum', event: ReactPointerEvent<SVGPathElement>) => {
    event.preventDefault();
    certaintyDragRef.current = side;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const value = certaintyValueFromPointer(side, event as unknown as ReactPointerEvent<SVGGElement>);
    if (value !== undefined) updateCertaintyHandle(side, value);
  };
  const emitCertaintyKeyboardValue = (side: 'minimum' | 'maximum', value: number) => {
    emitCertaintyRangeValue(side, value);
  };
  const handleCertaintyKeyDown = (side: 'minimum' | 'maximum', event: KeyboardEvent<SVGPathElement>) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || !certaintyRangeGeometry || !certaintyRange) return;
    event.preventDefault();
    const scale = Math.max(1, Math.abs(certaintyRangeGeometry.minimum), Math.abs(certaintyRangeGeometry.maximum));
    const normalizedSpan = certaintyRangeGeometry.maximum / scale - certaintyRangeGeometry.minimum / scale;
    const step = Number.isFinite(normalizedSpan) && normalizedSpan > 0 ? Math.max(Number.EPSILON * scale, normalizedSpan * scale / 50) : 1;
    const current = side === 'minimum' ? certaintyRange.minimum : certaintyRange.maximum;
    const delta = event.key === 'ArrowRight' ? step : -step;
    if (side === 'minimum') {
      if (event.key === 'ArrowLeft' && current === Number.NEGATIVE_INFINITY) {
        emitCertaintyKeyboardValue(side, Number.NEGATIVE_INFINITY);
        return;
      }
      const base = current === Number.NEGATIVE_INFINITY ? certaintyRangeGeometry.minimum : current === Number.POSITIVE_INFINITY ? certaintyRangeGeometry.maximum : current;
      const next = base + delta;
      if (event.key === 'ArrowLeft' && next <= certaintyRangeGeometry.minimum) {
        emitCertaintyKeyboardValue(side, Number.NEGATIVE_INFINITY);
        return;
      }
      updateCertaintyHandle(side, next);
      return;
    }
    if (event.key === 'ArrowRight' && current === Number.POSITIVE_INFINITY) {
      emitCertaintyKeyboardValue(side, Number.POSITIVE_INFINITY);
      return;
    }
    const base = current === Number.POSITIVE_INFINITY ? certaintyRangeGeometry.maximum : current === Number.NEGATIVE_INFINITY ? certaintyRangeGeometry.minimum : current;
    const next = base + delta;
    if (event.key === 'ArrowRight' && next >= certaintyRangeGeometry.maximum) {
      emitCertaintyKeyboardValue(side, Number.POSITIVE_INFINITY);
      return;
    }
    updateCertaintyHandle(side, next);
  };
  const certaintyMarkup = certaintyRangeGeometry ? (() => {
    const { minimumX, maximumX } = certaintyRangeGeometry;
    const baseline = distributionPlot.baseline;
    const handleHeight = 8;
    const minimumLabel = formatCertaintyBound(certaintyRange!.minimum);
    const maximumLabel = formatCertaintyBound(certaintyRange!.maximum);
    const minimumBoundaryVisible = Number.isFinite(certaintyRange!.minimum)
      && certaintyRange!.minimum >= certaintyRangeGeometry.minimum
      && certaintyRange!.minimum <= certaintyRangeGeometry.maximum;
    const maximumBoundaryVisible = Number.isFinite(certaintyRange!.maximum)
      && certaintyRange!.maximum >= certaintyRangeGeometry.minimum
      && certaintyRange!.maximum <= certaintyRangeGeometry.maximum;
    const bandVisible = !compatibilityProfile
      && (Number.isFinite(certaintyRange!.minimum) || Number.isFinite(certaintyRange!.maximum));
    return <g className="certainty-range-marker certainty-range-markers" data-certainty-minimum={certaintyRange!.minimum} data-certainty-maximum={certaintyRange!.maximum} data-certainty-probability={certaintyRange!.probability} data-certainty-count={certaintyRange!.count} data-certainty-total-count={certaintyRange!.totalCount} data-certainty-band-visible={String(bandVisible)} data-certainty-minimum-boundary-visible={String(minimumBoundaryVisible)} data-certainty-maximum-boundary-visible={String(maximumBoundaryVisible)} onPointerMove={handleCertaintyPointerMove} onPointerUp={handleCertaintyPointerEnd} onPointerCancel={handleCertaintyPointerEnd}>
      {bandVisible && <rect className="certainty-range-band" x={minimumX} y={chartGeometry.frameY} width={Math.max(0, maximumX - minimumX)} height={chartGeometry.frameHeight} />}
      {minimumBoundaryVisible && <line className="certainty-range-boundary certainty-range-boundary--minimum" x1={minimumX} x2={minimumX} y1={chartGeometry.frameY} y2={chartGeometry.frameBottom} data-certainty-boundary-side="minimum" />}
      {maximumBoundaryVisible && <line className="certainty-range-boundary certainty-range-boundary--maximum" x1={maximumX} x2={maximumX} y1={chartGeometry.frameY} y2={chartGeometry.frameBottom} data-certainty-boundary-side="maximum" />}
      <path className="certainty-range-handle certainty-range-handle--minimum" d={`M${minimumX} ${baseline} L${minimumX - handleHeight} ${baseline + handleHeight} L${minimumX + handleHeight} ${baseline + handleHeight} Z`} role="slider" tabIndex={0} aria-label="确定性范围下界" aria-valuemin={certaintyRangeGeometry.minimum} aria-valuemax={certaintyRangeGeometry.maximum} aria-valuenow={Number.isFinite(certaintyRange!.minimum) ? certaintyRange!.minimum : undefined} aria-valuetext={minimumLabel} data-certainty-handle-side="minimum" data-certainty-handle-value={certaintyRange!.minimum} data-certainty-handle-x={minimumX} onPointerDown={(event) => handleCertaintyPointerDown('minimum', event)} onKeyDown={(event) => handleCertaintyKeyDown('minimum', event)} />
      <path className="certainty-range-handle certainty-range-handle--maximum" d={`M${maximumX} ${baseline} L${maximumX - handleHeight} ${baseline + handleHeight} L${maximumX + handleHeight} ${baseline + handleHeight} Z`} role="slider" tabIndex={0} aria-label="确定性范围上界" aria-valuemin={certaintyRangeGeometry.minimum} aria-valuemax={certaintyRangeGeometry.maximum} aria-valuenow={Number.isFinite(certaintyRange!.maximum) ? certaintyRange!.maximum : undefined} aria-valuetext={maximumLabel} data-certainty-handle-side="maximum" data-certainty-handle-value={certaintyRange!.maximum} data-certainty-handle-x={maximumX} onPointerDown={(event) => handleCertaintyPointerDown('maximum', event)} onKeyDown={(event) => handleCertaintyKeyDown('maximum', event)} />
      <text className="certainty-range-label certainty-range-label--minimum" x={minimumX} y={baseline + 20} textAnchor="start" data-certainty-label-side="minimum">{minimumLabel}</text>
      <text className="certainty-range-label certainty-range-label--maximum" x={maximumX} y={baseline + 20} textAnchor="end" data-certainty-label-side="maximum">{maximumLabel}</text>
    </g>;
  })() : null;
  const meanGeometry = primary && Number.isFinite(primary.statistics.mean) && Number.isFinite(distributionMinimum) && Number.isFinite(distributionMaximumValue) && isDistributionChart(type)
    ? { value: primary.statistics.mean, x: distributionPlot.x + normalizeFiniteValue(primary.statistics.mean, distributionMinimum!, distributionMaximumValue!) * distributionPlot.width, y1: chartGeometry.frameY, y2: chartGeometry.frameBottom }
    : undefined;
  const meanMarkerVisible = Boolean(showMeanMarker && meanGeometry && isDistributionChart(type) && view !== 'Statistics' && view !== 'Percentiles');
  const meanMarkerValue = meanGeometry
    ? partialContentLayout
      ? meanGeometry.value.toLocaleString('zh-CN', { minimumFractionDigits: partialContentLayout.meanLabelDecimals, maximumFractionDigits: partialContentLayout.meanLabelDecimals })
      : formatDistributionValue(meanGeometry.value, percentageLabels ? 2 : undefined)
    : undefined;
  const meanMarkerLabel = meanGeometry ? `${compatibilityProfile ? '平均值' : '均值'} = ${meanMarkerValue}` : undefined;
  const meanMarkup = meanMarkerVisible && meanGeometry && meanMarkerLabel ? (() => {
    const labelGap = 4;
    const labelHeight = compatibilityProfile ? 16 : 15;
    const estimatedLabelWidth = meanMarkerLabel.length * (compatibilityProfile ? 6 : 5.5) + 8;
    const labelWidth = Math.min(Math.max(72, estimatedLabelWidth), Math.max(72, distributionPlot.width - labelGap * 2));
    const labelSide = meanGeometry.x > distributionPlot.x + distributionPlot.width / 2 ? 'left' : 'right';
    const preferredLabelX = labelSide === 'left' ? meanGeometry.x - labelGap - labelWidth : meanGeometry.x + labelGap;
    const labelX = Math.min(distributionPlot.x + distributionPlot.width - labelWidth, Math.max(distributionPlot.x, preferredLabelX));
    const labelY = Math.min(distributionPlot.baseline - labelHeight - 4, Math.max(distributionPlot.y + 4, distributionPlot.y + distributionPlot.height * 0.78));
    return <g className="distribution-mean-marker" role="img" aria-label={meanMarkerLabel} data-mean={meanGeometry.value} data-mean-x={meanGeometry.x} data-marker-y1={meanGeometry.y1} data-marker-y2={meanGeometry.y2} data-label-side={labelSide} data-label-x={labelX} data-label-y={labelY} data-label-width={labelWidth} data-label-height={labelHeight}>
      <title>{meanMarkerLabel}</title>
      <line x1={meanGeometry.x} x2={meanGeometry.x} y1={meanGeometry.y1} y2={meanGeometry.y2} />
      <rect x={labelX} y={labelY} width={labelWidth} height={labelHeight} data-mean-label-box="true" />
      <text className="distribution-mean-label-text" x={labelX + 4} y={labelY + labelHeight - 4} textLength={Math.max(1, labelWidth - 8)} lengthAdjust="spacingAndGlyphs" data-mean-label-text="true">{meanMarkerLabel}</text>
    </g>;
  })() : null;
  const baselineEndpointHandles = compatibilityProfile && isDistributionChart(type) ? (() => {
    const baseline = distributionPlot.baseline;
    const halfHeight = 9;
    const outerOffset = 9;
    const leftOuterX = chartGeometry.frameX - outerOffset;
    const rightOuterX = chartGeometry.frameRight + outerOffset;
    return <g className="distribution-baseline-handles" aria-hidden="true" data-baseline-y={baseline} data-handle-half-height={halfHeight} data-handle-outer-offset={outerOffset} data-left-tip-x={chartGeometry.frameX} data-right-tip-x={chartGeometry.frameRight}>
      <path className="distribution-baseline-handle distribution-baseline-handle--left" d={`M${leftOuterX} ${baseline - halfHeight} L${chartGeometry.frameX} ${baseline} L${leftOuterX} ${baseline + halfHeight} Z`} data-handle-side="left" data-tip-x={chartGeometry.frameX} data-tip-y={baseline} data-outer-x={leftOuterX} data-top-y={baseline - halfHeight} data-bottom-y={baseline + halfHeight} />
      <path className="distribution-baseline-handle distribution-baseline-handle--right" d={`M${rightOuterX} ${baseline - halfHeight} L${chartGeometry.frameRight} ${baseline} L${rightOuterX} ${baseline + halfHeight} Z`} data-handle-side="right" data-tip-x={chartGeometry.frameRight} data-tip-y={baseline} data-outer-x={rightOuterX} data-top-y={baseline - halfHeight} data-bottom-y={baseline + halfHeight} />
    </g>;
  })() : null;
  const distributionEndpoint = distributionBins.length
    ? view === 'Cumulative' ? distributionBins[distributionBins.length - 1] : distributionBins[0]
    : undefined;
  const isHistogramView = (type === 'Forecast' || type === 'Assumption') && !isCumulativeView && distributionBins.length > 0;
  const showSecondaryFrequencyAxis = compatibilityCumulativeAxis || (isHistogramView && (view === 'Probability' || compatibilityCountAxis));
  const distributionAxisMaximum = isCumulativeView ? 1 : compatibilityCountAxis ? compatibleProbabilityAxisMaximum : distributionMaximum;
  const distributionAxisLabel = compatibilityCumulativeAxis
    ? view === 'Reverse Cumulative' ? '反向累计概率' : '累计概率'
    : compatibilityCountAxis ? '概率' : view === 'Frequency' ? '频数' : view === 'Density' ? '概率密度' : '概率';
  const scatterAxisValues = (series[1]?.values ?? []).slice(0, 80).filter(Number.isFinite);
  const scatterAxisExtent = scatterAxisValues.reduce(({ minimum, maximum }, value) => ({
    minimum: Math.min(minimum, value),
    maximum: Math.max(maximum, value),
  }), { minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY });
  const scatterAxisMinimum = Number.isFinite(scatterAxisExtent.minimum) ? scatterAxisExtent.minimum : 0;
  const scatterAxisMaximum = Number.isFinite(scatterAxisExtent.maximum) ? scatterAxisExtent.maximum : 1;
  const leftAxisLabel = type === 'Sensitivity'
    ? (sensitivityMetric === 'rank-correlation' ? '输入变量' : '假设变量')
    : type === 'Scatter'
      ? series[1]?.name ?? '纵轴变量'
      : type === 'Trend'
        ? trendData?.unit ? `数值（${trendData.unit}）` : '实际计算值'
        : isDistributionChart(type)
          ? distributionAxisLabel
          : type === 'Comparison' ? '预测均值' : '实际计算值';
  const secondaryAxisLabel = compatibilityCumulativeAxis
    ? view === 'Reverse Cumulative' ? '反向累计频率' : '累计频率'
    : showSecondaryFrequencyAxis ? (compatibilityCountAxis || view === 'Probability' ? '频数' : '概率') : undefined;
  const axisTickFractions = [0, 0.25, 0.5, 0.75, 1];
  const safeInterpolate = (minimum: number, maximum: number, fraction: number) => {
    if (![minimum, maximum, fraction].every(Number.isFinite)) return 0;
    if (minimum === maximum) return minimum;
    const scale = Math.max(1, Math.abs(minimum), Math.abs(maximum));
    const value = (minimum / scale + (maximum / scale - minimum / scale) * fraction) * scale;
    return Number.isFinite(value) ? value : 0;
  };
  const formatAxisTick = (value: number, mode: 'probability' | 'frequency' | 'density' | 'value' | 'percent') => {
    if (mode === 'frequency') return Math.round(value).toLocaleString('zh-CN');
    if (mode === 'percent') return `${Math.round(value * 100)}%`;
    if (mode === 'probability') {
      const digits = Math.abs(value) < 0.01 && value !== 0 ? 4 : 2;
      return value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    return formatResultNumber(value);
  };
  const allValues = type === 'Trend' && trendData
    ? trendData.series.flatMap((item) => item.periods.flatMap((period) => [period.lower, period.median, period.upper]))
    : series.flatMap((item) => item.values);
  const valueExtent = allValues.reduce(({ minimum: currentMinimum, maximum: currentMaximum }, value) => ({
    minimum: Math.min(currentMinimum, value),
    maximum: Math.max(currentMaximum, value),
  }), { minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY });
  const minimum = Number.isFinite(valueExtent.minimum) ? valueExtent.minimum : 0;
  const maximum = Number.isFinite(valueExtent.maximum) ? valueExtent.maximum : 1;
  const numericAxisMode: 'probability' | 'frequency' | 'density' | 'value' | 'percent' = isCumulativeView ? compatibilityCumulativeAxis ? 'probability' : 'percent' : isDistributionChart(type) ? compatibilityCountAxis ? 'probability' : view === 'Frequency' ? 'frequency' : view === 'Density' ? 'density' : 'probability' : 'value';
  const numericAxisMinimum = type === 'Sensitivity' ? 0 : type === 'Scatter' ? scatterAxisMinimum : type === 'Trend' || type === 'Comparison' || type === 'Overlay' ? minimum : 0;
  const numericAxisMaximum = type === 'Sensitivity' ? 1 : type === 'Scatter' ? scatterAxisMaximum : type === 'Trend' || type === 'Comparison' || type === 'Overlay' ? maximum : distributionAxisMaximum;
  const renderNumericAxes = () => {
    if (type === 'Sensitivity') return null;
    const rightAxisTitleX = oracleContent654Layout ? chartGeometry.svgWidth - 26 : oracleContent708Layout || oracleContent841PartialLayout ? chartGeometry.svgWidth - 18 : compatibilityProfile ? 660 : 648;
    const leftTickEntries = compatibilityCountAxis || compatibilityCumulativeAxis
      ? Array.from({ length: Math.floor(numericAxisMaximum / compatibleProbabilityTickStep + 1e-9) + 1 }, (_, index) => {
        const value = Number((index * compatibleProbabilityTickStep).toFixed(12));
        return { value, fraction: value / Math.max(1e-12, numericAxisMaximum) };
      })
      : axisTickFractions.map((fraction) => ({ value: safeInterpolate(numericAxisMinimum, numericAxisMaximum, fraction), fraction }));
    const visibleLeftTickEntries = !evidenceFrequencyAxisTicks && oracleNativeHeadroomAxisLayout && compatibilityCountAxis
      ? leftTickEntries.filter(({ value: tickValue }) => tickValue < numericAxisMaximum)
      : leftTickEntries;
    const leftTicks = visibleLeftTickEntries.map(({ value, fraction }) => {
      const y = distributionPlot.baseline - fraction * distributionPlot.height;
      const labelX = chartGeometry.frameX - (compatibilityProfile ? 10 : 8);
      return <g className="chart-axis-tick chart-axis-tick--left" key={`left-${value}`} data-axis-value={value} data-axis-y={y}><line x1={chartGeometry.frameX - 5} x2={chartGeometry.frameX} y1={y} y2={y} /><text className="chart-axis-label chart-axis-label--left" x={labelX} y={y + 3} textAnchor="end" data-axis-value={value} data-axis-x={labelX} data-axis-y={y + 3}>{formatAxisTick(value, numericAxisMode)}</text></g>;
    });
    const rightTickValues = compatibilityCumulativeAxis
      ? Array.from({ length: Math.floor(compatibleCumulativeFrequencyAxisMaximum / compatibleCumulativeFrequencyTickStep) + 1 }, (_, index) => index * compatibleCumulativeFrequencyTickStep)
      : compatibilityCountAxis
      ? Array.from({ length: Math.floor(compatibleCountAxisMaximum / compatibleCountTickStep) + 1 }, (_, index) => index * compatibleCountTickStep)
      : axisTickFractions.map((fraction) => fraction * distributionMaximum * distributionDisplay.totalCount);
    const visibleRightTickValues = !evidenceFrequencyAxisTicks && oracleNativeHeadroomAxisLayout && compatibilityCountAxis
      ? rightTickValues.filter((tickValue) => tickValue < compatibleCountAxisMaximum)
      : rightTickValues;
    const rightTicks = showSecondaryFrequencyAxis ? visibleRightTickValues.map((value) => {
      const fraction = compatibilityCumulativeAxis
        ? value / compatibleCumulativeFrequencyAxisMaximum
        : compatibilityCountAxis ? value / compatibleCountAxisMaximum : value / Math.max(1e-12, distributionMaximum * distributionDisplay.totalCount);
      const y = distributionPlot.baseline - fraction * distributionPlot.height;
      return <g className="chart-axis-tick chart-axis-tick--right" key={`right-${value}`} data-axis-value={value} data-axis-y={y}><line x1={chartGeometry.frameRight} x2={chartGeometry.frameRight + 5} y1={y} y2={y} /><text className="chart-axis-label chart-axis-label--right" x={chartGeometry.frameRight + 9} y={y + 3} data-axis-value={value} data-axis-x={chartGeometry.frameRight + 9} data-axis-y={y + 3}>{formatAxisTick(value, 'frequency')}</text></g>;
    }) : null;
    return <g className="chart-axes" aria-label={`${leftAxisLabel}${secondaryAxisLabel ? `，${secondaryAxisLabel}` : ''}`}>
      <g data-axis-kind="left" data-axis-maximum={numericAxisMaximum} data-axis-tick-step={compatibilityCountAxis || compatibilityCumulativeAxis ? compatibleProbabilityTickStep : undefined}>{leftTicks}</g>
      {secondaryAxisLabel && <g data-axis-kind="right-count" data-axis-maximum={compatibilityCumulativeAxis ? compatibleCumulativeFrequencyAxisMaximum : compatibilityCountAxis ? compatibleCountAxisMaximum : undefined} data-axis-tick-step={compatibilityCumulativeAxis ? compatibleCumulativeFrequencyTickStep : compatibilityCountAxis ? compatibleCountTickStep : undefined}><path className="chart-axis chart-axis--secondary" d={`M${chartGeometry.frameRight} ${chartGeometry.frameY} V${chartGeometry.frameBottom}`} />{rightTicks}</g>}
      <g transform={compatibilityProfile ? 'translate(5 0)' : undefined}><text className="chart-y-axis-title" x={compatibilityProfile ? 14 : 13} y={chartGeometry.frameY + chartGeometry.frameHeight / 2} textAnchor="middle" transform={`rotate(-90 ${compatibilityProfile ? 14 : 13} ${chartGeometry.frameY + chartGeometry.frameHeight / 2})`} data-axis-title-side="left" data-axis-title-x={compatibilityProfile ? 14 : 13} data-axis-title-y={chartGeometry.frameY + chartGeometry.frameHeight / 2}>{leftAxisLabel}</text></g>
      {secondaryAxisLabel && <text className="chart-y-axis-title chart-y-axis-title--right" x={rightAxisTitleX} y={chartGeometry.frameY + chartGeometry.frameHeight / 2} textAnchor="middle" transform={`rotate(90 ${rightAxisTitleX} ${chartGeometry.frameY + chartGeometry.frameHeight / 2})`} data-axis-title-side="right" data-axis-title-x={rightAxisTitleX} data-axis-title-y={chartGeometry.frameY + chartGeometry.frameHeight / 2}>{secondaryAxisLabel}</text>}
    </g>;
  };
  const renderDistributionXAxis = () => {
    if (!isDistributionChart(type) || !distributionBins.length || !Number.isFinite(distributionMinimum) || !Number.isFinite(distributionMaximumValue)) return null;
    const percentMinimum = distributionMinimum! * 100;
    const percentMaximum = distributionMaximumValue! * 100;
    const rawPercentStep = (percentMaximum - percentMinimum) / 4;
    const percentMagnitude = rawPercentStep > 0 ? 10 ** Math.floor(Math.log10(rawPercentStep)) : 1;
    const normalizedPercentStep = rawPercentStep / percentMagnitude;
    const percentStepFactor = normalizedPercentStep >= 5 ? 5 : normalizedPercentStep >= 2 ? 2 : 1;
    const percentStep = percentStepFactor * percentMagnitude;
    const percentStart = Math.ceil(percentMinimum / percentStep) * percentStep;
    const percentEnd = Math.floor(percentMaximum / percentStep) * percentStep;
    const percentageTicks = percentageLabels && Number.isFinite(percentStart) && Number.isFinite(percentEnd) && percentEnd >= percentStart
      ? Array.from({ length: Math.min(12, Math.floor((percentEnd - percentStart) / percentStep) + 1) }, (_, index) => (percentStart + index * percentStep) / 100)
      : [];
    const numericSpan = distributionMaximumValue! - distributionMinimum!;
    const numericRawStep = numericSpan / 4;
    const numericMagnitude = numericRawStep > 0 ? 10 ** Math.floor(Math.log10(numericRawStep)) : 1;
    const numericNormalizedStep = numericRawStep / numericMagnitude;
    const numericStepFactor = numericNormalizedStep <= 1.5 ? 1 : numericNormalizedStep <= 3 ? 2 : numericNormalizedStep <= 7 ? 5 : 10;
    const numericStep = numericStepFactor * numericMagnitude;
    const numericStart = Math.ceil(distributionMinimum! / numericStep) * numericStep;
    const numericEnd = Math.floor(distributionMaximumValue! / numericStep) * numericStep;
    const nativeContentTicks = oracleNativeContentLayout && !percentageLabels && Number.isFinite(numericStart) && Number.isFinite(numericEnd) && numericEnd >= numericStart
      ? Array.from({ length: Math.min(12, Math.floor((numericEnd - numericStart) / numericStep + 1e-9) + 1) }, (_, index) => numericStart + index * numericStep)
      : [];
    const evidenceTicks = evidenceXAxisTicks
      ? Array.from({ length: Math.round((evidenceXAxisTicks.maximum - evidenceXAxisTicks.minimum) / evidenceXAxisTicks.step) + 1 }, (_, index) => Number((evidenceXAxisTicks.minimum + index * evidenceXAxisTicks.step).toPrecision(15)))
        .filter((value) => Number.isFinite(value) && (Boolean(partialContentLayout) || (value >= distributionMinimum! && value <= distributionMaximumValue!)))
        .map((value) => ({ value, x: distributionPlot.x + normalizeFiniteValue(value, distributionMinimum!, distributionMaximumValue!) * distributionPlot.width }))
      : [];
    const unfilteredTicks = evidenceTicks.length >= 2
      ? evidenceTicks
      : percentageTicks.length >= 2
      ? percentageTicks.map((value) => ({ value, x: distributionPlot.x + normalizeFiniteValue(value, distributionMinimum!, distributionMaximumValue!) * distributionPlot.width }))
      : nativeContentTicks.length >= 2
        ? nativeContentTicks.map((value) => ({ value, x: distributionPlot.x + normalizeFiniteValue(value, distributionMinimum!, distributionMaximumValue!) * distributionPlot.width }))
      : axisTickFractions.map((fraction) => ({ value: safeInterpolate(distributionMinimum!, distributionMaximumValue!, fraction), x: distributionPlot.x + fraction * distributionPlot.width }));
    const ticks = compatibilityProfile && !evidenceXAxisTicks
      ? unfilteredTicks.filter(({ x }) => x >= chartGeometry.frameX + 9 && x <= chartGeometry.frameRight - 9)
      : unfilteredTicks;
    return <g className="chart-x-axis chart-x-axis--distribution" aria-label="分箱边界">
       {ticks.map(({ value, x }, index) => { const labelY = chartGeometry.frameBottom + (compatibilityProfile ? 19 : 17); return <g className="chart-axis-tick chart-axis-tick--x" key={`x-${index}`} data-axis-value={value} data-axis-x={x}><line x1={x} x2={x} y1={chartGeometry.frameBottom} y2={chartGeometry.frameBottom + 5} /><text className="chart-axis-label chart-axis-label--x" x={x} y={labelY} textAnchor="middle" data-axis-value={value} data-axis-x={x} data-axis-y={labelY}>{evidenceXAxisTicks ? formatDistributionValue(value) : formatDistributionAxisValue(value)}</text></g>; })}
    </g>;
  };
  const maximumCursorIndex = isCumulativeView ? distributionBins.length : Math.max(0, distributionBins.length - 1);
  const boundedCursorIndex = cursorIndex === null ? null : Math.min(maximumCursorIndex, Math.max(0, cursorIndex));
  const handleCursorMove = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (!cursor || !distributionBins.length || (type !== 'Forecast' && type !== 'Assumption')) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!(bounds.width > 0)) return;
    const chartX = (event.clientX - bounds.left) / bounds.width * chartGeometry.svgWidth;
    const unscaledX = (chartX - (1 - scale) * chartGeometry.svgWidth / 2) / scale;
    const position = (unscaledX - distributionPlot.x) / distributionWidth;
    const next = isCumulativeView ? Math.round(position) : Math.floor(position);
    onCursorIndexChange(Math.min(maximumCursorIndex, Math.max(0, next)));
  };
  const toY = (value: number) => 235 - normalizeFiniteValue(value, minimum, maximum) * 190;
  const trendBands = trendData?.series.map((item) => item.periods.map((period, index) => ({
    x: 65 + index * (535 / Math.max(1, item.periods.length - 1)),
    lower: toY(period.lower),
    median: toY(period.median),
    upper: toY(period.upper),
  }))) ?? [];
  const scatterCount = Math.min(series[0]?.values.length ?? 0, series[1]?.values.length ?? 0, 80);
  const scatterX = series[0]?.values ?? [];
  const scatterY = series[1]?.values ?? [];
  const scatterExtents = (values: number[]) => values.slice(0, scatterCount).reduce(({ minimum: currentMinimum, maximum: currentMaximum }, value) => ({
    minimum: Math.min(currentMinimum, value),
    maximum: Math.max(currentMaximum, value),
  }), { minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY });
  const xExtent = scatterCount ? scatterExtents(scatterX) : { minimum: 0, maximum: 1 };
  const yExtent = scatterCount ? scatterExtents(scatterY) : { minimum: 0, maximum: 1 };
  const xMin = Number.isFinite(xExtent.minimum) ? xExtent.minimum : 0;
  const xMax = Number.isFinite(xExtent.maximum) ? xExtent.maximum : 1;
  const yMin = Number.isFinite(yExtent.minimum) ? yExtent.minimum : 0;
  const yMax = Number.isFinite(yExtent.maximum) ? yExtent.maximum : 1;
  const distributionPointGeometry: DistributionGeometryPoint[] = (() => {
    if (!distributionBins.length) return [];
    if (view === 'Cumulative') {
      const initialValue = distributionDisplay.totalCount ? distributionDisplay.belowRangeCount / distributionDisplay.totalCount : 0;
      return [{
        index: 0,
        binIndex: null,
        kind: 'lower-bound',
        x: distributionPlot.x,
        y: distributionPlot.baseline - initialValue * distributionPlot.height,
        threshold: distributionBins[0].minimum,
        value: initialValue,
        count: distributionDisplay.belowRangeCount,
      }, ...distributionBins.map((bin, binIndex) => ({
        index: binIndex + 1,
        binIndex,
        kind: 'bin-upper-bound' as const,
        x: distributionPlot.x + (binIndex + 1) * distributionWidth,
        y: distributionPlot.baseline - (Number.isFinite(bin.value) ? bin.value : 0) * distributionPlot.height,
        threshold: bin.maximum,
        value: Number.isFinite(bin.value) ? bin.value : 0,
        count: bin.cumulativeCount ?? 0,
        minimum: bin.minimum,
        maximum: bin.maximum,
        probability: bin.probability,
        density: bin.density,
      }))];
    }
    if (view === 'Reverse Cumulative') {
      const finalValue = distributionDisplay.totalCount ? distributionDisplay.aboveRangeCount / distributionDisplay.totalCount : 0;
      return [...distributionBins.map((bin, binIndex) => ({
        index: binIndex,
        binIndex,
        kind: 'bin-lower-bound' as const,
        x: distributionPlot.x + binIndex * distributionWidth,
        y: distributionPlot.baseline - (Number.isFinite(bin.value) ? bin.value : 0) * distributionPlot.height,
        threshold: bin.minimum,
        value: Number.isFinite(bin.value) ? bin.value : 0,
        count: bin.reverseCumulativeCount ?? 0,
        minimum: bin.minimum,
        maximum: bin.maximum,
        probability: bin.probability,
        density: bin.density,
      })), {
        index: distributionBins.length,
        binIndex: null,
        kind: 'upper-bound',
        x: distributionPlot.x + distributionBins.length * distributionWidth,
        y: distributionPlot.baseline - finalValue * distributionPlot.height,
        threshold: distributionBins[distributionBins.length - 1].maximum,
        value: finalValue,
        count: distributionDisplay.aboveRangeCount,
      }];
    }
    return distributionBins.map((bin, binIndex) => {
      const value = Number.isFinite(bin.value) ? bin.value : 0;
      return {
        index: binIndex,
        binIndex,
        kind: 'bin-center',
        x: distributionPlot.x + (binIndex + 0.5) * distributionWidth,
        y: distributionPlot.baseline - value / distributionGeometryMaximum * distributionPlot.height,
        threshold: safeInterpolate(bin.minimum, bin.maximum, 0.5),
        value,
        count: bin.count,
        minimum: bin.minimum,
        maximum: bin.maximum,
        probability: bin.probability,
        density: bin.density,
      };
    });
  })();
  const distributionGeometryMetadata = distributionPointGeometry.map((point) => <metadata className="distribution-geometry-point" key={`${point.kind}-${point.index}`} data-point-index={point.index} data-bin-index={point.binIndex ?? undefined} data-point-kind={point.kind} data-point-x={point.x} data-point-y={point.y} data-point-threshold={point.threshold} data-point-value={point.value} data-point-count={point.count} data-bin-minimum={point.minimum} data-bin-maximum={point.maximum} data-bin-probability={point.probability} data-bin-density={point.density} />);
  const certaintyBinGeometry = (bin: (typeof distributionBins)[number], barX: number, barWidth: number) => {
    if (!certaintyRange || !Number.isFinite(bin.minimum) || !Number.isFinite(bin.maximum) || !(bin.maximum >= bin.minimum)) return undefined;
    const rangeMinimum = certaintyRange.minimum;
    const rangeMaximum = certaintyRange.maximum;
    const span = bin.maximum - bin.minimum;
    const fractionFor = (value: number) => {
      if (value <= bin.minimum) return 0;
      if (value >= bin.maximum) return 1;
      if (!(span > 0)) return 0;
      const scale = Math.max(1, Math.abs(bin.minimum), Math.abs(bin.maximum));
      const scaledMinimum = bin.minimum / scale;
      const scaledMaximum = bin.maximum / scale;
      const scaledValue = value / scale;
      const scaledSpan = scaledMaximum - scaledMinimum;
      return Number.isFinite(scaledSpan) && scaledSpan > 0
        ? Math.min(1, Math.max(0, (scaledValue - scaledMinimum) / scaledSpan))
        : 0;
    };
    const insideStart = fractionFor(rangeMinimum);
    const insideEnd = rangeMaximum >= bin.maximum ? 1 : rangeMaximum <= bin.minimum ? 0 : fractionFor(rangeMaximum);
    const barRight = barX + barWidth;
    const globalInsideStartX = certaintyRangeGeometry
      ? Math.min(barRight, Math.max(barX, certaintyRangeGeometry.minimumX))
      : barX;
    const globalInsideEndX = certaintyRangeGeometry
      ? Math.min(barRight, Math.max(barX, certaintyRangeGeometry.maximumX))
      : barRight;
    return { insideStart, insideEnd, hasInside: insideEnd > insideStart, fullyInside: insideStart <= 0 && insideEnd >= 1, globalInsideStartX, globalInsideEndX };
  };
  const renderDistribution = () => {
    if (!distributionBins.length) return null;
    if (view === 'Cumulative') {
      const points = distributionPointGeometry.map((point) => `${point.x},${point.y}`).join(' ');
      return <polyline className="distribution-line" points={points} data-point-count={distributionPointGeometry.length} />;
    }
    if (view === 'Reverse Cumulative') {
      const points = distributionPointGeometry.map((point) => `${point.x},${point.y}`).join(' ');
      return <polyline className="distribution-line" points={points} data-point-count={distributionPointGeometry.length} />;
    }
    if (distributionChartStyle !== 'column') {
      const points = distributionPointGeometry.map((point) => `${point.x},${point.y}`).join(' ');
      return distributionChartStyle === 'area'
        ? <polygon className="distribution-area" points={`${distributionPlot.x},${distributionPlot.baseline} ${points} ${distributionPlot.x + distributionPlot.width},${distributionPlot.baseline}`} data-point-count={distributionPointGeometry.length} />
        : <polyline className="distribution-outline" points={points} data-point-count={distributionPointGeometry.length} />;
    }
    if (oracleLoan3dColumn) {
      const perspectiveX = 11;
      const perspectiveY = -11;
      const threeDimensionalWidth = Math.max(1, distributionPlot.width - perspectiveX);
      const faceWidth = threeDimensionalWidth / distributionBins.length;
      return distributionBins.map((bin, index) => {
        const point = distributionPointGeometry[index];
        const x = distributionPlot.x + index * faceWidth;
        const width = Math.max(1, faceWidth - 1);
        const y = Math.max(distributionPlot.y, point.y);
        const height = distributionPlot.baseline - y;
        const certainty = certaintyBinGeometry(bin, x, width);
        const frontColor = certainty?.fullyInside || certainty?.hasInside ? '#1932eb' : '#fa8072';
        const topColor = frontColor === '#1932eb' ? '#162cce' : '#db7064';
        const rightColor = frontColor === '#1932eb' ? '#1326b1' : '#84443c';
        const frontPoints = `${x},${y} ${x + width},${y} ${x + width},${distributionPlot.baseline} ${x},${distributionPlot.baseline}`;
        const topPoints = `${x},${y} ${x + perspectiveX},${y + perspectiveY} ${x + width + perspectiveX},${y + perspectiveY} ${x + width},${y}`;
        const rightPoints = `${x + width},${y} ${x + width + perspectiveX},${y + perspectiveY} ${x + width + perspectiveX},${distributionPlot.baseline + perspectiveY} ${x + width},${distributionPlot.baseline}`;
        return <g className="oracle-histogram-bar-3d" key={`${bin.minimum}-${index}`} data-bin-index={index} data-bin-count={bin.count} data-certainty-color-state={certainty ? certainty.fullyInside ? 'inside' : certainty.hasInside ? 'partial' : 'outside' : undefined}>
          <rect className="oracle-histogram-bar-front" x={x} y={y} width={width} height={height} fill={frontColor} stroke="#0d1a7c" strokeWidth="0.6" data-points={frontPoints} />
          <polygon className="oracle-histogram-bar-top" points={topPoints} fill={topColor} stroke="#0d1a7c" strokeWidth="0.6" data-points={topPoints} />
          <polygon className="oracle-histogram-bar-right" points={rightPoints} fill={rightColor} stroke="#0d1a7c" strokeWidth="0.6" data-points={rightPoints} />
        </g>;
      });
    }
    return distributionBins.map((bin, index) => {
      const point = distributionPointGeometry[index];
      const height = distributionPlot.baseline - point.y;
      const x = distributionPlot.x + index * distributionWidth;
      const width = Math.max(1, distributionWidth - 1);
      const certainty = certaintyBinGeometry(bin, x, width);
      const barClassName = certainty
        ? `chart-bar ${certainty.fullyInside ? 'certainty-range-bar--inside' : 'certainty-range-bar--outside'}`
        : 'chart-bar';
      const insideX = certainty?.globalInsideStartX ?? x;
      const insideWidth = certainty ? Math.max(0, certainty.globalInsideEndX - certainty.globalInsideStartX) : 0;
      const bar = <rect className={barClassName} key={`${bin.minimum}-${index}`} x={x} y={point.y} width={width} height={height} data-bin-index={index} data-bin-minimum={bin.minimum} data-bin-maximum={bin.maximum} data-bin-count={bin.count} data-bin-probability={bin.probability} data-bin-density={bin.density} data-bin-value={point.value} data-point-x={point.x} data-point-y={point.y} data-bar-x={x} data-bar-y={point.y} data-bar-width={width} data-bar-height={height} data-certainty-color-state={certainty ? certainty.fullyInside ? 'inside' : certainty.hasInside ? 'partial' : 'outside' : undefined} data-certainty-inside-start={certainty?.insideStart} data-certainty-inside-end={certainty?.insideEnd} />;
      if (!certainty || !certainty.hasInside || !(insideWidth > 0)) return bar;
      return <g className="certainty-range-bar-group" key={`${bin.minimum}-${index}`} data-certainty-inside-start={certainty.insideStart} data-certainty-inside-end={certainty.insideEnd}>
        {bar}
        <rect className="certainty-range-bar-overlay certainty-range-bar--inside" x={insideX} y={point.y} width={insideWidth} height={height} aria-hidden="true" />
      </g>;
      });
  };
  const renderTrend = () => trendBands.map((band, index) => {
    if (!band.length || band.some((point) => !Number.isFinite(point.lower) || !Number.isFinite(point.upper) || !Number.isFinite(point.median))) return null;
    const upperPoints = band.map((point) => `${point.x},${point.upper}`).join(' ');
    const lowerPoints = [...band].reverse().map((point) => `${point.x},${point.lower}`).join(' ');
    const medianPoints = band.map((point) => `${point.x},${point.median}`).join(' ');
    return <g key={`trend-${index}`}><polygon className={`trend-band series-${index}`} points={`${upperPoints} ${lowerPoints}`} /><polyline className={`trend-median series-${index}`} points={medianPoints} /></g>;
  });
  const renderTrendLabels = () => trendData?.labels.map((label, index) => <text className="trend-period-label" key={`${label}-${index}`} x={65 + index * (535 / Math.max(1, trendData.labels.length - 1))} y="255" textAnchor="middle">{label}</text>);
  const trendUnit = type === 'Trend' && trendData?.unit ? <text className="trend-unit-label" x="58" y="18">单位：{trendData.unit}</text> : null;
  const renderSequence = () => series.map((item, index) => {
    const values = downsample(item.values);
    const points = values.map((value, pointIndex) => `${65 + pointIndex * (535 / Math.max(1, values.length - 1))},${toY(value)}`).join(' ');
    return <polyline key={item.id} className={`chart-line series-${index}`} points={points} />;
  });
  const renderOverlay = () => {
    if (!overlayDistribution || overlayDistribution.distributions.length < 2) return null;
    const overlayMaximum = Math.max(1e-12, ...overlayDistribution.distributions.flatMap((item) => item.bins.map((bin) => bin.probability)));
    const binWidth = overlayDistribution.distributions[0]?.bins.length ? 535 / overlayDistribution.distributions[0].bins.length : 535;
    return overlayDistribution.distributions.map((distribution, seriesIndex) => {
      const points = distribution.bins.map((bin, index) => {
        const x = 65 + (index + 0.5) * binWidth;
        const y = 235 - (bin.probability / overlayMaximum) * 190;
        return `${x},${y}`;
      }).join(' ');
      return <polyline key={distribution.id} className={`chart-line series-${seriesIndex}`} points={points} data-overlay-series={distribution.id} data-overlay-name={distribution.name} data-overlay-bin-count={distribution.bins.length} />;
    });
  };
  const sensitivityDomain = sensitivityMetric === 'contribution-to-variance' ? Math.max(1e-12, ...sensitivities.map((item) => Math.max(0, item.contributionToVariance))) : 1;
  const renderSensitivity = () => <><line className="sensitivity-zero" x1="320" x2="320" y1="30" y2="238" />{sensitivities.slice(0, 8).map((item, index) => {
    const isContribution = sensitivityMetric === 'contribution-to-variance';
    const magnitude = isContribution ? Math.max(0, item.contributionToVariance) : Math.abs(item.rankCorrelation);
    const isNegative = item.rankCorrelation < 0;
    const direction = isNegative ? 'negative' : item.rankCorrelation > 0 ? 'positive' : 'neutral';
    const width = Math.min(190, magnitude / sensitivityDomain * 190);
    const x = isNegative ? 320 - width : 320;
    const displayValue = isContribution ? `${(magnitude * 100).toFixed(2)}%` : item.rankCorrelation.toFixed(3);
    const valueOffset = isContribution ? 54 : 42;
    return <g key={item.label} data-sensitivity-label={item.label} data-sensitivity-metric={sensitivityMetric} data-rank-correlation={item.rankCorrelation} data-contribution-to-variance={item.contributionToVariance} data-relationship-direction={direction} data-display-magnitude={magnitude}><text x="58" y={47 + index * 25}>{item.label}</text><rect className={isNegative ? 'sensitivity-bar sensitivity-bar--negative' : 'sensitivity-bar'} x={x} y={34 + index * 25} width={width} height="15" data-rank-correlation={item.rankCorrelation} data-contribution-to-variance={item.contributionToVariance} data-relationship-direction={direction} /><text x={isNegative ? Math.max(58, x - valueOffset) : Math.min(560, x + width + 6)} y={46 + index * 25}>{displayValue}</text></g>;
  })}</>;
  const chartContent = type === 'Forecast' || type === 'Assumption' ? renderDistribution() : type === 'Sensitivity' ? renderSensitivity() : type === 'Scatter' ? Array.from({ length: scatterCount }, (_, index) => <circle className="scatter-point" key={index} cx={65 + normalizeFiniteValue(scatterX[index]!, xMin, xMax) * 535} cy={235 - normalizeFiniteValue(scatterY[index]!, yMin, yMax) * 190} r="3.5" />) : type === 'Comparison' ? series.map((item, index) => { const height = normalizeFiniteValue(item.statistics.mean, minimum, maximum) * 170 + 12; return <rect className={index ? 'chart-bar chart-bar--secondary' : 'chart-bar'} key={item.id} x={155 + index * 180} y={235 - height} width="105" height={height} />; }) : type === 'Trend' ? renderTrend() : type === 'Overlay' ? renderOverlay() : renderSequence();
  const axisTitle = type === 'Trend' ? `${trendData?.intervalLabel ?? '确定性区间'}与中位数` : type === 'Sensitivity' ? (sensitivityMetric === 'rank-correlation' ? '等级相关（Rank Correlation）' : '方差贡献（Contribution To Variance）') : view === 'Frequency' ? '试验频数' : view === 'Probability' ? '概率' : view === 'Density' ? '概率密度' : view === 'Cumulative' ? 'P(X ≤ x)' : view === 'Reverse Cumulative' ? 'P(X ≥ x)' : '实际计算值';
  const endpointText = view === 'Cumulative'
    ? `${(distributionDisplay.belowRangeCount / Math.max(1, distributionDisplay.totalCount) * 100).toFixed(2)}% → ${((distributionDisplay.totalCount - distributionDisplay.aboveRangeCount) / Math.max(1, distributionDisplay.totalCount) * 100).toFixed(2)}%`
    : view === 'Reverse Cumulative'
      ? `${((distributionDisplay.totalCount - distributionDisplay.belowRangeCount) / Math.max(1, distributionDisplay.totalCount) * 100).toFixed(2)}% → ${(distributionDisplay.aboveRangeCount / Math.max(1, distributionDisplay.totalCount) * 100).toFixed(2)}%`
      : undefined;
  const tailSummary = distributionEndpoint
    ? compatibilityProfile
      ? oracleNativeContentLayout ? null : <text className="distribution-profile-title" x={chartGeometry.profileTitleX} y={chartGeometry.profileTitleY} textAnchor="middle" data-title-role="forecast-name" data-title-x={chartGeometry.profileTitleX} data-title-y={chartGeometry.profileTitleY}>{primary?.name ?? '分布图'}</text>
      : <text className="distribution-tail" x="58" y="18">显示范围 {distributionDisplay.displayedCount.toLocaleString('zh-CN')} / {distributionDisplay.totalCount.toLocaleString('zh-CN')} 次{endpointText ? ` · 端点 ${endpointText}` : ''}</text>
    : null;
  const partialContentHeader = partialContentLayout && isDistributionChart(type) ? <g className="distribution-content-header" data-content-layout="oracle-partial-841x406">
    <text className="distribution-content-trials" x="20" y="18">{distributionDisplay.totalCount.toLocaleString('zh-CN')} 次试验</text>
    <text className="distribution-content-view" x={chartGeometry.svgWidth / 2} y="18" textAnchor="middle">频率视图</text>
    <text className="distribution-content-displayed" x={chartGeometry.svgWidth - 20} y="18" textAnchor="end">显示 {distributionDisplay.displayedCount.toLocaleString('zh-CN')} 个</text>
    <text className="distribution-profile-title" x={chartGeometry.profileTitleX} y={chartGeometry.profileTitleY} textAnchor="middle" fill="#000000" fontFamily="Arial" fontSize="16" fontWeight="700" data-font-family="Arial" data-font-size="16" data-font-weight="700" data-title-role="forecast-name" data-title-x={chartGeometry.profileTitleX} data-title-y={chartGeometry.profileTitleY}>{primary?.name ?? '分布图'}</text>
  </g> : null;
  const partialContentAnnotations = partialContentLayout && isDistributionChart(type) ? <g className="distribution-content-annotations">
    <text className="distribution-unit-label" x={chartGeometry.svgWidth / 2} y={chartGeometry.axisTitleY} textAnchor="middle">{partialContentLayout.unit}</text>
    {oracleLoan3dColumn ? <g className="oracle-distribution-legend-box" data-legend-x="392" data-legend-y="364" data-legend-width="66" data-legend-height="24">
      <rect x="392" y="364" width="66" height="24" fill="#ffffff" stroke="#808080" />
      <rect className="oracle-distribution-legend-swatch" x="400" y="370" width="13" height="13" fill="#1f3fea" />
      <text className="oracle-distribution-legend-label distribution-profile-legend" x="418" y="381">{partialContentLayout.legend}</text>
    </g> : <text className="distribution-profile-legend" x={distributionPlot.x + distributionPlot.width} y={chartGeometry.axisTitleY} textAnchor="end">{partialContentLayout.legend}</text>}
  </g> : null;
  const oracleThreeDimensionalFrame = oracleLoan3dColumn ? <>
    <rect className="oracle-content-frame" x="16" y="32" width="807" height="368" fill="none" stroke="#808080" />
    <g className="oracle-distribution-3d-frame" data-perspective-depth-x="11" data-perspective-depth-y="-11" aria-hidden="true">
      <polygon className="oracle-plot-wall oracle-plot-wall--left" points="74,71 85,60 85,291 74,302" fill="#c0c0c0" stroke="#808080" data-wall-points="74,71 85,60 85,291 74,302" />
      <polygon className="oracle-plot-wall oracle-plot-wall--bottom" points="74,302 85,291 777,291 766,302" fill="#d8d8d8" stroke="#808080" data-wall-points="74,302 85,291 777,291 766,302" />
    </g>
  </> : null;
  const cursorData = cursor && boundedCursorIndex !== null && distributionBins.length ? (() => {
    if (view === 'Cumulative') {
      const bin = boundedCursorIndex === 0 ? undefined : distributionBins[boundedCursorIndex - 1];
      const threshold = boundedCursorIndex === 0 ? distributionBins[0].minimum : bin!.maximum;
      const value = bin?.cumulativeProbability ?? distributionDisplay.belowRangeCount / Math.max(1, distributionDisplay.totalCount);
      const count = bin?.cumulativeCount ?? distributionDisplay.belowRangeCount;
      return { x: distributionPlot.x + boundedCursorIndex * distributionWidth, y: distributionPlot.baseline - value * distributionPlot.height, threshold, value, count, label: '累计概率' };
    }
    if (view === 'Reverse Cumulative') {
      const bin = boundedCursorIndex === distributionBins.length ? undefined : distributionBins[boundedCursorIndex];
      const threshold = boundedCursorIndex === distributionBins.length ? distributionBins[distributionBins.length - 1].maximum : bin!.minimum;
      const value = bin?.reverseCumulativeProbability ?? distributionDisplay.aboveRangeCount / Math.max(1, distributionDisplay.totalCount);
      const count = bin?.reverseCumulativeCount ?? distributionDisplay.aboveRangeCount;
      return { x: distributionPlot.x + boundedCursorIndex * distributionWidth, y: distributionPlot.baseline - value * distributionPlot.height, threshold, value, count, label: '反向累计概率' };
    }
    const bin = distributionBins[boundedCursorIndex];
    const value = Number.isFinite(bin.value) ? bin.value : 0;
    return { x: distributionPlot.x + (boundedCursorIndex + 0.5) * distributionWidth, y: distributionPlot.baseline - value / distributionGeometryMaximum * distributionPlot.height, threshold: bin.minimum, maximum: bin.maximum, value, count: bin.count, label: view === 'Frequency' ? '频数' : view === 'Density' ? '概率密度' : '概率' };
  })() : null;
  const cursorMarkup = cursorData ? (() => {
    const popupX = cursorData.x > 430 ? cursorData.x - 184 : cursorData.x + 12;
    const isTail = view === 'Cumulative' || view === 'Reverse Cumulative';
    const valueText = view === 'Frequency' ? cursorData.count.toLocaleString('zh-CN')
      : view === 'Density' ? formatResultNumber(cursorData.value)
        : `${(cursorData.value * 100).toFixed(2)}%`;
    const rangeText = isTail
      ? `阈值：${view === 'Cumulative' ? '≤' : '≥'} ${formatDistributionValue(cursorData.threshold)}`
      : `范围：${formatDistributionValue(cursorData.threshold)} 至 ${formatDistributionValue(cursorData.maximum ?? cursorData.threshold)}`;
    return <g className="chart-cursor" data-cursor-index={boundedCursorIndex} data-cursor-value={cursorData.value} data-cursor-count={cursorData.count} data-cursor-threshold={cursorData.threshold}><path d={`M${cursorData.x} ${chartGeometry.frameY} V${chartGeometry.frameBottom}`} /><circle cx={cursorData.x} cy={cursorData.y} r="4" /><rect x={popupX} y="72" width="172" height="54" rx="3" /><text x={popupX + 9} y="91">{rangeText}</text><text x={popupX + 9} y="109">{cursorData.label}：{valueText}{isTail ? `（${cursorData.count} / ${primary?.statistics.count ?? 0}）` : ''}</text></g>;
  })() : null;
  const accessibleChartName = type === 'Trend' ? '仿真显式期间趋势计算结果' : `${chartTypeLabels[type]} ${viewLabels[view] ?? view}计算结果`;
  const axisDescription = `${leftAxisLabel}${secondaryAxisLabel ? ` / ${secondaryAxisLabel}` : ''}`;
  const gridPath = compatibilityProfile
    ? (compatibilityCountAxis || compatibilityCumulativeAxis
      ? Array.from({ length: Math.floor(numericAxisMaximum / compatibleProbabilityTickStep + 1e-9) + 1 }, (_, index) => {
        const probability = Number((index * compatibleProbabilityTickStep).toFixed(12));
        const y = distributionPlot.baseline - probability / Math.max(1e-12, numericAxisMaximum) * distributionPlot.height;
        return `M${chartGeometry.frameX} ${y} H${chartGeometry.frameRight}`;
      }).join(' ')
      : axisTickFractions.map((fraction) => `M${chartGeometry.frameX} ${distributionPlot.baseline - fraction * distributionPlot.height} H${chartGeometry.frameRight}`).join(' '))
    : 'M56 38 H610 M56 88 H610 M56 138 H610 M56 188 H610 M56 238 H610';
  const axisPath = compatibilityProfile
    ? `M${chartGeometry.frameX} ${chartGeometry.frameY} H${chartGeometry.frameRight} V${chartGeometry.frameBottom} H${chartGeometry.frameX} Z`
    : 'M56 26 V238 H615';
  const secondaryCountAxisMaximum = compatibilityCumulativeAxis ? compatibleCumulativeFrequencyAxisMaximum : compatibilityCountAxis ? compatibleCountAxisMaximum : undefined;
  const secondaryCountAxisTickStep = compatibilityCumulativeAxis ? compatibleCumulativeFrequencyTickStep : compatibilityCountAxis ? compatibleCountTickStep : undefined;
  const compatibilityGridTickStep = compatibilityCountAxis || compatibilityCumulativeAxis ? compatibleProbabilityTickStep : undefined;
  const compatibilityGridTickCount = compatibilityGridTickStep ? Math.floor(numericAxisMaximum / compatibilityGridTickStep + 1e-9) + 1 : undefined;
  const updateSvgCertaintyInput = (side: 'minimum' | 'maximum', current: string, event: KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Tab' || event.key === 'Shift' || event.key === 'Enter') return;
    let next: string | undefined;
    if (event.key === 'Backspace') next = current.slice(0, -1);
    else if (event.key === 'Delete' || (event.ctrlKey && event.key.toLowerCase() === 'a')) next = '';
    else if (event.key.length === 1 && /[0-9.+\-∞]/.test(event.key)) next = current === '-∞' || current === '∞' ? event.key : `${current}${event.key}`;
    if (next === undefined) return;
    event.preventDefault();
    if (side === 'minimum') {
      setSvgCertaintyMinimum(next);
      onCertaintyMinimumChange?.(next);
    } else {
      setSvgCertaintyMaximum(next);
      onCertaintyMaximumChange?.(next);
    }
  };
  const oracleFooterGeometry = oracleContent841PartialLayout
    ? { profile: 'oracle-cb-11.1-forecast-content-841x406-v1', panelRight: 823, panelBottom: 364, footerBottom: 405, backgroundY: 365, backgroundWidth: 825, backgroundHeight: 33, arrowTop: 372, arrowMiddle: 380, arrowBottom: 388, minimumX: 29, minimumWidth: 180, labelX: 306, certaintyX: 371, certaintyWidth: 96, percentX: 474, maximumX: 618, maximumWidth: 180, rightArrowLeft: 601, rightArrowRight: 610, inputY: 370, inputHeight: 20, textY: 384 }
    : oracleContent654Layout
    ? { profile: 'oracle-cb-11.1-forecast-content-654x362-v1', panelRight: 636, panelBottom: 320, footerBottom: 361, backgroundY: 321, backgroundWidth: 638, backgroundHeight: 33, arrowTop: 328, arrowMiddle: 336, arrowBottom: 344, minimumX: 29, minimumWidth: 134, labelX: 232, certaintyX: 297, certaintyWidth: 80, percentX: 387, maximumX: 479, maximumWidth: 134, rightArrowLeft: 460, rightArrowRight: 469, inputY: 326, inputHeight: 20, textY: 340 }
    : oracleContent708Layout
      ? { profile: 'oracle-cb-11.1-forecast-content-708x385-v1', panelRight: 690, panelBottom: 343, footerBottom: 384, backgroundY: 344, backgroundWidth: 692, backgroundHeight: 33, arrowTop: 351, arrowMiddle: 359, arrowBottom: 367, minimumX: 29, minimumWidth: 147, labelX: 256, certaintyX: 321, certaintyWidth: 87, percentX: 415, maximumX: 518, maximumWidth: 147, rightArrowLeft: 501, rightArrowRight: 510, inputY: 349, inputHeight: 20, textY: 363 }
      : { profile: 'oracle-cb-11.1-forecast-content-700x385-v1', panelRight: 682, panelBottom: 343, footerBottom: 384, backgroundY: 344, backgroundWidth: 684, backgroundHeight: 33, arrowTop: 351, arrowMiddle: 359, arrowBottom: 367, minimumX: 29, minimumWidth: 145, labelX: 253, certaintyX: 318, certaintyWidth: 87, percentX: 412, maximumX: 512, maximumWidth: 145, rightArrowLeft: 493, rightArrowRight: 502, inputY: 349, inputHeight: 20, textY: 363 };
  const oracleCertaintyFooter = oracleNativeContentLayout && !partialContentLayout && isDistributionChart(type) ? <g className="oracle-certainty-footer" role="group" aria-label="确定性范围" data-layout-profile={oracleFooterGeometry.profile} data-panel-bottom={oracleFooterGeometry.panelBottom} data-footer-top={oracleFooterGeometry.backgroundY} data-footer-bottom={oracleFooterGeometry.footerBottom}>
    <path className="oracle-certainty-footer__panel-border" d={`M16 0 V${oracleFooterGeometry.panelBottom} H${oracleFooterGeometry.panelRight} V0`} data-panel-left="16" data-panel-right={oracleFooterGeometry.panelRight} data-panel-bottom={oracleFooterGeometry.panelBottom} />
    <rect className="oracle-certainty-footer__background" x="8" y={oracleFooterGeometry.backgroundY} width={oracleFooterGeometry.backgroundWidth} height={oracleFooterGeometry.backgroundHeight} />
    <path className="oracle-certainty-footer__arrow oracle-certainty-footer__arrow--left" d={`M12 ${oracleFooterGeometry.arrowTop} L22 ${oracleFooterGeometry.arrowMiddle} L12 ${oracleFooterGeometry.arrowBottom} Z`} data-arrow-left="12" data-arrow-right="22" />
    <g className="oracle-certainty-footer__input oracle-certainty-footer__input--minimum" role="textbox" tabIndex={0} aria-label="确定性范围下界" aria-valuetext={svgCertaintyMinimum} aria-multiline="false" aria-invalid={parseCertaintyBound(svgCertaintyMinimum) === undefined} ref={(node) => { if (node) (node as SVGGElement & { value: string }).value = svgCertaintyMinimum; }} data-input-x={oracleFooterGeometry.minimumX} data-input-y={oracleFooterGeometry.inputY} data-input-width={oracleFooterGeometry.minimumWidth} data-input-height={oracleFooterGeometry.inputHeight} onKeyDown={(event) => updateSvgCertaintyInput('minimum', svgCertaintyMinimum, event)}>
      <rect x={oracleFooterGeometry.minimumX} y={oracleFooterGeometry.inputY} width={oracleFooterGeometry.minimumWidth} height={oracleFooterGeometry.inputHeight} /><text x={oracleFooterGeometry.minimumX + 4} y={oracleFooterGeometry.textY}>{svgCertaintyMinimum || ' '}</text>
    </g>
    <text className="oracle-certainty-footer__label" x={oracleFooterGeometry.labelX} y={oracleFooterGeometry.textY + 1}>确定性(C):</text>
    <g className="oracle-certainty-footer__certainty" role="status" aria-live="polite" data-input-x={oracleFooterGeometry.certaintyX} data-input-y={oracleFooterGeometry.inputY} data-input-width={oracleFooterGeometry.certaintyWidth} data-input-height={oracleFooterGeometry.inputHeight}>
      <rect x={oracleFooterGeometry.certaintyX} y={oracleFooterGeometry.inputY} width={oracleFooterGeometry.certaintyWidth} height={oracleFooterGeometry.inputHeight} /><text x={oracleFooterGeometry.certaintyX + 4} y={oracleFooterGeometry.textY}>{certaintyRange ? (certaintyRange.probability * 100).toFixed(2) : '无效'}</text>
    </g>
    <text className="oracle-certainty-footer__label" x={oracleFooterGeometry.percentX} y={oracleFooterGeometry.textY + 1}>%</text>
    <path className="oracle-certainty-footer__arrow oracle-certainty-footer__arrow--right" d={`M${oracleFooterGeometry.rightArrowRight} ${oracleFooterGeometry.arrowTop} L${oracleFooterGeometry.rightArrowLeft} ${oracleFooterGeometry.arrowMiddle} L${oracleFooterGeometry.rightArrowRight} ${oracleFooterGeometry.arrowBottom} Z`} data-arrow-left={oracleFooterGeometry.rightArrowLeft} data-arrow-right={oracleFooterGeometry.rightArrowRight} />
    <g className="oracle-certainty-footer__input oracle-certainty-footer__input--maximum" role="textbox" tabIndex={0} aria-label="确定性范围上界" aria-valuetext={svgCertaintyMaximum} aria-multiline="false" aria-invalid={parseCertaintyBound(svgCertaintyMaximum) === undefined} ref={(node) => { if (node) (node as SVGGElement & { value: string }).value = svgCertaintyMaximum; }} data-input-x={oracleFooterGeometry.maximumX} data-input-y={oracleFooterGeometry.inputY} data-input-width={oracleFooterGeometry.maximumWidth} data-input-height={oracleFooterGeometry.inputHeight} onKeyDown={(event) => updateSvgCertaintyInput('maximum', svgCertaintyMaximum, event)}>
      <rect x={oracleFooterGeometry.maximumX} y={oracleFooterGeometry.inputY} width={oracleFooterGeometry.maximumWidth} height={oracleFooterGeometry.inputHeight} /><text x={oracleFooterGeometry.maximumX + 4} y={oracleFooterGeometry.textY}>{svgCertaintyMaximum || ' '}</text>
    </g>
  </g> : null;
  return <svg className="result-chart" viewBox={svgViewBox} role="img" aria-label={accessibleChartName} onMouseMove={handleCursorMove} data-result-origin="simulation" data-evidence-provenance={externalForecastSequenceLoaded ? 'oracle-public-captured-output' : 'product-derived'} data-execution-mode={typeof resultExecutionMode === 'string' ? resultExecutionMode : 'product-runtime'} data-forecast-value-provenance={forecastValueProvenance} data-render-data-source={renderDataSource} data-oracle-replay-available={String(oracleReferenceSequenceLoaded)} data-oracle-chart-evidence-bound={String(Boolean(oracleChartContract))} data-oracle-layout-evidence-bound={String(Boolean(oracleChartContract || partialOracleChartCompatibility))} data-oracle-chart-endpoint-status={partialOracleChartCompatibility ? 'unresolved' : oracleChartContract ? 'resolved' : 'unbound'} data-oracle-chart-contract-version={oracleChartContract?.version} data-oracle-chart-layout-profile={oracleChartContract?.version === '1.1.0' ? oracleChartContract.layoutProfileId : partialOracleChartCompatibility?.layout.layoutProfileId} data-oracle-chart-evidence-id={oracleChartContract?.sourceEvidenceId ?? partialOracleChartCompatibility?.sourceEvidenceId} data-display-include-maximum={type === 'Forecast' ? String(forecastDisplayIncludeMaximum) : undefined} data-oracle-native-crop-width={oracleChartContract?.nativeContentCrop.width ?? partialOracleChartCompatibility?.layout.nativeContentCrop.width} data-oracle-native-crop-height={oracleChartContract?.nativeContentCrop.height ?? partialOracleChartCompatibility?.layout.nativeContentCrop.height} data-rendering-fallback={partialOracleChartCompatibility ? String(partialOracleChartCompatibility.automaticDisplay.renderingFallback) : undefined} data-chart-contract={`simulation-${type.toLowerCase()}`} data-geometry-contract-version={isDistributionChart(type) ? 'distribution-svg-1.0.0' : undefined} data-render-profile={effectiveRenderProfile} data-value-label-format={compatibilityProfile ? valueLabelFormat : 'auto'} data-view-box={svgViewBox} data-canvas-color={compatibilityProfile ? '#F0F0F0' : undefined} data-plot-background-color={compatibilityProfile ? '#FFFFF2' : undefined} data-plot-x={isDistributionChart(type) ? distributionPlot.x : undefined} data-plot-y={isDistributionChart(type) ? distributionPlot.y : undefined} data-plot-width={isDistributionChart(type) ? distributionPlot.width : undefined} data-plot-height={isDistributionChart(type) ? distributionPlot.height : undefined} data-plot-baseline={isDistributionChart(type) ? distributionPlot.baseline : undefined} data-x-axis-minimum={evidenceXAxisTicks?.minimum} data-x-axis-maximum={evidenceXAxisTicks?.maximum} data-x-axis-tick-step={evidenceXAxisTicks?.step} data-count-axis-minimum={evidenceFrequencyAxisTicks?.minimum} data-count-axis-maximum={evidenceFrequencyAxisTicks?.maximum ?? secondaryCountAxisMaximum} data-count-axis-tick-step={evidenceFrequencyAxisTicks?.step ?? secondaryCountAxisTickStep} data-unit={partialContentLayout?.unit} data-mean-marker-visible={String(meanMarkerVisible)} data-mean={meanGeometry?.value} data-mean-x={meanGeometry?.x} data-chart-style={isCumulativeView ? 'outline' : distributionChartStyle} data-run-id={lineage.runId} data-model-hash={lineage.modelHash} data-result-version={lineage.resultVersion} data-created-at={lineage.createdAt} data-engine-version={result.engineVersion || '未提供'} data-seed={result.seed} data-requested-trials={result.requestedTrials} data-completed-trials={result.completedTrials} data-calculation-errors={result.calculationErrors} data-sampling-method={result.runConfiguration?.samplingMethod ?? result.samplingMethod} data-percentile-direction={result.runConfiguration?.percentileDirection ?? result.percentileDirection ?? 'below'} data-same-random-numbers={String(result.runConfiguration?.useSameRandomNumbers ?? true)} data-displayed-trials={distributionDisplay.displayedCount} data-below-range={distributionDisplay.belowRangeCount} data-above-range={distributionDisplay.aboveRangeCount} data-trial-index-status={trialIndexAudit.status} data-trial-index-count={trialIndexAudit.count} data-certainty-minimum={certaintyRange?.minimum} data-certainty-maximum={certaintyRange?.maximum} data-certainty-probability={certaintyRange?.probability} data-certainty-count={certaintyRange?.count} data-certainty-total-count={certaintyRange?.totalCount} data-axis-left-label={leftAxisLabel} data-axis-right-label={secondaryAxisLabel ?? ''} data-axis-description={axisDescription} data-bin-count={distributionBins.length} data-display-standard-deviations={type === 'Forecast' ? forecastDisplayStandardDeviations : undefined} data-trend-source={type === 'Trend' ? trendData?.source : undefined} data-trend-forecast-ids={type === 'Trend' ? JSON.stringify(series.map((item) => item.id)) : undefined} data-trend-period-labels={type === 'Trend' ? JSON.stringify(trendData?.labels ?? []) : undefined} data-trend-interval-label={type === 'Trend' ? trendData?.intervalLabel : undefined}><title>{accessibleChartName} · {axisDescription}</title>{compatibilityProfile && <rect className="compatibility-canvas-background" x="0" y="0" width={chartGeometry.svgWidth} height={chartGeometry.svgHeight} fill="#F0F0F0" data-profile-canvas-background="oracle-crystal-ball-11.1" />}<g transform={`translate(${(1 - scale) * chartGeometry.svgWidth / 2} ${(1 - scale) * chartGeometry.svgHeight / 2}) scale(${scale})`}>{partialContentHeader}{isDistributionChart(type) && <rect className="distribution-plot-background" x={chartGeometry.frameX} y={chartGeometry.frameY} width={chartGeometry.frameWidth} height={chartGeometry.frameHeight} />}{oracleThreeDimensionalFrame}<path className="chart-gridline" d={gridPath} data-grid-tick-count={compatibilityGridTickCount} data-grid-tick-step={compatibilityGridTickStep} /><path className="chart-axis" d={axisPath} />{renderNumericAxes()}{renderDistributionXAxis()}{partialContentLayout ? null : certaintyMarkup}{tailSummary}{trendUnit}{chartContent}{baselineEndpointHandles}{partialContentAnnotations}{isDistributionChart(type) && <g className="distribution-geometry-contract" aria-hidden="true">{distributionGeometryMetadata}</g>}{meanMarkup}{type === 'Trend' && renderTrendLabels()}{cursorMarkup}{!compatibilityProfile && <text className="axis-title" x={chartGeometry.axisTitleX} y={chartGeometry.axisTitleY}>{axisTitle}</text>}</g>{oracleCertaintyFooter}</svg>;
}

function ReportBuilder({ type, setType, sections, setSections, workbook, scenarioResult, hasPredictorResult, predictorDiagnostic, hasBootstrapResult, bootstrapDiagnostic, hasDataAnalysisResult, dataAnalysisDiagnostic, hasTwoDimensionalResult, twoDimensionalDiagnostic, hasTornadoResult, tornadoDiagnostic }: { type: string; setType: (value: string) => void; sections: string[]; setSections: React.Dispatch<React.SetStateAction<string[]>>; workbook: string; scenarioResult: ScenarioAnalysisResult | null; hasPredictorResult: boolean; predictorDiagnostic?: string; hasBootstrapResult: boolean; bootstrapDiagnostic: string; hasDataAnalysisResult: boolean; dataAnalysisDiagnostic: string; hasTwoDimensionalResult: boolean; twoDimensionalDiagnostic: string; hasTornadoResult: boolean; tornadoDiagnostic: string }) {
  const types = ['Assumptions', 'Decision Variables', 'Forecasts', 'Full', 'Index', 'Custom', 'OptQuest', 'Predictor'];
  const sectionOptions = ['Model summary', 'Assumptions', 'Decision variables', 'Forecasts', 'Charts', 'Statistics', 'Percentiles', ...(scenarioResult ? ['Scenario analysis'] : []), ...(hasPredictorResult ? ['Predictor'] : []), 'Bootstrap', 'Data analysis', 'Two-dimensional simulation', 'Tornado analysis'];
  const sectionStatus: Record<string, { available: boolean; diagnostic: string }> = {
    Bootstrap: { available: hasBootstrapResult, diagnostic: bootstrapDiagnostic },
    'Data analysis': { available: hasDataAnalysisResult, diagnostic: dataAnalysisDiagnostic },
    'Two-dimensional simulation': { available: hasTwoDimensionalResult, diagnostic: twoDimensionalDiagnostic },
    'Tornado analysis': { available: hasTornadoResult, diagnostic: tornadoDiagnostic },
  };
  return <div className="builder-layout"><aside className="report-types">{types.map((item) => { const disabled = item === 'OptQuest' || (item === 'Predictor' && !hasPredictorResult); return <button key={item} className={type === item ? 'is-active' : ''} disabled={disabled} onClick={() => { setType(item); if (item === 'Predictor') setSections((current) => current.includes('Predictor') ? current : [...current, 'Predictor']); }}><FileBarChart size={16} /><span><strong>{reportTypeLabels[item]}</strong><small>{item === 'OptQuest' ? '当前运行无对应结果' : item === 'Predictor' ? (hasPredictorResult ? '包含当前预测结果' : '尚无有效预测结果') : item === 'Custom' ? '选择报告章节' : '内置报告布局'}</small></span></button>; })}</aside><section className="builder-options"><div className="section-heading"><div><span className="eyebrow">报告类型</span><h3>{reportTypeLabels[type]}</h3></div><ResultBadge label="计算结果报告" /></div><h4>包含章节</h4><div className="section-checks">{sectionOptions.map((section) => { const status = sectionStatus[section]; const disabled = Boolean(status && !status.available); return <label key={section} title={disabled ? status.diagnostic : undefined}><input type="checkbox" disabled={disabled} checked={sections.includes(section)} onChange={(event) => setSections((current) => event.target.checked ? [...current, section] : current.filter((item) => item !== section))} /> <span>{reportSectionLabels[section]}</span><MoreHorizontal size={14} /></label>; })}</div>{type === 'Predictor' && !hasPredictorResult && <div className="notice notice--warning"><Info size={16} /><span>{predictorDiagnostic ?? '请先完成一次有效的时间序列预测。'}</span></div>}{Object.entries(sectionStatus).filter(([, status]) => !status.available).map(([section, status]) => <div className="notice notice--warning" role="note" key={section}><Info size={16} /><span>{reportSectionLabels[section]}：{status.diagnostic}</span></div>)}</section><aside className="report-preview"><div className="paper-preview"><span>水晶球网页版</span><h3>{workbook}</h3><small>计算结果报告</small><hr />{sections.slice(0, 5).map((section, index) => <div className="paper-section" key={section}><strong>{reportSectionLabels[section]}</strong><i style={{ width: `${82 - index * 7}%` }} /><i style={{ width: `${66 + index * 4}%` }} /></div>)}</div><p>报告结构预览</p></aside></div>;
}

function ExtractBuilder({ types, setTypes, percentiles, setPercentiles, error, chartBinRange, setChartBinRange, forecasts, result, scenarioResult, hasPredictorResult, predictorDiagnostic, hasBootstrapResult, bootstrapDiagnostic, hasDataAnalysisResult, dataAnalysisDiagnostic, hasTwoDimensionalResult, twoDimensionalDiagnostic, hasTornadoResult, tornadoDiagnostic }: { types: string[]; setTypes: React.Dispatch<React.SetStateAction<string[]>>; percentiles: string; setPercentiles: (value: string) => void; error: string; chartBinRange: ChartBinRange; setChartBinRange: (value: ChartBinRange) => void; forecasts: ModelObject[]; result: SimulationResult | null; scenarioResult: ScenarioAnalysisResult | null; hasPredictorResult: boolean; predictorDiagnostic?: string; hasBootstrapResult: boolean; bootstrapDiagnostic: string; hasDataAnalysisResult: boolean; dataAnalysisDiagnostic: string; hasTwoDimensionalResult: boolean; twoDimensionalDiagnostic: string; hasTornadoResult: boolean; tornadoDiagnostic: string }) {
  const options = ['Statistics', 'Percentiles', 'Chart Bins', 'Sensitivity', 'Values'];
  if (scenarioResult) options.push('Scenario analysis');
  if (hasPredictorResult) options.push('Predictor');
  options.push('Bootstrap', 'Data analysis', 'Two-dimensional simulation', 'Tornado analysis');
  const optionStatus: Record<string, { available: boolean; diagnostic: string }> = {
    Bootstrap: { available: hasBootstrapResult, diagnostic: bootstrapDiagnostic },
    'Data analysis': { available: hasDataAnalysisResult, diagnostic: dataAnalysisDiagnostic },
    'Two-dimensional simulation': { available: hasTwoDimensionalResult, diagnostic: twoDimensionalDiagnostic },
    'Tornado analysis': { available: hasTornadoResult, diagnostic: tornadoDiagnostic },
  };
  const previewSeries = forecasts.slice(0, 3)
    .map((item) => result?.forecasts[item.id])
    .filter((item): item is SimulationSeries => Boolean(item));
  const trialIndexAudit = inspectTrialIndexMappings(previewSeries, result?.completedTrials ?? 0);
  return (
    <div className="builder-layout extract-layout">
      <section className="builder-options">
        <span className="eyebrow">提取数据类型</span>
        <div className="extract-options">
          {options.map((item) => {
            const status = optionStatus[item];
            const disabled = Boolean(status && !status.available);
            const description = item === 'Values'
              ? '逐次试验值'
              : item === 'Predictor'
                ? '时间序列预测拟合与未来区间'
                : disabled
                  ? status.diagnostic
                  : `提取${extractTypeLabels[item]}`;
            return (
              <label key={item} title={disabled ? status.diagnostic : undefined}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={types.includes(item)}
                  onChange={(event) => setTypes((current) => event.target.checked ? [...current, item] : current.filter((value) => value !== item))}
                />
                <span><strong>{extractTypeLabels[item]}</strong><small>{description}</small></span>
              </label>
            );
          })}
        </div>
        {types.includes('Predictor') && !hasPredictorResult && <div className="notice notice--warning"><Info size={16} /><span>{predictorDiagnostic ?? '请先完成一次有效的时间序列预测。'}</span></div>}
        {Object.entries(optionStatus).filter(([, status]) => !status.available).map(([item, status]) => <div className="notice notice--warning" role="note" key={item}><Info size={16} /><span>{extractTypeLabels[item]}：{status.diagnostic}</span></div>)}
        {types.includes('Percentiles') && <Field label="自定义百分位数" error={error} hint="使用逗号分隔"><input value={percentiles} onChange={(event) => setPercentiles(event.target.value)} /></Field>}
        {types.includes('Chart Bins') && <Field label="图表分箱范围"><select value={chartBinRange} onChange={(event) => setChartBinRange(event.target.value as ChartBinRange)}><option value="displayed">当前显示范围（预测图默认 2.8σ）</option><option value="entire">完整范围（包含极端值）</option></select></Field>}
        <Field label="目标文件"><select><option>下载 CSV：当前模型提取结果</option></select></Field>
      </section>
      <aside className="extract-preview">
        <div className="section-heading"><div><span className="eyebrow">结果预览</span><h3>当前计算结果</h3></div><ResultBadge label="当前运行结果" /></div>
        <TrialIndexAuditNotice audit={trialIndexAudit} />
        {hasPredictorResult && <div className="notice notice--success"><Check size={16} /><span>已接入当前 Predictor 结果，可提取历史拟合、未来预测、指标和运行谱系。</span></div>}
        <table><thead><tr><th>预测</th><th>均值</th><th>{percentileResultLabel(50, result?.percentileDirection)}</th><th>{percentileResultLabel(90, result?.percentileDirection)}</th></tr></thead><tbody>
          {forecasts.slice(0, 3).map((item) => {
            const stats = result?.forecasts[item.id]?.statistics;
            return <tr key={item.id}><td>{item.name}</td><td>{stats ? formatResultNumber(stats.mean) : '—'}</td><td>{stats ? formatResultNumber(stats.percentiles.p50) : '—'}</td><td>{stats ? formatResultNumber(stats.percentiles.p90) : '—'}</td></tr>;
          })}
        </tbody></table>
        <div className="notice notice--neutral"><Info size={16} /><span>下载文件包含所选数据类型、模型地址和当前种子对应的真实结果；全局试验位置映射按序列实际提供情况保留。</span></div>
      </aside>
    </div>
  );
}

type TwoDimensionalGroup = 'uncertainty' | 'variability';
type TwoDimensionalUiStatus = 'idle' | 'running' | 'completed' | 'failed';

function initialTwoDimensionalGroups(assumptions: ModelObject[]) {
  return Object.fromEntries(assumptions.map((item) => [item.id, 'uncertainty'])) as Record<string, TwoDimensionalGroup>;
}

function twoDimensionalResultDiagnostic(result: TwoDimensionalSimulationResult, expectedModelHash?: string, expectedAssumptionIds?: readonly string[], expectedForecastIds?: readonly string[]) {
  if (!result || typeof result !== 'object' || result.resultVersion !== TWO_DIMENSIONAL_RESULT_VERSION || typeof result.runId !== 'string' || !result.runId.trim() || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-2d-[0-9]+x[0-9]+$/i.test(result.runId) || typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash) || typeof result.engineVersion !== 'string' || !result.engineVersion.trim() || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))) {
    return '二维仿真结果谱系不完整，不能展示分布或统计量。';
  }
  if (expectedModelHash && result.modelHash !== expectedModelHash) return '二维仿真结果模型哈希与当前工作簿不一致。';
  const requestedInnerTotal = result.requestedOuterTrials * result.requestedInnerTrials;
  if (!Number.isSafeInteger(result.requestedOuterTrials) || result.requestedOuterTrials < 1 || !Number.isSafeInteger(result.requestedInnerTrials) || result.requestedInnerTrials < 1 || !Number.isSafeInteger(requestedInnerTotal) || !Number.isSafeInteger(result.requestedTrials) || result.requestedTrials !== requestedInnerTotal) {
    return '二维仿真的外层、内层请求次数与总试验数不一致。';
  }
  if (!Number.isSafeInteger(result.completedOuterTrials) || !Number.isSafeInteger(result.completedInnerTrials) || !Number.isSafeInteger(result.completedTrials) || !Number.isSafeInteger(result.calculationErrors) || result.calculationErrors < 0 || result.calculationErrors > result.completedTrials || result.completedOuterTrials < 0 || result.completedInnerTrials < 0 || result.completedTrials < 0) {
    return '二维仿真的完成计数或计算错误计数无效。';
  }
  if (result.calculationErrors > 0) {
    return `二维仿真出现 ${result.calculationErrors.toLocaleString('zh-CN')} 个计算错误，结果展示已阻断。`;
  }
  if (result.completedOuterTrials !== result.requestedOuterTrials || result.completedInnerTrials !== requestedInnerTotal || result.completedTrials !== result.completedInnerTrials) {
    return `二维仿真尚未完整结束：外层 ${result.completedOuterTrials.toLocaleString('zh-CN')} / ${result.requestedOuterTrials.toLocaleString('zh-CN')}，内层 ${result.completedInnerTrials.toLocaleString('zh-CN')} / ${requestedInnerTotal.toLocaleString('zh-CN')}。`;
  }
  if (!Number.isSafeInteger(result.seed) || !Array.isArray(result.uncertaintyAssumptionIds) || !Array.isArray(result.variabilityAssumptionIds) || !result.uncertaintyAssumptionIds.length || !result.variabilityAssumptionIds.length || new Set([...result.uncertaintyAssumptionIds, ...result.variabilityAssumptionIds]).size !== result.uncertaintyAssumptionIds.length + result.variabilityAssumptionIds.length || [...result.uncertaintyAssumptionIds, ...result.variabilityAssumptionIds].some((id) => typeof id !== 'string' || !id.trim()) || !Array.isArray(result.diagnostics) || result.diagnostics.some((item) => typeof item !== 'string')) {
    return '二维仿真结果的随机种子、假设分组或运行诊断无效。';
  }
  const groupedAssumptionIds = [...result.uncertaintyAssumptionIds, ...result.variabilityAssumptionIds];
  if (expectedAssumptionIds && (groupedAssumptionIds.length !== expectedAssumptionIds.length || expectedAssumptionIds.some((id) => !groupedAssumptionIds.includes(id)))) return '二维仿真结果的假设分组与当前模型不一致。';
  if (!result.forecasts || typeof result.forecasts !== 'object' || Array.isArray(result.forecasts) || !Object.keys(result.forecasts).length) return '二维仿真结果缺少预测序列。';
  const resultForecastIds = Object.keys(result.forecasts);
  if (expectedForecastIds && (resultForecastIds.length !== expectedForecastIds.length || expectedForecastIds.some((id) => !resultForecastIds.includes(id)))) return '二维仿真结果的预测序列与当前模型不一致。';
  for (const [forecastId, series] of Object.entries(result.forecasts)) {
    if (series.id !== forecastId) return '二维仿真结果的预测标识与序列键不一致。';
    const diagnostic = twoDimensionalSeriesDiagnostic(series, result);
    if (diagnostic) return diagnostic;
  }
  const perOuterDiagnostic = twoDimensionalPerOuterDiagnostic(result);
  if (perOuterDiagnostic) return perOuterDiagnostic;
  return undefined;
}

function twoDimensionalSummaryDiagnostic(statistics: TwoDimensionalForecastSeries['statistics'], values: number[], label: string) {
  const count = values.length;
  const percentiles = statistics?.percentiles;
  if (!statistics || !percentiles || !Number.isSafeInteger(statistics.count) || statistics.count !== count || ![statistics.mean, statistics.median, statistics.minimum, statistics.maximum].every(Number.isFinite) || statistics.minimum > statistics.maximum || ![percentiles.p10, percentiles.p50, percentiles.p90].every(Number.isFinite) || percentiles.p10 > percentiles.p50 || percentiles.p50 > percentiles.p90 || (count > 1 && !Number.isFinite(statistics.standardDeviation))) return `${label}统计量缺少有限均值、极值、百分位数或标准差。`;
  const expected = summarize(values);
  const actualFields = [statistics.mean, statistics.median, statistics.minimum, statistics.maximum, statistics.standardDeviation];
  const expectedFields = [expected.mean, expected.median, expected.minimum, expected.maximum, expected.standardDeviation];
  if (actualFields.some((value, index) => value === undefined || expectedFields[index] === undefined ? value !== expectedFields[index] : !approximatelyEqualDerivedStatistic(value, expectedFields[index]!))
    || !approximatelyEqualDerivedStatistic(percentiles.p10, expected.percentiles.p10)
    || !approximatelyEqualDerivedStatistic(percentiles.p50, expected.percentiles.p50)
    || !approximatelyEqualDerivedStatistic(percentiles.p90, expected.percentiles.p90)) return `${label}统计量与真实结果序列派生值不一致。`;
  return undefined;
}

function twoDimensionalHistogramDiagnostic(bins: TwoDimensionalForecastSeries['histogram'], count: number, label: string) {
  if (!Array.isArray(bins) || bins.length === 0) return `${label}缺少可核验的结果分箱。`;
  let total = 0;
  let previousMaximum = Number.NEGATIVE_INFINITY;
  let previousCumulative = 0;
  for (const bin of bins) {
    const cumulativeCount = typeof bin.cumulativeCount === 'number' ? bin.cumulativeCount : Number.NaN;
    const reverseCumulativeCount = typeof bin.reverseCumulativeCount === 'number' ? bin.reverseCumulativeCount : Number.NaN;
    const expectedCumulative = previousCumulative + bin.count;
    const expectedReverse = count - previousCumulative;
    if (![bin.minimum, bin.maximum, bin.width, bin.count, bin.probability, bin.density, cumulativeCount, bin.cumulativeProbability, reverseCumulativeCount, bin.reverseCumulativeProbability].every(Number.isFinite) || !Number.isSafeInteger(bin.count) || bin.count < 0 || bin.minimum > bin.maximum || (bin.width ?? 0) < 0 || bin.minimum < previousMaximum || !Number.isSafeInteger(cumulativeCount) || !Number.isSafeInteger(reverseCumulativeCount) || cumulativeCount !== expectedCumulative || reverseCumulativeCount !== expectedReverse || !approximatelyEqual(bin.probability!, bin.count / count) || !approximatelyEqual(bin.cumulativeProbability!, cumulativeCount / count) || !approximatelyEqual(bin.reverseCumulativeProbability!, reverseCumulativeCount / count)) return `${label}分箱边界、频数、概率或累计方向无效。`;
    total += bin.count;
    previousMaximum = bin.maximum;
    previousCumulative = cumulativeCount;
  }
  if (total !== count) return `${label}分箱频数与真实结果序列长度不一致。`;
  return undefined;
}

function twoDimensionalSeriesDiagnostic(series: TwoDimensionalForecastSeries | undefined, result: TwoDimensionalSimulationResult) {
  if (!series) return '当前二维仿真结果未包含所选预测序列。';
  if (typeof series.id !== 'string' || !series.id.trim() || typeof series.name !== 'string' || !series.name.trim() || typeof series.address !== 'string' || !series.address.trim() || !Array.isArray(series.values) || series.values.length !== result.completedInnerTrials || !Array.isArray(series.trialIndexes) || series.trialIndexes.length !== series.values.length || series.trialIndexes.some((index, position) => !Number.isSafeInteger(index) || index !== position) || series.values.some((value) => !Number.isFinite(value))) {
    return '所选预测的内层序列数量、试验索引或有限数值合同不完整。';
  }
  if (!Array.isArray(series.outerValues) || series.outerValues.length !== result.completedOuterTrials || !Array.isArray(series.outerTrialIndexes) || series.outerTrialIndexes.length !== series.outerValues.length || series.outerTrialIndexes.some((index, position) => !Number.isSafeInteger(index) || index !== position) || series.outerValues.some((value) => !Number.isFinite(value))) {
    return '所选预测的外层均值序列数量、外层索引或有限数值合同不完整。';
  }
  const outerMeansMatchInnerValues = series.outerValues.every((outerMean, outerIndex) => {
    const start = outerIndex * result.requestedInnerTrials;
    const innerValues = series.values.slice(start, start + result.requestedInnerTrials);
    if (innerValues.length !== result.requestedInnerTrials) return false;
    const expectedMean = innerValues.reduce((total, value) => total + value, 0) / innerValues.length;
    return Number.isFinite(expectedMean) && approximatelyEqualDerivedStatistic(outerMean, expectedMean);
  });
  if (!outerMeansMatchInnerValues) return '所选预测的外层均值未由对应外层的内层样本派生，不能展示二维仿真结果。';
  const innerHistogramDiagnostic = persistedHistogramDiagnostic(series);
  const outerHistogramDiagnostic = persistedHistogramDiagnostic({ ...series, values: series.outerValues, histogram: series.outerHistogram });
  return twoDimensionalSummaryDiagnostic(series.statistics, series.values, '所选预测的内层')
    ?? twoDimensionalSummaryDiagnostic(series.outerStatistics, series.outerValues, '所选预测的外层')
    ?? twoDimensionalHistogramDiagnostic(series.histogram, series.values.length, '所选预测的内层')
    ?? twoDimensionalHistogramDiagnostic(series.outerHistogram, series.outerValues.length, '所选预测的外层')
    ?? (innerHistogramDiagnostic ? `所选预测的内层${innerHistogramDiagnostic}` : undefined)
    ?? (outerHistogramDiagnostic ? `所选预测的外层${outerHistogramDiagnostic}` : undefined);
}

function twoDimensionalPerOuterDiagnostic(result: TwoDimensionalSimulationResult) {
  if (result.perOuter === undefined) return undefined;
  if (!Array.isArray(result.perOuter) || result.perOuter.length !== result.completedOuterTrials) return '二维仿真逐外层记录数量与外层完成数不一致。';
  const forecastIds = Object.keys(result.forecasts);
  for (const [recordIndex, record] of result.perOuter.entries()) {
    const label = `二维仿真逐外层记录 ${recordIndex + 1}`;
    if (!record || typeof record !== 'object' || !Number.isSafeInteger(record.outerTrialIndex) || record.outerTrialIndex !== recordIndex) return `${label}的外层索引无效。`;
    if (!record.uncertaintyValues || typeof record.uncertaintyValues !== 'object' || Array.isArray(record.uncertaintyValues)) return `${label}缺少不确定性假设值。`;
    const uncertaintyIds = Object.keys(record.uncertaintyValues);
    if (uncertaintyIds.length !== result.uncertaintyAssumptionIds.length || result.uncertaintyAssumptionIds.some((id) => !Object.prototype.hasOwnProperty.call(record.uncertaintyValues, id)) || uncertaintyIds.some((id) => !Number.isFinite(record.uncertaintyValues[id]))) return `${label}的不确定性假设值未精确覆盖当前外层分组或包含非有限值。`;
    if (!Number.isSafeInteger(record.successfulInnerTrials) || !Number.isSafeInteger(record.calculationErrors) || record.successfulInnerTrials < 0 || record.calculationErrors < 0 || record.successfulInnerTrials + record.calculationErrors !== result.requestedInnerTrials || record.successfulInnerTrials !== result.requestedInnerTrials || record.calculationErrors !== 0) return `${label}的成功与错误内层计数无效。`;
    if (!record.forecasts || typeof record.forecasts !== 'object' || Array.isArray(record.forecasts)) return `${label}缺少预测结果。`;
    const recordForecastIds = Object.keys(record.forecasts);
    if (recordForecastIds.length !== forecastIds.length || forecastIds.some((id) => !recordForecastIds.includes(id))) return `${label}的预测结果未精确覆盖当前二维仿真预测。`;
    for (const forecastId of forecastIds) {
      const nested = record.forecasts[forecastId];
      const flattened = result.forecasts[forecastId];
      if (!nested || !flattened || !Array.isArray(nested.values) || nested.values.length !== record.successfulInnerTrials || nested.values.some((value) => !Number.isFinite(value)) || !Array.isArray(nested.trialIndexes) || nested.trialIndexes.length !== nested.values.length) return `${label}的预测“${forecastId}”缺少有限内层值或试验索引。`;
      const start = recordIndex * result.requestedInnerTrials;
      if (nested.trialIndexes.some((trialIndex, position) => !Number.isSafeInteger(trialIndex) || trialIndex !== start + position || flattened.trialIndexes?.[start + position] !== trialIndex || !approximatelyEqualDerivedStatistic(nested.values[position]!, flattened.values[start + position]!))) return `${label}的预测“${forecastId}”与扁平内层结果不同源。`;
      const summaryDiagnostic = twoDimensionalSummaryDiagnostic(nested.statistics, nested.values, `${label}的预测“${forecastId}”`);
      if (summaryDiagnostic) return summaryDiagnostic;
      const histogramDiagnostic = twoDimensionalHistogramDiagnostic(nested.histogram, nested.values.length, `${label}的预测“${forecastId}”`)
        ?? persistedHistogramDiagnostic({ ...flattened, values: nested.values, histogram: nested.histogram });
      if (histogramDiagnostic) return `${label}的预测“${forecastId}”${histogramDiagnostic}`;
    }
  }
  return undefined;
}

function TwoDimensionalLineage({ result }: { result: TwoDimensionalSimulationResult }) {
  return <section className="result-lineage two-dimensional-lineage" aria-label="二维仿真运行谱系" data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion}>
    <div className="result-lineage__heading"><strong>二维仿真运行谱系</strong><span>{result.resultVersion}</span></div>
    <dl><div><dt>运行标识</dt><dd title={result.runId}>{result.runId}</dd></div><div><dt>模型哈希</dt><dd title={result.modelHash}>{result.modelHash}</dd></div><div><dt>生成时间</dt><dd title={result.createdAt}>{result.createdAt}</dd></div><div><dt>引擎版本</dt><dd>{result.engineVersion}</dd></div><div><dt>外层完成数</dt><dd>{result.completedOuterTrials.toLocaleString('zh-CN')} / {result.requestedOuterTrials.toLocaleString('zh-CN')}</dd></div><div><dt>内层完成数</dt><dd>{result.completedInnerTrials.toLocaleString('zh-CN')} / {result.requestedTrials.toLocaleString('zh-CN')}</dd></div><div><dt>随机种子</dt><dd>{result.seed.toLocaleString('zh-CN')}</dd></div><div><dt>计算错误</dt><dd>{result.calculationErrors.toLocaleString('zh-CN')}</dd></div></dl>
  </section>;
}

function SessionResultNotice({ moduleName }: { moduleName: string }) {
  return <div className="notice notice--neutral session-result-notice" data-result-persistence="open-model" role="note">
    <Info size={16} />
    <span><strong>{moduleName}结果可随开放模型保存</strong><small>仅保存完成且谱系/来源校验通过的结果；工作簿切换、来源变化或重新导入后失效结果需重新运行。</small></span>
  </div>;
}

function TwoDimensionalHistogram({ bins, label, result, series, scope, sampleCount }: { bins: TwoDimensionalForecastSeries['histogram']; label: string; result: TwoDimensionalSimulationResult; series: TwoDimensionalForecastSeries; scope: 'pooled-inner-values' | 'outer-inner-means'; sampleCount: number }) {
  const maximumCount = Math.max(1, bins.reduce((maximum, bin) => Math.max(maximum, bin.count), 0));
  const width = 430 / Math.max(1, bins.length);
  const unitLabel = series.unit ? `（${series.unit}）` : '';
  return <svg className="two-dimensional-chart" viewBox="0 0 520 212" role="img" aria-label={`${label}分布图`} data-result-origin="two-dimensional-simulation" data-evidence-provenance="product-derived" data-distribution-scope={scope} data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion} data-seed={result.seed} data-requested-outer-trials={result.requestedOuterTrials} data-requested-inner-trials={result.requestedInnerTrials} data-completed-outer-trials={result.completedOuterTrials} data-completed-inner-trials={result.completedInnerTrials} data-forecast-id={series.id} data-sample-count={sampleCount} data-x-unit={series.unit ?? ''} data-y-axis="frequency" data-bin-count={bins.length}><title>{label}分布，样本数 {sampleCount.toLocaleString('zh-CN')}，来自当前二维仿真真实值派生分箱</title><path className="chart-gridline" d="M52 35 H490 M52 80 H490 M52 125 H490 M52 170 H490" /><path className="chart-axis" d="M52 24 V170 H494" /><text x="47" y="38" textAnchor="end">{maximumCount.toLocaleString('zh-CN')}</text><text x="47" y="173" textAnchor="end">0</text>{bins.map((bin, index) => { const height = bin.count / maximumCount * 130; return <rect className="chart-bar" key={`${bin.minimum}-${index}`} x={58 + index * width} y={170 - height} width={Math.max(1, width - 2)} height={height} data-bin-index={index} data-bin-count={bin.count} data-bin-minimum={bin.minimum} data-bin-maximum={bin.maximum} />; })}<text x="53" y="190">{formatResultNumber(bins[0]?.minimum)}</text><text x="489" y="190" textAnchor="end">{formatResultNumber(bins[bins.length - 1]?.maximum)}</text><text className="axis-title" x="260" y="205">{label}值{unitLabel} · 频数 · n={sampleCount.toLocaleString('zh-CN')}</text></svg>;
}

function TwoDimensionalRiskCurveOverlay({ result, series }: { result: TwoDimensionalSimulationResult; series: TwoDimensionalForecastSeries }) {
  const records = result.perOuter ?? [];
  const maximumRenderedCurves = 100;
  const maximumRenderedPointsPerCurve = 512;
  const evenlySpacedIndexes = (itemCount: number, limit: number) => itemCount <= limit
    ? Array.from({ length: itemCount }, (_, index) => index)
    : Array.from({ length: limit }, (_, index) => Math.round(index * (itemCount - 1) / (limit - 1)));
  const renderedRecordIndexes = evenlySpacedIndexes(records.length, maximumRenderedCurves);
  const curves = renderedRecordIndexes.map((recordIndex) => {
    const record = records[recordIndex]!;
    const values = [...record.forecasts[series.id]!.values].sort((left, right) => left - right);
    const observationIndexes = evenlySpacedIndexes(values.length, Math.max(1, maximumRenderedPointsPerCurve - 1));
    return { record, values, observationIndexes };
  });
  const extent = records.reduce(({ minimum, maximum }, record) => record.forecasts[series.id]!.values.reduce((current, value) => ({ minimum: Math.min(current.minimum, value), maximum: Math.max(current.maximum, value) }), { minimum, maximum }), { minimum: Number.POSITIVE_INFINITY, maximum: Number.NEGATIVE_INFINITY });
  const { minimum, maximum } = extent;
  const x = (value: number) => minimum === maximum ? 271 : 58 + (value - minimum) / (maximum - minimum) * 430;
  const unitLabel = series.unit ? `（${series.unit}）` : '';
  const originalPointCount = records.reduce((total, record) => total + record.forecasts[series.id]!.values.length, 0);
  const renderedPointCount = curves.reduce((total, curve) => total + curve.observationIndexes.length + 1, 0);
  return <svg className="two-dimensional-chart two-dimensional-risk-chart" viewBox="0 0 520 228" role="img" aria-label={`${series.name}外层风险曲线叠加图`} data-result-origin="two-dimensional-simulation" data-evidence-provenance="product-derived" data-distribution-scope="per-outer-cumulative-risk-curves" data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion} data-forecast-id={series.id} data-outer-curve-count={records.length} data-rendered-outer-curve-count={curves.length} data-curve-display-budget={maximumRenderedCurves} data-original-point-count={originalPointCount} data-rendered-point-count={renderedPointCount} data-point-display-budget-per-curve={maximumRenderedPointsPerCurve} data-x-minimum={minimum} data-x-maximum={maximum} data-y-minimum="0" data-y-maximum="1" data-x-unit={series.unit ?? ''}><title>{series.name}的逐外层经验累积风险曲线；共 {records.length.toLocaleString('zh-CN')} 条，当前均匀显示 {curves.length.toLocaleString('zh-CN')} 条，共用有限数值域</title><path className="chart-gridline" d="M52 35 H490 M52 80 H490 M52 125 H490 M52 170 H490" /><path className="chart-axis" d="M52 24 V170 H494" /><text x="47" y="38" textAnchor="end">1</text><text x="47" y="173" textAnchor="end">0</text>{curves.map(({ record, values, observationIndexes }) => { const points = [`${x(values[0]!)},170`, ...observationIndexes.map((observationIndex) => `${x(values[observationIndex]!)},${170 - (observationIndex + 1) / values.length * 135}`)].join(' '); return <polyline key={record.outerTrialIndex} className="two-dimensional-risk-curve" points={points} data-result-origin="two-dimensional-simulation" data-evidence-provenance="product-derived" data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-outer-trial-index={record.outerTrialIndex} data-successful-inner-trials={record.successfulInnerTrials} data-calculation-errors={record.calculationErrors} data-original-point-count={values.length} data-rendered-point-count={observationIndexes.length + 1} />; })}<text x="53" y="190">{formatResultNumber(minimum)}</text><text x="489" y="190" textAnchor="end">{formatResultNumber(maximum)}</text><text className="axis-title" x="260" y="207">{series.name}{unitLabel}</text><text className="axis-title" x="260" y="220">累积频率 0–1 · 显示 {curves.length.toLocaleString('zh-CN')} / {records.length.toLocaleString('zh-CN')} 条外层曲线</text></svg>;
}

function TwoDimensionalPerOuterTable({ result, series, assumptions }: { result: TwoDimensionalSimulationResult; series: TwoDimensionalForecastSeries; assumptions: ModelObject[] }) {
  const records = result.perOuter ?? [];
  const assumptionNames = Object.fromEntries(assumptions.map((item) => [item.id, item.name]));
  const formatWithUnit = (value: number | undefined) => `${formatResultNumber(value)}${series.unit ? ` ${series.unit}` : ''}`;
  return <div className="statistics-table-wrap two-dimensional-per-outer-table"><table className="statistics-table" aria-label={`${series.name}逐外层二维仿真结果表`} data-result-origin="two-dimensional-simulation" data-evidence-provenance="product-derived" data-distribution-scope="per-outer-statistics" data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion} data-forecast-id={series.id} data-outer-record-count={records.length}><thead><tr><th>外层序号</th>{result.uncertaintyAssumptionIds.map((id) => <th key={id} data-assumption-id={id}>{assumptionNames[id] ?? id}<small>{id}</small></th>)}<th>成功内层</th><th>错误内层</th><th>均值</th><th>标准差</th><th>P10</th><th>P50</th><th>P90</th></tr></thead><tbody>{records.map((record) => { const statistics = record.forecasts[series.id]!.statistics; return <tr key={record.outerTrialIndex} data-outer-trial-index={record.outerTrialIndex} data-successful-inner-trials={record.successfulInnerTrials} data-calculation-errors={record.calculationErrors}><th scope="row">{record.outerTrialIndex + 1}</th>{result.uncertaintyAssumptionIds.map((id) => <td key={id} data-assumption-id={id} data-uncertainty-value={record.uncertaintyValues[id]}>{formatResultNumber(record.uncertaintyValues[id])}</td>)}<td>{record.successfulInnerTrials.toLocaleString('zh-CN')}</td><td>{record.calculationErrors.toLocaleString('zh-CN')}</td><td>{formatWithUnit(statistics.mean)}</td><td>{formatWithUnit(statistics.standardDeviation)}</td><td>{formatWithUnit(statistics.percentiles.p10)}</td><td>{formatWithUnit(statistics.percentiles.p50)}</td><td>{formatWithUnit(statistics.percentiles.p90)}</td></tr>; })}</tbody></table></div>;
}

function TwoDimensionalStatistics({ label, series, result, outer }: { label: string; series: TwoDimensionalForecastSeries; result: TwoDimensionalSimulationResult; outer: boolean }) {
  const statistics = outer ? series.outerStatistics : series.statistics;
  const formatWithUnit = (value: number | undefined) => `${formatResultNumber(value)}${series.unit ? ` ${series.unit}` : ''}`;
  const rows: Array<[string, string]> = [
    ['有效结果数', statistics.count.toLocaleString('zh-CN')],
    ['均值', formatWithUnit(statistics.mean)],
    ['中位数', formatWithUnit(statistics.median)],
    ['标准差', formatWithUnit(statistics.standardDeviation)],
    ['最小值', formatWithUnit(statistics.minimum)],
    ['最大值', formatWithUnit(statistics.maximum)],
    ['P10', formatWithUnit(statistics.percentiles.p10)],
    ['P50', formatWithUnit(statistics.percentiles.p50)],
    ['P90', formatWithUnit(statistics.percentiles.p90)],
  ];
  return <table className="statistics-table" aria-label={`${label}统计表`} data-result-origin="two-dimensional-simulation" data-evidence-provenance="product-derived" data-distribution-scope={outer ? 'outer-inner-means' : 'pooled-inner-values'} data-run-id={result.runId} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-created-at={result.createdAt} data-engine-version={result.engineVersion} data-seed={result.seed} data-sample-count={statistics.count} data-x-unit={series.unit ?? ''}><thead><tr><th>指标</th><th>值</th></tr></thead><tbody>{rows.map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{value}</td></tr>)}</tbody></table>;
}

function TwoDimensionalResultPanel({ status, result, error, assumptions, forecasts, selectedForecastId, onSelectForecast }: { status: TwoDimensionalUiStatus; result: TwoDimensionalSimulationResult | null; error: string; assumptions: ModelObject[]; forecasts: ModelObject[]; selectedForecastId: string; onSelectForecast: (id: string) => void }) {
  if (status === 'idle') return <EmptyState icon={<Layers3 size={30} />} title="尚未运行二维仿真" text="完成假设分组和试验次数配置后，运行当前工作簿 evaluator。" />;
  if (status === 'running') return <div className="two-dimensional-state" role="status" aria-live="polite"><Activity size={30} /><h3>二维仿真运行中</h3><p>正在执行外层不确定性抽样和内层变异性重采样；完成前不展示图形或统计量。</p></div>;
  const resultDiagnostic = result ? twoDimensionalResultDiagnostic(result) : error || '二维仿真未返回结果。';
  if (status === 'failed' || !result || resultDiagnostic) return <div className="two-dimensional-result-gate" role="alert">{result && <TwoDimensionalLineage result={result} />}<div className="notice notice--danger"><Info size={16} /><span><strong>二维仿真结果不可用</strong><small>{error || resultDiagnostic}</small></span></div>{result?.diagnostics.length ? <div className="two-dimensional-diagnostics"><strong>运行诊断</strong><ul>{result.diagnostics.map((item) => <li key={item}>{item}</li>)}</ul></div> : null}<p>失败、未完成或谱系不完整的运行不会生成图形或统计量。</p></div>;
  const series = result.forecasts[selectedForecastId] ?? Object.values(result.forecasts)[0];
  const seriesDiagnostic = twoDimensionalSeriesDiagnostic(series, result);
  const hasValidSeries = Boolean(series && !seriesDiagnostic);
  return <div className="two-dimensional-results"><div className="section-heading"><div><span className="eyebrow">真实二维仿真结果</span><h3>全部内层预测汇总与外层均值分布</h3></div><ResultBadge label="自主计算结果" /></div><TwoDimensionalLineage result={result} /><Field label="查看预测结果"><select value={series?.id ?? ''} onChange={(event) => onSelectForecast(event.target.value)}>{forecasts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><div className="notice notice--neutral" role="note"><Info size={16} /><span>本产品自主实现一次计算当前模型的全部预测；此选择器只切换当前运行结果，不改变已执行配置。左侧汇总全部外层状态下的内层预测值，不解释为固定外层下的纯变异性分布；右侧仅使用每个外层的内层预测均值。</span></div>{!hasValidSeries ? <div className="notice notice--danger" role="alert"><Info size={16} /><span>{seriesDiagnostic ?? '当前二维仿真没有可展示的预测序列。'}</span></div> : <div className="two-dimensional-distributions"><article><div><span className="eyebrow">跨外层汇总</span><h4>{series!.name} · 全部内层预测值</h4></div><TwoDimensionalHistogram bins={series!.histogram} label="全部内层预测" result={result} series={series!} scope="pooled-inner-values" sampleCount={series!.values.length} /><TwoDimensionalStatistics label={`${series!.name}全部内层预测`} series={series!} result={result} outer={false} /></article><article><div><span className="eyebrow">外层不确定性</span><h4>{series!.name} · 各外层的内层预测均值</h4></div><TwoDimensionalHistogram bins={series!.outerHistogram} label="各外层的内层预测均值" result={result} series={series!} scope="outer-inner-means" sampleCount={series!.outerValues.length} /><TwoDimensionalStatistics label={`${series!.name}各外层的内层预测均值`} series={series!} result={result} outer /></article></div>}{hasValidSeries && (result.perOuter ? <section className="two-dimensional-per-outer" aria-label="二维仿真逐外层结果"><div className="section-heading"><div><span className="eyebrow">逐外层审计结果</span><h4>外层风险曲线叠加</h4></div><span>{result.perOuter.length.toLocaleString('zh-CN')} 个外层试验</span></div><TwoDimensionalRiskCurveOverlay result={result} series={series!} /><div className="notice notice--neutral" role="note" data-curve-display-budget="100" data-point-display-budget-per-curve="512"><Info size={16} /><span>图形显示抽样仅影响 SVG：按外层索引均匀显示最多 100 条曲线，每条最多 512 个保留首尾的经验 CDF 点；逐外层表和统计仍使用完整数据。</span></div><h4>每外层结果表</h4><TwoDimensionalPerOuterTable result={result} series={series!} assumptions={assumptions} /><div className="notice notice--neutral" role="note"><Info size={16} /><span>公开资料确认二维仿真可展示百分位趋势带，但当前没有可核验的上下界构造合同；本版本不生成趋势带，避免猜测 Oracle 私有数值。</span></div></section> : <div className="notice notice--warning" role="note"><Info size={16} /><span>旧快照不含逐外层风险曲线/表格；仅保留上方经校验的跨外层汇总与外层均值结果，不从扁平序列猜测逐外层记录。</span></div>)}{hasValidSeries && <div className="notice notice--success"><Check size={16} /><span>外层与内层试验均已完成，结果来自当前工作簿 evaluator；运行未产生计算错误。</span></div>}<div className="notice notice--neutral"><Info size={16} /><span>当前结果为产品自主二维仿真证据；未采集 Oracle RNG、Chart Bins 或 SVG 黄金，不声明 Oracle 一致。</span></div>{result.diagnostics.length ? <div className="two-dimensional-diagnostics"><strong>运行诊断</strong><ul>{result.diagnostics.map((item) => <li key={item}>{item}</li>)}</ul></div> : <div className="two-dimensional-diagnostics"><strong>运行诊断</strong><span>无诊断。</span></div>}</div>;
}

function TwoDimensionalSimulationPanel({ assumptions, forecasts, modelKey, serverModelVersion, executionMode, taskApi, onCreateTask, onRun, initialResult, onResult }: { assumptions: ModelObject[]; forecasts: ModelObject[]; modelKey: string; serverModelVersion: string; executionMode: ExecutionMode; taskApi: TaskApiClient; onCreateTask: (options: TwoDimensionalSimulationOptions) => Promise<SimulationTask>; onRun: (options: TwoDimensionalSimulationOptions) => TwoDimensionalSimulationResult; initialResult?: TwoDimensionalSimulationResult | null; onResult?: (result: TwoDimensionalSimulationResult | null) => void }) {
  const [groups, setGroups] = useState<Record<string, TwoDimensionalGroup>>(() => initialTwoDimensionalGroups(assumptions));
  const [outerTrials, setOuterTrials] = useState('50');
  const [innerTrials, setInnerTrials] = useState('200');
  const [seed, setSeed] = useState('999');
  const [stopOnError, setStopOnError] = useState(true);
  const [status, setStatus] = useState<TwoDimensionalUiStatus>('idle');
  const [result, setResult] = useState<TwoDimensionalSimulationResult | null>(null);
  const [error, setError] = useState('');
  const [serverTask, setServerTask] = useState<SimulationTask | null>(null);
  const [selectedForecastId, setSelectedForecastId] = useState(forecasts[0]?.id ?? '');
  const runToken = useRef(0);
  const watchAbortRef = useRef<AbortController | null>(null);
  const activeTaskRef = useRef<SimulationTask | null>(null);
  const restoredResultRunIdRef = useRef<string | null>(null);
  const assumptionKey = assumptions.map((item) => item.id).join('|');
  const forecastKey = forecasts.map((item) => item.id).join('|');
  const contextKey = `${executionMode}|${modelKey}|${assumptionKey}|${forecastKey}`;
  const previousContextKey = useRef(contextKey);
  const onResultRef = useRef(onResult);
  useEffect(() => { onResultRef.current = onResult; }, [onResult]);
  useEffect(() => {
    if (previousContextKey.current === contextKey) return;
    previousContextKey.current = contextKey;
    restoredResultRunIdRef.current = initialResult?.runId ?? null;
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && (activeTask.status === 'queued' || activeTask.status === 'running' || activeTask.status === 'paused')) void taskApi.cancelTask(activeTask.id, { reason: '二维仿真上下文已变化。' }).catch(() => undefined);
    activeTaskRef.current = null;
    setServerTask(null);
    setGroups(initialTwoDimensionalGroups(assumptions));
    setSelectedForecastId(forecasts[0]?.id ?? '');
    setStatus('idle');
    setResult(null);
    setError('');
    onResultRef.current?.(null);
  }, [contextKey]);
  useEffect(() => {
    if (!initialResult) return;
    if (restoredResultRunIdRef.current === initialResult.runId) return;
    restoredResultRunIdRef.current = initialResult.runId;
    const diagnostic = twoDimensionalResultDiagnostic(initialResult, modelKey, assumptions.map((item) => item.id), forecasts.map((item) => item.id));
    if (diagnostic) {
      onResult?.(null);
      setResult(null);
      setError(diagnostic);
      setStatus('failed');
      return;
    }
    setGroups(Object.fromEntries(assumptions.map((item) => [item.id, initialResult.uncertaintyAssumptionIds.includes(item.id) ? 'uncertainty' : 'variability'])) as Record<string, TwoDimensionalGroup>);
    setResult(structuredClone(initialResult));
    setSelectedForecastId(Object.keys(initialResult.forecasts)[0] ?? '');
    setError('');
    setStatus('completed');
  }, [initialResult, onResult, modelKey, assumptionKey, forecastKey]);
  useEffect(() => () => {
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && (activeTask.status === 'queued' || activeTask.status === 'running' || activeTask.status === 'paused')) void taskApi.cancelTask(activeTask.id, { reason: '二维仿真界面已关闭。' }).catch(() => undefined);
  }, [taskApi]);
  const uncertaintyIds = assumptions.filter((item) => groups[item.id] === 'uncertainty').map((item) => item.id);
  const variabilityIds = assumptions.filter((item) => groups[item.id] === 'variability').map((item) => item.id);
  const outerCount = Number(outerTrials);
  const innerCount = Number(innerTrials);
  const seedValue = Number(seed);
  const configDiagnostic = forecasts.length === 0
    ? '二维仿真至少需要一个预测变量。'
    : assumptions.length < 2
      ? '二维仿真至少需要两个假设，以分别建立外层不确定性和内层变异性分组。'
      : uncertaintyIds.length === 0
        ? '至少选择一个外层不确定性假设。'
        : variabilityIds.length === 0
          ? '至少选择一个内层变异性假设。'
          : !Number.isSafeInteger(outerCount) || outerCount < 1
            ? '外层仿真次数必须是大于 0 的安全整数。'
            : outerCount > MAX_OUTER_TRIALS
              ? `外层仿真次数不能超过 ${MAX_OUTER_TRIALS.toLocaleString('zh-CN')}。`
            : !Number.isSafeInteger(innerCount) || innerCount < 1
              ? '内层仿真次数必须是大于 0 的安全整数。'
              : innerCount > MAX_INNER_TRIALS
                ? `内层仿真次数不能超过 ${MAX_INNER_TRIALS.toLocaleString('zh-CN')}。`
              : !Number.isSafeInteger(outerCount * innerCount)
                ? '外层次数与内层次数的乘积必须是安全整数。'
                : outerCount * innerCount > MAX_TOTAL_TRIALS
                  ? `二维仿真总试验数不能超过 ${MAX_TOTAL_TRIALS.toLocaleString('zh-CN')}。`
                : !Number.isSafeInteger(seedValue)
                  ? '随机种子必须是安全整数。'
                  : undefined;
  const invalidate = () => {
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && (activeTask.status === 'queued' || activeTask.status === 'running' || activeTask.status === 'paused')) void taskApi.cancelTask(activeTask.id, { reason: '二维仿真配置已变化。' }).catch(() => undefined);
    activeTaskRef.current = null;
    setServerTask(null);
    setStatus('idle'); setResult(null); setError(''); onResult?.(null);
  };
  const updateGroup = (id: string, group: TwoDimensionalGroup) => { setGroups((current) => ({ ...current, [id]: group })); invalidate(); };
  const adoptServerTask = async (task: SimulationTask, options: TwoDimensionalSimulationOptions, token: number) => {
    activeTaskRef.current = task;
    setServerTask(task);
    const controller = new AbortController();
    watchAbortRef.current?.abort();
    watchAbortRef.current = controller;
    try {
      const watched = await taskApi.watchTask(task.id, {
        signal: controller.signal,
        onTask: (nextTask) => {
          if (token !== runToken.current) return;
          activeTaskRef.current = nextTask;
          setServerTask(nextTask);
        },
      });
      if (token !== runToken.current) return;
      activeTaskRef.current = watched.task;
      setServerTask(watched.task);
      if (watched.task.status === 'cancelled') {
        setError('正式服务端二维仿真任务已取消；不采用部分结果。');
        setStatus('failed');
        return;
      }
      if (watched.task.status === 'failed') {
        setError(watched.task.error?.message ?? '正式服务端二维仿真任务执行失败。');
        setStatus('failed');
        return;
      }
      if (watched.task.status !== 'succeeded') throw new Error('服务端二维仿真任务未进入成功终态。');
      const record = await taskApi.getTwoDimensionalResult(watched.task.id);
      if (token !== runToken.current) return;
      const next = record.result;
      const lineageDiagnostic = record.taskId !== watched.task.id
        || record.model.id !== watched.task.model.id
        || record.model.version !== watched.task.model.version
        || watched.task.model.version !== serverModelVersion
        ? '服务端二维仿真结果的任务或模型版本谱系不一致。'
        : next.requestedOuterTrials !== options.outerTrials
          || next.requestedInnerTrials !== options.innerTrials
          || next.requestedTrials !== watched.task.requestedTrials
          || next.completedTrials !== watched.task.completedTrials
          || next.calculationErrors !== watched.task.errorCount
          || next.seed !== options.seed
          || next.uncertaintyAssumptionIds.join('|') !== options.uncertaintyAssumptionIds.join('|')
          || next.variabilityAssumptionIds.join('|') !== options.variabilityAssumptionIds.join('|')
          ? '服务端二维仿真结果与已提交配置或任务计数不一致。'
          : undefined;
      const diagnostic = lineageDiagnostic ?? twoDimensionalResultDiagnostic(next, modelKey, assumptions.map((item) => item.id), forecasts.map((item) => item.id));
      setResult(diagnostic ? null : structuredClone(next));
      onResult?.(diagnostic ? null : structuredClone(next));
      if (!diagnostic) setSelectedForecastId((current) => next.forecasts[current] ? current : Object.keys(next.forecasts)[0] ?? '');
      setError(diagnostic ?? '');
      setStatus(diagnostic ? 'failed' : 'completed');
    } catch (runError) {
      if (token !== runToken.current || controller.signal.aborted) return;
      setResult(null);
      onResult?.(null);
      setError(runError instanceof Error ? runError.message : '服务端二维仿真任务失败。');
      setStatus('failed');
    } finally {
      if (watchAbortRef.current === controller) watchAbortRef.current = null;
    }
  };
  const start = () => {
    if (configDiagnostic || status === 'running') return;
    const token = ++runToken.current;
    setStatus('running');
    setResult(null);
    onResult?.(null);
    setError('');
    setServerTask(null);
    const options = { outerTrials: outerCount, innerTrials: innerCount, seed: seedValue, uncertaintyAssumptionIds: uncertaintyIds, variabilityAssumptionIds: variabilityIds, stopOnError };
    if (executionMode === 'server') {
      void onCreateTask(options).then((task) => {
        if (token !== runToken.current) {
          if (task.status === 'queued' || task.status === 'running' || task.status === 'paused') void taskApi.cancelTask(task.id, { reason: '二维仿真任务已被新的上下文取代。' }).catch(() => undefined);
          return;
        }
        void adoptServerTask(task, options, token);
      }).catch((runError) => {
        if (token !== runToken.current) return;
        setError(runError instanceof Error ? runError.message : '服务端二维仿真任务提交失败。');
        setStatus('failed');
      });
      return;
    }
    window.setTimeout(() => {
      if (token !== runToken.current) return;
      try {
        const next = onRun(options);
        if (token !== runToken.current) return;
        const diagnostic = twoDimensionalResultDiagnostic(next, modelKey, assumptions.map((item) => item.id), forecasts.map((item) => item.id));
        setResult(next);
        onResult?.(diagnostic ? null : next);
        setSelectedForecastId((current) => next.forecasts[current] ? current : Object.keys(next.forecasts)[0] ?? '');
        setError(diagnostic ?? '');
        setStatus(diagnostic ? 'failed' : 'completed');
      } catch (runError) {
        if (token !== runToken.current) return;
        setResult(null);
        onResult?.(null);
        setError(runError instanceof Error ? runError.message : '二维仿真运行失败。');
        setStatus('failed');
      }
    }, 0);
  };
  const cancel = () => {
    const task = activeTaskRef.current;
    if (!task || !['queued', 'running', 'paused'].includes(task.status)) return;
    // Cancellation is itself a new generation boundary. Invalidate the
    // watcher before requesting cancellation so a concurrently delivered
    // succeeded event cannot trigger a result fetch or adoption.
    runToken.current += 1;
    watchAbortRef.current?.abort();
    void taskApi.cancelTask(task.id, { reason: '用户取消正式服务端二维仿真任务。' }).then((cancelled) => {
      if (activeTaskRef.current?.id !== cancelled.id) return;
      activeTaskRef.current = cancelled;
      setServerTask(cancelled);
      setResult(null);
      onResult?.(null);
      setError('正式服务端二维仿真任务已取消；不采用部分结果。');
      setStatus('failed');
    }).catch((cancelError) => setError(cancelError instanceof Error ? cancelError.message : '取消正式服务端二维仿真任务失败。'));
  };
  const retry = () => {
    const previous = activeTaskRef.current;
    if (!previous || (previous.status !== 'failed' && previous.status !== 'cancelled')) return;
    const token = ++runToken.current;
    const options = { outerTrials: outerCount, innerTrials: innerCount, seed: seedValue, uncertaintyAssumptionIds: uncertaintyIds, variabilityAssumptionIds: variabilityIds, stopOnError };
    setStatus('running'); setResult(null); setError(''); onResult?.(null);
    void taskApi.retryTask(previous.id).then((task) => {
      if (token !== runToken.current) return;
      void adoptServerTask(task, options, token);
    }).catch((retryError) => {
      if (token !== runToken.current) return;
      setError(retryError instanceof Error ? retryError.message : '服务端二维仿真任务重试失败。');
      setStatus('failed');
    });
  };
  if (executionMode === 'server' && status === 'running') {
    const completed = serverTask?.completedTrials ?? 0;
    const requested = serverTask?.requestedTrials ?? outerCount * innerCount;
    const progress = requested > 0 ? Math.min(100, Math.max(0, completed / requested * 100)) : 0;
    return <div className="two-dimensional-panel two-dimensional-panel--server-task" role="status" aria-live="polite" data-execution-mode="server" data-task-source="formal-server-task" data-task-id={serverTask?.id ?? ''} data-task-status={serverTask?.status ?? 'preparing'} data-completed-trials={completed} data-requested-trials={requested} data-progress-percent={progress}><div className="section-heading"><div><span className="eyebrow">正式服务端二维仿真</span><h3>{serverTask ? serverTaskStatusLabels[serverTask.status] : '正在准备版本化模型'}</h3></div><span className="module-status">{progress.toFixed(1)}%</span></div><div className="notice notice--info"><Activity size={16} /><span>{serverTask ? `任务 ${serverTask.id} 已完成 ${completed.toLocaleString('zh-CN')} / ${requested.toLocaleString('zh-CN')} 次内层试验；完成前不展示图形或统计量。` : '正在准备当前项目与模型版本并提交队列；正式模式不会调用浏览器本地二维仿真或隐式回退。'}</span></div><progress value={completed} max={Math.max(1, requested)} aria-label="二维仿真服务端任务进度" /><div className="tool-actions"><Button onClick={cancel} disabled={!serverTask || !['queued', 'running', 'paused'].includes(serverTask.status)}>取消二维仿真</Button></div></div>;
  }
  if (executionMode === 'server' && status === 'failed' && serverTask && (serverTask.status === 'failed' || serverTask.status === 'cancelled')) {
    return <div className="two-dimensional-panel two-dimensional-panel--server-task" data-execution-mode="server" data-task-source="formal-server-task" data-task-id={serverTask.id} data-task-status={serverTask.status} data-completed-trials={serverTask.completedTrials} data-requested-trials={serverTask.requestedTrials}><div className="notice notice--danger" role="alert"><Info size={16} /><span><strong>{serverTask.status === 'cancelled' ? '正式服务端二维仿真已取消' : '正式服务端二维仿真失败'}</strong><small>{error || serverTask.error?.message || '未采用任何结果。'}</small></span></div><p>取消、失败或不完整任务不会展示、保存或导出部分二维仿真结果。</p><div className="tool-actions"><Button variant="primary" onClick={retry}>重试服务端任务</Button></div></div>;
  }
  return <div className="two-dimensional-panel"><div className="section-heading"><div><span className="eyebrow">二维仿真</span><h3>不确定性与变异性分层计算</h3></div><span className={cx('module-status', status === 'completed' && 'is-complete')}>{status === 'running' ? '运行中' : status === 'completed' ? '结果可用' : status === 'failed' ? '运行失败' : '等待配置'}</span></div><p className="detail-copy">外层不确定性表示因信息不足而未知、理论上可通过更多信息降低的变化；内层变异性表示总体或过程固有、不能靠更多信息消除的差异。外层假设每个外层试验抽样一次并冻结，内层假设在该外层下逐次重采样。所有假设必须且仅能归入一个组。</p><SessionResultNotice moduleName="二维仿真" /><div className="two-dimensional-layout"><section className="two-dimensional-config"><fieldset className="two-dimensional-groups"><legend>假设分组</legend><div className="two-dimensional-groups__header"><span>假设</span><span>外层不确定性</span><span>内层变异性</span></div>{assumptions.map((item) => <div key={item.id}><span><strong>{item.name}</strong><small>{item.sheet}!{item.address}</small></span><label><input type="radio" name={`two-dimensional-${item.id}`} checked={groups[item.id] === 'uncertainty'} onChange={() => updateGroup(item.id, 'uncertainty')} /><span>外层</span></label><label><input type="radio" name={`two-dimensional-${item.id}`} checked={groups[item.id] === 'variability'} onChange={() => updateGroup(item.id, 'variability')} /><span>内层</span></label></div>)}</fieldset><div className="notice notice--neutral" role="note"><Info size={16} /><span>假设初始均归入外层不确定性；请依据模型含义，将至少一个固有变异假设改为内层变异性。系统不会按排列顺序自动推断类型。</span></div><div className="form-grid form-grid--2"><Field label="外层仿真次数"><input type="number" min="1" max={MAX_OUTER_TRIALS} step="1" value={outerTrials} onChange={(event) => { setOuterTrials(event.target.value); invalidate(); }} /></Field><Field label="内层仿真次数"><input type="number" min="1" max={MAX_INNER_TRIALS} step="1" value={innerTrials} onChange={(event) => { setInnerTrials(event.target.value); invalidate(); }} /></Field><Field label="随机种子"><input type="number" step="1" value={seed} onChange={(event) => { setSeed(event.target.value); invalidate(); }} /></Field><Field label="总内层试验"><input value={Number.isSafeInteger(outerCount * innerCount) && outerCount > 0 && innerCount > 0 ? (outerCount * innerCount).toLocaleString('zh-CN') : '配置无效'} title={`上限 ${MAX_TOTAL_TRIALS.toLocaleString('zh-CN')} 次`} readOnly /></Field></div><label className="check-row"><input type="checkbox" checked={stopOnError} onChange={(event) => { setStopOnError(event.target.checked); invalidate(); }} /> 遇到计算错误立即停止</label>{configDiagnostic ? <div className="notice notice--warning" role="alert"><Info size={16} /><span>{configDiagnostic}</span></div> : <div className="notice notice--info"><Info size={16} /><span>已分组：外层 {uncertaintyIds.length} 个，内层 {variabilityIds.length} 个；将执行 {(outerCount * innerCount).toLocaleString('zh-CN')} 次内层计算（上限 {MAX_TOTAL_TRIALS.toLocaleString('zh-CN')} 次）。</span></div>}<div className="tool-actions"><Button onClick={() => { invalidate(); setGroups(initialTwoDimensionalGroups(assumptions)); }}>重置配置</Button><Button variant="primary" disabled={Boolean(configDiagnostic) || status === 'running'} onClick={start}>{status === 'running' ? <><Activity size={14} /> 运行中</> : <><Play size={14} /> 运行二维仿真</>}</Button></div></section><section className="two-dimensional-result"><TwoDimensionalResultPanel status={status} result={result} error={error} assumptions={assumptions} forecasts={forecasts} selectedForecastId={selectedForecastId} onSelectForecast={setSelectedForecastId} /></section></div></div>;
}

type BootstrapUiStatus = 'idle' | 'running' | 'completed' | 'failed';

const bootstrapStatisticLabels: Record<BootstrapStatistic, string> = {
  mean: '均值',
  median: '中位数',
  'standard-deviation': '样本标准差',
  percentile: '百分位数',
};

function bootstrapResultDiagnostic(result: BootstrapResult, sourceResult: SimulationResult) {
  if (!result || typeof result !== 'object') return 'Bootstrap 结果结构无效。';
  if (result.resultVersion !== 'bootstrap-1.0.0') return '旧快照或未知版本不含当前可核验的 Bootstrap 结果合同，不能展示图形或统计量。';
  if (typeof result.bootstrapRunId !== 'string' || !result.bootstrapRunId.trim() || result.sourceRunId !== sourceResult.runId || typeof result.modelHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.modelHash) || result.modelHash !== sourceResult.modelHash || typeof result.engineVersion !== 'string' || !result.engineVersion.trim() || result.engineVersion !== sourceResult.engineVersion || result.sourceResultVersion !== sourceResult.resultVersion || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))) return 'Bootstrap 结果谱系与当前仿真运行不一致。';
  if (!Number.isSafeInteger(result.sourceCompletedTrials) || result.sourceCompletedTrials !== sourceResult.completedTrials) return 'Bootstrap 记录的来源完成试验数与当前运行不一致。';
  const sourceConfiguration = sourceResult.runConfiguration;
  const bootstrapSourceConfiguration = result.sourceRunConfiguration;
  if (!sourceConfiguration || !bootstrapSourceConfiguration || bootstrapSourceConfiguration.requestedTrials !== sourceConfiguration.requestedTrials || bootstrapSourceConfiguration.seed !== sourceConfiguration.seed || bootstrapSourceConfiguration.samplingMethod !== sourceConfiguration.samplingMethod || bootstrapSourceConfiguration.useSameRandomNumbers !== sourceConfiguration.useSameRandomNumbers || bootstrapSourceConfiguration.percentileDirection !== sourceConfiguration.percentileDirection) return 'Bootstrap 记录的来源运行配置与当前运行不一致。';
  if (!result.source || typeof result.source !== 'object' || !result.configuration || typeof result.configuration !== 'object' || !result.confidenceInterval || typeof result.confidenceInterval !== 'object' || !result.statistics || typeof result.statistics !== 'object' || !Array.isArray(result.histogram) || !Array.isArray(result.diagnostics) || result.diagnostics.some((item) => typeof item !== 'string')) return 'Bootstrap 结果结构不完整，不能展示图形或统计量。';
  const currentSource = result.source.kind === 'forecast' ? sourceResult.forecasts[result.source.id] : result.source.kind === 'assumption' ? sourceResult.assumptions[result.source.id] : undefined;
  if (!currentSource || typeof result.source.id !== 'string' || !result.source.id.trim() || result.source.name !== currentSource.name || result.source.address !== currentSource.address || result.source.unit !== currentSource.unit || !Array.isArray(currentSource.values) || currentSource.values.length !== sourceResult.completedTrials || currentSource.values.some((value) => !Number.isFinite(value)) || !Array.isArray(currentSource.trialIndexes) || !Array.isArray(result.source.trialIndexes) || result.source.trialIndexes.length !== currentSource.trialIndexes.length || result.source.trialIndexes.some((index, position) => index !== position || index !== currentSource.trialIndexes![position])) return 'Bootstrap 来源序列或 trialIndexes 与当前所选序列不一致。';
  if (!Number.isSafeInteger(result.configuration.seed) || !Number.isSafeInteger(result.configuration.requestedResamples) || result.configuration.requestedResamples < 2 || !Number.isSafeInteger(result.configuration.sampleSize) || result.configuration.sampleSize < 1 || result.configuration.sampleSize > currentSource.values.length || !['mean', 'median', 'standard-deviation', 'percentile'].includes(result.configuration.statistic) || (result.configuration.statistic === 'percentile' && (!Number.isFinite(result.configuration.percentile) || result.configuration.percentile! < 0 || result.configuration.percentile! > 1)) || !Number.isFinite(result.configuration.confidenceLevel) || result.configuration.confidenceLevel <= 0 || result.configuration.confidenceLevel >= 1 || result.configuration.confidenceIntervalMethod !== 'percentile') return 'Bootstrap 运行配置包含无效的重采样、统计量或置信水平。';
  if (!Number.isSafeInteger(result.completedResamples) || result.completedResamples !== result.configuration.requestedResamples || !Number.isSafeInteger(result.failedResamples) || result.failedResamples !== 0 || !Array.isArray(result.values) || result.values.length !== result.completedResamples) return 'Bootstrap 重采样尚未完整成功，结果展示已阻断。';
  if (result.confidenceInterval.level !== result.configuration.confidenceLevel || result.confidenceInterval.method !== result.configuration.confidenceIntervalMethod) return 'Bootstrap 置信区间口径与运行配置不一致。';
  const deterministicIssues = auditBootstrapDeterministicPayload(result, sourceResult);
  if (deterministicIssues.length) return `Bootstrap 固定种子确定性重采样重算结果不一致：${deterministicIssues.join('；')}`;
  return undefined;
}

function BootstrapHistogram({ result }: { result: BootstrapResult }) {
  const maximum = Math.max(1, result.histogram.reduce((currentMaximum, bin) => Math.max(currentMaximum, bin.count), 0));
  const width = 490 / Math.max(1, result.histogram.length);
  return <svg className="bootstrap-chart" viewBox="0 0 570 240" role="img" aria-label="Bootstrap 统计分布图" data-result-origin="bootstrap" data-evidence-provenance="product-derived" data-bootstrap-run-id={result.bootstrapRunId} data-source-run-id={result.sourceRunId} data-source-kind={result.source.kind} data-source-id={result.source.id} data-source-trial-index-status="provided" data-source-trial-index-count={result.source.trialIndexes.length} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-source-result-version={result.sourceResultVersion} data-engine-version={result.engineVersion} data-source-seed={result.sourceRunConfiguration.seed} data-source-requested-trials={result.sourceRunConfiguration.requestedTrials} data-source-completed-trials={result.sourceCompletedTrials} data-bootstrap-seed={result.configuration.seed} data-requested-resamples={result.configuration.requestedResamples} data-sample-size={result.configuration.sampleSize} data-confidence-level={result.configuration.confidenceLevel} data-statistic={result.configuration.statistic} data-statistic-unit={result.source.unit ?? ''} data-completed-resamples={result.completedResamples} data-failed-resamples={result.failedResamples} data-bin-count={result.histogram.length} data-rendered-bin-count={result.histogram.length}><title>当前真实运行序列的产品自主 Bootstrap 统计分布</title><path className="chart-gridline" d="M54 38 H545 M54 88 H545 M54 138 H545 M54 188 H545" /><path className="chart-axis" d="M54 25 V188 H548" />{result.histogram.map((bin, index) => { const height = bin.count / maximum * 140; return <rect className="chart-bar" key={`${bin.minimum}-${index}`} x={57 + index * width} y={188 - height} width={Math.max(1, width - 2)} height={height} data-bin-count={bin.count} />; })}<text x="48" y="31" textAnchor="end">{maximum.toLocaleString('zh-CN')}</text><text x="48" y="191" textAnchor="end">0</text><text x="55" y="211">{formatResultNumber(result.histogram[0]?.minimum)}</text><text x="544" y="211" textAnchor="end">{formatResultNumber(result.histogram[result.histogram.length - 1]?.maximum)}</text><text className="axis-title" x="285" y="229">{bootstrapStatisticLabels[result.configuration.statistic]}{result.source.unit ? `（${result.source.unit}）` : ''} · 重采样频数</text></svg>;
}

function BootstrapResultPanel({ status, result, error, sourceResult }: { status: BootstrapUiStatus; result: BootstrapResult | null; error: string; sourceResult: SimulationResult | null }) {
  if (status === 'idle') return <EmptyState icon={<Activity size={30} />} title="尚未运行自助法" text="选择当前真实仿真序列并配置有放回重采样后开始运行。" />;
  if (status === 'running') return <div className="bootstrap-state" role="status" aria-live="polite"><Activity size={30} /><h3>Bootstrap 运行中</h3><p>正在从当前结果序列执行有放回重采样；完成前不显示图形或统计量。</p></div>;
  const diagnostic = result && sourceResult ? bootstrapResultDiagnostic(result, sourceResult) : error || 'Bootstrap 未返回结果。';
  if (status === 'failed' || !result || !sourceResult || diagnostic) return <div className="bootstrap-result-gate" role="alert"><div className="notice notice--danger"><Info size={16} /><span><strong>Bootstrap 结果不可用</strong><small>{error || diagnostic}</small></span></div><p>失败、未完成或谱系不完整的运行不会生成图形或统计量。</p></div>;
  const statisticLabel = result.configuration.statistic === 'percentile' ? `${(result.configuration.percentile! * 100).toLocaleString('zh-CN')}% 百分位数` : bootstrapStatisticLabels[result.configuration.statistic];
  return <div className="bootstrap-results" data-testid="bootstrap-result" data-evidence-provenance="product-derived" data-bootstrap-run-id={result.bootstrapRunId} data-source-run-id={result.sourceRunId} data-source-kind={result.source.kind} data-source-id={result.source.id} data-source-trial-index-status="provided" data-source-trial-index-count={result.source.trialIndexes.length} data-model-hash={result.modelHash} data-result-version={result.resultVersion} data-source-result-version={result.sourceResultVersion} data-engine-version={result.engineVersion} data-source-seed={result.sourceRunConfiguration.seed} data-source-requested-trials={result.sourceRunConfiguration.requestedTrials} data-source-completed-trials={result.sourceCompletedTrials} data-bootstrap-seed={result.configuration.seed} data-requested-resamples={result.configuration.requestedResamples} data-sample-size={result.configuration.sampleSize} data-confidence-level={result.configuration.confidenceLevel} data-statistic={result.configuration.statistic} data-statistic-unit={result.source.unit ?? ''} data-completed-resamples={result.completedResamples} data-failed-resamples={result.failedResamples}><div className="section-heading"><div><span className="eyebrow">真实 Bootstrap 结果</span><h3>{result.source.name} · {statisticLabel}</h3></div><ResultBadge label="自主重采样结果" /></div><section className="result-lineage bootstrap-lineage" aria-label="Bootstrap 运行谱系"><div className="result-lineage__heading"><strong>Bootstrap 运行谱系</strong><span>{result.resultVersion}</span></div><dl><div><dt>Bootstrap 运行标识</dt><dd title={result.bootstrapRunId}>{result.bootstrapRunId}</dd></div><div><dt>来源运行标识</dt><dd title={result.sourceRunId}>{result.sourceRunId}</dd></div><div><dt>来源序列</dt><dd>{result.source.kind === 'forecast' ? '预测' : '假设'} {result.source.id} · {result.source.trialIndexes.length.toLocaleString('zh-CN')} 个全局试验索引</dd></div><div><dt>模型哈希</dt><dd title={result.modelHash}>{result.modelHash}</dd></div><div><dt>引擎版本</dt><dd>{result.engineVersion}</dd></div><div><dt>来源结果版本</dt><dd>{result.sourceResultVersion}</dd></div><div><dt>生成时间</dt><dd title={result.createdAt}>{result.createdAt}</dd></div><div><dt>完成 / 请求 / 失败</dt><dd>{result.completedResamples.toLocaleString('zh-CN')} / {result.configuration.requestedResamples.toLocaleString('zh-CN')} / {result.failedResamples.toLocaleString('zh-CN')}</dd></div><div><dt>置信水平</dt><dd>{(result.configuration.confidenceLevel * 100).toFixed(1)}%</dd></div></dl></section><BootstrapHistogram result={result} /><dl className="bootstrap-summary"><dt>观测统计量</dt><dd>{formatResultNumber(result.observedStatistic)}</dd><dt>Bootstrap 均值</dt><dd>{formatResultNumber(result.bootstrapMean)}</dd><dt>偏差</dt><dd>{formatResultNumber(result.bias)}</dd><dt>标准误</dt><dd>{formatResultNumber(result.standardError)}</dd><dt>百分位法置信区间</dt><dd>[{formatResultNumber(result.confidenceInterval.lower)}, {formatResultNumber(result.confidenceInterval.upper)}]</dd><dt>重采样次数</dt><dd>{result.completedResamples.toLocaleString('zh-CN')} / {result.configuration.requestedResamples.toLocaleString('zh-CN')}</dd><dt>每次样本量</dt><dd>{result.configuration.sampleSize.toLocaleString('zh-CN')}</dd><dt>统计量单位</dt><dd>{result.source.unit ?? '来源未提供'}</dd><dt>随机种子</dt><dd>{result.configuration.seed.toLocaleString('zh-CN')}</dd></dl><div className="notice notice--neutral"><Info size={16} /><span>当前结果为产品自主有放回重采样证据；未采集 Oracle Bootstrap RNG、统计口径或图形黄金，不声明 Oracle 一致。</span></div></div>;
}

function BootstrapPanel({ result, assumptions, forecasts, initialResult, onResult, executionMode, taskApi, modelKey, serverModelVersion }: { result: SimulationResult | null; assumptions: ModelObject[]; forecasts: ModelObject[]; initialResult: BootstrapResult | null; onResult: (result: BootstrapResult | null) => void; executionMode: ExecutionMode; taskApi: TaskApiClient; modelKey: string; serverModelVersion: string }) {
  const [sourceKind, setSourceKind] = useState<BootstrapSourceKind>('forecast');
  const [sourceId, setSourceId] = useState(forecasts[0]?.id ?? '');
  const [resamples, setResamples] = useState('200');
  const [sampleSize, setSampleSize] = useState('');
  const [seed, setSeed] = useState('999');
  const [statistic, setStatistic] = useState<BootstrapStatistic>('mean');
  const [percentile, setPercentile] = useState('50');
  const [confidenceLevel, setConfidenceLevel] = useState('95');
  const [status, setStatus] = useState<BootstrapUiStatus>('idle');
  const [bootstrapResult, setBootstrapResult] = useState<BootstrapResult | null>(null);
  const [error, setError] = useState('');
  const [serverTask, setServerTask] = useState<SimulationTask | null>(null);
  const runToken = useRef(0);
  const watchAbortRef = useRef<AbortController | null>(null);
  const activeTaskRef = useRef<SimulationTask | null>(null);
  const sourceServerTask = result ? adoptedServerSimulationTasks.get(result) ?? null : null;
  const sourceContextKey = `${executionMode}|${result?.runId ?? ''}|${result?.modelHash ?? ''}|${sourceServerTask?.id ?? ''}|${modelKey}`;
  const previousSourceContextKeyRef = useRef(sourceContextKey);
  const sourceContextInvalidatedRef = useRef(false);
  const variables = sourceKind === 'forecast' ? forecasts : assumptions;
  const sourceSeries = sourceKind === 'forecast' ? result?.forecasts[sourceId] : result?.assumptions[sourceId];
  const sourceAudit = result ? inspectTrialIndexMapping(sourceSeries, result.completedTrials) : inspectTrialIndexMapping(undefined, 0);
  const sourceDiagnostic = !result
    ? '请先完成一次无错误且谱系完整的仿真运行。'
    : !hasCompleteSimulationLineage(result)
      ? '当前仿真结果缺少完整且一致的运行谱系。'
      : result.calculationErrors !== 0
        ? `当前仿真包含 ${result.calculationErrors.toLocaleString('zh-CN')} 个计算错误。`
        : result.completedTrials !== result.requestedTrials
          ? `当前仿真仅完成 ${result.completedTrials.toLocaleString('zh-CN')} / ${result.requestedTrials.toLocaleString('zh-CN')} 次试验。`
          : !sourceSeries || sourceSeries.values.length < 2 || sourceSeries.values.length !== result.completedTrials || sourceSeries.values.some((value) => !Number.isFinite(value))
            ? '当前来源序列不是与完成试验数一致的有限数值序列。'
            : sourceAudit.status !== 'provided'
              ? sourceAudit.detail
              : undefined;
  const sourceValid = !sourceDiagnostic;
  const resampleCount = Number(resamples);
  const sampleCount = sampleSize.trim() ? Number(sampleSize) : sourceSeries?.values.length ?? 0;
  const seedValue = Number(seed);
  const percentileValue = Number(percentile);
  const confidenceValue = Number(confidenceLevel);
  const serverSourceDiagnostic = executionMode === 'server' && (!sourceServerTask || sourceServerTask.status !== 'succeeded')
    ? '正式服务端 Bootstrap 只能绑定当前已采用的成功普通服务端仿真任务；当前结果来自离线、导入或缺少服务端任务身份。'
    : undefined;
  const configDiagnostic = serverSourceDiagnostic ?? (sourceDiagnostic
    ? `当前来源序列不可用于自助法：${sourceDiagnostic}`
      : !Number.isSafeInteger(resampleCount) || resampleCount < 2 || resampleCount > 100_000
        ? '重采样次数必须是 2 到 100,000 之间的整数。'
        : !Number.isSafeInteger(sampleCount) || sampleCount < (statistic === 'standard-deviation' ? 2 : 1) || sampleCount > (sourceSeries?.values.length ?? 0)
          ? `每次样本量必须是 ${statistic === 'standard-deviation' ? '2' : '1'} 到 ${(sourceSeries?.values.length ?? 0).toLocaleString('zh-CN')} 之间的整数。`
          : !Number.isSafeInteger(resampleCount * sampleCount) || resampleCount * sampleCount > 5_000_000
            ? '重采样次数与样本量的乘积不能超过 5,000,000。'
            : !Number.isSafeInteger(seedValue)
              ? '随机种子必须是安全整数。'
              : statistic === 'percentile' && (!Number.isFinite(percentileValue) || percentileValue < 0 || percentileValue > 100)
                ? '百分位必须是 0 到 100 之间的有限数值。'
                : !Number.isFinite(confidenceValue) || confidenceValue <= 0 || confidenceValue >= 100
                  ? '置信水平必须是 0 到 100 之间的有限数值（不含端点）。'
                  : undefined);
  const invalidate = () => {
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: 'Bootstrap 配置或来源已变化。' }).catch(() => undefined);
    activeTaskRef.current = null;
    setServerTask(null);
    setStatus('idle'); setBootstrapResult(null); setError(''); onResult(null);
  };
  useEffect(() => {
    if (previousSourceContextKeyRef.current === sourceContextKey) return;
    previousSourceContextKeyRef.current = sourceContextKey;
    sourceContextInvalidatedRef.current = true;
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: 'Bootstrap 来源仿真已变化。' }).catch(() => undefined);
    activeTaskRef.current = null;
    setServerTask(null);
    setStatus('idle');
    setBootstrapResult(null);
    setError('');
    onResult(null);
  }, [sourceContextKey, onResult, taskApi]);
  useEffect(() => {
    if (!initialResult) return;
    if (sourceContextInvalidatedRef.current) {
      sourceContextInvalidatedRef.current = false;
      return;
    }
    if (!result) {
      onResult(null);
      setBootstrapResult(null);
      setError('Bootstrap 快照缺少来源仿真结果。');
      setStatus('failed');
      return;
    }
    const diagnostic = bootstrapResultDiagnostic(initialResult, result);
    if (diagnostic) {
      onResult(null);
      setBootstrapResult(null);
      setError(diagnostic);
      setStatus('failed');
      return;
    }
    setBootstrapResult(structuredClone(initialResult));
    setError('');
    setStatus('completed');
  }, [initialResult, result, onResult]);
  useEffect(() => () => {
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: 'Bootstrap 界面已关闭。' }).catch(() => undefined);
  }, [taskApi]);
  const changeSourceKind = (kind: BootstrapSourceKind) => {
    const nextVariables = kind === 'forecast' ? forecasts : assumptions;
    setSourceKind(kind);
    setSourceId(nextVariables[0]?.id ?? '');
    setSampleSize('');
    invalidate();
  };
  const adoptServerBootstrapTask = async (task: SimulationTask, configuration: { sourceKind: BootstrapSourceKind; sourceId: string; resamples: number; sampleSize: number; seed: number; statistic: BootstrapStatistic; percentile?: number; confidenceLevel: number }, token: number) => {
    activeTaskRef.current = task;
    setServerTask(task);
    const controller = new AbortController();
    watchAbortRef.current?.abort();
    watchAbortRef.current = controller;
    try {
      const watched = await taskApi.watchTask(task.id, {
        signal: controller.signal,
        onTask: (nextTask) => {
          if (token !== runToken.current) return;
          activeTaskRef.current = nextTask;
          setServerTask(nextTask);
        },
      });
      if (token !== runToken.current) return;
      activeTaskRef.current = watched.task;
      setServerTask(watched.task);
      if (watched.task.status === 'cancelled') {
        setError('正式服务端 Bootstrap 任务已取消；不采用部分结果。');
        setStatus('failed');
        return;
      }
      if (watched.task.status === 'failed') {
        setError(watched.task.error?.message ?? '正式服务端 Bootstrap 任务执行失败。');
        setStatus('failed');
        return;
      }
      if (watched.task.status !== 'succeeded') throw new Error('服务端 Bootstrap 任务未进入成功终态。');
      const record = await taskApi.getBootstrapResult(watched.task.id);
      if (token !== runToken.current || !result || !sourceServerTask) return;
      const next = record.result;
      const expectedPercentile = configuration.statistic === 'percentile' ? configuration.percentile : undefined;
      const lineageDiagnostic = record.taskId !== watched.task.id
        || record.model.id !== watched.task.model.id
        || record.model.version !== watched.task.model.version
        || watched.task.model.version !== serverModelVersion
        || sourceServerTask.id === watched.task.id
        ? '服务端 Bootstrap 结果的任务、来源任务或模型版本谱系不一致。'
        : next.sourceRunId !== result.runId
          || next.configuration.requestedResamples !== configuration.resamples
          || next.configuration.sampleSize !== configuration.sampleSize
          || next.configuration.seed !== configuration.seed
          || next.configuration.statistic !== configuration.statistic
          || next.configuration.percentile !== expectedPercentile
          || next.configuration.confidenceLevel !== configuration.confidenceLevel
          || next.source.kind !== configuration.sourceKind
          || next.source.id !== configuration.sourceId
          || next.completedResamples !== watched.task.completedTrials
          || next.configuration.requestedResamples !== watched.task.requestedTrials
          || next.failedResamples !== watched.task.errorCount
          ? '服务端 Bootstrap 结果与来源、提交配置或任务计数不一致。'
          : undefined;
      const diagnostic = lineageDiagnostic ?? bootstrapResultDiagnostic(next, result);
      setBootstrapResult(diagnostic ? null : structuredClone(next));
      onResult(diagnostic ? null : structuredClone(next));
      setError(diagnostic ?? '');
      setStatus(diagnostic ? 'failed' : 'completed');
    } catch (runError) {
      if (token !== runToken.current || controller.signal.aborted) return;
      setBootstrapResult(null);
      onResult(null);
      setError(runError instanceof Error ? runError.message : '服务端 Bootstrap 任务失败。');
      setStatus('failed');
    } finally {
      if (watchAbortRef.current === controller) watchAbortRef.current = null;
    }
  };
  const run = () => {
    if (!result || configDiagnostic || status === 'running') return;
    const token = ++runToken.current;
    setStatus('running');
    setBootstrapResult(null);
    onResult(null);
    setError('');
    setServerTask(null);
    const configuration = { sourceKind, sourceId, resamples: resampleCount, sampleSize: sampleCount, seed: seedValue, statistic, ...(statistic === 'percentile' ? { percentile: percentileValue / 100 } : {}), confidenceLevel: confidenceValue / 100 };
    if (executionMode === 'server') {
      if (!sourceServerTask) {
        setError('正式服务端 Bootstrap 缺少已采用的来源服务端任务。');
        setStatus('failed');
        return;
      }
      void taskApi.createBootstrapTask({
        project: sourceServerTask.project,
        model: sourceServerTask.model,
        sourceTaskId: sourceServerTask.id,
        sourceKind,
        sourceId,
        requestedResamples: resampleCount,
        sampleSize: sampleCount,
        seed: seedValue,
        statistic,
        ...(statistic === 'percentile' ? { percentile: percentileValue / 100 } : {}),
        confidenceLevel: confidenceValue / 100,
        metadata: { kind: 'cbw-open-model-bootstrap', modelHash: modelKey },
      }).then((task) => {
        if (token !== runToken.current) {
          if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: 'Bootstrap 任务已被新的上下文取代。' }).catch(() => undefined);
          return;
        }
        void adoptServerBootstrapTask(task, configuration, token);
      }).catch((runError) => {
        if (token !== runToken.current) return;
        setError(runError instanceof Error ? runError.message : '服务端 Bootstrap 任务提交失败。');
        setStatus('failed');
      });
      return;
    }
    window.setTimeout(() => {
      if (token !== runToken.current) return;
      try {
        const next = runBootstrap(result, { sourceKind, sourceSeriesId: sourceId, resamples: resampleCount, sampleSize: sampleCount, seed: seedValue, statistic, ...(statistic === 'percentile' ? { percentile: percentileValue / 100 } : {}), confidenceLevel: confidenceValue / 100 });
        if (token !== runToken.current) return;
        const diagnostic = bootstrapResultDiagnostic(next, result);
        setBootstrapResult(next);
        onResult(diagnostic ? null : next);
        setError(diagnostic ?? '');
        setStatus(diagnostic ? 'failed' : 'completed');
      } catch (runError) {
        if (token !== runToken.current) return;
        setBootstrapResult(null);
        onResult(null);
        setError(runError instanceof Error ? runError.message : 'Bootstrap 运行失败。');
        setStatus('failed');
      }
    }, 0);
  };
  const cancelServerBootstrap = () => {
    const task = activeTaskRef.current;
    if (!task || !['queued', 'running', 'paused'].includes(task.status)) return;
    runToken.current += 1;
    watchAbortRef.current?.abort();
    void taskApi.cancelTask(task.id, { reason: '用户取消正式服务端 Bootstrap 任务。' }).then((cancelled) => {
      if (activeTaskRef.current?.id !== cancelled.id) return;
      activeTaskRef.current = cancelled;
      setServerTask(cancelled);
      setBootstrapResult(null);
      onResult(null);
      setError('正式服务端 Bootstrap 任务已取消；不采用部分结果。');
      setStatus('failed');
    }).catch((cancelError) => setError(cancelError instanceof Error ? cancelError.message : '取消正式服务端 Bootstrap 任务失败。'));
  };
  const retryServerBootstrap = () => {
    const previous = activeTaskRef.current;
    if (!previous || !['failed', 'cancelled'].includes(previous.status)) return;
    const token = ++runToken.current;
    const configuration = { sourceKind, sourceId, resamples: resampleCount, sampleSize: sampleCount, seed: seedValue, statistic, ...(statistic === 'percentile' ? { percentile: percentileValue / 100 } : {}), confidenceLevel: confidenceValue / 100 };
    setStatus('running'); setBootstrapResult(null); setError(''); onResult(null);
    void taskApi.retryTask(previous.id).then((task) => {
      if (token !== runToken.current) return;
      void adoptServerBootstrapTask(task, configuration, token);
    }).catch((retryError) => {
      if (token !== runToken.current) return;
      setError(retryError instanceof Error ? retryError.message : '服务端 Bootstrap 任务重试失败。');
      setStatus('failed');
    });
  };
  if (executionMode === 'server' && status === 'running') {
    const completed = serverTask?.completedTrials ?? 0;
    const requested = serverTask?.requestedTrials ?? resampleCount;
    const progress = requested > 0 ? Math.min(100, Math.max(0, completed / requested * 100)) : 0;
    return <div className="bootstrap-panel bootstrap-panel--server-task" role="status" aria-live="polite" data-execution-mode="server" data-task-source="formal-server-task" data-task-id={serverTask?.id ?? ''} data-source-task-id={sourceServerTask?.id ?? ''} data-task-status={serverTask?.status ?? 'preparing'} data-completed-resamples={completed} data-requested-resamples={requested} data-progress-percent={progress}><div className="section-heading"><div><span className="eyebrow">正式服务端 Bootstrap</span><h3>{serverTask ? serverTaskStatusLabels[serverTask.status] : '正在提交任务'}</h3></div><span className="module-status">{progress.toFixed(1)}%</span></div><div className="notice notice--info"><Activity size={16} /><span>{serverTask ? `任务 ${serverTask.id} 已完成 ${completed.toLocaleString('zh-CN')} / ${requested.toLocaleString('zh-CN')} 次重采样；成功前不显示图形或统计量。` : '正在绑定当前已采用的普通服务端仿真任务并提交 Bootstrap；不会上传离线结果或回退到浏览器计算。'}</span></div><progress value={completed} max={Math.max(1, requested)} aria-label="Bootstrap 服务端任务进度" /><div className="tool-actions"><Button onClick={cancelServerBootstrap} disabled={!serverTask || !['queued', 'running', 'paused'].includes(serverTask.status)}>取消 Bootstrap</Button></div></div>;
  }
  if (executionMode === 'server' && status === 'failed' && serverTask && ['failed', 'cancelled'].includes(serverTask.status)) {
    return <div className="bootstrap-panel bootstrap-panel--server-task" data-execution-mode="server" data-task-source="formal-server-task" data-task-id={serverTask.id} data-source-task-id={sourceServerTask?.id ?? ''} data-task-status={serverTask.status} data-completed-resamples={serverTask.completedTrials} data-requested-resamples={serverTask.requestedTrials}><div className="notice notice--danger" role="alert"><Info size={16} /><span><strong>{serverTask.status === 'cancelled' ? '正式服务端 Bootstrap 已取消' : '正式服务端 Bootstrap 失败'}</strong><small>{error || serverTask.error?.message || '未采用任何结果。'}</small></span></div><p>取消、失败或不完整任务不会展示、保存或导出部分 Bootstrap 结果。</p><div className="tool-actions"><Button variant="primary" onClick={retryServerBootstrap}>重试服务端任务</Button></div></div>;
  }
  return <div className="bootstrap-panel"><div className="section-heading"><div><span className="eyebrow">自助法</span><h3>当前仿真序列有放回重采样</h3></div><span className={cx('module-status', status === 'completed' && 'is-complete')}>{status === 'running' ? '运行中' : status === 'completed' ? '结果可用' : status === 'failed' ? '运行失败' : sourceValid ? '可执行' : '来源不可用'}</span></div><p className="detail-copy">从当前无错误仿真结果中重复有放回抽样，估计所选统计量的分布、偏差、标准误与百分位法置信区间。</p><SessionResultNotice moduleName="自助法" /><div className="bootstrap-layout"><section className="bootstrap-config"><div className="form-grid form-grid--2"><Field label="来源类型"><select value={sourceKind} onChange={(event) => changeSourceKind(event.target.value as BootstrapSourceKind)}><option value="forecast">预测</option><option value="assumption">假设</option></select></Field><Field label="来源序列"><select value={sourceId} onChange={(event) => { setSourceId(event.target.value); setSampleSize(''); invalidate(); }}>{variables.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="重采样次数"><input type="number" min="2" max="100000" step="1" value={resamples} onChange={(event) => { setResamples(event.target.value); invalidate(); }} /></Field><Field label="每次样本量" hint={`留空使用来源序列的 ${sourceSeries?.values.length ?? 0} 个值`}><input type="number" min="1" step="1" placeholder={String(sourceSeries?.values.length ?? '')} value={sampleSize} onChange={(event) => { setSampleSize(event.target.value); invalidate(); }} /></Field><Field label="随机种子"><input type="number" step="1" value={seed} onChange={(event) => { setSeed(event.target.value); invalidate(); }} /></Field><Field label="统计量"><select value={statistic} onChange={(event) => { setStatistic(event.target.value as BootstrapStatistic); invalidate(); }}>{Object.entries(bootstrapStatisticLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>{statistic === 'percentile' && <Field label="百分位（%）"><input type="number" min="0" max="100" value={percentile} onChange={(event) => { setPercentile(event.target.value); invalidate(); }} /></Field>}<Field label="置信水平（%）"><input type="number" min="0" max="100" value={confidenceLevel} onChange={(event) => { setConfidenceLevel(event.target.value); invalidate(); }} /></Field></div><TrialIndexAuditNotice audit={sourceAudit} /><div className="notice notice--neutral" role="note"><Info size={16} /><span>公开用户指南的重采样默认值为 200 次。{statistic === 'percentile' ? '分析百分位数时建议至少使用 1,000 次重采样、每次至少 1,000 个试验值；此建议不自动改变当前配置。' : ''}</span></div>{configDiagnostic ? <div className="notice notice--warning" role="alert"><Info size={16} /><span>{configDiagnostic}</span></div> : <div className="notice notice--info"><Info size={16} /><span>将从 {sourceSeries!.values.length.toLocaleString('zh-CN')} 个真实试验值中执行 {resampleCount.toLocaleString('zh-CN')} 次重采样，每次样本量 {sampleCount.toLocaleString('zh-CN')}。</span></div>}<div className="tool-actions"><Button variant="primary" disabled={Boolean(configDiagnostic) || status === 'running'} onClick={run}>{status === 'running' ? <><Activity size={14} /> 运行中</> : <><Play size={14} /> 运行自助法</>}</Button></div></section><section className="bootstrap-result"><BootstrapResultPanel status={status} result={bootstrapResult} error={error} sourceResult={result} /></section></div></div>;
}

type DataAnalysisUiStatus = 'idle' | 'running' | 'completed' | 'failed';

function defaultAnalysisRange(sheet: string, selectedAddress: string, sheetCells: SheetCellMap) {
  const parsed = parseCellRange(`${sheet}!${selectedAddress}:${selectedAddress}`);
  if (!parsed) return `${sheet}!A1:A2`;
  const cells = sheetCells[sheet] ?? {};
  const populated = new Set(Object.entries(cells).filter(([, cell]) => cell.formula || cell.value !== '').map(([address]) => address.toUpperCase()));
  const selected = selectedAddress.toUpperCase();
  if (!populated.has(selected)) return `${sheet}!${selected}:${selected}`;
  const pending = [selected];
  const visited = new Set<string>();
  let minimumColumn = parsed.startColumn;
  let maximumColumn = parsed.endColumn;
  let minimumRow = parsed.startRow;
  let maximumRow = parsed.endRow;
  while (pending.length) {
    const address = pending.pop()!;
    if (visited.has(address)) continue;
    visited.add(address);
    const cell = parseCellRange(`${sheet}!${address}:${address}`);
    if (!cell) continue;
    minimumColumn = Math.min(minimumColumn, cell.startColumn);
    maximumColumn = Math.max(maximumColumn, cell.endColumn);
    minimumRow = Math.min(minimumRow, cell.startRow);
    maximumRow = Math.max(maximumRow, cell.endRow);
    const neighbors = [[cell.startColumn - 1, cell.startRow], [cell.startColumn + 1, cell.startRow], [cell.startColumn, cell.startRow - 1], [cell.startColumn, cell.startRow + 1]];
    for (const [column, row] of neighbors) {
      if (column < 1 || column > 16_384 || row < 1 || row > 1_048_576) continue;
      const neighbor = `${excelColumnName(column)}${row}`;
      if (populated.has(neighbor) && !visited.has(neighbor)) pending.push(neighbor);
    }
  }
  return `${sheet}!${excelColumnName(minimumColumn)}${minimumRow}:${excelColumnName(maximumColumn)}${maximumRow}`;
}

function analysisAttributes(result: DataAnalysisResult) {
  return {
    'data-evidence-provenance': 'product-derived',
    'data-analysis-run-id': result.analysisRunId,
    'data-source-hash': result.sourceHash,
    'data-workbook-id': result.sourceWorkbookId,
    'data-workbook-name': result.sourceWorkbookName,
    'data-sheet': result.sheet,
    'data-range': result.range,
    'data-result-version': result.resultVersion,
    'data-engine-version': result.engineVersion,
    'data-has-header': String(result.configuration.hasHeader),
    'data-bin-count': result.configuration.binCount,
    'data-iqr-multiplier': result.configuration.outlierFenceMultiplier,
    'data-row-count': result.configuration.rowCount,
    'data-column-count': result.configuration.columnCount,
    'data-analyzed-cell-count': result.configuration.rowCount * result.configuration.columnCount,
    'data-numeric-column-count': result.columns.length,
    'data-randomness': result.randomness,
    'data-created-at': result.createdAt,
  };
}

function createDataAnalysisDataset(workbookId: string, workbookName: string, table: NonNullable<ReturnType<typeof extractAnalysisRangeTable>>, hasHeader: boolean): DataAnalysisDataset {
  return {
    sourceWorkbookId: workbookId,
    sourceWorkbookName: workbookName,
    sheet: table.sheet,
    range: table.range,
    hasHeader,
    rowNumbers: table.rowNumbers,
    columns: table.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })),
  };
}

function dataAnalysisDatasetFromCells(workbookId: string, workbookName: string, sheetCells: SheetCellMap, range: string, hasHeader: boolean) {
  try {
    const table = extractAnalysisRangeTable(sheetCells, range, hasHeader);
    return table ? createDataAnalysisDataset(workbookId, workbookName, table, hasHeader) : undefined;
  } catch {
    return undefined;
  }
}

function dataAnalysisDatasetForResult(workbookId: string, workbookName: string, sheetCells: SheetCellMap, result: DataAnalysisResult | null | undefined) {
  if (!result || typeof result.range !== 'string' || !result.configuration || typeof result.configuration.hasHeader !== 'boolean') return undefined;
  return dataAnalysisDatasetFromCells(workbookId, workbookName, sheetCells, result.range, result.configuration.hasHeader);
}

function dataAnalysisResultDiagnostic(result: DataAnalysisResult, dataset: DataAnalysisDataset | undefined) {
  if (!result || typeof result !== 'object') return '数据分析结果结构无效。';
  if (result.resultVersion !== 'data-analysis-1.0.0') return '旧快照或未知版本不含当前可核验的数据分析合同，不能展示图形或统计表。';
  if (typeof result.analysisRunId !== 'string' || !/^run-[0-9a-f]{16}-[0-9a-z]{4,}-data$/i.test(result.analysisRunId) || typeof result.sourceHash !== 'string' || !/^fnv1a64:[0-9a-f]{16}$/i.test(result.sourceHash) || result.engineVersion !== '0.2.0' || result.randomness !== 'none' || typeof result.createdAt !== 'string' || Number.isNaN(Date.parse(result.createdAt))) return '数据分析结果谱系、版本或无随机性声明无效。';
  if (!dataset) return '当前工作簿区域无法重新提取，数据分析结果已失效。';
  const deterministicIssues = auditDataAnalysisDeterministicPayload(result, dataset);
  if (deterministicIssues.length) return `数据分析结果未通过当前区域确定性重算：${deterministicIssues.join('；')}`;
  return undefined;
}

function DataAnalysisHistogram({ result, columnId }: { result: DataAnalysisResult; columnId: string }) {
  const column = result.columns.find((item) => item.id === columnId) ?? result.columns[0]!;
  const maximum = Math.max(1, ...column.histogram.map((bin) => bin.count));
  const barWidth = 490 / column.histogram.length;
  return <svg className="data-analysis-chart" viewBox="0 0 570 240" role="img" aria-label="数据分析直方图" {...analysisAttributes(result)} data-column-id={column.id} data-column-row-count={column.rowCount} data-valid-count={column.validCount} data-missing-count={column.missingCount} data-non-numeric-count={column.nonNumericCount} data-non-finite-count={column.nonFiniteCount} data-rendered-bin-count={column.histogram.length}><title>{column.name} 的产品自主有限数值频数分布</title><path className="chart-gridline" d="M54 38 H545 M54 88 H545 M54 138 H545 M54 188 H545" /><path className="chart-axis" d="M54 25 V188 H548" />{column.histogram.map((bin, index) => { const height = bin.count / maximum * 140; return <rect className="chart-bar" key={`${bin.minimum}-${index}`} x={57 + index * barWidth} y={188 - height} width={Math.max(1, barWidth - 2)} height={height} data-bin-count={bin.count} />; })}<text x="48" y="31" textAnchor="end">{maximum.toLocaleString('zh-CN')}</text><text x="48" y="191" textAnchor="end">0</text><text x="55" y="211">{formatResultNumber(column.histogram[0]?.minimum)}</text><text x="544" y="211" textAnchor="end">{formatResultNumber(column.histogram[column.histogram.length - 1]?.maximum)}</text><text className="axis-title" x="285" y="229">{column.name} · 有效数值频数（{column.validCount.toLocaleString('zh-CN')} / {column.rowCount.toLocaleString('zh-CN')}）</text></svg>;
}

function DataAnalysisResultPanel({ status, result, error, selectedColumnId, onSelectColumn }: { status: DataAnalysisUiStatus; result: DataAnalysisResult | null; error: string; selectedColumnId: string; onSelectColumn: (id: string) => void }) {
  if (status === 'idle') return <EmptyState icon={<BarChart3 size={30} />} title="尚未运行数据分析" text="配置真实工作表连续区域后开始分析；运行前不显示图形或统计量。" />;
  if (status === 'running') return <div className="data-analysis-state" role="status" aria-live="polite"><Activity size={30} /><h3>数据分析运行中</h3><p>正在读取当前工作表区域并计算确定性统计；完成前不显示图形或统计量。</p></div>;
  if (status === 'failed' || !result) return <div className="data-analysis-result-gate" role="alert"><div className="notice notice--danger"><Info size={16} /><span><strong>数据分析结果不可用</strong><small>{error || '分析未返回结果。'}</small></span></div><p>空结果、失败或谱系不完整时不会渲染图形和统计表。</p></div>;
  const column = result.columns.find((item) => item.id === selectedColumnId) ?? result.columns[0]!;
  const attributes = analysisAttributes(result);
  const displayRange = result.range.split('!').pop() ?? result.range;
  return <div className="data-analysis-results" data-testid="data-analysis-result" {...attributes}><div className="section-heading"><div><span className="eyebrow">确定性数据分析结果</span><h3>{result.sheet} · {displayRange}</h3></div><ResultBadge label="自主分析结果" /></div><section className="result-lineage data-analysis-lineage" aria-label="数据分析来源与谱系" {...attributes}><div className="result-lineage__heading"><strong>来源与无随机性谱系</strong><span>{result.resultVersion}</span></div><dl><div><dt>分析运行标识</dt><dd title={result.analysisRunId}>{result.analysisRunId}</dd></div><div><dt>来源哈希</dt><dd title={result.sourceHash}>{result.sourceHash}</dd></div><div><dt>工作簿</dt><dd>{result.sourceWorkbookName}</dd></div><div><dt>工作表 / 区域</dt><dd title={result.range}>{result.sheet}!{displayRange}</dd></div><div><dt>引擎版本</dt><dd>{result.engineVersion}</dd></div><div><dt>结果版本</dt><dd>{result.resultVersion}</dd></div><div><dt>生成时间</dt><dd title={result.createdAt}>{result.createdAt}</dd></div><div><dt>随机性</dt><dd>无</dd></div><div><dt>数据行 / 原始列</dt><dd>{result.configuration.rowCount} / {result.configuration.columnCount}</dd></div><div><dt>有限数值列 / 原始列</dt><dd>{result.columns.length} / {result.configuration.columnCount}</dd></div><div><dt>箱数 / IQR 倍数</dt><dd>{result.configuration.binCount} / {result.configuration.outlierFenceMultiplier}</dd></div></dl></section><div className="data-analysis-table-wrap"><table className="statistics-table" aria-label="数据分析列质量" {...attributes}><thead><tr><th>列</th><th>区域</th><th>有效</th><th>缺失</th><th>非数值</th><th>非有限</th><th>唯一值</th><th>异常值</th></tr></thead><tbody>{result.columns.map((item) => <tr key={item.id} data-column-id={item.id} data-column-row-count={item.rowCount} data-valid-count={item.validCount} data-missing-count={item.missingCount} data-non-numeric-count={item.nonNumericCount} data-non-finite-count={item.nonFiniteCount}><th scope="row">{item.name}</th><td>{item.address}</td><td>{item.validCount}</td><td>{item.missingCount}</td><td>{item.nonNumericCount}</td><td>{item.nonFiniteCount}</td><td>{item.uniqueCount}</td><td>{item.outliers.count}</td></tr>)}</tbody></table></div><Field label="直方图列"><select value={column.id} onChange={(event) => onSelectColumn(event.target.value)}>{result.columns.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.validCount} 个有效值</option>)}</select></Field><DataAnalysisHistogram result={result} columnId={column.id} /><div className="data-analysis-table-wrap"><table className="statistics-table" aria-label="数据分析描述统计" {...attributes} data-column-id={column.id} data-valid-count={column.validCount} data-column-row-count={column.rowCount}><tbody><tr><th scope="row">有效数</th><td>{column.statistics.count}</td><th scope="row">均值</th><td>{formatResultNumber(column.statistics.mean)}</td></tr><tr><th scope="row">中位数</th><td>{formatResultNumber(column.statistics.median)}</td><th scope="row">样本标准差</th><td>{formatResultNumber(column.statistics.standardDeviation)}</td></tr><tr><th scope="row">方差</th><td>{formatResultNumber(column.statistics.variance)}</td><th scope="row">变异系数</th><td>{formatResultNumber(column.statistics.coefficientOfVariation)}</td></tr><tr><th scope="row">均值标准误</th><td>{formatResultNumber(column.statistics.meanStandardError)}</td><th scope="row">极差</th><td>{formatResultNumber(column.statistics.range)}</td></tr><tr><th scope="row">最小值</th><td>{formatResultNumber(column.statistics.minimum)}</td><th scope="row">最大值</th><td>{formatResultNumber(column.statistics.maximum)}</td></tr><tr><th scope="row">偏度</th><td>{formatResultNumber(column.statistics.skewness)}</td><th scope="row">峰度</th><td>{formatResultNumber(column.statistics.kurtosis)}</td></tr><tr><th scope="row">P10</th><td>{formatResultNumber(column.statistics.percentiles.p10)}</td><th scope="row">P25</th><td>{formatResultNumber(column.statistics.percentiles.p25)}</td></tr><tr><th scope="row">P50</th><td>{formatResultNumber(column.statistics.percentiles.p50)}</td><th scope="row">P75</th><td>{formatResultNumber(column.statistics.percentiles.p75)}</td></tr><tr><th scope="row">P90</th><td>{formatResultNumber(column.statistics.percentiles.p90)}</td><th scope="row">IQR 异常值数</th><td>{column.outliers.count}</td></tr><tr><th scope="row">IQR 下界</th><td>{formatResultNumber(column.outliers.lowerFence)}</td><th scope="row">IQR 上界</th><td>{formatResultNumber(column.outliers.upperFence)}</td></tr></tbody></table></div><div className="data-analysis-table-wrap"><table className="statistics-table" aria-label="数据分析成对相关" {...attributes}><thead><tr><th>左列</th><th>右列</th><th>同时有效样本</th><th>Pearson</th><th>Spearman</th><th>诊断</th></tr></thead><tbody>{result.correlations.length ? result.correlations.map((item) => <tr key={`${item.leftId}-${item.rightId}`} data-left-column-id={item.leftId} data-right-column-id={item.rightId} data-pair-count={item.pairCount} data-source-row-count={result.configuration.rowCount}><th scope="row">{item.leftName}</th><th scope="row">{item.rightName}</th><td>{item.pairCount} / {result.configuration.rowCount}</td><td>{item.pearson === null ? '不可用' : formatResultNumber(item.pearson)}</td><td>{item.spearman === null ? '不可用' : formatResultNumber(item.spearman)}</td><td>{item.diagnostic ?? '可计算'}</td></tr>) : <tr><td colSpan={6}>有效数值列少于两列，没有可计算的成对相关。</td></tr>}</tbody></table></div><div className="notice notice--neutral"><Info size={16} /><span>{result.diagnostics.join('；')}</span></div></div>;
}

function DataAnalysisPanel({ workbookId, workbookName, activeSheet, selectedAddress, sheetCells, initialResult, onResult, executionMode, taskApi, modelKey, serverModelVersion, onCreateServerTask }: { workbookId: string; workbookName: string; activeSheet: string; selectedAddress: string; sheetCells: SheetCellMap; initialResult: DataAnalysisResult | null; onResult: (result: DataAnalysisResult | null) => void; executionMode: ExecutionMode; taskApi: TaskApiClient; modelKey: string; serverModelVersion: string; onCreateServerTask: (input: Omit<Parameters<TaskApiClient['createDataAnalysisTask']>[0], 'project' | 'model'>) => Promise<SimulationTask> }) {
  const proposedRange = useMemo(() => defaultAnalysisRange(activeSheet, selectedAddress, sheetCells), [activeSheet, selectedAddress, sheetCells]);
  const [range, setRange] = useState(proposedRange);
  const [hasHeader, setHasHeader] = useState(true);
  const [binCount, setBinCount] = useState('18');
  const [iqrMultiplier, setIqrMultiplier] = useState('1.5');
  const [status, setStatus] = useState<DataAnalysisUiStatus>('idle');
  const [result, setResult] = useState<DataAnalysisResult | null>(null);
  const [error, setError] = useState('');
  const [serverTask, setServerTask] = useState<SimulationTask | null>(null);
  const [selectedColumnId, setSelectedColumnId] = useState('');
  const runToken = useRef(0);
  const watchAbortRef = useRef<AbortController | null>(null);
  const activeTaskRef = useRef<SimulationTask | null>(null);
  const extracted = useMemo(() => {
    try { return { table: extractAnalysisRangeTable(sheetCells, range, hasHeader), error: '' }; }
    catch (rangeError) { return { table: null, error: rangeError instanceof Error ? rangeError.message : '无法读取数据分析区域。' }; }
  }, [sheetCells, range, hasHeader]);
  const dataset = useMemo(() => extracted.table ? createDataAnalysisDataset(workbookId, workbookName, extracted.table, hasHeader) : undefined, [extracted.table, workbookId, workbookName, hasHeader]);
  const sourceHash = useMemo(() => {
    if (!dataset) return '';
    try { return dataAnalysisSourceHash(dataset); }
    catch { return ''; }
  }, [dataset]);
  const sourceContextRef = useRef({ executionMode, modelKey, workbookId, workbookName, activeSheet, proposedRange, sheetCells });
  const sourceContextInvalidatedRef = useRef(false);
  const parsed = parseCellRange(range);
  const bins = Number(binCount);
  const multiplier = Number(iqrMultiplier);
  const finiteColumns = extracted.table?.columns.filter((column) => column.values.some((value) => typeof value === 'number' && Number.isFinite(value))).length ?? 0;
  const configDiagnostic = extracted.error || !parsed
    ? extracted.error || '请输入“工作表!A1:B20”格式的连续区域。'
    : parsed.sheet !== activeSheet
      ? '数据分析区域必须位于当前工作表。'
      : !extracted.table
        ? hasHeader ? '区域必须包含标题行和至少一行数据。' : '区域必须包含至少一行数据。'
        : extracted.table.columns.length > 128
          ? '数据分析区域不能超过 128 列。'
          : finiteColumns === 0
            ? '数据分析区域中没有包含有限数值的列。'
            : !Number.isSafeInteger(bins) || bins < 1 || bins > 200
              ? '箱数必须是 1 到 200 之间的整数。'
              : !Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 100
                ? 'IQR 倍数必须是大于 0 且不超过 100 的有限数值。'
                : '';
  const invalidate = () => {
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '数据分析配置已变化。' }).catch(() => undefined);
    activeTaskRef.current = null;
    setServerTask(null);
    setStatus('idle'); setResult(null); setError(''); setSelectedColumnId(''); onResult(null);
  };
  useEffect(() => {
    if (!initialResult) return;
    if (sourceContextInvalidatedRef.current) {
      sourceContextInvalidatedRef.current = false;
      return;
    }
    const dataset = dataAnalysisDatasetForResult(workbookId, workbookName, sheetCells, initialResult);
    const diagnostic = dataAnalysisResultDiagnostic(initialResult, dataset);
    if (diagnostic) {
      onResult(null);
      setResult(null);
      setError(diagnostic);
      setStatus('failed');
      return;
    }
    setRange(initialResult.range);
    setHasHeader(initialResult.configuration.hasHeader);
    setBinCount(String(initialResult.configuration.binCount));
    setIqrMultiplier(String(initialResult.configuration.outlierFenceMultiplier));
    setResult(structuredClone(initialResult));
    setSelectedColumnId(initialResult.columns[0]?.id ?? '');
    setError('');
    setStatus('completed');
  }, [initialResult, onResult]);
  useEffect(() => {
    const previous = sourceContextRef.current;
    if (previous.executionMode === executionMode && previous.modelKey === modelKey && previous.workbookId === workbookId && previous.workbookName === workbookName && previous.activeSheet === activeSheet && previous.proposedRange === proposedRange && previous.sheetCells === sheetCells) return;
    sourceContextRef.current = { executionMode, modelKey, workbookId, workbookName, activeSheet, proposedRange, sheetCells };
    sourceContextInvalidatedRef.current = true;
    const hadCurrentResult = Boolean(result || initialResult);
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '数据分析来源或执行模式已变化。' }).catch(() => undefined);
    activeTaskRef.current = null;
    setServerTask(null);
    setRange(proposedRange);
    setResult(null);
    setSelectedColumnId('');
    onResult(null);
    setError(hadCurrentResult ? '当前工作簿、工作表或区域内容已变化；旧数据分析结果已失效，请重新运行。' : '');
    setStatus(hadCurrentResult ? 'failed' : 'idle');
  }, [executionMode, modelKey, workbookId, workbookName, activeSheet, proposedRange, sheetCells, result, initialResult, onResult, taskApi]);
  useEffect(() => () => {
    runToken.current += 1;
    watchAbortRef.current?.abort();
    const activeTask = activeTaskRef.current;
    if (activeTask && ['queued', 'running', 'paused'].includes(activeTask.status)) void taskApi.cancelTask(activeTask.id, { reason: '数据分析界面已关闭。' }).catch(() => undefined);
  }, [taskApi]);
  const adoptServerDataAnalysisTask = async (task: SimulationTask, submittedDataset: DataAnalysisDataset, submittedSourceHash: string, submittedBins: number, submittedMultiplier: number, token: number) => {
    activeTaskRef.current = task;
    setServerTask(task);
    const controller = new AbortController();
    watchAbortRef.current?.abort();
    watchAbortRef.current = controller;
    try {
      const watched = await taskApi.watchTask(task.id, {
        signal: controller.signal,
        onTask: (nextTask) => {
          if (token !== runToken.current) return;
          activeTaskRef.current = nextTask;
          setServerTask(nextTask);
        },
      });
      if (token !== runToken.current) return;
      activeTaskRef.current = watched.task;
      setServerTask(watched.task);
      if (watched.task.status === 'cancelled') {
        setError('正式服务端数据分析任务已取消；不采用部分结果。');
        setStatus('failed');
        return;
      }
      if (watched.task.status === 'failed') {
        setError(watched.task.error?.message ?? '正式服务端数据分析任务执行失败。');
        setStatus('failed');
        return;
      }
      if (watched.task.status !== 'succeeded') throw new Error('服务端数据分析任务未进入成功终态。');
      const record = await taskApi.getDataAnalysisResult(watched.task.id);
      if (token !== runToken.current) return;
      const next = record.result;
      const lineageDiagnostic = record.taskId !== watched.task.id
        || record.model.id !== watched.task.model.id
        || record.model.version !== watched.task.model.version
        || watched.task.model.version !== serverModelVersion
        || watched.task.randomSeed !== 0
        || watched.task.requestedTrials !== 1
        || watched.task.completedTrials !== 1
        || watched.task.errorCount !== 0
        ? '服务端数据分析结果的任务、模型版本或完成计数谱系不一致。'
        : next.sourceWorkbookId !== submittedDataset.sourceWorkbookId
          || next.sourceWorkbookName !== submittedDataset.sourceWorkbookName
          || next.sheet !== submittedDataset.sheet
          || next.range !== submittedDataset.range
          || next.sourceHash !== submittedSourceHash
          || next.configuration.hasHeader !== submittedDataset.hasHeader
          || next.configuration.binCount !== submittedBins
          || next.configuration.outlierFenceMultiplier !== submittedMultiplier
          || next.randomness !== 'none'
          ? '服务端数据分析结果与提交的来源区域、哈希或配置不一致。'
          : undefined;
      // This local recomputation is a fail-closed result audit only; the
      // production analysis itself has already completed on the server.
      const diagnostic = lineageDiagnostic ?? dataAnalysisResultDiagnostic(next, submittedDataset);
      setResult(diagnostic ? null : structuredClone(next));
      onResult(diagnostic ? null : structuredClone(next));
      setSelectedColumnId(diagnostic ? '' : next.columns[0]?.id ?? '');
      setError(diagnostic ?? '');
      setStatus(diagnostic ? 'failed' : 'completed');
    } catch (runError) {
      if (token !== runToken.current || controller.signal.aborted) return;
      setResult(null); onResult(null);
      setError(runError instanceof Error ? runError.message : '服务端数据分析任务失败。');
      setStatus('failed');
    } finally {
      if (watchAbortRef.current === controller) watchAbortRef.current = null;
    }
  };
  const run = () => {
    if (!extracted.table || !dataset || !sourceHash || configDiagnostic || status === 'running') return;
    const token = ++runToken.current;
    setStatus('running');
    setResult(null);
    setError('');
    setServerTask(null);
    if (executionMode === 'server') {
      void onCreateServerTask({
        sourceWorkbookId: workbookId,
        sourceWorkbookName: workbookName,
        sheet: dataset.sheet,
        range: dataset.range,
        sourceHash,
        hasHeader,
        binCount: bins,
        outlierFenceMultiplier: multiplier,
        metadata: { kind: 'cbw-open-model-data-analysis', modelHash: modelKey },
      }).then((task) => {
        if (token !== runToken.current) {
          if (['queued', 'running', 'paused'].includes(task.status)) void taskApi.cancelTask(task.id, { reason: '数据分析任务已被新的上下文取代。' }).catch(() => undefined);
          return;
        }
        void adoptServerDataAnalysisTask(task, dataset, sourceHash, bins, multiplier, token);
      }).catch((runError) => {
        if (token !== runToken.current) return;
        setError(runError instanceof Error ? runError.message : '服务端数据分析任务提交失败。');
        setStatus('failed');
      });
      return;
    }
    window.setTimeout(() => {
      if (token !== runToken.current) return;
      try {
        const next = analyzeData(dataset, { binCount: bins, outlierFenceMultiplier: multiplier });
        if (token !== runToken.current) return;
        const diagnostic = dataAnalysisResultDiagnostic(next, dataset);
        setResult(diagnostic ? null : next);
        onResult(diagnostic ? null : next);
        setSelectedColumnId(diagnostic ? '' : next.columns[0]?.id ?? '');
        setError(diagnostic ?? '');
        setStatus(diagnostic ? 'failed' : 'completed');
      } catch (runError) {
        if (token !== runToken.current) return;
        setResult(null);
        onResult(null);
        setError(runError instanceof Error ? runError.message : '数据分析失败。');
        setStatus('failed');
      }
    }, 0);
  };
  const cancelServerDataAnalysis = () => {
    const task = activeTaskRef.current;
    if (!task || !['queued', 'running', 'paused'].includes(task.status)) return;
    runToken.current += 1;
    watchAbortRef.current?.abort();
    void taskApi.cancelTask(task.id, { reason: '用户取消正式服务端数据分析任务。' }).then((cancelled) => {
      if (activeTaskRef.current?.id !== cancelled.id) return;
      activeTaskRef.current = cancelled;
      setServerTask(cancelled);
      setResult(null); onResult(null);
      setError('正式服务端数据分析任务已取消；不采用部分结果。');
      setStatus('failed');
    }).catch((cancelError) => {
      if (activeTaskRef.current?.id !== task.id) return;
      activeTaskRef.current = null;
      setServerTask(null);
      setResult(null); onResult(null);
      setError(cancelError instanceof Error ? cancelError.message : '取消正式服务端数据分析任务失败。');
      setStatus('failed');
    });
  };
  const retryServerDataAnalysis = () => {
    const previous = activeTaskRef.current;
    if (!previous || !dataset || !sourceHash || !['failed', 'cancelled'].includes(previous.status)) return;
    const token = ++runToken.current;
    setStatus('running'); setResult(null); setError(''); onResult(null);
    void taskApi.retryTask(previous.id).then((task) => {
      if (token !== runToken.current) return;
      void adoptServerDataAnalysisTask(task, dataset, sourceHash, bins, multiplier, token);
    }).catch((retryError) => {
      if (token !== runToken.current) return;
      setError(retryError instanceof Error ? retryError.message : '服务端数据分析任务重试失败。');
      setStatus('failed');
    });
  };
  if (executionMode === 'server' && status === 'running') {
    const completed = serverTask?.completedTrials ?? 0;
    const requested = serverTask?.requestedTrials ?? 1;
    const progress = requested > 0 ? Math.min(100, Math.max(0, completed / requested * 100)) : 0;
    return <div className="data-analysis-panel data-analysis-panel--server-task" role="status" aria-live="polite" data-execution-mode="server" data-task-source="formal-server-task" data-task-id={serverTask?.id ?? ''} data-task-status={serverTask?.status ?? 'preparing'} data-completed-units={completed} data-requested-units={requested} data-progress-percent={progress} data-source-hash={sourceHash}><div className="section-heading"><div><span className="eyebrow">正式服务端数据分析</span><h3>{serverTask ? serverTaskStatusLabels[serverTask.status] : '正在准备版本化模型'}</h3></div><span className="module-status">{progress.toFixed(1)}%</span></div><div className="notice notice--info"><Activity size={16} /><span>{serverTask ? `任务 ${serverTask.id} 已完成 ${completed.toLocaleString('zh-CN')} / ${requested.toLocaleString('zh-CN')} 个分析单元；成功前不显示图表或统计量。` : '正在提交当前版本化工作簿区域；正式模式不会调用浏览器本地数据分析或 Oracle 运行时。'}</span></div><progress value={completed} max={Math.max(1, requested)} aria-label="数据分析服务端任务进度" /><div className="tool-actions"><Button onClick={cancelServerDataAnalysis} disabled={!serverTask || !['queued', 'running', 'paused'].includes(serverTask.status)}>取消数据分析</Button></div></div>;
  }
  if (executionMode === 'server' && status === 'failed' && serverTask && ['failed', 'cancelled'].includes(serverTask.status)) {
    return <div className="data-analysis-panel data-analysis-panel--server-task" data-execution-mode="server" data-task-source="formal-server-task" data-task-id={serverTask.id} data-task-status={serverTask.status} data-completed-units={serverTask.completedTrials} data-requested-units={serverTask.requestedTrials} data-source-hash={sourceHash}><div className="notice notice--danger" role="alert"><Info size={16} /><span><strong>{serverTask.status === 'cancelled' ? '正式服务端数据分析已取消' : '正式服务端数据分析失败'}</strong><small>{error || serverTask.error?.message || '未采用任何结果。'}</small></span></div><p>取消、失败或不完整任务不会展示、保存或导出部分数据分析结果。</p><div className="tool-actions"><Button variant="primary" onClick={retryServerDataAnalysis}>重试服务端任务</Button></div></div>;
  }
  return <div className="data-analysis-panel"><div className="section-heading"><div><span className="eyebrow">ANA-009 数据分析</span><h3>真实工作表区域统计与质量分析</h3></div><span className={cx('module-status', status === 'completed' && 'is-complete')}>{status === 'running' ? '运行中' : status === 'completed' ? '结果可用' : status === 'failed' ? '运行失败' : configDiagnostic ? '配置待修正' : '可执行'}</span></div><p className="detail-copy">按工作表原始行号保留缺失值与文本位置，避免各列独立压缩后产生错误的成对相关。</p><SessionResultNotice moduleName="数据分析" /><div className="data-analysis-layout"><section className="data-analysis-config" aria-label="数据分析配置"><Field label="连续区域" error={configDiagnostic || undefined} hint={extracted.table ? `${extracted.table.rowNumbers.length} 行 × ${extracted.table.columns.length} 列；${finiteColumns} 列含有限数值` : '例如：Sheet1!A1:D100'}><input value={range} onChange={(event) => { setRange(event.target.value); invalidate(); }} /></Field><label className="check-row"><input type="checkbox" checked={hasHeader} onChange={(event) => { setHasHeader(event.target.checked); invalidate(); }} /> 首行包含标题</label><div className="form-grid form-grid--2"><Field label="直方图箱数"><input type="number" min="1" max="200" step="1" value={binCount} onChange={(event) => { setBinCount(event.target.value); invalidate(); }} /></Field><Field label="IQR 异常值倍数"><input type="number" min="0" max="100" step="0.1" value={iqrMultiplier} onChange={(event) => { setIqrMultiplier(event.target.value); invalidate(); }} /></Field></div>{configDiagnostic ? <div className="notice notice--warning"><Info size={16} /><span>{configDiagnostic}</span></div> : <div className="notice notice--info"><Info size={16} /><span>将分析 {extracted.table!.range} 的真实单元格；该过程不使用随机数。</span></div>}<div className="tool-actions"><Button variant="primary" disabled={Boolean(configDiagnostic) || status === 'running'} onClick={run}>{status === 'running' ? <><Activity size={14} /> 运行中</> : <><Play size={14} /> 运行数据分析</>}</Button></div></section><section className="data-analysis-result"><DataAnalysisResultPanel status={status} result={result} error={error} selectedColumnId={selectedColumnId} onSelectColumn={setSelectedColumnId} /></section></div></div>;
}

function ToolsGallery({ selection, setSelection, onBack, onRunFit, onRunDecisionTable, onRunScenario, onRunTornado, onRunTwoDimensional, twoDimensionalExecutionMode, twoDimensionalTaskApi, onCreateTwoDimensionalTask, onCreateDataAnalysisTask, assumptions, forecasts, workbookId, twoDimensionalModelKey, serverModelVersion, workbookName, activeSheet, selectedAddress, sheetCells, hasResults, simulationResult, canRunDecisionTable, bootstrapResult, onBootstrapResult, dataAnalysisResult, onDataAnalysisResult, twoDimensionalResult, onTwoDimensionalResult }: { selection: string; setSelection: (value: string) => void; onBack: () => void; onRunFit: () => void; onRunDecisionTable: () => void; onRunScenario: () => void; onRunTornado: () => void; onRunTwoDimensional: (options: TwoDimensionalSimulationOptions) => TwoDimensionalSimulationResult; twoDimensionalExecutionMode: ExecutionMode; twoDimensionalTaskApi: TaskApiClient; onCreateTwoDimensionalTask: (options: TwoDimensionalSimulationOptions) => Promise<SimulationTask>; onCreateDataAnalysisTask: (input: Omit<Parameters<TaskApiClient['createDataAnalysisTask']>[0], 'project' | 'model'>) => Promise<SimulationTask>; assumptions: ModelObject[]; forecasts: ModelObject[]; workbookId: string; twoDimensionalModelKey: string; serverModelVersion: string; workbookName: string; activeSheet: string; selectedAddress: string; sheetCells: SheetCellMap; hasResults: boolean; simulationResult: SimulationResult | null; canRunDecisionTable: boolean; bootstrapResult: BootstrapResult | null; onBootstrapResult: (result: BootstrapResult | null) => void; dataAnalysisResult: DataAnalysisResult | null; onDataAnalysisResult: (result: DataAnalysisResult | null) => void; twoDimensionalResult: TwoDimensionalSimulationResult | null; onTwoDimensionalResult: (result: TwoDimensionalSimulationResult | null) => void }) {
  const tools = ['Batch Fit', 'Bootstrap', 'Decision Table', 'Two-Dimensional Simulation', 'Scenario Analysis', 'Tornado', 'Data Analysis', 'EPM'];
  const descriptions: Record<string, string> = { 'Batch Fit': '读取当前工作表区域，估计候选概率分布参数并按 K-S 统计量排序。', Bootstrap: '通过重复重采样评估统计量稳定性。', 'Decision Table': '枚举决策变量组合并比较预测结果。', 'Scenario Analysis': '筛选满足目标条件的试验场景。', Tornado: '展示关键输入对目标结果的影响排序。', 'Data Analysis': '执行描述统计与数据质量分析。', EPM: '企业绩效管理系统连接适配。' };
  const fitAvailable = selection === 'Batch Fit';
  const decisionTableAvailable = selection === 'Decision Table' && canRunDecisionTable;
   const scenarioAvailable = selection === 'Scenario Analysis' && hasResults;
  const tornadoAvailable = selection === 'Tornado' && Boolean(simulationResult && !tornadoSourceDiagnostic(simulationResult));
  const available = fitAvailable || decisionTableAvailable || scenarioAvailable || tornadoAvailable;
  const needsResults = selection === 'Scenario Analysis' || selection === 'Tornado';
  const navigation = <aside>{tools.map((tool) => <button key={tool} className={selection === tool ? 'is-active' : ''} onClick={() => setSelection(tool)}><Calculator size={17} />{toolLabels[tool]}</button>)}</aside>;
  if (selection === 'Bootstrap') return <div className="tools-layout tools-layout--bootstrap">{navigation}<section><BootstrapPanel result={simulationResult} assumptions={assumptions} forecasts={forecasts} initialResult={bootstrapResult} onResult={onBootstrapResult} executionMode={twoDimensionalExecutionMode} taskApi={twoDimensionalTaskApi} modelKey={twoDimensionalModelKey} serverModelVersion={serverModelVersion} /><div className="tool-actions tools-back"><Button onClick={onBack}>返回工作区</Button></div></section></div>;
  if (selection === 'Data Analysis') return <div className="tools-layout tools-layout--data-analysis">{navigation}<section><DataAnalysisPanel workbookId={workbookId} workbookName={workbookName} activeSheet={activeSheet} selectedAddress={selectedAddress} sheetCells={sheetCells} initialResult={dataAnalysisResult} onResult={onDataAnalysisResult} executionMode={twoDimensionalExecutionMode} taskApi={twoDimensionalTaskApi} modelKey={twoDimensionalModelKey} serverModelVersion={serverModelVersion} onCreateServerTask={onCreateDataAnalysisTask} /><div className="tool-actions tools-back"><Button onClick={onBack}>返回工作区</Button></div></section></div>;
  if (selection === 'Two-Dimensional Simulation') return <div className="tools-layout tools-layout--two-dimensional">{navigation}<section><TwoDimensionalSimulationPanel assumptions={assumptions} forecasts={forecasts} modelKey={twoDimensionalModelKey} serverModelVersion={serverModelVersion} executionMode={twoDimensionalExecutionMode} taskApi={twoDimensionalTaskApi} onCreateTask={onCreateTwoDimensionalTask} onRun={onRunTwoDimensional} initialResult={twoDimensionalResult} onResult={onTwoDimensionalResult} /><div className="tool-actions tools-back"><Button onClick={onBack}>返回工作区</Button></div></section></div>;
  return <div className="tools-layout">{navigation}<section><span className="module-status">{available ? '计算能力可用' : needsResults ? '需要计算结果' : selection === 'Decision Table' ? '需要决策变量和预测' : '当前功能未启用'}</span><h3>{toolLabels[selection]}</h3><p>{descriptions[selection]}</p><div className="tool-wireframe"><div><span>输入来源</span><code>{needsResults ? (hasResults ? '当前仿真试验序列' : '尚无计算结果') : selection === 'Decision Table' ? '当前工作簿决策变量和预测' : selection === 'EPM' ? '连接配置' : '当前工作簿选区'}</code></div><div><span>{fitAvailable ? '拟合方法' : decisionTableAvailable ? '分析方法' : scenarioAvailable ? '分析方法' : tornadoAvailable ? '分析方法' : '计算能力'}</span><code>{fitAvailable ? '参数估计 + K-S 排序' : decisionTableAvailable ? '离散组合 + 逐组重算' : scenarioAvailable ? '条件筛选 + 统计汇总' : tornadoAvailable ? '低/高分位影响排序' : '未接入真实计算能力'}</code></div><div><span>{available ? '结果状态' : '可用状态'}</span><code>{available ? '真实数据驱动' : '入口已禁用'}</code></div></div><div className="notice notice--info"><Info size={16} /><span>{fitAvailable ? '拟合结果来自当前模型中的数值，并可将排名第一的分布参数保存到假设。' : decisionTableAvailable ? '决策表结果来自当前工作簿 evaluator 的逐组合计算。' : scenarioAvailable ? '分析结果来自当前运行的实际试验序列，不读取历史缓存。' : tornadoAvailable ? '分析结果来自当前假设和目标预测的真实试验序列。' : '该功能尚未接入真实计算能力，当前配置不会生成结果。'}</span></div><div className="tool-actions"><Button onClick={onBack}>返回工作区</Button>{fitAvailable && <Button variant="primary" onClick={onRunFit}>开始拟合</Button>}{selection === 'Decision Table' && <Button variant="primary" disabled={!canRunDecisionTable} onClick={onRunDecisionTable}>{canRunDecisionTable ? '配置决策表' : '先定义变量'}</Button>}{selection === 'Scenario Analysis' && <Button variant="primary" disabled={!scenarioAvailable} onClick={onRunScenario}>{scenarioAvailable ? '配置情景' : '先完成计算'}</Button>}{selection === 'Tornado' && <Button variant="primary" disabled={!tornadoAvailable} onClick={onRunTornado}>{tornadoAvailable ? '配置龙卷风图' : '先完成计算'}</Button>}{!available && !needsResults && selection !== 'Decision Table' && <Button variant="primary" disabled>暂不可用</Button>}</div></section></div>;
}

function HelpContent() {
  const [tab, setTab] = useState('About');
  return <div className="help-layout"><aside>{['About', 'Quick reference', 'Keyboard', 'License'].map((item) => <button className={tab === item ? 'is-active' : ''} key={item} onClick={() => setTab(item)}>{item === 'About' ? <Info size={16} /> : item === 'Keyboard' ? <Grid2X2 size={16} /> : <BookOpen size={16} />}{helpTabLabels[item]}</button>)}</aside><section>{tab === 'About' && <><div className="about-brand"><span><Sparkles size={26} /></span><div><h3>水晶球网页版</h3><p>版本 0.2 · 风险分析与决策平台</p></div></div><div className="notice notice--info"><Info size={16} /><span>采用自主计算内核与开放模型格式，不依赖第三方商业计算服务。</span></div><dl className="about-list"><dt>运行环境</dt><dd>浏览器计算工作台</dd><dt>计算内核</dt><dd>PCG 随机序列、蒙特卡洛抽样、统计分析</dd><dt>开放模型</dt><dd>.cbw.json 1.4.0 / 1.5.0 / 1.6.0 / 1.7.0 / 1.8.0 / 1.9.0 / 1.10.0</dd><dt>结果追溯</dt><dd>记录随机种子、试验次数和引擎版本</dd></dl></>}{tab === 'Quick reference' && <div className="help-articles"><article><Sparkles size={18} /><div><h4>定义</h4><p>选择单元格后配置假设、决策变量或预测。</p></div></article><article><Play size={18} /><div><h4>运行</h4><p>使用固定随机种子启动可复现的蒙特卡洛计算。</p></div></article><article><BarChart3 size={18} /><div><h4>分析</h4><p>查看计算生成的分布、统计量、敏感性和散点关系。</p></div></article></div>}{tab === 'Keyboard' && <div className="shortcut-table"><div><kbd>方向键</kbd><span>移动当前单元格</span></div><div><kbd>回车键</kbd><span>应用公式栏或地址</span></div><div><kbd>制表键</kbd><span>在控件之间移动</span></div><div><kbd>退出键</kbd><span>关闭当前窗口</span></div></div>}{tab === 'License' && <div className="form-stack"><h3>技术与许可边界</h3><p className="detail-copy">产品使用自绘样式、自主算法和宽松许可证开源组件。Oracle 文件兼容能力仅用于只读互操作导入，不复制或分发 Oracle 程序代码。</p><div className="notice notice--neutral"><Info size={16} /><span>公开发布前执行商标、兼容性、依赖许可证和测试数据审查。</span></div></div>}</section></div>;
}

export default App;
