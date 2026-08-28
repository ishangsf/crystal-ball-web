/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SimulationResult, SimulationSeries } from '../src/engine/types';
import { summarize } from '../src/engine/statistics';
import { analyzeScenario, type ScenarioDefinition } from '../src/engine/scenarios';
import { generateExtraction } from '../src/report/extractionGenerator';
import { generateReport } from '../src/report/reportGenerator';

const snapshotMutation = vi.hoisted(() => ({
  mutate: null as ((result: SimulationResult) => SimulationResult) | null,
}));

vi.mock('../src/engine/simulation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/engine/simulation')>();
  return {
    ...actual,
    snapshotSimulation: (run: Parameters<typeof actual.snapshotSimulation>[0]) => {
      const result = actual.snapshotSimulation(run);
      return snapshotMutation.mutate ? snapshotMutation.mutate(result) : result;
    },
  };
});

import App from '../src/App';

afterEach(() => {
  cleanup();
  snapshotMutation.mutate = null;
});

function series(id: string, values: number[], trialIndexes?: number[]): SimulationSeries {
  return {
    id,
    name: id,
    address: `${id}!A1`,
    values,
    ...(trialIndexes === undefined ? {} : { trialIndexes }),
    statistics: summarize(values),
    histogram: [],
  };
}

function result(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    resultVersion: '1.1.0',
    runId: 'run-lineage-consumer-0001',
    modelHash: 'fnv1a64:0123456789abcdef',
    createdAt: '2026-08-20T00:00:00.000Z',
    engineVersion: '0.2.0',
    samplingMethod: 'monte-carlo',
    percentileDirection: 'below',
    runConfiguration: {
      requestedTrials: 6,
      seed: 20260820,
      samplingMethod: 'monte-carlo',
      useSameRandomNumbers: false,
      percentileDirection: 'below',
    },
    modelId: 'lineage-consumer-model',
    modelName: '谱系消费者模型',
    seed: 20260820,
    requestedTrials: 6,
    completedTrials: 6,
    calculationErrors: 2,
    durationMs: 1,
    assumptions: {
      demand: series('demand', [1, 2, 4, 6], [0, 2, 4, 5]),
    },
    forecasts: {
      profit: series('profit', [100, 200, 400, 600], [0, 2, 4, 5]),
    },
    ...overrides,
  };
}

const scenario: ScenarioDefinition = {
  id: 'greater-than-one',
  name: '需求大于一',
  targetForecastId: 'profit',
  conditions: [{ seriesId: 'demand', operator: 'greater-than', value: 1 }],
};

function replaceForecastMapping(mapping: readonly number[] | undefined) {
  return (source: SimulationResult): SimulationResult => {
    const forecastId = Object.keys(source.forecasts)[0];
    if (!forecastId) {
      return source;
    }
    const forecast = source.forecasts[forecastId];
    return {
      ...source,
      forecasts: {
        ...source.forecasts,
        [forecastId]: mapping === undefined
          ? (() => {
            const legacy = { ...forecast };
            delete legacy.trialIndexes;
            return legacy;
          })()
          : { ...forecast, trialIndexes: [...mapping] },
      },
    };
  };
}

async function openChartWithMutation(mutate: (source: SimulationResult) => SimulationResult) {
  snapshotMutation.mutate = mutate;
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /运行偏好/ }));
  const preferences = screen.getByRole('dialog', { name: '运行偏好' });
  const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
  await user.clear(trials);
  await user.type(trials, '2');
  await user.click(within(preferences).getByRole('button', { name: '应用' }));
  await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));

  const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
  await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
  await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return { user, chart: screen.getByRole('dialog', { name: '图表' }) };
}

describe('GFX-005 图表与表格 trialIndexes 消费门禁', () => {
  it.each([
    ['缺失', undefined],
    ['长度不一致', [0]],
    ['越界', [0, 2]],
    ['非严格递增', [1, 1]],
  ] as const)('%s映射只显示中文诊断，不渲染有效图表或统计表', async (_label, mapping) => {
    const { user, chart } = await openChartWithMutation(replaceForecastMapping(mapping));
    const expected = mapping === undefined
      ? '所选结果序列均未提供 0-based 全局试验位置'
      : '全局试验位置映射缺失、长度不一致、越界或未严格递增';

    expect(within(chart).getByRole('status')).toHaveTextContent(expected);
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expect(within(chart).queryByRole('table')).not.toBeInTheDocument();

    await user.click(within(chart).getByRole('button', { name: '统计量' }));
    expect(within(chart).getByRole('status')).toHaveTextContent(expected);
    expect(chart.querySelector('svg.result-chart')).toBeNull();
    expect(within(chart).queryByRole('table')).not.toBeInTheDocument();
  }, 15_000);
});

describe('ANA-003/ANA-006 压缩结果跨消费者谱系合同', () => {
  it('matchingTrialPairs、Values 报告和提取保持 retainedPosition 与 globalTrialIndex 的区别', () => {
    const compressed = result();
    const analysis = analyzeScenario(compressed, scenario);
    const report = generateReport({
      result: compressed,
      workbookName: '压缩结果',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts', 'Scenario analysis'],
      scenarioResult: analysis,
    });
    const extraction = generateExtraction({
      result: compressed,
      workbookName: '压缩结果',
      types: ['Values', 'Scenario analysis'],
      percentiles: [],
      scenarioResult: analysis,
    });

    expect(analysis.matchingTrialPairs).toEqual([
      { retainedPosition: 1, globalTrialIndex: 2 },
      { retainedPosition: 2, globalTrialIndex: 4 },
      { retainedPosition: 3, globalTrialIndex: 5 },
    ]);
    expect(analysis.matchingTrialIndexes).toEqual([2, 4, 5]);
    expect(analysis.matchingTrialIndexesAreGlobal).toBe(true);
    expect(analysis.forecast.values).toEqual([200, 400, 600]);
    expect(analysis.totalTrials).toBe(6);
    expect(analysis.probability).toBe(3 / 6);

    expect(report.rows).toContainEqual([
      '情景分析',
      '需求大于一',
      'matchingTrialPairs',
      '{"retainedPosition":1,"globalTrialIndex":2}',
    ]);
    expect(report.rows).toContainEqual([
      '情景分析',
      '需求大于一',
      'matchingTrialPairs',
      '{"retainedPosition":2,"globalTrialIndex":4}',
    ]);
    expect(extraction.csv).toContain('全局试验索引（0-based）2');
    expect(extraction.csv).toContain('全局试验索引（0-based）4');
    expect(extraction.csv).toContain('全局试验索引（0-based）5');
    expect(extraction.csv).toContain('保留序列位置 2');
    expect(extraction.csv).toContain('保留序列位置 3');
    expect(extraction.csv).toContain('保留序列位置 4');
  });

  it('legacy 映射明确输出保留位置诊断，不伪造全局试验号', () => {
    const legacy = result({
      assumptions: { demand: series('demand', [1, 2, 4, 6]) },
      forecasts: { profit: series('profit', [100, 200, 400, 600]) },
      calculationErrors: 0,
      completedTrials: 4,
      requestedTrials: 4,
      runConfiguration: {
        requestedTrials: 4,
        seed: 20260820,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: false,
        percentileDirection: 'below',
      },
    });
    const analysis = analyzeScenario(legacy, scenario);
    const report = generateReport({
      result: legacy,
      workbookName: '旧结果',
      reportType: 'Full',
      sections: ['Forecasts', 'Scenario analysis'],
      scenarioResult: analysis,
    });
    const extraction = generateExtraction({
      result: legacy,
      workbookName: '旧结果',
      types: ['Values', 'Scenario analysis'],
      percentiles: [],
      scenarioResult: analysis,
    });

    expect(analysis.matchingTrialIndexesAreGlobal).toBe(false);
    expect(analysis.matchingTrialPairs.every((pair) => pair.globalTrialIndex === null)).toBe(true);
    expect(report.csv).toContain('未提供（仅可解释为保留序列位置）');
    expect(report.rows).toContainEqual([
      '情景分析',
      '需求大于一',
      'matchingTrialPairs',
      '{"retainedPosition":1,"globalTrialIndex":null}',
    ]);
    expect(extraction.csv).toContain('未提供全局试验映射，仅表示保留序列位置');
    expect(extraction.csv).toContain('全局试验号未知');
    expect(extraction.csv).not.toContain('全局试验索引（0-based）');
  });

  it('报告和 Values 提取绑定当前 runId、modelHash、resultVersion 与 runConfiguration', () => {
    const source = result();
    const report = generateReport({
      result: source,
      workbookName: '当前运行',
      reportType: 'Full',
      sections: ['Model summary', 'Forecasts'],
    });
    const extraction = generateExtraction({
      result: source,
      workbookName: '当前运行',
      types: ['Values'],
      percentiles: [],
    });

    for (const output of [report.csv, report.html, extraction.csv]) {
      expect(output).toContain(source.runId!);
      expect(output).toContain(source.modelHash!);
      expect(output).toContain(source.resultVersion!);
      expect(output).toContain(String(source.seed));
      expect(output).toContain(String(source.requestedTrials));
      expect(output).toContain(source.samplingMethod);
      expect(output).toContain(String(source.runConfiguration!.useSameRandomNumbers));
      expect(output).toContain(source.percentileDirection!);
    }
  });
});
