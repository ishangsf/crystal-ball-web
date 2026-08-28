import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fitDistributions, type DistributionFitResult, type SupportedFitDistribution } from '../src/engine/fitting';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRangeTable } from '../src/model/rangeData';

const workbookPath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples\\Bakery.xlsx';
const inputRange = 'Operations!B40:E213';
const outputPath = 'artifacts/fitting-examples-evidence.json';
const candidates: SupportedFitDistribution[] = ['normal', 'lognormal', 'uniform', 'triangular', 'beta', 'weibull', 'poisson'];

type CandidateDiagnostic = { id: SupportedFitDistribution; status: 'fitted' | 'not-applicable'; reason?: string };

function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex').toUpperCase();
}

function stableHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').toString();
}

function diagnostics(values: number[], results: DistributionFitResult[]): CandidateDiagnostic[] {
  const fitted = new Set(results.map((result) => result.id));
  const minimum = Math.min(...values);
  const integralNonNegative = values.every((value) => value >= 0 && Number.isSafeInteger(value));
  return candidates.map((id) => {
    if (fitted.has(id)) return { id, status: 'fitted' };
    if (id === 'lognormal' && minimum <= 0) return { id, status: 'not-applicable', reason: '样本包含非正值。' };
    if (id === 'poisson' && !integralNonNegative) return { id, status: 'not-applicable', reason: '样本不是非负整数计数。' };
    if (id === 'beta') return { id, status: 'not-applicable', reason: '缩放矩估计未得到正形状参数。' };
    if (id === 'weibull') return { id, status: 'not-applicable', reason: 'P10/P50/P90 无法构造有效 Weibull 参数。' };
    return { id, status: 'not-applicable', reason: '当前样本不满足该候选的可拟合条件。' };
  });
}

function main() {
  const bytes = new Uint8Array(readFileSync(workbookPath));
  const workbook = importXlsxForCompatibilityValidation(bytes);
  const table = extractNumericRangeTable(workbook.sheetCells, inputRange, true);
  if (!table || table.rowCount !== 173 || table.columns.length !== 4) throw new Error('Bakery 公开拟合区域结构不符合预期。');
  const series = table.columns.slice(1).map((column) => {
    const values = [...column.values];
    const results = fitDistributions(values, candidates, false, 0.95);
    return {
      id: column.column,
      name: column.header,
      source: { workbookPath, range: `Operations!${column.column}41:${column.column}213`, workbookSha256: sha256(bytes) },
      sourceCount: values.length,
      finiteCount: values.filter(Number.isFinite).length,
      candidates: diagnostics(values, results),
      results,
    };
  });
  const productBaseline = { engine: '自主分布拟合内核', confidenceLevel: 0.95, candidates, series };
  const evidence = {
    schemaVersion: '1.0.0',
    evidenceType: 'oracle-example-public-sample-fitting',
    status: 'blocked',
    differenceCategory: 'ORACLE-GOLDEN-MISSING',
    source: { workbookPath, workbookSha256: sha256(bytes), inputRange, readOnly: true, workbookWritten: false, macrosExecuted: false, privatePayloadRead: false, privatePayloadInterpreted: false },
    publicInputContract: { rows: table.rowCount, columns: table.columns.map((column) => ({ id: column.column, name: column.header })), cadence: 'week', source: '标准 OOXML 工作表公开数值' },
    productBaseline,
    reproducibility: { baselineHash: stableHash(productBaseline), rerunRequired: true },
    oracleComparison: { status: 'blocked', reason: '未取得 Oracle Crystal Ball 对应样本的公开拟合分布、参数、K-S 统计量或拟合优度黄金输出；不读取 CB_DATA_ 私有载荷、不执行 VBA。' },
    diagnostics: ['当前结果来自公开工作表数值和自主内核，不是 Oracle 黄金结果。', '候选不适用原因按列记录，未将缺失候选伪造为拟合成功。'],
    nextAction: '取得受支持的 Oracle 公开分布拟合导出或人工确认的黄金参数后，按同一输入范围、候选集和置信度进行数值差异比较。',
  };
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({ outputPath, status: evidence.status, series: series.length, baselineHash: evidence.reproducibility.baselineHash })}\n`);
}

main();
