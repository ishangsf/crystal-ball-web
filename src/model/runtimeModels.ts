import type { CellData, WorkbookModel } from '../types';
import type { DistributionDefinition, RuntimeModel, RuntimeSourceIdentity } from '../engine/types';
import { recalculateWorkbookCells } from './formulaEngine';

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
    if (item.kind !== 'decision') continue;
    const value = decisionOverrides[item.id];
    if (!Number.isFinite(value)) continue;
    overridden[item.address] = { ...(overridden[item.address] ?? { value }), value };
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

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

function buildSourceIdentity(workbook: WorkbookModel, cells: Record<string, CellData>, effectiveCells: Record<string, CellData>): RuntimeSourceIdentity {
  const sheetCells = Object.fromEntries(workbook.sheets.map((sheet) => [
    sheet,
    structuredClone(workbook.sheetCells?.[sheet] ?? (sheet === workbook.activeSheet ? cells : {})),
  ]));
  sheetCells[workbook.activeSheet] = structuredClone(effectiveCells);
  return {
    sheets: [...workbook.sheets],
    activeSheet: workbook.activeSheet,
    sheetCells,
    definedNames: structuredClone(workbook.definedNames ?? []),
    objects: structuredClone(workbook.objects),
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
  .map((item) => ({ id: item.id, name: item.name, address: item.address, sheet: item.sheet }));

export function buildRuntimeModel(
  workbook: WorkbookModel,
  cells: Record<string, CellData>,
  overrides: Record<string, DistributionDefinition> = {},
  decisionOverrides: Record<string, number> = {},
): RuntimeModel {
  const effectiveCells = applyDecisionOverrides(workbook, cells, decisionOverrides);
  const forecasts = buildForecasts(workbook);
  const sourceIdentity = buildSourceIdentity(workbook, cells, effectiveCells);


  const specialized: Record<string, { distributions: Record<string, DistributionDefinition>; evaluate: (sampled: Record<string, number>) => Record<string, number> }> = {
    'gjb-requirement-change': {
      distributions: {
        'gjb-rc-a1': { type: 'triangular', minimum: 0.02, likeliest: numeric(effectiveCells, 'C5', 0.16), maximum: 0.35 },
        'gjb-rc-a2': lognormalFromMean(Math.max(0.1, numeric(effectiveCells, 'C6', 12)), 0.2),
      },
      evaluate: (sampled) => {
        const rework = clamp(sampled['gjb-rc-a1'], 0, 1) * numeric(effectiveCells, 'C8', 240)
          * Math.max(0, sampled['gjb-rc-a2']) * (1 - clamp(numeric(effectiveCells, 'C7', 0.85), 0, 1));
        return { 'gjb-rc-f1': rework, 'gjb-rc-f2': rework / 20 };
      },
    },
    'gjb-schedule-risk': {
      distributions: {
        'gjb-sr-a1': { type: 'triangular', minimum: 0.02, likeliest: numeric(effectiveCells, 'C5', 0.12), maximum: 0.3 },
        'gjb-sr-a2': { type: 'triangular', minimum: 0.05, likeliest: numeric(effectiveCells, 'C6', 0.18), maximum: 0.4 },
      },
      evaluate: (sampled) => {
        const delay = numeric(effectiveCells, 'C8', 360) * Math.max(0, sampled['gjb-sr-a1'] + sampled['gjb-sr-a2'])
          * (1 - clamp(numeric(effectiveCells, 'C7', 0.15), 0, 1));
        return { 'gjb-sr-f1': delay, 'gjb-sr-f2': clamp(1 - delay / Math.max(1, numeric(effectiveCells, 'C8', 360)), 0, 1) };
      },
    },
    'gjb-quality-defects': {
      distributions: {
        'gjb-qd-a1': { type: 'triangular', minimum: 0.2, likeliest: numeric(effectiveCells, 'C5', 0.75), maximum: 1.5 },
        'gjb-qd-a2': { type: 'triangular', minimum: 0.55, likeliest: numeric(effectiveCells, 'C6', 0.82), maximum: 0.98 },
      },
      evaluate: (sampled) => {
        const injected = Math.max(0, sampled['gjb-qd-a1']) * numeric(effectiveCells, 'C8', 80);
        const residual = injected * (1 - clamp(sampled['gjb-qd-a2'], 0, 1)) ** Math.max(0, Math.floor(numeric(effectiveCells, 'C7', 3)));
        return { 'gjb-qd-f1': residual, 'gjb-qd-f2': clamp(1 - residual / Math.max(1, injected), 0, 1) };
      },
    },
    'gjb-effort-cost': {
      distributions: {
        'gjb-ec-a1': { type: 'triangular', minimum: 40, likeliest: numeric(effectiveCells, 'C5', 85), maximum: 150 },
        'gjb-ec-a2': lognormalFromMean(Math.max(0.1, numeric(effectiveCells, 'C6', 22)), 0.2),
      },
      evaluate: (sampled) => {
        const effort = Math.max(0, sampled['gjb-ec-a1']) * Math.max(0, sampled['gjb-ec-a2'])
          * (1 + Math.max(0, numeric(effectiveCells, 'C7', 0.15)));
        return { 'gjb-ec-f1': effort, 'gjb-ec-f2': effort * Math.max(0, numeric(effectiveCells, 'C8', 1800)) };
      },
    },
    'gjb-baseline-integrity': {
      distributions: {
        'gjb-bi-a1': { type: 'triangular', minimum: 100, likeliest: numeric(effectiveCells, 'C5', 260), maximum: 500 },
        'gjb-bi-a2': { type: 'triangular', minimum: 0.8, likeliest: numeric(effectiveCells, 'C6', 0.96), maximum: 1 },
      },
      evaluate: (sampled) => {
        const count = Math.max(0, sampled['gjb-bi-a1']);
        const missing = Math.max(0, count * (1 - clamp(sampled['gjb-bi-a2'], 0, 1) * clamp(numeric(effectiveCells, 'C7', 0.9), 0, 1)));
        return { 'gjb-bi-f1': missing, 'gjb-bi-f2': clamp(1 - missing / Math.max(1, count), 0, 1) };
      },
    },
    'gjb-review-vv': {
      distributions: {
        'gjb-vv-a1': { type: 'triangular', minimum: 0.7, likeliest: numeric(effectiveCells, 'C5', 0.92), maximum: 1 },
        'gjb-vv-a2': { type: 'triangular', minimum: 0.6, likeliest: numeric(effectiveCells, 'C6', 0.86), maximum: 0.99 },
      },
      evaluate: (sampled) => {
        const rounds = Math.max(0, Math.floor(numeric(effectiveCells, 'C7', 3)));
        const unresolved = numeric(effectiveCells, 'C8', 120) * (1 - clamp(sampled['gjb-vv-a1'], 0, 1))
          * (1 - clamp(sampled['gjb-vv-a2'], 0, 1)) ** rounds;
        return { 'gjb-vv-f1': unresolved, 'gjb-vv-f2': clamp(1 - unresolved / Math.max(1, numeric(effectiveCells, 'C8', 120)), 0, 1) };
      },
    },
    'gjb-defect-density-quantification': {
      distributions: {
        'gjb-dd-a1': { type: 'normal', mean: numeric(effectiveCells, 'C5', 18), standardDeviation: 3 },
        'gjb-dd-a2': { type: 'normal', mean: numeric(effectiveCells, 'C6', 24), standardDeviation: 4.8 },
        'gjb-dd-a3': { type: 'normal', mean: numeric(effectiveCells, 'C7', 12), standardDeviation: 2.4 },
      },
      evaluate: (sampled) => {
        const effectiveness = clamp(numeric(effectiveCells, 'C8', 0.2), 0, 1);
        const requirementDefects = Math.max(0, sampled['gjb-dd-a1']);
        const configurationDefects = Math.max(0, sampled['gjb-dd-a2']);
        const thirdPartyDefects = Math.max(0, sampled['gjb-dd-a3']);
        const documentPages = numeric(effectiveCells, 'C9', 240);
        const softwareSize = numeric(effectiveCells, 'C10', 60);
        const testCases = numeric(effectiveCells, 'C11', 500);
        if (!(documentPages > 0) || !(softwareSize > 0) || !(testCases > 0)) {
          throw new Error('GJB 5000B 缺陷密度量化的文档页数、软件规模和三方测试用例必须为正数。');
        }
        return {
          'gjb-dd-f1': requirementDefects * (1 - effectiveness) / documentPages,
          'gjb-dd-f2': configurationDefects * (1 - effectiveness) / softwareSize,
          'gjb-dd-f3': thirdPartyDefects * (1 - effectiveness) / testCases,
        };
      },
    },
  };
  const selected = specialized[workbook.id];
  if (selected) {
    return {
      id: workbook.id,
      name: workbook.name,
      assumptions: buildAssumptions(workbook, selected.distributions, effectiveCells, overrides),
      forecasts,
      sourceIdentity,
      evaluate: selected.evaluate,
    };
  }

  const genericAssumptions = workbook.objects.filter((item) => item.kind === 'assumption');
  const sourceCells = workbook.sheetCells ?? { [workbook.activeSheet]: cells };
  const distributions = Object.fromEntries(genericAssumptions.map((item) => {
    const center = numeric(sourceCells[item.sheet] ?? effectiveCells, item.address, 1);
    return [item.id, { type: 'normal', mean: center, standardDeviation: Math.max(Math.abs(center) * 0.1, 0.01) } satisfies DistributionDefinition];
  }));
  const assumptions = buildAssumptions(workbook, distributions, cells, overrides);
  return {
    id: workbook.id,
    name: workbook.name,
    assumptions,
    forecasts,
    sourceIdentity,
    evaluate: (sampled) => {
      const source = structuredClone(workbook.sheetCells ?? { [workbook.activeSheet]: cells });
      source[workbook.activeSheet] = structuredClone(effectiveCells);
      const recalculationInput = structuredClone(source);
      for (const item of workbook.objects) {
        if (item.kind !== 'assumption' && item.kind !== 'decision') continue;
        const value = sampled[item.id];
        if (!Number.isFinite(value)) continue;
        const current = recalculationInput[item.sheet]?.[item.address];
        if (!current) throw new Error(`模型对象“${item.name}”引用的单元格“${item.sheet}!${item.address}”不存在。`);
        recalculationInput[item.sheet][item.address] = { ...current, value };
      }
      const recalculated = recalculateWorkbookCells(recalculationInput, {
        definedNames: workbook.definedNames,
        preserveValuesOnEvaluationError: false,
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
