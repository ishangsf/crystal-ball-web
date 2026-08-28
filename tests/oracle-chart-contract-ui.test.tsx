/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App, { normalizeDevelopmentAcceptanceRasterRootStyle } from '../src/App';

afterEach(cleanup);

async function openReplay(path: string, fileName: string, modelId: string, source = readFileSync(path, 'utf8')) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([source], fileName, { type: 'application/json' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(modelId));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '频数' }));
  return { chart, user };
}

function expectBoundedOracleMeanLabel(svg: SVGSVGElement) {
  expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
  const marker = svg.querySelector<SVGGElement>('g.distribution-mean-marker')!;
  expect(marker).not.toBeNull();
  expect(marker.querySelector('line')).not.toBeNull();
  expect(marker.querySelector('rect[data-mean-label-box="true"]')).not.toBeNull();
  expect(marker.querySelector('text[data-mean-label-text="true"]')).toHaveTextContent(/平均值\s*=/);
  const plotX = Number(svg.getAttribute('data-plot-x'));
  const plotY = Number(svg.getAttribute('data-plot-y'));
  const plotWidth = Number(svg.getAttribute('data-plot-width'));
  const plotHeight = Number(svg.getAttribute('data-plot-height'));
  const x = Number(marker.getAttribute('data-label-x'));
  const y = Number(marker.getAttribute('data-label-y'));
  const width = Number(marker.getAttribute('data-label-width'));
  const height = Number(marker.getAttribute('data-label-height'));
  expect([plotX, plotY, plotWidth, plotHeight, x, y, width, height].every(Number.isFinite)).toBe(true);
  expect(x).toBeGreaterThanOrEqual(plotX);
  expect(y).toBeGreaterThanOrEqual(plotY);
  expect(x + width).toBeLessThanOrEqual(plotX + plotWidth);
  expect(y + height).toBeLessThanOrEqual(plotY + plotHeight);
}

describe('oracleChartContract 浏览器消费门禁', () => {
  it('Cell Phone 使用证据绑定的 upper-exclusive 2.8σ/50箱合同且不声明 RGBA parity', async () => {
    const { chart, user } = await openReplay('artifacts/cell-phone-oracle-external-sequence-replay.cbw.json', 'cell-phone-oracle-external-sequence-replay.cbw.json', 'cell-phone');
    let svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-bound', 'true');
    expect(svg).toHaveAttribute('data-oracle-chart-contract-version', '1.1.0');
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-id', 'EX-CELL-PHONE-GFX-BASELINE-MODEL-D15-1000-SEED-999-BELOW');
    expect(svg).toHaveAttribute('data-display-include-maximum', 'false');
    expect(svg).toHaveAttribute('data-display-standard-deviations', '2.8');
    expect(svg).toHaveAttribute('data-bin-count', '50');
    expect(svg).toHaveAttribute('data-displayed-trials', '980');
    expect(svg).toHaveAttribute('data-below-range', '19');
    expect(svg).toHaveAttribute('data-above-range', '1');
    expect(svg).toHaveAttribute('data-oracle-native-crop-width', '700');
    expect(svg).toHaveAttribute('data-oracle-native-crop-height', '385');
    expect(svg).toHaveAttribute('viewBox', '0 0 700 385');
    expect(svg).toHaveAttribute('data-view-box', '0 0 700 385');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-700x385-v1');
    expect(svg).toHaveAttribute('data-plot-x', '74');
    expect(svg).toHaveAttribute('data-plot-y', '17');
    expect(svg).toHaveAttribute('data-plot-width', '561');
    expect(svg).toHaveAttribute('data-plot-height', '282');
    expect(svg).toHaveAttribute('data-plot-baseline', '299');
    const frequencyFrame = svg.querySelector('.distribution-plot-background')!;
    expect(frequencyFrame).toHaveAttribute('x', '73');
    expect(frequencyFrame).toHaveAttribute('y', '16');
    expect(frequencyFrame).toHaveAttribute('width', '562');
    expect(frequencyFrame).toHaveAttribute('height', '283');
    expectBoundedOracleMeanLabel(svg);
    expect(svg).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(svg.outerHTML).not.toMatch(/rgba-pixel-parity|strict-pixel-parity|oracle-gold/i);

    const footer = within(chart).getByRole('group', { name: '确定性范围' });
    expect(within(chart).getAllByRole('group', { name: '确定性范围' })).toHaveLength(1);
    expect(chart.querySelector('section.certainty-range')).toBeNull();
    expect(footer).toHaveAttribute('data-layout-profile', 'oracle-cb-11.1-forecast-content-700x385-v1');
    expect(footer).toHaveAttribute('data-panel-bottom', '343');
    expect(footer).toHaveAttribute('data-footer-top', '344');
    expect(footer).toHaveAttribute('data-footer-bottom', '384');
    expect(footer.querySelector('.oracle-certainty-footer__panel-border')).toHaveAttribute('d', 'M16 0 V343 H682 V0');
    const footerBackground = footer.querySelector('.oracle-certainty-footer__background')!;
    expect(footerBackground).toHaveAttribute('x', '8');
    expect(footerBackground).toHaveAttribute('y', '344');
    expect(footerBackground).toHaveAttribute('width', '684');
    expect(footerBackground).toHaveAttribute('height', '33');
    expect(footer.querySelector('.oracle-certainty-footer__arrow--left')).toHaveAttribute('d', 'M12 351 L22 359 L12 367 Z');
    expect(footer.querySelector('.oracle-certainty-footer__arrow--right')).toHaveAttribute('d', 'M502 351 L493 359 L502 367 Z');
    const lower = within(footer).getByRole('textbox', { name: '确定性范围下界' });
    const upper = within(footer).getByRole('textbox', { name: '确定性范围上界' });
    expect(lower).toHaveAttribute('data-input-x', '29');
    expect(lower).toHaveAttribute('data-input-y', '349');
    expect(lower).toHaveAttribute('data-input-width', '145');
    expect(lower).toHaveTextContent('-∞');
    expect(upper).toHaveAttribute('data-input-x', '512');
    expect(upper).toHaveAttribute('data-input-y', '349');
    expect(upper).toHaveAttribute('data-input-width', '145');
    expect(upper).toHaveTextContent('∞');
    expect(within(footer).getByRole('status')).toHaveTextContent('100.00');

    const initialStates = Array.from(svg.querySelectorAll('[data-certainty-color-state]'), (node) => node.getAttribute('data-certainty-color-state'));
    await user.click(lower);
    await user.keyboard('0');
    await user.click(upper);
    await user.keyboard('5');
    await waitFor(() => {
      svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
      expect(svg).toHaveAttribute('data-certainty-minimum', '0');
      expect(svg).toHaveAttribute('data-certainty-maximum', '5');
    });
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeGreaterThan(0);
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeLessThan(1);
    expect(Array.from(svg.querySelectorAll('[data-certainty-color-state]'), (node) => node.getAttribute('data-certainty-color-state'))).not.toEqual(initialStates);
    expect(within(chart).getAllByRole('group', { name: '确定性范围' })).toHaveLength(1);

    const raster = svg.cloneNode(true) as SVGSVGElement;
    raster.setAttribute('width', '700');
    raster.setAttribute('height', '385');
    normalizeDevelopmentAcceptanceRasterRootStyle(raster, 700, 385);
    const serialized = new XMLSerializer().serializeToString(raster);
    expect(serialized).toContain('viewBox="0 0 700 385"');
    expect(serialized).toContain('width="700"');
    expect(serialized).toContain('height="385"');
    expect(serialized).toContain('oracle-certainty-footer');

    for (const view of ['累积', '反向累积'] as const) {
      await user.click(within(chart).getByRole('button', { name: view }));
      svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
      expect(svg).toHaveAttribute('viewBox', '0 0 700 385');
      expect(svg).toHaveAttribute('data-plot-x', '74');
      expect(svg).toHaveAttribute('data-plot-y', '17');
      expect(svg).toHaveAttribute('data-plot-width', '545');
      expect(svg).toHaveAttribute('data-plot-height', '282');
      expect(svg).toHaveAttribute('data-plot-baseline', '299');
      const frame = svg.querySelector('.distribution-plot-background')!;
      expect(frame).toHaveAttribute('x', '73');
      expect(frame).toHaveAttribute('y', '16');
      expect(frame).toHaveAttribute('width', '546');
      expect(frame).toHaveAttribute('height', '283');
      expect(within(chart).getAllByRole('group', { name: '确定性范围' })).toHaveLength(1);
    }
  });

  it('GJB 1000 保持 includeMaximum=true、674×364 和完整计数', async () => {
    const { chart } = await openReplay('artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json', 'gjb5000b-oracle-external-sequence-replay.cbw.json', 'gjb-defect-density-quantification');
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-bound', 'true');
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-id', 'gjb5000b-oracle-graphical-conformance-1000');
    expect(svg).toHaveAttribute('data-display-include-maximum', 'true');
    expect(svg).toHaveAttribute('data-oracle-native-crop-width', '674');
    expect(svg).toHaveAttribute('data-oracle-native-crop-height', '364');
    expect(svg).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-674x364-v1');
    expect(svg.querySelector('.oracle-certainty-footer')).toBeNull();
    expect(svg).toHaveAttribute('data-bin-count', '50');
    const total = Number(svg.getAttribute('data-displayed-trials')) + Number(svg.getAttribute('data-below-range')) + Number(svg.getAttribute('data-above-range'));
    expect(total).toBe(1000);
    expect(svg.outerHTML).not.toMatch(/rgba-pixel-parity|strict-pixel-parity|oracle-gold/i);
  });

  it('Sales Projection 使用独立708×385 profile、单一SVG确定性控件及有限动态分区', async () => {
    const { chart, user } = await openReplay('artifacts/sales-projection-oracle-external-sequence-replay.cbw.json', 'sales-projection-oracle-external-sequence-replay.cbw.json', 'sales-projection');
    let svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 708 385');
    expect(svg).toHaveAttribute('data-view-box', '0 0 708 385');
    expect(svg).toHaveAttribute('data-oracle-chart-contract-version', '1.1.0');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-708x385-v1');
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-id', 'EX-SALES-PROJECTION-GFX-BASELINE-MODEL-F15-1000-SEED-999-BELOW');
    expect(svg).toHaveAttribute('data-oracle-native-crop-width', '708');
    expect(svg).toHaveAttribute('data-oracle-native-crop-height', '385');
    expect(svg).toHaveAttribute('data-display-include-maximum', 'true');
    expect(svg).toHaveAttribute('data-display-standard-deviations', '2.8');
    expect(svg).toHaveAttribute('data-bin-count', '50');
    expectBoundedOracleMeanLabel(svg);
    expect(svg).toHaveAttribute('data-plot-x', '74');
    expect(svg).toHaveAttribute('data-plot-y', '13');
    expect(svg).toHaveAttribute('data-plot-width', '569');
    expect(svg).toHaveAttribute('data-plot-height', '300');
    expect(svg).toHaveAttribute('data-plot-baseline', '313');
    expect(Array.from(svg.querySelectorAll('[data-point-x], [data-point-y], [x], [y]')).flatMap((node) => ['data-point-x', 'data-point-y', 'x', 'y'].map((name) => node.getAttribute(name)).filter((value): value is string => value !== null)).every((value) => Number.isFinite(Number(value)))).toBe(true);

    const footer = within(chart).getByRole('group', { name: '确定性范围' });
    expect(within(chart).getAllByRole('group', { name: '确定性范围' })).toHaveLength(1);
    expect(chart.querySelector('section.certainty-range')).toBeNull();
    expect(footer).toHaveAttribute('data-layout-profile', 'oracle-cb-11.1-forecast-content-708x385-v1');
    expect(footer.querySelector('.oracle-certainty-footer__panel-border')).toHaveAttribute('d', 'M16 0 V343 H690 V0');
    expect(footer.querySelector('.oracle-certainty-footer__background')).toHaveAttribute('width', '692');
    expect(footer.querySelector('.oracle-certainty-footer__arrow--right')).toHaveAttribute('d', 'M510 351 L501 359 L510 367 Z');
    const lower = within(footer).getByRole('textbox', { name: '确定性范围下界' });
    const upper = within(footer).getByRole('textbox', { name: '确定性范围上界' });
    expect(lower).toHaveTextContent('-∞');
    expect(upper).toHaveTextContent('∞');
    expect(within(footer).getByRole('status')).toHaveTextContent('100.00');
    await user.click(lower);
    await user.keyboard('18000000');
    await user.click(upper);
    await user.keyboard('22000000');
    await waitFor(() => {
      svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
      expect(svg).toHaveAttribute('data-certainty-minimum', '18000000');
      expect(svg).toHaveAttribute('data-certainty-maximum', '22000000');
    });
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeGreaterThan(0);
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeLessThan(1);
    expect(svg.querySelector('[data-certainty-color-state="inside"]')).not.toBeNull();
    expect(svg.querySelector('[data-certainty-color-state="outside"]')).not.toBeNull();
    expect(svg.querySelectorAll('.certainty-range-handle[data-certainty-handle-side]')).toHaveLength(2);
    expect(svg.outerHTML).not.toMatch(/rgba-pixel-parity|strict-pixel-parity|oracle-gold/i);
  });

  it('ROI 合同强制 percentage 标签，三类分布图显示 Oracle 均值标记且表格视图隐藏', async () => {
    const path = 'artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json';
    const source = readFileSync(path, 'utf8');
    const { chart, user: replayUser } = await openReplay(path, 'roi-irr-oracle-external-forecast-sequence.cbw.json', 'return-on-investment-irr-oracle-reference', source);
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-bound', 'true');
    expect(svg).toHaveAttribute('data-value-label-format', 'percentage');
    expect(svg.querySelectorAll('.chart-axis-tick--x text').length).toBeGreaterThan(0);
    expect(Array.from(svg.querySelectorAll('.chart-axis-tick--x text'), (node) => node.textContent ?? '').some((label) => label.includes('%'))).toBe(true);
    expectBoundedOracleMeanLabel(svg);

    for (const view of ['累积', '反向累积'] as const) {
      await replayUser.click(within(chart).getByRole('button', { name: view }));
      expectBoundedOracleMeanLabel(chart.querySelector<SVGSVGElement>('svg.result-chart')!);
    }
    for (const view of ['统计量', '百分位数'] as const) {
      await replayUser.click(within(chart).getByRole('button', { name: view }));
      expect(chart.querySelector('g.distribution-mean-marker')).toBeNull();
    }
    cleanup();

    const invalid = JSON.parse(source);
    invalid.results.simulation.oracleChartContract.valueLabelFormat = 'currency';
    const user = userEvent.setup();
    render(<App />);
    await user.upload(screen.getByLabelText('导入开放模型'), new File([JSON.stringify(invalid)], 'roi-invalid-value-label.cbw.json', { type: 'application/json' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/oracleChartContract|valueLabelFormat|图形合同/);
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const invalidChart = screen.getByRole('dialog', { name: '图表' });
    expect(within(invalidChart).getByText('尚无计算结果')).toBeInTheDocument();
    expect(invalidChart.querySelector('svg.result-chart')).toBeNull();
  });

  it('通用证据轴刻度逐值驱动 SVG，未携带字段的旧合同仍保留自动轴', async () => {
    const path = 'artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json';
    const document = JSON.parse(readFileSync(path, 'utf8'));
    document.results.simulation.oracleChartContract.xAxisTicks = { minimum: 0.32, maximum: 0.68, step: 0.04 };
    document.results.simulation.oracleChartContract.frequencyAxisTicks = { minimum: 0, maximum: 52, step: 4 };
    const { chart } = await openReplay(path, 'generic-axis-contract.cbw.json', 'return-on-investment-irr-oracle-reference', JSON.stringify(document));
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-x-axis-minimum', '0.32');
    expect(svg).toHaveAttribute('data-x-axis-maximum', '0.68');
    expect(svg).toHaveAttribute('data-x-axis-tick-step', '0.04');
    expect(svg).toHaveAttribute('data-count-axis-minimum', '0');
    expect(svg).toHaveAttribute('data-count-axis-maximum', '52');
    expect(svg).toHaveAttribute('data-count-axis-tick-step', '4');
    expect(Array.from(svg.querySelectorAll('.chart-axis-tick--x text'), (node) => node.textContent)).toEqual(['32%', '36%', '40%', '44%', '48%', '52%', '56%', '60%', '64%', '68%']);
    expect(Array.from(svg.querySelectorAll('.chart-axis-tick--right text'), (node) => node.textContent)).toEqual(['0', '4', '8', '12', '16', '20', '24', '28', '32', '36', '40', '44', '48', '52']);
    const bars = Array.from(svg.querySelectorAll<SVGRectElement>('rect.chart-bar'));
    expect(bars).toHaveLength(50);
    const displayMinimum = Number(bars[0]!.getAttribute('data-bin-minimum'));
    const displayMaximum = Number(bars.at(-1)!.getAttribute('data-bin-maximum'));
    const plotX = Number(svg.getAttribute('data-plot-x'));
    const plotWidth = Number(svg.getAttribute('data-plot-width'));
    expect([displayMinimum, displayMaximum, plotX, plotWidth].every(Number.isFinite)).toBe(true);
    expect(displayMinimum).toBeLessThan(0.32);
    expect(displayMaximum).toBeGreaterThan(0.68);
    const xTicks = Array.from(svg.querySelectorAll<SVGGElement>('.chart-axis-tick--x'), (node) => ({
      value: Number(node.getAttribute('data-axis-value')),
      x: Number(node.getAttribute('data-axis-x')),
    }));
    expect(xTicks.every(({ value, x }) => Number.isFinite(value) && Number.isFinite(x))).toBe(true);
    expect(xTicks.every((tick, index) => index === 0 || tick.value > xTicks[index - 1]!.value && tick.x > xTicks[index - 1]!.x)).toBe(true);
    for (const tick of xTicks) {
      const expectedX = plotX + (tick.value - displayMinimum) / (displayMaximum - displayMinimum) * plotWidth;
      expect(tick.x).toBeCloseTo(expectedX, 10);
      expect(tick.x).toBeGreaterThan(plotX);
      expect(tick.x).toBeLessThan(plotX + plotWidth);
    }
    expect(xTicks[0]!.x).toBeCloseTo(101.96, 1);
    expect(xTicks.at(-1)!.x).toBeCloseTo(602.82, 1);
    cleanup();

    const legacy = await openReplay('artifacts/cell-phone-oracle-external-sequence-replay.cbw.json', 'legacy-auto-axis.cbw.json', 'cell-phone');
    const legacySvg = legacy.chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(legacySvg).not.toHaveAttribute('data-x-axis-minimum');
    expect(legacySvg).not.toHaveAttribute('data-x-axis-maximum');
    expect(legacySvg).not.toHaveAttribute('data-x-axis-tick-step');
    expect(legacySvg).not.toHaveAttribute('data-count-axis-minimum');
  });

  it('v1.0 回放保持旧布局且不误用 700×385 profile/footer', async () => {
    const path = 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json';
    const document = JSON.parse(readFileSync(path, 'utf8')) as {
      results: { simulation: { oracleChartContract: { version: string; layoutProfileId?: string } } };
    };
    document.results.simulation.oracleChartContract.version = '1.0.0';
    delete document.results.simulation.oracleChartContract.layoutProfileId;
    const { chart } = await openReplay(path, 'cell-phone-oracle-v1-fallback.cbw.json', 'cell-phone', JSON.stringify(document));
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-oracle-chart-contract-version', '1.0.0');
    expect(svg).not.toHaveAttribute('data-oracle-chart-layout-profile');
    expect(svg).not.toHaveAttribute('viewBox', '0 0 700 385');
    expect(svg).not.toHaveAttribute('data-view-box', '0 0 700 385');
    expect(svg.querySelector('.oracle-certainty-footer')).toBeNull();
    expect(within(chart).getByRole('region', { name: '确定性范围' })).toBeInTheDocument();
  });
});
