/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

it('已完成模拟的敏感性图直接使用本地样本', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getAllByRole('button', { name: /运行偏好/ })[0]!);
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  await user.click(within(preferences).getByRole('tab', { name: '试验' }));
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '4');
  await user.click(within(preferences).getByRole('tab', { name: '计算方式' }));
  await user.click(within(preferences).getByRole('button', { name: '确定' }));
  await user.click(screen.getByRole('button', { name: /^开始/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 20_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '敏感性' }));
  expect(chart.querySelector('[data-sensitivity-analysis-source="offline-browser"]')).toBeInTheDocument();
  expect(chart.querySelector('svg')).toBeInTheDocument();
});
