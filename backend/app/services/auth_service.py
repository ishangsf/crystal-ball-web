"""认证服务。

简化方案：固定用户 admin/admin123，JWT token 认证。
"""

from typing import Any

from app.config import ADMIN_USERNAME
from app.utils.logger import get_logger
from app.utils.security import (
    authenticate_user,
    create_access_token,
    verify_token,
)

logger = get_logger(__name__)


def login(username: str, password: str) -> dict[str, Any]:
    """用户登录。

    Args:
        username: 用户名。
        password: 密码。

    Returns:
        包含 token 和用户信息的字典。

    Raises:
        ValueError: 用户名或密码错误。
    """
    user = authenticate_user(username, password)
    if user is None:
        raise ValueError("用户名或密码错误")

    token = create_access_token({"sub": username, "role": user["role"]})
    logger.info("用户登录成功: %s", username)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user,
    }


def get_current_user(token: str) -> dict[str, Any]:
    """从 token 解析当前用户信息。

    Args:
        token: JWT token 字符串。

    Returns:
        用户信息字典。

    Raises:
        ValueError: token 无效或过期。
    """
    try:
        payload = verify_token(token)
    except Exception as e:
        raise ValueError(f"无效的 token: {e}")

    username = payload.get("sub")
    if username is None:
        raise ValueError("token 中缺少用户信息")

    return {
        "username": username,
        "role": payload.get("role", "user"),
    }
