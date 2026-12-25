/** @vitest-environment jsdom */

import './setup';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { exportStandardXlsx } from '../src/io/standardXlsx';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { workbooks } from '../src/fixtures';

const installedOracleWorkbook = 'C:\\Program Files\\Oracle\\Crystal Ball\\Examples\\Cell Phone.xlsx';
const shampooEvidencePath = 'artifacts/predictor-examples-input-contract.json';

afterEach(() => {
  cleanup();
});

async function openModel() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  return user;
}

async function checkLocalExecution(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole('button', { name: /运行偏好/ })[0]!);
  const dialog = screen.getByRole('dialog', { name: '运行偏好' });
  await user.click(within(dialog).getByRole('tab', { name: '计算方式' }));
  expect(within(dialog).getByText('本地计算')).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: /服务端正式模式/ })).toBeNull();
  await user.click(within(dialog).getByRole('button', { name: '确定' }));
}

function closeDialog(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.getByRole('dialog');
  return user.click(within(dialog).getByRole('button', { name: '关闭窗口' }));
}

describe('正式产品工作区', () => {
  it('渲染中文项目入口和自主计算状态', async () => {
    render(<App />);

    expect(screen.getByRole('dialog', { name: '水晶球网页版' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /水晶球网页版/ })).toBeInTheDocument();
    expect(screen.getByText('定义')).toBeInTheDocument();
    expect(screen.getByText('运行')).toBeInTheDocument();
    expect(await screen.findByRole('grid', { name: 'GJB 5000B 需求变更影响评估 需求影响模型' })).toBeInTheDocument();
    expect(screen.getByText(/自主计算内核/)).toBeInTheDocument();
    const projectEntry = screen.getByRole('dialog', { name: '水晶球网页版' });
    expect(within(projectEntry).queryByText('示例')).not.toBeInTheDocument();
    expect(within(projectEntry).queryByText('演示')).not.toBeInTheDocument();
    expect(within(projectEntry).queryByText(/兼容来源/)).not.toBeInTheDocument();
  });

  it('切换业务模型并进入正式工作区', async () => {
    const user = userEvent.setup();
    render(<App />);

    const projectSelector = screen.getByRole('combobox', { name: '项目模型' });
    expect(projectSelector).toHaveValue('gjb-requirement-change');
    await user.click(screen.getByRole('button', { name: /GJB 5000B 软件研制进度风险/ }));
    const welcome = screen.getByRole('dialog', { name: '水晶球网页版' });
    expect(within(welcome).getByRole('heading', { name: 'GJB5000B_软件研制进度风险.xlsx' })).toBeInTheDocument();
    expect(projectSelector).toHaveValue('gjb-requirement-change');
    expect(await screen.findByRole('grid', { name: 'GJB 5000B 需求变更影响评估 需求影响模型' })).toBeInTheDocument();
    expect(screen.queryByRole('grid', { name: 'GJB 5000B 软件研制进度风险 进度风险模型' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '打开模型' }));

    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('gjb-schedule-risk');
    expect(screen.getByRole('status')).toHaveTextContent('已打开 GJB5000B_软件研制进度风险.xlsx。');
  });

  it.skipIf(!existsSync(installedOracleWorkbook))('在项目入口生成真实 Oracle 工作簿兼容报告', async () => {
    const user = userEvent.setup();
    render(<App />);
    const source = readFileSync(installedOracleWorkbook);
    const copied = new Uint8Array(source.length);
    copied.set(source);
    const file = new File([copied.buffer], 'Cell Phone.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('识别 Oracle 工作簿'), file);

    const report = await screen.findByRole('dialog', { name: 'Oracle 工作簿兼容报告' });
    expect(within(report).getByText('已识别 Crystal Ball 数据')).toBeInTheDocument();
    expect(within(report).getByText('只读识别')).toBeInTheDocument();
    expect(within(report).getByRole('button', { name: '语义映射需确认' })).toBeDisabled();
  });

  it('从项目入口导入标准多工作表 Excel 并完成跨表重算', async () => {
    const user = userEvent.setup();
    render(<App />);
    const bytes = exportStandardXlsx({
      title: '跨表导入',
      sheets: ['输入', '结果'],
      activeSheet: '结果',
      sheetCells: {
        输入: { B1: { value: 100 }, B2: { value: 0.2 }, A3: { value: '输入参数' } },
        结果: { B1: { value: 120, formula: "='输入'!B1*(1+增长率)" } },
      },
      definedNames: [{ name: '增长率', formula: "='输入'!$B$2" }],
      mergedRanges: { 输入: ['A3:B3'], 结果: [] },
    });
    const copied = new Uint8Array(bytes.length);
    copied.set(bytes);
    const file = new File([copied.buffer], '跨表导入.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);

    expect(await screen.findByRole('grid', { name: '跨表导入 结果' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveDisplayValue('跨表导入');
    expect(document.querySelector('[data-address="B1"]')).toHaveTextContent('120');
    await user.click(screen.getAllByRole('button', { name: '输入' })[0]);
    expect(screen.getByRole('grid', { name: '跨表导入 输入' })).toBeInTheDocument();
    expect(document.querySelector('[data-address="B2"]')).toHaveTextContent('20.0%');
    expect(document.querySelector('[data-address="A3"]')).toHaveAttribute('colspan', '2');
    expect(document.querySelector('[data-address="B3"]')).not.toBeInTheDocument();
  });
});

describe('真实计算流程', () => {
  it('没有计算结果时报告下载按钮保持禁用', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const dialog = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(dialog).getByRole('button', { name: /下载 CSV/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /下载 XLSX/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /下载 HTML/ })).toBeDisabled();
  });

  it('单步执行一次抽样和模型计算，重置后保留定义', async () => {
    const user = await openModel();
    await checkLocalExecution(user);
    await user.click(screen.getByRole('button', { name: /单步/ }));

    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    expect(controlPanel).toHaveTextContent('已暂停 / 单步');
    expect(controlPanel).toHaveTextContent('试验');
    expect(controlPanel).toHaveTextContent('1');
    expect(controlPanel).toHaveTextContent('计算结果 · 种子 999');

    const originalConfirm = window.confirm;
    let confirmMessage = '';
    window.confirm = (message) => { confirmMessage = String(message); return true; };
    await user.click(within(controlPanel).getByRole('button', { name: /重置/ }));
    expect(confirmMessage).toContain('清除本次计算结果');
    window.confirm = originalConfirm;
    expect(controlPanel).toHaveTextContent('就绪');
    expect(screen.getByRole('button', { name: /需求变更率C5/ })).toBeInTheDocument();
  });

  it('完成蒙特卡洛计算并显示实际图表统计量', async () => {
    const user = await openModel();
    await checkLocalExecution(user);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));

    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await closeDialog(user);
    await user.click(screen.getByRole('button', { name: /查看图表/ }));

    const chart = screen.getByRole('dialog', { name: '图表' });
    expect(within(chart).getAllByText(/均值/).length).toBeGreaterThan(0);
    expect(within(chart).getByText(/高于方向 P10 阈值为.*P90 阈值为/)).toBeInTheDocument();
    expect(within(chart).getByRole('img', { name: /计算结果/ })).toBeInTheDocument();
  });

  it('完成仿真后可以下载 HTML、CSV、XLSX 和 PDF 报告', async () => {
    const user = await openModel();
    await checkLocalExecution(user);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await closeDialog(user);

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const report = screen.getByRole('dialog', { name: '创建报告' });
    const htmlButton = within(report).getByRole('button', { name: /下载 HTML/ });
    await user.click(htmlButton);
    expect(click).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:report');
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*完整报告\.html/);

    await user.click(within(report).getByRole('button', { name: /下载 CSV/ }));
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*完整报告\.csv/);

    await user.click(within(report).getByRole('button', { name: /下载 XLSX/ }));
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*完整报告\.xlsx/);

    await user.click(within(report).getByRole('button', { name: /下载 PDF/ }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*完整报告\.pdf/), { timeout: 5_000 });

    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    click.mockRestore();
  });

  it('完成仿真后可以下载结果提取 CSV', async () => {
    const user = await openModel();
    await checkLocalExecution(user);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await closeDialog(user);

    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:extract');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await user.click(screen.getByRole('button', { name: /提取数据/ }));
    const dialog = screen.getByRole('dialog', { name: '提取数据' });
    await user.click(within(dialog).getByRole('checkbox', { name: /图表分箱/ }));
    expect(within(dialog).getByRole('combobox', { name: '图表分箱范围' })).toHaveValue('displayed');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '图表分箱范围' }), 'entire');
    await user.click(within(dialog).getByRole('button', { name: /下载 CSV/ }));
    expect(click).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:extract');
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*提取结果\.csv/);
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    click.mockRestore();
  });
});

describe('分布配置与拟合', () => {
  it('从更多工具直接进入可执行的分布拟合', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /更多工具/ }));

    const toolsDialog = screen.getByRole('dialog', { name: '更多工具' });
    expect(within(toolsDialog).getByText('计算能力可用')).toBeInTheDocument();
    const startFit = within(toolsDialog).getByRole('button', { name: '开始拟合' });
    expect(startFit).toBeEnabled();
    await user.click(startFit);

    expect(screen.getByRole('dialog', { name: '分布拟合' })).toBeInTheDocument();
  });

  it('读取当前区域数值并完成真实统计拟合', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /拟合/ }));

    const fitDialog = screen.getByRole('dialog', { name: '分布拟合' });
    expect(within(fitDialog).getByText(/已识别 1 个独立序列/)).toBeInTheDocument();
    expect(within(fitDialog).getByText(/6 个有限数值/)).toBeInTheDocument();
    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    await user.click(within(fitDialog).getByRole('button', { name: /开始拟合/ }));

    expect(within(fitDialog).getByRole('heading', { name: '拟合结果' })).toBeInTheDocument();
    expect(within(fitDialog).getAllByText('K-S 统计量').length).toBeGreaterThan(0);
    expect(within(fitDialog).getByText('拟合质量')).toBeInTheDocument();
    await user.click(within(fitDialog).getByRole('button', { name: /采用排名第一/ }));
    expect(screen.getByRole('dialog', { name: '定义假设' })).toBeInTheDocument();
  });

  it('将 Beta、Weibull 和 Poisson 纳入候选，并使用真实拟合参数预览和保存', async () => {
    const user = await openModel();
    const setCell = async (address: string, contents: string) => {
      const addressBox = screen.getByRole('textbox', { name: '单元格地址' });
      await user.clear(addressBox);
      await user.type(addressBox, `${address}{Enter}`);
      const formulaBox = screen.getByRole('textbox', { name: '公式栏' });
      await user.clear(formulaBox);
      await user.type(formulaBox, contents);
      await user.click(screen.getByRole('button', { name: '应用公式栏内容' }));
    };
    for (const [address, value] of [['C5', '0'], ['C6', '2'], ['C7', '1'], ['C8', '3'], ['C9', '4']]) {
      await setCell(address, value);
    }
    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /拟合/ }));

    const fitDialog = screen.getByRole('dialog', { name: '分布拟合' });
    const range = within(fitDialog).getByRole('textbox', { name: /工作表数据区域/ });
    await user.clear(range);
    await user.type(range, '需求影响模型!C5:C9');
    expect(within(fitDialog).getByText(/已识别 1 个独立序列/)).toBeInTheDocument();
    expect(within(fitDialog).getByText(/5 个有限数值/)).toBeInTheDocument();
    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));

    const beta = within(fitDialog).getByRole('checkbox', { name: /贝塔分布/ });
    const weibull = within(fitDialog).getByRole('checkbox', { name: /威布尔分布/ });
    const poisson = within(fitDialog).getByRole('checkbox', { name: /泊松分布/ });
    expect(beta).toBeChecked();
    expect(weibull).toBeChecked();
    expect(poisson).toBeChecked();
    await user.click(within(fitDialog).getByRole('button', { name: '清除' }));
    await user.click(within(fitDialog).getByRole('button', { name: '全选' }));
    expect(beta).toBeChecked();
    expect(weibull).toBeChecked();
    expect(poisson).toBeChecked();
    const binomial = within(fitDialog).getByRole('checkbox', { name: /^二项分布/ });
    expect(binomial).toBeChecked();
    expect(within(fitDialog).getByRole('button', { name: /下一步/ })).toBeDisabled();
    // Keep the original Poisson ranking fixture independent of fixed-trial candidates.
    await user.click(binomial);
    expect(within(fitDialog).getByRole('button', { name: /下一步/ })).toBeDisabled();
    await user.click(within(fitDialog).getByRole('checkbox', { name: /^超几何分布/ }));
    expect(within(fitDialog).getByRole('button', { name: /下一步/ })).toBeEnabled();

    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    await user.click(within(fitDialog).getByRole('button', { name: /开始拟合/ }));

    for (const [name, id, curveKind] of [
      ['贝塔分布', 'beta', 'density'],
      ['威布尔分布', 'weibull', 'density'],
      ['泊松分布', 'poisson', 'probability-mass'],
    ]) {
      await user.click(within(fitDialog).getByRole('button', { name: new RegExp(name) }));
      const preview = within(fitDialog).getByRole('img', { name: `${name}拟合结果` });
      expect(preview).toHaveAttribute('data-fit-id', id);
      expect(preview).toHaveAttribute('data-fit-curve-kind', curveKind);
      expect(preview.querySelector('.fit-chart__curve')).not.toBeNull();
      expect(within(fitDialog).queryByText('当前拟合曲线暂不支持该分布')).not.toBeInTheDocument();
    }

    await user.click(within(fitDialog).getByRole('button', { name: /采用排名第一/ }));
    const assumptionDialog = screen.getByRole('dialog', { name: '定义假设' });
    expect(within(assumptionDialog).getByRole('spinbutton', { name: /发生率/ })).toHaveValue(2);
    expect(within(assumptionDialog).getByText('概率质量预览')).toBeInTheDocument();
    await user.click(within(assumptionDialog).getByRole('button', { name: '应用' }));
    expect(screen.getByRole('status')).toHaveTextContent('C9 已保存为假设，将在下一次计算中生效。');
  });

  it('非法直方图分箱数会阻断开始拟合并显示中文诊断', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /拟合/ }));
    const fitDialog = screen.getByRole('dialog', { name: '分布拟合' });
    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    const binCount = within(fitDialog).getByRole('spinbutton', { name: '直方图分箱数' });
    await user.clear(binCount);
    await user.type(binCount, '4');
    expect(within(fitDialog).getByText('请输入 5 到 50 之间的整数。')).toBeInTheDocument();
    expect(within(fitDialog).getByRole('button', { name: /开始拟合/ })).toBeDisabled();
  });

  it('校验三角分布参数关系', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /三角分布/ }));
    await user.click(within(gallery).getByRole('button', { name: '继续' }));

    const dialog = screen.getByRole('dialog', { name: '定义假设' });
    const likely = within(dialog).getByRole('spinbutton', { name: /最可能值/ });
    await user.clear(likely);
    await user.type(likely, '2');
    expect(within(dialog).getByText('最可能值必须位于最小值与最大值之间。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeDisabled();
  });

  it('批量拟合按列隔离标题和样本，可切换到不可拟合列查看诊断', async () => {
    const user = userEvent.setup();
    render(<App />);
    const bytes = exportStandardXlsx({
      title: '批量拟合工作簿',
      sheets: ['数据'],
      activeSheet: '数据',
      sheetCells: {
        数据: {
          A1: { value: '有效序列' }, B1: { value: '不足序列' },
          A2: { value: 10 }, B2: { value: 1 },
          A3: { value: 11 }, B3: { value: 2 },
          A4: { value: 13 },
          A5: { value: 16 },
        },
      },
    });
    const file = new File([new Uint8Array(bytes)], '批量拟合工作簿.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    expect(await screen.findByRole('grid', { name: '批量拟合工作簿 数据' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '分布拟合' }));
    await user.click(within(tools).getByRole('button', { name: '开始拟合' }));

    const dialog = screen.getByRole('dialog', { name: '分布拟合' });
    const range = within(dialog).getByRole('textbox', { name: /工作表数据区域/ });
    await user.clear(range);
    await user.type(range, '数据!A1:B5');
    await user.click(within(dialog).getByRole('checkbox', { name: '数据区域包含标题' }));
    expect(within(dialog).getByRole('combobox', { name: '数据排列' })).toHaveValue('列');
    expect(within(dialog).getByText('已识别 2 个独立序列')).toBeInTheDocument();
    expect(within(dialog).getByText(/有效序列 · 4 个有限数值/)).toBeInTheDocument();
    expect(within(dialog).getByText(/不足序列 · 2 个有限数值/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /下一步/ }));
    await user.click(within(dialog).getByRole('button', { name: /下一步/ }));
    await user.click(within(dialog).getByRole('button', { name: '开始拟合' }));
    expect(await screen.findByRole('status')).toHaveTextContent('已完成 2 个独立序列的统计拟合，其中 1 个序列产生候选结果。');
    const series = within(dialog).getByRole('combobox', { name: '拟合序列' });
    expect(series).toHaveValue('fit-column-A');
    expect(series).toHaveDisplayValue(/有效序列 · 4 个有限数值/);
    expect(within(dialog).getByRole('button', { name: '采用排名第一' })).toBeEnabled();

    await user.selectOptions(series, 'fit-column-B');
    expect(within(dialog).getByText('当前序列不可拟合')).toBeInTheDocument();
    expect(within(dialog).getAllByText('分布拟合至少需要 3 个有限数值。').length).toBeGreaterThan(0);
    expect(within(dialog).getByRole('button', { name: '采用排名第一' })).toBeDisabled();
  }, 15_000);
});

describe('决策表', () => {
  it('从更多工具进入并执行当前工作簿的真实组合计算', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const toolsDialog = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(toolsDialog).getByRole('button', { name: '决策表' }));
    await user.click(within(toolsDialog).getByRole('button', { name: '配置决策表' }));

    const tableDialog = screen.getByRole('dialog', { name: '决策表' });
    expect(within(tableDialog).getByText('配置决策变量范围')).toBeInTheDocument();
    const execute = within(tableDialog).getByRole('button', { name: '执行决策表' });
    expect(execute).toBeEnabled();
    await user.click(execute);

    expect(await within(tableDialog).findByText(/已完成 3 组组合/)).toBeInTheDocument();
    expect(within(tableDialog).getByText('真实计算结果')).toBeInTheDocument();
    expect(within(tableDialog).getAllByText('目标预测').length).toBeGreaterThan(0);
  });

  it('无效步长时禁止执行', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const toolsDialog = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(toolsDialog).getByRole('button', { name: '决策表' }));
    await user.click(within(toolsDialog).getByRole('button', { name: '配置决策表' }));
    const tableDialog = screen.getByRole('dialog', { name: '决策表' });
    const step = within(tableDialog).getByRole('spinbutton', { name: /步长 · 变更控制覆盖率/ });
    await user.clear(step);
    await user.type(step, '0');
    expect(within(tableDialog).getByText('步长必须大于 0。')).toBeInTheDocument();
    expect(within(tableDialog).getByRole('button', { name: '执行决策表' })).toBeDisabled();
  });
});

describe('优化求解', () => {
  it('执行当前工作簿的真实离散搜索并显示最优组合', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    expect(within(dialog).getByText('真实确定性计算可用')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));
    expect(await within(dialog).findByRole('heading', { name: '当前最佳可行候选' })).toBeInTheDocument();
    expect(within(dialog).getByText(/次评估/)).toBeInTheDocument();
    expect(within(dialog).getByText('可行评估')).toBeInTheDocument();
  });

  it('优化范围步长无效时禁止运行', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(dialog).getByRole('tab', { name: /决策变量/ }));
    const step = within(dialog).getByRole('spinbutton', { name: /优化步长 · 变更控制覆盖率/ });
    await user.clear(step);
    await user.type(step, '0');
    expect(within(dialog).getByText('步长必须大于 0；留空表示连续范围。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '运行优化' })).toBeDisabled();
  });
});

describe('时间序列预测', () => {
  it('单序列可绑定工作簿期间标签并在结果谱系中保留', async () => {
    const user = userEvent.setup();
    render(<App />);
    const cells: Record<string, { value: string | number }> = {};
    ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06'].forEach((label, index) => {
      cells[`A${index + 2}`] = { value: label };
      cells[`B${index + 2}`] = { value: 100 + index * 5 };
    });
    const bytes = exportStandardXlsx({ title: '期间标签工作簿', sheets: ['数据'], activeSheet: '数据', sheetCells: { 数据: cells } });
    const file = new File([new Uint8Array(bytes)], '期间标签工作簿.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    await screen.findByRole('grid', { name: '期间标签工作簿 数据' });
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    await user.clear(within(dialog).getByRole('textbox', { name: /历史数据区域/ }));
    await user.type(within(dialog).getByRole('textbox', { name: /历史数据区域/ }), '数据!B2:B7');
    const labels = within(dialog).getByRole('textbox', { name: /期间标签区域/ });
    await user.type(labels, '数据!A2:A7');
    expect(within(dialog).getByText(/已识别 6 个标签/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
    // Match the result heading specifically; the dialog title also contains
    // "预测" and would make the broader role query ambiguous.
    expect(await within(dialog).findByRole('heading', { name: 'Holt 双指数' })).toBeInTheDocument();
  });

  it('读取当前工作表区域并生成真实区间预测', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    expect(within(dialog).getByText('真实计算能力可用')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const historyRange = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
    await user.clear(historyRange);
    await user.type(historyRange, '需求影响模型!C5:C8');
    const start = within(dialog).getByRole('button', { name: /开始预测/ });
    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
    expect(await within(dialog).findByText('预测结果')).toBeInTheDocument();
    expect(within(dialog).getByText('MAE')).toBeInTheDocument();
    expect(within(dialog).getByText('RMSE')).toBeInTheDocument();
    expect(within(dialog).getByText(/未来周期/)).toBeInTheDocument();
    const lineage = within(dialog).getByLabelText('预测运行谱系');
    expect(lineage).toHaveAttribute('data-run-id', expect.stringMatching(/^predictor-/));
    expect(lineage).toHaveAttribute('data-model-hash', expect.stringMatching(/^fnv1a64:/));
  });

  it('单序列区域含缺失值时阻断预测且不压缩观测序列', async () => {
    const user = userEvent.setup();
    render(<App />);
    const bytes = exportStandardXlsx({
      title: '不完整时间序列工作簿',
      sheets: ['数据'],
      activeSheet: '数据',
      sheetCells: { 数据: { A1: { value: 10 }, A2: { value: 12 }, A4: { value: 16 }, A5: { value: 18 } } },
    });
    const file = new File([new Uint8Array(bytes)], '不完整时间序列工作簿.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    await screen.findByRole('grid', { name: '不完整时间序列工作簿 数据' });
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
    await user.clear(range);
    await user.type(range, '数据!A1:A5');
    expect(within(dialog).getByText('历史数据区域包含空值、文本或非有限值；系统不会静默填补或压缩观测序列。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
  });

  it('基于完整矩形区域执行多元线性回归并展示可核验统计量', async () => {
    const user = userEvent.setup();
    render(<App />);
    const cells: Record<string, { value: string | number }> = {
      A1: { value: '期间' }, B1: { value: '销量' }, C1: { value: '价格' }, D1: { value: '投放' },
    };
    for (let index = 1; index <= 12; index += 1) {
      cells[`A${index + 1}`] = { value: index };
      const price = 10 + index * index;
      const spend = 20 + (index % 3) * 7 + index;
      cells[`C${index + 1}`] = { value: price };
      cells[`D${index + 1}`] = { value: spend };
      cells[`B${index + 1}`] = { value: 50 + 3 * price + 2 * spend };
    }
    const bytes = exportStandardXlsx({
      title: '多元回归工作簿',
      sheets: ['回归数据'],
      activeSheet: '回归数据',
      sheetCells: { 回归数据: cells },
    });
    const file = new File([new Uint8Array(bytes)], '多元回归工作簿.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    expect(await screen.findByRole('grid', { name: '多元回归工作簿 回归数据' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('button', { name: '多元回归' }));
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const range = within(dialog).getByRole('textbox', { name: /含标题的多变量区域/ });
    await user.clear(range);
    await user.type(range, '回归数据!A1:D13');
    expect(within(dialog).getByRole('combobox', { name: '期间列' })).toHaveValue('A');
    expect(within(dialog).getByRole('combobox', { name: '因变量' })).toHaveValue('B');
    expect(within(dialog).getByRole('checkbox', { name: /C · 价格/ })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: /D · 投放/ })).toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
    expect(await within(dialog).findByRole('heading', { name: '多元线性回归' })).toBeInTheDocument();
    expect(within(dialog).getByText('R²')).toBeInTheDocument();
    expect(within(dialog).getByText('调整 R²')).toBeInTheDocument();
    expect(within(dialog).getByText('变量')).toBeInTheDocument();
    expect(within(dialog).getByText('系数')).toBeInTheDocument();
    expect(within(dialog).getByText('t 统计量')).toBeInTheDocument();
  });

  it('多元回归区域含空值时显示中文诊断并禁止开始预测', async () => {
    const user = userEvent.setup();
    render(<App />);
    const bytes = exportStandardXlsx({
      title: '不完整回归工作簿',
      sheets: ['回归数据'],
      activeSheet: '回归数据',
      sheetCells: {
        回归数据: {
          A1: { value: '期间' }, B1: { value: '销量' }, C1: { value: '价格' },
          A2: { value: 1 }, B2: { value: 101 }, C2: { value: 10 },
          A3: { value: 2 }, B3: { value: 105 },
          A4: { value: 3 }, B4: { value: 109 }, C4: { value: 14 },
        },
      },
    });
    const file = new File([new Uint8Array(bytes)], '不完整回归工作簿.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    expect(await screen.findByRole('grid', { name: '不完整回归工作簿 回归数据' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('button', { name: '多元回归' }));
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const range = within(dialog).getByRole('textbox', { name: /含标题的多变量区域/ });
    await user.clear(range);
    await user.type(range, '回归数据!A1:C4');

    expect(within(dialog).getByText('多元回归区域不能包含空值、文本数据或非有限数值。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
  });

  it('Shampoo Sales 自主基线的 ARIMA 阶数可选择并在真实运行结果中回显', async () => {
    const user = userEvent.setup();
    render(<App />);
    const innovations = [0.4, -0.2, 0.3, 0.1, -0.1, 0.2, -0.3, 0.15, 0.05, -0.12, 0.08, -0.04, 0.1, -0.06, 0.03, -0.02, 0.04, -0.03, 0.02, -0.01, 0.02, -0.01, 0.01, -0.01, 0.01, -0.01, 0.01, -0.01, 0.01, -0.01];
    const differences: number[] = [];
    const values = [100];
    for (let index = 0; index < innovations.length; index += 1) {
      differences.push(0.5 + 0.4 * (differences[index - 1] ?? 0) + 0.3 * (innovations[index - 1] ?? 0) - 0.2 * (innovations[index - 2] ?? 0) + innovations[index]);
      values.push(values[index] + differences[index]);
    }
    const baselineCells: Record<string, { value: string | number }> = { A1: { value: 'Week' }, B1: { value: 'Unit Sales' } };
    values.forEach((value, index) => {
      baselineCells[`A${index + 2}`] = { value: index + 1 };
      baselineCells[`B${index + 2}`] = { value };
    });
    const bytes = exportStandardXlsx({
      title: 'Shampoo Sales 自主基线',
      sheets: ['Model'],
      activeSheet: 'Model',
      sheetCells: { Model: baselineCells },
    });
    const file = new File([new Uint8Array(bytes)], 'Shampoo Sales 自主基线.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    expect(await screen.findByRole('grid', { name: 'Shampoo Sales 自主基线 Model' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
    await user.clear(range);
    await user.type(range, 'Model!B2:B32');
    expect(within(dialog).getByText(/已识别 31 个数值/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'arima');
    const order = within(dialog).getByRole('combobox', { name: 'ARIMA 阶数' });
    expect(within(order).getAllByRole('option')).toHaveLength(18);
    expect(within(order).getByRole('option', { name: 'ARIMA(1,0,0)' })).toBeInTheDocument();
    expect(within(order).getByRole('option', { name: 'ARIMA(2,0,0)' })).toBeInTheDocument();
    expect(within(order).getByRole('option', { name: 'ARIMA(0,1,1)' })).toBeInTheDocument();
    expect(within(order).getByRole('option', { name: 'ARIMA(1,1,2)' })).toBeInTheDocument();
    await user.selectOptions(order, '1,1,2');
    expect(within(dialog).getByText('当前自主实现支持非季节性 ARIMA(1,0,0)、ARIMA(2,0,0)、ARIMA(0,1,1) 和 ARIMA(1,1,2)，使用条件最小二乘拟合并按多步误差累积生成预测区间。')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
    expect(await within(dialog).findByRole('heading', { name: 'ARIMA(1,1,2)' })).toBeInTheDocument();
    expect(within(dialog).getByText('预测结果来自当前工作簿历史数据和自主时间序列算法。')).toBeInTheDocument();
  });

  it('季节 ARIMA 显示受支持规格并在样本不足时阻断真实预测', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'seasonal-arima');
    expect(within(dialog).getByText(/支持季节 ARIMA\(1,0,0\)\(1,0,0\)\[s\]、季节差分 SARIMA\(1,0,0\)\(1,1,0\)\[s\] 和一阶季节移动平均 SARIMA\(1,0,0\)\(1,D,1\)\[s\]/)).toBeInTheDocument();
    const season = within(dialog).getByRole('spinbutton', { name: /季节周期/ });
    await user.clear(season);
    await user.type(season, '100');
    expect(within(dialog).getByText('季节周期必须至少为 2 且不超过样本数的一半。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
  });

  it('季节 ARIMA 将所选周期传入真实内核并生成带谱系的预测结果', async () => {
    const user = userEvent.setup();
    render(<App />);
    const values = Array.from({ length: 24 }, (_, index) => 100 + (index % 4) * 12 + Math.floor(index / 4) * 3);
    const cells: Record<string, { value: number }> = {};
    values.forEach((value, index) => { cells[`C${index + 2}`] = { value }; });
    const bytes = exportStandardXlsx({ title: '季节预测输入', sheets: ['Model'], activeSheet: 'Model', sheetCells: { Model: cells } });
    const file = new File([new Uint8Array(bytes)], '季节预测输入.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    await screen.findByRole('grid', { name: '季节预测输入 Model' });
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
    await user.clear(range);
    await user.type(range, 'Model!C2:C25');
    await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'seasonal-arima');
    const season = within(dialog).getByRole('spinbutton', { name: /季节周期/ });
    await user.clear(season);
    await user.type(season, '4');
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
    expect(await within(dialog).findByRole('heading', { name: '季节 ARIMA' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('预测运行谱系')).toHaveAttribute('data-run-id', expect.stringMatching(/^predictor-/));
  });

  it('季节移动平均默认关闭，选择 Q=1 后执行真实季节 ARIMA 并保留谱系', async () => {
    const user = userEvent.setup();
    render(<App />);
    const values = Array.from({ length: 24 }, (_, index) => 120 + (index % 4) * 15 + Math.floor(index / 4) * 4 + (index % 3 - 1));
    const cells: Record<string, { value: number }> = {};
    values.forEach((value, index) => { cells[`D${index + 2}`] = { value }; });
    const bytes = exportStandardXlsx({ title: '季节 MA 输入', sheets: ['Model'], activeSheet: 'Model', sheetCells: { Model: cells } });
    const file = new File([new Uint8Array(bytes)], '季节 MA 输入.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    await screen.findByRole('grid', { name: '季节 MA 输入 Model' });
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
    const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
    await user.clear(range);
    await user.type(range, 'Model!D2:D25');
    await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'seasonal-arima');
    const seasonalMovingAverage = within(dialog).getByRole('combobox', { name: '季节移动平均' });
    expect(seasonalMovingAverage).toHaveValue('0');
    await user.selectOptions(seasonalMovingAverage, '1');
    expect(seasonalMovingAverage).toHaveValue('1');
    const season = within(dialog).getByRole('spinbutton', { name: /季节周期/ });
    await user.clear(season);
    await user.type(season, '4');
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
    expect(await within(dialog).findByRole('heading', { name: '季节 ARIMA' })).toBeInTheDocument();
    expect(within(dialog).getByText('预测结果来自当前工作簿历史数据和自主时间序列算法。')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('预测运行谱系')).toHaveAttribute('data-run-id', expect.stringMatching(/^predictor-/));
    expect(within(dialog).getByLabelText('预测运行谱系')).toHaveAttribute('data-model-hash', expect.stringMatching(/^fnv1a64:/));
  });

  it('季节差分选项传入真实内核，并在差分后样本不足时显示中文诊断', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'seasonal-arima');
    expect(within(dialog).getByRole('combobox', { name: '季节移动平均' })).toHaveValue('0');
    const difference = within(dialog).getByRole('combobox', { name: '季节差分' });
    expect(difference).toHaveValue('0');
    await user.selectOptions(difference, '1');
    const season = within(dialog).getByRole('spinbutton', { name: /季节周期/ });
    await user.clear(season);
    await user.type(season, '6');
    expect(within(dialog).getByText('季节差分后样本至少包含两个完整季节，且季节周期必须至少为 2。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
  });
});

describe('Oracle Shampoo Predictor 基线证据', () => {
  it('保留公开输入合同与 ARIMA(1,1,2) 方法事实，不伪造数值黄金结果', () => {
    expect(existsSync(shampooEvidencePath)).toBe(true);
    const evidence = JSON.parse(readFileSync(shampooEvidencePath, 'utf8')) as {
      examples?: { shampooSales?: {
        source?: { fileName?: string; policy?: { sourceReadOnly?: boolean; privatePayloadRead?: boolean; macrosExecuted?: boolean } };
        visibleInputContracts?: { sales?: { range?: string; rows?: number; cadence?: string } };
        oraclePublicGuideContract?: { verifiedBestMethod?: string; horizon?: number; status?: string };
        productBaseline?: { auto?: { forecasts?: unknown[]; metrics?: { rmse?: number } } };
      } };
    };
    const shampoo = evidence.examples?.shampooSales;
    expect(shampoo?.source?.fileName).toBe('Shampoo Sales.xlsx');
    expect(shampoo?.source?.policy).toMatchObject({ sourceReadOnly: true, privatePayloadRead: false, macrosExecuted: false });
    expect(shampoo?.visibleInputContracts?.sales).toMatchObject({ range: 'Model!B3:C42', rows: 39, cadence: 'week' });
    expect(shampoo?.oraclePublicGuideContract).toMatchObject({ verifiedBestMethod: 'ARIMA(1,1,2)', horizon: 14, status: '公开文档事实，不是数值黄金输出' });
    expect(shampoo?.productBaseline?.auto?.forecasts?.length).toBe(12);
    expect(shampoo?.productBaseline?.auto?.metrics?.rmse).toEqual(expect.any(Number));
  });

  it('保留 Bakery 公开周销量上的受限季节 ARIMA 自主基线，不将其标为 Oracle 黄金结果', () => {
    const evidence = JSON.parse(readFileSync(shampooEvidencePath, 'utf8')) as {
      status?: string;
      scope?: { productResultsAreOracleGoldenResults?: boolean };
      examples?: { bakery?: { productBaseline?: {
        weeklySeasonalArimaBaseline?: Array<{ result?: { selectedMethod?: string; seasonalArimaOrder?: { seasonLength?: number; seasonalQ?: number }; forecasts?: unknown[] } }>;
        weeklySeasonalArimaQ1Baseline?: Array<{ methodContract?: string; result?: { selectedMethod?: string; seasonalArimaOrder?: { seasonLength?: number; seasonalQ?: number }; confidenceLevel?: number; forecasts?: unknown[] } }>;
      } } };
    };
    const baseline = evidence.examples?.bakery?.productBaseline?.weeklySeasonalArimaBaseline;
    const q1Baseline = evidence.examples?.bakery?.productBaseline?.weeklySeasonalArimaQ1Baseline;
    expect(evidence.status).toBe('partial-not-oracle-parity');
    expect(evidence.scope?.productResultsAreOracleGoldenResults).toBe(false);
    expect(baseline).toHaveLength(3);
    baseline?.forEach((series) => {
      expect(series.result?.selectedMethod).toBe('seasonal-arima');
      expect(series.result?.seasonalArimaOrder).toMatchObject({ p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 52 });
      expect(series.result?.forecasts).toHaveLength(8);
    });
    expect(q1Baseline).toHaveLength(3);
    q1Baseline?.forEach((series) => {
      expect(series.methodContract).toContain('不是 Oracle 黄金输出');
      expect(series.result?.selectedMethod).toBe('seasonal-arima');
      expect(series.result?.seasonalArimaOrder).toMatchObject({ p: 1, d: 0, q: 0, seasonalP: 1, seasonalD: 0, seasonalQ: 1, seasonLength: 52 });
      expect(series.result?.confidenceLevel).toBe(0.95);
      expect(series.result?.forecasts).toHaveLength(8);
    });
  });

  it('保留 Bakery 自动比较实际选阶的自主谱系字段', () => {
    const evidence = JSON.parse(readFileSync(shampooEvidencePath, 'utf8')) as {
      examples?: { bakery?: { productBaseline?: {
        weeklyForecasts?: Array<{ result?: { selectedMethod?: string; arimaOrder?: { p?: number; d?: number; q?: number } | null; forecasts?: unknown[] } }>;
      } } };
    };
    const forecasts = evidence.examples?.bakery?.productBaseline?.weeklyForecasts;
    expect(forecasts).toHaveLength(3);
    forecasts?.forEach((series) => {
      expect(series.result?.forecasts).toHaveLength(8);
      if (series.result?.selectedMethod === 'arima') {
        expect(series.result.arimaOrder).toMatchObject({ p: expect.any(Number), d: expect.any(Number), q: expect.any(Number) });
      }
    });
  });
});

describe('多条件情景分析', () => {
  it('基于真实运行新增 AND 条件、校验区间并保留至少一条条件', async () => {
    const user = await openModel();
    await checkLocalExecution(user);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await closeDialog(user);

    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const toolsDialog = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(toolsDialog).getByRole('button', { name: '情景分析' }));
    await user.click(within(toolsDialog).getByRole('button', { name: '配置情景' }));

    const dialog = screen.getByRole('dialog', { name: '情景分析' });
    expect(within(dialog).getByRole('heading', { name: '全部条件同时满足' })).toBeInTheDocument();
    expect(within(dialog).getAllByLabelText(/情景条件/)).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: '新增条件' }));
    expect(within(dialog).getAllByLabelText(/情景条件/)).toHaveLength(2);

    const second = within(dialog).getByLabelText('情景条件 2');
    await user.selectOptions(within(second).getByRole('combobox', { name: '比较条件' }), 'between');
    const lower = within(second).getByRole('spinbutton', { name: '下限' });
    const upper = within(second).getByRole('spinbutton', { name: '上限' });
    await user.clear(lower);
    await user.type(lower, '10');
    await user.clear(upper);
    await user.type(upper, '5');
    expect(within(second).getByText('上限不能小于下限。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '执行分析' })).toBeDisabled();

    await user.clear(lower);
    await user.type(lower, '-1');
    await user.clear(upper);
    await user.type(upper, '1');
    expect(within(dialog).getByRole('button', { name: '执行分析' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));
    expect(await within(dialog).findByText('2 个（AND）')).toBeInTheDocument();
    expect(within(dialog).getByText(/匹配数以已完成试验为分母计算；统计量仅来自/)).toBeInTheDocument();

    await user.click(within(second).getByRole('button', { name: '删除' }));
    expect(within(dialog).getAllByLabelText(/情景条件/)).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: '删除' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '执行分析' })).toBeEnabled();
  }, 15_000);

  it('零匹配时显示匹配/已完成分母和中文诊断，不伪造统计或成功状态', async () => {
    const user = await openModel();
    await checkLocalExecution(user);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await closeDialog(user);

    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const toolsDialog = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(toolsDialog).getByRole('button', { name: '情景分析' }));
    await user.click(within(toolsDialog).getByRole('button', { name: '配置情景' }));

    const dialog = screen.getByRole('dialog', { name: '情景分析' });
    const first = within(dialog).getByLabelText('情景条件 1');
    await user.selectOptions(within(first).getByRole('combobox', { name: '比较条件' }), 'greater-than');
    const threshold = within(first).getByRole('spinbutton', { name: '阈值' });
    await user.clear(threshold);
    await user.type(threshold, '1000000000');
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));

    expect(await within(dialog).findByRole('heading', { name: '没有匹配试验' })).toBeInTheDocument();
    expect(within(dialog).getByText('匹配 / 已完成')).toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveTextContent('不提供均值、百分位数或成功结果');
    expect(within(dialog).queryByText('目标均值')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('第 90 百分位')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/统计量仅来自/)).not.toBeInTheDocument();
  }, 15_000);
});

describe('模型配置和导航', () => {
  it('公式栏编辑后按依赖链重新计算单元格', async () => {
    const user = await openModel();
    const setCell = async (address: string, contents: string) => {
      const addressBox = screen.getByRole('textbox', { name: '单元格地址' });
      await user.clear(addressBox);
      await user.type(addressBox, `${address}{Enter}`);
      const formulaBox = screen.getByRole('textbox', { name: '公式栏' });
      await user.clear(formulaBox);
      await user.type(formulaBox, contents);
      await user.click(screen.getByRole('button', { name: '应用公式栏内容' }));
    };

    await setCell('D20', '=C5+C6');
    expect(document.querySelector('[data-address="D20"]')).toHaveTextContent('12.16');

    await setCell('E20', '=D20*100');
    expect(document.querySelector('[data-address="E20"]')).toHaveTextContent('1,216');

    await setCell('C5', '0.1');
    expect(document.querySelector('[data-address="D20"]')).toHaveTextContent('12.1');
    expect(document.querySelector('[data-address="E20"]')).toHaveTextContent('1,210');
    expect(screen.getByRole('status')).toHaveTextContent('C5 已更新并完成依赖重算');
  }, 15_000);

  it('显示无效相关系数并禁用保存', async () => {
    const user = await openModel();
    await user.click(screen.getByRole('button', { name: /相关性/ }));
    const dialog = screen.getByRole('dialog', { name: '定义相关性' });
    await user.click(within(dialog).getByRole('button', { name: /添加假设/ }));
    const picker = within(dialog).getByRole('dialog', { name: '选择假设' });
    await user.click(within(picker).getByRole('button', { name: /确定/ }));
    const coefficient = within(dialog).getByRole('textbox', { name: '需求变更率 和 单项变更工作量 的相关系数' });
    await user.clear(coefficient);
    await user.type(coefficient, '1.2');

    expect(within(dialog).getByText('系数必须介于 -1.0 与 1.0。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeDisabled();
  });

  it('重命名模型对象后导航器和导出状态使用统一项目定义', async () => {
    const user = await openModel();
    const originalPrompt = window.prompt;
    window.prompt = () => '需求变更率修订';

    await user.click(screen.getByRole('button', { name: '重命名 需求变更率' }));

    window.prompt = originalPrompt;
    expect(screen.getByRole('button', { name: /需求变更率修订C5/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /需求变更率C5/ })).not.toBeInTheDocument();
  });

  it('导入开放模型后恢复已保存的相关系数', async () => {
    const user = userEvent.setup();
    render(<App />);
    const workbook = workbooks[0];
    const runtime = buildRuntimeModel(workbook, workbook.cells);
    const document = createOpenModelDocument(workbook, {
      sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
      objects: workbook.objects,
      assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
      correlations: [{ assumptionIds: ['gjb-rc-a1', 'gjb-rc-a2'], coefficient: 0.8 }],
    });
    const file = new File([JSON.stringify(document)], '相关模型.cbw.json', { type: 'application/json' });

    await user.upload(screen.getByLabelText('导入开放模型'), file);
    await user.click(screen.getByRole('button', { name: /相关性/ }));

    const dialog = screen.getByRole('dialog', { name: '定义相关性' });
    expect(within(dialog).getByRole('textbox', { name: '需求变更率 和 单项变更工作量 的相关系数' })).toHaveValue('0.800');
  });

  it('浏览器后退优先关闭当前窗口', async () => {
    await openModel();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    expect(screen.getByRole('dialog', { name: '运行偏好' })).toBeInTheDocument();

    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.queryByRole('dialog', { name: '运行偏好' })).not.toBeInTheDocument();
    expect(screen.getByRole('grid', { name: 'GJB 5000B 需求变更影响评估 需求影响模型' })).toBeInTheDocument();
  });
});
