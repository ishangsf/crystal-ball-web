import { describe, expect, it } from 'vitest';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { correlationDefinitionsToValues, correlationValuesToDefinitions, createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';

describe('开放模型格式', () => {
  it('生成并重新读取 .cbw.json 模型', () => {
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const sheetCells = Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}]));
    const document = createOpenModelDocument(workbook, {
      sheetCells,
      objects: workbook.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      correlations: [{ assumptionIds: ['gjb-rc-a1', 'gjb-rc-a2'], coefficient: 0.8 }],
    }, new Date('2026-08-11T00:00:00.000Z'));

    const restored = parseOpenModelDocument(JSON.stringify(document));
    expect(restored.format).toBe('cbw');
    expect(restored.schemaVersion).toBe('1.4.0');
    expect(restored.workbook.sheetCells.需求影响模型.C10.formula).toBe('=C5*C8*C6*(1-C7)');
    expect(restored.workbook.definedNames).toEqual([]);
    expect(restored.workbook.mergedRanges.需求影响模型).toEqual([]);
    expect(restored.model.objects).toHaveLength(workbook.objects.length);
    expect(restored.model.assumptionDistributions['gjb-rc-a1'].type).toBe('triangular');
    expect(restored.model.correlations).toEqual([{ assumptionIds: ['gjb-rc-a1', 'gjb-rc-a2'], coefficient: 0.8 }]);
  });

  it('拒绝不受支持的模型版本', () => {
    expect(() => parseOpenModelDocument(JSON.stringify({ format: 'cbw', schemaVersion: '9.0.0' }))).toThrow(
      '当前仅支持模型规范 1.4.0、1.5.0、1.6.0、1.7.0、1.8.0、1.9.0 和 1.10.0。',
    );
  });

  it('拒绝无效的合并区域和定义名称作用域', () => {
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const document = createOpenModelDocument(workbook, {
      sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
      objects: workbook.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      mergedRanges: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? ['A1'] : []])),
      definedNames: [{ name: '增长率', formula: '=1', scopeSheet: '不存在' }],
    });

    expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow(/工作表作用域不存在|合并区域/);
  });

  it('把 1.0.0 单工作表单元格映射迁移为分层结构', () => {
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const legacy = {
      format: 'cbw',
      schemaVersion: '1.0.0',
      metadata: { id: workbook.id, name: workbook.name, createdAt: '2026-08-11T00:00:00.000Z', updatedAt: '2026-08-11T00:00:00.000Z', source: 'native' },
      workbook: { fileName: workbook.file, sheets: workbook.sheets, activeSheet: workbook.activeSheet, cells: workbook.cells },
      model: { objects: workbook.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) },
      runtime: { engineVersion: '0.1.0' },
    };

    const restored = parseOpenModelDocument(JSON.stringify(legacy));
    expect(restored.schemaVersion).toBe('1.4.0');
    expect(restored.results).toEqual({});
    expect(restored.workbook.sheetCells.需求影响模型.C5.value).toBe(0.16);
    expect(restored.workbook.sheetCells.需求基线 ?? {}).toEqual({});
    expect(restored.workbook.mergedRanges.需求基线 ?? []).toEqual([]);
    expect(restored.model.correlations).toEqual([]);
  });

  it('把 1.1.0 工作簿迁移并初始化互操作结构', () => {
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const previous = {
      format: 'cbw',
      schemaVersion: '1.1.0',
      metadata: { id: workbook.id, name: workbook.name, createdAt: '2026-08-11T00:00:00.000Z', updatedAt: '2026-08-11T00:00:00.000Z', source: 'native' },
      workbook: { fileName: workbook.file, sheets: workbook.sheets, activeSheet: workbook.activeSheet, sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])) },
      model: { objects: workbook.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) },
      runtime: { engineVersion: '0.1.0' },
    };

    const restored = parseOpenModelDocument(JSON.stringify(previous));
    expect(restored.schemaVersion).toBe('1.4.0');
    expect(restored.results).toEqual({});
    expect(restored.workbook.definedNames).toEqual([]);
    expect(restored.workbook.mergedRanges).toEqual(Object.fromEntries(workbook.sheets.map((sheet) => [sheet, []])));
    expect(restored.model.correlations).toEqual([]);
  });

  it('把 1.2.0 模型迁移并初始化相关性定义', () => {
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const previous = {
      format: 'cbw', schemaVersion: '1.2.0',
      metadata: { id: workbook.id, name: workbook.name, createdAt: '2026-08-11T00:00:00.000Z', updatedAt: '2026-08-11T00:00:00.000Z', source: 'native' },
      workbook: { fileName: workbook.file, sheets: workbook.sheets, activeSheet: workbook.activeSheet, sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])), definedNames: [], mergedRanges: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, []])) },
      model: { objects: workbook.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) },
      runtime: { engineVersion: '0.1.0' },
    };

    expect(parseOpenModelDocument(JSON.stringify(previous)).model.correlations).toEqual([]);
  });

  it('校验相关性引用、范围和重复定义', () => {
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const document = createOpenModelDocument(workbook, {
      sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
      objects: workbook.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      correlations: [
        { assumptionIds: ['gjb-rc-a1', 'gjb-rc-a2'], coefficient: 1.2 },
        { assumptionIds: ['gjb-rc-a2', 'gjb-rc-a1'], coefficient: 0.4 },
        { assumptionIds: ['gjb-rc-a1', 'missing'], coefficient: 0.2 },
      ],
    });

    expect(() => parseOpenModelDocument(JSON.stringify(document))).toThrow(/介于 -1 与 1|重复|不存在的假设/);
  });

  it('在相关性键值映射和开放定义之间无损转换', () => {
    const definitions = correlationValuesToDefinitions({ 'gjb-rc-a1::gjb-rc-a2': 0.8 });
    expect(definitions).toEqual([{ assumptionIds: ['gjb-rc-a1', 'gjb-rc-a2'], coefficient: 0.8 }]);
    expect(correlationDefinitionsToValues([{ assumptionIds: ['gjb-rc-a2', 'gjb-rc-a1'], coefficient: -0.25 }])).toEqual({ 'gjb-rc-a1::gjb-rc-a2': -0.25 });
  });
});
