"""通用响应包装模型。

提供统一的 API 响应格式。
"""

from typing import Any, Generic, Optional, TypeVar

from pydantic import BaseModel

T = TypeVar("T")


class ResponseBase(BaseModel, Generic[T]):
    """统一响应包装模型。

    Attributes:
        code: 状态码，0 表示成功，非 0 表示错误
        message: 响应消息
        data: 响应数据
    """

    code: int = 0
    message: str = "success"
    data: Optional[T] = None

    @classmethod
    def success(cls, data: Any = None, message: str = "success") -> "ResponseBase[Any]":
        """构建成功响应。

        Args:
            data: 响应数据
            message: 响应消息

        Returns:
            ResponseBase 实例
        """
        return cls(code=0, message=message, data=data)

    @classmethod
    def error(cls, message: str, code: int = -1, data: Any = None) -> "ResponseBase[Any]":
        """构建错误响应。

        Args:
            message: 错误消息
            code: 错误码
            data: 附加数据

        Returns:
            ResponseBase 实例
        """
        return cls(code=code, message=message, data=data)
