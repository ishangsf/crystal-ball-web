/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => cleanup());

const tornadoModel: OpenModelDocument = {
  format: 'cbw', schemaVersion: '1.3.0',
  metadata: { id: 'tornado-ui-contract', name: '龙卷风 UI 合同', createdAt: '2026-08-21T00:00:00.000Z', updatedAt: '2026-08-21T00:00:00.000Z', source: 'native' },
  workbook: {
    fileName: '龙卷风 UI 合同.cbw.json', sheets: ['模型'], activeSheet: '模型',
    sheetCells: { 模型: {
      A1: { value: 0.5, kind: 'assumption' },
      A2: { value: 0.5, kind: 'assumption' },
      B1: { value: 0, formula: '=A1-A2', kind: 'forecast' },
    } },
    definedNames: [], mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'positive-input', name: '正向输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'negative-input', name: '反向输入', address: 'A2', kind: 'assumption', sheet: '模型' },
      { id: 'target-output', name: '目标输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'positive-input': { type: 'uniform', minimum: 0, maximum: 1 },
      'negative-input': { type: 'uniform', minimum: 0, maximum: 1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
};

async function openModelOnly() {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(tornadoModel)], '龙卷风 UI 合同.cbw.json', { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(tornadoModel.metadata.id));
  return user;
}

async function completeSimulation() {
  const user = await openModelOnly();
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '30');
  await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
  const seed = within(preferences).getByRole('spinbutton', { name: '随机种子' });
  await user.clear(seed);
  await user.type(seed, '20260821');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  return user;
}

async function openTornadoDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
  await user.click(within(tools).getByRole('button', { name: '配置龙卷风图' }));
  return screen.getByRole('dialog', { name: '龙卷风图' });
}

function expectNoTornadoOutput(scope: HTMLElement | Document = document) {
  expect(within(scope).queryByTestId('tornado-result')).not.toBeInTheDocument();
  expect(within(scope).queryByRole('img', { name: '龙卷风双向影响图' })).not.toBeInTheDocument();
  expect(within(scope).queryByRole('table', { name: '龙卷风影响明细' })).not.toBeInTheDocument();
  expect(scope.querySelector('svg.tornado-chart')).toBeNull();
}

describe('ANA-010 龙卷风 UI 合同', () => {
  it('无结果和未完成结果均阻断配置入口且不生成伪图形', async () => {
    const user = await openModelOnly();
    await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
    let tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
    expect(within(tools).getByText('需要计算结果')).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: '先完成计算' })).toBeDisabled();
    expectNoTornadoOutput(tools);
    await user.click(within(tools).getByRole('button', { name: '关闭窗口' }));

    await user.click(screen.getByRole('button', { name: /单步/ }));
    const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
    tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
    expect(within(tools).getByText('需要计算结果')).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: '先完成计算' })).toBeDisabled();
    expectNoTornadoOutput(tools);
  });

  it('真实成功运行生成以 0 为中轴的有限双向 SVG、排序明细和完整谱系 data-*', async () => {
    const user = await completeSimulation();
    const dialog = await openTornadoDialog(user);
    expect(within(dialog).getByRole('heading', { name: '分析说明' })).toBeInTheDocument();
    expectNoTornadoOutput(dialog);
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));

    const result = await within(dialog).findByTestId('tornado-result');
    const lineage = within(result).getByRole('region', { name: '龙卷风分析谱系' });
    const chart = within(result).getByRole('img', { name: '龙卷风双向影响图' });
    const table = within(result).getByRole('table', { name: '龙卷风影响明细' });
    const analysisRunId = result.getAttribute('data-analysis-run-id');
    const sourceRunId = result.getAttribute('data-source-run-id');
    expect(analysisRunId).toMatch(/^run-.*-tornado$/);
    expect(sourceRunId).toMatch(/^run-/);
    expect(analysisRunId).not.toBe(sourceRunId);
    const attributes: Record<string, string | RegExp> = {
      'data-analysis-run-id': analysisRunId!,
      'data-source-run-id': sourceRunId!,
      'data-model-hash': /^fnv1a64:[0-9a-f]{16}$/,
      'data-result-version': 'tornado-1.0.0',
      'data-source-result-version': '1.1.0',
      'data-engine-version': '0.2.0',
      'data-target-forecast-id': 'target-output',
      'data-low-percentile': '0.1',
      'data-high-percentile': '0.9',
      'data-total-trials': '30',
      'data-retained-trials': '30',
      'data-calculation-errors': '0',
    };
    [result, lineage, chart, table].forEach((element) => {
      Object.entries(attributes).forEach(([name, expected]) => {
        const actual = element.getAttribute(name);
        if (expected instanceof RegExp) expect(actual).toMatch(expected);
        else expect(actual).toBe(expected);
      });
      expect(Number.isNaN(Date.parse(element.getAttribute('data-created-at')!))).toBe(false);
    });
    expect(chart).toHaveAttribute('data-zero-axis', '335');
    expect(Number(chart.getAttribute('data-maximum-absolute-delta'))).toBeGreaterThan(0);
    const zeroAxis = Number(chart.getAttribute('data-zero-axis'));
    const rows = Array.from(chart.querySelectorAll<SVGGElement>('g.tornado-impact-row'));
    expect(rows).toHaveLength(2);
    expect(Object.fromEntries(rows.map((row) => [row.dataset.assumptionId, Number(row.dataset.modelOrder)]))).toEqual({
      'positive-input': 0,
      'negative-input': 1,
    });
    const deltas = rows.flatMap((row) => [Number(row.dataset.lowDelta), Number(row.dataset.highDelta)]);
    expect(deltas.some((value) => value < 0)).toBe(true);
    expect(deltas.some((value) => value > 0)).toBe(true);
    rows.forEach((row) => {
      const lowDelta = Number(row.dataset.lowDelta);
      const highDelta = Number(row.dataset.highDelta);
      const bars = row.querySelectorAll('rect.tornado-bar');
      expect(bars).toHaveLength(2);
      [lowDelta, highDelta].forEach((delta, index) => {
        const x = Number(bars[index]!.getAttribute('x'));
        const width = Number(bars[index]!.getAttribute('width'));
        expect(Number.isFinite(x) && Number.isFinite(width) && width >= 0).toBe(true);
        if (delta < 0) expect(x).toBeLessThan(zeroAxis);
        if (delta > 0) expect(x).toBe(zeroAxis);
      });
    });
    const tableRows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'));
    const impacts = tableRows.map((row) => Math.abs(Number(row.dataset.impact)));
    expect(impacts).toEqual([...impacts].sort((left, right) => right - left));
    tableRows.forEach((row) => expect(row).toHaveAttribute('data-diagnostic', ''));
    expect(table).toHaveTextContent('正向输入');
    expect(table).toHaveTextContent('反向输入');
    expect(lineage).toHaveTextContent('目标基准均值');
    expect(result.textContent).not.toMatch(/NaN|Infinity/);
    expect(within(result).getByText(/未采集 Oracle.*SVG 黄金，不声明 Oracle 一致/)).toBeInTheDocument();
  });

  it('目标或分位配置变化立即清除旧结果', async () => {
    const user = await completeSimulation();
    const dialog = await openTornadoDialog(user);
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));
    expect(await within(dialog).findByTestId('tornado-result')).toBeInTheDocument();
    const low = within(dialog).getByRole('spinbutton', { name: '低分位（%）' });
    await user.clear(low);
    await user.type(low, '20');
    expect(within(dialog).getByRole('heading', { name: '分析说明' })).toBeInTheDocument();
    expectNoTornadoOutput(dialog);
  });
});
