"""模拟配置与结果数据模型。

定义蒙特卡洛模拟的配置参数、停止条件、统计结果和完整模拟结果。
"""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field

from app.schemas.distribution import DistributionType


class StopConditionType(str, Enum):
    """停止条件类型。"""

    FIXED = "fixed"  # 固定试验次数
    STD_ERROR = "std_error"  # 标准误差收敛
    MAX_TIME = "max_time"  # 最大运行时间


class StopCondition(BaseModel):
    """模拟停止条件。

    Attributes:
        type: 停止条件类型
        threshold: 阈值（固定次数 / 标准误差上限 / 最大秒数）
        forecast_id: 目标预测 ID（用于标准误差判断）
    """

    type: StopConditionType = StopConditionType.FIXED
    threshold: float = 10000
    forecast_id: Optional[str] = None


class SimulationConfig(BaseModel):
    """蒙特卡洛模拟配置。

    Attributes:
        num_trials: 模拟试验次数
        seed: 随机种子（可选）
        stop_condition: 停止条件
        max_time_seconds: 最大运行时间（秒）
    """

    num_trials: int = 10000
    seed: Optional[int] = None
    stop_condition: StopCondition = Field(default_factory=StopCondition)
    max_time_seconds: int = 300


class ForecastStatistics(BaseModel):
    """预测统计量。

    Attributes:
        mean: 均值
        median: 中位数
        std: 标准差
        variance: 方差
        skewness: 偏度
        kurtosis: 峰度
        min: 最小值
        max: 最大值
        range: 极差
        mode: 众数
    """

    mean: float = 0.0
    median: float = 0.0
    std: float = 0.0
    variance: float = 0.0
    skewness: float = 0.0
    kurtosis: float = 0.0
    min: float = 0.0
    max: float = 0.0
    range: float = 0.0
    mode: float = 0.0


class HistogramData(BaseModel):
    """直方图数据。

    Attributes:
        bins: 各分箱边界值
        counts: 各分箱中的样本计数
    """

    bins: List[float] = []
    counts: List[int] = []


class ForecastResult(BaseModel):
    """单个预测的模拟结果。

    Attributes:
        id: 预测 ID
        name: 预测名称
        cell_ref: 单元格引用
        formula: 公式
        statistics: 统计量
        percentiles: 百分位数字典，如 {"p5": val, "p95": val}
        histogram: 直方图数据
        cumulative: 累积分布数据，包含 x 和 y 数组
        trial_count: 有效试验次数
    """

    id: str
    name: str
    cell_ref: str = ""
    formula: str = ""
    statistics: ForecastStatistics = Field(default_factory=ForecastStatistics)
    percentiles: Dict[str, float] = {}
    histogram: HistogramData = Field(default_factory=HistogramData)
    cumulative: Dict[str, List[float]] = Field(default_factory=lambda: {"x": [], "y": []})
    trial_count: int = 0


class SensitivityItem(BaseModel):
    """单个假设的敏感度项。"""

    assumption_id: str = ""
    assumption_name: str = ""
    coefficient: float = 0.0


class SensitivityResult(BaseModel):
    """敏感度分析结果。

    Attributes:
        forecast_id: 预测 ID
        forecast_name: 预测名称
        method: 分析方法（pearson / spearman）
        items: 各假设的敏感度结果列表
    """

    forecast_id: str
    forecast_name: str = ""
    method: str = "pearson"
    items: List[Dict[str, Any]] = []
    results: List[Dict[str, Any]] = []  # 兼容字段


class SimulationResult(BaseModel):
    """完整模拟结果。

    Attributes:
        task_id: 任务 ID
        status: 任务状态
        trials_completed: 已完成的试验次数
        started_at: 开始时间
        completed_at: 完成时间
        duration_seconds: 运行时长（秒）
        forecasts: 各预测的结果列表
        sensitivity: 敏感度分析结果
        config: 模拟配置
    """

    task_id: str = ""
    status: str = "pending"
    trials_completed: int = 0
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    duration_seconds: float = 0.0
    forecasts: List[ForecastResult] = []
    sensitivity: Optional[SensitivityResult] = None
    config: Optional[Any] = None
