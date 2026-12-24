/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { exportStandardXlsx } from '../src/io/standardXlsx';
import App from '../src/App';

function workbookFile() { const bytes = exportStandardXlsx({ title: '拟合服务端样本', sheets: ['Data'], activeSheet: 'Data', sheetCells: { Data: { A1: { value: 'Alpha' }, B1: { value: 'Beta' }, A2: { value: 1 }, B2: { value: 10 }, A3: { value: 2 }, B3: { value: 20 }, A4: { value: 3 }, B4: { value: 30 }, A5: { value: 4 }, B5: { value: 40 } } } }); return new File([new Uint8Array(bytes)], 'fit-server.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); }

async function openOptions(stopAtCandidates = false) { const user = userEvent.setup(); render(<App />); await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), workbookFile()); await screen.findByRole('grid'); await user.click(screen.getByRole('button', { name: /更多工具/ })); const tools = screen.getByRole('dialog', { name: '更多工具' }); await user.click(within(tools).getByRole('button', { name: '分布拟合' })); await user.click(within(tools).getByRole('button', { name: '开始拟合' })); const dialog = screen.getByRole('dialog', { name: '分布拟合' }); const range = within(dialog).getByRole('textbox', { name: /工作表数据区域/ }); await user.clear(range); await user.type(range, 'Data!A1:B5'); const header = within(dialog).getByRole('checkbox', { name: '数据区域包含标题' }); if (!(header as HTMLInputElement).checked) await user.click(header); await user.click(within(dialog).getByRole('button', { name: /下一步/ })); if (!stopAtCandidates) await user.click(within(dialog).getByRole('button', { name: /下一步/ })); return { user, dialog }; }

it.each([
  ['伽马分布', 'gamma', /位置/, 0],
  ['BetaPERT 分布', 'beta-pert', /最可能值/, 2.5],
  ['学生 t 分布', 'student-t', /中点/, 2.5],
  ['逻辑斯蒂分布', 'logistic', /均值/, 2.5],
  ['负二项分布', 'negative-binomial', /目标成功次数/, 1],
  ['几何分布', 'geometric', /成功概率/, 0.4],
  ['超几何分布', 'hypergeometric', /总体成功个数/, 10],
  ['帕累托分布', 'pareto', /下界/, 1],
  ['最大极值分布', 'maximum-extreme', /最可能值/, 1.9968252172180028],
  ['最小极值分布', 'minimum-extreme', /最可能值/, 3.003174782781997],
] as const)('%s 桌面拟合、预览并采用结果', async (name, id, field, expected) => {
  const { user, dialog } = await openOptions(true);
  const view = within(dialog);
  const candidate = view.getByRole('checkbox', { name: new RegExp('^' + name) });
  expect(candidate).not.toBeChecked();
  await user.click(view.getByRole('button', { name: '清除' }));
  await user.click(candidate);
  if (id === 'hypergeometric') {
    const next = view.getByRole('button', { name: /下一步/ });
    expect(next).toBeDisabled();
    await user.type(view.getByRole('spinbutton', { name: /超几何总体数量/ }), '20');
    const trials = view.getByRole('spinbutton', { name: /超几何每组抽取次数/ });
    await user.type(trials, '20');
    expect(next).toBeDisabled();
    await user.clear(trials);
    await user.type(trials, '5');
    expect(next).toBeEnabled();
  }
  await user.click(view.getByRole('button', { name: /下一步/ }));
  await user.click(view.getByRole('button', { name: /开始拟合/ }));
  const curve = await view.findByRole('img', { name: name + '拟合结果' });
  expect(curve).toHaveAttribute('data-fit-id', id);
  expect(curve.querySelector('.fit-chart__curve')).not.toBeNull();
  await user.click(view.getByRole('button', { name: /采用排名第一/ }));
  const assumption = within(screen.getByRole('dialog', { name: '定义假设' }));
  const input = assumption.getByRole('spinbutton', { name: field }) as HTMLInputElement;
  expect(input.valueAsNumber).toBeCloseTo(expected, 10);
  if (id === 'hypergeometric') {
    expect(assumption.getByRole('spinbutton', { name: /总体数量/ })).toHaveValue(20);
    expect(assumption.getByRole('spinbutton', { name: /抽取次数/ })).toHaveValue(5);
  }
  if (id === 'pareto') {
    const shape = assumption.getByRole('spinbutton', { name: /形状/ });
    await user.clear(shape);
    await user.type(shape, '1');
    expect(assumption.getByText('不存在，无法按期望值分析')).toBeInTheDocument();
  }
  if (id === 'student-t') {
    const df = assumption.getByRole('spinbutton', { name: /自由度/ });
    await user.clear(df);
    await user.type(df, '1');
    expect(assumption.getByText('不存在，无法按期望值分析')).toBeInTheDocument();
  }
  if (id === 'negative-binomial') expect(assumption.getByText('概率质量预览')).toBeInTheDocument();
});

it('二项候选默认关闭，填写固定试验次数后绘制离散质量图', async () => {
  const { user, dialog } = await openOptions(true);
  const view = within(dialog);
  const candidate = view.getByRole('checkbox', { name: /^二项分布/ });
  expect(candidate).not.toBeChecked();
  await user.click(view.getByRole('button', { name: '清除' }));
  await user.click(candidate);
  const next = view.getByRole('button', { name: /下一步/ });
  expect(next).toBeDisabled();
  await user.type(view.getByRole('spinbutton', { name: /二项分布每组试验次数/ }), '10');
  await user.click(next);
  await user.click(view.getByRole('button', { name: /开始拟合/ }));
  expect(await view.findByRole('img', { name: '二项分布拟合结果' })).toHaveAttribute('data-fit-curve-kind', 'probability-mass');
  expect(view.getByText(/Wilson/)).toBeInTheDocument();
  expect(view.getByText('固定值 10')).toBeInTheDocument();
  await user.click(view.getByRole('button', { name: /采用排名第一/ }));
  const assumption = within(screen.getByRole('dialog', { name: '定义假设' }));
  expect(assumption.getByRole('spinbutton', { name: /试验次数/ })).toHaveValue(10);
  expect(assumption.getByRole('spinbutton', { name: /成功概率/ })).toHaveValue(0.25);
  expect(assumption.getByText('概率质量预览')).toBeInTheDocument();
});

it('Browser runs local fitting with zero task API calls', async () => { const { user, dialog } = await openOptions(); await user.click(within(dialog).getByRole('button', { name: /开始拟合/ })); await within(dialog).findByRole('heading', { name: '拟合结果' }); });
