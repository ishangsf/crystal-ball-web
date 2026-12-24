import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitDistributions } from '../src/engine/fitting';
import { addOnlineStatistics } from '../src/engine/statistics';
import {
  applyForecastStatisticWritebacks,
  createSimulationRun,
  snapshotSimulation,
} from '../src/engine/simulation';
import { forecastMultipleLinearRegression, forecastTimeSeries } from '../src/engine/timeSeries';
import { recognizeOracleCbWorkbook } from '../src/import/oracleCbReader';
import { previewVisibleWorkbook } from '../src/import/migrationPreview';
import { inspectVisibleWorkbook } from '../src/import/visibleMigration';
import { importXlsxForCompatibilityValidation } from '../src/io/standardXlsx';
import { createWorkbookRecalculator, recalculateWorkbookCells } from '../src/model/formulaEngine';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { CellValue, WorkbookModel } from '../src/types';

/**
 * B-09 — Full official-baseline regression suite against the read-only evidence pack
 * `artifacts/examples-live-20261224/` (46 files / 44 workbooks incl. 7 .xlsm / 40 simulated
 * cases / 149 forecast targets / 9 Predictor experiments / 5 distribution fits).
 *
 * The evidence pack is never written; every comparison recomputes with the current project
 * engine using the engineering tolerance |project − official| ≤ 1e-9 + 1e-7 × |official|.
 */

const ORACLE_ROOT = 'artifacts/examples-live-20261224';
const EXAMPLES_ROOT = 'C:/Program Files/Oracle/Crystal Ball/Examples';
const hasFixtures = existsSync(`${EXAMPLES_ROOT}/Critical Path.xlsx`)
  && existsSync(`${ORACLE_ROOT}/summary.json`) && existsSync(`${ORACLE_ROOT}/validation.json`);

type OracleSheet = { row: number; col: number; values: unknown[][] };
type OracleEvidence = {
  end?: string;
  sheets?: Record<string, OracleSheet>;
  header?: Array<Array<string | null>>;
  data?: Array<Array<number | string | null>>;
  stats?: Record<string, Record<string, number>>;
};
type StaticCaseTally = {
  id: number;
  file: string;
  formulas: number;
  matched: number;
  diagnostics: number;
  boolTypeDifferences: number;
  textDifferences: number;
  emptyOrTypeDifferences: number;
  numericDifferences: number;
};
type ReplayTargetTally = { ref: string; trials: number; matched: number };
type ReplayCaseTally = {
  id: number;
  file: string;
  trials: number;
  diagnostics: number;
  iterationFailures: number;
  targets: ReplayTargetTally[];
};

function readJson<T>(relativePath: string): T {
  return JSON.parse(readFileSync(`${ORACLE_ROOT}/${relativePath}`, 'utf8').replace(/^\uFEFF/, '')) as T;
}

function isValidOracleNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
    && !(Number.isInteger(value) && value <= -2146826200 && value >= -2146826300);
}

function withinOracleTolerance(actual: unknown, expected: number): boolean {
  return typeof actual === 'number' && Number.isFinite(actual)
    && Math.abs(actual - expected) <= 1e-9 + 1e-7 * Math.abs(expected);
}

function parseCellCoords(address: string): [number, number] {
  const match = /^([A-Z]+)(\d+)$/.exec(address);
  if (!match) throw new Error(`invalid cell address ${address}`);
  const column = [...match[1]!].reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0);
  return [Number(match[2]), column];
}

function oracleCellValue(sheet: OracleSheet | undefined, address: string): unknown {
  if (!sheet?.values) return undefined;
  const [row, column] = parseCellCoords(address);
  return sheet.values[row - sheet.row]?.[column - sheet.col];
}

function singleTargetTolerance(actual: unknown, expected: unknown): boolean {
  if (isValidOracleNumber(expected)) return withinOracleTolerance(actual, expected);
  return expected === actual && expected != null && typeof expected !== 'number';
}

function validationReports(): Array<{ relativePath: string }> {
  return readJson<{ reports: Array<{ relativePath: string }> }>('validation.json').reports;
}

function oracleHeaderRefs(oracle: OracleEvidence): string[] {
  return (oracle.header?.[1] ?? []).map((item) => item?.replace(/['$]/g, '') ?? '');
}

/**
 * Replay evidence fixture. For cases 23 / 37 / 44 the official export needed reconstructed
 * input cells (documented in the baseline README: `oracle/i-extra.json`).
 */
function oracleReplayEvidence(id: number): OracleEvidence | undefined {
  const basePath = `${ORACLE_ROOT}/oracle/${id}.json`;
  if (!existsSync(basePath)) return undefined;
  const base = readJson<OracleEvidence>(`oracle/${id}.json`);
  const extraPath = `${ORACLE_ROOT}/oracle/${id}-extra.json`;
  if (base.end && existsSync(extraPath)) return readJson<OracleEvidence>(`oracle/${id}-extra.json`);
  return base;
}

/** Deterministic supplementation documented by the baseline `supplement.mts` for cases 23 / 44. */
function applyDocumentedSupplement(id: number, sheetCells: Record<string, Record<string, { value?: CellValue; formula?: string }>>) {
  if (id === 23) {
    const sheet = sheetCells.Model!;
    const samples = [0.03, 0.05, 0.07, 0.11];
    const costs = [22000, 28000, 24000, 26000];
    for (let row = 5; row <= 8; row += 1) {
      sheet[`B${row}`] = { value: samples[row - 5]! };
      sheet[`C${row}`] = { value: costs[row - 5]! };
      sheet[`D${row}`] = { value: 0, formula: `=B${row}*C${row}` };
    }
    sheet.D9 = { value: 0, formula: '=SUM(D5:D8)' };
  }
  if (id === 44) {
    const sheet = sheetCells.Model!;
    sheet.Z15 = { value: 0.55 };
    sheet.C15 = { value: 0.02, formula: '=IF(Z15<0.25,-0.15+Z15*0.4,(Z15-0.25)*0.05/0.75)' };
  }
}

describe.skipIf(!hasFixtures)('B-09 官方示例只读基线综合回归（46 文件 / 44 工作簿 / 40 仿真 / 149 预测）', () => {
  it('只读基线包完整且未被修改（284 项 SHA-256 全检，46 文件 / 44 工作簿 / 7 .xlsm / 40 案例 / 149 预测 / 9 Predictor / 5 拟合）', () => {
    const checksums = readJson<Record<string, string>>('checksums.json');
    const entries = Object.entries(checksums);
    const missing: string[] = [];
    const mismatched: string[] = [];
    for (const [relativePath, expected] of entries) {
      const absolutePath = `${ORACLE_ROOT}/${relativePath}`;
      if (!existsSync(absolutePath)) {
        missing.push(relativePath);
        continue;
      }
      if (createHash('sha256').update(readFileSync(absolutePath)).digest('hex') !== expected) {
        mismatched.push(relativePath);
      }
    }
    expect(entries.length).toBe(284);
    expect(missing).toEqual([]);
    expect(mismatched).toEqual([]);

    const validation = readJson<{
      fileCount: number;
      workbookCount: number;
      statusCounts: Record<string, number>;
      reports: Array<{ relativePath: string }>;
    }>('validation.json');
    expect(validation.fileCount).toBe(46);
    expect(validation.workbookCount).toBe(44);
    expect(validation.statusCounts).toEqual({
      matched: 38, 'no-formulas': 4, 'not-workbook': 2, 'unsupported-formulas': 2,
    });
    const workbookReports = validation.reports.filter((report) => /\.(xlsx|xlsm)$/i.test(report.relativePath));
    expect(workbookReports).toHaveLength(44);
    expect(workbookReports.filter((report) => /\.xlsm$/i.test(report.relativePath))).toHaveLength(7);

    const summary = readJson<{
      cases: Array<{ id: number; targets?: unknown[] }>;
      predictor: Array<{ id: string }>;
      fit: Array<{ name: string }>;
    }>('summary.json');
    expect(summary.cases).toHaveLength(46);
    const simulated = summary.cases.filter((item) => Array.isArray(item.targets));
    expect(simulated).toHaveLength(40);
    expect(simulated.reduce((sum, item) => sum + (item.targets?.length ?? 0), 0)).toBe(149);
    expect(summary.predictor).toHaveLength(9);
    expect(summary.fit).toHaveLength(5);
  }, 30_000);

  it('44 本工作簿静态重算对照 oracle/*.json：43 本全量吻合且 0 诊断 / 0 布尔类型差异 / 0 文本差异；Workforce 残差集合显式隔离', () => {
    const reports = validationReports();
    const tallies: StaticCaseTally[] = [];
    let totalDiagnostics = 0;

    for (let id = 0; id < reports.length; id += 1) {
      const relativePath = reports[id]!.relativePath;
      if (!/\.(xlsx|xlsm)$/i.test(relativePath)) continue;
      const oraclePath = `${ORACLE_ROOT}/oracle/${id}.json`;
      const oracle = existsSync(oraclePath) ? readJson<OracleEvidence>(`oracle/${id}.json`) : undefined;
      if (!oracle?.sheets) continue;

      const bytes = readFileSync(`${EXAMPLES_ROOT}/${relativePath}`);
      const imported = importXlsxForCompatibilityValidation(bytes);
      const recalculated = recalculateWorkbookCells(structuredClone(imported.sheetCells), {
        definedNames: imported.definedNames,
        preserveValuesOnEvaluationError: false,
        iterativeCalculation: imported.calculation.iterative ? {
          maximumIterations: imported.calculation.maximumIterations,
          maximumChange: imported.calculation.maximumChange,
          initialValues: 'cached',
        } : undefined,
      });
      totalDiagnostics += recalculated.diagnostics.length;

      const tally: StaticCaseTally = {
        id, file: relativePath, formulas: 0, matched: 0, diagnostics: recalculated.diagnostics.length,
        boolTypeDifferences: 0, textDifferences: 0, emptyOrTypeDifferences: 0, numericDifferences: 0,
      };
      for (const [sheetName, cells] of Object.entries(imported.sheetCells)) {
        const oracleSheet = oracle.sheets[sheetName];
        if (!oracleSheet) continue;
        for (const [address, cell] of Object.entries(cells)) {
          if (!cell.formula?.startsWith('=')) continue;
          const expected = oracleCellValue(oracleSheet, address);
          if (expected === undefined) continue;
          const actual = recalculated.sheetCells[sheetName]?.[address]?.value;
          tally.formulas += 1;
          if (typeof expected === 'boolean') {
            if (typeof actual === 'boolean' && actual === expected) tally.matched += 1;
            else tally.boolTypeDifferences += 1;
          } else if (isValidOracleNumber(expected)) {
            if (withinOracleTolerance(actual, expected)) tally.matched += 1;
            else tally.numericDifferences += 1;
          } else if (typeof expected === 'string') {
            if (actual === expected) tally.matched += 1;
            else if (actual === '' || expected === '') tally.emptyOrTypeDifferences += 1;
            else if (typeof actual === 'string') tally.textDifferences += 1;
            else tally.emptyOrTypeDifferences += 1;
          }
        }
      }
      tallies.push(tally);
    }

    expect(tallies).toHaveLength(44);
    const totals = tallies.reduce((acc, item) => ({
      formulas: acc.formulas + item.formulas,
      matched: acc.matched + item.matched,
      diagnostics: acc.diagnostics + item.diagnostics,
      boolTypeDifferences: acc.boolTypeDifferences + item.boolTypeDifferences,
      textDifferences: acc.textDifferences + item.textDifferences,
      emptyOrTypeDifferences: acc.emptyOrTypeDifferences + item.emptyOrTypeDifferences,
      numericDifferences: acc.numericDifferences + item.numericDifferences,
    }), { formulas: 0, matched: 0, diagnostics: 0, boolTypeDifferences: 0, textDifferences: 0, emptyOrTypeDifferences: 0, numericDifferences: 0 });

    // Global hard targets: no calculation diagnostics anywhere, no boolean type/value drift anywhere.
    expect(totalDiagnostics).toBe(0);
    expect(totals.diagnostics).toBe(0);
    expect(totals.boolTypeDifferences).toBe(0);
    expect(totals.formulas).toBe(22319);

    // 43/44 workbooks (all except Workforce with Queuing) reproduce official cached values exactly.
    const clean = tallies.filter((item) => item.id !== 45);
    expect(clean).toHaveLength(43);
    for (const item of clean) {
      expect(item.diagnostics, `${item.file} diagnostics`).toBe(0);
      expect(item.textDifferences, `${item.file} text`).toBe(0);
      expect(item.boolTypeDifferences, `${item.file} bool`).toBe(0);
      expect(item.numericDifferences, `${item.file} numeric`).toBe(0);
      expect(item.emptyOrTypeDifferences, `${item.file} empty/type`).toBe(0);
      expect(item.matched, `${item.file} matched`).toBe(item.formulas);
    }
    expect(clean.reduce((sum, item) => sum + item.matched, 0)).toBe(9682);

    // Residual static differences are isolated to Workforce with Queuing.xlsx (Oracle-side Excel
    // environment artifacts: Lotus transitionEvaluation="1" and Chinese-Excel TEXT/COUNTIF
    // behaviour, documented in PROGRESS §3 B-02) — projected project side has 0 diagnostics.
    const workforce = tallies.find((item) => item.id === 45)!;
    expect(workforce.diagnostics).toBe(0);
    expect(workforce.formulas).toBe(12637);
    expect(workforce.boolTypeDifferences).toBe(0);
    expect(workforce.textDifferences).toBe(425);
    expect(workforce.emptyOrTypeDifferences).toBe(364);
    expect(workforce.numericDifferences).toBe(2377);
    expect(workforce.matched).toBe(9471);
    expect(workforce.matched + workforce.textDifferences + workforce.emptyOrTypeDifferences + workforce.numericDifferences)
      .toBe(workforce.formulas);
  }, 60_000);

  it('同输入回放 40 个仿真案例 / 149 个预测单元格：39 例回放 0 诊断，36/39 案例（含回写特例 27 后 37/40）与 130+2/149 单元格全量吻合，残余 3 案例/17 单元格显式列出', () => {
    const reports = validationReports();
    const replay: ReplayCaseTally[] = [];
    let fullCases = 0;
    let fullTargets = 0;

    for (let id = 0; id < reports.length; id += 1) {
      const relativePath = reports[id]!.relativePath;
      if (!/\.(xlsx|xlsm)$/i.test(relativePath)) continue;
      if (id === 27) continue; // Portfolio Revisited: forecast-statistic writeback path verified below.
      const oracle = oracleReplayEvidence(id);
      if (!oracle?.data || !oracle.stats || !oracle.sheets) continue;
      const targets = Object.keys(oracle.stats);
      if (targets.length === 0) continue;

      const headerRefs = oracleHeaderRefs(oracle);
      const rows = oracle.data.slice((oracle.header ?? []).length);
      const outputs = targets.filter((ref) => headerRefs.includes(ref) && oracle.stats![ref]!.n! > 0);
      const inputs = headerRefs
        .map((ref, column) => ({ ref, column }))
        .filter(({ ref }) => ref && !outputs.includes(ref));
      const trialCount = id === 45 ? 10 : Math.min(1000, rows.length);

      const bytes = readFileSync(`${EXAMPLES_ROOT}/${relativePath}`);
      const imported = importXlsxForCompatibilityValidation(bytes);
      if (id === 23 || id === 44) applyDocumentedSupplement(id, imported.sheetCells as never);
      const recalculator = createWorkbookRecalculator(imported.sheetCells, {
        definedNames: imported.definedNames,
        preserveValuesOnEvaluationError: false,
        iterativeCalculation: imported.calculation.iterative ? {
          maximumIterations: imported.calculation.maximumIterations,
          maximumChange: imported.calculation.maximumChange,
          initialValues: 'cached',
        } : undefined,
      });
      const working = structuredClone(imported.sheetCells);

      const matched = Object.fromEntries(outputs.map((ref) => [ref, 0])) as Record<string, number>;
      let diagnostics = 0;
      let iterationFailures = 0;
      for (const row of rows.slice(0, trialCount)) {
        for (const { ref, column } of inputs) {
          const [sheet, address] = ref.split('!') as [string, string];
          working[sheet]![address]!.value = row[column] as CellValue;
        }
        const result = recalculator.recalculate(working);
        if (result.diagnostics.length > 0) diagnostics += 1;
        if (result.iteration.enabled && !result.iteration.converged) iterationFailures += 1;
        for (const ref of outputs) {
          const [sheet, address] = ref.split('!') as [string, string];
          const expected = row[headerRefs.indexOf(ref)];
          const actual = result.sheetCells[sheet]?.[address]?.value;
          if (singleTargetTolerance(actual, expected)) matched[ref]! += 1;
        }
      }

      replay.push({
        id, file: relativePath, trials: trialCount, diagnostics, iterationFailures,
        targets: outputs.map((ref) => ({ ref, trials: trialCount, matched: matched[ref]! })),
      });
      if (outputs.every((ref) => matched[ref] === trialCount)) fullCases += 1;
      for (const ref of outputs) if (matched[ref] === trialCount) fullTargets += 1;
    }

    // 39 replayed cases (40 minus Portfolio Revisited writeback case 27).
    expect(replay).toHaveLength(39);
    for (const item of replay) {
      expect(item.diagnostics, `${item.file} trial diagnostics`).toBe(0);
      expect(item.iterationFailures, `${item.file} iteration convergence`).toBe(0);
      expect(item.trials).toBeGreaterThan(0);
    }
    // 36/39 replayed cases match every target on every trial; with the Portfolio Revisited
    // writeback case (27) verified below that yields 37/40 cases and 132/149 targets overall.
    expect(fullCases).toBe(36);
    expect(fullTargets).toBe(130);

    // Residual replay gaps are confined to the documented Oracle-side boundaries.
    const byId = new Map(replay.map((item) => [item.id, item]));
    const incomplete = (id: number) => byId.get(id)!.targets.filter((target) => target.matched !== target.trials).map((target) => target.ref);
    expect(incomplete(29)).toEqual(['Discounted Cashflow!J12', 'Decision Tree!B23', 'Discounted Cashflow!K12']);
    expect(incomplete(43)).toEqual([
      'Model!M7', 'Model!M6', 'Model!M9', 'Model!M10', 'Model!M11', 'Model!M12', 'Model!M13', 'Model!M8',
    ]);
    expect(incomplete(45)).toEqual([
      'Summary!H10', 'Summary!C22', 'Summary!H12', 'Summary!H11', 'Summary!H14', 'Summary!J14',
    ]);
    const residualCourts = replay.filter((item) => item.targets.some((target) => target.matched !== target.trials))
      .map((item) => item.id).sort((a, b) => a - b);
    expect(residualCourts).toEqual([29, 43, 45]);

    // Value Stream: the converged CPM invariant columns (S23/I23 and M14:M22) fully agree with official
    // exports; the M6:M13 critical-path flags differ only because Excel reused an unconverged prior-trial
    // cache (documented B-02 boundary).
    const valueStream = byId.get(43)!;
    for (const ref of ['Model!S23', 'Model!I23', 'Model!M14', 'Model!M15', 'Model!M16', 'Model!M17', 'Model!M18', 'Model!M19', 'Model!M20', 'Model!M21', 'Model!M22']) {
      expect(valueStream.targets.find((target) => target.ref === ref), ref).toMatchObject({ matched: valueStream.trials });
    }

    // Workforce with Queuing replays 10 oracle trials cleanly; deterministic H13/B32 match and the
    // remaining six outputs are the documented Chinese-Excel/TEXT sampling environment boundary.
    const workforce = byId.get(45)!;
    expect(workforce.trials).toBe(10);
    for (const ref of ['Summary!H13', 'Summary!B32']) {
      expect(workforce.targets.find((target) => target.ref === ref), ref).toMatchObject({ matched: 10 });
    }
  }, 180_000);

  it('Portfolio Revisited.xlsx 同输入 1,000 次回放：C17 全量吻合，回写更新 C20/C21 并使 C22 对齐官方 3395.323744', () => {
    const oracle = readJson<OracleEvidence>('oracle/27.json');
    const headerRefs = oracleHeaderRefs(oracle);
    const rows = oracle.data!.slice((oracle.header ?? []).length);
    expect(rows).toHaveLength(1000);

    const bytes = readFileSync(`${EXAMPLES_ROOT}/Portfolio Revisited.xlsx`);
    const imported = importXlsxForCompatibilityValidation(bytes);
    const recognized = recognizeOracleCbWorkbook(bytes);
    expect(recognized.forecastStatisticBindings).toEqual(expect.arrayContaining([
      expect.objectContaining({ targetSheet: 'Model', targetAddress: 'C20', forecastSheet: 'Model', forecastAddress: 'C17', statisticIndex: 2 }),
      expect.objectContaining({ targetSheet: 'Model', targetAddress: 'C21', forecastSheet: 'Model', forecastAddress: 'C17', statisticIndex: 5 }),
    ]));

    const workbook: WorkbookModel = {
      id: 'b09-portfolio-revisited',
      name: 'Portfolio Revisited',
      file: 'Portfolio Revisited.xlsx',
      category: 'oracle-verification',
      description: 'B-09 official replay',
      sheets: imported.sheets,
      activeSheet: imported.activeSheet,
      cells: imported.sheetCells[imported.activeSheet] ?? {},
      sheetCells: imported.sheetCells,
      definedNames: imported.definedNames,
      calculation: imported.calculation,
      mergedRanges: imported.mergedRanges,
      objects: [
        { id: 'a-c5', name: 'Money Market fund', kind: 'assumption', sheet: 'Model', address: 'C5' },
        { id: 'a-c6', name: 'Income fund', kind: 'assumption', sheet: 'Model', address: 'C6' },
        { id: 'a-c7', name: 'Growth and Income fund', kind: 'assumption', sheet: 'Model', address: 'C7' },
        { id: 'a-c8', name: 'Aggressive Growth fund', kind: 'assumption', sheet: 'Model', address: 'C8' },
        { id: 'f-c17', name: 'Total expected return', kind: 'forecast', sheet: 'Model', address: 'C17' },
        { id: 'f-c22', name: 'Mean minus stdev', kind: 'forecast', sheet: 'Model', address: 'C22' },
      ],
    };
    const model = buildRuntimeModel(workbook, workbook.cells);
    const run = createSimulationRun(model, rows.length, 999);
    const indexOf = (ref: string) => headerRefs.indexOf(ref);
    let c17Matches = 0;
    for (const row of rows) {
      const evaluated = run.model.evaluate({
        'a-c5': Number(row[indexOf('Model!C5')]),
        'a-c6': Number(row[indexOf('Model!C6')]),
        'a-c7': Number(row[indexOf('Model!C7')]),
        'a-c8': Number(row[indexOf('Model!C8')]),
      });
      const c17 = evaluated['f-c17'];
      const expectedC17 = row[indexOf('Model!C17')];
      if (singleTargetTolerance(c17, expectedC17)) c17Matches += 1;
      run.forecastValues['f-c17']!.push(c17);
      addOnlineStatistics(run.forecastStatistics['f-c17']!, c17);
      run.forecastValues['f-c22']!.push(evaluated['f-c22']);
      addOnlineStatistics(run.forecastStatistics['f-c22']!, evaluated['f-c22']);
      run.successfulTrialIndexes.push(run.completedTrials);
      run.completedTrials += 1;
    }
    applyForecastStatisticWritebacks(run);
    const snapshot = snapshotSimulation(run);
    const expectedC17 = oracle.stats!['Model!C17']!;
    const expectedC22 = oracle.stats!['Model!C22']!;

    expect(c17Matches).toBe(1000);
    expect(withinOracleTolerance(snapshot.forecasts['f-c17']!.statistics.mean, expectedC17.mean)).toBe(true);
    expect(withinOracleTolerance(snapshot.forecasts['f-c17']!.statistics.standardDeviation, expectedC17.sd)).toBe(true);
    const sheet = run.model.sourceIdentity!.sheetCells.Model;
    expect(withinOracleTolerance(sheet.C20?.value, expectedC17.mean)).toBe(true);
    expect(withinOracleTolerance(sheet.C21?.value, expectedC17.sd)).toBe(true);
    expect(withinOracleTolerance(sheet.C22?.value, expectedC22.median)).toBe(true);
    expect(withinOracleTolerance(snapshot.forecasts['f-c22']!.statistics.mean, expectedC22.median)).toBe(true);
    expect(snapshot.forecasts['f-c22']!.statistics.standardDeviation).toBe(0);
  }, 60_000);

  it('9 组 Predictor 实验（Holt / ARIMA / SARIMA / 多元回归）与 5 组分布拟合全部落入官方容差', () => {
    const evidenceDir = `${ORACLE_ROOT}/project`;
    const predictorFiles = [
      'pred-toledo-holt.json', 'pred-cash-holt.json', 'pred-shampoo-holt.json',
      'pred-labor-reg.json', 'pred-toledo-reg.json',
      'pred-shampoo-arima.json', 'pred-bakery-C.json', 'pred-bakery-D.json', 'pred-bakery-E.json',
    ];
    expect(predictorFiles).toHaveLength(9);
    for (const file of predictorFiles) {
      const evidence = JSON.parse(readFileSync(`${evidenceDir}/${file}`, 'utf8')) as {
        method: string;
        payload: {
          name: string; values: number[]; horizon: number;
          customArimaOrder?: Record<string, unknown>;
          predictors?: Array<{ column: string; header: string; values: number[] }>;
        };
        oracle: { result: { forecasts: Array<{ value: number; lower: number; upper: number }> } };
      };
      const payload = evidence.payload;
      const result = evidence.method === 'regression'
        ? forecastMultipleLinearRegression({
          id: payload.name, name: payload.name,
          dependent: { id: 'dependent', name: payload.name, values: payload.values },
          predictors: payload.predictors!.map((predictor) => ({
            id: predictor.column, name: predictor.header, values: predictor.values, method: 'holt' as const,
          })),
          horizon: payload.horizon, confidenceLevel: 0.95,
        })
        : forecastTimeSeries({
          id: payload.name, name: payload.name, values: payload.values, horizon: payload.horizon,
          method: evidence.method === 'holt' ? 'holt'
            : evidence.method === 'seasonal-arima' ? 'seasonal-arima' : 'arima',
          ...(evidence.method === 'seasonal-arima'
            ? { seasonalArimaOrder: payload.customArimaOrder as never }
            : evidence.method === 'arima' ? { arimaOrder: payload.customArimaOrder as never } : {}),
          confidenceLevel: 0.95,
        });
      expect(result.forecasts.length, file).toBe(evidence.oracle.result.forecasts.length);
      result.forecasts.forEach((point, index) => {
        const official = evidence.oracle.result.forecasts[index]!;
        expect(withinOracleTolerance(point.value, official.value), `${file}[${index}].value`).toBe(true);
        expect(withinOracleTolerance(point.lower, official.lower), `${file}[${index}].lower`).toBe(true);
        expect(withinOracleTolerance(point.upper, official.upper), `${file}[${index}].upper`).toBe(true);
      });
    }

    const fitOracle = readJson<{ results: Record<string, { params: [number, number] }> }>('oracle/fit.json');
    const magazine = importXlsxForCompatibilityValidation(
      readFileSync(`${EXAMPLES_ROOT}/Magazine Sales.xlsx`),
    ).sheetCells['Sales Data']!;
    const samples = [
      readFileSync(`${EXAMPLES_ROOT}/TESTDATA.txt`, 'utf8').trim().split(/\s+/).map(Number),
      ...(['B', 'C', 'D', 'E'] as const).map((column) => Array.from(
        { length: 360 }, (_, index) => Number(magazine[`${column}${index + 4}`]?.value),
      )),
    ];
    const names = ['TESTDATA', "Reader's Digest", 'Time', 'People', 'National Geographic'];
    expect(names).toHaveLength(5);
    names.forEach((name, index) => {
      const fitted = fitDistributions(samples[index]!, ['normal'])[0]!;
      const expected = fitOracle.results[name]!.params;
      expect(withinOracleTolerance(fitted.parameters[0], expected[0]), `${name} mean`).toBe(true);
      expect(withinOracleTolerance(fitted.parameters[1], expected[1]), `${name} sd`).toBe(true);
    });
  }, 60_000);

  it('44 本工作簿（含 7 本 .xlsm）迁移预检 0 报错拒绝：40 本待复核 / 4 本数据型合理阻断', () => {
    const reports = validationReports().filter((report) => /\.(xlsx|xlsm)$/i.test(report.relativePath));
    expect(reports).toHaveLength(44);
    const statusCounts: Record<string, number> = {};
    const vbaWorkbooks: string[] = [];
    const blocked: Array<{ file: string; blockers: string[]; errorCount: number }> = [];
    for (const report of reports) {
      const bytes = readFileSync(`${EXAMPLES_ROOT}/${report.relativePath}`);
      const preview = previewVisibleWorkbook(inspectVisibleWorkbook(bytes));
      statusCounts[preview.status] = (statusCounts[preview.status] ?? 0) + 1;
      if (preview.hasVbaProject) vbaWorkbooks.push(report.relativePath);
      // No workbook may fail pre-flight with formula/parse errors (false rejection).
      expect(preview.errorCount, `${report.relativePath} errorCount`).toBe(0);
      if (preview.status === 'blocked') {
        blocked.push({ file: report.relativePath, blockers: preview.blockers, errorCount: preview.errorCount });
      }
    }
    expect(statusCounts).toEqual({ 'needs-review': 40, blocked: 4 });
    expect(vbaWorkbooks).toHaveLength(7);
    expect(vbaWorkbooks.every((file) => /\.xlsm$/i.test(file))).toBe(true);
    // The only blocked workbooks are data-only/empty workbooks with no numeric forecast/assumption
    // binding; none is rejected by file extension (.xlsm) or by formula support.
    expect(blocked.map((item) => item.file).sort()).toEqual([
      'CB Predictor Examples/Shampoo Sales.xlsx',
      'CB Predictor Examples/Toledo Gas.xlsm',
      'Examples Guide.xlsx',
      'OptDevKitRuntimeSample.xlsm',
    ]);
    for (const item of blocked) {
      expect(item.errorCount).toBe(0);
      expect(item.blockers.join(' ')).not.toContain('.xlsx');
      expect(item.blockers.join(' ')).not.toContain('.xlsm');
      expect(item.blockers.every((blocker) => blocker.includes('没有可绑定'))).toBe(true);
    }
  }, 90_000);
});
