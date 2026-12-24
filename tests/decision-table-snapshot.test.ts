import { describe, expect, it } from 'vitest';
import { analyzeDecisionTable, DECISION_TABLE_RESULT_VERSION, type DecisionTableRunResult } from '../src/engine/decisionTable';
import { expectedDistributionValue } from '../src/engine/distributions';
import { hashRuntimeModel } from '../src/engine/lineage';
import { ENGINE_VERSION } from '../src/engine/simulation';
import { workbooks } from '../src/fixtures';
import { auditDecisionTableSnapshot } from '../src/model/decisionTableSnapshot';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { WorkbookModel } from '../src/types';

function fixture() {
  const workbook = workbooks[0];
  const runtime = buildRuntimeModel(workbook, workbook.cells);
  const distributions = Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution]));
  const definition = {
    id: 'decision-snapshot', name: '决策表快照',
    targetForecastId: workbook.objects.find((item) => item.kind === 'forecast')!.id,
    variables: workbook.objects.filter((item) => item.kind === 'decision').map((item) => ({ id: item.id, name: item.name, values: [0.2, 0.5, 0.8] })),
  };
  const result: DecisionTableRunResult = {
    ...analyzeDecisionTable(definition, (values) => {
      const candidate = buildRuntimeModel(workbook, workbook.cells, distributions, values);
      return candidate.evaluate(Object.fromEntries(candidate.assumptions.map((item) => [item.id, expectedDistributionValue(item.distribution)])));
    }),
    resultVersion: DECISION_TABLE_RESULT_VERSION, runId: 'decision-table-snapshot-run',
    modelHash: hashRuntimeModel(buildRuntimeModel(workbook, workbook.cells, distributions)),
    sourceModelId: workbook.id, sourceModelVersion: '1', createdAt: '2026-09-08T00:00:00.000Z', engineVersion: ENGINE_VERSION,
  };
  const session = {
    sheetCells: workbook.sheetCells ?? Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])), objects: workbook.objects, assumptionDistributions: distributions,
  };
  return { workbook, session, result, document: createOpenModelDocument(workbook, session) };
}

describe('决策表保存和重开合同', () => {
  it('按决策对象所属工作表重算跨表公式，不使用当前表同地址值', () => {
    const workbook: WorkbookModel = {
      id: 'cross-sheet-decision', name: '跨表决策', file: 'cross.xlsx', category: 'test', description: '',
      sheets: ['输入', '结果'], activeSheet: '结果', cells: { B1: { value: 6, formula: "='输入'!B1*3" } },
      sheetCells: { 输入: { B1: { value: 2 } }, 结果: { B1: { value: 6, formula: "='输入'!B1*3" } } },
      objects: [{ id: 'x', name: 'X', kind: 'decision', sheet: '输入', address: 'B1' }, { id: 'f', name: 'F', kind: 'forecast', sheet: '结果', address: 'B1' }],
    };
    const result: DecisionTableRunResult = {
      ...analyzeDecisionTable({ id: 'cross', name: '跨表', targetForecastId: 'f', variables: [{ id: 'x', name: 'X', values: [2, 4] }] }, ({ x }) => ({ f: x * 3 })),
      resultVersion: DECISION_TABLE_RESULT_VERSION, runId: 'cross-run', sourceModelId: workbook.id, sourceModelVersion: '1',
      engineVersion: ENGINE_VERSION, createdAt: '2026-09-08T00:00:00.000Z', modelHash: hashRuntimeModel(buildRuntimeModel(workbook, workbook.cells)),
    };
    const document = createOpenModelDocument(workbook, { sheetCells: workbook.sheetCells!, objects: workbook.objects, assumptionDistributions: {}, decisionTableResult: result });
    expect(parseOpenModelDocument(JSON.stringify(document)).results.decisionTable?.rows.map((row) => row.targetValue)).toEqual([6, 12]);
    document.workbook.sheetCells.结果.B1.formula = "='输入'!B1*4";
    document.results.decisionTable!.modelHash = hashRuntimeModel(buildRuntimeModel({ ...workbook, sheetCells: document.workbook.sheetCells, cells: document.workbook.sheetCells.结果 }, document.workbook.sheetCells.结果));
    expect(auditDecisionTableSnapshot(result, document).length).toBeGreaterThan(0);
    expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow('逐组合结果');
  });

  it('完整结果保存后重新解析，保留每一组和运行谱系', () => {
    const { workbook, session, result } = fixture();
    const saved = createOpenModelDocument(workbook, { ...session, decisionTableResult: result });
    const reopened = parseOpenModelDocument(JSON.stringify(saved));
    expect(reopened.results.decisionTable).toEqual(result);
    expect(reopened.results.simulation).toBeUndefined();
  });

  it.each(['target', 'values', 'forecast', 'count', 'source', 'version', 'hash', 'definition', 'order'])(
    '拒绝被修改的 %s，不能恢复为成功结果', (field) => {
      const { result, document } = fixture();
      if (field === 'target') result.rows[0].targetValue += 1;
      if (field === 'values') result.rows[0].values[result.definition.variables[0].id] += 1;
      if (field === 'forecast') result.rows[0].forecasts[result.definition.targetForecastId] += 1;
      if (field === 'count') result.totalCombinations += 1;
      if (field === 'source') result.sourceModelId = 'other';
      if (field === 'version') result.sourceModelVersion = '';
      if (field === 'hash') result.modelHash = 'fnv1a64:0000000000000000';
      if (field === 'definition') result.definition.variables[0].id = 'unknown';
      if (field === 'order') result.rows.reverse();
      expect(auditDecisionTableSnapshot(result, document).join('')).toContain('决策表结果快照无效');
      document.results.decisionTable = result;
      expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow();
    },
  );

  it('当前工作簿输入变化后拒绝旧快照，缺少行也不能保存', () => {
    const { workbook, session, result, document } = fixture();
    document.workbook.sheetCells[workbook.activeSheet].C8 = { value: 999 };
    expect(auditDecisionTableSnapshot(result, document).join('')).toContain('模型哈希');
    result.rows.pop();
    expect(() => createOpenModelDocument(workbook, { ...session, decisionTableResult: result })).toThrow('决策表');
  });
});
