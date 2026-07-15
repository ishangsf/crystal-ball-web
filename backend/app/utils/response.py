"""统一响应格式辅助函数。

所有 API 返回 ``{"code": 0, "message": "success", "data": ...}``，
错误返回 ``{"code": 非0, "message": "错误信息"}``。
"""

from typing import Any


def success_response(data: Any = None, message: str = "success") -> dict[str, Any]:
    """构造成功响应。"""
    return {"code": 0, "message": message, "data": data}


def error_response(code: int, message: str) -> dict[str, Any]:
    """构造错误响应。"""
    return {"code": code, "message": message}
