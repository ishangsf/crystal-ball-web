import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHistogram, summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = 'artifacts/inventory-weeks-oracle-external-sequence-replay.cbw.json';
const rawPath = 'artifacts/inventory-public-trial-values-raw-a.json';
const evidencePath = 'artifacts/inventory-public-trial-input-evidence.json';
const replayText = readFileSync(replayPath, 'utf8');
const workbookSha = '4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83';
const assumptions = Array.from({ length: 52 }, (_, index) => `Model!G${index + 11}`);
const indexes = Array.from({ length: 1000 }, (_, index) => index);
const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

describe('Inventory System Oracle external-sequence replay', () => {
  it('解析并绑定53对象、公开来源、固定配置及654×362图形合同', () => {
    const document = parseOpenModelDocument(replayText);
    const simulation = document.results.simulation!;
    expect(sha(replayPath)).toBe('E4B2DE90C06D752D56E873DD92685B8C74DC16470B553731AA34BAFE1108864D');
    expect(sha(evidencePath)).toBe('F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A');
    expect(document.metadata).toMatchObject({ id: 'inventory-weeks', name: 'Inventory System', source: 'oracle-cb', oracleSource: { product: 'Oracle Crystal Ball', productVersion: '11.1.4323.0', workbookSha256: workbookSha } });
    expect(document.model.objects).toHaveLength(53);
    expect(Object.keys(document.model.assumptionDistributions)).toHaveLength(52);
    expect(Object.values(document.model.assumptionDistributions)).toEqual(
      Array.from({ length: 52 }, () => ({ type: 'poisson', lambda: 100 })),
    );
    expect(simulation).toMatchObject({
      resultVersion: '1.1.0', runId: 'run-b83bc1ddd4da6cd5-0002', modelHash: 'fnv1a64:f167d2d41d2ba0de', executionMode: 'external-sequence', modelId: 'inventory-weeks', seed: 999,
      requestedTrials: 1000, completedTrials: 1000, calculationErrors: 0, samplingMethod: 'monte-carlo', percentileDirection: 'below',
      runConfiguration: { requestedTrials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      source: { product: 'Oracle Crystal Ball', workbookSha256: workbookSha },
      oracleChartContract: { version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-654x362-v1', sourceEvidenceId: 'EX-INVENTORY-WEEKS-GFX-BASELINE-MODEL-P6-1000-SEED-999-BELOW', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 654, height: 362 } },
    });
    expect(simulation.mapping.assumptions).toEqual(Object.fromEntries(assumptions.map((reference) => [`inventory-assumption-${reference.replace('!', '-')}`, reference])));
    expect(simulation.mapping.forecasts).toEqual({ 'inventory-forecast-Model-P6': 'Model!P6' });
  });

  it('52 assumptions与P6均保留完整索引、有限值、统计和histogram，P6逐项exact', () => {
    const simulation = parseOpenModelDocument(replayText).results.simulation!;
    const rows = (JSON.parse(readFileSync(rawPath, 'utf8')) as any).extraction.table.trials as Array<Record<string, number>>;
    const series = [...Object.values(simulation.assumptions), ...Object.values(simulation.forecasts)];
    expect(series).toHaveLength(53);
    for (const item of series) {
      expect(item.trialIndexes).toEqual(indexes);
      expect(item.values).toHaveLength(1000);
      expect(item.values.every(Number.isFinite)).toBe(true);
      expect(item.statistics).toEqual(summarize(item.values));
      expect(item.histogram).toEqual(buildHistogram(item.values));
    }
    const p6 = simulation.forecasts['inventory-forecast-Model-P6']!;
    p6.values.forEach((value, index) => expect(Object.is(value, rows[index]!['Model!P6']), `P6 trial ${index}`).toBe(true));
  });

  it('parse深拷贝且source/mapping/index/value/profile/crop篡改失败闭合', () => {
    const a = parseOpenModelDocument(replayText);
    const b = parseOpenModelDocument(replayText);
    a.results.simulation!.forecasts['inventory-forecast-Model-P6']!.values[0] = -1;
    expect(b.results.simulation!.forecasts['inventory-forecast-Model-P6']!.values[0]).not.toBe(-1);
    const mutations: Array<(value: any) => void> = [
      (value) => { value.results.simulation.source.workbookSha256 = '0'.repeat(64); },
      (value) => { value.results.simulation.mapping.forecasts['inventory-forecast-Model-P6'] = 'Model!P7'; },
      (value) => { value.results.simulation.forecasts['inventory-forecast-Model-P6'].trialIndexes[1] = 0; },
      (value) => { value.results.simulation.forecasts['inventory-forecast-Model-P6'].values[0] += 1; },
      (value) => { value.results.simulation.forecasts['inventory-forecast-Model-P6'].values[0] = Number.NaN; },
      (value) => { value.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-708x385-v1'; },
      (value) => { value.results.simulation.oracleChartContract.nativeContentCrop = { width: 708, height: 385 }; },
      (value) => { value.model.assumptionDistributions['inventory-assumption-Model-G11'] = { type: 'triangular', minimum: 0, likeliest: 100, maximum: 200 }; },
    ];
    for (const mutate of mutations) { const value = JSON.parse(replayText); mutate(value); expect(() => parseOpenModelDocument(JSON.stringify(value))).toThrow(); }
  });

  it('artifact不含私有载荷、Oracle运行时依赖或自主RNG/full parity声明', () => {
    expect(replayText).not.toMatch(/CB_DATA_|_XLL\.CB|CBCOMDevKit|CBAddIn\.dll|DevKit\.dll|autonomousRngParity|fullOracleParity|correlationCoefficient|Program Files[\\/]Oracle/i);
    const builder = readFileSync('scripts/build-inventory-oracle-replay-model.ts', 'utf8');
    expect(builder).toMatch(/jointSha256\s*===\s*'61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D'/);
    expect(builder).toMatch(/layoutProfileId:\s*'oracle-cb-11\.1-forecast-content-654x362-v1'/);
    expect(builder).toMatch(/nativeContentCrop:\s*\{ width: 654, height: 362 \}/);
    expect(builder).toMatch(/definition\.type === 'poisson' && definition\.lambda === 100/);
    expect(builder).toMatch(/distributions\[id\] = \{ type: 'poisson', lambda: 100 \}/);
    expect(builder).not.toMatch(/bounds.*\.sort|type:\s*'triangular'.*minimum.*likeliest.*maximum/);
    expect(builder).not.toMatch(/Math\.random|Date\.now|CB_DATA_|_XLL\.CB|process\.dlopen/i);
  });
});
