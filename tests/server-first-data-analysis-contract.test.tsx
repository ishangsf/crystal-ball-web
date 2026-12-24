/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function openPanel() {
  const user = userEvent.setup(); render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' })); await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' }); await user.click(within(tools).getByRole('button', { name: '数据分析' })); return { user, tools };
}

it('执行本地分析且 task API 为零', async () => {
  const { user, tools } = await openPanel(); await user.click(within(tools).getByRole('button', { name: '运行数据分析' })); await within(tools).findByTestId('data-analysis-result');
});
