"""数学工具函数。"""

import uuid
from typing import Any


def safe_float(x: Any, default: float = 0.0) -> float:
    """安全转换为 float，失败返回默认值。

    Args:
        x: 输入值。
        default: 转换失败时的默认值。

    Returns:
        转换后的 float。
    """
    try:
        if x is None:
            return default
        result = float(x)
        if result != result:  # NaN 检测
            return default
        return result
    except (TypeError, ValueError):
        return default


def format_number(x: Any, decimals: int = 4) -> float | int:
    """格式化数字到指定小数位。

    Args:
        x: 输入值。
        decimals: 保留小数位数。

    Returns:
        格式化后的 float，转换失败返回 0。
    """
    val = safe_float(x, 0.0)
    return round(val, decimals)


def generate_id(prefix: str = "") -> str:
    """生成唯一 ID。

    Args:
        prefix: ID 前缀，例如 ``"proj_"``。

    Returns:
        带可选前缀的 UUID4 字符串。
    """
    return f"{prefix}{uuid.uuid4().hex}"
