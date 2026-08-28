/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

afterEach(cleanup);

async function importReplay(source = readFileSync('artifacts/inventory-weeks-oracle-external-sequence-replay.cbw.json', 'utf8')) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([source], 'inventory-weeks-oracle-external-sequence-replay.cbw.json', { type: 'application/json' }));
  return user;
}

describe('Inventory Oracle 654×362 浏览器图形合同', () => {
  it('真实replay使用654×362 profile且频率/累计几何有限隔离', async () => {
    const user = await importReplay();
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('inventory-weeks'));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));
    let svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 654 362');
    expect(svg).toHaveAttribute('data-view-box', '0 0 654 362');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-654x362-v1');
    expect(svg).toHaveAttribute('data-oracle-native-crop-width', '654');
    expect(svg).toHaveAttribute('data-oracle-native-crop-height', '362');
    expect(svg).toHaveAttribute('data-plot-x', '74');
    expect(svg).toHaveAttribute('data-plot-y', '16');
    expect(svg).toHaveAttribute('data-plot-width', '515');
    expect(svg).toHaveAttribute('data-plot-height', '274');
    expect(svg).toHaveAttribute('data-plot-baseline', '290');
    expect(svg.outerHTML).not.toMatch(/708x385|700x385|674x364|rgba-pixel-parity|strict-pixel-parity/i);

    for (const view of ['累积', '反向累积'] as const) {
      await user.click(within(chart).getByRole('button', { name: view }));
      svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
      expect(svg).toHaveAttribute('viewBox', '0 0 654 362');
      expect(svg).toHaveAttribute('data-plot-x', '74');
      expect(svg).toHaveAttribute('data-plot-y', '16');
      expect(svg).toHaveAttribute('data-plot-width', '499');
      expect(svg).toHaveAttribute('data-plot-height', '274');
      expect(svg).toHaveAttribute('data-plot-baseline', '290');
      const attributes = Array.from(svg.querySelectorAll('[x], [y], [data-point-x], [data-point-y]')).flatMap((node) => ['x', 'y', 'data-point-x', 'data-point-y'].map((name) => node.getAttribute(name)).filter((value): value is string => value !== null));
      expect(attributes.every((value) => Number.isFinite(Number(value)))).toBe(true);
    }
  });

  it('708 profile或错误crop导入失败闭合且不打开伪图', async () => {
    for (const mutate of [
      (value: any) => { value.results.simulation.oracleChartContract.layoutProfileId = 'oracle-cb-11.1-forecast-content-708x385-v1'; },
      (value: any) => { value.results.simulation.oracleChartContract.nativeContentCrop = { width: 708, height: 385 }; },
    ]) {
      const value = JSON.parse(readFileSync('artifacts/inventory-weeks-oracle-external-sequence-replay.cbw.json', 'utf8'));
      mutate(value);
      const user = await importReplay(JSON.stringify(value));
      expect(await screen.findByRole('status')).toHaveTextContent(/oracleChartContract|图形|profile|layout|crop|尺寸|合同/i);
      await user.click(screen.getByRole('button', { name: /查看图表/ }));
      const dialog = screen.getByRole('dialog', { name: '图表' });
      expect(within(dialog).getByText('尚无计算结果')).toBeInTheDocument();
      expect(dialog.querySelector('svg.result-chart')).toBeNull();
      cleanup();
    }
  });
});
