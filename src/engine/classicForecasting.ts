/**
 * Crystal Ball Predictor 经典预测法参考实现。
 *
 * 对应 `Decisioneering.OCB.Predictor.Algorithms.ClassicMethods` 命名空间：
 * - SingleExponentialSmoothingMethod / DoubleExponentialSmoothingMethod
 * - SingleMovingAverageMethod / DoubleMovingAverageMethod
 * - HoltWintersAdditiveMethod / HoltWintersMultiplicativeMethod
 * - DampedTrendNonSeasonalMethod / DampedTrendAdditiveSeasonalMethod / DampedTrendMultiplicativeSeasonalMethod
 * 以及 `Algorithms.ARIMA.BoxCoxTransformation`。
 *
 * 本模块是独立的纯函数参考实现（确定性、无随机源），便于单元测试与后续接入
 * `timeSeries.ts` 的 `forecastTimeSeries` 派发。参数优化采用确定性网格 + 局部
 * 精修，不宣称与 Oracle Optimizer 逐位一致（与项目既有说明一致）。
 */

/** 一步预测与多步外推的通用返回形状。 */
export type ClassicForecastFit = {
  /** 一步（one-step-ahead）拟合值，长度与输入一致，首期为观测值本身。 */
  fitted: number[];
  /** 平滑水平序列。 */
  level: number[];
  /** 平滑趋势序列（无趋势方法为空）。 */
  trend?: number[];
  /** 季节指数序列（无季节方法为空）。 */
  seasonal?: number[];
  /** 未来 horizon 期预测。 */
  forecast: number[];
  /** 一步预测误差平方和（SSE）。 */
  sse: number;
};

function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sse(values: readonly number[], fitted: readonly number[]): number {
  let sum = 0;
  let compensation = 0;
  for (let index = 1; index < values.length; index += 1) {
    const error = values[index] - fitted[index];
    const corrected = error * error - compensation;
    const next = sum + corrected;
    compensation = next - sum - corrected;
    sum = next;
  }
  return sum;
}

/** 在 [lo, hi] 上做确定性网格 + 逐步减半步长的局部精修。 */
function refine(
  evaluate: (coords: number[]) => number,
  lower: readonly number[],
  upper: readonly number[],
  gridStep = 0.1,
  rounds = 6,
): number[] {
  const dimension = lower.length;
  let best: number[] = lower.map((value, index) => (value + upper[index]) / 2);
  let bestScore = evaluate(best);
  let step = gridStep;
  for (let round = 0; round < rounds; round += 1) {
    let improved = true;
    while (improved) {
      improved = false;
      for (let index = 0; index < dimension; index += 1) {
        for (const direction of [-1, 1]) {
          const candidate = [...best];
          candidate[index] = Math.min(upper[index], Math.max(lower[index], candidate[index] + direction * step));
          const score = evaluate(candidate);
          if (Number.isFinite(score) && score < bestScore) {
            best = candidate;
            bestScore = score;
            improved = true;
          }
        }
      }
    }
    step /= 2;
  }
  return best;
}

// ---------------------------------------------------------------------------
// 单指数平滑（SingleExponentialSmoothingMethod）
// ---------------------------------------------------------------------------

export type SingleExponentialSmoothingFit = ClassicForecastFit & { alpha: number };

export function fitSingleExponentialSmoothing(values: readonly number[], horizon = 1, alpha?: number): SingleExponentialSmoothingFit {
  if (values.length < 2) throw new Error('单指数平滑至少需要 2 个观测值。');
  const optimum = alpha === undefined
    ? refine(([candidate]) => singleExponentialPass(values, candidate).sse, [0.01], [0.99])[0]
    : alpha;
  return singleExponentialPass(values, optimum, horizon);
}

function singleExponentialPass(values: readonly number[], alpha: number, horizon = 1): SingleExponentialSmoothingFit {
  let level = values[0]!;
  const levelSeries = [level];
  const fitted = [values[0]!];
  for (let index = 1; index < values.length; index += 1) {
    fitted.push(level);
    level = alpha * values[index]! + (1 - alpha) * level;
    levelSeries.push(level);
  }
  const forecast = Array.from({ length: horizon }, () => level);
  return { alpha, fitted, level: levelSeries, forecast, sse: sse(values, fitted) };
}

// ---------------------------------------------------------------------------
// 双重移动平均（DoubleMovingAverageMethod）
// ---------------------------------------------------------------------------

export type DoubleMovingAverageFit = ClassicForecastFit & { window: number; slope: number };

export function fitDoubleMovingAverage(values: readonly number[], window: number, horizon = 1): DoubleMovingAverageFit {
  if (!Number.isSafeInteger(window) || window < 2 || window >= values.length) {
    throw new Error('双重移动平均窗口必须是 2 至 n-1 的整数。');
  }
  const first = movingAverageSeries(values, window);
  const second = movingAverageSeries(first, window);
  const a = 2 * first[first.length - 1]! - second[second.length - 1]!;
  const slope = (2 / (window - 1)) * (first[first.length - 1]! - second[second.length - 1]!);
  const fitted = values.map((value, index) => {
    if (index === 0) return value;
    // 一步预测使用截至 index-1 的移动平均；first 的第 k 项对应窗口结束于 k + window - 1。
    const firstIndex = index - window;
    if (firstIndex < 0 || firstIndex >= first.length) return value;
    const f = first[firstIndex]!;
    // second 的第 k 项对应 first 的窗口结束于 k + window - 1。
    const secondIndex = firstIndex - window + 1;
    if (secondIndex < 0 || secondIndex >= second.length) return f;
    return 2 * f - second[secondIndex]!;
  });
  const forecast = Array.from({ length: horizon }, (_, index) => a + slope * (index + 1));
  return { window, slope, fitted, level: first, forecast, sse: sse(values, fitted) };
}

function movingAverageSeries(values: readonly number[], window: number): number[] {
  const result: number[] = [];
  for (let end = window; end <= values.length; end += 1) {
    result.push(mean(values.slice(end - window, end)));
  }
  return result;
}

// ---------------------------------------------------------------------------
// Holt-Winters（HoltWintersAdditiveMethod / HoltWintersMultiplicativeMethod）
// ---------------------------------------------------------------------------

export type HoltWintersVariant = 'additive' | 'multiplicative';

export type HoltWintersFit = ClassicForecastFit & {
  variant: HoltWintersVariant;
  alpha: number;
  beta: number;
  gamma: number;
  seasonLength: number;
};

export function fitHoltWinters(
  values: readonly number[],
  seasonLength: number,
  variant: HoltWintersVariant = 'additive',
  horizon = 1,
): HoltWintersFit {
  if (!Number.isSafeInteger(seasonLength) || seasonLength < 2) throw new Error('Holt-Winters 季节周期必须是 ≥2 的整数。');
  if (values.length < 2 * seasonLength) throw new Error('Holt-Winters 至少需要两个完整季节周期的观测值。');
  const lower = variant === 'additive' ? [0.01, 0.01, 0.01] : [0.01, 0.01, 0.01];
  const upper = [0.99, 0.99, 0.99];
  const optimum = refine((coords) => holtWintersPass(values, seasonLength, variant, coords[0]!, coords[1]!, coords[2]!).sse, lower, upper, 0.1, 5);
  const fit = holtWintersPass(values, seasonLength, variant, optimum[0]!, optimum[1]!, optimum[2]!, horizon);
  if (!fit.sse || !fit.fitted.every(Number.isFinite)) throw new Error('Holt-Winters 参数优化未生成有限结果。');
  return fit;
}

function holtWintersPass(values: readonly number[], seasonLength: number, variant: HoltWintersVariant, alpha: number, beta: number, gamma: number, horizon = 1): HoltWintersFit {
  // 经典初始化：用前两个季节周期估计初始水平、趋势与季节分量。
  const firstSeason = values.slice(0, seasonLength);
  const secondSeason = values.slice(seasonLength, 2 * seasonLength);
  const level0 = mean(firstSeason);
  const trend0 = (mean(secondSeason) - mean(firstSeason)) / seasonLength;
  const rawSeasonal = firstSeason.map((value, index) => {
    const centered = value - (level0 + trend0 * (index + 0.5 - seasonLength / 2));
    return variant === 'additive' ? centered : value / level0;
  });
  let level = level0;
  let trend = trend0;
  const seasonal = [...rawSeasonal];
  const levelSeries: number[] = [];
  const trendSeries: number[] = [];
  const seasonalSeries: number[] = [];
  const fitted = [values[0]!];
  for (let index = 0; index < values.length; index += 1) {
    const seasonalIndex = index % seasonLength;
    const priorSeasonal = seasonal[seasonalIndex]!;
    const oneStep = variant === 'additive' ? level + trend + priorSeasonal : (level + trend) * priorSeasonal;
    if (index > 0) fitted.push(oneStep);
    const observed = values[index]!;
    const newLevel = variant === 'additive'
      ? alpha * (observed - priorSeasonal) + (1 - alpha) * (level + trend)
      : alpha * (observed / priorSeasonal) + (1 - alpha) * (level + trend);
    const newTrend = beta * (newLevel - level) + (1 - beta) * trend;
    const newSeasonal = variant === 'additive'
      ? gamma * (observed - newLevel) + (1 - gamma) * priorSeasonal
      : gamma * (observed / newLevel) + (1 - gamma) * priorSeasonal;
    level = newLevel;
    trend = newTrend;
    seasonal[seasonalIndex] = newSeasonal;
    levelSeries.push(level);
    trendSeries.push(trend);
    seasonalSeries.push(newSeasonal);
  }
  const forecast = Array.from({ length: horizon }, (_, offset) => {
    const seasonIndex = (values.length + offset) % seasonLength;
    const s = seasonal[seasonIndex]!;
    const base = level + trend * (offset + 1);
    return variant === 'additive' ? base + s : base * s;
  });
  return { variant, alpha, beta, gamma, seasonLength, fitted, level: levelSeries, trend: trendSeries, seasonal: seasonalSeries, forecast, sse: sse(values, fitted) };
}

// ---------------------------------------------------------------------------
// 阻尼趋势（DampedTrendNonSeasonalMethod，非季节 Holt + 阻尼 φ）
// ---------------------------------------------------------------------------

export type DampedTrendFit = ClassicForecastFit & { alpha: number; beta: number; phi: number };

export function fitDampedTrend(values: readonly number[], horizon = 1): DampedTrendFit {
  if (values.length < 3) throw new Error('阻尼趋势至少需要 3 个观测值。');
  const optimum = refine(
    (coords) => dampedTrendPass(values, coords[0]!, coords[1]!, coords[2]!).sse,
    [0.01, 0.01, 0.8],
    [0.99, 0.99, 0.999],
    0.1,
    5,
  );
  return dampedTrendPass(values, optimum[0]!, optimum[1]!, optimum[2]!, horizon);
}

function dampedTrendPass(values: readonly number[], alpha: number, beta: number, phi: number, horizon = 1): DampedTrendFit {
  let level = values[0]!;
  let trend = values[1]! - values[0]!;
  const levelSeries = [level];
  const trendSeries = [trend];
  const fitted = [values[0]!];
  for (let index = 1; index < values.length; index += 1) {
    const previousLevel = level;
    fitted.push(previousLevel + phi * trend);
    level = alpha * values[index]! + (1 - alpha) * (previousLevel + phi * trend);
    trend = beta * (level - previousLevel) + (1 - beta) * phi * trend;
    levelSeries.push(level);
    trendSeries.push(trend);
  }
  const forecast = Array.from({ length: horizon }, (_, offset) => {
    if (phi >= 1) return level + trend * (offset + 1);
    return level + trend * phi * (1 - phi ** (offset + 1)) / (1 - phi);
  });
  return { alpha, beta, phi, fitted, level: levelSeries, trend: trendSeries, forecast, sse: sse(values, fitted) };
}

// ---------------------------------------------------------------------------
// Box-Cox 变换（ARIMAOptionBoxCoxType：Optimize / Log / Square / Custom / None）
// ---------------------------------------------------------------------------

/** Box-Cox 幂变换 y^(λ) = (x^λ - 1)/λ（λ=0 时为 ln x）。要求 x > 0。 */
export function boxCoxTransform(value: number, lambda: number): number {
  if (!(value > 0)) return Number.NaN;
  if (Math.abs(lambda) < 1e-12) return Math.log(value);
  return (value ** lambda - 1) / lambda;
}

/** Box-Cox 逆变换。要求 λ·y + 1 > 0（λ≠0）或任意 y（λ=0）。 */
export function boxCoxInverse(value: number, lambda: number): number {
  if (Math.abs(lambda) < 1e-12) return Math.exp(value);
  const base = lambda * value + 1;
  if (base <= 0) return Number.NaN;
  return base ** (1 / lambda);
}

/**
 * 在网格上做 Box-Cox λ 的极大似然估计（忽略常数项）：
 * L(λ) = -(n/2)·ln(SSE(λ)/n) + (λ-1)·Σ ln xᵢ。
 */
export function estimateBoxCoxLambda(values: readonly number[]): number {
  const positive = values.filter((value) => value > 0);
  if (positive.length < 2) return Number.NaN;
  const logSum = positive.reduce((sum, value) => sum + Math.log(value), 0);
  let bestLambda = 1;
  let bestScore = -Infinity;
  for (let lambda = -1; lambda <= 2 + 1e-9; lambda += 0.1) {
    const transformed = positive.map((value) => boxCoxTransform(value, lambda));
    const center = mean(transformed);
    const variance = transformed.reduce((sum, value) => sum + (value - center) ** 2, 0) / transformed.length;
    if (!(variance > 0) || !Number.isFinite(variance)) continue;
    const score = -(positive.length / 2) * Math.log(variance) + (lambda - 1) * logSum;
    if (score > bestScore) {
      bestScore = score;
      bestLambda = lambda;
    }
  }
  return bestLambda;
}
