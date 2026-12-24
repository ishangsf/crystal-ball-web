// @vitest-environment jsdom
import './setup';
import {it,expect,afterEach,vi} from 'vitest';
import {render,screen,within,fireEvent,waitFor,cleanup} from '@testing-library/react';
import App from '../src/App';
import {readWorkspaceDraft} from '../src/state/workspaceDraft';
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('第二张表同地址新增预测应保留第一张表定义并使用独立对象',async()=>{
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'打开模型'}));
  fireEvent.click(screen.getAllByRole('button',{name:'需求基线'}).at(-1)!);
  const addr=screen.getByLabelText('单元格地址');
  fireEvent.change(addr,{target:{value:'C10'}});
  fireEvent.keyDown(addr,{key:'Enter'});
  fireEvent.change(screen.getByLabelText('公式栏'),{target:{value:'=1+2'}});
  fireEvent.click(screen.getByRole('button',{name:'应用公式栏内容'}));
  fireEvent.click(screen.getByRole('button',{name:/定义预测/}));
  const d=within(screen.getByRole('dialog',{name:'定义预测'}));
  fireEvent.change(d.getByLabelText('名称'),{target:{value:'新表独立预测'}});
  fireEvent.change(d.getByLabelText('单位'),{target:{value:'独立计量单位'}});
  fireEvent.click(d.getByRole('button',{name:'确定'}));
  const objectList=()=>readWorkspaceDraft(localStorage)?.projects[0]?.objects.filter(o=>o.address==='C10');
  await waitFor(()=>expect(objectList()?.some(o=>o.name==='新表独立预测')).toBe(true));
  expect(objectList()?.[1]?.unit).toBe('独立计量单位');
  expect(objectList()?.map(o=>o.sheet)).toEqual(['需求影响模型','需求基线']);
});


it('表单拒绝将需求变更覆盖率写成 200%',()=>{
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'打开模型'}));
  const address=screen.getByLabelText('单元格地址');
  fireEvent.change(address,{target:{value:'C7'}});
  fireEvent.keyDown(address,{key:'Enter'});
  const formula=screen.getByLabelText('公式栏');
  fireEvent.change(formula,{target:{value:'2'}});
  fireEvent.click(screen.getByRole('button',{name:'应用公式栏内容'}));
  expect(screen.getByRole('status')).toHaveTextContent(/变更控制覆盖率必须介于/);
  expect(formula).toHaveValue('0.85');
});

it.each([['C5','假设'],['C7','决策变量']])('跨表 %s 的%s编辑、删除和撤销按 ID 隔离', async (address,kind) => {
  render(<App/>);
  fireEvent.click(screen.getByRole('button',{name:'打开模型'}));
  fireEvent.click(screen.getAllByRole('button',{name:'需求基线'}).at(-1)!);
  const addr=screen.getByLabelText('单元格地址');
  fireEvent.change(addr,{target:{value:address}});
  fireEvent.keyDown(addr,{key:'Enter'});
  fireEvent.click(screen.getByRole('button',{name:new RegExp('定义'+kind)}));
  if (kind==='假设') {
    const gallery=within(screen.getByRole('dialog',{name:'分布库'}));
    fireEvent.click(gallery.getByRole('button',{name:/分段均匀混合分布/}));
    fireEvent.click(gallery.getByRole('button',{name:'继续'}));
  }
  const dialog=within(screen.getByRole('dialog',{name:'定义'+kind}));
  const name='二表'+kind;
  fireEvent.change(dialog.getByLabelText('名称'),{target:{value:name}});
  fireEvent.click(dialog.getByRole('button',{name:'确定'}));
  const objects=()=>readWorkspaceDraft(localStorage)?.projects[0].objects.filter(o=>o.address===address);
  await waitFor(()=>expect(objects()).toHaveLength(2));
  const [first,second]=objects()!;
  expect(second.id).not.toBe(first.id);
  expect(second.sheet).toBe('需求基线');
  vi.spyOn(window,'prompt').mockReturnValue(name+'改名');
  fireEvent.click(screen.getByRole('button',{name:'重命名 '+name}));
  vi.spyOn(window,'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button',{name:'删除 '+name+'改名'}));
  await waitFor(()=>expect(objects()).toEqual([first]));
  fireEvent.click(screen.getAllByRole('button',{name:'撤销'})[0]);
  await waitFor(()=>expect(objects()).toEqual([first,{...second,name:name+'改名'}]));
});

it.each([['0.25',5],['0.5',3]] as const)('已保存的决策步长 %s 驱动实际组合数量', async(step,count)=>{
  render(<App/>);
  const click=(name:string|RegExp)=>fireEvent.click(screen.getByRole('button',{name}));
  click('打开模型');
  const addr=screen.getByLabelText('单元格地址');
  fireEvent.change(addr,{target:{value:'C7'}});
  fireEvent.keyDown(addr,{key:'Enter'});
  fireEvent.change(screen.getByLabelText('公式栏'),{target:{value:'0.5'}});
  click('应用公式栏内容');
  click(/定义决策变量/);
  const dialog=within(screen.getByRole('dialog',{name:'定义决策变量'}));
  fireEvent.click(dialog.getByRole('button',{name:'离散'}));
  fireEvent.change(dialog.getByRole('spinbutton',{name:/步长/}),{target:{value:step}});
  fireEvent.click(dialog.getByRole('button',{name:'确定'}));
  click(/更多工具/);
  const tools=within(screen.getByRole('dialog',{name:'更多工具'}));
  fireEvent.click(tools.getByRole('button',{name:'决策表'}));
  fireEvent.click(tools.getByRole('button',{name:'配置决策表'}));
  const table=within(screen.getByRole('dialog',{name:'决策表'}));
  fireEvent.click(table.getByRole('button',{name:'执行决策表'}));
  expect(await table.findByText(new RegExp('已完成 '+count+' 组组合'))).toBeInTheDocument();
});
