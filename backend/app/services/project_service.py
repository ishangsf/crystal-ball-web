"""项目管理服务。

处理项目 CRUD、方案管理、模型管理的业务逻辑。
"""

from datetime import datetime, timezone
from typing import Any

from app.storage.json_storage import JsonStorage
from app.utils.logger import get_logger
from app.utils.math_utils import generate_id

logger = get_logger(__name__)
_storage = JsonStorage()


# ── 项目 CRUD ─────────────────────────────────────────────

def list_projects(search: str | None = None, page: int = 1, page_size: int = 20) -> dict[str, Any]:
    """列出项目，支持搜索和分页。

    Args:
        search: 按名称模糊搜索。
        page: 页码（从 1 开始）。
        page_size: 每页条数。

    Returns:
        ``{"items": [...], "total": int, "page": int, "page_size": int}``
    """
    projects = _storage.list_projects()
    if search:
        search_lower = search.lower()
        projects = [p for p in projects if search_lower in p.get("name", "").lower()]

    total = len(projects)
    start = (page - 1) * page_size
    end = start + page_size
    return {
        "items": projects[start:end],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def create_project(name: str, description: str = "", owner: str = "admin") -> dict[str, Any]:
    """创建项目。

    Args:
        name: 项目名称。
        description: 项目描述。
        owner: 所有者。

    Returns:
        创建的项目字典。
    """
    now = datetime.now(timezone.utc).isoformat()
    project: dict[str, Any] = {
        "id": generate_id("proj_"),
        "name": name,
        "description": description,
        "owner": owner,
        "created_at": now,
        "updated_at": now,
    }
    _storage.save_project(project)
    logger.info("项目已创建: id=%s, name=%s", project["id"], name)
    return project


def get_project(project_id: str) -> dict[str, Any] | None:
    """获取项目详情。"""
    return _storage.load_project(project_id)


def update_project(project_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    """更新项目信息。

    Args:
        project_id: 项目 ID。
        updates: 要更新的字段（不含 id、created_at）。

    Returns:
        更新后的项目字典，项目不存在返回 None。
    """
    project = _storage.load_project(project_id)
    if project is None:
        return None

    # 不允许修改 id 和创建时间
    updates.pop("id", None)
    updates.pop("created_at", None)
    project.update(updates)
    project["updated_at"] = datetime.now(timezone.utc).isoformat()
    _storage.save_project(project)
    logger.info("项目已更新: id=%s", project_id)
    return project


def delete_project(project_id: str) -> bool:
    """删除项目及其关联数据。"""
    result = _storage.delete_project(project_id)
    if result:
        logger.info("项目已删除: id=%s", project_id)
    return result


# ── 方案管理 ──────────────────────────────────────────────

def list_scenarios(project_id: str) -> list[dict[str, Any]]:
    """列出项目下所有方案。"""
    return _storage.list_scenarios(project_id)


def save_scenario(project_id: str, name: str, config: dict[str, Any], scenario_id: str | None = None) -> dict[str, Any]:
    """创建或更新方案。

    Args:
        project_id: 所属项目 ID。
        name: 方案名称。
        config: 方案配置。
        scenario_id: 方案 ID，为 None 则新建。

    Returns:
        方案字典。
    """
    now = datetime.now(timezone.utc).isoformat()
    if scenario_id:
        existing = _storage.load_scenario(project_id, scenario_id)
        if existing:
            existing["name"] = name
            existing["config"] = config
            existing["updated_at"] = now
            _storage.save_scenario(project_id, existing)
            return existing

    scenario: dict[str, Any] = {
        "id": scenario_id or generate_id("scn_"),
        "project_id": project_id,
        "name": name,
        "config": config,
        "created_at": now,
        "updated_at": now,
    }
    _storage.save_scenario(project_id, scenario)
    logger.info("方案已保存: project=%s, id=%s", project_id, scenario["id"])
    return scenario


def get_scenario(project_id: str, scenario_id: str) -> dict[str, Any] | None:
    """获取方案详情。"""
    return _storage.load_scenario(project_id, scenario_id)


def delete_scenario(project_id: str, scenario_id: str) -> bool:
    """删除方案。"""
    return _storage.delete_scenario(project_id, scenario_id)


# ── 模型管理 ──────────────────────────────────────────────

def get_model(project_id: str) -> dict[str, Any] | None:
    """获取项目模型。"""
    return _storage.load_model(project_id)


def save_model(project_id: str, model: dict[str, Any]) -> dict[str, Any]:
    """保存项目模型。

    Args:
        project_id: 项目 ID。
        model: 模型数据。

    Returns:
        保存后的模型字典。
    """
    model["project_id"] = project_id
    model["updated_at"] = datetime.now(timezone.utc).isoformat()
    if "id" not in model:
        model["id"] = generate_id("model_")
    _storage.save_model(project_id, model)
    logger.info("模型已保存: project=%s", project_id)
    return model


def validate_model(model: dict[str, Any]) -> dict[str, Any]:
    """验证模型结构。

    检查必要的字段和基本完整性。

    Args:
        model: 模型数据。

    Returns:
        ``{"valid": bool, "errors": list[str]}``
    """
    errors: list[str] = []

    # 检查必要字段
    assumptions = model.get("assumptions")
    if not assumptions:
        errors.append("模型缺少 assumptions（假设变量）")
    else:
        if not isinstance(assumptions, list):
            errors.append("assumptions 必须是列表")
        else:
            for i, asm in enumerate(assumptions):
                if not asm.get("name"):
                    errors.append(f"assumptions[{i}] 缺少 name 字段")
                if not asm.get("distribution"):
                    errors.append(f"assumptions[{i}] 缺少 distribution 字段")

    forecasts = model.get("forecasts")
    if not forecasts:
        errors.append("模型缺少 forecasts（预测公式）")
    else:
        if not isinstance(forecasts, list):
            errors.append("forecasts 必须是列表")
        else:
            for i, fc in enumerate(forecasts):
                if not fc.get("name"):
                    errors.append(f"forecasts[{i}] 缺少 name 字段")
                if not fc.get("formula"):
                    errors.append(f"forecasts[{i}] 缺少 formula 字段")

    return {
        "valid": len(errors) == 0,
        "errors": errors,
    }
