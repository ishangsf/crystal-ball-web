"""风险分析模型数据结构。

定义假设、预测、相关性和整体模型，对标 Oracle Crystal Ball 的模型结构。
"""

from typing import Any, Dict, List

from pydantic import BaseModel, Field

from app.schemas.distribution import Distribution


class Assumption(BaseModel):
    """假设变量。

    代表模型中的输入随机变量，绑定到电子表格单元格。

    Attributes:
        id: 唯一标识符
        cell_ref: 电子表格单元格引用，如 A1, B2
        name: 假设名称
        distribution: 概率分布
        description: 描述（可选）
    """

    id: str
    cell_ref: str
    name: str
    distribution: Distribution
    description: str = ""


class Forecast(BaseModel):
    """预测变量。

    代表模型中的输出变量，通过公式从假设计算得出。

    Attributes:
        id: 唯一标识符
        cell_ref: 电子表格单元格引用
        name: 预测名称
        formula: 计算公式，可引用假设的单元格引用
        description: 描述（可选）
    """

    id: str
    cell_ref: str
    name: str
    formula: str
    description: str = ""


class Correlation(BaseModel):
    """假设之间的相关性。

    Attributes:
        assumption1_id: 第一个假设的 ID
        assumption2_id: 第二个假设的 ID
        coefficient: 相关系数，范围 [-1, 1]
    """

    assumption1_id: str
    assumption2_id: str
    coefficient: float = Field(ge=-1.0, le=1.0)


class Model(BaseModel):
    """风险分析模型。

    包含所有假设、预测、相关性和电子表格数据。

    Attributes:
        assumptions: 假设变量列表
        forecasts: 预测变量列表
        correlations: 相关性列表
        spreadsheet_data: 电子表格数据，键为单元格引用，值为单元格内容
    """

    assumptions: List[Assumption] = []
    forecasts: List[Forecast] = []
    correlations: List[Correlation] = []
    spreadsheet_data: Dict[str, Any] = {}
