import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { percentileForDirection, buildDisplayHistogram, summarize } from '../src/engine/statistics';
import { createSimulationRunId } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { DistributionDefinition } from '../src/engine/types';
import type { ModelObject, WorkbookModel } from '../src/types';

export const SALES_PROJECTION_REFERENCE = 'artifacts/crystal-ball-reference-sales-projection.json';
export const SALES_PROJECTION_WORKBOOK = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Sales Projection.xlsx';
const SALES_PROJECTION_INPUT_EVIDENCE = 'artifacts/sales-projection-public-trial-input-evidence.json';
const SALES_PROJECTION_INVESTIGATION = 'artifacts/sales-projection-input-contract-investigation.json';
const SALES_PROJECTION_CORRELATION = 'artifacts/crystal-ball-public-correlation-sales-projection.json';
const EXPECTED_WORKBOOK_SHA = 'D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E';
const TRIALS = 1000;
const SEED = 999;
const FORECAST_REFERENCE = 'Model!F15';
const ASSUMPTION_REFERENCES = Array.from({ length: 12 }, (_, index) => `Model!D${index + 4}`);
// Evidence inputs retain their JSON shape; fields are validated before use below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonObject = Record<string, any>;
type ReferenceEvidence = JsonObject & {
  source: JsonObject;
  forecast: JsonObject;
  runConfiguration: JsonObject;
  statistics: Record<string, number | string>;
  percentiles: Array<{ level: number; value: number }>;
  trialValues: number[];
};

export type SalesProjectionComparisonEvidence = {
  schemaVersion: '1.0.0';
  evidenceType: 'sales-projection-product-binding-comparison';
  status: '有差异';
  differenceCategory: 'RNG';
  differenceCategories: Array<'RNG' | 'CORR' | 'ALG-STAT'>;
  oracleReference: {
    evidenceId: string;
    workbookPath: string;
    workbookSha256: string;
    forecastReference: string;
    trials: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: 'below' | 'above';
    trialValuesCount: number;
    trialValuesSha256: string;
  };
  productRun: {
    status: 'completed';
    runId: string;
    repeatRunId: string;
    modelHash: string;
    resultVersion: string;
    engineVersion: string;
    createdAt: string;
    requestedTrials: number;
    completedTrials: number;
    calculationErrors: number;
    seed: number;
    samplingMethod: string;
    useSameRandomNumbers: boolean;
    percentileDirection: 'below' | 'above';
    runConfiguration: {
      requestedTrials: number;
      seed: number;
      samplingMethod: string;
      useSameRandomNumbers: boolean;
      percentileDirection: 'below' | 'above';
    };
    trialIndexes: number[];
    trialValues: number[];
    assumptionSequences: Record<string, number[]>;
    forecastSequence: number[];
    statistics: ReturnType<typeof summarize>;
    percentiles: Record<string, number>;
    displayHistogram: ReturnType<typeof buildDisplayHistogram>;
    repeat: { trialValuesIdentical: boolean; assumptionSequencesIdentical: boolean; statisticsIdentical: boolean; percentilesIdentical: boolean };
    privateDataPolicy: string;
  };
  differences: {
    sequence: { exactMatchCount: number; differentCount: number; firstDifference: JsonObject | null; maximumAbsoluteDifference: number; maximumUlpDistance: string };
    statistics: Record<string, number>;
    percentiles: Record<string, number>;
  };
  contracts: {
    visibleFormulaReplay: { status: string; exactMatchCount: number; replayedTrialCount: number; sequenceSha256: string };
    correlation: { status: string; evidencePath: string; evidenceSha256: string; coefficientParity: false };
    autonomousRng: { status: 'independent-product-baseline'; oracleParity: false; oracleRuntimeDependency: false };
  };
  diagnostics: string[];
  nextAction: string;
};

function requireCondition(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
function finite(value: unknown, label: string): number { requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`); return value; }
function text(value: unknown, label: string): string { requireCondition(typeof value === 'string' && value.trim().length > 0, `${label} 必须是非空文本。`); return value; }
function object(value: unknown, label: string): JsonObject { requireCondition(value && typeof value === 'object' && !Array.isArray(value), `${label} 必须是对象。`); return value as JsonObject; }
function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function readJson<T>(path: string): T { requireCondition(existsSync(path), `缺少 Sales Projection 证据：${path}`); return JSON.parse(readFileSync(path, 'utf8')) as T; }
function orderedBits(value: number): bigint { const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, value, false); const bits = view.getBigInt64(0, false); return bits < 0n ? 0x8000000000000000n - bits : bits; }
function ulpDistance(left: number, right: number): string { const a = orderedBits(left); const b = orderedBits(right); return (a >= b ? a - b : b - a).toString(); }
function sameNumberArray(left: readonly number[], right: readonly number[]): boolean { return left.length === right.length && left.every((value, index) => Object.is(value, right[index])); }
function compareSequences(actual: readonly number[], expected: readonly number[]) {
  requireCondition(actual.length === expected.length, 'Sales 自主与 Oracle 序列长度不一致。');
  let exactMatchCount = 0; let maximumAbsoluteDifference = 0; let maximumUlpDistance = 0n; let firstDifference: JsonObject | null = null;
  actual.forEach((value, index) => {
    const oracle = expected[index]!; const absoluteDifference = Math.abs(value - oracle); const ulps = BigInt(ulpDistance(value, oracle));
    if (Object.is(value, oracle)) exactMatchCount += 1;
    else if (firstDifference === null) firstDifference = { trialIndex: index, product: value, oracle, absoluteDifference, ulpDistance: ulps.toString() };
    maximumAbsoluteDifference = Math.max(maximumAbsoluteDifference, absoluteDifference); if (ulps > maximumUlpDistance) maximumUlpDistance = ulps;
  });
  return { exactMatchCount, differentCount: actual.length - exactMatchCount, firstDifference, maximumAbsoluteDifference, maximumUlpDistance: maximumUlpDistance.toString() };
}

export function buildSalesProjectionComparisonEvidence(referencePath = SALES_PROJECTION_REFERENCE): SalesProjectionComparisonEvidence {
  const reference = readJson<ReferenceEvidence>(resolve(referencePath));
  const inputEvidence = readJson<JsonObject>(resolve(SALES_PROJECTION_INPUT_EVIDENCE));
  const investigation = readJson<JsonObject>(resolve(SALES_PROJECTION_INVESTIGATION));
  const inputCorrelation = object(inputEvidence.correlationContract, 'Sales correlationContract');
  const correlationPath = text(inputCorrelation.evidencePath ?? SALES_PROJECTION_CORRELATION, 'Sales correlation evidencePath');
  const correlation = readJson<JsonObject>(correlationPath);
  const workbookPath = text(reference.source.workbookPath, 'Sales source workbookPath');
  requireCondition(reference.source.workbookSha256 === EXPECTED_WORKBOOK_SHA && text(reference.forecast.reference, 'Sales forecast reference') === FORECAST_REFERENCE, 'Sales Oracle reference 来源绑定无效。');
  requireCondition(reference.runConfiguration.trials === TRIALS && reference.runConfiguration.seed === SEED && reference.runConfiguration.samplingMethod === 'monte-carlo' && reference.runConfiguration.useSameRandomNumbers === true, 'Sales Oracle reference 运行配置无效。');
  requireCondition(Array.isArray(reference.trialValues) && reference.trialValues.length === TRIALS && reference.trialValues.every(Number.isFinite), 'Sales Oracle F15 公开序列必须是 1000 条有限值。');
  const formulaReplay = object(inputEvidence.formulaReplay, 'Sales formulaReplay');
  requireCondition(inputEvidence.status === 'captured-public-trial-sequences' && formulaReplay.status === 'ready' && formulaReplay.replayedTrialCount === TRIALS && formulaReplay.exactMatchCount === TRIALS, 'Sales 公开输入/公式回放证据未完成。');
  requireCondition(inputCorrelation.status === 'blocked-public-api-noncoefficient-values' && correlation.status === 'unavailable-public-api-returned-noncoefficient-status-values', 'Sales 公开相关性证据必须保持 blocked。');
  requireCondition(investigation.status === 'blocked', 'Sales 输入合同调查状态异常。');

  const workbookBytes = new Uint8Array(readFileSync(workbookPath));
  requireCondition(sha256(workbookBytes) === EXPECTED_WORKBOOK_SHA, 'Sales 标准工作簿 SHA-256 不匹配。');
  const imported = importXlsxForCompatibilityValidation(workbookBytes);
  requireCondition(imported.sheets.includes('Model') && imported.activeSheet === 'Model', 'Sales 标准工作簿缺少可见 Model。');
  const recalculated = recalculateWorkbookCells(imported.sheetCells, { preserveValuesOnEvaluationError: false, definedNames: imported.definedNames });
  requireCondition(recalculated.diagnostics.length === 0, `Sales 可见公式重算失败：${recalculated.diagnostics[0]?.message ?? '未知错误'}`);
  const modelCells = recalculated.sheetCells.Model;
  requireCondition(modelCells !== undefined && finite(modelCells.C4?.value, 'Model!C4') === 12_200_000, 'Sales Model!C4 可见基值无效。');
  for (let row = 4; row <= 15; row += 1) {
    const start = modelCells[`C${row}`]; const growth = modelCells[`D${row}`]; const ending = modelCells[`F${row}`];
    requireCondition(start && growth && ending && (row === 4 || start.formula === `=F${row - 1}`) && ending.formula === `=C${row}+C${row}*D${row}`, `Sales Model 第 ${row} 季可见公式链不完整。`);
    finite(growth.value, `Model!D${row}`); finite(ending.value, `Model!F${row}`);
  }

  const formulaContract = object(investigation.partialInputContract, 'Sales partialInputContract');
  const formulaAssumptions = formulaContract.assumptions as JsonObject[];
  requireCondition(Array.isArray(formulaAssumptions) && formulaAssumptions.length === ASSUMPTION_REFERENCES.length, 'Sales 可见假设定义数量无效。');
  const assumptionObjects: ModelObject[] = []; const distributions: Record<string, DistributionDefinition> = {};
  for (const reference of ASSUMPTION_REFERENCES) {
    const definitionRecord = formulaAssumptions.find((item) => object(item, reference).reference === reference);
    requireCondition(definitionRecord, `Sales 缺少可见假设定义：${reference}`);
    const definition = object(definitionRecord.definition, `${reference} definition`);
    requireCondition(definition.type === 'normal' && finite(definition.mean, `${reference}.mean`) !== undefined && finite(definition.standardDeviation, `${reference}.standardDeviation`) > 0, `${reference} 必须是有限正态定义。`);
    const address = reference.slice(reference.indexOf('!') + 1); const id = `sales-projection-assumption-Model-${address}`;
    assumptionObjects.push({ id, address, name: text(definitionRecord.label, `${reference}.label`), kind: 'assumption', sheet: 'Model' });
    distributions[id] = { type: 'normal', mean: definition.mean, standardDeviation: definition.standardDeviation };
  }
  const forecastObject: ModelObject = { id: 'sales-projection-forecast-Model-F15', address: 'F15', name: text(reference.forecast.name, 'Sales forecast name'), kind: 'forecast', sheet: 'Model' };
  const objects = [...assumptionObjects, forecastObject];
  const publicDefinedNames = imported.definedNames.filter((name) => imported.sheets.includes(name.scopeSheet ?? '') && !/^(CB_|CBCR_)/i.test(name.name));
  const sheetCells = structuredClone(recalculated.sheetCells);
  const workbook: WorkbookModel = {
    id: 'sales-projection', name: 'Sales Projection', file: 'Sales Projection.xlsx', category: 'Oracle 只读自主产品基线',
    description: 'Sales Projection 自主 Monte Carlo baseline；与 Oracle 公开结果分离，不代表 RNG/相关性 parity。',
    sheets: [...imported.sheets], activeSheet: 'Model', cells: structuredClone(sheetCells.Model ?? {}), sheetCells,
    definedNames: publicDefinedNames, mergedRanges: imported.mergedRanges, xlsxPreservation: imported.xlsxPreservation, objects,
  };
  const runtime = buildRuntimeModel(workbook, workbook.cells, distributions);
  const first = runSimulation(runtime, TRIALS, SEED, 'monte-carlo', undefined, 'below', true);
  const second = runSimulation(runtime, TRIALS, SEED, 'monte-carlo', undefined, 'below', true);
  const forecastSeries = first.forecasts[forecastObject.id]; const repeatForecastSeries = second.forecasts[forecastObject.id];
  requireCondition(forecastSeries && repeatForecastSeries && forecastSeries.trialIndexes && repeatForecastSeries.trialIndexes, 'Sales 自主 F15 序列缺失。');
  const trialIndexes = [...forecastSeries.trialIndexes]; const trialValues = [...forecastSeries.values]; const repeatValues = [...repeatForecastSeries.values];
  requireCondition(trialIndexes.length === TRIALS && trialIndexes.every((value, index) => value === index), 'Sales 自主 trialIndexes 必须连续 0-based。');
  requireCondition(sameNumberArray(trialValues, repeatValues), 'Sales 自主 baseline 两次运行未逐值重复。');
  const sourceCreatedAt = text(inputEvidence.sources?.baseline?.generatedAt ?? reference.capturedAt, 'Sales evidence generatedAt');
  const stableRunId = createSimulationRunId(first.modelHash!, sourceCreatedAt, SEED, TRIALS, 'monte-carlo');
  const stableRepeatRunId = createSimulationRunId(first.modelHash!, sourceCreatedAt, SEED, TRIALS, 'monte-carlo');
  const oracleValues = reference.trialValues.map((value, index) => finite(value, `Oracle F15[${index}]`));
  const sequence = compareSequences(trialValues, oracleValues);
  const productStatistics = summarize(trialValues); const sortedProduct = [...trialValues].sort((left, right) => left - right);
  const productPercentiles = Object.fromEntries(reference.percentiles.map(({ level }) => [`p${level}`, percentileForDirection(sortedProduct, level / 100, 'below')]));
  const expectedStatistics = ['mean', 'median', 'variance', 'standardDeviation', 'skewness', 'kurtosis', 'coefficientOfVariation', 'range', 'meanStandardError', 'minimum', 'maximum'];
  const statisticsDifferences = Object.fromEntries(expectedStatistics.map((field) => [field, productStatistics[field as keyof typeof productStatistics] === undefined ? Number.NaN : finite(productStatistics[field as keyof typeof productStatistics], `product ${field}`) - finite(reference.statistics[field], `Oracle ${field}`)]));
  const percentileDifferences = Object.fromEntries(reference.percentiles.map(({ level, value }) => [`p${level}`, finite(productPercentiles[`p${level}`], `product p${level}`) - finite(value, `Oracle p${level}`)]));
  const assumptionSequences = Object.fromEntries(assumptionObjects.map((item) => [item.id, [...(first.assumptions[item.id]?.values ?? [])]]));
  const repeatAssumptionSequences = Object.fromEntries(assumptionObjects.map((item) => [item.id, [...(second.assumptions[item.id]?.values ?? [])]]));
  requireCondition(Object.values(assumptionSequences).every((values) => values.length === TRIALS && values.every(Number.isFinite)), 'Sales 自主假设序列必须完整且有限。');
  const assumptionsIdentical = assumptionObjects.every((item) => sameNumberArray(assumptionSequences[item.id]!, repeatAssumptionSequences[item.id]!));
  const evidence: SalesProjectionComparisonEvidence = {
    schemaVersion: '1.0.0', evidenceType: 'sales-projection-product-binding-comparison', status: '有差异', differenceCategory: 'RNG', differenceCategories: ['RNG', 'CORR'],
    oracleReference: { evidenceId: text(reference.evidenceId, 'Sales evidenceId'), workbookPath, workbookSha256: EXPECTED_WORKBOOK_SHA, forecastReference: FORECAST_REFERENCE, trials: TRIALS, seed: SEED, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', trialValuesCount: oracleValues.length, trialValuesSha256: sha256(new TextEncoder().encode(oracleValues.map((value) => value.toString()).join('\n'))) },
    productRun: {
      status: 'completed', runId: stableRunId, repeatRunId: stableRepeatRunId, modelHash: text(first.modelHash, 'Sales modelHash'), resultVersion: text(first.resultVersion, 'Sales resultVersion'), engineVersion: text(first.engineVersion, 'Sales engineVersion'), createdAt: sourceCreatedAt, requestedTrials: first.requestedTrials, completedTrials: first.completedTrials, calculationErrors: first.calculationErrors, seed: first.seed, samplingMethod: first.samplingMethod, useSameRandomNumbers: true, percentileDirection: 'below', runConfiguration: { requestedTrials: first.requestedTrials, seed: first.seed, samplingMethod: first.samplingMethod, useSameRandomNumbers: true, percentileDirection: 'below' }, trialIndexes, trialValues, assumptionSequences, forecastSequence: trialValues, statistics: productStatistics, percentiles: productPercentiles, displayHistogram: buildDisplayHistogram(trialValues, 18, 2.6), repeat: { trialValuesIdentical: sameNumberArray(trialValues, repeatValues), assumptionSequencesIdentical: assumptionsIdentical, statisticsIdentical: JSON.stringify(first.forecasts[forecastObject.id]?.statistics) === JSON.stringify(second.forecasts[forecastObject.id]?.statistics), percentilesIdentical: JSON.stringify(first.forecasts[forecastObject.id]?.statistics.percentiles) === JSON.stringify(second.forecasts[forecastObject.id]?.statistics.percentiles) }, privateDataPolicy: '不读取或解释 CB_DATA_、CB_* 私有载荷；不执行 VBA；不写回 Oracle 工作簿。',
    },
    differences: { sequence, statistics: statisticsDifferences, percentiles: percentileDifferences },
    contracts: {
      visibleFormulaReplay: { status: text(formulaReplay.status, 'Sales formula status'), exactMatchCount: formulaReplay.exactMatchCount, replayedTrialCount: formulaReplay.replayedTrialCount, sequenceSha256: text(formulaReplay.sequenceSha256, 'Sales formula sequence SHA') },
      correlation: { status: text(inputCorrelation.status, 'Sales correlation status'), evidencePath: correlationPath, evidenceSha256: sha256(new Uint8Array(readFileSync(correlationPath))), coefficientParity: false },
      autonomousRng: { status: 'independent-product-baseline', oracleParity: false, oracleRuntimeDependency: false },
    },
    diagnostics: [
      '自主 baseline 使用标准可见正态定义和无相关性 Monte Carlo；Oracle 公开 D4:D15 假设序列未作为产品输入。',
      `自主 F15 与 Oracle 公开 F15 逐值差异：${sequence.differentCount}/${TRIALS}，最大绝对差 ${sequence.maximumAbsoluteDifference}，最大 ULP ${sequence.maximumUlpDistance}。`,
      '公开相关性 API 返回非系数状态值，相关结构、分组、抽样顺序和 Oracle RNG 仍未确认；差异按 RNG 主因记录并保留 CORR 边界。',
    ],
    nextAction: '取得公开且文档化的相关性/抽样顺序合同后，在不替换自主默认 RNG 的前提下追加独立 external-sequence 对比。',
  };
  return evidence;
}

function main() {
  const outputIndex = process.argv.indexOf('--output');
  const output = resolve(outputIndex >= 0 ? process.argv[outputIndex + 1] ?? 'artifacts/sales-projection-product-comparison.json' : 'artifacts/sales-projection-product-comparison.json');
  const evidence = buildSalesProjectionComparisonEvidence();
  writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ output, status: evidence.status, runId: evidence.productRun.runId, modelHash: evidence.productRun.modelHash, exactMatchCount: evidence.differences.sequence.exactMatchCount, differentCount: evidence.differences.sequence.differentCount })}\n`);
}

if (process.argv[1]?.endsWith('compare-example-product.ts')) main();
