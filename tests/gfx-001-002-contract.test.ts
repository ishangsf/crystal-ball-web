import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getRunResultDiagnostic } from '../src/App';
import { hasCompleteSimulationLineage } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import {
  buildDisplayDistributionView,
  buildDistributionView,
  buildHistogram,
} from '../src/engine/statistics';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';

const evidencePath = fileURLToPath(new URL('../artifacts/gfx-001-002-product-self-consistency.json', import.meta.url));

const chartModel: RuntimeModel = {
  id: 'gfx-001-002-model',
  name: '图形合同模型',
  assumptions: [{ id: 'input', name: '输入', address: 'A1', distribution: { type: 'uniform', minimum: 0, maximum: 1 } }],
  forecasts: [{ id: 'output', name: '输出', address: 'B1' }],
  evaluate: (sampled) => ({ output: sampled.input > 0.975 ? 100 : sampled.input }),
};

function finiteHistogramFields(result: ReturnType<typeof buildDistributionView>) {
  return result.every((bin) => [
    bin.minimum,
    bin.maximum,
    bin.width,
    bin.count,
    bin.value,
    bin.probability,
    bin.density,
    bin.cumulativeProbability,
    bin.reverseCumulativeProbability,
  ].every((value) => value === undefined || Number.isFinite(value)));
}

function expectMonotonicViews(values: readonly number[], total: number) {
  const cumulative = buildDistributionView(values, 'cumulative', 12);
  const reverse = buildDistributionView(values, 'reverse-cumulative', 12);
  expect(cumulative[cumulative.length - 1]?.value).toBe(1);
  expect(reverse[0]?.value).toBe(1);
  for (let index = 1; index < cumulative.length; index += 1) {
    expect(cumulative[index]?.value).toBeGreaterThanOrEqual(cumulative[index - 1]?.value ?? 0);
    expect(reverse[index]?.value).toBeLessThanOrEqual(reverse[index - 1]?.value ?? 1);
  }
  cumulative.forEach((bin, index) => {
    expect(bin.value + (reverse[index]?.value ?? Number.NaN)).toBeCloseTo(1 + (bin.probability ?? 0), 12);
  });
  expect(cumulative.every((bin) => bin.value >= 0 && bin.value <= 1)).toBe(true);
  expect(reverse.every((bin) => bin.value >= 0 && bin.value <= 1)).toBe(true);
  expect(cumulative.reduce((sum, bin) => sum + (bin.count ?? 0), 0)).toBe(total);
}

describe('GFX-001/GFX-002 product result contract', () => {
  it('derives full-denominator frequency/probability data from one complete SimulationResult', () => {
    const result = runSimulation(chartModel, 512, 20_260_820, 'monte-carlo', undefined, 'below');
    const series = result.forecasts.output;
    const frequency = buildDistributionView(series.values, 'frequency', 12);
    const probability = buildDistributionView(series.values, 'probability', 12);

    expect(hasCompleteSimulationLineage(result)).toBe(true);
    expect(result.completedTrials).toBe(512);
    expect(result.calculationErrors).toBe(0);
    expect(series.values).toHaveLength(result.completedTrials);
    expect(frequency).toHaveLength(12);
    expect(frequency.reduce((sum, bin) => sum + bin.count, 0)).toBe(result.completedTrials);
    expect(probability.reduce((sum, bin) => sum + bin.value, 0)).toBeCloseTo(1, 12);
    expect(frequency[0]?.minimum).toBe(Math.min(...series.values));
    expect(frequency[frequency.length - 1]?.maximum).toBe(Math.max(...series.values));
    expect(finiteHistogramFields(frequency)).toBe(true);
    expect(finiteHistogramFields(probability)).toBe(true);
    expectMonotonicViews(series.values, result.completedTrials);
  });

  it('keeps display-range tails out of bins but in the complete probability denominator', () => {
    const result = runSimulation(chartModel, 512, 20_260_821, 'monte-carlo', undefined, 'below');
    const values = result.forecasts.output.values;
    const display = buildDisplayDistributionView(values, 'probability', 8);
    const cumulative = buildDisplayDistributionView(values, 'cumulative', 8);
    const reverse = buildDisplayDistributionView(values, 'reverse-cumulative', 8);

    expect(display.totalCount).toBe(result.completedTrials);
    expect(display.displayedCount + display.belowRangeCount + display.aboveRangeCount).toBe(display.totalCount);
    expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(display.displayedCount);
    expect(display.bins.reduce((sum, bin) => sum + (bin.probability ?? 0), 0)).toBeCloseTo(display.displayedCount / display.totalCount, 12);
    expect(cumulative.bins[cumulative.bins.length - 1]?.value).toBeCloseTo(display.displayedCount / display.totalCount, 12);
    expect(reverse.bins[0]?.value).toBe(1);
    expect(cumulative.bins.every((bin, index) => index === 0 || bin.value >= cumulative.bins[index - 1]!.value)).toBe(true);
    expect(reverse.bins.every((bin, index) => index === 0 || bin.value <= reverse.bins[index - 1]!.value)).toBe(true);
    expect(finiteHistogramFields(display.bins)).toBe(true);
    expect(finiteHistogramFields(cumulative.bins)).toBe(true);
    expect(finiteHistogramFields(reverse.bins)).toBe(true);
  });

  it('preserves endpoint inclusion, empty bins, and finite overflow-safe geometry', () => {
    const boundary = buildHistogram([0, 1, 2, 3], 6);
    expect(boundary).toHaveLength(6);
    expect(boundary.reduce((sum, bin) => sum + bin.count, 0)).toBe(4);
    expect(boundary[0]?.minimum).toBe(0);
    expect(boundary[boundary.length - 1]?.maximum).toBe(3);
    expect(boundary.filter((bin) => bin.count === 0).length).toBeGreaterThan(0);
    expect(boundary[boundary.length - 1]?.count).toBeGreaterThan(0);

    const extreme = buildDistributionView([-Number.MAX_VALUE, 0, Number.MAX_VALUE], 'probability', 5);
    expect(extreme).toHaveLength(5);
    expect(extreme.reduce((sum, bin) => sum + bin.count, 0)).toBe(3);
    expect(finiteHistogramFields(extreme)).toBe(true);
    expect(extreme[extreme.length - 1]?.cumulativeProbability).toBe(1);
    expect(extreme[0]?.reverseCumulativeProbability).toBe(1);
  });

  it('keeps below/above percentile direction tied to identical trials and complete run lineage', () => {
    const below = runSimulation(chartModel, 256, 20_260_822, 'monte-carlo', undefined, 'below');
    const above = runSimulation(chartModel, 256, 20_260_822, 'monte-carlo', undefined, 'above');
    const belowSeries = below.forecasts.output.statistics;
    const aboveSeries = above.forecasts.output.statistics;

    expect(below.forecasts.output.values).toEqual(above.forecasts.output.values);
    expect(below.percentileDirection).toBe('below');
    expect(above.percentileDirection).toBe('above');
    expect(below.runConfiguration?.percentileDirection).toBe('below');
    expect(above.runConfiguration?.percentileDirection).toBe('above');
    expect(belowSeries.percentiles.p10).toBeCloseTo(aboveSeries.percentiles.p90, 12);
    expect(belowSeries.percentiles.p90).toBeCloseTo(aboveSeries.percentiles.p10, 12);
    expect(below.runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(above.runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(below.runId).not.toBe(above.runId);
    expect(below.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(hasCompleteSimulationLineage(below)).toBe(true);
    expect(hasCompleteSimulationLineage(above)).toBe(true);
  });

  it('blocks failed, incomplete, and legacy results from numeric chart consumption', () => {
    const complete = runSimulation(chartModel, 64, 20_260_823);
    const failed = { ...complete, calculationErrors: 1 };
    const incomplete = { ...complete, completedTrials: 63 };
    const legacy = { ...complete, resultVersion: undefined, runId: undefined, modelHash: undefined, runConfiguration: undefined };

    expect(getRunResultDiagnostic(failed)).toContain('不能展示数值图形');
    expect(getRunResultDiagnostic(incomplete)).toContain('不能展示数值图形');
    expect(getRunResultDiagnostic(complete)).toBeUndefined();
    expect(hasCompleteSimulationLineage(legacy as SimulationResult)).toBe(false);
    expect(hasCompleteSimulationLineage(complete)).toBe(true);
  });

  it('keeps the product evidence explicitly below Oracle-gold status', () => {
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as {
      status: string;
      oracleComparison: string;
      source: { kind: string; staticDemoData: boolean };
      contracts: { gfx001: string; gfx002: string };
    };
    expect(evidence).toMatchObject({
      status: 'passed-not-oracle-gold',
      oracleComparison: 'not-run',
      source: { kind: 'runSimulation-to-SimulationResult', staticDemoData: false },
      contracts: { gfx001: 'product-self-consistency', gfx002: 'product-self-consistency' },
    });
  });
});
