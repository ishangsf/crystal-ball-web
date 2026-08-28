/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const injected = vi.hoisted(() => ({ mode: 'throw' as 'throw' | 'incomplete' | 'legacy' | 'tampered' | 'budget' }));

vi.mock('../src/engine/twoDimensional', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/twoDimensional')>();
  return {
    ...actual,
    runTwoDimensionalSimulation: (...args: Parameters<typeof actual.runTwoDimensionalSimulation>) => {
      if (injected.mode === 'throw') throw new Error('注入的二维仿真 evaluator 失败');
      const result = injected.mode === 'budget'
        ? actual.runTwoDimensionalSimulation(args[0], { ...args[1], outerTrials: 101, innerTrials: 600 })
        : actual.runTwoDimensionalSimulation(...args);
      if (injected.mode === 'incomplete') return { ...result, completedInnerTrials: result.completedInnerTrials - 1, completedTrials: result.completedTrials - 1 };
      if (injected.mode === 'legacy') {
        const legacy = structuredClone(result);
        delete legacy.perOuter;
        return legacy;
      }
      if (injected.mode === 'tampered') {
        const tampered = structuredClone(result);
        tampered.perOuter![0]!.forecasts['gjb-rc-f1']!.trialIndexes[0] = 1;
        return tampered;
      }
      return result;
    },
  };
});

import App from '../src/App';

afterEach(() => {
  injected.mode = 'throw';
  cleanup();
});

async function openConfiguredTool() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '二维仿真' }));
  const grouping = within(tools).getByRole('group', { name: '假设分组' });
  await user.click(within(grouping).getAllByRole('radio', { name: '内层' })[1]!);
  return { user, tools };
}

function expectNoSuccessfulOutput(tools: HTMLElement) {
  expect(within(tools).queryByRole('img', { name: /分布图/ })).not.toBeInTheDocument();
  expect(within(tools).queryByRole('table', { name: /统计表/ })).not.toBeInTheDocument();
  expect(tools.querySelector('svg.two-dimensional-chart')).toBeNull();
}

describe('二维仿真失败与不完整结果 UI 门禁', () => {
  it('evaluator 抛错时显示中文诊断且不渲染伪图形或统计量', async () => {
    const { user, tools } = await openConfiguredTool();
    await user.click(within(tools).getByRole('button', { name: '运行二维仿真' }));

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('二维仿真结果不可用');
    expect(alert).toHaveTextContent('注入的二维仿真 evaluator 失败');
    expect(within(tools).getByText('运行失败')).toBeInTheDocument();
    expectNoSuccessfulOutput(tools);
  });

  it('完成计数缺失时仅保留同一运行谱系和诊断，不渲染伪图形或统计量', async () => {
    injected.mode = 'incomplete';
    const { user, tools } = await openConfiguredTool();
    await user.click(within(tools).getByRole('button', { name: '运行二维仿真' }));

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('二维仿真结果不可用');
    expect(alert).toHaveTextContent(/完成计数|尚未完整结束/);
    expect(within(tools).getAllByRole('region', { name: '二维仿真运行谱系' })).toHaveLength(1);
    expectNoSuccessfulOutput(tools);
  });

  it('旧快照缺少 perOuter 时明确说明缺失且不伪造逐外层图表', async () => {
    injected.mode = 'legacy';
    const { user, tools } = await openConfiguredTool();
    await user.click(within(tools).getByRole('button', { name: '运行二维仿真' }));

    expect(await within(tools).findByText(/旧快照不含逐外层风险曲线\/表格/)).toBeInTheDocument();
    expect(within(tools).queryByRole('region', { name: '二维仿真逐外层结果' })).not.toBeInTheDocument();
    expect(within(tools).queryByRole('img', { name: /外层风险曲线叠加图/ })).not.toBeInTheDocument();
    expect(within(tools).queryByRole('table', { name: /逐外层二维仿真结果表/ })).not.toBeInTheDocument();
    expect(within(tools).getByRole('img', { name: '全部内层预测分布图' })).toBeInTheDocument();
    expect(within(tools).getByRole('img', { name: '各外层的内层预测均值分布图' })).toBeInTheDocument();
  });

  it('perOuter 与扁平序列不同源时整份 UI 结果 fail-closed', async () => {
    injected.mode = 'tampered';
    const { user, tools } = await openConfiguredTool();
    await user.click(within(tools).getByRole('button', { name: '运行二维仿真' }));

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('二维仿真结果不可用');
    expect(alert).toHaveTextContent(/逐外层.*不同源/);
    expect(within(tools).getAllByRole('region', { name: '二维仿真运行谱系' })).toHaveLength(1);
    expectNoSuccessfulOutput(tools);
  });

  it('大结果按确定性均匀预算绘制曲线和 CDF 点，同时完整保留逐外层表', async () => {
    injected.mode = 'budget';
    const { user, tools } = await openConfiguredTool();
    await user.click(within(tools).getByRole('button', { name: '运行二维仿真' }));

    const region = await within(tools).findByRole('region', { name: '二维仿真逐外层结果' });
    const chart = within(region).getByRole('img', { name: /外层风险曲线叠加图/ });
    expect(chart).toHaveAttribute('data-outer-curve-count', '101');
    expect(chart).toHaveAttribute('data-rendered-outer-curve-count', '100');
    expect(chart).toHaveAttribute('data-curve-display-budget', '100');
    expect(chart).toHaveAttribute('data-original-point-count', '60600');
    expect(chart).toHaveAttribute('data-rendered-point-count', '51200');
    expect(chart).toHaveAttribute('data-point-display-budget-per-curve', '512');
    const curves = Array.from(chart.querySelectorAll('polyline.two-dimensional-risk-curve'));
    expect(curves).toHaveLength(100);
    expect(curves.map((curve) => Number(curve.getAttribute('data-outer-trial-index')))).toEqual(
      Array.from({ length: 100 }, (_, index) => Math.round(index * 100 / 99)),
    );
    for (const curve of [curves[0]!, curves[49]!, curves[99]!]) {
      expect(curve).toHaveAttribute('data-original-point-count', '600');
      expect(curve).toHaveAttribute('data-rendered-point-count', '512');
      const points = curve.getAttribute('points')!.trim().split(/\s+/).map((point) => point.split(',').map(Number));
      expect(points).toHaveLength(512);
      expect(points.flat().every(Number.isFinite)).toBe(true);
      const observationIndexes = Array.from({ length: 511 }, (_, index) => Math.round(index * 599 / 510));
      expect(points.slice(1).map(([, y]) => y)).toEqual(
        observationIndexes.map((observationIndex) => 170 - (observationIndex + 1) / 600 * 135),
      );
    }
    const table = within(region).getByRole('table', { name: /逐外层二维仿真结果表/ });
    expect(within(table).getAllByRole('row')).toHaveLength(102);
    const budgetNote = within(region).getByText(/图形显示抽样仅影响 SVG/).closest('[role="note"]');
    expect(budgetNote).toHaveAttribute('data-curve-display-budget', '100');
    expect(budgetNote).toHaveAttribute('data-point-display-budget-per-curve', '512');
  }, 20_000);
});
