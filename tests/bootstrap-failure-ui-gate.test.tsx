/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const injected = vi.hoisted(() => ({ mode: 'throw' as 'throw' | 'incomplete' | 'tampered' }));

vi.mock('../src/engine/bootstrap', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/bootstrap')>();
  const { buildHistogram, crystalBallPercentile, summarize } = await import('../src/engine/statistics');
  return {
    ...actual,
    runBootstrap: (...args: Parameters<typeof actual.runBootstrap>) => {
      if (injected.mode === 'throw') throw new Error('注入的 Bootstrap 运行失败');
      const result = actual.runBootstrap(...args);
      if (injected.mode === 'incomplete') {
        result.completedResamples -= 1;
        result.values.pop();
        return result;
      }
      result.values[0] += 0.25;
      result.statistics = summarize(result.values);
      result.histogram = buildHistogram(result.values, 18);
      result.bootstrapMean = result.statistics.mean;
      result.bias = result.bootstrapMean - result.observedStatistic;
      result.standardError = result.statistics.standardDeviation!;
      const sorted = [...result.values].sort((left, right) => left - right);
      const tail = (1 - result.configuration.confidenceLevel) / 2;
      result.confidenceInterval = {
        level: result.configuration.confidenceLevel,
        method: 'percentile',
        lower: crystalBallPercentile(sorted, tail),
        upper: crystalBallPercentile(sorted, 1 - tail),
      };
      return result;
    },
  };
});

import App from '../src/App';

afterEach(() => {
  injected.mode = 'throw';
  cleanup();
});

async function openRunnableBootstrap() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '自助法' }));
  return { user, tools };
}

function expectNoBootstrapOutput(tools: HTMLElement) {
  expect(within(tools).queryByTestId('bootstrap-result')).not.toBeInTheDocument();
  expect(within(tools).queryByRole('img', { name: 'Bootstrap 统计分布图' })).not.toBeInTheDocument();
  expect(tools.querySelector('svg.bootstrap-chart')).toBeNull();
  expect(within(tools).queryByText('观测统计量')).not.toBeInTheDocument();
  expect(within(tools).queryByText('百分位法置信区间')).not.toBeInTheDocument();
}

describe('Bootstrap 失败结果 UI 门禁', () => {
  it('运行失败时显示诊断但不渲染伪统计或 SVG', async () => {
    const { user, tools } = await openRunnableBootstrap();
    await user.click(within(tools).getByRole('button', { name: '运行自助法' }));

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('Bootstrap 结果不可用');
    expect(alert).toHaveTextContent('注入的 Bootstrap 运行失败');
    expect(within(tools).getByText('运行失败')).toBeInTheDocument();
    expectNoBootstrapOutput(tools);
  }, 15_000);

  it('取消或不完整载荷只显示中文诊断，不渲染成功图形、统计或置信区间', async () => {
    injected.mode = 'incomplete';
    const { user, tools } = await openRunnableBootstrap();
    await user.click(within(tools).getByRole('button', { name: '运行自助法' }));

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('Bootstrap 结果不可用');
    expect(alert).toHaveTextContent(/尚未完整成功/);
    expectNoBootstrapOutput(tools);
  }, 15_000);

  it('内部统计自洽但偏离固定种子真实重采样序列时整份 UI 结果 fail-closed', async () => {
    injected.mode = 'tampered';
    const { user, tools } = await openRunnableBootstrap();
    await user.click(within(tools).getByRole('button', { name: '运行自助法' }));

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('Bootstrap 结果不可用');
    expect(alert).toHaveTextContent(/固定种子|确定性重采样|重算结果/);
    expectNoBootstrapOutput(tools);
  }, 15_000);
});
