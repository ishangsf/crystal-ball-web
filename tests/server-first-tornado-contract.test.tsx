/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function openModelAndTornado(user: ReturnType<typeof userEvent.setup>, adopt = true) {
  render(<App />); await user.click(screen.getByRole('button', { name: '打开模型' }));
  if (adopt) { await user.click(screen.getByRole('button', { name: /^开始/ })); await waitFor(() => expect(screen.getAllByText('计算完成').length).toBeGreaterThan(0), { timeout: 8000 }); }
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' })); const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '龙卷风图' })); await user.click(within(tools).getByRole('button', { name: /配置龙卷风图|先完成计算/ }));
  return screen.getByRole('dialog', { name: '龙卷风图' });
}

it('本地模拟完成后直接执行龙卷风分析', async () => {
  const user = userEvent.setup();
  const panel = await openModelAndTornado(user);
  await user.click(within(panel).getByRole('button', { name: '执行分析' }));
  expect(await within(panel).findByTestId('tornado-result')).toBeInTheDocument();
});
