import { describe, expect, it } from 'vitest';
import {
  analyzeOptimization,
  analyzeOptimizationAsync,
  type AdaptiveOptimizationDefinition,
  type OptimizationAsyncProgress,
  type OptimizationResult,
} from '../src/engine/optimization';

const lineage = {
  sourceModelId: 'async-contract',
  sourceModelName: '异步自主优化合同',
  modelHash: 'fnv1a64:0123456789abcdef',
  engineVersion: '0.2.0',
};

const definition: AdaptiveOptimizationDefinition = {
  id: 'async-adaptive',
  name: '异步 Adaptive',
  variables: [
    { id: 'x', name: 'X', range: { lower: 0, upper: 1 }, initialValue: 0.2 },
    { id: 'y', name: 'Y', range: { lower: 0, upper: 1 }, initialValue: 0.8 },
  ],
  objective: { forecastId: 'score', direction: 'minimize' },
  constraints: [{ forecastId: 'gate', operator: 'less-than-or-equal', value: 1.1 }],
};

const options = {
  algorithm: 'deterministic-adaptive' as const,
  maximumEvaluations: 24,
  lineage,
};

function evaluate({ x, y }: Record<string, number>) {
  return { score: (x - 0.3) ** 2 + (y - 0.7) ** 2, gate: x + y };
}

function comparable(result: OptimizationResult) {
  return {
    configuration: result.configuration,
    definition: result.definition,
    best: result.best,
    evaluations: result.evaluations,
    totalCombinations: result.totalCombinations,
    evaluatedCombinations: result.evaluatedCombinations,
    feasibleCombinations: result.feasibleCombinations,
    searchSpaceSize: result.searchSpaceSize,
    exhaustive: result.exhaustive,
    terminationReason: result.terminationReason,
    paretoFrontier: result.paretoFrontier,
    stopped: result.stopped,
    diagnostics: result.diagnostics,
  };
}

describe('ANA-004 异步分块优化合同', () => {
  it('异步与同步 adaptive 对固定输入生成逐项相同的候选、结果和成功终态', async () => {
    const synchronous = analyzeOptimization(definition, evaluate, options);
    const evaluatorCalls: Array<Record<string, number>> = [];
    const asynchronous = await analyzeOptimizationAsync(definition, async (values) => {
      evaluatorCalls.push({ ...values });
      return evaluate(values);
    }, { ...options, yieldEvery: 3 });

    expect(comparable(asynchronous)).toEqual(comparable(synchronous));
    expect(evaluatorCalls).toEqual(synchronous.evaluations.map((item) => item.values));
    expect(asynchronous.optimizationRunId).not.toBe(synchronous.optimizationRunId);
    expect(asynchronous.modelHash).toBe(synchronous.modelHash);
  });

  it('浮点步进 initialValue 在 sync/async 中归一为同一真实域候选并保持全序列一致', async () => {
    const stepped: AdaptiveOptimizationDefinition = {
      id: 'async-floating-stepped-initial',
      name: '异步浮点步进锚点',
      variables: [{ id: 'x', name: 'X', range: { lower: 0, upper: 1, step: 0.1 }, initialValue: 0.3 }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    const steppedOptions = { ...options, maximumEvaluations: 8 };
    const synchronous = analyzeOptimization(stepped, ({ x }) => ({ score: x }), steppedOptions);
    const asynchronous = await analyzeOptimizationAsync(stepped, ({ x }) => ({ score: x }), { ...steppedOptions, yieldEvery: 2 });
    const gridDefinition = structuredClone(stepped);
    delete gridDefinition.variables[0]!.initialValue;
    const expandedDomain = analyzeOptimization(gridDefinition, ({ x }) => ({ score: x }), { lineage })
      .evaluations.map((item) => item.values.x);

    expect(expandedDomain).toContain(synchronous.evaluations[0]?.values.x);
    expect(asynchronous.evaluations.map((item) => item.values)).toEqual(synchronous.evaluations.map((item) => item.values));
    expect(comparable(asynchronous)).toEqual(comparable(synchronous));
  });

  it('结构化进度按分块节流，包含 phase/evaluated/feasible/percent 且终态计数准确', async () => {
    const progress: OptimizationAsyncProgress[] = [];
    const yieldEvery = 4;
    const result = await analyzeOptimizationAsync(definition, evaluate, {
      ...options,
      yieldEvery,
      onAsyncProgress: (current) => progress.push(structuredClone(current)),
    });

    expect(progress.length).toBeGreaterThan(0);
    expect(progress.length).toBeLessThanOrEqual(Math.ceil(result.evaluatedCombinations / yieldEvery) + 2);
    expect(progress.at(-1)).toMatchObject({
      evaluatedCount: result.evaluatedCombinations,
      feasibleCount: result.feasibleCombinations,
      maximumEvaluations: options.maximumEvaluations,
      totalCombinations: result.totalCombinations,
      percent: 100,
    });
    expect(progress.every((item) => ['anchor', 'exploration', 'refinement', 'exhaustive-fill', 'unknown'].includes(item.phase))).toBe(true);
    expect(progress.every((item) => Number.isFinite(item.percent) && item.percent >= 0 && item.percent <= 100)).toBe(true);
    expect(progress.every((item, index) => index === progress.length - 1 || item.evaluatedCount % yieldEvery === 0)).toBe(true);
    for (let index = 1; index < progress.length; index += 1) {
      expect(progress[index]!.evaluatedCount).toBeGreaterThanOrEqual(progress[index - 1]!.evaluatedCount);
      expect(progress[index]!.feasibleCount).toBeGreaterThanOrEqual(progress[index - 1]!.feasibleCount);
      expect(progress[index]!.percent).toBeGreaterThanOrEqual(progress[index - 1]!.percent);
    }
  });

  it('异步 grid 与同步 grid 候选顺序和结果逐项一致', async () => {
    const gridDefinition: AdaptiveOptimizationDefinition = {
      id: 'async-grid-parity',
      name: '异步 Grid 对齐',
      variables: [
        { id: 'x', name: 'X', values: [0, 1, 2] },
        { id: 'y', name: 'Y', values: [10, 20] },
      ],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [{ forecastId: 'gate', operator: 'less-than-or-equal', value: 21 }],
    };
    const gridEvaluate = ({ x, y }: Record<string, number>) => ({ score: x + y, gate: x + y });
    const gridOptions = { maximumEvaluations: 6, lineage };
    const synchronous = analyzeOptimization(gridDefinition, gridEvaluate, gridOptions);
    const evaluatorCalls: Array<Record<string, number>> = [];
    const asynchronous = await analyzeOptimizationAsync(gridDefinition, (values) => {
      evaluatorCalls.push({ ...values });
      return gridEvaluate(values);
    }, { ...gridOptions, yieldEvery: 2 });

    expect(comparable(asynchronous)).toEqual(comparable(synchronous));
    expect(evaluatorCalls).toEqual(synchronous.evaluations.map((item) => item.values));
  });

  it('异步 grid 在候选边界取消且不再 evaluator，不产生 best/Pareto', async () => {
    const gridDefinition: AdaptiveOptimizationDefinition = {
      id: 'async-grid-cancel',
      name: '异步 Grid 取消',
      variables: [{ id: 'x', name: 'X', values: [0, 1, 2, 3, 4, 5] }],
      objective: { forecastId: 'score', direction: 'maximize' },
      constraints: [],
    };
    let evaluatorCalls = 0;
    let cancelled = false;
    const result = await analyzeOptimizationAsync(gridDefinition, ({ x }) => {
      evaluatorCalls += 1;
      if (evaluatorCalls === 3) cancelled = true;
      return { score: x };
    }, { maximumEvaluations: 6, lineage, yieldEvery: 2, shouldCancel: () => cancelled });

    const callsAtReturn = evaluatorCalls;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(evaluatorCalls).toBe(callsAtReturn);
    expect(evaluatorCalls).toBe(3);
    expect(result).toMatchObject({
      evaluatedCombinations: 3,
      stopped: true,
      terminationReason: 'cancelled',
      best: null,
      paretoFrontier: [],
      exhaustive: false,
    });
  });

  it('yieldEvery 会真实让出事件循环，不只是拆分同步循环', async () => {
    let timerFired = false;
    let evaluatorObservedYield = false;
    const timer = new Promise<void>((resolve) => setTimeout(() => {
      timerFired = true;
      resolve();
    }, 0));
    const run = analyzeOptimizationAsync(definition, (values) => {
      if (timerFired) evaluatorObservedYield = true;
      return evaluate(values);
    }, { ...options, yieldEvery: 1 });

    await Promise.all([timer, run]);
    expect(timerFired).toBe(true);
    expect(evaluatorObservedYield).toBe(true);
  });

  it('2000 次预算不会因全量 replay 退化，且每个候选只调用一次 evaluator', async () => {
    const performanceDefinition: AdaptiveOptimizationDefinition = {
      ...definition,
      id: 'async-linear-scale',
      name: '异步规模合同',
    };
    const performanceOptions = { ...options, maximumEvaluations: 2_000 };
    const synchronousStartedAt = performance.now();
    const synchronous = analyzeOptimization(performanceDefinition, evaluate, performanceOptions);
    const synchronousDurationMs = performance.now() - synchronousStartedAt;
    let evaluatorCalls = 0;

    const asynchronousStartedAt = performance.now();
    const asynchronous = await analyzeOptimizationAsync(performanceDefinition, (values) => {
      evaluatorCalls += 1;
      return evaluate(values);
    }, { ...performanceOptions, yieldEvery: 64 });
    const asynchronousDurationMs = performance.now() - asynchronousStartedAt;

    expect(asynchronous.evaluatedCombinations).toBe(synchronous.evaluatedCombinations);
    expect(asynchronous.evaluatedCombinations).toBeGreaterThan(1_000);
    expect(evaluatorCalls).toBe(asynchronous.evaluatedCombinations);
    expect(comparable(asynchronous)).toEqual(comparable(synchronous));
    expect(asynchronousDurationMs).toBeLessThan(2_000);
    expect(asynchronousDurationMs / Math.max(1, synchronousDurationMs)).toBeLessThan(50);
  }, 10_000);

  it('候选边界取消后不再调用 evaluator，并返回 cancelled 空 best/Pareto', async () => {
    let evaluatorCalls = 0;
    let cancelled = false;
    const result = await analyzeOptimizationAsync(definition, (values) => {
      evaluatorCalls += 1;
      if (evaluatorCalls === 3) cancelled = true;
      return evaluate(values);
    }, {
      ...options,
      yieldEvery: 1,
      shouldCancel: () => cancelled,
    });

    const callsAtReturn = evaluatorCalls;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(evaluatorCalls).toBe(callsAtReturn);
    expect(evaluatorCalls).toBe(3);
    expect(result).toMatchObject({
      evaluatedCombinations: 3,
      feasibleCombinations: expect.any(Number),
      terminationReason: 'cancelled',
      stopped: true,
      best: null,
      paretoFrontier: [],
      exhaustive: false,
    });
    expect(result.evaluations).toHaveLength(3);
  });

  it('异步 evaluator 抛错保持组号和中文原因，不返回伪结果', async () => {
    let calls = 0;
    await expect(analyzeOptimizationAsync(definition, () => {
      calls += 1;
      if (calls === 2) throw new Error('异步业务模型失败');
      return { score: 1, gate: 0 };
    }, { ...options, yieldEvery: 1 })).rejects.toThrow('优化第 2 组计算失败：异步业务模型失败');
  });
});
