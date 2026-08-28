/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

const lineageAttributes = [
  'data-run-id',
  'data-model-hash',
  'data-engine-version',
  'data-result-version',
  'data-seed',
  'data-requested-trials',
  'data-completed-trials',
  'data-calculation-errors',
  'data-sampling-method',
  'data-percentile-direction',
  'data-same-random-numbers',
] as const;

type TableLineage = Record<(typeof lineageAttributes)[number], string>;

afterEach(() => {
  cleanup();
});

function readTableLineage(table: HTMLElement): TableLineage {
  return Object.fromEntries(lineageAttributes.map((attribute) => {
    const value = table.getAttribute(attribute);
    expect(value, attribute).not.toBeNull();
    return [attribute, value ?? ''];
  })) as TableLineage;
}

function expectRealRunLineage(lineage: TableLineage) {
  expect(lineage['data-run-id']).toMatch(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/);
  expect(lineage['data-model-hash']).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
  expect(lineage['data-engine-version']).toMatch(/^\d+\.\d+\.\d+$/);
  expect(lineage['data-result-version']).toMatch(/^\d+\.\d+\.\d+$/);
  expect(lineage['data-seed']).toBe('20260815');
  expect(lineage['data-requested-trials']).toBe('24');
  expect(lineage['data-completed-trials']).toBe('24');
  expect(lineage['data-calculation-errors']).toBe('0');
  expect(lineage['data-sampling-method']).toBe('monte-carlo');
  expect(lineage['data-percentile-direction']).toBe('below');
  expect(lineage['data-same-random-numbers']).toBe('true');
}

async function openChartFromRealRun() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));

  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '24');

  await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
  expect(within(preferences).getByRole('radio', { name: '蒙特卡洛' })).toBeChecked();
  expect(within(preferences).getByRole('checkbox', { name: '使用相同随机数序列' })).toBeChecked();
  const seed = within(preferences).getByRole('spinbutton', { name: '随机种子' });
  await user.clear(seed);
  await user.type(seed, '20260815');

  await user.click(within(preferences).getByRole('tab', { name: /统计/ }));
  await user.selectOptions(within(preferences).getByRole('combobox', { name: '方向' }), 'Below a value');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));

  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));

  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

describe('GFX-005 表格结果谱系', () => {
  it('Statistics、Percentiles 与 Sensitivity Data 绑定同一次真实运行并清除旧 SVG', async () => {
    const { user, chart } = await openChartFromRealRun();

    const probabilitySvg = within(chart).getByRole('img', { name: /频率计算结果/ });
    expect(probabilitySvg).toHaveAttribute('data-run-id', expect.stringMatching(/^run-/));

    await user.click(within(chart).getByRole('button', { name: '统计量' }));
    const statisticsTable = within(chart).getByRole('table', { name: /统计量表$/ });
    const statisticsLineage = readTableLineage(statisticsTable);
    expectRealRunLineage(statisticsLineage);
    expect(statisticsTable).toHaveAttribute('data-run-id', probabilitySvg.getAttribute('data-run-id'));
    expect(probabilitySvg).not.toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expect(within(statisticsTable).getByRole('row', { name: /有效试验数 24/ })).toBeInTheDocument();

    await user.click(within(chart).getByRole('button', { name: '百分位数' }));
    const percentilesTable = within(chart).getByRole('table', { name: /百分位数表$/ });
    const percentilesLineage = readTableLineage(percentilesTable);
    expect(percentilesLineage).toEqual(statisticsLineage);
    expect(within(chart).queryByRole('table', { name: /统计量表$/ })).not.toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expect(within(percentilesTable).getByRole('row', { name: /P10（低于某个值）/ })).toBeInTheDocument();
    expect(within(percentilesTable).getByRole('row', { name: /P90（低于某个值）/ })).toBeInTheDocument();

    await user.click(within(chart).getByRole('button', { name: '敏感性' }));
    const sensitivitySvg = within(chart).getByRole('img', { name: /敏感性.*计算结果/ });
    expect(sensitivitySvg).toHaveAttribute('data-run-id', statisticsLineage['data-run-id']);
    expect(sensitivitySvg).toHaveAttribute('data-model-hash', statisticsLineage['data-model-hash']);

    await user.click(within(chart).getByRole('button', { name: '敏感性数据' }));
    const sensitivityTable = within(chart).getByRole('table', { name: '敏感性数据表' });
    const sensitivityLineage = readTableLineage(sensitivityTable);
    expect(sensitivityLineage).toEqual(statisticsLineage);
    expect(sensitivitySvg).not.toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expect(within(sensitivityTable).getAllByRole('row').length).toBeGreaterThan(1);
  });
});
