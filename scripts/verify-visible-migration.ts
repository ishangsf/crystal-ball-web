import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspectVisibleWorkbook } from '../src/import/visibleMigration';
import { previewVisibleWorkbook, reopenVisibleFormulas } from '../src/import/migrationPreview';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

const root = process.argv[2] ?? 'C:/Program Files/Oracle/Crystal Ball/Examples';
const out = process.argv[3] ?? 'tmp/visible-migration';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const evidence = [
  { book: 'Cell Phone.xlsx', file: 'inputs-cell-phone', sha: '12488007a3c9b819f0d5c4f3f205796aa6e01b74f7f5a5766dda38cce6ec83bf' },
  { book: 'Sales Projection.xlsx', file: 'values-sales-projection-a', sha: 'b68c26e297e203101f8f5b2b6a170b8527727733cdf7612261b0d1b22e94a515' },
  { book: 'Sales Projection.xlsx', file: 'values-sales-projection-b', sha: '7b419e3d851df173dae7ff3336138cb6a6e9b4269ee2b488f1ddd5d697e9e9ad' },
];

// Use published input values only. Do not draw random numbers or infer any distributions.
function replay(entry: typeof evidence[number]) {
  const raw = readFileSync('artifacts/crystal-ball-public-trial-' + entry.file + '.json');
  assert.equal(hash(raw), entry.sha);
  const data = JSON.parse(raw.toString('utf8'));
  const { source, extraction: { table } } = data;
  const path = join(root, entry.book);
  const bytes = readFileSync(path);
  assert.equal(source.workbookSha256.toLowerCase(), hash(bytes));
  assert.equal(source.workbookReadOnly, true);
  assert.equal(source.sourceWorkbookSaved, false);
  assert.equal(source.sourceWorkbookVbaExecuted, false);
  assert.equal(source.privateOraclePayloadRead, false);
  assert.equal(data.status, 'completed');
  assert.equal(table.status, 'completed');
  assert.equal(data.execution.completedTrials, 1000);
  assert.equal(table.trials.length, 1000);
  const phone = entry.book === 'Cell Phone.xlsx';
  const inputs = phone ? ['D11', 'D12'] : Array.from({ length: 12 }, (_, i) => 'D' + (i + 4));
  const target = phone ? 'D15' : 'F15';
  const { workbook, model } = reopenVisibleFormulas(inspectVisibleWorkbook(bytes));
  assert.equal(model.objects.length, 0);
  const cells = workbook.sheetCells.Model;
  assert.ok(cells[target].formula);
  for (const key of inputs) assert.ok(!cells[key].formula && Number.isFinite(cells[key].value));
  assert.deepEqual(Object.keys(table.columns).sort(), [...inputs, target].map(k => 'Model!' + k).sort());
  let exact = 0;
  let maxAbsError = 0;
  for (const [i, row] of table.trials.entries()) {
    assert.equal(row.trialIndex, i);
    const values = { ...cells };
    for (const key of inputs) {
      const value = row['Model!' + key];
      assert.ok(Number.isFinite(value));
      values[key] = { ...cells[key], value };
    }
    const result = recalculateWorkbookCells({ ...workbook.sheetCells, Model: values }, {
      preserveValuesOnEvaluationError: false, definedNames: workbook.definedNames, requireSupportedBranches: true,
    });
    assert.equal(result.diagnostics.length, 0);
    const actual = result.sheetCells.Model[target].value;
    const expected = row['Model!' + target];
    assert.ok(typeof actual === 'number' && Number.isFinite(actual) && Number.isFinite(expected));
    if (Object.is(actual, expected)) exact++;
    maxAbsError = Math.max(maxAbsError, Math.abs(actual - expected));
  }
  assert.equal(hash(readFileSync(path)), hash(bytes));
  return { ...entry, inputs, target, trials: table.trials.length, exact, maxAbsError };
}

const inventory = ['', 'CB Predictor Examples'].flatMap(folder =>
  readdirSync(join(root, folder)).filter(file => /\.xlsx$/i.test(file)).sort().map(file => {
    const path = join(root, folder, file);
    const bytes = readFileSync(path);
    const sha256 = hash(bytes);
    const preview = previewVisibleWorkbook(inspectVisibleWorkbook(bytes));
    assert.equal(hash(readFileSync(path)), sha256);
    const base = { file, folder, sha256, unchanged: true, status: preview.status, sheets: preview.sheets,
      formulaCount: preview.formulaCount, errorCount: preview.errorCount };
    if (preview.status === 'blocked') return { ...base, blockers: preview.blockers.slice(0, 5),
      unsupported: preview.issues.filter(item => item.reason.startsWith('不支持函数')) };
    const differences = preview.formulas.filter(cell => cell.cacheStatus !== 'equal');
    return { ...base, differences, reopenedMatches: preview.reopenedMatches, cacheDifferences: preview.cacheDifferences,
      missingCaches: preview.missingCaches, numericCells: preview.numericInputs.reduce((sum, item) => sum + item.addresses.length, 0) };
  }));
const replays = evidence.map(replay);
const report = { inspected: inventory.length, blocked: inventory.filter(row => row.status === 'blocked').length,
  needsReview: inventory.filter(row => row.status === 'needs-review').length, replays, inventory };
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'inventory.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(report.inspected, report.blocked, report.needsReview, replays.map(row => row.exact));
assert.ok(replays.every(row => row.exact === row.trials));
assert.ok(inventory.some(row => row.file === 'Piston Displacement.xlsx' && row.status === 'blocked'
  && 'unsupported' in row && row.unsupported?.some(item => item.reason.includes('GETFORESTATFN'))));
