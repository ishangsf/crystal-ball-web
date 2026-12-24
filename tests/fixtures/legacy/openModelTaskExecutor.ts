import { analyzeRiskGrid } from '../../../src/engine/riskGrid';
import { bindRiskGrid } from '../../../src/platform/riskGridContract';
import { toWorkbookModel } from '../../../src/model/openWorkbook';
import { correlationFromPairs } from '../../../src/engine/samplingPlan';
import { advanceSimulation, createSimulationRun, snapshotSimulation, ENGINE_VERSION } from '../../../src/engine/simulation';
import { advanceTwoDimensionalRun, createTwoDimensionalRun, snapshotTwoDimensionalRun } from '../../../src/engine/twoDimensional';
import { runBootstrapIncremental, type BootstrapOptions } from '../../../src/engine/bootstrap';
import { analyzeTornadoAsync, TORNADO_RESULT_VERSION, type TornadoAnalysisOptions } from '../../../src/engine/tornado';
import { hashModelDocument, hashRuntimeModel, SIMULATION_RESULT_VERSION } from '../../../src/engine/lineage';
import { analyzeOptimizationAsync, type OptimizationResult } from '../../../src/engine/optimization';
import { createSimulationRunId } from '../../../src/engine/lineage';
import { analyzeDecisionTableAsync, DECISION_TABLE_ENGINE_VERSION, DECISION_TABLE_RESULT_VERSION, type DecisionTableEvaluator, type DecisionTableRunResult } from '../../../src/engine/decisionTable';
import { buildDistributionFittingSeries, DISTRIBUTION_FITTING_ENGINE_VERSION, DISTRIBUTION_FITTING_RESULT_VERSION, distributionFittingSourceHash, fitDistributionsBatchAsync, type DistributionFittingResult } from '../../../src/engine/fitting';
import { analyzeData, DATA_ANALYSIS_RESULT_VERSION, type DataAnalysisDataset } from '../../../src/engine/dataAnalysis';
import type { PercentileDirection, RuntimeCorrelationDefinition, SamplingMethod } from '../../../src/engine/types';
import { parseOpenModelDocument, type OpenModelDocument } from '../../../src/model/openModel';
import { buildRuntimeModel } from '../../../src/model/runtimeModels';
import type { WorkbookModel } from '../../../src/types';
import { extractAnalysisRangeTable } from '../../../src/model/rangeData';
import { forecastMultipleLinearRegressionCooperatively, forecastTimeSeriesCooperatively, PREDICTOR_AUTO_WORK_UNITS, PredictorCancellationObserved, type PredictorCooperativeControl, type PredictorResult } from '../../../src/engine/timeSeries';
import { PlatformDomainError } from '../../../src/platform/errors';
import { parseTaskComputationMetadata, parseTaskSamplingMetadata, type PredictorTaskComputationMetadata, type TaskSamplingMetadata } from '../../../src/platform/httpContract';
import type { ModelPersistenceRecord } from '../../../src/platform/persistence';
import type { JsonObject, JsonValue } from '../../../src/platform/serialization';
import type { SimulationTask } from '../../../src/platform/task';
import type { TaskExecutionContext, TaskExecutionPort } from './taskWorkerService';
import { buildPredictorDefinitionFromDocument, createFormulaRuntime, createOptimizationEvaluator, TaskExecutionFailure } from '../../../src/platform/application/modelAudit';
import type { TaskServicePrincipal } from '../../../src/platform/application/taskService';
import { VersionApplicationService } from '../../../src/platform/application/versionService';
export { toWorkbookModel } from '../../../src/model/openWorkbook';

class PredictorLifecycleCallbackFailure extends Error {
  constructor(readonly cause: unknown) {
    super('Predictor 生命周期回调失败。');
    this.name = 'PredictorLifecycleCallbackFailure';
  }
}

/**
 * Executes only the open `.cbw.json` contract. Oracle private functions are
 * recognized and rejected before any trial is started; the executor never
 * attempts to call an Excel add-in or an external commercial service.
 */
export class OpenModelTaskExecutor implements TaskExecutionPort {
  constructor(
    private readonly versions: VersionApplicationService,
    private readonly principal: TaskServicePrincipal,
    private readonly options: OpenModelTaskExecutorOptions = {},
  ) {}

  async execute(context: TaskExecutionContext): Promise<void> {
    const originalContext = context;
    const deadline = performance.now() + (this.options.maxExecutionMs ?? 300_000);
    const checkDeadline = () => {
      if (performance.now() > deadline) throw new TaskExecutionFailure({ code: 'TASK_EXECUTION_BUDGET_EXCEEDED', message: '任务超过允许的运行时间。', retryable: false });
    };
    context = { ...context,
      isCancellationRequested: async () => { checkDeadline(); return originalContext.isCancellationRequested(); },
      heartbeat: async () => { checkDeadline(); return originalContext.heartbeat(); },
    };
    const modelRecord = await this.versions.getModelVersion(this.principal, context.task.model);
    if (!modelRecord) {
      throw new TaskExecutionFailure({
        code: 'MODEL_VERSION_NOT_FOUND',
        message: `任务引用的模型版本“${formatReference(context.task.model)}”不存在。`,
        retryable: false,
      });
    }

    const document = parseModelDocument(modelRecord);
    // Bind result lineage to the versioned platform model identity, rather
    // than trusting a legacy document's embedded metadata id.
    const workbook = toWorkbookModel(document, context.task.model.id);
    const computation = parseTaskComputationConfiguration(context.task);
    if (computation.kind === 'data-analysis') {
      if (computation.sourceWorkbookId !== context.task.model.id || computation.sourceWorkbookName !== document.metadata.name) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '数据分析来源工作簿必须与当前版本化模型一致。', retryable: false });
      }
      const table = extractAnalysisRangeTable(workbook.sheetCells ?? {}, computation.range, computation.hasHeader);
      if (!table || table.sheet !== computation.sheet) throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '数据分析来源工作表或区域无法从当前模型安全重建。', retryable: false });
      const dataset: DataAnalysisDataset = {
        sourceWorkbookId: context.task.model.id,
        sourceWorkbookName: document.metadata.name,
        sheet: table.sheet,
        range: table.range,
        hasHeader: computation.hasHeader,
        rowNumbers: table.rowNumbers,
        columns: table.columns.map((column) => ({ id: column.id, name: column.header, address: column.address, values: column.values })),
      };
      const result = analyzeData(dataset, { binCount: computation.binCount, outlierFenceMultiplier: computation.outlierFenceMultiplier });
      if (result.sourceHash !== computation.sourceHash || result.sheet !== computation.sheet || result.range !== computation.range) throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '数据分析来源区域或 sourceHash 与当前模型不一致。', retryable: false });
      await context.reportProgress({ completedTrials: 0, errorCount: 0 });
      if (await context.isCancellationRequested()) return;
      await context.reportProgress({ completedTrials: 1, errorCount: 0 });
      if (await context.isCancellationRequested()) return;
      if (result.resultVersion !== DATA_ANALYSIS_RESULT_VERSION) throw new TaskExecutionFailure({ code: 'MODEL_EXECUTION_FAILED', message: '数据分析结果版本无效。', retryable: false });
      await context.saveResult?.(result);
      return;
    }
    if (computation.kind === 'distribution-fitting') {
      if (computation.sourceWorkbookId !== context.task.model.id || computation.sourceWorkbookName !== document.metadata.name) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '分布拟合来源工作簿必须与当前版本化模型一致。', retryable: false });
      }
      // Keep both header axes in the raw table; the canonical fitting builder
      // removes the orientation-specific header exactly like the offline UI.
      const table = extractAnalysisRangeTable(workbook.sheetCells ?? {}, computation.range, false);
      if (!table || table.sheet !== computation.sheet || table.range !== computation.range) throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '分布拟合来源工作表或区域无法从当前模型安全重建。', retryable: false });
      let series;
      try {
        const sourceIdentity = { workbookId: context.task.model.id, workbookName: document.metadata.name, sheet: table.sheet, range: table.range, hasHeader: computation.hasHeader };
        series = buildDistributionFittingSeries(table, computation.orientation, sourceIdentity);
        const sourceHash = distributionFittingSourceHash({ ...sourceIdentity, orientation: computation.orientation }, series, table);
        if (sourceHash !== computation.sourceHash || series.length !== context.task.requestedTrials) throw new Error('分布拟合来源 hash 或序列数量与任务合同不一致。');
      } catch (error) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: error instanceof Error ? error.message : '分布拟合来源区域无效。', retryable: false });
      }
      const run = await fitDistributionsBatchAsync(series, computation.candidates, computation.excludeOutliers, computation.confidenceLevel, {
        binomialTrials: computation.binomialTrials,
        hypergeometric: computation.hypergeometric,
        yieldEvery: 1,
        shouldCancel: () => context.isCancellationRequested(),
        onProgress: async (progress) => {
          await context.heartbeat();
          await context.reportProgress({ completedTrials: progress.completedSeries, errorCount: 0 });
        },
      });
      if (run.cancelled) return;
      if (await context.isCancellationRequested()) return;
      const createdAt = new Date().toISOString();
      const source = {
        workbookId: context.task.model.id,
        workbookName: document.metadata.name,
        sheet: table.sheet,
        range: table.range,
        orientation: computation.orientation,
        hasHeader: computation.hasHeader,
        sourceHash: computation.sourceHash,
        seriesCount: series.length,
      } as const;
      const result: DistributionFittingResult = {
        resultVersion: DISTRIBUTION_FITTING_RESULT_VERSION,
        fittingRunId: `${createSimulationRunId(computation.sourceHash, createdAt, 0, series.length, 'distribution-fitting')}-fit`,
        modelId: context.task.model.id,
        modelVersion: context.task.model.version,
        source,
        configuration: { candidates: [...computation.candidates], excludeOutliers: computation.excludeOutliers, confidenceLevel: computation.confidenceLevel, ...(computation.binomialTrials === undefined ? {} : { binomialTrials: computation.binomialTrials }), ...(computation.hypergeometric === undefined ? {} : { hypergeometric: computation.hypergeometric }) },
        createdAt,
        engineVersion: DISTRIBUTION_FITTING_ENGINE_VERSION,
        randomness: 'none',
        completedSeries: run.results.length,
        totalSeries: series.length,
        calculationErrors: 0,
        series: run.results,
        diagnostics: ['当前结果为产品自主确定性分布拟合证据；未采集 Oracle 拟合口径或参数黄金，不声明 Oracle 一致。'],
      };
      await context.saveResult?.(result);
      return;
    }
    if (computation.kind === 'predictor') {
      let result: PredictorResult;
      const units = context.task.requestedTrials;
      const expectedUnits = computation.mode === 'time-series'
        ? (computation.specification!.method === 'auto' ? PREDICTOR_AUTO_WORK_UNITS : 1)
        : computation.predictorColumns!.length + 1;
      if (units !== expectedUnits) throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'Predictor 任务工作单元与配置不一致。', retryable: false });
      await context.reportProgress({ completedTrials: 0, errorCount: 0 });
      if (await context.isCancellationRequested()) return;
      try {
        result = await buildPredictorResultFromDocumentCooperatively(document, context.task.model.id, computation, {
          shouldCancel: async () => {
            try {
              return await context.isCancellationRequested();
            } catch (error) {
              throw new PredictorLifecycleCallbackFailure(error);
            }
          },
          onProgress: async ({ completedWorkUnits }) => {
            try {
              await context.heartbeat();
              await context.reportProgress({ completedTrials: completedWorkUnits, errorCount: 0 });
            } catch (error) {
              throw new PredictorLifecycleCallbackFailure(error);
            }
          },
        });
      } catch (error) {
        if (error instanceof PredictorCancellationObserved) throw error;
        if (error instanceof PredictorLifecycleCallbackFailure) {
          throw error.cause;
        }
        throw new TaskExecutionFailure({ code: 'PREDICTOR_INPUT_INVALID', message: error instanceof Error ? error.message : 'Predictor 来源或定义无效。', retryable: false });
      }
      if (computation.mode === 'time-series' && computation.specification!.method === 'auto'
        && (!Array.isArray((result as import('../../engine/timeSeries').TimeSeriesResult).methodComparisons) || (result as import('../../engine/timeSeries').TimeSeriesResult).methodComparisons!.length !== units)) {
        throw new TaskExecutionFailure({ code: 'PREDICTOR_COMPUTATION_FAILED', message: 'Predictor 自动候选计划依赖来源季节性，无法与冻结工作单元合同一致；任务已安全拒绝。', retryable: false });
      }
      if (await context.isCancellationRequested()) return;
      await context.saveResult?.(result);
      return;
    }
    const runtime = createFormulaRuntime(workbook, document);
    if (computation.kind === 'risk-grid') {
      const { config, build, inputHash } = bindRiskGrid(document, context.task.model.id, computation);
      if (await context.isCancellationRequested()) return;
      const controller = new AbortController();
      let reported = 0;
      const result = await analyzeRiskGrid(config, build, {
        signal: controller.signal,
        progress: async (completedTrials, total) => {
          if (await context.isCancellationRequested()) { controller.abort(); return; }
          if (completedTrials === total || completedTrials - reported >= Math.min(1024, this.options.batchSize ?? 512)) {
            await context.reportProgress({ completedTrials, errorCount: 0 });
            reported = completedTrials;
          } else await context.heartbeat();
        },
      });
      if (!result || await context.isCancellationRequested()) return;
      const createdAt = new Date().toISOString();
      const payload = {
        ...result, inputHash, model: context.task.model, taskId: context.task.id, createdAt, engineVersion: ENGINE_VERSION,
        runId: createSimulationRunId(inputHash, createdAt, config.seed, result.totalTrials, 'risk-grid'),
      };
      await context.saveResult?.({ ...payload, payloadHash: hashModelDocument(payload) });
      return;
    }
    if (computation.kind === 'decision-table') {
      const decisionObjects = document.model.objects.filter((item) => item.kind === 'decision');
      const variables = computation.definition.variables;
      if (variables.length !== decisionObjects.length || variables.some((variable, index) => {
        const decision = decisionObjects[index];
        return !decision || variable.id !== decision.id || variable.name !== decision.name;
      })) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '决策表变量必须完整、按模型顺序绑定当前版本中的决策对象。', retryable: false });
      }
      if (!runtime.forecasts.some((forecast) => forecast.id === computation.definition.targetForecastId)) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '决策表目标预测必须绑定当前版本模型中的预测对象。', retryable: false });
      }
      const modelHash = hashRuntimeModel(buildRuntimeModel(workbook, workbook.cells, document.model.assumptionDistributions));
      const evaluator: DecisionTableEvaluator = createDecisionTableEvaluator(workbook, document, decisionObjects);
      const run = await analyzeDecisionTableAsync(computation.definition, evaluator, {
        maximumCombinations: Math.min(computation.maximumCombinations, 10_000),
        yieldEvery: this.options.batchSize ?? 100,
        shouldCancel: context.isCancellationRequested,
        onProgress: async (progress) => {
          await context.heartbeat();
          await context.reportProgress({ completedTrials: progress.completedCombinations, errorCount: 0 });
        },
      });
      if (run.cancelled || !run.result) return;
      if (await context.isCancellationRequested()) return;
      const createdAt = new Date().toISOString();
      const result: DecisionTableRunResult = {
        ...run.result,
        resultVersion: DECISION_TABLE_RESULT_VERSION,
        runId: `${createSimulationRunId(modelHash, createdAt, 0, run.result.totalCombinations, 'decision-table')}-decision-table`,
        modelHash,
        sourceModelId: context.task.model.id,
        sourceModelVersion: context.task.model.version,
        createdAt,
        engineVersion: DECISION_TABLE_ENGINE_VERSION,
      };
      await context.saveResult?.(result);
      return;
    }
    if (computation.kind === 'optimization') {
      const modelHash = hashRuntimeModel(runtime);
      const definition = computation.definition;
      const definitionVariableIds = definition.variables.map((variable) => variable.id);
      const decisionObjects = document.model.objects.filter((item) => item.kind === 'decision');
      const decisionIds = new Set(decisionObjects.map((item) => item.id));
      const runtimeForecastIds = new Set(runtime.forecasts.map((forecast) => forecast.id));
      if (new Set(definitionVariableIds).size !== definitionVariableIds.length || definitionVariableIds.some((id) => !decisionIds.has(id))) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '优化决策变量必须绑定当前版本模型中的决策对象。', retryable: false });
      }
      const objectives = [definition.objective, ...(definition.objectives ?? [])];
      if (objectives.some((objective) => !runtimeForecastIds.has(objective.forecastId)) || definition.constraints.some((constraint) => !runtimeForecastIds.has(constraint.forecastId))) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '优化目标或约束必须绑定当前版本模型中的预测对象。', retryable: false });
      }
      let result: OptimizationResult;
      let cancellationRequested = false;
      try {
        const selectedDecisionObjects = decisionObjects.filter((item) => definitionVariableIds.includes(item.id));
        result = await analyzeOptimizationAsync(definition, createOptimizationEvaluator(workbook, document, selectedDecisionObjects), {
          algorithm: computation.algorithm,
          maximumEvaluations: computation.maximumEvaluations,
          yieldEvery: 1,
          lineage: { sourceModelId: context.task.model.id, sourceModelName: document.metadata.name, modelHash, engineVersion: document.runtime.engineVersion },
          shouldCancel: () => cancellationRequested,
          onAsyncProgress: async (progress) => {
            if (await context.isCancellationRequested()) {
              cancellationRequested = true;
              return;
            }
            await context.heartbeat();
            await context.reportProgress({ completedTrials: progress.evaluatedCount, errorCount: 0 });
          },
        });
      } catch (error) {
        if (cancellationRequested || await context.isCancellationRequested()) return;
        throw new TaskExecutionFailure({ code: 'MODEL_EXECUTION_FAILED', message: error instanceof Error ? `优化执行失败：${error.message}` : '优化执行失败。', retryable: false });
      }
      if (result.stopped || result.terminationReason === 'cancelled') return;
      if (await context.isCancellationRequested()) return;
      // Adaptive convergence may evaluate fewer points than its budget. The
      // task progress is a work-unit budget, while the result retains the
      // actual evaluatedCombinations count.
      const reported = result.configuration.algorithm === 'deterministic-adaptive' && result.evaluatedCombinations < context.task.requestedTrials
        ? context.task.requestedTrials
        : result.evaluatedCombinations;
      await context.reportProgress({ completedTrials: reported, errorCount: 0 });
      await context.saveResult?.(result);
      return;
    }
    if (computation.kind === 'tornado') {
      if (!context.getTask || !context.getResult) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '龙卷风服务端任务缺少只读来源结果访问端口。', retryable: false });
      }
      if (computation.sourceTaskId === context.task.id) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '龙卷风任务不能把自身作为来源任务。', retryable: false });
      }
      const sourceTask = await context.getTask(computation.sourceTaskId);
      const sourceRecord = await context.getResult(computation.sourceTaskId);
      if (!sourceTask || sourceTask.status !== 'succeeded' || sourceTask.completedTrials !== sourceTask.requestedTrials || sourceTask.errorCount !== 0) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '龙卷风来源任务必须是已成功完成且零错误的普通仿真。', retryable: false });
      }
      if (!sourceRecord || (sourceRecord.computationKind ?? 'simulation') !== 'simulation' || sourceRecord.taskId !== computation.sourceTaskId
        || sourceRecord.model.id !== sourceTask.model.id || sourceRecord.model.version !== sourceTask.model.version) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '龙卷风只能绑定同项目、同模型版本的普通仿真结果。', retryable: false });
      }
      const sourceSimulation = sourceRecord.result as import('../../engine/types').SimulationResult;
      const assumptionCount = Object.keys(sourceSimulation.assumptions ?? {}).length;
      if (sourceTask.project.id !== context.task.project.id || sourceTask.project.version !== context.task.project.version
        || sourceTask.model.id !== context.task.model.id || sourceTask.model.version !== context.task.model.version
        || sourceSimulation.resultVersion !== SIMULATION_RESULT_VERSION
        || sourceSimulation.modelId !== sourceTask.model.id
        || sourceSimulation.requestedTrials !== sourceTask.requestedTrials
        || sourceSimulation.completedTrials !== sourceTask.completedTrials
        || sourceSimulation.calculationErrors !== 0
        || context.task.requestedTrials !== assumptionCount) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '龙卷风来源结果与任务的项目、模型、完成计数或假设条目数不一致。', retryable: false });
      }
      const tornadoOptions: TornadoAnalysisOptions = {
        targetForecastId: computation.targetForecastId,
        lowPercentile: computation.lowPercentile,
        highPercentile: computation.highPercentile,
      };
      const tornado = await analyzeTornadoAsync(sourceSimulation, tornadoOptions, {
        // Tornado progress is measured in source assumption items, not model
        // trials; keep every item observable even when simulation batching is large.
        yieldEvery: 1,
        shouldCancel: () => context.isCancellationRequested(),
        onProgress: async (progress) => {
          await context.heartbeat();
          await context.reportProgress({ completedTrials: progress.completedItems, errorCount: 0 });
        },
      });
      if (tornado.resultVersion !== TORNADO_RESULT_VERSION || tornado.stopped !== false || tornado.terminationReason !== 'completed') return;
      if (await context.isCancellationRequested()) return;
      await context.saveResult?.(tornado);
      return;
    }
    if (computation.kind === 'bootstrap') {
      if (!context.getTask || !context.getResult) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'Bootstrap 服务端任务缺少只读来源结果访问端口。', retryable: false });
      }
      if (computation.sourceTaskId === context.task.id) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'Bootstrap 任务不能把自身作为来源任务。', retryable: false });
      }
      const sourceTask = await context.getTask(computation.sourceTaskId);
      const sourceRecord = await context.getResult(computation.sourceTaskId);
      if (!sourceTask || sourceTask.status !== 'succeeded' || sourceTask.completedTrials !== sourceTask.requestedTrials || sourceTask.errorCount !== 0) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'Bootstrap 来源任务必须已成功完成。', retryable: false });
      }
      if (!sourceRecord || (sourceRecord.computationKind ?? 'simulation') !== 'simulation' || sourceRecord.taskId !== computation.sourceTaskId) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'Bootstrap 只能绑定完整普通仿真来源结果，不能绑定二维或 Bootstrap 结果。', retryable: false });
      }
      const sourceSimulation = sourceRecord.result as import('../../engine/types').SimulationResult;
      if (sourceTask.model.id !== context.task.model.id || sourceTask.model.version !== context.task.model.version
        || sourceRecord.model.id !== sourceTask.model.id || sourceRecord.model.version !== sourceTask.model.version
        || sourceSimulation.modelId !== sourceTask.model.id
        || sourceSimulation.requestedTrials !== sourceTask.requestedTrials
        || sourceSimulation.completedTrials !== sourceTask.completedTrials
        || sourceSimulation.calculationErrors !== sourceTask.errorCount
        || sourceSimulation.seed !== sourceTask.randomSeed) {
        throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'Bootstrap 来源结果必须与当前任务引用同一模型版本。', retryable: false });
      }
      const bootstrapOptions: BootstrapOptions = {
        sourceKind: computation.sourceKind,
        sourceSeriesId: computation.sourceId,
        seed: computation.seed,
        resamples: computation.requestedResamples,
        sampleSize: computation.sampleSize,
        statistic: computation.statistic,
        ...(computation.percentile === undefined ? {} : { percentile: computation.percentile }),
        confidenceLevel: computation.confidenceLevel,
      };
      const bootstrap = await runBootstrapIncremental(sourceSimulation, bootstrapOptions, {
        batchSize: this.options.batchSize ?? 100,
        isCancellationRequested: context.isCancellationRequested,
        onProgress: async (completedResamples) => {
          await context.heartbeat();
          await context.reportProgress({ completedTrials: completedResamples, errorCount: 0 });
        },
      });
      if (!bootstrap) return;
      if (await context.isCancellationRequested()) return;
      await context.saveResult?.(bootstrap);
      return;
    }
    if (computation.kind === 'two-dimensional-simulation') {
      const run = createTwoDimensionalRun(runtime, {
        outerTrials: computation.outerTrials,
        innerTrials: computation.innerTrials,
        seed: computation.seed,
        uncertaintyAssumptionIds: computation.uncertaintyAssumptionIds,
        variabilityAssumptionIds: computation.variabilityAssumptionIds,
        stopOnError: computation.stopOnError,
      });
      const batchSize = this.options.batchSize ?? 100;
      assertPositiveInteger(batchSize, 'batchSize');
      while (!run.stopped && run.completedInnerTrials < run.requestedTrials) {
        if (await context.isCancellationRequested()) return;
        const before = run.completedInnerTrials;
        advanceTwoDimensionalRun(run, Math.min(batchSize, run.requestedTrials - run.completedInnerTrials));
        if (run.completedInnerTrials === before) throw new TaskExecutionFailure({ code: 'MODEL_EXECUTION_STALLED', message: '二维模型执行器未能推进试验进度。', retryable: false });
        await context.heartbeat();
        await context.reportProgress({ completedTrials: run.completedInnerTrials, errorCount: run.calculationErrors });
        // Yield so the same-process HTTP adapter can observe cancellation.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      if (run.stopped && run.completedInnerTrials < run.requestedTrials) {
        throw new TaskExecutionFailure({ code: 'MODEL_FORMULA_EVALUATION_FAILED', message: run.diagnostics[0] ?? '二维仿真因 stopOnError 提前停止。', retryable: false });
      }
      if (run.calculationErrors > 0) {
        throw new TaskExecutionFailure({ code: 'MODEL_FORMULA_EVALUATION_FAILED', message: `二维仿真完成但包含 ${run.calculationErrors} 次计算错误，已拒绝保存不完整结果。${run.diagnostics[0] ? ` ${run.diagnostics[0]}` : ''}`, retryable: false });
      }
      if (await context.isCancellationRequested()) return;
      await context.saveResult?.(snapshotTwoDimensionalRun(run));
      return;
    }
    const sampling = readSamplingConfiguration(context.task.metadata, document);
    const run = createSimulationRun(
      runtime,
      context.task.requestedTrials,
      context.task.randomSeed,
      sampling.method,
      sampling.correlation,
      sampling.percentileDirection,
      sampling.useSameRandomNumbers,
    );

    const batchSize = this.options.batchSize ?? 100;
    const heartbeatEvery = this.options.heartbeatEveryTrials ?? batchSize;
    assertPositiveInteger(batchSize, 'batchSize');
    assertPositiveInteger(heartbeatEvery, 'heartbeatEveryTrials');
    let lastHeartbeat = 0;
    while (run.completedTrials < run.requestedTrials) {
      if (await context.isCancellationRequested()) return;
      const before = run.completedTrials;
      advanceSimulation(run, Math.min(batchSize, run.requestedTrials - run.completedTrials), sampling.stopOnError);
      if (run.completedTrials === before) {
        throw new TaskExecutionFailure({
          code: 'MODEL_EXECUTION_STALLED',
          message: '模型执行器未能推进试验进度。',
          retryable: false,
        });
      }
      if (run.completedTrials - lastHeartbeat >= heartbeatEvery || run.completedTrials === run.requestedTrials) {
        await context.heartbeat();
        lastHeartbeat = run.completedTrials;
      }
      await context.reportProgress({
        completedTrials: run.completedTrials,
        errorCount: run.calculationErrors,
      });
      if (runtime.lastFormulaError) {
        throw new TaskExecutionFailure({
          code: 'MODEL_FORMULA_EVALUATION_FAILED',
          message: runtime.lastFormulaError.message,
          retryable: false,
          details: runtime.lastFormulaError.details,
        });
      }
    }

    if (await context.isCancellationRequested()) return;
    const result = snapshotSimulation(run);
    if (await context.isCancellationRequested()) return;
    await context.saveResult?.(result);
  }
}

function parseTaskComputationConfiguration(task: SimulationTask) {
  try {
    return parseTaskComputationMetadata(task.metadata?.computation, task);
  } catch (error) {
    throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: error instanceof Error ? error.message : '任务 computation 配置无效。', retryable: false });
  }
}

export type OpenModelTaskExecutorOptions = {
  batchSize?: number;
  heartbeatEveryTrials?: number;
  maxExecutionMs?: number;
};

/** Rebuilds Predictor input exclusively from a pinned OpenModel worksheet. */
export async function buildPredictorResultFromDocumentCooperatively(
  document: OpenModelDocument,
  modelId: string,
  computation: Extract<PredictorTaskComputationMetadata, { kind: 'predictor' }>,
  control: PredictorCooperativeControl,
): Promise<PredictorResult> {
  const rebuilt = buildPredictorDefinitionFromDocument(document, modelId, computation);
  if (rebuilt.kind === 'time-series') {
    const result = await forecastTimeSeriesCooperatively(rebuilt.definition, control);
    if (result.source.workbookId !== modelId) throw new Error('Predictor 结果来源未绑定模型。');
    return result;
  }
  return forecastMultipleLinearRegressionCooperatively(rebuilt.definition, control);
}

function parseModelDocument(record: ModelPersistenceRecord): OpenModelDocument {
  const data = record.data as Record<string, JsonValue>;
  const candidate = data.document ?? data.openModel ?? data;
  try {
    return parseOpenModelDocument(JSON.stringify(candidate));
  } catch (error) {
    throw new TaskExecutionFailure({
      code: 'MODEL_DOCUMENT_INVALID',
      message: error instanceof Error ? `模型文件无效：${error.message}` : '模型文件无效。',
      retryable: false,
    });
  }
}

export function createDecisionTableEvaluator(
  workbook: WorkbookModel,
  document: OpenModelDocument,
  decisionObjects = document.model.objects.filter((item) => item.kind === 'decision'),
): DecisionTableEvaluator {
  return createOptimizationEvaluator(workbook, document, decisionObjects);
}

function readSamplingConfiguration(metadata: JsonObject | undefined, document: OpenModelDocument): {
  method: SamplingMethod;
  correlation?: RuntimeCorrelationDefinition;
  percentileDirection: PercentileDirection;
  useSameRandomNumbers: boolean;
  stopOnError: boolean;
} {
  let sampling: TaskSamplingMetadata;
  try {
    sampling = parseTaskSamplingMetadata(metadata?.sampling);
  } catch (error) {
    throw new TaskExecutionFailure({
      code: 'INVALID_TASK_INPUT',
      message: error instanceof Error ? error.message : '任务 metadata.sampling 无效。',
      retryable: false,
    });
  }
  const method = sampling.method ?? 'monte-carlo';
  const percentileDirection = sampling.percentileDirection ?? 'below';
  const useSameRandomNumbers = sampling.useSameRandomNumbers ?? true;
  // Preserve the existing API v1 default; formal clients can opt in through
  // metadata.sampling.stopOnError=true.
  const legacyStopOnError = metadata?.stopOnError;
  if (legacyStopOnError !== undefined && typeof legacyStopOnError !== 'boolean') {
    throw new TaskExecutionFailure({
      code: 'INVALID_TASK_INPUT',
      message: '任务 metadata.stopOnError 必须是布尔值。',
      retryable: false,
    });
  }
  const stopOnError = sampling.stopOnError ?? legacyStopOnError ?? false;
  return { method, correlation: correlationFromPairs(document.model.correlations), percentileDirection, useSameRandomNumbers, stopOnError };
}

function formatReference(reference: SimulationTask['model']): string {
  return `${reference.id}@${reference.version}`;
}

function assertPositiveInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${field} 必须是大于 0 的安全整数。`);
  }
}
