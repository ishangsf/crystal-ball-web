import { regularizedBeta } from './continuous';
import { logGamma } from './gamma';

export function logisticCdf(x: number, mean: number, scale: number, survival = false) {
  const z = (x - mean) / scale;
  const e = Math.exp(-Math.abs(z));
  return (z < 0) !== survival ? e / (1 + e) : 1 / (1 + e);
}

export function logisticDensity(x: number, mean: number, scale: number) {
  const e = Math.exp(-Math.abs((x - mean) / scale));
  return e / (1 + e) ** 2 / scale;
}

export function inverseLogistic(p: number, mean: number, scale: number) {
  return mean + scale * (Math.log(p) - Math.log1p(-p));
}

export function studentDensity(x: number, midpoint: number, scale: number, df: number) {
  const z = (x - midpoint) / scale;
  return Math.exp(logGamma((df + 1) / 2) - logGamma(df / 2)
    - 0.5 * Math.log(df * Math.PI) - (df + 1) / 2 * Math.log1p(z * z / df)) / scale;
}

export function studentCdf(x: number, midpoint: number, scale: number, df: number, survival = false) {
  const z = (x - midpoint) / scale;
  // Near the center avoid rounding df / (df + z²) to one.
  const squared = z * z;
  const small = squared < 0.25
    ? 0.5 * (1 - regularizedBeta(squared / (df + squared), 0.5, df / 2))
    : 0.5 * regularizedBeta(df / (df + squared), df / 2, 0.5);
  return (z < 0) !== survival ? small : 1 - small;
}

export function inverseStudent(p: number, midpoint: number, scale: number, df: number) {
  if (p === 0.5) return midpoint;
  const tail = Math.min(p, 1 - p);
  const sign = p < 0.5 ? -1 : 1;
  if (df === 1) {
    const distance = tail < 0.25 ? 1 / Math.tan(Math.PI * tail) : Math.tan(Math.PI * (0.5 - tail));
    return midpoint + sign * scale * distance;
  }
  let lo = 0;
  let hi = 1;
  while (studentCdf(hi, 0, 1, df, true) > tail) {
    lo = hi;
    hi *= 2;
  }
  for (let i = 0; i < 65; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (studentCdf(mid, 0, 1, df, true) > tail) lo = mid;
    else hi = mid;
  }
  return midpoint + sign * scale * ((lo + hi) / 2);
}
