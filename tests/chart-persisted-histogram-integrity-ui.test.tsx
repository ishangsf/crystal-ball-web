/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { runSimulation } from '../src/engine/simulation';
import type { HistogramBin, SimulationResult, SimulationSeries } from '../src/engine/types';
import { buildHistogram } from '../src/engine/statistics';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';

afterEach(() => cleanup());

const workbook = workbooks[0]!;
const runtime = buildRuntimeModel(workbook, workbook.cells);

type PersistedSimulationDocument = ReturnType<typeof createOpenModelDocument> & {
  results: {
    simulation: SimulationResult;
  };
};

function completedDocument() {
  const simulationResult = runSimulation(runtime, 24, 20260824);
  return createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
    correlations: [],
    simulationResult,
  }, new Date('2026-08-24T00:00:00.000Z')) as PersistedSimulationDocument;
}

function coherentlyTamperHistogram(series: SimulationSeries) {
  const histogram = series.histogram.map((bin) => ({ ...bin }));
  const sourceIndex = histogram.findIndex((bin) => bin.count > 0);
  const targetIndex = sourceIndex === 0 ? 1 : sourceIndex - 1;
  expect(sourceIndex).toBeGreaterThanOrEqual(0);
  expect(targetIndex).toBeGreaterThanOrEqual(0);
  expect(targetIndex).toBeLessThan(histogram.length);

  histogram[sourceIndex]!.count -= 1;
  histogram[targetIndex]!.count += 1;
  let cumulativeCount = 0;
  histogram.forEach((bin) => {
    const previousCumulative = cumulativeCount;
    cumulativeCount += bin.count;
    const reverseCumulativeCount = series.values.length - previousCumulative;
    const width = bin.width ?? bin.maximum - bin.minimum;
    bin.width = width;
    bin.probability = bin.count / series.values.length;
    bin.density = width > 0 ? bin.probability / width : 0;
    bin.cumulativeCount = cumulativeCount;
    bin.cumulativeProbability = cumulativeCount / series.values.length;
    bin.reverseCumulativeCount = reverseCumulativeCount;
    bin.reverseCumulativeProbability = reverseCumulativeCount / series.values.length;
  });
  return histogram;
}

function expectInternallyCoherent(histogram: HistogramBin[], total: number) {
  let cumulativeCount = 0;
  for (const bin of histogram) {
    const previousCumulative = cumulativeCount;
    cumulativeCount += bin.count;
    const reverseCumulativeCount = total - previousCumulative;
    expect([bin.minimum, bin.maximum, bin.width, bin.count, bin.probability, bin.density,
      bin.cumulativeCount, bin.cumulativeProbability, bin.reverseCumulativeCount,
      bin.reverseCumulativeProbability].every(Number.isFinite)).toBe(true);
    expect(bin.count).toBeGreaterThanOrEqual(0);
    expect(bin.probability).toBeCloseTo(bin.count / total, 12);
    expect(bin.density).toBeCloseTo(bin.width! > 0 ? bin.probability! / bin.width! : 0, 12);
    expect(bin.cumulativeCount).toBe(cumulativeCount);
    expect(bin.cumulativeProbability).toBeCloseTo(cumulativeCount / total, 12);
    expect(bin.reverseCumulativeCount).toBe(reverseCumulativeCount);
    expect(bin.reverseCumulativeProbability).toBeCloseTo(reverseCumulativeCount / total, 12);
  }
  expect(cumulativeCount).toBe(total);
}

describe('持久化图表分箱与试验值同源门禁', () => {
  it('拒绝内部字段自洽但不再由 values 派生的完整仿真快照，且不渲染 SVG 或统计表', async () => {
    const user = userEvent.setup();
    const document = completedDocument();
    const forecastId = runtime.forecasts[0]!.id;
    const forecast = document.results.simulation.forecasts[forecastId]!;
    const originalCounts = forecast.histogram.map((bin) => bin.count);
    forecast.histogram = coherentlyTamperHistogram(forecast);

    expectInternallyCoherent(forecast.histogram, forecast.values.length);
    expect(forecast.histogram.map((bin) => bin.count)).not.toEqual(originalCounts);
    expect(forecast.histogram.map((bin) => bin.count)).not.toEqual(
      buildHistogram(forecast.values, forecast.histogram.length).map((bin) => bin.count),
    );

    render(<App />);
    await user.upload(
      screen.getByLabelText('导入开放模型'),
      new File([JSON.stringify(document)], 'tampered-histogram.cbw.json', { type: 'application/json' }),
    );

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('仿真结果快照未通过当前模型校验，已丢弃。');
    });
    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(workbook.id);

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/图表未打开：仿真结果快照序列“变更返工工作量”的结果分箱与试验值不一致。/);
    });
    expect(screen.queryByRole('dialog', { name: '图表' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /计算结果/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /统计量表$/ })).not.toBeInTheDocument();
    for (const label of ['有效试验数', '总试验数', '均值', '中位数', '标准差', '方差', '偏度', '峰度']) {
      expect(screen.queryByText(label, { exact: true })).not.toBeInTheDocument();
    }
  });
});
