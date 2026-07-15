"""分布路由。"""

from fastapi import APIRouter

from app.api.deps import CurrentUser
from app.services.fit_service import fit_distribution, get_distributions
from app.utils.response import error_response, success_response

router = APIRouter(tags=["分布"])


@router.get("/distributions")
def distributions(user: CurrentUser = None) -> dict:
    """获取所有可用分布的元数据列表。"""
    result = get_distributions()
    return success_response(result)


@router.post("/fit-distribution")
def fit_distribution_endpoint(body: dict, user: CurrentUser = None) -> dict:
    """分布拟合。

    请求体:
    ``{"data": list[float], "candidates": list[str]|null, "criterion": str}``
    criterion 可选: aic / bic / ks / ad / chi2
    """
    data = body.get("data")
    candidates = body.get("candidates")
    criterion = body.get("criterion", "aic")

    if data is None or not isinstance(data, list):
        return error_response(400, "data 必须是数值列表")

    result = fit_distribution(data, candidates=candidates, criterion=criterion)
    return success_response(result)
