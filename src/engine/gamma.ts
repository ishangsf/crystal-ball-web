const LANCZOS_COEFFICIENTS = [
  0.9999999999998099,
  676.5203681218851,
  -1259.1392167224028,
  771.3234287776531,
  -176.6150291621406,
  12.507343278686905,
  -0.13857109526572012,
  9.984369578019572e-6,
  1.5056327351493116e-7,
];
const CONTINUED_FRACTION_MINIMUM = 1e-300;
const NUMERICAL_EPSILON = 3e-14;

export function logGamma(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return Number.NaN;
  if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const shifted = value - 1;
  let sum = LANCZOS_COEFFICIENTS[0];
  for (let index = 1; index < LANCZOS_COEFFICIENTS.length; index += 1) {
    sum += LANCZOS_COEFFICIENTS[index] / (shifted + index);
  }
  const scale = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(scale) - scale + Math.log(sum);
}

function unit(value: number) { return Math.min(1, Math.max(0, value)); }

function asymptoticRegularizedGammaQ(shape: number, value: number, complement = false): number {
  const delta = (value - shape) / shape;
  if (delta <= -1) return complement ? 0 : 1;
  const divergence = Math.abs(delta) < 1e-4
    ? delta ** 2 * (0.5 - delta / 3 + delta ** 2 / 4 - delta ** 3 / 5)
    : delta - Math.log1p(delta);
  const eta = delta === 0 ? 0 : Math.sign(delta) * Math.sqrt(2 * Math.max(0, divergence));
  // erfc(|z|) = Q(1/2, z²). Evaluate the small tail directly.
  const exponent = shape * eta ** 2 / 2;
  if (exponent > 750) return (eta > 0) !== complement ? 0 : 1;
  const small = 0.5 * regularizedGammaQ(0.5, exponent);
  const leading = (eta >= 0) !== complement ? small : 1 - small;
  const correctionCoefficient = Math.abs(delta) < 1e-4 || eta === 0
    ? -1 / 3 + delta / 12
    : 1 / delta - 1 / eta;
  const correction = Math.exp(-shape * eta ** 2 / 2) * correctionCoefficient / Math.sqrt(2 * Math.PI * shape);
  return unit(leading + (complement ? -correction : correction));
}

export function regularizedGammaQ(shape: number, value: number, complement = false): number {
  if (!(shape > 0) || !Number.isFinite(shape) || !Number.isFinite(value)) return Number.NaN;
  if (value <= 0) return complement ? 0 : 1;
  if (shape >= 100_000) return asymptoticRegularizedGammaQ(shape, value, complement);
  // Near the mean the series needs O(sqrt(shape)) terms.
  const limit = 200 + Math.ceil(12 * Math.sqrt(shape));
  const logarithmicFront = -value + shape * Math.log(value) - logGamma(shape);
  if (value < shape + 1) {
    let term = 1 / shape;
    let sum = term;
    for (let iteration = 1; iteration <= limit; iteration += 1) {
      term *= value / (shape + iteration);
      sum += term;
      if (Math.abs(term) <= Math.abs(sum) * NUMERICAL_EPSILON) {
        const lower = sum * Math.exp(logarithmicFront);
        return unit(complement ? lower : 1 - lower);
      }
    }
    return Number.NaN;
  }

  let b = value + 1 - shape;
  let c = 1 / CONTINUED_FRACTION_MINIMUM;
  let d = 1 / Math.max(b, CONTINUED_FRACTION_MINIMUM);
  let fraction = d;
  for (let iteration = 1; iteration <= limit; iteration += 1) {
    const numerator = -iteration * (iteration - shape);
    b += 2;
    d = numerator * d + b;
    if (Math.abs(d) < CONTINUED_FRACTION_MINIMUM) d = CONTINUED_FRACTION_MINIMUM;
    c = b + numerator / c;
    if (Math.abs(c) < CONTINUED_FRACTION_MINIMUM) c = CONTINUED_FRACTION_MINIMUM;
    d = 1 / d;
    const delta = d * c;
    fraction *= delta;
    if (Math.abs(delta - 1) <= NUMERICAL_EPSILON) {
      const upper = Math.exp(logarithmicFront) * fraction;
      return unit(complement ? 1 - upper : upper);
    }
  }
  return Number.NaN;
}

export function poissonCdf(value: number, lambda: number, survival = false): number {
  if (value < 0) return survival ? 1 : 0;
  if (lambda === 0) return survival ? 0 : 1;
  return regularizedGammaQ(Math.floor(value) + 1, lambda, survival);
}
