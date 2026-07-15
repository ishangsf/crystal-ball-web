"""API 依赖注入。"""

from fastapi import Depends, Header, HTTPException, status
from typing import Annotated

from app.services.auth_service import get_current_user as _get_current_user_service


def get_current_user(authorization: Annotated[str | None, Header()] = None) -> dict:
    """从 Authorization header 解析 JWT，返回当前用户信息。

    用作 FastAPI 依赖注入。

    Args:
        authorization: ``Authorization: Bearer <token>`` 头。

    Returns:
        用户信息字典。

    Raises:
        HTTPException: 401 未授权。
    """
    if not authorization:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="缺少 Authorization 头",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 解析 Bearer token
    parts = authorization.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="无效的 Authorization 格式，应为 Bearer <token>",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = parts[1]
    try:
        user = _get_current_user_service(token)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(e),
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user


# 便捷的类型别名，供路由函数使用
CurrentUser = Annotated[dict, Depends(get_current_user)]
