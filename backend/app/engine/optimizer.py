"""OptQuest 优化引擎。

对标 Oracle Crystal Ball 的 OptQuest 功能：
在不确定条件下寻找最优决策变量组合。
使用 scipy.optimize.differential_evolution（差分进化算法），
适合含噪声的目标函数（每次评估运行蒙特卡洛模拟）。
"""

import time
from typing import Callable, Dict, List, Optional

import numpy as np
from scipy.optimize import differential_evolution

from app.engine.distribution_sampler import DistributionSampler
from app.engine.formula_evaluator import FormulaEvaluator
from app.engine.statistics import compute_percentiles, compute_statistics
from app.schemas.model import Model
from app.schemas.optimizer import (
    Objective,
    OptimizerConfig,
    OptimizationResult,
    Requirement,
    Constraint,
)


class OptimizerEngine:
    """优化引擎。

    流程：
      1. 定义目标函数：决策变量 -> 更新模型 -> 蒙特卡洛模拟 -> 目标统计量
      2. 约束处理：表达式约束用罚函数；概率约束(Requirement)检查百分位
      3. differential_evolution 全局搜索
      4. 最终对最优解运行完整模拟验证
    """

    def __init__(self):
        self._sampler = DistributionSampler()
        self._evaluator = FormulaEvaluator()
        self._rng = np.random.default_rng()

    def optimize(
        self,
        model: Model,
        config: OptimizerConfig,
        progress_callback: Optional[Callable] = None,
        cancel_event=None,
    ) -> OptimizationResult:
        """运行优化求解。

        Args:
            model: 基础模型
            config: 优化配置
            progress_callback: 进度回调
            cancel_event: 取消信号

        Returns:
            OptimizationResult
        """
        started_at = time.time()

        if config.seed is not None:
            self._rng = np.random.default_rng(config.seed)

        decision_vars = config.decision_variables
        if not decision_vars:
            raise ValueError("没有定义决策变量")

        # 构建优化变量边界
        bounds = []
        for dv in decision_vars:
            bounds.append((dv.lower_bound, dv.upper_bound))

        # 收敛历史
        convergence: List[Dict] = []
        iteration = [0]  # 可变闭包
        best_value = [float("inf") if config.objective.direction == "minimize" else float("-inf")]

        def _objective(x: np.ndarray) -> float:
            """目标函数：决策变量值 -> 蒙特卡洛 -> 统计量。"""
            if cancel_event and cancel_event.is_set():
                raise StopIteration("优化被用户取消")

            # 将决策变量注入模型
            decision_dict: Dict[str, float] = {}
            for i, dv in enumerate(decision_vars):
                val = float(x[i])
                if dv.var_type == "integer":
                    val = round(val)
                decision_dict[dv.cell_ref] = val
                decision_dict[dv.name] = val

            # 运行简化蒙特卡洛
            obj_value, feasible = self._evaluate_candidate(
                model, config, decision_dict
            )

            # 罚函数：不可行解惩罚
            if not feasible:
                penalty = 1e6
                if config.objective.direction == "maximize":
                    obj_value -= penalty
                else:
                    obj_value += penalty

            # 更新收敛历史
            iteration[0] += 1
            is_better = (
                (config.objective.direction == "maximize" and obj_value > best_value[0])
                or (config.objective.direction == "minimize" and obj_value < best_value[0])
            )
            if is_better:
                best_value[0] = obj_value

            convergence.append(
                {
                    "iteration": iteration[0],
                    "objective_value": round(float(obj_value), 6),
                    "best_value": round(float(best_value[0]), 6),
                    "feasible": feasible,
                }
            )

            if progress_callback:
                total_iter = config.max_iterations * config.population_size
                progress = min(iteration[0] / max(total_iter, 1), 0.95)
                progress_callback(
                    progress,
                    stage=f"迭代 {iteration[0]}: 当前最优 = {best_value[0]:.4f}",
                )

            # 差分进化求最小值，最大化时取负
            if config.objective.direction == "maximize":
                return -obj_value
            return obj_value

        # 运行差分进化
        try:
            result = differential_evolution(
                _objective,
                bounds=bounds,
                maxiter=config.max_iterations,
                popsize=config.population_size,
                tol=1e-6,
                seed=config.seed,
                polish=True,
                init="latinhypercube",
                updating="deferred",
                workers=1,
            )
            optimal_x = result.x
            status = "completed"
        except StopIteration:
            # 被取消
            optimal_x = np.array(
                [dv.lower_bound for dv in decision_vars]
            )
            status = "cancelled"
        except Exception as e:
            optimal_x = np.array(
                [(dv.lower_bound + dv.upper_bound) / 2 for dv in decision_vars]
            )
            status = "failed"

        # 构造最优解
        optimal_values: Dict[str, float] = {}
        for i, dv in enumerate(decision_vars):
            val = float(optimal_x[i])
            if dv.var_type == "integer":
                val = round(val)
            optimal_values[dv.id] = val
            optimal_values[dv.name] = val

        # 最终验证：用完整模拟运行
        final_obj = best_value[0]
        if status == "completed":
            decision_dict = {k: v for k, v in optimal_values.items()}
            final_obj, _ = self._evaluate_candidate(
                model, config, decision_dict, full_trials=True
            )

        completed_at = time.time()

        if progress_callback:
            progress_callback(1.0, stage="优化完成")

        return OptimizationResult(
            task_id="",
            status=status,
            optimal_values=optimal_values,
            objective_value=round(float(final_obj), 6),
            convergence=convergence,
            iterations_run=iteration[0],
            started_at=started_at,
            completed_at=completed_at,
            duration_seconds=completed_at - started_at,
        )

    # ------------------------------------------------------------------
    # 内部方法
    # ------------------------------------------------------------------

    def _evaluate_candidate(
        self,
        model: Model,
        config: OptimizerConfig,
        decision_dict: Dict[str, float],
        full_trials: bool = False,
    ) -> tuple:
        """评估一组决策变量值。

        返回 (目标统计量, 是否满足所有约束)。
        """
        trials = 10000 if full_trials else config.trials_per_evaluation

        assumptions = model.assumptions
        if not assumptions or not model.forecasts:
            return 0.0, False

        # 生成假设样本
        sample_matrix = np.empty((trials, len(assumptions)))
        for j, asm in enumerate(assumptions):
            sample_matrix[:, j] = self._sampler.sample(
                asm.distribution.type, asm.distribution.params, trials
            )

        # 构建变量字典（假设 + 决策变量常量）
        var_dict: Dict[str, np.ndarray] = {}
        for j, asm in enumerate(assumptions):
            var_dict[asm.cell_ref] = sample_matrix[:, j]
            var_dict[asm.name] = sample_matrix[:, j]
        # 决策变量作为常量数组注入
        for key, val in decision_dict.items():
            var_dict[key] = np.full(trials, val)

        # 计算目标预测
        target_fc = next(
            (f for f in model.forecasts if f.id == config.objective.forecast_id), None
        )
        if target_fc is None:
            return 0.0, False

        try:
            values = self._evaluator.evaluate_vectorized(target_fc.formula, var_dict)
            values = np.asarray(values, dtype=np.float64).ravel()
        except Exception:
            return 0.0, False

        # 计算目标统计量
        stats = compute_statistics(values)
        percentiles = compute_percentiles(values)

        obj_value = self._get_objective_stat(
            config.objective, stats, percentiles
        )

        # 检查约束
        feasible = self._check_constraints(
            config.constraints, var_dict, decision_dict
        )

        # 检查概率需求
        if feasible and config.requirements:
            feasible = self._check_requirements(
                config.requirements, model, var_dict, percentiles
            )

        return obj_value, feasible

    def _get_objective_stat(self, objective: Objective, stats: Dict, percentiles: Dict) -> float:
        """根据目标统计类型提取值。"""
        stat_map = {
            "mean": stats.get("mean", 0.0),
            "median": stats.get("median", 0.0),
            "std": stats.get("std", 0.0),
            "min": stats.get("min", 0.0),
            "max": stats.get("max", 0.0),
            "p10": percentiles.get("p10", 0.0),
            "p90": percentiles.get("p90", 0.0),
            "p95": percentiles.get("p95", 0.0),
            "p05": percentiles.get("p05", 0.0),
        }
        return float(stat_map.get(objective.statistic, stats.get("mean", 0.0)))

    def _check_constraints(
        self,
        constraints: List[Constraint],
        var_dict: Dict[str, np.ndarray],
        decision_dict: Dict[str, float],
    ) -> bool:
        """检查表达式约束。"""
        if not constraints:
            return True

        # 合并变量（决策变量是常量值，假设是数组——取均值代表）
        eval_vars: Dict[str, float] = {}
        for k, v in var_dict.items():
            arr = np.asarray(v)
            if arr.ndim == 0:
                eval_vars[k] = float(arr)
            else:
                eval_vars[k] = float(np.nanmean(arr))
        for k, v in decision_dict.items():
            eval_vars[k] = v

        for c in constraints:
            try:
                val = self._evaluator.evaluate(c.expression, eval_vars)
                if not (val is True or val > 0):
                    return False
            except Exception:
                return False
        return True

    def _check_requirements(
        self,
        requirements: List[Requirement],
        model: Model,
        var_dict: Dict[str, np.ndarray],
        percentiles_cache: Dict,
    ) -> bool:
        """检查概率需求（Requirement）。"""
        for req in requirements:
            fc = next((f for f in model.forecasts if f.id == req.forecast_id), None)
            if fc is None:
                continue
            try:
                values = self._evaluator.evaluate_vectorized(fc.formula, var_dict)
                values = np.asarray(values, dtype=np.float64).ravel()
                req_pct = compute_percentiles(values, percents=[req.percentile])
                val = req_pct.get(f"p{req.percentile}", 0.0)

                if req.operator == ">=" and not (val >= req.threshold):
                    return False
                elif req.operator == "<=" and not (val <= req.threshold):
                    return False
                elif req.operator == ">" and not (val > req.threshold):
                    return False
                elif req.operator == "<" and not (val < req.threshold):
                    return False
                elif req.operator == "==" and not (abs(val - req.threshold) < 1e-6):
                    return False
            except Exception:
                return False
        return True
