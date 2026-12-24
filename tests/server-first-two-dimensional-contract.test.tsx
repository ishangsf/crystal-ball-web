/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function openTool() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '二维仿真' }));
  const grouping = within(tools).getByRole('group', { name: '假设分组' });
  await user.click(within(grouping).getAllByRole('radio', { name: '内层' })[1]!);
  for (const [name, value] of [['外层仿真次数', '2'], ['内层仿真次数', '2']] as const) {
    const input = within(tools).getByRole('spinbutton', { name }); await user.clear(input); await user.type(input, value);
  }
  return { user, tools };
}

it('本地二维计算，不调用任何服务端 API', async () => {
  const { user, tools } = await openTool();
  await user.click(within(tools).getByRole('button', { name: '运行二维仿真' }));
  await waitFor(() => expect(within(tools).getByRole('heading', { name: '全部内层预测汇总与外层均值分布' })).toBeInTheDocument());
});
