/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { runSimulation } from '../src/engine/simulation';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument, validateOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';

afterEach(() => cleanup());

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);
const forecastIds = runtime.forecasts.map((item) => item.id);
const firstForecastId = forecastIds[0]!;
const secondForecastId = forecastIds[1]!;
type ExplicitTrend = NonNullable<SimulationSeries['trend']>;
type TrendPeriod = ExplicitTrend['periods'][number];

const periods: TrendPeriod[] = [
  { label: '阶段一', p10: 10, p50: 15, p90: 20 },
  { label: '阶段二', p10: 14, p50: 21, p90: 28 },
  { label: '阶段三', p10: 18, p50: 27, p90: 36 },
];

const secondPeriods: TrendPeriod[] = [
  { label: '阶段一', p10: 4, p50: 8, p90: 12 },
  { label: '阶段二', p10: 6, p50: 10, p90: 14 },
  { label: '阶段三', p10: 8, p50: 12, p90: 16 },
];

function trend(periodValues: TrendPeriod[] = periods, unit = '人日'): ExplicitTrend {
  return { periods: structuredClone(periodValues), unit };
}

type TrendOptions = {
  seriesTrends?: Partial<Record<string, ExplicitTrend>>;
  timeSeries?: SimulationResult['timeSeries'];
};

function completedSimulationDocument(options: TrendOptions = {}) {
  const simulationResult = structuredClone(runSimulation(runtime, 32, 20260824));
  for (const [id, explicitTrend] of Object.entries(options.seriesTrends ?? {})) {
    const series = simulationResult.forecasts[id];
    if (series && explicitTrend) series.trend = structuredClone(explicitTrend);
  }
  if (options.timeSeries !== undefined) simulationResult.timeSeries = structuredClone(options.timeSeries);
  const document = createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    simulationResult,
  }, new Date('2026-08-24T00:00:00.000Z'));
  return { document, simulationResult };
}

type OpenModelDocument = ReturnType<typeof createOpenModelDocument>;

async function openTrendDocument(document: OpenModelDocument, selectedIds = forecastIds) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(
    screen.getByLabelText('导入开放模型'),
    new File([JSON.stringify(document)], 'ordinary-simulation-trend.cbw.json', { type: 'application/json' }),
  );
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复仿真结果快照'));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const dialog = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(dialog).getByRole('button', { name: '趋势' }));
  const selection = within(dialog).getByRole('group', { name: '选择含显式期间数据的预测' });
  for (const item of runtime.forecasts) {
    const checkbox = within(selection).getByRole('checkbox', { name: item.name }) as HTMLInputElement;
    const shouldBeChecked = selectedIds.includes(item.id);
    if (checkbox.checked !== shouldBeChecked) await user.click(checkbox);
  }
  return { user, dialog, selection };
}

function readFinitePoints(element: Element) {
  const points = element.getAttribute('points')?.trim().split(/\s+/) ?? [];
  expect(points.length).toBeGreaterThanOrEqual(2);
  expect(points.every((point) => point.split(',').length === 2 && point.split(',').every((value) => Number.isFinite(Number(value))))).toBe(true);
  return points.map((point) => {
    const [x, y] = point.split(',').map(Number);
    return { x: x!, y: y! };
  });
}

function normalizedY(value: number, minimum: number, maximum: number) {
  const scale = Math.max(1, Math.abs(minimum), Math.abs(maximum));
  return 235 - ((value / scale - minimum / scale) / (maximum / scale - minimum / scale)) * 190;
}

function expectPoint(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 10);
  expect(actual.y).toBeCloseTo(expected.y, 10);
}

function expectUnavailable(dialog: HTMLElement) {
  expect(within(dialog).queryByRole('img', { name: '仿真显式期间趋势计算结果' })).not.toBeInTheDocument();
  expect(within(dialog).getByText(/显式期间趋势元数据/)).toBeInTheDocument();
}

describe('普通 SimulationResult 趋势图合同', () => {
  it('没有显式 series.trend 或 result.timeSeries 时拒绝把多个 Forecast 伪装成期间', async () => {
    const { document } = completedSimulationDocument();
    const { dialog } = await openTrendDocument(document);

    expectUnavailable(dialog);
    expect(within(dialog).queryByText(/P10.*P90 区间与中位数/)).not.toBeInTheDocument();
  });

  it('单个预测的 series.trend 使用真实期间、P10/P50/P90 几何、单位和完整谱系', async () => {
    const { document, simulationResult } = completedSimulationDocument({
      seriesTrends: { [firstForecastId]: trend() },
    });
    const { dialog, selection } = await openTrendDocument(document, [firstForecastId]);
    const chart = within(dialog).getByRole('img', { name: '仿真显式期间趋势计算结果' });

    expect(within(selection).getByRole('checkbox', { name: runtime.forecasts[0]!.name })).toBeChecked();
    expect(within(selection).getByRole('checkbox', { name: runtime.forecasts[1]!.name })).not.toBeChecked();
    expect(chart).toHaveAttribute('data-result-origin', 'simulation');
    expect(chart).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(chart).toHaveAttribute('data-chart-contract', 'simulation-trend');
    expect(chart).toHaveAttribute('data-trend-source', 'simulation-series-trend');
    expect(JSON.parse(chart.getAttribute('data-trend-forecast-ids') ?? 'null')).toEqual([firstForecastId]);
    expect(JSON.parse(chart.getAttribute('data-trend-period-labels') ?? 'null')).toEqual(periods.map((period) => period.label));
    expect(chart).toHaveAttribute('data-run-id', simulationResult.runId);
    expect(chart).toHaveAttribute('data-model-hash', simulationResult.modelHash);
    expect(chart).toHaveAttribute('data-result-version', simulationResult.resultVersion);
    expect(chart).toHaveAttribute('data-engine-version', simulationResult.engineVersion);
    expect(chart).not.toHaveAttribute('data-oracle-gold', 'true');
    expect(chart.querySelector('.trend-unit-label')).toHaveTextContent('单位：人日');
    expect(chart.querySelector('.chart-y-axis-title')).toHaveTextContent('数值（人日）');
    expect(Array.from(chart.querySelectorAll('.trend-period-label')).map((item) => item.textContent)).toEqual(periods.map((period) => period.label));

    const band = chart.querySelector('polygon.trend-band');
    const median = chart.querySelector('polyline.trend-median');
    expect(band).not.toBeNull();
    expect(median).not.toBeNull();
    const bandPoints = readFinitePoints(band!);
    const medianPoints = readFinitePoints(median!);
    const expectedLower = periods.map((period) => period.p10);
    const expectedMedians = periods.map((period) => period.p50);
    const expectedUpper = periods.map((period) => period.p90);
    const allValues = [...expectedLower, ...expectedMedians, ...expectedUpper];
    const minimum = Math.min(...allValues);
    const maximum = Math.max(...allValues);
    const xCoordinates = periods.map((_, index) => 65 + index * (535 / Math.max(1, periods.length - 1)));
    const expectedBandPoints = [
      ...expectedUpper.map((value, index) => ({ x: xCoordinates[index]!, y: normalizedY(value, minimum, maximum) })),
      ...expectedLower.map((value, index) => ({ x: xCoordinates[index]!, y: normalizedY(value, minimum, maximum) })).reverse(),
    ];
    const expectedMedianPoints = expectedMedians.map((value, index) => ({ x: xCoordinates[index]!, y: normalizedY(value, minimum, maximum) }));
    expect(bandPoints).toHaveLength(expectedBandPoints.length);
    expect(medianPoints).toHaveLength(expectedMedianPoints.length);
    bandPoints.forEach((point, index) => expectPoint(point, expectedBandPoints[index]!));
    medianPoints.forEach((point, index) => expectPoint(point, expectedMedianPoints[index]!));
    expect(within(dialog).getByText(/3 个真实期间 · 1 条显式预测序列/)).toBeInTheDocument();
    expect(within(dialog).getByText(/尚无 Oracle Trend Chart SVG 或快照黄金，不声明 Oracle 一致/)).toBeInTheDocument();
  });

  it('只提供 result.timeSeries 时使用结果级显式期间元数据', async () => {
    const { document } = completedSimulationDocument({
      timeSeries: { [firstForecastId]: trend() },
    });
    const { dialog } = await openTrendDocument(document, [firstForecastId]);
    const chart = within(dialog).getByRole('img', { name: '仿真显式期间趋势计算结果' });

    expect(chart).toHaveAttribute('data-trend-source', 'simulation-result-time-series');
    expect(JSON.parse(chart.getAttribute('data-trend-period-labels') ?? 'null')).toEqual(periods.map((period) => period.label));
    expect(chart.querySelectorAll('polygon.trend-band')).toHaveLength(1);
    expect(chart.querySelectorAll('polyline.trend-median')).toHaveLength(1);
  });

  it('series.trend 与 result.timeSeries 完全一致时同时绑定两个显式来源', async () => {
    const { document } = completedSimulationDocument({
      seriesTrends: { [firstForecastId]: trend() },
      timeSeries: { [firstForecastId]: trend() },
    });
    const { dialog } = await openTrendDocument(document, [firstForecastId]);
    const chart = within(dialog).getByRole('img', { name: '仿真显式期间趋势计算结果' });

    expect(chart).toHaveAttribute('data-trend-source', 'simulation-series-and-result-time-series');
  });

  it.each([
    ['期间标签不一致', (candidate: ExplicitTrend) => ({ ...candidate, periods: candidate.periods.map((period, index) => index === 1 ? { ...period, label: '不同期间' } : period) })],
    ['期间值不一致', (candidate: ExplicitTrend) => ({ ...candidate, periods: candidate.periods.map((period, index) => index === 1 ? { ...period, p50: period.p50 + 0.1 } : period) })],
    ['单位不一致', (candidate: ExplicitTrend) => ({ ...candidate, unit: '小时' })],
  ])('两个显式来源%s时 fail-closed', async (_label, alter) => {
    const baseline = trend();
    const { document } = completedSimulationDocument({
      seriesTrends: { [firstForecastId]: baseline },
      timeSeries: { [firstForecastId]: alter(baseline) },
    });
    const { dialog } = await openTrendDocument(document, [firstForecastId]);

    expectUnavailable(dialog);
  });

  it('重复、空白或未排序的期间数据不生成趋势几何', async () => {
    const { document } = completedSimulationDocument({ seriesTrends: { [firstForecastId]: trend() } });
    document.results.simulation!.forecasts[firstForecastId]!.trend!.periods[1]!.label = '阶段一';
    const { dialog } = await openTrendDocument(document, [firstForecastId]);
    expectUnavailable(dialog);
    expect(within(dialog).queryByRole('img', { name: '仿真显式期间趋势计算结果' })).not.toBeInTheDocument();
  });

  it('多个兼容显式序列按共同标签和单位渲染，而不把序列当作期间', async () => {
    const { document } = completedSimulationDocument({
      seriesTrends: {
        [firstForecastId]: trend(),
        [secondForecastId]: trend(secondPeriods),
      },
    });
    const { dialog } = await openTrendDocument(document);
    const chart = within(dialog).getByRole('img', { name: '仿真显式期间趋势计算结果' });

    expect(chart).toHaveAttribute('data-trend-source', 'simulation-series-trend');
    expect(JSON.parse(chart.getAttribute('data-trend-forecast-ids') ?? 'null')).toEqual([firstForecastId, secondForecastId]);
    expect(JSON.parse(chart.getAttribute('data-trend-period-labels') ?? 'null')).toEqual(periods.map((period) => period.label));
    expect(chart.querySelectorAll('polygon.trend-band')).toHaveLength(2);
    expect(chart.querySelectorAll('polyline.trend-median')).toHaveLength(2);
    expect(within(dialog).getByText(/3 个真实期间 · 2 条显式预测序列/)).toBeInTheDocument();
  });

  it('多个序列的标签或单位不一致时 fail-closed', async () => {
    const { document } = completedSimulationDocument({
      seriesTrends: {
        [firstForecastId]: trend(),
        [secondForecastId]: trend(secondPeriods.map((period, index) => index === 1 ? { ...period, label: '其他期间' } : period)),
      },
    });
    const { dialog } = await openTrendDocument(document);

    expectUnavailable(dialog);
    expect(within(dialog).queryByRole('img', { name: '仿真显式期间趋势计算结果' })).not.toBeInTheDocument();
  });

  it('非有限或非法单位字段由开放模型校验拒绝，而不是进入趋势渲染', () => {
    const { document } = completedSimulationDocument({ seriesTrends: { [firstForecastId]: trend() } });
    const nonFinite = structuredClone(document);
    const nonFiniteTrend = nonFinite.results.simulation!.forecasts[firstForecastId]!.trend!;
    nonFiniteTrend.periods[0]!.p50 = Number.NaN;
    expect(validateOpenModelDocument(nonFinite)).toEqual(expect.arrayContaining([expect.stringContaining('必须仅包含有限的 JSON 安全值')]));

    const itemUnit = structuredClone(document);
    (itemUnit.results.simulation!.forecasts[firstForecastId] as SimulationSeries).unit = '小时';
    expect(validateOpenModelDocument(itemUnit)).toEqual(expect.arrayContaining([expect.stringContaining('元数据与模型对象不一致')]));

    const blankLabel = structuredClone(document);
    blankLabel.results.simulation!.forecasts[firstForecastId]!.trend!.periods[0]!.label = '  ';
    expect(validateOpenModelDocument(blankLabel)).toEqual(expect.arrayContaining([expect.stringContaining('趋势包含无效期间')]));

    const unordered = structuredClone(document);
    unordered.results.simulation!.forecasts[firstForecastId]!.trend!.periods[0]!.p10 = 20;
    expect(validateOpenModelDocument(unordered)).toEqual(expect.arrayContaining([expect.stringContaining('趋势包含无效期间')]));
  });
});
