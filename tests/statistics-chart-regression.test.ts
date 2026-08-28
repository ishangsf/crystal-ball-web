/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import {
  buildCertaintyBands,
  buildDisplayDistributionView,
  buildDisplayHistogram,
  buildDistributionView,
  buildHistogram,
  percentile,
  probabilityAtValue,
  sensitivityResults,
  spearmanRankCorrelation,
  summarize,
} from '../src/engine/statistics';
import { forecastTimeSeries } from '../src/engine/timeSeries';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel } from '../src/engine/types';

afterEach(() => {
  cleanup();
});

const values = [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7];

const trendModel: RuntimeModel = {
  id: 'trend-regression-model',
  name: '趋势回归模型',
  assumptions: [{ id: 'input', name: '输入', address: 'A1', distribution: { type: 'normal', mean: 10, standardDeviation: 1 } }],
  forecasts: [{ id: 'forecast', name: '趋势预测', address: 'B1' }],
  evaluate: (sampled) => ({ forecast: sampled.input }),
};

function cumulativeCounts(counts: readonly number[]) {
  let total = 0;
  return counts.map((count) => {
    total += count;
    return total;
  });
}

function reverseCumulativeCounts(counts: readonly number[]) {
  let total = 0;
  return [...counts].reverse().map((count) => {
    total += count;
    return total;
  }).reverse();
}

function histogramEvidence(sample: readonly number[], requestedBins = 18) {
  const histogram = buildHistogram([...sample], requestedBins);
  const counts = histogram.map((bin) => bin.count);
  const total = counts.reduce((sum, count) => sum + count, 0);
  const probabilities = counts.map((count) => count / total);
  return {
    histogram,
    counts,
    total,
    probabilities,
    cumulative: cumulativeCounts(counts).map((count) => count / total),
    reverseCumulative: reverseCumulativeCounts(counts).map((count) => count / total),
  };
}

describe('统计输出对标语义', () => {
  it('频数分箱覆盖每个样本，概率和为 1，边界覆盖最小/最大值', () => {
    const evidence = histogramEvidence(values, 4);
    expect(evidence.histogram.length).toBe(4);
    expect(evidence.total).toBe(values.length);
    expect(evidence.probabilities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 12);
    expect(evidence.histogram[0].minimum).toBe(Math.min(...values));
    expect(evidence.histogram.at(-1)?.maximum).toBe(Math.max(...values));
    expect(evidence.histogram.every((bin) => bin.maximum >= bin.minimum)).toBe(true);
    expect(evidence.histogram.every((bin) => bin.width === bin.maximum - bin.minimum)).toBe(true);
    expect(evidence.histogram.filter((bin) => bin.width! > 0).reduce((sum, bin) => sum + (bin.density ?? 0) * (bin.width ?? 0), 0)).toBeCloseTo(1, 12);
  });

  it('保留配置的空箱，不因样本量自动压缩分箱数量', () => {
    const histogram = buildHistogram([0, 0.01, 0.99, 1], 10);
    expect(histogram).toHaveLength(10);
    expect(histogram.filter((bin) => bin.count === 0).length).toBeGreaterThan(0);
    expect(histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(4);
    expect(histogram.at(-1)?.maximum).toBe(1);
    expect(histogram.every((bin) => Number.isFinite(bin.density))).toBe(true);
    expect(histogram.at(-1)?.cumulativeProbability).toBe(1);
    expect(histogram[0].reverseCumulativeProbability).toBe(1);
  });

  it('预测图默认 2.6σ 显示范围排除极端值，但统计分母和累积尾部仍覆盖全部有效试验', () => {
    const sample = [-1000, ...Array.from({ length: 100 }, () => 0), 1000];
    const display = buildDisplayHistogram(sample, 10);
    expect(display.totalCount).toBe(102);
    expect(display.displayedCount).toBe(100);
    expect(display.belowRangeCount).toBe(1);
    expect(display.aboveRangeCount).toBe(1);
    expect(display.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(100);
    expect(display.bins.reduce((sum, bin) => sum + (bin.probability ?? 0), 0)).toBeCloseTo(100 / 102, 12);
    expect(display.bins[0].cumulativeCount).toBeGreaterThanOrEqual(1);
    expect(display.bins.at(-1)?.cumulativeProbability).toBeCloseTo(101 / 102, 12);
    expect(display.bins[0].reverseCumulativeProbability).toBeCloseTo(101 / 102, 12);
    const density = buildDisplayDistributionView(sample, 'density', 10);
    expect(density.bins.reduce((sum, bin) => sum + bin.value * (bin.width ?? 0), 0)).toBeCloseTo(100 / 102, 12);
  });

  it('显示范围裁剪后的累积和反向累积仍以全部试验为分母并保持端点互补', () => {
    const sample = [-1000, ...Array.from({ length: 100 }, () => 0), 1000];
    const cumulative = buildDisplayDistributionView(sample, 'cumulative', 10).bins;
    const reverse = buildDisplayDistributionView(sample, 'reverse-cumulative', 10).bins;
    expect(cumulative.at(-1)?.value).toBeCloseTo(101 / 102, 12);
    expect(reverse[0]?.value).toBeCloseTo(101 / 102, 12);
    expect(cumulative.every((bin, index) => index === 0 || bin.value >= cumulative[index - 1]!.value)).toBe(true);
    expect(reverse.every((bin, index) => index === 0 || bin.value <= reverse[index - 1]!.value)).toBe(true);
    cumulative.forEach((bin, index) => {
      // The reverse curve includes the current bin; therefore the two
      // values sum to one plus that bin's probability mass.
      expect(bin.value + (reverse[index]?.value ?? 0)).toBeCloseTo(1 + (bin.probability ?? 0), 12);
    });
  });

  it('累积频率单调递增并终点为 1，反向累积频率单调递减并起点为 1', () => {
    const evidence = histogramEvidence(values, 6);
    const histogram = evidence.histogram;
    expect(histogram.reduce((sum, bin) => sum + (bin.probability ?? 0), 0)).toBeCloseTo(1, 12);
    expect(histogram.at(-1)?.cumulativeProbability).toBe(1);
    expect(histogram[0].reverseCumulativeProbability).toBe(1);
    for (let index = 1; index < histogram.length; index += 1) {
      expect(histogram[index].cumulativeProbability).toBeGreaterThanOrEqual(histogram[index - 1].cumulativeProbability ?? 0);
      expect(histogram[index].reverseCumulativeProbability).toBeLessThanOrEqual(histogram[index - 1].reverseCumulativeProbability ?? 1);
    }
    expect(evidence.cumulative[0]).toBeGreaterThan(0);
    expect(evidence.cumulative.at(-1)).toBe(1);
    expect(evidence.reverseCumulative[0]).toBe(1);
    expect(evidence.reverseCumulative.at(-1)).toBeGreaterThan(0);
    for (let index = 1; index < evidence.cumulative.length; index += 1) {
      expect(evidence.cumulative[index]).toBeGreaterThanOrEqual(evidence.cumulative[index - 1]);
      expect(evidence.reverseCumulative[index]).toBeLessThanOrEqual(evidence.reverseCumulative[index - 1]);
    }
    const cumulativeAtBoundaries = [0, ...histogram.map((bin) => bin.cumulativeProbability ?? 0)];
    const reverseAtBoundaries = [...histogram.map((bin) => bin.reverseCumulativeProbability ?? 0), 0];
    expect(cumulativeAtBoundaries).toHaveLength(reverseAtBoundaries.length);
    cumulativeAtBoundaries.forEach((probability, index) => {
      expect(probability + reverseAtBoundaries[index]).toBeCloseTo(1, 12);
    });
  });

  it('固定输入的统计和分箱结果稳定，百分位 below/above 语义互补', () => {
    const first = summarize(values);
    const second = summarize([...values]);
    expect(first).toEqual(second);
    expect(first.percentiles).toMatchObject({ p10: -3, p50: 1, p90: 6 });

    const sorted = [...values].sort((left, right) => left - right);
    expect(probabilityAtValue(sorted, 1.5, 'below')).toBeCloseTo(0.5, 12);
    expect(probabilityAtValue(sorted, 1.5, 'above')).toBeCloseTo(0.5, 12);
    expect(probabilityAtValue([1, 2, 2, 3], 2, 'below')).toBe(0.75);
    expect(probabilityAtValue([1, 2, 2, 3], 2, 'above')).toBe(0.75);
    expect(buildDistributionView(values, 'frequency', 4).reduce((sum, bin) => sum + bin.value, 0)).toBe(values.length);
    expect(buildDistributionView(values, 'probability', 4).reduce((sum, bin) => sum + bin.value, 0)).toBeCloseTo(1, 12);
    const density = buildDistributionView(values, 'density', 4);
    expect(density.reduce((sum, bin) => sum + bin.value * (bin.width ?? 0), 0)).toBeCloseTo(1, 12);
    expect(density.every((bin) => Number.isFinite(bin.value))).toBe(true);
    const bands = buildCertaintyBands(values, [0.5, 0.8, 0.95]);
    expect(bands).toHaveLength(3);
    expect(bands.every((band) => band.lower <= band.median && band.median <= band.upper)).toBe(true);
    expect(bands.every((band) => band.median === first.median)).toBe(true);
    expect(bands[0].lower).toBeGreaterThanOrEqual(bands[1].lower);
    expect(bands[0].upper).toBeLessThanOrEqual(bands[1].upper);
    expect(percentile(sorted, 0)).toBe(sorted[0]);
    expect(percentile(sorted, 1)).toBe(sorted.at(-1));
  });

  it('退化常数样本只生成一个完整频数箱', () => {
    const histogram = buildHistogram([3, 3, 3, 3], 18);
    expect(histogram).toEqual([expect.objectContaining({
      minimum: 3,
      maximum: 3,
      count: 4,
      probability: 1,
      density: 0,
      cumulativeProbability: 1,
      reverseCumulativeProbability: 1,
      width: 0,
    })]);
    expect(buildDistributionView([3, 3, 3, 3], 'density', 18)).toEqual([
      expect.objectContaining({ density: 0, value: 0, displayValue: 0 }),
    ]);
  });

  it('极端有限端点不会产生非有限分箱字段或破坏累计概率', () => {
    const extreme = [-Number.MAX_VALUE, Number.MAX_VALUE];
    const histogram = buildHistogram(extreme, 4);
    expect(histogram).toHaveLength(4);
    expect(histogram.flatMap((bin) => [bin.minimum, bin.maximum, bin.width, bin.probability, bin.density, bin.cumulativeProbability, bin.reverseCumulativeProbability]).every(Number.isFinite)).toBe(true);
    expect(histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(2);
    expect(histogram.at(-1)?.cumulativeProbability).toBe(1);
    expect(histogram[0]?.reverseCumulativeProbability).toBe(1);
    const display = buildDisplayHistogram(extreme, 4);
    expect(display.bins.flatMap((bin) => [bin.minimum, bin.maximum, bin.width, bin.probability, bin.density]).every(Number.isFinite)).toBe(true);
  });

  it('非有限试验不进入分母，异常分箱数归一为一个完整箱', () => {
    const histogram = buildHistogram([Number.NaN, Number.POSITIVE_INFINITY, -2, 0, 2], -3.7);
    expect(histogram).toHaveLength(1);
    expect(histogram[0]).toMatchObject({ minimum: -2, maximum: 2, count: 3, probability: 1, cumulativeProbability: 1, reverseCumulativeProbability: 1 });
    const display = buildDisplayHistogram([Number.NaN, Number.NEGATIVE_INFINITY, -2, 0, 2], Number.NaN, 0);
    expect(display.totalCount).toBe(3);
    expect(display.displayedCount).toBe(3);
    expect(display.belowRangeCount + display.aboveRangeCount).toBe(0);
    expect(display.bins).toHaveLength(1);
    expect(display.bins[0]?.probability).toBe(1);
  });

  it('Spearman 等级相关处理重复值并保留正负方向', () => {
    expect(spearmanRankCorrelation([1, 1, 2, 3, 3], [10, 10, 20, 30, 30])).toBeCloseTo(1, 12);
    expect(spearmanRankCorrelation([1, 1, 2, 3, 3], [30, 30, 20, 10, 10])).toBeCloseTo(-1, 12);
    expect(spearmanRankCorrelation([1, 1, 2, 3, 3], [10, 20, 30, 40, 50])).toBeCloseTo(0.9486833, 6);
    expect(spearmanRankCorrelation([1, Number.NaN, 2, 3], [1, 2, 3, 4])).toBeCloseTo(1, 12);
  });

  it('Contribution To Variance 按平方等级相关归一化并按绝对影响排序', () => {
    const result = sensitivityResults([
      { label: '正向输入', values: [1, 2, 3, 4, 5] },
      { label: '反向输入', values: [5, 4, 3, 2, 1] },
      { label: '常数输入', values: [7, 7, 7, 7, 7] },
    ], [10, 20, 30, 40, 50]);

    expect(result.map((item) => item.label)).toEqual(['正向输入', '反向输入', '常数输入']);
    expect(result[0].rankCorrelation).toBeCloseTo(1, 12);
    expect(result[1].rankCorrelation).toBeCloseTo(-1, 12);
    expect(result[2].rankCorrelation).toBe(0);
    expect(result.map((item) => item.contributionToVariance)).toEqual([0.5, 0.5, 0]);
    expect(result.reduce((sum, item) => sum + item.contributionToVariance, 0)).toBeCloseTo(1, 12);
  });
});

describe('图形视图切换真实数据证据', () => {
  async function openChart() {
    const user = userEvent.setup();
    render(createElement(App));
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '24');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
  }

  it('概率/累积/反向累积/统计量视图更新 aria 语义，并要求数据几何不完全相同', async () => {
    const { user, chart } = await openChart();
    const chartImage = within(chart).getByRole('img', { name: /频率计算结果/ });
    const geometry = (svg: HTMLElement) => Array.from(svg.querySelectorAll('rect.chart-bar, polyline.distribution-line')).map((element) => ({
      tag: element.tagName,
      x: element.getAttribute('x'),
      y: element.getAttribute('y'),
      height: element.getAttribute('height'),
      points: element.getAttribute('points'),
    }));
    const probabilityGeometry = geometry(chartImage);
    expect(probabilityGeometry.length).toBeGreaterThan(0);

    await user.click(within(chart).getByRole('button', { name: '累积' }));
    const cumulativeImage = within(chart).getByRole('img', { name: /累积计算结果/ });
    expect(cumulativeImage).toBeInTheDocument();
    const cumulativeGeometry = geometry(cumulativeImage);
    const cumulativePoints = cumulativeImage.querySelector('polyline.distribution-line')?.getAttribute('points')?.split(' ').map((point) => point.split(',').map(Number)) ?? [];
    const cumulativeTail = cumulativeImage.querySelector('.distribution-tail')?.textContent;

    await user.click(within(chart).getByRole('button', { name: '反向累积' }));
    const reverseImage = within(chart).getByRole('img', { name: /反向累积计算结果/ });
    expect(reverseImage).toBeInTheDocument();
    const reverseGeometry = geometry(reverseImage);
    const reversePoints = reverseImage.querySelector('polyline.distribution-line')?.getAttribute('points')?.split(' ').map((point) => point.split(',').map(Number)) ?? [];

    await user.click(within(chart).getByRole('button', { name: '统计量' }));
    expect(within(chart).getByRole('table', { name: /统计量表$/ })).toBeInTheDocument();
    expect(within(chart).getAllByRole('region', { name: '运行结果谱系' })).toHaveLength(1);
    expect(within(chart).queryByRole('img', { name: /统计量计算结果/ })).not.toBeInTheDocument();
    expect(within(chart).getAllByText(/均值/).length).toBeGreaterThan(0);
    expect(within(chart).getAllByText(/中位数/).length).toBeGreaterThan(0);
    expect(within(chart).getByText('方差')).toBeInTheDocument();
    expect(within(chart).getByText('偏度')).toBeInTheDocument();
    expect(within(chart).getByText('峰度')).toBeInTheDocument();
    expect(within(chart).getByText('变异系数')).toBeInTheDocument();
    expect(within(chart).getByText('均值标准误')).toBeInTheDocument();
    expect(within(chart).getByText('极差')).toBeInTheDocument();
    expect(within(chart).getAllByText(/标准差/).length).toBeGreaterThan(0);

    expect(cumulativeGeometry).not.toEqual(probabilityGeometry);
    expect(reverseGeometry).not.toEqual(probabilityGeometry);
    expect(cumulativeGeometry).not.toEqual(reverseGeometry);
    expect(cumulativePoints).toHaveLength(reversePoints.length);
    expect(cumulativePoints.length).toBeGreaterThan(2);
    const displayedTrials = Number(cumulativeImage.getAttribute('data-displayed-trials'));
    const belowRange = Number(cumulativeImage.getAttribute('data-below-range'));
    const aboveRange = Number(cumulativeImage.getAttribute('data-above-range'));
    expect(displayedTrials + belowRange + aboveRange).toBe(24);
    expect(cumulativePoints[0]?.[1]).toBeCloseTo(235 - belowRange / 24 * 190, 10);
    expect(cumulativePoints.at(-1)?.[1]).toBeCloseTo(235 - (24 - aboveRange) / 24 * 190, 10);
    expect(reversePoints[0]?.[1]).toBeCloseTo(235 - (24 - belowRange) / 24 * 190, 10);
    expect(reversePoints.at(-1)?.[1]).toBeCloseTo(235 - aboveRange / 24 * 190, 10);
    cumulativePoints.forEach(([x, y], index) => {
      expect(reversePoints[index]?.[0]).toBeCloseTo(x, 10);
      expect(y + (reversePoints[index]?.[1] ?? Number.NaN)).toBeCloseTo(280, 10);
    });
    expect(cumulativeTail).toContain(`显示范围 ${displayedTrials.toLocaleString('zh-CN')} / 24 次`);
    expect(cumulativeTail).toContain(`端点 ${(belowRange / 24 * 100).toFixed(2)}% → ${((24 - aboveRange) / 24 * 100).toFixed(2)}%`);
    expect(reverseImage.querySelector('.distribution-tail')).toHaveTextContent(`端点 ${((24 - belowRange) / 24 * 100).toFixed(2)}% → ${(aboveRange / 24 * 100).toFixed(2)}%`);
  });

  it('Forecast、Statistics 与 Percentiles 视图只保留一个运行结果谱系，表格复用同一审计字段', async () => {
    const { user, chart } = await openChart();
    const forecastLineages = within(chart).getAllByRole('region', { name: '运行结果谱系' });
    expect(forecastLineages).toHaveLength(1);
    const forecastLineage = forecastLineages[0]!;
    const runId = forecastLineage.getAttribute('data-run-id');
    const modelHash = forecastLineage.getAttribute('data-model-hash');
    const percentileDirection = within(chart).getByRole('img', { name: /频率计算结果/ }).getAttribute('data-percentile-direction');
    expect(runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(percentileDirection).toMatch(/^(above|below)$/);

    await user.click(within(chart).getByRole('button', { name: '统计量' }));
    const statisticsLineages = within(chart).getAllByRole('region', { name: '运行结果谱系' });
    expect(statisticsLineages).toHaveLength(1);
    expect(statisticsLineages[0]).toHaveAttribute('data-run-id', runId);
    expect(statisticsLineages[0]).toHaveAttribute('data-model-hash', modelHash);

    const table = within(chart).getByRole('table', { name: /统计量表$/ });
    expect(table).toHaveAttribute('data-run-id', runId);
    expect(table).toHaveAttribute('data-model-hash', modelHash);
    expect(table).toHaveAttribute('data-result-version', '1.1.0');
    expect(table).toHaveAttribute('data-engine-version', '0.2.0');
    expect(table).toHaveAttribute('data-seed');
    expect(table).toHaveAttribute('data-requested-trials', '24');
    expect(table).toHaveAttribute('data-completed-trials', '24');
    expect(table).toHaveAttribute('data-calculation-errors', '0');
    expect(table).toHaveAttribute('data-sampling-method', 'monte-carlo');
    expect(table).toHaveAttribute('data-percentile-direction', percentileDirection as string);
    expect(table).toHaveAttribute('data-same-random-numbers', 'true');
    expect(table).toHaveAttribute('data-trial-index-status', 'provided');
    expect(table).toHaveAttribute('data-trial-index-count', '24');

    await user.click(within(chart).getByRole('button', { name: '百分位数' }));
    const percentilesLineages = within(chart).getAllByRole('region', { name: '运行结果谱系' });
    expect(percentilesLineages).toHaveLength(1);
    expect(percentilesLineages[0]).toHaveAttribute('data-run-id', runId);
    expect(percentilesLineages[0]).toHaveAttribute('data-model-hash', modelHash);

    const percentilesTable = within(chart).getByRole('table', { name: /百分位数表$/ });
    [
      'data-run-id',
      'data-model-hash',
      'data-result-version',
      'data-engine-version',
      'data-seed',
      'data-requested-trials',
      'data-completed-trials',
      'data-calculation-errors',
      'data-sampling-method',
      'data-percentile-direction',
      'data-same-random-numbers',
      'data-trial-index-status',
      'data-trial-index-count',
    ].forEach((attribute) => {
      expect(percentilesTable.getAttribute(attribute), attribute).toBe(table.getAttribute(attribute));
    });
  });

  it('图表 SVG 的谱系字段与当前运行结果谱系面板一致', async () => {
    const { chart } = await openChart();
    const svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    const lineage = within(chart).getByRole('region', { name: '运行结果谱系' });
    const runId = await svg.getAttribute('data-run-id');
    const modelHash = await svg.getAttribute('data-model-hash');
    const resultVersion = await svg.getAttribute('data-result-version');
    expect(runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(resultVersion).toBe('1.1.0');
    expect(within(lineage).getByText(runId as string)).toBeInTheDocument();
    expect(within(lineage).getByText(modelHash as string)).toBeInTheDocument();
    expect(within(lineage).getByText(resultVersion as string)).toBeInTheDocument();
  });

  it('分布游标读取当前分箱和累计边界，不显示固定均值伪读数', async () => {
    const { user, chart } = await openChart();
    const cursorButton = within(chart).getByRole('button', { name: '开启图表游标' });
    expect(cursorButton).toHaveAttribute('aria-pressed', 'false');
    await user.click(cursorButton);
    expect(within(chart).getByRole('button', { name: '关闭图表游标' })).toHaveAttribute('aria-pressed', 'true');

    const probabilitySvg = within(chart).getByRole('img', { name: /频率计算结果/ });
    Object.defineProperty(probabilitySvg, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, width: 640, height: 290, right: 640, bottom: 290, x: 0, y: 0, toJSON: () => ({}) }) });
    fireEvent.mouseMove(probabilitySvg, { clientX: 320, clientY: 120 });
    const probabilityCursor = probabilitySvg.querySelector('.chart-cursor');
    expect(probabilityCursor).not.toBeNull();
    expect(probabilityCursor).toHaveAttribute('data-cursor-index');
    expect(Number(probabilityCursor?.getAttribute('data-cursor-count'))).toBeGreaterThanOrEqual(0);
    expect(probabilityCursor).toHaveTextContent('范围：');
    expect(probabilityCursor).toHaveTextContent('概率：');
    expect(probabilityCursor).not.toHaveTextContent('均值：');

    await user.click(within(chart).getByRole('button', { name: '累积' }));
    const cumulativeSvg = within(chart).getByRole('img', { name: /累积计算结果/ });
    Object.defineProperty(cumulativeSvg, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, width: 640, height: 290, right: 640, bottom: 290, x: 0, y: 0, toJSON: () => ({}) }) });
    fireEvent.mouseMove(cumulativeSvg, { clientX: 600, clientY: 80 });
    const cumulativeCursor = cumulativeSvg.querySelector('.chart-cursor');
    expect(cumulativeCursor).toHaveTextContent('阈值：≤');
    const aboveRange = Number(cumulativeSvg.getAttribute('data-above-range'));
    const finalProbability = (24 - aboveRange) / 24;
    expect(cumulativeCursor).toHaveTextContent(`累计概率：${(finalProbability * 100).toFixed(2)}%`);
    expect(Number(cumulativeCursor?.getAttribute('data-cursor-value'))).toBeCloseTo(finalProbability, 12);
    expect(Number(cumulativeCursor?.getAttribute('data-cursor-count'))).toBe(24 - aboveRange);
  });

  it('密度视图使用中文语义、真实概率密度柱和有限 SVG 几何', async () => {
    const { user, chart } = await openChart();
    await user.click(within(chart).getByRole('button', { name: '密度' }));

    const svg = within(chart).getByRole('img', { name: /预测 概率密度计算结果/ });
    expect(svg.querySelector('.axis-title')).toHaveTextContent('概率密度');
    expect(svg.querySelectorAll('rect.chart-bar').length).toBeGreaterThan(0);
    const geometry = Array.from(svg.querySelectorAll('*')).flatMap((element) =>
      ['x', 'y', 'width', 'height', 'points', 'd'].map((attribute) => element.getAttribute(attribute)).filter(Boolean),
    );
    expect(geometry.every((value) => !/NaN|Infinity/.test(value as string))).toBe(true);
    expect(svg.getAttribute('data-run-id')).toMatch(/^run-/);
    expect(svg.getAttribute('data-model-hash')).toMatch(/^fnv1a64:/);
  });

  it('高于方向的百分位表和替代摘要明确方向，不伪装成递增区间', async () => {
    const { user, chart } = await openChart();
    expect(within(chart).getByText(/高于方向 P10 阈值为.*P90 阈值为/)).toBeInTheDocument();
    expect(within(chart).queryByText(/第 10 至第 90 百分位区间/)).not.toBeInTheDocument();

    await user.click(within(chart).getByRole('button', { name: '百分位数' }));
    const table = within(chart).getByRole('table', { name: /百分位数表$/ });
    const p10Row = within(table).getByRole('row', { name: /P10（高于某个值）/ });
    const p90Row = within(table).getByRole('row', { name: /P90（高于某个值）/ });
    const p10 = Number(within(p10Row).getAllByRole('cell')[0].textContent?.replace(/,/g, ''));
    const p90 = Number(within(p90Row).getAllByRole('cell')[0].textContent?.replace(/,/g, ''));
    expect(p10).toBeGreaterThan(p90);
  });

  it('普通仿真以两个相关预测的当前统计生成产品派生趋势带，不再要求 Predictor 期间元数据', async () => {
    const { user, chart } = await openChart();
    await user.click(within(chart).getByRole('button', { name: '趋势' }));
    const trend = within(chart).getByRole('img', { name: /趋势.*计算结果/ });
    expect(trend).toHaveAttribute('data-result-origin', 'simulation');
    expect(trend).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(trend).toHaveAttribute('data-trend-source', 'simulation-forecast-distributions');
    expect(JSON.parse(trend.getAttribute('data-trend-forecast-ids') ?? 'null')).toHaveLength(2);
    expect(trend.querySelectorAll('polygon.trend-band')).toHaveLength(1);
    expect(trend.querySelectorAll('polyline.trend-median')).toHaveLength(1);
    expect(within(chart).queryByText('当前预测没有可核验的期间元数据，无法生成趋势区间带')).not.toBeInTheDocument();
  });

  it('绑定真实 Predictor 期间元数据时才渲染中位数和 P10-P90 区间带', async () => {
    const result = runSimulation(trendModel, 24, 77);
    const predictor = forecastTimeSeries({
      id: 'predictor-regression',
      name: '真实期间预测',
      values: [10, 12, 14, 16, 18, 20],
      horizon: 3,
      method: 'linear-trend',
      source: { workbookId: result.modelId, seriesId: 'forecast', range: '历史!A1:A6', unit: '件' },
    });
    expect(predictor.source.seriesId).toBe('forecast');
    expect(predictor.forecasts.every((point) => point.lower <= point.value && point.value <= point.upper)).toBe(true);
    expect(predictor.forecasts.map((point) => point.period)).toEqual([7, 8, 9]);
    expect(predictor.forecasts.every((point) => Number.isFinite(point.value) && Number.isFinite(point.lower) && Number.isFinite(point.upper))).toBe(true);
    expect(predictor.source.unit).toBe('件');
    expect(predictor.runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(predictor.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(predictor.resultVersion).toBe('1.0.0');
  });

  it('完成真实 Predictor 后自动选择绑定预测，并渲染对应置信区间和中位线', async () => {
    const { user, chart } = await openChart();
    await user.click(within(chart).getByRole('button', { name: /^关闭$/ }));
    await user.click(screen.getByRole('button', { name: /时间序列预测，预测工作流/ }));

    const predictor = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(predictor).getByRole('button', { name: '开始预测' }));
    expect(within(predictor).getByText('预测结果来自当前工作簿历史数据和自主时间序列算法。')).toBeInTheDocument();
    expect(within(predictor).getByText('12 个未来周期')).toBeInTheDocument();
    await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const trendDialog = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(trendDialog).getByRole('button', { name: '趋势' }));

    const trendImage = await within(trendDialog).findByRole('img', { name: '趋势计算结果' });
    expect(trendImage.querySelectorAll('polygon.trend-band')).toHaveLength(1);
    expect(trendImage.querySelectorAll('polyline.trend-median')).toHaveLength(1);
    expect(trendImage.querySelectorAll('.trend-period-label')).toHaveLength(18);
    expect(trendImage).toHaveAttribute('data-history-count', '6');
    expect(trendImage).toHaveAttribute('data-fitted-count', '6');
    expect(trendImage).toHaveAttribute('data-forecast-count', '12');
    expect(trendImage).toHaveAttribute('data-confidence-level', '0.95');
    expect(trendImage).toHaveAttribute('data-period-count', '18');
    expect(trendImage.querySelector('.axis-title')).toHaveTextContent('95% 置信区间与中位数');
    expect(trendImage.getAttribute('data-run-id')).toMatch(/^predictor-/);
    expect(within(trendDialog).getByRole('region', { name: '预测运行谱系' })).toBeInTheDocument();
    expect(within(trendDialog).queryByRole('status')).not.toBeInTheDocument();
  });

  it('切换到蒙特卡洛重置后清除 Predictor 趋势谱系并回到结果门禁', async () => {
    const { user, chart: simulationChart } = await openChart();
    await user.click(within(simulationChart).getByRole('button', { name: /^关闭$/ }));
    await user.click(screen.getByRole('button', { name: /时间序列预测，预测工作流/ }));

    const predictor = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(predictor).getByRole('button', { name: '开始预测' }));
    expect(within(predictor).getByText('预测结果来自当前工作簿历史数据和自主时间序列算法。')).toBeInTheDocument();
    await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const predictorChart = screen.getByRole('dialog', { name: '图表' });
    const predictorTrend = await within(predictorChart).findByRole('img', { name: '趋势计算结果' });
    expect(predictorTrend.querySelector('.trend-median')).toBeInTheDocument();
    const oldRunId = predictorTrend.getAttribute('data-run-id');
    expect(oldRunId).toMatch(/^predictor-/);
    expect(within(predictorChart).getByRole('region', { name: '预测运行谱系' })).toHaveAttribute('data-run-id', oldRunId);
    await user.click(within(predictorChart).getByRole('button', { name: /^关闭$/ }));

    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(within(preferences).getByRole('button', { name: '确定' }));
    expect(screen.queryByRole('dialog', { name: '运行偏好' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const resetChart = screen.getByRole('dialog', { name: '图表' });
    expect(within(resetChart).queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(within(resetChart).queryByRole('region', { name: '运行结果谱系' })).not.toBeInTheDocument();
    expect(within(resetChart).getByText('尚无计算结果')).toBeInTheDocument();
    expect(within(resetChart).getByRole('button', { name: /开始计算/ })).toBeInTheDocument();
  });

  it('敏感性图默认显示方差贡献并可切换等级相关，两个视图使用真实指标轴', async () => {
    const { user, chart } = await openChart();
    await user.click(within(chart).getByRole('button', { name: '敏感性' }));
    const sensitivityImage = within(chart).getByRole('img', { name: /敏感性.*计算结果/ });
    expect(sensitivityImage.querySelectorAll('rect.sensitivity-bar').length).toBeGreaterThan(0);
    expect(sensitivityImage.querySelector('.axis-title')?.textContent).toBe('方差贡献（Contribution To Variance）');
    const contributionValues = Array.from(sensitivityImage.querySelectorAll('rect.sensitivity-bar + text')).map((node) => node.textContent);
    expect(contributionValues.every((value) => value?.endsWith('%'))).toBe(true);

    await user.click(within(chart).getByRole('button', { name: '等级相关（Rank Correlation）' }));
    expect(sensitivityImage.querySelector('.axis-title')?.textContent).toBe('等级相关（Rank Correlation）');
    const rankValues = Array.from(sensitivityImage.querySelectorAll('rect.sensitivity-bar + text')).map((node) => node.textContent);
    expect(contributionValues.length).toBe(rankValues.length);
    expect(contributionValues).not.toEqual(rankValues);
  });
});
