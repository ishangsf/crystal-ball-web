/** @vitest-environment jsdom */

import './setup';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../src/App';

afterEach(cleanup);

describe('piecewise-uniform-mixture 假设定义 UI', () => {
  it('目录默认两段，可添加/删除至一段并在保存重开后无损恢复', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const gallery = screen.getByRole('dialog', { name: '分布库' });
    await user.click(within(gallery).getByRole('button', { name: /分段均匀混合分布/ }));
    await user.click(within(gallery).getByRole('button', { name: '继续' }));

    const dialog = screen.getByRole('dialog', { name: '定义假设' });
    expect(within(dialog).getAllByRole('group', { name: /分段 \d+/ })).toHaveLength(2);
    expect(within(dialog).getByRole('spinbutton', { name: '分段 1 最小值' })).toHaveValue(16);
    expect(within(dialog).getByRole('spinbutton', { name: '分段 1 最大值' })).toHaveValue(32);
    expect(within(dialog).getByRole('spinbutton', { name: '分段 1 权重' })).toHaveValue(0.8);
    expect(within(dialog).getByRole('spinbutton', { name: '分段 2 最小值' })).toHaveValue(32);
    expect(within(dialog).getByRole('spinbutton', { name: '分段 2 最大值' })).toHaveValue(48);
    expect(within(dialog).getByRole('spinbutton', { name: '分段 2 权重' })).toHaveValue(0.2);

    await user.click(within(dialog).getByRole('button', { name: '添加分段' }));
    expect(within(dialog).getAllByRole('group', { name: /分段 \d+/ })).toHaveLength(3);
    await user.type(within(dialog).getByRole('spinbutton', { name: '分段 3 最小值' }), '50');
    await user.type(within(dialog).getByRole('spinbutton', { name: '分段 3 最大值' }), '60');
    await user.type(within(dialog).getByRole('spinbutton', { name: '分段 3 权重' }), '2');
    await user.click(within(dialog).getByRole('button', { name: '删除分段 2' }));
    await user.click(within(dialog).getByRole('button', { name: '删除分段 2' }));
    expect(within(dialog).getAllByRole('group', { name: /分段 \d+/ })).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: '删除分段 1' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: '确定' }));

    await user.click(screen.getByRole('button', { name: /定义假设/ }));
    const reopened = screen.getByRole('dialog', { name: '定义假设' });
    expect(within(reopened).getAllByRole('group', { name: /分段 \d+/ })).toHaveLength(1);
    expect(within(reopened).getByRole('spinbutton', { name: '分段 1 最小值' })).toHaveValue(16);
    expect(within(reopened).getByRole('spinbutton', { name: '分段 1 最大值' })).toHaveValue(32);
    expect(within(reopened).getByRole('spinbutton', { name: '分段 1 权重' })).toHaveValue(0.8);
  });
});
