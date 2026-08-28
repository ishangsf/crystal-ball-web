import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION } from '../src/engine/simulation';
import { hashRuntimeModel } from '../src/engine/lineage';
import { analyzeOptimization, type OptimizationDefinition, type OptimizationResult } from '../src/engine/optimization';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);
const modelHash = hashRuntimeModel(runtime);

function session(optimizationResult?: OptimizationResult) {
  return {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    optimizationResult,
  };
}

function result(twoObjectives = false): OptimizationResult {
  const definition: OptimizationDefinition = {
    id: twoObjectives ? 'snapshot-dual' : 'snapshot-single',
    name: twoObjectives ? '双目标快照' : '单目标快照',
    variables: [{ id: 'x', name: '投入', values: [0, 1, 2] }],
    objective: { forecastId: 'benefit', direction: 'maximize' },
    ...(twoObjectives ? {
      objectives: [
        { forecastId: 'benefit', direction: 'maximize' as const },
        { forecastId: 'risk', direction: 'minimize' as const },
      ],
    } : {}),
    constraints: [],
  };
  return analyzeOptimization(definition, ({ x }) => ({ benefit: x, risk: x }), {
    lineage: {
      sourceModelId: workbook.id,
      sourceModelName: workbook.name,
      modelHash,
      engineVersion: ENGINE_VERSION,
    },
  });
}

function documentWith(resultSnapshot?: OptimizationResult) {
  return createOpenModelDocument(workbook, session(resultSnapshot), new Date('2026-08-21T00:00:00.000Z'));
}

describe('.cbw.json 1.4.0 优化结果快照', () => {
  it('完成的单/双目标结果在保存和解析后保留来源、配置、评估、best/Pareto，并与输入深拷贝', () => {
    for (const original of [result(false), result(true)]) {
      const document = documentWith(original);
      const restored = parseOpenModelDocument(JSON.stringify(document));
      const snapshot = restored.results.optimization;

      expect(restored.schemaVersion).toBe('1.4.0');
      expect(snapshot).toEqual(original);
      expect(snapshot).not.toBe(original);
      expect(snapshot?.definition).not.toBe(original.definition);
      expect(snapshot?.evaluations).not.toBe(original.evaluations);
      expect(snapshot?.best).not.toBe(original.best);
      expect(snapshot?.paretoFrontier).not.toBe(original.paretoFrontier);
      expect(snapshot).toMatchObject({
        sourceModelId: workbook.id,
        sourceModelName: workbook.name,
        modelHash,
        engineVersion: ENGINE_VERSION,
        randomness: 'none',
        configuration: { algorithm: 'deterministic-grid', evaluationOrder: 'cartesian-model-order' },
      });
      expect(snapshot?.evaluations).toHaveLength(original.evaluatedCombinations);
      expect(snapshot?.best).toEqual(original.best);
      expect(snapshot?.paretoFrontier).toEqual(original.paretoFrontier);

      original.definition.name = '调用后改变';
      original.evaluations[0]!.values.x = 99;
      expect(snapshot?.definition.name).not.toBe('调用后改变');
      expect(snapshot?.evaluations[0]?.values.x).not.toBe(99);
    }
  });

  it('1.0 至 1.3 的模型迁移到 1.4.0 时不凭空生成优化结果', () => {
    const current = documentWith();
    const versions = ['1.0.0', '1.1.0', '1.2.0', '1.3.0'] as const;
    for (const schemaVersion of versions) {
      const legacy = structuredClone(current) as Record<string, unknown>;
      legacy.schemaVersion = schemaVersion;
      delete legacy.results;
      if (schemaVersion === '1.0.0') {
        const legacyWorkbook = structuredClone(current.workbook) as Record<string, unknown>;
        legacyWorkbook.cells = workbook.cells;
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
    }
  });

  it('完整无可行审计允许持久化，但明确保留空 best 和 Pareto，不伪造最优解', () => {
    const noFeasible = analyzeOptimization({
      id: 'snapshot-no-feasible', name: '无可行快照',
      variables: [{ id: 'x', name: '投入', values: [0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: 1 }],
    }, ({ x }) => ({ score: x, gate: 0 }), {
      lineage: { sourceModelId: workbook.id, sourceModelName: workbook.name, modelHash, engineVersion: ENGINE_VERSION },
    });
    const restored = parseOpenModelDocument(JSON.stringify(documentWith(noFeasible)));

    expect(restored.results.optimization).toMatchObject({
      feasibleCombinations: 0,
      best: null,
      paretoFrontier: [],
      evaluatedCombinations: 2,
      totalCombinations: 2,
    });
  });

  it('取消、部分评估、非有限、谱系/配置/计数不一致及伪 best/Pareto 都以中文诊断拒绝', () => {
    const complete = result(true);
    const cases: Array<[string, OptimizationResult, string]> = [
      ['取消', { ...complete, stopped: true, best: null, paretoFrontier: [] }, '已取消或未完成的优化结果不得保存为快照'],
      ['部分评估', { ...complete, evaluatedCombinations: 2, evaluations: complete.evaluations.slice(0, 2) }, '网格快照尚未完成全部组合评估'],
      ['非有限', { ...complete, evaluations: complete.evaluations.map((item, index) => index === 0 ? { ...item, objectiveValue: Number.NaN } : item) }, '主目标值必须是有限数值'],
      ['模型哈希缺失', { ...complete, modelHash: '' }, '优化快照 modelHash 不能为空'],
      ['配置不一致', { ...complete, configuration: { ...complete.configuration, objectiveCount: 1 } }, '优化快照目标数量与定义不一致'],
      ['组合计数不一致', { ...complete, totalCombinations: 99 }, '优化快照组合总数与定义不一致'],
      ['伪 best', { ...complete, best: { ...complete.best!, values: { x: 99 } } }, '最优解必须是同一优化运行中的可行评估'],
      ['伪 Pareto', { ...complete, paretoFrontier: [{ ...complete.best!, values: { x: 99 } }] }, 'Pareto 前沿必须由同一优化运行中的可行评估组成'],
    ];

    for (const [name, invalid, diagnostic] of cases) {
      expect(() => documentWith(invalid), name).toThrow(diagnostic);
    }
    expect(() => documentWith({ ...complete, sourceModelId: 'other-model' })).toThrow('优化快照来源模型必须与文档 metadata 一致');
    expect(() => documentWith({ ...complete, engineVersion: 'other-engine' })).toThrow('优化快照引擎版本必须与文档 runtime 一致');
  });
});
