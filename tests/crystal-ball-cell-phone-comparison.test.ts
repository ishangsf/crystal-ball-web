import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { hashRuntimeModel } from '../src/engine/lineage';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { runSimulation } from '../src/engine/simulation';
import type { DistributionDefinition, RuntimeModel, SimulationResult } from '../src/engine/types';
import type { WorkbookModel } from '../src/types';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx';
const productArtifactPath = fileURLToPath(new URL('../artifacts/product-cell-phone-comparison.json', import.meta.url));
const oracleArtifactPath = fileURLToPath(new URL('../artifacts/crystal-ball-reference-cell-phone.json', import.meta.url));

type ProductComparisonEvidence = {
  status: string;
  differenceCategory: string | null;
  input: {
    oracleEvidenceId: string;
    oracleWorkbookSha256: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
  };
  productRun: {
    runId: string;
    modelHash: string;
    resultVersion: string;
    engineVersion: string;
    completedTrials: number;
    calculationErrors: number;
    statistics: Record<string, unknown>;
    percentiles: Record<string, unknown>;
    trialValues: number[];
    assumptionTrialValues: Record<string, number[]>;
  };
  diagnostics: {
    oracleSequence: {
      actualCount: number;
      expectedCount: number;
      comparedCount: number;
      maxAbsoluteDifference: number;
      exactMatchCount: number;
      firstMismatch: { index: number; actual: number; expected: number; difference: number } | null;
    };
    distributionSampling: {
      oracleForecastDistribution: {
        status: string;
        ksStatistic: number;
        ksCriticalValue95: number;
        compatibleAt95: boolean;
        diagnostics: string[];
      };
    };
  };
};

type OracleReferenceEvidence = {
  evidenceId: string;
  source: { workbookSha256: string };
  forecast: { reference: string };
  trialValues: number[];
};

const productEnabled = existsSync(productArtifactPath) && existsSync(oracleArtifactPath) && existsSync(workbookPath);
const productArtifact = productEnabled
  ? JSON.parse(readFileSync(productArtifactPath, 'utf8')) as ProductComparisonEvidence
  : undefined;
const oracleArtifact = productEnabled
  ? JSON.parse(readFileSync(oracleArtifactPath, 'utf8')) as OracleReferenceEvidence
  : undefined;

const candidateDistributions: Record<string, DistributionDefinition> = {
  'cell-phone-assumption-Model-D11': { type: 'normal', mean: 400, standardDeviation: 20 },
  'cell-phone-assumption-Model-D12': { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
};

const objects: WorkbookModel['objects'] = [
  { id: 'cell-phone-assumption-Model-D11', address: 'D11', name: 'Actual Minutes', kind: 'assumption', sheet: 'Model' },
  { id: 'cell-phone-assumption-Model-D12', address: 'D12', name: '% Long Distance (LD)', kind: 'assumption', sheet: 'Model' },
  { id: 'cell-phone-forecast-Model-D15', address: 'D15', name: 'Cost Savings w/Cellular World', kind: 'forecast', sheet: 'Model' },
];

function productRuntimeModel(): RuntimeModel {
  const parsed = importXlsxForCompatibilityValidation(new Uint8Array(readFileSync(workbookPath)));
  const recalculated = recalculateWorkbookCells(parsed.sheetCells, {
    preserveValuesOnEvaluationError: false,
    definedNames: parsed.definedNames,
  });
  expect(recalculated.diagnostics, '[LINEAGE] Cell Phone formula diagnostics').toHaveLength(0);
  const workbook: WorkbookModel = {
    id: 'cell-phone',
    name: 'Cell Phone',
    file: 'Cell Phone.xlsx',
    category: 'Oracle 只读兼容回归',
    description: 'Cell Phone 可见参数候选回归模型',
    sheets: parsed.sheets,
    activeSheet: parsed.activeSheet,
    cells: recalculated.sheetCells[parsed.activeSheet] ?? {},
    sheetCells: recalculated.sheetCells,
    definedNames: parsed.definedNames,
    mergedRanges: parsed.mergedRanges,
    objects,
  };
  return buildRuntimeModel(workbook, recalculated.sheetCells[parsed.activeSheet] ?? {}, candidateDistributions);
}

function runProductModel(model: RuntimeModel): SimulationResult {
  const product = productArtifact!;
  return runSimulation(model, product.input.trials, product.input.seed, 'monte-carlo', undefined, 'below');
}

const comparison = productEnabled ? describe : describe.skip;

comparison('Cell Phone product comparison artifact 绑定回归', () => {
  it('productRun 的稳定谱系字段与 fresh SimulationResult 一致，runId 保持每次运行唯一', () => {
    const product = productArtifact!;
    const model = productRuntimeModel();
    const result = runProductModel(model);

    expect(product.status, '[LINEAGE] comparison status').toBe('有差异');
    expect(product.input.oracleEvidenceId, '[LINEAGE] Oracle evidence id').toBe('EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW');
    expect(product.input.oracleWorkbookSha256, '[LINEAGE] Oracle workbook hash').toBe(oracleArtifact!.source.workbookSha256);
    expect(product.input.forecastReference, '[LINEAGE] forecast reference').toBe('Model!D15');
    expect(product.input.seed, '[LINEAGE] input seed').toBe(999);
    expect(product.input.trials, '[LINEAGE] input trials').toBe(1000);
    expect(product.input.samplingMethod, '[LINEAGE] input sampling method').toBe('monte-carlo');

    expect(product.productRun.modelHash, '[LINEAGE] artifact model hash').toBe(hashRuntimeModel(model));
    expect(result.modelHash, '[LINEAGE] fresh model hash').toBe(product.productRun.modelHash);
    expect(product.productRun.resultVersion, '[LINEAGE] artifact result version').toBe(result.resultVersion);
    expect(product.productRun.engineVersion, '[LINEAGE] artifact engine version').toBe(result.engineVersion);
    expect(product.productRun.completedTrials, '[LINEAGE] artifact completed trials').toBe(result.completedTrials);
    expect(product.productRun.calculationErrors, '[LINEAGE] artifact calculation errors').toBe(result.calculationErrors);

    expect(product.productRun.runId, '[LINEAGE] artifact runId format').toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(result.runId, '[LINEAGE] fresh runId format').toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(result.runId, '[LINEAGE] fresh runId must not reuse historical artifact runId').not.toBe(product.productRun.runId);
  });

  it('productRun 的统计/百分位数据来自同一个 fresh SimulationResult', () => {
    const product = productArtifact!;
    const model = productRuntimeModel();
    const result = runProductModel(model);
    const forecast = result.forecasts['cell-phone-forecast-Model-D15'];

    expect(forecast, '[STAT] Model!D15 forecast exists').toBeDefined();
    expect(product.productRun.statistics, '[STAT] artifact statistics').toEqual(forecast.statistics);
    expect(product.productRun.percentiles, '[DIR/STAT] artifact percentiles').toEqual(forecast.statistics.percentiles);
    expect(product.productRun.trialValues, '[LINEAGE] artifact forecast trial stream').toEqual(forecast.values);
    expect(product.productRun.assumptionTrialValues['cell-phone-assumption-Model-D11'], '[LINEAGE] D11 trial stream').toEqual(result.assumptions['cell-phone-assumption-Model-D11']?.values);
    expect(product.productRun.assumptionTrialValues['cell-phone-assumption-Model-D12'], '[LINEAGE] D12 trial stream').toEqual(result.assumptions['cell-phone-assumption-Model-D12']?.values);
  });

  it('差异分类与 Oracle 序列首项证据存在且可由 fresh 结果重算', () => {
    const product = productArtifact!;
    const oracle = oracleArtifact!;
    const model = productRuntimeModel();
    const result = runProductModel(model);
    const actual = result.forecasts['cell-phone-forecast-Model-D15'].values;
    const mismatch = product.diagnostics.oracleSequence.firstMismatch!;

    expect(product.differenceCategory, '[ALG/STAT] difference category').toEqual(expect.stringContaining('ALG'));
    expect(product.differenceCategory, '[ALG/STAT] difference category').toEqual(expect.stringContaining('STAT'));
    expect(product.diagnostics.oracleSequence).toMatchObject({
      actualCount: 1000,
      expectedCount: 1000,
      comparedCount: 1000,
      exactMatchCount: 0,
    });
    expect(mismatch, '[ALG] first mismatch evidence').toMatchObject({ index: 0 });
    expect(actual[mismatch.index], '[ALG] first mismatch actual value').toBe(mismatch.actual);
    expect(oracle.trialValues[mismatch.index], '[ALG] first mismatch Oracle value').toBe(mismatch.expected);
    expect(mismatch.difference, '[ALG] first mismatch signed difference').toBeCloseTo(mismatch.actual - mismatch.expected, 12);
    expect(product.diagnostics.oracleSequence.maxAbsoluteDifference, '[ALG] max absolute difference').toBeGreaterThan(0);
    expect(product.input.oracleEvidenceId, '[LINEAGE] comparison points to Cell Phone reference').toBe(oracle.evidenceId);
    expect(product.input.forecastReference, '[LINEAGE] comparison forecast points to Cell Phone reference').toBe(oracle.forecast.reference);

    const distribution = product.diagnostics.distributionSampling.oracleForecastDistribution;
    expect(distribution.status, '[STAT] output distribution diagnostic').toBe('compatible-at-95%');
    expect(distribution.compatibleAt95, '[STAT] output distribution compatibility').toBe(true);
    expect(distribution.ksStatistic, '[STAT] KS statistic').toBeLessThan(distribution.ksCriticalValue95);
    expect(distribution.diagnostics.at(-1), '[STAT] distribution compatibility is not sequence parity').toContain('不能证明逐试验随机序列');
  });
});
