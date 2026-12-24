import type { CellData, WorkbookModel } from '../types';
import type { DistributionDefinition, RuntimeModel, RuntimeSourceIdentity } from '../engine/types';
import { recalculateWorkbookCells } from './formulaEngine';
import { assertWorkbookBusinessInputs } from './businessValidation';
import { extractForecastStatisticBindings, type ForecastStatisticBinding } from '../import/oracleCbReader';

const numeric = (cells: Record<string, CellData>, address: string, fallback = 0) => {
  const value = cells[address]?.value;
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
};

const applyDecisionOverrides = (
  workbook: WorkbookModel,
  cells: Record<string, CellData>,
  decisionOverrides: Record<string, number>,
) => {
  const overridden = { ...cells };
  for (const item of workbook.objects) {
    if (item.kind !== 'decision' || item.sheet !== workbook.activeSheet) continue;
    const value = decisionOverrides[item.id];
    if (!Number.isFinite(value)) continue;
    overridden[item.address] = { ...(overridden[item.address] ?? { value }), value, formula: undefined };
  }
  return overridden;
};

const lognormalFromMean = (mean: number, coefficientOfVariation: number): DistributionDefinition => {
  const varianceRatio = coefficientOfVariation ** 2;
  const logStandardDeviation = Math.sqrt(Math.log(1 + varianceRatio));
  return {
    type: 'lognormal',
    location: 0,
    logMean: Math.log(Math.max(Number.EPSILON, mean)) - logStandardDeviation ** 2 / 2,
    logStandardDeviation,
  };
};



function buildSourceIdentity(workbook: WorkbookModel, cells: Record<string, CellData>, effectiveCells: Record<string, CellData>): RuntimeSourceIdentity & { forecastStatisticBindings?: ForecastStatisticBinding[] } {
  const sheetCells = Object.fromEntries(workbook.sheets.map((sheet) => [
    sheet,
    structuredClone(workbook.sheetCells?.[sheet] ?? (sheet === workbook.activeSheet ? cells : {})),
  ]));
  sheetCells[workbook.activeSheet] = structuredClone(effectiveCells);
  const definedNames = structuredClone(workbook.definedNames ?? []);
  const explicitBindings = (workbook as WorkbookModel & { forecastStatisticBindings?: ForecastStatisticBinding[] }).forecastStatisticBindings;
  const forecastStatisticBindings = explicitBindings
    ? structuredClone(explicitBindings)
    : extractForecastStatisticBindings(sheetCells, definedNames);
  return {
    sheets: [...workbook.sheets],
    activeSheet: workbook.activeSheet,
    sheetCells,
    definedNames,
    calculation: workbook.calculation ? { ...workbook.calculation } : undefined,
    objects: structuredClone(workbook.objects),
    ...(forecastStatisticBindings.length ? { forecastStatisticBindings } : {}),
  };
}

function buildAssumptions(
  workbook: WorkbookModel,
  distributions: Record<string, DistributionDefinition>,
  cells: Record<string, CellData>,
  overrides: Record<string, DistributionDefinition>,
) {
  return workbook.objects
    .filter((item) => item.kind === 'assumption')
    .map((item) => ({
      id: item.id,
      name: item.name,
      address: item.address,
      distribution: overrides[item.id] ?? distributions[item.id] ?? {
        type: 'normal' as const,
        mean: numeric(workbook.sheetCells?.[item.sheet] ?? (item.sheet === workbook.activeSheet ? cells : {}), item.address, 0),
        standardDeviation: Math.max(Math.abs(numeric(workbook.sheetCells?.[item.sheet] ?? (item.sheet === workbook.activeSheet ? cells : {}), item.address, 1)) * 0.1, 0.01),
      },
    }));
}

const buildForecasts = (workbook: WorkbookModel) => workbook.objects
  .filter((item) => item.kind === 'forecast')
  .map((item) => ({ id: item.id, name: item.name, address: item.address, sheet: item.sheet, ...(item.unit ? {unit:item.unit} : {}) }));

export function buildRuntimeModel(
  workbook: WorkbookModel,
  cells: Record<string, CellData>,
  overrides: Record<string, DistributionDefinition> = {},
  decisionOverrides: Record<string, number> = {},
): RuntimeModel {
  const effectiveCells = applyDecisionOverrides(workbook, cells, decisionOverrides);
  const forecasts = buildForecasts(workbook);
  const sourceIdentity = buildSourceIdentity(workbook, cells, effectiveCells);
  const templateSheet = workbook.objects.find((item) => item.kind === 'assumption')?.sheet ?? workbook.activeSheet;
  const templateCells = sourceIdentity.sheetCells[templateSheet] ?? effectiveCells;
  for (const item of workbook.objects) {
    const value = decisionOverrides[item.id];
    if (item.kind === 'decision' && Number.isFinite(value)) {
      const target = sourceIdentity.sheetCells[item.sheet] ??= {};
      target[item.address] = { ...target[item.address], value, formula: undefined };
    }
  }


  const specialized: Record<string, { distributions: Record<string, DistributionDefinition> }> = {
    'gjb-requirement-change': {
      distributions: {
        'gjb-rc-a1': { type: 'triangular', minimum: 0.02, likeliest: numeric(templateCells, 'C5', 0.16), maximum: 0.35 },
        'gjb-rc-a2': lognormalFromMean(Math.max(0.1, numeric(templateCells, 'C6', 12)), 0.2),
      },
    },
    'gjb-schedule-risk': {
      distributions: {
        'gjb-sr-a1': { type: 'triangular', minimum: 0.02, likeliest: numeric(templateCells, 'C5', 0.12), maximum: 0.3 },
        'gjb-sr-a2': { type: 'triangular', minimum: 0.05, likeliest: numeric(templateCells, 'C6', 0.18), maximum: 0.4 },
      },
    },
    'gjb-quality-defects': {
      distributions: {
        'gjb-qd-a1': { type: 'triangular', minimum: 0.2, likeliest: numeric(templateCells, 'C5', 0.75), maximum: 1.5 },
        'gjb-qd-a2': { type: 'triangular', minimum: 0.55, likeliest: numeric(templateCells, 'C6', 0.82), maximum: 0.98 },
      },
    },
    'gjb-effort-cost': {
      distributions: {
        'gjb-ec-a1': { type: 'triangular', minimum: 40, likeliest: numeric(templateCells, 'C5', 85), maximum: 150 },
        'gjb-ec-a2': lognormalFromMean(Math.max(0.1, numeric(templateCells, 'C6', 22)), 0.2),
      },
    },
    'gjb-baseline-integrity': {
      distributions: {
        'gjb-bi-a1': { type: 'triangular', minimum: 100, likeliest: numeric(templateCells, 'C5', 260), maximum: 500 },
        'gjb-bi-a2': { type: 'triangular', minimum: 0.8, likeliest: numeric(templateCells, 'C6', 0.96), maximum: 1 },
      },
    },
    'gjb-review-vv': {
      distributions: {
        'gjb-vv-a1': { type: 'triangular', minimum: 0.7, likeliest: numeric(templateCells, 'C5', 0.92), maximum: 1 },
        'gjb-vv-a2': { type: 'triangular', minimum: 0.6, likeliest: numeric(templateCells, 'C6', 0.86), maximum: 0.99 },
      },
    },
    'gjb-defect-density-quantification': {
      distributions: {
        'gjb-dd-a1': { type: 'normal', mean: numeric(templateCells, 'C5', 18), standardDeviation: 3 },
        'gjb-dd-a2': { type: 'normal', mean: numeric(templateCells, 'C6', 24), standardDeviation: 4.8 },
        'gjb-dd-a3': { type: 'normal', mean: numeric(templateCells, 'C7', 12), standardDeviation: 2.4 },
      },
    },
  };
  const selected = specialized[workbook.id];
  const genericAssumptions = workbook.objects.filter((item) => item.kind === 'assumption');
  const sourceCells = workbook.sheetCells ?? { [workbook.activeSheet]: cells };
  const distributions = Object.fromEntries(genericAssumptions.map((item) => {
    const center = numeric(sourceCells[item.sheet] ?? effectiveCells, item.address, 1);
    return [item.id, { type: 'normal', mean: center, standardDeviation: Math.max(Math.abs(center) * 0.1, 0.01) } satisfies DistributionDefinition];
  }));
  const assumptions = buildAssumptions(workbook, selected?.distributions ?? distributions, effectiveCells, overrides);
  return {
    id: workbook.id,
    name: workbook.name,
    assumptions,
    forecasts,
    sourceIdentity,
    evaluate: (sampled, context) => {
      const source = structuredClone(sourceIdentity.sheetCells);
      source[workbook.activeSheet] = structuredClone(effectiveCells);
      const recalculationInput = structuredClone(source);
      for (const item of workbook.objects) {
        if (item.kind !== 'assumption' && item.kind !== 'decision') continue;
        const value = sampled[item.id] ?? (item.kind === 'decision' ? decisionOverrides[item.id] : undefined);
        if (!Number.isFinite(value)) continue;
        const current = recalculationInput[item.sheet]?.[item.address];
        if (!current) throw new Error(`模型对象“${item.name}”引用的单元格“${item.sheet}!${item.address}”不存在。`);
        recalculationInput[item.sheet][item.address] = { ...current, value };
      }
      assertWorkbookBusinessInputs(workbook, recalculationInput);
      const recalculated = recalculateWorkbookCells(recalculationInput, {
        crystalBall: context,
        definedNames: workbook.definedNames,
        preserveValuesOnEvaluationError: false,
        iterativeCalculation: workbook.calculation?.iterative ? {
          maximumIterations: workbook.calculation.maximumIterations,
          maximumChange: workbook.calculation.maximumChange,
          // OOXML has no initial-value flag. Cached values are Excel's
          // starting point and preserve the imported workbook state.
          initialValues: 'cached',
        } : undefined,
      });
      if (recalculated.diagnostics.length) {
        throw new Error(recalculated.diagnostics[0].message);
      }
      return Object.fromEntries(forecasts.map((item) => {
        const value = recalculated.sheetCells[item.sheet]?.[item.address]?.value;
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new Error(`预测单元格“${item.sheet}!${item.address}”未返回有限数值。`);
        }
        return [item.id, value];
      }));
    },
  };
}
