/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function openDemo() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开演示' }));
  return user;
}

function closeDialog(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.getByRole('dialog');
  return user.click(within(dialog).getByRole('button', { name: '关闭窗口' }));
}

describe('水晶球网页版界面', () => {
  it('渲染欢迎示例选择器和带有明确演示提示的工作区', () => {
    render(<App />);

    expect(screen.getByRole('dialog', { name: '水晶球网页版' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /水晶球网页版/ })).toBeInTheDocument();
    expect(screen.getByText('定义')).toBeInTheDocument();
    expect(screen.getByText('运行')).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: '现金流分析 现金流模型' })).toBeInTheDocument();
    expect(screen.getByText('仅演示 · 不执行模拟算法')).toBeInTheDocument();
    expect(screen.getByText('非官方产品。未读取或复制安装包内容。')).toBeInTheDocument();
  });

  it('切换欢迎示例并打开临时演示会话', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /未来公寓/ }));
    const welcome = screen.getByRole('dialog', { name: '水晶球网页版' });
    expect(within(welcome).getByRole('heading', { name: '未来公寓.xlsx' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '打开演示' }));

    expect(screen.queryByRole('dialog', { name: '水晶球网页版' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '示例工作簿' })).toHaveValue('futura');
    expect(screen.getByText('未来公寓.xlsx')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('已打开 未来公寓.xlsx 的临时演示会话。');
  });
});

describe('水晶球命令入口', () => {
  it('从功能区打开分布库、运行偏好、优化求解和图表', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    expect(screen.getByRole('dialog', { name: '分布库' })).toBeInTheDocument();
    await closeDialog(user);

    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    expect(screen.getByRole('dialog', { name: '运行偏好' })).toBeInTheDocument();
    await closeDialog(user);

    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    expect(screen.getByRole('dialog', { name: '优化求解器' })).toBeInTheDocument();
    await closeDialog(user);

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    expect(screen.getByRole('dialog', { name: '图表' })).toBeInTheDocument();
    expect(screen.getByText('尚无演示结果')).toBeInTheDocument();
  });
});

describe('演示运行控制', () => {
  it('单步增加试验次数，重置清除结果但保留定义', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /单步/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    expect(controlPanel).toHaveTextContent('已暂停 / 单步');
    expect(controlPanel).toHaveTextContent('试验');
    expect(controlPanel).toHaveTextContent('1');
    expect(controlPanel).toHaveTextContent('演示结果 · 静态示例');

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(within(controlPanel).getByRole('button', { name: /重置/ }));

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('重置将清除演示试验'));
    expect(controlPanel).toHaveTextContent('就绪');
    expect(controlPanel).toHaveTextContent('试验');
    expect(controlPanel).toHaveTextContent('0');
    expect(screen.getByRole('button', { name: /收入增长率C5/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /营业利润率C6/ })).toBeInTheDocument();
  });
});

describe('分布拟合配置', () => {
  it('完成配置步骤并将静态排名第一的分布带回假设页面', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /拟合/ }));

    const fitDialog = screen.getByRole('dialog', { name: '分布拟合' });
    expect(within(fitDialog).getByRole('textbox', { name: /工作表数据区域/ })).toHaveValue('现金流模型!C5:C24');
    expect(within(fitDialog).getByText(/20 个数值/)).toBeInTheDocument();

    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    expect(within(fitDialog).getByRole('heading', { name: '选择候选分布' })).toBeInTheDocument();
    expect(within(fitDialog).getAllByRole('checkbox', { name: /正态分布/ })[0]).toBeChecked();

    await user.click(within(fitDialog).getByRole('button', { name: /下一步/ }));
    expect(within(fitDialog).getByRole('combobox', { name: '排序检验' })).toHaveValue('安德森-达令');
    await user.click(within(fitDialog).getByRole('button', { name: /生成静态预览/ }));

    expect(within(fitDialog).getByRole('heading', { name: '拟合结果预览' })).toBeInTheDocument();
    expect(within(fitDialog).getByText('演示概率值')).toBeInTheDocument();
    await user.click(within(fitDialog).getByRole('button', { name: /采用排名第一/ }));

    const assumptionDialog = screen.getByRole('dialog', { name: '定义假设' });
    expect(within(assumptionDialog).getByRole('heading', { name: '正态分布' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('已将正态分布带入假设配置');
  });
});

describe('配置校验', () => {
  it('显示无效的决策变量范围并禁用应用和确定', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /定义决策变量/ }));
    const dialog = screen.getByRole('dialog', { name: '定义决策变量' });
    const lower = within(dialog).getByRole('spinbutton', { name: '下限' });
    await user.clear(lower);
    await user.type(lower, '200');

    expect(within(dialog).getByText('下界不能大于上界。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '应用' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeDisabled();
  });

  it('显示超出范围的相关系数并禁用保存', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /相关性/ }));
    const dialog = screen.getByRole('dialog', { name: '定义相关性' });
    const coefficient = within(dialog).getByRole('textbox', { name: '收入增长率 和 营业利润率 的相关系数' });
    await user.clear(coefficient);
    await user.type(coefficient, '1.2');

    expect(within(dialog).getByText('系数必须介于 -1.0 与 1.0。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '应用' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeDisabled();
  });

  it('按所选分布显示完整参数并校验参数关系', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /三角分布/ }));
    await user.click(within(gallery).getByRole('button', { name: '继续' }));

    const dialog = screen.getByRole('dialog', { name: '定义假设' });
    expect(within(dialog).getByRole('spinbutton', { name: /最小值/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('spinbutton', { name: /最可能值/ })).toBeInTheDocument();
    expect(within(dialog).getByRole('spinbutton', { name: /最大值/ })).toBeInTheDocument();

    const likely = within(dialog).getByRole('spinbutton', { name: /最可能值/ });
    await user.clear(likely);
    await user.type(likely, '2');
    expect(within(dialog).getByText('最可能值必须位于最小值与最大值之间。')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '确定' })).toBeDisabled();
  });

  it('切换预测偏好页签后保留受控配置', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /企业价值C13/ }));
    await user.click(screen.getByRole('button', { name: /定义预测/ }));
    const dialog = screen.getByRole('dialog', { name: '定义预测' });
    await user.click(within(dialog).getByRole('tab', { name: '精度' }));
    await user.click(within(dialog).getByRole('checkbox', { name: /启用精度控制/ }));
    const precision = within(dialog).getByRole('spinbutton', { name: '精度' });
    await user.clear(precision);
    await user.type(precision, '0.08');
    await user.click(within(dialog).getByRole('tab', { name: '窗口' }));
    await user.click(within(dialog).getByRole('tab', { name: '精度' }));

    expect(within(dialog).getByRole('checkbox', { name: /启用精度控制/ })).toBeChecked();
    expect(within(dialog).getByRole('spinbutton', { name: '精度' })).toHaveValue(0.08);
  });
});

describe('图表配置与导航', () => {
  it('为散点图提供横轴和纵轴变量配置', async () => {
    const user = await openDemo();

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    await user.click(screen.getByRole('button', { name: /加载快照/ }));
    const dialog = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(dialog).getByRole('button', { name: '散点' }));

    expect(within(dialog).getByRole('combobox', { name: '横轴变量' })).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: '纵轴变量' })).toBeInTheDocument();
  });

  it('浏览器后退优先关闭当前窗口', async () => {
    await openDemo();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    expect(screen.getByRole('dialog', { name: '运行偏好' })).toBeInTheDocument();

    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    expect(screen.queryByRole('dialog', { name: '运行偏好' })).not.toBeInTheDocument();
    expect(screen.getByRole('grid', { name: '现金流分析 现金流模型' })).toBeInTheDocument();
  });
});
