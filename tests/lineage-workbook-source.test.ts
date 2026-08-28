import { describe, expect, it } from 'vitest';
import { hashRuntimeModel } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';

function sessionFor(workbook: typeof workbooks[number], runtime: ReturnType<typeof buildRuntimeModel>) {
  return {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, structuredClone(workbook.sheetCells?.[sheet] ?? (sheet === workbook.activeSheet ? workbook.cells : {}))])),
    objects: structuredClone(workbook.objects),
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    definedNames: structuredClone(workbook.definedNames ?? []),
  };
}

describe('工作簿源数据模型谱系哈希', () => {
  it('公式、非对象单元格、跨表单元格和定义名称变化都会改变哈希', () => {
    const workbook = structuredClone(workbooks[0]!);
    const base = buildRuntimeModel(workbook, workbook.cells);
    const formulaChanged = structuredClone(workbook);
    formulaChanged.cells.C10!.formula = '=C5*C8*C6*(1-C7)+1';
    formulaChanged.sheetCells = Object.fromEntries(formulaChanged.sheets.map((sheet) => [sheet, sheet === formulaChanged.activeSheet ? formulaChanged.cells : {}]));
    const sourceValueChanged = structuredClone(workbook);
    sourceValueChanged.cells.C10!.value = 9999;
    sourceValueChanged.sheetCells = Object.fromEntries(sourceValueChanged.sheets.map((sheet) => [sheet, sheet === sourceValueChanged.activeSheet ? sourceValueChanged.cells : {}]));
    const crossSheetChanged = structuredClone(workbook);
    crossSheetChanged.sheetCells = Object.fromEntries(crossSheetChanged.sheets.map((sheet) => [sheet, sheet === crossSheetChanged.activeSheet ? crossSheetChanged.cells : sheet === '需求基线' ? { A1: { value: 7 } } : {}]));
    const definedNameChanged = structuredClone(workbook);
    definedNameChanged.definedNames = [{ name: '需求增长率', formula: '=需求影响模型!C5' }];

    expect(hashRuntimeModel(buildRuntimeModel(formulaChanged, formulaChanged.cells))).not.toBe(hashRuntimeModel(base));
    expect(hashRuntimeModel(buildRuntimeModel(sourceValueChanged, sourceValueChanged.cells))).not.toBe(hashRuntimeModel(base));
    expect(hashRuntimeModel(buildRuntimeModel(crossSheetChanged, crossSheetChanged.cells))).not.toBe(hashRuntimeModel(base));
    expect(hashRuntimeModel(buildRuntimeModel(definedNameChanged, definedNameChanged.cells))).not.toBe(hashRuntimeModel(base));
  });

  it('未修改源数据的快照可重开，源数据变化时旧快照被拒绝', () => {
    const workbook = structuredClone(workbooks[0]!);
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const result = runSimulation(runtime, 12, 20260821);
    const originalSession = sessionFor(workbook, runtime);
    const document = createOpenModelDocument(workbook, { ...originalSession, simulationResult: result });
    expect(parseOpenModelDocument(JSON.stringify(document)).results.simulation?.modelHash).toBe(result.modelHash);

    const changed = structuredClone(workbook);
    changed.cells.C10!.formula = '=C5*C8*C6*(1-C7)+1';
    changed.sheetCells = Object.fromEntries(changed.sheets.map((sheet) => [sheet, sheet === changed.activeSheet ? changed.cells : {}]));
    const changedRuntime = buildRuntimeModel(changed, changed.cells);
    expect(() => createOpenModelDocument(changed, { ...sessionFor(changed, changedRuntime), simulationResult: result })).toThrow('modelHash');
  });
});
