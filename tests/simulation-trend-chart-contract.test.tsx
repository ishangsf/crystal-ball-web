/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { runSimulation } from '../src/engine/simulation';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';

afterEach(() => cleanup());

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);

function completedSimulationDocument() {
  const simulationResult = runSimulation(runtime, 32, 20260824);
  const document = createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    simulationResult,
  }, new Date('2026-08-24T00:00:00.000Z'));
  return { document, simulationResult };
}

async function openCompletedTrend() {
  const user = userEvent.setup();
  const { document, simulationResult } = completedSimulationDocument();
  render(<App />);
  await user.upload(
    screen.getByLabelText('导入开放模型'),
    new File([JSON.stringify(document)], 'ordinary-simulation-trend.cbw.json', { type: 'application/json' }),
  );
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复仿真结果快照'));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const dialog = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(dialog).getByRole('button', { name: '趋势' }));
  return { user, dialog, simulationResult };
}

type SvgPoint = { x: number; y: number };

function readFinitePoints(element: Element): SvgPoint[] {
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

function expectPoint(actual: SvgPoint, expected: SvgPoint) {
  expect(actual.x).toBeCloseTo(expected.x, 10);
  expect(actual.y).toBeCloseTo(expected.y, 10);
}

describe('普通 SimulationResult 趋势图合同', () => {
  it('两个相关预测按当前试验统计生成 P10/中位数/P90 带，并绑定产品仿真谱系', async () => {
    const { dialog, simulationResult } = await openCompletedTrend();
    const forecastIds = runtime.forecasts.slice(0, 2).map((item) => item.id);
    const series = forecastIds.map((id) => simulationResult.forecasts[id]!);
    const expectedLower = series.map((item) => Math.min(item.statistics.percentiles.p10, item.statistics.percentiles.p90));
    const expectedMedians = series.map((item) => item.statistics.median);
    const expectedUpper = series.map((item) => Math.max(item.statistics.percentiles.p10, item.statistics.percentiles.p90));
    series.forEach((item, index) => {
      expect([expectedLower[index], expectedMedians[index], expectedUpper[index]].every(Number.isFinite)).toBe(true);
      expect(expectedLower[index]).toBeLessThanOrEqual(expectedMedians[index]!);
      expect(expectedMedians[index]).toBeLessThanOrEqual(expectedUpper[index]!);
      expect(item.values).toHaveLength(simulationResult.completedTrials);
    });

    const chart = within(dialog).getByRole('img', { name: '趋势计算结果' });
    expect(chart).toHaveAttribute('data-result-origin', 'simulation');
    expect(chart).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(chart).toHaveAttribute('data-chart-contract', 'simulation-trend');
    expect(chart).toHaveAttribute('data-run-id', simulationResult.runId);
    expect(chart).toHaveAttribute('data-model-hash', simulationResult.modelHash);
    expect(chart).toHaveAttribute('data-result-version', simulationResult.resultVersion);
    expect(chart).toHaveAttribute('data-engine-version', simulationResult.engineVersion);
    expect(chart).toHaveAttribute('data-trend-source', 'simulation-forecast-distributions');
    expect(JSON.parse(chart.getAttribute('data-trend-forecast-ids') ?? 'null')).toEqual(forecastIds);
    expect(JSON.parse(chart.getAttribute('data-trend-period-labels') ?? 'null')).toEqual(series.map((item) => item.name));
    expect(chart).toHaveAttribute('data-trend-interval-label', 'P10–P90 确定性区间');
    expect(expectedLower.every((value, index) => value <= expectedMedians[index]! && expectedMedians[index]! <= expectedUpper[index]!)).toBe(true);

    const band = chart.querySelector('polygon.trend-band');
    const median = chart.querySelector('polyline.trend-median');
    expect(band).not.toBeNull();
    expect(median).not.toBeNull();
    const bandPoints = readFinitePoints(band!);
    const medianPoints = readFinitePoints(median!);
    const allValues = [...expectedLower, ...expectedMedians, ...expectedUpper];
    const minimum = Math.min(...allValues);
    const maximum = Math.max(...allValues);
    expect(maximum).toBeGreaterThan(minimum);
    const xCoordinates = series.map((_, index) => 65 + index * 535 / Math.max(1, series.length - 1));
    const expectedBandPoints = [
      ...expectedUpper.map((value, index) => ({ x: xCoordinates[index]!, y: normalizedY(value, minimum, maximum) })),
      ...expectedLower.map((value, index) => ({ x: xCoordinates[index]!, y: normalizedY(value, minimum, maximum) })).reverse(),
    ];
    const expectedMedianPoints = expectedMedians.map((value, index) => ({ x: xCoordinates[index]!, y: normalizedY(value, minimum, maximum) }));
    expect(bandPoints).toHaveLength(expectedBandPoints.length);
    expect(medianPoints).toHaveLength(expectedMedianPoints.length);
    bandPoints.forEach((point, index) => expectPoint(point, expectedBandPoints[index]!));
    medianPoints.forEach((point, index) => expectPoint(point, expectedMedianPoints[index]!));
    expect(chart.querySelectorAll('polygon.trend-band')).toHaveLength(1);
    expect(chart.querySelectorAll('polyline.trend-median')).toHaveLength(1);
    expect(Array.from(chart.querySelectorAll('.trend-period-label')).map((item) => item.textContent)).toEqual(series.map((item) => item.name));
    expect(within(dialog).getAllByRole('region', { name: '运行结果谱系' })).toHaveLength(1);
    expect(within(dialog).getByText(/未采集 Oracle Trend Chart SVG 或快照黄金，不声明 Oracle 一致/)).toBeInTheDocument();
    expect(chart).not.toHaveAttribute('data-oracle-gold', 'true');
  });

  it('只选择一个预测时 fail-closed，不渲染趋势 SVG 或伪区间', async () => {
    const { user, dialog } = await openCompletedTrend();
    const selection = within(dialog).getByRole('group', { name: '选择相关预测（按显示顺序）' });
    const forecastNames = runtime.forecasts.slice(0, 2).map((item) => item.name);
    expect(within(selection).getByRole('checkbox', { name: forecastNames[0] })).toBeChecked();
    expect(within(selection).getByRole('checkbox', { name: forecastNames[1] })).toBeChecked();

    await user.click(within(selection).getByRole('checkbox', { name: forecastNames[1] }));

    expect(within(selection).getByRole('alert')).toHaveTextContent('至少选择两个相关预测');
    expect(within(dialog).getByRole('status')).toHaveTextContent('至少需要两个相关预测');
    expect(within(dialog).queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/P10.*P90 区间与中位数/)).not.toBeInTheDocument();
  });
});
