import { describe, expect, it } from 'vitest';
import {
  analyzeOptimization,
  type OptimizationDefinition,
  type OptimizationResult,
} from '../src/engine/optimization';
import { fitDistributions, fitDistributionsBatch } from '../src/engine/fitting';
import { ENGINE_VERSION } from '../src/engine/simulation';
import { hashRuntimeModel } from '../src/engine/lineage';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { generateOptimizationExport } from '../src/report/optimizationExport';

const lineage = {
  sourceModelId: 'ana-specialized-model',
  sourceModelName: 'ANA 专项模型',
  modelHash: 'fnv1a64:0123456789abcdef',
  engineVersion: ENGINE_VERSION,
};

function optimizationDefinition(): OptimizationDefinition {
  return {
    id: 'ana-specialized-optimization',
    name: '目标方向与 Pareto 审计',
    variables: [{ id: 'x', name: '决策 X', values: [0, 1, 2] }],
    objective: { forecastId: 'distance', direction: 'target', targetValue: 10 },
    objectives: [
      { forecastId: 'distance', direction: 'target', targetValue: 10 },
      { forecastId: 'risk', direction: 'minimize' },
    ],
    constraints: [],
  };
}

function optimizationResult(): OptimizationResult {
  return analyzeOptimization(optimizationDefinition(), ({ x }) => ({
    distance: [7, 10, 13][x]!,
    risk: [3, 2, 1][x]!,
  }), { lineage });
}

describe('ANA-004/ANA-001 专项边界审计', () => {
  it('目标方向、Pareto、导出与结果谱系来自同一完整优化运行', () => {
    const result = optimizationResult();

    expect(result.best?.values).toEqual({ x: 1 });
    expect(result.paretoFrontier.map((item) => item.values)).toEqual([{ x: 1 }, { x: 2 }]);
    expect(result.paretoFrontier.every((item) => result.evaluations.includes(item) || result.evaluations.some((source) => source.values.x === item.values.x))).toBe(true);

    const exported = generateOptimizationExport({ result, workbookName: 'ANA 专项.xlsx' });
    expect(exported.csv).toContain('方向,target');
    expect(exported.csv).toContain('目标值,10');
    expect(exported.csv).toContain('Pareto 前沿');
    expect(exported.csv).toContain(result.optimizationRunId);
    expect(exported.csv).toContain('不是 Oracle 或 OptQuest 结果');
    expect(exported.html).toContain(result.modelHash);
  });

  it('完成结果快照保留模型来源、目标配置、best 与 Pareto，且不与调用方别名', () => {
    const workbook = workbooks[0]!;
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const result = analyzeOptimization({
      ...optimizationDefinition(),
      id: workbook.id,
      name: workbook.name,
    }, ({ x }) => ({
      distance: [7, 10, 13][x]!,
      risk: [3, 2, 1][x]!,
    }), {
      lineage: {
        sourceModelId: workbook.id,
        sourceModelName: workbook.name,
        modelHash: hashRuntimeModel(runtime),
        engineVersion: ENGINE_VERSION,
      },
    });
    const document = createOpenModelDocument(workbook, {
      sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
      objects: workbook.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      correlations: [],
      optimizationResult: result,
    }, new Date('2026-08-21T00:00:00.000Z'));
    const restored = parseOpenModelDocument(JSON.stringify(document)).results.optimization;

    expect(restored).toEqual(result);
    expect(restored).not.toBe(result);
    expect(restored?.definition).not.toBe(result.definition);
    expect(restored?.evaluations).not.toBe(result.evaluations);
    expect(restored?.sourceModelId).toBe(workbook.id);
    expect(restored?.best?.values).toEqual({ x: 1 });
    expect(restored?.paretoFrontier.map((item) => item.values)).toEqual([{ x: 1 }, { x: 2 }]);

    result.definition.name = '调用方修改';
    result.evaluations[0]!.values.x = 99;
    expect(restored?.definition.name).toBe(workbook.name === '调用方修改' ? '调用方修改' : result.definition.name === '调用方修改' ? workbook.name : restored.definition.name);
    expect(restored?.evaluations[0]?.values.x).not.toBe(99);
  });

  it('拟合置信区间按有限性与顺序返回，无法解析的候选显式保留逐参数空区间', () => {
    const normal = fitDistributions([-2, -1, 0, 1, 2, 3, 4, 5], ['normal'], false, 0.9)[0]!;
    expect(normal.parameterConfidenceDiagnostic).toBeNull();
    normal.parameters.forEach((parameter, index) => {
      const interval = normal.parameterConfidenceIntervals[index];
      expect(interval).not.toBeNull();
      expect(interval?.every(Number.isFinite)).toBe(true);
      expect(interval?.[0]).toBeLessThanOrEqual(parameter);
      expect(interval?.[1]).toBeGreaterThanOrEqual(parameter);
    });

    const uniform = fitDistributions([0, 1, 2, 3, 4, 5], ['uniform'], false, 0.9)[0]!;
    expect(uniform.parameterConfidenceIntervals).toEqual([null, null]);
    expect(uniform.parameterConfidenceDiagnostic).toContain('没有可靠');

    const poisson = fitDistributions([0, 1, 1, 2, 2, 3, 4, 5], ['poisson'], false, 0.95)[0]!;
    const poissonInterval = poisson.parameterConfidenceIntervals[0];
    expect(poisson.parameterConfidenceDiagnostic).toBeNull();
    expect(poissonInterval).not.toBeNull();
    expect(poissonInterval?.[0]).toBeLessThanOrEqual(poisson.parameters[0]!);
    expect(poissonInterval?.[1]).toBeGreaterThanOrEqual(poisson.parameters[0]!);
  });

  it('批量拟合保持来源隔离与深拷贝，并对极端有限输入只返回可审计结果', () => {
    const source = [
      { id: 'a', name: '序列 A', values: [10, 11, 12, 13], source: { workbookId: 'book', sheet: '数据', range: '数据!A1:A4', seriesId: 'A' } },
      { id: 'b', name: '序列 B', values: [100, 101, 102, 103], source: { workbookId: 'book', sheet: '数据', range: '数据!B1:B4', seriesId: 'B' } },
    ];
    const results = fitDistributionsBatch(source, ['normal', 'uniform'], false, 0.95);

    expect(results.map((item) => item.id)).toEqual(['a', 'b']);
    expect(results[0]?.results.find((item) => item.id === 'normal')?.parameters[0]).toBe(11.5);
    expect(results[1]?.results.find((item) => item.id === 'normal')?.parameters[0]).toBe(101.5);
    source[0]!.source.range = '调用方修改';
    expect(results[0]?.source?.range).toBe('数据!A1:A4');

    const extreme = fitDistributionsBatch([
      { id: 'min', name: '极小', values: [Number.MIN_VALUE, Number.MIN_VALUE * 2, Number.MIN_VALUE * 3, Number.MIN_VALUE * 4] },
      { id: 'max', name: '极大', values: [Number.MAX_VALUE / 4, Number.MAX_VALUE / 3, Number.MAX_VALUE / 2, Number.MAX_VALUE / 1.1] },
    ], ['normal', 'uniform', 'triangular', 'beta', 'weibull', 'poisson']);

    for (const batch of extreme) {
      for (const candidate of batch.results) {
        expect(Number.isFinite(candidate.statistic)).toBe(true);
        expect(Number.isFinite(candidate.quality)).toBe(true);
        expect(candidate.parameters.every(Number.isFinite)).toBe(true);
        expect(candidate.parameterConfidenceIntervals.every((interval) => interval === null || interval.every(Number.isFinite))).toBe(true);
      }
      if (batch.results.length === 0) expect(batch.diagnostics.length).toBeGreaterThan(0);
    }
  });
});
