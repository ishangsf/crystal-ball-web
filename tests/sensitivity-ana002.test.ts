/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';
import type { OpenModelDocument } from '../src/model/openModel';
import { runSimulation } from '../src/engine/simulation';
import { rankValues, sensitivityResults, spearmanRankCorrelation } from '../src/engine/statistics';
import type { RuntimeModel } from '../src/engine/types';

afterEach(() => {
  cleanup();
});

const sensitivityModel: RuntimeModel = {
  id: 'sensitivity-ana002-engine',
  name: 'ANA-002 敏感性模型',
  assumptions: [
    { id: 'primary', name: '主要输入', address: 'A1', distribution: { type: 'normal', mean: 0, standardDeviation: 1 } },
    { id: 'offset', name: '反向输入', address: 'B1', distribution: { type: 'normal', mean: 0, standardDeviation: 1 } },
    { id: 'noise', name: '噪声输入', address: 'C1', distribution: { type: 'normal', mean: 0, standardDeviation: 1 } },
  ],
  forecasts: [{ id: 'forecast', name: '目标预测', address: 'D1' }],
  evaluate: (sampled) => ({ forecast: 5 * sampled.primary - sampled.offset + 0.02 * sampled.noise }),
};

const sensitivityAppModel: OpenModelDocument = {
  format: 'cbw',
  schemaVersion: '1.3.0',
  metadata: {
    id: 'sensitivity-ana002-app',
    name: 'ANA-002 敏感性图模型',
    createdAt: '2026-08-14T00:00:00.000Z',
    updatedAt: '2026-08-14T00:00:00.000Z',
    source: 'native',
  },
  workbook: {
    fileName: 'ANA-002 敏感性图模型.cbw.json',
    sheets: ['模型'],
    activeSheet: '模型',
    sheetCells: {
      模型: {
        A1: { value: 0, kind: 'assumption' },
        B1: { value: 0, kind: 'assumption' },
        C1: { value: 0, formula: '=A1-B1', kind: 'forecast' },
      },
    },
    definedNames: [],
    mergedRanges: { 模型: [] },
  },
  model: {
    objects: [
      { id: 'app-primary', name: '主要输入', address: 'A1', kind: 'assumption', sheet: '模型' },
      { id: 'app-offset', name: '反向输入', address: 'B1', kind: 'assumption', sheet: '模型' },
      { id: 'app-forecast', name: '目标预测', address: 'C1', kind: 'forecast', sheet: '模型' },
    ],
    assumptionDistributions: {
      'app-primary': { type: 'normal', mean: 0, standardDeviation: 1 },
      'app-offset': { type: 'normal', mean: 0, standardDeviation: 1 },
    },
    correlations: [],
  },
  runtime: { engineVersion: '0.2.0' },
};

const noInputAppModel: OpenModelDocument = {
  ...sensitivityAppModel,
  metadata: {
    ...sensitivityAppModel.metadata,
    id: 'sensitivity-ana002-no-input',
    name: 'ANA-002 无输入图模型',
  },
  workbook: {
    ...sensitivityAppModel.workbook,
    fileName: 'ANA-002 无输入图模型.cbw.json',
    sheetCells: { 模型: { A1: { value: 1, formula: '=1', kind: 'forecast' } } },
  },
  model: {
    objects: [{ id: 'no-input-forecast', name: '固定预测', address: 'A1', kind: 'forecast', sheet: '模型' }],
    assumptionDistributions: {},
    correlations: [],
  },
};

function sensitivityEntries(svg: HTMLElement) {
  return Array.from(svg.querySelectorAll('g'))
    .filter((group) => group.parentElement?.tagName.toLowerCase() === 'g' && group.querySelector(':scope > rect.sensitivity-bar'))
    .map((group) => {
      const labels = group.querySelectorAll('text');
      return {
        label: labels[0]?.textContent ?? '',
        text: labels[1]?.textContent ?? '',
        value: Number(labels[1]?.textContent?.replace('%', '')),
        bar: group.querySelector('rect.sensitivity-bar')!,
      };
    });
}

async function openImportedChart(document: OpenModelDocument) {
  const user = userEvent.setup();
  render(createElement(App));
  const file = new File([JSON.stringify(document)], document.workbook.fileName, { type: 'application/json' });
  await user.upload(screen.getByLabelText('导入开放模型'), file);
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(document.metadata.id));
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '24');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

describe('ANA-002 敏感性分析内核合同', () => {
  it('使用真实仿真序列计算正负 Rank Correlation，并按绝对影响排序', () => {
    const result = runSimulation(sensitivityModel, 4_096, 20260814);
    const sensitivities = sensitivityResults(
      result.assumptions ? Object.values(result.assumptions).map((series) => ({ label: series.name, values: series.values })) : [],
      result.forecasts.forecast.values,
    );

    expect(result.completedTrials).toBe(4_096);
    expect(result.calculationErrors).toBe(0);
    expect(sensitivities.map((item) => item.label)).toEqual(['主要输入', '反向输入', '噪声输入']);
    expect(sensitivities[0].rankCorrelation).toBeGreaterThan(0.95);
    expect(sensitivities[1].rankCorrelation).toBeLessThan(0);
    expect(Math.abs(sensitivities[0].rankCorrelation)).toBeGreaterThanOrEqual(Math.abs(sensitivities[1].rankCorrelation));
    expect(Math.abs(sensitivities[1].rankCorrelation)).toBeGreaterThanOrEqual(Math.abs(sensitivities[2].rankCorrelation));
    expect(sensitivities.every((item) => Number.isFinite(item.rankCorrelation))).toBe(true);
  });

  it('Contribution To Variance 按平方等级相关归一化，常量和无足够样本输入贡献为零', () => {
    const forecast = [1, 2, 3, 4, 5, 6];
    const result = sensitivityResults([
      { label: '负向强影响', values: [6, 5, 4, 3, 2, 1] },
      { label: '正向次影响', values: [1, 2, 2, 4, 5, 6] },
      { label: '常量输入', values: [7, 7, 7, 7, 7, 7] },
      { label: '样本不足', values: [1, Number.NaN, Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN] },
    ], forecast);

    const negative = result.find((item) => item.label === '负向强影响')!;
    const positive = result.find((item) => item.label === '正向次影响')!;
    const constant = result.find((item) => item.label === '常量输入')!;
    const insufficient = result.find((item) => item.label === '样本不足')!;

    expect(result[0].label).toBe('负向强影响');
    expect(negative.rankCorrelation).toBe(-1);
    expect(positive.rankCorrelation).toBeGreaterThan(0);
    expect(constant.rankCorrelation).toBe(0);
    expect(Number.isNaN(insufficient.rankCorrelation)).toBe(true);
    expect(constant.contributionToVariance).toBe(0);
    expect(insufficient.contributionToVariance).toBe(0);
    expect(result.reduce((sum, item) => sum + item.contributionToVariance, 0)).toBeCloseTo(1, 12);
    expect(negative.contributionToVariance).toBeGreaterThan(positive.contributionToVariance);
    expect(spearmanRankCorrelation([1], [1])).toBeNaN();
  });

  it('缺失值采用成对删除、重复值使用平均秩，且无效项稳定排在有效影响之后', () => {
    const forecast = [1, 2, 2, 4, 5, Number.NaN, 7];
    const result = sensitivityResults([
      { label: '样本不足', values: [Number.NaN, 1, Number.NaN, Number.NaN, Number.NaN, 2, Number.NaN] },
      { label: '重复秩正向', values: [10, 20, 20, 40, 50, 60, 70] },
      { label: '重复秩反向', values: [70, 60, 60, 40, 30, 20, 10] },
    ], forecast);

    expect(result.map((item) => item.label)).toEqual(['重复秩正向', '重复秩反向', '样本不足']);
    expect(result[0].rankCorrelation).toBe(1);
    expect(result[1].rankCorrelation).toBeLessThan(0);
    expect(Number.isNaN(result[2].rankCorrelation)).toBe(true);
    expect(result.every((item) => Number.isFinite(item.contributionToVariance))).toBe(true);
    expect(result.reduce((sum, item) => sum + item.contributionToVariance, 0)).toBeCloseTo(1, 12);
  });

  it('重复值明确取得平均秩，绝对影响相同时保持模型输入顺序', () => {
    expect(rankValues([10, 10, 30, 30, 50])).toEqual([1.5, 1.5, 3.5, 3.5, 5]);

    const tied = sensitivityResults([
      { label: '模型顺序一', values: [1, 2, 3, 4] },
      { label: '模型顺序二', values: [4, 3, 2, 1] },
      { label: '模型顺序三', values: [10, 20, 30, 40] },
    ], [2, 4, 6, 8]);

    expect(tied.map((item) => item.label)).toEqual(['模型顺序一', '模型顺序二', '模型顺序三']);
    expect(tied.map((item) => item.rankCorrelation)).toEqual([1, -1, 1]);
    expect(tied.map((item) => item.contributionToVariance)).toEqual([1 / 3, 1 / 3, 1 / 3]);
  });

  it('常量预测与全部无效相关不会产生非有限贡献或伪造方差份额', () => {
    const result = sensitivityResults([
      { label: '常量输入', values: [2, 2, 2, 2] },
      { label: '变化输入', values: [1, 2, 3, 4] },
      { label: '无效输入', values: [Number.NaN, Number.POSITIVE_INFINITY] },
    ], [5, 5, 5, 5]);

    expect(result.map((item) => item.contributionToVariance)).toEqual([0, 0, 0]);
    expect(result.filter((item) => Number.isFinite(item.rankCorrelation)).every((item) => item.rankCorrelation === 0)).toBe(true);
    expect(result.at(-1)?.label).toBe('无效输入');
  });
});

describe('ANA-002 敏感性图数据合同', () => {
  it('真实运行默认显示 CTV 百分比，两个视图都按 Rank Correlation 符号分列零轴两侧并保持有限几何', async () => {
    const { user, chart } = await openImportedChart(sensitivityAppModel);
    await user.click(within(chart).getByRole('button', { name: '敏感性' }));

    const svg = within(chart).getByRole('img', { name: /敏感性.*计算结果/ });
    expect(svg.getAttribute('data-run-id')).toMatch(/^run-/);
    expect(svg.getAttribute('data-model-hash')).toMatch(/^fnv1a64:/);
    expect(svg.getAttribute('data-result-version')).toBe('1.1.0');
    expect(within(chart).getByRole('button', { name: '方差贡献（Contribution To Variance）' })).toHaveClass('is-active');
    expect(svg.querySelector('.axis-title')).toHaveTextContent('方差贡献（Contribution To Variance）');
    const guidance = within(chart).getByRole('note');
    expect(guidance).toHaveAttribute('data-sensitivity-guidance');
    expect(guidance).toHaveAttribute('data-recommended-trials', '10000');
    expect(guidance).toHaveTextContent('近似方差贡献');
    expect(guidance).toHaveTextContent('建议至少 10,000 次试验');

    const contributionEntries = sensitivityEntries(svg).map((entry) => ({
      ...entry,
      x: Number(entry.bar.getAttribute('x')),
      width: Number(entry.bar.getAttribute('width')),
    }));
    expect(contributionEntries).toHaveLength(2);
    expect(contributionEntries.every((entry) => entry.text.endsWith('%') && Number.isFinite(entry.value) && entry.value >= 0 && entry.value <= 100)).toBe(true);
    expect(contributionEntries.reduce((sum, entry) => sum + entry.value, 0)).toBeCloseTo(100, 2);

    const geometry = Array.from(svg.querySelectorAll('*')).flatMap((element) =>
      ['x', 'y', 'width', 'height', 'points', 'd'].map((attribute) => element.getAttribute(attribute)).filter(Boolean),
    );
    expect(geometry.every((value) => !/NaN|Infinity/.test(value as string))).toBe(true);

    await user.click(within(chart).getByRole('button', { name: '等级相关（Rank Correlation）' }));
    const rankEntries = sensitivityEntries(svg);
    expect(svg.querySelector('.axis-title')).toHaveTextContent('等级相关（Rank Correlation）');
    expect(rankEntries).toHaveLength(contributionEntries.length);
    expect(rankEntries.every((entry) => Number.isFinite(entry.value))).toBe(true);
    expect(rankEntries.some((entry) => entry.value < 0)).toBe(true);
    expect(Math.abs(rankEntries[0].value)).toBeGreaterThanOrEqual(Math.abs(rankEntries[1].value));
    for (const rank of rankEntries) {
      const contribution = contributionEntries.find((entry) => entry.label === rank.label)!;
      const rankX = Number(rank.bar.getAttribute('x'));
      const rankWidth = Number(rank.bar.getAttribute('width'));
      expect([rankX, rankWidth, contribution.x, contribution.width].every(Number.isFinite)).toBe(true);
      expect(Number(contribution.bar.getAttribute('data-contribution-to-variance')) * 100).toBeCloseTo(contribution.value, 2);
      expect(Number(contribution.bar.getAttribute('data-rank-correlation'))).toBeCloseTo(rank.value, 3);
      expect(contribution.bar).toHaveAttribute('data-relationship-direction', rank.value < 0 ? 'negative' : rank.value > 0 ? 'positive' : 'neutral');
      expect(rank.bar).toHaveAttribute('data-relationship-direction', rank.value < 0 ? 'negative' : rank.value > 0 ? 'positive' : 'neutral');
      if (rank.value < 0) {
        expect(rankX + rankWidth).toBeCloseTo(320, 10);
        expect(contribution.x + contribution.width).toBeCloseTo(320, 10);
      } else {
        expect(rankX).toBeCloseTo(320, 10);
        expect(contribution.x).toBeCloseTo(320, 10);
      }
    }

    await user.click(within(chart).getByRole('button', { name: '敏感性数据' }));
    const dataTable = within(chart).getByRole('table', { name: '敏感性数据表' });
    expect(dataTable).toBeInTheDocument();
    expect(within(dataTable).getByRole('columnheader', { name: '等级相关' })).toBeInTheDocument();
    expect(within(dataTable).getByRole('columnheader', { name: '方差贡献' })).toBeInTheDocument();
    expect(within(dataTable).getAllByRole('row')).toHaveLength(3);
    expect(dataTable.getAttribute('data-run-id')).toMatch(/^run-/);
    expect(dataTable.getAttribute('data-model-hash')).toMatch(/^fnv1a64:/);
    expect(dataTable.getAttribute('data-result-version')).toBe('1.1.0');
    expect(dataTable.getAttribute('data-engine-version')).toBe('0.2.0');
    expect(dataTable.getAttribute('data-seed')).toBe('999');
    expect(dataTable.getAttribute('data-requested-trials')).toBe('24');
    expect(dataTable.getAttribute('data-completed-trials')).toBe('24');
    expect(dataTable.getAttribute('data-calculation-errors')).toBe('0');
    expect(dataTable.getAttribute('data-sampling-method')).toBe('monte-carlo');
    expect(dataTable.getAttribute('data-same-random-numbers')).toBe('true');
    expect(dataTable.getAttribute('data-run-id')).toBe(svg.getAttribute('data-run-id'));
    expect(dataTable.getAttribute('data-model-hash')).toBe(svg.getAttribute('data-model-hash'));
    expect(dataTable.getAttribute('data-result-version')).toBe(svg.getAttribute('data-result-version'));
    for (const rank of rankEntries) {
      const row = within(dataTable).getByRole('row', { name: new RegExp(rank.label) });
      const cells = within(row).getAllByRole('cell');
      const contribution = contributionEntries.find((entry) => entry.label === rank.label)!;
      expect(row).toHaveAttribute('data-paired-count', '24');
      expect(cells[0]).toHaveTextContent('24 / 24');
      expect(Number(cells[1]?.textContent)).toBeCloseTo(rank.value, 3);
      expect(Number(cells[2]?.textContent?.replace('%', ''))).toBeCloseTo(contribution.value, 2);
    }
    expect(within(chart).queryByRole('img', { name: /敏感性.*计算结果/ })).not.toBeInTheDocument();
  });

  it('没有两个同时有效输入与预测序列时不渲染敏感性数值 SVG', async () => {
    const { user, chart } = await openImportedChart(noInputAppModel);
    await user.click(within(chart).getByRole('button', { name: '敏感性' }));

    expect(within(chart).getByRole('status')).toHaveTextContent('结果图形数据不可用');
    expect(within(chart).getByText('敏感性图至少需要两个同时有效的输入与预测试验值。')).toBeInTheDocument();
    expect(chart.querySelector('svg.result-chart')).toBeNull();
  });
});

describe('ANA-002 Oracle 对标证据门禁', () => {
  it('产品敏感性结果不得冒充 Oracle Examples 黄金，缺少逐试验输入时保持阻塞', () => {
    const evidence = JSON.parse(readFileSync('artifacts/ana002-browser-acceptance.json', 'utf8')) as {
      parityStatus?: string;
      views?: { rankCorrelation?: { values?: number[] }; contributionToVariance?: { values?: number[]; sum?: number } };
      limitations?: string[];
    };

    expect(evidence.parityStatus).toBe('oracle-example-reference-pending');
    expect(evidence.views?.rankCorrelation?.values).toEqual([0.9209, 0.4417]);
    expect(evidence.views?.contributionToVariance?.values).toEqual([0.8129, 0.1871]);
    expect(evidence.views?.contributionToVariance?.sum).toBe(1);
    expect(evidence.limitations?.some((item) => item.includes('Oracle Examples 逐试验黄金输入'))).toBe(true);
    expect(evidence.limitations?.some((item) => item.includes('仍需绑定至少一个 Oracle Examples'))).toBe(true);
  });
});
