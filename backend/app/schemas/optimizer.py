"""优化器数据模型。

定义优化目标、决策变量、约束条件和优化结果，用于决策优化分析。
"""

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class ObjectiveDirection(str, Enum):
    """优化方向。"""

    MAXIMIZE = "maximize"
    MINIMIZE = "minimize"


class ObjectiveStatistic(str, Enum):
    """优化目标统计量类型。"""

    MEAN = "mean"
    MEDIAN = "median"
    P10 = "p10"
    P90 = "p90"
    P95 = "p95"


class DecisionVariableType(str, Enum):
    """决策变量类型。"""

    CONTINUOUS = "continuous"
    INTEGER = "integer"
    DISCRETE = "discrete"


class Objective(BaseModel):
    """优化目标。

    Attributes:
        forecast_id: 目标预测 ID
        direction: 优化方向（最大化 / 最小化）
        statistic: 目标统计量类型
    """

    forecast_id: str
    direction: ObjectiveDirection = ObjectiveDirection.MAXIMIZE
    statistic: ObjectiveStatistic = ObjectiveStatistic.MEAN


class DecisionVariable(BaseModel):
    """决策变量。

    Attributes:
        id: 唯一标识符
        cell_ref: 电子表格单元格引用
        name: 变量名称
        lower_bound: 下界
        upper_bound: 上界
        var_type: 变量类型（连续 / 整数 / 离散）
        step: 离散步长（仅 discrete 类型使用）
    """

    id: str
    cell_ref: str
    name: str
    lower_bound: float = 0.0
    upper_bound: float = 100.0
    var_type: DecisionVariableType = DecisionVariableType.CONTINUOUS
    step: float = 1.0


class Constraint(BaseModel):
    """约束条件。

    Attributes:
        id: 唯一标识符
        expression: 约束表达式
        description: 约束描述
    """

    id: str
    expression: str
    description: str = ""


class Requirement(BaseModel):
    """概率要求约束。

    对预测结果的百分位设置阈值要求。

    Attributes:
        id: 唯一标识符
        forecast_id: 目标预测 ID
        percentile: 百分位数（如 95 表示 P95）
        operator: 比较运算符（>=, <=, ==, >, <）
        threshold: 阈值
    """

    id: str
    forecast_id: str
    percentile: float = 95.0
    operator: str = ">="
    threshold: float = 0.0


class OptimizerConfig(BaseModel):
    """优化器配置。

    Attributes:
        objective: 优化目标
        decision_variables: 决策变量列表
        constraints: 约束条件列表
        requirements: 概率要求列表
        max_iterations: 最大迭代次数
        population_size: 种群大小
        trials_per_evaluation: 每次评估的模拟试验次数
        seed: 随机种子
    """

    objective: Objective
    decision_variables: List[DecisionVariable] = []
    constraints: List[Constraint] = []
    requirements: List[Requirement] = []
    max_iterations: int = 200
    population_size: int = 50
    trials_per_evaluation: int = 500
    seed: Optional[int] = None


class OptimizationResult(BaseModel):
    """优化结果。

    Attributes:
        task_id: 任务 ID
        status: 任务状态
        optimal_values: 最优决策变量值，键为变量 ID
        objective_value: 最优目标值
        convergence: 收敛历史，每代的最优值
        iterations_run: 实际迭代次数
        started_at: 开始时间
        completed_at: 完成时间
    """

    task_id: str = ""
    status: str = "pending"
    optimal_values: Dict[str, float] = {}
    objective_value: float = 0.0
    convergence: List[Dict[str, Any]] = []
    iterations_run: int = 0
    started_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
