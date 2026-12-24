/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function openPredictor() {
  const user = userEvent.setup(); render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
  const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
  await user.clear(range); await user.type(range, '需求影响模型!C5:C8');
  return { user, dialog };
}

it('Browser alone runs locally and makes zero formal task API calls', async () => {
  const { user, dialog } = await openPredictor();
  await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
  await within(dialog).findByText('预测结果');
  expect(within(dialog).getByLabelText('预测运行谱系')).toBeInTheDocument();
  expect(dialog.querySelector('.predictor-layout')).toHaveAttribute('data-task-source', 'local');

});
