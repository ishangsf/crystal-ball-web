/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { exportStandardXlsx } from '../src/io/standardXlsx';

afterEach(cleanup);

async function openPredictor() {
  const values = Array.from({ length: 36 }, (_, index) => 100 + index * 1.2 + Math.sin(index / 3) * 4);
  const cells: Record<string, { value: string | number }> = { A1: { value: '期间' }, B1: { value: '序列' } };
  values.forEach((value, index) => {
    cells[`A${index + 2}`] = { value: index + 1 };
    cells[`B${index + 2}`] = { value };
  });
  const bytes = exportStandardXlsx({ title: '固定参数 UI 合同', sheets: ['Model'], activeSheet: 'Model', sheetCells: { Model: cells } });
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), new File([new Uint8Array(bytes)], 'fixed-parameter-ui.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  await screen.findByRole('grid', { name: 'fixed-parameter-ui Model' });
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
  const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
  await user.clear(range);
  await user.type(range, 'Model!B2:B37');
  await within(dialog).findByText('已识别 36 个数值');
  await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
  return { user, dialog };
}

describe('ANA-005 Predictor 固定 ARIMA/SARIMA 参数 UI', () => {
  it('默认自主估计并显示 parity 边界；固定 ARIMA 参数数量随 p/q 动态变化且非法时禁用运行', async () => {
    const { user, dialog } = await openPredictor();
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'arima');
    expect(within(dialog).getByRole('combobox', { name: 'ARIMA 参数来源' })).toHaveValue('estimated');
    expect(dialog.querySelector('[aria-label="固定 ARIMA 参数"]')).not.toBeInTheDocument();

    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'ARIMA 阶数' }), '1,1,2');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'ARIMA 参数来源' }), 'fixed');
    expect(within(dialog).getByText(/固定参数复放会跳过自主参数估计/)).toHaveTextContent('不等于自动估计或 Oracle parity');
    expect(within(dialog).getAllByRole('spinbutton', { name: /固定非季节 AR 参数/ })).toHaveLength(1);
    expect(within(dialog).getAllByRole('spinbutton', { name: /固定非季节 MA 参数/ })).toHaveLength(2);
    await user.clear(within(dialog).getByRole('spinbutton', { name: '固定非季节 AR 参数 1' }));
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
  });

  it('固定 ARIMA 成功运行并输出 fixed 谱系；切回 estimated 保持默认自主估计', async () => {
    const { user, dialog } = await openPredictor();
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'arima');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'ARIMA 阶数' }), '1,1,2');
    const constant = within(dialog).getByRole('checkbox', { name: /估计差分常数项/ });
    if ((constant as HTMLInputElement).checked) await user.click(constant);
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'ARIMA 参数来源' }), 'fixed');
    const ar = within(dialog).getByRole('spinbutton', { name: '固定非季节 AR 参数 1' });
    const ma1 = within(dialog).getByRole('spinbutton', { name: '固定非季节 MA 参数 1' });
    const ma2 = within(dialog).getByRole('spinbutton', { name: '固定非季节 MA 参数 2' });
    for (const [input, value] of [[ar, '0.3'], [ma1, '-0.2'], [ma2, '0.1']] as const) {
      await user.clear(input);
      await user.type(input, value);
    }
    const run = within(dialog).getByRole('button', { name: '开始预测' });
    expect(run).toBeEnabled();
    await user.click(run);
    const lineage = await within(dialog).findByRole('region', { name: '预测运行谱系' });
    expect(lineage).toHaveAttribute('data-arima-parameter-source', 'fixed');
    expect(within(lineage).getByText(/固定参数复放（不等于自动估计 parity）/)).toBeInTheDocument();
  });

  it('固定 SARIMA 输入数量严格跟随 p/q/P/Q 阶数', async () => {
    const { user, dialog } = await openPredictor();
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'seasonal-arima');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '非季节 AR 阶数 p' }), '2');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '非季节 MA 阶数 q' }), '2');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '季节 AR 阶数 P' }), '2');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '季节移动平均' }), '2');
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'ARIMA 参数来源' }), 'fixed');
    expect(within(dialog).getAllByRole('spinbutton', { name: /固定非季节 AR 参数/ })).toHaveLength(2);
    expect(within(dialog).getAllByRole('spinbutton', { name: /固定非季节 MA 参数/ })).toHaveLength(2);
    expect(within(dialog).getAllByRole('spinbutton', { name: /固定季节 AR 参数/ })).toHaveLength(2);
    expect(within(dialog).getAllByRole('spinbutton', { name: /固定季节 MA 参数/ })).toHaveLength(2);
    await user.clear(within(dialog).getByRole('spinbutton', { name: '固定季节 MA 参数 2' }));
    expect(within(dialog).getByRole('button', { name: '开始预测' })).toBeDisabled();
  });
});
