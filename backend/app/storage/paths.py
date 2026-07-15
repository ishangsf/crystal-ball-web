"""数据路径管理。

基于 config.DATA_DIR 提供 projects / models / results / tasks 的路径函数。
"""

from pathlib import Path

from app.config import DATA_DIR

# ── 目录路径 ──────────────────────────────────────────────

PROJECTS_DIR: Path = DATA_DIR / "projects"
MODELS_DIR: Path = DATA_DIR / "models"
RESULTS_DIR: Path = DATA_DIR / "results"
TASKS_DIR: Path = DATA_DIR / "tasks"


def ensure_dirs() -> None:
    """确保所有数据目录存在。"""
    for d in (PROJECTS_DIR, MODELS_DIR, RESULTS_DIR, TASKS_DIR):
        d.mkdir(parents=True, exist_ok=True)


# ── 项目路径 ──────────────────────────────────────────────

def project_path(project_id: str) -> Path:
    """项目 JSON 文件路径。"""
    return PROJECTS_DIR / f"{project_id}.json"


def projects_dir() -> Path:
    """项目目录。"""
    return PROJECTS_DIR


# ── 模型路径 ──────────────────────────────────────────────

def model_path(project_id: str) -> Path:
    """项目对应的模型 JSON 文件路径。"""
    return MODELS_DIR / f"{project_id}.json"


def models_dir() -> Path:
    """模型目录。"""
    return MODELS_DIR


# ── 方案路径 ──────────────────────────────────────────────

def scenario_path(project_id: str, scenario_id: str) -> Path:
    """方案 JSON 文件路径。"""
    return PROJECTS_DIR / project_id / "scenarios" / f"{scenario_id}.json"


def scenarios_dir(project_id: str) -> Path:
    """项目的方案目录。"""
    return PROJECTS_DIR / project_id / "scenarios"


# ── 模拟结果路径 ────��─────────────────────────────────────

def result_path(task_id: str) -> Path:
    """模拟/优化结果 JSON 文件路径。"""
    return RESULTS_DIR / f"{task_id}.json"


def results_dir() -> Path:
    """结果目录。"""
    return RESULTS_DIR


# ── 任务路径 ──────────────────────────────────────────────

def task_path(task_id: str) -> Path:
    """任务状态 JSON 文件路径。"""
    return TASKS_DIR / f"{task_id}.json"


def tasks_dir() -> Path:
    """任务目录。"""
    return TASKS_DIR
