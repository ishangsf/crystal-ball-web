"""分析路由。"""

from fastapi import APIRouter

from app.api.deps import CurrentUser
from app.services.analysis_service import (
    analyze_sensitivity,
    analyze_tornado,
    run_2d_simulation,
    run_bootstrap,
)
from app.utils.response import error_response, success_response

router = APIRouter(prefix="/analyze", tags=["分析"])


@router.post("/sensitivity")
def sensitivity(body: dict, user: CurrentUser = None) -> dict:
    """敏感性分析。

    请求体:
    ``{"simulation_result": dict, "method": str}``
    method 可选: correlation / regression / morris
    """
    simulation_result = body.get("simulation_result")
    method = body.get("method", "correlation")

    if simulation_result is None:
        return error_response(400, "simulation_result 不能为空")

    result = analyze_sensitivity(simulation_result, method=method)
    return success_response(result)


@router.post("/tornado")
def tornado(body: dict, user: CurrentUser = None) -> dict:
    """龙卷风图分析。

    请求体:
    ``{"model": dict, "forecast_id": str, "delta": float}``
    """
    model = body.get("model")
    forecast_id = body.get("forecast_id", "")
    delta = body.get("delta", 0.1)

    if model is None:
        return error_response(400, "model 不能为空")
    if not forecast_id:
        return error_response(400, "forecast_id 不能为空")

    result = analyze_tornado(model, forecast_id=forecast_id, delta=delta)
    return success_response(result)


@router.post("/2d-simulation")
def two_d_simulation(body: dict, user: CurrentUser = None) -> dict:
    """2D 模拟（决策+不确定性双维度）。

    请求体:
    ``{"model": dict, "config": dict}``

    返回 task_id，通过 ``/tasks/{task_id}`` 查询进度和结果。
    """
    model = body.get("model")
    config = body.get("config", {})

    if model is None:
        return error_response(400, "model 不能为空")

    task_id = run_2d_simulation(model, config)
    return success_response({"task_id": task_id})


@router.post("/bootstrap")
def bootstrap(body: dict, user: CurrentUser = None) -> dict:
    """Bootstrap 分析。

    请求体:
    ``{"data": list[float], "config": dict}``
    """
    data = body.get("data")
    config = body.get("config")

    if data is None or not isinstance(data, list):
        return error_response(400, "data 必须是数值列表")

    result = run_bootstrap(data, config)
    return success_response(result)
