/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CorrelationMatrixEditor, type CorrelationVariable } from '../src/components/CorrelationMatrixEditor';
import { RunStatusPanel, type RunStatus } from '../src/components/RunStatusPanel';
import WorkbookNavigator from '../src/components/WorkbookNavigator';
import WorkbookSheetTabs from '../src/components/WorkbookSheetTabs';
import { resolveMergedCellAddress } from '../src/components/workbookGridContract';
import { workbooks } from '../src/fixtures';

afterEach(() => {
  cleanup();
});

const statusCases: Array<[RunStatus, string, string]> = [
  ['queued', '就绪', '可在当前浏览器开始计算。'],
  ['running', '运行中', '任务正在执行。'],
  ['paused', '已暂停 / 单步', '任务已暂停，可继续运行。'],
  ['stopped', '已停止', '任务已停止，保留当前进度。'],
  ['completed', '计算完成', '任务已完成请求的试验数。'],
  ['failed', '失败', '任务执行失败，请查看错误数和日志。'],
];

const variables: CorrelationVariable[] = [
  { id: 'sales', name: '销量', address: 'B2' },
  { id: 'price', name: '价格', address: 'C2' },
  { id: 'cost', name: '成本', address: 'D2' },
];

const initialCorrelations = {
  'price::sales': 0.25,
  'cost::sales': -0.5,
  'cost::price': 1,
};
const emptyCorrelations: Record<string, number> = {};

describe('工作簿导航组件', () => {
  it('合并区域中的地址统一解析到左上角锚点', () => {
    expect(resolveMergedCellAddress(['A1:B1'], 'B1', ['A', 'B', 'C'])).toBe('A1');
    expect(resolveMergedCellAddress(['B2:C3'], 'C3', ['A', 'B', 'C'])).toBe('B2');
    expect(resolveMergedCellAddress(['A1:B1'], 'C1', ['A', 'B', 'C'])).toBe('C1');
  });

  it('导航器分派项目、工作表和对象操作', async () => {
    const user = userEvent.setup();
    const onSelectWorkbook = vi.fn();
    const onSelectSheet = vi.fn();
    const onSelectObject = vi.fn();
    const onRenameObject = vi.fn();
    const onDeleteObject = vi.fn();
    const workbook = workbooks[0];
    render(<WorkbookNavigator
      workbooks={workbooks}
      workbook={workbook}
      activeSheet={workbook.activeSheet}
      selectedAddress="C5"
      selectedCell={workbook.cells.C5}
      kindLabels={{ assumption: '假设', decision: '决策变量', forecast: '预测' }}
      kindShort={{ assumption: '假', decision: '决', forecast: '预' }}
      onCollapse={vi.fn()}
      onSelectWorkbook={onSelectWorkbook}
      onSelectSheet={onSelectSheet}
      onSelectObject={onSelectObject}
      onRenameObject={onRenameObject}
      onDeleteObject={onDeleteObject}
    />);

    await user.selectOptions(screen.getByRole('combobox', { name: '项目模型' }), workbooks[1].id);
    await user.click(screen.getByRole('button', { name: workbook.sheets[0] }));
    await user.click(screen.getByRole('button', { name: new RegExp(`${workbook.objects[0].name}${workbook.objects[0].address}`) }));
    await user.click(screen.getByRole('button', { name: `重命名 ${workbook.objects[0].name}` }));
    await user.click(screen.getByRole('button', { name: `删除 ${workbook.objects[0].name}` }));

    expect(onSelectWorkbook).toHaveBeenCalledWith(workbooks[1].id);
    expect(onSelectSheet).toHaveBeenCalledWith(workbook.sheets[0]);
    expect(onSelectObject).toHaveBeenCalledWith(workbook.objects[0]);
    expect(onRenameObject).toHaveBeenCalledWith(workbook.objects[0]);
    expect(onDeleteObject).toHaveBeenCalledWith(workbook.objects[0]);
  });

  it('工作表标签支持相邻循环导航', async () => {
    const user = userEvent.setup();
    const onSelectSheet = vi.fn();
    render(<WorkbookSheetTabs sheets={['模型', '输入', '摘要']} activeSheet="模型" onSelectSheet={onSelectSheet} />);

    await user.click(screen.getByRole('button', { name: '上一工作表' }));
    await user.click(screen.getByRole('button', { name: '下一工作表' }));

    expect(onSelectSheet).toHaveBeenNthCalledWith(1, '摘要');
    expect(onSelectSheet).toHaveBeenNthCalledWith(2, '输入');
  });
});

describe('RunStatusPanel', () => {
  it.each(statusCases)('渲染 %s 状态中文文案和状态角色', (status, label, description) => {
    render(
      <RunStatusPanel
        status={status}
        trial={5}
        requestedTrials={10}
        errors={0}
        seed={20260811}
        samplingMethod="蒙特卡洛"
        engineVersion="0.1.0"
      />,
    );

    const panel = screen.getByRole('region', { name: '运行状态面板' });
    expect(within(panel).getByRole('status')).toHaveTextContent(label);
    expect(within(panel).getByText(description)).toBeInTheDocument();
  });

  it('暴露进度 ARIA 属性、百分比、试验计数、错误数和抽样方法', () => {
    render(
      <RunStatusPanel
        status="running"
        trial={25}
        requestedTrials={50}
        errors={3}
        seed="seed-42"
        samplingMethod="拉丁超立方"
        engineVersion="0.1.0"
      />,
    );

    const panel = screen.getByRole('region', { name: '运行状态面板' });
    const progress = within(panel).getByRole('progressbar', { name: '试验进度 50%，25 / 50' });
    expect(progress).toHaveAttribute('aria-valuemin', '0');
    expect(progress).toHaveAttribute('aria-valuemax', '100');
    expect(progress).toHaveAttribute('aria-valuenow', '50');
    expect(progress).toHaveAttribute('aria-valuetext', '试验进度 50%，25 / 50');
    expect(within(panel).getByText('25 / 50')).toBeInTheDocument();
    expect(within(panel).getByText('50%')).toBeInTheDocument();
    expect(within(panel).getByText('错误数').parentElement).toHaveTextContent('3');
    expect(within(panel).getByText('随机种子').parentElement).toHaveTextContent('seed-42');
    expect(within(panel).getByText('抽样方法').parentElement).toHaveTextContent('拉丁超立方');
    expect(within(panel).getByText('引擎版本').parentElement).toHaveTextContent('0.1.0');
  });

  it('请求试验数无效时将进度安全降为未设置目标，并保留可访问说明', () => {
    render(
      <RunStatusPanel
        status="queued"
        trial={99}
        requestedTrials={0}
        errors={Number.NaN}
        seed="  "
        samplingMethod=""
        engineVersion=""
      />,
    );

    const panel = screen.getByRole('region', { name: '运行状态面板' });
    const progress = within(panel).getByRole('progressbar', { name: '试验进度，未设置目标试验数' });
    expect(progress).not.toHaveAttribute('aria-valuenow');
    expect(progress).toHaveAttribute('aria-valuetext', '试验进度，未设置目标试验数');
    expect(within(panel).getByText('未设置目标试验数')).toBeInTheDocument();
    expect(within(panel).getByText('错误数').parentElement).toHaveTextContent('—');
    expect(within(panel).getByText('随机种子').parentElement).toHaveTextContent('—');
    expect(within(panel).getByText('抽样方法').parentElement).toHaveTextContent('—');
    expect(within(panel).getByText('引擎版本').parentElement).toHaveTextContent('—');
  });
});

describe('CorrelationMatrixEditor', () => {
  it('默认呈现 Oracle 列表视图：菜单栏、空态占位、无可用数据与滑块', () => {
    render(
      <CorrelationMatrixEditor
        variables={variables}
        initialValues={emptyCorrelations}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const editor = screen.getByRole('region', { name: '相关性编辑器' });
    expect(within(editor).getByRole('menubar', { name: '关联菜单栏' })).toBeInTheDocument();
    expect(within(editor).getByRole('menuitem', { name: /编辑/ })).toBeInTheDocument();
    expect(within(editor).getByRole('menuitem', { name: /查看/ })).toBeInTheDocument();
    expect(within(editor).getByRole('menuitem', { name: /帮助/ })).toBeInTheDocument();
    expect(within(editor).getByRole('combobox', { name: '显示假设的关联' })).toHaveValue('sales');
    expect(within(editor).getByText('[ 单击“添加假设”以将其他假设与此假设相关联。 ]')).toBeInTheDocument();
    expect(within(editor).getByText('无可用数据')).toBeInTheDocument();
    expect(within(editor).getByRole('slider', { name: '系数滑块' })).toBeDisabled();
    expect(within(editor).getByRole('button', { name: /删除/ })).toBeDisabled();
    expect(within(editor).getByRole('button', { name: /计算/ })).toBeDisabled();
    expect(within(editor).getByRole('button', { name: '确定' })).toBeEnabled();
  });

  it('已关联项自动显示在列表视图，支持滑块同步与删除', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onApply = vi.fn();
    render(
      <CorrelationMatrixEditor
        variables={variables}
        initialValues={initialCorrelations}
        onChange={onChange}
        onApply={onApply}
      />,
    );

    const editor = screen.getByRole('region', { name: '相关性编辑器' });
    expect(within(editor).getByRole('table', { name: '相关性列表' })).toBeInTheDocument();
    expect(within(editor).getByRole('columnheader', { name: '关联的假设' })).toBeInTheDocument();
    expect(within(editor).getByRole('columnheader', { name: '系数' })).toBeInTheDocument();
    expect(within(editor).getByRole('textbox', { name: '销量 和 价格 的相关系数' })).toHaveValue('0.250');
    expect(within(editor).getByRole('textbox', { name: '销量 和 成本 的相关系数' })).toHaveValue('-0.500');
    expect(within(editor).getByRole('slider', { name: '系数滑块' })).toBeEnabled();

    await user.click(within(editor).getByRole('button', { name: '确定' }));
    expect(onApply).toHaveBeenCalledWith(initialCorrelations);

    await user.click(within(editor).getByRole('button', { name: /删除/ }));
    expect(onChange).toHaveBeenCalled();
  });

  it('支持添加假设与从工作表范围计算 Spearman 秩相关系数', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const sheetCells = {
      Sheet1: {
        A1: { value: 1 }, A2: { value: 2 }, A3: { value: 3 }, A4: { value: 4 },
        B1: { value: 10 }, B2: { value: 20 }, B3: { value: 30 }, B4: { value: 40 },
      },
    };
    render(
      <CorrelationMatrixEditor
        variables={variables}
        initialValues={emptyCorrelations}
        sheetCells={sheetCells}
        activeSheet="Sheet1"
        selectedRange="A1:A4"
        onApply={onApply}
      />,
    );

    const editor = screen.getByRole('region', { name: '相关性编辑器' });
    await user.click(within(editor).getByRole('button', { name: /添加假设/ }));
    const picker = within(editor).getByRole('dialog', { name: '选择假设' });
    await user.click(within(picker).getByRole('button', { name: /确定/ }));

    expect(within(editor).getByRole('textbox', { name: '销量 和 价格 的相关系数' })).toHaveValue('0.000');
    await user.click(within(editor).getByRole('button', { name: /计算/ }));
    const calcDialog = within(editor).getByRole('dialog', { name: '计算相关系数' });
    const r1 = within(calcDialog).getByRole('textbox', { name: '第一个单元格范围' });
    const r2 = within(calcDialog).getByRole('textbox', { name: '第二个单元格范围' });
    await user.clear(r1);
    await user.type(r1, 'Sheet1!A1:A4');
    await user.clear(r2);
    await user.type(r2, 'Sheet1!B1:B4');
    await user.click(within(calcDialog).getByRole('button', { name: /确定/ }));

    expect(within(editor).getByRole('textbox', { name: '销量 和 价格 的相关系数' })).toHaveValue('1.000');
    await user.click(within(editor).getByRole('button', { name: '确定' }));
    expect(onApply).toHaveBeenCalledWith({
      'price::sales': 1,
      'cost::sales': 0,
      'cost::price': 0,
    });
  });

  it('对非法输入显示中文错误、aria-invalid，并保持确定禁用', async () => {
    const user = userEvent.setup();
    render(
      <CorrelationMatrixEditor
        variables={variables}
        initialValues={initialCorrelations}
        onApply={vi.fn()}
      />,
    );
    const editor = screen.getByRole('region', { name: '相关性编辑器' });
    const input = within(editor).getByRole('textbox', { name: '销量 和 价格 的相关系数' });
    const apply = within(editor).getByRole('button', { name: '确定' });

    await user.clear(input);
    await user.type(input, '1.001');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(within(editor).getByRole('alert')).toHaveTextContent('系数必须介于 -1.0 与 1.0。');
    expect(apply).toBeDisabled();

    await user.clear(input);
    await user.type(input, '0.1234');
    expect(within(editor).getByRole('alert')).toHaveTextContent('相关系数最多保留 3 位小数。');
    await user.clear(input);
    await user.type(input, 'abc');
    expect(within(editor).getByRole('alert')).toHaveTextContent('请输入数字，例如 0.500。');
  });

  it('通过查看菜单切换列表/矩阵视图，矩阵对角线固定只读', async () => {
    const user = userEvent.setup();
    render(<CorrelationMatrixEditor variables={variables} initialValues={initialCorrelations} onApply={vi.fn()} />);
    const editor = screen.getByRole('region', { name: '相关性编辑器' });

    await user.click(within(editor).getByRole('menuitem', { name: /查看/ }));
    await user.click(within(editor).getByRole('menuitem', { name: /矩阵视图/ }));
    expect(within(editor).getByRole('grid', { name: '相关性矩阵' })).toBeInTheDocument();
    expect(within(editor).queryByRole('table', { name: '相关性列表' })).not.toBeInTheDocument();
    expect(within(editor).getByRole('columnheader', { name: 'B2' })).toBeInTheDocument();
    expect(within(editor).getByRole('columnheader', { name: 'C2' })).toBeInTheDocument();
    expect(within(editor).getByRole('columnheader', { name: 'D2' })).toBeInTheDocument();

    const diagonal = within(editor).getByRole('textbox', { name: '销量自身相关系数，固定为 1.000' });
    expect(diagonal).toHaveValue('1.000');
    expect(diagonal).toHaveAttribute('readonly');
    expect(within(editor).getByRole('textbox', { name: '价格 和 销量 的相关系数' })).toHaveValue('0.250');

    await user.click(within(editor).getByRole('menuitem', { name: /查看/ }));
    await user.click(within(editor).getByRole('menuitem', { name: /列表视图/ }));
    expect(within(editor).getByRole('table', { name: '相关性列表' })).toBeInTheDocument();
  });

  it('变量少于两个时显示中文空状态并禁用添加与确定', () => {
    render(<CorrelationMatrixEditor variables={[variables[0]]} initialValues={emptyCorrelations} onApply={vi.fn()} />);
    const editor = screen.getByRole('region', { name: '相关性编辑器' });
    expect(within(editor).getByRole('status')).toHaveTextContent('至少需要两个假设');
    expect(within(editor).getByRole('button', { name: /添加假设/ })).toBeDisabled();
    expect(within(editor).getByRole('button', { name: '确定' })).toBeDisabled();
  });
});
