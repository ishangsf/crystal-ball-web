/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../src/engine/tornado', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/tornado')>();
  return { ...actual, analyzeTornadoAsync: async () => { throw new Error('注入的龙卷风分析失败'); } };
});

import App from '../src/App';

afterEach(() => cleanup());

describe('ANA-010 龙卷风失败 UI 门禁', () => {
  it('分析失败时显示诊断且不渲染伪 SVG、统计或谱系', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
    const tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
    await user.click(within(tools).getByRole('button', { name: '配置龙卷风图' }));
    const dialog = screen.getByRole('dialog', { name: '龙卷风图' });
    await user.click(within(dialog).getByRole('button', { name: '执行分析' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('龙卷风结果不可用');
    expect(alert).toHaveTextContent('注入的龙卷风分析失败');
    expect(within(dialog).queryByTestId('tornado-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '龙卷风双向影响图' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('table', { name: '龙卷风影响明细' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: '龙卷风分析谱系' })).not.toBeInTheDocument();
  }, 15_000);
});
