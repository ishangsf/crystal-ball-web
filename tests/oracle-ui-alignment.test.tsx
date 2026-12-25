/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { recalculateWorkbookCells } from '../src/model/formulaEngine';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openScheduleRiskModel() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: /GJB 5000B 软件研制进度风险/ }));
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  return user;
}

describe('Oracle Crystal Ball 官方界面与弹窗对齐回归', () => {
  it('定义分组包含单元格首选项与清除数据，且工具分组收口为三项官方核心工具', async () => {
    await openScheduleRiskModel();
    const defineGroup = screen.getByRole('group', { name: '定义命令' });
    const toolsGroup = screen.getByRole('group', { name: '工具命令' });

    expect(within(defineGroup).getByRole('button', { name: /单元格首选项/ })).toBeInTheDocument();
    expect(within(defineGroup).getByRole('button', { name: /清除数据/ })).toBeInTheDocument();
    expect(within(toolsGroup).getByRole('button', { name: /优化求解/ })).toBeInTheDocument();
    expect(within(toolsGroup).getByRole('button', { name: /时间序列预测，预测工作流/ })).toBeInTheDocument();
    expect(within(toolsGroup).getByRole('button', { name: /更多工具/ })).toBeInTheDocument();
    expect(within(toolsGroup).queryByRole('button', { name: /单元格首选项/ })).toBeNull();
  });

  it('点击清除数据可移除当前单元格的对象定义', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = await openScheduleRiskModel();

    const nameBox = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(nameBox);
    await user.type(nameBox, 'C5{Enter}');

    const clearButton = within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /清除数据/ });
    expect(clearButton).toBeEnabled();
    await user.click(clearButton);
    expect(screen.getByRole('status')).toHaveTextContent('定义已删除');
  });

  it('分布库双击直达定义假设，并支持截断边界校验与保存', async () => {
    const user = await openScheduleRiskModel();

    const nameBox = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(nameBox);
    await user.type(nameBox, 'E5{Enter}');

    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    fireEvent.doubleClick(within(gallery).getAllByRole('button', { name: /正态分布/ })[0]!);

    const dialog = await screen.findByRole('dialog', { name: '定义假设' });
    expect(within(dialog).getByRole('button', { name: '分布库…' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '相关性…' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '更多 >>' }));
    const minInput = within(dialog).getByRole('textbox', { name: /截断下限（Min）/ });
    const maxInput = within(dialog).getByRole('textbox', { name: /截断上限（Max）/ });

    await user.type(minInput, '10');
    await user.type(maxInput, '5');
    expect(within(dialog).getByText('截断下限必须小于截断上限。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeDisabled();

    await user.clear(minInput);
    await user.type(minInput, '-1');
    await user.clear(maxInput);
    await user.type(maxInput, '2');
    expect(within(dialog).getByText('[-1, 2]')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: '确定' }));
    expect(screen.getByRole('status')).toHaveTextContent('E5 已保存为假设');
  });

  it('定义决策变量支持二进制 (是-否)(B) 并正确填充离散边界', async () => {
    const user = await openScheduleRiskModel();
    const nameBox = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(nameBox);
    await user.type(nameBox, 'C7{Enter}');

    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /定义决策变量/ }));
    const dialog = screen.getByRole('dialog', { name: '定义决策变量' });
    await user.click(within(dialog).getByRole('radio', { name: /二进制 \(是-否\)/ }));

    expect(within(dialog).getByRole('spinbutton', { name: '下限' })).toHaveValue(0);
    expect(within(dialog).getByRole('spinbutton', { name: '上限' })).toHaveValue(1);
    expect(within(dialog).getByRole('spinbutton', { name: '步长' })).toHaveValue(1);
  });

  it('定义预测四标签页与 LSL/USL/自动提取均为可编辑实时功能并可保存', async () => {
    const user = await openScheduleRiskModel();
    const nameBox = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(nameBox);
    await user.type(nameBox, 'C10{Enter}');

    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /定义预测/ }));
    const dialog = screen.getByRole('dialog', { name: '定义预测' });
    expect(within(dialog).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['预测窗口', '精度', '筛选器', '自动提取']);

    const lslInput = within(dialog).getByRole('spinbutton', { name: 'LSL' });
    const uslInput = within(dialog).getByRole('spinbutton', { name: 'USL' });
    await user.clear(lslInput);
    await user.type(lslInput, '90');
    await user.clear(uslInput);
    await user.type(uslInput, '130');

    expect(within(dialog).getByRole('group', { name: '窗口' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: '精度' }));
    const precCheck = within(dialog).getByRole('checkbox', { name: /指定预测统计值所需的精度/ });
    expect(precCheck).toBeEnabled();
    await user.click(precCheck);
    expect(within(dialog).getByRole('checkbox', { name: /平均值/ })).toBeEnabled();

    await user.click(within(dialog).getByRole('tab', { name: '筛选器' }));
    const fltCheck = within(dialog).getByRole('checkbox', { name: /对预测值设置筛选器/ });
    expect(fltCheck).toBeEnabled();
    await user.click(fltCheck);
    expect(within(dialog).getByRole('radio', { name: /包含以下范围中的值/ })).toBeEnabled();

    await user.click(within(dialog).getByRole('tab', { name: '自动提取' }));
    expect(within(dialog).getByRole('group', { name: '方向' })).toBeInTheDocument();
    const autoCheck = within(dialog).getByRole('checkbox', { name: /模拟停止后将预测统计值自动提取到电子表格/ });
    expect(autoCheck).toBeEnabled();
    await user.click(autoCheck);
    const startCell = within(dialog).getByRole('textbox', { name: '自动提取开始单元格' });
    expect(startCell).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: '当前' }));
    expect(startCell).toHaveValue('C10');
    await user.click(within(dialog).getByRole('button', { name: '确定' }));
    expect(screen.getByRole('status')).toHaveTextContent('C10');

    // Reopen to verify persisted LSL/USL and auto-extract startCell
    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /定义预测/ }));
    const reopened = screen.getByRole('dialog', { name: '定义预测' });
    expect(within(reopened).getByRole('spinbutton', { name: 'LSL' })).toHaveValue(90);
    expect(within(reopened).getByRole('spinbutton', { name: 'USL' })).toHaveValue(130);
    await user.click(within(reopened).getByRole('tab', { name: '自动提取' }));
    expect(within(reopened).getByRole('textbox', { name: '自动提取开始单元格' })).toHaveValue('C10');
  });

  it('定义决策变量支持类别 (名目) 与自定义列表解析及数量反馈', async () => {
    const user = await openScheduleRiskModel();
    const nameBox = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(nameBox);
    await user.type(nameBox, 'C7{Enter}');

    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /定义决策变量/ }));
    const dialog = screen.getByRole('dialog', { name: '定义决策变量' });
    await user.click(within(dialog).getByRole('radio', { name: /类别 \(名目\)/ }));
    expect(within(dialog).getByRole('radio', { name: /类别 \(名目\)/ })).toBeChecked();

    await user.click(within(dialog).getByRole('radio', { name: /自定义/ }));
    const customInput = within(dialog).getByRole('textbox', { name: '自定义取值列表或范围' });
    await user.clear(customInput);
    await user.type(customInput, '0.05, 0.15, 0.25');
    expect(within(dialog).getByText('3 个值')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '确定' }));
    expect(screen.getByRole('status')).toHaveTextContent('C7');
  });

  it('DEF-01 回归：情景分析筛选后不误报 matchingTrialPairs 保留位置无效', async () => {
    const user = await openScheduleRiskModel();
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const prefs = screen.getByRole('dialog', { name: '运行偏好' });
    const trialInput = within(prefs).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trialInput);
    await user.type(trialInput, '100');
    await user.click(within(prefs).getByRole('button', { name: '确定' }));

    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));

    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '情景分析' }));
    await user.click(within(tools).getByRole('button', { name: '配置情景' }));

    const scenario = screen.getByRole('dialog', { name: '情景分析' });
    const threshold = within(scenario).getByRole('spinbutton', { name: '阈值' });
    await user.selectOptions(within(scenario).getByRole('combobox', { name: '筛选序列' }), 'gjb-sr-f1');
    await user.clear(threshold);
    await user.type(threshold, '110');
    await user.click(within(scenario).getByRole('button', { name: '执行分析' }));

    expect(within(scenario).queryByText(/matchingTrialPairs 保留位置无效/)).toBeNull();
    expect(within(scenario).getByText(/发生概率/)).toBeInTheDocument();
  });

  it('单元格首选项 1:1 对齐 Oracle 四标签、底部四按钮与函数自定义百分点', async () => {
    const user = await openScheduleRiskModel();
    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /单元格首选项/ }));
    const dialog = screen.getByRole('dialog', { name: '单元格首选项' });
    expect(within(dialog).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['假设', '决策变量', '预测', '函数']);
    const footerButtons = within(dialog.querySelector('footer')!).getAllByRole('button').map((button) => button.textContent);
    expect(footerButtons).toEqual(['应用于(A)...', '取消(C)', '默认值(D)...', '帮助(H)']);

    await user.click(within(dialog).getByRole('tab', { name: '函数' }));
    expect(within(dialog).getByRole('group', { name: '不运行模拟时' })).toBeInTheDocument();
    const statSelect = within(dialog).getByRole('combobox', { name: '函数静态分布取值' });
    expect(statSelect).toBeEnabled();
    expect(statSelect).toHaveValue('mean');
    expect(within(dialog).getByText(/CB\.Normal/)).toBeInTheDocument();

    await user.selectOptions(statSelect, 'percentile');
    const pctInput = within(dialog).getByRole('spinbutton', { name: '函数静态百分位' });
    expect(pctInput).toHaveValue(50);
    await user.clear(pctInput);
    await user.type(pctInput, '90');
    expect(pctInput).toHaveValue(90);

    await user.click(within(dialog).getByRole('radio', { name: /允许单元格值随机变化/ }));
    expect(statSelect).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: /默认值\(D\)\.\.\./ }));
    const defaultsDialog = screen.getByRole('dialog', { name: '默认首选项' });
    await user.click(within(defaultsDialog).getByRole('button', { name: /还原默认值/ }));
    expect(within(dialog).getByRole('radio', { name: /将单元格值设为分布/ })).toBeChecked();
    expect(statSelect).toBeEnabled();
    expect(statSelect).toHaveValue('mean');
  });

  it('recalculateWorkbookCells 支持 CB.* 静态分布取值模式（mean / median / percentile / p90 / random）', () => {
    const sheetCells = { Sheet1: { A1: { value: 0, formula: '=CB.Normal(100, 10)' } } };

    const meanVal = Number(recalculateWorkbookCells(structuredClone(sheetCells)).sheetCells.Sheet1.A1.value);
    const medianVal = Number(recalculateWorkbookCells(structuredClone(sheetCells), { crystalBall: { staticFunctionMode: 'median' } }).sheetCells.Sheet1.A1.value);
    const customP90Val = Number(recalculateWorkbookCells(structuredClone(sheetCells), { crystalBall: { staticFunctionMode: 'percentile', staticFunctionPercentile: 0.9 } }).sheetCells.Sheet1.A1.value);
    const p90Val = Number(recalculateWorkbookCells(structuredClone(sheetCells), { crystalBall: { staticFunctionMode: 'p90' } }).sheetCells.Sheet1.A1.value);
    const randomVal = Number(recalculateWorkbookCells(structuredClone(sheetCells), { crystalBall: { staticFunctionMode: 'random' } }).sheetCells.Sheet1.A1.value);

    expect(meanVal).toBeCloseTo(100, 8);
    expect(medianVal).toBeCloseTo(100, 8);
    expect(customP90Val).toBeCloseTo(112.815515655446, 5);
    expect(p90Val).toBeCloseTo(112.815515655446, 5);
    expect(Number.isFinite(randomVal)).toBe(true);
  });

  it('单元格首选项独立保存各类型颜色、支持假设/决策静态取值与应用于子对话框', async () => {
    const user = await openScheduleRiskModel();
    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /单元格首选项/ }));
    const dialog = screen.getByRole('dialog', { name: '单元格首选项' });

    // Per-tab color isolation via OracleColorSelect
    await user.click(within(dialog).getByRole('combobox', { name: '颜色' }));
    await user.click(within(dialog).getByRole('option', { name: '选择颜色 #f3e8ff' }));
    expect(within(dialog).getByRole('combobox', { name: '颜色' })).toHaveTextContent('浅紫色');
    await user.click(within(dialog).getByRole('tab', { name: '决策变量' }));
    expect(within(dialog).getByRole('combobox', { name: '颜色' })).toHaveTextContent('浅橙色');

    // Decision variable static range value setting
    const decCheck = within(dialog).getByRole('checkbox', { name: /将单元格值设为范围/ });
    const decSelect = within(dialog).getByRole('combobox', { name: '决策变量静态范围取值' });
    expect(decSelect).toBeDisabled();
    await user.click(decCheck);
    expect(decSelect).toBeEnabled();
    await user.selectOptions(decSelect, 'maximum');

    // Assumption static distribution value setting with custom percentile
    await user.click(within(dialog).getByRole('tab', { name: '假设' }));
    const asmCheck = within(dialog).getByRole('checkbox', { name: /将单元格值设为分布/ });
    const asmSelect = within(dialog).getByRole('combobox', { name: '假设静态分布取值' });
    expect(asmSelect).toBeDisabled();
    await user.click(asmCheck);
    expect(asmSelect).toBeEnabled();
    await user.selectOptions(asmSelect, 'percentile');
    const asmPct = within(dialog).getByRole('spinbutton', { name: '假设静态百分位' });
    await user.clear(asmPct);
    await user.type(asmPct, '75');
    expect(asmPct).toHaveValue(75);

    // Apply To layered sub-dialog
    await user.click(within(dialog).getByRole('button', { name: /应用于\(A\)\.\.\./ }));
    const applyDialog = screen.getByRole('dialog', { name: '应用于' });
    expect(within(applyDialog).getByRole('group', { name: '应用以下首选项' })).toBeInTheDocument();
    expect(within(applyDialog).getByRole('group', { name: '应用于以下位置的所有单元格' })).toBeInTheDocument();
    await user.click(within(applyDialog).getByRole('radio', { name: /此工作表/ }));
    await user.click(within(applyDialog).getByRole('button', { name: /确定\(O\)/ }));
    expect(screen.getByRole('status')).toHaveTextContent('单元格首选项已应用到此工作表。');

    // Help button inside Cell Preferences
    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /单元格首选项/ }));
    const reopened = screen.getByRole('dialog', { name: '单元格首选项' });
    await user.click(within(reopened).getByRole('button', { name: /帮助\(H\)/ }));
    expect(screen.getByRole('dialog', { name: '帮助与关于' })).toBeInTheDocument();
  });

  it('其余功能弹窗全部启用 WinForms 桌面样式，且创建报表与提取数据提供双选项卡官方选项页', async () => {
    const user = await openScheduleRiskModel();

    // 定义关联：1:1 Oracle 列表视图 / 矩阵视图 + 顶部菜单栏
    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /相关性/ }));
    const corrDialog = screen.getByRole('dialog', { name: '定义相关性' });
    expect(corrDialog).toHaveClass('modal--winforms');
    expect(corrDialog).toHaveTextContent('定义关联 - 列表视图');
    expect(within(corrDialog).getByRole('menubar', { name: '关联菜单栏' })).toBeInTheDocument();
    expect(within(corrDialog).getByText('无可用数据')).toBeInTheDocument();
    await user.click(within(corrDialog).getByRole('menuitem', { name: /查看/ }));
    await user.click(within(corrDialog).getByRole('menuitem', { name: /矩阵视图/ }));
    expect(corrDialog).toHaveTextContent('定义关联 - 矩阵视图');
    await user.click(within(corrDialog).getByRole('menuitem', { name: /查看/ }));
    await user.click(within(corrDialog).getByRole('menuitem', { name: /列表视图/ }));
    await user.keyboard('{Escape}');

    // 拟合分布
    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: '拟合…' }));
    expect(screen.getByRole('dialog', { name: '分布拟合' })).toHaveClass('modal--winforms');
    await user.keyboard('{Escape}');

    // OptQuest
    await user.click(within(screen.getByRole('group', { name: '工具命令' })).getByRole('button', { name: /优化求解/ }));
    expect(screen.getByRole('dialog', { name: '优化求解器' })).toHaveClass('modal--winforms');
    await user.keyboard('{Escape}');

    // 预测器
    await user.click(within(screen.getByRole('group', { name: '工具命令' })).getByRole('button', { name: /时间序列预测，预测工作流/ }));
    expect(screen.getByRole('dialog', { name: '时间序列预测器' })).toHaveClass('modal--winforms');
    await user.keyboard('{Escape}');

    // 快速运行 50 次仿真以解锁创建报表与提取数据内容
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const prefs = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(prefs).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '50');
    await user.click(within(prefs).getByRole('button', { name: '确定' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));

    // 创建报表双选项卡
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const report = screen.getByRole('dialog', { name: '创建报告' });
    expect(report).toHaveClass('modal--winforms');
    expect(within(report).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['报表', '选项']);
    await user.click(within(report).getByRole('tab', { name: '选项' }));
    expect(within(report).getByRole('group', { name: '位置' })).toBeInTheDocument();
    expect(within(report).getByRole('group', { name: '格式设置' })).toBeInTheDocument();
    expect(within(report).getByRole('group', { name: '图表格式' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // 提取数据双选项卡与写入工作表
    await user.click(screen.getByRole('button', { name: /提取数据/ }));
    const extract = screen.getByRole('dialog', { name: '提取数据' });
    expect(extract).toHaveClass('modal--winforms');
    expect(within(extract).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['数据', '选项']);

    // 打开选择预测子对话框
    await user.click(within(extract).getAllByRole('radio', { name: /选择/ })[0]!);
    const picker = screen.getByRole('dialog', { name: '选择预测' });
    await user.click(within(picker).getByRole('button', { name: /确定/ }));

    await user.click(within(extract).getByRole('tab', { name: '选项' }));
    expect(within(extract).getByRole('group', { name: '位置' })).toBeInTheDocument();
    expect(within(extract).getByRole('group', { name: '格式设置' })).toBeInTheDocument();
    const includeLabels = within(extract).getByRole('checkbox', { name: /包含标签/ });
    const includeLoc = within(extract).getByRole('checkbox', { name: /包含单元格位置/ });
    expect(includeLoc).toBeEnabled();
    await user.click(includeLabels);
    expect(includeLoc).toBeDisabled();
    await user.click(includeLabels);
    expect(includeLoc).toBeEnabled();

    await user.click(within(extract).getByRole('button', { name: /提取到工作表/ }));
    await waitFor(() => {
      const sheetTabs = document.querySelector('.sheet-tabs');
      expect(sheetTabs).not.toBeNull();
      expect(within(sheetTabs as HTMLElement).getByRole('button', { name: '提取数据' })).toHaveClass('is-active');
    });
  });

  it('单元格首选项写入 Oracle 批注并在当前选区展示；创建报表可生成 Univer 工作表', async () => {
    const user = await openScheduleRiskModel();
    const nameBox = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(nameBox);
    await user.type(nameBox, 'C5{Enter}');

    await user.click(within(screen.getByRole('group', { name: '定义命令' })).getByRole('button', { name: /单元格首选项/ }));
    const prefsDialog = screen.getByRole('dialog', { name: '单元格首选项' });
    const addComment = within(prefsDialog).getByRole('checkbox', { name: /添加注释/ });
    if (!(addComment as HTMLInputElement).checked) await user.click(addComment);
    await user.click(within(prefsDialog).getByRole('button', { name: /应用于\(A\)\.\.\./ }));
    const applyDialog = screen.getByRole('dialog', { name: '应用于' });
    await user.click(within(applyDialog).getByRole('radio', { name: /此工作表/ }));
    await user.click(within(applyDialog).getByRole('button', { name: /确定\(O\)/ }));

    expect(screen.getByText(/批注/)).toBeInTheDocument();

    // 运行 50 次仿真并生成报表工作表
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const runPrefs = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(runPrefs).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '50');
    await user.click(within(runPrefs).getByRole('button', { name: '确定' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));

    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const report = screen.getByRole('dialog', { name: '创建报告' });
    await user.click(within(report).getByRole('button', { name: /生成到工作表/ }));
    await waitFor(() => {
      const sheetTabs = document.querySelector('.sheet-tabs');
      expect(sheetTabs).not.toBeNull();
      expect(within(sheetTabs as HTMLElement).getByRole('button', { name: '报表' })).toHaveClass('is-active');
    });
  });
});
