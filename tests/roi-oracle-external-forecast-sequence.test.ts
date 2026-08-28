import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildHistogram, summarize } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = 'artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json';
const rawPath = 'artifacts/roi-public-trial-values-raw-a.json';
const evidencePath = 'artifacts/roi-public-trial-input-evidence.json';
const cashflowProbePath = 'artifacts/roi-excel-irr-public-cashflow-probe.json';
const workbookProbePath = 'artifacts/roi-excel-visible-workbook-replay-probe.json';
const replayText = readFileSync(replayPath, 'utf8');
const workbookSha = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const evidenceSha = '32CE8AAAEABA8D9408890577D53B1DA14A98DF553A6C1E1A9F43C8AEF35BA6A6';
const forecastId = 'roi-forecast-ROI-Model-D15';
const indexes = Array.from({ length: 1000 }, (_, index) => index);

const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as any;

function auditProbe(value: any, kind: 'cashflow' | 'workbook'): void {
  const exact = kind === 'cashflow' ? value.comparison.oracleExactMatchCount : value.comparison.exactMatchCount;
  const different = kind === 'cashflow' ? value.comparison.oracleDifferentCount : value.comparison.differentCount;
  const maximumDifference = kind === 'cashflow' ? value.comparison.maximumOracleAbsoluteDifference : value.comparison.maximumAbsoluteDifference;
  if (value.status !== 'completed' || value.execution.completed !== 1000 || exact !== 98
    || different !== 902 || maximumDifference !== 1.3770429241333204e-11
    || !value.cleanup.quitRequested || value.cleanup.forcedTermination || !value.cleanup.processExited) throw new Error('Excel probe 完成性或数值诊断无效。');
  if (kind === 'cashflow') {
    if (value.source.oracleWorkbookOpened || value.source.oraclePrivatePayloadRead || value.source.workbookWritten
      || !value.source.macrosDisabled || value.source.externalLinksUpdated) throw new Error('cashflow probe 安全合同无效。');
  } else if (value.source.workbookSha256Before !== workbookSha || value.source.workbookSha256After !== workbookSha
    || value.source.sourceWorkbookModified || !value.source.workbookOpenedReadOnly || value.source.workbookSaved
    || value.source.sourceVbaExecuted || value.source.oraclePrivatePayloadRead || !value.source.macrosDisabled
    || value.source.externalLinksUpdated || !value.cleanup.closeWithoutSaveRequested) throw new Error('visible workbook probe 安全合同无效。');
}

describe('ROI Oracle external-forecast-sequence 开放模型', () => {
  it('保留公开 D15 exact 序列并绑定来源、配置、provenance 与 708×385 图形合同', () => {
    expect(sha256(replayPath)).toBe('8ECA1CD3B1E64936B97B6453C4A44647723B65A3B67BC98074A116F44BC09956');
    expect(sha256(evidencePath)).toBe(evidenceSha);
    const document = parseOpenModelDocument(replayText);
    const simulation = document.results.simulation!;
    expect(document.metadata).toMatchObject({ source: 'oracle-cb', oracleSource: { product: 'Oracle Crystal Ball', productVersion: '11.1.4323.0', workbookSha256: workbookSha } });
    expect(simulation).toMatchObject({
      resultVersion: '1.1.0', runId: 'run-0c859a4a79a1e0d4-0002', modelHash: 'fnv1a64:3f676ada656de1d4',
      executionMode: 'external-forecast-sequence', requestedTrials: 1000, completedTrials: 1000, calculationErrors: 0,
      seed: 999, samplingMethod: 'monte-carlo', percentileDirection: 'below',
      runConfiguration: { requestedTrials: 1000, seed: 999, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below' },
      source: { product: 'Oracle Crystal Ball', productVersion: '11.1.4323.0', workbookSha256: workbookSha },
      mapping: { forecasts: { [forecastId]: 'ROI Model!D15' } },
      formulaReplay: { status: 'blocked-non-bit-exact', evidenceSha256: evidenceSha, exactMatchCount: 147, replayedTrialCount: 1000, mismatchCount: 853, maxAbsoluteDifference: 1.2013723349468819e-12 },
      oracleChartContract: {
        version: '1.1.0', layoutProfileId: 'oracle-cb-11.1-forecast-content-708x385-v1', sourceEvidenceId: 'EX-ROI-IRR-GFX-BASELINE-ROI MODEL-D15-1000-SEED-999-BELOW', bins: 50, valueLabelFormat: 'percentage',
        xAxisTicks: { minimum: 0.32, maximum: 0.68, step: 0.04 }, frequencyAxisTicks: { minimum: 0, maximum: 52, step: 4 },
        automaticDisplay: { standardDeviations: 2.8, includeMaximum: true }, nativeContentCrop: { width: 708, height: 385 },
      },
    });
    const rawRows = json(rawPath).extraction.table.trials as Array<Record<string, number>>;
    const forecast = simulation.forecasts[forecastId]!;
    expect(forecast.trialIndexes).toEqual(indexes);
    expect(forecast.values).toHaveLength(1000);
    forecast.values.forEach((value, index) => expect(Object.is(value, rawRows[index]!['ROI Model!D15']), `D15 trial ${index}`).toBe(true));
  });

  it('统计和 histogram 仅由 exact forecast sequence 自主重算', () => {
    const forecast = parseOpenModelDocument(replayText).results.simulation!.forecasts[forecastId]!;
    expect(forecast.values.every(Number.isFinite)).toBe(true);
    expect(forecast.statistics).toEqual(summarize(forecast.values));
    expect(forecast.histogram).toEqual(buildHistogram(forecast.values));
    expect(forecast.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(1000);
    expect(forecast.histogram.every((bin) => Object.values(bin).every(Number.isFinite))).toBe(true);
  });

  it('parse 深拷贝并拒绝 executionMode/source/mapping/provenance/value/stat/hist/chart 篡改', () => {
    const first = parseOpenModelDocument(replayText); const second = parseOpenModelDocument(replayText);
    first.results.simulation!.forecasts[forecastId]!.values[0] = 99;
    expect(second.results.simulation!.forecasts[forecastId]!.values[0]).not.toBe(99);
    const mutations: Array<(value: any) => void> = [
      (value) => { value.results.simulation.executionMode = 'external-sequence'; },
      (value) => { value.results.simulation.source.workbookSha256 = '0'.repeat(64); },
      (value) => { value.results.simulation.mapping.forecasts[forecastId] = 'ROI Model!D16'; },
      (value) => { value.results.simulation.formulaReplay.status = 'ready'; },
      (value) => { value.results.simulation.formulaReplay.exactMatchCount = 148; },
      (value) => { value.results.simulation.forecasts[forecastId].trialIndexes[1] = 0; },
      (value) => { value.results.simulation.forecasts[forecastId].values[0] += 1e-6; },
      (value) => { value.results.simulation.forecasts[forecastId].statistics.mean += 1; },
      (value) => { value.results.simulation.forecasts[forecastId].histogram[0].count += 1; },
      (value) => { value.results.simulation.oracleChartContract.nativeContentCrop.width = 700; },
      (value) => { value.results.simulation.oracleChartContract.xAxisTicks = { minimum: 0.32, maximum: 0.7, step: 0.04 }; },
      (value) => { value.results.simulation.oracleChartContract.frequencyAxisTicks = { minimum: 0, maximum: 52, step: 5 }; },
    ];
    for (const mutate of mutations) {
      const copy = JSON.parse(replayText); mutate(copy);
      expect(() => parseOpenModelDocument(JSON.stringify(copy))).toThrow();
    }
  });

  it('两种 Excel 公开复算均诚实记录 98/1000 exact，且只读、禁宏、不保存、精确清理', () => {
    expect(sha256(cashflowProbePath)).toBe('B1EE6CBEE367D6558774043FC93CB9E685459E385DD3EB7ABC0C38D306CEF56D');
    expect(sha256(workbookProbePath)).toBe('3678E2F8D5504164970B01DC9EC45D03A7B770D41B3ADE237AAEA5DC6191D0E1');
    const cashflow = json(cashflowProbePath); const workbook = json(workbookProbePath);
    auditProbe(cashflow, 'cashflow'); auditProbe(workbook, 'workbook');
    expect(cashflow).toMatchObject({ evidenceType: 'excel-roi-irr-public-cashflow-probe', comparison: { oracleExactMatchCount: 98, oracleDifferentCount: 902, maximumOracleAbsoluteDifference: 1.3770429241333204e-11 } });
    expect(workbook).toMatchObject({ evidenceType: 'excel-roi-visible-workbook-replay-probe', comparison: { exactMatchCount: 98, differentCount: 902, maximumAbsoluteDifference: 1.3770429241333204e-11 } });
  });

  it('明确隔离自主 RNG、公式 parity、相关性、完整 Oracle parity 与生产运行时依赖', () => {
    const evidence = json(evidencePath);
    expect(evidence.formulaReplay).toMatchObject({ status: 'blocked-non-bit-exact', exactMatchCount: 147, replayedTrialCount: 1000, mismatchCount: 853, maxAbsoluteDifference: 1.2013723349468819e-12 });
    expect(evidence.lineage).toEqual({ executionMode: 'public-trial-values-capture', oracleProductionDependency: false, autonomousProductRunCreated: false, productRunId: null, productModelHash: null, oracleParityClaimed: false });
    expect(evidence.correlationContract.status).toBe('unresolved');
    expect(replayText).not.toMatch(/CB_DATA_|CBCR_|autonomousRngParity\s*"?\s*:\s*true|fullOracleParity\s*"?\s*:\s*true|oracleRuntimeDependency\s*"?\s*:\s*true/);
  });
});
