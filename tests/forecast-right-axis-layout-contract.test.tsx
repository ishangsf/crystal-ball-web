/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

const replayJson = readFileSync(resolve(
  process.cwd(),
  'artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json',
), 'utf8');

const defaultProfileModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'default-right-axis-layout',
    name: '默认预测图右轴布局',
    createdAt: '2026-08-26T00:00:00.000Z',
    updatedAt: '2026-08-26T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: 'default-right-axis-layout.cbw.json',
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 0.5, kind: 'assumption' },
        B1: { value: 0.5, formula: '=A1', kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'default-axis-input', name: '输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'default-axis-output', name: '输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'default-axis-input': { type: 'uniform', minimum: 0, maximum: 1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
  results: {},
};

afterEach(cleanup);

function chartSvg(chart: HTMLElement): SVGSVGElement {
  const svg = chart.querySelector<SVGSVGElement>('svg.result-chart');
  expect(svg).not.toBeNull();
  return svg!;
}

async function importModelAndOpenChart(modelJson: string, fileName: string, run = false) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(
    screen.getByLabelText('导入开放模型'),
    new File([modelJson], fileName, { type: 'application/json' }),
  );
  if (run) {
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '64');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  }
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

type HorizontalBounds = { left: number; right: number };

function estimatedTextBounds(text: SVGTextElement, fontSize: number): HorizontalBounds {
  const x = Number(text.getAttribute('x'));
  const width = (text.textContent ?? '').length * fontSize * 0.6;
  const anchor = text.getAttribute('text-anchor') ?? 'start';
  if (anchor === 'end') return { left: x - width, right: x };
  if (anchor === 'middle') return { left: x - width / 2, right: x + width / 2 };
  return { left: x, right: x + width };
}

function intervalsAreDisjoint(left: HorizontalBounds, right: HorizontalBounds, minimumGap = 2): boolean {
  return left.right + minimumGap <= right.left || right.right + minimumGap <= left.left;
}

describe('Forecast 默认右侧频数轴布局回归', () => {
  it('默认 Probability 图的右侧刻度标签与旋转纵轴标题具有可计算的不相交水平布局', async () => {
    const { chart } = await importModelAndOpenChart(
      JSON.stringify(defaultProfileModel),
      'default-right-axis-layout.cbw.json',
      true,
    );
    const svg = chartSvg(chart);
    expect(svg).toHaveAttribute('data-render-profile', 'default');
    expect(svg).toHaveAttribute('data-view-box', '0 0 640 290');
    expect(svg).toHaveAttribute('data-axis-right-label', '频数');

    const rightLabels = Array.from(svg.querySelectorAll<SVGTextElement>('.chart-axis-label--right'));
    const rightTitle = svg.querySelector<SVGTextElement>('.chart-y-axis-title--right');
    expect(rightLabels.length).toBeGreaterThan(0);
    expect(rightTitle).not.toBeNull();
    expect(rightTitle).toHaveTextContent('频数');
    expect(rightTitle).toHaveAttribute('data-axis-title-side', 'right');
    expect(rightTitle).toHaveAttribute('transform', expect.stringMatching(/^rotate\(90 /));

    // Default tick labels use the product's 9px numeric typography. A 90°
    // title occupies approximately one font-height horizontally regardless of
    // its glyph count. This geometric contract remains testable in jsdom,
    // where SVG getBBox is unavailable, and catches the overlap seen in the
    // UI audit screenshot.
    const titleX = Number(rightTitle!.getAttribute('data-axis-title-x'));
    const titleBounds = { left: titleX - 4.5, right: titleX + 4.5 };
    expect(Number.isFinite(titleX)).toBe(true);
    for (const label of rightLabels) {
      expect(label.getAttribute('x')).toBe(label.getAttribute('data-axis-x'));
      const labelBounds = estimatedTextBounds(label, 9);
      expect(intervalsAreDisjoint(labelBounds, titleBounds, 2), JSON.stringify({
        label: label.textContent,
        labelBounds,
        titleBounds,
      })).toBe(true);
    }
  });

  it('默认布局修复不得改变 Oracle external replay 的兼容 viewBox、轴路径和刻度坐标', async () => {
    const { chart } = await importModelAndOpenChart(
      replayJson,
      'gjb5000b-oracle-external-sequence-replay.cbw.json',
    );
    const svg = chartSvg(chart);
    expect(svg).toHaveAttribute('data-render-profile', 'oracle-crystal-ball-11.1');
    expect(svg).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(svg).toHaveAttribute('data-plot-x', '72');
    expect(svg).toHaveAttribute('data-plot-y', '41');
    expect(svg).toHaveAttribute('data-plot-width', '540');
    expect(svg).toHaveAttribute('data-plot-height', '291');
    expect(svg).toHaveAttribute('data-plot-baseline', '332');

    expect(svg.querySelector('path.chart-axis')).toHaveAttribute(
      'd',
      'M57 32 H628 V332 H57 Z',
    );
    const rightAxis = svg.querySelector('g[data-axis-kind="right-count"]');
    expect(rightAxis?.querySelector('path.chart-axis--secondary')).toHaveAttribute('d', 'M628 32 V332');
    const rightLabels = Array.from(rightAxis!.querySelectorAll<SVGTextElement>('.chart-axis-label--right'));
    expect(rightLabels).toHaveLength(13);
    expect(rightLabels.every((label) => label.getAttribute('data-axis-x') === '637')).toBe(true);
    expect(rightLabels.map((label) => Number(label.getAttribute('data-axis-y')))).toEqual([
      335, 310.75, 286.5, 262.25, 238, 213.75, 189.5, 165.25, 141, 116.75, 92.5, 68.25, 44,
    ]);
    expect(svg.querySelector('.chart-y-axis-title--right')).toMatchObject({
      outerHTML: expect.stringMatching(/data-axis-title-x="660".*data-axis-title-y="182"/),
    });
  });
});
