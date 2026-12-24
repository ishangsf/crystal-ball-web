/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

it('旧草稿指定 server 时仍在本地运行，停止和继续均不上传数据', async () => {
  const user = userEvent.setup();
  const first = render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  const key = 'cbw.workspace-draft.v1';
  await waitFor(() => expect(localStorage.getItem(key)).toBeTruthy());
  first.unmount();
  const draft = JSON.parse(localStorage.getItem(key)!);
  localStorage.setItem(key, JSON.stringify({ ...draft, executionMode: 'server' }));
  render(<App />);
  expect(screen.getByTestId('workspace-restored')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '开始，蒙特卡洛计算' }));
  const panel = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  expect(panel).not.toHaveTextContent('服务端');
  await user.click(within(panel).getByRole('button', { name: /^停止/ }));
  await user.click(within(panel).getByRole('button', { name: /^继续/ }));
  await waitFor(() => expect(panel).toHaveTextContent('计算完成'), { timeout: 8000 });
  expect(JSON.parse(localStorage.getItem(key)!)).not.toHaveProperty('executionMode');
});

it('单步执行最后一次试验后可以直接使用完整结果', async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '运行偏好，运行设置' }));
  const dialog = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(dialog).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '1');
  await user.click(within(dialog).getByRole('button', { name: '确定' }));
  await user.click(screen.getByRole('button', { name: /单步/ }));
  const panel = screen.getByRole('dialog', { name: '水晶球控制面板' });
  expect(panel).toHaveTextContent('计算完成');
  expect(panel).toHaveTextContent('1 / 1');
});
