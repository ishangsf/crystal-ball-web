import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const root = fileURLToPath(new URL('..', import.meta.url));
const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Return on Investment.xlsx';
const workbookSha256 = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const rawPath = resolve(root, 'artifacts/roi-public-trial-values-raw-a.json');
const outputPath = resolve(root, 'artifacts/roi-irr-numeric-parity-analysis.json');
const assumptionAddresses = [21, 25, 30, 34, 38].flatMap((row) => ['D', 'E', 'F', 'G', 'H'].map((column) => `${column}${row}`));

type TrialRow = { trialIndex: number; [reference: string]: number };
type Capture = { status: string; extraction: { table: { trials: TrialRow[] } } };
type Candidate = {
  id: string;
  npv: 'pow' | 'recurrence' | 'horner';
  derivative: 'pow' | 'recurrence' | 'horner';
  stop: 'value' | 'delta' | 'fixed';
  tolerance: number;
  maxIterations: number;
  returnValue: 'current' | 'next';
};

function requireCondition(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function finite(value: unknown, label: string): number {
  requireCondition(typeof value === 'number' && Number.isFinite(value), `${label} 必须是有限数值。`);
  return value;
}

function orderedBits(value: number): bigint {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value, false);
  const bits = view.getBigInt64(0, false);
  return bits < 0n ? 0x8000000000000000n - bits : bits;
}

function ulpDistance(left: number, right: number): string {
  const leftBits = orderedBits(left);
  const rightBits = orderedBits(right);
  return (leftBits >= rightBits ? leftBits - rightBits : rightBits - leftBits).toString();
}

function evaluateNpv(cashFlows: readonly number[], rate: number, method: Candidate['npv']): number {
  const factor = 1 + rate;
  if (method === 'pow') return cashFlows.reduce((total, cashFlow, index) => total + cashFlow / factor ** index, 0);
  if (method === 'recurrence') {
    let denominator = 1;
    let total = 0;
    for (const cashFlow of cashFlows) {
      total += cashFlow / denominator;
      denominator *= factor;
    }
    return total;
  }
  const reciprocal = 1 / factor;
  let total = cashFlows[cashFlows.length - 1]!;
  for (let index = cashFlows.length - 2; index >= 0; index -= 1) total = total * reciprocal + cashFlows[index]!;
  return total;
}

function evaluateDerivative(cashFlows: readonly number[], rate: number, method: Candidate['derivative']): number {
  const factor = 1 + rate;
  if (method === 'pow') return cashFlows.slice(1).reduce((total, cashFlow, index) => total - (index + 1) * cashFlow / factor ** (index + 2), 0);
  if (method === 'recurrence') {
    let denominator = factor * factor;
    let total = 0;
    for (let index = 1; index < cashFlows.length; index += 1) {
      total -= index * cashFlows[index]! / denominator;
      denominator *= factor;
    }
    return total;
  }
  const reciprocal = 1 / factor;
  let polynomial = cashFlows[cashFlows.length - 1]!;
  let derivativeInReciprocal = 0;
  for (let index = cashFlows.length - 2; index >= 0; index -= 1) {
    derivativeInReciprocal = derivativeInReciprocal * reciprocal + polynomial;
    polynomial = polynomial * reciprocal + cashFlows[index]!;
  }
  return -derivativeInReciprocal * reciprocal * reciprocal;
}

function solve(cashFlows: readonly number[], candidate: Candidate): number {
  let rate = 0.1;
  for (let iteration = 0; iteration < candidate.maxIterations; iteration += 1) {
    const value = evaluateNpv(cashFlows, rate, candidate.npv);
    const slope = evaluateDerivative(cashFlows, rate, candidate.derivative);
    requireCondition(Number.isFinite(value) && Number.isFinite(slope) && slope !== 0, `${candidate.id} 无法计算有限 Newton 步。`);
    if (candidate.stop === 'value' && Math.abs(value) <= candidate.tolerance) return rate;
    const next = rate - value / slope;
    requireCondition(Number.isFinite(next) && next > -1, `${candidate.id} Newton 步超出 IRR 定义域。`);
    if (candidate.stop === 'delta' && Math.abs(next - rate) <= candidate.tolerance) return candidate.returnValue === 'current' ? rate : next;
    rate = next;
  }
  return rate;
}

const candidates: Candidate[] = [];
for (const npv of ['pow', 'recurrence', 'horner'] as const) {
  for (const derivative of ['pow', 'recurrence', 'horner'] as const) {
    for (const tolerance of [1e-7, 1e-10, 1e-12, 1e-14] as const) {
      candidates.push({ id: `${npv}-${derivative}-value-${tolerance}`, npv, derivative, stop: 'value', tolerance, maxIterations: 60, returnValue: 'current' });
      candidates.push({ id: `${npv}-${derivative}-delta-current-${tolerance}`, npv, derivative, stop: 'delta', tolerance, maxIterations: 60, returnValue: 'current' });
      candidates.push({ id: `${npv}-${derivative}-delta-next-${tolerance}`, npv, derivative, stop: 'delta', tolerance, maxIterations: 60, returnValue: 'next' });
    }
    for (const maxIterations of [5, 6, 7, 8, 20] as const) {
      candidates.push({ id: `${npv}-${derivative}-fixed-${maxIterations}`, npv, derivative, stop: 'fixed', tolerance: 0, maxIterations, returnValue: 'next' });
    }
  }
}

const rawBytes = readFileSync(rawPath);
const capture = JSON.parse(rawBytes.toString('utf8')) as Capture;
requireCondition(capture.status === 'completed' && capture.extraction.table.trials.length === 1000, 'ROI 公开 Trial Values 未完成。');
const workbookBytes = new Uint8Array(readFileSync(workbookPath));
requireCondition(sha256(workbookBytes) === workbookSha256, 'ROI 工作簿 SHA-256 不匹配。');
const workbook = importXlsxForCompatibilityValidation(workbookBytes);
const samples = capture.extraction.table.trials.map((row, index) => {
  requireCondition(row.trialIndex === index, `trialIndex ${index} 不连续。`);
  const injected = structuredClone(workbook.sheetCells);
  const sheet = injected['ROI Model'];
  requireCondition(sheet !== undefined, '标准工作簿缺少 ROI Model。');
  for (const address of assumptionAddresses) sheet[address] = { ...sheet[address], value: finite(row[`ROI Model!${address}`], `${address}[${index}]`) };
  const recalculated = recalculateWorkbookCells(injected, { preserveValuesOnEvaluationError: false, definedNames: workbook.definedNames });
  requireCondition(recalculated.diagnostics.length === 0, `第 ${index} 条可见公式重算失败：${recalculated.diagnostics[0]?.message ?? '未知错误'}`);
  const resultSheet = recalculated.sheetCells['ROI Model'];
  requireCondition(resultSheet !== undefined, '重算结果缺少 ROI Model。');
  const cashFlows = ['C53', 'D53', 'E53', 'F53', 'G53', 'H53'].map((address) => finite(resultSheet[address]?.value, `${address}[${index}]`));
  return { trialIndex: index, cashFlows, oracle: finite(row['ROI Model!D15'], `D15[${index}]`), current: finite(resultSheet.D15?.value, `产品 D15[${index}]`) };
});

const results = candidates.map((candidate) => {
  let exactMatchCount = 0;
  let maximumAbsoluteDifference = 0;
  let maximumUlpDistance = 0n;
  let firstDifference: Record<string, unknown> | null = null;
  for (const sample of samples) {
    const product = solve(sample.cashFlows, candidate);
    requireCondition(Number.isFinite(product), `${candidate.id} 第 ${sample.trialIndex} 条结果必须是有限值。`);
    const difference = Math.abs(product - sample.oracle);
    const ulps = BigInt(ulpDistance(product, sample.oracle));
    if (Object.is(product, sample.oracle)) exactMatchCount += 1;
    else if (firstDifference === null) firstDifference = { trialIndex: sample.trialIndex, oracle: sample.oracle, product, absoluteDifference: difference, ulpDistance: ulps.toString() };
    maximumAbsoluteDifference = Math.max(maximumAbsoluteDifference, difference);
    if (ulps > maximumUlpDistance) maximumUlpDistance = ulps;
  }
  return { candidate, exactMatchCount, differentCount: samples.length - exactMatchCount, maximumAbsoluteDifference, maximumUlpDistance: maximumUlpDistance.toString(), firstDifference };
}).sort((left, right) => right.exactMatchCount - left.exactMatchCount
  || left.maximumAbsoluteDifference - right.maximumAbsoluteDifference
  || left.candidate.id.localeCompare(right.candidate.id, 'en-US'));

const currentExact = samples.filter((sample) => Object.is(sample.current, sample.oracle)).length;
const currentFirst = samples.find((sample) => !Object.is(sample.current, sample.oracle));
const currentMaximumAbsoluteDifference = samples.reduce((maximum, sample) => Math.max(maximum, Math.abs(sample.current - sample.oracle)), 0);
const currentMaximumUlpDistance = samples.reduce((maximum, sample) => {
  const distance = BigInt(ulpDistance(sample.current, sample.oracle));
  return distance > maximum ? distance : maximum;
}, 0n);
const output = {
  schemaVersion: '1.0.0',
  evidenceType: 'roi-irr-numeric-parity-analysis',
  status: results[0]?.exactMatchCount === 1000 ? 'candidate-bit-exact' : 'no-candidate-bit-exact',
  generatedAt: new Date(0).toISOString(),
  sources: { rawPath, rawSha256: sha256(rawBytes), workbookPath, workbookSha256 },
  sampleCount: samples.length,
  productionChangeAllowed: false,
  parityClaimed: false,
  cashFlowSamples: samples.map(({ trialIndex, cashFlows, oracle }) => ({ trialIndex, cashFlows, oracle })),
  currentFormulaEngine: {
    exactMatchCount: currentExact,
    differentCount: samples.length - currentExact,
    results: samples.map((sample) => sample.current),
    maximumAbsoluteDifference: currentMaximumAbsoluteDifference,
    maximumUlpDistance: currentMaximumUlpDistance.toString(),
    firstDifference: currentFirst ? { trialIndex: currentFirst.trialIndex, oracle: currentFirst.oracle, product: currentFirst.current, absoluteDifference: Math.abs(currentFirst.current - currentFirst.oracle), ulpDistance: ulpDistance(currentFirst.current, currentFirst.oracle) } : null,
  },
  candidateCount: results.length,
  candidates: results,
  bestCandidate: results[0],
  diagnostics: [
    '仅比较公开 ROI Trial Values 与标准工作簿可见现金流；不读取 CB_DATA_ 或 CBCR 私有载荷。',
    '候选覆盖 NPV/导数的 pow、递推分母、Horner 运算顺序，以及 value/delta/fixed Newton 停止规则。',
    '只有跨 1000 条逐值 Object.is 的通用候选才可进入生产修复；否则保持阻塞并继续取得 Excel 数值合同。',
  ],
};
writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ status: output.status, current: output.currentFormulaEngine, best: output.bestCandidate, candidateCount: output.candidateCount, outputPath }, null, 2));
