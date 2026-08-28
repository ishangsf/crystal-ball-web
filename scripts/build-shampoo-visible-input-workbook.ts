import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportStandardXlsx, importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\CB Predictor Examples\\Shampoo Sales.xlsx';
const outputPath = resolve(repositoryRoot, 'artifacts', 'Shampoo-Sales-visible-input-only.xlsx');
const expectedSourceSha256 = '3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD';

const sourceBytes = readFileSync(sourcePath);
const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex').toUpperCase();
if (sourceSha256 !== expectedSourceSha256) {
  throw new Error(`Shampoo Sales 来源工作簿哈希不匹配：${sourceSha256}`);
}

const imported = importXlsxForCompatibilityValidation(new Uint8Array(sourceBytes));
const sourceCells = imported.sheetCells.Model;
if (!sourceCells) {
  throw new Error('Shampoo Sales 来源工作簿缺少 Model 工作表。');
}

const visibleCells: typeof sourceCells = {};
for (let row = 3; row <= 42; row += 1) {
  for (const column of ['B', 'C'] as const) {
    const address = `${column}${row}`;
    const cell = sourceCells[address];
    if (cell) visibleCells[address] = structuredClone(cell);
  }
}

if (visibleCells.B3?.value !== 'Week' || visibleCells.C3?.value !== 'Unit Sales') {
  throw new Error('Shampoo Sales 可见输入表头不符合 Model!B3:C42 合同。');
}
const values = Array.from({ length: 39 }, (_, index) => Number(visibleCells[`C${index + 4}`]?.value));
if (!values.every(Number.isFinite)) {
  throw new Error('Shampoo Sales Model!C4:C42 包含非有限数值。');
}

const outputBytes = exportStandardXlsx({
  title: 'Shampoo Sales visible input only',
  sheets: ['Model'],
  activeSheet: 'Model',
  sheetCells: { Model: visibleCells },
});
mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, outputBytes);

const outputSha256 = createHash('sha256').update(outputBytes).digest('hex').toUpperCase();
process.stdout.write(`${JSON.stringify({
  sourcePath,
  sourceSha256,
  visibleInputRange: 'Model!B3:C42',
  observations: values.length,
  outputPath,
  outputSha256,
  byteLength: outputBytes.byteLength,
  oraclePrivatePayloadCopied: false,
}, null, 2)}\n`);
