import { describe, expect, it, vi } from 'vitest';
import { runBootstrap, runBootstrapIncremental } from '../src/engine/bootstrap';
import { runSimulation } from '../src/engine/simulation';

const source = runSimulation({ id: 'm', name: 'm', assumptions: [{ id: 'a', name: 'a', address: 'A1', distribution: { type: 'uniform', minimum: 1, maximum: 2 } }], forecasts: [{ id: 'f', name: 'f', address: 'A2' }], evaluate: (a) => ({ f: a.a! * 2 }) }, 8, 999);
const options = { sourceKind: 'forecast' as const, sourceSeriesId: 'f', seed: 271828, resamples: 20, sampleSize: 8, statistic: 'percentile' as const, percentile: 0.9, confidenceLevel: 0.95 };
const deterministic = (value: ReturnType<typeof runBootstrap>) => ({ ...value, createdAt: undefined, bootstrapRunId: undefined });

describe('Bootstrap incremental executor kernel', () => {
  it('all batch sizes equal synchronous fixed-seed payload and progress is monotone/bounded', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-08-30T00:00:00.000Z'));
    const expected = runBootstrap(source, options);
    for (const batchSize of [1, 3, 7, 100]) {
      const progress: number[] = [];
      const pending = runBootstrapIncremental(source, options, { batchSize, onProgress: (value) => { progress.push(value); } });
      await vi.runAllTimersAsync(); const actual = await pending;
      expect(deterministic(actual!)).toEqual(deterministic(expected));
      expect(progress[0]).toBe(0); expect(progress.at(-1)).toBe(options.resamples);
      expect(progress).toEqual([...progress].sort((a, b) => a - b)); expect(progress.every((value) => value <= options.resamples)).toBe(true);
    }
    vi.useRealTimers();
  });

  it('cancellation returns no partial result', async () => {
    let checks = 0; const progress: number[] = [];
    const cancelled = await runBootstrapIncremental(source, options, { batchSize: 3, isCancellationRequested: () => ++checks > 2, onProgress: (value) => { progress.push(value); } });
    expect(cancelled).toBeUndefined(); expect(progress.at(-1)).toBeLessThan(options.resamples);
  });

  it('rejects incomplete/error/wrong-lineage sources before resampling', async () => {
    for (const invalid of [
      { ...source, completedTrials: source.completedTrials - 1 },
      { ...source, calculationErrors: 1 },
      { ...source, modelHash: 'bad' },
    ]) await expect(runBootstrapIncremental(invalid, options, { batchSize: 2 })).rejects.toThrow(/完成|计算错误|谱系/);
  });
});
