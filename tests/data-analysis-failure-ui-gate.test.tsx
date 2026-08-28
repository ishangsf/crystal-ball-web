/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const analysisMock = vi.hoisted(() => ({ mode: 'throw' as 'throw' | 'old-version' | 'coherent-tamper' }));

vi.mock('../src/engine/dataAnalysis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/dataAnalysis')>();
  return {
    ...actual,
    analyzeData: (...args: Parameters<typeof actual.analyzeData>) => {
      if (analysisMock.mode === 'throw') throw new Error('注入的数据分析失败');
      const result = actual.analyzeData(...args);
      if (analysisMock.mode === 'old-version') return { ...result, resultVersion: 'data-analysis-0.9.0' };
      result.columns[0]!.statistics.mean += 1;
      return result;
    },
  };
});

import App from '../src/App';

afterEach(() => {
  analysisMock.mode = 'throw';
  cleanup();
});

async function openAndRunDataAnalysis() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: '更多工具，扩展工具' }));
  const tools = screen.getByRole('dialog', { name: '更多工具' });
  await user.click(within(tools).getByRole('button', { name: '数据分析' }));
  await user.click(within(tools).getByRole('button', { name: '运行数据分析' }));
  return tools;
}

function expectNoDataAnalysisOutput(tools: HTMLElement) {
  expect(within(tools).queryByTestId('data-analysis-result')).not.toBeInTheDocument();
  expect(within(tools).queryByRole('img', { name: '数据分析直方图' })).not.toBeInTheDocument();
  expect(within(tools).queryByRole('table', { name: '数据分析列质量' })).not.toBeInTheDocument();
  expect(within(tools).queryByRole('table', { name: '数据分析描述统计' })).not.toBeInTheDocument();
}

describe('数据分析失败 UI 门禁', () => {
  it('真实范围分析失败时显示诊断，不生成伪结果、SVG 或统计表', async () => {
    const tools = await openAndRunDataAnalysis();

    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('数据分析结果不可用');
    expect(alert).toHaveTextContent('注入的数据分析失败');
    expect(within(tools).getByText('运行失败')).toBeInTheDocument();
    expectNoDataAnalysisOutput(tools);
  });

  it.each([
    ['旧 resultVersion', 'old-version' as const, /结果版本|谱系/],
    ['有限且结构自洽但脱离当前源数据的统计', 'coherent-tamper' as const, /重算|源数据|不一致/],
  ])('%s 必须 fail-closed，不渲染完成态消费', async (_label, mode, diagnostic) => {
    analysisMock.mode = mode;
    const tools = await openAndRunDataAnalysis();
    const alert = await within(tools).findByRole('alert');
    expect(alert).toHaveTextContent('数据分析结果不可用');
    expect(alert.textContent).toMatch(diagnostic);
    expectNoDataAnalysisOutput(tools);
  });
});
