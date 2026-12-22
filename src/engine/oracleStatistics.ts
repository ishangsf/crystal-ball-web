/**
 * Crystal Ball `SimKernel.StatBins` 直方图分箱/百分位语义（REA 静态反编译 OCB.Net.dll 11.1.4323.0）。
 *
 * 已确认常量（Constant 表）：
 * - `DEFAULT_BIN_COUNT = 500`；
 * - `DEFAULT_MIN_STAT_TRIALS = 10`；
 * - `DEFAULT_REBIN_CHECK_COUNT = 50`；
 * - `DEFAULT_PCT_STDDEV = 2.6`；
 * - `DEFAULT_RANGE_TOLERANCE = 0.05`。
 *
 * 已确认方法（IL）：
 * - `GetBinStart(index) = BinMin + index · BinSize`（`0x06000f70`）；
 * - `GetBinForValue(value)`（`0x06000f7f`）：`value < BinMin → -1`，`value > BinMax → BinCount`，
 *   `value == BinMax → BinCount − 1`，否则 `(int)((value − BinMin) / BinSize)`；
 * - `CalcPercentile`（`0x06000f74`）在目标累积计数所在箱内按计数比例线性插值。
 */
export const CRYSTAL_BALL_STAT_BINS_DEFAULTS = {
  binCount: 500,
  minStatTrials: 10,
  rebinCheckCount: 50,
  pctStddev: 2.6,
  rangeTolerance: 0.05,
} as const;

export type CrystalBallBinRangeMode = 'fixed' | 'standard-deviation' | 'percentile';

export type CrystalBallHistogramOptions = {
  /** 分箱数；缺省 500（`DEFAULT_BIN_COUNT`）。 */
  binCount?: number;
  range?:
    | { mode: 'fixed'; minimum: number; maximum: number }
    | { mode: 'standard-deviation'; multiplier?: number }
    | { mode: 'percentile'; minimumPercentile?: number; maximumPercentile?: number };
};

export type CrystalBallHistogramBin = {
  index: number;
  start: number;
  end: number;
  count: number;
  cumulativeCount: number;
};

export type CrystalBallHistogram = {
  minimum: number;
  maximum: number;
  binSize: number;
  binCount: number;
  bins: CrystalBallHistogramBin[];
  lowOutlierCount: number;
  highOutlierCount: number;
  totalCount: number;
  /** 对应 `GetBinStart(index)`。 */
  binStart: (index: number) => number;
  /** 对应 `GetBinForValue(value)`：-1 低异常、binCount 高异常、否则箱索引。 */
  binForValue: (value: number) => number;
  /** 分箱线性插值分位（对应 `CalcPercentile` 语义）：p=0 → minimum，p=1 → maximum。 */
  percentile: (probability: number) => number;
};

function sortedFinite(values: readonly number[]): number[] {
  return values.filter(Number.isFinite).sort((left, right) => left - right);
}

function quantileOfSorted(sorted: readonly number[], probability: number): number {
  if (!sorted.length) return Number.NaN;
  const position = (sorted.length - 1) * Math.max(0, Math.min(1, probability));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower]!;
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (position - lower);
}

/**
 * 按 Crystal Ball `StatBins` 规则构建直方图与分位查询。
 * `range` 缺省时使用样本最小/最大值；`standard-deviation` 使用 mean ± multiplier·stdDev（默认 2.6），
 * `percentile` 使用给定分位（默认 0.05/0.95，对应 `DEFAULT_RANGE_TOLERANCE = 0.05` 作为两端尾部比例）。
 */
export function buildCrystalBallHistogram(
  sourceValues: readonly number[],
  options: CrystalBallHistogramOptions = {},
): CrystalBallHistogram {
  const sorted = sortedFinite(sourceValues);
  if (!sorted.length) throw new Error('Crystal Ball 直方图至少需要一个有限数值。');
  const binCount = options.binCount ?? CRYSTAL_BALL_STAT_BINS_DEFAULTS.binCount;
  if (!Number.isSafeInteger(binCount) || binCount < 1) throw new Error('Crystal Ball 直方图箱数必须是正整数。');
  const dataMin = sorted[0]!;
  const dataMax = sorted[sorted.length - 1]!;
  let minimum = dataMin;
  let maximum = dataMax;
  const range = options.range;
  if (range) {
    if (range.mode === 'fixed') {
      minimum = range.minimum;
      maximum = range.maximum;
    } else if (range.mode === 'standard-deviation') {
      const multiplier = range.multiplier ?? CRYSTAL_BALL_STAT_BINS_DEFAULTS.pctStddev;
      const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
      const variance = sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, sorted.length - 1);
      const stdDev = Math.sqrt(variance);
      minimum = mean - multiplier * stdDev;
      maximum = mean + multiplier * stdDev;
    } else {
      const tolerance = CRYSTAL_BALL_STAT_BINS_DEFAULTS.rangeTolerance;
      const lowProbability = range.minimumPercentile ?? tolerance;
      const highProbability = range.maximumPercentile ?? 1 - tolerance;
      minimum = quantileOfSorted(sorted, lowProbability);
      maximum = quantileOfSorted(sorted, highProbability);
    }
  }
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) throw new Error('Crystal Ball 直方图范围必须为有限数值。');
  if (!(maximum > minimum)) {
    // 退化常量样本：扩展到 [min−0.5, max+0.5] 以生成可计算箱宽（避免 0 宽）。
    minimum -= 0.5;
    maximum += 0.5;
  }
  const binSize = (maximum - minimum) / binCount;
  const binForValue = (value: number): number => {
    if (!Number.isFinite(value)) throw new Error('待分箱数值必须是有限数值。');
    if (value < minimum) return -1;
    if (value > maximum) return binCount;
    if (value === maximum) return binCount - 1;
    const index = Math.floor((value - minimum) / binSize);
    return Math.max(0, Math.min(binCount - 1, index));
  };
  const counts = new Array<number>(binCount).fill(0);
  let lowOutlierCount = 0;
  let highOutlierCount = 0;
  for (const value of sorted) {
    const index = binForValue(value);
    if (index < 0) lowOutlierCount += 1;
    else if (index >= binCount) highOutlierCount += 1;
    else counts[index] = counts[index]! + 1;
  }
  let cumulative = 0;
  const bins: CrystalBallHistogramBin[] = counts.map((count, index) => {
    cumulative += count;
    return {
      index,
      start: minimum + index * binSize,
      end: minimum + (index + 1) * binSize,
      count,
      cumulativeCount: cumulative,
    };
  });
  const totalCount = sorted.length;
  // CalcPercentile：目标累积计数 target = p·total，落在箱内时按 (target − cumBefore)/count 线性插值。
  const percentile = (probability: number): number => {
    if (!Number.isFinite(probability)) return Number.NaN;
    const p = Math.max(0, Math.min(1, probability));
    if (p === 0) return minimum;
    if (p === 1) return maximum;
    const target = p * totalCount;
    let cumBefore = 0;
    for (const bin of bins) {
      if (bin.count === 0) continue;
      if (cumBefore + bin.count >= target) {
        const fraction = (target - cumBefore) / bin.count;
        return bin.start + fraction * binSize;
      }
      cumBefore += bin.count;
    }
    return maximum;
  };
  return {
    minimum,
    maximum,
    binSize,
    binCount,
    bins,
    lowOutlierCount,
    highOutlierCount,
    totalCount,
    binStart: (index) => {
      if (!Number.isSafeInteger(index) || index < 0 || index >= binCount) throw new Error('Crystal Ball 直方图箱索引超出范围。');
      return minimum + index * binSize;
    },
    binForValue,
    percentile,
  };
}
