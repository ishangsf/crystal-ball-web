"""概率分布采样器模块。

实现 22 种概率分布的采样、PDF 和 CDF 计算，使用策略模式通过注册表管理分布。
对标 Oracle Crystal Ball 的分布类型支持。
"""

import math
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np
from scipy import stats

from app.schemas.distribution import DistributionType


# ---------------------------------------------------------------------------
# 分布参数定义（用于前端动态渲染参数表单）
# ---------------------------------------------------------------------------
_DISTRIBUTION_INFO: Dict[str, Dict[str, Any]] = {
    DistributionType.NORMAL.value: {
        "name": "正态分布 (Normal)",
        "description": "经典的钟形曲线分布",
        "params": [
            {"name": "mean", "type": "float", "description": "均值", "default": 0.0},
            {"name": "std", "type": "float", "description": "标准差", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.UNIFORM.value: {
        "name": "均匀分布 (Uniform)",
        "description": "区间内所有值等概率出现",
        "params": [
            {"name": "min", "type": "float", "description": "最小值", "default": 0.0},
            {"name": "max", "type": "float", "description": "最大值", "default": 1.0},
        ],
    },
    DistributionType.TRIANGULAR.value: {
        "name": "三角分布 (Triangular)",
        "description": "由最小值、众数和最大值定义",
        "params": [
            {"name": "min", "type": "float", "description": "最小值", "default": 0.0},
            {"name": "mode", "type": "float", "description": "众数", "default": 0.5},
            {"name": "max", "type": "float", "description": "最大值", "default": 1.0},
        ],
    },
    DistributionType.LOGNORMAL.value: {
        "name": "对数正态分布 (Lognormal)",
        "description": "对数服从正态分布的变量的分布",
        "params": [
            {"name": "mean", "type": "float", "description": "对数均值", "default": 0.0},
            {"name": "sigma", "type": "float", "description": "对数标准差", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.POISSON.value: {
        "name": "泊松分布 (Poisson)",
        "description": "单位时间内事件发生次数的离散分布",
        "params": [
            {"name": "lam", "type": "float", "description": "事件率（lambda）", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.BINOMIAL.value: {
        "name": "二项分布 (Binomial)",
        "description": "n 次独立试验中成功次数的分布",
        "params": [
            {"name": "n", "type": "int", "description": "试验次数", "default": 10, "min": 1},
            {"name": "p", "type": "float", "description": "成功概率", "default": 0.5, "min": 0.0, "max": 1.0},
        ],
    },
    DistributionType.EXPONENTIAL.value: {
        "name": "指数分布 (Exponential)",
        "description": "事件间隔时间的分布",
        "params": [
            {"name": "lambda", "type": "float", "description": "速率参数", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.GAMMA.value: {
        "name": "伽马分布 (Gamma)",
        "description": "等待时间的推广分布",
        "params": [
            {"name": "shape", "type": "float", "description": "形状参数", "default": 1.0, "min": 0.0},
            {"name": "scale", "type": "float", "description": "尺度参数", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.BETA.value: {
        "name": "贝塔分布 (Beta)",
        "description": "[0,1] 区间上的连续分布",
        "params": [
            {"name": "a", "type": "float", "description": "形状参数 a", "default": 1.0, "min": 0.0},
            {"name": "b", "type": "float", "description": "形状参数 b", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.WEIBULL.value: {
        "name": "威布尔分布 (Weibull)",
        "description": "可靠性分析中常用的分布",
        "params": [
            {"name": "shape", "type": "float", "description": "形状参数", "default": 1.5, "min": 0.0},
            {"name": "scale", "type": "float", "description": "尺度参数", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.GEOMETRIC.value: {
        "name": "几何分布 (Geometric)",
        "description": "首次成功前失败次数的分布",
        "params": [
            {"name": "p", "type": "float", "description": "成功概率", "default": 0.5, "min": 0.0, "max": 1.0},
        ],
    },
    DistributionType.HYPERGEOMETRIC.value: {
        "name": "超几何分布 (Hypergeometric)",
        "description": "不放回抽样的分布",
        "params": [
            {"name": "ngood", "type": "int", "description": "好品数量", "default": 10, "min": 0},
            {"name": "nbad", "type": "int", "description": "坏品数量", "default": 10, "min": 0},
            {"name": "nsample", "type": "int", "description": "抽样数量", "default": 5, "min": 0},
        ],
    },
    DistributionType.NEGATIVE_BINOMIAL.value: {
        "name": "负二项分布 (Negative Binomial)",
        "description": "达到指定成功次数前的失败次数",
        "params": [
            {"name": "n", "type": "float", "description": "目标成功次数", "default": 1.0, "min": 0.0},
            {"name": "p", "type": "float", "description": "成功概率", "default": 0.5, "min": 0.0, "max": 1.0},
        ],
    },
    DistributionType.LOGISTIC.value: {
        "name": "逻辑分布 (Logistic)",
        "description": "逻辑回归中使用的连续分布",
        "params": [
            {"name": "loc", "type": "float", "description": "位置参数", "default": 0.0},
            {"name": "scale", "type": "float", "description": "尺度参数", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.PARETO.value: {
        "name": "帕累托分布 (Pareto)",
        "description": "幂律分布，常用于财富分布建模",
        "params": [
            {"name": "shape", "type": "float", "description": "形状参数", "default": 3.0, "min": 0.0},
            {"name": "loc", "type": "float", "description": "位置参数（下界）", "default": 1.0},
        ],
    },
    DistributionType.EXTREME_VALUE_MIN.value: {
        "name": "极小值分布 (Extreme Value Min)",
        "description": "Gumbel 左偏分布",
        "params": [
            {"name": "loc", "type": "float", "description": "位置参数", "default": 0.0},
            {"name": "scale", "type": "float", "description": "尺度参数", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.EXTREME_VALUE_MAX.value: {
        "name": "极大值分布 (Extreme Value Max)",
        "description": "Gumbel 右偏分布",
        "params": [
            {"name": "loc", "type": "float", "description": "位置参数", "default": 0.0},
            {"name": "scale", "type": "float", "description": "尺度参数", "default": 1.0, "min": 0.0},
        ],
    },
    DistributionType.STUDENT_T.value: {
        "name": "学生 t 分布 (Student's t)",
        "description": "小样本均值检验使用的分布",
        "params": [
            {"name": "df", "type": "float", "description": "自由度", "default": 10.0, "min": 0.0},
        ],
    },
    DistributionType.F.value: {
        "name": "F 分布 (Fisher-Snedecor)",
        "description": "方差分析中使用的分布",
        "params": [
            {"name": "dfn", "type": "float", "description": "分子自由度", "default": 5.0, "min": 0.0},
            {"name": "dfd", "type": "float", "description": "分母自由度", "default": 10.0, "min": 0.0},
        ],
    },
    DistributionType.CHI_SQUARE.value: {
        "name": "卡方分布 (Chi-Square)",
        "description": "独立标准正态变量平方和的分布",
        "params": [
            {"name": "df", "type": "float", "description": "自由度", "default": 5.0, "min": 0.0},
        ],
    },
    DistributionType.CUSTOM.value: {
        "name": "自定义离散分布 (Custom Discrete)",
        "description": "用户提供的离散数据点线性插值采样",
        "params": [
            {"name": "data", "type": "array", "description": "数据点列表", "default": []},
        ],
    },
    DistributionType.CUSTOM_CONTINUOUS.value: {
        "name": "自定义连续分布 (Custom Continuous)",
        "description": "基于数据点的核密度估计采样",
        "params": [
            {"name": "data", "type": "array", "description": "数据点列表", "default": []},
        ],
    },
}


# ---------------------------------------------------------------------------
# 采样函数
# ---------------------------------------------------------------------------

def _sample_normal(params: Dict[str, Any], size: int) -> np.ndarray:
    """正态分布采样。"""
    return np.random.normal(params["mean"], params["std"], size)


def _sample_uniform(params: Dict[str, Any], size: int) -> np.ndarray:
    """均匀分布采样。"""
    return np.random.uniform(params["min"], params["max"], size)


def _sample_triangular(params: Dict[str, Any], size: int) -> np.ndarray:
    """三角分布采样。"""
    return np.random.triangular(params["min"], params["mode"], params["max"], size)


def _sample_lognormal(params: Dict[str, Any], size: int) -> np.ndarray:
    """对数正态分布采样。"""
    return np.random.lognormal(params["mean"], params["sigma"], size)


def _sample_poisson(params: Dict[str, Any], size: int) -> np.ndarray:
    """泊松分布采样。"""
    return np.random.poisson(params["lam"], size).astype(float)


def _sample_binomial(params: Dict[str, Any], size: int) -> np.ndarray:
    """二项分布采样。"""
    return np.random.binomial(params["n"], params["p"], size).astype(float)


def _sample_exponential(params: Dict[str, Any], size: int) -> np.ndarray:
    """指数分布采样。"""
    lam = params["lambda"]
    return np.random.exponential(scale=1.0 / lam, size=size)


def _sample_gamma(params: Dict[str, Any], size: int) -> np.ndarray:
    """伽马分布采样。"""
    return np.random.gamma(params["shape"], params["scale"], size)


def _sample_beta(params: Dict[str, Any], size: int) -> np.ndarray:
    """贝塔分布采样。"""
    return np.random.beta(params["a"], params["b"], size)


def _sample_weibull(params: Dict[str, Any], size: int) -> np.ndarray:
    """威布尔分布采样。"""
    return np.random.weibull(params["shape"], size) * params["scale"]


def _sample_geometric(params: Dict[str, Any], size: int) -> np.ndarray:
    """几何分布采样。"""
    return np.random.geometric(params["p"], size).astype(float)


def _sample_hypergeometric(params: Dict[str, Any], size: int) -> np.ndarray:
    """超几何分布采样。"""
    return np.random.hypergeometric(
        params["ngood"], params["nbad"], params["nsample"], size
    ).astype(float)


def _sample_negative_binomial(params: Dict[str, Any], size: int) -> np.ndarray:
    """负二项分布采样。"""
    return np.random.negative_binomial(params["n"], params["p"], size).astype(float)


def _sample_logistic(params: Dict[str, Any], size: int) -> np.ndarray:
    """逻辑分布采样。"""
    return np.random.logistic(params["loc"], params["scale"], size)


def _sample_pareto(params: Dict[str, Any], size: int) -> np.ndarray:
    """帕累托分布采样。"""
    return np.random.pareto(params["shape"], size) + params["loc"]


def _sample_extreme_value_min(params: Dict[str, Any], size: int) -> np.ndarray:
    """极小值分布（Gumbel 左偏）采样。"""
    return stats.gumbel_l.rvs(loc=params["loc"], scale=params["scale"], size=size)


def _sample_extreme_value_max(params: Dict[str, Any], size: int) -> np.ndarray:
    """极大值分布（Gumbel 右偏）采样。"""
    return stats.gumbel_r.rvs(loc=params["loc"], scale=params["scale"], size=size)


def _sample_student_t(params: Dict[str, Any], size: int) -> np.ndarray:
    """学生 t 分布采样。"""
    return stats.t.rvs(df=params["df"], size=size)


def _sample_f(params: Dict[str, Any], size: int) -> np.ndarray:
    """F 分布采样。"""
    return stats.f.rvs(params["dfn"], params["dfd"], size=size)


def _sample_chi_square(params: Dict[str, Any], size: int) -> np.ndarray:
    """卡方分布采样。"""
    return np.random.chisquare(params["df"], size)


def _sample_custom(params: Dict[str, Any], size: int) -> np.ndarray:
    """自定义离散分布采样：对数据点线性插值。

    通过对经验 CDF 的逆变换进行采样，保持原始数据的边缘分布。
    """
    data = np.asarray(params["data"], dtype=float)
    if data.size == 0:
        return np.zeros(size)
    # 构建经验 CDF
    sorted_data = np.sort(data)
    n = len(sorted_data)
    # 在 [0, 1] 上均匀采样，然后插值
    u = np.random.uniform(0, 1, size)
    # 使用 np.interp 进行逆 CDF 采样
    cdf_y = np.arange(1, n + 1) / n
    return np.interp(u, cdf_y, sorted_data)


def _sample_custom_continuous(params: Dict[str, Any], size: int) -> np.ndarray:
    """自定义连续分布采样：基于核密度估计 (KDE)。

    使用 scipy.stats.gaussian_kde 进行非参数密度估计和采样。
    """
    data = np.asarray(params["data"], dtype=float)
    if data.size == 0:
        return np.zeros(size)
    if data.size < 2:
        # 数据太少时直接重复采样
        return np.random.choice(data, size=size)
    kde = stats.gaussian_kde(data)
    return kde.resample(size).flatten()


# ---------------------------------------------------------------------------
# 采样函数注册表
# ---------------------------------------------------------------------------

DISTRIBUTION_REGISTRY: Dict[str, Callable[[Dict[str, Any], int], np.ndarray]] = {
    DistributionType.NORMAL.value: _sample_normal,
    DistributionType.UNIFORM.value: _sample_uniform,
    DistributionType.TRIANGULAR.value: _sample_triangular,
    DistributionType.LOGNORMAL.value: _sample_lognormal,
    DistributionType.POISSON.value: _sample_poisson,
    DistributionType.BINOMIAL.value: _sample_binomial,
    DistributionType.EXPONENTIAL.value: _sample_exponential,
    DistributionType.GAMMA.value: _sample_gamma,
    DistributionType.BETA.value: _sample_beta,
    DistributionType.WEIBULL.value: _sample_weibull,
    DistributionType.GEOMETRIC.value: _sample_geometric,
    DistributionType.HYPERGEOMETRIC.value: _sample_hypergeometric,
    DistributionType.NEGATIVE_BINOMIAL.value: _sample_negative_binomial,
    DistributionType.LOGISTIC.value: _sample_logistic,
    DistributionType.PARETO.value: _sample_pareto,
    DistributionType.EXTREME_VALUE_MIN.value: _sample_extreme_value_min,
    DistributionType.EXTREME_VALUE_MAX.value: _sample_extreme_value_max,
    DistributionType.STUDENT_T.value: _sample_student_t,
    DistributionType.F.value: _sample_f,
    DistributionType.CHI_SQUARE.value: _sample_chi_square,
    DistributionType.CUSTOM.value: _sample_custom,
    DistributionType.CUSTOM_CONTINUOUS.value: _sample_custom_continuous,
}


# ---------------------------------------------------------------------------
# scipy.stats 分布映射（用于 PDF/CDF 计算）
# ---------------------------------------------------------------------------

def _get_scipy_dist(dist_type: str, params: Dict[str, Any]) -> Optional[stats.rv_continuous]:
    """获取 scipy.stats 分布对象（冻结参数）。

    Args:
        dist_type: 分布类型字符串
        params: 分布参数

    Returns:
        冻结的 scipy.stats 分布对象，若不适用则返回 None
    """
    mapping = {
        DistributionType.NORMAL.value: lambda p: stats.norm(loc=p["mean"], scale=p["std"]),
        DistributionType.UNIFORM.value: lambda p: stats.uniform(loc=p["min"], scale=p["max"] - p["min"]),
        DistributionType.TRIANGULAR.value: lambda p: stats.triang(
            c=(p["mode"] - p["min"]) / (p["max"] - p["min"]),
            loc=p["min"],
            scale=p["max"] - p["min"],
        ),
        DistributionType.LOGNORMAL.value: lambda p: stats.lognorm(s=p["sigma"], scale=math.exp(p["mean"])),
        DistributionType.EXPONENTIAL.value: lambda p: stats.expon(scale=1.0 / p["lambda"]),
        DistributionType.GAMMA.value: lambda p: stats.gamma(a=p["shape"], scale=p["scale"]),
        DistributionType.BETA.value: lambda p: stats.beta(a=p["a"], b=p["b"]),
        DistributionType.WEIBULL.value: lambda p: stats.weibull_min(c=p["shape"], scale=p["scale"]),
        DistributionType.LOGISTIC.value: lambda p: stats.logistic(loc=p["loc"], scale=p["scale"]),
        DistributionType.PARETO.value: lambda p: stats.pareto(b=p["shape"], loc=p["loc"]),
        DistributionType.EXTREME_VALUE_MIN.value: lambda p: stats.gumbel_l(loc=p["loc"], scale=p["scale"]),
        DistributionType.EXTREME_VALUE_MAX.value: lambda p: stats.gumbel_r(loc=p["loc"], scale=p["scale"]),
        DistributionType.STUDENT_T.value: lambda p: stats.t(df=p["df"]),
        DistributionType.F.value: lambda p: stats.f(dfn=p["dfn"], dfd=p["dfd"]),
        DistributionType.CHI_SQUARE.value: lambda p: stats.chi2(df=p["df"]),
        DistributionType.POISSON.value: lambda p: stats.poisson(mu=p["lam"]),
        DistributionType.BINOMIAL.value: lambda p: stats.binom(n=p["n"], p=p["p"]),
        DistributionType.GEOMETRIC.value: lambda p: stats.geom(p=p["p"]),
        DistributionType.NEGATIVE_BINOMIAL.value: lambda p: stats.nbinom(n=p["n"], p=p["p"]),
        DistributionType.HYPERGEOMETRIC.value: lambda p: stats.hypergeom(
            M=p["ngood"] + p["nbad"], n=p["ngood"], N=p["nsample"]
        ),
    }
    builder = mapping.get(dist_type)
    if builder is None:
        return None
    return builder(params)


# ---------------------------------------------------------------------------
# DistributionSampler 类
# ---------------------------------------------------------------------------

class DistributionSampler:
    """概率分布采样器。

    提供 22 种分布的采样、PDF/CDF 计算和分布元数据查询。
    使用策略模式，通过 DISTRIBUTION_REGISTRY 分发到具体采样函数。
    """

    def __init__(self) -> None:
        """初始化采样器。"""
        self._registry = DISTRIBUTION_REGISTRY

    def sample(self, dist_type: str, params: Dict[str, Any], size: int) -> np.ndarray:
        """从指定分布生成随机样本。

        Args:
            dist_type: 分布类型字符串
            params: 分布参数字典
            size: 采样数量

        Returns:
            长度为 size 的 numpy 数组

        Raises:
            ValueError: 不支持的分布类型
        """
        sampler_fn = self._registry.get(dist_type)
        if sampler_fn is None:
            raise ValueError(f"不支持的分布类型: {dist_type}")
        return sampler_fn(params, size)

    def get_pdf(
        self, dist_type: str, params: Dict[str, Any], x: np.ndarray
    ) -> np.ndarray:
        """计算概率密度函数 (PDF) 值。

        对于离散分布，返回概率质量函数 (PMF)。

        Args:
            dist_type: 分布类型字符串
            params: 分布参数字典
            x: 求值点数组

        Returns:
            PDF 值数组

        Raises:
            ValueError: 不支持的分布类型
        """
        # 自定义分布使用经验方法
        if dist_type == DistributionType.CUSTOM.value:
            data = np.asarray(params.get("data", []), dtype=float)
            if data.size == 0:
                return np.zeros_like(x, dtype=float)
            kde = stats.gaussian_kde(data)
            return kde(x)

        if dist_type == DistributionType.CUSTOM_CONTINUOUS.value:
            data = np.asarray(params.get("data", []), dtype=float)
            if data.size == 0:
                return np.zeros_like(x, dtype=float)
            kde = stats.gaussian_kde(data)
            return kde(x)

        scipy_dist = _get_scipy_dist(dist_type, params)
        if scipy_dist is None:
            raise ValueError(f"不支持 PDF 计算的分布类型: {dist_type}")
        return scipy_dist.pdf(x)

    def get_cdf(
        self, dist_type: str, params: Dict[str, Any], x: np.ndarray
    ) -> np.ndarray:
        """计算累积分布函数 (CDF) 值。

        Args:
            dist_type: 分布类型字符串
            params: 分布参数字典
            x: 求值点数组

        Returns:
            CDF 值数组

        Raises:
            ValueError: 不支持的分布类型
        """
        # 自定义分布使用经验 CDF
        if dist_type in (
            DistributionType.CUSTOM.value,
            DistributionType.CUSTOM_CONTINUOUS.value,
        ):
            data = np.asarray(params.get("data", []), dtype=float)
            if data.size == 0:
                return np.zeros_like(x, dtype=float)
            sorted_data = np.sort(data)
            n = len(sorted_data)
            return np.searchsorted(sorted_data, x, side="right") / n

        scipy_dist = _get_scipy_dist(dist_type, params)
        if scipy_dist is None:
            raise ValueError(f"不支持 CDF 计算的分布类型: {dist_type}")
        return scipy_dist.cdf(x)

    def get_distribution_info(self) -> Dict[str, Any]:
        """获取所有分布的元数据。

        返回每种分布的名称、描述和参数定义，用于前端动态渲染参数表单。

        Returns:
            分布元数字典，键为分布类型字符串
        """
        return _DISTRIBUTION_INFO.copy()

    def get_supported_types(self) -> List[str]:
        """获取所有支持的分布类型列表。

        Returns:
            分布类型字符串列表
        """
        return list(self._registry.keys())

    def validate_params(self, dist_type: str, params: Dict[str, Any]) -> Tuple[bool, str]:
        """验证分布参数是否合法。

        Args:
            dist_type: 分布类型字符串
            params: 分布参数字典

        Returns:
            (是否合法, 错误消息)
        """
        info = _DISTRIBUTION_INFO.get(dist_type)
        if info is None:
            return False, f"不支持的分布类型: {dist_type}"

        for param_def in info["params"]:
            name = param_def["name"]
            if name not in params:
                return False, f"缺少参数: {name}"
            val = params[name]
            if val is None:
                return False, f"参数 {name} 不能为空"
            if "min" in param_def and isinstance(val, (int, float)) and val < param_def["min"]:
                return False, f"参数 {name} 不能小于 {param_def['min']}"
            if "max" in param_def and isinstance(val, (int, float)) and val > param_def["max"]:
                return False, f"参数 {name} 不能大于 {param_def['max']}"

        return True, ""
