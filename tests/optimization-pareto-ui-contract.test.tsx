/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => cleanup());

function twoObjectiveModel(): OpenModelDocument {
  return {
    format: 'cbw',
    schemaVersion: '1.3.0',
    metadata: {
      id: 'ana-004-pareto-ui',
      name: 'ANA-004 Pareto UI',
      createdAt: '2026-08-21T00:00:00.000Z',
      updatedAt: '2026-08-21T00:00:00.000Z',
      source: 'native',
    },
    workbook: {
      fileName: 'ANA-004 Pareto UI.cbw.json',
      sheets: ['模型'],
      activeSheet: '模型',
      sheetCells: {
        模型: {
          A1: { value: 1, kind: 'decision' },
          B1: { value: 1, formula: '=A1', kind: 'forecast' },
          C1: { value: 1, formula: '=A1', kind: 'forecast' },
        },
      },
      definedNames: [],
      mergedRanges: { 模型: [] },
    },
    model: {
      objects: [
        { id: 'decision-x', name: '投入', address: 'A1', kind: 'decision', sheet: '模型' },
        { id: 'forecast-benefit', name: '收益', address: 'B1', kind: 'forecast', sheet: '模型' },
        { id: 'forecast-risk', name: '风险', address: 'C1', kind: 'forecast', sheet: '模型' },
      ],
      assumptionDistributions: {},
      correlations: [],
    },
    runtime: { engineVersion: '0.2.0' },
  };
}

async function openConfiguredOptimization() {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(twoObjectiveModel())], 'ANA-004 Pareto UI.cbw.json', { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('ana-004-pareto-ui'));
  await user.click(screen.getByRole('button', { name: /优化求解/ }));
  const dialog = screen.getByRole('dialog', { name: '优化求解器' });

  await user.click(within(dialog).getByRole('tab', { name: /决策变量$/ }));
  const lower = within(dialog).getByRole('spinbutton', { name: '优化下限 · 投入' });
  const upper = within(dialog).getByRole('spinbutton', { name: '优化上限 · 投入' });
  const step = within(dialog).getByRole('spinbutton', { name: '优化步长 · 投入' });
  await user.clear(lower);
  await user.type(lower, '0');
  await user.clear(upper);
  await user.type(upper, '4');
  await user.clear(step);
  await user.type(step, '1');

  await user.click(within(dialog).getByRole('tab', { name: /目标$/ }));
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '目标预测' }), 'forecast-benefit');
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '目标方向' }), 'maximize');
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '第二目标预测' }), 'forecast-risk');
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '第二目标方向' }), 'minimize');
  return { user, dialog };
}

function expectFiniteCircleGeometry(svg: SVGElement) {
  const circles = [...svg.querySelectorAll('circle.pareto-point')];
  expect(circles.length).toBeGreaterThan(0);
  for (const circle of circles) {
    for (const attribute of ['cx', 'cy', 'r', 'data-objective-x', 'data-objective-y']) {
      expect(Number.isFinite(Number(circle.getAttribute(attribute)))).toBe(true);
    }
  }
}

describe('ANA-004 优化 Pareto UI 合同', () => {
  it('真实二目标运行显示完整谱系和有限 Pareto 散点几何，且 data-* 来自同一结果', async () => {
    const { user, dialog } = await openConfiguredOptimization();
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));

    const root = await within(dialog).findByTestId('optimization-result');
    const lineage = within(root).getByRole('region', { name: '优化运行谱系' });
    const svg = within(root).getByRole('img', { name: '二目标 Pareto 散点图' });
    const sharedAttributes = [
      'data-optimization-run-id', 'data-source-model-id', 'data-source-model-name', 'data-model-hash',
      'data-result-version', 'data-created-at', 'data-engine-version', 'data-maximum-evaluations',
      'data-algorithm', 'data-evaluation-order', 'data-objective-count', 'data-evaluated-combinations',
      'data-feasible-combinations', 'data-randomness',
    ];

    expect(root).toHaveAttribute('data-optimization-status', 'completed');
    expect(root.getAttribute('data-optimization-run-id')).toMatch(/^optimization-/);
    expect(root.getAttribute('data-model-hash')).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(Number.isNaN(Date.parse(root.getAttribute('data-created-at')!))).toBe(false);
    expect(root).toHaveAttribute('data-objective-count', '2');
    expect(root).toHaveAttribute('data-randomness', 'none');
    for (const attribute of sharedAttributes) {
      expect(lineage.getAttribute(attribute)).toBe(root.getAttribute(attribute));
      expect(svg.getAttribute(attribute)).toBe(root.getAttribute(attribute));
    }
    expect(svg).toHaveAttribute('data-horizontal-objective-id', 'forecast-benefit');
    expect(svg).toHaveAttribute('data-horizontal-direction', 'maximize');
    expect(svg).toHaveAttribute('data-vertical-objective-id', 'forecast-risk');
    expect(svg).toHaveAttribute('data-vertical-direction', 'minimize');
    expect(Number(svg.getAttribute('data-point-count'))).toBe(5);
    expect(Number(svg.getAttribute('data-frontier-count'))).toBe(5);
    expectFiniteCircleGeometry(svg);
    const points = [...svg.querySelectorAll('circle.pareto-point')];
    expect(points.map((point) => Number(point.getAttribute('data-evaluation-index')))).toEqual([0, 1, 2, 3, 4]);
    expect(points.map((point) => Number(point.getAttribute('data-objective-x')))).toEqual([0, 1, 2, 3, 4]);
    expect(points.map((point) => Number(point.getAttribute('data-objective-y')))).toEqual([0, 1, 2, 3, 4]);
    expect(svg.querySelectorAll('.pareto-point--frontier')).toHaveLength(5);
    expect(svg).toHaveTextContent('收益 · 最大化');
    expect(svg).toHaveTextContent('风险 · 最小化');
    expect(root.querySelector('.optimization-summary')).toHaveTextContent('目标值4可行评估5Pareto 前沿5 个候选当前最佳变量投入=4');
    expect(root).toHaveTextContent('产品自主确定性网格搜索证据');
    expect(root).toHaveTextContent('不声明 Oracle 一致');
  });

  it('清除第二目标会立即使旧结果失效；重新运行单目标只显示最优解而不生成伪 Pareto 图', async () => {
    const { user, dialog } = await openConfiguredOptimization();
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));
    expect(await within(dialog).findByRole('img', { name: '二目标 Pareto 散点图' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: /目标$/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '第二目标预测' }), '');
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));
    expect(within(dialog).getByRole('heading', { name: '尚未运行优化' })).toBeInTheDocument();
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));
    const root = await within(dialog).findByTestId('optimization-result');
    expect(root).toHaveAttribute('data-objective-count', '1');
    expect(root).toHaveTextContent('单目标当前最佳候选');
    expect(within(root).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
    expect(within(root).queryByText('Pareto 前沿')).not.toBeInTheDocument();
  });

  it('没有可行评估时只保留同源审计、谱系和导出，不渲染 best 数值或 Pareto 图', async () => {
    const { user, dialog } = await openConfiguredOptimization();
    await user.click(within(dialog).getByRole('tab', { name: /约束$/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /启用约束/ }));
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '约束预测' }), 'forecast-benefit');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '运算符' }), 'greater-than-or-equal');
    const limit = within(dialog).getByRole('spinbutton', { name: '限制值' });
    await user.clear(limit);
    await user.type(limit, '999');
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));

    expect(await within(dialog).findByRole('heading', { name: '没有可行评估' })).toBeInTheDocument();
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    const audit = within(dialog).getByTestId('optimization-audit-result');
    expect(within(audit).getByRole('region', { name: '优化运行谱系' })).toBeInTheDocument();
    expect(within(audit).getByRole('button', { name: '导出 CSV' })).toBeInTheDocument();
    expect(within(audit).getByRole('button', { name: '导出 HTML' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标值')).not.toBeInTheDocument();
  });
});
