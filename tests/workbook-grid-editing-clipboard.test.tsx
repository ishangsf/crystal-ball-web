/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import App from '../src/App';
import * as formulaEngine from '../src/model/formulaEngine';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Univer 工作表与应用状态合同', () => {
  it('单元格提交只触发一次依赖重算，并清除旧仿真结果', async () => {
    const user = userEvent.setup();
    const recalculate = vi.spyOn(formulaEngine, 'recalculateWorkbookCells');
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /单步/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('已暂停 / 单步'));
    await user.click(within(controlPanel).getByRole('button', { name: '关闭窗口' }));

    recalculate.mockClear();
    await user.click(screen.getByTestId('univer-grid-stub'));

    await waitFor(() => expect(recalculate).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('status')).toHaveTextContent('C5 已更新并完成依赖重算');

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    expect(within(chart).getByText('尚无计算结果')).toBeInTheDocument();
  }, 15_000);

  it('单元格提交会清除已有 Predictor 结果，重新打开时回到配置状态', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const predictor = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(predictor).getByRole('button', { name: '开始预测' }));
    await waitFor(() => expect(within(predictor).getByRole('tab', { name: /结果/ })).toHaveAttribute('aria-selected', 'true'));

    await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));
    await user.click(screen.getByTestId('univer-grid-stub'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('C5 已更新并完成依赖重算'));

    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const reopened = screen.getByRole('dialog', { name: '时间序列预测器' });
    expect(within(reopened).getByRole('heading', { name: '配置预测模型' })).toBeInTheDocument();
    expect(within(reopened).queryByRole('heading', { name: '尚未生成预测' })).not.toBeInTheDocument();
  }, 15_000);

  it('单元格提交会清除已有情景结果，并阻断旧仿真来源的情景入口', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));

    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trialInput = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trialInput);
    await user.type(trialInput, '4');
    await user.click(within(preferences).getByRole('button', { name: '确定' }));

    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const controlPanel = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(controlPanel).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(controlPanel).getByRole('button', { name: '关闭窗口' }));

    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const toolsDialog = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(toolsDialog).getByRole('button', { name: '情景分析' }));
    await user.click(within(toolsDialog).getByRole('button', { name: '配置情景' }));
    const scenario = screen.getByRole('dialog', { name: '情景分析' });
    await user.click(within(scenario).getByRole('button', { name: '执行分析' }));
    await waitFor(() => expect(within(scenario).getByText(/个（AND）/)).toBeInTheDocument());
    await user.click(within(scenario).getByRole('button', { name: '关闭' }));

    await user.click(screen.getByTestId('univer-grid-stub'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('C5 已更新并完成依赖重算'));

    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const reopenedTools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(reopenedTools).getByRole('button', { name: '情景分析' }));
    expect(within(reopenedTools).getByText('尚无计算结果')).toBeInTheDocument();
    expect(within(reopenedTools).queryByRole('button', { name: '配置情景' })).not.toBeInTheDocument();
  }, 20_000);
});
