/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import { exportStandardXlsx } from '../src/io/standardXlsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function workbookBytes(formula: string, cachedValue: number) {
  return exportStandardXlsx({
    title: 'CAL-007 工作簿闭环',
    sheets: ['输入', '结果'],
    activeSheet: '结果',
    sheetCells: {
      输入: {
        A1: { value: 4 },
      },
      结果: {
        A1: { value: '预测值' },
        B1: { value: cachedValue, formula },
      },
    },
  });
}

async function importStandardWorkbook(user: ReturnType<typeof userEvent.setup>, formula = "='输入'!A1*2", cachedValue = 8) {
  const bytes = workbookBytes(formula, cachedValue);
  const file = new File([new Uint8Array(bytes)], 'cal-007-closure.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveDisplayValue('cal-007-closure'));
}

async function runShortSimulation(user: ReturnType<typeof userEvent.setup>, trials = '12') {
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trialInput = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trialInput);
  await user.type(trialInput, trials);
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
}

async function exportOpenModel(user: ReturnType<typeof userEvent.setup>) {
  let captured: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
    captured = value as Blob;
    return 'blob:cal-007-model';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await user.click(screen.getByRole('button', { name: '导出开放模型' }));
  expect(captured).toBeInstanceOf(Blob);
  return JSON.parse(await captured!.text()) as {
    workbook: { sheetCells: Record<string, Record<string, { formula?: string; value: string | number }>> };
    results: { simulation?: { runId: string; modelHash: string; resultVersion: string } };
  };
}

async function importOpenModel(user: ReturnType<typeof userEvent.setup>, document: unknown) {
  await user.click(screen.getByRole('button', { name: /水晶球网页版/ }));
  await user.upload(screen.getByLabelText('导入开放模型'), new File([
    JSON.stringify(document),
  ], 'cal-007-restored.cbw.json', { type: 'application/json' }));
}

describe('CAL-007 工作簿闭环端到端审计', () => {
  it('导入标准 Excel 后完成公式重算、对象识别、真实仿真，并保存/重开恢复结果谱系', async () => {
    const user = userEvent.setup();
    render(<App />);

    await importStandardWorkbook(user);
    expect(document.querySelector('[data-address="B1"]')).toHaveTextContent('8');
    expect(screen.getByRole('status')).toHaveTextContent(/识别 2 个模型对象并完成自主重算/);
    const navigator = screen.getByRole('complementary', { name: '工作簿导航器' });
    expect(within(navigator).getByRole('button', { name: /输入!A1.*A1 · 假设/ })).toBeInTheDocument();
    expect(within(navigator).getByRole('button', { name: /预测值.*B1 · 预测/ })).toBeInTheDocument();

    await runShortSimulation(user);
    const saved = await exportOpenModel(user);
    expect(saved.results.simulation).toMatchObject({ resultVersion: '1.1.0' });
    expect(saved.results.simulation?.runId).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
    expect(saved.results.simulation?.modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(saved.workbook.sheetCells.结果.B1).toMatchObject({ formula: "='输入'!A1*2" });

    await importOpenModel(user, saved);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已恢复仿真结果快照'));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    const image = within(chart).getByRole('img', { name: /计算结果/ });
    expect(image).toHaveAttribute('data-run-id', saved.results.simulation?.runId);
    expect(image).toHaveAttribute('data-model-hash', saved.results.simulation?.modelHash);
    expect(image).toHaveAttribute('data-result-version', '1.1.0');
    expect(within(chart).getByRole('region', { name: '运行结果谱系' })).toBeInTheDocument();
  }, 15_000);

  it('公式错误会在导入和真实运行中保留诊断，失败结果不写入 cbw 快照', async () => {
    const user = userEvent.setup();
    render(<App />);

    await importStandardWorkbook(user, "='输入'!A1/0", 123456);
    expect(screen.getByRole('status')).toHaveTextContent(/发现 1 个公式问题/);
    const erroredCell = document.querySelector('[data-address="B1"]');
    expect(erroredCell).toHaveTextContent('#计算错误');
    expect(erroredCell).toHaveAttribute('data-cell-kind', 'forecast');
    expect(erroredCell).toHaveAttribute('title', "='输入'!A1/0");

    await user.click(screen.getByRole('button', { name: /运行偏好/ }));
    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trialInput = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trialInput);
    await user.type(trialInput, '5');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('任务执行失败'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));

    const saved = await exportOpenModel(user);
    expect(saved.results.simulation).toBeUndefined();
    expect(saved.workbook.sheetCells.结果.B1).toMatchObject({ formula: "='输入'!A1/0" });
    expect(screen.getByRole('status')).toHaveTextContent(/仅导出可验证的模型与结果/);
  }, 15_000);

  it('模型内容变化会使旧仿真快照谱系失效，并阻断报告结果消费', async () => {
    const user = userEvent.setup();
    render(<App />);

    await importStandardWorkbook(user);
    await runShortSimulation(user);
    const saved = await exportOpenModel(user);
    const changed = structuredClone(saved);
    changed.workbook.sheetCells.结果.B1.formula = "='输入'!A1*3";
    changed.workbook.sheetCells.结果.B1.value = 12;

    await importOpenModel(user, changed);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('仿真结果快照未通过当前模型校验，已丢弃'));
    await user.click(screen.getByRole('button', { name: /创建报告/ }));
    const report = screen.getByRole('dialog', { name: '创建报告' });
    expect(within(report).getByRole('heading', { name: '尚无计算结果' })).toBeInTheDocument();
    expect(within(report).getByRole('button', { name: /下载 HTML/ })).toBeDisabled();
  }, 15_000);
});
