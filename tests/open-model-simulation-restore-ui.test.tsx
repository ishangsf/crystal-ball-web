/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => cleanup());

const model: OpenModelDocument = {
  format: 'cbw', schemaVersion: '1.3.0',
  metadata: { id: 'simulation-restore-ui', name: '仿真恢复 UI 合同', createdAt: '2026-08-21T00:00:00.000Z', updatedAt: '2026-08-21T00:00:00.000Z', source: 'native' },
  workbook: { fileName: '仿真恢复 UI 合同.cbw.json', sheets: ['模型'], activeSheet: '模型', sheetCells: { 模型: {
    A1: { value: 0.5, kind: 'assumption' }, A2: { value: 0.5, kind: 'assumption' }, B1: { value: 0, formula: '=A1-A2', kind: 'forecast' },
  } }, definedNames: [], mergedRanges: { 模型: [] } },
  model: { objects: [
    { id: 'positive-input', name: '正向输入', address: 'A1', kind: 'assumption', sheet: '模型' },
    { id: 'negative-input', name: '反向输入', address: 'A2', kind: 'assumption', sheet: '模型' },
    { id: 'target-output', name: '目标输出', address: 'B1', kind: 'forecast', sheet: '模型' },
  ], assumptionDistributions: {
    'positive-input': { type: 'uniform', minimum: 0, maximum: 1 },
    'negative-input': { type: 'uniform', minimum: 0, maximum: 1 },
  }, correlations: [] },
  runtime: { engineVersion: '0.2.0' },
};

async function openModel() {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([JSON.stringify(model)], 'simulation-restore.cbw.json', { type: 'application/json' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(model.metadata.id));
  return user;
}

async function completeSimulationAndTornado(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials); await user.type(trials, '30');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
  await user.click(within(tools).getByRole('button', { name: '配置龙卷风图' }));
  const tornado = screen.getByRole('dialog', { name: '龙卷风图' });
  await user.click(within(tornado).getByRole('button', { name: '执行分析' }));
  await within(tornado).findByTestId('tornado-result');
  await user.click(within(tornado).getByRole('button', { name: '关闭' }));
}

async function exportModel(user: ReturnType<typeof userEvent.setup>) {
  let blob: Blob | undefined;
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => { blob = value as Blob; return 'blob:simulation-restore'; });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await user.click(screen.getByRole('button', { name: '导出开放模型' }));
  expect(blob).toBeInstanceOf(Blob);
  const json = await blob!.text();
  createObjectURL.mockRestore(); revokeObjectURL.mockRestore(); click.mockRestore();
  return json;
}

async function importModel(user: ReturnType<typeof userEvent.setup>, json: string, name: string) {
  await user.click(screen.getByRole('button', { name: /水晶球网页版/ }));
  await user.upload(screen.getByLabelText('导入开放模型'), new File([json], name, { type: 'application/json' }));
}

describe('.cbw.json simulation/tornado 快照恢复 UI', () => {
  it('真实导出再导入恢复 simulation 图形来源、报告门禁和同源 tornado', async () => {
    const user = await openModel();
    await completeSimulationAndTornado(user);
    const json = await exportModel(user);
    const exported = JSON.parse(json) as { results: { simulation?: unknown; tornado?: unknown } };
    expect(exported.results.simulation).toBeDefined();
    expect(exported.results.tornado).toBeDefined();

    await importModel(user, json, 'restored-simulation.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复仿真结果快照、同源龙卷风分析快照。'));
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const report = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(report).queryByText('当前结果不可用')).not.toBeInTheDocument();
    expect(within(report).getByRole('button', { name: '下载 HTML' })).toBeEnabled();
    await user.click(within(report).getByRole('button', { name: '取消' }));
    await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
    const tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '龙卷风图' }));
    await user.click(within(tools).getByRole('button', { name: '配置龙卷风图' }));
    expect(await within(screen.getByRole('dialog', { name: '龙卷风图' })).findByTestId('tornado-result')).toBeInTheDocument();
  });

  it('无效 simulation 快照仅丢弃快照，继续导入模型并阻断报告', async () => {
    const user = await openModel();
    await completeSimulationAndTornado(user);
    const invalid = JSON.parse(await exportModel(user)) as { results: { simulation: { modelHash: string } } };
    invalid.results.simulation.modelHash = 'fnv1a64:0123456789abcdee';
    await importModel(user, JSON.stringify(invalid), 'invalid-simulation.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('仿真结果、龙卷风分析快照未通过校验，已丢弃。'));
    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(model.metadata.id);
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const report = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(report).getByRole('heading', { name: '尚无计算结果' })).toBeInTheDocument();
    expect(within(report).getByRole('button', { name: '下载 HTML' })).toBeDisabled();
  });
});
