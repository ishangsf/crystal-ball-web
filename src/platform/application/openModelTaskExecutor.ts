import { advanceSimulation, createSimulationRun, snapshotSimulation } from '../../engine/simulation';
import type { PercentileDirection, RuntimeCorrelationDefinition, RuntimeModel, SamplingMethod } from '../../engine/types';
import { recalculateWorkbookCells } from '../../model/formulaEngine';
import { parseOpenModelDocument, type OpenModelDocument } from '../../model/openModel';
import type { WorkbookModel } from '../../types';
import { PlatformDomainError } from '../errors';
import type { ModelPersistenceRecord } from '../persistence';
import type { JsonObject, JsonValue } from '../serialization';
import type { SimulationTask } from '../task';
import { TaskExecutionFailure, type TaskExecutionContext, type TaskExecutionPort } from './taskWorkerService';
import type { TaskServicePrincipal } from './taskService';
import { VersionApplicationService } from './versionService';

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
    const runtime = createFormulaRuntime(workbook, document);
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
      advanceSimulation(run, Math.min(batchSize, run.requestedTrials - run.completedTrials));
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

export type OpenModelTaskExecutorOptions = {
  batchSize?: number;
  heartbeatEveryTrials?: number;
};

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

function toWorkbookModel(document: OpenModelDocument, modelId = document.metadata.id): WorkbookModel {
  return {
    id: modelId,
    name: document.metadata.name,
    file: document.workbook.fileName,
    category: '开放模型',
    description: '通过 .cbw.json 读取的开放模型。',
    sheets: [...document.workbook.sheets],
    activeSheet: document.workbook.activeSheet,
    cells: structuredClone(document.workbook.sheetCells[document.workbook.activeSheet] ?? {}),
    sheetCells: structuredClone(document.workbook.sheetCells),
    definedNames: structuredClone(document.workbook.definedNames),
    mergedRanges: structuredClone(document.workbook.mergedRanges),
    objects: structuredClone(document.model.objects),
    ...(document.workbook.xlsxPreservation === undefined ? {} : { xlsxPreservation: structuredClone(document.workbook.xlsxPreservation) }),
  };
}

function createFormulaRuntime(workbook: WorkbookModel, document: OpenModelDocument) {
  const assumptionObjects = document.model.objects.filter((item) => item.kind === 'assumption');
  const forecastObjects = document.model.objects.filter((item) => item.kind === 'forecast');
  const privateFunction = findOraclePrivateFunction(document);
  if (privateFunction) {
    throw new TaskExecutionFailure({
      code: 'MODEL_PRIVATE_FUNCTION_UNSUPPORTED',
      message: `模型包含 Oracle 私有函数“${privateFunction.name}”，当前仅支持开放公式。`,
      retryable: false,
      details: { functionName: privateFunction.name, address: privateFunction.address, sheet: privateFunction.sheet },
    });
  }

  const assumptions = assumptionObjects.map((item) => {
    const distribution = document.model.assumptionDistributions[item.id];
    if (!distribution) {
      throw new TaskExecutionFailure({
        code: 'MODEL_ASSUMPTION_DISTRIBUTION_MISSING',
        message: `假设“${item.name}”缺少概率分布配置。`,
        retryable: false,
        details: { assumptionId: item.id, address: item.address, sheet: item.sheet },
      });
    }
    return { id: item.id, name: item.name, address: item.address, distribution };
  });
  const forecasts = forecastObjects.map((item) => ({ id: item.id, name: item.name, address: item.address }));

  const runtime: RuntimeModel & { lastFormulaError?: FormulaExecutionError } = {
    id: workbook.id,
    name: workbook.name,
    assumptions,
    forecasts,
    // Keep server-generated lineage identical to the workbook-backed model
    // hash used when snapshots are validated or reopened.
    sourceIdentity: {
      sheets: [...workbook.sheets],
      activeSheet: workbook.activeSheet,
      sheetCells: structuredClone(workbook.sheetCells ?? { [workbook.activeSheet]: workbook.cells }),
      definedNames: structuredClone(workbook.definedNames ?? []),
      objects: structuredClone(workbook.objects),
    },
    evaluate(sampled: Record<string, number>) {
      const sheetCells = structuredClone(workbook.sheetCells ?? { [workbook.activeSheet]: workbook.cells });
      for (const item of assumptions) {
        const object = assumptionObjects.find((candidate) => candidate.id === item.id)!;
        const cell = sheetCells[object.sheet]?.[object.address];
        if (!cell) throw new Error(`假设单元格“${object.sheet}!${object.address}”不存在。`);
        sheetCells[object.sheet][object.address] = { ...cell, value: sampled[item.id] };
      }
      const recalculated = recalculateWorkbookCells(sheetCells, {
        definedNames: workbook.definedNames,
        preserveValuesOnEvaluationError: false,
      });
      if (recalculated.diagnostics.length) {
        const diagnostic = recalculated.diagnostics[0];
        const formulaError = new FormulaExecutionError(diagnostic.message, {
          code: diagnostic.code,
          address: diagnostic.address,
          ...(diagnostic.sheet === undefined ? {} : { sheet: diagnostic.sheet }),
        });
        runtime.lastFormulaError = formulaError;
        throw formulaError;
      }
      return Object.fromEntries(forecasts.map((item) => {
        const object = forecastObjects.find((candidate) => candidate.id === item.id)!;
        const value = recalculated.sheetCells[object.sheet]?.[object.address]?.value;
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          const formulaError = new FormulaExecutionError(`预测单元格“${object.sheet}!${object.address}”未返回有限数值。`, {
            address: object.address,
            sheet: object.sheet,
          });
          runtime.lastFormulaError = formulaError;
          throw formulaError;
        }
        return [item.id, value];
      }));
    },
  };
  return runtime;
}

class FormulaExecutionError extends Error {
  constructor(message: string, readonly details: JsonObject) {
    super(message);
    this.name = 'FormulaExecutionError';
  }
}

function findOraclePrivateFunction(document: OpenModelDocument): { name: string; address: string; sheet: string } | undefined {
  const privateFunctionPattern = /(?:_XLL\.)?CB\.[A-Z][A-Z0-9_.]*/i;
  for (const [sheet, cells] of Object.entries(document.workbook.sheetCells)) {
    for (const [address, cell] of Object.entries(cells)) {
      const match = cell.formula?.match(privateFunctionPattern);
      if (match) return { name: match[0], address, sheet };
    }
  }
  return undefined;
}

function readSamplingConfiguration(metadata: JsonObject | undefined, document: OpenModelDocument): {
  method: SamplingMethod;
  correlation?: RuntimeCorrelationDefinition;
  percentileDirection: PercentileDirection;
  useSameRandomNumbers: boolean;
} {
  const sampling = metadata?.sampling;
  if (sampling !== undefined && (!sampling || typeof sampling !== 'object' || Array.isArray(sampling))) {
    throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: '任务 metadata.sampling 必须是对象。', retryable: false });
  }
  const methodValue = (sampling as Record<string, JsonValue> | undefined)?.method;
  const method: SamplingMethod = methodValue === undefined ? 'monte-carlo' : methodValue === 'latin-hypercube' ? 'latin-hypercube' : methodValue === 'monte-carlo' ? 'monte-carlo' : (() => {
    throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'sampling.method 仅支持 monte-carlo 或 latin-hypercube。', retryable: false });
  })();
  const percentileDirectionValue = (sampling as Record<string, JsonValue> | undefined)?.percentileDirection;
  if (percentileDirectionValue !== undefined && percentileDirectionValue !== 'below' && percentileDirectionValue !== 'above') {
    throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'sampling.percentileDirection 仅支持 below 或 above。', retryable: false });
  }
  const percentileDirection: PercentileDirection = percentileDirectionValue === 'above' ? 'above' : 'below';
  const sameSequenceValue = (sampling as Record<string, JsonValue> | undefined)?.useSameRandomNumbers;
  if (sameSequenceValue !== undefined && typeof sameSequenceValue !== 'boolean') {
    throw new TaskExecutionFailure({ code: 'INVALID_TASK_INPUT', message: 'sampling.useSameRandomNumbers 必须是布尔值。', retryable: false });
  }
  const useSameRandomNumbers = sameSequenceValue === undefined ? true : sameSequenceValue;
  const correlationDefinitions = document.model.correlations;
  if (!correlationDefinitions.length) return { method, percentileDirection, useSameRandomNumbers };
  const assumptionIds = correlationDefinitions.flatMap((item) => item.assumptionIds);
  const ids = [...new Set(assumptionIds)];
  const matrix = ids.map((first) => ids.map((second) => {
    if (first === second) return 1;
    const definition = correlationDefinitions.find((item) => item.assumptionIds.includes(first) && item.assumptionIds.includes(second));
    return definition?.coefficient ?? 0;
  }));
  return { method, correlation: { ids, matrix, repair: true }, percentileDirection, useSameRandomNumbers };
}

function formatReference(reference: SimulationTask['model']): string {
  return `${reference.id}@${reference.version}`;
}

function assertPositiveInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', `${field} 必须是大于 0 的安全整数。`);
  }
}
