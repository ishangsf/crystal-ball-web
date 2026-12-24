import { assertWorkbookBusinessInputs } from '../../model/businessValidation';
import { expectedDistributionValue } from '../../engine/distributions';
import type { RuntimeModel } from '../../engine/types';
import { recalculateWorkbookCells } from '../../model/formulaEngine';
import { type OpenModelDocument } from '../../model/openModel';
import type { WorkbookModel } from '../../types';
import { excelColumnNumber, predictorPeriodSourceHash, predictorSourceHash, readPredictorRange } from '../../model/rangeData';
import { forecastMultipleLinearRegression, forecastTimeSeries, type MultipleLinearRegressionDefinition, type PredictorResult, type TimeSeriesDefinition } from '../../engine/timeSeries';
import { type PredictorTaskComputationMetadata, type PredictorTimeSeriesMethodConfig } from '../httpContract';
import type { JsonObject } from '../serialization';
export { toWorkbookModel } from '../../model/openWorkbook';

import { assertValidTaskErrorDiagnosticInput, type TaskErrorDiagnosticInput } from '../task';

/** A calculation adapter may use this error to expose an approved diagnostic. */
export class TaskExecutionFailure extends Error {
  readonly diagnostic: TaskErrorDiagnosticInput;

  constructor(diagnostic: TaskErrorDiagnosticInput) {
    assertValidTaskErrorDiagnosticInput(diagnostic);
    super(diagnostic.message);
    this.name = 'TaskExecutionFailure';
    this.diagnostic = structuredClone(diagnostic);
  }
}

export function buildPredictorResultFromDocument(
  document: OpenModelDocument,
  modelId: string,
  computation: Extract<PredictorTaskComputationMetadata, { kind: 'predictor' }>,
): PredictorResult {
  const rebuilt = buildPredictorDefinitionFromDocument(document, modelId, computation);
  if (rebuilt.kind === 'time-series') {
    const result = forecastTimeSeries(rebuilt.definition);
    if (result.source.workbookId !== modelId) throw new Error('Predictor 结果来源未绑定模型。');
    return result;
  }
  return forecastMultipleLinearRegression(rebuilt.definition);
}

export function buildPredictorDefinitionFromDocument(
  document: OpenModelDocument,
  modelId: string,
  computation: Extract<PredictorTaskComputationMetadata, { kind: 'predictor' }>,
): { kind: 'time-series'; definition: TimeSeriesDefinition } | { kind: 'regression'; definition: MultipleLinearRegressionDefinition } {
  const cells = document.workbook.sheetCells;
  const source = computation.source;
  if (source.workbookId !== modelId || source.workbookName !== document.metadata.name) throw new Error('Predictor 来源工作簿未绑定当前模型版本。');
  const computedHash = predictorSourceHash(cells, { workbookId: modelId, workbookName: document.metadata.name, sheet: source.sheet, range: source.range });
  if (computedHash !== source.sourceHash) throw new Error('Predictor 来源区域已变化（SOURCE_CHANGED）。');
  if (computation.mode === 'time-series') {
    const range = readPredictorRange(cells, source.range);
    const valueColumn = excelColumnNumber(computation.valueColumn!);
    if (!valueColumn || valueColumn < range.parsed.startColumn || valueColumn > range.parsed.endColumn) throw new Error('Predictor valueColumn 不在来源区域内。');
    const offset = valueColumn - range.parsed.startColumn;
    const values = range.values.map((row) => row[offset]);
    if (values.length < 3 || values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error('Predictor 时间序列必须包含至少 3 个连续有限数值。');
    const periodLabels = readPeriodLabels(cells, computation.period, values.length);
    const definition: TimeSeriesDefinition = {
      id: computation.seriesId!, name: computation.seriesName!, values: values as number[], horizon: computation.horizon!, method: computation.specification!.method,
      ...(computation.unit === undefined ? {} : { source: { workbookId: modelId, sheet: source.sheet, range: source.range, seriesId: computation.seriesId, unit: computation.unit, ...(periodLabels ? { periodLabels } : {}) } }),
      ...(computation.unit === undefined ? { source: { workbookId: modelId, sheet: source.sheet, range: source.range, seriesId: computation.seriesId, ...(periodLabels ? { periodLabels } : {}) } } : {}),
      confidenceLevel: computation.confidenceLevel!,
      ...methodConfigToDefinition(computation.specification!),
    };
    return { kind: 'time-series', definition };
  }
  const range = readPredictorRange(cells, source.range);
  if (range.values.length < 2) throw new Error('Predictor regression 至少需要表头和一行数据。');
  const columnIndex = (column: string) => { const number = excelColumnNumber(column); if (!number || number < range.parsed.startColumn || number > range.parsed.endColumn) throw new Error(`Predictor 列 ${column} 不在来源区域内。`); return number - range.parsed.startColumn; };
  const dataRows = range.values.slice(1);
  const dependentIndex = columnIndex(computation.dependentColumn!);
  const periodLabels = readPeriodLabels(cells, computation.period, dataRows.length);
  const dependentValues = dataRows.map((row) => row[dependentIndex]);
  if (dependentValues.some((value) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error('Predictor 回归因变量包含空值、文本或非有限值。');
  const predictors = computation.predictorColumns!.map((item) => {
    const index = columnIndex(item.column);
    const values = dataRows.map((row) => row[index]);
    if (values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) throw new Error(`Predictor 回归变量“${item.id}”包含空值、文本或非有限值。`);
    return { id: item.id, name: item.name, values: values as number[], ...methodConfigToRegressionPredictor(item.forecast) };
  });
  const commonSource = { workbookId: modelId, sheet: source.sheet, range: source.range, seriesId: 'predictor-regression', ...(periodLabels ? { periodLabels } : {}) };
  const definition: MultipleLinearRegressionDefinition = {
    id: 'predictor-regression', name: document.metadata.name, dependent: { id: computation.dependentColumn!, name: computation.dependentColumn!, values: dependentValues as number[] }, predictors,
    horizon: computation.horizon!, includeIntercept: computation.includeIntercept, confidenceLevel: computation.confidenceLevel!, source: commonSource,
  };
  return { kind: 'regression', definition };
}

function readPeriodLabels(cells: OpenModelDocument['workbook']['sheetCells'], period: PredictorTaskComputationMetadata['period'], expectedLength: number): string[] | undefined {
  if (!period || period.kind === 'none') return undefined;
  const range = readPredictorRange(cells, period.range);
  if (range.parsed.startColumn !== range.parsed.endColumn || range.values.length !== expectedLength) throw new Error('Predictor period range 必须是与观测逐行对齐的单列区域。');
  if (predictorPeriodSourceHash(cells, { sheet: period.sheet, range: period.range }) !== period.sourceHash) throw new Error('Predictor period 来源已变化（SOURCE_CHANGED）。');
  const labels = range.values.map((row) => row[0]);
  if (labels.some((value) => (typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '')) throw new Error('Predictor period 标签包含空值或不支持的类型。');
  return labels.map(String);
}

function methodConfigToDefinition(config: PredictorTimeSeriesMethodConfig): Partial<TimeSeriesDefinition> {
  if (config.method === 'holt') return config.parameters.source === 'fixed' ? { holtParameters: config.parameters.parameters } : {};
  if (config.method === 'arima') return { arimaOrder: config.parameters.source === 'fixed' ? { ...config.order, parameters: config.parameters.parameters } : config.order };
  if (config.method === 'seasonal-arima') return { seasonalArimaOrder: config.parameters.source === 'fixed' ? { ...config.order, parameters: config.parameters.parameters } : config.order, seasonLength: config.order.seasonLength };
  if (config.method === 'moving-average' || config.method === 'double-moving-average') return { movingWindow: config.movingWindow };
  if (config.method === 'seasonal-naive' || config.method === 'auto' || config.method === 'holt-winters-additive' || config.method === 'holt-winters-multiplicative') return { seasonLength: config.seasonLength };
  return {};
}

function methodConfigToRegressionPredictor(config: PredictorTimeSeriesMethodConfig): Partial<import('../../engine/timeSeries').RegressionPredictorSeries> {
  const definition = methodConfigToDefinition(config);
  return { method: config.method, ...(definition.seasonLength === undefined ? {} : { seasonLength: definition.seasonLength }), ...(definition.movingWindow === undefined ? {} : { movingWindow: definition.movingWindow }), ...(definition.arimaOrder === undefined ? {} : { arimaOrder: definition.arimaOrder }) };
}

export function createFormulaRuntime(workbook: WorkbookModel, document: OpenModelDocument) {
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
  const forecasts = forecastObjects.map((item) => ({ id: item.id, name: item.name, address: item.address, ...(item.unit ? {unit:item.unit} : {}) }));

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
      try {
        assertWorkbookBusinessInputs(workbook, sheetCells);
      } catch (error) {
        runtime.lastFormulaError = new FormulaExecutionError((error as Error).message, {code:'business-input'});
        throw runtime.lastFormulaError;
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

/** Builds the decision-table evaluator without sampling assumptions. */
export function createOptimizationEvaluator(
  workbook: WorkbookModel,
  document: OpenModelDocument,
  decisionObjects = document.model.objects.filter((item) => item.kind === 'decision'),
): (values: Record<string, number>) => Record<string, number> {
  const assumptions = document.model.objects.filter((item) => item.kind === 'assumption').map((item) => {
    const distribution = document.model.assumptionDistributions[item.id];
    if (!distribution) throw new TaskExecutionFailure({ code: 'MODEL_ASSUMPTION_DISTRIBUTION_MISSING', message: `假设“${item.name}”缺少概率分布配置。`, retryable: false });
    const value = expectedDistributionValue(distribution);
    if (!Number.isFinite(value)) throw new TaskExecutionFailure({ code: 'MODEL_ASSUMPTION_EXPECTATION_NONFINITE', message: `假设“${item.name}”的分布期望值不是有限数值，无法执行确定性优化。`, retryable: false });
    return { item, value };
  });
  const forecasts = document.model.objects.filter((item) => item.kind === 'forecast');
  return (values) => {
    const sheetCells = structuredClone(workbook.sheetCells ?? { [workbook.activeSheet]: workbook.cells });
    for (const decision of decisionObjects) {
      const value = values[decision.id];
      if (!Number.isFinite(value)) throw new Error(`决策对象“${decision.name}”未提供有限值。`);
      const cell = sheetCells[decision.sheet]?.[decision.address];
      if (!cell) throw new Error(`决策单元格“${decision.sheet}!${decision.address}”不存在。`);
      sheetCells[decision.sheet]![decision.address] = { ...cell, value };
    }
    for (const assumption of assumptions) {
      const cell = sheetCells[assumption.item.sheet]?.[assumption.item.address];
      if (!cell) throw new Error(`假设单元格“${assumption.item.sheet}!${assumption.item.address}”不存在。`);
      sheetCells[assumption.item.sheet]![assumption.item.address] = { ...cell, value: assumption.value };
    }
    assertWorkbookBusinessInputs(workbook, sheetCells);
    const recalculated = recalculateWorkbookCells(sheetCells, { definedNames: workbook.definedNames, preserveValuesOnEvaluationError: false });
    if (recalculated.diagnostics.length) throw new Error(recalculated.diagnostics[0]!.message);
    return Object.fromEntries(forecasts.map((forecast) => {
      const value = recalculated.sheetCells[forecast.sheet]?.[forecast.address]?.value;
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`预测单元格“${forecast.name}”未返回有限数值。`);
      return [forecast.id, value];
    }));
  };
}

/** The deterministic evaluator shared by decision-table execution and audit. */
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
