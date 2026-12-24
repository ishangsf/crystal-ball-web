// @vitest-environment jsdom
import './setup';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../src/App';

afterEach(cleanup);
it('从离线决策表启动随机网格，显示两轮结果，切回确定性时隔离', async () => {
  render(<App/>);
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  click('打开模型');
  click(/更多工具/);
  const tools = within(screen.getByRole('dialog', { name: '更多工具' }));
  fireEvent.click(tools.getByRole('button', { name: '决策表' }));
  fireEvent.click(tools.getByRole('button', { name: '配置决策表' }));
  click('切换到逐方案仿真');
  const risk = within(screen.getByRole('dialog', { name: '随机决策表与风险优化' }));
  fireEvent.change(risk.getByLabelText('每轮每方案试验数'), { target: { value: '1000' } });
  fireEvent.change(risk.getAllByPlaceholderText('填写阈值')[0], { target: { value: '100' } });
  click('逐方案仿真并复核');
  expect(await risk.findByRole('table', {}, { timeout: 25000 })).toBeInTheDocument();
  expect(risk.getAllByText('复核')).toHaveLength(3);
  fireEvent.change(risk.getByLabelText('初算种子'), { target: { value: '42' } });
  expect(risk.queryByRole('table')).toBeNull();
  click('返回确定性模式');
  expect(screen.getByRole('dialog', { name: '决策表' })).toHaveTextContent('确定性组合分析');
}, 30000);

it('优化器入口可取消随机仿真，不展示部分推荐', async () => {
  render(<App/>);
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  click('打开模型');
  click(/优化求解/);
  click('切换到风险网格优化');
  const risk = within(screen.getByRole('dialog', { name: '随机决策表与风险优化' }));
  fireEvent.change(risk.getAllByPlaceholderText('填写阈值')[0], { target: { value: '100' } });
  click('逐方案仿真并复核');
  click('取消仿真');
  expect(await risk.findByText(/已取消，未保留部分结果/)).toBeInTheDocument();
  expect(risk.queryByRole('table')).toBeNull();
  click('返回确定性模式');
  expect(screen.getByRole('dialog', { name: '优化求解器' })).toBeInTheDocument();
});
