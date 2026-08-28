/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { exportStandardXlsx } from '../src/io/standardXlsx';

afterEach(() => cleanup());

const observations = [2, 3];
for (let index = 2; index < 24; index += 1) {
  observations.push(1 + 0.45 * observations[index - 1]! - 0.2 * observations[index - 2]!);
}

async function launchPredictor() {
  const user = userEvent.setup();
  render(<App />);
  const cells: Record<string, { value: number }> = {};
  observations.forEach((value, index) => {
    cells[`B${index + 2}`] = { value };
  });
  const bytes = exportStandardXlsx({
    title: 'ANA-005 启动预测门禁',
    sheets: ['历史数据'],
    activeSheet: '历史数据',
    sheetCells: { 历史数据: cells },
  });
  const file = new File([new Uint8Array(bytes)], 'ANA-005 启动预测门禁.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
  await screen.findByRole('grid', { name: 'ANA-005 启动预测门禁 历史数据' });
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const predictor = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(predictor).getByRole('tab', { name: /输入数据/ }));
  const range = within(predictor).getByRole('textbox', { name: /历史数据区域/ });
  await user.clear(range);
  await user.type(range, '历史数据!B2:B25');
  await user.click(within(predictor).getByRole('tab', { name: /方法/ }));
  await user.selectOptions(within(predictor).getByRole('combobox', { name: '预测方法' }), 'arima');
  await user.selectOptions(within(predictor).getByRole('combobox', { name: 'ARIMA 阶数' }), '2,0,0');
  await user.click(within(predictor).getByRole('tab', { name: /选项/ }));
  const horizon = within(predictor).getByRole('spinbutton', { name: '预测周期数' });
  await user.clear(horizon);
  await user.type(horizon, '6');
  await user.click(within(predictor).getByRole('button', { name: '开始预测' }));
  await within(predictor).findByRole('heading', { name: /^ARIMA\(2,0,0\)(?:\s|$)/ });
  return { user, predictor };
}

function numbers(attribute: string | null): number[] {
  return JSON.parse(attribute ?? '[]') as number[];
}

function points(element: Element | null): Array<[number, number]> {
  return (element?.getAttribute('points') ?? '').split(/\s+/).filter(Boolean).map((pair) => {
    const [x, y] = pair.split(',').map(Number);
    return [x, y];
  });
}

describe('P0 ANA-005/GFX-004 Predictor 启动后发布门禁', () => {
  it('真实 Predictor 启动后图形、明细和谱系消费同一历史/拟合/未来/区间结果', async () => {
    const { user, predictor } = await launchPredictor();
    const predictorLineage = within(predictor).getByRole('region', { name: '预测运行谱系' });
    const runId = predictorLineage.getAttribute('data-run-id');
    const modelHash = predictorLineage.getAttribute('data-model-hash');
    expect(runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/);
    expect(modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(predictorLineage).toHaveAttribute('data-result-version', '1.0.0');
    expect(predictorLineage).toHaveAttribute('data-engine-version', '0.2.0');
    expect(within(predictor).getByText('MAE')).toBeInTheDocument();
    expect(within(predictor).getByText('RMSE')).toBeInTheDocument();
    expect(within(predictor).getByText('MAPE')).toBeInTheDocument();

    await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chartDialog = screen.getByRole('dialog', { name: '图表' });
    const svg = within(chartDialog).getByRole('img', { name: '趋势计算结果' });

    expect(svg).toHaveAttribute('data-result-origin', 'predictor');
    expect(svg).toHaveAttribute('data-chart-contract', 'predictor-trend');
    expect(svg).toHaveAttribute('data-run-id', runId);
    expect(svg).toHaveAttribute('data-model-hash', modelHash);
    expect(svg).toHaveAttribute('data-result-version', '1.0.0');
    expect(svg).toHaveAttribute('data-engine-version', '0.2.0');
    expect(svg).toHaveAttribute('data-source-sheet', '历史数据');
    expect(svg).toHaveAttribute('data-source-range', '历史数据!B2:B25');
    expect(svg).toHaveAttribute('data-history-count', String(observations.length));
    expect(svg).toHaveAttribute('data-fitted-count', String(observations.length));
    expect(svg).toHaveAttribute('data-forecast-count', '6');
    expect(Number.isNaN(Date.parse(svg.getAttribute('data-created-at') ?? ''))).toBe(false);

    const medians = numbers(svg.getAttribute('data-forecast-medians'));
    const lowers = numbers(svg.getAttribute('data-forecast-lower-bounds'));
    const uppers = numbers(svg.getAttribute('data-forecast-upper-bounds'));
    const bandwidths = numbers(svg.getAttribute('data-forecast-bandwidths'));
    expect([medians, lowers, uppers, bandwidths].every((series) => series.length === 6 && series.every(Number.isFinite))).toBe(true);
    expect(medians.every((value, index) => lowers[index]! <= value && value <= uppers[index]!)).toBe(true);
    expect(bandwidths.every((value, index) => value > 0 && value === uppers[index]! - lowers[index]!)).toBe(true);
    expect(bandwidths.every((value, index) => index === 0 || value >= bandwidths[index - 1]! - 1e-12)).toBe(true);

    const actualPoints = points(svg.querySelector('polyline.predictor-actual'));
    const fittedPoints = points(svg.querySelector('polyline.predictor-fitted'));
    const forecastPoints = points(svg.querySelector('polyline.predictor-forecast'));
    const bandPoints = points(svg.querySelector('polygon.predictor-forecast-band'));
    expect(actualPoints).toHaveLength(observations.length);
    expect(fittedPoints).toHaveLength(observations.length);
    expect(forecastPoints).toHaveLength(6);
    expect(bandPoints).toHaveLength(12);
    expect([...actualPoints, ...fittedPoints, ...forecastPoints, ...bandPoints].flat().every(Number.isFinite)).toBe(true);
    expect(forecastPoints.every(([x], index) => index === 0 || x > forecastPoints[index - 1]![0])).toBe(true);
    expect(bandPoints.slice(0, 6).every(([x], index) => index === 0 || x > bandPoints[index - 1]![0])).toBe(true);
    expect(bandPoints.slice(6).every(([x], index, series) => index === 0 || x < series[index - 1]![0])).toBe(true);

    const table = within(chartDialog).getByRole('table', { name: 'Predictor 未来期间明细' });
    const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr'));
    expect(rows).toHaveLength(6);
    rows.forEach((row, index) => {
      expect(Number(row.dataset.median)).toBe(medians[index]);
      expect(Number(row.dataset.lower)).toBe(lowers[index]);
      expect(Number(row.dataset.upper)).toBe(uppers[index]);
      expect(Number(row.dataset.bandwidth)).toBe(bandwidths[index]);
    });
    const chartLineage = within(chartDialog).getByRole('region', { name: '预测运行谱系' });
    expect(chartLineage).toHaveAttribute('data-run-id', runId);
    expect(chartLineage).toHaveAttribute('data-model-hash', modelHash);
  });

  it('来源单元格变化立即清除已启动 Predictor，不渲染旧趋势或旧谱系', async () => {
    const { user, predictor } = await launchPredictor();
    const oldRunId = within(predictor).getByRole('region', { name: '预测运行谱系' }).getAttribute('data-run-id');
    await user.click(within(predictor).getByRole('button', { name: '返回工作区' }));

    const address = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(address);
    await user.type(address, 'B2{Enter}');
    const formula = screen.getByRole('textbox', { name: '公式栏' });
    await user.clear(formula);
    await user.type(formula, '999');
    await user.click(screen.getByRole('button', { name: '应用公式栏内容' }));

    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chartDialog = screen.getByRole('dialog', { name: '图表' });
    expect(within(chartDialog).getByText('尚无计算结果')).toBeInTheDocument();
    expect(within(chartDialog).queryByRole('img', { name: '趋势计算结果' })).not.toBeInTheDocument();
    expect(within(chartDialog).queryByRole('region', { name: '预测运行谱系' })).not.toBeInTheDocument();
    expect(chartDialog.querySelector(`[data-run-id="${oldRunId}"]`)).toBeNull();
  });

  it('自主 Predictor/SVG 全部通过时 Oracle 黄金缺失状态仍保持 blocked', () => {
    const oracle = JSON.parse(readFileSync('artifacts/ana-005-oracle-predictor-evidence-gate.json', 'utf8')) as {
      status: string;
      parityStatus: string;
      oraclePredictorOutputEvidence: Record<string, unknown> & { status: string };
      productReplayPolicy: { oracleParityAllowed: boolean };
    };
    const baseline = JSON.parse(readFileSync('artifacts/predictor-examples-input-contract.json', 'utf8')) as {
      status: string;
      scope: { productResultsAreOracleGoldenResults: boolean };
    };

    expect(oracle).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-predictor-output-golden-missing',
      oraclePredictorOutputEvidence: {
        status: 'blocked',
        selectedMethods: null,
        arimaSarimaParameters: null,
        fittedValues: null,
        futureForecastValues: null,
        predictionIntervalBounds: null,
        trendChartSvgOrSnapshot: null,
      },
      productReplayPolicy: { oracleParityAllowed: false },
    });
    expect(baseline).toMatchObject({
      status: 'partial-not-oracle-parity',
      scope: { productResultsAreOracleGoldenResults: false },
    });
  });
});
