import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { summarize } from '../src/engine/statistics';

type JsonFile<T> = { value: T; sha256: string };
type OracleStatistics = Record<string, number | string>;
type OracleForecast = { reference: string; statistics: OracleStatistics; trialValues: number[] };
type OracleRun = {
  status: string;
  capturedAt: string;
  source: { workbookSha256: string };
  runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string };
  forecasts: Record<string, OracleForecast>;
};
type CandidateStatistics = {
  mean: number;
  variance: number;
  standardDeviation: number;
  coefficientOfVariation: number;
  meanStandardError: number;
  skewness: number;
  kurtosis: number;
};
type CandidateName = 'current-summarize' | 'welford' | 'two-pass-original' | 'two-pass-ascending' | 'two-pass-descending' | 'kahan-two-pass' | 'neumaier-two-pass' | 'pairwise-two-pass';
type FieldName = keyof CandidateStatistics;
type CandidateFieldSummary = { exactMatches: number; totalComparisons: number; maxUlpDistance: string; allSequencesBitExact: boolean };

const root = resolve(import.meta.dirname, '..');
const sourceDefinitions = [
  { path: 'artifacts/gjb5000b-oracle-stat-probe-10.json', sourceEvidenceId: 'gjb5000b-oracle-stat-probe-10', trials: 10 },
  { path: 'artifacts/gjb5000b-oracle-stat-probe-100.json', sourceEvidenceId: 'gjb5000b-oracle-stat-probe-100', trials: 100 },
  { path: 'artifacts/gjb5000b-oracle-binary64-run-a.json', sourceEvidenceId: 'gjb5000b-oracle-binary64-run-a', trials: 1000, repeatPath: 'artifacts/gjb5000b-oracle-binary64-run-b.json' },
] as const;
const forecastReferences = ['项目策划模拟!C13', '项目策划模拟!C14', '项目策划模拟!C15'] as const;
const fields: readonly FieldName[] = ['mean', 'variance', 'standardDeviation', 'coefficientOfVariation', 'meanStandardError', 'skewness', 'kurtosis'];
const candidateNames: readonly CandidateName[] = ['current-summarize', 'welford', 'two-pass-original', 'two-pass-ascending', 'two-pass-descending', 'kahan-two-pass', 'neumaier-two-pass', 'pairwise-two-pass'];

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function readJson<T>(path: string): JsonFile<T> {
  const bytes = readFileSync(resolve(root, path));
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
}

function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function exactSequence(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value, index) => Object.is(value, right[index]));
}

function orderedFloatBits(value: number): bigint {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, false);
  const bits = view.getBigInt64(0, false);
  return bits < 0n ? 0x8000000000000000n - bits : bits + 0x8000000000000000n;
}

function ulpDistance(left: number, right: number): bigint {
  const distance = orderedFloatBits(left) - orderedFloatBits(right);
  return distance < 0n ? -distance : distance;
}

function naiveSum(values: readonly number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum;
}

function compensatedSum(values: readonly number[], mode: 'kahan' | 'neumaier'): number {
  let sum = 0;
  let compensation = 0;
  for (const value of values) {
    if (mode === 'kahan') {
      const corrected = value - compensation;
      const next = sum + corrected;
      compensation = (next - sum) - corrected;
      sum = next;
    } else {
      const next = sum + value;
      compensation += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
      sum = next;
    }
  }
  return sum + compensation;
}

function pairwiseSum(values: readonly number[]): number {
  if (!values.length) return 0;
  if (values.length === 1) return values[0]!;
  const middle = Math.floor(values.length / 2);
  return pairwiseSum(values.slice(0, middle)) + pairwiseSum(values.slice(middle));
}

function moments(values: readonly number[], mean: number, sumMode: 'naive' | 'kahan' | 'neumaier' | 'pairwise'): CandidateStatistics {
  const deviations = values.map((value) => value - mean);
  const sum = (items: readonly number[]) => sumMode === 'naive' ? naiveSum(items) : sumMode === 'kahan' ? compensatedSum(items, 'kahan') : sumMode === 'neumaier' ? compensatedSum(items, 'neumaier') : pairwiseSum(items);
  const variance = sum(deviations.map((value) => value * value)) / (values.length - 1);
  const standardDeviation = Math.sqrt(Math.max(0, variance));
  const thirdMoment = sum(deviations.map((value) => value ** 3)) / values.length;
  const fourthMoment = sum(deviations.map((value) => value ** 4)) / values.length;
  return {
    mean,
    variance,
    standardDeviation,
    coefficientOfVariation: mean === 0 ? Number.NaN : standardDeviation / mean,
    meanStandardError: standardDeviation / Math.sqrt(values.length),
    skewness: thirdMoment / standardDeviation ** 3,
    kurtosis: fourthMoment / standardDeviation ** 4,
  };
}

function welford(values: readonly number[]): CandidateStatistics {
  let mean = 0;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (let index = 0; index < values.length; index += 1) {
    const count = index + 1;
    const value = values[index]!;
    const delta = value - mean;
    const deltaN = delta / count;
    const deltaN2 = deltaN * deltaN;
    const term1 = delta * deltaN * index;
    mean += deltaN;
    m4 += term1 * deltaN2 * (count * count - 3 * count + 3) + 6 * deltaN2 * m2 - 4 * deltaN * m3;
    m3 += term1 * deltaN * (count - 2) - 3 * deltaN * m2;
    m2 += term1;
  }
  const variance = m2 / (values.length - 1);
  const standardDeviation = Math.sqrt(Math.max(0, variance));
  return { mean, variance, standardDeviation, coefficientOfVariation: standardDeviation / mean, meanStandardError: standardDeviation / Math.sqrt(values.length), skewness: (m3 / values.length) / standardDeviation ** 3, kurtosis: (m4 / values.length) / standardDeviation ** 4 };
}

function candidateStatistics(values: readonly number[], name: CandidateName): CandidateStatistics {
  if (name === 'current-summarize') {
    const current = summarize([...values]);
    return { mean: current.mean, variance: current.variance!, standardDeviation: current.standardDeviation!, coefficientOfVariation: current.coefficientOfVariation!, meanStandardError: current.meanStandardError!, skewness: current.skewness!, kurtosis: current.kurtosis! };
  }
  if (name === 'welford') return welford(values);
  if (name === 'two-pass-original') return moments(values, naiveSum(values) / values.length, 'naive');
  if (name === 'two-pass-ascending') { const ordered = [...values].sort((left, right) => left - right); return moments(ordered, naiveSum(ordered) / ordered.length, 'naive'); }
  if (name === 'two-pass-descending') { const ordered = [...values].sort((left, right) => right - left); return moments(ordered, naiveSum(ordered) / ordered.length, 'naive'); }
  if (name === 'kahan-two-pass') return moments(values, compensatedSum(values, 'kahan') / values.length, 'kahan');
  if (name === 'neumaier-two-pass') return moments(values, compensatedSum(values, 'neumaier') / values.length, 'neumaier');
  return moments(values, pairwiseSum(values) / values.length, 'pairwise');
}

function validateRun(run: OracleRun, trials: number, label: string): void {
  requireCondition(run.status === 'completed', `${label} Oracle 统计证据未完成。`);
  requireCondition(run.runConfiguration.trials === trials && run.runConfiguration.seed === 999 && run.runConfiguration.useSameRandomNumbers && run.runConfiguration.samplingMethod === 'monte-carlo' && run.runConfiguration.percentileDirection === 'below', `${label} 运行配置不一致。`);
  for (const reference of forecastReferences) {
    const forecast = run.forecasts[reference];
    requireCondition(forecast?.trialValues.length === trials && forecast.trialValues.every(Number.isFinite), `${label} ${reference} 逐试验值长度或有限性无效。`);
    requireCondition(forecast.statistics.trials === trials, `${label} ${reference} statistics.trials 不一致。`);
    for (const field of fields) requireCondition(Number.isFinite(Number(forecast.statistics[field])), `${label} ${reference} statistics.${field} 非有限。`);
  }
}

const loaded = sourceDefinitions.map((definition) => ({ definition, source: readJson<OracleRun>(definition.path), repeat: 'repeatPath' in definition ? readJson<OracleRun>(definition.repeatPath) : undefined }));
loaded.forEach((item) => validateRun(item.source.value, item.definition.trials, item.definition.sourceEvidenceId));
const cell = readJson<{ status: string; capturedAt: string; source: { workbookSha256: string }; runConfiguration: { trials: number; seed: number; useSameRandomNumbers: boolean; samplingMethod: string; percentileDirection: string }; evidenceId: string; forecasts: Record<string, { reference: string; statistics: OracleStatistics; trialValues: number[] }> }>('artifacts/crystal-ball-cell-phone-graphical-reference-a.json');
requireCondition(cell.value.status === 'completed' && cell.value.runConfiguration.trials === 1000 && cell.value.runConfiguration.seed === 999 && cell.value.runConfiguration.useSameRandomNumbers && cell.value.runConfiguration.samplingMethod === 'monte-carlo' && cell.value.runConfiguration.percentileDirection === 'below', 'Cell Phone Oracle 统计证据配置无效。');
const cellForecast = cell.value.forecasts['Model!D15'];
requireCondition(cellForecast?.trialValues.length === 1000 && cellForecast.trialValues.every(Number.isFinite), 'Cell Phone Model!D15 逐试验值无效。');
for (const field of fields) requireCondition(Number.isFinite(Number(cellForecast.statistics[field])), `Cell Phone statistics.${field} 非有限。`);
const repeat1000 = loaded[2]!.repeat!;
requireCondition(repeat1000.value.status === 'completed' && exactSequence(loaded[2]!.source.value.forecasts[forecastReferences[0]]!.trialValues, repeat1000.value.forecasts[forecastReferences[0]]!.trialValues), 'GJB 1000 A/B 逐试验序列不一致。');
for (const reference of forecastReferences) requireCondition(exactSequence(loaded[2]!.source.value.forecasts[reference]!.trialValues, repeat1000.value.forecasts[reference]!.trialValues), `GJB 1000 A/B ${reference} 序列不一致。`);

const sequences = [
  ...loaded.flatMap((item) => forecastReferences.map((reference) => ({ id: `${item.definition.sourceEvidenceId}:${reference}`, sourceEvidenceId: item.definition.sourceEvidenceId, sourceSha256: item.source.sha256, trials: item.definition.trials, capturedAt: item.source.value.capturedAt, values: item.source.value.forecasts[reference]!.trialValues, oracleStatistics: item.source.value.forecasts[reference]!.statistics }))),
  { id: `cell-phone:${cellForecast.reference}`, sourceEvidenceId: cell.value.evidenceId, sourceSha256: cell.sha256, trials: 1000, capturedAt: cell.value.capturedAt, values: cellForecast.trialValues, oracleStatistics: cellForecast.statistics },
];
requireCondition(sequences.length === 10, '统计候选审计必须包含 10 条序列。');
const comparisons = sequences.map((sequence) => ({
  id: sequence.id,
  sourceEvidenceId: sequence.sourceEvidenceId,
  sourceSha256: sequence.sourceSha256,
  trials: sequence.trials,
  candidates: Object.fromEntries(candidateNames.map((candidate) => {
    const product = candidateStatistics(sequence.values, candidate);
    const comparison = Object.fromEntries(fields.map((field) => {
      const oracle = Number(sequence.oracleStatistics[field]);
      const value = product[field];
      const distance = ulpDistance(value, oracle);
      return [field, { product: value, oracle, binaryExact: Object.is(value, oracle), absoluteDelta: Math.abs(value - oracle), ulpDistance: distance.toString() }];
    }));
    return [candidate, { fields: comparison, allFieldsBitExact: Object.values(comparison).every((item) => item.binaryExact) }];
  })),
}));

const summary = Object.fromEntries(candidateNames.map((candidate) => [candidate, Object.fromEntries(fields.map((field) => {
  const items = comparisons.map((sequence) => (sequence.candidates as Record<string, { fields: Record<string, { binaryExact: boolean; ulpDistance: string }> }>)[candidate]!.fields[field]!);
  const maxUlp = items.reduce((max, item) => { const value = BigInt(item.ulpDistance); return value > max ? value : max; }, 0n);
  return [field, { exactMatches: items.filter((item) => item.binaryExact).length, totalComparisons: items.length, maxUlpDistance: maxUlp.toString(), allSequencesBitExact: items.every((item) => item.binaryExact) }];
}))]));
const typedSummary = summary as Record<CandidateName, Record<FieldName, CandidateFieldSummary>>;
const bestByField = Object.fromEntries(fields.map((field) => {
  const ranked = candidateNames.map((candidate) => ({ candidate, summary: typedSummary[candidate][field] })).sort((left, right) => {
    const exactDelta = right.summary.exactMatches - left.summary.exactMatches;
    if (exactDelta !== 0) return exactDelta;
    const leftUlp = BigInt(left.summary.maxUlpDistance);
    const rightUlp = BigInt(right.summary.maxUlpDistance);
    if (leftUlp !== rightUlp) return leftUlp < rightUlp ? -1 : 1;
    return left.candidate.localeCompare(right.candidate);
  });
  return [field, { candidate: ranked[0]!.candidate, ...ranked[0]!.summary }];
}));
const allFieldsCandidate = candidateNames.find((candidate) => comparisons.every((sequence) => (sequence.candidates as Record<string, { allFieldsBitExact: boolean }>)[candidate]!.allFieldsBitExact));
const latestCapturedAt = [...sequences].map((sequence) => sequence.capturedAt).sort().at(-1)!;
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'oracle-statistics-candidate-audit',
  status: allFieldsCandidate ? 'general-bit-exact-candidate-found' : 'no-general-bit-exact-candidate',
  generatedAt: latestCapturedAt,
  sources: {
    ...Object.fromEntries(loaded.map((item) => [item.definition.sourceEvidenceId, { path: item.definition.path, sha256: item.source.sha256, trials: item.definition.trials, repeat: item.repeat ? { path: item.definition.repeatPath, sha256: item.repeat.sha256 } : null }])),
    cellPhone: { path: 'artifacts/crystal-ball-cell-phone-graphical-reference-a.json', sha256: cell.sha256, evidenceId: cell.value.evidenceId, trials: 1000 },
  },
  candidateAlgorithms: candidateNames,
  fields,
  sequenceCount: sequences.length,
  comparisons,
  summary,
  bestByField,
  recommendation: { candidate: allFieldsCandidate ?? null, productionChangeAllowed: Boolean(allFieldsCandidate), rationale: allFieldsCandidate ? '同一候选在全部 10 条序列的全部字段位级一致。' : '没有单一通用候选在全部 10 条序列的全部字段位级一致；保留差异证据，不修改生产统计内核。' },
  diagnostics: ['输入仅使用公开逐试验 values、Oracle GetForeStat 字段及已绑定证据 SHA；未读取 Oracle DLL、CB_DATA_ 或私有载荷。', 'current-summarize/Welford、原序两遍、升序/降序两遍、Kahan、Neumaier、pairwise 候选均按字段记录 exact、绝对差与 ULP。', allFieldsCandidate ? '存在跨数据集全部字段位级一致候选，可由 root 复核后决定是否进入生产。' : '统计 ULP 差异不能由单一候选跨 GJB 10/100/1000 与 Cell Phone 10 条序列统一解释；不得用样本分支或常数修正伪造 parity。'],
};
writeFileSync(resolve(root, 'artifacts/oracle-statistics-candidate-audit.json'), `${JSON.stringify(output, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: output.status, sequenceCount: sequences.length, candidate: output.recommendation.candidate, output: 'artifacts/oracle-statistics-candidate-audit.json' }, null, 2));
