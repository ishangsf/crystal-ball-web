"""相关性变换模块。

实现 Iman-Conover 变换，通过 rank-based 方法为独立样本引入指定的相关结构，
同时保持各变量的边缘分布不变。
"""

from typing import List, Optional, Tuple

import numpy as np

from app.schemas.model import Assumption, Correlation


def _rank_to_normal(scores: np.ndarray) -> np.ndarray:
    """将样本的秩转换为标准正态分位数。

    使用 Blom 近似公式将秩转换为标准正态分布的分位数。

    Args:
        scores: 样本数据矩阵，每列为一个变量

    Returns:
        标准正态分位数矩阵，与输入形状相同
    """
    n = scores.shape[0]
    result = np.empty_like(scores, dtype=float)
    for col in range(scores.shape[1]):
        # 计算秩
        ranks = np.argsort(np.argsort(scores[:, col]))
        # Blom 近似: (rank - 3/8) / (n + 1/4)
        p = (ranks + 1 - 0.375) / (n + 0.25)
        # 逆标准正态 CDF
        from scipy.stats import norm
        result[:, col] = norm.ppf(p)
    return result


def _make_positive_definite(matrix: np.ndarray, epsilon: float = 1e-8) -> np.ndarray:
    """确保矩阵正定，通过添加小扰动到对角线。

    当矩阵非正定时（Cholesky 分解失败），逐步增加对角线扰动直至正定。

    Args:
        matrix: 对称方阵
        epsilon: 初始扰动量

    Returns:
        正定矩阵
    """
    n = matrix.shape[0]
    result = matrix.copy()
    # 确保对角线为 1
    np.fill_diagonal(result, 1.0)

    for _ in range(100):
        try:
            np.linalg.cholesky(result)
            return result
        except np.linalg.LinAlgError:
            # 增加对角线扰动
            result = result + np.eye(n) * epsilon
            epsilon *= 10
            # 重新归一化
            d = np.sqrt(np.diag(result))
            result = result / np.outer(d, d)
            np.fill_diagonal(result, 1.0)

    # 最后手段：使用特征值截断
    eigvals, eigvecs = np.linalg.eigh(result)
    eigvals = np.maximum(eigvals, epsilon)
    result = eigvecs @ np.diag(eigvals) @ eigvecs.T
    d = np.sqrt(np.diag(result))
    result = result / np.outer(d, d)
    np.fill_diagonal(result, 1.0)
    return result


def apply_correlation(samples: np.ndarray, corr_matrix: np.ndarray) -> np.ndarray:
    """使用 Iman-Conover 变换为独立样本引入相关结构。

    流程：
    1. 将每列样本转为标准正态（基于秩）
    2. 对相关性矩阵做 Cholesky 分解
    3. 用 Cholesky 因子变换标准正态样本
    4. 用各列原始样本的排序恢复边缘分布

    Args:
        samples: N×M 独立样本矩阵，N 为试验次数，M 为变量数
        corr_matrix: M×M 目标相关系数矩阵

    Returns:
        N×M 相关样本矩阵，边缘分布与原始一致
    """
    n, m = samples.shape
    if m == 1:
        return samples.copy()

    # 步骤 1：将每列样本转换为标准正态分位数
    normal_scores = _rank_to_normal(samples)

    # 步骤 2：确保相关矩阵正定并做 Cholesky 分解
    corr_pd = _make_positive_definite(corr_matrix)
    try:
        L = np.linalg.cholesky(corr_pd)
    except np.linalg.LinAlgError:
        # 如果仍然失败，使用特征值分解的平方根
        eigvals, eigvecs = np.linalg.eigh(corr_pd)
        eigvals = np.maximum(eigvals, 1e-10)
        L = eigvecs @ np.diag(np.sqrt(eigvals))

    # 步骤 3：变换标准正态样本
    transformed = normal_scores @ L.T

    # 步骤 4：用各列原始样本的排序恢复边缘分布
    result = np.empty_like(samples, dtype=float)
    for col in range(m):
        # 获取变换后该列的排序顺序
        order = np.argsort(np.argsort(transformed[:, col]))
        # 用原始样本的排序值重排
        sorted_original = np.sort(samples[:, col])
        result[:, col] = sorted_original[order]

    return result


def build_correlation_matrix(
    assumptions: List[Assumption],
    correlations: List[Correlation],
) -> Optional[np.ndarray]:
    """从相关性列表构建 NxN 相关系数矩阵。

    Args:
        assumptions: 假设变量列表
        correlations: 相关性定义列表

    Returns:
        NxN 相关系数矩阵，N 为假设数量。
        若无相关性定义则返回 None。
    """
    n = len(assumptions)
    if n == 0:
        return None

    # 构建假设 ID 到索引的映射
    id_to_index: dict = {}
    for i, assumption in enumerate(assumptions):
        id_to_index[assumption.id] = i

    # 初始化单位矩阵
    corr_matrix = np.eye(n)

    for corr in correlations:
        i = id_to_index.get(corr.assumption1_id)
        j = id_to_index.get(corr.assumption2_id)
        if i is not None and j is not None:
            corr_matrix[i, j] = corr.coefficient
            corr_matrix[j, i] = corr.coefficient

    # 检查是否全为单位矩阵（无相关性）
    if np.allclose(corr_matrix, np.eye(n)):
        return None

    return corr_matrix
