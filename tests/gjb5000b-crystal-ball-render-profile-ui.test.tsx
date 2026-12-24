/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App, { normalizeDevelopmentAcceptanceRasterRootStyle } from '../src/App';
import { buildDisplayDistributionView } from '../src/engine/statistics';
import { parseOpenModelDocument } from '../src/model/openModel';

const replayPath = resolve(process.cwd(), 'artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json');
const replayJson = readFileSync(replayPath, 'utf8');
const stylesSource = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
const replay = parseOpenModelDocument(replayJson).results.simulation!;
const expectedBins = buildDisplayDistributionView(replay.forecasts['gjb-dd-f1']!.values, 'frequency', 50, 2.8).bins;

afterEach(cleanup);

function numericGeometryIsFinite(svg: SVGSVGElement): boolean {
  return Array.from(svg.querySelectorAll('*')).flatMap((element) =>
    ['x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height', 'points', 'd']
      .map((attribute) => element.getAttribute(attribute))
      .filter((value): value is string => Boolean(value)),
  ).every((value) => !/NaN|Infinity/.test(value));
}

function readBinCounts(svg: SVGSVGElement): number[] {
  return Array.from(svg.querySelectorAll<SVGRectElement>('rect.chart-bar'))
    .map((bar) => Number(bar.getAttribute('data-bin-count')));
}

function distributionSvg(chart: HTMLElement): SVGSVGElement {
  const svg = chart.querySelector<SVGSVGElement>('svg.result-chart');
  expect(svg).not.toBeNull();
  return svg!;
}

async function openReplayChart() {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(
    screen.getByLabelText('导入开放模型'),
    new File([replayJson], 'gjb5000b-oracle-external-sequence-replay.cbw.json', { type: 'application/json' }),
  );
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' }))
    .toHaveValue('gjb-defect-density-quantification'));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

describe('GJB 5000B Crystal Ball 11.1 兼容渲染配置', () => {
  it('external-sequence 自动启用 Oracle 图形兼容配置与百分比标签，且明确标注仅图形兼容', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.upload(
      screen.getByLabelText('导入开放模型'),
      new File([replayJson], 'gjb5000b-oracle-external-sequence-replay.cbw.json', { type: 'application/json' }),
    );
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' }))
      .toHaveValue('gjb-defect-density-quantification'));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));

    expect(within(chart).queryByRole('combobox', { name: '渲染配置' })).not.toBeInTheDocument();
    expect(within(chart).queryByRole('combobox', { name: '数值标签格式' })).not.toBeInTheDocument();

    let compatibilitySvg = distributionSvg(chart);
    expect(compatibilitySvg).toHaveAttribute('data-render-profile', 'oracle-crystal-ball-11.1');
    expect(compatibilitySvg).toHaveAttribute('data-value-label-format', 'percentage');
    expect(compatibilitySvg).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(compatibilitySvg).toHaveAttribute('data-plot-x', '72');
    expect(compatibilitySvg).toHaveAttribute('data-plot-y', '41');
    expect(compatibilitySvg).toHaveAttribute('data-plot-width', '540');
    expect(compatibilitySvg).toHaveAttribute('data-plot-height', '291');
    expect(compatibilitySvg).toHaveAttribute('data-plot-baseline', '332');
    expect(compatibilitySvg).toHaveAttribute('data-canvas-color', '#F0F0F0');
    expect(compatibilitySvg).toHaveAttribute('data-plot-background-color', '#FFFFF2');
    expect(compatibilitySvg).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    expect(compatibilitySvg).toHaveAttribute('data-oracle-replay-available', 'true');
    expect(compatibilitySvg).toHaveAttribute('data-oracle-chart-evidence-bound', 'true');
    expect(compatibilitySvg).toHaveAttribute('data-oracle-chart-contract-version', '1.1.0');
    expect(compatibilitySvg).toHaveAttribute('data-oracle-chart-evidence-id', 'gjb5000b-oracle-graphical-conformance-1000');
    expect(compatibilitySvg).toHaveAttribute('data-display-include-maximum', 'true');
    expect(compatibilitySvg).toHaveAttribute('data-oracle-native-crop-width', '674');
    expect(compatibilitySvg).toHaveAttribute('data-oracle-native-crop-height', '364');
    const compatibilityFrame = compatibilitySvg.querySelector<SVGRectElement>('.compatibility-canvas-background');
    expect(compatibilityFrame).toMatchObject({
      outerHTML: expect.stringMatching(/x="0" y="0" width="674" height="364" fill="#F0F0F0".*data-profile-canvas-background="oracle-crystal-ball-11\.1"/),
    });
    expect(stylesSource).toMatch(/\.result-chart\[data-render-profile="oracle-crystal-ball-11\.1"\] \.compatibility-canvas-background\s*\{[^}]*stroke:\s*#787878;[^}]*stroke-width:\s*1;/);
    expect(compatibilitySvg.querySelector('.axis-title')).toBeNull();
    expect(compatibilitySvg.querySelector('.distribution-profile-title')).not.toBeNull();
    expect(compatibilitySvg.querySelector('.distribution-baseline-handles')).not.toBeNull();
    expect(compatibilitySvg).toHaveAttribute('data-mean-marker-visible', 'true');
    expect(compatibilitySvg.querySelector('.distribution-mean-marker')).not.toBeNull();
    expect(chart.querySelector('.chart-render-source')).toHaveTextContent('Oracle 回放 · 已绑定图形合同');
    expect(chart.querySelector('.chart-render-source')).toHaveAttribute('aria-label', 'Oracle 外部序列回放；已绑定经校验的图形显示合同，不改变计算。');
    expect(chart.querySelector('.chart-render-source')).toHaveAttribute('title', '当前结果包含已载入的外部序列回放和经校验的图形显示合同。合同只确定分箱与显示边界，不重新采样、不改写序列，也不自动宣称逐像素一致。');
    expect(chart.querySelector('.chart-render-source')).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    expect(chart.querySelector('.chart-render-source')).toHaveAttribute('data-oracle-replay-available', 'true');
    expect(chart.querySelector('.chart-render-source')).toHaveAttribute('data-oracle-chart-evidence-bound', 'true');
    const meanToggle = within(chart).getByLabelText('显示均值标记');
    if (meanToggle instanceof HTMLInputElement) expect(meanToggle).toBeChecked();
    else expect(meanToggle).toHaveAttribute('aria-pressed', 'true');
    const initialCompatibilityMean = compatibilitySvg.querySelector('.distribution-mean-marker');
    expect(initialCompatibilityMean?.querySelector('line')).not.toBeNull();
    expect(initialCompatibilityMean?.querySelector('title')).toHaveTextContent('平均值 = 6.07%');
    expect(initialCompatibilityMean?.querySelector('rect[data-mean-label-box="true"]')).not.toBeNull();
    expect(initialCompatibilityMean?.querySelector('text[data-mean-label-text="true"]')).toHaveTextContent('平均值 = 6.07%');
    expect(initialCompatibilityMean).toHaveAttribute('data-label-side');
    expect(chart.querySelector('.chart-legend')).toHaveTextContent('平均值 = 6.07%');
    expect(compatibilitySvg.querySelector('.chart-y-axis-title')).toHaveAttribute('data-axis-title-x', '14');
    expect(compatibilitySvg.querySelector('.chart-y-axis-title')).toHaveAttribute('data-axis-title-y', '182');
    expect(Array.from(compatibilitySvg.querySelectorAll('.chart-axis-tick--x text')).map((tick) => tick.textContent))
      .toEqual(['4.00%', '5.00%', '6.00%', '7.00%', '8.00%']);
    expect(readBinCounts(compatibilitySvg)).toEqual(expectedBins.map((bin) => bin.count));
    expect(readBinCounts(compatibilitySvg)).toHaveLength(50);
    expect(readBinCounts(compatibilitySvg).reduce((sum, count) => sum + count, 0)).toBe(997);
    expect(readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8'))
      .toMatch(/acceptanceRasterSourceSignature[\s\S]*showMeanMarker/);

    // Explicitly re-render after the mean toggle while keeping the automatic
    // compatibility profile; switching profiles remains covered below.
    compatibilitySvg = distributionSvg(chart);
    expect(compatibilitySvg).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(compatibilitySvg).toHaveAttribute('data-plot-x', '72');
    expect(compatibilitySvg).toHaveAttribute('data-plot-y', '41');
    expect(compatibilitySvg).toHaveAttribute('data-plot-width', '540');
    expect(compatibilitySvg).toHaveAttribute('data-plot-height', '291');
    expect(compatibilitySvg).toHaveAttribute('data-plot-baseline', '332');
    expect(compatibilitySvg).toHaveAttribute('data-canvas-color', '#F0F0F0');
    expect(compatibilitySvg).toHaveAttribute('data-plot-background-color', '#FFFFF2');
    expect(compatibilitySvg.querySelector('.compatibility-canvas-background')).toMatchObject({
      outerHTML: expect.stringMatching(/fill="#F0F0F0".*data-profile-canvas-background="oracle-crystal-ball-11\.1"/),
    });
    expect(compatibilitySvg.querySelector('.axis-title')).toBeNull();
    expect(compatibilitySvg).toHaveAttribute('data-run-id', replay.runId);
    expect(compatibilitySvg).toHaveAttribute('data-model-hash', replay.modelHash);
    expect(compatibilitySvg).toHaveAttribute('data-completed-trials', '1000');
    expect(compatibilitySvg).toHaveAttribute('data-displayed-trials', '997');
    expect(compatibilitySvg).toHaveAttribute('data-below-range', '3');
    expect(compatibilitySvg).toHaveAttribute('data-above-range', '0');
    const profileTitle = compatibilitySvg.querySelector('.distribution-profile-title');
    expect(profileTitle).toHaveTextContent('需求评审缺陷密度');
    expect(profileTitle).toHaveAttribute('data-title-role', 'forecast-name');
    expect(profileTitle).toHaveAttribute('data-title-x', '342.5');
    expect(profileTitle).toHaveAttribute('data-title-y', '15');
    expect(profileTitle).toHaveAttribute('x', '342.5');
    expect(profileTitle).toHaveAttribute('y', '15');
    expect(profileTitle).toHaveAttribute('text-anchor', 'middle');
    const compatibilityMean = compatibilitySvg.querySelector('.distribution-mean-marker');
    expect(compatibilityMean?.querySelector('line')).not.toBeNull();
    expect(compatibilityMean?.querySelector('title')).toHaveTextContent('平均值 = 6.07%');
    expect(compatibilityMean).not.toBeNull();
    expect(compatibilityMean!).toHaveAttribute('data-marker-y1', '32');
    expect(compatibilityMean!).toHaveAttribute('data-marker-y2', '332');
    expect(compatibilityMean?.querySelector('rect[data-mean-label-box="true"]')).not.toBeNull();
    expect(compatibilityMean?.querySelector('text[data-mean-label-text="true"]')).toHaveTextContent('平均值 = 6.07%');
    expect(compatibilityMean).toHaveAttribute('data-label-side');
    expect(chart.querySelector('.chart-legend')).toHaveTextContent('平均值 = 6.07%');

    const countAxis = compatibilitySvg.querySelector('g[data-axis-kind="right-count"]');
    expect(countAxis).toHaveAttribute('data-axis-maximum', '48');
    expect(countAxis).toHaveAttribute('data-axis-tick-step', '4');
    const countTicks = Array.from(countAxis!.querySelectorAll<SVGGElement>('.chart-axis-tick--right'));
    expect(countTicks.map((tick) => Number(tick.getAttribute('data-axis-value'))))
      .toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48]);
    expect(countTicks.every((tick) => Number.isFinite(Number(tick.getAttribute('data-axis-y'))))).toBe(true);
    const probabilityAxis = compatibilitySvg.querySelector('g[data-axis-kind="left"]');
    expect(probabilityAxis).toHaveAttribute('data-axis-maximum', '0.048');
    expect(probabilityAxis).toHaveAttribute('data-axis-tick-step', '0.01');
    const compatibilityLeftTitle = compatibilitySvg.querySelector('.chart-y-axis-title:not(.chart-y-axis-title--right)');
    const compatibilityRightTitle = compatibilitySvg.querySelector('.chart-y-axis-title--right');
    expect(compatibilityLeftTitle).toHaveAttribute('data-axis-title-side', 'left');
    expect(compatibilityLeftTitle).toHaveAttribute('data-axis-title-x', '14');
    expect(compatibilityLeftTitle).toHaveAttribute('data-axis-title-y', '182');
    expect(compatibilityLeftTitle).toHaveAttribute('transform', 'rotate(-90 14 182)');
    expect(compatibilityLeftTitle).toHaveTextContent('概率');
    expect(compatibilityRightTitle).toHaveAttribute('data-axis-title-side', 'right');
    expect(compatibilityRightTitle).toHaveAttribute('data-axis-title-x', '660');
    expect(compatibilityRightTitle).toHaveAttribute('data-axis-title-y', '182');
    expect(compatibilityRightTitle).toHaveAttribute('transform', 'rotate(90 660 182)');
    expect(compatibilityRightTitle).toHaveTextContent('频数');
    const leftTickLabels = Array.from(compatibilitySvg.querySelectorAll<SVGTextElement>('.chart-axis-label--left'));
    expect(leftTickLabels.every((label) => label.getAttribute('x') === label.getAttribute('data-axis-x')
      && label.getAttribute('y') === label.getAttribute('data-axis-y')
      && label.getAttribute('data-axis-x') === '47')).toBe(true);
    const rightTickLabels = Array.from(compatibilitySvg.querySelectorAll<SVGTextElement>('.chart-axis-label--right'));
    expect(rightTickLabels.every((label) => label.getAttribute('x') === label.getAttribute('data-axis-x')
      && label.getAttribute('y') === label.getAttribute('data-axis-y')
      && label.getAttribute('data-axis-x') === '637')).toBe(true);
    const xTickLabels = Array.from(compatibilitySvg.querySelectorAll<SVGTextElement>('.chart-axis-label--x'));
    expect(xTickLabels.every((label) => label.getAttribute('x') === label.getAttribute('data-axis-x')
      && label.getAttribute('y') === label.getAttribute('data-axis-y')
      && label.getAttribute('data-axis-y') === '351')).toBe(true);
    expect(Array.from(compatibilitySvg.querySelectorAll('.chart-axis-tick--x text')).map((tick) => tick.textContent))
      .toEqual(['4.00%', '5.00%', '6.00%', '7.00%', '8.00%']);
    const compatibilityBars = Array.from(compatibilitySvg.querySelectorAll<SVGRectElement>('rect.chart-bar'));
    const compatibilityCounts = readBinCounts(compatibilitySvg);
    expect(compatibilityCounts).toEqual(expectedBins.map((bin) => bin.count));
    expect(Math.max(...compatibilityCounts)).toBe(47);
    expect(compatibilityBars).toHaveLength(50);
    expect(Number(compatibilityBars[0]!.getAttribute('x'))).toBeCloseTo(72, 12);
    expect(Number(compatibilityBars.at(-1)!.getAttribute('x'))).toBeCloseTo(601.2, 12);
    expect(Number(compatibilityBars.at(-1)!.getAttribute('x'))
      + Number(compatibilityBars.at(-1)!.getAttribute('width'))).toBeCloseTo(611, 12);
    expect(compatibilityBars.every((bar) => {
      const x = Number(bar.getAttribute('x'));
      const y = Number(bar.getAttribute('y'));
      const width = Number(bar.getAttribute('width'));
      const height = Number(bar.getAttribute('height'));
      return [x, y, width, height].every(Number.isFinite)
        && x >= 72 && x + width <= 612 + Number.EPSILON * 612
        && y >= 41 && y + height <= 332 + Number.EPSILON * 332;
    })).toBe(true);
    const maximumBar = compatibilityBars.find((bar) => Number(bar.getAttribute('data-bin-count')) === 47);
    expect(maximumBar).toBeDefined();
    expect(Number(maximumBar!.getAttribute('y'))).toBeCloseTo(47.0625, 12);
    expect(Number(maximumBar!.getAttribute('height'))).toBeCloseTo(284.9375, 12);
    expect(numericGeometryIsFinite(compatibilitySvg)).toBe(true);
    const baselineHandles = compatibilitySvg.querySelector('.distribution-baseline-handles');
    expect(baselineHandles).toHaveAttribute('data-baseline-y', '332');
    expect(baselineHandles).toHaveAttribute('data-handle-half-height', '9');
    expect(baselineHandles).toHaveAttribute('data-handle-outer-offset', '9');
    expect(baselineHandles).toHaveAttribute('data-left-tip-x', '57');
    expect(baselineHandles).toHaveAttribute('data-right-tip-x', '628');
    expect(baselineHandles!.querySelector('.distribution-baseline-handle--left')).toMatchObject({
      outerHTML: expect.stringMatching(/data-tip-x="57".*data-tip-y="332".*data-outer-x="48".*data-top-y="323".*data-bottom-y="341"/),
    });
    expect(baselineHandles!.querySelector('.distribution-baseline-handle--right')).toMatchObject({
      outerHTML: expect.stringMatching(/data-tip-x="628".*data-tip-y="332".*data-outer-x="637".*data-top-y="323".*data-bottom-y="341"/),
    });

    const standaloneRasterSource = compatibilitySvg.cloneNode(true) as SVGSVGElement;
    standaloneRasterSource.style.setProperty('margin-top', '4px');
    standaloneRasterSource.style.setProperty('padding', '3%');
    standaloneRasterSource.style.setProperty('display', 'inline');
    standaloneRasterSource.style.setProperty('width', '100%');
    standaloneRasterSource.style.setProperty('height', 'auto');
    standaloneRasterSource.style.setProperty('max-width', '100%');
    standaloneRasterSource.style.setProperty('max-height', '80vh');
    standaloneRasterSource.style.setProperty('aspect-ratio', '674 / 364');
    standaloneRasterSource.style.setProperty('box-sizing', 'content-box');
    standaloneRasterSource.setAttribute('viewBox', '0 0 674 364');
    standaloneRasterSource.setAttribute('width', '674');
    standaloneRasterSource.setAttribute('height', '364');
    normalizeDevelopmentAcceptanceRasterRootStyle(standaloneRasterSource, 674, 364);
    const serialized = new XMLSerializer().serializeToString(standaloneRasterSource);
    const restoredStandalone = new DOMParser().parseFromString(serialized, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
    expect(restoredStandalone.getAttribute('viewBox')).toBe('0 0 674 364');
    expect(restoredStandalone.getAttribute('width')).toBe('674');
    expect(restoredStandalone.getAttribute('height')).toBe('364');
    expect(restoredStandalone.style.margin).toBe('0px');
    expect(restoredStandalone.style.padding).toBe('0px');
    expect(restoredStandalone.style.display).toBe('block');
    expect(restoredStandalone.style.width).toBe('674px');
    expect(restoredStandalone.style.height).toBe('364px');
    expect(restoredStandalone.style.maxWidth).toBe('none');
    expect(restoredStandalone.style.maxHeight).toBe('none');
    expect(restoredStandalone.style.aspectRatio).toBe('auto');
    expect(restoredStandalone.style.boxSizing).toBe('border-box');
    expect(serialized).not.toMatch(/margin-top:\s*4px|width:\s*100%|aspect-ratio:\s*674\s*\/\s*364/);

    // Compatibility is selected from the loaded execution mode, rather than
    // exposed as a user-facing rendering switch. Numeric/bin assertions above
    // remain bound to the same replay sequence.

    expect(stylesSource).toMatch(/\.result-chart\[data-render-profile="oracle-crystal-ball-11\.1"\] \.distribution-profile-title\s*\{[\s\S]*?font-family:\s*"SimSun", "Microsoft YaHei", serif;[\s\S]*?font-size:\s*16px;[\s\S]*?font-weight:\s*700;[\s\S]*?\}/);
    expect(stylesSource).toMatch(/\.result-chart\[data-render-profile="oracle-crystal-ball-11\.1"\] \.chart-axis-label\s*\{[\s\S]*?font-family:\s*Arial, "Microsoft YaHei", sans-serif;[\s\S]*?font-size:\s*11px;[\s\S]*?font-weight:\s*400;[\s\S]*?\}/);
    expect(stylesSource).toMatch(/\.result-chart\[data-render-profile="oracle-crystal-ball-11\.1"\] \.chart-y-axis-title\s*\{[\s\S]*?font-family:\s*"SimSun", "Microsoft YaHei", serif;[\s\S]*?font-size:\s*16px;[\s\S]*?font-weight:\s*400;[\s\S]*?\}/);
    expect(stylesSource).toMatch(/\.chart-axis-tick text\s*\{[^}]*font-family:\s*Consolas, monospace;[^}]*font-size:\s*9px;/);
    expect(stylesSource).toMatch(/\.result-chart \.chart-y-axis-title\s*\{[^}]*font-size:\s*9px;[^}]*font-weight:\s*700;/);
  });

  it('external-sequence 自动使用百分比横轴刻度且普通用户不暴露兼容配置选择器', async () => {
    const { user, chart } = await openReplayChart();
    await user.click(within(chart).getByRole('button', { name: '频数' }));
    expect(within(chart).queryByRole('combobox', { name: '渲染配置' })).not.toBeInTheDocument();
    expect(within(chart).queryByRole('combobox', { name: '数值标签格式' })).not.toBeInTheDocument();

    const svg = distributionSvg(chart);
    expect(svg).toHaveAttribute('data-render-profile', 'oracle-crystal-ball-11.1');
    expect(svg).toHaveAttribute('data-value-label-format', 'percentage');
    expect(svg).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    const labels = Array.from(svg.querySelectorAll<SVGTextElement>('.chart-axis-label--x'))
      .map((label) => label.textContent ?? '');
    expect(labels).toEqual(['4.00%', '5.00%', '6.00%', '7.00%', '8.00%']);
    expect(labels.every((label) => /^\d+\.\d{2}%$/.test(label))).toBe(true);
  });

  it('native product 序列保持产品配置，且来源/谱系说明可访问，不伪装为 Oracle 数据', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /GJB 5000B 质量目标与缺陷密度量化/ }));
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));
    expect(within(chart).queryByRole('combobox', { name: '渲染配置' })).not.toBeInTheDocument();
    expect(within(chart).queryByRole('combobox', { name: '数值标签格式' })).not.toBeInTheDocument();

    const source = chart.querySelector('.chart-render-source');
    expect(source).not.toBeNull();
    expect(source).toHaveAttribute('data-render-data-source', 'product-runtime');
    expect(source).toHaveAttribute('data-oracle-replay-available', 'false');
    expect(source).toHaveTextContent('本应用序列 · 图形样式');
    expect(source).toHaveAttribute('aria-label', '本应用自主试验序列；仅应用产品图形样式，不改变计算；未载入 Oracle 回放时，柱形与统计值不会与 Oracle 对齐。');
    expect(source).toHaveAttribute('title', '当前结果来自本应用自主试验序列。配置只改变图形样式，不改变计算；未载入 Oracle 回放时，柱形与统计值不会与 Oracle 对齐。');
    const svg = distributionSvg(chart);
    expect(svg).toHaveAttribute('data-render-profile', 'default');
    expect(svg).toHaveAttribute('data-value-label-format', 'auto');
    expect(svg).toHaveAttribute('data-render-data-source', 'product-runtime');
    expect(svg).toHaveAttribute('data-oracle-replay-available', 'false');
    expect(svg).toHaveAttribute('data-view-box', '0 0 640 290');
    expect(svg.querySelector('.compatibility-canvas-background')).toBeNull();
  });

  it('窄宽度开发验收图表保持工具栏分组、按钮标签不换行且不暴露兼容配置选择器', async () => {
    const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.history.replaceState({}, '', `${window.location.pathname}?acceptanceRaster=1`);
    try {
      const { user, chart } = await openReplayChart();
      await user.click(within(chart).getByRole('button', { name: '频数' }));
      expect(screen.getByTestId('acceptance-raster-surface')).toHaveAttribute('data-acceptance-only', 'development');

      const toolbar = chart.querySelector('.chart-toolbar');
      expect(toolbar).not.toBeNull();
      const viewGroup = toolbar!.querySelector<HTMLElement>('.segmented:not([aria-label])');
      const styleGroup = toolbar!.querySelector<HTMLElement>('.segmented[aria-label="分布图形态"]');
      expect(viewGroup).not.toBeNull();
      expect(styleGroup).not.toBeNull();
      expect(viewGroup!.querySelectorAll('button')).toHaveLength(7);
      expect(Array.from(viewGroup!.querySelectorAll('button')).map((button) => button.textContent))
      .toEqual(['频数', '频率', '密度', '累积', '反向累积', '统计量', '百分位数']);
      expect(styleGroup!.querySelectorAll('button')).toHaveLength(3);
      expect(Array.from(styleGroup!.querySelectorAll('button')).map((button) => button.textContent))
        .toEqual(['柱形', '面积', '轮廓']);
      expect(within(chart).queryByRole('combobox', { name: '渲染配置' })).not.toBeInTheDocument();
      expect(within(chart).queryByRole('combobox', { name: '数值标签格式' })).not.toBeInTheDocument();

      const allToolbarButtons = Array.from(toolbar!.querySelectorAll('button'));
      expect(allToolbarButtons.every((button) => !(button.textContent ?? '').includes('\n'))).toBe(true);
      expect(stylesSource).toMatch(/\.chart-toolbar__views \.segmented button,[\s\S]*?\.chart-toolbar__actions > \*,[\s\S]*?\.chart-toolbar__options > \* \{[^}]*white-space:\s*nowrap;/);
      expect(stylesSource).toMatch(/\.chart-toolbar__views,\s*\.chart-toolbar__options,\s*\.chart-toolbar__actions\s*\{[^}]*display:\s*flex/);
      expect(stylesSource).toMatch(/@media \(max-width: 720px\)\s*\{[\s\S]*?\.chart-toolbar__views,\s*\.chart-toolbar__options,\s*\.chart-toolbar__actions\s*\{[^}]*flex-basis:\s*100%;/);
      expect(stylesSource).toMatch(/@media \(max-width: 720px\)\s*\{[\s\S]*?\.chart-toolbar__views\s*\{[^}]*overflow-x:\s*auto;/);
    } finally {
      window.history.replaceState({}, '', originalUrl);
    }
  });

  it('开发取证入口仅由 DEV 条件渲染，生产分支不能无条件挂载', () => {
    const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource.match(/<DevelopmentAcceptanceRaster\b/g)).toHaveLength(1);
    expect(appSource).toMatch(/\{import\.meta\.env\.DEV\s*&&\s*hasRenderableSvg\s*&&\s*<DevelopmentAcceptanceRaster\b/);
    expect(appSource).not.toMatch(/import\.meta\.env\.PROD\s*&&\s*<DevelopmentAcceptanceRaster\b/);
  });

  it('external-sequence 自动启用累计与反向累计兼容视图的十分位双轴和 51 点内层几何', async () => {
    const { user, chart } = await openReplayChart();
    await user.click(within(chart).getByRole('button', { name: '累积' }));

    expect(within(chart).queryByRole('combobox', { name: '渲染配置' })).not.toBeInTheDocument();
    expect(within(chart).queryByRole('combobox', { name: '数值标签格式' })).not.toBeInTheDocument();
    const automaticCumulative = distributionSvg(chart);
    expect(automaticCumulative).toHaveAttribute('data-render-profile', 'oracle-crystal-ball-11.1');
    expect(automaticCumulative).toHaveAttribute('data-value-label-format', 'percentage');
    expect(automaticCumulative).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(automaticCumulative).toHaveAttribute('data-plot-x', '72');
    expect(automaticCumulative).toHaveAttribute('data-plot-y', '46');
    expect(automaticCumulative).toHaveAttribute('data-plot-width', '540');
    expect(automaticCumulative).toHaveAttribute('data-plot-height', '287');
    expect(automaticCumulative).toHaveAttribute('data-plot-baseline', '333');
    expect(automaticCumulative).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    expect(automaticCumulative).toHaveAttribute('data-oracle-replay-available', 'true');
    expect(automaticCumulative).toHaveAttribute('data-axis-left-label', '累计概率');
    expect(automaticCumulative).toHaveAttribute('data-axis-right-label', '累计频率');
    expect(automaticCumulative.querySelector('polyline.distribution-line')).toHaveAttribute('data-point-count', '51');
    expect(automaticCumulative.querySelectorAll('metadata.distribution-geometry-point')).toHaveLength(51);

    const cumulative = distributionSvg(chart);
    expect(cumulative).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(cumulative).toHaveAttribute('data-plot-x', '72');
    expect(cumulative).toHaveAttribute('data-plot-y', '46');
    expect(cumulative).toHaveAttribute('data-plot-width', '540');
    expect(cumulative).toHaveAttribute('data-plot-height', '287');
    expect(cumulative).toHaveAttribute('data-plot-baseline', '333');
    const cumulativeFrame = cumulative.querySelector<SVGRectElement>('.distribution-plot-background');
    expect(cumulativeFrame).toHaveAttribute('x', '57');
    expect(cumulativeFrame).toHaveAttribute('y', '31');
    expect(cumulativeFrame).toHaveAttribute('width', '555');
    expect(cumulativeFrame).toHaveAttribute('height', '302');
    expect(cumulative).toHaveAttribute('data-count-axis-maximum', '1000');
    expect(cumulative).toHaveAttribute('data-count-axis-tick-step', '100');
    expect(cumulative).toHaveAttribute('data-axis-left-label', '累计概率');
    expect(cumulative).toHaveAttribute('data-axis-right-label', '累计频率');
    expect(cumulative.querySelector('.distribution-profile-title')).toHaveAttribute('x', '342.5');
    expect(cumulative.querySelector('.distribution-profile-title')).toHaveAttribute('y', '15');
    expect(cumulative.querySelector('.chart-y-axis-title:not(.chart-y-axis-title--right)')).toHaveTextContent('累计概率');
    expect(cumulative.querySelector('.chart-y-axis-title--right')).toHaveTextContent('累计频率');
    const cumulativeLeftAxis = cumulative.querySelector('g[data-axis-kind="left"]');
    const cumulativeRightAxis = cumulative.querySelector('g[data-axis-kind="right-count"]');
    expect(cumulativeLeftAxis).toHaveAttribute('data-axis-maximum', '1');
    expect(cumulativeLeftAxis).toHaveAttribute('data-axis-tick-step', '0.1');
    expect(cumulativeRightAxis).toHaveAttribute('data-axis-maximum', '1000');
    expect(cumulativeRightAxis).toHaveAttribute('data-axis-tick-step', '100');
    const expectedProbabilities = Array.from({ length: 11 }, (_, index) => index / 10);
    const expectedFrequencies = Array.from({ length: 11 }, (_, index) => index * 100);
    expect(Array.from(cumulativeLeftAxis!.querySelectorAll<SVGGElement>('.chart-axis-tick--left'))
      .map((tick) => Number(tick.getAttribute('data-axis-value')))).toEqual(expectedProbabilities);
    expect(Array.from(cumulativeLeftAxis!.querySelectorAll<SVGGElement>('.chart-axis-tick--left text'))
      .map((tick) => tick.textContent)).toEqual(['0.00', '0.10', '0.20', '0.30', '0.40', '0.50', '0.60', '0.70', '0.80', '0.90', '1.00']);
    expect(Array.from(cumulativeRightAxis!.querySelectorAll<SVGGElement>('.chart-axis-tick--right'))
      .map((tick) => Number(tick.getAttribute('data-axis-value')))).toEqual(expectedFrequencies);
    expect(Array.from(cumulativeRightAxis!.querySelectorAll<SVGGElement>('.chart-axis-tick--right text'))
      .map((tick) => tick.textContent)).toEqual(['0', '100', '200', '300', '400', '500', '600', '700', '800', '900', '1,000']);
    const cumulativeGrid = cumulative.querySelector('.chart-gridline');
    expect(cumulativeGrid).toHaveAttribute('data-grid-tick-count', '11');
    expect(cumulativeGrid).toHaveAttribute('data-grid-tick-step', '0.1');
    expect(cumulativeGrid!.getAttribute('d')!.match(/M/g)).toHaveLength(11);
    const cumulativeLine = cumulative.querySelector('polyline.distribution-line');
    expect(cumulativeLine).toHaveAttribute('data-point-count', '51');
    const cumulativePoints = cumulativeLine!.getAttribute('points')!.split(' ')
      .map((point) => point.split(',').map(Number) as [number, number]);
    expect(cumulativePoints).toHaveLength(51);
    expect(cumulativePoints.flat().every(Number.isFinite)).toBe(true);
    expect(cumulativePoints[0]![0]).toBeCloseTo(72, 12);
    expect(cumulativePoints.at(-1)![0]).toBeCloseTo(612, 12);
    expect((333 - cumulativePoints[0]![1]) / 287).toBeCloseTo(3 / 1000, 12);
    expect((333 - cumulativePoints.at(-1)![1]) / 287).toBeCloseTo(1, 12);
    expect(cumulativePoints[0]![1]).toBeGreaterThan(cumulativePoints.at(-1)![1]);

    await user.click(within(chart).getByRole('button', { name: '反向累积' }));
    const reverse = distributionSvg(chart);
    expect(reverse).toHaveAttribute('data-count-axis-maximum', '1000');
    expect(reverse).toHaveAttribute('data-count-axis-tick-step', '100');
    expect(reverse).toHaveAttribute('data-axis-left-label', '反向累计概率');
    expect(reverse).toHaveAttribute('data-axis-right-label', '反向累计频率');
    expect(reverse.querySelector('.distribution-profile-title')).toHaveAttribute('x', '342.5');
    expect(reverse.querySelector('.distribution-profile-title')).toHaveAttribute('y', '15');
    expect(reverse.querySelector('.chart-y-axis-title:not(.chart-y-axis-title--right)')).toHaveTextContent('反向累计概率');
    expect(reverse.querySelector('.chart-y-axis-title--right')).toHaveTextContent('反向累计频率');
    expect(reverse.querySelector('g[data-axis-kind="left"]')).toHaveAttribute('data-axis-tick-step', '0.1');
    expect(reverse.querySelector('g[data-axis-kind="right-count"]')).toHaveAttribute('data-axis-tick-step', '100');
    expect(reverse.querySelector('.chart-gridline')).toHaveAttribute('data-grid-tick-count', '11');
    const reverseLine = reverse.querySelector('polyline.distribution-line');
    expect(reverseLine).toHaveAttribute('data-point-count', '51');
    const reversePoints = reverseLine!.getAttribute('points')!.split(' ')
      .map((point) => point.split(',').map(Number) as [number, number]);
    expect(reversePoints).toHaveLength(51);
    expect(reversePoints.flat().every(Number.isFinite)).toBe(true);
    expect(reverse).toHaveAttribute('data-plot-y', '46');
    expect(reverse).toHaveAttribute('data-plot-height', '287');
    expect(reverse).toHaveAttribute('data-plot-baseline', '333');
    expect(reverse.querySelector<SVGRectElement>('.distribution-plot-background')).toMatchObject({
      outerHTML: expect.stringMatching(/x="57" y="31" width="555" height="302"/),
    });
    expect((333 - reversePoints[0]![1]) / 287).toBeCloseTo(997 / 1000, 12);
    expect((333 - reversePoints.at(-1)![1]) / 287).toBeCloseTo(0, 12);
    expect(reversePoints[0]![1]).toBeLessThan(reversePoints.at(-1)![1]);
    cumulativePoints.forEach(([x, y], index) => {
      expect(reversePoints[index]![0]).toBeCloseTo(x, 12);
      expect((333 - y) / 287 + (333 - reversePoints[index]![1]) / 287).toBeCloseTo(1, 12);
    });

    // There is no manual profile switch in the normal product surface; a
    // native run's default geometry is covered by the native test above.
  });
});
