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
