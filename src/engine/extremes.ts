export type ExtremeType = 'maximum-extreme' | 'minimum-extreme';
export const EULER_GAMMA = 0.5772156649015329;

export function extremeCdf(type: ExtremeType, x: number, likeliest: number, scale: number, survival = false) {
  const minimum = type === 'minimum-extreme';
  const exponent = Math.exp((minimum ? x - likeliest : likeliest - x) / scale);
  return minimum === survival ? Math.exp(-exponent) : -Math.expm1(-exponent);
}

export function extremeDensity(type: ExtremeType, x: number, likeliest: number, scale: number) {
  const z = (type === 'minimum-extreme' ? x - likeliest : likeliest - x) / scale;
  return z === Infinity ? 0 : Math.exp(z - Math.exp(z)) / scale;
}

export function inverseExtreme(type: ExtremeType, p: number, likeliest: number, scale: number) {
  return type === 'minimum-extreme'
    ? likeliest + scale * Math.log(-Math.log1p(-p))
    : likeliest - scale * Math.log(-Math.log(p));
}

export function logRatio(value: number, lower: number) {
  const delta = (value - lower) / lower;
  return Number.isFinite(delta) ? Math.log1p(delta) : Math.log(value) - Math.log(lower);
}

export function paretoCdf(x: number, location: number, shape: number, survival = false) {
  if (x <= location) return survival ? 1 : 0;
  const logTail = -shape * logRatio(x, location);
  return survival ? Math.exp(logTail) : -Math.expm1(logTail);
}

export function paretoDensity(x: number, location: number, shape: number) {
  if (x < location) return 0;
  return Math.exp(Math.log(shape) - Math.log(location) - (shape + 1) * logRatio(x, location));
}

export function inversePareto(p: number, location: number, shape: number) {
  const exponent = -Math.log1p(-p) / shape;
  return exponent < 700 ? location * Math.exp(exponent) : Math.exp(Math.log(location) + exponent);
}
