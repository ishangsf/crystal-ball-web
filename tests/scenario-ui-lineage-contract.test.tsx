/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../src/engine/scenarios', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/scenarios')>();
  const analyzeScenario = (
    result: Parameters<typeof actual.analyzeScenario>[0],
    definition: Parameters<typeof actual.analyzeScenario>[1],
  ) => {
    const analysis = actual.analyzeScenario(result, definition);
    if (analysis.matchedTrials < 3) return analysis;
    const retained = analysis.matchingTrialPairs.slice(0, 3).map((pair, index) => ({
      ...pair,
      retainedPosition: index,
      globalTrialIndex: result.modelId === 'scenario-ui-legacy' ? null : [2, 4, 5][index],
    }));
    return {
      ...analysis,
      matchingTrialPairs: retained,
      matchingTrialIndexes: result.modelId === 'scenario-ui-legacy' ? retained.map((pair) => pair.retainedPosition) : [2, 4, 5],
      matchingTrialIndexesAreGlobal: result.modelId !== 'scenario-ui-legacy',
    };
  };
  return { ...actual, analyzeScenario };
});

import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const compressedModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'scenario-ui-compressed',
    name: '情景 UI 压缩映射模型',
    createdAt: '2026-08-20T00:00:00.000Z',
    updatedAt: '2026-08-20T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: '情景 UI 压缩映射模型.cbw.json',
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 0, kind: 'assumption' },
        B1: { value: 0, formula: '=A1', kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'scenario-ui-input', name: '输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'scenario-ui-output', name: '输出', address: 'B1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'scenario-ui-input': { type: 'discrete-uniform', minimum: 0, maximum: 1, step: 1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
};

const explicitModel: OpenModelDocument = {
  ...compressedModel,
  metadata: { ...compressedModel.metadata, id: 'scenario-ui-explicit', name: '情景 UI 显式映射模型' },
  workbook: {
    ...compressedModel.workbook,
    fileName: '情景 UI 显式映射模型.cbw.json',
    sheetCells: { 模型: { A1: { value: 0, kind: 'assumption' }, B1: { value: 0, formula: '=A1', kind: 'forecast' } } },
  },
};

const legacyMappingModel: OpenModelDocument = {
  ...explicitModel,
  metadata: { ...compressedModel.metadata, id: 'scenario-ui-legacy', name: '情景 UI 旧映射模型' },
  workbook: { ...explicitModel.workbook, fileName: '情景 UI 旧映射模型.cbw.json' },
};

async function openModel(document: OpenModelDocument) {
  const user = userEvent.setup();
  render(<App />);
  const file = new File([JSON.stringify(document)], document.workbook.fileName, { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(document.metadata.id));
  return user;
}

async function openScenario(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /更多工具/ }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '情景分析' }));
  await user.click(within(tools).getByRole('button', { name: '配置情景' }));
  return screen.getByRole('dialog', { name: '情景分析' });
}

async function runModel(document: OpenModelDocument, trials = 6) {
  const user = await openModel(document);
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trialInput = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trialInput);
  await user.type(trialInput, String(trials));
  const stopOnError = within(preferences).getByRole('checkbox', { name: /出现计算错误时停止/ });
  if ((stopOnError as HTMLInputElement).checked) await user.click(stopOnError);
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  return user;
}

async function configureAndRunScenario(user: ReturnType<typeof userEvent.setup>, threshold: string) {
  const dialog = await openScenario(user);
  const first = within(dialog).getByLabelText('情景条件 1');
  await user.selectOptions(within(first).getByRole('combobox', { name: '比较条件' }), 'greater-than');
  const input = within(first).getByRole('spinbutton', { name: '阈值' });
  await user.clear(input);
  await user.type(input, threshold);
  await user.click(within(dialog).getByRole('button', { name: '执行分析' }));
  await waitFor(() => expect(within(dialog).getByText('匹配试验映射')).toBeInTheDocument());
  return dialog;
}

describe('ANA-003 情景 UI matchingTrialPairs 合同', () => {
  it('普通显式映射显示映射状态、匹配对数量、全局试验号和保留位置', async () => {
    const user = await runModel(explicitModel, 6);
    const dialog = await configureAndRunScenario(user, '0.5');

    const mappingNotice = dialog.querySelector('[data-matching-trial-pairs-status="global"]');
    expect(mappingNotice).toBeInTheDocument();
    expect(mappingNotice).toHaveTextContent('已提供全局试验映射');
    expect(within(dialog).getByText('matchingTrialPairs')).toBeInTheDocument();
    expect(within(dialog).getByText('全局 2')).toBeInTheDocument();
    expect(within(dialog).getByText(/保留位置 1 → 0-based/)).toBeInTheDocument();
    expect(within(dialog).getByText('全局 5')).toBeInTheDocument();
    expect(within(dialog).getByText('3 条')).toBeInTheDocument();
  }, 15_000);

  it('matchingTrialPairs 同时展示 retained position 与 global index', async () => {
    const user = await runModel(explicitModel, 6);
    const dialog = await configureAndRunScenario(user, '0.5');
    const mappingRows = dialog.querySelectorAll('.scenario-pair-table > div:not(.scenario-pair-table__head)');

    expect(mappingRows.length).toBeGreaterThan(0);
    expect(within(dialog).getByText(/保留位置 1 → 0-based/)).toBeInTheDocument();
    expect(within(dialog).getByText(/全局 2/)).toBeInTheDocument();
    expect(within(dialog).getByText(/保留位置 3 → 0-based/)).toBeInTheDocument();
    expect(within(dialog).getByText(/全局 5/)).toBeInTheDocument();
  }, 15_000);

  it('显式映射状态钩子驱动情景摘要导出，并保留未知 Oracle 状态', async () => {
    const user = await runModel(explicitModel, 6);
    const dialog = await configureAndRunScenario(user, '0.5');
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:scenario');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    await user.click(within(dialog).getByRole('button', { name: '导出情景摘要' }));

    expect(click).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:scenario');
    expect(screen.getByRole('status')).toHaveTextContent(/已生成 .*情景摘要\.csv/);
    expect(screen.getByRole('status')).toHaveTextContent('已生成');
  }, 15_000);

  it('无显式映射时显示全局未知，不从保留位置推断全局试验号', async () => {
    const user = await runModel(legacyMappingModel, 6);
    const dialog = await configureAndRunScenario(user, '0.5');

    const mappingNotice = dialog.querySelector('[data-matching-trial-pairs-status="missing"]');
    expect(mappingNotice).toBeInTheDocument();
    expect(mappingNotice).toHaveTextContent('全局试验号未知');
    expect(within(dialog).getAllByText('未知').length).toBeGreaterThan(0);
    expect(mappingNotice).toHaveTextContent('globalTrialIndex 为 null');
    expect(within(dialog).queryByText(/全局 2/)).not.toBeInTheDocument();
  }, 15_000);

  it('空匹配不生成 matchingTrialPairs 映射、全局编号或伪造统计', async () => {
    const user = await runModel(explicitModel, 6);
    const dialog = await configureAndRunScenario(user, '2');

    expect(await within(dialog).findByRole('heading', { name: '没有匹配试验' })).toBeInTheDocument();
    expect(within(dialog).getByText('没有匹配试验，不生成伪造的映射或统计量。')).toBeInTheDocument();
    expect(within(dialog).getByText('0 条')).toBeInTheDocument();
    expect(within(dialog).queryByText('全局未知')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/全局 \d+/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText('目标均值')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('第 90 百分位')).not.toBeInTheDocument();
  }, 15_000);
});
