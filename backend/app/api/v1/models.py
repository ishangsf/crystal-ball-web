"""模型管理路由。"""

from fastapi import APIRouter

from app.api.deps import CurrentUser
from app.services import project_service
from app.utils.response import error_response, success_response

router = APIRouter(prefix="/projects", tags=["模型"])


@router.get("/{project_id}/model")
def get_model(project_id: str, user: CurrentUser = None) -> dict:
    """获取项目模型。"""
    model = project_service.get_model(project_id)
    if model is None:
        return error_response(404, "模型不存在")
    return success_response(model)


@router.put("/{project_id}/model")
def save_model(project_id: str, body: dict, user: CurrentUser = None) -> dict:
    """保存项目模型。

    请求体为完整的模型数据。
    """
    # 检查项目是否存在
    project = project_service.get_project(project_id)
    if project is None:
        return error_response(404, "项目不存在")
    model = project_service.save_model(project_id, body)
    return success_response(model)


@router.post("/{project_id}/model/validate")
def validate_model(project_id: str, body: dict, user: CurrentUser = None) -> dict:
    """验证模型结构。

    请求体为完整的模型数据。
    """
    result = project_service.validate_model(body)
    return success_response(result)
