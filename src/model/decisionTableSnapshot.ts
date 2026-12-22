import { assertWorkbookBusinessInputs } from './businessValidation';
import { analyzeDecisionTable, DECISION_TABLE_ENGINE_VERSION, DECISION_TABLE_RESULT_VERSION, type DecisionTableRunResult } from '../engine/decisionTable';
import { expectedDistributionValue } from '../engine/distributions';
import { hashRuntimeModel } from '../engine/lineage';
import type { WorkbookModel } from '../types';
import type { OpenModelDocument } from './openModel';
import { buildRuntimeModel } from './runtimeModels';
import { recalculateWorkbookCells } from './formulaEngine';

/** Imported results are evidence to verify, never a live server task. */
export function auditDecisionTableSnapshot(value: unknown, document: Partial<OpenModelDocument>): string[] {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('缺少完整结果。');
    const result = value as DecisionTableRunResult;
    if (result.resultVersion !== DECISION_TABLE_RESULT_VERSION || result.engineVersion !== DECISION_TABLE_ENGINE_VERSION || result.engineVersion !== document.runtime?.engineVersion) throw new Error('结果或引擎版本不一致。');
    if (typeof result.runId !== 'string' || !result.runId.trim() || typeof result.sourceModelVersion !== 'string' || !result.sourceModelVersion.trim()
      || typeof result.createdAt !== 'string' || !Number.isFinite(Date.parse(result.createdAt))) throw new Error('运行谱系不完整。');
    const { metadata, workbook: source, model } = document;
    if (!metadata || !source || !model || result.sourceModelId !== metadata.id) throw new Error('来源模型不一致。');
    const workbook: WorkbookModel = {
      id: metadata.id, name: metadata.name, file: source.fileName, category: 'imported', description: '',
      sheets: source.sheets, activeSheet: source.activeSheet, sheetCells: source.sheetCells,
      cells: source.sheetCells[source.activeSheet] ?? {}, definedNames: source.definedNames,
      mergedRanges: source.mergedRanges, objects: model.objects,
    };
    const runtime = buildRuntimeModel(workbook, workbook.cells, model.assumptionDistributions);
    if (result.modelHash !== hashRuntimeModel(runtime)) throw new Error('模型哈希与当前工作簿不一致。');
    const decisions = model.objects.filter((item) => item.kind === 'decision');
    if (!Array.isArray(result.definition?.variables) || result.definition.variables.length !== decisions.length
      || result.definition.variables.some((variable, index) => variable.id !== decisions[index].id || variable.name !== decisions[index].name)
      || !model.objects.some((item) => item.kind === 'forecast' && item.id === result.definition.targetForecastId)) throw new Error('决策变量或目标预测与当前模型不一致。');
    const replay = analyzeDecisionTable(result.definition, (values) => {
      const sheets = structuredClone(source.sheetCells);
      for (const item of model.objects) {
        if (item.kind === 'forecast') continue;
        const cell = sheets[item.sheet]?.[item.address];
        if (!cell) throw new Error('决策变量或假设来源单元格不存在。');
        const distribution = model.assumptionDistributions[item.id];
        if (item.kind === 'assumption' && !distribution) throw new Error('假设概率分布缺失。');
        sheets[item.sheet][item.address] = { ...cell, value: item.kind === 'decision' ? values[item.id] : expectedDistributionValue(distribution) };
      }
      assertWorkbookBusinessInputs(workbook, sheets);
      const calculated = recalculateWorkbookCells(sheets, { definedNames: source.definedNames, preserveValuesOnEvaluationError: false });
      if (calculated.diagnostics.length) throw new Error(calculated.diagnostics[0].message);
      return Object.fromEntries(model.objects.filter((item) => item.kind === 'forecast').map((item) => {
        const value = calculated.sheetCells[item.sheet]?.[item.address]?.value;
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('预测单元格未返回有限数值。');
        return [item.id, value];
      }));
    }, { maximumCombinations: 10_000 });
    if (result.totalCombinations !== replay.totalCombinations || !Array.isArray(result.rows) || result.rows.length !== replay.rows.length) throw new Error('组合数或完成行数不一致。');
    const sameNumbers = (actual: Record<string, number>, expected: Record<string, number>) => actual && typeof actual === 'object'
      && !Array.isArray(actual) && Object.keys(actual).length === Object.keys(expected).length
      && Object.entries(expected).every(([key, number]) => Object.prototype.hasOwnProperty.call(actual, key) && Number.isFinite(actual[key]) && actual[key] === number);
    if (result.rows.some((row, index) => !row || row.targetValue !== replay.rows[index].targetValue
      || !sameNumbers(row.values, replay.rows[index].values) || !sameNumbers(row.forecasts, replay.rows[index].forecasts))) throw new Error('逐组合结果与当前公式重算不一致。');
    return [];
  } catch (error) {
    return [`决策表结果快照无效：${error instanceof Error ? error.message : '数据合同错误。'}`];
  }
}
