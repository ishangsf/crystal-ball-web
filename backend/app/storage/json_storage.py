"""JSON 文件存储。

提供通用的 JSON 读写以及项目、模型、方案、模拟历史的持久化方法。
"""

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.storage.paths import (
    model_path,
    project_path,
    projects_dir,
    result_path,
    scenario_path,
    scenarios_dir,
)
from app.utils.logger import get_logger

logger = get_logger(__name__)


class JsonStorage:
    """基于 JSON 文件的存储层。

    所有方法自动创建所需目录，写入时使用 UTF-8 编码。
    """

    # ── 通用文件操作 ───────────────────────────────────────

    @staticmethod
    def save_json(path: Path, data: Any) -> None:
        """将数据以 JSON 格式写入文件，自动创建父目录。"""
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2, default=str)

    @staticmethod
    def load_json(path: Path) -> dict[str, Any]:
        """从 JSON 文件读取数据。

        Raises:
            FileNotFoundError: 文件不存在时抛出。
        """
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)

    @staticmethod
    def delete_file(path: Path) -> bool:
        """删除文件，返回是否成功删除。"""
        try:
            path.unlink(missing_ok=True)
            return True
        except Exception as e:
            logger.warning("删除文件失败 %s: %s", path, e)
            return False

    @staticmethod
    def list_files(directory: Path) -> list[Path]:
        """列出目录下所有 .json 文件。"""
        if not directory.exists():
            return []
        return sorted(directory.glob("*.json"))

    # ── 项目 CRUD ─────────────────────────────────────────

    def save_project(self, project: dict[str, Any]) -> None:
        """保存项目。"""
        self.save_json(project_path(project["id"]), project)

    def load_project(self, project_id: str) -> dict[str, Any] | None:
        """加载项目，不存在返回 None。"""
        p = project_path(project_id)
        if not p.exists():
            return None
        return self.load_json(p)

    def list_projects(self) -> list[dict[str, Any]]:
        """列出所有项目。"""
        projects: list[dict[str, Any]] = []
        for f in self.list_files(projects_dir()):
            try:
                projects.append(self.load_json(f))
            except Exception as e:
                logger.warning("加载项目文件失败 %s: %s", f, e)
        return projects

    def delete_project(self, project_id: str) -> bool:
        """删除项目及其关联的模型和方案。"""
        # 删除方案目录
        sdir = scenarios_dir(project_id)
        if sdir.exists():
            for f in sdir.glob("*.json"):
                self.delete_file(f)
            sdir.rmdir()
        # 删除模型
        mp = model_path(project_id)
        if mp.exists():
            self.delete_file(mp)
        # 删除项目
        return self.delete_file(project_path(project_id))

    # ── 模型 ──────────────────────────────────────────────

    def save_model(self, project_id: str, model: dict[str, Any]) -> None:
        """保存项目模型。"""
        self.save_json(model_path(project_id), model)

    def load_model(self, project_id: str) -> dict[str, Any] | None:
        """加载项目模型，不存在返回 None。"""
        p = model_path(project_id)
        if not p.exists():
            return None
        return self.load_json(p)

    # ── 方案 CRUD ─────────────────────────────────────────

    def save_scenario(self, project_id: str, scenario: dict[str, Any]) -> None:
        """保存方案。"""
        self.save_json(scenario_path(project_id, scenario["id"]), scenario)

    def load_scenario(self, project_id: str, scenario_id: str) -> dict[str, Any] | None:
        """加载方案，不存在返回 None。"""
        p = scenario_path(project_id, scenario_id)
        if not p.exists():
            return None
        return self.load_json(p)

    def list_scenarios(self, project_id: str) -> list[dict[str, Any]]:
        """列出项目下所有方案。"""
        scenarios: list[dict[str, Any]] = []
        sdir = scenarios_dir(project_id)
        for f in self.list_files(sdir):
            try:
                scenarios.append(self.load_json(f))
            except Exception as e:
                logger.warning("加载方案文件失败 %s: %s", f, e)
        return scenarios

    def delete_scenario(self, project_id: str, scenario_id: str) -> bool:
        """删除方案。"""
        return self.delete_file(scenario_path(project_id, scenario_id))

    # ── 模拟历史 ──────────────────────────────────────────

    def save_simulation_record(self, record: dict[str, Any]) -> None:
        """保存模拟记录（以 task_id 为文件名）。"""
        self.save_json(result_path(record["task_id"]), record)

    def list_simulations(self, project_id: str | None = None) -> list[dict[str, Any]]:
        """列出模拟记录，可按 project_id 过滤。"""
        from app.storage.paths import results_dir as _results_dir

        sims: list[dict[str, Any]] = []
        for f in self.list_files(_results_dir()):
            try:
                record = self.load_json(f)
                if project_id is None or record.get("project_id") == project_id:
                    sims.append(record)
            except Exception as e:
                logger.warning("加载模拟记录失败 %s: %s", f, e)
        return sims
