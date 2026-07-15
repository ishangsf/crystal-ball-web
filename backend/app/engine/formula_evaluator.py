"""安全公式求值模块。

使用 asteval 实现安全的公式计算，支持标量和向量化求值。
禁止 import/exec/eval/open 等危险操作，注入数学和 numpy 函数。
"""

import re
from typing import Any, Dict, List, Tuple, Union

import numpy as np
from asteval import Interpreter

# 单元格引用正则：匹配如 A1, B12, AA100 等
_CELL_REF_PATTERN = re.compile(r"[A-Z]+\d+")


def _if_func(condition: Any, true_val: Any, false_val: Any) -> Any:
    """条件函数，模拟电子表格的 IF 函数。

    支持标量和 numpy 数组输入。

    Args:
        condition: 条件表达式
        true_val: 条件为真时的值
        false_val: 条件为假时的值

    Returns:
        根据 condition 返回 true_val 或 false_val
    """
    if isinstance(condition, np.ndarray):
        return np.where(condition, true_val, false_val)
    return true_val if condition else false_val


class FormulaEvaluator:
    """安全公式求值器。

    基于 asteval 实现沙箱化的公式计算，支持标量和向量化两种模式。

    Attributes:
        _interpreter: asteval 解释器实例
    """

    def __init__(self) -> None:
        """初始化公式求值器，注入安全的数学函数。"""
        self._interpreter = Interpreter()
        # 注入 numpy 函数
        self._interpreter.symtable["np"] = np
        self._interpreter.symtable["abs"] = np.abs
        self._interpreter.symtable["sqrt"] = np.sqrt
        self._interpreter.symtable["exp"] = np.exp
        self._interpreter.symtable["log"] = np.log
        self._interpreter.symtable["log10"] = np.log10
        self._interpreter.symtable["sin"] = np.sin
        self._interpreter.symtable["cos"] = np.cos
        self._interpreter.symtable["tan"] = np.tan
        self._interpreter.symtable["arcsin"] = np.arcsin
        self._interpreter.symtable["arccos"] = np.arccos
        self._interpreter.symtable["arctan"] = np.arctan
        self._interpreter.symtable["max"] = np.maximum
        self._interpreter.symtable["min"] = np.minimum
        self._interpreter.symtable["sum"] = np.sum
        self._interpreter.symtable["pow"] = np.power
        self._interpreter.symtable["floor"] = np.floor
        self._interpreter.symtable["ceil"] = np.ceil
        self._interpreter.symtable["round"] = np.round
        self._interpreter.symtable["mod"] = np.mod
        self._interpreter.symtable["sign"] = np.sign
        # 注入常量
        self._interpreter.symtable["pi"] = np.pi
        self._interpreter.symtable["e"] = np.e
        # 注入条件函数
        self._interpreter.symtable["if"] = _if_func
        # 注入更多数学函数
        self._interpreter.symtable["log2"] = np.log2
        self._interpreter.symtable["sinh"] = np.sinh
        self._interpreter.symtable["cosh"] = np.cosh
        self._interpreter.symtable["tanh"] = np.tanh

    def _preprocess_formula(self, formula: str) -> str:
        """预处理公式：将 ^ 替换为 **（幂运算）。

        Args:
            formula: 原始公式字符串

        Returns:
            预处理后的公式字符串
        """
        return formula.replace("^", "**")

    def evaluate(self, formula: str, variables: Dict[str, float]) -> float:
        """对单个值进行公式求值。

        Args:
            formula: 公式字符串，可包含单元格引用和数学函数
            variables: 变量字典，键为单元格引用或变量名，值为数值

        Returns:
            计算结果

        Raises:
            ValueError: 公式求值失败
        """
        processed = self._preprocess_formula(formula)
        # 清除上次的符号表中的变量（保留注入的函数）
        interp = Interpreter()
        interp.symtable.update(self._interpreter.symtable)
        # 注入变量
        for key, val in variables.items():
            interp.symtable[key] = val
        result = interp(processed)
        if interp.error:
            error_msg = "; ".join(
                err.get_error() if hasattr(err, "get_error") else str(err)
                for err in interp.error
            )
            raise ValueError(f"公式求值失败 '{formula}': {error_msg}")
        return float(result) if np.isscalar(result) else float(np.array(result).item())

    def evaluate_vectorized(
        self, formula: str, variables: Dict[str, np.ndarray]
    ) -> np.ndarray:
        """对 numpy 数组进行向量化公式求值。

        所有变量为等长 numpy 数组，公式对每个元素同时计算。

        Args:
            formula: 公式字符串
            variables: 变量字典，键为单元格引用，值为 numpy 数组

        Returns:
            计算结果 numpy 数组

        Raises:
            ValueError: 公式求值失败
        """
        processed = self._preprocess_formula(formula)
        interp = Interpreter()
        interp.symtable.update(self._interpreter.symtable)
        # 注入数组变量
        for key, val in variables.items():
            interp.symtable[key] = val
        result = interp(processed)
        if interp.error:
            error_msg = "; ".join(
                err.get_error() if hasattr(err, "get_error") else str(err)
                for err in interp.error
            )
            raise ValueError(f"向量化公式求值失败 '{formula}': {error_msg}")
        if result is None:
            raise ValueError(f"公式求值返回 None: '{formula}'")
        return np.asarray(result, dtype=float)

    def validate(self, formula: str, available_vars: List[str]) -> Tuple[bool, str]:
        """验证公式的语法和变量引用是否合法。

        Args:
            formula: 公式字符串
            available_vars: 可用的变量名列表

        Returns:
            (是否合法, 错误消息)
        """
        if not formula or not formula.strip():
            return False, "公式不能为空"

        processed = self._preprocess_formula(formula)

        # 提取公式中的单元格引用
        refs = self.extract_cell_refs(formula)

        # 检查是否有未定义的变量
        available_set = set(available_vars)
        undefined = [ref for ref in refs if ref not in available_set]
        if undefined:
            return False, f"未定义的单元格引用: {', '.join(undefined)}"

        # 尝试在沙箱中解析语法（不实际执行）
        interp = Interpreter()
        interp.symtable.update(self._interpreter.symtable)
        # 注入虚拟值进行语法检查
        for ref in refs:
            interp.symtable[ref] = 1.0
        interp(processed)
        if interp.error:
            # 过滤掉运行时错误（因为虚拟值可能导致除零等），只保留语法错误
            syntax_errors = [
                err for err in interp.error
                if hasattr(err, "exc") and err.exc in (SyntaxError, NameError, TypeError)
            ]
            if syntax_errors:
                error_msg = "; ".join(
                    err.get_error() if hasattr(err, "get_error") else str(err)
                    for err in syntax_errors
                )
                return False, f"公式语法错误: {error_msg}"

        return True, ""

    @staticmethod
    def extract_cell_refs(formula: str) -> List[str]:
        """从公式中提取所有单元格引用。

        匹配形如 A1, B12, AA100 的单元格引用。

        Args:
            formula: 公式字符串

        Returns:
            单元格引用列表（保持出现顺序，去重）
        """
        matches = _CELL_REF_PATTERN.findall(formula)
        # 去重并保持顺序
        seen: set = set()
        result: List[str] = []
        for m in matches:
            if m not in seen:
                seen.add(m)
                result.append(m)
        return result
