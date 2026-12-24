import { describe, expect, it } from 'vitest';
import { extractFormulaDependencies, normalizeCellAddress, recalculateCells, recalculateWorkbookCells } from '../src/model/formulaEngine';
import type { CellData } from '../src/types';

function recalculate(cells: Record<string, CellData>) {
  return recalculateCells(cells);
}

describe('公式计算内核', () => {
  it('按依赖顺序计算单元格引用和算术表达式', () => {
    const result = recalculate({
      A1: { value: 10 },
      A2: { value: 5 },
      B1: { value: 0, formula: '=A1+A2*2' },
      C1: { value: 0, formula: '=B1^2' },
    });

    expect(result.cells.B1.value).toBe(20);
    expect(result.cells.C1.value).toBe(400);
    expect(result.order.indexOf('B1')).toBeLessThan(result.order.indexOf('C1'));
    expect(result.diagnostics).toEqual([]);
  });

  it('支持区域、条件和常用统计函数', () => {
    const result = recalculate({
      A1: { value: 1 },
      A2: { value: 2 },
      A3: { value: 3 },
      B1: { value: 0, formula: '=SUM(A1:A3)' },
      B2: { value: 0, formula: '=AVERAGE(A1:A3)' },
      B3: { value: 0, formula: '=IF(B1>=6,ROUND(2.345,2),0)' },
      B4: { value: 0, formula: '=COUNT(A1:A3)+10%' },
    });

    expect(result.cells.B1.value).toBe(6);
    expect(result.cells.B2.value).toBe(2);
    expect(result.cells.B3.value).toBe(2.35);
    expect(result.cells.B4.value).toBeCloseTo(3.1);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持 Excel 省略参数，并在聚合函数中忽略空单元格', () => {
    const result = recalculate({
      A1: { value: '' },
      A2: { value: 2.5 },
      A3: { value: '' },
      B1: { value: '', formula: '=IF(TRUE,)' },
      B2: { value: 0, formula: '=IF(FALSE,,7)' },
      B3: { value: 0, formula: '=MIN(A1:A3,5)' },
      B4: { value: 0, formula: '=A1+1' },
    });

    expect(result.cells.B1.value).toBe(0);
    expect(result.cells.B2.value).toBe(7);
    expect(result.cells.B3.value).toBe(2.5);
    expect(result.cells.B4.value).toBe(1);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持 MAXA 的直接参数与区域参数语义', () => {
    const result = recalculate({
      A1: { value: 2 }, A2: { value: true }, A3: { value: '5' }, A4: { value: '' },
      B1: { value: 0, formula: '=MAXA(A1:A4)' },
      B2: { value: 0, formula: '=MAXA(A1,TRUE,"5")' },
    });
    expect(result.cells.B1.value).toBe(2);
    expect(result.cells.B2.value).toBe(5);
    expect(result.diagnostics).toEqual([]);
  });

  it('ROUND 对正负中点均远离零，并支持负小数位', () => {
    const result = recalculate({
      A1: { value: 0, formula: '=ROUND(2.345,2)' },
      A2: { value: 0, formula: '=ROUND(-2.345,2)' },
      A3: { value: 0, formula: '=ROUND(15,-1)' },
      A4: { value: 0, formula: '=ROUND(-15,-1)' },
    });

    expect(result.cells.A1.value).toBe(2.35);
    expect(result.cells.A2.value).toBe(-2.35);
    expect(result.cells.A3.value).toBe(20);
    expect(result.cells.A4.value).toBe(-20);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持 ROUNDUP、日期拆分、文本格式和无参数 PI', () => {
    const result = recalculate({
      A1: { value: 0, formula: '=ROUNDUP(2.341,2)' },
      A2: { value: 0, formula: '=ROUNDUP(-15.1,-1)' },
      A3: { value: 0, formula: '=YEAR(1)' },
      A4: { value: 0, formula: '=MONTH(61)' },
      A5: { value: '', formula: '=TEXT(1.23456,"0.0000")' },
      A6: { value: '', formula: '=TEXT("Closed",0)' },
      A7: { value: 0, formula: '=PI()' },
      A8: { value: '', formula: '=CONCATENATE("风险","=",TEXT(0.125,"0.0%"))' },
      A9: { value: 0, formula: '=RADIANS(180)' },
    });

    expect(result.cells.A1.value).toBe(2.35);
    expect(result.cells.A2.value).toBe(-20);
    expect(result.cells.A3.value).toBe(1900);
    expect(result.cells.A4.value).toBe(3);
    expect(result.cells.A5.value).toBe('1.2346');
    expect(result.cells.A6.value).toBe('Closed');
    expect(result.cells.A7.value).toBeCloseTo(Math.PI, 14);
    expect(result.cells.A8.value).toBe('风险=12.5%');
    expect(result.cells.A9.value).toBeCloseTo(Math.PI, 14);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持标准正态/一般正态密度、分布和反函数', () => {
    const result = recalculate({
      A1: { value: 0, formula: '=NORMDIST(0,0,1,FALSE)' },
      A2: { value: 0, formula: '=NORMDIST(0,0,1,TRUE)' },
      A3: { value: 0, formula: '=NORMSDIST(1.96)' },
      A4: { value: 0, formula: '=NORMSINV(0.975)' },
    });

    expect(result.cells.A1.value).toBeCloseTo(0.3989422804014327, 14);
    expect(result.cells.A2.value).toBeCloseTo(0.5, 14);
    expect(result.cells.A3.value).toBeCloseTo(0.9750021048517795, 14);
    expect(result.cells.A4.value).toBeCloseTo(1.959963984540054, 10);
    expect(result.diagnostics).toEqual([]);
  });

  it('IFERROR 和 ISERROR 只捕获目标表达式错误并按需计算替代值', () => {
    const result = recalculate({
      A1: { value: 0, formula: '=IFERROR(1/0,42)' },
      A2: { value: 0, formula: '=ISERROR(1/0)' },
      A3: { value: 0, formula: '=IFERROR(NORMDIST(0,0,0,FALSE),7)' },
      A4: { value: 0, formula: '=ISERROR(PI())' },
    });

    expect(result.cells.A1.value).toBe(42);
    expect(result.cells.A2.value).toBe(true);
    expect(result.cells.A3.value).toBe(7);
    expect(result.cells.A4.value).toBe(false);
    expect(result.diagnostics).toEqual([]);
  });

  it('AVERAGE 没有数值时返回明确计算诊断', () => {
    const result = recalculate({ A1: { value: 0, formula: '=AVERAGE("")' } });
    expect(result.cells.A1.value).toBe('#计算错误');
    expect(result.diagnostics[0]).toMatchObject({ address: 'A1', code: 'evaluation', message: 'AVERAGE 没有可计算的数值。' });
  });

  it('支持财务折现和等长区域乘积求和', () => {
    const result = recalculate({
      A1: { value: 100 }, A2: { value: 120 }, A3: { value: 140 },
      B1: { value: 0.5 }, B2: { value: 0.3 }, B3: { value: 0.2 },
      C1: { value: 0.1 },
      C2: { value: 0, formula: '=NPV(C1,A1:A3)' },
      C3: { value: 0, formula: '=SUMPRODUCT(A1:A3,B1:B3)' },
    });

    expect(result.cells.C2.value).toBeCloseTo(295.267);
    expect(result.cells.C3.value).toBe(114);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持查找、条件计数、分类汇总、索引和非空计数', () => {
    const result = recalculate({
      A1: { value: 1 }, A2: { value: 3 }, A3: { value: 5 },
      B1: { value: '甲' }, B2: { value: '乙' }, B3: { value: '丙' },
      C1: { value: 0, formula: '=MATCH(3,A1:A3,0)' },
      C2: { value: '', formula: '=VLOOKUP(3,A1:B3,2,FALSE)' },
      C3: { value: '', formula: '=INDEX(B1:B3,3,0)' },
      C4: { value: 0, formula: '=COUNTIF(A1:A3,">2")' },
      C5: { value: 0, formula: '=SUBTOTAL(9,A1:A3)' },
      C6: { value: 0, formula: '=COUNTA(B1:B3)' },
      C7: { value: 0, formula: '=COLUMN(B3)' },
    });
    expect(result.cells.C1.value).toBe(2);
    expect(result.cells.C2.value).toBe('乙');
    expect(result.cells.C3.value).toBe('丙');
    expect(result.cells.C4.value).toBe(2);
    expect(result.cells.C5.value).toBe(9);
    expect(result.cells.C6.value).toBe(3);
    expect(result.cells.C7.value).toBe(2);
    expect(result.diagnostics).toEqual([]);
  });

  it('近似 VLOOKUP 对重复键返回最后一个匹配项，精确匹配返回第一个匹配项', () => {
    const result = recalculate({
      A1: { value: 1 }, B1: { value: 10 },
      A2: { value: 2 }, B2: { value: 20 },
      A3: { value: 2 }, B3: { value: 21 },
      A4: { value: 2 }, B4: { value: 22 },
      A5: { value: 3 }, B5: { value: 30 },
      C1: { value: 0, formula: '=VLOOKUP(2,A1:B5,2)' },
      C2: { value: 0, formula: '=VLOOKUP(2,A1:B5,2,TRUE)' },
      C3: { value: 0, formula: '=VLOOKUP(2,A1:B5,2,FALSE)' },
    });

    expect(result.cells.C1.value).toBe(22);
    expect(result.cells.C2.value).toBe(22);
    expect(result.cells.C3.value).toBe(20);
    expect(result.diagnostics).toEqual([]);
  });

  it('COUNTIF 区分真正空白与公式返回的空文本', () => {
    const result = recalculate({
      A1: { value: 0.5 },
      A2: { value: '', formula: '=""' },
      A3: { value: '' },
      A4: { value: 'Dog' },
      B1: { value: 0, formula: '=COUNTIF(A1:A4,"<Closed")' },
      B2: { value: 0, formula: '=COUNTIF(A1:A4,"<1")' },
      B3: { value: 0, formula: '=COUNT(A1:A4)' },
    });

    expect(result.cells.B1.value).toBe(1);
    expect(result.cells.B2.value).toBe(1);
    expect(result.cells.B3.value).toBe(1);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持由 INDEX 端点构成的动态区域引用', () => {
    const result = recalculate({
      A1: { value: 1 }, A2: { value: 2 }, A3: { value: 3 }, A4: { value: 4 },
      B1: { value: 2 },
      C1: { value: 0, formula: '=SUM(INDEX(A1:A4,B1,0):INDEX(A1:A4,B1+1,0))' },
    });
    expect(result.cells.C1.value).toBe(5);
    expect(result.diagnostics).toEqual([]);
  });

  it('SUBTOTAL 在汇总范围中忽略嵌套 SUBTOTAL 结果', () => {
    const result = recalculate({
      A1: { value: 1 }, A2: { value: 2 },
      A3: { value: 3, formula: '=SUBTOTAL(9,A1:A2)' },
      A4: { value: 3 },
      A5: { value: 0, formula: '=SUBTOTAL(9,A1:A4)' },
    });
    expect(result.cells.A3.value).toBe(3);
    expect(result.cells.A5.value).toBe(6);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持 IRR 和常用三角函数', () => {
    const result = recalculate({
      A1: { value: -100 }, A2: { value: 60 }, A3: { value: 60 },
      B1: { value: 0, formula: '=IRR(A1:A3)' },
      B2: { value: 0, formula: '=DEGREES(ACOS(COS(RADIANS(60))))' },
      B3: { value: 0, formula: '=SIN(PI()/2)' },
    });
    expect(result.cells.B1.value).toBeCloseTo(0.1306623862918075, 10);
    expect(result.cells.B2.value).toBeCloseTo(60, 12);
    expect(result.cells.B3.value).toBeCloseTo(1, 14);
    expect(result.diagnostics).toEqual([]);
  });

  it('IRR 多根现金流按 guess 选择最近根，不绑定 ROI 数据', () => {
    // NPV 分子为 100x²-230x+132，x=1+rate，两根为 rate=0.1/0.2。
    const result = recalculate({
      A1: { value: 100 }, A2: { value: -230 }, A3: { value: 132 },
      B1: { value: 0, formula: '=IRR(A1:A3,0.05)' },
      B2: { value: 0, formula: '=IRR(A1:A3,0.30)' },
    });
    expect(result.cells.B1.value).toBeCloseTo(0.1, 11);
    expect(result.cells.B2.value).toBeCloseTo(0.2, 11);
    expect(result.diagnostics).toEqual([]);
  });

  it('IRR 无实根、非法 guess 和无正负现金流均有界失败', () => {
    const noRoot = recalculate({
      A1: { value: 1 }, A2: { value: -1 }, A3: { value: 1 },
      B1: { value: 7, formula: '=IRR(A1:A3)' },
    });
    expect(noRoot.cells.B1.value).toBe('#计算错误');
    expect(noRoot.diagnostics).toEqual([expect.objectContaining({ address: 'B1', message: expect.stringMatching(/IRR 无法收敛/) })]);

    for (const [formula, message] of [
      ['=IRR(A1:A2,-1)', /guess 必须大于 -1/],
      ['=IRR(C1:C2)', /至少一个正现金流和一个负现金流/],
    ] as const) {
      const result = recalculate({ A1: { value: -100 }, A2: { value: 110 }, C1: { value: 1 }, C2: { value: 2 }, B1: { value: 9, formula } });
      expect(result.cells.B1.value).toBe('#计算错误');
      expect(result.diagnostics[0]?.message).toMatch(message);
    }
  });

  it('将 TRANSPOSE 数组结果写入声明的目标区域', () => {
    const result = recalculate({
      A1: { value: 1 }, B1: { value: 2 },
      A2: { value: 3 }, B2: { value: 4 },
      D1: { value: 0, formula: '=TRANSPOSE(A1:B2)', formulaType: 'array', formulaRef: 'D1:E2' },
      E1: { value: 0 }, D2: { value: 0 }, E2: { value: 0 },
    });
    expect([result.cells.D1.value, result.cells.E1.value, result.cells.D2.value, result.cells.E2.value]).toEqual([1, 3, 2, 4]);
    expect(result.diagnostics).toEqual([]);
  });

  it('支持传统数组公式中的 FIND、ISERR、IF 和逐元素比较广播', () => {
    const result = recalculate({
      A1: { value: '甲' }, A2: { value: '乙' }, A3: { value: '甲乙' },
      B1: { value: 10 }, B2: { value: 20 }, B3: { value: 30 },
      C1: { value: 0, formula: '=MAX(IF(ISERR(FIND(A1:A3,"甲乙")),0,B1:B3))', formulaType: 'array', formulaRef: 'C1' },
      C2: { value: 0, formula: '=SUM(IF(A1:A3="甲",B1:B3,0))', formulaType: 'array', formulaRef: 'C2' },
    });
    expect(result.cells.C1.value).toBe(30);
    expect(result.cells.C2.value).toBe(10);
    expect(result.diagnostics).toEqual([]);
  });

  it('提取绝对引用、区域和重复引用依赖', () => {
    expect(extractFormulaDependencies('=SUM($B$2:B4)+A1+B2')).toEqual(['A1', 'B2', 'B3', 'B4']);
    expect(normalizeCellAddress('$xFd$1048576')).toBe('XFD1048576');
    expect(normalizeCellAddress('XFE1')).toBeNull();
  });

  it('跨工作表建立依赖并按引用顺序重算', () => {
    const result = recalculateWorkbookCells({
      输入参数: { A1: { value: 100 }, A2: { value: 0.2 } },
      计算结果: {
        B1: { value: 0, formula: "='输入参数'!A1*(1+'输入参数'!A2)" },
        B2: { value: 0, formula: '=B1+10' },
      },
    });

    expect(result.sheetCells.计算结果.B1.value).toBe(120);
    expect(result.sheetCells.计算结果.B2.value).toBe(130);
    expect(result.order[0]).toContain('B1');
    expect(result.diagnostics).toEqual([]);
    expect(extractFormulaDependencies("=SUM('输入参数'!A1:A2)")).toEqual(["'输入参数'!A1", "'输入参数'!A2"]);
  });

  it('按工作表作用域解析定义名称并保留公式原文', () => {
    const result = recalculateWorkbookCells({
      输入参数: { B1: { value: 100 }, B2: { value: 0.2 } },
      计算结果: { B1: { value: 0, formula: '=基础金额*(1+增长率)' } },
    }, {
      definedNames: [
        { name: '基础金额', formula: "='输入参数'!$B$1" },
        { name: '增长率', formula: "='输入参数'!$B$2" },
      ],
    });

    expect(result.sheetCells.计算结果.B1.value).toBe(120);
    expect(result.sheetCells.计算结果.B1.formula).toBe('=基础金额*(1+增长率)');
    expect(result.diagnostics).toEqual([]);
  });

  it('展开带工作表限定符的定义名称时不重复工作表前缀', () => {
    const result = recalculateWorkbookCells({
      数据表: { A1: { value: 1 }, B1: { value: '甲' }, A2: { value: 2 }, B2: { value: '乙' } },
      模型: { A1: { value: '', formula: "=VLOOKUP(2,'数据表'!数据映射,2,FALSE)" } },
    }, { definedNames: [{ name: '数据映射', formula: "='数据表'!$A$1:$B$2" }] });
    expect(result.sheetCells.模型.A1.value).toBe('乙');
    expect(result.diagnostics).toEqual([]);
  });

  it('优先使用工作表级名称且不改写字符串内容', () => {
    const result = recalculateWorkbookCells({
      输入: { A1: { value: 0.1 }, A2: { value: 0.25 } },
      结果: { A1: { value: '', formula: '="增长率="&增长率' } },
    }, {
      definedNames: [
        { name: '增长率', formula: "='输入'!$A$1" },
        { name: '增长率', formula: "='输入'!$A$2", scopeSheet: '结果' },
      ],
    });

    expect(result.sheetCells.结果.A1.value).toBe('增长率=0.25');
    expect(result.diagnostics).toEqual([]);
  });

  it('把定义名称循环作为公式诊断返回', () => {
    const result = recalculateWorkbookCells({ 模型: { A1: { value: 7, formula: '=名称甲+1' } } }, {
      preserveValuesOnEvaluationError: true,
      definedNames: [
        { name: '名称甲', formula: '=名称乙' },
        { name: '名称乙', formula: '=名称甲' },
      ],
    });

    expect(result.sheetCells.模型.A1.value).toBe('#公式错误');
    expect(result.diagnostics[0].message).toContain('循环引用');
  });

  it('拒绝超大区域和不支持的函数', () => {
    expect(() => extractFormulaDependencies('=SUM(A1:XFD1048576)')).toThrow(/最多包含/);
    const result = recalculate({ A1: { value: 0, formula: '=COMMERCIAL_SERVICE(1)' } });
    expect(result.cells.A1.value).toBe('#计算错误');
    expect(result.diagnostics[0]).toMatchObject({ address: 'A1', code: 'evaluation' });
    expect(result.diagnostics[0].message).toContain('不支持函数');
  });

  it('报告循环引用并阻止依赖单元格产生虚构结果', () => {
    const result = recalculate({
      A1: { value: 0, formula: '=B1+1' },
      B1: { value: 0, formula: '=A1+1' },
      C1: { value: 0, formula: '=A1+10' },
    });

    expect(result.cells.A1.value).toBe('#循环引用');
    expect(result.cells.B1.value).toBe('#循环引用');
    expect(result.cells.C1.value).toBe('#计算错误');
    expect(result.diagnostics.filter((item) => item.code === 'cycle')).toHaveLength(2);
    expect(result.diagnostics.some((item) => item.address === 'C1' && item.code === 'evaluation')).toBe(true);
  });

  it('迭代计算从中性初值求解循环公式并报告收敛元数据', () => {
    const result = recalculateWorkbookCells({
      模型: {
        A1: { value: 999, formula: '=(A1+10)/2' },
        B1: { value: 0, formula: '=A1*2' },
      },
    }, { iterativeCalculation: { maximumIterations: 20, maximumChange: 0.001 } });
    expect(result.sheetCells.模型.A1.value).toBeCloseTo(10, 2);
    expect(result.sheetCells.模型.B1.value).toBeCloseTo(20, 2);
    expect(result.iteration).toMatchObject({ enabled: true, converged: true, maximumIterations: 20, maximumChange: 0.001 });
    expect(result.iteration.completedIterations).toBeGreaterThan(1);
    expect(result.diagnostics).toEqual([]);
  });

  it('迭代计算超过门限时返回逐循环单元格不收敛诊断', () => {
    const result = recalculateWorkbookCells({ 模型: { A1: { value: 50, formula: '=A1+1' } } }, {
      iterativeCalculation: { maximumIterations: 3, maximumChange: 0 },
    });
    expect(result.sheetCells.模型.A1.value).toBe(3);
    expect(result.iteration).toMatchObject({ enabled: true, converged: false, completedIterations: 3, finalMaximumChange: 1 });
    expect(result.diagnostics).toEqual([expect.objectContaining({ address: 'A1', code: 'cycle', message: expect.stringContaining('3 次后未收敛') })]);
  });

  it('迭代计算使用默认最大变化阈值并保留有效参数', () => {
    const result = recalculateWorkbookCells({ 模型: { A1: { value: 50, formula: '=A1+1' } } }, {
      iterativeCalculation: { maximumIterations: 1 },
    });
    expect(result.iteration).toMatchObject({
      enabled: true,
      maximumIterations: 1,
      maximumChange: 0.001,
      completedIterations: 1,
      converged: false,
    });
  });

  it('迭代计算可选择使用工作簿缓存值作为初始状态', () => {
    const neutral = recalculateWorkbookCells({ 模型: { A1: { value: 10, formula: '=A1/2' } } }, {
      iterativeCalculation: { maximumIterations: 1, maximumChange: 0, initialValues: 'neutral' },
    });
    const cached = recalculateWorkbookCells({ 模型: { A1: { value: 10, formula: '=A1/2' } } }, {
      iterativeCalculation: { maximumIterations: 1, maximumChange: 0, initialValues: 'cached' },
    });
    expect(neutral.sheetCells.模型.A1.value).toBe(0);
    expect(cached.sheetCells.模型.A1.value).toBe(5);
  });

  it('将语法错误作为结构化诊断返回', () => {
    const result = recalculate({ A1: { value: 7, formula: '=SUM(1,2' } });
    expect(result.cells.A1.value).toBe('#公式错误');
    expect(result.order).toEqual([]);
    expect(result.diagnostics[0]).toMatchObject({ address: 'A1', code: 'parse' });
  });
});
