/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function openModel(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
}

async function openBootstrap(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '自助法' }));
  return tools;
}

it('本地 Bootstrap，服务端 API 调用为零', async () => {
  const user = userEvent.setup(); await openModel(user);
  await user.click(screen.getByRole('button', { name: /^开始/ })); await waitFor(() => expect(screen.getAllByText('计算完成').length).toBeGreaterThan(0), { timeout: 8_000 });
  const tools = await openBootstrap(user); await user.click(within(tools).getByRole('button', { name: '运行自助法' }));
  await within(tools).findByTestId('bootstrap-result', {}, { timeout: 8_000 });
});
