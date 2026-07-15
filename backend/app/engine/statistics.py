"""统计量计算模块。

提供均值、中位数、标准差、偏度、峰度等统计量计算，
以及百分位数、直方图和累积分布的生成。
"""

from typing import Dict, List, Union

import numpy as np
from scipy import stats


def compute_statistics(samples: np.ndarray) -> Dict[str, float]:
    """计算样本的描述性统计量。

    Args:
        samples: 样本数据的一维数组

    Returns:
        包含 mean, median, std, variance, skewness, kurtosis,
        min, max, range, mode 的字典
    """
    samples = np.asarray(samples, dtype=float).ravel()
    n = samples.size

    if n == 0:
        return {
            "mean": 0.0, "median": 0.0, "std": 0.0, "variance": 0.0,
            "skewness": 0.0, "kurtosis": 0.0, "min": 0.0, "max": 0.0,
            "range": 0.0, "mode": 0.0,
        }

    # 基本统计量
    mean_val = float(np.mean(samples))
    median_val = float(np.median(samples))
    std_val = float(np.std(samples, ddof=1)) if n > 1 else 0.0
    variance_val = float(np.var(samples, ddof=1)) if n > 1 else 0.0
    min_val = float(np.min(samples))
    max_val = float(np.max(samples))
    range_val = max_val - min_val

    # 偏度和峰度（使用 scipy.stats）
    if n > 2 and std_val > 0:
        skewness_val = float(stats.skew(samples, bias=False))
        kurtosis_val = float(stats.kurtosis(samples, bias=False, fisher=True))
    else:
        skewness_val = 0.0
        kurtosis_val = 0.0

    # 众数（使用 numpy 实现的直方图众数）
    if n > 1:
        try:
            hist, bin_edges = np.histogram(samples, bins=min(100, n))
            mode_idx = int(np.argmax(hist))
            mode_val = float((bin_edges[mode_idx] + bin_edges[mode_idx + 1]) / 2)
        except Exception:
            mode_val = median_val
    else:
        mode_val = float(samples[0])

    return {
        "mean": mean_val,
        "median": median_val,
        "std": std_val,
        "variance": variance_val,
        "skewness": skewness_val,
        "kurtosis": kurtosis_val,
        "min": min_val,
        "max": max_val,
        "range": range_val,
        "mode": mode_val,
    }


def compute_percentiles(
    samples: np.ndarray,
    percents: Union[List[int], List[float]] = None,
) -> Dict[str, float]:
    """计算样本的百分位数。

    Args:
        samples: 样本数据的一维数组
        percents: 百分位数列表，默认 [1, 5, 10, 25, 50, 75, 90, 95, 99]

    Returns:
        百分位数字典，键格式为 "p{percent}"，如 {"p5": val, "p95": val}
    """
    if percents is None:
        percents = [1, 5, 10, 25, 50, 75, 90, 95, 99]

    samples = np.asarray(samples, dtype=float).ravel()
    if samples.size == 0:
        return {f"p{int(p)}": 0.0 for p in percents}

    result: Dict[str, float] = {}
    for p in percents:
        key = f"p{int(p)}" if float(p).is_integer() else f"p{p}"
        result[key] = float(np.percentile(samples, p))
    return result


def compute_histogram(samples: np.ndarray, n_bins: int = 50) -> Dict[str, List]:
    """计算样本的直方图数据。

    Args:
        samples: 样本数据的一维数组
        n_bins: 分箱数量，默认 50

    Returns:
        包含 bins（分箱边界）和 counts（各分箱计数）的字典
    """
    samples = np.asarray(samples, dtype=float).ravel()
    if samples.size == 0:
        return {"bins": [], "counts": []}

    counts_arr, bin_edges = np.histogram(samples, bins=n_bins)
    return {
        "bins": bin_edges.tolist(),
        "counts": counts_arr.tolist(),
    }


def compute_cumulative(samples: np.ndarray, n_points: int = 100) -> Dict[str, List[float]]:
    """计算样本的经验累积分布函数 (ECDF)。

    Args:
        samples: 样本数据的一维数组
        n_points: 输出点数，默认 100

    Returns:
        包含 x（采样点）和 y（累积概率 0~1）的字典
    """
    samples = np.asarray(samples, dtype=float).ravel()
    if samples.size == 0:
        return {"x": [], "y": []}

    # 生成等间距采样点
    x_vals = np.linspace(samples.min(), samples.max(), n_points)
    # 计算经验 CDF: P(X <= x) = #{X_i <= x} / n
    n = samples.size
    y_vals = np.array([np.searchsorted(np.sort(samples), x, side="right") / n for x in x_vals])

    return {
        "x": x_vals.tolist(),
        "y": y_vals.tolist(),
    }
