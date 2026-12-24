import { validateDistribution } from '../engine/distributions';
import type { DistributionDefinition } from '../engine/types';
import { assertDecisionValue } from '../model/businessValidation';
import type { MigrationReview } from './visibleMigration';
import type { MigrationSource } from './migrationJob';

export type Mapping = MigrationReview['objects'][number];
export type Correlation = MigrationReview['correlations'][number];
export type Location = { sheet: string; address: string; value: number };
export const roles = { assumption: '假设', decision: '决策', forecast: '预测' };
export const mixture = 'piecewise-uniform-mixture';
export const parameters = {
  normal: ['正态', 'mean', 'standardDeviation'],
  triangular: ['三角', 'minimum', 'likeliest', 'maximum'],
  uniform: ['均匀', 'minimum', 'maximum'],
  lognormal: ['对数正态', 'location', 'logMean', 'logStandardDeviation'],
  'yes-no': ['是非', 'probability'],
  'discrete-uniform': ['离散均匀', 'minimum', 'maximum', 'step'],
  beta: ['贝塔', 'minimum', 'maximum', 'alpha', 'beta'],
  weibull: ['威布尔', 'location', 'scale', 'shape'],
  exponential: ['指数', 'mean'],
  geometric: ['几何', 'probability'],
  hypergeometric: ['超几何', 'successes', 'trials', 'population'],
  pareto: ['帕累托', 'location', 'shape'],
  'maximum-extreme': ['最大极值', 'likeliest', 'scale'],
  'minimum-extreme': ['最小极值', 'likeliest', 'scale'],
  'negative-binomial': ['负二项', 'probability', 'shape'],
  'student-t': ['学生 t', 'midpoint', 'scale', 'degreesOfFreedom'],
  logistic: ['逻辑斯蒂', 'mean', 'scale'],
  gamma: ['伽马', 'location', 'scale', 'shape'],
  'beta-pert': ['BetaPERT', 'minimum', 'likeliest', 'maximum'],
  binomial: ['二项', 'trials', 'probability'],
  poisson: ['泊松', 'lambda'],
  [mixture]: ['分段均匀混合', 'minimum', 'maximum', 'weight'],
} satisfies Record<DistributionDefinition['type'], string[]>;
export const parameterLabels: Record<string, string> = {
  successes: '总体成功个数', population: '总体数量',
  mean: '均值', standardDeviation: '标准差', minimum: '最小值', maximum: '最大值', likeliest: '最可能值',
  location: '位置', logMean: '对数均值', logStandardDeviation: '对数标准差', trials: '试验次数', probability: '成功概率',
  midpoint: '中点', degreesOfFreedom: '自由度',
  step: '步长', alpha: 'α', beta: 'β', scale: '尺度', shape: '形状', lambda: '发生率', weight: '权重',
};
export const cellKey = (cell: Pick<Location, 'sheet' | 'address'>) => cell.sheet + '!' + cell.address;
export const pairKey = (pair: Correlation) => [...pair.assumptionIds].sort().join('::');

export function describeMapping(item: Mapping) {
  const d = item.distribution;
  if (d) {
    const [label, ...keys] = parameters[d.type];
    const groups = d.type === mixture ? d.components : [d];
    return label + ' · ' + groups.map(group =>
      keys.map(key => parameterLabels[key] + ' ' + Reflect.get(group, key)).join('，')).join(' / ');
  }
  const range = item.decisionDomain;
  return range ? [range.lower + ' ～ ' + range.upper, range.step === undefined ? '连续' : '步长 ' + range.step].join('，')
    : item.unit || '未指定单位';
}

function checkKeys(value: object, allowed: string[]) {
  const unknown = Object.keys(value).find(key => !allowed.includes(key));
  if (unknown !== undefined) throw new Error('清单包含未支持的字段“' + unknown + '”，请先核对。');
}

export function validateMapping(item: Mapping, cell: Location, others: Mapping[]) {
  if (typeof item.id !== 'string' || !/^[\w.-]+$/.test(item.id) || item.id in Object.prototype
    || typeof item.name !== 'string' || !item.name.trim()) throw new Error('填写名称和有效标识。标识可用英文、数字、点、横线和下划线。');
  if (others.some(o => o.id === item.id || cellKey(o) === cellKey(item))) throw new Error('标识或单元格已被使用。');
  if (typeof item.kind !== 'string' || !Object.prototype.hasOwnProperty.call(roles, item.kind)
    || (item.kind === 'assumption') !== !!item.distribution || (item.kind === 'decision') !== !!item.decisionDomain
    || (item.unit !== undefined && (item.kind !== 'forecast' || typeof item.unit !== 'string' || !item.unit.trim()))) {
    throw new Error('请按对象类型核对分布、决策域或单位。');
  }
  if (item.distribution) {
    if (typeof item.distribution.type !== 'string' || !Object.prototype.hasOwnProperty.call(parameters, item.distribution.type)) {
      throw new Error('清单包含不支持的分布。');
    }
    const errors = validateDistribution(item.distribution);
    if (errors.length) throw new Error(item.name + ' · ' + errors.join(' '));
    const keys = parameters[item.distribution.type].slice(1);
    if (item.distribution.type === mixture) {
      checkKeys(item.distribution, ['type', 'components']);
      item.distribution.components.forEach(group => checkKeys(group, keys));
    } else checkKeys(item.distribution, ['type', ...keys]);
  }
  if (item.decisionDomain) {
    checkKeys(item.decisionDomain, ['lower', 'upper', 'step']);
    assertDecisionValue(item, cell.value);
  }
}

export function validatePair(pair: Correlation, objects: Mapping[], others: Correlation[]) {
  if (!Array.isArray(pair.assumptionIds) || pair.assumptionIds.length !== 2
    || new Set(pair.assumptionIds).size !== 2 || pair.assumptionIds.some(id => !objects.some(o => o.kind === 'assumption' && o.id === id))) {
    throw new Error('请选择两个不同的假设。');
  }
  if (pair.metric !== 'spearman' || !Number.isFinite(pair.coefficient) || Math.abs(pair.coefficient) > 1) {
    throw new Error('目标秩相关系数须在 −1 到 1 之间。');
  }
  if (others.some(p => pairKey(p) === pairKey(pair))) throw new Error('同一对假设只能设置一次。');
}

export function emptyReview(sourceSha256: string): MigrationReview {
  return { sourceSha256, reviewer: '', inventoryConfirmed: false, correlationsConfirmed: false, hiddenContentConfirmed: false, objects: [], correlations: [] };
}

// Imported values are suggestions. Do not reuse the previous reviewer's attestations.
export function loadMapping(text: string, source: MigrationSource): MigrationReview {
  const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as MigrationReview;
  if (typeof raw?.sourceSha256 !== 'string' || raw.sourceSha256.toLowerCase() !== source.sourceSha256) {
    throw new Error('清单与源工作簿的 SHA-256 不一致。');
  }
  if (source.report.status !== 'needs-review' || !Array.isArray(raw.objects) || !Array.isArray(raw.correlations)) {
    throw new Error('请载入对象与相关性清单。');
  }
  const review = emptyReview(source.sourceSha256);
  const locations = new Map(source.inputs.map(cell => [cellKey(cell), cell]));
  const forecasts = new Map(source.report.formulas.map(cell => [cellKey(cell), cell]));
  for (const candidate of raw.objects) {
    checkKeys(candidate, ['id', 'kind', 'name', 'sheet', 'address', 'unit', 'distribution', 'decisionDomain', 'confirmed']);
    const { id, kind, name, sheet, address, unit, distribution, decisionDomain } = candidate;
    if (typeof sheet !== 'string' || typeof address !== 'string') throw new Error('清单缺少工作表或地址。');
    const ref = { sheet, address: address.replace(/\$/g, '').toUpperCase() };
    const key = cellKey(ref);
    const value = kind === 'forecast' ? forecasts.get(key)?.recalculated : locations.get(key)?.value;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(key + ' 与可见输入或预测不匹配。');
    const item = { id, name, kind, ...ref, unit, distribution, decisionDomain, confirmed: false };
    validateMapping(item, { ...ref, value }, review.objects);
    review.objects.push(item);
  }
  for (const candidate of raw.correlations) {
    checkKeys(candidate, ['assumptionIds', 'coefficient', 'metric', 'confirmed']);
    const { assumptionIds, coefficient, metric } = candidate;
    const pair = { assumptionIds, coefficient, metric, confirmed: false };
    validatePair(pair, review.objects, review.correlations);
    review.correlations.push(pair);
  }
  return review;
}
