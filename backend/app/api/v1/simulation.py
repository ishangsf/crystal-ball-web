"""模拟路由。"""

import asyncio
import json

from fastapi import APIRouter
from sse_starlette.sse import EventSourceResponse

from app.api.deps import CurrentUser
from app.services.simulation_service import (
    cancel_simulation,
    get_simulation_result,
    start_simulation,
)
from app.tasks.task_manager import get_task_manager
from app.utils.logger import get_logger
from app.utils.response import error_response, success_response

logger = get_logger(__name__)
router = APIRouter(tags=["模拟"])

_task_manager = get_task_manager()


@router.post("/simulate")
def simulate(body: dict, user: CurrentUser = None) -> dict:
    """启动蒙特卡洛模拟。

    请求体:
    ``{"project_id": str, "model": dict, "config": dict}``
    """
    project_id = body.get("project_id", "")
    model = body.get("model")
    config = body.get("config", {})

    if not project_id:
        return error_response(400, "project_id 不能为空")
    if model is None:
        return error_response(400, "model 不能为空")

    task_id = start_simulation(project_id, model, config)
    return success_response({"task_id": task_id})


@router.get("/tasks/{task_id}")
def get_task_status(task_id: str, user: CurrentUser = None) -> dict:
    """获取任务状态。"""
    try:
        result = get_simulation_result(task_id)
        return success_response(result)
    except ValueError as e:
        return error_response(404, str(e))


@router.get("/tasks/{task_id}/result")
def get_task_result(task_id: str, user: CurrentUser = None) -> dict:
    """获取任务结果（仅 completed 状态返回 result）。"""
    try:
        status = get_simulation_result(task_id)
        if status.get("status") != "completed":
            return error_response(400, f"任务未完成，当前状态: {status.get('status')}")
        return success_response(status.get("result"))
    except ValueError as e:
        return error_response(404, str(e))


@router.post("/tasks/{task_id}/cancel")
def cancel_task(task_id: str, user: CurrentUser = None) -> dict:
    """取消任务。"""
    result = cancel_simulation(task_id)
    if not result:
        return error_response(404, "任务不存在或无法取消")
    return success_response(message="任务已取消")


@router.get("/tasks/{task_id}/stream")
async def stream_task(task_id: str, user: CurrentUser = None) -> EventSourceResponse:
    """SSE 实时推送任务进度。

    返回 ``text/event-stream``，每条消息为 JSON 格式的任务状态更新。
    """
    status = _task_manager.get_status(task_id)
    if status is None:
        return EventSourceResponse(
            iter([{"event": "error", "data": json.dumps({"message": "任务不存在"})}])
        )

    queue = _task_manager.add_sse_queue(task_id)

    async def event_generator():
        """SSE 事件生成器。"""
        try:
            # 先推送当前状态
            yield {
                "event": "status",
                "data": json.dumps(status.to_dict()),
            }

            # 如果任务已经结束则直接退出
            if status.status in ("completed", "failed", "cancelled"):
                return

            # 持续监听队列
            while True:
                try:
                    data = await asyncio.wait_for(queue.get(), timeout=30.0)
                    yield {
                        "event": "status",
                        "data": json.dumps(data),
                    }
                    # 任务结束后退出
                    if data.get("status") in ("completed", "failed", "cancelled"):
                        break
                except asyncio.TimeoutError:
                    # 发送心跳保活
                    yield {"event": "ping", "data": ""}
        finally:
            _task_manager.remove_sse_queue(task_id, queue)

    return EventSourceResponse(event_generator())
