"""优化服务。

将优化任务提交到 TaskManager 执行。
"""

import threading
from typing import Any

from app.engine.optimizer import OptimizerEngine
from app.tasks.task_manager import TaskManager, get_task_manager
from app.utils.logger import get_logger
from app.utils.math_utils import generate_id

logger = get_logger(__name__)
_task_manager: TaskManager = get_task_manager()


def _run_optimization(
    project_id: str,
    model: dict[str, Any],
    config: dict[str, Any],
    task_id: str,
    cancel_event: threading.Event | None = None,
) -> dict[str, Any]:
    """实际执行优化的函数（在线程池中运行）。

    Args:
        project_id: 所属项目 ID。
        model: 模型数据。
        config: 优化配置。
        task_id: 任务 ID，用于进度回调。
        cancel_event: 取消事件标志。

    Returns:
        优化结果字典。
    """
    engine = OptimizerEngine()

    def progress_callback(progress: float, **kwargs: Any) -> None:
        """进度回调，转发给 TaskManager。"""
        if cancel_event and cancel_event.is_set():
            raise RuntimeError("任务被用户取消")
        _task_manager.update_progress(task_id, progress, **kwargs)

    result = engine.optimize(model, config, progress_callback=progress_callback)
    return result


def start_optimization(project_id: str, model: dict[str, Any], config: dict[str, Any]) -> str:
    """启动优化任务。

    Args:
        project_id: 所属项目 ID。
        model: 模型数据。
        config: 优化配置。

    Returns:
        task_id。
    """
    task_id = generate_id("opt_")
    _task_manager.submit_task(
        task_id,
        "optimization",
        _run_optimization,
        project_id,
        model,
        config,
        task_id,
    )
    logger.info("优化任务已启动: project=%s, task=%s", project_id, task_id)
    return task_id


def get_optimization_result(task_id: str) -> dict[str, Any]:
    """获取优化任务结果。

    Args:
        task_id: 任务 ID。

    Returns:
        任务状态字典（含 result 字段）。

    Raises:
        ValueError: 任务不存在。
    """
    status = _task_manager.get_status(task_id)
    if status is None:
        raise ValueError(f"任务不存在: {task_id}")
    return status.to_dict()
