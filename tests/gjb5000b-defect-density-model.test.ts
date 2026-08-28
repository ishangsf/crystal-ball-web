import { describe, expect, it } from 'vitest';
import { runSimulation } from '../src/engine/simulation';
import { workbooks } from '../src/fixtures';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const modelId = 'gjb-defect-density-quantification';
const legacyCommercialText = /Cell Phone|Sales Projection|Return on Investment|Inventory System|Critical Path|Loan Process|Toxic Waste|Shampoo|Cash Flow|Oracle|Crystal Ball|OptQuest|CB_DATA_|CB_|示例|演示|Demo|Sample/i;

function model() {
  const workbook = workbooks.find((item) => item.id === modelId);
  expect(workbook, `[CATALOG] 缺少 ${modelId}`).toBeDefined();
  return workbook!;
}

function canonicalSheetCells() {
  const workbook = model();
  return structuredClone(workbook.sheetCells ?? Object.fromEntries(workbook.sheets.map((sheet) => [
    sheet,
    sheet === workbook.activeSheet ? workbook.cells : {},
  ])));
}

function sheetText(sheet: string) {
  return Object.values(canonicalSheetCells()[sheet] ?? {}).map((cell) => String(cell.value)).join(' | ');
}

const nominalSamples = {
  'gjb-dd-a1': 18,
  'gjb-dd-a2': 24,
  'gjb-dd-a3': 12,
};

describe('GJB 5000B 质量目标与缺陷密度量化模型', () => {
  it('四个业务工作表保留目标、策划、评审和总结表格语义且不含商业私有来源', () => {
    const workbook = model();
    expect(workbook.sheets).toEqual(['目标设置', '项目策划模拟', '阶段评审模拟', '研制总结']);
    expect(workbook.activeSheet).toBe('项目策划模拟');

    const allSheets = workbook.sheets.map(sheetText).join(' | ');
    expect(allSheets).toMatch(/上限.*均值.*下限.*分布.*标准差/);
    expect(allSheets).toMatch(/预测值.*目标.*偏差/);
    expect(allSheets).toMatch(/Software 1.*Software 2.*Software 3/);
    expect(allSheets).toMatch(/当前阶段.*日期.*措施.*总结/);
    expect(sheetText('目标设置')).toMatch(/上限.*均值.*下限.*分布.*标准差.*当前阶段.*日期/);
    expect(sheetText('项目策划模拟')).toMatch(/目标上限.*目标均值.*目标下限.*分布.*标准差/);
    expect(sheetText('项目策划模拟')).toMatch(/Software 1.*Software 2.*Software 3/);
    expect(sheetText('阶段评审模拟')).toMatch(/日期.*措施.*预测值.*目标.*偏差.*Software 1.*当前阶段.*Software 2.*当前阶段.*Software 3.*当前阶段/);
    expect(sheetText('研制总结')).toMatch(/预测值.*目标.*偏差.*上限.*均值.*下限.*总结状态.*Software 1.*Software 2.*Software 3.*总结说明/);
    expect(JSON.stringify(workbook)).not.toMatch(legacyCommercialText);
  });

  it('三个假设、一个决策和三个预测均绑定 canonical 工作表中的真实单元格', () => {
    const workbook = model();
    const sheets = canonicalSheetCells();
    expect(workbook.objects.map(({ id, kind, sheet, address }) => ({ id, kind, sheet, address }))).toEqual([
      { id: 'gjb-dd-a1', kind: 'assumption', sheet: '项目策划模拟', address: 'C5' },
      { id: 'gjb-dd-a2', kind: 'assumption', sheet: '项目策划模拟', address: 'C6' },
      { id: 'gjb-dd-a3', kind: 'assumption', sheet: '项目策划模拟', address: 'C7' },
      { id: 'gjb-dd-d1', kind: 'decision', sheet: '项目策划模拟', address: 'C8' },
      { id: 'gjb-dd-f1', kind: 'forecast', sheet: '项目策划模拟', address: 'C13' },
      { id: 'gjb-dd-f2', kind: 'forecast', sheet: '项目策划模拟', address: 'C14' },
      { id: 'gjb-dd-f3', kind: 'forecast', sheet: '项目策划模拟', address: 'C15' },
    ]);
    for (const object of workbook.objects) {
      expect(sheets[object.sheet]?.[object.address], `[MODEL OBJECT] ${object.id} -> ${object.sheet}!${object.address}`).toBeDefined();
      expect(sheets[object.sheet]?.[object.address]?.kind).toBe(object.kind);
    }
  });

  it('C13:C15 缓存与公开缺陷密度公式重算为 0.06、0.32 和 0.0192', () => {
    const workbook = model();
    const sheets = canonicalSheetCells();
    const formulas = ['=C5*(1-C8)/C9', '=C6*(1-C8)/C10', '=C7*(1-C8)/C11'];
    const expected = [0.06, 0.32, 0.0192];
    const addresses = ['C13', 'C14', 'C15'];
    expect(addresses.map((address) => sheets[workbook.activeSheet]?.[address]?.formula)).toEqual(formulas);
    addresses.forEach((address, index) => expect(sheets[workbook.activeSheet]?.[address]?.value).toBeCloseTo(expected[index]!, 12));

    const recalculated = recalculateWorkbookCells(sheets, { preserveValuesOnEvaluationError: false, definedNames: workbook.definedNames });
    expect(recalculated.diagnostics).toEqual([]);
    addresses.forEach((address, index) => expect(recalculated.sheetCells[workbook.activeSheet]?.[address]?.value).toBeCloseTo(expected[index]!, 12));
  });

  it('措施有效度取 1 时三个公开公式确定性收敛到零缺陷密度', () => {
    const workbook = model();
    const sheets = canonicalSheetCells();
    sheets[workbook.activeSheet]!.C8 = { ...sheets[workbook.activeSheet]!.C8, value: 1 };
    const recalculated = recalculateWorkbookCells(sheets, { preserveValuesOnEvaluationError: false, definedNames: workbook.definedNames });
    expect(recalculated.diagnostics).toEqual([]);
    expect(['C13', 'C14', 'C15'].map((address) => recalculated.sheetCells[workbook.activeSheet]?.[address]?.value)).toEqual([0, 0, 0]);
  });

  it('编辑文档页数 C9 后 runtime evaluator 使用当前工作簿分母而非固定常量', () => {
    const workbook = model();
    const editedCells = structuredClone(workbook.cells);
    editedCells.C9 = { ...editedCells.C9, value: 120 };
    const output = buildRuntimeModel(workbook, editedCells).evaluate(nominalSamples);

    expect(output['gjb-dd-f1']).toBeCloseTo(0.12, 12);
    expect(output['gjb-dd-f2']).toBeCloseTo(0.32, 12);
    expect(output['gjb-dd-f3']).toBeCloseTo(0.0192, 12);
    expect(Object.values(output).every(Number.isFinite)).toBe(true);
  });

  it.each([
    ['C9', '文档页数', 0],
    ['C9', '文档页数', -1],
    ['C10', '软件规模', 0],
    ['C10', '软件规模', -1],
    ['C11', '三方测试用例', 0],
    ['C11', '三方测试用例', -1],
  ] as const)('%s（%s）为 %s 时 evaluator 中文 fail-closed', (address, label, invalidValue) => {
    const workbook = model();
    const editedCells = structuredClone(workbook.cells);
    editedCells[address] = { ...editedCells[address], value: invalidValue };
    let output: Record<string, number> | undefined;
    let diagnostic = '';
    try {
      output = buildRuntimeModel(workbook, editedCells).evaluate(nominalSamples);
    } catch (error) {
      diagnostic = error instanceof Error ? error.message : String(error);
    }

    expect(output).toBeUndefined();
    expect(diagnostic).toContain(label);
    expect(diagnostic).toMatch(/必须为正数/);
    expect(diagnostic).not.toMatch(/NaN|Infinity/);
  });

  it('固定种子 8 次真实仿真完整结束，三个预测均保留有限值和连续试验索引', () => {
    const workbook = model();
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const result = runSimulation(runtime, 8, 20260824, 'monte-carlo', undefined, 'below', true);
    expect(result).toMatchObject({
      modelId,
      requestedTrials: 8,
      completedTrials: 8,
      calculationErrors: 0,
      seed: 20260824,
      resultVersion: '1.1.0',
      engineVersion: '0.2.0',
    });
    expect(Object.keys(result.assumptions)).toEqual(['gjb-dd-a1', 'gjb-dd-a2', 'gjb-dd-a3']);
    expect(Object.keys(result.forecasts)).toEqual(['gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3']);
    Object.values(result.forecasts).forEach((forecast) => {
      expect(forecast.values).toHaveLength(8);
      expect(forecast.values.every(Number.isFinite)).toBe(true);
      expect(forecast.trialIndexes).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
      expect(forecast.statistics.count).toBe(8);
      expect(Number.isFinite(forecast.statistics.mean)).toBe(true);
    });
  });
});
