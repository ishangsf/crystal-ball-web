"""FastAPI 应用入口。

Crystal Ball Web 后端 —— 对标 Oracle Crystal Ball 的风险分析应用。
同时托管前端静态文件，实现单端口全栈部署。

启动方式:
    python main.py
"""

import os
import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse

from app.api.v1.router import router as v1_router
from app.config import APP_DESCRIPTION, APP_TITLE, APP_VERSION, CORS_ORIGINS
from app.storage.paths import ensure_dirs
from app.utils.logger import get_logger
from app.utils.response import success_response

logger = get_logger(__name__)

# ── 创建 FastAPI 应用 ─────────────────────────────────────

app = FastAPI(
    title=APP_TITLE,
    description=APP_DESCRIPTION,
    version=APP_VERSION,
)

# ── CORS 中间件 ───────────────────────────────────────────

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── 启动事件 ──────────────────────────────────────────────

@app.on_event("startup")
async def startup_event() -> None:
    ensure_dirs()
    logger.info("Crystal Ball Web 已启动")


# ── 健康检查 ──────────────────────────────────────────────

@app.get("/health")
def health_check():
    return success_response({"status": "healthy", "version": APP_VERSION})


# ── API 路由（挂载为子应用） ──────────────────────────────

api_app = FastAPI(title=APP_TITLE)
api_app.include_router(v1_router)
app.mount("/api/v1", api_app)


# ── 前端静态文件 + SPA fallback ───────────────────────────

FRONTEND_DIST = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")
ASSETS_DIR = os.path.join(FRONTEND_DIST, "assets")

if os.path.isdir(ASSETS_DIR):
    # /assets 下的静态资源直接由 StaticFiles 服务
    app.mount("/assets", StaticFiles(directory=ASSETS_DIR), name="assets")

    @app.get("/{full_path:path}")
    async def spa_fallback(request: Request, full_path: str = ""):
        """SPA fallback：非 API、非静态资源路径一律返回 index.html。

        这样前端 BrowserRouter 的路由（如 /dashboard, /modeler）刷新不会 404。
        """
        # API 路径交给 /api/v1 子应用处理，这里不应该命中
        if full_path.startswith("api/"):
            return JSONResponse({"detail": "Not Found"}, status_code=404)

        # 尝试匹配静态文件（如 favicon.ico, vite.svg 等）
        candidate = os.path.join(FRONTEND_DIST, full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)

        # 其余所有路径返回 index.html（SPA 路由交由前端处理）
        return FileResponse(os.path.join(FRONTEND_DIST, "index.html"))

    logger.info("前端静态文件已挂载: %s", FRONTEND_DIST)


# ── uvicorn 入口 ──────────────────────────────────────────

if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
    )
