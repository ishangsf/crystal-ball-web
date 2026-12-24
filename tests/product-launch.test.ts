import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { recalculateCells, recalculateWorkbookCells } from '../src/model/formulaEngine';
import { CbRandNum } from '../src/engine/random';

const evidence = 'artifacts/examples-live-20261224/oracle/29.json';
const parameters = 'artifacts/examples-live-20261224/oracle/29-parameters.json';
const examples = process.env.CRYSTAL_BALL_EXAMPLES ?? 'C:/Program Files/Oracle/Crystal Ball/Examples';
const source = join(examples, 'Product Launch.xlsm');
const near = (actual: unknown, expected: unknown) => typeof actual === 'number' && typeof expected === 'number'
  ? Math.abs(actual - expected) <= 1e-9 + 1e-7 * Math.abs(expected) : actual === expected;

it.skipIf(!existsSync(evidence) || !existsSync(parameters))('reproduces 15,000 recorded Decision Tree triangular draws in worksheet order', () => {
  const oracle = JSON.parse(readFileSync(evidence, 'utf8'));
  const params = JSON.parse(readFileSync(parameters, 'utf8')).refs;
  const refs: string[] = oracle.header[1];
  const addresses = [37, 38, 39, 40, 46].flatMap(row => ['F', 'J', 'N'].map(col => col + row));
  const inputs = Object.fromEntries(addresses.map(address => {
    const quantiles = params['Decision Tree!' + address][3];
    // All 15 assumptions on this sheet are symmetric triangles.
    return [address, { value: 0, formula: `=CB.Triangular(${quantiles[0]},${quantiles[50]},${quantiles[100]})` }];
  }));
  const seed = oracle.prefs.find(([index]: number[]) => index === 31)[1];
  // SimGroup.GroupSeed adds the group offset. Decision Tree is the third sheet.
  const random = new CbRandNum(seed + 3);
  let matches = 0;
  for (const row of oracle.data.slice(oracle.header.length)) {
    const result = recalculateCells(inputs, { crystalBall: { nextProbability: () => random.next() } });
    for (const address of addresses) {
      if (near(result.cells[address].value, row[refs.indexOf('Decision Tree!' + address)])) matches++;
    }
  }
  expect(matches).toBe(15_000);
});

it.skipIf(!existsSync(source) || !existsSync(evidence))('Product Launch matches all nominal formulas and returns three finite forecasts for every captured trial', () => {
  const oracle = JSON.parse(readFileSync(evidence, 'utf8'));
  const book = importXlsxForCompatibilityValidation(readFileSync(source));
  const recalculate = (random?: CbRandNum) => recalculateWorkbookCells(book.sheetCells, {
    definedNames: book.definedNames, preserveValuesOnEvaluationError: false,
    crystalBall: random && { nextProbability: () => random.next() },
  });
  const nominal = recalculate();
  expect(nominal.diagnostics).toEqual([]);
  let count = 0;
  for (const [name, cells] of Object.entries(book.sheetCells)) {
    const sheet = oracle.sheets[name];
    for (const [address, cell] of Object.entries(cells)) {
      if (!cell.formula?.startsWith('=')) continue;
      const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(address)!;
      const column = [...letters].reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0);
      const expected = sheet.values[Number(row) - sheet.row][column - sheet.col];
      const actual = nominal.sheetCells[name][address].value;
      expect(near(actual, expected), `${name}!${address} expected ${expected}, got ${actual}`).toBe(true);
      count++;
    }
  }
  expect(count).toBe(618);
  const refs: string[] = oracle.header[1];
  const inputs = refs.flatMap((ref, index) => {
    if (!ref || oracle.stats[ref]) return [];
    const [sheet, address] = ref.split('!');
    const cell = book.sheetCells[sheet][address];
    expect(cell.formula).toBeFalsy();
    return [{ cell, index }];
  });
  expect(inputs).toHaveLength(46);
  const outputs = Object.keys(oracle.stats).map(ref => {
    const [sheet, address] = ref.split('!');
    expect(near(nominal.sheetCells[sheet][address].value, oracle.stats[ref].base)).toBe(true);
    return { sheet, address, index: refs.indexOf(ref), valid: 0, matched: 0 };
  });
  expect(outputs).toHaveLength(3);
  const seed = oracle.prefs.find(([index]: number[]) => index === 31)[1];
  const random = new CbRandNum(seed);
  const rows: number[][] = oracle.data.slice(oracle.header.length);
  expect(rows).toHaveLength(1000);
  const total = refs.indexOf('Discounted Cashflow!J12');
  const tenYear = refs.indexOf('Discounted Cashflow!K12');
  const expanded = refs.indexOf('Decision Tree!B23');
  for (const row of rows) {
    for (const { cell, index } of inputs) cell.value = row[index];
    const trial = recalculate(random);
    if (trial.diagnostics.length) throw new Error(JSON.stringify(trial.diagnostics[0]));
    // C43 is a hidden stochastic input shared by both NPVs. Eliminate its
    // contribution in a linear contrast, without feeding either output back.
    const cash = trial.sheetCells['Discounted Cashflow'];
    let factor = 1;
    let exposure = 0;
    let firstTen = 0;
    for (let year = 1; year <= Math.min(25, Number(cash.H16.value)); year++) {
      if (year > 1) factor *= year <= 15 ? 0.95 : 0.9;
      exposure += factor / (1 + Number(cash.C9.value)) ** (year - 1);
      if (year <= 10) firstTen = exposure;
    }
    const ratio = exposure / firstTen;
    expect(near(Number(cash.J12.value) - ratio * Number(cash.K12.value),
      row[total] - ratio * row[tenYear]), `NPV contrast at trial ${row[0]}`).toBe(true);
    const tree = trial.sheetCells['Decision Tree'];
    const costs = [tree.T38.value, tree.T39.value, tree.T40.value];
    expect([...costs, row[total]].some(value => near(value, row[expanded]))).toBe(true);
    expect([...costs, cash.J12.value].some(value => near(value, tree.B23.value))).toBe(true);
    for (const output of outputs) {
      const value = trial.sheetCells[output.sheet][output.address].value;
      if (Number.isFinite(value)) output.valid++;
      if (near(value, row[output.index])) output.matched++;
    }
  }
  console.info('Product Launch trial comparison', outputs);
  expect(outputs.map(item => item.valid)).toEqual([1000, 1000, 1000]);
}, 120_000);
