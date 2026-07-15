"""应用配置管理模块。

使用 pydantic-settings 管理应用配置，包括数据目录路径、JWT 密钥、CORS 设置等。
"""

import os
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """应用配置类。

    通过环境变量或 .env 文件加载配置。
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # 应用基础配置
    app_name: str = "Crystal Ball Web API"
    app_version: str = "1.0.0"
    debug: bool = False

    # 数据目录路径
    data_dir: Path = Path(os.getcwd()) / "data"

    # JWT 配置
    jwt_secret_key: str = "crystal-ball-secret-key-change-in-production"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 1440

    # CORS 配置
    cors_origins: List[str] = ["*"]
    cors_allow_credentials: bool = True
    cors_allow_methods: List[str] = ["*"]
    cors_allow_headers: List[str] = ["*"]

    # 模拟配置
    max_concurrent_simulations: int = 4
    default_max_trials: int = 100000
    default_max_time_seconds: int = 300

    # 数据库配置（预留）
    database_url: str = ""


# 全局配置实例
settings = Settings()

# ── 认证常量（简化方案：固定用户） ─────────────────────────
ADMIN_USERNAME: str = "admin"
ADMIN_PASSWORD: str = "admin123"
SECRET_KEY: str = settings.jwt_secret_key
ALGORITHM: str = settings.jwt_algorithm
ACCESS_TOKEN_EXPIRE_MINUTES: int = settings.jwt_access_token_expire_minutes

# ── 应用常量 ───────────────────────────────────────────────
APP_TITLE: str = settings.app_name
APP_VERSION: str = settings.app_version
APP_DESCRIPTION: str = "Crystal Ball Web 风险分析平台 API —— 对标 Oracle Crystal Ball"
DATA_DIR: Path = settings.data_dir
MAX_WORKERS: int = settings.max_concurrent_simulations
CORS_ORIGINS: List[str] = ["http://localhost:5173", "http://127.0.0.1:5173", "*"]

# 确保数据目录存在
settings.data_dir.mkdir(parents=True, exist_ok=True)
