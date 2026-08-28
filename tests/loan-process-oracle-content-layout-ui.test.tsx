/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../src/App';
import { parseOpenModelDocument } from '../src/model/openModel';

const REPLAY_PATH = 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json';
const CONTENT_LAYOUT = {
  certaintyFooter: 'excluded',
  plot: { x: 74, y: 60, width: 703, height: 242, baseline: 302 },
  xAxisTicks: { minimum: 57, maximum: 120, step: 3 },
  probabilityAxisTicks: { minimum: 0, maximum: 0.05, step: 0.01 },
  frequencyAxisTicks: { minimum: 0, maximum: 45, step: 5 },
  meanLabelDecimals: 0,
  unit: 'hours',
  legend: '预测值',
} as const;

afterEach(cleanup);

function replayWithContentLayout(): any {
  const raw = JSON.parse(readFileSync(REPLAY_PATH, 'utf8')) as any;
  raw.results.simulation.chartCompatibility.presentation.contentLayout = structuredClone(CONTENT_LAYOUT);
  return raw;
}

async function openLoanReplay(source = readFileSync(REPLAY_PATH, 'utf8')) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([source], 'loan-content-layout.cbw.json', { type: 'application/json' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('loan-process'));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '频数' }));
  return { chart, user };
}

describe('Loan Process Oracle 841×406 content layout', () => {
  it('OpenModel 接受精确 contentLayout 并拒绝 unknown、错轴、错单位或伪 footer', () => {
    const parsed = parseOpenModelDocument(JSON.stringify(replayWithContentLayout()));
    expect((parsed.results.simulation!.chartCompatibility as any).presentation.contentLayout).toEqual(CONTENT_LAYOUT);
    const mutations: Array<(raw: any) => void> = [
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.extra = true; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.certaintyFooter = 'included'; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.plot.width = 702; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.plot.baseline = 301; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.xAxisTicks.step = 2; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.probabilityAxisTicks.maximum = 0.5; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.frequencyAxisTicks.maximum = 50; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.meanLabelDecimals = 2; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.unit = 'units'; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.contentLayout.legend = 'Oracle gold'; },
    ];
    for (const mutate of mutations) {
      const raw = replayWithContentLayout();
      mutate(raw);
      expect(() => parseOpenModelDocument(JSON.stringify(raw))).toThrow(/contentLayout|图形|布局|坐标轴|单位|图例|chartCompatibility/);
    }
  });

  it('841×406 raster 排除 certainty footer，并呈现 Oracle header/title 元数据', async () => {
    const { chart } = await openLoanReplay();
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 841 406');
    expect(svg).toHaveAttribute('data-view-box', '0 0 841 406');
    expect(svg.querySelector('.oracle-certainty-footer')).toBeNull();
    expect(svg).toHaveTextContent('1,000 次试验');
    expect(svg).toHaveTextContent('频率视图');
    expect(svg).toHaveTextContent('显示 997 个');
    const title = svg.querySelector('.distribution-profile-title');
    expect(title).toHaveTextContent('Cycle Time');
    expect(title).toHaveAttribute('text-anchor', 'middle');
    expect(svg.outerHTML).not.toMatch(/strict-pixel-parity|oracle-pixel-parity|full-parity/i);
  });

  it('plot、横轴、概率/频数轴、unit、legend 与整数均值标签严格使用 Loan evidence', async () => {
    const { chart } = await openLoanReplay();
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-plot-x', '74');
    expect(svg).toHaveAttribute('data-plot-y', '60');
    expect(svg).toHaveAttribute('data-plot-width', '703');
    expect(svg).toHaveAttribute('data-plot-height', '242');
    expect(svg).toHaveAttribute('data-plot-baseline', '302');
    expect(svg).toHaveAttribute('data-x-axis-minimum', '57');
    expect(svg).toHaveAttribute('data-x-axis-maximum', '120');
    expect(svg).toHaveAttribute('data-x-axis-tick-step', '3');
    expect(svg).toHaveAttribute('data-count-axis-minimum', '0');
    expect(svg).toHaveAttribute('data-count-axis-maximum', '45');
    expect(svg).toHaveAttribute('data-count-axis-tick-step', '5');
    const leftAxis = svg.querySelector('[data-axis-kind="left"]')!;
    expect(leftAxis).toHaveAttribute('data-axis-maximum', '0.05');
    expect(leftAxis).toHaveAttribute('data-axis-tick-step', '0.01');
    expect(Array.from(svg.querySelectorAll('.chart-axis-tick--x'), (tick) => Number(tick.getAttribute('data-axis-value')))).toEqual(Array.from({ length: 22 }, (_, index) => 57 + index * 3));
    expect(svg).toHaveAttribute('data-unit', 'hours');
    expect(svg.querySelector('.distribution-unit-label')).toHaveTextContent('hours');
    expect(svg.querySelector('.distribution-profile-legend')).toHaveTextContent('预测值');
    expect(svg.querySelector('.distribution-mean-label-text')).toHaveTextContent('平均值 = 90');
  });

  it('certainty -∞/96 与 71.41% 保留在非 raster UI/state，且上界控制可访问', async () => {
    const { chart } = await openLoanReplay();
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg.querySelector('.oracle-certainty-footer')).toBeNull();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    expect(svg).not.toContainElement(range);
    expect(within(range).getByRole('textbox', { name: '确定性范围下界' })).toHaveValue('-∞');
    expect(within(range).getByRole('textbox', { name: '确定性范围上界' })).toHaveValue('96');
    expect(range).toHaveTextContent('71.41%');
    expect(svg).toHaveAttribute('data-certainty-maximum', '96');
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeCloseTo(0.714063900449553, 15);
  });
});
