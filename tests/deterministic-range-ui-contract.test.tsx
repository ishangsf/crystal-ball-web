/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => {
  cleanup();
});

const rangeModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'deterministic-range-ui',
    name: '确定性范围 UI 合同',
    createdAt: '2026-08-21T00:00:00.000Z',
    updatedAt: '2026-08-21T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: '确定性范围 UI 合同.cbw.json',
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 0.5, kind: 'assumption' },
        B1: { value: 0.5, formula: '=A1', kind: 'forecast' },
        C1: { value: 10.5, formula: '=10+A1', kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'range-input', name: '范围输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'range-output-a', name: '低值预测', address: 'B1', kind: 'forecast', sheet: '模型' },
      { id: 'range-output-b', name: '高值预测', address: 'C1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'range-input': { type: 'discrete-uniform', minimum: 0, maximum: 1, step: 0.5 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
  results: {},
};

const formulaErrorModel = JSON.parse(JSON.stringify(rangeModel)) as OpenModelDocument;
formulaErrorModel.metadata = { ...formulaErrorModel.metadata, id: 'deterministic-range-error', name: '确定性范围失败门禁' };
formulaErrorModel.workbook.sheetCells.模型.B1 = { value: 0, formula: '=1/0', kind: 'forecast' };
formulaErrorModel.model.objects = formulaErrorModel.model.objects.filter((item) => item.id !== 'range-output-b');

async function openCompletedChart(trials = '30') {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(rangeModel)], '确定性范围 UI 合同.cbw.json', { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(rangeModel.metadata.id));

  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trialInput = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trialInput);
  await user.type(trialInput, trials);
  await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
  const seedInput = within(preferences).getByRole('spinbutton', { name: '随机种子' });
  await user.clear(seedInput);
  await user.type(seedInput, '20260821');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));

  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

function certaintyInput(range: HTMLElement, boundary: '下界' | '上界'): HTMLInputElement {
  return within(range).getByLabelText(`确定性范围${boundary}`) as HTMLInputElement;
}

function meanMarkerControl(chart: HTMLElement): HTMLElement {
  const control = chart.querySelector<HTMLElement>('[aria-label="显示均值标记"]');
  if (!control) throw new Error('未找到显示均值标记开关');
  return control;
}

function expectMeanMarkerControlState(chart: HTMLElement, checked: boolean) {
  const control = meanMarkerControl(chart);
  if (control instanceof HTMLInputElement) {
    if (checked) expect(control).toBeChecked();
    else expect(control).not.toBeChecked();
  }
  else expect(control).toHaveAttribute('aria-pressed', String(checked));
}

function markerAttributes(marker: Element) {
  return {
    minimum: Number(marker.getAttribute('data-certainty-minimum')),
    maximum: Number(marker.getAttribute('data-certainty-maximum')),
    probability: Number(marker.getAttribute('data-certainty-probability')),
    count: Number(marker.getAttribute('data-certainty-count')),
    totalCount: Number(marker.getAttribute('data-certainty-total-count')),
  };
}

function expectNoCertaintyMarker(chart: HTMLElement) {
  expect(chart.querySelector('.certainty-range-marker')).toBeNull();
  expect(chart.querySelector('.certainty-range-band')).toBeNull();
  expect(chart.querySelector('.certainty-range-boundary')).toBeNull();
  expect(chart.querySelector('[data-certainty-color-state]')).toBeNull();
  expect(chart.querySelector('.certainty-range-bar-overlay')).toBeNull();
  const svg = chart.querySelector('svg.result-chart');
  if (svg) {
    expect(svg).not.toHaveAttribute('data-certainty-minimum');
    expect(svg).not.toHaveAttribute('data-certainty-maximum');
    expect(svg).not.toHaveAttribute('data-certainty-probability');
  }
}

function certaintySvg(chart: HTMLElement): SVGSVGElement {
  return within(chart).getByRole('img', { name: /频率计算结果/ }) as unknown as SVGSVGElement;
}

function svgGeometryValues(svg: SVGSVGElement): string[] {
  return Array.from(svg.querySelectorAll('*')).flatMap((element) =>
    ['x', 'x1', 'x2', 'y', 'y1', 'y2', 'cx', 'cy', 'r', 'width', 'height', 'points', 'd']
      .map((attribute) => element.getAttribute(attribute))
      .filter((value): value is string => Boolean(value)),
  );
}

function certaintyDataValues(svg: SVGSVGElement): string[] {
  return Array.from(svg.querySelectorAll('*')).flatMap((element) =>
    Array.from(element.attributes)
      .filter((attribute) => attribute.name.startsWith('data-'))
      .map((attribute) => attribute.value),
  );
}

function certaintyHandle(svg: SVGSVGElement, side: 'minimum' | 'maximum'): SVGElement {
  const handle = svg.querySelector<SVGElement>(`.certainty-range-handle[data-certainty-handle-side="${side}"]`);
  expect(handle).not.toBeNull();
  return handle!;
}

type CertaintyColorState = 'inside' | 'partial' | 'outside';

function certaintyBars(svg: SVGSVGElement): SVGRectElement[] {
  return Array.from(svg.querySelectorAll<SVGRectElement>('rect.chart-bar[data-bin-index]'));
}

function expectCertaintyBarColor(bar: SVGRectElement, state: CertaintyColorState) {
  expect(bar).toHaveAttribute('data-certainty-color-state', state);
  expect(bar).toHaveClass(`certainty-range-bar--${state === 'inside' ? 'inside' : 'outside'}`);
}

function expectFiniteBarGeometry(bars: SVGRectElement[]) {
  expect(bars.length).toBeGreaterThan(0);
  for (const bar of bars) {
    for (const attribute of ['x', 'y', 'width', 'height', 'data-bin-index', 'data-bin-minimum', 'data-bin-maximum', 'data-bin-count']) {
      const value = bar.getAttribute(attribute);
      expect(value, `${attribute} must be present`).not.toBeNull();
      expect(value, `${attribute} must be finite`).not.toMatch(/NaN|Infinity/);
      if (['x', 'y', 'width', 'height', 'data-bin-index', 'data-bin-minimum', 'data-bin-maximum', 'data-bin-count'].includes(attribute)) {
        expect(Number.isFinite(Number(value)), `${attribute} must parse as finite`).toBe(true);
      }
    }
  }
}

function assertRangeBarMembership(svg: SVGSVGElement) {
  const bars = certaintyBars(svg);
  expectFiniteBarGeometry(bars);
  const plotX = Number(svg.getAttribute('data-plot-x'));
  const plotWidth = Number(svg.getAttribute('data-plot-width'));
  const rangeMinimum = Number(svg.getAttribute('data-certainty-minimum'));
  const rangeMaximum = Number(svg.getAttribute('data-certainty-maximum'));
  const distributionMinimum = Number(bars[0]?.getAttribute('data-bin-minimum'));
  const distributionMaximum = Number(bars.at(-1)?.getAttribute('data-bin-maximum'));
  expect([plotX, plotWidth, rangeMinimum, rangeMaximum, distributionMinimum, distributionMaximum].every(Number.isFinite)).toBe(true);
  const project = (value: number) => plotX + (value - distributionMinimum) / (distributionMaximum - distributionMinimum) * plotWidth;
  const clampToBar = (value: number, barX: number, barRight: number) => Math.min(barRight, Math.max(barX, value));
  const groups = new Map<number, SVGRectElement[]>();
  for (const bar of bars) {
    const index = Number(bar.getAttribute('data-bin-index'));
    const group = groups.get(index) ?? [];
    group.push(bar);
    groups.set(index, group);
  }
  expect(groups.size).toBe(Number(svg.getAttribute('data-bin-count')));

  let splitBinCount = 0;
  for (const group of groups.values()) {
    const first = group[0]!;
    const binMinimum = Number(first.getAttribute('data-bin-minimum'));
    const binMaximum = Number(first.getAttribute('data-bin-maximum'));
    const binSpan = binMaximum - binMinimum;
    const insideStart = Number(first.getAttribute('data-certainty-inside-start'));
    const insideEnd = Number(first.getAttribute('data-certainty-inside-end'));
    expect(Number.isFinite(insideStart)).toBe(true);
    expect(Number.isFinite(insideEnd)).toBe(true);
    expect(insideStart).toBeGreaterThanOrEqual(0);
    expect(insideStart).toBeLessThanOrEqual(1);
    expect(insideEnd).toBeGreaterThanOrEqual(0);
    expect(insideEnd).toBeLessThanOrEqual(1);
    const expectedInsideStart = rangeMinimum <= binMinimum ? 0 : rangeMinimum >= binMaximum ? 1 : (rangeMinimum - binMinimum) / binSpan;
    const expectedInsideEnd = rangeMaximum <= binMinimum ? 0 : rangeMaximum >= binMaximum ? 1 : (rangeMaximum - binMinimum) / binSpan;
    expect(insideStart).toBeCloseTo(expectedInsideStart, 10);
    expect(insideEnd).toBeCloseTo(expectedInsideEnd, 10);
    const hasInside = insideEnd > insideStart;
    const fullyInside = insideStart <= 0 && insideEnd >= 1;
    const expectedState: CertaintyColorState = fullyInside ? 'inside' : hasInside ? 'partial' : 'outside';
    const state = first.getAttribute('data-certainty-color-state');
    expect(state).toBe(expectedState);
    expectCertaintyBarColor(first, expectedState);

    if (expectedState === 'partial') {
      splitBinCount += 1;
      const groupElement = first.parentElement;
      const overlay = groupElement?.querySelector<SVGRectElement>('.certainty-range-bar-overlay');
      expect(overlay, `bin ${first.getAttribute('data-bin-index')} crossing a certainty boundary must have an inside overlay`).not.toBeNull();
      const barX = Number(first.getAttribute('x'));
      const barWidth = Number(first.getAttribute('width'));
      const overlayX = Number(overlay?.getAttribute('x'));
      const overlayWidth = Number(overlay?.getAttribute('width'));
      const barRight = barX + barWidth;
      const expectedOverlayX = clampToBar(project(rangeMinimum), barX, barRight);
      const expectedOverlayRight = clampToBar(project(rangeMaximum), barX, barRight);
      expect(overlayX).toBeCloseTo(expectedOverlayX, 10);
      expect(overlayX + overlayWidth).toBeCloseTo(expectedOverlayRight, 10);
      expect(overlay).toHaveClass('certainty-range-bar--inside');
      const boundaryX = [
        ...Array.from(svg.querySelectorAll<SVGLineElement>('.certainty-range-boundary')).map((line) => Number(line.getAttribute('x1'))),
      ].filter(Number.isFinite);
      const alignsToVisibleBoundaryOrBarEdge = [
        [project(rangeMinimum), overlayX],
        [project(rangeMaximum), overlayX + overlayWidth],
      ].every(([projected, overlayEdge]) => {
        const projectedBoundary = projected!;
        const edge = overlayEdge!;
        const visibleBoundary = boundaryX.some((boundary) => Math.abs(edge - boundary) < 1e-6);
        const boundaryInGap = projectedBoundary < barX || projectedBoundary > barRight;
        return visibleBoundary || (boundaryInGap && Math.abs(edge - clampToBar(projectedBoundary, barX, barRight)) < 1e-6);
      });
      expect(alignsToVisibleBoundaryOrBarEdge, `bin ${first.getAttribute('data-bin-index')} must expose an exact boundary edge`).toBe(true);
    }
  }
  expect(splitBinCount).toBeGreaterThan(0);
  return bars;
}

describe('Forecast/Assumption 确定性范围 UI 合同', () => {
  it('当前真实 Forecast 结果显示闭区间概率，并把有限几何、谱系和 trialIndexes 审计绑定到 SVG', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');

    expect(lower.value).toBe('-∞');
    expect(upper.value).toBe('∞');
    expect(within(range).getByRole('status')).toHaveTextContent('闭区间确定性 100.00%');
    expect(within(range).getByRole('status')).toHaveTextContent('-∞ ≤ X ≤ ∞');
    expect(within(range).getByRole('status')).toHaveTextContent('30 / 30 次有效试验');

    await user.clear(lower);
    await user.type(lower, '0.5');
    await user.clear(upper);
    await user.type(upper, '1');

    await waitFor(() => expect(within(range).getByRole('status')).toHaveTextContent(/^闭区间确定性/));
    await waitFor(() => expect(within(chart).getByRole('img', { name: /频率计算结果/ }).querySelector('.certainty-range-marker')).not.toBeNull());
    const svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    const marker = svg.querySelector('.certainty-range-marker');
    const attributes = markerAttributes(marker!);
    expect(attributes).toMatchObject({ minimum: 0.5, maximum: 1, count: 20, totalCount: 30 });
    expect(attributes.probability).toBeCloseTo(attributes.count / attributes.totalCount, 12);
    expect(attributes.probability).toBeCloseTo(2 / 3, 12);
    expect(within(range).getByRole('status')).toHaveTextContent(`闭区间确定性 ${(attributes.probability * 100).toFixed(2)}%`);
    expect(within(range).getByRole('status')).toHaveTextContent(`${attributes.count} / ${attributes.totalCount} 次有效试验`);
    const result = within(range).getByTestId('certainty-range-result');
    expect(markerAttributes(result)).toEqual(attributes);
    expect(svg.querySelectorAll('.certainty-range-boundary')).toHaveLength(2);
    expect(svg.querySelector('.certainty-range-band')).not.toBeNull();
    const geometry = Array.from(marker!.querySelectorAll('*')).flatMap((element) =>
      ['x', 'x1', 'x2', 'y', 'y1', 'y2', 'width', 'height', 'points', 'd']
        .map((attribute) => element.getAttribute(attribute)).filter(Boolean),
    );
    expect(geometry.length).toBeGreaterThan(0);
    expect(geometry.every((value) => !/NaN|Infinity/.test(value!))).toBe(true);
    expect(svg.getAttribute('data-run-id')).toMatch(/^run-/);
    expect(svg.getAttribute('data-model-hash')).toMatch(/^fnv1a64:/);
    expect(svg).toHaveAttribute('data-trial-index-status', 'provided');
    expect(svg).toHaveAttribute('data-trial-index-count', '30');
    expect(svg.getAttribute('data-certainty-minimum')).toBe('0.5');
    expect(svg.getAttribute('data-certainty-maximum')).toBe('1');
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeCloseTo(attributes.probability, 12);

    await user.clear(lower);
    await user.type(lower, '-∞');
    await user.clear(upper);
    await user.type(upper, '∞');
    await waitFor(() => expect(lower.value).toBe('-∞'));
    expect(upper.value).toBe('∞');
    expect(within(range).getByRole('status')).toHaveTextContent('闭区间确定性 100.00%');
    expect(within(range).getByRole('status')).toHaveTextContent('-∞ ≤ X ≤ ∞');
    expect(within(range).getByRole('status')).toHaveTextContent('30 / 30 次有效试验');
    const infiniteSvg = certaintySvg(chart);
    const infiniteMarker = infiniteSvg.querySelector('.certainty-range-marker');
    expect(infiniteMarker).not.toBeNull();
    expect(infiniteMarker).toHaveAttribute('data-certainty-minimum', expect.stringMatching(/^(?:-∞|-Infinity)$/));
    expect(infiniteMarker).toHaveAttribute('data-certainty-maximum', expect.stringMatching(/^(?:∞|Infinity)$/));
    const handles = infiniteSvg.querySelectorAll('.certainty-range-handle[data-certainty-handle-side]');
    expect(handles).toHaveLength(2);
    expect(Array.from(handles).map((handle) => handle.getAttribute('data-certainty-handle-side')))
      .toEqual(['minimum', 'maximum']);
    expect(certaintyDataValues(infiniteSvg).every((value) => value.trim().length > 0 && !/NaN/.test(value))).toBe(true);
    expect(svgGeometryValues(infiniteSvg).every((value) => !/NaN|Infinity/.test(value))).toBe(true);
  });

  it('确定性范围按箱内/下界外/上界外动态着色，跨箱边界必须精确分割并随输入、键盘和恢复同步', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');

    let svg = certaintySvg(chart);
    let bars = certaintyBars(svg);
    expect(bars).toHaveLength(Number(svg.getAttribute('data-bin-count')));
    for (const bar of bars) expectCertaintyBarColor(bar, 'inside');
    expect(svg.querySelector('[data-certainty-color-state="partial"], [data-certainty-color-state="outside"]')).toBeNull();
    const originalBarGeometry = new Map(bars.map((bar) => [
      Number(bar.getAttribute('data-bin-index')),
      ['x', 'y', 'width', 'height'].map((attribute) => Number(bar.getAttribute(attribute))),
    ]));

    await user.clear(lower);
    await user.type(lower, '0.37');
    await user.clear(upper);
    await user.type(upper, '0.63');
    await waitFor(() => {
      expect(certaintySvg(chart)).toHaveAttribute('data-certainty-minimum', '0.37');
      expect(certaintySvg(chart)).toHaveAttribute('data-certainty-maximum', '0.63');
    });
    svg = certaintySvg(chart);
    bars = assertRangeBarMembership(svg);
    const certaintyResult = within(range).getByTestId('certainty-range-result');
    const certaintyCount = Number(certaintyResult.getAttribute('data-certainty-count'));
    const certaintyTotal = Number(certaintyResult.getAttribute('data-certainty-total-count'));
    expect(Number(svg.getAttribute('data-certainty-count'))).toBe(certaintyCount);
    expect(Number(svg.getAttribute('data-certainty-total-count'))).toBe(certaintyTotal);
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeCloseTo(certaintyCount / certaintyTotal, 12);
    expect(bars.some((bar) => bar.getAttribute('data-certainty-color-state') === 'outside')).toBe(true);
    expect(bars.some((bar) => bar.getAttribute('data-certainty-color-state') === 'partial')).toBe(true);
    expect(bars.some((bar) => bar.getAttribute('data-certainty-color-state') === 'inside')).toBe(true);
    for (const bar of bars) {
      const original = originalBarGeometry.get(Number(bar.getAttribute('data-bin-index')))!;
      expect(['x', 'y', 'width', 'height'].map((attribute) => Number(bar.getAttribute(attribute)))).toEqual(original);
    }

    const maximumHandle = certaintyHandle(svg, 'maximum');
    const previousUpper = upper.value;
    maximumHandle.focus();
    fireEvent.keyDown(maximumHandle, { key: 'ArrowLeft', code: 'ArrowLeft' });
    await waitFor(() => expect(upper.value).not.toBe(previousUpper));
    svg = certaintySvg(chart);
    expect(svg.getAttribute('data-certainty-maximum')).toBe(upper.value);
    assertRangeBarMembership(svg);

    for (const view of ['累积', '反向累积'] as const) {
      await user.click(within(chart).getByRole('button', { name: view }));
      const lineSvg = within(chart).getByRole('img', { name: new RegExp(`${view}计算结果`) });
      expect(lineSvg.querySelectorAll('rect.chart-bar[data-certainty-color-state]')).toHaveLength(0);
      expect(lineSvg.querySelector('.certainty-range-bar-overlay')).toBeNull();
    }

    await user.click(within(chart).getByRole('button', { name: '频率' }));
    await user.click(within(chart).getByRole('button', { name: '面积' }));
    let nonColumnSvg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(nonColumnSvg.querySelectorAll('rect.chart-bar[data-certainty-color-state]')).toHaveLength(0);
    expect(nonColumnSvg.querySelector('.certainty-range-bar-overlay')).toBeNull();
    await user.click(within(chart).getByRole('button', { name: '轮廓' }));
    nonColumnSvg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(nonColumnSvg.querySelectorAll('rect.chart-bar[data-certainty-color-state]')).toHaveLength(0);
    expect(nonColumnSvg.querySelector('.certainty-range-bar-overlay')).toBeNull();

    await user.click(within(chart).getByRole('button', { name: '统计量' }));
    expect(chart.querySelector('[data-certainty-color-state]')).toBeNull();
    expect(chart.querySelector('.certainty-range-bar-overlay')).toBeNull();

    await user.clear(lower);
    await user.type(lower, '-∞');
    await user.clear(upper);
    await user.type(upper, '∞');
    await waitFor(() => expect(lower.value).toBe('-∞'));
    expect(upper.value).toBe('∞');
    await user.click(within(chart).getByRole('button', { name: '频率' }));
    await user.click(within(chart).getByRole('button', { name: '柱形' }));
    svg = certaintySvg(chart);
    bars = certaintyBars(svg);
    for (const bar of bars) expectCertaintyBarColor(bar, 'inside');
    expect(svg.querySelector('[data-certainty-color-state="partial"], [data-certainty-color-state="outside"]')).toBeNull();
    expect(within(range).getByRole('status')).toHaveTextContent('闭区间确定性 100.00%');
  });

  it('Forecast/Assumption 均值标记默认开启、可选关闭并在形态切换中保持，其他视图和图表不误渲染', async () => {
    const { user, chart } = await openCompletedChart();
    const meanToggle = () => meanMarkerControl(chart);
    const frequencySvg = () => within(chart).getByRole('img', { name: /频率计算结果/ });
    let svg = frequencySvg();

    expectMeanMarkerControlState(chart, true);
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
    const mean = Number(svg.getAttribute('data-mean'));
    const meanX = Number(svg.getAttribute('data-mean-x'));
    expect(Number.isFinite(mean)).toBe(true);
    expect(Number.isFinite(meanX)).toBe(true);
    const marker = svg.querySelector<SVGGElement>('.distribution-mean-marker');
    expect(marker).not.toBeNull();
    expect(Number(marker!.getAttribute('data-mean'))).toBeCloseTo(mean, 12);
    expect(Number(marker!.getAttribute('data-mean-x'))).toBeCloseTo(meanX, 12);
    const line = marker!.querySelector<SVGLineElement>('line');
    expect(line).not.toBeNull();
    expect(Number(line!.getAttribute('x1'))).toBeCloseTo(meanX, 12);
    expect(Number(line!.getAttribute('x2'))).toBeCloseTo(meanX, 12);
    expect(marker!.querySelector('title')).toHaveTextContent(/均值\s*=/);
    expect(marker!.querySelector('rect[data-mean-label-box="true"]')).not.toBeNull();
    expect(marker!.querySelector('text[data-mean-label-text="true"]')).toHaveTextContent(/均值\s*=/);
    expect(marker).toHaveAttribute('data-label-side');
    expect(chart.querySelector('.chart-legend')).toHaveTextContent(/均值\s*=/);
    const markerGeometry = Array.from(marker!.querySelectorAll('*')).flatMap((element) =>
      ['x', 'x1', 'x2', 'y', 'y1', 'y2', 'width', 'height', 'points', 'd', 'data-mean', 'data-mean-x', 'data-marker-y1', 'data-marker-y2']
        .map((attribute) => element.getAttribute(attribute)).filter((value): value is string => value !== null),
    );
    expect(markerGeometry.length).toBeGreaterThan(0);
    expect(markerGeometry.every((value) => value.trim() !== '' && !/NaN|Infinity/.test(value) && Number.isFinite(Number(value)) || !/^[-+]?\d*\.?\d+(?:e[-+]?\d+)?$/i.test(value))).toBe(true);

    for (const style of ['面积', '轮廓', '柱形'] as const) {
      await user.click(within(chart).getByRole('button', { name: style }));
      svg = frequencySvg();
      expectMeanMarkerControlState(chart, true);
      expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
      const styledMarker = svg.querySelector<SVGGElement>('.distribution-mean-marker');
      expect(styledMarker).not.toBeNull();
      expect(Number(styledMarker!.getAttribute('data-mean'))).toBeCloseTo(mean, 12);
      expect(Number(styledMarker!.getAttribute('data-mean-x'))).toBeCloseTo(meanX, 12);
    }

    for (const view of ['累积', '反向累积'] as const) {
      await user.click(within(chart).getByRole('button', { name: view }));
      let tailSvg = within(chart).getByRole('img', { name: new RegExp(`${view}计算结果`) });
      expectMeanMarkerControlState(chart, true);
      expect(tailSvg).toHaveAttribute('data-mean-marker-visible', 'true');
      expect(tailSvg.querySelector('.distribution-mean-marker')).not.toBeNull();
      await user.click(meanToggle());
      expectMeanMarkerControlState(chart, false);
      tailSvg = within(chart).getByRole('img', { name: new RegExp(`${view}计算结果`) });
      expect(tailSvg).toHaveAttribute('data-mean-marker-visible', 'false');
      expect(tailSvg.querySelector('.distribution-mean-marker')).toBeNull();
      await user.click(meanToggle());
    }

    for (const view of ['统计量', '百分位数'] as const) {
      await user.click(within(chart).getByRole('button', { name: view }));
      expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
      expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
    }

    await user.click(within(chart).getByRole('button', { name: '频率' }));
    expectMeanMarkerControlState(chart, true);
    await user.click(meanToggle());
    expectMeanMarkerControlState(chart, false);
    svg = frequencySvg();
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'false');
    expect(svg.querySelector('.distribution-mean-marker')).toBeNull();
    expect(chart.querySelector('.chart-legend')).not.toHaveTextContent(/均值\s*=/);

    await user.click(within(chart).getByRole('button', { name: '假设' }));
    expectMeanMarkerControlState(chart, false);
    svg = within(chart).getByRole('img', { name: /假设 频率计算结果/ });
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'false');
    await user.click(meanToggle());
    svg = within(chart).getByRole('img', { name: /假设 频率计算结果/ });
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
    expect(svg.querySelector('.distribution-mean-marker')).not.toBeNull();
    expect(chart.querySelector('.chart-legend')).toHaveTextContent(/均值\s*=/);

    for (const chartType of ['敏感性', '散点', '对比'] as const) {
      await user.click(within(chart).getByRole('button', { name: chartType }));
      expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
      expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
      const otherSvg = chart.querySelector('svg.result-chart');
      if (otherSvg) expect(otherSvg).toHaveAttribute('data-mean-marker-visible', 'false');
    }
  });

  it('有限边界使用双虚线并保留可解释的同步 data-* 几何', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');
    await user.clear(lower);
    await user.type(lower, '0.5');
    await user.clear(upper);
    await user.type(upper, '1');

    const svg = await waitFor(() => {
      const current = certaintySvg(chart);
      expect(current.querySelector('.certainty-range-marker')).not.toBeNull();
      return current;
    });
    const boundaries = Array.from(svg.querySelectorAll<SVGLineElement>('.certainty-range-boundary'));
    expect(boundaries).toHaveLength(2);
    expect(boundaries.every((line) => line.classList.contains('certainty-range-boundary')
      && ['minimum', 'maximum'].includes(line.getAttribute('data-certainty-boundary-side') ?? ''))).toBe(true);
    expect(readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8'))
      .toMatch(/\.certainty-range-boundary\s*\{[^}]*stroke-dasharray:\s*4\s+3/);
    expect(boundaries.every((line) => [line.getAttribute('x1'), line.getAttribute('x2'), line.getAttribute('y1'), line.getAttribute('y2')]
      .every((value) => value !== null && Number.isFinite(Number(value))))).toBe(true);
    expect(certaintyDataValues(svg).every((value) => value.trim().length > 0 && !/NaN/.test(value))).toBe(true);
    expect(svgGeometryValues(svg).every((value) => !/NaN|Infinity/.test(value))).toBe(true);
  });

  it('拖动任一手柄后输入、结果和 SVG 同步且不交叉，键盘箭头也能调整边界', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');
    await user.clear(lower);
    await user.type(lower, '0.25');
    await user.clear(upper);
    await user.type(upper, '0.75');
    const svg = await waitFor(() => certaintySvg(chart));
    const minimumHandle = certaintyHandle(svg, 'minimum');
    const maximumHandle = certaintyHandle(svg, 'maximum');
    const marker = svg.querySelector<SVGGElement>('.certainty-range-marker');
    expect(marker).not.toBeNull();
    Object.defineProperty(svg, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, width: 640, height: 290, right: 640, bottom: 290 }),
    });
    const initialLower = lower.value;
    fireEvent.pointerDown(minimumHandle, { pointerId: 1, clientX: 0, clientY: 100, buttons: 1 });
    fireEvent.pointerMove(marker!, { pointerId: 1, clientX: 160, clientY: 100, buttons: 1 });
    fireEvent.pointerUp(marker!, { pointerId: 1, clientX: 160, clientY: 100, buttons: 0 });
    await waitFor(() => expect(lower.value).not.toBe(initialLower));
    expect(Number(lower.value)).toBeLessThanOrEqual(Number(upper.value));
    const afterDrag = certaintySvg(chart);
    expect(afterDrag.getAttribute('data-certainty-minimum')).toBe(lower.value);
    expect(afterDrag.getAttribute('data-certainty-maximum')).toBe(upper.value);
    expect(afterDrag.querySelectorAll('.certainty-range-handle[data-certainty-handle-side]')).toHaveLength(2);

    const initialUpper = upper.value;
    maximumHandle.focus();
    fireEvent.keyDown(maximumHandle, { key: 'ArrowLeft', code: 'ArrowLeft' });
    await waitFor(() => expect(upper.value).not.toBe(initialUpper));
    expect(Number(lower.value)).toBeLessThanOrEqual(Number(upper.value));
    expect(certaintySvg(chart).getAttribute('data-certainty-maximum')).toBe(upper.value);
  });

  it('拖动越过图形端点恢复无穷，且无穷端点向外键盘操作保持 100%', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');
    await user.clear(lower);
    await user.type(lower, '0.25');
    await user.clear(upper);
    await user.type(upper, '0.75');

    let svg = await waitFor(() => certaintySvg(chart));
    Object.defineProperty(svg, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, width: 640, height: 290, right: 640, bottom: 290 }),
    });
    let marker = svg.querySelector<SVGGElement>('.certainty-range-marker');
    const minimumHandle = certaintyHandle(svg, 'minimum');
    const minimumX = Number(minimumHandle.getAttribute('data-certainty-handle-x'));
    fireEvent.pointerDown(minimumHandle, { pointerId: 11, clientX: minimumX, clientY: 100, buttons: 1 });
    fireEvent.pointerMove(marker!, { pointerId: 11, clientX: -20, clientY: 100, buttons: 1 });
    fireEvent.pointerUp(marker!, { pointerId: 11, clientX: -20, clientY: 100, buttons: 0 });
    await waitFor(() => expect(lower.value).toBe('-∞'));

    svg = certaintySvg(chart);
    Object.defineProperty(svg, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, width: 640, height: 290, right: 640, bottom: 290 }),
    });
    marker = svg.querySelector<SVGGElement>('.certainty-range-marker');
    const maximumHandle = certaintyHandle(svg, 'maximum');
    const maximumX = Number(maximumHandle.getAttribute('data-certainty-handle-x'));
    fireEvent.pointerDown(maximumHandle, { pointerId: 12, clientX: maximumX, clientY: 100, buttons: 1 });
    fireEvent.pointerMove(marker!, { pointerId: 12, clientX: 660, clientY: 100, buttons: 1 });
    fireEvent.pointerUp(marker!, { pointerId: 12, clientX: 660, clientY: 100, buttons: 0 });
    await waitFor(() => expect(upper.value).toBe('∞'));
    expect(within(range).getByRole('status')).toHaveTextContent('闭区间确定性 100.00%');
    expect(within(range).getByRole('status')).toHaveTextContent('-∞ ≤ X ≤ ∞');

    const infiniteSvg = certaintySvg(chart);
    const infiniteMinimumHandle = certaintyHandle(infiniteSvg, 'minimum');
    const infiniteMaximumHandle = certaintyHandle(infiniteSvg, 'maximum');
    infiniteMinimumHandle.focus();
    fireEvent.keyDown(infiniteMinimumHandle, { key: 'ArrowLeft', code: 'ArrowLeft' });
    await waitFor(() => expect(lower.value).toBe('-∞'));
    expect(upper.value).toBe('∞');
    expect(within(range).getByRole('status')).toHaveTextContent('闭区间确定性 100.00%');

    infiniteMaximumHandle.focus();
    fireEvent.keyDown(infiniteMaximumHandle, { key: 'ArrowRight', code: 'ArrowRight' });
    await waitFor(() => expect(upper.value).toBe('∞'));
    expect(lower.value).toBe('-∞');
    expect(within(range).getByRole('status')).toHaveTextContent('-∞ ≤ X ≤ ∞');
  });

  it('切换 Forecast 序列和 Assumption 类型时按当前序列重置范围，不沿用旧阈值', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');
    const forecast = within(chart).getByRole('combobox', { name: '预测变量' });

    await user.clear(lower);
    await user.type(lower, '0.5');
    await user.clear(upper);
    await user.type(upper, '0.5');
    await user.selectOptions(forecast, 'range-output-b');
    await waitFor(() => expect(lower.value).toBe('-∞'));
    expect(upper.value).toBe('∞');
    expect(within(range).getByRole('status')).toHaveTextContent('闭区间确定性 100.00%');

    await user.click(within(chart).getByRole('button', { name: '假设' }));
    const assumption = within(chart).getByRole('combobox', { name: '假设变量' });
    expect(assumption).toHaveValue('range-input');
    await waitFor(() => expect(lower.value).toBe('-∞'));
    expect(upper.value).toBe('∞');
    const svg = within(chart).getByRole('img', { name: /假设 频率计算结果/ });
    expect(svg).toHaveAttribute('data-chart-contract', 'simulation-assumption');
    expect(svg).toHaveAttribute('data-trial-index-status', 'provided');
  });

  it('非法范围显示中文诊断，且不生成伪 SVG 范围属性或几何', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const lower = certaintyInput(range, '下界');
    const upper = certaintyInput(range, '上界');

    await user.clear(lower);
    await user.type(lower, '2');
    await user.clear(upper);
    await user.type(upper, '1');

    expect(within(range).getByRole('status')).toHaveTextContent('范围无效');
    expect(within(range).getByRole('status')).toHaveTextContent('下界不能大于上界');
    expectNoCertaintyMarker(chart);

    await user.clear(lower);
    expect(within(range).getByRole('status')).toHaveTextContent('请输入确定性范围的下界和上界');
    expectNoCertaintyMarker(chart);
  });

  it('统计量表格保留当前范围结果，但不生成 SVG 或范围标记', async () => {
    const { user, chart } = await openCompletedChart();
    const range = within(chart).getByRole('region', { name: '确定性范围' });
    const initial = markerAttributes(within(range).getByTestId('certainty-range-result'));

    await user.click(within(chart).getByRole('button', { name: '统计量' }));

    expect(within(chart).getByRole('table', { name: /统计量表$/ })).toBeInTheDocument();
    expect(within(chart).getByRole('region', { name: '确定性范围' })).toBeInTheDocument();
    expect(markerAttributes(within(range).getByTestId('certainty-range-result'))).toEqual(initial);
    expect(within(chart).queryByRole('img', { name: /统计量计算结果/ })).not.toBeInTheDocument();
    expectNoCertaintyMarker(chart);
  });

  it('无结果和未完成运行均不生成伪范围标记', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    let chart = screen.getByRole('dialog', { name: '图表' });
    expect(within(chart).getByText('尚无计算结果')).toBeInTheDocument();
    expect(within(chart).queryByRole('region', { name: '确定性范围' })).not.toBeInTheDocument();
    expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
    expectNoCertaintyMarker(chart);
    await user.click(within(chart).getByRole('button', { name: '关闭' }));

    await user.click(screen.getByRole('button', { name: /单步/ }));
    const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    chart = screen.getByRole('dialog', { name: '图表' });
    expect(within(chart).getByText(/当前运行仅完成 1 \/ 5,000 次试验/)).toBeInTheDocument();
    expect(within(chart).queryByRole('region', { name: '确定性范围' })).not.toBeInTheDocument();
    expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
    expectNoCertaintyMarker(chart);
  });

  it('失败运行不显示范围控件、概率或标记', async () => {
    const user = userEvent.setup();
    render(<App />);
    const file = new File([JSON.stringify(formulaErrorModel)], '确定性范围失败门禁.cbw.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('导入开放模型'), file);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('deterministic-range-error'));
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '1');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(within(control).getByRole('status')).toHaveTextContent('失败'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });

    expect(within(chart).getByText(/当前运行出现 1 个计算错误/)).toBeInTheDocument();
    expect(within(chart).queryByRole('region', { name: '确定性范围' })).not.toBeInTheDocument();
    expect(within(chart).queryByText(/闭区间确定性/)).not.toBeInTheDocument();
    expect(chart.querySelector('[aria-label="显示均值标记"]')).toBeNull();
    expect(chart.querySelector('.distribution-mean-marker')).toBeNull();
    expectNoCertaintyMarker(chart);
  });
});
