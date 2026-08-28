import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { runSimulation } from '../src/engine/simulation';
import { compareEmpiricalDistributions, compareTrialSequences, resolveOracleComparisonStatus } from '../src/engine/oracleComparison';
import type { DistributionDefinition } from '../src/engine/types';
import type { WorkbookModel } from '../src/types';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx';
const referencePath = 'artifacts/crystal-ball-reference-cell-phone.json';
const confirmationFlag = '--accept-visible-parameter-candidate';

type ReferenceEvidence = {
  evidenceId?: string;
  source?: { workbookSha256?: string; crystalBallVersion?: string };
  forecast?: { reference?: string };
  runConfiguration?: { trials?: number; seed?: number; samplingMethod?: string };
  statistics?: Record<string, number | string>;
  percentiles?: Array<{ level: number; value: number }>;
  trialValues?: number[];
};

type PublicAssumptionEvidence = {
  source?: {
    workbookPath?: string;
    workbookReadOnly?: boolean;
    workbookMacrosDisabled?: boolean;
    externalLinksUpdated?: boolean;
  };
  request?: {
    assumptionReferences?: string[];
    forecastReference?: string;
    percentiles?: number[];
    trials?: number;
    seed?: number;
  };
  run?: { status?: string; completedTrials?: number; samplingMethod?: string; useSameRandomNumbers?: boolean };
  assumptionPercentiles?: Record<string, {
    values?: Record<string, string | number | null>;
    errors?: Record<string, string>;
    diagnostics?: { macro?: string; status?: string; errorCount?: number };
  }>;
  assumptionStatistics?: Record<string, {
    values?: Record<string, string | number | null>;
    errors?: Record<string, string>;
    diagnostics?: { macro?: string; status?: string; errorCount?: number };
  }>;
  assumptionData?: Record<string, {
    values?: Record<string, string | number | null>;
    errors?: Record<string, string>;
    diagnostics?: { macro?: string; status?: string; errorCount?: number };
  }>;
  diagnostics?: Record<string, unknown>;
};

type DistributionParameter = { name: string; value: number; sourceCell: string };

const objects: WorkbookModel['objects'] = [
  { id: 'cell-phone-assumption-Model-D11', address: 'D11', name: 'Actual Minutes', kind: 'assumption', sheet: 'Model' },
  { id: 'cell-phone-assumption-Model-D12', address: 'D12', name: '% Long Distance (LD)', kind: 'assumption', sheet: 'Model' },
  { id: 'cell-phone-forecast-Model-D15', address: 'D15', name: 'Cost Savings w/Cellular World', kind: 'forecast', sheet: 'Model' },
];

// These values come only from the visible Model sheet parameter table. The flag
// above is deliberately required so a private CB_DATA_ block can never become
// executable model semantics without an explicit operator decision.
const confirmedVisibleCandidates: Record<string, DistributionDefinition> = {
  'cell-phone-assumption-Model-D11': { type: 'normal', mean: 400, standardDeviation: 20 },
  'cell-phone-assumption-Model-D12': { type: 'triangular', minimum: 0.1, likeliest: 0.3, maximum: 0.4 },
};

function numberOrNaN(value: unknown) {
  return typeof value === 'number' ? value : Number(value);
}

function difference(actual: number | undefined, expected: number | undefined) {
  if (!Number.isFinite(actual) || !Number.isFinite(expected)) return null;
  return actual - expected;
}

function percentileMap(reference: ReferenceEvidence) {
  return Object.fromEntries((reference.percentiles ?? []).map((item) => [`p${item.level}`, item.value]));
}

function argumentValue(flag: string, fallback: string) {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith('--') ? value : fallback;
}

function numericCell(cells: Record<string, { value: string | number | boolean | null }>, address: string) {
  const value = cells[address]?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
}

function evaluateCellPhoneFormula(
  actualMinutes: number,
  longDistanceRate: number,
  cells: Record<string, { value: string | number | boolean | null }>,
) {
  const cellularBaseFee = numericCell(cells, 'C4');
  const includedMinutes = numericCell(cells, 'C5');
  const additionalMinuteFee = numericCell(cells, 'C6');
  const freedomBaseFee = numericCell(cells, 'D4');
  const longDistanceFee = numericCell(cells, 'D7');
  const cellularWorldCost = actualMinutes <= includedMinutes
    ? cellularBaseFee
    : cellularBaseFee + additionalMinuteFee * (actualMinutes - includedMinutes);
  const freedomCellCost = freedomBaseFee + actualMinutes * longDistanceRate * longDistanceFee;
  return freedomCellCost - cellularWorldCost;
}

function visibleParameterTable(cells: Record<string, { value: string | number | boolean | null }>) {
  return Object.fromEntries(['F10', 'G10', 'H10', 'I10', 'F11', 'G11', 'H11', 'I11', 'F12', 'G12', 'H12', 'I12']
    .map((address) => [address, cells[address]?.value ?? null]));
}

function publicEvidencePath() {
  const configured = argumentValue('--public-evidence', 'artifacts/crystal-ball-public-assumption-query-cell-phone.json');
  return configured;
}

function summarizePublicEvidence(evidence: PublicAssumptionEvidence | null, expectedWorkbookPath: string, trials: number, seed: number) {
  if (!evidence) {
    return {
      status: 'unavailable',
      source: null,
      diagnostics: ['未找到公开 DevKit 证据文件；未将任何私有索引解释为分布或参数。'],
    };
  }
  const sourceMatches = evidence.source?.workbookPath
    ? evidence.source.workbookPath.toLowerCase() === expectedWorkbookPath.toLowerCase()
    : false;
  const requestMatches = evidence.request?.trials === trials && evidence.request?.seed === seed;
  const percentileStatus = Object.fromEntries(Object.entries(evidence.assumptionPercentiles ?? {}).map(([reference, query]) => [reference, {
    macro: query.diagnostics?.macro ?? 'GetAssumPercent',
    status: query.diagnostics?.status ?? 'unknown',
    errorCount: query.diagnostics?.errorCount ?? Object.keys(query.errors ?? {}).length,
    values: query.values ?? {},
  }]));
  const statisticsStatus = Object.fromEntries(Object.entries(evidence.assumptionStatistics ?? {}).map(([reference, query]) => [reference, {
    macro: query.diagnostics?.macro ?? 'GetAssumStat',
    status: query.diagnostics?.status ?? 'unknown',
    errorCount: query.diagnostics?.errorCount ?? Object.keys(query.errors ?? {}).length,
    values: query.values ?? {},
  }]));
  const dataStatus = Object.fromEntries(Object.entries(evidence.assumptionData ?? {}).map(([reference, query]) => [reference, {
    macro: query.diagnostics?.macro ?? 'GetAssumData',
    status: query.diagnostics?.status ?? 'unknown',
    errorCount: query.diagnostics?.errorCount ?? Object.keys(query.errors ?? {}).length,
    values: query.values ?? {},
  }]));
  const percentileAvailable = Object.values(percentileStatus).every((query) => query.status === 'raw-values-available');
  const statisticsAvailable = Object.values(statisticsStatus).every((query) => query.status === 'raw-values-available');
  const dataAvailable = Object.values(dataStatus).every((query) => query.status === 'raw-values-available');
  const numericValue = (reference: string, percentile: string) => {
    const value = evidence.assumptionPercentiles?.[reference]?.values?.[percentile];
    const number = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(number) && Math.abs(number) < 1e306 ? number : Number.NaN;
  };
  const d11Percentiles = ['1', '5', '10', '25', '50', '75', '90', '95', '99'].map((percentile) => numericValue('Model!D11', percentile));
  const d12Percentiles = ['0', '1', '5', '10', '25', '50', '75', '90', '95', '99', '100'].map((percentile) => numericValue('Model!D12', percentile));
  const finiteD11 = d11Percentiles.filter(Number.isFinite);
  const finiteD12 = d12Percentiles.filter(Number.isFinite);
  return {
    status: sourceMatches && requestMatches && percentileAvailable ? 'available' : 'partial-or-mismatched',
    source: {
      workbookPath: evidence.source?.workbookPath ?? null,
      workbookReadOnly: evidence.source?.workbookReadOnly ?? null,
      workbookMacrosDisabled: evidence.source?.workbookMacrosDisabled ?? null,
      externalLinksUpdated: evidence.source?.externalLinksUpdated ?? null,
      sourceMatchesExpectedWorkbook: sourceMatches,
      requestMatchesRun: requestMatches,
    },
    publicMacros: {
      GetAssumPercent: { status: percentileAvailable ? 'raw-values-available' : 'unavailable-or-partial', references: percentileStatus },
      GetAssumStat: { status: statisticsAvailable ? 'raw-values-available' : 'unavailable-or-partial', references: statisticsStatus },
      GetAssumData: { status: dataAvailable ? 'raw-values-available' : 'unavailable-or-partial', references: dataStatus },
    },
    visibleCandidateCrossCheck: {
      status: percentileAvailable ? 'available' : 'unavailable',
      parameters: [
        { name: 'D11 mean', value: 400, sourceCell: 'Model!F11' },
        { name: 'D11 standardDeviation', value: 20, sourceCell: 'Model!G11' },
        { name: 'D12 minimum', value: 0.1, sourceCell: 'Model!F12' },
        { name: 'D12 likeliest', value: 0.3, sourceCell: 'Model!G12' },
        { name: 'D12 maximum', value: 0.4, sourceCell: 'Model!H12' },
      ] satisfies DistributionParameter[],
      normalD11: {
        observedPercentile50: finiteD11[finiteD11.length >= 5 ? 4 : 0] ?? null,
        expectedMean: 400,
        expectedStandardDeviation: 20,
        note: 'GetAssumPercent 返回的 P0/P100 为 Oracle 开放正态尾部哨兵值，未用于参数反推。',
      },
      triangularD12: {
        observedMinimum: finiteD12[0] ?? null,
        observedMedian: finiteD12[5] ?? null,
        observedMaximum: finiteD12.at(-1) ?? null,
        expectedMinimum: 0.1,
        expectedLikeliest: 0.3,
        expectedMaximum: 0.4,
        note: '公开分位边界与可见三角参数一致；仅作独立核对，不覆盖人工确认要求。',
      },
    },
    diagnostics: [
      'GetAssumPercent 是公开 DevKit 宏；其返回值仅作为可见参数分位独立证据。',
      'GetAssumStat/GetAssumData 只保留原始公开宏结果；未猜测任何索引编号含义。',
      ...(dataAvailable ? [] : ['GetAssumData 未提供完整公开试验序列，无法从该接口完成逐试验 Oracle 输入对齐。']),
    ],
  };
}

function main() {
  const outputPath = argumentValue('--output', 'artifacts/product-cell-phone-comparison.json');
  if (!existsSync(workbookPath)) throw new Error(`未找到 Oracle 示例：${workbookPath}`);
  if (!existsSync(referencePath)) throw new Error(`未找到 Oracle 参考证据：${referencePath}`);
  if (!process.argv.includes(confirmationFlag)) {
    const output = {
      status: 'blocked',
      reason: '需要显式接受工作表可见参数候选后才能执行本产品回归运行。',
      requiredFlag: confirmationFlag,
      privateDataPolicy: '不读取或解释 CB_DATA_ 私有数据块；不执行宏；不写回工作簿。',
    };
    writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
    process.stdout.write(`${JSON.stringify(output)}\n`);
    process.exitCode = 2;
    return;
  }

  const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as ReferenceEvidence;
  const parsed = importXlsxForCompatibilityValidation(new Uint8Array(readFileSync(workbookPath)));
  const recalculated = recalculateWorkbookCells(parsed.sheetCells, {
    preserveValuesOnEvaluationError: false,
    definedNames: parsed.definedNames,
  });
  if (recalculated.diagnostics.length) {
    throw new Error(`工作簿自主重算失败：${recalculated.diagnostics[0].message}`);
  }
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
  const model = buildRuntimeModel(workbook, recalculated.sheetCells[parsed.activeSheet] ?? {}, confirmedVisibleCandidates);
  const trials = reference.runConfiguration?.trials ?? 1000;
  const seed = reference.runConfiguration?.seed ?? 999;
  const result = runSimulation(model, trials, seed, 'monte-carlo', undefined, 'below');
  const repeatedResult = runSimulation(model, trials, seed, 'monte-carlo', undefined, 'below');
  const forecast = result.forecasts['cell-phone-forecast-Model-D15'];
  const repeatedForecast = repeatedResult.forecasts['cell-phone-forecast-Model-D15'];
  if (!forecast) throw new Error('本产品运行未生成 Model!D15 预测结果。');
  if (!repeatedForecast) throw new Error('本产品重复运行未生成 Model!D15 预测结果。');
  const trialIndexes = forecast.trialIndexes;
  if (!Array.isArray(trialIndexes)
    || trialIndexes.length !== forecast.values.length
    || trialIndexes.some((index, position) => !Number.isSafeInteger(index)
      || index < 0
      || index >= result.completedTrials
      || (position > 0 && index <= trialIndexes[position - 1]!))) {
    throw new Error('本产品运行未生成与 Forecast 值严格对齐的全局 trialIndexes。');
  }

  const modelCells = recalculated.sheetCells.Model ?? {};
  const actualMinutesId = 'cell-phone-assumption-Model-D11';
  const longDistanceRateId = 'cell-phone-assumption-Model-D12';
  const actualMinutes = result.assumptions[actualMinutesId]?.values ?? [];
  const longDistanceRates = result.assumptions[longDistanceRateId]?.values ?? [];
  const independentlyEvaluatedForecast = actualMinutes.map((value, index) => evaluateCellPhoneFormula(value, longDistanceRates[index], modelCells));
  const formulaComparison = compareTrialSequences(forecast.values, independentlyEvaluatedForecast);
  const oracleSequenceComparison = compareTrialSequences(forecast.values, reference.trialValues);
  const repeatabilityComparison = compareTrialSequences(forecast.values, repeatedForecast.values);
  const oracleDistributionComparison = compareEmpiricalDistributions(forecast.values, reference.trialValues ?? []);
  const cachedBaseCase = numericCell(modelCells, 'D15');
  const cachedBaseInputs = { actualMinutes: numericCell(modelCells, 'D11'), longDistanceRate: numericCell(modelCells, 'D12') };
  const independentBaseCase = evaluateCellPhoneFormula(cachedBaseInputs.actualMinutes, cachedBaseInputs.longDistanceRate, modelCells);
  const runtimeBaseCase = model.evaluate({
    [actualMinutesId]: cachedBaseInputs.actualMinutes,
    [longDistanceRateId]: cachedBaseInputs.longDistanceRate,
  })['cell-phone-forecast-Model-D15'];

  const expectedStatistics = reference.statistics ?? {};
  const expectedPercentiles = percentileMap(reference);
  const actualPercentiles = forecast.statistics.percentiles;
  const statisticDiffs = Object.fromEntries(
    ['mean', 'standardDeviation', 'median', 'minimum', 'maximum'].map((key) => [
      key,
      difference(forecast.statistics[key as keyof typeof forecast.statistics] as number | undefined, numberOrNaN(expectedStatistics[key])),
    ]),
  );
  const percentileDiffs = Object.fromEntries(['p10', 'p50', 'p90'].map((key) => [key, difference(actualPercentiles[key], expectedPercentiles[key])]));
  const comparisonAssessment = resolveOracleComparisonStatus({
    oracleSequence: oracleSequenceComparison,
    statisticDiffs,
    percentileDiffs,
  });
  const maxAbsoluteTrialDifference = oracleSequenceComparison.maxAbsoluteDifference;
  const status = comparisonAssessment.status;
  const evidence = {
    schemaVersion: '1.0.0',
    evidenceType: 'product-cell-phone-real-run-comparison',
    generatedAt: new Date().toISOString(),
    status,
    differenceCategory: status === '有差异' ? 'ALG/STAT' : null,
    input: {
      workbookPath: resolve(workbookPath),
      referenceEvidence: resolve(referencePath),
      oracleEvidenceId: reference.evidenceId,
      oracleCrystalBallVersion: reference.source?.crystalBallVersion,
      oracleWorkbookSha256: reference.source?.workbookSha256,
      forecastReference: reference.forecast?.reference ?? 'Model!D15',
      trials,
      seed,
      samplingMethod: 'monte-carlo',
      workbookReadOnly: true,
      workbookMacrosDisabled: true,
      externalLinksUpdated: false,
      mappingSource: 'Model 可见参数表 F11:G11、F12:H12 与 I11:I12',
      mappingRequiresManualConfirmation: true,
      visibleParameterTable: visibleParameterTable(modelCells),
    },
    productRun: {
      runId: result.runId,
      modelHash: result.modelHash,
      resultVersion: result.resultVersion,
      engineVersion: result.engineVersion,
      runConfiguration: result.runConfiguration,
      // Keep the stable run inputs available at the productRun boundary as
      // well as inside runConfiguration for downstream release gates.
      seed: result.seed,
      samplingMethod: result.samplingMethod,
      completedTrials: result.completedTrials,
      calculationErrors: result.calculationErrors,
      trialIndexes: [...trialIndexes],
      durationMs: result.durationMs,
      statistics: forecast.statistics,
      percentiles: actualPercentiles,
      histogram: forecast.histogram,
      // Preserve the real trial streams used by the product run so chart
      // geometry can be regenerated from the same lineage without rerunning
      // the model or falling back to a static sample.
      trialValues: [...forecast.values],
      assumptionTrialValues: {
        [actualMinutesId]: [...(result.assumptions[actualMinutesId]?.values ?? [])],
        [longDistanceRateId]: [...(result.assumptions[longDistanceRateId]?.values ?? [])],
      },
    },
    expected: { statistics: expectedStatistics, percentiles: expectedPercentiles },
    diagnostics: {
      formulaEvaluation: {
        independentFormula: 'D15 = D8 - C8; D8 = D4 + D11 * D12 * D7; C8 = IF(D11 <= C5, C4, C4 + C6 * (D11 - C5))',
        trialComparison: formulaComparison,
        cachedBaseCase,
        independentBaseCase,
        runtimeBaseCase,
        baseCaseDifferences: {
          independentMinusCached: difference(independentBaseCase, cachedBaseCase),
          runtimeMinusCached: difference(runtimeBaseCase, cachedBaseCase),
        },
      },
      distributionSampling: {
        productDefinitions: confirmedVisibleCandidates,
        actualMinutes: result.assumptions[actualMinutesId]?.statistics,
        longDistanceRate: result.assumptions[longDistanceRateId]?.statistics,
        oracleForecastDistribution: oracleDistributionComparison,
      },
      repeatability: repeatabilityComparison,
      oracleSequence: oracleSequenceComparison,
      statusAssessment: comparisonAssessment,
      rootCauseAssessment: formulaComparison.maxAbsoluteDifference === 0
        && repeatabilityComparison.maxAbsoluteDifference === 0
        && oracleSequenceComparison.comparedCount > 0
        && (oracleSequenceComparison.rankCorrelation ?? 0) < 0.25
        ? oracleDistributionComparison.compatibleAt95
          ? '公式重算与产品引擎重复运行一致；输出分布在双样本 KS 检验下相容，但逐试验序列仍未对齐，无法从预测输出单独识别 Crystal Ball 随机数/抽样实现。'
          : '公式重算与产品引擎重复运行一致；逐试验与输出分布均有差异，仍需 Oracle 假设逐试验值或官方随机数/抽样合同才能定位原因。'
        : '尚不足以将差异归因于单一引擎层；需要更多逐试验输入或官方抽样合同。',
    },
    oraclePublicEvidence: summarizePublicEvidence(
      existsSync(publicEvidencePath())
        ? JSON.parse(readFileSync(publicEvidencePath(), 'utf8')) as PublicAssumptionEvidence
        : null,
      resolve(workbookPath),
      trials,
      seed,
    ),
    differences: { statistics: statisticDiffs, percentiles: percentileDiffs, maxAbsoluteTrialDifference },
    nextAction: status === '有差异'
      ? '公式与可见参数已独立核对；需取得 Oracle 假设逐试验值或官方随机数/抽样合同后才能证明 ALG 修复，不得用静态参考序列替代自主引擎。'
      : comparisonAssessment.diagnostics.length
        ? `证据尚未完整：${comparisonAssessment.diagnostics.join(' ')} 补齐后再评估是否通过。`
        : '补齐逐箱、图形结构、游标和至少两次重复运行证据后再评估是否通过。',
  };
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status, runId: result.runId, modelHash: result.modelHash })}\n`);
}

main();
