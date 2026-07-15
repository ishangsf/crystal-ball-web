"""概率分布数据模型。

定义分布类型枚举和分布参数模型，用于描述蒙特卡洛模拟中的假设变量。
"""

from enum import Enum
from typing import Any, Dict

from pydantic import BaseModel, field_validator


class DistributionType(str, Enum):
    """支持的分布类型枚举。

    对标 Oracle Crystal Ball 的分布类型。
    """

    NORMAL = "normal"
    UNIFORM = "uniform"
    TRIANGULAR = "triangular"
    LOGNORMAL = "lognormal"
    POISSON = "poisson"
    BINOMIAL = "binomial"
    EXPONENTIAL = "exponential"
    GAMMA = "gamma"
    BETA = "beta"
    WEIBULL = "weibull"
    GEOMETRIC = "geometric"
    HYPERGEOMETRIC = "hypergeometric"
    NEGATIVE_BINOMIAL = "negative_binomial"
    LOGISTIC = "logistic"
    PARETO = "pareto"
    EXTREME_VALUE_MIN = "extreme_value_min"
    EXTREME_VALUE_MAX = "extreme_value_max"
    STUDENT_T = "student_t"
    F = "f"
    CHI_SQUARE = "chi_square"
    CUSTOM = "custom"
    CUSTOM_CONTINUOUS = "custom_continuous"


class Distribution(BaseModel):
    """概率分布模型。

    描述一个随机变量的分布类型及其参数。

    Attributes:
        type: 分布类型
        params: 分布参数字典，键为参数名，值为参数值
    """

    type: DistributionType
    params: Dict[str, Any] = {}

    @field_validator("params")
    @classmethod
    def validate_params(cls, v: Dict[str, Any]) -> Dict[str, Any]:
        """验证参数字典不为 None。"""
        if v is None:
            return {}
        return v
