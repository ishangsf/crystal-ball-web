/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => {
  cleanup();
});

function formulaFailureModel(): OpenModelDocument {
  return {
    format: 'cbw',
    schemaVersion: '1.3.0',
    metadata: {
      id: 'ana-004-ui-failure',
      name: 'ANA-004 优化失败模型',
      createdAt: '2026-08-20T00:00:00.000Z',
      updatedAt: '2026-08-20T00:00:00.000Z',
      source: 'native',
    },
    workbook: {
      fileName: 'ANA-004 优化失败模型.cbw.json',
      sheets: ['模型'],
      activeSheet: '模型',
      sheetCells: {
        模型: {
          A1: { value: 1, kind: 'decision' },
          B1: { value: 0, formula: '=A1/0', kind: 'forecast' },
        },
      },
      definedNames: [],
      mergedRanges: { 模型: [] },
    },
    model: {
      objects: [
        { id: 'ana-004-decision', name: '决策变量', address: 'A1', kind: 'decision', sheet: '模型' },
        { id: 'ana-004-forecast', name: '失败预测', address: 'B1', kind: 'forecast', sheet: '模型' },
      ],
      assumptionDistributions: {},
      correlations: [],
    },
    runtime: { engineVersion: '0.2.0' },
  };
}

async function openOptimization() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /优化求解/ }));
  return { user, dialog: screen.getByRole('dialog', { name: '优化求解器' }) };
}

describe('ANA-004 优化 UI 失败门禁', () => {
  it('未运行优化时结果页只显示中文空状态，不展示最优结论或评估行', async () => {
    const { user, dialog } = await openOptimization();
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));

    expect(within(dialog).getByRole('heading', { name: '尚未运行优化' })).toBeInTheDocument();
    expect(within(dialog).getByText('完成配置后运行优化，结果将来自当前工作簿 evaluator。')).toBeInTheDocument();
    expect(within(dialog).queryByText('找到最优可行组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('没有可行组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标值')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: '优化运行谱系' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
  });

  it('真实 evaluator 失败后清空旧结果，只显示中文错误诊断而不展示优化结论', async () => {
    const user = userEvent.setup();
    render(<App />);
    const file = new File([JSON.stringify(formulaFailureModel())], 'ANA-004 优化失败模型.cbw.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('导入开放模型'), file);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('ana-004-ui-failure'));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));

    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));

    expect(await screen.findByRole('status')).toHaveTextContent('优化第 1 组计算失败：公式发生除零错误。');
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));
    expect(within(dialog).getByRole('heading', { name: '未生成优化结果' })).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('优化第 1 组计算失败：公式发生除零错误。');
    expect(within(dialog).queryByText('找到最优可行组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('没有可行组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标值')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: '优化运行谱系' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
  });

  it('运行中的优化只显示受控状态，不提前展示 best 或 Pareto', async () => {
    const { dialog } = await openOptimization();

    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));
    fireEvent.click(within(dialog).getByRole('tab', { name: /结果$/ }));

    expect(within(dialog).getByRole('status')).toHaveTextContent('正在求解');
    expect(within(dialog).queryByText('找到最优可行组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标值')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Pareto 前沿')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: '优化运行谱系' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();

    expect(await within(dialog).findByRole('heading', { name: '当前最佳可行候选' })).toBeInTheDocument();
  });

  it('取消排队中的优化后清空部分结果，不展示 best、Pareto 或评估行', async () => {
    const { dialog } = await openOptimization();

    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '取消优化' }));

    expect(within(dialog).getByRole('heading', { name: '优化已取消' })).toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveTextContent('不展示 best 或 Pareto 前沿');
    expect(within(dialog).queryByText('找到最优可行组合')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标值')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Pareto 前沿')).not.toBeInTheDocument();
    expect(dialog.querySelector('[data-optimization-evaluation-count]')).not.toBeInTheDocument();
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: '优化运行谱系' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
  });
});
