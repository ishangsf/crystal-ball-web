import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHistogram, summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = 'artifacts/critical-path-oracle-external-sequence-replay.cbw.json';
const evidencePath = 'artifacts/critical-path-public-trial-input-evidence.json';
const rawPath = 'artifacts/critical-path-public-trial-values-raw-a.json';
const builderPath = 'scripts/build-critical-path-oracle-replay-model.ts';
const replayText = readFileSync(replayPath, 'utf8');
const workbookSha = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';
const jointSha = '0033A8A1011536783E82611746B9B0D502E7F97A4F7D90945B71A659E1E2B336';
const assumptionReferences = Array.from({ length: 20 }, (_, index) => `Model!N${index + 4}`);
const indexes = Array.from({ length: 1000 }, (_, index) => index);

function sha(path: string) { return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase(); }
function json(path: string) { return JSON.parse(readFileSync(path, 'utf8')) as any; }
function auditInput(value: any) {
  if (value.sources.oracleWorkbook.sha256 !== workbookSha || value.sequences.jointSha256 !== jointSha) throw new Error('source/joint SHA 不一致。');
  if (value.formulaReplay.status !== 'ready' || value.formulaReplay.target.reference !== 'Model!U4'
    || value.formulaReplay.target.formula !== '=IF(T4<0.0001,1,0)' || value.formulaReplay.exactMatchCount !== 1000) throw new Error('公式 replay 不完整。');
  if (value.correlationContract.status !== 'unresolved' || value.lineage.autonomousProductRunCreated || value.lineage.oracleParityClaimed) throw new Error('不得升级相关性、自主运行或 parity。');
}

describe('Critical Path Oracle external-sequence replay 开放模型', () => {
  it('绑定公开证据、真实来源、20 assumptions+U4映射与固定配置', () => {
    const document = parseOpenModelDocument(replayText);
    const simulation = document.results.simulation!;
    const evidence = json(evidencePath);
    auditInput(evidence);
    expect(sha(replayPath)).toBe('F4508C34CDA7C9A545A3E9A08FA32B23DFAE4CDFDCC164356DA6F47D4F9F1AC9');
    expect(sha(evidencePath)).toBe('B7893DD9EE6B01C0B0B1B60A3C5B2EB77ACCA03A50FDD5A343905B0F87A61BC6');
    expect(evidence.sources.baseline.sha256).toBe(sha(rawPath));
    expect(document.metadata).toMatchObject({ id: 'critical-path-start-fs', name: 'Critical Path', source: 'oracle-cb', oracleSource: { product: 'Oracle Crystal Ball', productVersion: '11.1.4323.0', workbookSha256: workbookSha } });
    expect(document.model.objects).toHaveLength(21);
    expect(Object.keys(document.model.assumptionDistributions)).toHaveLength(20);
    expect(simulation).toMatchObject({
      resultVersion: '1.1.0', runId: 'run-82a880a3e6472958-0002', modelHash: 'fnv1a64:5fcb1e7cec9c4df0',
      executionMode: 'external-sequence', modelId: 'critical-path-start-fs', seed: 999, requestedTrials: 1000, completedTrials: 1000, calculationErrors: 0,
      samplingMethod: 'monte-carlo', percentileDirection: 'below',
      runConfiguration: { requestedTrials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      source: { product: 'Oracle Crystal Ball', workbookSha256: workbookSha },
      oracleChartContract: { version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1', sourceEvidenceId: 'EX-CRITICAL-PATH-START-FS-GFX-BASELINE-MODEL-U4-1000-SEED-999-BELOW', bins: 50, automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 } },
    });
    expect(simulation.mapping.assumptions).toEqual(Object.fromEntries(assumptionReferences.map((reference) => [`critical-path-assumption-${reference.replace('!', '-')}`, reference])));
    expect(simulation.mapping.forecasts).toEqual({ 'critical-path-forecast-Model-U4': 'Model!U4' });
  });

  it('所有序列完整、U4逐项exact，统计与50-bin histogram均可重算', () => {
    const simulation = parseOpenModelDocument(replayText).results.simulation!;
    const rows = json(rawPath).extraction.table.trials as Array<Record<string, number>>;
    const allSeries = [...Object.values(simulation.assumptions), ...Object.values(simulation.forecasts)];
    expect(allSeries).toHaveLength(21);
    for (const series of allSeries) {
      expect(series.trialIndexes).toEqual(indexes);
      expect(series.values).toHaveLength(1000);
      expect(series.values.every(Number.isFinite)).toBe(true);
      expect(series.statistics).toEqual(summarize(series.values));
      expect(series.histogram).toEqual(buildHistogram(series.values));
    }
    expect(simulation.oracleChartContract?.bins).toBe(50);
    const u4 = simulation.forecasts['critical-path-forecast-Model-U4']!;
    u4.values.forEach((value, index) => expect(Object.is(value, rows[index]!['Model!U4']), `U4 trial ${index}`).toBe(true));
  });

  it('parse 深拷贝，并对来源、mapping、索引、数值、统计与图形合同篡改失败闭合', () => {
    const first = parseOpenModelDocument(replayText);
    const second = parseOpenModelDocument(replayText);
    first.results.simulation!.forecasts['critical-path-forecast-Model-U4']!.values[0] = 99;
    expect(second.results.simulation!.forecasts['critical-path-forecast-Model-U4']!.values[0]).not.toBe(99);

    const mutations: Array<(value: any) => void> = [
      (value) => { value.results.simulation.source.workbookSha256 = '0'.repeat(64); },
      (value) => { value.results.simulation.mapping.forecasts['critical-path-forecast-Model-U4'] = 'Model!U5'; },
      (value) => { value.results.simulation.forecasts['critical-path-forecast-Model-U4'].trialIndexes[1] = 0; },
      (value) => { value.results.simulation.forecasts['critical-path-forecast-Model-U4'].values[0] = Number.NaN; },
      (value) => { value.results.simulation.forecasts['critical-path-forecast-Model-U4'].values[0] = 1 - value.results.simulation.forecasts['critical-path-forecast-Model-U4'].values[0]; },
      (value) => { value.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-700x385-v1'; },
    ];
    for (const mutate of mutations) {
      const value = JSON.parse(replayText); mutate(value);
      expect(() => parseOpenModelDocument(JSON.stringify(value))).toThrow();
    }
    const evidence = json(evidencePath);
    expect(() => auditInput({ ...evidence, sequences: { ...evidence.sequences, jointSha256: '0'.repeat(64) } })).toThrow(/SHA/);
    expect(() => auditInput({ ...evidence, formulaReplay: { ...evidence.formulaReplay, target: { ...evidence.formulaReplay.target, formula: '=1' } } })).toThrow(/公式/);
  });

  it('builder确定性且artifact不依赖Oracle运行时、不宣称相关性/RNG/full parity', () => {
    const builder = readFileSync(builderPath, 'utf8');
    expect(builder).toMatch(/INPUT_PATH.*critical-path-public-trial-input-evidence\.json/);
    expect(builder).toMatch(/table\.jointSha256\s*===\s*'0033A8A1011536783E82611746B9B0D502E7F97A4F7D90945B71A659E1E2B336'/);
    expect(builder).toMatch(/JSON\.stringify\(document, null, 2\)/);
    expect(builder).not.toMatch(/Math\.random|Date\.now|CB_DATA_|_XLL\.CB|process\.dlopen|CBCOMDevKit|CBAddIn\.dll|DevKit\.dll/i);
    expect(replayText).not.toMatch(/CB_DATA_|CBCR_|autonomousRngParity|fullOracleParity|correlationCoefficient|Program Files[\\/]Oracle/i);
  });
});
