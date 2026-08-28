import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHistogram, summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json';
const publicTrialsPath = 'artifacts/crystal-ball-public-trial-inputs-cell-phone.json';
const replayText = readFileSync(replayPath, 'utf8');
const publicEvidence = JSON.parse(readFileSync(publicTrialsPath, 'utf8')) as any;
const indexes = Array.from({ length: 1000 }, (_, index) => index);

describe('Cell Phone Oracle 公开 external-sequence replay 开放模型', () => {
  it('通过 parser 并绑定可见模型、完整运行配置及 external-sequence 谱系', () => {
    const document = parseOpenModelDocument(replayText);
    const simulation = document.results.simulation!;
    expect(createHash('sha256').update(replayText).digest('hex').toUpperCase()).toBe('DA7D1BE201D37F69E6AC88AE15E6578A3904605395E95449CEF8EF4B5A2CAAAF');
    expect(document.metadata).toMatchObject({
      id: 'cell-phone', name: 'Cell Phone', source: 'oracle-cb',
      oracleSource: { product: 'Oracle Crystal Ball', productVersion: '11.1.4323.0', workbookSha256: '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610' },
    });
    expect(document.model.objects).toEqual([
      { id: 'cell-phone-assumption-Model-D11', address: 'D11', name: 'Actual Minutes', kind: 'assumption', sheet: 'Model' },
      { id: 'cell-phone-assumption-Model-D12', address: 'D12', name: '% Long Distance (LD)', kind: 'assumption', sheet: 'Model' },
      { id: 'cell-phone-forecast-Model-D15', address: 'D15', name: 'Cost Savings w/Cellular World', kind: 'forecast', sheet: 'Model' },
    ]);
    expect(document.model.assumptionDistributions).toEqual({
      'cell-phone-assumption-Model-D11': { type: 'normal', mean: 400, standardDeviation: 20 },
      'cell-phone-assumption-Model-D12': { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
    });
    expect(simulation).toMatchObject({
      resultVersion: '1.1.0', runId: 'run-ed47e04d7db94d60-0002', modelHash: 'fnv1a64:10160d09b0637c85',
      executionMode: 'external-sequence', modelId: 'cell-phone', modelName: 'Cell Phone', seed: 999,
      requestedTrials: 1000, completedTrials: 1000, calculationErrors: 0, samplingMethod: 'monte-carlo', percentileDirection: 'below',
      runConfiguration: { requestedTrials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      source: { product: 'Oracle Crystal Ball', workbookSha256: '125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610' },
      mapping: { assumptions: { 'cell-phone-assumption-Model-D11': 'Model!D11', 'cell-phone-assumption-Model-D12': 'Model!D12' }, forecasts: { 'cell-phone-forecast-Model-D15': 'Model!D15' } },
    });
  });

  it('D11/D12/D15 与公开 Trial Values、连续索引及可见公式逐项 Object.is', () => {
    const simulation = parseOpenModelDocument(replayText).results.simulation!;
    const rows = publicEvidence.extraction.table.trials as Array<Record<string, number>>;
    const series = {
      'Model!D11': simulation.assumptions['cell-phone-assumption-Model-D11']!,
      'Model!D12': simulation.assumptions['cell-phone-assumption-Model-D12']!,
      'Model!D15': simulation.forecasts['cell-phone-forecast-Model-D15']!,
    };
    for (const [reference, value] of Object.entries(series)) {
      expect(value.trialIndexes).toEqual(indexes);
      expect(value.values).toHaveLength(1000);
      value.values.forEach((item, index) => expect(Object.is(item, rows[index]![reference]), `${reference} trial ${index}`).toBe(true));
    }
    rows.forEach((row, index) => {
      const minutes = row['Model!D11']!;
      const rate = row['Model!D12']!;
      const replayed = minutes <= 400 ? 35 + minutes * rate * 0.08 - 39.99 : 35 + minutes * rate * 0.08 - (39.99 + 0.4 * (minutes - 400));
      expect(Object.is(replayed, series['Model!D15'].values[index]), `formula trial ${index}`).toBe(true);
    });
  });

  it('统计与 histogram 可由各自 values 精确重算', () => {
    const simulation = parseOpenModelDocument(replayText).results.simulation!;
    for (const value of [...Object.values(simulation.assumptions), ...Object.values(simulation.forecasts)]) {
      expect(value.statistics).toEqual(summarize(value.values));
      expect(value.histogram).toEqual(buildHistogram(value.values));
    }
  });

  it('parser 深拷贝且 source hash / values 篡改失败闭合', () => {
    const first = parseOpenModelDocument(replayText);
    const second = parseOpenModelDocument(replayText);
    first.results.simulation!.forecasts['cell-phone-forecast-Model-D15']!.values[0] = 999;
    expect(second.results.simulation!.forecasts['cell-phone-forecast-Model-D15']!.values[0]).not.toBe(999);

    const sourceTamper = JSON.parse(replayText);
    sourceTamper.results.simulation.source.workbookSha256 = '0'.repeat(64);
    expect(() => parseOpenModelDocument(JSON.stringify(sourceTamper))).toThrow(/metadata\.oracleSource|external-sequence.*source|来源|SHA|workbook/i);
    const valueTamper = JSON.parse(replayText);
    valueTamper.results.simulation.forecasts['cell-phone-forecast-Model-D15'].values[0] += 1;
    expect(() => parseOpenModelDocument(JSON.stringify(valueTamper))).toThrow(/统计|直方图|重算|试验值/);
  });

  it('portable artifact 不含私有载荷、Oracle runtime 依赖或自主 RNG parity 声明', () => {
    expect(replayText).not.toMatch(/CB_DATA_|_XLL\.CB|privatePayload|autonomousRngParity|Oracle runtime dependency/i);
    expect(replayText).not.toMatch(/CBDevKit\.xla|CBCOMDevKit|CBAddIn\.dll|Program Files[\\/]Oracle/i);
    const builder = readFileSync('scripts/build-cell-phone-oracle-replay-model.ts', 'utf8');
    expect(builder).toMatch(/const outputText = `\$\{JSON\.stringify\(document, null, 2\)\}\\n`/);
    expect(builder).toMatch(/writeFileSync\(outputPath, outputText\)/);
    expect(builder).not.toMatch(/Math\.random|Date\.now/);
  });
});
