"""模拟服务。

将蒙特卡洛模拟任务提交到 TaskManager 执行，管理结果记录。
"""

import threading
from typing import Any

from app.engine.monte_carlo import MonteCarloEngine
from app.schemas.model import Model
from app.schemas.simulation import SimulationConfig, SimulationResult
from app.storage.json_storage import JsonStorage
from app.tasks.task_manager import TaskManager, get_task_manager
from app.utils.logger import get_logger
from app.utils.math_utils import generate_id

logger = get_logger(__name__)
_storage = JsonStorage()
_task_manager: TaskManager = get_task_manager()


def _run_simulation(
    project_id: str,
    model_dict: dict,
    config_dict: dict,
    task_id: str,
    cancel_event: threading.Event | None = None,
) -> dict[str, Any]:
    """实际执行蒙特卡洛模拟的函数（在线程池中运行）。"""
    engine = MonteCarloEngine()

    # 将 dict 转换为 Pydantic 对象
    model = Model(**model_dict)
    config = SimulationConfig(**config_dict)

    def progress_callback(progress: float, **kwargs: Any) -> None:
        if cancel_event and cancel_event.is_set():
            raise RuntimeError("任务被用户取消")
        _task_manager.update_progress(task_id, progress, **kwargs)

    result = engine.run(model, config, progress_callback=progress_callback, cancel_event=cancel_event)
    # 转换为可序列化的 dict
    return result.model_dump()


def start_simulation(project_id: str, model: dict[str, Any], config: dict[str, Any]) -> str:
    """启动模拟任务。"""
    task_id = generate_id("sim_")
    _task_manager.submit_task(
        task_id,
        "simulation",
        _run_simulation,
        project_id,
        model,
        config,
        task_id,
    )
    logger.info("模拟任务已启动: project=%s, task=%s", project_id, task_id)
    return task_id


def get_simulation_result(task_id: str) -> dict[str, Any]:
    """获取模拟任务结果。"""
    status = _task_manager.get_status(task_id)
    if status is None:
        raise ValueError(f"任务不存在: {task_id}")
    return status.to_dict()


def cancel_simulation(task_id: str) -> bool:
    """取消模拟任务。"""
    return _task_manager.cancel_task(task_id)


def list_simulations(project_id: str) -> list[dict[str, Any]]:
    """列出项目的模拟历史。"""
    return _storage.list_simulations(project_id)
