/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(cleanup);

async function openReplay(path: string, fileName: string, modelId: string) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([readFileSync(path, 'utf8')], fileName, { type: 'application/json' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(modelId));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '频数' }));
  return { chart, user };
}

function axisValues(svg: SVGSVGElement, kind: 'left' | 'right-count') {
  const axis = svg.querySelector<SVGGElement>(`g[data-axis-kind="${kind}"]`);
  expect(axis).not.toBeNull();
  const tickClass = kind === 'left' ? '.chart-axis-tick--left' : '.chart-axis-tick--right';
  const values = Array.from(axis!.querySelectorAll<SVGGElement>(tickClass), (tick) => Number(tick.getAttribute('data-axis-value')));
  expect(values.every(Number.isFinite)).toBe(true);
  expect(new Set(values).size).toBe(values.length);
  expect(values.every((value, index) => index === 0 || value > values[index - 1]!)).toBe(true);
  return { axis: axis!, values };
}

function expectRightAxisTitleClearance(svg: SVGSVGElement) {
  const [, , width, height] = svg.getAttribute('viewBox')!.split(/\s+/).map(Number);
  const labels = Array.from(svg.querySelectorAll<SVGTextElement>('.chart-axis-label--right'));
  const title = svg.querySelector<SVGTextElement>('.chart-y-axis-title--right');
  expect(labels.length).toBeGreaterThan(0);
  expect(title).not.toBeNull();
  const labelAnchors = labels.map((label) => Number(label.getAttribute('data-axis-x')));
  const labelBaselines = labels.map((label) => Number(label.getAttribute('data-axis-y')));
  const titleX = Number(title!.getAttribute('data-axis-title-x'));
  const titleY = Number(title!.getAttribute('data-axis-title-y'));
  expect([...labelAnchors, ...labelBaselines, titleX, titleY].every(Number.isFinite)).toBe(true);
  expect(Math.max(...labelAnchors)).toBeLessThan(titleX);
  expect(titleX - Math.max(...labelAnchors)).toBeGreaterThanOrEqual(30);
  expect(labelAnchors.every((value) => value >= 0 && value < width)).toBe(true);
  expect(labelBaselines.every((value) => value >= 0 && value <= height)).toBe(true);
  expect(titleX).toBeGreaterThan(0);
  expect(titleX).toBeLessThan(width);
  expect(titleY).toBeGreaterThan(0);
  expect(titleY).toBeLessThan(height);
}

function expectBoundedMeanLabel(svg: SVGSVGElement) {
  const marker = svg.querySelector<SVGGElement>('.distribution-mean-marker');
  expect(marker).not.toBeNull();
  const line = marker!.querySelector('line');
  const box = marker!.querySelector('rect[data-mean-label-box="true"]');
  const text = marker!.querySelector('text[data-mean-label-text="true"]');
  expect(line).not.toBeNull();
  expect(box).not.toBeNull();
  expect(text).not.toBeNull();
  expect(text).toHaveTextContent(/平均值\s*=/);
  const meanX = Number(svg.getAttribute('data-mean-x'));
  expect(Number(marker!.getAttribute('data-mean-x'))).toBeCloseTo(meanX, 12);
  const x = Number(marker!.getAttribute('data-label-x'));
  const y = Number(marker!.getAttribute('data-label-y'));
  const width = Number(marker!.getAttribute('data-label-width'));
  const height = Number(marker!.getAttribute('data-label-height'));
  const plotX = Number(svg.getAttribute('data-plot-x'));
  const plotY = Number(svg.getAttribute('data-plot-y'));
  const plotRight = plotX + Number(svg.getAttribute('data-plot-width'));
  const plotBottom = plotY + Number(svg.getAttribute('data-plot-height'));
  expect([meanX, x, y, width, height, plotX, plotY, plotRight, plotBottom].every(Number.isFinite)).toBe(true);
  expect(x).toBeGreaterThanOrEqual(plotX);
  expect(x + width).toBeLessThanOrEqual(plotRight);
  expect(y).toBeGreaterThanOrEqual(plotY);
  expect(y + height).toBeLessThanOrEqual(plotBottom);
  const side = marker!.getAttribute('data-label-side');
  expect(['left', 'right']).toContain(side);
  if (side === 'left') expect(x + width).toBeLessThanOrEqual(meanX);
  else expect(x).toBeGreaterThanOrEqual(meanX);
}

describe('Critical Path 708×385 二元 Forecast 坐标轴合同', () => {
  it('频率视图使用有限主刻度0..0.60/0..600，不生成0.01级密集标签', async () => {
    const { chart, user } = await openReplay(
      'artifacts/critical-path-oracle-external-sequence-replay.cbw.json',
      'critical-path-oracle-external-sequence-replay.cbw.json',
      'critical-path-start-fs',
    );
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 708 385');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-708x385-v1');
    const left = axisValues(svg, 'left');
    const right = axisValues(svg, 'right-count');
    const leftMaximum = Number(left.axis.getAttribute('data-axis-maximum'));
    const rightMaximum = Number(right.axis.getAttribute('data-axis-maximum'));
    expect(leftMaximum).toBeGreaterThanOrEqual(0.621);
    expect(leftMaximum).toBeLessThan(0.66);
    expect(left.axis).toHaveAttribute('data-axis-tick-step', '0.1');
    expect(left.values).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]);
    expect(left.values.length).toBeGreaterThanOrEqual(5);
    expect(left.values.length).toBeLessThanOrEqual(8);
    expect(rightMaximum).toBeGreaterThanOrEqual(621);
    expect(rightMaximum).toBeLessThan(660);
    expect(right.axis).toHaveAttribute('data-axis-tick-step', '100');
    expect(right.values).toEqual([0, 100, 200, 300, 400, 500, 600]);
    const grid = svg.querySelector('.chart-gridline');
    expect(grid).toHaveAttribute('data-grid-tick-step', '0.1');
    expect(grid).toHaveAttribute('data-grid-tick-count', '7');
    expectRightAxisTitleClearance(svg);

    const withMean = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(withMean).toHaveAttribute('data-mean-marker-visible', 'true');
    expectBoundedMeanLabel(withMean);
    await user.click(within(chart).getByLabelText('显示均值标记'));
    expect(chart.querySelector('svg.result-chart')).toHaveAttribute('data-mean-marker-visible', 'false');
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();

    for (const view of ['累积', '反向累积'] as const) {
      await user.click(within(chart).getByRole('button', { name: view }));
      const current = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
      expect(axisValues(current, 'left').values).toEqual(Array.from({ length: 11 }, (_, index) => index / 10));
      expect(axisValues(current, 'right-count').values).toEqual(Array.from({ length: 11 }, (_, index) => index * 100));
      expect(current.querySelector('.chart-gridline')).toHaveAttribute('data-grid-tick-step', '0.1');
      expect(current.querySelector('.chart-gridline')).toHaveAttribute('data-grid-tick-count', '11');
      expectRightAxisTitleClearance(current);
    }
  });

  it('Sales 708 profile 的概率/频数轴仍保持有限且稀疏', async () => {
    const { chart, user } = await openReplay(
      'artifacts/sales-projection-oracle-external-sequence-replay.cbw.json',
      'sales-projection-oracle-external-sequence-replay.cbw.json',
      'sales-projection',
    );
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 708 385');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-708x385-v1');
    const left = axisValues(svg, 'left');
    const right = axisValues(svg, 'right-count');
    expect(left.values.length).toBeGreaterThanOrEqual(5);
    expect(left.values.length).toBeLessThanOrEqual(8);
    expect(right.values.length).toBeGreaterThanOrEqual(5);
    expect(right.values.length).toBeLessThanOrEqual(8);
    expect(left.values.at(0)).toBe(0);
    expect(right.values.at(0)).toBe(0);
    expectBoundedMeanLabel(chart.querySelector<SVGSVGElement>('svg.result-chart')!);
    await user.click(within(chart).getByLabelText('显示均值标记'));
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
  });

  it('Cell Phone 700 profile 恢复图内均值方块且保持边界自适应', async () => {
    const { chart, user } = await openReplay(
      'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json',
      'cell-phone-oracle-external-sequence-replay.cbw.json',
      'cell-phone',
    );
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 700 385');
    expectBoundedMeanLabel(svg);
    await user.click(within(chart).getByLabelText('显示均值标记'));
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
  });
});
