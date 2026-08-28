/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => cleanup());

const dataAnalysisModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'data-analysis-ui-contract',
    name: '数据分析 UI 合同',
    createdAt: '2026-08-21T00:00:00.000Z',
    updatedAt: '2026-08-21T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: '数据分析 UI 合同.cbw.json',
    sheets: ['数据'],
    activeSheet: '数据',
    sheetCells: {
      数据: {
        A1: { value: '指标 X' },
        B1: { value: '指标 Y' },
        A2: { value: 1 }, B2: { value: 2 },
        A3: { value: 2 }, B3: { value: '缺失' },
        B4: { value: 6 },
        A5: { value: 4 }, B5: { value: 8 },
        A6: { value: 100 }, B6: { value: 10 },
      },
    },
    definedNames: [],
    mergedRanges: { 数据: [] },
  },
  model: { objects: [], assumptionDistributions: {}, correlations: [] },
  runtime: { engineVersion: '0.2.0' },
};

async function openDataAnalysis() {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(dataAnalysisModel)], '数据分析 UI 合同.cbw.json', { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(dataAnalysisModel.metadata.id));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '数据分析' }));
  return { user, tools };
}

function expectNoAnalysisOutput(tools: HTMLElement) {
  expect(within(tools).queryByTestId('data-analysis-result')).not.toBeInTheDocument();
  expect(within(tools).queryByRole('img', { name: '数据分析直方图' })).not.toBeInTheDocument();
  expect(tools.querySelector('svg.data-analysis-chart')).toBeNull();
  expect(within(tools).queryByRole('table', { name: '数据分析列质量' })).not.toBeInTheDocument();
  expect(within(tools).queryByRole('table', { name: '数据分析描述统计' })).not.toBeInTheDocument();
}

async function setRange(user: ReturnType<typeof userEvent.setup>, tools: HTMLElement, value: string) {
  const input = within(tools).getByRole('textbox', { name: /^连续区域/ });
  await user.clear(input);
  await user.type(input, value);
}

describe('数据分析真实范围 UI 合同', () => {
  it('真实有标题范围生成有限 SVG、质量/统计/相关表与完整 data-* 谱系', async () => {
    const { user, tools } = await openDataAnalysis();
    await setRange(user, tools, '数据!A1:B6');
    const bins = within(tools).getByRole('spinbutton', { name: '直方图箱数' });
    await user.clear(bins);
    await user.type(bins, '5');
    await user.click(within(tools).getByRole('button', { name: '运行数据分析' }));

    const result = await within(tools).findByTestId('data-analysis-result');
    const chart = within(result).getByRole('img', { name: '数据分析直方图' });
    const runId = result.getAttribute('data-analysis-run-id');
    expect(runId).toMatch(/^run-.*-data$/);
    expect(result).toHaveAttribute('data-source-hash', expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/));
    expect(result).toHaveAttribute('data-workbook-id', 'data-analysis-ui-contract');
    expect(result).toHaveAttribute('data-sheet', '数据');
    expect(result).toHaveAttribute('data-range', '数据!A1:B6');
    expect(result).toHaveAttribute('data-result-version', 'data-analysis-1.0.0');
    expect(result).toHaveAttribute('data-engine-version', '0.2.0');
    expect(result).toHaveAttribute('data-has-header', 'true');
    expect(result).toHaveAttribute('data-bin-count', '5');
    expect(result).toHaveAttribute('data-iqr-multiplier', '1.5');
    expect(result).toHaveAttribute('data-row-count', '5');
    expect(result).toHaveAttribute('data-column-count', '2');
    expect(result).toHaveAttribute('data-analyzed-cell-count', '10');
    expect(result).toHaveAttribute('data-numeric-column-count', '2');
    expect(result).toHaveAttribute('data-randomness', 'none');
    expect(result).toHaveAttribute('data-evidence-provenance', 'product-derived');
    const lineage = within(result).getByRole('region', { name: '数据分析来源与谱系' });
    const quality = within(result).getByRole('table', { name: '数据分析列质量' });
    const statistics = within(result).getByRole('table', { name: '数据分析描述统计' });
    const correlations = within(result).getByRole('table', { name: '数据分析成对相关' });
    expect(lineage).toHaveTextContent('随机性无');
    expect(quality).toHaveTextContent('指标 X');
    expect(quality).toHaveTextContent('指标 Y');
    expect(statistics).toBeInTheDocument();
    expect(correlations).toHaveTextContent('同时有效样本');
    [lineage, quality, statistics, correlations, chart].forEach((element) => {
      expect(element).toHaveAttribute('data-analysis-run-id', runId);
      expect(element).toHaveAttribute('data-source-hash', result.getAttribute('data-source-hash'));
      expect(element).toHaveAttribute('data-workbook-id', 'data-analysis-ui-contract');
      expect(element).toHaveAttribute('data-sheet', '数据');
      expect(element).toHaveAttribute('data-range', '数据!A1:B6');
      expect(element).toHaveAttribute('data-result-version', 'data-analysis-1.0.0');
      expect(element).toHaveAttribute('data-engine-version', '0.2.0');
      expect(element).toHaveAttribute('data-has-header', 'true');
      expect(element).toHaveAttribute('data-bin-count', '5');
      expect(element).toHaveAttribute('data-iqr-multiplier', '1.5');
      expect(element).toHaveAttribute('data-row-count', '5');
      expect(element).toHaveAttribute('data-column-count', '2');
      expect(element).toHaveAttribute('data-analyzed-cell-count', '10');
      expect(element).toHaveAttribute('data-numeric-column-count', '2');
      expect(element).toHaveAttribute('data-randomness', 'none');
      expect(element).toHaveAttribute('data-evidence-provenance', 'product-derived');
    });
    expect(statistics).toHaveAttribute('data-column-id', 'column-A');
    expect(chart).toHaveAttribute('data-column-id', 'column-A');
    expect(chart).toHaveAttribute('data-column-row-count', '5');
    expect(chart).toHaveAttribute('data-valid-count', '4');
    expect(chart).toHaveAttribute('data-missing-count', '1');
    expect(chart).toHaveAttribute('data-non-numeric-count', '0');
    expect(chart).toHaveAttribute('data-non-finite-count', '0');
    expect(chart).toHaveAttribute('data-rendered-bin-count', '5');
    const bars = chart.querySelectorAll('rect.chart-bar');
    expect(bars).toHaveLength(5);
    expect(Array.from(bars).reduce((sum, bar) => sum + Number(bar.getAttribute('data-bin-count')), 0)).toBe(4);
    expect(Array.from(bars).every((bar) => ['x', 'y', 'width', 'height'].every((name) => {
      const value = Number(bar.getAttribute(name));
      return Number.isFinite(value) && value >= 0;
    }))).toBe(true);
    expect(result.textContent).not.toMatch(/NaN|Infinity/);
    expect(within(result).getByText(/未采集 Oracle Data Analysis 统计口径、图形或导出黄金，不声明 Oracle 一致/)).toBeInTheDocument();
  });

  it('切换为无标题会立即清除旧结果，重新运行后使用列字母且更新谱系配置', async () => {
    const { user, tools } = await openDataAnalysis();
    await setRange(user, tools, '数据!A1:B6');
    await user.click(within(tools).getByRole('button', { name: '运行数据分析' }));
    const first = await within(tools).findByTestId('data-analysis-result');
    const firstRunId = first.getAttribute('data-analysis-run-id');

    await user.click(within(tools).getByRole('checkbox', { name: '首行包含标题' }));
    expect(within(tools).getByRole('heading', { name: '尚未运行数据分析' })).toBeInTheDocument();
    expectNoAnalysisOutput(tools);
    await user.click(within(tools).getByRole('button', { name: '运行数据分析' }));

    const second = await within(tools).findByTestId('data-analysis-result');
    expect(second.getAttribute('data-analysis-run-id')).not.toBe(firstRunId);
    expect(second).toHaveAttribute('data-has-header', 'false');
    expect(second).toHaveAttribute('data-row-count', '6');
    const quality = within(second).getByRole('table', { name: '数据分析列质量' });
    expect(within(quality).getByText('A', { selector: 'tbody th' })).toBeInTheDocument();
    expect(within(quality).getByText('B', { selector: 'tbody th' })).toBeInTheDocument();
  });

  it('非法和过大范围禁用执行并保持空状态，不渲染伪结果', async () => {
    const { user, tools } = await openDataAnalysis();

    await setRange(user, tools, 'bad-range');
    expect(within(tools).getAllByRole('alert').some((alert) => alert.textContent?.includes('请输入“工作表!A1:B20”格式的连续区域'))).toBe(true);
    expect(within(tools).getByRole('button', { name: '运行数据分析' })).toBeDisabled();
    expectNoAnalysisOutput(tools);

    await setRange(user, tools, '数据!A1:XFD1048576');
    expect(within(tools).getAllByRole('alert').some((alert) => /超过上限 250,000/.test(alert.textContent ?? ''))).toBe(true);
    expect(within(tools).getByRole('button', { name: '运行数据分析' })).toBeDisabled();
    expectNoAnalysisOutput(tools);
  });
});
