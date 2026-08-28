/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { forecastTimeSeries, type SeasonalArimaOrder } from '../src/engine/timeSeries';
import { exportStandardXlsx } from '../src/io/standardXlsx';

afterEach(() => cleanup());

const seasonalValues = Array.from(
  { length: 40 },
  (_, index) => 100 + (index % 4) * 10 + Math.floor(index / 4) * 3 + Math.sin(index / 3),
);

const defaultSeasonalOrder: SeasonalArimaOrder = {
  p: 1,
  d: 0,
  q: 0,
  seasonalP: 1,
  seasonalD: 0,
  seasonalQ: 0,
  seasonLength: 4,
};

const genericSeasonalOrder: SeasonalArimaOrder = {
  p: 2,
  d: 0,
  q: 1,
  seasonalP: 2,
  seasonalD: 0,
  seasonalQ: 1,
  seasonLength: 4,
};

type SarimaParameter = 'p' | 'd' | 'q' | 'P' | 'D' | 'Q';

/**
 * The six controls are an explicit UI contract.  The parameter letter is
 * retained in each accessible name (including the seasonal D/Q controls,
 * which also preserve their legacy Chinese labels).
 */
function sarimaControl(dialog: HTMLElement, parameter: SarimaParameter): HTMLSelectElement {
  const names: Record<SarimaParameter, RegExp> = {
    p: /^非季节.*p\b/,
    d: /^非季节.*d\b/,
    q: /^非季节.*q\b/,
    P: /^季节 AR.*P\b/,
    D: /^季节差分(?:$|[^A-Za-z])/,
    Q: /^季节移动平均/,
  };
  const control = within(dialog).getByRole('combobox', {
    name: names[parameter],
  });
  return control as HTMLSelectElement;
}

function expectFiniteOptions(control: HTMLSelectElement, values: readonly string[]) {
  expect(Array.from(control.options).map((option) => option.value)).toEqual(values);
  expect(Array.from(control.options).every((option) => Number.isFinite(Number(option.value)))).toBe(true);
}

function uploadSeriesFile(user: ReturnType<typeof userEvent.setup>, title: string, values: readonly number[]) {
  const cells: Record<string, { value: number }> = {};
  values.forEach((value, index) => {
    cells[`B${index + 2}`] = { value };
  });
  const bytes = exportStandardXlsx({
    title,
    sheets: ['Model'],
    activeSheet: 'Model',
    sheetCells: { Model: cells },
  });
  const file = new File([new Uint8Array(bytes)], `${title}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  return user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
}

async function openSeasonalPredictor(values: readonly number[] = seasonalValues) {
  const user = userEvent.setup();
  render(<App />);
  await uploadSeriesFile(user, '通用季节 ARIMA 输入', values);
  await screen.findByRole('grid', { name: '通用季节 ARIMA 输入 Model' });
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
  const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
  await user.clear(range);
  await user.type(range, `Model!B2:B${values.length + 1}`);
  await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'seasonal-arima');
  return { user, dialog };
}

describe('季节 ARIMA 通用参数 UI 合同', () => {
  it('配置页暴露 p/d/q/P/D/Q 的有限低阶选项并保留既有默认规格', async () => {
    const { dialog } = await openSeasonalPredictor();

    const controls = {
      p: sarimaControl(dialog, 'p'),
      d: sarimaControl(dialog, 'd'),
      q: sarimaControl(dialog, 'q'),
      P: sarimaControl(dialog, 'P'),
      D: sarimaControl(dialog, 'D'),
      Q: sarimaControl(dialog, 'Q'),
    };
    expectFiniteOptions(controls.p, ['0', '1', '2']);
    expectFiniteOptions(controls.d, ['0', '1']);
    expectFiniteOptions(controls.q, ['0', '1', '2']);
    expectFiniteOptions(controls.P, ['0', '1', '2']);
    expectFiniteOptions(controls.D, ['0', '1']);
    expectFiniteOptions(controls.Q, ['0', '1', '2']);

    expect(Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.value]))).toEqual({
      p: String(defaultSeasonalOrder.p),
      d: String(defaultSeasonalOrder.d),
      q: String(defaultSeasonalOrder.q),
      P: String(defaultSeasonalOrder.seasonalP),
      D: String(defaultSeasonalOrder.seasonalD),
      Q: String(defaultSeasonalOrder.seasonalQ),
    });
    expect(within(dialog).getByRole('spinbutton', { name: /季节周期/ })).toHaveValue(defaultSeasonalOrder.seasonLength);
  });

  it('选择非默认通用规格后执行真实预测，并保留 definition 与运行谱系', async () => {
    const { user, dialog } = await openSeasonalPredictor();
    const controls = {
      p: sarimaControl(dialog, 'p'),
      d: sarimaControl(dialog, 'd'),
      q: sarimaControl(dialog, 'q'),
      P: sarimaControl(dialog, 'P'),
      D: sarimaControl(dialog, 'D'),
      Q: sarimaControl(dialog, 'Q'),
    };
    await user.selectOptions(controls.p, String(genericSeasonalOrder.p));
    await user.selectOptions(controls.q, String(genericSeasonalOrder.q));
    await user.selectOptions(controls.P, String(genericSeasonalOrder.seasonalP));
    await user.selectOptions(controls.Q, String(genericSeasonalOrder.seasonalQ));
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeEnabled();

    await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
    expect(await within(dialog).findByRole('heading', { name: '季节 ARIMA' })).toBeInTheDocument();

    const lineage = within(dialog).getByRole('region', { name: '预测运行谱系' });
    expect(within(lineage).getByText('SARIMA(2,0,1)(2,0,1)[4]')).toBeInTheDocument();
    expect(lineage).toHaveAttribute('data-selected-method', 'seasonal-arima');
    expect(lineage).toHaveAttribute('data-definition-method', 'seasonal-arima');
    expect(lineage).toHaveAttribute('data-result-version', '1.0.0');
    expect(lineage).toHaveAttribute('data-engine-version', '0.2.0');
    expect(lineage).toHaveAttribute('data-run-id', expect.stringMatching(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/));
    expect(lineage).toHaveAttribute('data-model-hash', expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/));
  });

  it('真实内核保留非默认低阶 SARIMA definition、版本与谱系，并拒绝非法规格和不足样本', () => {
    const result = forecastTimeSeries({
      id: 'sarima-generic-ui-contract',
      name: '通用 SARIMA 内核契约',
      values: seasonalValues,
      horizon: 4,
      method: 'seasonal-arima',
      seasonalArimaOrder: genericSeasonalOrder,
      confidenceLevel: 0.95,
    });
    expect(result.definition.seasonalArimaOrder).toEqual(genericSeasonalOrder);
    expect(result.resultVersion).toBe('1.0.0');
    expect(result.engineVersion).toBe('0.2.0');
    expect(result.runId).toMatch(/^predictor-[0-9a-f]{16}-[0-9a-z]{4,}$/);
    expect(result.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(result.forecasts).toHaveLength(4);
    expect(result.forecasts.every((point) => Number.isFinite(point.value) && Number.isFinite(point.lower) && Number.isFinite(point.upper))).toBe(true);

    expect(() => forecastTimeSeries({
      id: 'sarima-invalid-order',
      name: '非法 SARIMA 阶数',
      values: seasonalValues,
      horizon: 2,
      method: 'seasonal-arima',
      seasonalArimaOrder: { ...defaultSeasonalOrder, p: 3 },
    })).toThrow('当前仅支持 SARIMA 的自主实现阶数');
    expect(() => forecastTimeSeries({
      id: 'sarima-insufficient-order',
      name: 'SARIMA 样本不足',
      values: seasonalValues.slice(0, 12),
      horizon: 2,
      method: 'seasonal-arima',
      seasonalArimaOrder: { ...genericSeasonalOrder, seasonLength: 4 },
    })).toThrow(/季节性 ARIMA .*样本|季节性 ARIMA 周期/);
  });

  it('样本不足时显示中文诊断、禁用启动且不生成伪结果', async () => {
    const { user, dialog } = await openSeasonalPredictor(seasonalValues.slice(0, 6));
    const season = within(dialog).getByRole('spinbutton', { name: /季节周期/ });
    await user.clear(season);
    await user.type(season, '4');

    expect(within(dialog).getAllByRole('alert').some((alert) => /季节周期必须至少为 2|季节 ARIMA 至少需要|样本不足/.test(alert.textContent ?? ''))).toBe(true);
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
    await user.click(within(dialog).getByRole('tab', { name: /结果/ }));
    expect(within(dialog).getByRole('heading', { name: '尚未生成预测' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('预测运行谱系')).not.toBeInTheDocument();
  });
});
