"""Bootstrap 分析引擎。

对标 Oracle Crystal Ball 的 Bootstrap 工具：
通过重采样估计统计量的精度，输出统计量的抽样分布。
使用 scipy.stats.bootstrap 实现。
"""

from typing import Dict, List, Optional

import numpy as np
from scipy import stats as scipy_stats


def run_bootstrap(
    data: List[float],
    statistic: str = "mean",
    n_resamples: int = 10000,
    confidence_level: float = 0.95,
    percentile: Optional[int] = None,
    seed: Optional[int] = None,
) -> Dict:
    """运行 Bootstrap 重采样分析。

    Args:
        data: 原始数据
        statistic: 要估计的统计量 (mean/median/std/variance/min/max)
        n_resamples: 重采样次数
        confidence_level: 置信水平
        percentile: 若统计量为 percentile，指定百分位
        seed: 随机种子

    Returns:
        包含原始估计、置信区间、Bootstrap 分布和标准误的字典
    """
    arr = np.asarray(data, dtype=np.float64)
    arr = arr[np.isfinite(arr)]

    if len(arr) < 2:
        raise ValueError("数据点太少，至少需要 2 个有效值")

    # 定义统计量函数
    stat_map = {
        "mean": np.mean,
        "median": np.median,
        "std": np.std,
        "variance": np.var,
        "min": np.min,
        "max": np.max,
    }

    if statistic == "percentile" and percentile is not None:
        stat_func = lambda x: np.percentile(x, percentile)
        stat_label = f"第 {percentile} 百分位"
    elif statistic in stat_map:
        stat_func = stat_map[statistic]
        stat_label = statistic
    else:
        raise ValueError(f"不支持的统计量: {statistic}")

    # 原始估计
    original_estimate = float(stat_func(arr))

    # 运行 scipy bootstrap
    rng = np.random.default_rng(seed)
    result = scipy_stats.bootstrap(
        (arr,),
        stat_func,
        n_resamples=n_resamples,
        confidence_level=confidence_level,
        method="percentile",
        random_state=rng,
    )

    bootstrap_distribution = result.bootstrap_distribution
    ci_low = float(result.confidence_interval.low)
    ci_high = float(result.confidence_interval.high)
    standard_error = float(np.std(bootstrap_distribution, ddof=1))

    # 计算 bootstrap 分布的统计量
    dist_stats = {
        "mean": float(np.mean(bootstrap_distribution)),
        "median": float(np.median(bootstrap_distribution)),
        "std": float(np.std(bootstrap_distribution, ddof=1)),
        "min": float(np.min(bootstrap_distribution)),
        "max": float(np.max(bootstrap_distribution)),
        "skewness": float(scipy_stats.skew(bootstrap_distribution)),
        "kurtosis": float(scipy_stats.kurtosis(bootstrap_distribution)),
    }

    # 直方图数据（用于前端绘制）
    counts, bin_edges = np.histogram(bootstrap_distribution, bins=50, density=False)
    histogram = {
        "bins": bin_edges.tolist(),
        "counts": counts.tolist(),
    }

    return {
        "statistic": statistic,
        "statistic_label": stat_label,
        "original_estimate": round(original_estimate, 6),
        "ci_lower": round(ci_low, 6),
        "ci_upper": round(ci_high, 6),
        "confidence_level": confidence_level,
        "standard_error": round(standard_error, 6),
        "n_resamples": n_resamples,
        "n_data_points": len(arr),
        "bootstrap_distribution": bootstrap_distribution.tolist(),
        "distribution_statistics": dist_stats,
        "histogram": histogram,
        "bias": round(dist_stats["mean"] - original_estimate, 6),
    }
