import { describe, expect, it } from 'vitest';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { inferModelObjects } from '../src/model/modelObjectInference';
import type { WorkbookModel } from '../src/types';

describe('标准工作簿模型对象推断与运行闭环', () => {
  it('从跨表公式识别假设/预测，并按抽样值重新计算预测', () => {
    const sheetCells = {
      输入: {
        A1: { value: '基础收入' },
        B1: { value: 1000 },
        A2: { value: '增长率' },
        B2: { value: 0.1 },
      },
      结果: {
        A1: { value: '预测收入' },
        B1: { value: 1100, formula: "='输入'!B1*(1+'输入'!B2)" },
      },
    };
    const inference = inferModelObjects('xlsx-test', ['输入', '结果'], '结果', sheetCells);
    expect(inference.objects.map((item) => `${item.kind}:${item.sheet}!${item.address}`)).toEqual([
      'assumption:输入!B1',
      'assumption:输入!B2',
      'forecast:结果!B1',
    ]);

    const workbook: WorkbookModel = {
      id: 'xlsx-test',
      name: '跨表公式模型',
      file: '跨表公式模型.xlsx',
      category: 'Excel 工作簿',
      description: '测试工作簿',
      sheets: ['输入', '结果'],
      activeSheet: '结果',
      cells: structuredClone(sheetCells.结果),
      sheetCells: structuredClone(sheetCells),
      definedNames: [],
      mergedRanges: { 输入: [], 结果: [] },
      objects: inference.objects,
    };
    const runtime = buildRuntimeModel(workbook, workbook.cells, {
      [inference.objects[0].id]: { type: 'normal', mean: 1000, standardDeviation: 1 },
      [inference.objects[1].id]: { type: 'normal', mean: 0.1, standardDeviation: 0.01 },
    });
    const sampled = {
      [inference.objects[0].id]: 1200,
      [inference.objects[1].id]: 0.25,
    };
    expect(runtime.evaluate(sampled)).toEqual({ [inference.objects[2].id]: 1500 });
  });

  it('不把文本或公式单元格误判为可抽样输入', () => {
    const inference = inferModelObjects('xlsx-test', ['模型'], '模型', {
      模型: {
        A1: { value: '标签' },
        B1: { value: '文本' },
        C1: { value: 2, formula: '=1+1' },
        D1: { value: 4, formula: '=C1*2' },
      },
    });
    expect(inference.objects.filter((item) => item.kind === 'assumption')).toHaveLength(0);
    expect(inference.objects.filter((item) => item.kind === 'forecast').map((item) => item.address)).toEqual(['C1', 'D1']);
  });
});
