"""异步任务管理器。

使用 ThreadPoolExecutor 执行 CPU 密集型计算任务（蒙特卡洛模拟、优化等），
通过内存 dict 管理任务状态，支持进度回调、取消和 SSE 推送。
"""

import asyncio
import threading
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

from app.config import MAX_WORKERS
from app.utils.logger import get_logger

logger = get_logger(__name__)


@dataclass
class TaskStatus:
    """任务状态。"""

    id: str
    type: str  # simulation / optimization / analysis
    status: str = "pending"  # pending / running / completed / failed / cancelled
    progress: float = 0.0  # 0 ~ 1
    result: Any = None
    error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    completed_at: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        """转换为可序列化的字典。"""
        return {
            "id": self.id,
            "type": self.type,
            "status": self.status,
            "progress": self.progress,
            "result": self.result,
            "error": self.error,
            "created_at": self.created_at,
            "completed_at": self.completed_at,
            "extra": self.extra,
        }


class TaskManager:
    """任务管理器（单例）。

    - 使用 ``ThreadPoolExecutor(max_workers=4)`` 执行 CPU 密集任务
    - ``tasks`` 内存存储任务状态
    - ``cancel_events`` 管理取消标志
    - ``sse_queues`` 管理 SSE 推送队列
    """

    _instance: "TaskManager | None" = None
    _lock = threading.Lock()

    def __new__(cls) -> "TaskManager":
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
                    cls._instance._initialized = False
        return cls._instance

    def __init__(self) -> None:
        if self._initialized:
            return
        self._initialized = True
        self._executor: ThreadPoolExecutor = ThreadPoolExecutor(max_workers=MAX_WORKERS)
        self.tasks: dict[str, TaskStatus] = {}
        self.cancel_events: dict[str, threading.Event] = {}
        self.sse_queues: dict[str, list[asyncio.Queue]] = {}
        self._lock = threading.Lock()

    # ── 任务提交 ──────────────────────────────────────────

    def submit_task(
        self,
        task_id: str,
        task_type: str,
        func: Callable[..., Any],
        *args: Any,
    ) -> str:
        """提交任务到线程池执行。

        Args:
            task_id: 任务唯一 ID。
            task_type: 任务类型（simulation / optimization / analysis）。
            func: 要执行的函数。
            *args: 传给 func 的位置参数。

        Returns:
            task_id。
        """
        status = TaskStatus(id=task_id, type=task_type, status="pending")
        with self._lock:
            self.tasks[task_id] = status
            self.cancel_events[task_id] = threading.Event()
            self.sse_queues[task_id] = []

        future = self._executor.submit(self._run_task, task_id, func, *args)
        future.add_done_callback(lambda f: self._on_task_done(task_id, f))
        logger.info("任务已提交: id=%s, type=%s", task_id, task_type)
        return task_id

    def _run_task(self, task_id: str, func: Callable[..., Any], *args: Any) -> Any:
        """在线程中执行任务，更新状态为 running。"""
        with self._lock:
            task = self.tasks.get(task_id)
            if task is None:
                raise ValueError(f"任务不存在: {task_id}")
            if self.cancel_events[task_id].is_set():
                task.status = "cancelled"
                return None
            task.status = "running"

        cancel_event = self.cancel_events[task_id]
        # 将 cancel_event 作为关键字参数传入（如果 func 支持）
        try:
            return func(*args, cancel_event=cancel_event)
        except TypeError:
            # func 不接受 cancel_event 参数
            return func(*args)

    # ── 取消 ──────────────────────────────────────────────

    def cancel_task(self, task_id: str) -> bool:
        """请求取消任务。

        设置取消标志，实际中断取决于任务函数是否检查该标志。
        """
        event = self.cancel_events.get(task_id)
        if event is None:
            return False
        event.set()
        with self._lock:
            task = self.tasks.get(task_id)
            if task and task.status in ("pending", "running"):
                task.status = "cancelled"
                task.completed_at = datetime.now(timezone.utc).isoformat()
        self._push_sse(task_id, {"status": "cancelled", "progress": 0})
        logger.info("任务取消请求: id=%s", task_id)
        return True

    # ── 状态查询 ──────────────────────────────────────────

    def get_status(self, task_id: str) -> TaskStatus | None:
        """获取任务状态，不存在返回 None。"""
        return self.tasks.get(task_id)

    # ── 进度更新 ──────────────────────────────────────────

    def update_progress(self, task_id: str, progress: float, **extra: Any) -> None:
        """更新任务进度并推送到 SSE 队列。

        Args:
            task_id: 任务 ID。
            progress: 进度值 0~1。
            **extra: 额外信息，合并到 extra 字段。
        """
        with self._lock:
            task = self.tasks.get(task_id)
            if task is None:
                return
            task.progress = max(0.0, min(1.0, progress))
            if extra:
                task.extra.update(extra)
            progress_val = task.progress
            status_val = task.status
            extra_val = dict(task.extra)

        self._push_sse(task_id, {
            "status": status_val,
            "progress": progress_val,
            "extra": extra_val,
        })

    # ── 完成回调 ──────────────────────────────────────────

    def _on_task_done(self, task_id: str, future: Future[Any]) -> None:
        """任务完成后的回调，更新状态为 completed 或 failed。"""
        with self._lock:
            task = self.tasks.get(task_id)
            if task is None:
                return
            # 如果已被取消则不覆盖
            if task.status == "cancelled":
                self._push_sse(task_id, {"status": "cancelled", "progress": 0})
                return

            try:
                result = future.result()
                task.result = result
                task.status = "completed"
                task.progress = 1.0
                task.completed_at = datetime.now(timezone.utc).isoformat()
                logger.info("任务完成: id=%s", task_id)
            except Exception as e:
                task.error = str(e)
                task.status = "failed"
                task.completed_at = datetime.now(timezone.utc).isoformat()
                logger.error("任务失败: id=%s, error=%s", task_id, e)

            status_snapshot = task.to_dict()

        self._push_sse(task_id, status_snapshot)

    # ── SSE 队列管理 ──────────────────────────────────────

    def add_sse_queue(self, task_id: str) -> asyncio.Queue:
        """为任务创建一个新的 SSE 推送队列。

        Returns:
            asyncio.Queue 实例。
        """
        queue: asyncio.Queue = asyncio.Queue()
        with self._lock:
            if task_id not in self.sse_queues:
                self.sse_queues[task_id] = []
            self.sse_queues[task_id].append(queue)
        return queue

    def remove_sse_queue(self, task_id: str, queue: asyncio.Queue) -> None:
        """移除 SSE 推送队列。"""
        with self._lock:
            queues = self.sse_queues.get(task_id)
            if queues and queue in queues:
                queues.remove(queue)

    def _push_sse(self, task_id: str, data: dict[str, Any]) -> None:
        """向任务的所有 SSE 队列推送消息。

        在非异步线程中调用，需通过 ``loop.call_soon_threadsafe`` 安全地写入 Queue。
        """
        with self._lock:
            queues = list(self.sse_queues.get(task_id, []))

        for queue in queues:
            try:
                loop = asyncio.get_event_loop()
            except RuntimeError:
                # 没有正在运行的事件循环，跳过
                continue
            if loop.is_running():
                loop.call_soon_threadsafe(queue.put_nowait, data)
            else:
                try:
                    queue.put_nowait(data)
                except Exception:
                    pass


# ── 全局单例 ──────────────────────────────────────────────

def get_task_manager() -> TaskManager:
    """获取 TaskManager 单例。"""
    return TaskManager()
