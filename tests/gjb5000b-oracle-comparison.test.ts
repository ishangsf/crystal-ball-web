import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const evidence = JSON.parse(readFileSync('artifacts/gjb5000b-oracle-comparison.json', 'utf8')) as {
  status: string;
  model: { id: string; name: string };
  runConfiguration: { trials: number; seed: number; samplingMethod: string };
  formulaContract: { status: string; baseCase: Record<string, number> };
  product: { completedTrials: number; calculationErrors: number; forecasts: Record<string, { sampleCount: number; finiteCount: number; statistics: { mean: number } }> };
  oracle: { probeStatus: string; runStatus: string; repeatRunStatus: string; repeatSequenceIdentical: boolean; forecasts: Record<string, { sampleCount: number; finiteCount: number }> };
  comparisonMetrics: Array<{ address: string; meanDifferenceZ: number; ksStatistic: number; ksCriticalAlpha01: number; statisticsCompatible: boolean; trialSequenceIdentical: boolean; exactTrialMatches: number; firstDifferentTrial: number; percentileComparison: Array<{ productValue: number; oracleValue: number; absoluteDifference: number }> }>;
  graphicalComparison: {
    status: string;
    oracleEvidence: { chartBins: number; nativeScreenshotNames: string[]; nativeScreenshotCount: number; nativeScreenshotSha256: Record<string, string>; extractedWorksheetShape: { rows: number; columns: number }; extractedBinCountTotals: number[]; c13DisplayedTrialsAt2_8Sigma: number };
    productContract: { chartBins: number; displayStandardDeviations: number; availableFrequencyStyles: string[]; cumulativeStyle: string; reverseCumulativeStyle: string; meanLine: boolean; dualFrequencyAxes: string[] };
    strictPixelParity: boolean;
    numericParityInheritedFromSimulation: boolean;
  };
  acceptance: { formulaAndBaseCaseMatched: boolean; statisticsCompatible: boolean; trialSequencesIdentical: boolean; productRepeatable: boolean; oracleRepeatable: boolean; oracleNativeGraphEvidenceCaptured: boolean; oracleChartBinsCaptured: boolean; graphicalContractAligned: boolean; strictGraphicalParity: boolean; strictOracleParity: boolean };
  differenceAnalysis: Array<{ code: string; status: string }>;
};

describe('GJB 5000B Oracle 对照证据', () => {
  it('绑定当前模型、固定配置和产品真实运行结果', () => {
    expect(evidence.model).toMatchObject({ id: 'gjb-defect-density-quantification', name: 'GJB 5000B 质量目标与缺陷密度量化' });
    expect(evidence.runConfiguration).toMatchObject({ trials: 1000, seed: 999, samplingMethod: 'monte-carlo' });
    expect(evidence.formulaContract).toMatchObject({ status: 'matched-product-baseline', baseCase: { C13: 0.06, C14: 0.32, C15: 0.0192 } });
    expect(evidence.product).toMatchObject({ completedTrials: 1000, calculationErrors: 0 });
    for (const forecast of Object.values(evidence.product.forecasts)) {
      expect(forecast.sampleCount).toBe(1000);
      expect(forecast.finiteCount).toBe(1000);
      expect(Number.isFinite(forecast.statistics.mean)).toBe(true);
    }
  });

  it('Oracle 与产品均可复现，但逐试验序列和 C13 分布门限不一致', () => {
    expect(evidence.status).toBe('不一致');
    expect(evidence.oracle.probeStatus).toBe('defined');
    expect(evidence.oracle.runStatus).toBe('completed');
    expect(evidence.oracle.repeatRunStatus).toBe('completed');
    expect(evidence.oracle.repeatSequenceIdentical).toBe(true);
    expect(Object.values(evidence.oracle.forecasts)).toHaveLength(3);
    for (const forecast of Object.values(evidence.oracle.forecasts)) {
      expect(forecast).toMatchObject({ sampleCount: 1000, finiteCount: 1000 });
    }
    expect(evidence.acceptance).toMatchObject({
      formulaAndBaseCaseMatched: true,
      statisticsCompatible: false,
      trialSequencesIdentical: false,
      productRepeatable: true,
      oracleRepeatable: true,
      strictOracleParity: false,
    });
    expect(evidence.comparisonMetrics.map((item) => item.address)).toEqual(['C13', 'C14', 'C15']);
    expect(evidence.comparisonMetrics.find((item) => item.address === 'C13')).toMatchObject({ statisticsCompatible: false, trialSequenceIdentical: false, exactTrialMatches: 0, firstDifferentTrial: 1 });
    for (const address of ['C14', 'C15']) {
      expect(evidence.comparisonMetrics.find((item) => item.address === address)).toMatchObject({ statisticsCompatible: true, trialSequenceIdentical: false, exactTrialMatches: 0, firstDifferentTrial: 1 });
    }
    for (const metric of evidence.comparisonMetrics) {
      expect(metric.percentileComparison).toHaveLength(5);
      expect(metric.percentileComparison.every((item) => Number.isFinite(item.productValue) && Number.isFinite(item.oracleValue) && Number.isFinite(item.absoluteDifference))).toBe(true);
    }
    expect(evidence.differenceAnalysis).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'INPUT', status: 'matched' }),
      expect.objectContaining({ code: 'FORMULA', status: 'matched' }),
      expect.objectContaining({ code: 'ALG/STAT', status: 'different' }),
      expect.objectContaining({ code: 'RNG', status: 'different' }),
      expect.objectContaining({ code: 'GFX', status: 'contract-aligned-numeric-different' }),
    ]));
  });

  it('绑定 Oracle 原生七类图形证据并保持严格图形 parity 为否', () => {
    expect(evidence.graphicalComparison).toMatchObject({
      status: '图形合同已对齐，数值仍有差异',
      oracleEvidence: {
        chartBins: 50,
        nativeScreenshotCount: 7,
        extractedWorksheetShape: { rows: 82, columns: 10 },
        extractedBinCountTotals: [1000, 1000, 1000],
        c13DisplayedTrialsAt2_8Sigma: 997,
      },
      productContract: {
        chartBins: 50,
        displayStandardDeviations: 2.8,
        availableFrequencyStyles: ['column', 'area', 'outline'],
        cumulativeStyle: 'outline',
        reverseCumulativeStyle: 'outline',
        meanLine: true,
        dualFrequencyAxes: ['probability', 'frequency'],
      },
      strictPixelParity: false,
      numericParityInheritedFromSimulation: false,
    });
    expect(evidence.acceptance).toMatchObject({
      oracleNativeGraphEvidenceCaptured: true,
      oracleChartBinsCaptured: true,
      graphicalContractAligned: true,
      strictGraphicalParity: false,
      strictOracleParity: false,
    });
    const expectedNames = ['frequency-column', 'frequency-area', 'frequency-outline', 'cumulative-outline', 'reverse-cumulative-outline', 'statistics-table', 'percentiles-table'];
    expect(evidence.graphicalComparison.oracleEvidence.nativeScreenshotNames).toEqual(expectedNames);
    for (const name of expectedNames) {
      const path = `artifacts/gjb5000b-oracle-charts/${name}.png`;
      expect(existsSync(path), path).toBe(true);
      const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
      expect(sha256).toBe(evidence.graphicalComparison.oracleEvidence.nativeScreenshotSha256[name]);
    }
  });
});
