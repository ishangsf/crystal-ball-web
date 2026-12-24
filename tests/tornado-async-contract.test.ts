import { describe, expect, it } from 'vitest';
import { runSimulation } from '../src/engine/simulation';
import {
  analyzeTornado,
  analyzeTornadoAsync,
  type TornadoAnalysisResult,
  type TornadoAsyncProgress,
} from '../src/engine/tornado';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { generateExtraction } from '../src/report/extractionGenerator';
import { generateReport } from '../src/report/reportGenerator';

const assumptionCount = 9;
const targetForecastId = 'target';

const runtimeModel: RuntimeModel = {
  id: 'tornado-async-contract',
  name: '龙卷风异步合同',
  assumptions: Array.from({ length: assumptionCount }, (_, index) => ({
    id: `a${index + 1}`,
    name: `假设 ${index + 1}`,
    address: `A${index + 1}`,
    distribution: { type: 'uniform' as const, minimum: 0, maximum: index + 1 },
  })),
  forecasts: [{ id: targetForecastId, name: '目标预测', address: 'B1' }],
  evaluate: (sampled) => ({
    [targetForecastId]: Object.values(sampled).reduce((sum, value, index) => sum + value * (index + 1), 0),
  }),
};

const options = { targetForecastId, lowPercentile: 0.2, highPercentile: 0.8 };

function sourceResult(): SimulationResult {
  return runSimulation(runtimeModel, 64, 20260824, 'monte-carlo', undefined, 'below', true);
}

function comparable(result: TornadoAnalysisResult) {
  return {
    sourceRunId: result.sourceRunId,
    modelHash: result.modelHash,
    engineVersion: result.engineVersion,
    sourceResultVersion: result.sourceResultVersion,
    sourceRunConfiguration: result.sourceRunConfiguration,
    target: result.target,
    configuration: result.configuration,
    lowPercentile: result.lowPercentile,
    highPercentile: result.highPercentile,
    totalTrials: result.totalTrials,
    retainedTrials: result.retainedTrials,
    calculationErrors: result.calculationErrors,
    baselineTargetMean: result.baselineTargetMean,
    trialIndexes: result.trialIndexes,
    items: result.items,
    diagnostics: result.diagnostics,
  };
}

describe('ANA-010 异步龙卷风内核合同', () => {
  it('非取消异步运行与同步运行的逐项值、试验映射和稳定排序完全一致', async () => {
    const source = sourceResult();
    const synchronous = analyzeTornado(source, options);
    const asynchronous = await analyzeTornadoAsync(source, options, { yieldEvery: 3 });

    expect(comparable(asynchronous)).toEqual(comparable(synchronous));
    expect(asynchronous.resultVersion).toBe('tornado-1.0.0');
    expect(asynchronous.analysisRunId).not.toBe(synchronous.analysisRunId);
    expect(asynchronous.items.map((item) => item.assumptionId)).toEqual(synchronous.items.map((item) => item.assumptionId));
  });

  it('进度按分块有界发布，phase/计数/percent 有限单调且真实让出宏任务', async () => {
    const progress: TornadoAsyncProgress[] = [];
    const yieldEvery = 3;
    let timerFired = false;
    let progressObservedTimer = false;
    const timer = new Promise<void>((resolve) => setTimeout(() => {
      timerFired = true;
      resolve();
    }, 0));
    const run = analyzeTornadoAsync(sourceResult(), options, {
      yieldEvery,
      onProgress: (current) => {
        progress.push(structuredClone(current));
        if (timerFired) progressObservedTimer = true;
      },
    });
    const [, result] = await Promise.all([timer, run]);

    expect(progress.length).toBeGreaterThanOrEqual(2);
    expect(progress.length).toBeLessThanOrEqual(Math.ceil(assumptionCount / yieldEvery) + 2);
    expect(progress[0]).toEqual({ completedItems: 0, totalItems: assumptionCount, phase: 'validating', percent: 0 });
    expect(progress.at(-1)).toEqual({ completedItems: assumptionCount, totalItems: assumptionCount, phase: 'completed', percent: 100 });
    expect(progressObservedTimer).toBe(true);
    for (let index = 0; index < progress.length; index += 1) {
      const current = progress[index]!;
      expect(['validating', 'items', 'completed']).toContain(current.phase);
      expect(Number.isSafeInteger(current.completedItems)).toBe(true);
      expect(current.totalItems).toBe(assumptionCount);
      expect(Number.isFinite(current.percent)).toBe(true);
      expect(current.percent).toBeGreaterThanOrEqual(0);
      expect(current.percent).toBeLessThanOrEqual(100);
      if (index > 0) {
        expect(current.completedItems).toBeGreaterThanOrEqual(progress[index - 1]!.completedItems);
        expect(current.percent).toBeGreaterThanOrEqual(progress[index - 1]!.percent);
      }
    }
    expect(result.items).toHaveLength(assumptionCount);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('非法 yieldEvery=%s 在分析前返回中文诊断', async (yieldEvery) => {
    await expect(analyzeTornadoAsync(sourceResult(), options, { yieldEvery })).rejects.toThrow(/yieldEvery.*大于 0 的安全整数/);
  });

  it('第 4 个假设完成后的边界取消保留同源部分审计且不再处理新项', async () => {
    const source = sourceResult();
    const progress: TornadoAsyncProgress[] = [];
    let cancelRequested = false;
    let cancellationChecks = 0;
    const result = await analyzeTornadoAsync(source, options, {
      yieldEvery: 2,
      shouldCancel: () => {
        cancellationChecks += 1;
        return cancelRequested;
      },
      onProgress: (current) => {
        progress.push(structuredClone(current));
        if (current.completedItems === 4) cancelRequested = true;
      },
    });

    const checksAtReturn = cancellationChecks;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(cancellationChecks).toBe(checksAtReturn);
    expect(result).toMatchObject({
      resultVersion: 'tornado-1.1.0',
      sourceRunId: source.runId,
      modelHash: source.modelHash,
      stopped: true,
      terminationReason: 'cancelled',
      processedItems: 4,
      totalItems: assumptionCount,
    });
    expect(result.analysisRunId).toMatch(/^run-.*-tornado$/);
    expect(result.items).toHaveLength(4);
    expect(result.items.map((item) => item.modelOrder).sort((left, right) => left - right)).toEqual([0, 1, 2, 3]);
    expect(progress.at(-1)).toMatchObject({ phase: 'cancelled', completedItems: 4, totalItems: assumptionCount });
    expect(result.diagnostics.join(' ')).toMatch(/已取消.*不得作为完成结果、图表或导出依据/);
  });

  it('逐假设边界严格 await 异步 shouldCancel 与 onProgress，不并发越过回调', async () => {
    let activeCallbacks = 0;
    let maximumConcurrentCallbacks = 0;
    const completed: number[] = [];
    let checks = 0;
    const result = await analyzeTornadoAsync(sourceResult(), options, {
      yieldEvery: 1,
      shouldCancel: async () => {
        activeCallbacks += 1; maximumConcurrentCallbacks = Math.max(maximumConcurrentCallbacks, activeCallbacks);
        await Promise.resolve(); checks += 1; activeCallbacks -= 1;
        return checks > 3;
      },
      onProgress: async (progress) => {
        activeCallbacks += 1; maximumConcurrentCallbacks = Math.max(maximumConcurrentCallbacks, activeCallbacks);
        await Promise.resolve(); completed.push(progress.completedItems); activeCallbacks -= 1;
      },
    });
    expect(maximumConcurrentCallbacks).toBe(1);
    expect(result).toMatchObject({ stopped: true, terminationReason: 'cancelled', processedItems: 3 });
    expect(completed).toEqual([0, 1, 2, 3, 3]);
  });
});

describe('ANA-010 异步结果消费者门禁', () => {
  const workbook = workbooks[0]!;
  const runtime = buildRuntimeModel(workbook, workbook.cells);
  const targetId = runtime.forecasts[0]!.id;

  function session(tornadoResult?: TornadoAnalysisResult, tornadoSourceResult?: SimulationResult) {
    return {
      sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
      objects: workbook.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      correlations: [],
      tornadoResult,
      tornadoSourceResult,
    };
  }

  it('取消结果不生成成功报告/提取且拒绝写入开放模型快照', async () => {
    const source = runSimulation(runtime, 24, 20260824);
    const cancelled = await analyzeTornadoAsync(source, { targetForecastId: targetId }, { shouldCancel: () => true });
    const report = generateReport({ result: source, workbookName: workbook.name, reportType: 'Custom', sections: ['Tornado analysis'], tornadoResult: cancelled });
    const extraction = generateExtraction({ result: source, workbookName: workbook.name, types: ['Tornado analysis'], percentiles: [], tornadoResult: cancelled });

    expect(report.csv).toContain('龙卷风结果不可用');
    expect(extraction.csv).toContain('龙卷风结果不可用');
    expect(report.csv).not.toContain(`analysisRunId,${cancelled.analysisRunId}`);
    expect(extraction.csv).not.toContain(`analysisRunId,${cancelled.analysisRunId}`);
    expect(() => createOpenModelDocument(workbook, session(cancelled, source))).toThrow(/龙卷风.*不能保存|resultVersion.*tornado-1\.0\.0/);
  });

  it('完整异步成功结果仍可报告、提取并深拷贝持久化恢复', async () => {
    const source = runSimulation(runtime, 24, 20260824);
    const completed = await analyzeTornadoAsync(source, { targetForecastId: targetId }, { yieldEvery: 1 });
    const report = generateReport({ result: source, workbookName: workbook.name, reportType: 'Custom', sections: ['Tornado analysis'], tornadoResult: completed });
    const extraction = generateExtraction({ result: source, workbookName: workbook.name, types: ['Tornado analysis'], percentiles: [], tornadoResult: completed });
    const document = createOpenModelDocument(workbook, session(completed, source), new Date('2026-08-24T00:00:00.000Z'));
    const restored = parseOpenModelDocument(JSON.stringify(document)).results.tornado;

    expect(report.csv).toContain(`analysisRunId,${completed.analysisRunId}`);
    expect(extraction.csv).toContain(`analysisRunId,${completed.analysisRunId}`);
    expect(restored).toEqual(completed);
    expect(restored).not.toBe(completed);
    expect(restored?.items).not.toBe(completed.items);
  });
});
