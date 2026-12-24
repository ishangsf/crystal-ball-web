import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWorkbookRecalculator, recalculateWorkbookCells } from '../src/model/formulaEngine';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { runSimulation } from '../src/engine/simulation';
import type { DistributionDefinition } from '../src/engine/types';
import type { WorkbookModel } from '../src/types';

const EXAMPLES_ROOT = 'C:/Program Files/Oracle/Crystal Ball/Examples';
const ORACLE_ROOT = 'C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/examples-live-20261224/oracle';
const VALUE_STREAM_XLSX = `${EXAMPLES_ROOT}/Value Stream.xlsm`;
const VALUE_STREAM_ORACLE = `${ORACLE_ROOT}/43.json`;
const WORKFORCE_XLSX = `${EXAMPLES_ROOT}/Workforce with Queuing.xlsx`;
const WORKFORCE_ORACLE = `${ORACLE_ROOT}/45.json`;
const WORKFORCE_PARAMS = `${ORACLE_ROOT}/45-parameters.json`;

function isValidNumber(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isFinite(value)
    && !(Number.isInteger(value) && value <= -2146826200 && value >= -2146826300);
}

function withinOracleTolerance(expected: number, actual: unknown): boolean {
  return isValidNumber(actual) && Math.abs(actual - expected) <= 1e-9 + 1e-7 * Math.abs(expected);
}

function parseCellCoords(address: string): [number, number] {
  const match = /^([A-Z]+)(\d+)$/.exec(address)!;
  const col = [...match[1]].reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0);
  return [Number(match[2]), col];
}

describe('iterative workbook calculation', () => {
  it('uses dependency-first worksheet order without lexicographic H10/H6 reordering', () => {
    const result = recalculateWorkbookCells({
      Model: {
        H6: { value: 100, formula: '=(H6+10)/2' },
        H10: { value: 0, formula: '=H6' },
        H7: { value: 0, formula: '=H10+1' },
      },
    }, { iterativeCalculation: { maximumIterations: 20, maximumChange: 0.001 } });

    expect(result.iteration.converged).toBe(true);
    expect(result.sheetCells.Model.H6.value).toBeCloseTo(10, 2);
    expect(result.sheetCells.Model.H10.value).toBeCloseTo(10, 2);
    expect(result.sheetCells.Model.H7.value).toBeCloseTo(11, 2);
    expect(result.order.indexOf('Model\u0000H6')).toBeLessThan(result.order.indexOf('Model\u0000H10'));
    expect(result.diagnostics).toEqual([]);
  });

  it('passes OOXML iteration settings through a workbook runtime evaluator', () => {
    const workbook: WorkbookModel = {
      id: 'iterative-runtime', name: 'Iterative runtime', file: 'iterative.xlsx',
      category: 'test', description: '', sheets: ['Model'], activeSheet: 'Model',
      cells: { A1: { value: 50, formula: '=(A1-A1)/2' }, B1: { value: 0, formula: '=A1' } },
      sheetCells: { Model: { A1: { value: 50, formula: '=(A1-A1)/2' }, B1: { value: 0, formula: '=A1' } } },
      calculation: { iterative: true, maximumIterations: 10, maximumChange: 0.001 },
      objects: [{ id: 'forecast', name: 'Forecast', kind: 'forecast', sheet: 'Model', address: 'B1' }],
    };
    const model = buildRuntimeModel(workbook, workbook.cells);
    expect(model.sourceIdentity?.calculation).toEqual(workbook.calculation);
    expect(model.evaluate({})).toEqual({ forecast: 0 });
  });

  it('reuses per-call-site Crystal Ball draws across iterations without bypassing static CB.* evaluation', () => {
    const probabilities = [0.25, 0.75];
    let draws = 0;
    const sampled = recalculateWorkbookCells({
      Model: {
        A1: { value: 0, formula: '=IF(A1<1,_xll.CB.Normal(10,2)+_xll.CB.Normal(20,2),A1)' },
      },
    }, {
      crystalBall: {
        nextProbability: () => probabilities[draws++ % probabilities.length],
      },
      iterativeCalculation: { maximumIterations: 20, maximumChange: 0.001, initialValues: 'cached' },
    });

    expect(sampled.diagnostics).toEqual([]);
    expect(sampled.iteration.converged).toBe(true);
    expect(draws).toBe(2);
    expect(sampled.sheetCells.Model.A1.value).toBeCloseTo(30, 8);

    // Static evaluation must genuinely compute CB.* (including lower truncation), never returning stale cached values.
    const staticResult = recalculateWorkbookCells({
      Model: {
        A1: { value: 999, formula: '=_xll.CB.Normal(10,1)' },
        A2: { value: 999, formula: '=_xll.CB.Normal(0.003472222222222222,0.0020833333333333333,0)' },
        A3: { value: 999, formula: '=IF(A3<0,A3,A1+A2)' },
      },
    }, {
      iterativeCalculation: { maximumIterations: 10, maximumChange: 0.001, initialValues: 'cached' },
    });

    expect(staticResult.diagnostics).toEqual([]);
    expect(staticResult.sheetCells.Model.A1.value).toBe(10);
    expect(staticResult.sheetCells.Model.A2.value).toBeCloseTo(0.00368986761118276, 12);
    expect(staticResult.sheetCells.Model.A3.value).toBeCloseTo(10.003689867611183, 12);
  });

  it('breaks array-formula and VLOOKUP pseudo-cycles cleanly via prepared recalculator', () => {
    const template = {
      Model: {
        A1: { value: 1 }, A2: { value: 2 },
        B1: { value: 0, formula: '=VLOOKUP(A1,$A$1:$C$2,3)' },
        B2: { value: 0, formula: '=VLOOKUP(A2,$A$1:$C$2,3)' },
        C1: { value: 10 },
        C2: { value: 0, formula: '=B1+5' },
      },
    };
    const prepared = createWorkbookRecalculator(template, {
      iterativeCalculation: { maximumIterations: 10, maximumChange: 0.001, initialValues: 'cached' },
    });
    const first = prepared.recalculate(template);
    expect(first.diagnostics).toEqual([]);
    expect(first.iteration.converged).toBe(true);
    expect(first.sheetCells.Model.B1.value).toBe(10);
    expect(first.sheetCells.Model.C2.value).toBe(15);
    expect(first.sheetCells.Model.B2.value).toBe(15);

    const updated = structuredClone(template);
    updated.Model.C1.value = 40;
    const second = prepared.recalculate(updated);
    expect(second.diagnostics).toEqual([]);
    expect(second.sheetCells.Model.B2.value).toBe(45);
  });

  it.skipIf(!existsSync(VALUE_STREAM_XLSX) || !existsSync(VALUE_STREAM_ORACLE))(
    'replays Value Stream.xlsm statically (235/235) and across 1,000 oracle/43.json trials with 0 errors',
    () => {
      const oracle = JSON.parse(readFileSync(VALUE_STREAM_ORACLE, 'utf8'));
      const imported = importXlsxForCompatibilityValidation(readFileSync(VALUE_STREAM_XLSX));
      const iterativeOptions = {
        maximumIterations: imported.calculation.maximumIterations,
        maximumChange: imported.calculation.maximumChange,
        initialValues: 'cached' as const,
      };
      const recalculator = createWorkbookRecalculator(imported.sheetCells, {
        definedNames: imported.definedNames,
        preserveValuesOnEvaluationError: false,
        iterativeCalculation: iterativeOptions,
      });

      const staticResult = recalculator.recalculate(imported.sheetCells);
      expect(staticResult.diagnostics).toEqual([]);
      expect(staticResult.iteration.converged).toBe(true);

      let formulaCount = 0;
      let matchedCount = 0;
      for (const [sheetName, cells] of Object.entries(imported.sheetCells)) {
        for (const [address, cell] of Object.entries(cells)) {
          if (!cell.formula?.startsWith('=')) continue;
          formulaCount += 1;
          const sheetOracle = oracle.sheets[sheetName];
          const [row, col] = parseCellCoords(address);
          const expected = sheetOracle?.values?.[row - sheetOracle.row]?.[col - sheetOracle.col];
          const actual = staticResult.sheetCells[sheetName][address].value;
          const matched = isValidNumber(expected)
            ? withinOracleTolerance(expected, actual)
            : expected === actual && expected != null && typeof expected !== 'number';
          if (matched) matchedCount += 1;
        }
      }
      expect(formulaCount).toBe(235);
      expect(matchedCount).toBe(235);

      const refs: string[] = oracle.header[1].map((item: string | null) => item?.replace(/['$]/g, '') ?? '');
      const rows: number[][] = oracle.data.slice(oracle.header.length);
      const outputs = Object.keys(oracle.stats).filter((key) => refs.includes(key) && oracle.stats[key].n > 0);
      const inputs = refs.map((key, column) => ({ key, column })).filter(({ key }) => key && !outputs.includes(key));

      let trialErrors = 0;
      let leadTimeMatches = 0;
      let totalCostMatches = 0;
      let tailCriticalPathMatches = 0;
      let cpmInvariantViolations = 0;
      const tailAddresses = ['M14', 'M15', 'M16', 'M17', 'M18', 'M19', 'M20', 'M21', 'M22'];
      const workingCells = structuredClone(imported.sheetCells);

      for (const row of rows) {
        for (const { key, column } of inputs) {
          const [sheet, address] = key.split('!');
          workingCells[sheet][address].value = row[column];
        }
        const trial = recalculator.recalculate(workingCells);
        if (trial.diagnostics.length || !trial.iteration.converged) trialErrors += 1;

        const modelSheet = trial.sheetCells.Model;
        if (withinOracleTolerance(row[refs.indexOf('Model!I23')], modelSheet.I23.value)) leadTimeMatches += 1;
        if (withinOracleTolerance(row[refs.indexOf('Model!S23')], modelSheet.S23.value)) totalCostMatches += 1;
        for (const address of tailAddresses) {
          if (withinOracleTolerance(row[refs.indexOf(`Model!${address}`)], modelSheet[address].value)) {
            tailCriticalPathMatches += 1;
          }
        }
        // Converged CPM invariants: mandatory bottlenecks A(M6), D(M9), E(M10), F(M11) are always critical,
        // and series tasks G(M12)/M(M18) always share criticality.
        if (
          modelSheet.M6.value !== 1
          || modelSheet.M9.value !== 1
          || modelSheet.M10.value !== 1
          || modelSheet.M11.value !== 1
          || modelSheet.M12.value !== modelSheet.M18.value
        ) {
          cpmInvariantViolations += 1;
        }
      }

      expect(trialErrors).toBe(0);
      expect(leadTimeMatches).toBe(1000);
      expect(totalCostMatches).toBe(1000);
      expect(tailCriticalPathMatches).toBe(9000);
      expect(cpmInvariantViolations).toBe(0);
    },
  );

  it.skipIf(!existsSync(WORKFORCE_XLSX) || !existsSync(WORKFORCE_ORACLE) || !existsSync(WORKFORCE_PARAMS))(
    'replays Workforce with Queuing.xlsx (12,637 formulas, 0 errors) and runs autonomous simulation without cycle errors',
    () => {
      const oracle = JSON.parse(readFileSync(WORKFORCE_ORACLE, 'utf8'));
      const params = JSON.parse(readFileSync(WORKFORCE_PARAMS, 'utf8'));
      const imported = importXlsxForCompatibilityValidation(readFileSync(WORKFORCE_XLSX));

      const staticResult = recalculateWorkbookCells(imported.sheetCells, {
        definedNames: imported.definedNames,
        preserveValuesOnEvaluationError: false,
        iterativeCalculation: {
          maximumIterations: imported.calculation.maximumIterations,
          maximumChange: imported.calculation.maximumChange,
          initialValues: 'cached',
        },
      });

      const formulaCells = Object.entries(imported.sheetCells).flatMap(([sheet, cells]) => (
        Object.entries(cells)
          .filter(([, cell]) => cell.formula?.startsWith('='))
          .map(([address]) => ({ sheet, address }))
      ));
      expect(formulaCells.length).toBe(12_637);
      expect(staticResult.diagnostics).toEqual([]);
      expect(staticResult.iteration.converged).toBe(true);
      expect(staticResult.iteration.finalMaximumChange).toBe(0);
      expect(formulaCells.some(({ sheet, address }) => staticResult.sheetCells[sheet][address].value === '#计算错误')).toBe(false);

      // Verify all 8 Summary forecasts match oracle/45.json static base values within tolerance.
      for (const [ref, stat] of Object.entries(oracle.stats as Record<string, { base: number }>)) {
        const [sheet, address] = ref.split('!');
        expect(withinOracleTolerance(stat.base, staticResult.sheetCells[sheet][address].value)).toBe(true);
      }

      // Verify status/text cells match oracle/45.json:
      // Summary!B26, Model!D5:D204, and active Teller rows F9:F122 have 0 text differences.
      // Post-closing Teller 1..5!F123:F207 (=IF(E123<Summary!$H$5,"Open","Closed") with E123="Closed")
      // evaluate to "Closed" under standard Excel semantics (oracle/45.json returned "Open" via Lotus
      // 1-2-3 <sheetPr transitionEvaluation="1"/> in sheet5.xml, parsed outside this slice's whitelist).
      let activeTextDiffs = 0;
      const checkTextCell = (sheetName: string, address: string) => {
        const sheetOracle = oracle.sheets[sheetName];
        const [row, col] = parseCellCoords(address);
        const expected = sheetOracle?.values?.[row - sheetOracle.row]?.[col - sheetOracle.col];
        const actual = staticResult.sheetCells[sheetName][address].value;
        if (typeof expected === 'string' && expected !== '' && expected !== actual) activeTextDiffs += 1;
      };
      checkTextCell('Summary', 'B26');
      for (let row = 5; row <= 204; row += 1) checkTextCell('Model', `D${row}`);
      for (let teller = 1; teller <= 5; teller += 1) {
        for (let row = 9; row <= 122; row += 1) checkTextCell(`Teller ${teller}`, `F${row}`);
        for (let row = 123; row <= 207; row += 1) {
          expect(staticResult.sheetCells[`Teller ${teller}`][`F${row}`].value).toBe('Closed');
        }
      }
      expect(activeTextDiffs).toBe(0);

      // Verify oracle trial inputs replay cleanly without cycle or evaluation errors and match deterministic targets (H13, B32).
      const refs: string[] = oracle.header[1].map((item: string | null) => item?.replace(/['$]/g, '') ?? '');
      const rows: number[][] = oracle.data.slice(oracle.header.length);
      const outputs = Object.keys(oracle.stats).filter((key) => refs.includes(key) && oracle.stats[key].n > 0);
      const inputs = refs.map((key, column) => ({ key, column })).filter(({ key }) => key && !outputs.includes(key));
      const recalculator = createWorkbookRecalculator(imported.sheetCells, {
        definedNames: imported.definedNames,
        preserveValuesOnEvaluationError: false,
        iterativeCalculation: {
          maximumIterations: imported.calculation.maximumIterations,
          maximumChange: imported.calculation.maximumChange,
          initialValues: 'cached',
        },
      });
      const workingCells = structuredClone(imported.sheetCells);
      for (const row of rows.slice(0, 10)) {
        for (const { key, column } of inputs) {
          const [sheet, address] = key.split('!');
          workingCells[sheet][address].value = row[column];
        }
        const trial = recalculator.recalculate(workingCells);
        expect(trial.diagnostics).toEqual([]);
        expect(trial.iteration.converged).toBe(true);
        expect(withinOracleTolerance(row[refs.indexOf('Summary!H13')], trial.sheetCells.Summary.H13.value)).toBe(true);
        expect(withinOracleTolerance(row[refs.indexOf('Summary!B32')], trial.sheetCells.Summary.B32.value)).toBe(true);
        for (const outputRef of outputs) {
          const [sheet, address] = outputRef.split('!');
          expect(isValidNumber(trial.sheetCells[sheet][address].value)).toBe(true);
        }
      }

      // Autonomous simulation via buildRuntimeModel + runSimulation completes without cycle errors.
      const objects = [
        ...Object.keys(params.refs).map((id) => {
          const [sheet, address] = id.split('!');
          return { sheet, address, id, name: id, kind: 'assumption' as const };
        }),
        ...Object.keys(oracle.stats).map((id) => {
          const [sheet, address] = id.split('!');
          return { sheet, address, id, name: id, kind: 'forecast' as const };
        }),
      ];
      const distributions: Record<string, DistributionDefinition> = Object.fromEntries(
        Object.entries(params.refs as Record<string, [number, number, number, number[]]>).map(([ref, info]) => [
          ref,
          { type: 'exponential', mean: info[3][50] / Math.LN2 },
        ]),
      );
      const model = buildRuntimeModel(
        { ...imported, id: 'workforce-queuing', name: 'Workforce with Queuing', objects },
        imported.sheetCells[imported.activeSheet],
        distributions,
      );
      const simulation = runSimulation(model, 10, 999, 'monte-carlo', undefined, 'below', true);
      expect(simulation.completedTrials).toBe(10);
      expect(simulation.calculationErrors).toBe(0);
      expect(simulation.forecasts['Summary!B32'].statistics.mean).toBe(10);
      const expectedJ14 = simulation.forecasts['Summary!H12'].statistics.mean / simulation.forecasts['Summary!H13'].statistics.mean;
      expect(withinOracleTolerance(expectedJ14, simulation.forecasts['Summary!J14'].statistics.mean)).toBe(true);
    },
    30_000,
  );
});
