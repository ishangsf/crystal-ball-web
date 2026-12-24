/** @vitest-environment jsdom */
import './setup';
import './fixtures/localOnly';
import { expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

async function open() {
  const user = userEvent.setup(); render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '决策表' }));
  await user.click(within(tools).getByRole('button', { name: '配置决策表' }));
  return { user, panel: screen.getByRole('dialog', { name: '决策表' }) };
}

it('本地决策表的结果和来源可导出并通过开放模型校验', async () => {
  const { user, panel } = await open();
  await user.click(within(panel).getByRole('button', { name: '执行决策表' }));
  expect(panel.querySelector('[data-task-status="completed"]')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  let file: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { file = blob as Blob; return 'blob:decision'; });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  try {
    await user.click(screen.getByRole('button', { name: '导出开放模型' }));
    const { parseOpenModelDocument } = await import('../src/model/openModel');
    const document = parseOpenModelDocument(await file!.text());
    const table = document.results?.decisionTable;
    expect(table?.totalCombinations).toBeGreaterThan(0);
    expect(table?.sourceModelId).toBe(document.metadata.id);
    expect(table?.sourceModelVersion).toMatch(/^fnv1a64:/);
  } finally { vi.restoreAllMocks(); }
});
