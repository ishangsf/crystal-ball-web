/** @vitest-environment jsdom */

import './setup';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../src/App';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';

const REPLAY_PATH = 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json';
const GOLDEN_PATH = 'artifacts/loan-process-oracle-chart-golden/frequency-column.png';
const GOLDEN_SHA256 = '1791AE02AFEAFA63F7DD76CDD667738F158B8153E27B7E8AFC05CAD64D27EFFA';
const PRESENTATION = {
  certainty: {
    lower: null,
    upper: 96,
    intervalBoundary: 'closed',
    probabilityMethod: 'oracle-linear-interpolated-empirical-cdf',
  },
} as const;

afterEach(cleanup);

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
}

function replayWithPresentation(): any {
  const raw = JSON.parse(readFileSync(REPLAY_PATH, 'utf8')) as any;
  raw.results.simulation.chartCompatibility.presentation = structuredClone(PRESENTATION);
  return raw;
}

function oracleInterpolatedProbability(values: readonly number[], upper: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  const upperIndex = sorted.findIndex((value) => value > upper);
  if (upperIndex <= 0) return upperIndex < 0 ? 1 : 0;
  const lowerValue = sorted[upperIndex - 1]!;
  const upperValue = sorted[upperIndex]!;
  return (upperIndex + (upper - lowerValue) / (upperValue - lowerValue)) / sorted.length;
}

describe('Loan Process Oracle certainty presentation', () => {
  it('稳定 frequency-column golden 绑定 -∞ / 96 / 71.41% 的原生呈现证据', () => {
    expect(sha256(GOLDEN_PATH)).toBe(GOLDEN_SHA256);
    expect(readFileSync(GOLDEN_PATH).byteLength).toBe(20748);
    const replay = parseOpenModelDocument(readFileSync(REPLAY_PATH, 'utf8'));
    const values = Object.values(replay.results.simulation!.forecasts)[0]!.values;
    const sorted = [...values].sort((left, right) => left - right);
    expect(sorted[713]).toBe(95.9923778641294);
    expect(sorted[714]).toBe(96.1116592764501);
    const probability = oracleInterpolatedProbability(values, 96);
    expect(probability).toBeCloseTo(0.714063900449553, 15);
    expect((probability * 100).toFixed(2)).toBe('71.41');
  });

  it('OpenModel create/parse 保留 JSON-safe partial presentation 的精确闭区间与插值方法', () => {
    const parsed = parseOpenModelDocument(JSON.stringify(replayWithPresentation()));
    expect((parsed.results.simulation!.chartCompatibility as any).presentation).toEqual(PRESENTATION);

    const workbook = {
      ...parsed.workbook,
      id: parsed.metadata.id,
      name: parsed.metadata.name,
      file: parsed.metadata.file,
      category: 'Oracle external-sequence replay',
      description: 'Loan Process certainty presentation replay',
      cells: parsed.workbook.sheetCells[parsed.workbook.activeSheet],
      objects: parsed.model.objects,
    } as any;
    const recreated = createOpenModelDocument(workbook, {
      sheetCells: parsed.workbook.sheetCells,
      objects: parsed.model.objects,
      assumptionDistributions: parsed.model.assumptionDistributions,
      correlations: parsed.model.correlations,
      definedNames: parsed.workbook.definedNames,
      mergedRanges: parsed.workbook.mergedRanges,
      activeSheet: parsed.workbook.activeSheet,
      simulationResult: parsed.results.simulation,
    }, new Date(parsed.metadata.updatedAt));
    expect((recreated.results.simulation!.chartCompatibility as any).presentation).toEqual(PRESENTATION);
    expect(parseOpenModelDocument(JSON.stringify(recreated)).results.simulation!.chartCompatibility).toEqual(parsed.results.simulation!.chartCompatibility);
  });

  it('unknown key、非有限/反向范围、非闭区间与未知 CDF 方法均失败闭合', () => {
    const mutations: Array<(raw: any) => void> = [
      (raw) => { raw.results.simulation.chartCompatibility.presentation.extra = true; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.certainty.lower = 'NaN'; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.certainty.upper = 'Infinity'; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.certainty.lower = 97; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.certainty.intervalBoundary = 'open'; },
      (raw) => { raw.results.simulation.chartCompatibility.presentation.certainty.probabilityMethod = 'nearest-rank'; },
    ];
    for (const mutate of mutations) {
      const raw = replayWithPresentation();
      mutate(raw);
      expect(() => parseOpenModelDocument(JSON.stringify(raw))).toThrow(/presentation|确定性|区间|CDF|chartCompatibility|有限/);
    }
  });

  it('导入 replay 后初始化 -∞/96、右侧 handle、内外颜色与 71.41%，但不声明 pixel parity', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.upload(screen.getByLabelText('导入开放模型'), new File([JSON.stringify(replayWithPresentation())], 'loan-certainty.cbw.json', { type: 'application/json' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('loan-process'));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));
    const footer = within(chart).getByRole('group', { name: '确定性范围' });
    expect(within(footer).getByRole('textbox', { name: '确定性范围下界' })).toHaveValue('-∞');
    expect(within(footer).getByRole('textbox', { name: '确定性范围上界' })).toHaveValue('96');
    expect(footer).toHaveTextContent('71.41%');
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('data-certainty-maximum', '96');
    expect(Number(svg.getAttribute('data-certainty-probability'))).toBeCloseTo(0.714063900449553, 15);
    expect(svg.querySelector('.certainty-range-handle[data-certainty-handle-side="maximum"]')).not.toBeNull();
    expect(svg.querySelector('[data-certainty-color-state="inside"]')).not.toBeNull();
    expect(svg.querySelector('[data-certainty-color-state="outside"]')).not.toBeNull();
    expect(svg.outerHTML).not.toMatch(/pixel-parity|oracle-gold/i);
  });

  it('无 presentation 的普通自主结果继续使用 -∞/∞ 默认范围', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));
    const footer = within(chart).getByRole('region', { name: '确定性范围' });
    expect(within(footer).getByRole('textbox', { name: '确定性范围下界' })).toHaveValue('-∞');
    expect(within(footer).getByRole('textbox', { name: '确定性范围上界' })).toHaveValue('∞');
  });
});
