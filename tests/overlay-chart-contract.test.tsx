/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(() => cleanup());

const simulationCompletionTimeoutMs = 15_000;

async function waitForCompletedSimulation(control: HTMLElement) {
  await waitFor(() => {
    // Re-query on every poll because the status node may be replaced when the
    // worker publishes its completed result under full-suite contention.
    expect(within(control).getByRole('status')).toHaveTextContent('计算完成');
  }, { timeout: simulationCompletionTimeoutMs, interval: 50 });
}

async function openCompletedOverlay() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitForCompletedSimulation(control);
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '叠加' }));
  const selectors = within(chart).getByRole('group', { name: '选择多个预测' });
  const boxes = within(selectors).getAllByRole('checkbox');
  if (boxes.length < 2) throw new Error('测试模型至少需要两个预测序列。');
  if (!(boxes[0] as HTMLInputElement).checked) await user.click(boxes[0]!);
  if (!(boxes[1] as HTMLInputElement).checked) await user.click(boxes[1]!);
  return { chart, user };
}

describe('GFX-002 Overlay 共同域分布叠加合同', () => {
  it('两个完整 Forecast 选择后渲染每个序列的有限分布路径，不以试验数冒充折线点数', async () => {
    const { chart } = await openCompletedOverlay();
    const svg = chart.querySelector('svg.result-chart') as SVGSVGElement | null;
    expect(svg).not.toBeNull();
    if (!svg) return;
    expect(svg).toHaveAttribute('data-result-origin', 'simulation');
    expect(svg).toHaveAttribute('data-chart-contract', 'simulation-overlay');
    expect(svg).toHaveAttribute('data-result-version', '1.1.0');
    expect(svg).toHaveAttribute('data-run-id', expect.stringMatching(/^run-/));
    expect(svg).toHaveAttribute('data-model-hash', expect.stringMatching(/^fnv1a64:/));

    const paths = svg.querySelectorAll('path, polyline, rect');
    expect(paths.length).toBeGreaterThanOrEqual(2);
    for (const path of paths) {
      const data = path.getAttribute('d') ?? path.getAttribute('points') ?? '';
      expect(data.length).toBeGreaterThan(10);
      expect(data).not.toMatch(/NaN|Infinity/);
    }
    expect(svg.querySelectorAll('polyline.chart-line').length).toBeGreaterThanOrEqual(2);
    expect(within(chart).getAllByRole('checkbox')).toHaveLength(2);
    expect(svg.textContent).not.toMatch(/Oracle parity|Oracle 黄金/);
  }, 20_000);

  it('少于两个 Forecast 时阻断 Overlay，不渲染伪分布图', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitForCompletedSimulation(control);
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '叠加' }));
    const selectors = within(chart).getByRole('group', { name: '选择多个预测' });
    const boxes = within(selectors).getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    if ((boxes[1] as HTMLInputElement).checked) await user.click(boxes[1]!);
    expect(boxes.filter((box) => (box as HTMLInputElement).checked).length).toBeLessThan(2);
    expect(chart.querySelector('svg[data-chart-contract="simulation-overlay"]')).not.toBeInTheDocument();
  }, 20_000);
});
