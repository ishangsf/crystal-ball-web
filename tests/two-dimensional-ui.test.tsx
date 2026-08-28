/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { runTwoDimensionalSimulation } from '../src/engine/twoDimensional';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

async function openTwoDimensionalTool() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '二维仿真' }));
  return { user, tools };
}

function displayedNumber(value: number) {
  const absolute = Math.abs(value);
  const maximumFractionDigits = absolute > 0 && absolute < 1 ? 4 : absolute < 100 ? 2 : 0;
  return value.toLocaleString('zh-CN', { maximumFractionDigits });
}

describe('二维仿真中文界面合同', () => {
  it('空状态不渲染伪图形或统计表，运行后显示真实双层结果', async () => {
    const { user, tools } = await openTwoDimensionalTool();
    expect(within(tools).getByRole('heading', { name: '尚未运行二维仿真' })).toBeInTheDocument();
    expect(within(tools).queryByRole('img', { name: /分布图/ })).not.toBeInTheDocument();
    expect(within(tools).queryByRole('table')).not.toBeInTheDocument();
    const grouping = within(tools).getByRole('group', { name: '假设分组' });
    const selectedVariability = within(grouping).getAllByRole('radio', { name: '内层' })[1]!;
    await user.click(selectedVariability);
    expect(selectedVariability).toBeChecked();

    vi.useFakeTimers();
    fireEvent.click(within(tools).getByRole('button', { name: '运行二维仿真' }));
    const running = within(tools).getByRole('status');
    expect(running).toHaveTextContent('二维仿真运行中');
    expect(within(tools).queryByRole('img', { name: /分布图/ })).not.toBeInTheDocument();
    expect(within(tools).queryByRole('table')).not.toBeInTheDocument();
    await act(async () => vi.runAllTimersAsync());
    vi.useRealTimers();
    expect(within(tools).getByRole('heading', { name: '全部内层预测汇总与外层均值分布' })).toBeInTheDocument();
    expect(selectedVariability).toBeChecked();
    const lineage = within(tools).getByRole('region', { name: '二维仿真运行谱系' });
    expect(lineage).toHaveTextContent('外层完成数');
    expect(within(tools).getAllByRole('region', { name: '二维仿真运行谱系' })).toHaveLength(1);
    const innerChart = within(tools).getByRole('img', { name: '全部内层预测分布图' });
    const outerChart = within(tools).getByRole('img', { name: '各外层的内层预测均值分布图' });
    const charts = [innerChart, outerChart];
    const innerTable = within(tools).getByRole('table', { name: /全部内层预测统计表/ });
    const outerTable = within(tools).getByRole('table', { name: /各外层的内层预测均值统计表/ });
    for (const output of [...charts, innerTable, outerTable]) {
      expect(output).toHaveAttribute('data-run-id', lineage.getAttribute('data-run-id'));
      expect(output).toHaveAttribute('data-model-hash', lineage.getAttribute('data-model-hash'));
      expect(output).toHaveAttribute('data-result-version', lineage.getAttribute('data-result-version'));
    }
    expect(within(innerTable).getByRole('row', { name: '有效结果数 10,000' })).toBeInTheDocument();
    expect(within(outerTable).getByRole('row', { name: '有效结果数 50' })).toBeInTheDocument();
    for (const chart of charts) {
      expect(chart.querySelectorAll('rect.chart-bar')).toHaveLength(Number(chart.getAttribute('data-bin-count')));
      const geometry = Array.from(chart.querySelectorAll('*')).flatMap((element) =>
        ['x', 'y', 'width', 'height', 'd'].map((attribute) => element.getAttribute(attribute)).filter(Boolean),
      );
      expect(geometry.every((value) => !/NaN|Infinity/.test(value as string))).toBe(true);
    }
    expect(within(tools).getByText('当前结果为产品自主二维仿真证据；未采集 Oracle RNG、Chart Bins 或 SVG 黄金，不声明 Oracle 一致。')).toBeInTheDocument();
    expect(innerChart).toHaveAttribute('data-result-origin', 'two-dimensional-simulation');
    expect(outerChart).toHaveAttribute('data-result-origin', 'two-dimensional-simulation');
    expect(innerChart).toHaveAttribute('data-distribution-scope', 'pooled-inner-values');
    expect(outerChart).toHaveAttribute('data-distribution-scope', 'outer-inner-means');
    expect(innerChart).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(outerChart).toHaveAttribute('data-evidence-provenance', 'product-derived');

    const expected = runTwoDimensionalSimulation(
      buildRuntimeModel(workbooks[0]!, workbooks[0]!.cells),
      {
        outerTrials: 50,
        innerTrials: 200,
        seed: 999,
        uncertaintyAssumptionIds: ['gjb-rc-a1'],
        variabilityAssumptionIds: ['gjb-rc-a2'],
      },
    );
    const expectedSeries = expected.forecasts['gjb-rc-f1']!;
    const perOuter = within(tools).getByRole('region', { name: '二维仿真逐外层结果' });
    const riskChart = within(perOuter).getByRole('img', { name: `${expectedSeries.name}外层风险曲线叠加图` });
    const perOuterTable = within(perOuter).getByRole('table', { name: `${expectedSeries.name}逐外层二维仿真结果表` });
    for (const output of [riskChart, perOuterTable]) {
      expect(output).toHaveAttribute('data-run-id', lineage.getAttribute('data-run-id'));
      expect(output).toHaveAttribute('data-model-hash', lineage.getAttribute('data-model-hash'));
      expect(output).toHaveAttribute('data-result-version', lineage.getAttribute('data-result-version'));
      expect(output).toHaveAttribute('data-evidence-provenance', 'product-derived');
    }
    expect(riskChart).toHaveAttribute('data-distribution-scope', 'per-outer-cumulative-risk-curves');
    expect(perOuterTable).toHaveAttribute('data-distribution-scope', 'per-outer-statistics');
    const curves = Array.from(riskChart.querySelectorAll('polyline.two-dimensional-risk-curve'));
    const rows = within(perOuterTable).getAllByRole('row').slice(1);
    expect(curves).toHaveLength(expected.perOuter!.length);
    expect(rows).toHaveLength(expected.perOuter!.length);
    for (const outerIndex of [0, expected.perOuter!.length - 1]) {
      const record = expected.perOuter![outerIndex]!;
      const curve = curves[outerIndex]!;
      const row = rows[outerIndex]!;
      expect(curve).toHaveAttribute('data-outer-trial-index', String(record.outerTrialIndex));
      expect(curve).toHaveAttribute('data-successful-inner-trials', String(record.successfulInnerTrials));
      expect(curve).toHaveAttribute('data-run-id', lineage.getAttribute('data-run-id'));
      expect(curve).toHaveAttribute('data-model-hash', lineage.getAttribute('data-model-hash'));
      expect(curve).toHaveAttribute('data-result-version', lineage.getAttribute('data-result-version'));
      expect(curve).toHaveAttribute('data-evidence-provenance', 'product-derived');
      const points = curve.getAttribute('points')!.trim().split(/\s+/).map((point) => point.split(',').map(Number));
      expect(points).toHaveLength(record.successfulInnerTrials + 1);
      expect(points.flat().every(Number.isFinite)).toBe(true);
      expect(points.every(([x, y]) => x! >= 58 && x! <= 488 && y! >= 35 && y! <= 170)).toBe(true);
      expect(row).toHaveAttribute('data-outer-trial-index', String(record.outerTrialIndex));
      expect(row).toHaveAttribute('data-successful-inner-trials', String(record.successfulInnerTrials));
      const cells = within(row).getAllByRole('cell');
      expect(cells[0]).toHaveAttribute('data-assumption-id', 'gjb-rc-a1');
      expect(cells[0]).toHaveAttribute('data-uncertainty-value', String(record.uncertaintyValues['gjb-rc-a1']));
      const expectedStatistics = record.forecasts['gjb-rc-f1']!.statistics;
      const unit = expectedSeries.unit ? ` ${expectedSeries.unit}` : '';
      expect(cells[3]).toHaveTextContent(`${displayedNumber(expectedStatistics.mean)}${unit}`);
      expect(cells[7]).toHaveTextContent(`${displayedNumber(expectedStatistics.percentiles.p90)}${unit}`);
    }
    expect(within(perOuter).getByText(/本版本不生成趋势带/)).toBeInTheDocument();
  });
});
