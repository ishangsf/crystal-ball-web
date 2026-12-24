import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { recognizeOracleCbWorkbook, extractForecastStatisticBindings } from '../src/import/oracleCbReader';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { advanceSimulation, applyForecastStatisticWritebacks, createSimulationRun, runSimulation, snapshotSimulation } from '../src/engine/simulation';
import { addOnlineStatistics } from '../src/engine/statistics';
import type { WorkbookModel } from '../src/types';

const EXAMPLES_DIR = 'C:/Program Files/Oracle/Crystal Ball/Examples';
const ORACLE_DIR = 'artifacts/examples-live-20261224/oracle';

type OracleEvidence = {
  header: [Array<string | null>, Array<string | null>, Array<string | null>];
  data: Array<Array<number | string | null>>;
  stats: Record<string, { mean: number; median: number; sd: number; n: number }>;
};

function withinOracleTolerance(actual: number, expected: number) {
  return Math.abs(actual - expected) <= 1e-9 + 1e-7 * Math.abs(expected);
}

function readOracleEvidence(file: string): OracleEvidence {
  return JSON.parse(readFileSync(`${ORACLE_DIR}/${file}`, 'utf8')) as OracleEvidence;
}

function buildWorkbookModelFromImported(
  id: string,
  name: string,
  imported: ReturnType<typeof importXlsxForCompatibilityValidation>,
  objects: WorkbookModel['objects'],
): WorkbookModel {
  return {
    id,
    name,
    file: `${id}.xlsx`,
    category: 'oracle-verification',
    description: name,
    sheets: imported.sheets,
    activeSheet: imported.activeSheet,
    cells: imported.sheetCells[imported.activeSheet] ?? {},
    sheetCells: imported.sheetCells,
    definedNames: imported.definedNames,
    calculation: imported.calculation,
    mergedRanges: imported.mergedRanges,
    objects,
  };
}

describe('B-03 ForecastCellRef 统计回写与 CB.GetForeStatFN 动态更新', () => {
  const portfolioPath = `${EXAMPLES_DIR}/Portfolio Revisited.xlsx`;
  const workforcePath = `${EXAMPLES_DIR}/Workforce with Queuing.xlsx`;
  const pistonPath = `${EXAMPLES_DIR}/Piston Displacement.xlsx`;
  const hasOfficialFixtures = existsSync(portfolioPath) && existsSync(workforcePath) && existsSync(pistonPath)
    && existsSync(`${ORACLE_DIR}/27.json`) && existsSync(`${ORACLE_DIR}/45.json`) && existsSync(`${ORACLE_DIR}/24.json`);

  it.skipIf(!hasOfficialFixtures)('Portfolio Revisited.xlsx 真实 1,000 次试验回放更新 C20/C21 并重算 C22 对齐官方 3395.323744', () => {
    const bytes = new Uint8Array(readFileSync(portfolioPath));
    const imported = importXlsxForCompatibilityValidation(bytes);
    const recognized = recognizeOracleCbWorkbook(bytes);

    for (const bindings of [imported.forecastStatisticBindings, recognized.forecastStatisticBindings]) {
      expect(bindings).toEqual(expect.arrayContaining([
        expect.objectContaining({ targetSheet: 'Model', targetAddress: 'C20', forecastSheet: 'Model', forecastAddress: 'C17', statisticIndex: 2, source: 'auto-extract' }),
        expect.objectContaining({ targetSheet: 'Model', targetAddress: 'C21', forecastSheet: 'Model', forecastAddress: 'C17', statisticIndex: 5, source: 'auto-extract' }),
      ]));
    }

    const workbook = buildWorkbookModelFromImported('portfolio-revisited', 'Portfolio Revisited', imported, [
      { id: 'a-c5', name: 'Money Market fund', kind: 'assumption', sheet: 'Model', address: 'C5' },
      { id: 'a-c6', name: 'Income fund', kind: 'assumption', sheet: 'Model', address: 'C6' },
      { id: 'a-c7', name: 'Growth and Income fund', kind: 'assumption', sheet: 'Model', address: 'C7' },
      { id: 'a-c8', name: 'Aggressive Growth fund', kind: 'assumption', sheet: 'Model', address: 'C8' },
      { id: 'f-c17', name: 'Total expected return', kind: 'forecast', sheet: 'Model', address: 'C17' },
      { id: 'f-c22', name: 'Mean minus stdev', kind: 'forecast', sheet: 'Model', address: 'C22' },
    ]);
    const model = buildRuntimeModel(workbook, workbook.cells);
    const originalC20 = model.sourceIdentity?.sheetCells.Model.C20.value;

    const oracle = readOracleEvidence('27.json');
    const trialRows = oracle.data.slice(3);
    expect(trialRows).toHaveLength(1000);
    const colIndex = (ref: string) => oracle.header[1].indexOf(ref);
    const idxC5 = colIndex('Model!C5');
    const idxC6 = colIndex('Model!C6');
    const idxC7 = colIndex('Model!C7');
    const idxC8 = colIndex('Model!C8');

    const run = createSimulationRun(model, trialRows.length, 999);
    for (let trial = 0; trial < trialRows.length; trial += 1) {
      const row = trialRows[trial]!;
      const sampled = {
        'a-c5': Number(row[idxC5]),
        'a-c6': Number(row[idxC6]),
        'a-c7': Number(row[idxC7]),
        'a-c8': Number(row[idxC8]),
      };
      const evaluated = run.model.evaluate(sampled);
      for (const forecast of run.model.forecasts) {
        run.forecastValues[forecast.id].push(evaluated[forecast.id]);
        addOnlineStatistics(run.forecastStatistics[forecast.id], evaluated[forecast.id]);
      }
      run.successfulTrialIndexes.push(trial);
      run.completedTrials += 1;
    }

    applyForecastStatisticWritebacks(run);
    const result = snapshotSimulation(run);

    const expectedC17 = oracle.stats['Model!C17'];
    const expectedC22 = oracle.stats['Model!C22'];
    expect(withinOracleTolerance(result.forecasts['f-c17'].statistics.mean, expectedC17.mean)).toBe(true);
    expect(withinOracleTolerance(result.forecasts['f-c17'].statistics.standardDeviation!, expectedC17.sd)).toBe(true);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity?.sheetCells.Model.C20.value), expectedC17.mean)).toBe(true);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity?.sheetCells.Model.C21.value), expectedC17.sd)).toBe(true);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity?.sheetCells.Model.C22.value), expectedC22.median)).toBe(true);
    expect(withinOracleTolerance(result.forecasts['f-c22'].statistics.mean, expectedC22.median)).toBe(true);
    expect(result.forecasts['f-c22'].statistics.standardDeviation).toBe(0);
    // Original RuntimeModel remains isolated and unmutated.
    expect(model.sourceIdentity?.sheetCells.Model.C20.value).toBe(originalC20);

    // End-to-end autonomous runSimulation also updates C22 from C17 dynamically.
    const autonomous = runSimulation(model, 200, 12345);
    const expectedDynamicC22 = autonomous.forecasts['f-c17'].statistics.mean - 0.5 * autonomous.forecasts['f-c17'].statistics.standardDeviation!;
    expect(withinOracleTolerance(autonomous.forecasts['f-c22'].statistics.mean, expectedDynamicC22)).toBe(true);
  });

  it.skipIf(!hasOfficialFixtures)('Workforce with Queuing.xlsx 精确识别 J9/J12/J13 绑定并按官方 H12/H13 回写重算 Summary!J14', () => {
    const bytes = new Uint8Array(readFileSync(workforcePath));
    const imported = importXlsxForCompatibilityValidation(bytes);

    expect(imported.forecastStatisticBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ targetSheet: 'Summary', targetAddress: 'J9', forecastSheet: 'Summary', statisticIndex: 1, source: 'auto-extract' }),
      expect.objectContaining({ targetSheet: 'Summary', targetAddress: 'J12', forecastSheet: 'Summary', forecastAddress: 'H12', statisticIndex: 2, source: 'auto-extract' }),
      expect.objectContaining({ targetSheet: 'Summary', targetAddress: 'J13', forecastSheet: 'Summary', forecastAddress: 'H13', statisticIndex: 2, source: 'auto-extract' }),
    ]));

    const workbook = buildWorkbookModelFromImported('workforce-queuing', 'Workforce with Queuing', imported, [
      { id: 'f-h10', name: 'Avg. Customer Wait', kind: 'forecast', sheet: 'Summary', address: 'H10' },
      { id: 'f-h12', name: 'Waits/Day > 5 min.', kind: 'forecast', sheet: 'Summary', address: 'H12' },
      { id: 'f-h13', name: 'Total Customers', kind: 'forecast', sheet: 'Summary', address: 'H13' },
      { id: 'f-j14', name: 'Overall Fraction > Threshold', kind: 'forecast', sheet: 'Summary', address: 'J14' },
    ]);
    const model = buildRuntimeModel(workbook, workbook.cells);
    const oracle = readOracleEvidence('45.json');
    const trialRows = oracle.data.slice(3);
    expect(trialRows).toHaveLength(1000);
    const idxH10 = oracle.header[1].indexOf('Summary!H10');
    const idxH12 = oracle.header[1].indexOf('Summary!H12');
    const idxH13 = oracle.header[1].indexOf('Summary!H13');

    const run = createSimulationRun(model, trialRows.length, 999);
    for (let trial = 0; trial < trialRows.length; trial += 1) {
      const row = trialRows[trial]!;
      const h10 = Number(row[idxH10]);
      const h12 = Number(row[idxH12]);
      const h13 = Number(row[idxH13]);
      for (const [id, value] of [['f-h10', h10], ['f-h12', h12], ['f-h13', h13], ['f-j14', 0]] as const) {
        run.forecastValues[id].push(value);
        addOnlineStatistics(run.forecastStatistics[id], value);
      }
      run.successfulTrialIndexes.push(trial);
      run.completedTrials += 1;
    }

    applyForecastStatisticWritebacks(run);
    const result = snapshotSimulation(run);
    const expectedJ14 = oracle.stats['Summary!J14'].mean;

    expect(run.model.sourceIdentity?.sheetCells.Summary.J9.value).toBe(1000);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity?.sheetCells.Summary.J12.value), oracle.stats['Summary!H12'].mean)).toBe(true);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity?.sheetCells.Summary.J13.value), oracle.stats['Summary!H13'].mean)).toBe(true);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity?.sheetCells.Summary.J14.value), expectedJ14)).toBe(true);
    expect(withinOracleTolerance(result.forecasts['f-j14'].statistics.mean, expectedJ14)).toBe(true);
  });

  it.skipIf(!hasOfficialFixtures)('Piston Displacement.xlsx 真实 1,000 次回放更新显式 E25/H34 与自动提取 D32/D33', () => {
    const bytes = new Uint8Array(readFileSync(pistonPath));
    const imported = importXlsxForCompatibilityValidation(bytes);

    expect(imported.forecastStatisticBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ targetSheet: 'Model', targetAddress: 'E25', forecastSheet: 'Model', forecastAddress: 'D25', statisticIndex: 5, source: 'formula' }),
      expect.objectContaining({ targetSheet: 'Model', targetAddress: 'H34', forecastSheet: 'Model', forecastAddress: 'D25', statisticIndex: 3, source: 'formula' }),
      expect.objectContaining({ targetSheet: 'Model', targetAddress: 'D32', forecastSheet: 'Model', forecastAddress: 'D25', statisticIndex: 2, source: 'auto-extract' }),
      expect.objectContaining({ targetSheet: 'Model', targetAddress: 'D33', forecastSheet: 'Model', forecastAddress: 'D25', statisticIndex: 5, source: 'auto-extract' }),
    ]));

    const workbook = buildWorkbookModelFromImported('piston-displacement', 'Piston Displacement', imported, [
      { id: 'a-d20', name: 'Crank Length', kind: 'assumption', sheet: 'Model', address: 'D20' },
      { id: 'a-d21', name: 'Connecting Rod Length', kind: 'assumption', sheet: 'Model', address: 'D21' },
      { id: 'a-d22', name: 'Piston Height', kind: 'assumption', sheet: 'Model', address: 'D22' },
      { id: 'f-d25', name: 'Piston Displacement', kind: 'forecast', sheet: 'Model', address: 'D25' },
    ]);
    const model = buildRuntimeModel(workbook, workbook.cells);
    const oracle = readOracleEvidence('24.json');
    const trialRows = oracle.data.slice(3);
    expect(trialRows).toHaveLength(1000);
    const idxD20 = oracle.header[1].indexOf('Model!D20');
    const idxD21 = oracle.header[1].indexOf('Model!D21');
    const idxD22 = oracle.header[1].indexOf('Model!D22');

    const run = createSimulationRun(model, trialRows.length, 999);
    for (let trial = 0; trial < trialRows.length; trial += 1) {
      const row = trialRows[trial]!;
      const evaluated = run.model.evaluate({
        'a-d20': Number(row[idxD20]),
        'a-d21': Number(row[idxD21]),
        'a-d22': Number(row[idxD22]),
      });
      run.forecastValues['f-d25'].push(evaluated['f-d25']);
      addOnlineStatistics(run.forecastStatistics['f-d25'], evaluated['f-d25']);
      run.successfulTrialIndexes.push(trial);
      run.completedTrials += 1;
    }

    applyForecastStatisticWritebacks(run);
    const expectedD25 = oracle.stats['Model!D25'];
    const sheet = run.model.sourceIdentity!.sheetCells.Model;

    expect(withinOracleTolerance(Number(sheet.E25.value), expectedD25.sd)).toBe(true);
    expect(withinOracleTolerance(Number(sheet.H34.value), expectedD25.median)).toBe(true);
    expect(withinOracleTolerance(Number(sheet.D32.value), expectedD25.mean)).toBe(true);
    expect(withinOracleTolerance(Number(sheet.D33.value), expectedD25.sd)).toBe(true);
    expect(withinOracleTolerance(Number(sheet.J36.value), expectedD25.median - 5 * expectedD25.sd)).toBe(true);
  });

  it('防误匹配：普通工作簿中的 Mean / Standard Deviation / Number of Units 输入参数表不会被误判为统计回写目标', () => {
    const sheetCells = {
      Inputs: {
        A1: { value: 'Mean' },
        B1: { value: 100 },
        A2: { value: 'Standard Deviation' },
        B2: { value: 15 },
        A3: { value: 'Number of Units' },
        B3: { value: 250 },
        A4: { value: 'Total Revenue' },
        B4: { value: 25000, formula: '=B1*B3' },
      },
    };
    expect(extractForecastStatisticBindings(sheetCells, [])).toEqual([]);
  });

  it('依赖图精确追踪绝对引用、跨表多跳公式链与 CB.GetRunPrefsFN，不误匹配 C2 与 C20', () => {
    const workbook: WorkbookModel = {
      id: 'multi-hop-writeback',
      name: 'Multi-hop Writeback',
      file: 'multi-hop.xlsx',
      category: 'test',
      description: 'Tests transitive dependency graph and runPreferences in writeback',
      sheets: ['Model', 'Report'],
      activeSheet: 'Model',
      cells: {},
      sheetCells: {
        Model: {
          A1: { value: 10 },
          C2: { value: 99, formula: '=A1+5' },
          C10: { value: 10, formula: '=A1*2' },
          B20: { value: 'Mean' },
          C20: { value: 0 },
          D20: { value: 0, formula: '=$C$20+1' },
          E20: { value: 0, formula: '=CB.GetRunPrefsFN(1)+$C$20*0' },
        },
        Report: {
          B2: { value: 0, formula: '=Model!$D$20*10' },
          B3: { value: 0, formula: '=IFERROR(CB.GetForeStatFN(Model!C10,2),0)' },
        },
      },
      definedNames: [
        { name: 'CB_11111111111111111111111111111111', formula: 'Model!$C$10', hidden: true },
        { name: 'CBCR_22222222222222222222222222222222', formula: 'Model!$C$20', hidden: true },
      ],
      objects: [
        { id: 'a1', name: 'Input', kind: 'assumption', sheet: 'Model', address: 'A1' },
        { id: 'f-c2', name: 'Unrelated C2', kind: 'forecast', sheet: 'Model', address: 'C2' },
        { id: 'f-c10', name: 'Source C10', kind: 'forecast', sheet: 'Model', address: 'C10' },
        { id: 'f-b2', name: 'Downstream B2', kind: 'forecast', sheet: 'Report', address: 'B2' },
        { id: 'f-b3', name: 'Explicit Stat B3', kind: 'forecast', sheet: 'Report', address: 'B3' },
      ],
    };

    const model = buildRuntimeModel(workbook, workbook.sheetCells!.Model, {
      a1: { type: 'uniform', minimum: 10, maximum: 20 },
    });
    const run = createSimulationRun(model, 40, 777);
    const result = runSimulation(model, 40, 777);
    const meanC10 = result.forecasts['f-c10'].statistics.mean;

    // Multi-hop downstream forecast Report!B2 = (Model!$C$20 + 1) * 10.
    expect(withinOracleTolerance(result.forecasts['f-b2'].statistics.mean, (meanC10 + 1) * 10)).toBe(true);
    // Explicit CB.GetForeStatFN cell preserves per-trial progression and updates its post-run cell value.
    expect(result.forecasts['f-b3'].values[0]).toBe(0);
    expect(result.forecasts['f-b3'].values[1]).toBeCloseTo(result.forecasts['f-c10'].values[0], 10);
    // Drive run directly to inspect post-run sheetCells on Report!B3 and Model!E20 (CB.GetRunPrefsFN(1)=40).
    for (let index = 0; index < result.forecasts['f-c10'].values.length; index += 1) {
      run.forecastValues['f-c10'].push(result.forecasts['f-c10'].values[index]!);
      addOnlineStatistics(run.forecastStatistics['f-c10'], result.forecasts['f-c10'].values[index]!);
    }
    applyForecastStatisticWritebacks(run);
    expect(withinOracleTolerance(Number(run.model.sourceIdentity!.sheetCells.Report.B3.value), meanC10)).toBe(true);
    expect(Number(run.model.sourceIdentity!.sheetCells.Model.E20.value)).toBe(40);
    // Unrelated C2 was NOT falsely flattened into a constant by C20 writeback.
    expect(result.forecasts['f-c2'].statistics.standardDeviation!).toBeGreaterThan(0);

    // Batched advanceSimulation produces identical final writeback once requestedTrials is reached,
    // while not prematurely finalizing writeback mid-run.
    const batchedRun = createSimulationRun(model, 40, 777);
    advanceSimulation(batchedRun, 15);
    expect(batchedRun.completedTrials).toBe(15);
    expect(Number(batchedRun.model.sourceIdentity!.sheetCells.Model.C20.value)).toBe(0);
    advanceSimulation(batchedRun, 25);
    const batchedResult = snapshotSimulation(batchedRun);
    expect(withinOracleTolerance(batchedResult.forecasts['f-b2'].statistics.mean, (meanC10 + 1) * 10)).toBe(true);
    expect(Number(batchedRun.model.sourceIdentity!.sheetCells.Model.E20.value)).toBe(40);
  });
});
