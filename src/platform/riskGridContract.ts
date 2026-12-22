import { cartesianProduct } from '../engine/decisionTable';
import { validateDistribution } from '../engine/distributions';
import { hashModelDocument, hashRuntimeModel } from '../engine/lineage';
import { assertSimulationBudget } from '../engine/resourceBudget';
import { gridBudget, type RiskGridConfig, type RiskGridResult } from '../engine/riskGrid';
import { correlationFromPairs, prepareCorrelation, SAMPLING_VERSION } from '../engine/samplingPlan';
import { ENGINE_VERSION } from '../engine/simulation';
import { assertDecisionValue, assertWorkbookBusinessInputs, decisionDefaults } from '../model/businessValidation';
import type { OpenModelDocument } from '../model/openModel';
import { toWorkbookModel } from '../model/openWorkbook';
import { buildRuntimeModel } from '../model/runtimeModels';
import { PlatformDomainError } from './errors';
import type { SimulationTask, VersionedEntityReference } from './task';

export const RISK_RESULT_VERSION = 'risk-grid-mc-1' as const;
export type RiskRequest = {
  inputHash: string;
  config: Omit<RiskGridConfig, 'correlation'>;
};
export type RiskRun = RiskGridResult & {
  taskId: string;
  model: VersionedEntityReference;
  runId: string;
  engineVersion: string;
  createdAt: string;
  inputHash: string;
  payloadHash: string;
};

function requireRisk(ok: unknown, message: string): asserts ok {
  if (!ok) throw new PlatformDomainError('INVALID_TASK_INPUT', '随机决策' + message);
}

export function riskInputHash(modelHash: string, correlation: RiskGridConfig['correlation']) {
  return hashModelDocument({ modelHash, correlation });
}

// Caller-supplied distributions and matrices are never used as server model data.
export function bindRiskGrid(document: OpenModelDocument, modelId: string, request: RiskRequest) {
  const book = toWorkbookModel(document, modelId);
  const { assumptionDistributions, objects, correlations } = document.model;
  const { definition, trials, events } = request.config;
  const decisions = objects.filter(o => o.kind === 'decision');
  const assumptions = objects.filter(o => o.kind === 'assumption');
  const forecasts = new Set(objects.filter(o => o.kind === 'forecast').map(o => o.id));
  requireRisk(new Set(objects.map(o => o.id)).size === objects.length, '对象标识重复。');
  requireRisk(assumptions.length && forecasts.has(definition.targetForecastId)
    && events.every(e => forecasts.has(e.forecastId)), '缺少假设或引用了未知预测。');
  requireRisk(decisions.length === definition.variables.length, '变量数量与模型不一致。');
  for (const [i, item] of decisions.entries()) {
    const variable = definition.variables[i];
    requireRisk(item.id === variable.id && item.name === variable.name && decisionDefaults(item), '变量顺序、名称或决策域未确认。');
    variable.values.forEach(value => assertDecisionValue(item, value));
  }
  for (const item of assumptions) {
    const errors = validateDistribution(assumptionDistributions[item.id]);
    requireRisk(!errors.length, '假设“' + item.name + '”无效。' + errors.join(' '));
  }
  assertSimulationBudget(trials, assumptions.length + forecasts.size);
  assertWorkbookBusinessInputs(book, document.workbook.sheetCells);
  const build = (values: Record<string, number>) => buildRuntimeModel(book, book.cells, assumptionDistributions, values);
  const base = build({});
  const correlation = correlationFromPairs(correlations);
  prepareCorrelation(base.assumptions, correlation);
  const inputHash = riskInputHash(hashRuntimeModel(base), correlation);
  requireRisk(request.inputHash === inputHash, '工作簿或相关设置与锁定版本不符。');
  const config: RiskGridConfig = { ...request.config, ...(correlation && { correlation }) };
  return { config, build, inputHash };
}

export function assertRiskRun(run: RiskRun, taskId: string, model: VersionedEntityReference) {
  try {
    const { payloadHash, ...payload } = run;
    requireRisk(run.resultVersion === RISK_RESULT_VERSION && run.samplingVersion === SAMPLING_VERSION
      && run.engineVersion === ENGINE_VERSION && run.taskId === taskId && run.model.id === model.id && run.model.version === model.version
      && /^run-/.test(run.runId) && Number.isFinite(Date.parse(run.createdAt)) && /^fnv1a64:[a-f0-9]{16}$/.test(run.inputHash)
      && hashModelDocument(payload) === payloadHash, '结果身份或校验值不符。');
    const { config } = run;
    const { combinations, totalTrials } = gridBudget(config);
    const plans = cartesianProduct(config.definition.variables);
    const { objective, minimumAttainment, trials } = config;
    const sign = config.direction === 'maximize' ? 1 : -1;
    const epsilon = Math.sqrt(Math.log(4 * (3 * combinations + combinations * (combinations - 1) / 2) / 0.05) / (2 * trials));
    requireRisk(run.combinations === combinations && run.totalTrials === totalTrials
      && run.search.seed === config.seed && run.review.seed === config.reviewSeed, '试验预算或种子不符。');
    for (const { rows, comparisons, candidate } of [run.search, run.review]) {
      requireRisk(Array.isArray(rows) && rows.length === combinations && Array.isArray(comparisons), '缺少完整的两轮结果。');
      for (const [i, row] of rows.entries()) {
        requireRisk(hashModelDocument(row.values) === hashModelDocument(plans[i]) && /^fnv1a64:[a-f0-9]{16}$/.test(row.modelHash)
          && row.modelHash === run.search.rows[i].modelHash, '方案与网格不一致。');
        requireRisk(Number.isSafeInteger(row.hits) && row.hits >= 0 && row.hits <= trials && row.attainment === row.hits / trials, '联合达标计数无效。');
        for (const key of ['mean', 'p90', 'attainment'] as const) {
          const bounds = row.intervals[key];
          requireRisk(Number.isFinite(row[key]) && Array.isArray(bounds) && bounds.length === 2 && bounds.every(Number.isFinite)
            && bounds[0] <= row[key] && row[key] <= bounds[1], '统计量或区间异常。');
        }
        const [left, right] = row.intervals.mean;
        requireRisk(Math.abs(left / 2 + right / 2 - row.mean) <= 8 * Number.EPSILON * Math.max(1, Math.abs(left), Math.abs(right)), '均值与区间中心不符。');
        const [low, high] = row.intervals.attainment;
        requireRisk(Math.abs(low - Math.max(0, row.attainment - epsilon)) < 1e-12
          && Math.abs(high - Math.min(1, row.attainment + epsilon)) < 1e-12
          && row.eligibility === (low >= minimumAttainment ? 'feasible' : high < minimumAttainment ? 'infeasible' : 'uncertain'), '约束判定异常。');
      }
      const feasible = rows.map((_, i) => i).filter(i => rows[i].eligibility === 'feasible')
        .sort((a, b) => sign * (rows[b][objective] - rows[a][objective]));
      const best = feasible[0];
      let decisive = best !== undefined && !rows.some(r => r.eligibility === 'uncertain');
      requireRisk(comparisons.length === Math.max(0, feasible.length - 1), '方案比较不完整。');
      for (const [i, c] of comparisons.entries()) {
        const other = feasible[i + 1];
        const a = rows[best].intervals[objective], b = rows[other].intervals[objective];
        const separated = sign === 1 ? a[0] > b[1] : a[1] < b[0];
        const gap = sign * (rows[best][objective] - rows[other][objective]);
        const tol = 1e-10 * Math.max(1, Math.abs(rows[best][objective]), Math.abs(rows[other][objective]));
        requireRisk(c.reference === best && c.against === other && c.separated === separated
          && Array.isArray(c.advantage) && c.advantage.length === 2 && c.advantage.every(Number.isFinite)
          && c.advantage[0] <= c.advantage[1] && c.advantage[0] <= gap + tol && gap - tol <= c.advantage[1], '方案优势区间异常。');
        const [lo, hi] = c.advantage;
        if (objective === 'p90') {
          const [x, y] = sign === 1 ? [a, b] : [b, a];
          requireRisk(lo === x[0] - y[1] && hi === x[1] - y[0], 'P90 差值区间与方案区间不符。');
        } else if (objective === 'attainment') {
          requireRisk(Math.abs(lo - (gap - 2 * epsilon)) < 1e-12 && Math.abs(hi - (gap + 2 * epsilon)) < 1e-12, '达标率差值区间与计数不符。');
        } else {
          // The covariance is not stored. Bound the paired standard error by the two marginal errors.
          const radiusA = a[1] / 2 - a[0] / 2, radiusB = b[1] / 2 - b[0] / 2;
          const radius = hi / 2 - lo / 2;
          requireRisk(Math.abs(lo / 2 + hi / 2 - gap) <= tol
            && radius >= Math.abs(radiusA - radiusB) - tol && radius <= radiusA + radiusB + tol, '配对均值差区间与方案不符。');
        }
        decisive = decisive && separated && c.advantage[0] > 0;
      }
      requireRisk(candidate === (decisive ? best : null), '候选结论与区间不符。');
    }
    requireRisk(run.recommendation === (run.search.candidate === run.review.candidate ? run.search.candidate : null), '两轮推荐不一致。');
  } catch (error) {
    if (error instanceof PlatformDomainError) throw error;
    throw new PlatformDomainError('INVALID_TASK_INPUT', '随机决策结果不完整或配置无效。');
  }
}

export function auditPinnedRiskRun(run: RiskRun, task: SimulationTask, request: RiskRequest, document: OpenModelDocument) {
  assertRiskRun(run, task.id, task.model);
  const { config, build, inputHash } = bindRiskGrid(document, task.model.id, request);
  requireRisk(task.errorCount === 0 && task.completedTrials === task.requestedTrials && task.requestedTrials === run.totalTrials
    && task.randomSeed === run.config.seed && run.inputHash === inputHash && hashModelDocument(run.config) === hashModelDocument(config),
  '任务参数、模型或完成状态不一致。');
  for (const row of run.search.rows) {
    requireRisk(hashRuntimeModel(build(row.values)) === row.modelHash, '方案模型哈希不符。');
  }
}
