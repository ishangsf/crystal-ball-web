/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(() => cleanup());

async function openModel() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  return user;
}

async function completeSimulation(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '30');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = screen.getByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
}

async function completeScenario(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /更多工具/ }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '情景分析' }));
  await user.click(within(tools).getByRole('button', { name: '配置情景' }));

  const scenario = screen.getByRole('dialog', { name: '情景分析' });
  const name = within(scenario).getByRole('textbox', { name: '情景名称' });
  await user.clear(name);
  await user.type(name, '需求变更率有效');
  const target = within(scenario).getByRole('combobox', { name: '目标预测' });
  await user.selectOptions(target, 'gjb-rc-f1');
  await user.selectOptions(within(scenario).getByRole('combobox', { name: '筛选序列' }), 'gjb-rc-a1');
  const threshold = within(scenario).getByRole('spinbutton', { name: '阈值' });
  await user.clear(threshold);
  await user.type(threshold, '-1');
  await user.click(within(scenario).getByRole('button', { name: '执行分析' }));
  await within(scenario).findByRole('heading', { name: '分析结果' });
  return scenario;
}

async function captureOpenModelExport(user: ReturnType<typeof userEvent.setup>) {
  let captured: Blob | undefined;
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    captured = blob as Blob;
    return 'blob:scenario-open-model';
  });
  const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await user.click(screen.getByRole('button', { name: '导出开放模型' }));
  expect(captured).toBeInstanceOf(Blob);
  expect(click).toHaveBeenCalled();
  const text = await captured!.text();
  createObjectURL.mockRestore();
  revokeObjectURL.mockRestore();
  click.mockRestore();
  return text;
}

async function importOpenModel(user: ReturnType<typeof userEvent.setup>, json: string, name: string) {
  await user.click(screen.getByRole('button', { name: /水晶球网页版/ }));
  await user.upload(screen.getByLabelText('导入开放模型'), new File([json], name, { type: 'application/json' }));
}

async function openScenarioAfterImport(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /更多工具/ }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '情景分析' }));
  await user.click(within(tools).getByRole('button', { name: '配置情景' }));
  return screen.getByRole('dialog', { name: '情景分析' });
}

describe('.cbw.json 情景快照恢复 UI', () => {
  it('完整仿真后导出 scenario，导入时即使 results 顺序为 scenario 在前也恢复同源配置和结果', async () => {
    const user = await openModel();
    await completeSimulation(user);
    const scenario = await completeScenario(user);
    expect(within(scenario).getByRole('heading', { name: '分析结果' })).toBeInTheDocument();
    await user.click(within(scenario).getByRole('button', { name: '关闭' }));

    const exported = JSON.parse(await captureOpenModelExport(user)) as { results: Record<string, unknown> };
    expect(exported.results.simulation).toBeDefined();
    expect(exported.results.scenario).toBeDefined();
    const reordered = {
      ...exported,
      results: {
        scenario: exported.results.scenario,
        simulation: exported.results.simulation,
      },
    };
    await importOpenModel(user, JSON.stringify(reordered), 'restored-scenario.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/已恢复.*仿真.*情景/));

    const restored = await openScenarioAfterImport(user);
    expect(within(restored).getByRole('textbox', { name: '情景名称' })).toHaveValue('需求变更率有效');
    expect(within(restored).getByRole('combobox', { name: '目标预测' })).toHaveValue('gjb-rc-f1');
    expect(within(restored).getByRole('combobox', { name: '筛选序列' })).toHaveValue('gjb-rc-a1');
    expect(within(restored).getByRole('spinbutton', { name: '阈值' })).toHaveValue(-1);
    expect(within(restored).getByRole('heading', { name: '分析结果' })).toBeInTheDocument();
    expect(within(restored).getByTestId('matching-trial-pairs')).toHaveAttribute('data-mapping-status', 'global');
  });

  it('坏 scenario 只丢弃情景结果，保留完整仿真；坏 simulation 则连同情景结果一起受同源门禁丢弃', async () => {
    const user = await openModel();
    await completeSimulation(user);
    const scenario = await completeScenario(user);
    await user.click(within(scenario).getByRole('button', { name: '关闭' }));
    const exported = JSON.parse(await captureOpenModelExport(user)) as { results: { simulation?: unknown; scenario?: Record<string, unknown> } };

    const invalidScenario = structuredClone(exported);
    (invalidScenario.results.scenario as Record<string, unknown>).sourceRunId = 'run-0123456789abcdef-zzzz';
    await importOpenModel(user, JSON.stringify(invalidScenario), 'invalid-scenario.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/情景.*快照未通过校验.*丢弃/));
    expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('gjb-requirement-change');
    const droppedScenario = await openScenarioAfterImport(user);
    expect(within(droppedScenario).getByRole('heading', { name: '分析说明' })).toBeInTheDocument();
    expect(within(droppedScenario).queryByRole('heading', { name: '分析结果' })).not.toBeInTheDocument();
    await user.click(within(droppedScenario).getByRole('button', { name: '关闭' }));

    const invalidSimulation = structuredClone(exported);
    (invalidSimulation.results.simulation as { modelHash: string }).modelHash = 'fnv1a64:0123456789abcdee';
    await importOpenModel(user, JSON.stringify(invalidSimulation), 'invalid-simulation-with-scenario.cbw.json');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/仿真.*情景.*快照未通过校验.*丢弃/));
    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const toolsWithoutSource = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(toolsWithoutSource).getByRole('button', { name: '情景分析' }));
    expect(within(toolsWithoutSource).getByText('尚无计算结果')).toBeInTheDocument();
    expect(within(toolsWithoutSource).getByRole('button', { name: '先完成计算' })).toBeDisabled();
    expect(screen.queryByRole('dialog', { name: '情景分析' })).not.toBeInTheDocument();
  });

  it('运行偏好应用和模型编辑后不把旧情景结果带入报告章节', async () => {
    const user = await openModel();
    await completeSimulation(user);
    const scenario = await completeScenario(user);
    await user.click(within(scenario).getByRole('button', { name: '关闭' }));

    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    let report = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(report).getByText('情景分析')).toBeInTheDocument();
    await user.click(within(report).getByRole('button', { name: '取消' }));

    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    report = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(report).queryByText('情景分析')).not.toBeInTheDocument();
    await user.click(within(report).getByRole('button', { name: '取消' }));

    const address = screen.getByRole('textbox', { name: '单元格地址' });
    await user.clear(address);
    await user.type(address, 'C5{Enter}');
    const formula = screen.getByRole('textbox', { name: '公式栏' });
    await user.clear(formula);
    await user.type(formula, '0.1');
    await user.click(screen.getByRole('button', { name: '应用公式栏内容' }));
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    report = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(report).queryByText('情景分析')).not.toBeInTheDocument();
  });
});
