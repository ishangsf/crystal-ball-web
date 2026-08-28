import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildDisplayHistogram, percentileForDirection, summarize } from '../src/engine/statistics';
import { createSimulationRunId } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { DistributionDefinition } from '../src/engine/types';
import type { ModelObject, WorkbookModel } from '../src/types';

export const CRITICAL_PATH_REFERENCE = 'artifacts/crystal-ball-critical-path-start-fs-graphical-reference-a.json';
export const CRITICAL_PATH_WORKBOOK = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Critical Path.xlsx';
const INPUT_EVIDENCE = 'artifacts/critical-path-public-trial-input-evidence.json';
const EXPECTED_SHA = 'A8CE6B22A01EA7CC73C3F3F045BDF0396505A664384BAD9747C2721DC0B66E04';
const TRIALS = 1000;
const SEED = 999;
const FORECAST_REFERENCE = 'Model!U4';

// Evidence adapters retain JSON shape; every value is checked before consumption.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonObject = Record<string, any>;
type Reference = JsonObject & { source: JsonObject; forecast: JsonObject; runConfiguration: JsonObject; forecasts: Record<string, JsonObject> };

export type CriticalPathComparisonEvidence = {
  schemaVersion: '1.0.0';
  evidenceType: 'critical-path-product-binding-comparison';
  status: '有差异';
  differenceCategory: 'RNG';
  differenceCategories: Array<'RNG' | 'CORR' | 'ALG-STAT'>;
  oracleReference: { evidenceId: string; workbookPath: string; workbookSha256: string; forecastReference: string; trials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: 'below' | 'above'; trialValuesCount: number; trialValuesSha256: string };
  productRun: {
    status: 'completed'; runId: string; repeatRunId: string; modelHash: string; resultVersion: string; engineVersion: string; createdAt: string;
    requestedTrials: number; completedTrials: number; calculationErrors: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: 'below' | 'above';
    runConfiguration: { requestedTrials: number; seed: number; samplingMethod: string; useSameRandomNumbers: boolean; percentileDirection: 'below' | 'above' };
    trialIndexes: number[]; trialValues: number[]; assumptionSequences: Record<string, number[]>; forecastSequence: number[];
    statistics: ReturnType<typeof summarize>; percentiles: Record<string, number>; displayHistogram: ReturnType<typeof buildDisplayHistogram>;
    repeat: { trialValuesIdentical: boolean; assumptionSequencesIdentical: boolean; statisticsIdentical: boolean; percentilesIdentical: boolean }; privateDataPolicy: string;
  };
  differences: { sequence: { exactMatchCount: number; differentCount: number; firstDifference: JsonObject | null; maximumAbsoluteDifference: number; maximumUlpDistance: string }; statistics: Record<string, number>; percentiles: Record<string, number> };
  contracts: { visibleFormulaReplay: { status: string; exactMatchCount: number; replayedTrialCount: number; sequenceSha256: string }; correlation: { status: string; evidencePath?: string; coefficientParity: false }; autonomousRng: { status: 'independent-product-baseline'; oracleParity: false; oracleRuntimeDependency: false } };
  diagnostics: string[];
  nextAction: string;
};

function requireCondition(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function finite(value: unknown, label: string): number { requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`); return value; }
function text(value: unknown, label: string): string { requireCondition(typeof value === 'string' && value.trim().length > 0, `${label} 必须是非空文本。`); return value; }
function object(value: unknown, label: string): JsonObject { requireCondition(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} 必须是对象。`); return value as JsonObject; }
function readJson<T>(path: string): T { requireCondition(existsSync(path), `缺少 Critical Path 证据：${path}`); return JSON.parse(readFileSync(path, 'utf8')) as T; }
function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex').toUpperCase(); }
function orderedBits(value: number): bigint { const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, value, false); const bits = view.getBigInt64(0, false); return bits < 0n ? 0x8000000000000000n - bits : bits; }
function ulpDistance(left: number, right: number): string { const a = orderedBits(left); const b = orderedBits(right); return (a >= b ? a - b : b - a).toString(); }
function exact(left: readonly number[], right: readonly number[]): boolean { return left.length === right.length && left.every((value, index) => Object.is(value, right[index])); }
function binarySequenceSha256(values: readonly number[]): string { const textValue = values.map((value) => { finite(value, '数值'); const view = new DataView(new ArrayBuffer(8)); view.setFloat64(0, value, false); return view.getBigUint64(0, false).toString(16).padStart(16, '0'); }).join('\n') + '\n'; return sha256(new TextEncoder().encode(textValue)); }
function compareSequences(actual: readonly number[], expected: readonly number[]) {
  requireCondition(actual.length === expected.length, 'Critical Path 自主与 Oracle 序列长度不一致。');
  let exactMatchCount = 0; let maximumAbsoluteDifference = 0; let maximumUlpDistance = 0n; let firstDifference: JsonObject | null = null;
  actual.forEach((value, index) => { const oracle = expected[index]!; const absoluteDifference = Math.abs(value - oracle); const ulps = BigInt(ulpDistance(value, oracle)); if (Object.is(value, oracle)) exactMatchCount += 1; else if (firstDifference === null) firstDifference = { trialIndex: index, product: value, oracle, absoluteDifference, ulpDistance: ulps.toString() }; maximumAbsoluteDifference = Math.max(maximumAbsoluteDifference, absoluteDifference); maximumUlpDistance = ulps > maximumUlpDistance ? ulps : maximumUlpDistance; });
  return { exactMatchCount, differentCount: actual.length - exactMatchCount, firstDifference, maximumAbsoluteDifference, maximumUlpDistance: maximumUlpDistance.toString() };
}

const EXPECTED_FORMULAS: Record<string, string> = {
  U4: '=IF(T4<0.0001,1,0)', T4: '=R4-P4', Q3: '=P3+N3', P4: '=Q3', Q4: '=P4+N4', P5: '=Q4+F5', Q5: '=P5+N5', P6: '=Q5', Q6: '=P6+N6', P7: '=P5+F7', Q7: '=P7+N7', P8: '=Q7', Q8: '=P8+N8', P9: '=MAX(Q6,Q8)', Q9: '=P9+N9', P10: '=Q9+F10', Q10: '=P10+N10', P11: '=Q9+F11', Q11: '=P11+N11', P12: '=P9+F12', Q12: '=P12+N12', P13: '=MAX(Q10:Q12)', Q13: '=P13+N13', P14: '=Q13+F14', Q14: '=P14+N14', P15: '=Q3', Q15: '=P15+N15', P16: '=Q15+F16', Q16: '=P16+N16', P17: '=P16+F17', Q17: '=P17+N17', P18: '=Q17', Q18: '=P18+N18', P19: '=MAX(Q14,Q18)', Q19: '=P19+N19', P20: '=Q19', Q20: '=P20+N20', P21: '=Q20', Q21: '=P21+N21', P22: '=Q20', Q22: '=P22+N22', P23: '=MAX(Q21:Q22)', Q23: '=P23+N23',
};

export function buildCriticalPathComparisonEvidence(referencePath = CRITICAL_PATH_REFERENCE): CriticalPathComparisonEvidence {
  const reference = readJson<Reference>(resolve(referencePath));
  const input = readJson<JsonObject>(resolve(INPUT_EVIDENCE));
  const source = object(reference.source, 'Critical Path Oracle source'); const forecast = object(reference.forecasts[FORECAST_REFERENCE], 'Critical Path Oracle forecast');
  const config = object(reference.runConfiguration, 'Critical Path Oracle config'); const formula = object(input.formulaReplay, 'Critical Path formulaReplay'); const correlation = object(input.correlationContract, 'Critical Path correlationContract');
  const workbookPath = text(source.workbookPath, 'Critical Path workbookPath');
  requireCondition(reference.status === 'completed' && source.workbookSha256 === EXPECTED_SHA && text(reference.forecast.reference, 'Critical Path forecast reference') === FORECAST_REFERENCE, 'Critical Path Oracle 来源绑定无效。');
  requireCondition(config.trials === TRIALS && config.seed === SEED && config.samplingMethod === 'monte-carlo' && config.useSameRandomNumbers === true && config.percentileDirection === 'below', 'Critical Path Oracle 运行配置无效。');
  const oracleValues = (forecast.trialValues as unknown[]).map((value, index) => finite(value, `Oracle U4[${index}]`));
  requireCondition(oracleValues.length === TRIALS && forecast.trialValuesStatus === 'completed', 'Critical Path Oracle U4 序列必须是 1000 条有限值。');
  requireCondition(input.status === 'captured-public-trial-sequences' && formula.status === 'ready' && formula.replayedTrialCount === TRIALS && formula.exactMatchCount === TRIALS, 'Critical Path 公开公式回放证据未完成。');
  requireCondition(correlation.status === 'unresolved', 'Critical Path 相关性合同不应被误标为已确认。');

  const workbookBytes = new Uint8Array(readFileSync(workbookPath)); requireCondition(sha256(workbookBytes) === EXPECTED_SHA, 'Critical Path 标准工作簿 SHA-256 不匹配。');
  const imported = importXlsxForCompatibilityValidation(workbookBytes); requireCondition(imported.sheets.includes('Model') && imported.activeSheet === 'Model', 'Critical Path 标准工作簿缺少 Model。');
  const recalculated = recalculateWorkbookCells(imported.sheetCells, { preserveValuesOnEvaluationError: false, definedNames: imported.definedNames }); requireCondition(recalculated.diagnostics.length === 0, `Critical Path 可见公式重算失败：${recalculated.diagnostics[0]?.message ?? '未知错误'}`);
  const modelCells = recalculated.sheetCells.Model; requireCondition(modelCells !== undefined, 'Critical Path Model 单元格缺失。');
  for (const [address, formulaText] of Object.entries(EXPECTED_FORMULAS)) requireCondition(modelCells[address]?.formula === formulaText, `Model!${address} 可见公式应为 ${formulaText}。`);
  for (let row = 4; row <= 23; row += 1) { finite(modelCells[`H${row}`]?.value, `Model!H${row}`); finite(modelCells[`J${row}`]?.value, `Model!J${row}`); finite(modelCells[`L${row}`]?.value, `Model!L${row}`); finite(modelCells[`N${row}`]?.value, `Model!N${row}`); }

  const assumptionObjects: ModelObject[] = []; const distributions: Record<string, DistributionDefinition> = {};
  for (let row = 4; row <= 23; row += 1) { const address = `N${row}`; const id = `critical-path-assumption-Model-${address}`; const minimum = finite(modelCells[`H${row}`]?.value, `H${row}`); const likeliest = finite(modelCells[`J${row}`]?.value, `J${row}`); const maximum = finite(modelCells[`L${row}`]?.value, `L${row}`); requireCondition(minimum <= likeliest && likeliest <= maximum, `Model!${address} 三角分布边界无效。`); assumptionObjects.push({ id, address, name: text(modelCells[`B${row}`]?.value, `B${row}`), kind: 'assumption', sheet: 'Model' }); distributions[id] = { type: 'triangular', minimum, likeliest, maximum }; }
  const forecastObject: ModelObject = { id: 'critical-path-forecast-Model-U4', address: 'U4', name: text(forecast.name, 'Critical Path forecast name'), kind: 'forecast', sheet: 'Model' };
  const workbook: WorkbookModel = { id: 'critical-path-start-fs', name: 'Critical Path', file: 'Critical Path.xlsx', category: 'Oracle 只读自主产品基线', description: 'Critical Path 自主 Monte Carlo baseline；与 Oracle 公开结果分离，不代表 RNG/相关性 parity。', sheets: [...imported.sheets], activeSheet: 'Model', cells: structuredClone(modelCells), sheetCells: structuredClone(recalculated.sheetCells), definedNames: imported.definedNames.filter((name) => imported.sheets.includes(name.scopeSheet ?? '') && !/^(CB_|CBCR_)/i.test(name.name)), mergedRanges: imported.mergedRanges, xlsxPreservation: imported.xlsxPreservation, objects: [...assumptionObjects, forecastObject] };
  const runtime = buildRuntimeModel(workbook, workbook.cells, distributions); const first = runSimulation(runtime, TRIALS, SEED, 'monte-carlo', undefined, 'below', true); const second = runSimulation(runtime, TRIALS, SEED, 'monte-carlo', undefined, 'below', true);
  const firstSeries = first.forecasts[forecastObject.id]; const secondSeries = second.forecasts[forecastObject.id]; requireCondition(firstSeries && secondSeries && firstSeries.trialIndexes && secondSeries.trialIndexes, 'Critical Path 自主 U4 序列缺失。');
  const trialIndexes = [...firstSeries.trialIndexes]; const trialValues = [...firstSeries.values]; const repeatValues = [...secondSeries.values]; requireCondition(trialIndexes.length === TRIALS && trialIndexes.every((value, index) => value === index), 'Critical Path 自主 trialIndexes 必须连续 0-based。'); requireCondition(exact(trialValues, repeatValues), 'Critical Path 自主 baseline 两次运行未逐值重复。');
  const sourceCreatedAt = text(input.generatedAt ?? reference.capturedAt, 'Critical Path evidence generatedAt'); const runId = createSimulationRunId(first.modelHash!, sourceCreatedAt, SEED, TRIALS, 'monte-carlo'); const repeatRunId = createSimulationRunId(first.modelHash!, sourceCreatedAt, SEED, TRIALS, 'monte-carlo');
  const sequence = compareSequences(trialValues, oracleValues); const productStatistics = summarize(trialValues); const sorted = [...trialValues].sort((left, right) => left - right); const productPercentiles = Object.fromEntries((forecast.percentiles as Array<{ level: number }>).map(({ level }) => [`p${level}`, percentileForDirection(sorted, level / 100, 'below')]));
  const fields = ['mean', 'median', 'variance', 'standardDeviation', 'skewness', 'kurtosis', 'coefficientOfVariation', 'range', 'meanStandardError', 'minimum', 'maximum']; const statisticsDifferences = Object.fromEntries(fields.map((field) => [field, finite(productStatistics[field as keyof typeof productStatistics], `product ${field}`) - finite(forecast.statistics[field], `Oracle ${field}`)])); const percentileDifferences = Object.fromEntries((forecast.percentiles as Array<{ level: number; value: number }>).map(({ level, value }) => [`p${level}`, finite(productPercentiles[`p${level}`], `product p${level}`) - finite(value, `Oracle p${level}`)]));
  const assumptionSequences = Object.fromEntries(assumptionObjects.map((item) => [item.id, [...(first.assumptions[item.id]?.values ?? [])]])); const repeatAssumptionSequences = Object.fromEntries(assumptionObjects.map((item) => [item.id, [...(second.assumptions[item.id]?.values ?? [])]])); requireCondition(Object.values(assumptionSequences).every((values) => values.length === TRIALS && values.every(Number.isFinite)), 'Critical Path 自主假设序列必须完整且有限。');
  return { schemaVersion: '1.0.0', evidenceType: 'critical-path-product-binding-comparison', status: '有差异', differenceCategory: 'RNG', differenceCategories: ['RNG', 'CORR'], oracleReference: { evidenceId: text(reference.evidenceId, 'Critical Path evidenceId'), workbookPath, workbookSha256: EXPECTED_SHA, forecastReference: FORECAST_REFERENCE, trials: TRIALS, seed: SEED, samplingMethod: 'monte-carlo', useSameRandomNumbers: true, percentileDirection: 'below', trialValuesCount: oracleValues.length, trialValuesSha256: binarySequenceSha256(oracleValues) }, productRun: { status: 'completed', runId, repeatRunId, modelHash: text(first.modelHash, 'Critical Path modelHash'), resultVersion: text(first.resultVersion, 'Critical Path resultVersion'), engineVersion: text(first.engineVersion, 'Critical Path engineVersion'), createdAt: sourceCreatedAt, requestedTrials: first.requestedTrials, completedTrials: first.completedTrials, calculationErrors: first.calculationErrors, seed: first.seed, samplingMethod: first.samplingMethod, useSameRandomNumbers: true, percentileDirection: 'below', runConfiguration: { requestedTrials: first.requestedTrials, seed: first.seed, samplingMethod: first.samplingMethod, useSameRandomNumbers: true, percentileDirection: 'below' }, trialIndexes, trialValues, assumptionSequences, forecastSequence: trialValues, statistics: productStatistics, percentiles: productPercentiles, displayHistogram: buildDisplayHistogram(trialValues, 18, 2.6), repeat: { trialValuesIdentical: exact(trialValues, repeatValues), assumptionSequencesIdentical: assumptionObjects.every((item) => exact(assumptionSequences[item.id]!, repeatAssumptionSequences[item.id]!)), statisticsIdentical: JSON.stringify(firstSeries.statistics) === JSON.stringify(secondSeries.statistics), percentilesIdentical: JSON.stringify(firstSeries.statistics.percentiles) === JSON.stringify(secondSeries.statistics.percentiles) }, privateDataPolicy: '不读取或解释 CB_DATA_、CB_* 私有载荷；不执行 VBA；不写回 Oracle 工作簿。' }, differences: { sequence, statistics: statisticsDifferences, percentiles: percentileDifferences }, contracts: { visibleFormulaReplay: { status: text(formula.status, 'Critical Path formula status'), exactMatchCount: formula.exactMatchCount, replayedTrialCount: formula.replayedTrialCount, sequenceSha256: text(formula.sequenceSha256, 'Critical Path formula SHA') }, correlation: { status: text(correlation.status, 'Critical Path correlation status'), ...(typeof correlation.evidencePath === 'string' ? { evidencePath: correlation.evidencePath } : {}), coefficientParity: false }, autonomousRng: { status: 'independent-product-baseline', oracleParity: false, oracleRuntimeDependency: false } }, diagnostics: [`自主 U4 与 Oracle 公开 U4 逐值差异：${sequence.differentCount}/${TRIALS}，最大绝对差 ${sequence.maximumAbsoluteDifference}，最大 ULP ${sequence.maximumUlpDistance}。`, '自主 baseline 使用 Model!H/J/L 可见三角分布定义，未注入 Oracle 假设序列；相关结构、分组、抽样顺序和 Oracle RNG 仍未确认。', '公式回放与自主 baseline 是不同证据层级，不将公开公式 exact 误报为自主 RNG/parity。'], nextAction: '取得公开且文档化的相关性/抽样顺序合同后，在不替换自主默认 RNG 的前提下追加独立 external-sequence 对比。' };
}

function main() { const index = process.argv.indexOf('--output'); const output = resolve(index >= 0 ? process.argv[index + 1] ?? 'artifacts/critical-path-product-comparison.json' : 'artifacts/critical-path-product-comparison.json'); const evidence = buildCriticalPathComparisonEvidence(); writeFileSync(output, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8'); process.stdout.write(`${JSON.stringify({ output, status: evidence.status, runId: evidence.productRun.runId, modelHash: evidence.productRun.modelHash, exactMatchCount: evidence.differences.sequence.exactMatchCount, differentCount: evidence.differences.sequence.differentCount })}\n`); }
if (process.argv[1]?.endsWith('compare-critical-path-product.ts')) main();
