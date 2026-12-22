export const MAX_BINOMIAL_TRIALS = 100_000;

export function validBinomialTrials(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_BINOMIAL_TRIALS;
}

type Table = { start: number; mass: Float64Array; lower: Float64Array; upper: Float64Array };
const cache = new Map<string, Table>();

// Sum each tail inwards with compensation. upper[i] excludes the atom at i.
function accumulate(values: Float64Array, reverse: boolean) {
  const sums = new Float64Array(values.length);
  let total = 0;
  let correction = 0;
  for (let j = 0; j < values.length; j++) {
    const i = reverse ? values.length - 1 - j : j;
    const delta = values[i] - correction;
    const next = total + delta;
    correction = (next - total) - delta;
    sums[i] = reverse ? total : next;
    total = next;
  }
  return sums;
}

function table(n: number, p: number): Table {
  if (!validBinomialTrials(n) || !Number.isFinite(p) || p < 0 || p > 1) throw new Error('二项分布参数无效。');
  const key = n + ':' + p;
  const hit = cache.get(key);
  if (hit) return hit;

  // Relative weights from the mode avoid underflow of (1-p)^n and factorial overflow.
  const mode = Math.min(n, Math.floor((n + 1) * p));
  const left: number[] = [];
  const right: number[] = [];
  const q = 1 - p;
  let weight = 1;
  for (let k = mode; k > 0; k--) {
    weight *= (k * q) / ((n - k + 1) * p);
    if (!weight) break;
    left.push(weight);
  }
  weight = 1;
  for (let k = mode; k < n; k++) {
    weight *= ((n - k) * p) / ((k + 1) * q);
    if (!weight) break;
    right.push(weight);
  }
  const start = mode - left.length;
  const mass = Float64Array.from(left.reverse().concat(1, right));
  // Keep exactly representable fair-coin jumps exact for small n.
  if (p === 0.5 && n <= 50) {
    mass[0] = 2 ** -n;
    for (let i = 1; i <= n; i++) mass[i] = mass[i - 1] * (n - i + 1) / i;
  }
  const lower = accumulate(mass, false);
  const upper = accumulate(mass, true);
  const total = lower[mass.length - 1];
  for (let i = 0; i < mass.length; i++) {
    mass[i] /= total;
    lower[i] /= total;
    upper[i] /= total;
    if (lower[i] > 0.5) lower[i] = 1 - upper[i];
    else upper[i] = 1 - lower[i];
  }
  if (p === 0.5 && n % 2 === 1) lower[(n - 1) / 2 - start] = upper[(n - 1) / 2 - start] = 0.5;
  const result = { start, mass, lower, upper };
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

export function binomialPmf(k: number, n: number, p: number) {
  const { start, mass } = table(n, p);
  return mass[k - start] ?? 0;
}

export function binomialCdf(k: number, n: number, p: number, survival = false) {
  const { start, lower, upper } = table(n, p);
  const index = Math.floor(k) - start;
  if (index < 0) return survival ? 1 : 0;
  if (index >= lower.length) return survival ? 0 : 1;
  return (survival ? upper : lower)[index];
}

export function inverseBinomial(u: number, n: number, p: number) {
  const { start, lower, upper } = table(n, p);
  if (!Number.isFinite(u) || u < 0 || u > 1) throw new Error('分位概率须在 0 到 1 之间。');
  if (p === 0 || u === 0 && p !== 1) return 0;
  if (p === 1 || u === 1) return n;
  let lo = 0;
  let hi = lower.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const reached = u > 0.999999 ? upper[mid] <= 1 - u : lower[mid] >= u;
    if (reached) hi = mid;
    else lo = mid + 1;
  }
  return start + lo;
}
