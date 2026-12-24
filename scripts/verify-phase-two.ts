import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyzeRiskGrid } from '../src/engine/riskGrid';
import { analyzeScenario } from '../src/engine/scenarios';
import { spearmanRankCorrelation } from '../src/engine/statistics';
import { forecastTimeSeries } from '../src/engine/timeSeries';
import { inspectVisibleWorkbook } from '../src/import/visibleMigration';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { extractNumericRange } from '../src/model/rangeData';

const root = process.env.CBW_EXAMPLES_ROOT ?? 'C:/Program Files/Oracle/Crystal Ball/Examples';
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const artifact = (name: string) => readFileSync(join('artifacts', name + '.json'));
const read = (name: string) => JSON.parse(artifact(name).toString('utf8').replace(/^\uFEFF/, ''));
const save = (name: string, obj: unknown) => writeFileSync('artifacts/phase2-20261215/' + name + '.json', JSON.stringify(obj, null, 2) + '\n');

const risk = await analyzeRiskGrid({
  definition: { id: 'ab', name: '损失', variables: [{ id: 'choice', name: 'A=0 B=1', values: [0, 1] }], targetForecastId: 'loss' },
  trials: 20000, seed: 999, reviewSeed: 20261215, objective: 'mean', direction: 'minimize',
  minimumAttainment: 0, events: [{ forecastId: 'loss', operator: '<=', threshold: 0.35 }],
}, ({ choice }) => ({
  id: 'loss-' + choice, name: choice ? 'B=0.30' : 'A=X²',
  assumptions: [{ id: 'x', address: 'A1', name: 'X', distribution: { type: 'uniform', minimum: 0, maximum: 1 } }],
  forecasts: [{ id: 'loss', address: 'A2', name: '损失' }],
  evaluate: ({ x }) => ({ loss: choice ? 0.3 : x ** 2 }),
}));
assert.equal(risk?.recommendation, 1);
save('risk', risk);

const migration = ['Cell Phone', 'Multi-Zone Reserves', 'Workforce with Queuing'].map(name => {
  const file = join(root, name + '.xlsx');
  const bytes = readFileSync(file);
  const { source, blockers, errorCount } = inspectVisibleWorkbook(bytes);
  assert.equal(hash(readFileSync(file)), hash(bytes));
  return { name, sha256: hash(bytes), unchanged: true, sheets: source.sheets, warnings: source.warnings,
    formulaCount: Object.values(source.sheetCells).flatMap(cells => Object.values(cells)).filter(c => c.formula).length,
    errorCount, blockers, status: blockers.length ? 'blocked' : 'needs-review' };
});
save('migration', migration);

const frozen = read('sales-projection-public-trial-input-evidence');
const book = readFileSync(join(root, 'Sales Projection.xlsx'));
assert.equal(hash(book), frozen.sources.workbookSha256);
const cells = importXlsxForCompatibilityValidation(book).sheetCells.Model;
const columns: string[] = frozen.request.assumptionReferences;
const target = 'Model!F15';
type Trial = Record<string, number>;
const runs = ['a', 'b'].map((suffix, i) => {
  const name = 'crystal-ball-public-trial-values-sales-projection-' + suffix;
  const data = read(name);
  assert.equal(hash(artifact(name)), (i ? frozen.sources.repeat : frozen.sources.baseline).sha256);
  assert.equal(data.source.workbookSha256, hash(book));
  for (const key of ['seed', 'trials', 'samplingMethod', 'useSameRandomNumbers', 'percentileDirection']) {
    assert.equal(data.runConfiguration[key], frozen.request[key]);
  }
  const trials: Trial[] = data.extraction.table.trials;
  assert.equal(trials.length, 1000);
  const exact = trials.filter((row, index) => {
    assert.equal(row.trialIndex, index);
    let value = Number(cells.C4.value);
    for (let n = 4; n <= 15; n++) {
      assert.equal(cells['F' + n].formula, '=C' + n + '+C' + n + '*D' + n);
      if (n > 4) assert.equal(cells['C' + n].formula, '=F' + (n - 1));
      value += value * row['Model!D' + n];
    }
    return Object.is(value, row[target]);
  }).length;
  assert.equal(exact, 1000);
  return { name, sha256: hash(artifact(name)), exact, trials };
});
assert.deepEqual(runs[0].trials, runs[1].trials);
const rows = runs[0].trials;
const sample = (ref: string) => rows.map(row => row[ref]);
function ranks(data: number[]) {
  const sorted = [...data].sort((a, b) => a - b);
  return data.map(v => (sorted.indexOf(v) + sorted.lastIndexOf(v) + 2) / 2);
}
const ranked = Object.fromEntries([...columns, target].map(ref => [ref, ranks(sample(ref)).map(v => v - 500.5)]));
const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const correlations = columns.flatMap((a, i) => [...columns.slice(i + 1), target].map(b => {
  const x = ranked[a], y = ranked[b];
  const reference = dot(x, y) / Math.sqrt(dot(x, x) * dot(y, y));
  const product = spearmanRankCorrelation(sample(a), sample(b));
  assert.ok(Math.abs(product - reference) < 1e-12);
  return { a, b, reference, product };
}));
const replay = read('sales-projection-oracle-external-sequence-replay.cbw').results.simulation;
const forecastId = 'sales-projection-forecast-Model-F15';
assert.deepEqual(replay.forecasts[forecastId].values, sample(target));
const scenario = analyzeScenario(replay, { id: 'growth', name: '首季增长', targetForecastId: forecastId, conditions: [
  { seriesId: 'sales-projection-assumption-Model-D4', operator: 'greater-than-or-equal', value: 0.03 },
] });
const expected = rows.filter(row => row['Model!D4'] >= 0.03);
assert.deepEqual(scenario.matchingTrialIndexes, expected.map(row => row.trialIndex));
assert.deepEqual(scenario.forecast.values, expected.map(row => row[target]));
save('sales', { scope: 'Archived public A/B replay only. Observed ranks are not configured coefficients.',
  workbookSha256: hash(book), request: frozen.request, runs: runs.map(r => ({ name: r.name, sha256: r.sha256, exact: r.exact })),
  matchedIndexes: scenario.matchingTrialIndexes, correlations, configuredCorrelations: null, rngContract: null, autonomousParity: false });

const oracle = read('ana-005-shampoo-oracle-ui-auto-evidence');
const shampoo = readFileSync(join(root, 'CB Predictor Examples', 'Shampoo Sales.xlsx'));
assert.equal(hash(shampoo), oracle.source.sha256);
const values = extractNumericRange(importXlsxForCompatibilityValidation(shampoo).sheetCells, 'Model!C4:C42')!;
assert.equal(values.length, oracle.source.observations);
const forecasts = (['holt', 'auto'] as const).map(method => {
  const run = () => forecastTimeSeries({ id: 'shampoo', name: 'Unit Sales', method, horizon: oracle.wizardConfiguration.horizon,
    confidenceLevel: 0.95, values, ...(method === 'holt' ? { holtParameters: oracle.oracleResult.bestMethod.parameters } : {}) });
  const first = run();
  assert.deepEqual(first.forecasts, run().forecasts);
  assert.equal(first.forecasts.length, oracle.oracleResult.forecasts.length);
  const errors = (['value', 'lower', 'upper'] as const).map(key => {
    const difference = first.forecasts.map((row, i) => Math.abs(row[key] - oracle.oracleResult.forecasts[i][key]));
    assert.ok(difference.every(Number.isFinite));
    return { key, exact: difference.filter(v => v === 0).length, maximumAbsolute: Math.max(...difference) };
  });
  return { method, selected: first.selectedMethod, periods: first.forecasts.length, deterministic: true, errors,
    rmseDifference: Math.abs(first.metrics.rmse - oracle.oracleResult.bestMethod.rmse) };
});
save('predictor', { sha256: hash(shampoo), archivedReference: hash(artifact('ana-005-shampoo-oracle-ui-auto-evidence')), forecasts });
console.log('A/B', runs.map(r => r.exact), 'scenario', expected.length, 'rank pairs', correlations.length, 'predictor', JSON.stringify(forecasts));

const matrix = readFileSync('docs/FUNCTION_MATRIX.md', 'utf8').split(/\r?\n/).filter(line => line.startsWith('| `EX-'));
const records = [
  ['CELL-PHONE', 'crystal-ball-cell-phone-graphical-reference-a', 'crystal-ball-cell-phone-graphical-reference-b', 'cell-phone-oracle-sequence-renderer-conformance', 'cell-phone-input-contract-investigation'],
  ['SALES-PROJECTION', runs[0].name, runs[1].name, 'sales-projection-oracle-sequence-renderer-conformance', 'sales-projection-public-trial-input-evidence', 'sales-projection-product-comparison'],
  ['ROI', 'roi-public-trial-values-raw-a', 'roi-public-trial-values-raw-b', 'roi-irr-oracle-sequence-renderer-conformance', 'roi-irr-numeric-parity-analysis'],
  ['INVENTORY', 'inventory-public-trial-values-raw-a', 'inventory-public-trial-values-raw-b', 'inventory-weeks-oracle-sequence-renderer-conformance', 'inventory-product-comparison'],
  ['LOAN-PROCESS', 'crystal-ball-public-trial-values-loan-process-a', 'crystal-ball-public-trial-values-loan-process-b', 'loan-process-oracle-sequence-renderer-conformance', 'loan-process-public-trial-input-evidence'],
  ['CRITICAL-PATH', 'critical-path-public-trial-values-raw-a', 'critical-path-public-trial-values-raw-b', 'critical-path-start-fs-oracle-sequence-renderer-conformance', 'critical-path-product-comparison'],
  ['TOXIC-WASTE', 'toxic-waste-2d-input-contract', 'ana-003-toxic-waste-oracle-scenario-evidence'],
  ['PREDICTOR-BAKERY', 'ana-005-bakery-operations-oracle-ui-auto-comparison', 'ana-005-bakery-fixed-parameter-replay'],
  ['PREDICTOR-SHAMPOO', 'ana-005-shampoo-oracle-ui-auto-evidence', 'ana-005-shampoo-oracle-ui-auto-repeat-evidence', 'ana-005-shampoo-oracle-ui-auto-comparison'],
  ['PREDICTOR-TOLEDO', 'predictor-examples-input-contract'],
  ['FUTURA', 'futura-optquest-public-api-blocker', 'futura-optquest-visible-formula-container-audit'],
];
const evidence = records.map(([prefix, ...names]) => {
  const row = matrix.find(line => line.startsWith('| `EX-' + prefix + '-'));
  assert.ok(row, prefix);
  const fields = row.split('|').map(x => x.trim());
  const sources = names.map(name => ({ file: '../' + name + '.json', sha256: hash(artifact(name)) }));
  return { id: fields[1].replaceAll('`', ''), status: fields[9], outstanding: fields[7], sources, fullParity: false };
});
assert.equal(new Set(evidence.map(x => x.id)).size, 11);
save('evidence-index', { scope: 'Historical references only. Source hashes do not certify equivalence.', evidence });
