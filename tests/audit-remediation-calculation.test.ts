import { describe, expect, it } from 'vitest';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import { createFormulaRuntime } from '../src/platform/application/modelAudit';
import { hashModelDocument, hashRuntimeModel } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import { createStageSnapshot, auditStageSnapshot } from '../src/model/stageSnapshot';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

describe('审查 F01/F02/F08/F11 回归', () => {
  it.each(workbooks.map((book) => [book.id, book] as const))('%s 的修改公式、新预测和跨表输入在服务端与离线一致', (_id, fixture) => {
    const book = structuredClone(fixture);
    const sheet = book.activeSheet;
    const cells = structuredClone(book.sheetCells ?? Object.fromEntries(book.sheets.map((name) => [name, name === sheet ? book.cells : {}])));
    const forecast = book.objects.find((item) => item.kind === 'forecast')!;
    cells[sheet][forecast.address] = { value: 0, formula: '=12345' };
    cells[book.sheets[1]].A80 = { value: 17 };
    cells[sheet].D80 = { value: 0, formula: `='${book.sheets[1]}'!A80*2` };
    book.objects.push({ id: 'new-forecast', name: '新增跨表预测', sheet, address: 'D80', kind: 'forecast' });
    book.sheetCells = cells; book.cells = cells[sheet];
    const offline = buildRuntimeModel(book, book.cells);
    const document = createOpenModelDocument(book, { sheetCells: cells, objects: book.objects, assumptionDistributions: Object.fromEntries(offline.assumptions.map((item) => [item.id, item.distribution])) }, new Date(0));
    const server = createFormulaRuntime(book, document);
    expect(hashRuntimeModel(offline)).toBe(hashRuntimeModel(server));
    const local = runSimulation(offline, 8, 123);
    const remote = runSimulation(server, 8, 123);
    expect(local.calculationErrors).toBe(0);
    expect(local.forecasts[forecast.id].values).toEqual(Array(8).fill(12345));
    expect(local.forecasts['new-forecast'].values).toEqual(Array(8).fill(34));
    for (const id of Object.keys(local.forecasts)) expect(local.forecasts[id].values).toEqual(remote.forecasts[id].values);
  });

  it('完整文档版本随相关性、合并和文件信息变化；键顺序不影响版本', () => {
    const document = { model: { correlations: [] as object[] }, workbook: { fileName: 'a.xlsx', mergedRanges: {} } };
    const initial = hashModelDocument(document);
    document.model.correlations.push({ first: 'a', second: 'b', coefficient: 0.6 });
    expect(hashModelDocument(document)).not.toBe(initial);
    expect(hashModelDocument({ workbook: document.workbook, model: document.model })).toBe(hashModelDocument(document));
    const correlated = hashModelDocument(document);
    document.workbook.fileName = 'b.xlsx';
    expect(hashModelDocument(document)).not.toBe(correlated);
  });

  it('目标与预测联动，冻结快照保留旧值并能识别篡改', () => {
    const fixture = workbooks.find((book) => book.id === 'gjb-defect-density-quantification')!;
    const cells = structuredClone(fixture.sheetCells!);
    cells['项目策划模拟'].C5.value = 36;
    cells['目标设置'].D5.value = 0.12;
    const computed = recalculateWorkbookCells(cells, { preserveValuesOnEvaluationError: false });
    expect(computed.diagnostics).toEqual([]);
    expect(computed.sheetCells['阶段评审模拟'].E5.value).toBeCloseTo(0.12);
    expect(computed.sheetCells['研制总结'].D5.value).toBe(0.12);
    const snapshot = createStageSnapshot(computed.sheetCells, '阶段评审模拟', 'version-1', '项目记录人', new Date(0));
    expect(auditStageSnapshot(snapshot)).toBe(true);
    computed.sheetCells['项目策划模拟'].C5.value = 72;
    expect(snapshot.E5.value).toBeCloseTo(0.12);
    expect(snapshot.E5.formula).toBeUndefined();
    snapshot.E5.value = 999;
    expect(auditStageSnapshot(snapshot)).toBe(false);
  });

  it('超大普通仿真在采样分配前拒绝', () => {
    const runtime = buildRuntimeModel(workbooks[0], workbooks[0].cells);
    expect(() => runSimulation(runtime, 1_000_000_000, 1)).toThrow('不能超过');
    runtime.forecasts = Array.from({ length: 20 }, (_, i) => ({ id: `f${i}`, name: `f${i}`, address: 'A1' }));
    expect(() => runSimulation(runtime, 1_000_000, 1)).toThrow('保留数值');
  });
});
