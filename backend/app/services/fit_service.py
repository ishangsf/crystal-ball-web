"""分布拟合服务。

调用 engine.fit_service 进行分布拟合，获取分布元数据。
"""

from typing import Any, Dict, List, Optional

from app.engine.distribution_sampler import DistributionSampler
from app.engine.fit_service import fit_distributions
from app.utils.logger import get_logger

logger = get_logger(__name__)


def fit_distribution(
    data: List[float],
    candidates: Optional[List[str]] = None,
    criterion: str = "ks",
) -> List[Dict[str, Any]]:
    """分布拟合。

    Args:
        data: 原始数据列表。
        candidates: 候选分布名称列表，为 None 则自动选择。
        criterion: 拟合优度判据 (ks / aic / bic)。

    Returns:
        拟合结果列表，按拟合优度排序。
    """
    result = fit_distributions(data, candidates=candidates, criterion=criterion)
    logger.info("分布拟合完成: criterion=%s, 候选数=%d", criterion, len(result))
    return result


def get_distributions() -> List[Dict[str, Any]]:
    """获取所有可用分布的元数据列表。

    Returns:
        分布信息列表，每项包含 name, display_name, parameters, description 等。
    """
    sampler = DistributionSampler()
    return sampler.get_distribution_info()
