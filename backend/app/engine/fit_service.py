"""分布拟合服务。

对标 Oracle Crystal Ball 的分布拟合功能：
对给定数据，用最大似然估计（MLE）拟合候选分布，
通过 KS 检验 / AIC / BIC 评估拟合优度并排序。
"""

from typing import Dict, List, Optional

import numpy as np
from scipy import stats as scipy_stats


# 候选连续分布注册表
_CONTINUOUS_DISTRIBUTIONS = {
    "normal": scipy_stats.norm,
    "lognormal": scipy_stats.lognorm,
    "exponential": scipy_stats.expon,
    "gamma": scipy_stats.gamma,
    "weibull": scipy_stats.weibull_min,
    "beta": scipy_stats.beta,
    "uniform": scipy_stats.uniform,
    "logistic": scipy_stats.logistic,
    "pareto": scipy_stats.pareto,
    "triangular": scipy_stats.triang,
    "extreme_value_min": scipy_stats.gumbel_l,
    "extreme_value_max": scipy_stats.gumbel_r,
    "student_t": scipy_stats.t,
    "f": scipy_stats.f,
    "chi_square": scipy_stats.chi2,
}

# 候选离散分布
_DISCRETE_DISTRIBUTIONS = {
    "poisson": scipy_stats.poisson,
    "binomial": scipy_stats.binom,
    "geometric": scipy_stats.geom,
    "negative_binomial": scipy_stats.nbinom,
}


def fit_distributions(
    data: List[float],
    candidates: Optional[List[str]] = None,
    criterion: str = "ks",
) -> List[Dict]:
    """对数据拟合多个候选分布并排序。

    Args:
        data: 原始数据
        candidates: 候选分布名称列表，None 则全部尝试
        criterion: 排序标准 (ks/aic/bic)

    Returns:
        拟合结果列表，按 ``criterion`` 排序（最优在前）。
        每项包含分布名、参数、统计量、PDF 采样点。
    """
    arr = np.asarray(data, dtype=np.float64)
    arr = arr[np.isfinite(arr)]

    if len(arr) < 5:
        raise ValueError("数据点太少，至少需要 5 个有效值进行分布拟合")

    is_discrete = np.allclose(arr, np.round(arr))
    n = len(arr)

    results: List[Dict] = []

    # 选择候选分布
    if candidates:
        dists_to_try = {}
        for name in candidates:
            if name in _CONTINUOUS_DISTRIBUTIONS:
                dists_to_try[name] = _CONTINUOUS_DISTRIBUTIONS[name]
            elif name in _DISCRETE_DISTRIBUTIONS:
                dists_to_try[name] = _DISCRETE_DISTRIBUTIONS[name]
    else:
        dists_to_try = {}
        if is_discrete:
            dists_to_try.update(_DISCRETE_DISTRIBUTIONS)
        dists_to_try.update(_CONTINUOUS_DISTRIBUTIONS)

    x_min = float(np.min(arr))
    x_max = float(np.max(arr))
    x_range = x_max - x_min
    # 生成 PDF 绘图点
    x_plot = np.linspace(x_min - 0.1 * x_range, x_max + 0.1 * x_range, 200)

    for name, dist in dists_to_try.items():
        try:
            # MLE 拟合参数
            params = dist.fit(arr)
            param_names = _get_param_names(name, dist)

            # 参数字典
            param_dict = {
                param_names[i]: float(params[i]) for i in range(len(params))
            }

            # KS 检验
            ks_stat, ks_pvalue = scipy_stats.kstest(arr, name, args=params)

            # 对数似然
            log_likelihood = np.sum(dist.logpdf(arr, *params))

            # AIC = 2k - 2LL，BIC = k*ln(n) - 2LL
            k = len(params)
            aic = 2 * k - 2 * log_likelihood
            bic = k * np.log(n) - 2 * log_likelihood

            # PDF 曲线数据
            pdf_values = dist.pdf(x_plot, *params) if not is_discrete else dist.pmf(
                np.round(x_plot).astype(int), *params
            )

            results.append(
                {
                    "distribution": name,
                    "distribution_name": _get_display_name(name),
                    "params": param_dict,
                    "param_names": param_names,
                    "ks_statistic": round(float(ks_stat), 6),
                    "ks_pvalue": round(float(ks_pvalue), 6),
                    "log_likelihood": round(float(log_likelihood), 6),
                    "aic": round(float(aic), 6),
                    "bic": round(float(bic), 6),
                    "n_params": k,
                    "pdf_x": x_plot.tolist(),
                    "pdf_y": pdf_values.tolist(),
                    "is_discrete": name in _DISCRETE_DISTRIBUTIONS,
                }
            )
        except Exception:
            # 拟合失败，跳过该分布
            continue

    # 排序
    sort_key_map = {
        "ks": "ks_statistic",  # KS 越小越好
        "aic": "aic",
        "bic": "bic",
    }
    sort_key = sort_key_map.get(criterion, "ks_statistic")
    results.sort(key=lambda x: x[sort_key])

    return results


def _get_param_names(dist_name: str, dist) -> List[str]:
    """获取分布的参数名列表。"""
    name_map = {
        "normal": ["loc", "scale"],
        "lognormal": ["s", "loc", "scale"],
        "exponential": ["loc", "scale"],
        "gamma": ["a", "loc", "scale"],
        "weibull": ["c", "loc", "scale"],
        "beta": ["a", "b", "loc", "scale"],
        "uniform": ["loc", "scale"],
        "logistic": ["loc", "scale"],
        "pareto": ["b", "loc", "scale"],
        "triangular": ["c", "loc", "scale"],
        "extreme_value_min": ["loc", "scale"],
        "extreme_value_max": ["loc", "scale"],
        "student_t": ["df", "loc", "scale"],
        "f": ["dfn", "dfd", "loc", "scale"],
        "chi_square": ["df", "loc", "scale"],
        "poisson": ["mu"],
        "binomial": ["n", "p"],
        "geometric": ["p"],
        "negative_binomial": ["n", "p"],
    }
    return name_map.get(dist_name, [f"param_{i}" for i in range(len(dist.shapes or "") + 2)])


def _get_display_name(name: str) -> str:
    """获取分布的中文显示名。"""
    display_map = {
        "normal": "正态分布",
        "lognormal": "对数正态分布",
        "exponential": "指数分布",
        "gamma": "Gamma 分布",
        "weibull": "Weibull 分布",
        "beta": "Beta 分布",
        "uniform": "均匀分布",
        "logistic": "Logistic 分布",
        "pareto": "Pareto 分布",
        "triangular": "三角分布",
        "extreme_value_min": "极小值分布",
        "extreme_value_max": "极大值分布",
        "student_t": "Student-t 分布",
        "f": "F 分布",
        "chi_square": "卡方分布",
        "poisson": "泊松分布",
        "binomial": "二项分布",
        "geometric": "几何分布",
        "negative_binomial": "负二项分布",
    }
    return display_map.get(name, name)
