/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const injected = vi.hoisted(() => ({ mode: 'missing' as 'missing' | 'length' | 'mismatch' }));

vi.mock('../src/state/runState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/state/runState')>();
  const { runSimulation } = await import('../src/engine/simulation');
  const { summarize } = await import('../src/engine/statistics');
  const { workbooks } = await import('../src/fixtures');
  const { buildRuntimeModel } = await import('../src/model/runtimeModels');
  const workbook = workbooks[0]!;
  const runtime = buildRuntimeModel(workbook, workbook.cells);

  return {
    ...actual,
    runStateReducer: (state: ReturnType<typeof actual.createRunState>) => state,
    createRunState: () => {
      const result = runSimulation(runtime, 5, 20260824);
      for (const series of [...Object.values(result.assumptions), ...Object.values(result.forecasts)]) {
        series.values = series.values.filter((_, index) => index !== 2);
        series.trialIndexes = [0, 1, 3, 4];
        series.statistics = summarize(series.values);
        series.histogram = [];
      }
      const firstAssumption = Object.values(result.assumptions)[0]!;
      if (injected.mode === 'missing') delete firstAssumption.trialIndexes;
      else if (injected.mode === 'length') firstAssumption.trialIndexes = [0, 1];
      else firstAssumption.trialIndexes = [0, 1, 2, 4];
      return {
        status: 'completed' as const,
        modelId: result.modelId,
        trial: result.completedTrials,
        requestedTrials: result.requestedTrials,
        errors: result.calculationErrors,
        seed: result.seed,
        samplingMethod: result.samplingMethod,
        engineVersion: result.engineVersion,
        result,
        failureMessage: null,
        transitionError: null,
      };
    },
  };
});

import App from '../src/App';

afterEach(() => cleanup());

async function openSensitivityChart() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '敏感性' }));
  return { user, chart };
}

describe('ANA-002 敏感性 trialIndexes UI 门禁', () => {
  it.each([
    ['假设映射缺失', 'missing'],
    ['假设映射长度不一致', 'length'],
    ['假设与预测没有共同映射', 'mismatch'],
  ] as const)('%s时 fail-closed，不渲染敏感性图或数据表', async (_label, mode) => {
    injected.mode = mode;
    const { user, chart } = await openSensitivityChart();

    expect(within(chart).getByRole('status')).toHaveTextContent(/敏感性.*全局试验.*(?:缺失|长度|无效|不一致|无法对齐)/);
    expect(within(chart).queryByRole('img', { name: /敏感性.*计算结果/ })).not.toBeInTheDocument();

    await user.click(within(chart).getByRole('button', { name: '敏感性数据' }));
    expect(within(chart).queryByRole('table', { name: '敏感性数据表' })).not.toBeInTheDocument();
    expect(within(chart).getByRole('status')).toHaveTextContent(/敏感性.*全局试验.*(?:缺失|长度|无效|不一致|无法对齐)/);
  });
});
