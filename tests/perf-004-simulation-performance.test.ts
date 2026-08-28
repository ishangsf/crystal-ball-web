import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, advanceSimulation, createSimulationRun, snapshotSimulation } from '../src/engine/simulation';
import { SIMULATION_RESULT_VERSION } from '../src/engine/lineage';
import type { RuntimeModel } from '../src/engine/types';

const TRIALS = 100_000;
const FIXED_SEED = 20260821;
const WEB_REF_TARGET_MS = 30_000;
// Three times the WEB-REF target tolerates shared CI contention while still catching a material regression.
const CI_GUARDRAIL_MS = WEB_REF_TARGET_MS * 3;

function createPerformanceModel(onEvaluate: () => void): RuntimeModel {
  const assumptions = Array.from({ length: 10 }, (_, index) => ({
    id: `assumption-${index + 1}`,
    name: `假设 ${index + 1}`,
    address: `Inputs!A${index + 1}`,
    distribution: { type: 'normal' as const, mean: index + 1, standardDeviation: 0.5 + index / 10 },
  }));
  const forecasts = Array.from({ length: 5 }, (_, index) => ({
    id: `forecast-${index + 1}`,
    name: `预测 ${index + 1}`,
    address: `Outputs!B${index + 1}`,
  }));

  return {
    id: 'perf-004-ten-assumption-model',
    name: 'PERF-004 十假设五预测模型',
    assumptions,
    forecasts,
    evaluate: (sampled) => {
      onEvaluate();
      const weightedTotal = assumptions.reduce((total, assumption, index) => total + sampled[assumption.id] * (index + 1), 0);
      return {
        'forecast-1': weightedTotal,
        'forecast-2': weightedTotal * 1.25 + sampled['assumption-1'],
        'forecast-3': weightedTotal / 3 + sampled['assumption-5'] * sampled['assumption-6'],
        'forecast-4': weightedTotal - sampled['assumption-8'] * 2,
        'forecast-5': weightedTotal + sampled['assumption-9'] - sampled['assumption-10'],
      };
    },
  };
}

function runPerformanceSimulation(model: RuntimeModel) {
  const run = createSimulationRun(model, TRIALS, FIXED_SEED, 'monte-carlo');
  advanceSimulation(run, TRIALS);
  return snapshotSimulation(run);
}

describe('PERF-004 核心仿真性能', () => {
  it('在固定种子下完成十假设、五预测、十万次真实仿真，并保留完整序列与谱系', () => {
    let firstEvaluationCount = 0;
    const startedAt = performance.now();
    const first = runPerformanceSimulation(createPerformanceModel(() => { firstEvaluationCount += 1; }));
    const elapsedMs = performance.now() - startedAt;
    console.info(`PERF-004 100000 trials completed in ${elapsedMs.toFixed(2)}ms (WEB-REF target: ${WEB_REF_TARGET_MS}ms; CI guardrail: ${CI_GUARDRAIL_MS}ms).`);

    let secondEvaluationCount = 0;
    const second = runPerformanceSimulation(createPerformanceModel(() => { secondEvaluationCount += 1; }));

    expect(elapsedMs).toBeLessThanOrEqual(CI_GUARDRAIL_MS);
    expect(firstEvaluationCount).toBe(TRIALS);
    expect(secondEvaluationCount).toBe(TRIALS);
    expect(first).toMatchObject({
      resultVersion: SIMULATION_RESULT_VERSION,
      engineVersion: ENGINE_VERSION,
      modelId: 'perf-004-ten-assumption-model',
      requestedTrials: TRIALS,
      completedTrials: TRIALS,
      calculationErrors: 0,
      seed: FIXED_SEED,
      samplingMethod: 'monte-carlo',
      runConfiguration: { requestedTrials: TRIALS, seed: FIXED_SEED, samplingMethod: 'monte-carlo' },
    });
    expect(first.runId).toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(first.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(Date.parse(first.createdAt ?? '')).not.toBeNaN();
    expect(Object.keys(first.assumptions)).toHaveLength(10);
    expect(Object.keys(first.forecasts)).toHaveLength(5);

    for (const series of [...Object.values(first.assumptions), ...Object.values(first.forecasts)]) {
      expect(series.values).toHaveLength(TRIALS);
      expect(series.trialIndexes).toHaveLength(TRIALS);
      expect(series.trialIndexes?.[0]).toBe(0);
      expect(series.trialIndexes?.at(-1)).toBe(TRIALS - 1);
      expect(series.values.every(Number.isFinite)).toBe(true);
    }

    expect(second.modelHash).toBe(first.modelHash);
    expect(second.assumptions).toEqual(first.assumptions);
    expect(second.forecasts).toEqual(first.forecasts);
    expect(second.calculationErrors).toBe(first.calculationErrors);
  }, 120_000);
});
