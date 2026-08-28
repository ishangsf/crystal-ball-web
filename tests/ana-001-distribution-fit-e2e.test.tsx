/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import {
  fitDistributions,
  fitDistributionsBatch,
  kolmogorovSmirnovCriticalValue,
} from '../src/engine/fitting';
import { exportStandardXlsx } from '../src/io/standardXlsx';

afterEach(() => {
  cleanup();
});

describe('ANA-001 分布拟合批量结果合同', () => {
  it('按源序列隔离样本，分别记录 sourceCount、finiteCount 和拟合 sampleCount', () => {
    const source = [
      {
        id: 'revenue',
        name: '收入',
        values: [10, 11, Number.NaN, 12, 13, 14],
        source: { workbookId: 'fit-book', sheet: '数据', range: '数据!B2:B7', seriesId: 'B' },
      },
      {
        id: 'quantity',
        name: '数量',
        values: [100, 110, 120, 130, 140],
        source: { workbookId: 'fit-book', sheet: '数据', range: '数据!C2:C6', seriesId: 'C' },
      },
    ] as const;

    const results = fitDistributionsBatch(source, ['normal', 'uniform'], false, 0.95);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      id: 'revenue',
      sourceCount: 6,
      finiteCount: 5,
      source: source[0].source,
      diagnostics: [],
    });
    expect(results[1]).toMatchObject({
      id: 'quantity',
      sourceCount: 5,
      finiteCount: 5,
      source: source[1].source,
      diagnostics: [],
    });

    const revenueNormal = results[0].results.find((item) => item.id === 'normal');
    const quantityNormal = results[1].results.find((item) => item.id === 'normal');
    expect(revenueNormal).toMatchObject({ sampleCount: 5, excludedCount: 0 });
    expect(quantityNormal).toMatchObject({ sampleCount: 5, excludedCount: 0 });
    expect(revenueNormal?.parameters[0]).toBe(12);
    expect(quantityNormal?.parameters[0]).toBe(120);
    expect(revenueNormal?.parameters[0]).not.toBe(quantityNormal?.parameters[0]);
  });

  it('按 K-S 统计量升序排序，并用同一 confidenceLevel 计算临界值和接受状态', () => {
    const confidenceLevel = 0.9;
    const results = fitDistributions([0, 1, 2, 3, 4, 5, 6, 7], ['uniform', 'normal', 'triangular'], false, confidenceLevel);

    expect(results.length).toBeGreaterThan(0);
    expect(results.every((item, index) => index === 0 || item.statistic >= results[index - 1]!.statistic)).toBe(true);
    for (const item of results) {
      expect(item.sampleCount).toBe(8);
      expect(item.confidenceLevel).toBe(confidenceLevel);
      expect(item.criticalValue).toBeCloseTo(kolmogorovSmirnovCriticalValue(8, confidenceLevel), 12);
      expect(item.acceptedAtConfidence).toBe(item.statistic <= item.criticalValue);
      expect(item.pValue).toBeGreaterThanOrEqual(0);
      expect(item.pValue).toBeLessThanOrEqual(1);
    }
  });

  it('正态和对数正态拟合的参数置信区间均有限、有序并包含点估计', () => {
    const cases = [
      ['normal', [-2, -1, 0, 1, 2, 3, 4, 5]],
      ['lognormal', [1.2, 1.7, 2.4, 3.1, 4.6, 6.8, 9.2, 13.5]],
    ] as const;

    for (const [id, values] of cases) {
      const result = fitDistributions([...values], [id], false, 0.95)[0];
      expect(result).toBeDefined();
      expect(result?.parameterConfidenceDiagnostic).toBeNull();
      expect(result?.parameterConfidenceIntervals).toHaveLength(result?.parameters.length ?? 0);
      result?.parameters.forEach((parameter, index) => {
        const interval = result.parameterConfidenceIntervals[index];
        expect(interval).not.toBeNull();
        expect(interval?.every(Number.isFinite)).toBe(true);
        expect(interval?.[0]).toBeLessThanOrEqual(parameter);
        expect(interval?.[1]).toBeGreaterThanOrEqual(parameter);
      });
    }
  });

  it('空、全非有限和样本不足序列只返回诊断，不生成伪候选结果', () => {
    const results = fitDistributionsBatch([
      { id: 'missing', name: '缺失序列' },
      { id: 'nonfinite', name: '无效序列', values: [Number.NaN, Number.POSITIVE_INFINITY] },
      { id: 'short', name: '不足序列', values: [1, Number.NaN, 2] },
      { id: 'valid', name: '有效序列', values: [1, 2, 3, 4] },
    ], ['normal']);

    expect(results[0]).toMatchObject({ sourceCount: 0, finiteCount: 0, results: [], diagnostics: ['拟合序列缺少数值数组。'] });
    expect(results[1]).toMatchObject({ sourceCount: 2, finiteCount: 0, results: [], diagnostics: ['拟合序列没有可用的有限数值。'] });
    expect(results[2]).toMatchObject({ sourceCount: 3, finiteCount: 2, results: [], diagnostics: ['分布拟合至少需要 3 个有限数值。'] });
    expect(results[3].results.length).toBeGreaterThan(0);
    expect(results[3].diagnostics).toEqual([]);
  });
});

describe('ANA-001 分布拟合界面门禁', () => {
  it('所选区域没有有限样本时阻断下一步，不进入结果页或显示伪拟合结果', async () => {
    const user = userEvent.setup();
    render(<App />);
    const bytes = exportStandardXlsx({
      title: '无效拟合数据',
      sheets: ['数据'],
      activeSheet: '数据',
      sheetCells: {
        数据: {
          A1: { value: '收入' },
          B1: { value: '数量' },
          A2: { value: '缺失' },
          B2: { value: '未知' },
          A3: { value: '文本' },
          B3: { value: '文本' },
          A4: { value: '—' },
          B4: { value: '—' },
        },
      },
    });
    const file = new File([new Uint8Array(bytes)], '无效拟合数据.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    await user.upload(screen.getByLabelText('导入标准 Excel 工作簿'), file);
    await waitFor(() => expect(screen.getByRole('grid', { name: '无效拟合数据 数据' })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /更多工具/ }));
    const tools = screen.getByRole('dialog', { name: '更多工具' });
    await user.click(within(tools).getByRole('button', { name: '分布拟合' }));
    await user.click(within(tools).getByRole('button', { name: '开始拟合' }));

    const dialog = screen.getByRole('dialog', { name: '分布拟合' });
    const range = within(dialog).getByRole('textbox', { name: /工作表数据区域/ });
    await user.clear(range);
    await user.type(range, '数据!A1:B4');
    await user.click(within(dialog).getByRole('checkbox', { name: '数据区域包含标题' }));

    expect(within(dialog).getByText('已识别 2 个独立序列')).toBeInTheDocument();
    expect(within(dialog).getAllByText(/0 个有限数值/)).toHaveLength(2);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('至少需要有一个行或列包含 3 个有限数值');
    expect(within(dialog).getByRole('button', { name: /下一步/ })).toBeDisabled();
    expect(within(dialog).getByRole('tab', { name: /结果/ })).toBeDisabled();
    expect(within(dialog).queryByRole('heading', { name: '拟合结果' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/K-S 统计量/)).not.toBeInTheDocument();
  });
});
