import { cartesianProduct, validateCombinationBudget, validateDefinition, type DecisionTableDefinition } from './decisionTable';
import { standardNormalQuantile } from './normal';
import { SAMPLING_VERSION } from './samplingPlan';
import { advanceSimulation, createSimulationRun } from './simulation';
import { percentile } from './statistics';
import type { RuntimeCorrelationDefinition, RuntimeModel } from './types';

export type RiskGridConfig = {
  definition: DecisionTableDefinition;
  trials: number;
  seed: number;
  reviewSeed: number;
  objective: 'mean' | 'p90' | 'attainment';
  direction: 'minimize' | 'maximize';
  events: { forecastId: string; operator: '<=' | '>='; threshold: number }[];
  minimumAttainment: number;
  correlation?: RuntimeCorrelationDefinition;
};

type Interval = [number, number];
type RiskRow = {
  values: Record<string, number>;
  modelHash: string;
  hits: number;
  mean: number;
  p90: number;
  attainment: number;
  intervals: Record<RiskGridConfig['objective'], Interval>;
  eligibility: 'feasible' | 'uncertain' | 'infeasible';
};
type Pass = {
  seed: number;
  rows: RiskRow[];
  candidate: number | null;
  comparisons: { reference: number; against: number; advantage: Interval; separated: boolean }[];
};
export type RiskGridResult = {
  resultVersion: 'risk-grid-mc-1';
  samplingVersion: typeof SAMPLING_VERSION;
  config: RiskGridConfig;
  combinations: number;
  totalTrials: number;
  search: Pass;
  review: Pass;
  recommendation: number | null;
};

function meanInterval(values: number[], z: number): { mean: number; interval: Interval } {
  let mean = 0;
  let squares = 0;
  values.forEach((v, i) => {
    const delta = v - mean;
    mean += delta / (i + 1);
    squares += delta * (v - mean);
  });
  const radius = z * Math.sqrt(squares / (values.length * (values.length - 1)));
  if (![mean, mean - radius, mean + radius].every(Number.isFinite)) throw new Error('方案差值或区间超出数值范围。');
  return { mean, interval: [mean - radius, mean + radius] };
}

export function gridBudget(config: RiskGridConfig) {
  const { definition, trials, seed, reviewSeed, events, objective, direction, minimumAttainment } = config;
  validateDefinition(definition);
  if (definition.variables.length > 100) throw new Error('随机决策变量最多 100 个。');
  const combinations = validateCombinationBudget(definition, 100);
  if (!Number.isSafeInteger(trials) || trials < 1000 || trials > 100000 || trials * combinations * 2 > 1000000) {
    throw new Error('每轮每方案须为 1,000～100,000 次，含复核总预算不能超过 1,000,000 次。');
  }
  if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(reviewSeed) || seed === reviewSeed) throw new Error('初算与复核必须使用不同的安全整数种子。');
  if (!['mean', 'p90', 'attainment'].includes(objective) || !['minimize', 'maximize'].includes(direction)
    || (objective === 'attainment' && direction !== 'maximize')) throw new Error('统计目标或方向无效。');
  if (!(Number.isFinite(minimumAttainment) && minimumAttainment >= 0 && minimumAttainment <= 1)
    || !Array.isArray(events) || !events.length || events.length > 100 || events.some(e => !e || typeof e.forecastId !== 'string' || !e.forecastId.trim() || !Number.isFinite(e.threshold) || !['<=', '>='].includes(e.operator))) {
    throw new Error('请填写有限的达标阈值，最低联合达标率应在 0 到 1 之间。');
  }
  return { combinations, totalTrials: trials * combinations * 2 };
}

// Two complete passes, with common random numbers within each pass. Reuse
// the simulation engine so variable ordering and correlation match the workbook.
export async function analyzeRiskGrid(
  input: RiskGridConfig,
  buildModel: (values: Record<string, number>) => RuntimeModel,
  options: { signal?: AbortSignal; progress?: (completed: number, total: number) => void | Promise<void> } = {},
): Promise<RiskGridResult | undefined> {
  const config = structuredClone(input);
  const { combinations, totalTrials } = gridBudget(config);
  const { definition, events, correlation, direction, minimumAttainment, trials, objective } = config;
  const plans = cartesianProduct(definition.variables);
  // Budget the family error across both passes, marginal bounds and all pairwise comparisons.
  const alpha = 0.05 / (2 * (3 * combinations + combinations * (combinations - 1) / 2));
  const z = standardNormalQuantile(1 - alpha / 2);
  const epsilon = Math.sqrt(Math.log(2 / alpha) / (2 * trials));
  let signature: string | undefined;
  let completed = 0;
  const pass = async (seed: number): Promise<Pass | undefined> => {
    const rows: RiskRow[] = [];
    const samples: number[][] = [];
    for (const values of plans) {
      if (options.signal?.aborted) return;
      const model = buildModel({ ...values });
      if (!model.assumptions.length) throw new Error('随机决策至少需要一个假设。');
      const current = JSON.stringify(model.assumptions);
      signature ??= current;
      if (current !== signature) throw new Error('各方案假设不一致，无法使用共同随机输入。');
      const ids = new Set(model.forecasts.map(f => f.id));
      if (!ids.has(definition.targetForecastId) || events.some(e => !ids.has(e.forecastId))) throw new Error('目标或达标条件引用了未知预测。');
      const run = createSimulationRun(model, trials, seed, 'monte-carlo', correlation);
      while (run.completedTrials < trials) {
        const before = run.completedTrials;
        advanceSimulation(run, 128, true);
        if (run.calculationErrors) throw new Error(`方案 ${rows.length + 1} 第 ${run.completedTrials} 次计算失败，已中止全部方案。`);
        completed += run.completedTrials - before;
        await options.progress?.(completed, totalTrials);
        await new Promise(resolve => setTimeout(resolve, 0));
        if (options.signal?.aborted) return;
      }
      const data = run.forecastValues[definition.targetForecastId];
      const flags = data.map((_, i) => Number(events.every(e => {
        const value = run.forecastValues[e.forecastId][i];
        return e.operator === '<=' ? value <= e.threshold : value >= e.threshold;
      })));
      const hits = flags.reduce<number>((sum, hit) => sum + hit, 0);
      const attainment = hits / trials;
      const rateBounds: Interval = [Math.max(0, attainment - epsilon), Math.min(1, attainment + epsilon)];
      const sorted = [...data].sort((a, b) => a - b);
      const { mean, interval } = meanInterval(data, z);
      const quantile = (p: number) => sorted[Math.ceil(trials * p) - 1];
      // Interpolation of identical endpoints may drift one ulp outside a constant sample.
      const position = (trials - 1) * 0.9;
      const lower = sorted[Math.floor(position)], upper = sorted[Math.ceil(position)];
      const p90 = lower === upper ? lower : percentile(sorted, 0.9);
      if (!Number.isFinite(p90)) throw new Error('P90 超出数值范围。');
      rows.push({
        values, mean, p90, hits, attainment, modelHash: run.modelHash,
        intervals: { mean: interval, attainment: rateBounds, p90: [quantile(0.9 - epsilon), quantile(0.9 + epsilon)] },
        eligibility: rateBounds[0] >= minimumAttainment ? 'feasible' : rateBounds[1] < minimumAttainment ? 'infeasible' : 'uncertain',
      });
      samples.push(objective === 'attainment' ? flags : data);
    }
    const sign = direction === 'maximize' ? 1 : -1;
    const feasible = rows.map((_, i) => i).filter(i => rows[i].eligibility === 'feasible');
    const best = feasible.sort((a, b) => sign * (rows[b][objective] - rows[a][objective]))[0];
    const comparisons: Pass['comparisons'] = [];
    if (best === undefined) return { rows, seed, candidate: null, comparisons };
    for (const other of feasible.slice(1)) {
      let advantage: Interval;
      if (objective === 'p90') {
        const [a, b] = sign === 1 ? [best, other] : [other, best];
        const x = rows[a].intervals.p90;
        const y = rows[b].intervals.p90;
        advantage = [x[0] - y[1], x[1] - y[0]];
      } else {
        const diffs = samples[best].map((v, i) => sign * (v - samples[other][i]));
        const { mean, interval } = meanInterval(diffs, z);
        advantage = objective === 'mean' ? interval : [mean - 2 * epsilon, mean + 2 * epsilon];
      }
      if (!advantage.every(Number.isFinite)) throw new Error('方案比较超出数值范围。');
      const x = rows[best].intervals[objective];
      const y = rows[other].intervals[objective];
      comparisons.push({ reference: best, against: other, advantage, separated: sign === 1 ? x[0] > y[1] : x[1] < y[0] });
    }
    const decisive = !rows.some(r => r.eligibility === 'uncertain') && comparisons.every(c => c.separated && c.advantage[0] > 0);
    return { rows, seed, candidate: decisive ? best : null, comparisons };
  };
  const search = await pass(config.seed);
  if (!search) return;
  const review = await pass(config.reviewSeed);
  if (!review || options.signal?.aborted) return;
  if (review.rows.some((row, i) => row.modelHash !== search.rows[i].modelHash)) throw new Error('复核时模型已变化。');
  return {
    resultVersion: 'risk-grid-mc-1', samplingVersion: SAMPLING_VERSION, config, combinations, totalTrials,
    search, review, recommendation: search.candidate === review.candidate ? search.candidate : null,
  };
}
