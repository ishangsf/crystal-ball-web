"""二维模拟引擎。

对标 Oracle Crystal Ball 的 2D 模拟工具：
区分「不确定性变量」和「可变性变量」，采用内外双循环。
外循环采样不确定性变量（固定一轮），内循环采样可变性变量。
"""

import time
from typing import Callable, Dict, List, Optional

import numpy as np

from app.engine.distribution_sampler import DistributionSampler
from app.engine.formula_evaluator import FormulaEvaluator
from app.engine.statistics import compute_percentiles, compute_statistics
from app.schemas.model import Model


def run_2d_simulation(
    model: Model,
    uncertainty_assumption_ids: List[str],
    variability_assumption_ids: List[str],
    outer_runs: int = 100,
    inner_runs: int = 1000,
    seed: Optional[int] = None,
    progress_callback: Optional[Callable] = None,
    cancel_event=None,
) -> Dict:
    """运行二维模拟。

    Args:
        model: 模型定义
        uncertainty_assumption_ids: 不确定性假设 ID 列表
        variability_assumption_ids: 可变性假设 ID 列表
        outer_runs: 外循环次数（不确定性模拟次数）
        inner_runs: 内循环次数（每轮可变性模拟试验次数）
        seed: 随机种子
        progress_callback: 进度回调
        cancel_event: 取消信号

    Returns:
        包含外循环统计量分布和每轮统计的字典
    """
    sampler = DistributionSampler()
    evaluator = FormulaEvaluator()
    rng = np.random.default_rng(seed)
    started_at = time.time()

    assumptions = model.assumptions
    forecasts = model.forecasts
    if not assumptions or not forecasts:
        raise ValueError("模型缺少假设或预测定义")

    # 分类假设
    uncertainty_asms = [a for a in assumptions if a.id in uncertainty_assumption_ids]
    variability_asms = [a for a in assumptions if a.id in variability_assumption_ids]

    if not uncertainty_asms and not variability_asms:
        # 未分类则全部视为可变性
        variability_asms = assumptions

    # 外循环结果存储
    outer_stats: List[Dict] = []
    # 每个预测的均值分布
    forecast_means: Dict[str, List[float]] = {f.id: [] for f in forecasts}
    forecast_p5: Dict[str, List[float]] = {f.id: [] for f in forecasts}
    forecast_p95: Dict[str, List[float]] = {f.id: [] for f in forecasts}

    for outer in range(outer_runs):
        if cancel_event and cancel_event.is_set():
            break

        if progress_callback:
            progress_callback(
                outer / outer_runs,
                stage=f"外循环 {outer + 1}/{outer_runs}",
            )

        # 1. 外循环：采样不确定性变量（标量值，固定本轮）
        uncertainty_values: Dict[str, float] = {}
        for asm in uncertainty_asms:
            sample = sampler.sample(
                asm.distribution.type, asm.distribution.params, size=1
            )
            uncertainty_values[asm.id] = float(sample[0])

        # 2. 内循环：采样可变性变量（数组）
        var_dict: Dict[str, np.ndarray] = {}
        for asm in uncertainty_asms:
            # 不确定性变量在本轮固定
            val = uncertainty_values[asm.id]
            var_dict[asm.cell_ref] = np.full(inner_runs, val)
            var_dict[asm.name] = np.full(inner_runs, val)

        for asm in variability_asms:
            samples = sampler.sample(
                asm.distribution.type, asm.distribution.params, inner_runs
            )
            var_dict[asm.cell_ref] = samples
            var_dict[asm.name] = samples

        # 3. 计算预测
        for fc in forecasts:
            try:
                values = evaluator.evaluate_vectorized(fc.formula, var_dict)
                values = np.asarray(values, dtype=np.float64).ravel()
            except Exception:
                values = np.full(inner_runs, np.nan)

            stats = compute_statistics(values)
            pcts = compute_percentiles(values)
            forecast_means[fc.id].append(stats.get("mean", 0.0))
            forecast_p5[fc.id].append(pcts.get("p5", 0.0))
            forecast_p95[fc.id].append(pcts.get("p95", 0.0))

    # 汇总外循环统计
    outer_summary: Dict[str, Dict] = {}
    for fc in forecasts:
        means = np.array(forecast_means[fc.id])
        outer_summary[fc.id] = {
            "forecast_id": fc.id,
            "forecast_name": fc.name,
            "mean_of_means": round(float(np.nanmean(means)), 6),
            "std_of_means": round(float(np.nanstd(means)), 6),
            "min_mean": round(float(np.nanmin(means)), 6),
            "max_mean": round(float(np.nanmax(means)), 6),
            "p5_means": round(float(np.nanpercentile(means, 5)), 6),
            "p95_means": round(float(np.nanpercentile(means, 95)), 6),
            "outer_values": means.tolist(),
            "p5_values": forecast_p5[fc.id],
            "p95_values": forecast_p95[fc.id],
        }

    completed_at = time.time()

    if progress_callback:
        progress_callback(1.0, stage="2D 模拟完成")

    return {
        "status": "cancelled" if (cancel_event and cancel_event.is_set()) else "completed",
        "outer_runs": outer_runs,
        "inner_runs": inner_runs,
        "uncertainty_count": len(uncertainty_asms),
        "variability_count": len(variability_asms),
        "started_at": started_at,
        "completed_at": completed_at,
        "duration_seconds": completed_at - started_at,
        "forecasts": outer_summary,
    }
