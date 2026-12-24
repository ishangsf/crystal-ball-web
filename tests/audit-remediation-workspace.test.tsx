// @vitest-environment jsdom
import './setup';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App';
import { workbooks } from '../src/fixtures';
import { createProjectState } from '../src/state/projectState';
import { readWorkspaceDraft, writeWorkspaceDraft } from '../src/state/workspaceDraft';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { renameWorksheet, assertWorksheetCanDelete } from '../src/model/worksheetManagement';
import { colLabels } from '../src/fixtures';
import { correlationPairKey } from '../src/model/openModel';
import { buildUniverWorkbookData, gridAddressFromPosition } from '../src/components/univerWorkbookAdapter';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function session() {
  const book = workbooks[0];
  return { sheetCells: structuredClone(book.sheetCells ?? Object.fromEntries(book.sheets.map((sheet) => [sheet, sheet === book.activeSheet ? book.cells : {}]))), definedNames: [], mergedRanges: Object.fromEntries(book.sheets.map((sheet) => [sheet, []])), assumptionDistributions: Object.fromEntries(buildRuntimeModel(book, book.cells).assumptions.map((item) => [item.id, item.distribution])), correlations: {} as Record<string, number> };
}

describe('审查 F07/F10 工作区恢复与编辑', () => {
  it('保存并校验草稿，恢复公式、项目目录、相关性和运行偏好', () => {
    const book = workbooks[0];
    const state = createProjectState([book]);
    const data = session();
    data.sheetCells[book.activeSheet].C10 = { value: 12345, formula: '=12345' };
    data.correlations = { [correlationPairKey('gjb-rc-a1', 'gjb-rc-a2')]: 0.6 };
    writeWorkspaceDraft(localStorage, state, { [book.id]: data }, { trials: '9' });
    const recovered = readWorkspaceDraft(localStorage)!;
    expect(recovered.sessions[book.id].sheetCells[book.activeSheet].C10.formula).toBe('=12345');
    expect(recovered.projects[0].category).toBe(book.category);
    expect(recovered.runPrefs.trials).toBe('9');
    expect(recovered).not.toHaveProperty('executionMode');
    expect(recovered.sessions[book.id].correlations).toEqual(data.correlations);
  });
  it('重命名更新跨表公式和对象，仍被依赖的工作表不能删除', () => {
    const book = structuredClone(workbooks[0]);
    const data = session();
    data.sheetCells[book.sheets[1]].A1 = { value: 0, formula: `='${book.activeSheet}'!C10` };
    data.sheetCells[book.sheets[1]].A2 = { value: '', formula: `="${book.activeSheet}!C10"` };
    const next = renameWorksheet(book, data, '新的模型');
    expect(next.session.sheetCells[book.sheets[1]].A1.formula).toBe("='新的模型'!C10");
    expect(next.session.sheetCells[book.sheets[1]].A2.formula).toBe(`="${book.activeSheet}!C10"`);
    expect(next.book.objects[0].sheet).toBe('新的模型');
    expect(() => assertWorksheetCanDelete(next.book, next.session)).toThrow('引用');
  });
  it('10000 个已用单元格进入网格，CV1000 可见，越界拒绝', () => {
    const cells = Object.fromEntries(Array.from({ length: 10000 }, (_, i) => [`${colLabels[i % 100]}${Math.floor(i / 100) + 1}`, { value: i }]));
    cells.CV1000 = { value: 42 };
    const data = buildUniverWorkbookData({ workbookName: 'large', sheetName: 'data', columns: colLabels, cells, mergedRanges: [] });
    const sheet = data.sheets[data.sheetOrder[0]];
    expect(sheet.cellData?.[999]?.[99]?.v).toBe(42);
    expect(gridAddressFromPosition(999, 99, colLabels)).toBe('CV1000');
    expect(gridAddressFromPosition(1000, 99, colLabels)).toBeNull();
  });
  it('公式编辑后关闭弹窗仍保护离开，撤销和重做恢复真实值，刷新可恢复草稿', async () => {
    const view = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /打开模型/ }));
    const input = screen.getByLabelText('单元格地址');
    fireEvent.change(input, { target: { value: 'C10' } }); fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.change(screen.getByLabelText('公式栏'), { target: { value: '=12345' } });
    fireEvent.click(screen.getByRole('button', { name: '应用公式栏内容' }));
    expect(screen.getByLabelText('公式栏')).toHaveValue('=12345');
    const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: '撤销' })[0]);
    expect(screen.getByLabelText('公式栏')).not.toHaveValue('=12345');
    fireEvent.click(screen.getAllByRole('button', { name: '重做' })[0]);
    expect(screen.getByLabelText('公式栏')).toHaveValue('=12345');
    await waitFor(() => expect(readWorkspaceDraft(localStorage)?.sessions[workbooks[0].id].sheetCells[workbooks[0].activeSheet].C10.formula).toBe('=12345'));
    view.unmount();
    render(<App />);
    expect(screen.getByText('已恢复本地草稿')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /打开模型/ }));
    const address = screen.getByLabelText('单元格地址');
    fireEvent.change(address, { target: { value: 'C10' } }); fireEvent.keyDown(address, { key: 'Enter' });
    expect(screen.getByLabelText('公式栏')).toHaveValue('=12345');
  });
});
