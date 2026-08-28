import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { validateOracleExampleFile, type OracleExampleValidationReport } from '../src/validation/oracleExamplesValidation';

const sourceRoot = resolve(process.env.CBW_ORACLE_EXAMPLES_DIR?.trim() || 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples');
const outputPath = resolve(process.env.CBW_ORACLE_VALIDATION_REPORT?.trim() || 'artifacts/oracle-examples-validation.json');
const files = await listFiles(sourceRoot);
const validatedAt = new Date().toISOString();
const reports: OracleExampleValidationReport[] = [];

for (const path of files) {
  const bytes = new Uint8Array(await readFile(path));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  reports.push(validateOracleExampleFile(relative(sourceRoot, path).split(sep).join('/'), bytes, { validatedAt, sha256 }));
}

const statusCounts = countBy(reports.map((report) => report.status));
const reasonCounts = reports.reduce<Record<string, number>>((result, report) => {
  for (const [reason, count] of Object.entries(report.reasonCounts)) result[reason] = (result[reason] ?? 0) + (count ?? 0);
  return result;
}, {});
const functionCounts = sumWorkbookCounts(reports, 'functionCounts');
const unsupportedFunctionCounts = sumWorkbookCounts(reports, 'unsupportedFunctionCounts');
const diagnosticCategoryCounts = sumWorkbookCounts(reports, 'diagnosticCategoryCounts');
const diagnosticMessageCounts = sumWorkbookCounts(reports, 'diagnosticMessageCounts');
const manifestHash = createHash('sha256')
  .update(reports.map((report) => `${report.relativePath}\u0000${report.sha256}`).join('\n'))
  .digest('hex');
const baseline = validateKnownBaseline(manifestHash, statusCounts, reasonCounts, unsupportedFunctionCounts, diagnosticCategoryCounts);
const output = {
  schemaVersion: '1.1.0',
  generatedAt: validatedAt,
  sourceRoot,
  manifestHash,
  fileCount: reports.length,
  workbookCount: reports.filter((report) => report.extension === '.xlsx' || report.extension === '.xlsm').length,
  statusCounts,
  reasonCounts,
  functionCounts,
  unsupportedFunctionCounts,
  diagnosticCategoryCounts,
  diagnosticMessageCounts,
  baseline,
  reports,
};
await mkdir(resolve(outputPath, '..'), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({
  outputPath, manifestHash, fileCount: reports.length, statusCounts, reasonCounts,
  unsupportedFunctionCounts, diagnosticCategoryCounts, baseline,
})}\n`);

function validateKnownBaseline(
  manifestHash: string,
  statusCounts: Record<string, number>,
  reasonCounts: Record<string, number>,
  unsupportedFunctionCounts: Record<string, number>,
  diagnosticCategoryCounts: Record<string, number>,
): { knownCorpus: boolean; passed: boolean; message: string } {
  const knownManifestHash = '6ad09eb4da7ca92f34ada68bff3df5eb3e6587eecb5e499968f8c573cbdb1c16';
  if (manifestHash !== knownManifestHash) {
    return { knownCorpus: false, passed: false, message: 'Examples 清单与已批准基线不同；需要人工复核后建立新基线。' };
  }
  const expected = {
    statusCounts: { matched: 38, 'no-formulas': 4, 'not-workbook': 2, 'unsupported-formulas': 2 },
    reasonCounts: { 'cached-error': 1059, 'unsupported-formula': 122, 'text-difference': 425 },
    unsupportedFunctionCounts: {
      '_XLL.CB.NORMAL': 115,
      '_XLL.CB.TRIANGULAR': 4,
      '_XLL.CB.BINOMIAL': 2,
      '_XLL.CB.GETRUNPREFSFN': 1,
    },
    diagnosticCategoryCounts: { 'downstream-formula-error': 1059, 'unsupported-function': 122 },
  };
  const actual = { statusCounts, reasonCounts, unsupportedFunctionCounts, diagnosticCategoryCounts };
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`已知 Oracle Examples 基线回归：${JSON.stringify({ expected, actual })}`);
  }
  return {
    knownCorpus: true,
    passed: true,
    message: '已知 Examples 清单通过标准公式回归门禁：数值、类型和循环诊断均为 0；私有根公式的下游缓存依赖已明确诊断。',
  };
}

async function listFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = resolve(root, entry.name);
    return entry.isDirectory() ? await listFiles(path) : entry.isFile() ? [path] : [];
  }));
  return nested.flat().sort((left, right) => left.localeCompare(right, 'en-US'));
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce<Record<string, number>>((result, value) => {
    result[value] = (result[value] ?? 0) + 1;
    return result;
  }, {});
}

function sumWorkbookCounts(
  reports: OracleExampleValidationReport[],
  field: 'functionCounts' | 'unsupportedFunctionCounts' | 'diagnosticCategoryCounts' | 'diagnosticMessageCounts',
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const report of reports) {
    for (const [key, count] of Object.entries(report.workbook?.[field] ?? {})) result[key] = (result[key] ?? 0) + count;
  }
  return Object.fromEntries(Object.entries(result).sort(([leftKey, leftCount], [rightKey, rightCount]) =>
    rightCount - leftCount || leftKey.localeCompare(rightKey, 'en-US')));
}
