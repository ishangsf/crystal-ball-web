/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(() => cleanup());

async function openAndCompleteOptimization() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /优化求解/ }));
  const dialog = screen.getByRole('dialog', { name: '优化求解器' });
  await user.click(within(dialog).getByRole('button', { name: '运行优化' }));
  await within(dialog).findByTestId('optimization-result');
  return { user, dialog };
}

async function captureOpenModelExport(user: ReturnType<typeof userEvent.setup>) {
  let captured: Blob | undefined;
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    captured = blob as Blob;
    return 'blob:open-model';
  });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await user.click(screen.getByRole('button', { name: '导出开放模型' }));
  expect(captured).toBeInstanceOf(Blob);
  expect(click).toHaveBeenCalled();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:open-model');
  const text = await captured!.text();
  createObjectURL.mockRestore();
  revokeObjectURL.mockRestore();
  click.mockRestore();
  return text;
}

async function importOpenModel(user: ReturnType<typeof userEvent.setup>, file: File) {
  await user.click(screen.getByRole('button', { name: /水晶球网页版/ }));
  await user.upload(screen.getByLabelText('导入开放模型'), file);
}

describe('.cbw.json 1.4.0 优化快照恢复 UI', () => {
  it('完成优化后导出并重新导入同一模型，恢复合法结果及 CSV/HTML 导出入口', async () => {
    const { user, dialog } = await openAndCompleteOptimization();
    const json = await captureOpenModelExport(user);
    const exported = JSON.parse(json) as { schemaVersion: string; results: { optimization?: unknown } };
    expect(exported.schemaVersion).toBe('1.4.0');
    expect(exported.results.optimization).toBeDefined();

    const file = new File([json], 'restored-optimization.cbw.json', { type: 'application/json' });
    await importOpenModel(user, file);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复自主优化结果快照。'));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const restoredDialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(restoredDialog).getByRole('tab', { name: /结果$/ }));
    const result = await within(restoredDialog).findByTestId('optimization-result');
    expect(within(result).getByRole('button', { name: '导出 CSV' })).toBeInTheDocument();
    expect(within(result).getByRole('button', { name: '导出 HTML' })).toBeInTheDocument();
    expect(within(restoredDialog).getByRole('region', { name: '优化运行谱系' })).toBeInTheDocument();
    expect(dialog).not.toBe(restoredDialog);
  });

  it('变更已恢复配置后立即清除结果与 CSV/HTML 导出入口', async () => {
    const { user } = await openAndCompleteOptimization();
    const json = await captureOpenModelExport(user);
    await importOpenModel(user, new File([json], 'restore-then-change.cbw.json', { type: 'application/json' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复自主优化结果快照。'));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));
    expect(await within(dialog).findByTestId('optimization-result')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: /欢迎$/ }));
    const name = within(dialog).getByRole('textbox', { name: '优化名称' });
    await user.clear(name);
    await user.type(name, '恢复后变更');
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));
    await waitFor(() => expect(within(dialog).getByRole('heading', { name: '尚未运行优化' })).toBeInTheDocument());
    expect(within(dialog).queryByRole('button', { name: '导出 CSV' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '导出 HTML' })).not.toBeInTheDocument();
  });

  it('无效 optimization 快照只丢弃快照并继续导入工作簿，显示中文诊断', async () => {
    const { user } = await openAndCompleteOptimization();
    const json = await captureOpenModelExport(user);
    const invalid = JSON.parse(json) as { results: { optimization: { totalCombinations: number } } };
    invalid.results.optimization.totalCombinations = 999;
    await importOpenModel(user, new File([JSON.stringify(invalid)], 'invalid-snapshot.cbw.json', { type: 'application/json' }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('优化结果快照未通过校验，已丢弃。'));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(dialog).getByRole('tab', { name: /结果$/ }));
    expect(within(dialog).getByRole('heading', { name: '尚未运行优化' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: '导出 CSV' })).not.toBeInTheDocument();
  });

  it('取消优化后导出模型不写入快照', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    fireEvent.click(within(dialog).getByRole('button', { name: '运行优化' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '取消优化' }));
    expect(within(dialog).getByRole('heading', { name: '优化已取消' })).toBeInTheDocument();

    const json = await captureOpenModelExport(user);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: '1.4.0', results: {} });
  });

  it('完整无可行优化不展示 best/Pareto，但保留同源审计 CSV/HTML 导出入口', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /优化求解/ }));
    const dialog = screen.getByRole('dialog', { name: '优化求解器' });
    await user.click(within(dialog).getByRole('tab', { name: /约束$/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /启用约束/ }));
    const forecast = within(dialog).getByRole('combobox', { name: '约束预测' });
    await user.selectOptions(forecast, (forecast.querySelector('option[value]:not([value=""])') as HTMLOptionElement).value);
    await user.selectOptions(within(dialog).getByRole('combobox', { name: '运算符' }), 'greater-than-or-equal');
    const limit = within(dialog).getByRole('spinbutton', { name: '限制值' });
    await user.clear(limit);
    await user.type(limit, '999999999');
    await user.click(within(dialog).getByRole('button', { name: '运行优化' }));

    expect(await within(dialog).findByRole('heading', { name: '没有可行评估' })).toBeInTheDocument();
    const audit = within(dialog).getByTestId('optimization-audit-result');
    expect(within(audit).queryByText('当前最佳变量')).not.toBeInTheDocument();
    expect(within(audit).queryByRole('img', { name: '二目标 Pareto 散点图' })).not.toBeInTheDocument();
    expect(within(audit).getByRole('button', { name: '导出 CSV' })).toBeInTheDocument();
    expect(within(audit).getByRole('button', { name: '导出 HTML' })).toBeInTheDocument();
  });
});
