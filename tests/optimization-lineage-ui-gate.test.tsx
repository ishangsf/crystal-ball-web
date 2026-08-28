/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../src/engine/optimization', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/optimization')>();
  return {
    ...actual,
    analyzeOptimization: (...parameters: Parameters<typeof actual.analyzeOptimization>) => ({
      ...actual.analyzeOptimization(...parameters),
      modelHash: 'fnv1a64:ffffffffffffffff',
    }),
    analyzeOptimizationAsync: async (...parameters: Parameters<typeof actual.analyzeOptimizationAsync>) => ({
      ...await actual.analyzeOptimizationAsync(...parameters),
      modelHash: 'fnv1a64:ffffffffffffffff',
    }),
  };
});

import App from '../src/App';

afterEach(() => cleanup());

describe('ANA-004 优化 UI 谱系篡改门禁', () => {
  it('结果模型哈希与当前工作簿不一致时清空结果，不展示 best、谱系或 Pareto 图', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));

    expect(await within(dialog).findByRole('heading', { name: '未生成优化结果' })).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('优化结果与当前工作簿、模型定义或最大评估次数不一致');
    expect(within(dialog).queryByTestId('optimization-result')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: '优化运行谱系' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标值')).not.toBeInTheDocument();
  });
});
