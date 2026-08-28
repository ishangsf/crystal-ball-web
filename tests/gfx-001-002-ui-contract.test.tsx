/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => {
  cleanup();
});

const modelBase = (id: string, name: string, formula: string, outputValue: number, maximum: number): OpenModelDocument => ({
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id,
    name,
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: `${name}.cbw.json`,
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 0.5, kind: 'assumption' },
        B1: { value: outputValue, formula, kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: `${id}-input`, name: '输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: `${id}-output`, name: '输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      [`${id}-input`]: { type: 'uniform', minimum: 0, maximum },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
  results: {},
});

const tinyRangeModel = modelBase(
  'gfx-ui-tiny-range',
  'GFX 极小区间模型',
  '=A1',
  0,
  Number.MIN_VALUE,
);

const tailRangeModel = modelBase(
  'gfx-ui-tail-range',
  'GFX 2.8σ 尾部模型',
  '=IF(A1<0.1,-1000,IF(A1>0.9,1000,0))',
  0,
  1,
);

async function openImportedCompletedChart(model: OpenModelDocument, trials: string, seed: string) {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(model)], `${model.metadata.name}.cbw.json`, { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(model.metadata.id));

  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trialInput = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trialInput);
  await user.type(trialInput, trials);
  await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
  const seedInput = within(preferences).getByRole('spinbutton', { name: '随机种子' });
  await user.clear(seedInput);
  await user.type(seedInput, seed);
  await user.click(within(preferences).getByRole('button', { name: '应用' }));

  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

function expectFiniteSvgGeometry(svg: HTMLElement) {
  const geometry = Array.from(svg.querySelectorAll('*')).flatMap((element) =>
    ['x', 'y', 'width', 'height', 'points', 'd'].map((attribute) => element.getAttribute(attribute)).filter(Boolean),
  );
  expect(geometry.length).toBeGreaterThan(0);
  expect(geometry.every((value) => !/NaN|Infinity/.test(value as string))).toBe(true);
}

function expectFiniteNumericDataFields(svg: HTMLElement) {
  for (const attribute of [
    'data-seed',
    'data-requested-trials',
    'data-completed-trials',
    'data-calculation-errors',
    'data-displayed-trials',
    'data-below-range',
    'data-above-range',
    'data-trial-index-count',
  ]) {
    const value = svg.getAttribute(attribute);
    expect(value, attribute).not.toBeNull();
    expect(Number.isFinite(Number(value)), attribute).toBe(true);
  }
}

function readPoints(svg: HTMLElement) {
  const points = svg.querySelector('polyline.distribution-line')?.getAttribute('points');
  expect(points).toBeTruthy();
  return points!.split(' ').map((point) => point.split(',').map(Number) as [number, number]);
}

describe('GFX-001/GFX-002 Forecast SVG browser contract', () => {
  it('无计算结果时只显示空状态，不渲染有效数值图或统计表', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));

    const chart = screen.getByRole('dialog', { name: '图表' });
    expect(within(chart).getByText('尚无计算结果')).toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expect(within(chart).queryByRole('table')).not.toBeInTheDocument();
  });

  it('极小区间 [0, Number.MIN_VALUE] 保留全部试验，并让所有 Forecast SVG 数值字段有限', async () => {
    const { user, chart } = await openImportedCompletedChart(tinyRangeModel, '24', '20260815');
    const views = [
      ['频率', /频率计算结果/],
      ['密度', /预测 概率密度计算结果/],
      ['累积', /累积计算结果/],
      ['反向累积', /反向累积计算结果/],
    ] as const;

    for (const [label, accessibleName] of views) {
      await user.click(within(chart).getByRole('button', { name: label }));
      const svg = within(chart).getByRole('img', { name: accessibleName });
      expectFiniteSvgGeometry(svg);
      expectFiniteNumericDataFields(svg);
      expect(Number(svg.getAttribute('data-displayed-trials'))).toBe(24);
      expect(Number(svg.getAttribute('data-below-range'))).toBe(0);
      expect(Number(svg.getAttribute('data-above-range'))).toBe(0);
    }

    await user.click(within(chart).getByRole('button', { name: '累积' }));
    const cumulative = within(chart).getByRole('img', { name: /累积计算结果/ });
    const cumulativePoints = readPoints(cumulative);
    expect(cumulativePoints.at(-1)?.[1]).toBeCloseTo(45, 10);
  });

  it('2.8σ Forecast 显示范围保留尾部计数但以完整试验数作分母，累积视图端点互补且方向正确', async () => {
    const { user, chart } = await openImportedCompletedChart(tailRangeModel, '64', '20260815');
    const probability = within(chart).getByRole('img', { name: /频率计算结果/ });
    expectFiniteSvgGeometry(probability);
    expectFiniteNumericDataFields(probability);
    expect(Number(probability.getAttribute('data-requested-trials'))).toBe(64);
    expect(Number(probability.getAttribute('data-completed-trials'))).toBe(64);
    expect(Number(probability.getAttribute('data-displayed-trials'))).toBe(56);
    expect(Number(probability.getAttribute('data-below-range'))).toBe(4);
    expect(Number(probability.getAttribute('data-above-range'))).toBe(4);

    await user.click(within(chart).getByRole('button', { name: '累积' }));
    const cumulative = within(chart).getByRole('img', { name: /累积计算结果/ });
    const cumulativePoints = readPoints(cumulative);
    expectFiniteSvgGeometry(cumulative);
    expect(cumulative.querySelector('.distribution-tail')).toHaveTextContent('显示范围 56 / 64 次');
    expect(cumulative.querySelector('.distribution-tail')).toHaveTextContent('端点 6.25% → 93.75%');
    expect(cumulativePoints[0]?.[1]).toBeCloseTo(235 - (4 / 64) * 190, 10);
    expect(cumulativePoints.at(-1)?.[1]).toBeCloseTo(235 - (60 / 64) * 190, 10);
    for (let index = 1; index < cumulativePoints.length; index += 1) {
      // SVG y coordinates grow downward, so an increasing cumulative value
      // is represented by a non-increasing y coordinate.
      expect(cumulativePoints[index]![1]).toBeLessThanOrEqual(cumulativePoints[index - 1]![1]);
    }

    await user.click(within(chart).getByRole('button', { name: '反向累积' }));
    const reverse = within(chart).getByRole('img', { name: /反向累积计算结果/ });
    const reversePoints = readPoints(reverse);
    expectFiniteSvgGeometry(reverse);
    expect(reverse.querySelector('.distribution-tail')).toHaveTextContent('显示范围 56 / 64 次');
    expect(reverse.querySelector('.distribution-tail')).toHaveTextContent('端点 93.75% → 6.25%');
    expect(reversePoints[0]?.[1]).toBeCloseTo(235 - (60 / 64) * 190, 10);
    expect(reversePoints.at(-1)?.[1]).toBeCloseTo(235 - (4 / 64) * 190, 10);
    for (let index = 1; index < reversePoints.length; index += 1) {
      expect(reversePoints[index]![1]).toBeGreaterThanOrEqual(reversePoints[index - 1]![1]);
    }
    expect(cumulativePoints).toHaveLength(reversePoints.length);
    cumulativePoints.forEach(([x, y], index) => {
      expect(reversePoints[index]?.[0]).toBeCloseTo(x, 10);
      expect(y + (reversePoints[index]?.[1] ?? Number.NaN)).toBeCloseTo(280, 10);
    });
  });

  it('Forecast 概率图复刻双轴语义、分箱边界与试验元数据', async () => {
    const { chart } = await openImportedCompletedChart(tailRangeModel, '24', '20260815');
    const svg = within(chart).getByRole('img', { name: /频率计算结果/ });

    expect(svg).toHaveAttribute('data-axis-left-label', '概率');
    expect(svg).toHaveAttribute('data-axis-right-label', '频数');
    expect(svg).toHaveAttribute('data-axis-description', '概率 / 频数');
    expect(Number(svg.getAttribute('data-bin-count'))).toBeGreaterThan(0);
    expect(svg.querySelector('.chart-y-axis-title')).toHaveTextContent('概率');
    expect(svg.querySelector('.chart-y-axis-title--right')).toHaveTextContent('频数');
    expect(svg.querySelector('.chart-x-axis--distribution')).toHaveAttribute('aria-label', '分箱边界');

    const firstBar = svg.querySelector('rect.chart-bar');
    expect(firstBar).not.toBeNull();
    expect(firstBar).toHaveAttribute('data-bin-index', '0');
    expect(Number.isFinite(Number(firstBar?.getAttribute('data-bin-minimum')))).toBe(true);
    expect(Number.isFinite(Number(firstBar?.getAttribute('data-bin-maximum')))).toBe(true);
    expect(Number(firstBar?.getAttribute('data-bin-count'))).toBeGreaterThanOrEqual(0);
  });

  it('Oracle 对标图形合同提供 50 箱、2.8σ、可选均值标记及柱形/面积/轮廓切换', async () => {
    const { user, chart } = await openImportedCompletedChart(tailRangeModel, '64', '999');
    let svg = within(chart).getByRole('img', { name: /频率计算结果/ });

    expect(svg).toHaveAttribute('data-bin-count', '50');
    expect(svg).toHaveAttribute('data-display-standard-deviations', '2.8');
    expect(svg).toHaveAttribute('data-chart-style', 'column');
    expect(svg.querySelectorAll('rect.chart-bar')).toHaveLength(50);
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
    const meanToggle = within(chart).getByLabelText('显示均值标记');
    if (meanToggle instanceof HTMLInputElement) expect(meanToggle).toBeChecked();
    else expect(meanToggle).toHaveAttribute('aria-pressed', 'true');
    const meanMarker = svg.querySelector('.distribution-mean-marker');
    expect(meanMarker).not.toBeNull();
    expect(Number.isFinite(Number(meanMarker?.getAttribute('data-mean')))).toBe(true);
    expect(Number.isFinite(Number(meanMarker?.getAttribute('data-mean-x')))).toBe(true);
    expect(meanMarker?.querySelector('line')).not.toBeNull();
    expect(meanMarker?.querySelector('title')).toHaveTextContent(/均值\s*=/);
    const meanBox = meanMarker?.querySelector<SVGRectElement>('rect[data-mean-label-box="true"]');
    const meanText = meanMarker?.querySelector<SVGTextElement>('text[data-mean-label-text="true"]');
    expect(meanBox).not.toBeNull();
    expect(meanText).toHaveTextContent(/均值\s*=/);
    const plotX = Number(svg.getAttribute('data-plot-x'));
    const plotY = Number(svg.getAttribute('data-plot-y'));
    const plotWidth = Number(svg.getAttribute('data-plot-width'));
    const plotHeight = Number(svg.getAttribute('data-plot-height'));
    const labelX = Number(meanMarker?.getAttribute('data-label-x'));
    const labelY = Number(meanMarker?.getAttribute('data-label-y'));
    const labelWidth = Number(meanMarker?.getAttribute('data-label-width'));
    const labelHeight = Number(meanMarker?.getAttribute('data-label-height'));
    expect([plotX, plotY, plotWidth, plotHeight, labelX, labelY, labelWidth, labelHeight].every(Number.isFinite)).toBe(true);
    expect(labelX).toBeGreaterThanOrEqual(plotX);
    expect(labelY).toBeGreaterThanOrEqual(plotY);
    expect(labelX + labelWidth).toBeLessThanOrEqual(plotX + plotWidth);
    expect(labelY + labelHeight).toBeLessThanOrEqual(plotY + plotHeight);
    expect(chart.querySelector('.chart-legend')).toHaveTextContent(/均值\s*=/);

    await user.click(meanToggle);
    svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'false');
    expect(svg.querySelector('.distribution-mean-marker')).toBeNull();
    await user.click(meanToggle);

    await user.click(within(chart).getByRole('button', { name: '面积' }));
    svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(svg).toHaveAttribute('data-chart-style', 'area');
    expect(svg.querySelector('polygon.distribution-area')).not.toBeNull();
    expect(svg.querySelectorAll('rect.chart-bar')).toHaveLength(0);

    await user.click(within(chart).getByRole('button', { name: '轮廓' }));
    svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(svg).toHaveAttribute('data-chart-style', 'outline');
    expect(svg.querySelector('polyline.distribution-outline')).not.toBeNull();

    await user.click(within(chart).getByRole('button', { name: '累积' }));
    svg = within(chart).getByRole('img', { name: /累积计算结果/ });
    expect(svg).toHaveAttribute('data-chart-style', 'outline');
    expect(svg.querySelector('polyline.distribution-line')).not.toBeNull();
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
    expect(svg.querySelector('.distribution-mean-marker')).not.toBeNull();
    expect(within(chart).queryByRole('button', { name: '柱形' })).not.toBeInTheDocument();
    await user.click(within(chart).getByLabelText('显示均值标记'));
    svg = within(chart).getByRole('img', { name: /累积计算结果/ });
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'false');
    expect(svg.querySelector('.distribution-mean-marker')).toBeNull();
    await user.click(within(chart).getByLabelText('显示均值标记'));

    await user.click(within(chart).getByRole('button', { name: '反向累积' }));
    svg = within(chart).getByRole('img', { name: /反向累积计算结果/ });
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
    expect(svg.querySelector('.distribution-mean-marker')).not.toBeNull();

    await user.click(within(chart).getByRole('button', { name: '统计量' }));
    expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
    await user.click(within(chart).getByRole('button', { name: '百分位数' }));
    expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
  });

  it('极端有限值区间仍保持双轴刻度与分箱元数据有限', async () => {
    const { chart } = await openImportedCompletedChart(tinyRangeModel, '24', '20260815');
    const svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expectFiniteSvgGeometry(svg);
    expectFiniteNumericDataFields(svg);
    for (const element of Array.from(svg.querySelectorAll('.chart-axis-tick, .chart-y-axis-title, .chart-x-axis--distribution text'))) {
      expect(element.textContent).not.toMatch(/NaN|Infinity/);
    }
  });
});
