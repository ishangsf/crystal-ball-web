/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(() => cleanup());

async function openCompletedOptimization() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /优化求解/ }));
  const dialog = screen.getByRole('dialog', { name: '优化求解器' });
  await user.click(within(dialog).getByRole('button', { name: '运行优化' }));
  const result = await within(dialog).findByTestId('optimization-result');
  return { user, dialog, result };
}

describe('ANA-004 自主优化结果导出 UI 合同', () => {
  it('只有当前完整优化结果提供 CSV/HTML 导出，并使用自主审计文件名', async () => {
    const { user, result } = await openCompletedOptimization();
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:optimization');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    expect(within(result).getByRole('button', { name: '导出 CSV' })).toBeInTheDocument();
    expect(within(result).getByRole('button', { name: '导出 HTML' })).toBeInTheDocument();
    await user.click(within(result).getByRole('button', { name: '导出 CSV' }));
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:optimization');
    expect(click).toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*自主优化审计-optimization-.*\.csv/);

    await user.click(within(result).getByRole('button', { name: '导出 HTML' }));
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*自主优化审计-optimization-.*\.html/);
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    click.mockRestore();
  });

  it('配置变更使旧导出入口立即失效，结果页退回空状态', async () => {
    const { user, dialog, result } = await openCompletedOptimization();
    expect(within(result).getByRole('button', { name: '导出 CSV' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: /欢迎$/ }));
    const name = within(dialog).getByRole('textbox', { name: '优化名称' });
    await user.clear(name);
    await user.type(name, '变更后的优化');
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));

    await waitFor(() => expect(within(dialog).getByRole('heading', { name: '尚未运行优化' })).toBeInTheDocument());
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '导出 CSV' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '导出 HTML' })).not.toBeInTheDocument();
  });

  it('取消优化不会出现 CSV/HTML 导出入口', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '取消优化' }));

    expect(within(dialog).getByRole('heading', { name: '优化已取消' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '导出 CSV' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '导出 HTML' })).not.toBeInTheDocument();
  });
});
