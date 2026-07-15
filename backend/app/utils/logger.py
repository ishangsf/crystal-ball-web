"""日志配置。

提供统一的日志格式和级别管理。
"""

import logging
import sys

from app.config import APP_TITLE

_LOG_FORMAT: str = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"
_DATE_FORMAT: str = "%Y-%m-%d %H:%M:%S"

_configured: bool = False


def _ensure_configured() -> None:
    """确保根 logger 只配置一次。"""
    global _configured
    if _configured:
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter(_LOG_FORMAT, datefmt=_DATE_FORMAT))
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    # 避免重复 handler
    if not any(isinstance(h, logging.StreamHandler) for h in root.handlers):
        root.addHandler(handler)
    _configured = True


def get_logger(name: str) -> logging.Logger:
    """获取配置好的 logger。

    Args:
        name: logger 名称，通常传 __name__ 或模块名。

    Returns:
        配置好格式和级别的 Logger 实例。
    """
    _ensure_configured()
    logger = logging.getLogger(name)
    logger.setLevel(logging.DEBUG)
    return logger


# 模块级 logger，供本模块自身使用
logger = get_logger(APP_TITLE)
