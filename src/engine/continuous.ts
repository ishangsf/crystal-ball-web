import { logGamma, regularizedGammaQ } from './gamma';
import type { DistributionDefinition } from './types';

type Gamma = Extract<DistributionDefinition, { type: 'gamma' }>;
type Pert = Extract<DistributionDefinition, { type: 'beta-pert' }>;

export function validGammaShape(shape: number) {
  return Number.isFinite(shape) && shape > 0.05 && shape < 1e6;
}

export function pertAsBeta({ minimum, likeliest, maximum }: Pert) {
  const width = maximum - minimum;
  return {
    type: 'beta' as const, minimum, maximum,
    alpha: 1 + 4 * ((likeliest - minimum) / width),
    beta: 1 + 4 * ((maximum - likeliest) / width),
  };
}

export function pertDensity(d: Pert, x: number) {
  const { minimum, maximum, alpha, beta } = pertAsBeta(d);
  if (x < minimum || x > maximum) return 0;
  const width = maximum - minimum;
  if (x === minimum || x === maximum) return x === d.likeliest ? 5 / width : 0;
  return Math.exp((alpha - 1) * Math.log((x - minimum) / width)
    + (beta - 1) * Math.log((maximum - x) / width)
    + logGamma(alpha + beta) - logGamma(alpha) - logGamma(beta) - Math.log(width));
}

export function gammaCdf({ location, scale, shape }: Gamma, x: number, survival = false) {
  const value = (x - location) / scale;
  if (value <= 0) return survival ? 1 : 0;
  if (value === Infinity) return survival ? 0 : 1;
  return regularizedGammaQ(shape, value, !survival);
}

export function gammaDensity({ location, scale, shape }: Gamma, x: number) {
  if (x < location) return 0;
  if (x === location) return shape === 1 ? 1 / scale : shape < 1 ? Infinity : 0;
  const value = (x - location) / scale;
  if (value === Infinity) return 0;
  return Math.exp((shape - 1) * Math.log(value) - value - logGamma(shape) - Math.log(scale));
}

// Search on a log scale so a very small shape retains relative accuracy at the lower tail.
// Evaluate the smaller probability directly at each step instead of subtracting it from 1.
export function inverseGamma({ location, scale, shape }: Gamma, probability: number) {
  if (probability === 0) return location;
  const p = Math.min(probability, 1 - Number.EPSILON / 2);
  if (shape === 1) return location - scale * Math.log1p(-p);
  const reached = (x: number) => {
    const tail = regularizedGammaQ(shape, x, p <= 0.5);
    if (!Number.isFinite(tail)) throw new Error('Gamma 累积概率求解未收敛。');
    return p <= 0.5 ? tail >= p : tail <= 1 - p;
  };
  let upper = Math.max(1, shape);
  while (!reached(upper)) {
    upper *= 2;
    if (!Number.isFinite(upper)) throw new Error('Gamma 分位数超出数值范围。');
  }
  let lo = Math.log(Number.MIN_VALUE);
  let hi = Math.log(upper);
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (reached(Math.exp(mid))) hi = mid;
    else lo = mid;
  }
  return location + scale * Math.exp(hi);
}

const CONTINUED_FRACTION_MINIMUM = 1e-300;
const NUMERICAL_EPSILON = 3e-14;

export function betaContinuedFraction(alpha: number, beta: number, value: number, limit = 200): number {
  const total = alpha + beta;
  const alphaPlusOne = alpha + 1;
  const alphaMinusOne = alpha - 1;
  let c = 1;
  let d = 1 - total * value / alphaPlusOne;
  if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
  d = 1 / d;
  let fraction = d;

  for (let iteration = 1; iteration <= limit; iteration += 1) {
    const doubled = iteration * 2;
    let numerator = iteration * (beta - iteration) * value / ((alphaMinusOne + doubled) * (alpha + doubled));
    d = 1 + numerator * d;
    if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
    c = 1 + numerator / c;
    if (Math.abs(c) < CONTINUED_FRACTION_MINIMUM) c = CONTINUED_FRACTION_MINIMUM;
    d = 1 / d;
    fraction *= d * c;

    numerator = -(alpha + iteration) * (total + iteration) * value / ((alpha + doubled) * (alphaPlusOne + doubled));
    d = 1 + numerator * d;
    if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
    c = 1 + numerator / c;
    if (Math.abs(c) < CONTINUED_FRACTION_MINIMUM) c = CONTINUED_FRACTION_MINIMUM;
    d = 1 / d;
    const delta = d * c;
    fraction *= delta;
    if (Math.abs(delta - 1) <= NUMERICAL_EPSILON) return fraction;
  }
  throw new Error('贝塔分布累积分布函数未在数值稳定限制内收敛。');
}

export function regularizedBeta(value: number, alpha: number, beta: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  const logarithmicFront = logGamma(alpha + beta) - logGamma(alpha) - logGamma(beta)
    + alpha * Math.log(value) + beta * Math.log1p(-value);
  const front = Math.exp(logarithmicFront);
  const result = value < (alpha + 1) / (alpha + beta + 2)
    ? front * betaContinuedFraction(alpha, beta, value) / alpha
    : 1 - front * betaContinuedFraction(beta, alpha, 1 - value) / beta;
  if (!Number.isFinite(result)) throw new Error('贝塔分布累积分布函数未返回有限数值。');
  return Math.max(0, Math.min(1, result));
}

export function inverseRegularizedBeta(probability: number, alpha: number, beta: number): number {
  let lower = 0;
  let upper = 1;
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const midpoint = (lower + upper) / 2;
    if (regularizedBeta(midpoint, alpha, beta) < probability) lower = midpoint;
    else upper = midpoint;
  }
  return (lower + upper) / 2;
}
