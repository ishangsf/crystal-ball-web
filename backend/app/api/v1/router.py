"""v1 API 路由聚合。

将所有子路由挂载到统一的 APIRouter 上。
"""

from fastapi import APIRouter

from app.api.v1.analysis import router as analysis_router
from app.api.v1.auth import router as auth_router
from app.api.v1.distribution import router as distribution_router
from app.api.v1.models import router as models_router
from app.api.v1.optimizer import router as optimizer_router
from app.api.v1.projects import router as projects_router
from app.api.v1.simulation import router as simulation_router

router = APIRouter()

# 挂载子路由
router.include_router(auth_router)
router.include_router(projects_router)
router.include_router(models_router)
router.include_router(simulation_router)
router.include_router(optimizer_router)
router.include_router(analysis_router)
router.include_router(distribution_router)
