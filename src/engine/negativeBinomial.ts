import { betaContinuedFraction } from './continuous';
import { logGamma } from './gamma';

// Count all trials through the r-th success. The smallest possible observation is r.
export function validNegativeBinomial(p: number, r: number) {
  return Number.isFinite(p) && p >= 1e-6 && p <= 1 && Number.isInteger(r) && r >= 1 && r < 1e6;
}

function stirlingError(n: number) {
  if (n < 16) return logGamma(n + 1) - (n + 0.5) * Math.log(n) + n - 0.5 * Math.log(2 * Math.PI);
  const v = 1 / (n * n);
  return (1 / 12 - v * (1 / 360 - v * (1 / 1260 - v / 1680))) / n;
}

// Pair the linear terms before evaluating the binomial log likelihood. This
// avoids subtracting nearly equal log-factorials when there are many failures.
function deviance(count: number, expected: number) {
  const delta = (count - expected) / expected;
  if (Math.abs(delta) < 1e-3) {
    return expected * delta * delta * (0.5 - delta * (1 / 6 - delta * (1 / 12 - delta / 20)));
  }
  return count * Math.log(count / expected) + (expected - count);
}

function binomialMass(successes: number, failures: number, p: number) {
  const n = successes + failures;
  const log = stirlingError(n) - stirlingError(successes) - stirlingError(failures)
    - deviance(successes, n * p) - deviance(failures, n * (1 - p))
    - 0.5 * Math.log(2 * Math.PI * successes * failures / n);
  return Math.exp(log);
}

export function negativeBinomialPmf(k: number, p: number, r: number) {
  if (!Number.isSafeInteger(k) || k < r) return 0;
  if (k === r) return p ** r;
  if (p === 1) return 0;
  return binomialMass(r, k - r, p) * (r / k);
}

export function negativeBinomialCdf(x: number, p: number, r: number, survival = false) {
  const k = Math.floor(x);
  if (k < r) return survival ? 1 : 0;
  if (p === 1 || k === Infinity) return survival ? 0 : 1;
  // Symmetry gives an exact median even for very large target counts.
  if (p === 0.5 && k === 2 * r - 1) return 0.5;
  if (r === 1) {
    if (k === 1) return survival ? 1 - p : p;
    // For binary fractions direct powers preserve representable geometric jumps.
    if (Number.isInteger(p * 2 ** 20)) {
      const upper = (1 - p) ** k;
      return survival ? upper : 1 - upper;
    }
    const log = k * Math.log1p(-p);
    return survival ? Math.exp(log) : -Math.expm1(log);
  }
  if (k === r) return survival ? (p === 0.5 ? 1 - p ** r : -Math.expm1(r * Math.log(p))) : p ** r;
  // For a fair coin with small k all the jumps are exactly representable.
  if (p === 0.5 && k <= 50) {
    let term = 2 ** -k;
    let upper = term;
    for (let i = 1; i < r; i++) {
      term = term * (k - i + 1) / i;
      upper += term;
    }
    return survival ? upper : 1 - upper;
  }
  const b = k - r + 1;
  const front = binomialMass(r, b, p) * (r * b / (r + b));
  const useUpper = p >= (r + 1) / (r + b + 2);
  const tail = useUpper
    ? front * betaContinuedFraction(b, r, 1 - p, 4000) / b
    : front * betaContinuedFraction(r, b, p, 4000) / r;
  if (!Number.isFinite(tail)) throw new Error('负二项分布累积概率计算失败。');
  return Math.min(1, Math.max(0, useUpper === survival ? tail : 1 - tail));
}

export function inverseNegativeBinomial(u: number, p: number, r: number) {
  if (p === 1 || u === 0) return r;
  const target = Math.min(u, 1 - Number.EPSILON / 2);
  const reached = (k: number) => target <= 0.5
    ? negativeBinomialCdf(k, p, r) >= target
    : negativeBinomialCdf(k, p, r, true) <= 1 - target;
  if (reached(r)) return r;
  let lo = r;
  let hi = Math.ceil(r / p);
  while (!reached(hi)) {
    lo = hi;
    hi *= 2;
    if (!Number.isSafeInteger(hi)) throw new Error('负二项分位超出安全整数范围。');
  }
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (reached(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}
