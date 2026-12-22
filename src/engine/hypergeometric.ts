export type HypergeometricDesign = { trials: number; population: number };

export function validDesign(value: unknown): value is HypergeometricDesign {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { trials, population } = value as HypergeometricDesign;
  return Object.keys(value).length === 2 && Object.prototype.hasOwnProperty.call(value, 'trials') && Object.prototype.hasOwnProperty.call(value, 'population')
    && Number.isInteger(trials) && Number.isInteger(population)
    && trials > 0 && trials < population && population < 100000;
}

export function validHypergeometric(successes: number, trials: number, population: number) {
  return validDesign({ trials, population }) && Number.isInteger(successes) && successes >= 0 && successes <= population;
}

export function validHypergeometricOption(candidates: readonly unknown[], value: unknown) {
  return candidates.includes('hypergeometric') ? validDesign(value) : value === undefined;
}

export function sameDesign(a?: HypergeometricDesign, b?: HypergeometricDesign) {
  return a?.trials === b?.trials && a?.population === b?.population;
}

type Table = { start: number; mass: Float64Array; lower: Float64Array; upper: Float64Array };
const cache = new Map<string, Table>();

// Relative masses from the mode avoid large binomial coefficients. Accumulate
// both tails independently so small upper-tail probabilities survive rounding.
function table(s: number, n: number, N: number): Table {
  const key = s + ':' + n + ':' + N;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!validHypergeometric(s, n, N)) throw new Error('超几何分布参数无效。');
  const start = Math.max(0, n + s - N);
  const end = Math.min(n, s);
  const mode = Math.floor((n + 1) * (s + 1) / (N + 2));
  const mass = new Float64Array(end - start + 1);
  mass[mode - start] = 1;
  for (let k = mode; k > start; k--) {
    mass[k - start - 1] = mass[k - start] * (k * (N - s - n + k) / ((s - k + 1) * (n - k + 1)));
  }
  for (let k = mode; k < end; k++) {
    mass[k - start + 1] = mass[k - start] * ((s - k) * (n - k) / ((k + 1) * (N - s - n + k + 1)));
  }
  // Small populations have exactly representable integer combination counts.
  if (N <= 50) {
    const choose = (size: number, count: number) => {
      let result = 1;
      for (let i = 1; i <= count; i++) result = result * (size - i + 1) / i;
      return result;
    };
    for (let k = start; k <= end; k++) mass[k - start] = choose(s, k) * choose(N - s, n - k);
  }
  const lower = new Float64Array(mass.length);
  const upper = new Float64Array(mass.length);
  for (let i = 0; i < mass.length; i++) {
    lower[i] = (i ? lower[i - 1] : 0) + mass[i];
    const j = mass.length - 1 - i;
    if (i) upper[j] = upper[j + 1] + mass[j + 1];
  }
  const total = lower[mode - start] + upper[mode - start];
  for (let i = 0; i < mass.length; i++) {
    mass[i] /= total;
    if (lower[i] <= upper[i]) {
      lower[i] /= total;
      upper[i] = 1 - lower[i];
    } else {
      upper[i] /= total;
      lower[i] = 1 - upper[i];
    }
  }
  if ((s * 2 === N || n * 2 === N) && mass.length % 2 === 0) {
    lower[mass.length / 2 - 1] = upper[mass.length / 2 - 1] = 0.5;
  }
  const result = { start, mass, lower, upper };
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

export function hypergeometricPmf(x: number, s: number, n: number, N: number) {
  const { start, mass } = table(s, n, N);
  return mass[x - start] ?? 0;
}

export function hypergeometricCdf(x: number, s: number, n: number, N: number, survival = false) {
  const { start, lower, upper } = table(s, n, N);
  const i = Math.floor(x) - start;
  if (i < 0) return survival ? 1 : 0;
  if (i >= lower.length) return survival ? 0 : 1;
  return (survival ? upper : lower)[i];
}

export function inverseHypergeometric(u: number, s: number, n: number, N: number) {
  const { start, lower, upper } = table(s, n, N);
  let lo = 0;
  let hi = lower.length - 1;
  if (u === 1) return start + hi;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (u > 0.999999 ? upper[mid] <= 1 - u : lower[mid] >= u) hi = mid;
    else lo = mid + 1;
  }
  return start + lo;
}

// Each group draws without replacement from a fresh population of the same composition.
// L(s+1)/L(s) decreases with s. Choose the smaller maximizer in a tie.
export function estimateSuccesses(sorted: readonly number[], { trials: n, population: N }: HypergeometricDesign) {
  let lo = sorted[sorted.length - 1];
  let hi = N - n + sorted[0];
  if (lo > hi) return undefined;
  while (lo < hi) {
    const s = (lo + hi) >>> 1;
    let logRatio = 0;
    for (const x of sorted) {
      logRatio += Math.log1p(-(n - x) / (N - s)) - Math.log1p(-x / (s + 1));
    }
    if (logRatio > sorted.length * 1e-14) lo = s + 1;
    else hi = s;
  }
  return lo;
}
