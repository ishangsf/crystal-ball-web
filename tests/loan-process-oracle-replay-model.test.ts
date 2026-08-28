import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHistogram, summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json';
const evidencePath = 'artifacts/loan-process-public-trial-input-evidence.json';
const rawPath = 'artifacts/crystal-ball-public-trial-values-loan-process-a.json';
const builderPath = 'scripts/build-loan-process-oracle-replay-model.ts';
const rendererPath = 'artifacts/loan-process-oracle-sequence-renderer-conformance.json';
const expectedReplaySha256 = '89DCF944C86C3C71FD2C9E986ED3973C644A1E1B4AAA15AE4225DB0B60A26B92';
const expectedRendererSha256 = '72DAC3AC7111BB81BE3F79FFE1BDDB89E90E33A4FB1FB203B65D3B9A908F6D82';
const references = ['Model!C14', 'Model!C16', 'Model!C18', 'Model!C20', 'Model!C24'];
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

describe('Loan Process Oracle external-sequence replay', () => {
  it('需要 builder 与 OpenModel replay artifact 落盘', () => {
    expect(existsSync(builderPath), '缺少 Loan Process external-sequence replay builder。').toBe(true);
    expect(existsSync(replayPath), '缺少 Loan Process external-sequence OpenModel artifact。').toBe(true);
    expect(sha256(replayPath)).toBe(expectedReplaySha256);
    expect(sha256(rendererPath)).toBe(expectedRendererSha256);
  });

  it('五假设分布、C22确定性常量与 C26 forecast 严格分离', () => {
    if (!existsSync(replayPath)) return;
    const document = parseOpenModelDocument(readFileSync(replayPath, 'utf8'));
    const byAddress = Object.fromEntries(document.model.objects.map((object) => [object.address, object]));
    expect(Object.keys(document.model.assumptionDistributions)).toHaveLength(5);
    expect(references.every((reference) => byAddress[reference.slice(6)]?.kind === 'assumption')).toBe(true);
    expect(byAddress.C22?.kind).not.toBe('assumption');
    expect(document.workbook.sheetCells.Model?.C22).toMatchObject({ value: 16 });
    expect(document.workbook.sheetCells.Model?.C26).toMatchObject({ formula: '=SUM(C14:C24)' });
    expect(byAddress.C26?.kind).toBe('forecast');
    const distributions = Object.fromEntries(Object.entries(document.model.assumptionDistributions).map(([id, definition]) => [byAddress[document.model.objects.find((object) => object.id === id)!.address]?.address, definition]));
    expect(distributions.C14).toMatchObject({ type: 'lognormal' });
    expect(distributions.C16).toMatchObject({ type: 'triangular' });
    expect(distributions.C18).toEqual({ type: 'piecewise-uniform-mixture', components: [{ minimum: 16, maximum: 32, weight: 0.8 }, { minimum: 32, maximum: 48, weight: 0.2 }] });
    expect(distributions.C20).toMatchObject({ type: 'uniform' });
    expect(distributions.C24).toMatchObject({ type: 'normal' });
  });

  it('公开序列与可见公式1000/1000 Object.is，统计/直方图可重算', () => {
    if (!existsSync(replayPath)) return;
    const document = parseOpenModelDocument(readFileSync(replayPath, 'utf8'));
    const simulation = document.results.simulation!;
    const raw = JSON.parse(readFileSync(rawPath, 'utf8')) as any;
    expect(simulation).toMatchObject({ executionMode: 'external-sequence', requestedTrials: 1000, completedTrials: 1000, calculationErrors: 0, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below' });
    expect(simulation.oracleChartContract).toBeUndefined();
    expect(simulation.chartCompatibility).toEqual({
      status: 'partial',
      reason: 'oracle-chart-endpoint-policy-unresolved',
      sourceEvidenceId: 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW',
      rendererEvidenceSha256: expectedRendererSha256,
      layout: {
        version: '1.0.0',
        layoutProfileId: 'oracle-cb-11.1-forecast-content-841x406-v1',
        nativeContentCrop: { width: 841, height: 406 },
      },
      automaticDisplay: {
        standardDeviations: 2.8,
        includeMaximumCandidates: [false, true],
        renderingFallback: true,
      },
      presentation: {
        certainty: {
          lower: null,
          upper: 96,
          intervalBoundary: 'closed',
          probabilityMethod: 'oracle-linear-interpolated-empirical-cdf',
        },
        contentLayout: {
          certaintyFooter: 'excluded',
          plot: { x: 74, y: 60, width: 703, height: 242, baseline: 302 },
          xAxisTicks: { minimum: 57, maximum: 120, step: 3 },
          probabilityAxisTicks: { minimum: 0, maximum: 0.05, step: 0.01 },
          frequencyAxisTicks: { minimum: 0, maximum: 45, step: 5 },
          meanLabelDecimals: 0,
          unit: 'hours',
          legend: '预测值',
        },
      },
    });
    const forecast = Object.values(simulation.forecasts)[0]!;
    expect(forecast.trialIndexes).toEqual(Array.from({ length: 1000 }, (_, index) => index));
    expect(forecast.values.every((value, index) => Object.is(value, raw.extraction.table.trials[index]['Model!C26']))).toBe(true);
    expect(forecast.statistics).toEqual(summarize(forecast.values));
    expect(forecast.histogram).toEqual(buildHistogram(forecast.values));
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as any;
    expect(evidence.formulaReplay).toMatchObject({ status: 'ready', replayedTrialCount: 1000, exactMatchCount: 1000, firstDifference: null, maxAbsoluteDifference: 0 });
  });

  it('OpenModel 往返深拷贝，且不声称自主 RNG/Oracle parity', () => {
    if (!existsSync(replayPath)) return;
    const text = readFileSync(replayPath, 'utf8');
    const first = parseOpenModelDocument(text);
    const second = parseOpenModelDocument(text);
    const forecastId = Object.keys(first.results.simulation!.forecasts)[0]!;
    first.results.simulation!.forecasts[forecastId]!.values[0] += 1;
    expect(first.results.simulation!.forecasts[forecastId]!.values[0]).not.toBe(second.results.simulation!.forecasts[forecastId]!.values[0]);
    expect(text).not.toMatch(/autonomousRngParity\s*:\s*true|oracleParityClaimed\s*:\s*true|"oracleChartContract"\s*:\s*\{|CB_DATA_|CBCR_/i);
  });
});
