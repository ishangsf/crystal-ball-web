"""敏感度分析模块。

计算各假设变量对预测结果的影响程度，支持 Pearson 和 Spearman 两种相关系数。
"""

from typing import Any, Dict, List

import numpy as np
from scipy import stats


def compute_sensitivity(
    assumption_samples: np.ndarray,
    forecast_values: np.ndarray,
    assumption_ids: List[str],
    assumption_names: List[str],
    method: str = "pearson",
) -> List[Dict[str, Any]]:
    """计算假设变量对预测值的敏感度。

    Args:
        assumption_samples: N×M 矩阵，N 为样本数，M 为假设数，每列为一个假设的采样值
        forecast_values: N 维数组，预测值
        assumption_ids: 假设 ID 列表，长度为 M
        assumption_names: 假设名称列表，长度为 M
        method: 相关系数方法，"pearson" 或 "spearman"

    Returns:
        敏感度结果列表，按 |coefficient| 降序排列。
        每项包含 assumption_id, assumption_name, coefficient。
    """
    forecast_values = np.asarray(forecast_values, dtype=float).ravel()
    n_assumptions = assumption_samples.shape[1]

    results: List[Dict[str, Any]] = []

    for i in range(n_assumptions):
        col = assumption_samples[:, i]
        # 跳过常量列（方差为0）
        if np.std(col) == 0 or np.std(forecast_values) == 0:
            coeff = 0.0
        elif method.lower() == "spearman":
            coeff, _ = stats.spearmanr(col, forecast_values)
            if np.isnan(coeff):
                coeff = 0.0
        else:
            # Pearson
            corr_matrix = np.corrcoef(col, forecast_values)
            coeff = corr_matrix[0, 1]
            if np.isnan(coeff):
                coeff = 0.0

        results.append({
            "assumption_id": assumption_ids[i],
            "assumption_name": assumption_names[i],
            "coefficient": float(coeff),
        })

    # 按 |coefficient| 降序排列
    results.sort(key=lambda x: abs(x["coefficient"]), reverse=True)

    return results
