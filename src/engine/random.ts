const UINT32_RANGE = 0x1_0000_0000;
const MASK_64 = (1n << 64n) - 1n;

/** A small, reproducible PCG-XSH-RR generator suitable for simulation sampling. */
export class Pcg32 {
  private state = 0n;
  private readonly increment: bigint;

  constructor(seed: number, sequence = 54) {
    if (!Number.isSafeInteger(seed)) throw new Error('随机种子必须是安全整数。');
    // Keep every safe-integer seed distinguishable; truncating to uint32 made
    // different lineage seeds silently reuse the same random sequence.
    const normalizedSeed = BigInt(seed) & MASK_64;
    this.increment = ((BigInt(sequence) << 1n) | 1n) & MASK_64;
    this.nextUint32();
    this.state = (this.state + normalizedSeed) & MASK_64;
    this.nextUint32();
  }

  nextUint32(): number {
    const previous = this.state;
    this.state = (previous * 6364136223846793005n + this.increment) & MASK_64;
    const shifted = Number(((previous >> 18n) ^ previous) >> 27n) >>> 0;
    const rotation = Number(previous >> 59n) & 31;
    return ((shifted >>> rotation) | (shifted << ((-rotation) & 31))) >>> 0;
  }

  next(): number {
    return this.nextUint32() / UINT32_RANGE;
  }

  nextOpen(): number {
    return (this.nextUint32() + 0.5) / UINT32_RANGE;
  }
}

/**
 * Crystal Ball 11.1 仿真内核（`Decisioneering.OCB.SimKernel.RandNum`，经 REA 静态反编译 IL 确认）
 * 使用的 32 位乘法同余生成器（Lehmer RNG，模 2^31 − 1）：
 *   state = (state * multiplier) mod 2147483647;  U = state / 2147483647
 * - 构造器把 `state` 设为种子（`set_Seed`：a = seed，b = seed）；
 * - `multiplier` 默认 62089911（字段 `MULTIPLIER` = 0x03B36AB7，IL 构造器 ldc.i4 62089911）；
 *   旧版 CB5 乘数为 630360016（字段 `CB5_MULTIPLIER` = 0x259287D0）；
 * - `NextDoubleVal` 返回 `NextUIntVal() / 2147483647.0`（IL 常量 4746794007244308480 = 2^31-1）；
 * - 该生成器仅作为可选的原版随机流对齐模式；产品默认仍使用 `Pcg32`。
 */
export class CbRandNum {
  static readonly MODULUS = 2147483647;
  static readonly MULTIPLIER = 62089911;
  static readonly CB5_MULTIPLIER = 630360016;
  private state: number;
  private readonly multiplier: number;

  constructor(seed: number, multiplier: number = CbRandNum.MULTIPLIER) {
    if (!Number.isFinite(seed)) throw new Error('随机种子必须是有限数值。');
    if (!(Number.isInteger(multiplier) && multiplier > 0 && multiplier < CbRandNum.MODULUS)) {
      throw new Error('Crystal Ball 生成器乘数必须是 1 至 2147483646 的整数。');
    }
    this.state = ((Math.trunc(seed) % CbRandNum.MODULUS) + CbRandNum.MODULUS) % CbRandNum.MODULUS;
    this.multiplier = multiplier;
  }

  get seed(): number { return this.state; }
  get multiplierValue(): number { return this.multiplier; }

  /** `RandNum.NextUIntVal`：一次状态步进，返回 [0, 2147483646]。 */
  nextUint(): number {
    // state、multiplier 均小于 2^31-1，乘积 < 2^62，可被 double 精确表示（< 2^53? 否，但乘加是整数运算）。
    // 为避免 double 误差改用 BigInt 保证与原版 ulong 乘法逐位一致。
    const next = Number((BigInt(this.state) * BigInt(this.multiplier)) % 2147483647n);
    this.state = next;
    return next;
  }

  /** `RandNum.NextDoubleVal`：U = nextUint / 2147483647，取值 [0, 1)。 */
  next(): number {
    return this.nextUint() / 2147483647;
  }
}
