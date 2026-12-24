/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { PredictorTrendWorkspace, type PredictorTrendPresentation } from '../src/App';
import { forecastTimeSeries, type PredictorResult } from '../src/engine/timeSeries';

afterEach(cleanup);

const values = Array.from({ length: 32 }, (_, index) => 100 + index * 1.4 + Math.sin(index / 3) * 4);
const styles = readFileSync('src/styles.css', 'utf8');

function result(parameterSource: 'fixed' | 'estimated' = 'estimated'): PredictorResult {
  return forecastTimeSeries({
    id: `predictor-presentation-${parameterSource}`,
    name: 'Bakery Predictor presentation',
    values,
    horizon: 12,
    method: 'arima',
    arimaOrder: {
      p: 1, d: 1, q: 1, includeConstant: false,
      ...(parameterSource === 'fixed' ? {
        parameters: { intercept: 0, nonSeasonalAr: [0.35], nonSeasonalMa: [-0.2], seasonalAr: [], seasonalMa: [] },
      } : {}),
    },
    confidenceLevel: 0.95,
    source: {
      workbookId: 'bakery-presentation-workbook', sheet: 'Operations', range: 'Operations!C41:C72', seriesId: 'French Bread',
      periodLabels: values.map((_, index) => String(44_000 + index * 7)),
    },
  });
}

function seasonalResult(): PredictorResult {
  const seasonalValues = Array.from({ length: 24 }, (_, index) => 80 + Math.floor(index / 4) * 2 + [0, 9, 3, 12][index % 4]!);
  return forecastTimeSeries({
    id: 'predictor-presentation-seasonal', name: '公开小周期 SARIMA', values: seasonalValues, horizon: 8,
    method: 'seasonal-arima', confidenceLevel: 0.95,
    seasonalArimaOrder: { p: 0, d: 1, q: 1, seasonalP: 1, seasonalD: 0, seasonalQ: 0, seasonLength: 4, includeConstant: false },
    source: { seriesId: 'seasonal-four', periodLabels: seasonalValues.map((_, index) => String(index + 1)) },
  });
}

function points(element: Element) {
  return (element.getAttribute('points') ?? '').trim().split(/\s+/).filter(Boolean).map((pair) => pair.split(',').map(Number));
}

function expectFiniteGeometry(svg: SVGElement) {
  const pointElements = svg.querySelectorAll<SVGElement>('[points]');
  expect(pointElements.length).toBeGreaterThan(0);
  for (const element of pointElements) {
    expect(points(element).flat().every(Number.isFinite), `${element.className.baseVal} has non-finite geometry`).toBe(true);
  }
  for (const element of svg.querySelectorAll<SVGElement>('line')) {
    expect(['x1', 'x2', 'y1', 'y2'].map((name) => Number(element.getAttribute(name))).every(Number.isFinite)).toBe(true);
  }
}

function expectOrderedSeries(svg: SVGElement) {
  for (const series of ['history', 'fitted', 'forecast', 'lower-bound', 'upper-bound']) {
    const coordinates = points(svg.querySelector(`[data-series="${series}"]`)!);
    expect(coordinates.every(([x], index) => index === 0 || x! > coordinates[index - 1]![0]!), `${series} x order`).toBe(true);
  }
  const boundary = svg.querySelector('[data-series="history-forecast-boundary"]')!;
  expect(Number(boundary.getAttribute('x1'))).toBe(Number(boundary.getAttribute('x2')));
  expect(Number(boundary.getAttribute('x1'))).toBeGreaterThan(50);
  expect(Number(boundary.getAttribute('x1'))).toBeLessThan(515);
}

describe('ANA-005/GFX-004 Predictor 趋势图呈现合同', () => {
  it('初始呈现类型仅允许二维报告图或立体原生图', () => {
    expectTypeOf<'report-2d'>().toExtend<PredictorTrendPresentation>();
    expectTypeOf<'native-3d'>().toExtend<PredictorTrendPresentation>();
    expectTypeOf<'invalid-presentation'>().not.toExtend<PredictorTrendPresentation>();
  });

  it.each(['fixed', 'estimated'] as const)('默认二维报告图保持 546×326、五条序列、边界、顺序和 %s 数值谱系', (parameterSource) => {
    const predictor = result(parameterSource);
    const before = structuredClone(predictor);
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={predictor} />);

    const selector = screen.getByRole('combobox', { name: 'Predictor 图形呈现' });
    expect(selector).toHaveValue('report-2d');
    const svg = screen.getByRole('img', { name: '趋势计算结果' }) as unknown as SVGElement;
    expect(svg).toHaveAttribute('viewBox', '0 0 546 326');
    expect(svg).toHaveAttribute('data-presentation', 'report-2d');
    expect(svg).toHaveAttribute('data-render-profile', 'oracle-predictor-report-autonomous');
    expect(svg).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(svg).toHaveAttribute('data-plot-x', '50');
    expect(svg).toHaveAttribute('data-plot-y', '30');
    expect(svg).toHaveAttribute('data-plot-width', '465');
    expect(svg).toHaveAttribute('data-plot-height', '220');
    expect(svg).not.toHaveAttribute('data-oracle-parity', 'true');
    expect(svg.querySelector('.predictor-native-3d-plot')).not.toBeInTheDocument();
    expect(svg.querySelector('.predictor-perspective-frame')).not.toBeInTheDocument();
    expect(svg.querySelectorAll('.predictor-native-legend-item')).toHaveLength(0);
    expect(svg.querySelector('[data-series="history-forecast-boundary"]')).toBeInTheDocument();
    for (const series of ['history', 'fitted', 'forecast', 'lower-bound', 'upper-bound']) {
      expect(svg.querySelectorAll(`[data-series="${series}"]`), series).toHaveLength(1);
    }
    expect(svg.querySelector('[data-series="history"]')).toHaveAttribute('data-point-count', String(values.length));
    expect(svg.querySelector('[data-series="forecast"]')).toHaveAttribute('data-point-count', '12');
    expect(JSON.parse(svg.getAttribute('data-forecast-medians') ?? '[]')).toEqual(predictor.forecasts.map(({ value }) => value));
    expect(JSON.parse(svg.getAttribute('data-forecast-lower-bounds') ?? '[]')).toEqual(predictor.forecasts.map(({ lower }) => lower));
    expect(JSON.parse(svg.getAttribute('data-forecast-upper-bounds') ?? '[]')).toEqual(predictor.forecasts.map(({ upper }) => upper));
    expect(screen.getByLabelText('Oracle Predictor 报告式图例')).toHaveTextContent('拟合历史预测下限: 2.5%上限: 97.5%');
    expectFiniteGeometry(svg);
    expectOrderedSeries(svg);
    expect(predictor).toEqual(before);
  });

  it('二维报告图使用Oracle证据驱动的专属画布、网格、系列、非透明区间和一致图例色', () => {
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={result()} />);
    const svg = screen.getByRole('img', { name: '趋势计算结果' }) as unknown as SVGElement;
    expect(svg).toHaveAttribute('viewBox', '0 0 546 326');
    expect(svg).toHaveAttribute('data-presentation', 'report-2d');
    expect(svg).toHaveAttribute('data-render-profile', 'oracle-predictor-report-autonomous');
    expect(svg).toHaveAttribute('data-render-contract', 'oracle-predictor-report-compatible-1.1.0');
    expect(svg.querySelector('.predictor-chart-background')).toBeInTheDocument();
    expect(svg.querySelector('.predictor-plot-background')).toBeInTheDocument();
    expect(svg.querySelector('.chart-gridline')).toBeInTheDocument();
    const band = svg.querySelector<SVGPolygonElement>('polygon.predictor-forecast-band[data-series="forecast-interval"]')!;
    expect(band).toHaveAttribute('data-series-role', 'confidence-region');
    expect(points(band)).toHaveLength(result().forecasts.length * 2);
    expect(points(band).flat().every(Number.isFinite)).toBe(true);

    const reportPrefix = String.raw`\.result-chart\.predictor-report-chart\[data-presentation="report-2d"\]`;
    // 这些 CSS 断言只锁定产品 report-2d 的可审计渲染合同，不代表 Oracle 像素级 parity。
    for (const [selector, declaration] of [
      ['', /background:\s*#e3e3e3/],
      [' \\.predictor-chart-background', /fill:\s*#e3e3e3;\s*stroke:\s*#000/],
      [' \\.predictor-plot-background', /fill:\s*#fff;\s*stroke:\s*#a0a0a0/],
      [' \\.chart-gridline', /stroke:\s*#d3d3d3/],
      [' \\.predictor-actual', /stroke:\s*#7f9a48/],
      [' \\.predictor-fitted', /stroke:\s*#4f81bd/],
      [' \\.predictor-forecast', /stroke:\s*#3f8bc8/],
      [' \\.predictor-bound', /stroke:\s*#c88b3f/],
      [' \\.predictor-forecast-band', /fill:\s*#fef1e6;\s*opacity:\s*1/],
      [' \\.predictor-interval-bars line', /stroke:\s*#fbdabe/],
    ] as const) {
      expect(styles).toMatch(new RegExp(`${reportPrefix}${selector}\\s*\\{[^}]*${declaration.source}`));
    }
    expect(styles).not.toMatch(new RegExp(`${reportPrefix} \\.predictor-forecast-band\\s*\\{[^}]*(?:fill:\\s*none|opacity:\\s*0)`));

    const embeddedLegend = screen.getByLabelText('Oracle Predictor 报告式图例');
    expect(svg.querySelector('.predictor-native-legend')).toBe(embeddedLegend);
    expect(embeddedLegend.querySelector('.predictor-actual')).toBeInTheDocument();
    expect(embeddedLegend.querySelector('.predictor-fitted')).toBeInTheDocument();
    expect(embeddedLegend.querySelector('.predictor-forecast')).toBeInTheDocument();
    expect(embeddedLegend.querySelectorAll('.predictor-bound')).toHaveLength(2);
    const legend = svg.nextElementSibling!;
    expect(legend).toHaveAttribute('aria-label', 'Predictor 趋势图例');
    expect(legend.querySelector('.legend-color--predictor-actual')).toBeInTheDocument();
    expect(legend.querySelector('.legend-color--predictor-fitted')).toBeInTheDocument();
    expect(legend.querySelector('.legend-color--predictor-forecast')).toBeInTheDocument();
    expect(legend.querySelector('.legend-color--predictor-lower')).toBeInTheDocument();
    expect(legend.querySelector('.legend-color--predictor-upper')).toBeInTheDocument();
    expect(styles).toMatch(/\.result-chart\.predictor-report-chart\[data-presentation="report-2d"\] \+ \.predictor-chart-legend[^}]*background:\s*#e3e3e3;\s*border-color:\s*#a0a0a0/);
    for (const [legendClass, color] of [['actual', '#7f9a48'], ['fitted', '#4f81bd'], ['forecast', '#3f8bc8'], ['lower', '#c88b3f'], ['upper', '#c88b3f']] as const) {
      expect(styles).toMatch(new RegExp(`\\.result-chart\\.predictor-report-chart\\[data-presentation="report-2d"\\] \\+ \\.predictor-chart-legend[\\s\\S]{0,220}\\.legend-color--predictor-${legendClass}[^}]*background:\\s*${color}`));
    }
  });

  it('立体原生图保留同一数值数组、谱系和五条序列，并提供有限透视几何', async () => {
    const user = userEvent.setup();
    const predictor = result('fixed');
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={predictor} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Predictor 图形呈现' }), 'native-3d');

    const svg = screen.getByRole('img', { name: '趋势计算结果' }) as unknown as SVGElement;
    expect(svg).toHaveAttribute('viewBox', '0 0 546 326');
    expect(svg).toHaveAttribute('data-presentation', 'native-3d');
    expect(svg).toHaveAttribute('data-render-profile', 'oracle-predictor-native-3d-autonomous');
    expect(svg).toHaveAttribute('data-plot-x', '101');
    expect(svg).toHaveAttribute('data-plot-y', '42');
    expect(svg).toHaveAttribute('data-plot-width', '390');
    expect(svg).toHaveAttribute('data-plot-height', '208');
    expect(svg).toHaveAttribute('data-history-x-minimum', '104');
    expect(svg).toHaveAttribute('data-history-x-maximum', '444');
    expect(svg).toHaveAttribute('data-forecast-x-minimum', '464');
    expect(svg).toHaveAttribute('data-forecast-x-maximum', '488');
    expect(svg.querySelector('.predictor-native-3d-plot')).toHaveAttribute('data-perspective-depth', '25');
    expect(svg.querySelector('.predictor-perspective-frame')).toBeInTheDocument();
    expect(svg.querySelector('[data-series="history-forecast-boundary"]')).toBeInTheDocument();
    for (const series of ['history', 'fitted', 'forecast', 'lower-bound', 'upper-bound']) {
      expect(svg.querySelectorAll(`[data-series="${series}"]`), series).toHaveLength(1);
    }
    expect(JSON.parse(svg.getAttribute('data-forecast-medians') ?? '[]')).toEqual(predictor.forecasts.map(({ value }) => value));
    expect(JSON.parse(svg.getAttribute('data-forecast-lower-bounds') ?? '[]')).toEqual(predictor.forecasts.map(({ lower }) => lower));
    expect(JSON.parse(svg.getAttribute('data-forecast-upper-bounds') ?? '[]')).toEqual(predictor.forecasts.map(({ upper }) => upper));
    expect(svg).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(svg).not.toHaveAttribute('data-oracle-parity', 'true');
    expect(screen.getByLabelText('Oracle Predictor 报告式图例')).toHaveTextContent('拟合历史预测下限: 2.5%上限: 97.5%');
    const swatches = [
      ['predictor-native-legend-swatch--fitted', '93'],
      ['predictor-native-legend-swatch--history', '173'],
      ['predictor-native-legend-swatch--forecast', '253'],
      ['predictor-native-legend-swatch--lower', '332'],
      ['predictor-native-legend-swatch--upper', '414'],
    ] as const;
    expect(svg.querySelectorAll('.predictor-native-legend-item')).toHaveLength(5);
    for (const [className, x] of swatches) {
      const swatch = svg.querySelector(`rect.${className}`);
      expect(swatch).toHaveAttribute('x', x);
      expect(swatch).toHaveAttribute('y', '294');
      expect(swatch).toHaveAttribute('width', '9');
      expect(swatch).toHaveAttribute('height', '9');
    }
    expect(points(svg.querySelector('[data-series="history"]')!)[0]?.[0]).toBe(104);
    expect(points(svg.querySelector('[data-series="history"]')!).at(-1)?.[0]).toBe(444);
    expect(points(svg.querySelector('[data-series="forecast"]')!)[0]?.[0]).toBe(464);
    expect(points(svg.querySelector('[data-series="forecast"]')!).at(-1)?.[0]).toBe(488);
    expectFiniteGeometry(svg);
    expectOrderedSeries(svg);
    expect(svg.matches('.result-chart.predictor-report-chart[data-presentation="report-2d"]')).toBe(false);
    expect(styles).toMatch(/\.predictor-native-3d-chart \.predictor-chart-background\s*\{\s*fill:\s*#e3e3e3/);
    expect(styles).toMatch(/\.predictor-native-3d-chart \.predictor-fitted\s*\{\s*stroke:\s*#4f81bd/);
  });

  it('initialPresentation=native-3d 首帧可静态序列化，且不携带私有载荷或 parity 属性', () => {
    const predictor = result('fixed');
    const markup = renderToStaticMarkup(
      <PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={predictor} initialPresentation="native-3d" />,
    );
    const document = new DOMParser().parseFromString(markup, 'text/html');
    const selector = document.querySelector<HTMLSelectElement>('select[aria-label="Predictor 图形呈现"]');
    const svg = document.querySelector<SVGElement>('svg[aria-label="趋势计算结果"]')!;

    expect(selector?.value).toBe('native-3d');
    expect(svg.getAttribute('viewBox')).toBe('0 0 546 326');
    expect(svg.getAttribute('data-presentation')).toBe('native-3d');
    expect(svg.getAttribute('data-render-profile')).toBe('oracle-predictor-native-3d-autonomous');
    expect(svg.getAttribute('data-evidence-provenance')).toBe('product-derived');
    expect(svg.querySelector('.predictor-native-3d-plot')?.getAttribute('data-perspective-depth')).toBe('25');
    expect(svg.querySelector('.predictor-perspective-frame')).not.toBeNull();
    expect(svg.querySelector('[data-series="history-forecast-gap"]')?.getAttribute('data-boundary-x')).toBe(svg.getAttribute('data-forecast-boundary-x'));
    for (const series of ['history', 'fitted', 'forecast', 'lower-bound', 'upper-bound']) {
      expect(svg.querySelectorAll(`[data-series="${series}"]`), series).toHaveLength(1);
    }
    expectFiniteGeometry(svg);
    expectOrderedSeries(svg);
    expect(markup).not.toMatch(/(?:NaN|Infinity)/);
    expect(markup).not.toMatch(/(?:CB_DATA_|oracle-private|private-payload)/i);
    expect(Array.from(svg.attributes).some(({ name }) => /oracle-(?:gold|parity|payload)|private-(?:data|payload)/i.test(name))).toBe(false);
  });

  it('立体 SARIMA 按公开 seasonLength 生成有限有序的历史季节带和独立预测带', () => {
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={seasonalResult()} initialPresentation="native-3d" />);
    const svg = screen.getByRole('img', { name: '趋势计算结果' });
    const group = svg.querySelector('.predictor-native-seasonal-bands')!;
    const historyBands = Array.from(group.querySelectorAll<SVGRectElement>('.predictor-native-seasonal-band[data-band-scope="history"]'));
    const forecastBand = group.querySelector('.predictor-native-seasonal-band--forecast');

    expect(group).toHaveAttribute('data-season-length', '4');
    expect(Number(group.getAttribute('data-season-width'))).toBeGreaterThan(0);
    expect(Number.isFinite(Number(group.getAttribute('data-season-width')))).toBe(true);
    expect(group).toHaveAttribute('data-band-count', String(historyBands.length + 1));
    expect(historyBands.length).toBeGreaterThan(0);
    expect(historyBands.map((band) => Number(band.getAttribute('data-band-index')))).toEqual(historyBands.map((_, index) => index));
    for (const [index, band] of historyBands.entries()) {
      const x = Number(band.getAttribute('x'));
      const width = Number(band.getAttribute('width'));
      expect([x, width].every(Number.isFinite)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(101);
      expect(width).toBeGreaterThan(0);
      expect(x + width).toBeLessThanOrEqual(454);
      if (index > 0) expect(x).toBeLessThan(Number(historyBands[index - 1]!.getAttribute('x')));
      expect(band).toHaveAttribute('data-band-scope', 'history');
      expect(band).toHaveAttribute('data-season-length', '4');
    }
    expect(forecastBand).toHaveAttribute('x', '464');
    expect(forecastBand).toHaveAttribute('y', '42');
    expect(forecastBand).toHaveAttribute('width', '27');
    expect(forecastBand).toHaveAttribute('height', '208');
    expect(forecastBand).toHaveAttribute('data-band-index', 'forecast');
    expect(forecastBand).toHaveAttribute('data-band-scope', 'forecast');
  });

  it('季节带仅属于立体 seasonal-arima，二维、非季节 ARIMA 和非法最小周期均不伪造 band', () => {
    const seasonal = seasonalResult();
    const { unmount } = render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={seasonal} />);
    expect(screen.getByRole('img', { name: '趋势计算结果' }).querySelector('.predictor-native-seasonal-bands')).not.toBeInTheDocument();
    unmount();

    const nonSeasonal = result();
    const second = render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={nonSeasonal} initialPresentation="native-3d" />);
    expect(screen.getByRole('img', { name: '趋势计算结果' }).querySelector('.predictor-native-seasonal-bands')).not.toBeInTheDocument();
    second.unmount();

    const invalidMinimum = structuredClone(seasonal);
    if (invalidMinimum.selectedMethod === 'seasonal-arima' && invalidMinimum.definition.method === 'seasonal-arima' && invalidMinimum.definition.seasonalArimaOrder) {
      invalidMinimum.definition.seasonalArimaOrder.seasonLength = 1;
    }
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={invalidMinimum} initialPresentation="native-3d" />);
    expect(screen.getByRole('img', { name: '趋势计算结果' }).querySelector('.predictor-native-seasonal-bands')).not.toBeInTheDocument();
  });

  it('native Y 刻度严格显示两位小数，机器轴值仍保留原始数值且标题、轴、图例结构完整', () => {
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={result()} initialPresentation="native-3d" />);
    const svg = screen.getByRole('img', { name: '趋势计算结果' });
    const ticks = Array.from(svg.querySelectorAll<SVGGElement>('.predictor-y-axis-tick'));

    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      const raw = tick.getAttribute('data-axis-value');
      const numeric = Number(raw);
      expect(raw).not.toBeNull();
      expect(Number.isFinite(numeric)).toBe(true);
      expect(tick.querySelector('text')).toHaveTextContent(numeric.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      expect(tick.getAttribute('data-axis-value')).toBe(String(numeric));
    }
    expect(svg.querySelector('.predictor-chart-native-title')).toHaveTextContent('Bakery Predictor presentation');
    expect(svg.querySelector('path.chart-axis')).toHaveAttribute('d', 'M101 42 V250 H491');
    expect(svg.querySelector('.predictor-y-axis')).toHaveAttribute('data-axis-kind', 'numeric-y');
    expect(svg.querySelector('.predictor-native-legend')).toHaveAttribute('aria-label', 'Oracle Predictor 报告式图例');
    expect(svg.querySelectorAll('.predictor-native-legend-item')).toHaveLength(5);
    expect(svg.querySelector('.predictor-accessibility-axis-title')).toHaveTextContent('95% 置信区间与中位数');
  });

  it('report-2d Y 刻度继续使用原有格式，不被 native 的两位小数强制', () => {
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={result()} />);
    const svg = screen.getByRole('img', { name: '趋势计算结果' });
    const ticks = Array.from(svg.querySelectorAll<SVGGElement>('.predictor-y-axis-tick'));
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      const numeric = Number(tick.getAttribute('data-axis-value'));
      expect(tick.querySelector('text')).toHaveTextContent(numeric.toLocaleString('zh-CN', { maximumFractionDigits: 6 }));
    }
    expect(ticks.some((tick) => !/\.\d{2}$/.test(tick.querySelector('text')?.textContent ?? ''))).toBe(true);
    expect(svg.querySelector('path.chart-axis')).toHaveAttribute('d', 'M50 30 V250 H515');
    expect(svg.querySelector('.predictor-native-legend-item')).not.toBeInTheDocument();
  });

  it('不完整结果在任一呈现下都失败闭合，不生成 SVG', () => {
    const valid = result();
    const invalid = { ...valid, fittedValues: valid.fittedValues.slice(1) } as PredictorResult;
    render(<PredictorTrendWorkspace type="Trend" setType={vi.fn()} result={invalid} />);
    expect(screen.getByRole('status')).toHaveTextContent('历史拟合值缺失或与历史实际值长度不一致');
    expect(screen.queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Predictor 图形呈现' })).not.toBeInTheDocument();
  });
});
