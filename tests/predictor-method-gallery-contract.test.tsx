/** @vitest-environment jsdom */

import './setup';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App, { PredictorTrendWorkspace } from '../src/App';
import { forecastTimeSeries } from '../src/engine/timeSeries';

afterEach(() => cleanup());

describe('Predictor 方法比较契约', () => {
  it('自动模式保留真实候选、不可用诊断和唯一最佳方法，并在趋势结果中展示', () => {
    const result = forecastTimeSeries({
      id: 'method-gallery',
      name: '方法比较',
      values: [1, 2, 3, 4, 5, 6],
      horizon: 2,
      method: 'auto',
    });

    expect(result.methodComparisons).toHaveLength(10);
    expect(result.methodComparisons?.filter((item) => item.method === 'seasonal-arima')).toHaveLength(2);
    expect(result.methodComparisons?.filter((item) => item.method === 'seasonal-arima').every((item) => item.status === 'unavailable')).toBe(true);
    expect(result.methodComparisons?.find((item) => item.arimaOrder?.p === 2 && item.arimaOrder.d === 1 && item.arimaOrder.q === 1)).toMatchObject({
      status: 'unavailable',
      diagnostic: 'ARIMA(2,1,1) 自动比较至少需要 60 个观测值；仍可由用户显式选择。',
    });
    expect(result.methodComparisons?.filter((item) => item.status === 'unavailable').length).toBeGreaterThan(0);
    expect(result.methodComparisons?.filter((item) => item.selected)).toHaveLength(1);
    expect(result.methodComparisons?.find((item) => item.selected)?.method).toBe(result.selectedMethod);
    expect(result.methodComparisons?.filter((item) => item.status === 'available').every((item) => item.metrics && Number.isFinite(item.metrics.rmse))).toBe(true);

    render(createElement(PredictorTrendWorkspace, { type: 'Trend', setType: vi.fn(), result }));
    const gallery = screen.getByRole('region', { name: '预测方法比较' });
    expect(gallery).toHaveAttribute('data-method-gallery-count', '10');
    expect(gallery.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(gallery.querySelector('[data-method-selected="true"]')).toHaveTextContent('最佳方法');
    expect(gallery).toHaveTextContent('不可用：');
  });

  it('旧的手工构造结果没有候选列表时不伪造方法表', () => {
    const result = forecastTimeSeries({
      id: 'method-gallery-explicit',
      name: '指定方法',
      values: [10, 12, 14, 16, 18, 20],
      horizon: 2,
      method: 'linear-trend',
    });
    const legacy = { ...result, methodComparisons: undefined };
    render(createElement(PredictorTrendWorkspace, { type: 'Trend', setType: vi.fn(), result: legacy }));
    expect(screen.queryByRole('region', { name: '预测方法比较' })).not.toBeInTheDocument();
  });

  it('Automatic ARIMA 表格显示唯一 BIC 家族代表及有限参数诊断', () => {
    const values = Array.from({ length: 84 }, (_, index) => 100 + index * 0.8 + Math.sin(index * Math.PI / 6) * 12);
    const result = forecastTimeSeries({
      id: 'method-gallery-bic',
      name: 'BIC 方法比较',
      values,
      horizon: 6,
      method: 'auto',
      seasonLength: 12,
    });
    const arima = result.methodComparisons?.filter((item) => item.status === 'available' && item.arimaModel) ?? [];
    expect(arima.length).toBeGreaterThan(1);
    expect(arima.filter((item) => item.arimaFamilySelected)).toHaveLength(1);
    expect(arima.every((item) => item.arimaFamilySelectionMetric === 'BIC'
      && Number.isFinite(item.arimaModel?.bic)
      && Number.isFinite(item.arimaFamilySelectionDelta))).toBe(true);

    render(createElement(PredictorTrendWorkspace, { type: 'Trend', setType: vi.fn(), result }));
    const gallery = screen.getByRole('region', { name: '预测方法比较' });
    expect(gallery).toHaveTextContent('Automatic ARIMA 先按 BIC 选家族代表');
    expect(gallery.querySelectorAll('[data-arima-family-selected="true"]')).toHaveLength(1);
    expect(gallery).toHaveTextContent('BIC 代表');
  });

  it('应用入口仍可正常渲染，方法比较不会阻断普通工作区', () => {
    render(createElement(App));
    expect(screen.getAllByRole('banner').length).toBeGreaterThan(0);
    expect(screen.getAllByText('水晶球网页版').length).toBeGreaterThan(0);
  });
});
