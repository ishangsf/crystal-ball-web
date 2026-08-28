import { describe, expect, it } from 'vitest';
import { forecastMultipleLinearRegression, forecastTimeSeries, type MultipleLinearRegressionResult, type PredictorResult, type TimeSeriesResult } from '../src/engine/timeSeries';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import type { CellData, ModelObject, SheetCellMap, WorkbookModel } from '../src/types';

const timeSeriesValues = [120, 126, 131, 139, 145, 153, 160, 168, 176, 185];
const regressionPeriods = Array.from({ length: 10 }, (_, index) => index + 1);
const regressionDriverOne = Array.from({ length: 10 }, (_, index) => index + 1);
const regressionDriverTwo = [2, 1, 3, 2, 4, 3, 5, 4, 6, 5];
const regressionTarget = regressionDriverOne.map((value, index) => 10 + 2 * value - 1.5 * regressionDriverTwo[index]! + [0.2, -0.1, 0.3, -0.2, 0.1, -0.3, 0.15, -0.05, 0.25, -0.15][index]!);

const object = (id: string, address: string, name: string, kind: ModelObject['kind'], sheet: string): ModelObject => ({ id, address, name, kind, sheet });
const cell = (value: string | number, kind?: CellData['kind']): CellData => ({ value, ...(kind ? { kind } : {}) });

const workbook: WorkbookModel = {
  id: 'predictor-workbook',
  name: '预测快照测试工作簿',
  file: 'predictor-fixture.xlsx',
  category: '测试',
  description: '预测结果持久化测试数据。',
  sheets: ['Forecasts', 'Regression'],
  activeSheet: 'Forecasts',
  cells: {},
  objects: [
    object('forecast-series', 'B2', '销售额', 'forecast', 'Forecasts'),
    object('regression-target', 'B2', '目标值', 'forecast', 'Regression'),
  ],
};

function sourceCells(): SheetCellMap {
  return {
    Forecasts: Object.fromEntries(timeSeriesValues.map((value, index) => [`B${index + 2}`, cell(value)])),
    Regression: Object.fromEntries([
      ['A1', cell('期间')], ['B1', cell('目标值')], ['C1', cell('驱动一')], ['D1', cell('驱动二')],
      ...regressionPeriods.map((period, index) => [`A${index + 2}`, cell(period)]),
      ...regressionTarget.map((value, index) => [`B${index + 2}`, cell(value)]),
      ...regressionDriverOne.map((value, index) => [`C${index + 2}`, cell(value)]),
      ...regressionDriverTwo.map((value, index) => [`D${index + 2}`, cell(value)]),
    ]),
  };
}

function session(result?: PredictorResult, sheetCells = sourceCells()) {
  return {
    sheetCells,
    objects: workbook.objects,
    assumptionDistributions: {},
    correlations: [],
    predictorResult: result,
  };
}

function timeSeriesResult(): TimeSeriesResult {
  return forecastTimeSeries({
    id: 'sales-series',
    name: '销售额趋势',
    values: timeSeriesValues,
    horizon: 3,
    method: 'linear-trend',
    confidenceLevel: 0.95,
    source: {
      workbookId: workbook.id,
      sheet: 'Forecasts',
      range: 'Forecasts!B2:B11',
      seriesId: 'forecast-series',
      unit: '件',
      periodLabels: timeSeriesValues.map((_, index) => `P${index + 1}`),
    },
  });
}

function regressionResult(): MultipleLinearRegressionResult {
  return forecastMultipleLinearRegression({
    id: 'salary-regression',
    name: '工资回归',
    dependent: { id: 'B', name: '目标值', values: regressionTarget },
    predictors: [
      { id: 'C', name: '驱动一', values: regressionDriverOne, futureValues: [11, 12, 13] },
      { id: 'D', name: '驱动二', values: regressionDriverTwo, futureValues: [6, 7, 8] },
    ],
    horizon: 3,
    confidenceLevel: 0.95,
    source: {
      workbookId: workbook.id,
      sheet: 'Regression',
      range: 'Regression!A1:D11',
      seriesId: 'regression-target',
    },
  });
}

function documentWith(result?: PredictorResult, sheetCells = sourceCells()) {
  return createOpenModelDocument(workbook, session(result, sheetCells), new Date('2026-08-21T00:00:00.000Z'));
}

describe('.cbw.json 预测结果快照', () => {
  it('保存并解析真实单序列和多元回归结果，保留来源谱系、完整结构和深拷贝', () => {
    for (const original of [timeSeriesResult(), regressionResult()]) {
      const restored = parseOpenModelDocument(JSON.stringify(documentWith(original)));
      const snapshot = restored.results.predictor;

      expect(snapshot).toEqual(original);
      expect(snapshot).not.toBe(original);
      expect(snapshot?.definition).not.toBe(original.definition);
      expect(snapshot?.source).not.toBe(original.source);
      expect(snapshot?.forecasts).not.toBe(original.forecasts);
      expect(snapshot).toMatchObject({
        runId: expect.stringMatching(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/i),
        modelHash: expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/i),
        resultVersion: '1.0.0',
        engineVersion: '0.2.0',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      });
      expect(snapshot?.source.workbookId).toBe(workbook.id);
      expect(snapshot?.source.seriesId).toBe(original.source.seriesId);

      if (snapshot?.selectedMethod === 'multiple-linear-regression') {
        expect(snapshot.coefficients).toHaveLength(3);
        expect(snapshot.predictorForecasts.C).toHaveLength(3);
        expect(snapshot.predictorMethods).toEqual({ C: { source: 'provided' }, D: { source: 'provided' } });
      } else {
        expect(snapshot?.fittedValues).toHaveLength(timeSeriesValues.length);
        expect(snapshot?.residuals).toHaveLength(timeSeriesValues.length);
        expect(snapshot?.source.periodLabels).toEqual(timeSeriesValues.map((_, index) => `P${index + 1}`));
      }

      original.definition.name = '调用后改变';
      original.forecasts[0]!.value = 999;
      expect(snapshot?.definition.name).not.toBe('调用后改变');
      expect(snapshot?.forecasts[0]?.value).not.toBe(999);
    }
  });

  it('拒绝非有限值、谱系伪造、定义篡改和结果数组长度变化', () => {
    const timeSeries = timeSeriesResult();
    const regression = regressionResult();
    const cases: Array<[string, PredictorResult, string]> = [
      ['非有限预测区间', { ...timeSeries, forecasts: [{ ...timeSeries.forecasts[0]!, value: Number.NaN }, ...timeSeries.forecasts.slice(1)] }, '必须仅包含有限的 JSON 安全值'],
      ['伪造 runId', { ...timeSeries, runId: 'predictor-invalid' }, 'runId 格式无效'],
      ['伪造引擎版本', { ...timeSeries, engineVersion: 'other-engine' as '0.2.0' }, 'engineVersion 必须与文档 runtime 一致'],
      ['伪造模型哈希', { ...timeSeries, modelHash: 'fnv1a64:0123456789abcdef' }, 'modelHash 与定义不一致'],
      ['预测周期长度', { ...timeSeries, forecasts: timeSeries.forecasts.slice(0, 2) }, '期间数量无效'],
      ['历史值长度', { ...timeSeries, fittedValues: timeSeries.fittedValues.slice(0, -1) }, 'fittedValues 长度或数值无效'],
      ['回归系数长度', { ...regression, coefficients: regression.coefficients.slice(0, 2) }, '回归系数数量无效'],
      ['回归驱动预测长度', { ...regression, predictorForecasts: { ...regression.predictorForecasts, C: regression.predictorForecasts.C.slice(0, 2) } }, '自变量“C”期间数量无效'],
    ];

    for (const [name, invalid, diagnostic] of cases) {
      expect(() => documentWith(invalid), name).toThrow(diagnostic);
    }

    expect(() => documentWith({ ...timeSeries, definition: { ...timeSeries.definition, horizon: 4 } })).toThrow(/期间数量无效|无法由定义重算/);
    expect(() => documentWith({ ...regression, definition: { ...regression.definition, predictors: [{ ...regression.definition.predictors[0]!, id: 'X' }, regression.definition.predictors[1]!] } })).toThrow('自变量“X”');
  });

  it('拒绝来源工作簿、区域内容、区域标识和来源结构不一致', () => {
    const original = timeSeriesResult();
    expect(() => documentWith({ ...original, source: { ...original.source, workbookId: 'other-workbook' } })).toThrow('来源 workbookId 必须与文档 metadata.id 一致');
    expect(() => documentWith({ ...original, source: { ...original.source, seriesId: 'missing-series' } })).toThrow('来源 seriesId 必须对应模型对象');
    expect(() => documentWith({ ...original, definition: { ...original.definition, source: { ...original.definition.source!, range: 'Forecasts!B2:B10' } } })).toThrow('definition.source 与结果 source 不一致');

    const changedCells = sourceCells();
    changedCells.Forecasts!['B6'] = cell(999);
    expect(() => documentWith(original, changedCells)).toThrow('来源 range 与时间序列定义观测值不一致');

    const regression = regressionResult();
    const changedRegressionCells = sourceCells();
    changedRegressionCells.Regression!['C5'] = cell(999);
    expect(() => documentWith(regression, changedRegressionCells)).toThrow('回归来源区域与自变量“C”观测值不一致');
  });

  it('1.0 至 1.3 迁移到 1.4.0 时不生成 predictor 结果', () => {
    const current = documentWith();
    for (const schemaVersion of ['1.0.0', '1.1.0', '1.2.0', '1.3.0'] as const) {
      const legacy = structuredClone(current) as Record<string, unknown>;
      legacy.schemaVersion = schemaVersion;
      delete legacy.results;
      if (schemaVersion === '1.0.0') {
        const legacyWorkbook = structuredClone(current.workbook) as Record<string, unknown>;
        legacyWorkbook.cells = current.workbook.sheetCells.Forecasts;
        delete legacyWorkbook.sheetCells;
        delete legacyWorkbook.definedNames;
        delete legacyWorkbook.mergedRanges;
        legacy.workbook = legacyWorkbook;
        delete (legacy.model as Record<string, unknown>).correlations;
      } else if (schemaVersion === '1.1.0') {
        const legacyWorkbook = structuredClone(current.workbook) as Record<string, unknown>;
        delete legacyWorkbook.definedNames;
        delete legacyWorkbook.mergedRanges;
        legacy.workbook = legacyWorkbook;
        delete (legacy.model as Record<string, unknown>).correlations;
      } else if (schemaVersion === '1.2.0') {
        delete (legacy.model as Record<string, unknown>).correlations;
      }

      const restored = parseOpenModelDocument(JSON.stringify(legacy));
      expect(restored.schemaVersion, schemaVersion).toBe('1.4.0');
      expect(restored.results).toEqual({});
      expect(restored.results.predictor).toBeUndefined();
    }
  });
});
