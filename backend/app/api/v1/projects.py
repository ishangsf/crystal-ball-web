"""项目管理路由。"""

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser
from app.services import project_service
from app.utils.response import error_response, success_response

router = APIRouter(prefix="/projects", tags=["项目"])


# ── 项目 CRUD ─────────────────────────────────────────────

@router.get("")
def list_projects(
    search: str | None = Query(None, description="按名称模糊搜索"),
    page: int = Query(1, ge=1, description="页码"),
    page_size: int = Query(20, ge=1, le=100, description="每页条数"),
    user: CurrentUser = None,
) -> dict:
    """获取项目列表（分页+搜索）。"""
    result = project_service.list_projects(search=search, page=page, page_size=page_size)
    return success_response(result)


@router.post("")
def create_project(body: dict, user: CurrentUser = None) -> dict:
    """创建项目。

    请求体: ``{"name": str, "description": str}``
    """
    name = body.get("name", "")
    if not name:
        return error_response(400, "项目名称不能为空")
    description = body.get("description", "")
    project = project_service.create_project(name, description, owner=user.get("username", "admin"))
    return success_response(project)


@router.get("/{project_id}")
def get_project(project_id: str, user: CurrentUser = None) -> dict:
    """获取项目详情。"""
    project = project_service.get_project(project_id)
    if project is None:
        return error_response(404, "项目不存在")
    return success_response(project)


@router.put("/{project_id}")
def update_project(project_id: str, body: dict, user: CurrentUser = None) -> dict:
    """更新项目信息。"""
    project = project_service.update_project(project_id, body)
    if project is None:
        return error_response(404, "项目不存在")
    return success_response(project)


@router.delete("/{project_id}")
def delete_project(project_id: str, user: CurrentUser = None) -> dict:
    """删除项目及其关联数据。"""
    result = project_service.delete_project(project_id)
    if not result:
        return error_response(404, "项目不存在")
    return success_response(message="项目已删除")


# ── 方案管理 ──────────────────────────────────────────────

@router.get("/{project_id}/scenarios")
def list_scenarios(project_id: str, user: CurrentUser = None) -> dict:
    """列出项目下所有方案。"""
    scenarios = project_service.list_scenarios(project_id)
    return success_response(scenarios)


@router.post("/{project_id}/scenarios")
def create_scenario(project_id: str, body: dict, user: CurrentUser = None) -> dict:
    """创建方案。

    请求体: ``{"name": str, "config": dict}``
    """
    name = body.get("name", "")
    if not name:
        return error_response(400, "方案名称不能为空")
    config = body.get("config", {})
    scenario = project_service.save_scenario(project_id, name, config)
    return success_response(scenario)


@router.get("/{project_id}/scenarios/{scenario_id}")
def get_scenario(project_id: str, scenario_id: str, user: CurrentUser = None) -> dict:
    """获取方案详情。"""
    scenario = project_service.get_scenario(project_id, scenario_id)
    if scenario is None:
        return error_response(404, "方案不存在")
    return success_response(scenario)


@router.delete("/{project_id}/scenarios/{scenario_id}")
def delete_scenario(project_id: str, scenario_id: str, user: CurrentUser = None) -> dict:
    """删除方案。"""
    result = project_service.delete_scenario(project_id, scenario_id)
    if not result:
        return error_response(404, "方案不存在")
    return success_response(message="方案已删除")


# ── 模拟历史 ──────────────────────────────────────────────

@router.get("/{project_id}/simulations")
def list_simulations(project_id: str, user: CurrentUser = None) -> dict:
    """列出项目的模拟历史。"""
    from app.services.simulation_service import list_simulations as _list_sims
    sims = _list_sims(project_id)
    return success_response(sims)
