/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(() => cleanup());

async function openPredictorWithContiguousSeries() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
  const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
  await user.click(within(dialog).getByRole('tab', { name: /输入数据/ }));
  const range = within(dialog).getByRole('textbox', { name: /历史数据区域/ });
  await user.clear(range);
  // The GJB requirement-change fixture exposes four contiguous numeric
  // indicators on its active model sheet for a deterministic predictor run.
  await user.type(range, '需求影响模型!C5:C8');
  await user.click(within(dialog).getByRole('tab', { name: /方法/ }));
  await user.selectOptions(within(dialog).getByRole('combobox', { name: '预测方法' }), 'linear-trend');
  // The current engine validates the configured season length even for
  // non-seasonal methods, so keep this unused option valid for four samples.
  const seasonLength = within(dialog).getByRole('spinbutton', { name: /季节周期/ });
  await user.clear(seasonLength);
  await user.type(seasonLength, '2');
  const movingWindow = within(dialog).getByRole('spinbutton', { name: '移动平均窗口' });
  await user.clear(movingWindow);
  await user.type(movingWindow, '2');
  await user.click(within(dialog).getByRole('button', { name: '开始预测' }));
  await within(dialog).findByText('预测结果');
  return { user, dialog };
}

async function captureOpenModel(user: ReturnType<typeof userEvent.setup>) {
  let captured: Blob | undefined;
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
    captured = value as Blob;
    return 'blob:predictor-restore';
  });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  try {
    await user.click(screen.getByRole('button', { name: '导出开放模型' }));
    expect(captured).toBeInstanceOf(Blob);
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:predictor-restore');
    return await captured!.text();
  } finally {
    createObjectURL.mockRestore();
    revokeObjectURL.mockRestore();
    click.mockRestore();
  }
}

async function importOpenModel(user: ReturnType<typeof userEvent.setup>, json: string, name: string) {
  await user.click(screen.getByRole('button', { name: /水晶球网页版/ }));
  await user.upload(screen.getByLabelText('导入开放模型'), new File([json], name, { type: 'application/json' }));
}

describe('.cbw.json Predictor 导入/导出恢复 UI', () => {
  it('真实运行单序列预测后导出包含 results.predictor，并重新渲染后恢复结果与谱系', async () => {
    const { user, dialog } = await openPredictorWithContiguousSeries();
    const lineage = within(dialog).getByLabelText('预测运行谱系');
    const runId = lineage.getAttribute('data-run-id');
    const modelHash = lineage.getAttribute('data-model-hash');
    expect(runId).toMatch(/^predictor-/);
    expect(modelHash).toMatch(/^fnv1a64:/);

    const json = await captureOpenModel(user);
    const exported = JSON.parse(json) as { schemaVersion: string; results: { predictor?: { runId?: string; modelHash?: string } } };
    expect(exported.schemaVersion).toBe('1.4.0');
    expect(exported.results.predictor).toMatchObject({ runId, modelHash });

    cleanup();
    const restoredUser = userEvent.setup();
    render(<App />);
    await importOpenModel(restoredUser, json, 'restored-predictor.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复时间序列预测结果'));

    await restoredUser.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const restoredDialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    expect(within(restoredDialog).getByText('预测结果')).toBeInTheDocument();
    const restoredLineage = within(restoredDialog).getByLabelText('预测运行谱系');
    expect(restoredLineage).toHaveAttribute('data-run-id', runId);
    expect(restoredLineage).toHaveAttribute('data-model-hash', modelHash);
  });

  it('篡改 predictor 快照时仅丢弃预测结果，仍导入工作簿并显示中文警告', async () => {
    const { user } = await openPredictorWithContiguousSeries();
    const json = await captureOpenModel(user);
    const invalid = JSON.parse(json) as { results: { predictor: { forecasts: Array<{ value: number }> } } };
    invalid.results.predictor.forecasts[0]!.value = 999;

    await importOpenModel(user, JSON.stringify(invalid), 'invalid-predictor.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('时间序列预测快照未通过当前模型校验，已丢弃'));
    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveDisplayValue('GJB 5000B 需求变更影响评估');

    await user.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await user.click(within(dialog).getByRole('tab', { name: /结果/ }));
    expect(within(dialog).getByRole('heading', { name: '尚未生成预测' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('预测运行谱系')).not.toBeInTheDocument();
  });

  it('没有 predictor 的 1.3.0 旧模型仍可导入且不凭空恢复预测结果', async () => {
    const { user } = await openPredictorWithContiguousSeries();
    const json = await captureOpenModel(user);
    const legacy = JSON.parse(json) as { schemaVersion: string; results: Record<string, unknown> };
    legacy.schemaVersion = '1.3.0';
    delete legacy.results;

    cleanup();
    const restoredUser = userEvent.setup();
    render(<App />);
    await importOpenModel(restoredUser, JSON.stringify(legacy), 'legacy-without-predictor.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('全部公式已重新计算'));
    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveDisplayValue('GJB 5000B 需求变更影响评估');

    await restoredUser.click(screen.getByRole('button', { name: /时间序列预测/ }));
    const dialog = screen.getByRole('dialog', { name: '时间序列预测器' });
    await restoredUser.click(within(dialog).getByRole('tab', { name: /结果/ }));
    expect(within(dialog).getByRole('heading', { name: '尚未生成预测' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('预测运行谱系')).not.toBeInTheDocument();
  });
});
