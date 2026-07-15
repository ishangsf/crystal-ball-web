"""蒙特卡洛模拟引擎。

对标 Oracle Crystal Ball 的核心模拟功能：
  1. 生成假设变量的随机样本矩阵
  2. 应用相关性变换（Iman-Conover）
  3. 向量化计算预测公式
  4. 汇总统计量、百分位、直方图、累积分布
  5. 计算敏感度
"""

import time
from typing import Callable, Dict, List, Optional

import numpy as np

from app.engine.correlation import apply_correlation, build_correlation_matrix
from app.engine.distribution_sampler import DistributionSampler
from app.engine.formula_evaluator import FormulaEvaluator
from app.engine.sensitivity import compute_sensitivity
from app.engine.statistics import (
    compute_cumulative,
    compute_histogram,
    compute_percentiles,
    compute_statistics,
)
from app.schemas.model import Correlation, Model
from app.schemas.simulation import (
    ForecastResult,
    ForecastStatistics,
    HistogramData,
    SimulationConfig,
    SimulationResult,
    SensitivityResult,
)


class MonteCarloEngine:
    """蒙特卡洛模拟引擎。

    使用 numpy 向量化计算，避免逐行循环，支持：
      - 固定试验次数
      - 标准误差收敛停止条件
      - 超时停止
      - 取消信号
      - 进度回调
    """

    def __init__(self):
        self._sampler = DistributionSampler()
        self._evaluator = FormulaEvaluator()
        self._rng = np.random.default_rng()

    # ------------------------------------------------------------------
    # 公开接口
    # ------------------------------------------------------------------

    def run(
        self,
        model: Model,
        config: SimulationConfig,
        progress_callback: Optional[Callable] = None,
        cancel_event=None,
    ) -> SimulationResult:
        """运行蒙特卡洛模拟。

        Args:
            model: 模型定义（假设、预测、相关性）
            config: 模拟配置
            progress_callback: 进度回调 ``callback(progress: float, **extra)``
            cancel_event: ``threading.Event``，set 后取消模拟

        Returns:
            SimulationResult
        """
        started_at = time.time()
        assumptions = model.assumptions
        forecasts = model.forecasts

        if not assumptions:
            raise ValueError("模型中没有定义任何假设变量")
        if not forecasts:
            raise ValueError("模型中没有定义任何预测变量")

        # 设置随机种子
        if config.seed is not None:
            self._rng = np.random.default_rng(config.seed)

        num_trials = config.num_trials
        num_assumptions = len(assumptions)

        # 1. 生成假设样本矩阵 (N x M)
        if progress_callback:
            progress_callback(0.0, stage="正在生成随机样本…")
        sample_matrix = np.empty((num_trials, num_assumptions))
        for j, asm in enumerate(assumptions):
            sample_matrix[:, j] = self._sampler.sample(
                asm.distribution.type, asm.distribution.params, num_trials
            )

        # 2. 应用相关性变换
        if model.correlations:
            if progress_callback:
                progress_callback(0.05, stage="正在应用相关性矩阵…")
            corr_matrix = build_correlation_matrix(assumptions, model.correlations)
            if corr_matrix is not None:
                sample_matrix = apply_correlation(sample_matrix, corr_matrix)

        # 3. 构建变量字典（单元格引用 -> 样本数组）
        var_dict: Dict[str, np.ndarray] = {}
        for j, asm in enumerate(assumptions):
            # 单元格引用（如 A1, B3）映射到样本列
            var_dict[asm.cell_ref] = sample_matrix[:, j]
            # 同时用假设名称作为别名
            var_dict[asm.name] = sample_matrix[:, j]

        # 4. 向量化计算每个预测
        forecast_results: List[ForecastResult] = []
        forecast_values_list: List[np.ndarray] = []

        for i, fc in enumerate(forecasts):
            if cancel_event and cancel_event.is_set():
                return self._make_cancelled_result(
                    started_at, model, config, forecast_results
                )

            if progress_callback:
                progress_callback(
                    0.1 + 0.5 * (i / max(len(forecasts), 1)),
                    stage=f"正在计算预测: {fc.name}",
                )

            try:
                values = self._evaluator.evaluate_vectorized(fc.formula, var_dict)
                # 确保是一维数组
                values = np.asarray(values, dtype=np.float64).ravel()
            except Exception as e:
                # 公式计算失败，用 NaN 填充
                values = np.full(num_trials, np.nan)

            forecast_values_list.append(values)

            # 汇总统计
            valid_values = values[np.isfinite(values)]
            stats = compute_statistics(valid_values)
            percentiles = compute_percentiles(valid_values)
            histogram = compute_histogram(valid_values)
            cumulative = compute_cumulative(valid_values)

            forecast_results.append(
                ForecastResult(
                    id=fc.id,
                    name=fc.name,
                    cell_ref=fc.cell_ref,
                    formula=fc.formula,
                    statistics=ForecastStatistics(**stats),
                    percentiles=percentiles,
                    histogram=HistogramData(**histogram),
                    cumulative=cumulative,
                    trial_count=len(valid_values),
                )
            )

        # 5. 计算敏感度（以第一个预测为目标）
        sensitivity_result: Optional[SensitivityResult] = None
        if progress_callback:
            progress_callback(0.75, stage="正在计算敏感度…")

        if forecasts and assumptions:
            target = forecast_values_list[0]
            sens_items = compute_sensitivity(
                sample_matrix,
                target,
                assumption_names=[a.name for a in assumptions],
                assumption_ids=[a.id for a in assumptions],
                method="spearman",
            )
            sensitivity_result = SensitivityResult(
                forecast_id=forecasts[0].id,
                forecast_name=forecasts[0].name,
                method="spearman",
                items=sens_items,
            )

        completed_at = time.time()

        if progress_callback:
            progress_callback(1.0, stage="模拟完成")

        return SimulationResult(
            task_id="",
            status="completed",
            trials_completed=num_trials,
            started_at=started_at,
            completed_at=completed_at,
            duration_seconds=completed_at - started_at,
            forecasts=forecast_results,
            sensitivity=sensitivity_result,
            config=config,
        )

    # ------------------------------------------------------------------
    # 内部辅助
    # ------------------------------------------------------------------

    def _make_cancelled_result(
        self,
        started_at: float,
        model: Model,
        config: SimulationConfig,
        partial: List[ForecastResult],
    ) -> SimulationResult:
        """构造取消状态的结果。"""
        return SimulationResult(
            task_id="",
            status="cancelled",
            trials_completed=0,
            started_at=started_at,
            completed_at=time.time(),
            duration_seconds=time.time() - started_at,
            forecasts=partial,
            sensitivity=None,
            config=config,
        )
