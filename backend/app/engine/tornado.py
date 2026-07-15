"""龙卷风图分析引擎。

对标 Oracle Crystal Ball 的龙卷风图功能：
对每个假设变量分别上下变动一定比例（如 ±10%），
观察预测输出的变化幅度，按影响从大到小排序。
"""

from typing import Dict, List, Optional

import numpy as np

from app.engine.distribution_sampler import DistributionSampler
from app.engine.formula_evaluator import FormulaEvaluator
from app.engine.statistics import compute_statistics
from app.schemas.model import Model


def compute_tornado(
    model: Model,
    forecast_id: str,
    delta: float = 0.10,
    trials: int = 1000,
    seed: Optional[int] = None,
) -> Dict:
    """计算龙卷风图数据。

    对每个假设：
      1. 取基准值（分布均值或中位数）
      2. 将该假设分别设为 base*(1-delta) 和 base*(1+delta)
      3. 其他假设正常随机采样，目标假设固定为变动值
      4. 运行 ``trials`` 次模拟，取预测均值
      5. 计算影响 = 变动后均值 - 基准均值

    Args:
        model: 模型定义
        forecast_id: 目标预测 ID
        delta: 变动比例，默认 0.10 (±10%)
        trials: 每次变动运行的模拟次数
        seed: 随机种子

    Returns:
        包含基准值、上下变动值和影响幅度的字典
    """
    sampler = DistributionSampler()
    evaluator = FormulaEvaluator()
    rng = np.random.default_rng(seed)

    assumptions = model.assumptions
    forecast = next((f for f in model.forecasts if f.id == forecast_id), None)
    if forecast is None:
        raise ValueError(f"找不到预测 ID: {forecast_id}")

    # 计算每个假设的基准值（分布均值）
    base_values: List[float] = []
    for asm in assumptions:
        base_val = _get_distribution_base_value(
            sampler, asm.distribution.type, asm.distribution.params, rng
        )
        base_values.append(base_val)

    # 基准预测值（所有假设正常采样）
    base_sample = np.empty((trials, len(assumptions)))
    for j, asm in enumerate(assumptions):
        base_sample[:, j] = sampler.sample(
            asm.distribution.type, asm.distribution.params, trials
        )
    base_var_dict = _build_var_dict(assumptions, base_sample)
    try:
        base_output = evaluator.evaluate_vectorized(forecast.formula, base_var_dict)
        base_output = np.asarray(base_output, dtype=np.float64).ravel()
        base_mean = float(np.nanmean(base_output))
    except Exception:
        base_mean = 0.0

    results: List[Dict] = []

    for i, asm in enumerate(assumptions):
        bv = base_values[i]
        low_val = bv * (1 - delta)
        high_val = bv * (1 + delta)

        # 下限：目标假设固定为 low_val，其他正常采样
        low_sample = base_sample.copy()
        low_sample[:, i] = low_val
        low_var_dict = _build_var_dict(assumptions, low_sample)
        try:
            low_output = evaluator.evaluate_vectorized(forecast.formula, low_var_dict)
            low_output = np.asarray(low_output, dtype=np.float64).ravel()
            low_mean = float(np.nanmean(low_output))
        except Exception:
            low_mean = base_mean

        # 上限：目标假设固定为 high_val
        high_sample = base_sample.copy()
        high_sample[:, i] = high_val
        high_var_dict = _build_var_dict(assumptions, high_sample)
        try:
            high_output = evaluator.evaluate_vectorized(forecast.formula, high_var_dict)
            high_output = np.asarray(high_output, dtype=np.float64).ravel()
            high_mean = float(np.nanmean(high_output))
        except Exception:
            high_mean = base_mean

        results.append(
            {
                "assumption_id": asm.id,
                "assumption_name": asm.name,
                "cell_ref": asm.cell_ref,
                "base_value": round(bv, 6),
                "low_value": round(low_val, 6),
                "high_value": round(high_val, 6),
                "low_impact": round(low_mean - base_mean, 6),
                "high_impact": round(high_mean - base_mean, 6),
                "base_forecast": round(base_mean, 6),
                "range": round(abs(high_mean - low_mean), 6),
            }
        )

    # 按影响范围降序排列
    results.sort(key=lambda x: x["range"], reverse=True)

    return {
        "forecast_id": forecast_id,
        "forecast_name": forecast.name,
        "delta": delta,
        "base_mean": round(base_mean, 6),
        "results": results,
    }


def _get_distribution_base_value(
    sampler: DistributionSampler, dist_type: str, params: Dict, rng
) -> float:
    """获取分布的基准值（均值估计）。"""
    try:
        sample = sampler.sample(dist_type, params, size=10000)
        return float(np.nanmean(sample))
    except Exception:
        # 退化：取参数中的第一个值
        for v in params.values():
            if isinstance(v, (int, float)):
                return float(v)
        return 0.0


def _build_var_dict(assumptions, sample_matrix) -> Dict[str, np.ndarray]:
    """从假设列表和样本矩阵构建变量字典。"""
    var_dict: Dict[str, np.ndarray] = {}
    for j, asm in enumerate(assumptions):
        var_dict[asm.cell_ref] = sample_matrix[:, j]
        var_dict[asm.name] = sample_matrix[:, j]
    return var_dict
