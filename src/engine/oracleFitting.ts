/**
 * Crystal Ball `SimKernel.Distrib.Fit` 对数似然与 MLE 估计（REA 静态反编译 IL 对齐）。
 *
 * 证据（OCB.Net.dll 11.1.4323.0，SHA-256 56637692…）：
 * - `compLnLikeGamma(ref double[] data, double location, double scale, double shape)`（0x06001291）：
 *     L = (shape−1)Σ ln(xᵢ−location) − n·[shape·ln(scale) + lnΓ(shape) + (mean−location)/scale]
 * - `compLnLikeWeibull(ref double[] data, double location, double scale, double shape)`（0x0600128d）：
 *     L = n·(ln(shape) − shape·ln(scale)) + (shape−1)Σ ln(xᵢ−location) − Σ((xᵢ−location)/scale)^shape
 * - `compLnLikeBeta(ref double[] data, double alpha, double beta, double scale)`（0x060012b6）：
 *     以 x = xᵢ/scale 归一化，L = (alpha−1)Σln x + (beta−1)Σln(1−x) − (n+1)·[lnΓ(alpha)+lnΓ(beta)−lnΓ(alpha+beta)+ln(scale)]
 * - `compLnLikeExtreme(ref double[] data, double sign, double location, double scale)`（0x0600129e）：
 *     z = sign·(x−location)/scale，按 IL 字面 L = −n·ln(scale) + Σ[exp(−z) − z]
 * - 拟合方法 `fitWeibull`/`fitGamma` 使用 `DstFitLockParameters.GetLockParameter` 支持参数锁定；
 *   `fitWeibull` 形状搜索边界 0.05..999、`fitGamma` 形状边界 0.05..1000（来自 IL 常量）。
 *
 * 这里提供纯函数对数似然与确定性 MLE（位置默认冻结为 0，可用 options 指定或锁定），
 * 不改变 `fitting.ts` 既有默认估计与拟合引擎版本。
 */
import { crystalBallLogGamma } from './normal';

const WEIBULL_SHAPE_MIN = 0.05;
const WEIBULL_SHAPE_MAX = 999;
const GAMMA_SHAPE_MIN = 0.05;
const GAMMA_SHAPE_MAX = 1000;

export type CrystalBallFitLock = {
  location?: boolean;
  scale?: boolean;
  shape?: boolean;
};

function requireValues(values: readonly number[], label: string): number[] {
  if (!Array.isArray(values) || values.length < 3) throw new Error(`${label} 至少需要 3 个有限数值。`);
  const finite = values.filter(Number.isFinite);
  if (finite.length !== values.length) throw new Error(`${label} 只能包含有限数值。`);
  return finite;
}

function requirePositiveAbove(values: readonly number[], location: number, label: string): void {
  if (!Number.isFinite(location)) throw new Error(`${label} 位置参数必须是有限数值。`);
  if (values.some((value) => !(value > location))) throw new Error(`${label} 要求所有观测值严格大于位置参数。`);
}

/** Crystal Ball `Fit.compLnLikeGamma` 的逐字实现。 */
export function crystalBallLogLikelihoodGamma(values: readonly number[], location: number, scale: number, shape: number): number {
  requirePositiveAbove(values, location, 'Gamma 对数似然');
  if (!(scale > 0) || !(shape > 0)) return Number.NEGATIVE_INFINITY;
  let sumLog = 0;
  let sum = 0;
  for (const value of values) {
    sumLog += Math.log(value - location);
    sum += value;
  }
  const mean = sum / values.length;
  return -values.length * (
    shape * Math.log(scale) + crystalBallLogGamma(shape) + (mean - location) / scale
  ) + (shape - 1) * sumLog;
}

/** Crystal Ball `Fit.compLnLikeWeibull` 的逐字实现。 */
export function crystalBallLogLikelihoodWeibull(values: readonly number[], location: number, scale: number, shape: number): number {
  requirePositiveAbove(values, location, 'Weibull 对数似然');
  if (!(scale > 0) || !(shape > 0)) return Number.NEGATIVE_INFINITY;
  let sumLog = 0;
  let sumPower = 0;
  for (const value of values) {
    const delta = value - location;
    sumLog += Math.log(delta);
    sumPower += (delta / scale) ** shape;
  }
  return values.length * (Math.log(shape) - shape * Math.log(scale)) + (shape - 1) * sumLog - sumPower;
}

/** Crystal Ball `Fit.compLnLikeBeta` 的逐字实现（xᵢ 以 scale 归一化到 (0, 1)）。 */
export function crystalBallLogLikelihoodBeta(values: readonly number[], alpha: number, beta: number, scale: number): number {
  if (!(alpha > 0) || !(beta > 0) || !(scale > 0)) return Number.NEGATIVE_INFINITY;
  if (values.length < 1) return Number.NaN;
  let sumLogX = 0;
  let sumLogOneMinusX = 0;
  for (const value of values) {
    const x = value / scale;
    if (!(x > 0 && x < 1)) return Number.NEGATIVE_INFINITY;
    sumLogX += Math.log(x);
    sumLogOneMinusX += Math.log(1 - x);
  }
  return -(values.length + 1) * (crystalBallLogGamma(alpha) + crystalBallLogGamma(beta)
    - crystalBallLogGamma(alpha + beta) + Math.log(scale))
    + (alpha - 1) * sumLogX + (beta - 1) * sumLogOneMinusX;
}

/** Crystal Ball `Fit.compLnLikeExtreme` 的 IL 字面实现：z = sign·(x−location)/scale。 */
export function crystalBallLogLikelihoodExtreme(values: readonly number[], sign: number, location: number, scale: number): number {
  if (!(scale > 0)) return Number.NEGATIVE_INFINITY;
  let sum = 0;
  for (const value of values) {
    const z = sign * (value - location) / scale;
    const term = Math.exp(-z) - z;
    if (!Number.isFinite(term)) return Number.NEGATIVE_INFINITY;
    sum += term;
  }
  return -values.length * Math.log(scale) + sum;
}

function logGammaSum(values: readonly number[], location = 0): { mean: number; meanLog: number } {
  let sum = 0;
  let sumLog = 0;
  for (const value of values) {
    const delta = value - location;
    sum += delta;
    sumLog += Math.log(delta);
  }
  const mean = sum / values.length;
  return { mean, meanLog: sumLog / values.length };
}

/** 对数尺度上的黄金分割最大化（区间内单峰；Crystal Ball 同样用一维搜索 + compLnLike）。 */
function goldenMaximize(objective: (value: number) => number, lower: number, upper: number): number {
  const ratio = (Math.sqrt(5) - 1) / 2;
  let a = lower;
  let b = upper;
  let c = b - ratio * (b - a);
  let d = a + ratio * (b - a);
  let fc = objective(c);
  let fd = objective(d);
  for (let iteration = 0; iteration < 160; iteration += 1) {
    if (b - a < 1e-12 * Math.max(1, Math.abs(a) + Math.abs(b))) break;
    if (fc >= fd) {
      b = d; d = c; fd = fc;
      c = b - ratio * (b - a); fc = objective(c);
    } else {
      a = c; c = d; fc = fd;
      d = a + ratio * (b - a); fd = objective(d);
    }
  }
  return (a + b) / 2;
}

/** Gamma 形状 MLE：固定位置后按剖面似然 L(k) 在 ln[0.05, 1000] 上搜索（尺度 = (mean−location)/k）。 */
function solveGammaShape(values: readonly number[], location: number, mean: number): number {
  const objective = (logShape: number) => {
    const shape = Math.exp(logShape);
    if (!(shape > 0) || !Number.isFinite(shape)) return Number.NEGATIVE_INFINITY;
    const scale = mean / shape;
    return crystalBallLogLikelihoodGamma(values, location, scale, shape);
  };
  const best = goldenMaximize(objective, Math.log(GAMMA_SHAPE_MIN), Math.log(GAMMA_SHAPE_MAX));
  return Math.exp(best);
}

/**
 * Gamma 最大似然估计（对齐 `Fit.fitGamma` + `DstFitLockParameters`）。
 * 位置默认固定为 `options.location ?? 0`（`locks.location` 为 false 时同样不搜索位置，保持一致的两参数 MLE），
 * 形状限定在 Crystal Ball 的 [0.05, 1000] 区间，尺度 = (mean−location)/shape。
 */
export function fitGammaMaximumLikelihood(
  sourceValues: readonly number[],
  options: { location?: number; shape?: number; locks?: CrystalBallFitLock } = {},
): { location: number; scale: number; shape: number; logLikelihood: number } {
  const values = requireValues(sourceValues, 'Gamma 最大似然');
  const location = options.location ?? 0;
  requirePositiveAbove(values, location, 'Gamma 最大似然');
  const { mean } = logGammaSum(values, location);
  const lockedShape = options.locks?.shape !== undefined && options.shape !== undefined ? options.shape : undefined;
  const shape = lockedShape !== undefined
    ? Math.max(GAMMA_SHAPE_MIN, Math.min(GAMMA_SHAPE_MAX, lockedShape))
    : solveGammaShape(values, location, mean);
  const safeShape = Number.isFinite(shape) && shape > 0 ? shape : GAMMA_SHAPE_MIN;
  const scale = options.locks?.scale && !(mean / safeShape > 0) ? mean / safeShape : mean / safeShape;
  const logLikelihood = crystalBallLogLikelihoodGamma(values, location, scale, safeShape);
  return { location, scale, shape: safeShape, logLikelihood };
}

/**
 * Weibull 形状 MLE：给定形状 k，尺度 λ = (mean((x−location)^k))^(1/k)（对数空间稳定计算），
 * 在 ln[0.05, 999] 上按 compLnLikeWeibull 剖面似然做黄金分割搜索。
 */
function solveWeibullShape(values: readonly number[], location: number): number {
  const logDelta = values.map((value) => Math.log(value - location));
  const maxLog = Math.max(...logDelta);
  const objective = (logShape: number) => {
    const shape = Math.exp(logShape);
    if (!(shape > 0) || !Number.isFinite(shape)) return Number.NEGATIVE_INFINITY;
    let weightSum = 0;
    for (const value of logDelta) {
      weightSum += Math.exp(shape * (value - maxLog));
    }
    const logScale = maxLog + Math.log(weightSum / values.length) / shape;
    const sumLog = logDelta.reduce((sum, value) => sum + value, 0);
    // Σ((x−location)/scale)^shape ≡ n（尺度按定义给出）
    return values.length * (Math.log(shape) - shape * logScale) + (shape - 1) * sumLog - values.length;
  };
  const best = goldenMaximize(objective, Math.log(WEIBULL_SHAPE_MIN), Math.log(WEIBULL_SHAPE_MAX));
  return Math.exp(best);
}

/**
 * Weibull 最大似然估计（对齐 `Fit.fitWeibull` + `DstFitLockParameters`）。
 * 位置默认固定为 `options.location ?? 0`；形状限定在 Crystal Ball 的 [0.05, 999]；
 * 给定形状时尺度为 (mean((x−location)^k))^(1/k)。
 */
export function fitWeibullMaximumLikelihood(
  sourceValues: readonly number[],
  options: { location?: number; shape?: number; locks?: CrystalBallFitLock } = {},
): { location: number; scale: number; shape: number; logLikelihood: number } {
  const values = requireValues(sourceValues, 'Weibull 最大似然');
  const location = options.location ?? 0;
  requirePositiveAbove(values, location, 'Weibull 最大似然');
  const lockedShape = options.locks?.shape !== undefined && options.shape !== undefined ? options.shape : undefined;
  const shape = lockedShape !== undefined
    ? Math.max(WEIBULL_SHAPE_MIN, Math.min(WEIBULL_SHAPE_MAX, lockedShape))
    : solveWeibullShape(values, location);
  const logDelta = values.map((value) => Math.log(value - location));
  const maxLog = Math.max(...logDelta);
  let weightSum = 0;
  for (const value of logDelta) weightSum += Math.exp(shape * (value - maxLog));
  const scale = Math.exp(maxLog + Math.log(weightSum / values.length) / shape);
  const logLikelihood = crystalBallLogLikelihoodWeibull(values, location, scale, shape);
  return { location, scale, shape, logLikelihood };
}

/**
 * 逻辑斯蒂分布最大似然（对齐 `Fit.fitLogistic` 的 2 参数 MLE；初始值取矩估计 mean、sd·√3/π）。
 * 用 Newton 法解得分方程 Σ tanh(z/2)=0、Σ z·tanh(z/2)=n（z=(x−mean)/scale）。
 */
export function fitLogisticMaximumLikelihood(
  sourceValues: readonly number[],
): { mean: number; scale: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '逻辑斯蒂最大似然');
  let mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  // SharedMath.Statistics.StandardDeviation uses the sample divisor (n - 1).
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  let scale = Math.sqrt(3 * variance) / Math.PI;
  if (!(scale > 0)) scale = 1;
  const logLikelihoodAt = (m: number, s: number) => {
    let total = 0;
    for (const value of values) {
      const z = (value - m) / s;
      // log f = −z − 2 ln(1 + e^−z) − ln s
      const logOnePlus = z >= 0 ? Math.log1p(Math.exp(-z)) : -z + Math.log1p(Math.exp(z));
      total += -z - 2 * logOnePlus - Math.log(s);
    }
    return total;
  };
  let current = logLikelihoodAt(mean, scale);
  for (let iteration = 0; iteration < 200; iteration += 1) {
    let gMean = 0;
    let gScale = 0;
    let hMM = 0;
    let hMS = 0;
    let hSS = 0;
    for (const value of values) {
      const z = (value - mean) / scale;
      const t = Math.tanh(z / 2);
      const sech2 = 1 - t * t;
      gMean += t / scale;
      gScale += (z * t - 1) / scale;
      // Hessian of log-likelihood wrt (mean, scale)（二阶导数）
      hMM += -sech2 / (2 * scale * scale);
      hMS += (t / scale ** 2) - (z * sech2) / (2 * scale ** 2);
      hSS += (-z * t / (scale * scale)) + (z * z * sech2) / (2 * scale * scale);
    }
    const det = hMM * hSS - hMS * hMS;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-18) break;
    const dMean = (hSS * gMean - hMS * gScale) / det;
    const dScale = (-hMS * gMean + hMM * gScale) / det;
    let step = 1;
    let accepted = false;
    for (let line = 0; line < 30; line += 1) {
      const candidateMean = mean - step * dMean;
      const candidateScale = scale - step * dScale;
      if (candidateScale > 0 && Number.isFinite(candidateMean) && Number.isFinite(candidateScale)) {
        const candidate = logLikelihoodAt(candidateMean, candidateScale);
        if (candidate > current) {
          mean = candidateMean;
          scale = candidateScale;
          current = candidate;
          accepted = true;
          break;
        }
      }
      step /= 2;
    }
    if (!accepted) break;
    if (Math.abs(step * dMean) < 1e-12 * Math.max(1, Math.abs(mean)) && Math.abs(step * dScale) < 1e-12 * Math.max(1, scale)) break;
  }
  return { mean, scale, logLikelihood: current };
}

/**
 * Crystal Ball `Fit.compLnLikeLNormal(data, logMean, logStdDev, location)`（0x0600128a）：
 *   `logMean` 为 `ln(xᵢ−location)` 的样本均值，`logStdDev` 为其样本标准差（n−1）；
 *   `L = −[n·ln(logStdDev·√(2π)) + n·logMean + (n−1)/2]`。
 * （helper `Fit.a(data, location, out logMean, out logStdDev)` 的 IL 已确认样本标准差分母为 n−1。）
 */
export function crystalBallLogLikelihoodLogNormal(
  values: readonly number[],
  logMean: number,
  logStdDev: number,
  location = 0,
): number {
  if (!(logStdDev > 0) || !Number.isFinite(logMean)) return Number.NEGATIVE_INFINITY;
  if (values.some((value) => !(value > location))) return Number.NEGATIVE_INFINITY;
  const n = values.length;
  return -(n * Math.log(logStdDev * Math.sqrt(2 * Math.PI)) + n * logMean + (n - 1) / 2);
}

function logNormalStatsAt(values: readonly number[], location: number): { logMean: number; logStdDev: number } {
  let sum = 0;
  for (const value of values) sum += Math.log(value - location);
  const logMean = sum / values.length;
  let squared = 0;
  for (const value of values) squared += (Math.log(value - location) - logMean) ** 2;
  return { logMean, logStdDev: Math.sqrt(squared / (values.length - 1)) };
}

function logNormalLogLikelihoodAt(values: readonly number[], location: number): { logMean: number; logStdDev: number; logLikelihood: number } {
  if (values.some((value) => !(value > location))) return { logMean: Number.NaN, logStdDev: Number.NaN, logLikelihood: Number.NEGATIVE_INFINITY };
  const { logMean, logStdDev } = logNormalStatsAt(values, location);
  return { logMean, logStdDev, logLikelihood: crystalBallLogLikelihoodLogNormal(values, logMean, logStdDev, location) };
}

/**
 * 对数正态最大似然（对齐 `Fit.fitLogNormal` + `DstFitLockParameters` 的位置平移语义）：
 * - `locks.location` + `location` 给定则直接在该位置计算（对应 IL 中 GetLockParameter(9) 分支）；
 * - 否则在 `location < min(values)` 上对 `compLnLikeLNormal` 做粗网格 + 黄金分割搜索，
 *   返回位置、对数空间参数、算术空间参数（供项目 canonical lognormal 使用）与对数似然。
 * 同时给出该位置下连续 Anderson-Darling A²（`Fit.calcAndersonDarling` 口径，见 fitting.ts）。
 */
export function fitLogNormalMaximumLikelihood(
  sourceValues: readonly number[],
  options: { location?: number; locks?: CrystalBallFitLock } = {},
): {
  location: number;
  logMean: number;
  logStdDev: number;
  mean: number;
  standardDeviation: number;
  logLikelihood: number;
  andersonDarling: number;
} {
  const values = requireValues(sourceValues, '对数正态最大似然');
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const range = maximum - minimum;
  if (!(range > 0)) throw new Error('对数正态最大似然要求样本非常量。');
  let location: number;
  if (options.locks?.location !== undefined && options.location !== undefined) {
    location = options.location;
    if (!(values.every((value) => value > location))) throw new Error('对数正态最大似然位置参数必须小于所有观测值。');
  } else {
    // 位置区间：(minimum − range, minimum)，两端分别用范围比例收缩避免 log 发散。
    const width = Math.max(range, Math.max(Math.abs(minimum), Math.abs(maximum), 1) * 1e-3);
    const lower = minimum - width * 1024;
    const upper = minimum - Math.max(range * 1e-9, Math.abs(minimum) * 1e-12, Number.EPSILON);
    let bestLocation = upper;
    let bestLikelihood = Number.NEGATIVE_INFINITY;
    // 粗网格（对数间距）先定位单峰区域，再用黄金分割细化。
    const probes = 96;
    for (let index = 0; index < probes; index += 1) {
      const ratio = index / (probes - 1);
      const candidate = lower + (upper - lower) * ratio;
      const { logLikelihood } = logNormalLogLikelihoodAt(values, candidate);
      if (logLikelihood > bestLikelihood) { bestLikelihood = logLikelihood; bestLocation = candidate; }
    }
    let a = Math.max(lower, bestLocation - (upper - lower) / probes * 2);
    let b = Math.min(upper, bestLocation + (upper - lower) / probes * 2);
    const ratio = (Math.sqrt(5) - 1) / 2;
    let c = b - ratio * (b - a);
    let d = a + ratio * (b - a);
    let fc = logNormalLogLikelihoodAt(values, c).logLikelihood;
    let fd = logNormalLogLikelihoodAt(values, d).logLikelihood;
    for (let iteration = 0; iteration < 160; iteration += 1) {
      if (b - a <= 1e-12 * Math.max(1, Math.abs(a) + Math.abs(b))) break;
      if (fc >= fd) { b = d; d = c; fd = fc; c = b - ratio * (b - a); fc = logNormalLogLikelihoodAt(values, c).logLikelihood; }
      else { a = c; c = d; fc = fd; d = a + ratio * (b - a); fd = logNormalLogLikelihoodAt(values, d).logLikelihood; }
    }
    location = (a + b) / 2;
  }
  const { logMean, logStdDev, logLikelihood } = logNormalLogLikelihoodAt(values, location);
  const mean = Math.exp(logMean + logStdDev ** 2 / 2);
  const standardDeviation = Math.sqrt((Math.exp(logStdDev ** 2) - 1) * Math.exp(2 * logMean + logStdDev ** 2));
  const cdf = (value: number) => {
    if (value <= location) return 0;
    const z = (Math.log(value - location) - logMean) / logStdDev;
    return 0.5 * (1 + erfApprox(z / Math.SQRT2));
  };
  let andersonDarling = Number.NaN;
  if (values.length >= 3 && Number.isFinite(logStdDev) && logStdDev > 0) {
    const sorted = [...values].sort((left, right) => left - right);
    let total = 0;
    for (let index = 0; index < sorted.length; index += 1) {
      const leading = 2 * (index + 1) - 1;
      const ascending = Math.max(5e-16, Math.min(1, cdf(sorted[index]!)));
      const descending = Math.max(5e-16, 1 - Math.min(1, cdf(sorted[sorted.length - 1 - index]!)));
      total += leading * (Math.log(ascending) + Math.log(descending));
    }
    andersonDarling = -sorted.length - total / sorted.length;
  }
  return { location, logMean, logStdDev, mean, standardDeviation, logLikelihood, andersonDarling };
}

function erfApprox(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  const t = 1 / (1 + 0.3275911 * x);
  const polynomial = (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - polynomial * Math.exp(-x * x));
}

/**
 * `Decisioneering.OCB.SimKernel.DstFitResult+QualityOfFitType` 枚举（由 `DstFitResult.GetQualityOfFit`
 * 的 IL 分支映射确认，0x06000d83）：
 *   0 = ChiSq, 1 = ChiSqP, 2 = KolmogorovSmirnov, 3 = AndersonDarling,
 *   4 = KolmogorovSmirnovP, 5 = AndersonDarlingP。
 * 无效枚举返回 9e+307（与 IL 初始值一致）。
 */
export type CrystalBallQualityOfFitType =
  | 'chi-square'
  | 'chi-square-p'
  | 'kolmogorov-smirnov'
  | 'anderson-darling'
  | 'kolmogorov-smirnov-p'
  | 'anderson-darling-p';

export const CRYSTAL_BALL_QUALITY_OF_FIT_ENUM: Readonly<Record<number, CrystalBallQualityOfFitType>> = {
  0: 'chi-square',
  1: 'chi-square-p',
  2: 'kolmogorov-smirnov',
  3: 'anderson-darling',
  4: 'kolmogorov-smirnov-p',
  5: 'anderson-darling-p',
};

export type CrystalBallQualityOfFitValues = {
  chiSquare?: number;
  chiSquareP?: number;
  kolmogorovSmirnov?: number;
  kolmogorovSmirnovP?: number;
  andersonDarling?: number;
  andersonDarlingP?: number;
};

/** 与 `DstFitResult.GetQualityOfFit` 相同：按类型取对应统计量或 p 值，缺失时返回 9e+307。 */
export function crystalBallQualityOfFit(type: CrystalBallQualityOfFitType, values: CrystalBallQualityOfFitValues): number {
  const table: Record<CrystalBallQualityOfFitType, number | undefined> = {
    'chi-square': values.chiSquare,
    'chi-square-p': values.chiSquareP,
    'kolmogorov-smirnov': values.kolmogorovSmirnov,
    'kolmogorov-smirnov-p': values.kolmogorovSmirnovP,
    'anderson-darling': values.andersonDarling,
    'anderson-darling-p': values.andersonDarlingP,
  };
  const value = table[type];
  return typeof value === 'number' && Number.isFinite(value) ? value : 9e307;
}

/**
 * 按 Crystal Ball 质量指标对拟合结果排序：p 值类（*‑p）越大越好，统计量类越小越好；
 * 非有限/缺失值排在最后，同分保持原顺序（稳定排序）。
 */
export function rankByCrystalBallQualityOfFit<T extends { id: string; quality: CrystalBallQualityOfFitValues }>(
  items: readonly T[],
  type: CrystalBallQualityOfFitType,
): T[] {
  const higherIsBetter = type.endsWith('-p');
  return items
    .map((item, index) => ({ item, index, value: crystalBallQualityOfFit(type, item.quality) }))
    .sort((left, right) => {
      const leftMissing = left.value >= 9e307;
      const rightMissing = right.value >= 9e307;
      if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
      if (!leftMissing && left.value !== right.value) {
        return higherIsBetter ? right.value - left.value : left.value - right.value;
      }
      return left.index - right.index;
    })
    .map((entry) => entry.item);
}

function accurateDigamma(x: number): number {
  let result = 0;
  let value = x;
  while (value < 12) { result -= 1 / value; value += 1; }
  const inv = 1 / value;
  const inv2 = inv * inv;
  return result + Math.log(value) - inv / 2 - inv2 / 12 + inv2 * inv2 / 120 - inv2 * inv2 * inv2 / 252
    + inv2 ** 4 / 240 - inv2 ** 5 / 132;
}

function accurateTrigamma(x: number): number {
  let result = 0;
  let value = x;
  while (value < 12) { result += 1 / (value * value); value += 1; }
  const inv = 1 / value;
  const inv2 = inv * inv;
  return result + inv + inv2 / 2 + inv2 * inv / 6 - inv2 * inv2 * inv / 30 + inv2 ** 4 / 42 - inv2 ** 4 * inv2 / 30;
}

/**
 * 单位区间 Beta(α, β) 的最大似然形状（Newton 法解 ψ(α)−ψ(α+β)=mean ln y、
 * ψ(β)−ψ(α+β)=mean ln(1−y)）。用于拟合器在样本边界归一化后的形状估计；
 * 不改变项目既有 Beta 矩估计默认行为。
 */
export function fitBetaShapeMaximumLikelihood(values: readonly number[]): { alpha: number; beta: number; logLikelihood: number } {
  const finite = requireValues(values, 'Beta 最大似然');
  if (finite.some((value) => !(value > 0 && value < 1))) throw new Error('Beta 最大似然要求归一化观测值严格位于 (0, 1)。');
  let sumLog = 0;
  let sumLogOneMinus = 0;
  for (const value of finite) { sumLog += Math.log(value); sumLogOneMinus += Math.log(1 - value); }
  const meanLog = sumLog / finite.length;
  const meanLogOneMinus = sumLogOneMinus / finite.length;
  // 矩估计作为初值
  const mean = finite.reduce((sum, value) => sum + value, 0) / finite.length;
  const variance = finite.reduce((sum, value) => sum + (value - mean) ** 2, 0) / finite.length;
  const concentration = Math.max(1e-3, mean * (1 - mean) / Math.max(variance, 1e-12) - 1);
  let alpha = Math.max(1e-3, mean * concentration);
  let beta = Math.max(1e-3, (1 - mean) * concentration);
  const logLikelihoodAt = (a: number, b: number) => {
    if (!(a > 0) || !(b > 0)) return Number.NEGATIVE_INFINITY;
    return (a - 1) * sumLog + (b - 1) * sumLogOneMinus
      - finite.length * (crystalBallLogGamma(a) + crystalBallLogGamma(b) - crystalBallLogGamma(a + b));
  };
  let current = logLikelihoodAt(alpha, beta);
  for (let iteration = 0; iteration < 200; iteration += 1) {
    const digammaSum = accurateDigamma(alpha + beta);
    const gAlpha = accurateDigamma(alpha) - digammaSum - meanLog;
    const gBeta = accurateDigamma(beta) - digammaSum - meanLogOneMinus;
    const trSum = accurateTrigamma(alpha + beta);
    const hAA = accurateTrigamma(alpha) - trSum;
    const hBB = accurateTrigamma(beta) - trSum;
    const hAB = -trSum;
    const det = hAA * hBB - hAB * hAB;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-18) break;
    const stepAlpha = (hBB * gAlpha - hAB * gBeta) / det;
    const stepBeta = (-hAB * gAlpha + hAA * gBeta) / det;
    // 保证形状保持为正并做回溯线搜索
    let scaleStep = 1;
    let accepted = false;
    for (let line = 0; line < 40; line += 1) {
      const nextAlpha = alpha - scaleStep * stepAlpha;
      const nextBeta = beta - scaleStep * stepBeta;
      if (nextAlpha > 0 && nextBeta > 0 && Number.isFinite(nextAlpha) && Number.isFinite(nextBeta)) {
        const candidate = logLikelihoodAt(nextAlpha, nextBeta);
        if (candidate > current) {
          alpha = nextAlpha; beta = nextBeta; current = candidate; accepted = true; break;
        }
      }
      scaleStep /= 2;
    }
    if (!accepted) break;
    if (Math.abs(scaleStep * stepAlpha) + Math.abs(scaleStep * stepBeta) < 1e-12 * Math.max(1, alpha + beta)) break;
  }
  return { alpha, beta, logLikelihood: current };
}

/**
 * 3 参数三角分布最大似然：端点固定为样本最小/最大值（与 `Fit.fitTriangular` 的 [min, mode, max] 语义一致），
 * 在 (min, max) 内搜索最可能值 mode 使三角分布对数似然最大（粗网格 + 黄金分割）。
 */
export function fitTriangularMaximumLikelihood(
  sourceValues: readonly number[],
): { minimum: number; likeliest: number; maximum: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '三角分布最大似然');
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (const value of values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); }
  if (!(maximum > minimum)) throw new Error('三角分布最大似然要求样本非常量。');
  const width = maximum - minimum;
  const n = values.length;
  const logLikelihoodAt = (mode: number) => {
    if (!(mode > minimum && mode < maximum)) return Number.NEGATIVE_INFINITY;
    let total = n * (Math.log(2) - Math.log(width));
    for (const value of values) {
      if (value === minimum || value === maximum) {
        // 端点密度为 0 → 对数似然 -∞；Crystal Ball 端点取样本极值时对端点值使用极限侧密度近似。
        total += value <= mode ? Math.log(Math.max(value - minimum, Number.MIN_VALUE)) - Math.log(mode - minimum)
          : Math.log(Math.max(maximum - value, Number.MIN_VALUE)) - Math.log(maximum - mode);
      } else if (value <= mode) {
        total += Math.log(value - minimum) - Math.log(mode - minimum);
      } else {
        total += Math.log(maximum - value) - Math.log(maximum - mode);
      }
    }
    return total;
  };
  // 粗网格：在样本唯一值及线性网格上取候选 mode，再做黄金分割细化。
  const candidates = new Set<number>();
  const gridCount = 200;
  for (let index = 1; index < gridCount; index += 1) {
    const candidate = minimum + width * index / gridCount;
    if (candidate > minimum && candidate < maximum) candidates.add(candidate);
  }
  for (const value of values) {
    if (value > minimum && value < maximum) candidates.add(value);
  }
  let bestMode = (minimum + maximum) / 2;
  let bestLikelihood = logLikelihoodAt(bestMode);
  for (const candidate of candidates) {
    const likelihood = logLikelihoodAt(candidate);
    if (likelihood > bestLikelihood) { bestLikelihood = likelihood; bestMode = candidate; }
  }
  let lower = Math.max(minimum + width * 1e-12, bestMode - width / 100);
  let upper = Math.min(maximum - width * 1e-12, bestMode + width / 100);
  const ratio = (Math.sqrt(5) - 1) / 2;
  let c = upper - ratio * (upper - lower);
  let d = lower + ratio * (upper - lower);
  let fc = logLikelihoodAt(c);
  let fd = logLikelihoodAt(d);
  for (let iteration = 0; iteration < 160; iteration += 1) {
    if (upper - lower <= 1e-12 * Math.max(1, Math.abs(lower) + Math.abs(upper))) break;
    if (fc >= fd) { upper = d; d = c; fd = fc; c = upper - ratio * (upper - lower); fc = logLikelihoodAt(c); }
    else { lower = c; c = d; fc = fd; d = lower + ratio * (upper - lower); fd = logLikelihoodAt(d); }
  }
  const mode = Math.max(minimum, Math.min(maximum, (lower + upper) / 2));
  const finalLikelihood = logLikelihoodAt(mode);
  return { minimum, likeliest: mode, maximum, logLikelihood: finalLikelihood > bestLikelihood ? finalLikelihood : bestLikelihood };
}

function roundHalfToEven(value: number): number {
  const lower = Math.floor(value);
  const fraction = value - lower;
  if (fraction > 0.5) return lower + 1;
  if (fraction < 0.5) return lower;
  return lower % 2 === 0 ? lower : lower + 1;
}

/**
 * `Fit.fitPoisson`（`0x060012a9`）：IL 末尾 `params[0] = field 0x4000817`（样本均值）。
 * 返回 λ = mean 与对应 Poisson 对数似然（Γ(x+1) 用 OcbMath.Gammln 口径）。
 */
export function fitPoissonMaximumLikelihood(sourceValues: readonly number[]): { lambda: number; logLikelihood: number } {
  const values = requireValues(sourceValues, 'Poisson 最大似然');
  if (values.some((value) => !(Number.isInteger(value) && value >= 0))) throw new Error('Poisson 最大似然要求非负整数观测值。');
  const lambda = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (lambda === 0) return { lambda, logLikelihood: 0 };
  let logLikelihood = 0;
  for (const value of values) logLikelihood += value * Math.log(lambda) - lambda - crystalBallLogGamma(value + 1);
  return { lambda, logLikelihood };
}

/**
 * `Fit.fitGeometric`（`0x060012a7`）：IL 末尾 `params[0] = 1.0 / 样本均值`（从 1 起计）。
 */
export function fitGeometricMaximumLikelihood(sourceValues: readonly number[]): { probability: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '几何分布最大似然');
  if (values.some((value) => !(Number.isInteger(value) && value >= 1))) throw new Error('几何分布最大似然要求至少为 1 的整数观测值。');
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const probability = 1 / mean;
  if (!(probability > 0 && probability <= 1)) throw new Error('几何分布成功概率超出 (0, 1]。');
  const sum = values.reduce((total, value) => total + value, 0);
  // L = n·ln(p) + (Σx − n)·ln(1−p)
  const logLikelihood = probability === 1
    ? (sum === values.length ? 0 : Number.NEGATIVE_INFINITY)
    : values.length * Math.log(probability) + (sum - values.length) * Math.log(1 - probability);
  return { probability, logLikelihood };
}

/**
 * `Fit.fitYesNo`（`0x060012a4`）：IL 末尾 `params[0] = 样本均值`（0/1 编码的成功概率）。
 */
export function fitYesNoMaximumLikelihood(sourceValues: readonly number[]): { probability: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '是-否分布最大似然');
  if (values.some((value) => value !== 0 && value !== 1)) throw new Error('是-否分布最大似然要求 0/1 观测值。');
  const successes = values.reduce((sum, value) => sum + value, 0);
  const probability = successes / values.length;
  const failures = values.length - successes;
  const logLikelihood = (successes === 0 ? 0 : successes * Math.log(probability))
    + (failures === 0 ? 0 : failures * Math.log(1 - probability));
  return { probability, logLikelihood };
}

/**
 * `Fit.fitDiscreteUniform`（`0x060012a5`）：IL 末尾
 *   step = (max − min) / (n + 1)；
 *   params[0] = Round(min − step, 0)，params[1] = Round(max + step, 0)（.NET Math.Round 默认银行家舍入）。
 */
export function fitDiscreteUniformMaximumLikelihood(sourceValues: readonly number[]): {
  minimum: number;
  maximum: number;
  logLikelihood: number;
} {
  const values = requireValues(sourceValues, '离散均匀分布最大似然');
  if (values.some((value) => !(Number.isInteger(value)))) throw new Error('离散均匀分布最大似然要求整数观测值。');
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  for (const value of values) { minimum = Math.min(minimum, value); maximum = Math.max(maximum, value); }
  const step = (maximum - minimum) / (values.length + 1);
  let low = roundHalfToEven(minimum - step);
  let high = roundHalfToEven(maximum + step);
  if (high < low) [low, high] = [high, low];
  const support = high - low + 1;
  const logLikelihood = support > 0 && values.every((value) => value >= low && value <= high)
    ? -values.length * Math.log(support)
    : Number.NEGATIVE_INFINITY;
  return { minimum: low, maximum: high, logLikelihood };
}

function studentLogLikelihood(values: readonly number[], midpoint: number, scale: number, df: number): number {
  if (!(scale > 0)) return Number.NEGATIVE_INFINITY;
  const constant = crystalBallLogGamma((df + 1) / 2) - crystalBallLogGamma(df / 2)
    - 0.5 * Math.log(df * Math.PI) - Math.log(scale);
  let total = values.length * constant;
  for (const value of values) {
    const z = (value - midpoint) / scale;
    total -= ((df + 1) / 2) * Math.log1p((z * z) / df);
  }
  return total;
}

function profileStudentLocationScale(values: readonly number[], df: number): { midpoint: number; scale: number; logLikelihood: number } {
  let midpoint = [...values].sort((left, right) => left - right)[Math.floor(values.length / 2)]!;
  const variance = values.reduce((sum, value) => sum + (value - midpoint) ** 2, 0) / values.length;
  let scale = Math.sqrt(variance * (df > 2 ? (df - 2) / df : 1)) || 1;
  const maxIterations = 120;
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    // E 步权重 w_i = (ν+1)/(ν + z_i²)
    let weightSum = 0;
    let weightedPosition = 0;
    for (const value of values) {
      const z = (value - midpoint) / scale;
      const weight = (df + 1) / (df + z * z);
      weightSum += weight;
      weightedPosition += weight * value;
    }
    const nextMidpoint = weightSum > 0 ? weightedPosition / weightSum : midpoint;
    let scaleSum = 0;
    for (const value of values) {
      const delta = value - nextMidpoint;
      scaleSum += (delta * delta) * (scale * scale) / (df * scale * scale + delta * delta);
    }
    const nextScale = Math.sqrt(Math.max((df + 1) / values.length * scaleSum, 1e-300));
    const change = Math.abs(nextMidpoint - midpoint) + Math.abs(nextScale - scale);
    midpoint = nextMidpoint;
    scale = Number.isFinite(nextScale) && nextScale > 0 ? nextScale : scale;
    if (change <= 1e-10 * Math.max(1, Math.abs(midpoint) + scale)) break;
  }
  return { midpoint, scale, logLikelihood: studentLogLikelihood(values, midpoint, scale, df) };
}

/**
 * 学生 t 最大似然（对齐 `Fit.fitStudent` 的 1..30 自由度域与黄金分割搜索结构：
 * IL 常量 `1.0`/`30.0`、φ 步长 `0.61803`/`0.38197`、收敛 `0.001`）。
 * 对每个整数自由度用迭代重加权求位置/尺度剖面 MLE，取对数似然最大的自由度。
 */
export function fitStudentMaximumLikelihood(
  sourceValues: readonly number[],
): { midpoint: number; scale: number; degreesOfFreedom: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '学生 t 最大似然');
  // 起始自由度 2..30 粗筛，再在最优附近细化；全 1..30 整数避免依赖初始值。
  let best = { midpoint: 0, scale: 1, degreesOfFreedom: 1, logLikelihood: Number.NEGATIVE_INFINITY };
  for (let df = 1; df <= 30; df += 1) {
    const candidate = profileStudentLocationScale(values, df);
    if (candidate.logLikelihood > best.logLikelihood) {
      best = { ...candidate, degreesOfFreedom: df };
    }
  }
  return best;
}

function logCombination(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n) return Number.NEGATIVE_INFINITY;
  return crystalBallLogGamma(n + 1) - crystalBallLogGamma(k + 1) - crystalBallLogGamma(n - k + 1);
}

/**
 * `Fit.compLnLikeHypergeo(ref double[] data, int successes, int trials, int population)`（`0x060012ac`）：
 * IL 校验 `successes >= 0`、`trials < population`、`population <= 100000`、`trials >= 5e-16`、`successes <= population`，
 * 然后对每个观测构造超几何分布对象并累加 `Math.Log(PMF(x))`。
 * 本实现按 `ln C(K,x) + ln C(N−K, n−x) − ln C(N,n)` 计算（Γ 用 Crystal Ball Gammln 口径）。
 */
export function crystalBallLogLikelihoodHypergeometric(
  values: readonly number[],
  successes: number,
  trials: number,
  population: number,
): number {
  if (![successes, trials, population].every(Number.isInteger)) return Number.NaN;
  if (successes < 0 || trials >= population || population > 100000 || successes > population || trials < 1) return Number.NaN;
  const failed = population - successes;
  let total = 0;
  for (const value of values) {
    if (!Number.isInteger(value)) return Number.NaN;
    const x = value;
    if (x < Math.max(0, trials - failed) || x > Math.min(trials, successes)) return Number.NEGATIVE_INFINITY;
    const term = logCombination(successes, x) + logCombination(failed, trials - x) - logCombination(population, trials);
    if (!Number.isFinite(term)) return Number.NEGATIVE_INFINITY;
    total += term;
  }
  return total;
}

/**
 * 对应 `fitHypergeo`（`0x060012aa`）在固定 `trials` / `population` 下用 `compLnLikeHypergeo`
 * 搜索整数成功数的做法：在可行整数区间上最大化 `crystalBallLogLikelihoodHypergeometric`（单峰，二分比较 f(s) 与 f(s+1)）。
 */
export function fitHypergeometricMaximumLikelihood(
  sourceValues: readonly number[],
  design: { trials: number; population: number },
): { successes: number; trials: number; population: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '超几何最大似然');
  if (values.some((value) => !(Number.isInteger(value) && value >= 0))) throw new Error('超几何最大似然要求非负整数观测值。');
  const { trials, population } = design;
  if (!Number.isInteger(trials) || !Number.isInteger(population) || trials < 1 || trials >= population || population > 100000) {
    throw new Error('超几何最大似然要求有效整数 trials/population（trials < population ≤ 100000）。');
  }
  const minObserved = Math.min(...values);
  const maxObserved = Math.max(...values);
  let lower = maxObserved;
  let upper = population - trials + minObserved;
  if (lower > upper) throw new Error('超几何固定参数无法覆盖观测值范围。');
  lower = Math.max(0, lower);
  upper = Math.min(population, upper);
  const objective = (successes: number) => crystalBallLogLikelihoodHypergeometric(values, successes, trials, population);
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    const current = objective(middle);
    const next = objective(middle + 1);
    if (next > current) lower = middle + 1;
    else upper = middle;
  }
  return { successes: lower, trials, population, logLikelihood: objective(lower) };
}

/**
 * 二项分布最大似然（对应 `fitBinomial`（`0x060012a6`）的 `p = mean/n`、`n = Round(mean/p)` 结构）：
 * - 给定 trials 时 p = Σx / (n·N)；
 * - 未给定 trials 时在 `[max(values), max(1000, max(values)·10)]` 上用剖面似然搜索整数 n。
 */
export function fitBinomialMaximumLikelihood(
  sourceValues: readonly number[],
  options: { trials?: number } = {},
): { trials: number; probability: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '二项最大似然');
  if (values.some((value) => !(Number.isInteger(value) && value >= 0))) throw new Error('二项最大似然要求非负整数观测值。');
  const sum = values.reduce((total, value) => total + value, 0);
  const n = values.length;
  const maxObserved = Math.max(...values);
  const logLikelihoodAt = (trials: number) => {
    if (!Number.isInteger(trials) || trials < Math.max(1, maxObserved)) return Number.NEGATIVE_INFINITY;
    const probability = sum / (trials * n);
    if (!(probability >= 0 && probability <= 1)) return Number.NEGATIVE_INFINITY;
    let total = 0;
    for (const value of values) {
      total += logCombination(trials, value);
    }
    total += sum * (probability > 0 ? Math.log(probability) : 0);
    const failures = trials * n - sum;
    total += failures * (probability < 1 ? Math.log(1 - probability) : 0);
    return total;
  };
  if (options.trials !== undefined) {
    const trials = options.trials;
    if (!Number.isInteger(trials) || trials < maxObserved) throw new Error('二项最大似然 trials 必须是不小于最大观测值的整数。');
    return { trials, probability: sum / (trials * n), logLikelihood: logLikelihoodAt(trials) };
  }
  const upper = Math.max(1000, maxObserved * 10);
  let bestTrials = Math.max(1, maxObserved);
  let bestLikelihood = logLikelihoodAt(bestTrials);
  for (let trials = bestTrials; trials <= upper; trials += 1) {
    const likelihood = logLikelihoodAt(trials);
    if (likelihood > bestLikelihood) { bestLikelihood = likelihood; bestTrials = trials; }
  }
  return { trials: bestTrials, probability: sum / (bestTrials * n), logLikelihood: bestLikelihood };
}

function negativeBinomialLogLikelihood(values: readonly number[], probability: number, shape: number): number {
  if (!(probability > 0 && probability <= 1) || !Number.isInteger(shape) || shape < 1) return Number.NEGATIVE_INFINITY;
  if (values.some((value) => value < shape)) return Number.NEGATIVE_INFINITY;
  let total = 0;
  for (const value of values) {
    // PMF(x) = C(x−1, r−1) p^r (1−p)^(x−r), x ≥ r（试验总数口径）
    total += crystalBallLogGamma(value) - crystalBallLogGamma(shape) - crystalBallLogGamma(value - shape + 1)
      + shape * Math.log(probability);
    if (value > shape) total += (value - shape) * Math.log1p(-probability);
  }
  return total;
}

/**
 * 负二项分布最大似然（对应 `fitNegBinomial`（`0x060012a8`）的矩初值结构）：
 * - IL 初值：`r = (int)(mean² / (mean + variance))`（LimitInt 1..1000000），`p = LimitReal(r / mean, 0.01, 0.99)`；
 * - 在结果上按 `PMF(x)=C(x−1,r−1) p^r (1−p)^(x−r)` 做整数 `r` 的剖面似然搜索（给定 `r` 时 `p = r / mean` 为
 *   MLE），并支持 `locks.shape` / `locks.probability` 分别锁定形状或成功概率。
 */
export function fitNegativeBinomialMaximumLikelihood(
  sourceValues: readonly number[],
  options: {
    shape?: number;
    probability?: number;
    locks?: { shape?: boolean; probability?: boolean };
  } = {},
): { probability: number; shape: number; logLikelihood: number } {
  const values = requireValues(sourceValues, '负二项最大似然');
  if (values.some((value) => !(Number.isInteger(value) && value >= 1))) throw new Error('负二项最大似然要求至少为 1 的整数观测值。');
  const n = values.length;
  const sum = values.reduce((total, value) => total + value, 0);
  const mean = sum / n;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / Math.max(1, n - 1);
  const minimum = Math.min(...values);
  const momentShape = Math.max(1, Math.min(1_000_000, Math.round((mean * mean) / Math.max(mean + variance, 1e-300))));
  const lockedShape = options.locks?.shape && options.shape !== undefined ? Math.round(options.shape) : undefined;
  const lockedProbability = options.locks?.probability && options.probability !== undefined ? options.probability : undefined;
  if (lockedShape !== undefined && !(lockedShape >= 1)) throw new Error('负二项最大似然形状必须是正整数。');
  if (lockedProbability !== undefined && !(lockedProbability > 0 && lockedProbability <= 1)) throw new Error('负二项最大似然概率必须在 (0, 1]。');

  const objective = (shape: number): { probability: number; logLikelihood: number } => {
    if (!Number.isInteger(shape) || shape < 1 || shape > minimum) return { probability: Number.NaN, logLikelihood: Number.NEGATIVE_INFINITY };
    const probability = lockedProbability ?? Math.min(1, Math.max(1e-6, shape / mean));
    return { probability, logLikelihood: negativeBinomialLogLikelihood(values, probability, shape) };
  };

  let shape: number;
  if (lockedShape !== undefined) {
    shape = lockedShape;
  } else {
    // 在 [1, minimum] 上对单峰剖面对数似然做整数二分搜索（比较 f(r) 与 f(r+1)）。
    let lower = 1;
    let upper = minimum;
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      const current = objective(middle).logLikelihood;
      const next = objective(middle + 1).logLikelihood;
      if (next > current) lower = middle + 1;
      else upper = middle;
    }
    shape = lower;
    // 若矩初值在搜索域内且更优（防御极端样本），以矩初值附近再核对一次。
    if (momentShape >= 1 && momentShape <= minimum) {
      const momentValue = objective(momentShape).logLikelihood;
      if (momentValue > objective(shape).logLikelihood) shape = momentShape;
    }
  }
  const best = objective(shape);
  return { probability: best.probability, shape, logLikelihood: lockedProbability !== undefined
    ? negativeBinomialLogLikelihood(values, lockedProbability, shape)
    : best.logLikelihood };
}
