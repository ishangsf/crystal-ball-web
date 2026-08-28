import { describe, expect, it } from 'vitest';
import { runSimulation } from '../src/engine/simulation';
import { workbooks } from '../src/fixtures';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';

const expectedIds = [
  'gjb-requirement-change',
  'gjb-schedule-risk',
  'gjb-quality-defects',
  'gjb-effort-cost',
  'gjb-baseline-integrity',
  'gjb-review-vv',
  'gjb-defect-density-quantification',
] as const;

type ExpectedId = typeof expectedIds[number];

const expectedCatalogContracts = {
  'gjb-requirement-change': {
    sheets: ['需求影响模型', '需求基线', '变更审计'],
    objectIds: ['gjb-rc-a1', 'gjb-rc-a2', 'gjb-rc-d1', 'gjb-rc-f1', 'gjb-rc-f2'],
  },
  'gjb-schedule-risk': {
    sheets: ['进度风险模型', '里程碑计划', '风险处置'],
    objectIds: ['gjb-sr-a1', 'gjb-sr-a2', 'gjb-sr-d1', 'gjb-sr-f1', 'gjb-sr-f2'],
  },
  'gjb-quality-defects': {
    sheets: ['质量模型', '缺陷统计', '测试验证'],
    objectIds: ['gjb-qd-a1', 'gjb-qd-a2', 'gjb-qd-d1', 'gjb-qd-f1', 'gjb-qd-f2'],
  },
  'gjb-effort-cost': {
    sheets: ['工作量模型', '工作包分解', '成本基线'],
    objectIds: ['gjb-ec-a1', 'gjb-ec-a2', 'gjb-ec-d1', 'gjb-ec-f1', 'gjb-ec-f2'],
  },
  'gjb-baseline-integrity': {
    sheets: ['配置基线模型', '配置项清单', '变更审计'],
    objectIds: ['gjb-bi-a1', 'gjb-bi-a2', 'gjb-bi-d1', 'gjb-bi-f1', 'gjb-bi-f2'],
  },
  'gjb-review-vv': {
    sheets: ['评审验证模型', '评审记录', '确认测试'],
    objectIds: ['gjb-vv-a1', 'gjb-vv-a2', 'gjb-vv-d1', 'gjb-vv-f1', 'gjb-vv-f2'],
  },
  'gjb-defect-density-quantification': {
    sheets: ['目标设置', '项目策划模拟', '阶段评审模拟', '研制总结'],
    objectIds: ['gjb-dd-a1', 'gjb-dd-a2', 'gjb-dd-a3', 'gjb-dd-d1', 'gjb-dd-f1', 'gjb-dd-f2', 'gjb-dd-f3'],
  },
} as const satisfies Record<ExpectedId, { sheets: readonly string[]; objectIds: readonly string[] }>;

const expectedForecastContracts = {
  'gjb-requirement-change': {
    addresses: ['C10', 'C11'],
    formulas: ['=C5*C8*C6*(1-C7)', '=C10/20'],
    cachedValues: [69.12, 3.4560000000000004],
  },
  'gjb-schedule-risk': {
    addresses: ['C10', 'C11'],
    formulas: ['=C8*(C5+C6)*(1-C7)', '=MAX(0,1-C10/C8)'],
    cachedValues: [91.8, 0.745],
  },
  'gjb-quality-defects': {
    addresses: ['C10', 'C11'],
    formulas: ['=C5*C8*(1-C6)^C7', '=MIN(1,1-C10/(C5*C8))'],
    cachedValues: [0.3499200000000003, 0.9941679999999999],
  },
  'gjb-effort-cost': {
    addresses: ['C10', 'C11'],
    formulas: ['=C5*C6*(1+C7)', '=C10*C8'],
    cachedValues: [2150.5, 3870900],
  },
  'gjb-baseline-integrity': {
    addresses: ['C10', 'C11'],
    formulas: ['=MAX(0,C5*(1-C6*C7))', '=MIN(1,1-C10/MAX(1,C5))'],
    cachedValues: [35.36, 0.864],
  },
  'gjb-review-vv': {
    addresses: ['C10', 'C11'],
    formulas: ['=C8*(1-C5)*(1-C6)^C7', '=MIN(1,1-C10/MAX(1,C8))'],
    cachedValues: [0.02634239999999999, 0.99978048],
  },
  'gjb-defect-density-quantification': {
    addresses: ['C13', 'C14', 'C15'],
    formulas: ['=C5*(1-C8)/C9', '=C6*(1-C8)/C10', '=C7*(1-C8)/C11'],
    cachedValues: [0.06, 0.32, 0.0192],
  },
} as const satisfies Record<ExpectedId, { addresses: readonly string[]; formulas: readonly string[]; cachedValues: readonly number[] }>;

const legacyExampleText = /Cell Phone|Sales Projection|Return on Investment|Inventory System|Critical Path|Loan Process|Toxic Waste|Shampoo|Cash Flow|Oracle|Crystal Ball|OptQuest|现金流|房地产|油田|兼容来源|产品预测|项目成本|示例|演示|Demo|Sample/i;

describe('GJB 5000B 内置模型目录', () => {
  it('提供七个具有独立工作表与对象合同的自主 GJB 5000B 业务模型', () => {
    expect(workbooks.map((book) => book.id)).toEqual(expectedIds);
    expect(workbooks).toHaveLength(7);

    for (const book of workbooks) {
      const expected = expectedCatalogContracts[book.id as ExpectedId];
      expect(expected, `[CATALOG] 未登记 ${book.id}`).toBeDefined();
      expect(book.name).toMatch(/^GJB 5000B /);
      expect(book.category).toMatch(/^GJB 5000B /);
      expect(book.description).toBeTruthy();
      expect(book.sourceFile).toBeUndefined();
      expect(book.source).toBeUndefined();
      expect(book.sourceFocus).toBeUndefined();
      expect(book.sheets).toEqual(expected.sheets);
      expect(book.objects.map((item) => item.id)).toEqual(expected.objectIds);
      expect(book.objects.filter((item) => item.kind === 'assumption')).toHaveLength(book.id === 'gjb-defect-density-quantification' ? 3 : 2);
      expect(book.objects.filter((item) => item.kind === 'decision')).toHaveLength(1);
      expect(book.objects.filter((item) => item.kind === 'forecast')).toHaveLength(book.id === 'gjb-defect-density-quantification' ? 3 : 2);
      expect(book.objects.every((item) => book.sheets.includes(item.sheet))).toBe(true);

      expect(JSON.stringify(book)).not.toMatch(legacyExampleText);
    }
  });

  it('七个模型的逐模型预测地址、缓存值和公式文本均可由公式引擎重算一致', () => {
    for (const book of workbooks) {
      const expected = expectedForecastContracts[book.id as ExpectedId];
      expect(expected).toBeDefined();

      const forecastObjects = book.objects.filter((item) => item.kind === 'forecast');
      const forecastAddresses = forecastObjects.map((item) => item.address);
      const cachedCells = forecastObjects.map((item) => book.sheetCells?.[item.sheet]?.[item.address]
        ?? (item.sheet === book.activeSheet && !book.sheetCells ? book.cells[item.address] : undefined));
      expect(forecastAddresses).toEqual(expected.addresses);
      expect(cachedCells.map((cell) => cell?.formula)).toEqual(expected.formulas);
      cachedCells.forEach((cell, index) => expect(cell?.value).toBeCloseTo(expected.cachedValues[index]!, 12));
      expect(cachedCells.every((cell) => cell?.kind === 'forecast')).toBe(true);

      const sourceSheetCells = Object.fromEntries(book.sheets.map((sheet) => [
        sheet,
        structuredClone(book.sheetCells?.[sheet] ?? (sheet === book.activeSheet ? book.cells : {})),
      ]));
      const recalculated = recalculateWorkbookCells(sourceSheetCells, {
        definedNames: book.definedNames,
        preserveValuesOnEvaluationError: false,
      });
      expect(recalculated.diagnostics).toEqual([]);
      forecastObjects.forEach((item, index) => {
        expect(recalculated.sheetCells[item.sheet]?.[item.address]?.value).toBeCloseTo(expected.cachedValues[index]!, 12);
        expect(recalculated.sheetCells[item.sheet]?.[item.address]?.formula).toBe(expected.formulas[index]);
      });
    }
  });

  it('每个内置模型均可启动真实仿真并保留完整结果谱系', () => {
    for (const book of workbooks) {
      const runtime = buildRuntimeModel(book, book.cells);
      const result = runSimulation(runtime, 8, 20260824, 'monte-carlo', undefined, 'below', true);

      expect(result.modelId).toBe(book.id);
      expect(result.modelName).toBe(book.name);
      expect(result.resultVersion).toBe('1.1.0');
      expect(result.engineVersion).toBe('0.2.0');
      expect(result.runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
      expect(result.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
      expect(result.seed).toBe(20260824);
      expect(result.requestedTrials).toBe(8);
      expect(result.completedTrials).toBe(8);
      expect(result.calculationErrors).toBe(0);
      expect(result.runConfiguration).toEqual({
        requestedTrials: 8,
        seed: 20260824,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection: 'below',
      });

      for (const forecast of Object.values(result.forecasts)) {
        expect(forecast.values).toHaveLength(8);
        expect(forecast.trialIndexes).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        expect(forecast.values.every(Number.isFinite)).toBe(true);
        expect(forecast.statistics.count).toBe(8);
        expect(Number.isFinite(forecast.statistics.mean)).toBe(true);
        expect(forecast.histogram.every((bin) => Number.isFinite(bin.count))).toBe(true);
      }
    }
  });
});
