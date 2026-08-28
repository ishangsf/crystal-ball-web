import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHistogram, summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = 'artifacts/sales-projection-oracle-external-sequence-replay.cbw.json';
const trialsPath = 'artifacts/crystal-ball-public-trial-values-sales-projection-a.json';
const replayText = readFileSync(replayPath, 'utf8');
const trials = (JSON.parse(readFileSync(trialsPath, 'utf8')) as { extraction: { table: { trials: Array<Record<string, number>> } } }).extraction.table.trials;
const assumptionIds = Array.from({ length: 12 }, (_, index) => `sales-projection-assumption-Model-D${index + 4}`);
const indexes = Array.from({ length: 1000 }, (_, index) => index);

describe('Sales Projection Oracle 公开 external-sequence replay', () => {
  it('绑定可见模型、12个假设、F15与完整运行/图形谱系', () => {
    const document = parseOpenModelDocument(replayText);
    const simulation = document.results.simulation!;
    expect(createHash('sha256').update(replayText).digest('hex').toUpperCase()).toBe('F748C4D01860E694577BC969ECFA0492BB9838280EBFB4F0CB503556B9674D78');
    expect(document.metadata).toMatchObject({ id: 'sales-projection', name: 'Sales Projection', source: 'oracle-cb', oracleSource: { product: 'Oracle Crystal Ball', productVersion: '11.1.4323.0', workbookSha256: 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E' } });
    expect(document.model.objects.filter((object) => object.kind === 'assumption')).toHaveLength(12);
    expect(document.model.objects.filter((object) => object.kind === 'forecast')).toEqual([{ id: 'sales-projection-forecast-Model-F15', address: 'F15', name: 'Ending Sales Year 3 - Q4', kind: 'forecast', sheet: 'Model' }]);
    expect(Object.keys(document.model.assumptionDistributions)).toEqual(assumptionIds);
    expect(Object.values(document.model.assumptionDistributions).every((distribution) => distribution.type === 'normal')).toBe(true);
    expect(simulation).toMatchObject({ resultVersion: '1.1.0', runId: 'run-821a4fc4d9f9d45c-0002', modelHash: 'fnv1a64:0e3a9f53a1c4f5d8', executionMode: 'external-sequence', modelId: 'sales-projection', requestedTrials: 1000, completedTrials: 1000, calculationErrors: 0, seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below', runConfiguration: { requestedTrials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' }, source: { workbookSha256: 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E' }, oracleChartContract: { version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1', sourceEvidenceId: 'EX-SALES-PROJECTION-GFX-BASELINE-MODEL-F15-1000-SEED-999-BELOW', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 } } });
  });

  it('D4:D15与F15逐值绑定公开1000行，且F15由可见递推Object.is重放', () => {
    const simulation = parseOpenModelDocument(replayText).results.simulation!;
    for (let index = 0; index < assumptionIds.length; index += 1) {
      const series = simulation.assumptions[assumptionIds[index]!]!;
      const reference = `Model!D${index + 4}`;
      expect(series.trialIndexes).toEqual(indexes);
      expect(series.values.every((value, trial) => Object.is(value, trials[trial]![reference]))).toBe(true);
    }
    const forecast = simulation.forecasts['sales-projection-forecast-Model-F15']!;
    expect(forecast.trialIndexes).toEqual(indexes);
    trials.forEach((row, trial) => {
      let sales = 12200000;
      for (let quarter = 4; quarter <= 15; quarter += 1) sales = sales + sales * row[`Model!D${quarter}`]!;
      expect(Object.is(sales, forecast.values[trial]), `F15 trial ${trial}`).toBe(true);
      expect(Object.is(forecast.values[trial], row['Model!F15']), `public F15 trial ${trial}`).toBe(true);
    });
  });

  it('每条series统计与histogram均由values重算且parser深拷贝', () => {
    const first = parseOpenModelDocument(replayText);
    const second = parseOpenModelDocument(replayText);
    const simulation = first.results.simulation!;
    for (const series of [...Object.values(simulation.assumptions), ...Object.values(simulation.forecasts)]) {
      expect(series.statistics).toEqual(summarize(series.values));
      expect(series.histogram).toEqual(buildHistogram(series.values));
    }
    simulation.forecasts['sales-projection-forecast-Model-F15']!.values[0] = 1;
    expect(second.results.simulation!.forecasts['sales-projection-forecast-Model-F15']!.values[0]).not.toBe(1);
  });

  it('profile/crop/source/mapping/trial/value/stat/hist篡改均失败闭合', () => {
    const original = JSON.parse(replayText);
    const mutations: Array<(copy: typeof original) => void> = [
      (copy) => { copy.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-700x385-v1'; },
      (copy) => { copy.results.simulation.oracleChartContract.nativeContentCrop.width = 700; },
      (copy) => { copy.results.simulation.source.workbookSha256 = '0'.repeat(64); },
      (copy) => { copy.results.simulation.mapping.assumptions[assumptionIds[0]!] = 'Model!D5'; },
      (copy) => { copy.results.simulation.assumptions[assumptionIds[0]!].trialIndexes[0] = 1; },
      (copy) => { copy.results.simulation.forecasts['sales-projection-forecast-Model-F15'].values[0] += 1; },
      (copy) => { copy.results.simulation.forecasts['sales-projection-forecast-Model-F15'].statistics.mean += 1; },
      (copy) => { copy.results.simulation.forecasts['sales-projection-forecast-Model-F15'].histogram[0].count += 1; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(original);
      mutate(copy);
      expect(() => parseOpenModelDocument(JSON.stringify(copy))).toThrow();
    }
  });

  it('portable replay不依赖Oracle runtime、私有载荷或自主RNG/parity声明', () => {
    expect(replayText).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB|CBDevKit\.xla|CBCOMDevKit|CBAddIn\.dll|Program Files[\\/]Oracle|autonomousRngParity|oracleParityClaimed/i);
    const builder = readFileSync('scripts/build-sales-projection-oracle-replay-model.ts', 'utf8');
    expect(builder).toMatch(/createOpenModelDocument/);
    expect(builder).toMatch(/parseOpenModelDocument/);
    expect(builder).not.toMatch(/Math\.random|Date\.now|CB_DATA_|_XLL\.CB|CBDevKit\.xla|CBCOMDevKit|CBAddIn\.dll|process\.dlopen|require\(['"](?:edge|ffi)/i);
    expect(builder).toMatch(/filter\(\(name\) =>[\s\S]*?!\/\^\(CB_\|CBCR_\)\/i\.test\(name\.name\)\)/);
  });
});
