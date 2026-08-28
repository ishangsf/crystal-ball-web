/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => cleanup());

function continuousOptimizationModel(): OpenModelDocument {
  return {
    format: 'cbw',
    schemaVersion: '1.3.0',
    metadata: {
      id: 'ana-004-adaptive-ui',
      name: 'ANA-004 Adaptive UI',
      createdAt: '2026-08-24T00:00:00.000Z',
      updatedAt: '2026-08-24T00:00:00.000Z',
      source: 'native',
    },
    workbook: {
      fileName: 'ANA-004 Adaptive UI.cbw.json',
      sheets: ['模型'],
      activeSheet: '模型',
      sheetCells: {
        模型: {
          A1: { value: 0.5, kind: 'decision' },
          B1: { value: 0.5, formula: '=A1', kind: 'forecast' },
          C1: { value: 0.5, formula: '=1-A1', kind: 'forecast' },
        },
      },
      definedNames: [],
      mergedRanges: { 模型: [] },
    },
    model: {
      objects: [
        { id: 'decision-x', name: '连续投入', address: 'A1', kind: 'decision', sheet: '模型' },
        { id: 'forecast-benefit', name: '收益', address: 'B1', kind: 'forecast', sheet: '模型' },
        { id: 'forecast-risk', name: '风险', address: 'C1', kind: 'forecast', sheet: '模型' },
      ],
      assumptionDistributions: {},
      correlations: [],
    },
    runtime: { engineVersion: '0.2.0' },
  };
}

async function openAdaptiveOptimization(maximumEvaluations = '24') {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(continuousOptimizationModel())], 'ANA-004 Adaptive UI.cbw.json', { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('ana-004-adaptive-ui'));
  await user.click(screen.getByRole('button', { name: /优化求解/ }));
  const dialog = screen.getByRole('dialog', { name: '优化求解器' });

  await user.click(within(dialog).getByRole('tab', { name: /选项$/ }));
  await user.selectOptions(within(dialog).getByRole('combobox', { name: /^搜索算法/ }), 'deterministic-adaptive');
  const maximum = within(dialog).getByRole('spinbutton', { name: /^最大评估次数/ });
  await user.clear(maximum);
  await user.type(maximum, maximumEvaluations);
  await user.click(within(dialog).getByRole('tab', { name: /决策变量$/ }));
  const step = within(dialog).getByRole('spinbutton', { name: '优化步长 · 连续投入' });
  await user.clear(step);
  expect(step).toHaveValue(null);
  expect(step).toHaveAttribute('placeholder', '连续');
  expect(within(dialog).queryByText('连续范围仅可使用确定性自适应搜索。')).not.toBeInTheDocument();
  return { user, dialog };
}

async function captureOpenModel(user: ReturnType<typeof userEvent.setup>) {
  let captured: Blob | undefined;
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    captured = blob as Blob;
    return 'blob:adaptive-open-model';
  });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await user.click(screen.getByRole('button', { name: '导出开放模型' }));
  const text = await captured!.text();
  createObjectURL.mockRestore();
  revokeObjectURL.mockRestore();
  click.mockRestore();
  return text;
}

describe('ANA-004 adaptive App 共享合同', () => {
  it('空 step 连续范围显示真实进度，完成后保留非穷举谱系并可保存重开', async () => {
    const { user, dialog } = await openAdaptiveOptimization();
    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));

    const running = dialog.querySelector('.optimization-result[data-optimization-status="running"]');
    expect(running).toBeInTheDocument();
    expect(running).toHaveAttribute('data-algorithm', 'deterministic-adaptive');
    expect(running).toHaveAttribute('data-progress-phase');
    const progress = within(running as HTMLElement).getByRole('progressbar', { name: '优化评估进度' });
    expect(progress).toHaveAttribute('aria-valuemin', '0');
    expect(progress).toHaveAttribute('aria-valuemax', '24');

    const result = await within(dialog).findByTestId('optimization-result');
    expect(result).toHaveAttribute('data-algorithm', 'deterministic-adaptive');
    expect(result).toHaveAttribute('data-algorithm-version', 'adaptive-1.0.0');
    expect(result).toHaveAttribute('data-evaluation-order', 'deterministic-anchor-low-discrepancy-refinement');
    expect(result).toHaveAttribute('data-search-space-size', 'continuous');
    expect(result).toHaveAttribute('data-exhaustive', 'false');
    expect(['evaluation-budget-reached', 'converged']).toContain(result.getAttribute('data-termination-reason'));
    expect(within(result).getByText('本次结果不是穷举证明')).toBeInTheDocument();
    expect(within(result).getAllByRole('region', { name: '优化运行谱系' })).toHaveLength(1);
    const rows = [...result.querySelectorAll('.optimization-evaluations [data-evaluation-index]')];
    expect(rows.map((row) => Number(row.getAttribute('data-evaluation-index')))).toEqual(rows.map((_row, index) => index));

    const json = await captureOpenModel(user);
    const saved = JSON.parse(json) as { schemaVersion: string; results: { optimization?: { configuration?: { algorithm?: string } } } };
    expect(saved).toMatchObject({
      schemaVersion: '1.4.0',
      results: { optimization: { configuration: { algorithm: 'deterministic-adaptive' } } },
    });
    await user.click(screen.getByRole('button', { name: /水晶球网页版/ }));
    await user.upload(screen.getByLabelText('导入开放模型'), new File([json], 'adaptive-restored.cbw.json', { type: 'application/json' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复自主优化结果快照。'));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const restoredDialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(restoredDialog).getByRole('tab', { name: /结果$/ }));
    const restored = await within(restoredDialog).findByTestId('optimization-result');
    expect(restored).toHaveAttribute('data-algorithm', 'deterministic-adaptive');
    expect(restored).toHaveAttribute('data-exhaustive', 'false');
    expect(within(restored).getByText('本次结果不是穷举证明')).toBeInTheDocument();
  });

  it('运行中修改配置使旧 run token 失效，不回写迟到的 best/Pareto', async () => {
    const { user, dialog } = await openAdaptiveOptimization('2000');
    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));
    expect(dialog.querySelector('.optimization-result[data-optimization-status="running"]')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: /选项$/ }));
    const maximum = within(dialog).getByRole('spinbutton', { name: /^最大评估次数/ });
    fireEvent.change(maximum, { target: { value: '2001' } });
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));

    await waitFor(() => expect(within(dialog).getByRole('heading', { name: '尚未运行优化' })).toBeInTheDocument());
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('当前最佳可行候选')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
  });

  it('已有候选后取消保留同一 cancelled 运行审计，但不暴露 best/Pareto', async () => {
    const { dialog } = await openAdaptiveOptimization('2000');
    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));
    await waitFor(() => {
      const running = dialog.querySelector('.optimization-result[data-optimization-status="running"]');
      expect(Number(running?.getAttribute('data-evaluated-count'))).toBeGreaterThan(0);
    });
    const evaluatedBeforeCancel = Number(dialog.querySelector('.optimization-result[data-optimization-status="running"]')?.getAttribute('data-evaluated-count'));

    fireEvent.click(within(dialog).getByRole('button', { name: '取消优化' }));
    const cancelled = await waitFor(() => {
      const current = dialog.querySelector('.optimization-result[data-optimization-status="cancelled"]');
      expect(current).toBeInTheDocument();
      expect(current?.getAttribute('data-optimization-run-id')).toMatch(/^optimization-/);
      return current as HTMLElement;
    });
    expect(Number(cancelled.getAttribute('data-evaluated-count'))).toBeGreaterThanOrEqual(evaluatedBeforeCancel);
    expect(cancelled).toHaveAttribute('data-termination-reason', 'cancelled');
    expect(cancelled).toHaveAttribute('data-exhaustive', 'false');
    expect(within(cancelled).queryByText('当前最佳可行候选')).not.toBeInTheDocument();
    expect(within(cancelled).queryByText('Pareto 前沿')).not.toBeInTheDocument();
    expect(within(cancelled).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
  });
});
