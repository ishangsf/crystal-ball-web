"""优化路由。"""

from fastapi import APIRouter

from app.api.deps import CurrentUser
from app.services.optimizer_service import start_optimization
from app.utils.response import error_response, success_response

router = APIRouter(tags=["优化"])


@router.post("/optimize")
def optimize(body: dict, user: CurrentUser = None) -> dict:
    """启动优化任务。

    请求体:
    ``{"project_id": str, "model": dict, "config": dict}``

    优化任务状态和结果复用 ``/tasks/{task_id}`` 系列端点查询。
    """
    project_id = body.get("project_id", "")
    model = body.get("model")
    config = body.get("config", {})

    if not project_id:
        return error_response(400, "project_id 不能为空")
    if model is None:
        return error_response(400, "model 不能为空")

    task_id = start_optimization(project_id, model, config)
    return success_response({"task_id": task_id})
