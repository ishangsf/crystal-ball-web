"""分析服务。

敏感性分析、龙卷风图、2D 模拟、Bootstrap 等。
"""

import threading
from typing import Any, Dict, List, Optional

import numpy as np

from app.engine.bootstrap import run_bootstrap as _run_bootstrap
from app.engine.sensitivity import compute_sensitivity
from app.engine.simulation_2d import run_2d_simulation as _run_2d
from app.engine.tornado import compute_tornado
from app.schemas.model import Model
from app.tasks.task_manager import TaskManager, get_task_manager
from app.utils.logger import get_logger
from app.utils.math_utils import generate_id

logger = get_logger(__name__)
_task_manager: TaskManager = get_task_manager()


def analyze_sensitivity(
    simulation_result: Dict[str, Any],
    method: str = "spearman",
) -> Dict[str, Any]:
    """敏感性分析。

    Args:
        simulation_result: 模拟结果数据（需包含假设样本和预测值）。
        method: 相关系数方法 (pearson / spearman)。

    Returns:
        敏感性分析结果。
    """
    assumption_samples = np.asarray(
        simulation_result.get("assumption_samples", []), dtype=float
    )
    forecast_values = np.asarray(
        simulation_result.get("forecast_values", []), dtype=float
    )
    assumption_ids = simulation_result.get("assumption_ids", [])
    assumption_names = simulation_result.get("assumption_names", [])

    if assumption_samples.size == 0 or forecast_values.size == 0:
        return {"error": "缺少假设样本或预测值数据"}

    if assumption_samples.ndim == 1:
        assumption_samples = assumption_samples.reshape(-1, 1)

    results = compute_sensitivity(
        assumption_samples,
        forecast_values,
        assumption_ids=assumption_ids,
        assumption_names=assumption_names,
        method=method,
    )
    logger.info("敏感性分析完成: method=%s", method)
    return {
        "method": method,
        "forecast_id": simulation_result.get("forecast_id", ""),
        "forecast_name": simulation_result.get("forecast_name", ""),
        "items": results,
    }


def analyze_tornado(
    model: Model,
    forecast_id: str,
    delta: float = 0.10,
    trials: int = 1000,
) -> Dict[str, Any]:
    """龙卷风图分析。

    Args:
        model: 模型定义。
        forecast_id: 预测变量 ID。
        delta: 变化幅度（默认 10%）。
        trials: 每次变动运行的模拟次数。

    Returns:
        龙卷风分析结果。
    """
    result = compute_tornado(model, forecast_id, delta=delta, trials=trials)
    logger.info("龙卷风分析完成: forecast=%s, delta=%s", forecast_id, delta)
    return result


def _run_2d_task(
    model: Model,
    uncertainty_ids: List[str],
    variability_ids: List[str],
    outer_runs: int,
    inner_runs: int,
    task_id: str,
    cancel_event: Optional[threading.Event] = None,
) -> Dict[str, Any]:
    """实际执行 2D 模拟的函数（在线程池中运行）。"""

    def progress_callback(progress: float, **kwargs: Any) -> None:
        if cancel_event and cancel_event.is_set():
            raise RuntimeError("任务被用户取消")
        _task_manager.update_progress(task_id, progress, **kwargs)

    return _run_2d(
        model,
        uncertainty_assumption_ids=uncertainty_ids,
        variability_assumption_ids=variability_ids,
        outer_runs=outer_runs,
        inner_runs=inner_runs,
        progress_callback=progress_callback,
        cancel_event=cancel_event,
    )


def run_2d_simulation(
    model: Model,
    uncertainty_ids: List[str],
    variability_ids: List[str],
    outer_runs: int = 100,
    inner_runs: int = 1000,
) -> str:
    """提交 2D 模拟任务。

    Args:
        model: 模型定义。
        uncertainty_ids: 不确定性假设 ID 列表。
        variability_ids: 可变性假设 ID 列表。
        outer_runs: 外循环次数。
        inner_runs: 内循环次数。

    Returns:
        task_id。
    """
    task_id = generate_id("sim2d_")
    _task_manager.submit_task(
        task_id,
        "analysis",
        _run_2d_task,
        model,
        uncertainty_ids,
        variability_ids,
        outer_runs,
        inner_runs,
        task_id,
    )
    logger.info("2D 模拟任务已启动: task=%s", task_id)
    return task_id


def run_bootstrap(
    data: List[float],
    statistic: str = "mean",
    n_resamples: int = 10000,
    confidence_level: float = 0.95,
    percentile: Optional[int] = None,
    seed: Optional[int] = None,
) -> Dict[str, Any]:
    """Bootstrap 分析。

    Args:
        data: 原始数据列表。
        statistic: 要估计的统计量。
        n_resamples: 重采样次数。
        confidence_level: 置信水平。
        percentile: 若统计量为 percentile，指定百分位。
        seed: 随机种子。

    Returns:
        Bootstrap 分析结果。
    """
    result = _run_bootstrap(
        data,
        statistic=statistic,
        n_resamples=n_resamples,
        confidence_level=confidence_level,
        percentile=percentile,
        seed=seed,
    )
    logger.info("Bootstrap 分析完成")
    return result
