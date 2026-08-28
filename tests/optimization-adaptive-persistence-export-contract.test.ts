import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION } from '../src/engine/simulation';
import { hashRuntimeModel } from '../src/engine/lineage';
import {
  analyzeOptimization,
  type AdaptiveOptimizationDefinition,
  type OptimizationResult,
} from '../src/engine/optimization';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { assertCompletedOptimizationResult, generateOptimizationExport } from '../src/report/optimizationExport';

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);
const lineage = {
  sourceModelId: workbook.id,
  sourceModelName: workbook.name,
  modelHash: hashRuntimeModel(runtime),
  engineVersion: ENGINE_VERSION,
};

function adaptiveResult(options: { impossible?: boolean; converged?: boolean } = {}): OptimizationResult {
  const definition: AdaptiveOptimizationDefinition = {
    id: options.converged ? 'adaptive-converged' : 'adaptive-snapshot',
    name: options.converged ? 'Adaptive 收敛结果' : 'Adaptive 快照结果',
    variables: [
      {
        id: 'x',
        name: '连续投入',
        range: options.converged ? { lower: 0.5, upper: 0.5 } : { lower: 0, upper: 1 },
        initialValue: 0.5,
      },
    ],
    objective: { forecastId: 'benefit', direction: 'maximize' },
    objectives: [
      { forecastId: 'benefit', direction: 'maximize' },
      { forecastId: 'risk', direction: 'minimize' },
    ],
    constraints: [{ forecastId: 'gate', operator: 'greater-than-or-equal', value: options.impossible ? 2 : 0.2 }],
  };
  return analyzeOptimization(definition, ({ x }) => ({ benefit: x, risk: x ** 2, gate: x }), {
    algorithm: 'deterministic-adaptive',
    maximumEvaluations: options.converged ? 20 : 32,
    lineage,
  });
}

function discreteAdaptiveResult(): OptimizationResult {
  const values = [0, 1, 2, 3];
  return analyzeOptimization({
    id: 'adaptive-discrete-exhaustive-fill',
    name: 'Adaptive 离散空间补齐',
    variables: [
      { id: 'x', name: 'X', values },
      { id: 'y', name: 'Y', values },
    ],
    objective: { forecastId: 'score', direction: 'maximize' },
    constraints: [],
  }, ({ x, y }) => ({ score: x + y }), {
    algorithm: 'deterministic-adaptive',
    maximumEvaluations: values.length ** 2,
    lineage,
  });
}

function session(optimizationResult?: OptimizationResult) {
  return {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    optimizationResult,
  };
}

function documentWith(result?: OptimizationResult) {
  return createOpenModelDocument(workbook, session(result), new Date('2026-08-24T12:00:00.000Z'));
}

function cloneResult(result: OptimizationResult): OptimizationResult {
  return structuredClone(result);
}

describe('ANA-004 optimization-2.0.0 快照共享合同', () => {
  it('adaptive 连续结果 create/parse 后保留完整审计字段并深拷贝', () => {
    const original = adaptiveResult();
    const document = documentWith(original);
    const restored = parseOpenModelDocument(JSON.stringify(document)).results.optimization;

    expect(restored).toEqual(original);
    expect(restored).not.toBe(original);
    expect(restored?.definition).not.toBe(original.definition);
    expect(restored?.configuration).not.toBe(original.configuration);
    expect(restored?.configuration.adaptivePolicy).not.toBe(original.configuration.adaptivePolicy);
    expect(restored?.evaluations).not.toBe(original.evaluations);
    expect(restored).toMatchObject({
      resultVersion: 'optimization-2.0.0',
      sourceModelId: workbook.id,
      sourceModelName: workbook.name,
      modelHash: lineage.modelHash,
      engineVersion: ENGINE_VERSION,
      randomness: 'none',
      searchSpaceSize: null,
      exhaustive: false,
      terminationReason: 'evaluation-budget-reached',
      configuration: {
        algorithm: 'deterministic-adaptive',
        algorithmVersion: 'adaptive-1.0.0',
        evaluationOrder: 'deterministic-anchor-low-discrepancy-refinement',
        adaptivePolicy: expect.objectContaining({
          explorationQuota: expect.any(Number),
          startCount: expect.any(Number),
          initialRefinementScale: expect.any(Number),
          shrinkFactor: expect.any(Number),
          minimumScale: expect.any(Number),
          improvementTolerance: expect.any(Number),
        }),
      },
    });
    expect(restored?.evaluations.map((item) => item.evaluationIndex)).toEqual(
      Array.from({ length: original.evaluatedCombinations }, (_, index) => index),
    );
    expect(restored?.evaluations.every((item) => item.constraintDetails?.length === 1)).toBe(true);
    expect(restored?.evaluations.every((item) => item.constraintDetails?.every((detail) => (
      Number.isFinite(detail.violation)
      && (detail.actualValue === null || Number.isFinite(detail.actualValue))
    )))).toBe(true);

    original.configuration.adaptivePolicy!.explorationQuota = 0.01;
    original.evaluations[0]!.values.x = 99;
    original.evaluations[0]!.constraintDetails![0]!.violation = 99;
    expect(restored?.configuration.adaptivePolicy?.explorationQuota).not.toBe(0.01);
    expect(restored?.evaluations[0]?.values.x).not.toBe(99);
    expect(restored?.evaluations[0]?.constraintDetails?.[0]?.violation).not.toBe(99);
  });

  it('完全离散 adaptive 的 exhaustive-fill 阶段可持久化，但顶层仍不得冒充穷举', () => {
    const original = discreteAdaptiveResult();
    expect(original.terminationReason).toBe('exhausted-search-space');
    expect(original.evaluations.some((item) => item.phase === 'exhaustive-fill')).toBe(true);
    expect(original.exhaustive).toBe(false);

    const restored = parseOpenModelDocument(JSON.stringify(documentWith(original))).results.optimization;
    expect(restored?.evaluations.map((item) => item.phase)).toEqual(original.evaluations.map((item) => item.phase));
    expect(restored).toMatchObject({
      searchSpaceSize: 16,
      evaluatedCombinations: 16,
      terminationReason: 'exhausted-search-space',
      exhaustive: false,
      configuration: { algorithm: 'deterministic-adaptive' },
    });
  });

  it('模型、算法、policy、计数、evaluationIndex、约束明细及同源 best/Pareto 篡改均拒绝', () => {
    const complete = adaptiveResult();
    const cases: Array<[string, (result: OptimizationResult) => void, RegExp]> = [
      ['模型哈希', (result) => { result.modelHash = 'fnv1a64:1111111111111111'; }, /模型哈希|modelHash|来源/],
      ['算法', (result) => { result.configuration.algorithm = 'deterministic-grid'; }, /算法|algorithm/],
      ['policy', (result) => { result.configuration.adaptivePolicy!.shrinkFactor = 2; }, /adaptive|policy|收缩/],
      ['合法但非版本固定 policy', (result) => { result.configuration.adaptivePolicy!.shrinkFactor = 0.4; }, /adaptive|policy|策略|版本/],
      ['合法但非版本固定 exploration quota', (result) => { result.configuration.adaptivePolicy!.explorationQuota = 0.5; }, /adaptive|policy|策略|版本/],
      ['评估计数', (result) => { result.evaluatedCombinations -= 1; }, /评估.*数量|计数|evaluated/],
      ['evaluationIndex', (result) => { result.evaluations[1]!.evaluationIndex = 0; }, /evaluationIndex|评估序号/],
      ['约束明细', (result) => { result.evaluations[0]!.constraintDetails![0]!.actualValue = 99; }, /约束|constraint/],
      ['伪 best', (result) => { result.best = { ...result.best!, values: { x: 99 } }; }, /最优解|best/],
      ['best 越界 index', (result) => { result.best = { ...result.best!, evaluationIndex: result.evaluations.length }; }, /最优解|best|evaluationIndex|评估序号/],
      ['best 指向另一评估', (result) => { result.best = { ...result.best!, evaluationIndex: 0 }; }, /最优解|best|evaluationIndex|同源/],
      ['伪 Pareto', (result) => { result.paretoFrontier = [{ ...result.evaluations[0]!, values: { x: 99 } }]; }, /Pareto/],
      ['Pareto 越界 index', (result) => { result.paretoFrontier = [{ ...result.paretoFrontier[0]!, evaluationIndex: result.evaluations.length }]; }, /Pareto|evaluationIndex|评估序号/],
      ['Pareto 指向另一评估', (result) => { result.paretoFrontier = [{ ...result.paretoFrontier[0]!, evaluationIndex: 0 }]; }, /Pareto|evaluationIndex|同源/],
      ['Pareto 重复 index', (result) => { result.paretoFrontier = [result.paretoFrontier[0]!, { ...result.paretoFrontier[0]! }]; }, /Pareto|重复|evaluationIndex/],
    ];
    for (const [label, mutate, diagnostic] of cases) {
      const invalid = cloneResult(complete);
      mutate(invalid);
      expect(() => documentWith(invalid), label).toThrow(diagnostic);
    }
  });

  it('取消或错误终态即使带有伪 best/Pareto 也拒绝保存', () => {
    const complete = adaptiveResult();
    for (const terminationReason of ['cancelled', 'evaluator-error', 'invalid-configuration'] as const) {
      const invalid = cloneResult(complete);
      invalid.terminationReason = terminationReason;
      invalid.stopped = terminationReason === 'cancelled';
      expect(() => documentWith(invalid), terminationReason).toThrow(/取消|错误|非法|终态|best|Pareto|成功|不允许/);
    }
  });

  it('旧 optimization-1.0.0 完整 grid 只能无歧义迁移为 grid，绝不合成 adaptive', () => {
    const grid = analyzeOptimization({
      id: 'legacy-grid',
      name: '旧 Grid',
      variables: [{ id: 'x', name: 'X', values: [0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    }, ({ x }) => ({ score: x }), { lineage });
    const legacyDocument = documentWith(grid) as unknown as Record<string, unknown>;
    const legacyOptimization = (legacyDocument.results as Record<string, unknown>).optimization as Record<string, unknown>;
    const configuration = legacyOptimization.configuration as Record<string, unknown>;
    legacyOptimization.resultVersion = 'optimization-1.0.0';
    delete legacyOptimization.searchSpaceSize;
    delete legacyOptimization.exhaustive;
    delete legacyOptimization.terminationReason;
    delete configuration.algorithmVersion;
    for (const field of ['evaluations', 'paretoFrontier'] as const) {
      for (const evaluation of legacyOptimization[field] as Array<Record<string, unknown>>) {
        delete evaluation.evaluationIndex;
        delete evaluation.phase;
        delete evaluation.startId;
        delete evaluation.parentEvaluationIndex;
        delete evaluation.constraintDetails;
        delete evaluation.totalViolation;
      }
    }
    const legacyBest = legacyOptimization.best as Record<string, unknown> | null;
    if (legacyBest) {
      delete legacyBest.evaluationIndex;
      delete legacyBest.phase;
      delete legacyBest.startId;
      delete legacyBest.parentEvaluationIndex;
      delete legacyBest.constraintDetails;
      delete legacyBest.totalViolation;
    }

    const restored = parseOpenModelDocument(JSON.stringify(legacyDocument)).results.optimization;
    expect(restored).toMatchObject({
      resultVersion: 'optimization-2.0.0',
      searchSpaceSize: 2,
      exhaustive: true,
      terminationReason: 'exhausted-search-space',
      configuration: {
        algorithm: 'deterministic-grid',
        algorithmVersion: 'grid-1.0.0',
        evaluationOrder: 'cartesian-model-order',
      },
    });
    expect(restored?.configuration.adaptivePolicy).toBeUndefined();
    expect(restored?.evaluations.map((item) => item.evaluationIndex)).toEqual([0, 1]);
    expect(restored?.evaluations.every((item) => item.constraintDetails?.length === 0 && item.totalViolation === 0)).toBe(true);
    expect(restored?.best?.evaluationIndex).toBe(1);
    expect(restored?.paretoFrontier.map((item) => item.evaluationIndex)).toEqual([1]);

    const ambiguous = structuredClone(legacyDocument);
    const ambiguousOptimization = (ambiguous.results as Record<string, unknown>).optimization as Record<string, unknown>;
    (ambiguousOptimization.evaluations as unknown[]).reverse();
    expect(() => parseOpenModelDocument(JSON.stringify(ambiguous))).toThrow(/旧优化|笛卡尔|评估顺序|无法迁移|resultVersion|优化快照/);
  });
});

describe('ANA-004 optimization-2.0.0 导出共享合同', () => {
  it.each([
    ['预算停止', () => adaptiveResult(), 'evaluation-budget-reached'],
    ['收敛停止', () => adaptiveResult({ converged: true }), 'converged'],
  ])('%s adaptive 成功结果导出完整配置、停止原因和中文非穷举提示', (_label, create, reason) => {
    const result = create();
    const exported = generateOptimizationExport({ result, workbookName: '自主优化.xlsx' });
    expect(() => assertCompletedOptimizationResult(result)).not.toThrow();
    expect(exported.csv).toContain('deterministic-adaptive');
    expect(exported.csv).toContain('adaptive-1.0.0');
    expect(exported.csv).toContain('deterministic-anchor-low-discrepancy-refinement');
    expect(exported.csv).toContain(reason);
    expect(exported.csv).toContain('非穷举');
    expect(exported.csv).toContain('evaluationIndex');
    expect(exported.html).toContain('非穷举');
    expect(exported.html).toContain(reason);
    expect(exported.csv).not.toMatch(/(?:Oracle|OptQuest).*(?:已通过|结果一致|黄金)/i);
  });

  it('离散 adaptive 空间耗尽可导出 exhaustive-fill 审计阶段，但仍明确非穷举', () => {
    const result = discreteAdaptiveResult();
    const exported = generateOptimizationExport({ result, workbookName: 'Adaptive 离散.xlsx' });

    expect(result.evaluations.some((item) => item.phase === 'exhaustive-fill')).toBe(true);
    expect(result.exhaustive).toBe(false);
    expect(exported.csv).toContain('exhaustive-fill');
    expect(exported.csv).toContain('exhausted-search-space');
    expect(exported.csv).toContain('非穷举');
    expect(exported.html).toContain('非穷举');
  });

  it('导出拒绝版本/标识格式、合法但非固定 policy 及 best/Pareto index 篡改', () => {
    const complete = adaptiveResult();
    const cases: Array<[string, (result: OptimizationResult) => void, RegExp]> = [
      ['resultVersion', (result) => { (result as unknown as { resultVersion: string }).resultVersion = 'optimization-9.9.9'; }, /版本|resultVersion/],
      ['optimizationRunId', (result) => { result.optimizationRunId = 'optimization-invalid'; }, /运行标识.*格式/],
      ['modelHash', (result) => { result.modelHash = 'fnv1a64:not-a-hash'; }, /模型哈希.*格式/],
      ['合法但非固定 policy', (result) => { result.configuration.adaptivePolicy!.shrinkFactor = 0.4; }, /adaptivePolicy.*策略|policy.*版本/],
      ['best index 越界', (result) => { result.best = { ...result.best!, evaluationIndex: result.evaluations.length }; }, /最优解.*同一运行|evaluationIndex/],
      ['Pareto index 指向另一评估', (result) => { result.paretoFrontier = [{ ...result.paretoFrontier[0]!, evaluationIndex: 0 }]; }, /Pareto.*同源|evaluationIndex/],
      ['Pareto index 重复', (result) => { result.paretoFrontier = [result.paretoFrontier[0]!, { ...result.paretoFrontier[0]! }]; }, /Pareto.*重复|Pareto.*同源/],
    ];

    for (const [label, mutate, diagnostic] of cases) {
      const invalid = cloneResult(complete);
      mutate(invalid);
      expect(() => assertCompletedOptimizationResult(invalid), label).toThrow(diagnostic);
      expect(() => generateOptimizationExport({ result: invalid, workbookName: '篡改.xlsx' }), label).toThrow(diagnostic);
    }
  });

  it('空间耗尽 grid 与 adaptive 无可行结果只导出审计状态，不伪造 best/Pareto', () => {
    const grid = analyzeOptimization({
      id: 'export-grid', name: 'Grid 导出',
      variables: [{ id: 'x', name: 'X', values: [0, 1] }],
      objective: { forecastId: 'score', direction: 'maximize' }, constraints: [],
    }, ({ x }) => ({ score: x }), { lineage });
    const gridExport = generateOptimizationExport({ result: grid, workbookName: 'Grid.xlsx' });
    expect(gridExport.csv).toContain('exhausted-search-space');
    expect(gridExport.csv).toContain('deterministic-grid');

    const impossible = adaptiveResult({ impossible: true });
    const impossibleExport = generateOptimizationExport({ result: impossible, workbookName: '无可行.xlsx' });
    expect(impossible.best).toBeNull();
    expect(impossible.paretoFrontier).toEqual([]);
    expect(impossibleExport.csv).toContain('无可行组合');
    expect(impossibleExport.csv).not.toContain('最优解,最优可行组合,主目标值');
    expect(impossibleExport.csv).not.toContain('Pareto 前沿,第 1 组,主目标值');
  });

  it('取消、错误和非法配置终态不能导出伪成功、best 或 Pareto', () => {
    const complete = adaptiveResult();
    for (const terminationReason of ['cancelled', 'evaluator-error', 'invalid-configuration'] as const) {
      const invalid = cloneResult(complete);
      invalid.terminationReason = terminationReason;
      invalid.stopped = terminationReason === 'cancelled';
      expect(() => assertCompletedOptimizationResult(invalid), terminationReason).toThrow(/取消|错误|非法|终态|成功/);
      expect(() => generateOptimizationExport({ result: invalid, workbookName: '非法.xlsx' }), terminationReason)
        .toThrow(/取消|错误|非法|终态|成功/);
    }
  });
});
