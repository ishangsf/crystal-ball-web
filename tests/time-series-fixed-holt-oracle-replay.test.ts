import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { forecastTimeSeries, type HoltParameterSet, type TimeSeriesDefinition, type TimeSeriesResult } from '../src/engine/timeSeries';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import type { WorkbookModel } from '../src/types';

const values = [
  15405, 12872, 22852, 15629, 11850, 13376, 19059, 15909, 15671, 16651,
  22208, 24070, 47546, 47714, 44845, 25148, 34960, 34400, 36178, 31586,
  41119, 36598, 44996, 26099, 30495, 37227, 30187, 41903, 50777, 46956,
  51015, 33840, 45262, 49783, 50721, 39621, 62190, 51687, 42225,
];
const parameters: HoltParameterSet = { alpha: 0.4369104502259221, beta: 0.015059409770449159 };
const evidence = JSON.parse(readFileSync('artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json', 'utf8')) as {
  scope: Record<string, boolean>;
  oracleResult: { bestMethod: { canonicalMethod: string; rmse: number; parameters: HoltParameterSet }; forecasts: Array<{ lower: number; value: number; upper: number }> };
};

function definition(overrides: Partial<TimeSeriesDefinition> = {}): TimeSeriesDefinition {
  return {
    id: 'shampoo-fixed-holt', name: 'Shampoo 固定 Holt 公开参数复放', values, horizon: 12, method: 'holt', confidenceLevel: 0.95,
    holtParameters: parameters,
    source: { workbookId: 'shampoo-fixed-holt-workbook', sheet: 'Model', range: 'Model!C4:C42', seriesId: 'Unit Sales' },
    ...overrides,
  };
}

describe('ANA-005 通用固定 Holt 参数合同', () => {
  it('合法固定alpha/beta跳过估计并在结果、定义和MethodComparison中深拷贝保留', () => {
    const supplied = { ...parameters };
    const result = forecastTimeSeries(definition({ holtParameters: supplied }));
    expect(result.selectedMethod).toBe('holt');
    expect(result.definition.holtParameters).toEqual(parameters);
    expect(result.definition.holtParameters).not.toBe(supplied);
    expect(result.holtModel).toEqual({ ...parameters, parameterSource: 'fixed', estimation: 'fixed-parameters' });
    expect(result.methodComparisons?.find(({ selected }) => selected)?.holtModel).toEqual(result.holtModel);
    supplied.alpha = 0.1;
    expect(result.definition.holtParameters).toEqual(parameters);
  });

  it('缺省Holt保持自主estimated，auto或其他方法不得携带固定参数', () => {
    const estimated = forecastTimeSeries(definition({ id: 'estimated-holt', holtParameters: undefined }));
    expect(estimated.holtModel).toMatchObject({ parameterSource: 'estimated', estimation: 'least-squares' });
    expect(estimated.methodComparisons?.find(({ selected }) => selected)?.holtModel?.parameterSource).toBe('estimated');
    for (const method of ['auto', 'naive', 'arima'] as const) {
      expect(() => forecastTimeSeries(definition({ id: `invalid-${method}`, method }))).toThrow(/固定 Holt 参数只能用于显式 Holt 方法|auto 不得携带固定参数/);
    }
  });

  it.each([
    { alpha: Number.NaN, beta: 0.1 }, { alpha: Number.POSITIVE_INFINITY, beta: 0.1 },
    { alpha: -0.0001, beta: 0.1 }, { alpha: 1.0001, beta: 0.1 },
    { alpha: 0.1, beta: Number.NaN }, { alpha: 0.1, beta: Number.NEGATIVE_INFINITY },
    { alpha: 0.1, beta: -0.0001 }, { alpha: 0.1, beta: 1.0001 },
  ])('非有限或越界固定参数失败闭合：$alpha/$beta', (holtParameters) => {
    expect(() => forecastTimeSeries(definition({ holtParameters }))).toThrow(/固定 Holt 参数 alpha\/beta 必须是 0 到 1 之间的有限数值/);
  });

  it('Shampoo公开alpha/beta固定回放的RMSE及12期区间逐项Object.is Oracle证据', () => {
    const result = forecastTimeSeries(definition());
    expect(evidence.oracleResult.bestMethod).toMatchObject({ canonicalMethod: 'double-exponential-smoothing', parameters });
    expect(Object.is(result.metrics.rmse, evidence.oracleResult.bestMethod.rmse)).toBe(true);
    expect(result.forecasts).toHaveLength(12);
    result.forecasts.forEach((point, index) => {
      const oracle = evidence.oracleResult.forecasts[index]!;
      expect(Object.is(point.value, oracle.value), `forecast ${index}`).toBe(true);
      expect(Object.is(point.lower, oracle.lower), `lower ${index}`).toBe(true);
      expect(Object.is(point.upper, oracle.upper), `upper ${index}`).toBe(true);
    });
    expect(evidence.scope).toMatchObject({ sourceWorkbookReadOnly: true, sourceWorkbookWritten: false, oraclePrivatePayloadRead: false, oraclePrivatePayloadInterpreted: false, autonomousRuntimeDependencyOnOracle: false });
    expect(JSON.stringify(result)).not.toMatch(/CB_DATA_|CBCR_|Oracle runtime|oracle-gold|oracleParity/i);
  });

  it('固定参数改变模型身份，openModel深拷贝恢复且参数/结果篡改拒绝', () => {
    const first = forecastTimeSeries(definition());
    const second = forecastTimeSeries(definition({ holtParameters: { ...parameters, alpha: parameters.alpha + 0.01 } }));
    expect(second.modelHash).not.toBe(first.modelHash);
    expect(second.runId).not.toBe(first.runId);
    const workbook: WorkbookModel = {
      id: 'shampoo-fixed-holt-workbook', name: 'Shampoo固定Holt', file: 'shampoo-fixed-holt.cbw.json', category: '测试', description: '公开固定参数复放',
      sheets: ['Model'], activeSheet: 'Model', cells: {}, objects: [{ id: 'Unit Sales', address: 'C4', name: 'Unit Sales', kind: 'forecast', sheet: 'Model' }],
    };
    const sheetCells = { Model: Object.fromEntries(values.map((value, index) => [`C${index + 4}`, { value }])) };
    const document = createOpenModelDocument(workbook, { sheetCells, objects: workbook.objects, assumptionDistributions: {}, correlations: [], predictorResult: first }, new Date('2026-08-27T00:00:00.000Z'));
    const restored = parseOpenModelDocument(JSON.stringify(document));
    expect(restored.results.predictor).toEqual(first);
    expect((restored.results.predictor as TimeSeriesResult).definition.holtParameters).not.toBe(first.definition.holtParameters);

    const parameterTamper = structuredClone(document);
    (parameterTamper.results.predictor as TimeSeriesResult).definition.holtParameters!.alpha += 0.01;
    expect(() => parseOpenModelDocument(JSON.stringify(parameterTamper))).toThrow(/预测结果|Holt|参数|自主重算|无效/);
    const resultTamper = structuredClone(document);
    (resultTamper.results.predictor as TimeSeriesResult).forecasts[0]!.value += 1;
    expect(() => parseOpenModelDocument(JSON.stringify(resultTamper))).toThrow(/预测结果|自主重算|无效/);
  });
});
