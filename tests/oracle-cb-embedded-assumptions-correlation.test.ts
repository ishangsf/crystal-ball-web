import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { buildRuntimeModel, oracleCbCorrelationPairs, oracleCbDistributionOverrides } from '../src/model/runtimeModels';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { correlationFromPairs } from '../src/engine/samplingPlan';
import { runSimulation } from '../src/engine/simulation';
import { inverseSample, sampleLatinHypercube } from '../src/engine/sampling';
import type { DistributionDefinition } from '../src/engine/types';

const examplesRoot = 'C:/Program Files/Oracle/Crystal Ball/Examples/';
const oracleRoot = 'C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/examples-live-20261224/oracle/';
const example = (name: string) => `${examplesRoot}${name}`;

function embeddedAssumption(report: ReturnType<typeof recognizeOracleCbWorkbook>, address: string) {
  const item = report.embeddedAssumptions.find((entry) => entry.address === address && entry.kind === 'assumption');
  if (!item) throw new Error(`missing embedded assumption ${address}`);
  return item;
}

describe('B-07 Crystal Ball 注释内嵌假设与截断边界', () => {
  it('Reliability：解析正态/均匀/三角/威布尔及截断范围', () => {
    const path = example('Reliability.xlsx');
    expect(existsSync(path), `缺少参考工作簿：${path}`).toBe(true);
    if (!existsSync(path)) return;
    const report = recognizeOracleCbWorkbook(readFileSync(path));
    expect(report.embeddedAssumptions.length).toBeGreaterThanOrEqual(11);

    const wire = embeddedAssumption(report, 'D5');
    expect(wire.distribution).toMatchObject({ type: 'normal', mean: 0.15, standardDeviation: 0.0015 });
    expect(wire.truncation).toBeNull();

    const coils = embeddedAssumption(report, 'D8');
    expect(coils.distribution).toMatchObject({ type: 'normal', mean: 20, standardDeviation: 0.5 });
    expect(coils.truncation).toEqual({ lower: 19, upper: 21 });
    expect(coils.distribution?.truncation).toEqual({ lower: 19, upper: 21 });

    expect(embeddedAssumption(report, 'D13').distribution).toMatchObject({ type: 'uniform', minimum: 46000, maximum: 54000 });
    expect(embeddedAssumption(report, 'D14').distribution).toMatchObject({ type: 'triangular', minimum: 48500, likeliest: 51000, maximum: 51500 });
    const weibull = embeddedAssumption(report, 'D15');
    expect(weibull.distribution).toMatchObject({ type: 'weibull', location: 49000, scale: 3000, shape: 6 });
    expect(weibull.truncation).toEqual({ lower: 49000, upper: null });
    expect(report.embeddedAssumptions.some((entry) => entry.address === 'D18' && entry.kind === 'forecast')).toBe(true);
  });

  it('Groundwater / Oil Field / Product Launch / Toxic Waste Site：解析百分数、货币、负值与 BetaPERT', () => {
    const expectations: Array<{ file: string; address: string; expected: Record<string, unknown>; truncation?: unknown }> = [
      { file: 'Groundwater Cleanup.xlsx', address: 'C8', expected: { type: 'triangular', minimum: 1800, likeliest: 2000, maximum: 2200 }, truncation: { lower: 1800, upper: 2200 } },
      { file: 'Groundwater Cleanup.xlsx', address: 'C18', expected: { type: 'lognormal', location: 0 } },
      { file: 'Oil Field Development.xlsx', address: 'C4', expected: { type: 'lognormal', location: 0 } },
      { file: 'Oil Field Development.xlsx', address: 'C7', expected: { type: 'normal', mean: 10, standardDeviation: 3 }, truncation: { lower: 0, upper: 20 } },
      { file: 'Oil Field Development.xlsx', address: 'C11', expected: { type: 'triangular', minimum: 9, likeliest: 10, maximum: 12 } },
      { file: 'Product Launch.xlsm', address: 'F37', expected: { type: 'triangular', minimum: -15000, likeliest: -10000, maximum: -5000 } },
      { file: 'Product Launch.xlsm', address: 'C8', expected: { type: 'normal', mean: 50000000, standardDeviation: 5000000 } },
      { file: 'Product Launch.xlsm', address: 'C9', expected: { type: 'normal', mean: 0.12, standardDeviation: 0.01 } },
      { file: 'Product Launch.xlsm', address: 'C16', expected: { type: 'beta-pert', minimum: 9, likeliest: 12, maximum: 25 } },
      { file: 'Toxic Waste Site.xlsx', address: 'C4', expected: { type: 'normal', mean: 70, standardDeviation: 10 } },
      { file: 'Toxic Waste Site.xlsx', address: 'C6', expected: { type: 'triangular', minimum: 80, likeliest: 110, maximum: 120 } },
      { file: 'Toxic Waste Site.xlsx', address: 'C7', expected: { type: 'lognormal', location: 0 } },
    ];
    const cache = new Map<string, ReturnType<typeof recognizeOracleCbWorkbook>>();
    for (const item of expectations) {
      const path = example(item.file);
      expect(existsSync(path), `缺少参考工作簿：${path}`).toBe(true);
      if (!existsSync(path)) continue;
      if (!cache.has(item.file)) cache.set(item.file, recognizeOracleCbWorkbook(readFileSync(path)));
      const parsed = embeddedAssumption(cache.get(item.file)!, item.address);
      expect(parsed.distribution, `${item.file} ${item.address}`).toMatchObject(item.expected);
      if (item.truncation !== undefined) expect(parsed.truncation, `${item.file} ${item.address}`).toEqual(item.truncation);
    }
    const groundwater = cache.get('Groundwater Cleanup.xlsx')!;
    expect(groundwater.embeddedAssumptions.find((entry) => entry.address === 'D13')?.kind).toBe('decision');
    expect(groundwater.embeddedAssumptions.some((entry) => entry.address === 'D3' && entry.kind === 'forecast')).toBe(true);
    // The C10 comment itself is truncated (no Maximum); keep it explicitly unresolved instead of guessing.
    const truncatedComment = groundwater.embeddedAssumptions.find((entry) => entry.address === 'C10' && entry.kind === 'assumption');
    expect(truncatedComment?.distribution).toBeNull();
    expect(truncatedComment?.diagnostic).toContain('注释三角分布参数不完整');
    const oil = embeddedAssumption(cache.get('Oil Field Development.xlsx')!, 'C4');
    expect(oil.distribution).toMatchObject({ type: 'lognormal' });
    expect((oil.distribution as Extract<DistributionDefinition, { type: 'lognormal' }>).logMean)
      .toBeCloseTo(Math.log(1500) - Math.log1p((300 / 1500) ** 2) / 2, 10);
    const toxic = embeddedAssumption(cache.get('Toxic Waste Site.xlsx')!, 'C7');
    expect((toxic.distribution as Extract<DistributionDefinition, { type: 'lognormal' }>).logMean).toBeCloseTo(Math.log(0.03) - Math.log1p((0.01 / 0.03) ** 2) / 2, 10);
  });

  it('Project Selection：无批注和可见分布表时保持未解析', () => {
    const path = example('Project Selection.xlsx');
    expect(existsSync(path), `缺少参考工作簿：${path}`).toBe(true);
    if (!existsSync(path)) return;
    const report = recognizeOracleCbWorkbook(readFileSync(path));
    expect(report.embeddedAssumptions).toHaveLength(0);
    expect(report.objectReferences.length).toBeGreaterThan(0);
  });

  it('Portfolio Revisited：解析四个基金收益分布', () => {
    const path = example('Portfolio Revisited.xlsx');
    expect(existsSync(path), `缺少参考工作簿：${path}`).toBe(true);
    if (!existsSync(path)) return;
    const report = recognizeOracleCbWorkbook(readFileSync(path));
    expect(embeddedAssumption(report, 'C5').distribution).toMatchObject({ type: 'uniform', minimum: 0.02, maximum: 0.04 });
    expect(embeddedAssumption(report, 'C6').distribution).toMatchObject({ type: 'normal', mean: 0.05, standardDeviation: 0.05 });
    expect(embeddedAssumption(report, 'C7').distribution).toMatchObject({ type: 'normal', mean: 0.07, standardDeviation: 0.12 });
    expect(embeddedAssumption(report, 'C8').distribution).toMatchObject({ type: 'normal', mean: 0.11, standardDeviation: 0.18 });
    expect(report.embeddedAssumptions.filter((entry) => entry.kind === 'decision').map((entry) => entry.address).sort()).toEqual(['C13', 'C14', 'C15', 'C16']);
  });
});

describe('B-07 Multi-Zone Reserves 可见 Spearman 矩阵与自主仿真接线', () => {
  it('解析 Correlations!B2:S19 可见矩阵并映射为七个秩相关对', () => {
    const path = example('Multi-Zone Reserves.xlsx');
    expect(existsSync(path), `缺少参考工作簿：${path}`).toBe(true);
    if (!existsSync(path)) return;
    const report = recognizeOracleCbWorkbook(readFileSync(path));
    expect(report.correlationMatrices).toHaveLength(1);
    const matrix = report.correlationMatrices[0]!;
    expect(matrix.sheet).toBe('Correlations');
    expect(matrix.range).toBe('B2:S19');
    expect(matrix.labels).toHaveLength(18);
    expect(matrix.matrix).toHaveLength(18);
    for (let index = 0; index < 18; index += 1) {
      expect(matrix.matrix[index]![index]).toBe(1);
      for (let other = 0; other < 18; other += 1) {
        expect(matrix.matrix[index]![other]).toBe(matrix.matrix[other]![index]);
      }
    }
    const names = matrix.labels.map((label) => label.toLowerCase());
    const pairValue = (left: string, right: string) => matrix.matrix[names.indexOf(left)]![names.indexOf(right)]!;
    expect(pairValue('zone 1 area (acres)', 'zone 2 area (acres)')).toBeCloseTo(0.75, 12);
    expect(pairValue('zone 1 area (acres)', 'zone 1 thickness (feet)')).toBeCloseTo(0.65, 12);
    expect(pairValue('zone 1 porosity (%)', 'zone 1 water saturation (%)')).toBeCloseTo(-0.4, 12);
    expect(pairValue('zone 2 porosity (%)', 'zone 2 water saturation (%)')).toBeCloseTo(-0.4, 12);
    expect(pairValue('zone 3 porosity (%)', 'zone 3 water saturation (%)')).toBeCloseTo(-0.4, 12);

    const objects = report.embeddedAssumptions
      .filter((entry) => entry.kind === 'assumption')
      .map((entry) => ({ id: `${entry.sheet}!${entry.address}`, sheet: entry.sheet, address: entry.address }));
    expect(objects).toHaveLength(18);
    const overrides = oracleCbDistributionOverrides(objects, report.embeddedAssumptions);
    expect(Object.keys(overrides)).toHaveLength(18);
    const pairs = oracleCbCorrelationPairs(objects, report.embeddedAssumptions, matrix);
    expect(pairs).toHaveLength(7);
    expect(pairs.every((pair) => pair.metric === 'spearman')).toBe(true);
    expect(pairs).toContainEqual({ assumptionIds: ['Model!B5', 'Model!D5'], coefficient: 0.75, metric: 'spearman' });
    expect(pairs).toContainEqual({ assumptionIds: ['Model!B5', 'Model!B6'], coefficient: 0.65, metric: 'spearman' });
    expect(pairs).toContainEqual({ assumptionIds: ['Model!B7', 'Model!B8'], coefficient: -0.4, metric: 'spearman' });
  });

  it('Multi-Zone 自主仿真使用解析分布与秩相关矩阵后标准差收紧到官方口径附近', () => {
    const path = example('Multi-Zone Reserves.xlsx');
    const oraclePath = `${oracleRoot}21.json`;
    expect(existsSync(path), `缺少参考工作簿：${path}`).toBe(true);
    if (!existsSync(path) || !existsSync(oraclePath)) return;
    const bytes = readFileSync(path);
    const report = recognizeOracleCbWorkbook(bytes);
    const workbook = importXlsxForCompatibilityValidation(bytes);
    const objects = report.embeddedAssumptions
      .filter((entry) => entry.kind === 'assumption')
      .map((entry) => ({ id: `${entry.sheet}!${entry.address}`, name: entry.label, sheet: entry.sheet, address: entry.address, kind: 'assumption' as const }));
    const forecastTarget = report.objectReferences.find((reference) => reference.target.replace(/\$/g, '').endsWith('!B14'));
    expect(forecastTarget).toBeDefined();
    objects.push({ id: 'Model!B14', name: 'Total Recoverable Oil (mmstb)', sheet: 'Model', address: 'B14', kind: 'forecast' as const });
    const overrides = oracleCbDistributionOverrides(objects, report.embeddedAssumptions);
    const model = buildRuntimeModel({ ...workbook, id: 'b07-multi-zone', name: 'Multi-Zone Reserves.xlsx', objects }, workbook.sheetCells[workbook.activeSheet], overrides);
    const matrix = report.correlationMatrices[0]!;
    const pairs = oracleCbCorrelationPairs(objects, report.embeddedAssumptions, matrix);
    const correlation = correlationFromPairs(pairs, { repair: true });
    expect(correlation?.metric).toBe('spearman');
    const simulation = runSimulation(model, 1000, 999, 'monte-carlo', correlation, 'below', true);
    expect(simulation.calculationErrors).toBe(0);
    const stats = simulation.forecasts['Model!B14']!.statistics;
    const official = (JSON.parse(readFileSync(oraclePath, 'utf8')) as { stats: Record<string, { mean: number; sd: number }> }).stats['Model!B14']!;
    expect(stats.mean).toBeGreaterThan(80);
    expect(stats.mean).toBeLessThan(105);
    expect(stats.standardDeviation).toBeGreaterThan(24);
    expect(stats.standardDeviation).toBeLessThan(33);
    // The genuine Spearman coupling should move autonomous dispersion closer to the official run.
    const uncorrelated = runSimulation(model, 1000, 999, 'monte-carlo', undefined, 'below', true);
    const uncorrelatedStats = uncorrelated.forecasts['Model!B14']!.statistics;
    expect(Math.abs(stats.standardDeviation - official.sd)).toBeLessThan(Math.abs(uncorrelatedStats.standardDeviation - official.sd) + 0.5);
  });
});

describe('B-07 截断分布采样契约', () => {
  it('截断正态/对数正态的逆 CDF 与拉丁超立方全部落在边界内', () => {
    const truncatedNormal: DistributionDefinition = { type: 'normal', mean: 20, standardDeviation: 0.5, truncation: { lower: 19, upper: 21 } };
    const stratified = sampleLatinHypercube([{ id: 'n', name: 'n', address: 'A1', distribution: truncatedNormal }], 500, 42);
    expect(stratified.n!.every((value) => value >= 19 && value <= 21)).toBe(true);
    const mean = stratified.n!.reduce((sum, value) => sum + value, 0) / stratified.n!.length;
    expect(mean).toBeGreaterThan(19.8);
    expect(mean).toBeLessThan(20.2);
    expect(inverseSample(truncatedNormal, 0)).toBeGreaterThanOrEqual(19);
    expect(inverseSample(truncatedNormal, 1)).toBeLessThanOrEqual(21);

    const truncatedLognormal: DistributionDefinition = {
      type: 'lognormal', location: 0, logMean: Math.log(100), logStandardDeviation: 0.5,
      truncation: { lower: 80, upper: 130 },
    };
    const logStratified = sampleLatinHypercube([{ id: 'l', name: 'l', address: 'A2', distribution: truncatedLognormal }], 500, 77);
    expect(logStratified.l!.every((value) => value >= 80 && value <= 130)).toBe(true);
  });
});
