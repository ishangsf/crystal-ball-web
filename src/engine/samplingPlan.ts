import { factorCorrelationMatrix, validateCorrelationMatrix } from './correlation';
import { standardNormalQuantile } from './normal';
import type { DistributionDefinition, RuntimeAssumption, RuntimeCorrelationDefinition } from './types';

export const SAMPLING_VERSION = 'pcg32-copula-2';
type Pair = { assumptionIds: [string,string]; coefficient: number; metric?: 'spearman' };

// Old files store latent Gaussian correlations, never reinterpret them as ranks.
export function correlationFromPairs(
  pairs: readonly Pair[],
  options: { repair?: boolean } = {},
): RuntimeCorrelationDefinition | undefined {
  const active = pairs.filter(pair => pair.coefficient !== 0);
  if (!active.length) return undefined;
  const ids = [...new Set(active.flatMap(pair => pair.assumptionIds))].sort();
  const index = new Map(ids.map((id,i) => [id,i]));
  const matrix = ids.map(a => ids.map((b): number => a === b ? 1 : 0));
  for (const {assumptionIds:[a,b], coefficient, metric} of active) {
    if (metric !== active[0].metric) throw new Error('同一相关矩阵不得混用秩相关和潜在高斯相关。');
    const i = index.get(a)!, j = index.get(b)!;
    matrix[i][j] = matrix[j][i] = coefficient;
  }
  return { ids, matrix, metric: active[0].metric, repair: options.repair ?? !active[0].metric };
}

// For U=Phi(X) and B=1[Y>q], E[UB]-E[U]E[B] is the integral
// of the bivariate normal density at (0,q) from 0 to rho/sqrt(2).
// The change of variable t=sin(theta) avoids endpoint singularities.
function bernoulliLatent(target: number, probability: number) {
  const variance = probability * (1 - probability);
  const limit = Math.sqrt(3 * variance);
  if (!(variance > 0) || Math.abs(target) >= limit) {
    throw new Error('是-否分布目标秩相关超出非退化高斯抽样可达范围，绝对值必须小于 ' + limit.toFixed(6) + '。');
  }
  const q = standardNormalQuantile(1 - probability);
  const wanted = Math.abs(target) * Math.sqrt(variance / 12);
  let lo = 0, hi = Math.PI / 4;
  for (let iteration = 0; iteration < 42; iteration++) {
    const angle = (lo + hi) / 2;
    const h = angle / 64;
    let sum = 0;
    for (let i = 0; i <= 64; i++) {
      const weight = i === 0 || i === 64 ? 1 : i % 2 ? 4 : 2;
      sum += weight * Math.exp(-0.5 * (q / Math.cos(i * h)) ** 2);
    }
    if (sum * h / (6 * Math.PI) < wanted) lo = angle;
    else hi = angle;
  }
  return Math.sign(target) * Math.SQRT2 * Math.sin((lo + hi) / 2);
}

function latentForRanks(a: DistributionDefinition, b: DistributionDefinition, target: number) {
  if (target === 0) return 0;
  if ([a,b].some(d => d.type === 'geometric' || d.type === 'hypergeometric' || d.type === 'negative-binomial' || d.type === 'binomial' || d.type === 'poisson' || d.type === 'discrete-uniform') ||
      (a.type === 'yes-no' && b.type === 'yes-no')) {
    throw new Error('该离散组合暂不支持非零秩相关，请移除该相关对后再计算。');
  }
  if (a.type === 'yes-no') return bernoulliLatent(target, a.probability);
  if (b.type === 'yes-no') return bernoulliLatent(target, b.probability);
  return 2 * Math.sin(Math.PI * target / 6);
}

export function prepareCorrelation(assumptions: readonly Pick<RuntimeAssumption,'id'|'distribution'>[], input?: RuntimeCorrelationDefinition) {
  if (!input) return undefined;
  const { ids, matrix, metric } = input;
  const errors = validateCorrelationMatrix(ids, matrix);
  const error = errors.find(message => !input.repair || !message.includes('不是正定矩阵'));
  if (error) throw new Error(error);
  const distributions = new Map(assumptions.map(a => [a.id,a.distribution]));
  const ordered = ids.map(id => {
    const d = distributions.get(id);
    if (!d) throw new Error('相关矩阵引用了不存在的假设“' + id + '”。');
    return d;
  });
  if (matrix.every((row,i) => row.every((v,j) => i === j || v === 0))) return undefined;
  if (metric !== undefined && metric !== 'spearman') throw new Error('相关系数口径无效。');
  const latent = matrix.map((row,i) => row.map((v,j) => {
    if (i === j || !v) return v;
    if (metric === 'spearman') return latentForRanks(ordered[i],ordered[j],v);
    if ([ordered[i],ordered[j]].some(d => d.type === 'yes-no' || d.type === 'piecewise-uniform-mixture')) {
      throw new Error('旧版是-否或混合分布相关设置需复核。请在相关性窗口重新确认目标秩相关。');
    }
    return v;
  }));
  // Never silently shrink a requested Spearman matrix after conversion.
  // Non-positive-definite rank matrices (such as workbook pair definitions)
  // require the caller to opt in explicitly via repair=true.
  return factorCorrelationMatrix(latent, { repair: Boolean(input.repair) });
}
