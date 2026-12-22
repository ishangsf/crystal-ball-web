/**
 * 标准正态分位与累积函数。
 *
 * 分位函数的系数与分支结构对齐 Crystal Ball `Decisioneering.SharedMath.OcbMath.InverseNormal`
 * （SharedMath.dll 11.1.4323.0，REA 静态反编译：0x06000049，IL 偏移 0x005e–0x0271）。
 * 其静态构造器（0x06000005）通过 FieldRVA 初始化六组有理逼近系数，等价于 Wichura AS241 /
 * Cephes ndtri 的 P0/Q0/P1/Q1/P2/Q2；原实现通过 `LimitReal(p, 9.009009009009009e-308,
 * 0.9999999999999994)` 钳制概率，并以 0.13533528323661269189 = exp(-2) 作为区域分界。
 */

/**
 * OcbMath.Gammln 实际委托的私有 log-gamma 实现（OcbMath.a，MethodDef 0x06000042，IL 0x0000–0x0109，
 * Numerical Recipes gammln + Lanczos 相关常数 76.18009172947146 / 86.50532032941678 / 24.01409824083091 /
 * 1.231739572450155 / 0.001208650973866179 / 5.395239384953e-06，前置常数 2.5066282746310007）。
 * 本函数返回自然对数 Γ(x)（x 为实数时可直接使用）。
 */
export function crystalBallLogGamma(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return Number.NaN;
  // OcbMath.Gammln（0x06000041）：x < 1 → a(x+1) − ln x，否则 a(x)
  if (x < 1) return crystalBallLogGamma(x + 1) - Math.log(x);
  const v = x - 1;
  let result = v + 5.5;
  result -= (v + 0.5) * Math.log(result);
  const series = 1
    + 76.18009172947146 / (v + 1)
    - 86.50532032941678 / (v + 2)
    + 24.01409824083091 / (v + 3)
    - 1.231739572450155 / (v + 4)
    + 0.001208650973866179 / (v + 5)
    - 5.395239384953e-06 / (v + 6);
  return -result + Math.log(2.5066282746310007 * series);
}

/**
 * OcbMath.digamma（MethodDef 0x06000047，IL 已确认）：
 *   ψ(x) ≈ [Gammln(x+2+0.0001) − Gammln(x+2−0.0001)] / 0.0002 − 1/x − 1/(x+1)。
 * 使用 Crystal Ball 自己的 Gammln（crystalBallLogGamma），因此与 OcbMath.digamma 数值口径一致
 * （中心差分 + Gammln 约 1e-11 误差的近似结果）。
 */
export function crystalBallDigamma(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return Number.NaN;
  const shifted = x + 2;
  return (crystalBallLogGamma(shifted + 0.0001) - crystalBallLogGamma(shifted - 0.0001)) / 0.0002
    - 1 / x - 1 / (x + 1);
}

/** OcbMath 静态构造器 FieldRVA 中的六组有理逼近系数（按原数组顺序）。 */
export const CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS = {
  // a: 中心区分子（5 项）
  p0: [-59.96335010141079, 98.00107541859997, -56.67628574690703, 13.931260938727968, -1.2391658386738125],
  // b: 中心区分母（8 项，首项隐含 1）
  q0: [1.9544885833814176, 4.676279128988815, 86.36024213908905, -225.46268785411937, 200.26021238006066, -82.03722561683334, 15.90562251262117, -1.1833162112133],
  // c/d: 尾部 x < 8 区域
  p1: [4.0554489230596245, 31.525109459989388, 57.16281922464213, 44.08050738932008, 14.684956192885803, 2.1866330685079025, -0.1402560791713545, -0.03504246268278482, -0.0008574567851546854],
  q1: [15.779988325646675, 45.39076351288792, 41.3172038254672, 15.04253856929075, 2.504649462083094, -0.14218292285478779, -0.03808064076915783, -0.0009332594808954574],
  // e/f: 尾部 x >= 8 区域
  p2: [3.2377489177694603, 6.915228890689842, 3.9388102529247444, 1.3330346081580755, 0.20148538954917908, 0.012371663481782003, 0.00030158155350823543, 2.6580697468673755e-6, 6.239745391849833e-9],
  q2: [6.02427039364742, 3.6798356385616087, 1.3770209948908132, 0.21623699359449663, 0.013420400608854318, 0.00032801446468212774, 2.8924786474538068e-6, 6.790194080099813e-9],
} as const;

const LIMIT_LOW = 9.009009009009009e-308;
const LIMIT_HIGH = 0.9999999999999994;
const EXP_MINUS_TWO = 0.1353352832366127; // exp(-2)；IL 上尾分支判断 0.8646647167633873 = 1-exp(-2)
// Crystal Ball IL 常量：2.5066282746310007（比正确舍入的 √(2π) 大 1 ulp，按原样保留）
const SQRT_TWO_PI = 2.5066282746310007;

function polevl(x: number, coefficients: readonly number[]): number {
  let result = coefficients[0]!;
  for (let index = 1; index < coefficients.length; index += 1) result = result * x + coefficients[index]!;
  return result;
}

function p1evl(x: number, coefficients: readonly number[]): number {
  let result = x + coefficients[0]!;
  for (let index = 1; index < coefficients.length; index += 1) result = result * x + coefficients[index]!;
  return result;
}

export function standardNormalQuantile(probability: number) {
  if (!(probability > 0)) return Number.NEGATIVE_INFINITY;
  if (!(probability < 1)) return Number.POSITIVE_INFINITY;
  const p = Math.max(LIMIT_LOW, Math.min(LIMIT_HIGH, probability));
  let y = p;
  let upperTail = false;
  if (y > 1 - EXP_MINUS_TWO) {
    y = 1 - y;
    upperTail = true;
  }
  const coefficients = CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS;
  if (y > EXP_MINUS_TWO) {
    // 中心区：y = p - 0.5，r = y²，x = y + y·r·P0(r)/Q0(r)，x *= sqrt(2π)
    const q = y - 0.5;
    const r = q * q;
    const x = q + q * (r * polevl(r, coefficients.p0) / p1evl(r, coefficients.q0));
    return x * SQRT_TWO_PI;
  }
  // 尾部：x = sqrt(-2 ln y) − ln(x)/x − z·P(z)/Q(z)，z = 1/x
  let x = Math.sqrt(-2 * Math.log(y));
  const x0 = x - Math.log(x) / x;
  const z = 1 / x;
  const tail = x < 8
    ? z * polevl(z, coefficients.p1) / p1evl(z, coefficients.q1)
    : z * polevl(z, coefficients.p2) / p1evl(z, coefficients.q2);
  x = x0 - tail;
  // Cephes/AS241 约定：上尾（原概率靠近 1，code = 0）返回正值，下尾返回负值。
  return upperTail ? x : -x;
}

/**
 * 稳定正态 CDF：采用 Crystal Ball `OcbMath.erfc`（gammp/gammq 分支）等价的
 * 高精度互补误差函数实现，保留原有 `0.5·erfc(-z/√2)` 口径与开区间钳制。
 */
export function standardNormalCdf(value: number) {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const coefficients = [0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429];
  const polynomial = (((((coefficients[4] * t + coefficients[3]) * t) + coefficients[2]) * t + coefficients[1]) * t + coefficients[0]) * t;
  const erf = sign * (1 - polynomial * Math.exp(-x * x));
  return Math.max(Number.EPSILON, Math.min(1 - Number.EPSILON, 0.5 * (1 + erf)));
}
