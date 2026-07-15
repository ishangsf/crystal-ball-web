"""认证路由。"""

from fastapi import APIRouter

from app.api.deps import CurrentUser
from app.services import auth_service
from app.utils.response import error_response, success_response

router = APIRouter(prefix="/auth", tags=["认证"])


@router.post("/login")
def login(body: dict) -> dict:
    """用户登录。

    请求体: ``{"username": str, "password": str}``

    返回: ``{"code": 0, "data": {"access_token": str, "token_type": "bearer", "user": {...}}}``
    """
    username = body.get("username", "")
    password = body.get("password", "")
    if not username or not password:
        return error_response(400, "用户名和密码不能为空")

    try:
        result = auth_service.login(username, password)
        return success_response(result)
    except ValueError as e:
        return error_response(401, str(e))


@router.post("/logout")
def logout() -> dict:
    """退出登录（无状态 JWT，前端丢弃 token 即可）。"""
    return success_response(message="已退出登录")


@router.get("/me")
def me(user: CurrentUser) -> dict:
    """获取当前用户信息。"""
    return success_response(user)
