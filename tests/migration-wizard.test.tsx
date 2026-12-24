// @vitest-environment jsdom
import './setup';
import { webcrypto, createHash } from 'node:crypto';
import { Blob as NodeBlob } from 'node:buffer';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../src/App';
import { MigrationWizard } from '../src/components/MigrationWizard';
import { exportStandardXlsx } from '../src/io/standardXlsx';
import { executeMigrationJob, type MigrationJob } from '../src/import/migrationJob';
import { parseOpenModelDocument } from '../src/model/openModel';

const bytes = (formula = '=A1+B1') => exportStandardXlsx({ title: '核对', sheets: ['项目'], activeSheet: '项目',
  sheetCells: { 项目: { A1: { value: 2 }, B1: { value: 1 }, C1: { value: 999, formula } } } });
const data = bytes();
const sha = (input: Uint8Array | string) => createHash('sha256').update(input).digest('hex');
const mapping = {
  sourceSha256: sha(data), reviewer: '原复核人', inventoryConfirmed: true, correlationsConfirmed: true,
  objects: [
    { id: 'a', kind: 'assumption', name: '等待', sheet: '项目', address: 'A1', distribution: { type: 'exponential', mean: 2 }, confirmed: true },
    { id: 'b', kind: 'assumption', name: '处理', sheet: '项目', address: 'B1', distribution: { type: 'uniform', minimum: 0, maximum: 2 }, confirmed: true },
    { id: 'f', kind: 'forecast', name: '总耗时', sheet: '项目', address: 'C1', unit: '小时', confirmed: true },
  ], correlations: [{ assumptionIds: ['a', 'b'], coefficient: 0.4, metric: 'spearman', confirmed: true }],
};
class LocalJob {
  terminate = vi.fn();
  onmessage?: (event: {data: unknown}) => void;
  async postMessage(job: MigrationJob) {
    try { this.onmessage?.({ data: await executeMigrationJob(job) }); }
    catch (e) { this.onmessage?.({ data: { error: (e as Error).message } }); }
  }
}
const downloads: NodeBlob[] = [];
beforeEach(() => {
  vi.stubGlobal('Worker', LocalJob);
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Blob', NodeBlob);
  downloads.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL(blob: NodeBlob) { downloads.push(blob); return 'blob:mock'; }
    static revokeObjectURL() {}
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const choose = (content = data, label = '选择工作簿文件', name = '输入.xlsx') =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [{ name, size: content.byteLength, arrayBuffer: async () => content }] } });
const load = (value: unknown) => fireEvent.change(screen.getByLabelText('载入映射清单文件'),
  { target: { files: [{ text: async () => JSON.stringify(value) }] } });
async function start() {
  render(<MigrationWizard onBack={vi.fn()} />);
  choose();
  await screen.findByText(/与缓存不同 1 项/);
  click('开始映射');
}
const tick = (name: string | RegExp) => fireEvent.click(screen.getByLabelText(name));

it('项目入口可见，真实预检发现吞错插件函数，换源后才解锁且不导入工作簿', async () => {
  render(<App />);
  click('旧工作簿迁移');
  choose(bytes('=IFERROR(_xll.CB.GetForeStatFN(A1),0)'));
  expect(await screen.findByRole('alert')).toHaveTextContent('项目!C1');
  expect(button('开始映射')).toBeDisabled();
  click('下载预检报告');
  expect(JSON.parse(await downloads[0].text()).status).toBe('blocked');
  choose(data, '更换工作簿文件');
  expect(await screen.findByText(/与缓存不同 1 项/)).toBeInTheDocument();
  expect(button('开始映射')).toBeEnabled();
  click('返回项目入口');
  expect(button('打开模型')).toBeInTheDocument();
});

it('手工选择单元格、校验分布和决策域，核对后才允许生成', async () => {
  await start();
  click('项目!A1 添加假设');
  fill('对象名称', '等待');
  fill('概率分布', 'exponential');
  fill('均值', '-1');
  click('保存对象');
  expect(screen.getByRole('alert')).toHaveTextContent('大于 0');
  fill('均值', '2');
  click('保存对象');
  click('项目!B1 添加决策');
  fill('对象名称', '方案');
  fill('下限', '2');
  fill('上限', '3');
  click('保存对象');
  expect(screen.getByRole('alert')).toHaveTextContent('超出决策范围');
  fill('下限', '0');
  click('保存对象');
  expect(button('复核清单')).toBeDisabled();
  click('公式 1');
  click('项目!C1 添加预测');
  fill('对象名称', '总耗时');
  click('保存对象');
  click('复核清单');
  expect(button('验证并生成模型')).toBeDisabled();
  for (const name of ['确认 等待', '确认 方案', '确认 总耗时']) tick(name);
  fill('复核人', '合成测试');
  tick('已核对缓存差异、全部对象和参数');
  tick('已确认无需设置相关性');
  click('验证并生成模型');
  await screen.findByText('重开复算通过');
  click('下载新模型');
  click('下载映射清单');
  click('下载验证回执');
  const [model, review, receipt] = await Promise.all(downloads.map(blob => blob.text()));
  expect(parseOpenModelDocument(model).workbook.sheetCells.项目.C1.value).toBe(3);
  expect(JSON.parse(receipt)).toMatchObject({ outputSha256: sha(model), reviewSha256: sha(review), sourceSha256: sha(data),
    forecasts: [{ compared: 100, different: 0 }] });
});

it('清单按源哈希核验，导入清除旧确认，编辑撤销关联确认，删除假设同时删除相关对', async () => {
  await start();
  load({ ...mapping, sourceSha256: 'wrong' });
  expect(await screen.findByRole('alert')).toHaveTextContent('SHA-256');
  load(mapping);
  await screen.findByText(/目标秩相关 0.4/);
  click('复核清单');
  expect(screen.getByLabelText('复核人')).toHaveValue('');
  expect(screen.getAllByRole('checkbox').every(el => !(el as HTMLInputElement).checked)).toBe(true);
  tick('确认 等待');
  tick('确认相关对 a b');
  click('上一步');
  click('编辑 等待');
  fill('均值', '5');
  click('保存对象');
  click('复核清单');
  expect(screen.getByLabelText('确认 等待')).not.toBeChecked();
  expect(screen.getByLabelText('确认相关对 a b')).not.toBeChecked();
  click('上一步');
  click('移除 等待');
  expect(screen.queryByText(/目标秩相关/)).toBeNull();
  expect(within(screen.getByRole('table', { name: '对象映射' })).getAllByRole('row')).toHaveLength(3);
});

it('拒绝未展示的额外分布参数与反向重复相关对', async () => {
  await start();
  const extra = structuredClone(mapping);
  Object.assign(extra.objects[0].distribution!, { hiddenValue: 8 });
  load(extra);
  expect(await screen.findByRole('alert')).toHaveTextContent('hiddenValue');
  load({ ...mapping, correlations: [...mapping.correlations, { ...mapping.correlations[0], assumptionIds: ['b','a'] }] });
  expect(await screen.findByRole('alert')).toHaveTextContent('只能设置一次');
  expect(button('复核清单')).toBeDisabled();
});

it('取消会终止后台工作，忽略迟到响应', async () => {
  const jobs: LocalJob[] = [];
  vi.stubGlobal('Worker', class extends LocalJob { async postMessage() { jobs.push(this); } });
  render(<MigrationWizard onBack={vi.fn()} />);
  choose();
  click('取消处理');
  expect(jobs[0].terminate).toHaveBeenCalledOnce();
  jobs[0].onmessage?.({ data: { error: '过期结果' } });
  expect(screen.queryByText('过期结果')).toBeNull();
  expect(button('选择工作簿')).toBeEnabled();
});

it('支持 .xlsm 忽略 VBA、迭代计算、CB.* 识别及隐藏项显式复核后完成迁移', async () => {
  const base = exportStandardXlsx({
    title: '综合升级',
    sheets: ['模型', '参数表'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 4 },
        B1: { value: 2 },
        C1: { value: 6, formula: '=_xll.CB.Normal(A1,1)+B1' },
      },
      参数表: {
        A1: { value: 9 },
      },
    },
  });
  const zip = unzipSync(base);
  zip['xl/vbaProject.bin'] = new Uint8Array([1, 2, 3]);
  zip['xl/workbook.xml'] = strToU8(strFromU8(zip['xl/workbook.xml'])
    .replace('name="参数表"', 'name="参数表" state="hidden"')
    .replace('<calcPr ', '<calcPr iterate="1" iterateCount="20" iterateDelta="0.001" '));
  zip['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(zip['xl/worksheets/sheet1.xml'])
    .replace('<sheetData>', '<cols><col min="2" max="2" hidden="1"/></cols><sheetData>'));
  const xlsmBytes = zipSync(zip);

  render(<MigrationWizard onBack={vi.fn()} />);
  choose(xlsmBytes, '选择工作簿文件', '带宏模型.xlsm');
  expect(await screen.findByText(/忽略 VBA 宏/)).toBeInTheDocument();
  expect(screen.getByText(/已启用迭代计算/)).toBeInTheDocument();
  expect(screen.getByText(/CB\.NORMAL × 1/)).toBeInTheDocument();
  expect(screen.getByRole('region', { name: '隐藏内容复核' })).toBeInTheDocument();

  // Hidden content must be explicitly checked before mapping.
  expect(button('开始映射')).toBeDisabled();
  tick('复核隐藏工作表 参数表');
  expect(button('开始映射')).toBeDisabled();
  tick('复核隐藏行列 模型');
  expect(button('开始映射')).toBeEnabled();

  click('开始映射');
  click('模型!A1 添加假设');
  fill('对象名称', '基数');
  fill('概率分布', 'uniform');
  fill('最小值', '2');
  fill('最大值', '6');
  click('保存对象');
  click('公式 1');
  click('模型!C1 添加预测');
  fill('对象名称', '结果');
  click('保存对象');
  click('复核清单');

  tick('确认 基数');
  tick('确认 结果');
  fill('复核人', 'B08 复核员');
  tick('已核对缓存差异、全部对象和参数');
  tick('已确认无需设置相关性');
  // Step 2 also requires explicit final sign-off for hidden content.
  expect(button('验证并生成模型')).toBeDisabled();
  tick(/已显式复核全部隐藏工作表与隐藏行列/);
  expect(button('验证并生成模型')).toBeEnabled();

  click('验证并生成模型');
  await screen.findByText('重开复算通过');
  expect(screen.getByText(/已忽略 VBA 宏 · 已按迭代计算验证 · 已显式确认隐藏内容/)).toBeInTheDocument();
  click('下载验证回执');
  const receipt = JSON.parse(await downloads[0].text());
  expect(receipt).toMatchObject({
    vbaIgnored: true,
    iterativeCalculation: true,
    hiddenContentConfirmed: true,
    reopened: true,
  });
});
