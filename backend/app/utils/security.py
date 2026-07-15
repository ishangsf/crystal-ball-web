"""安全工具 —— JWT 生成/验证、密码哈希。

简化方案：固定用户 admin/admin123。
"""

from datetime import datetime, timedelta, timezone
from typing import Any

from jose import jwt
from passlib.context import CryptContext

from app.config import ACCESS_TOKEN_EXPIRE_MINUTES, ALGORITHM, ADMIN_PASSWORD, ADMIN_USERNAME, SECRET_KEY

_pwd_context: CryptContext = CryptContext(schemes=["bcrypt"], deprecated="auto")


# ── 密码哈希 ──────────────────────────────────────────────

def hash_password(password: str) -> str:
    """对明文密码进行 bcrypt 哈希。"""
    return _pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    """验证明文密码与哈希是否匹配。"""
    return _pwd_context.verify(plain, hashed)


# ── JWT ───────────────────────────────────────────────────

def create_access_token(data: dict[str, Any], expires_delta: timedelta | None = None) -> str:
    """生成 JWT access token。

    Args:
        data: 要编码到 token 中的数据，通常包含 ``{"sub": username}``。
        expires_delta: 过期时长，为 None 则使用默认配置。

    Returns:
        编码后的 JWT 字符串。
    """
    to_encode: dict[str, Any] = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def verify_token(token: str) -> dict[str, Any]:
    """验证 JWT token 并返回 payload。

    Args:
        token: JWT 字符串。

    Returns:
        解码后的 payload 字典。

    Raises:
        jwt.PyJWTError: token 无效或过期时抛出。
    """
    payload: dict[str, Any] = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    return payload


# ── 固定用户验证 ──────────────────────────────────────────

def authenticate_user(username: str, password: str) -> dict[str, Any] | None:
    """验证固定用户凭据。

    Returns:
        用户信息字典，验证失败返回 None。
    """
    if username == ADMIN_USERNAME and password == ADMIN_PASSWORD:
        return {
            "username": ADMIN_USERNAME,
            "role": "admin",
        }
    return None
