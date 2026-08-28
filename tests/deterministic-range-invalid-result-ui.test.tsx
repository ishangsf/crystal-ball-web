/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const injectedResult = vi.hoisted(() => ({ mode: 'lineage' as 'lineage' | 'trial-index' }));

vi.mock('../src/state/runState', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/state/runState')>();
  const { runSimulation } = await import('../src/engine/simulation');
  const base = runSimulation({
    id: 'gjb-requirement-change',
    name: 'GJB 5000B 需求变更影响评估',
    assumptions: [
      { id: 'gjb-rc-a1', name: '需求变更率', address: 'C5', distribution: { type: 'uniform', minimum: 0, maximum: 1 } },
      { id: 'gjb-rc-a2', name: '单项变更工作量', address: 'C6', distribution: { type: 'uniform', minimum: 0, maximum: 1 } },
    ],
    forecasts: [
      { id: 'gjb-rc-f1', name: '变更返工工作量', address: 'C10' },
      { id: 'gjb-rc-f2', name: '变更进度影响', address: 'C11' },
    ],
      evaluate: (sampled) => ({ 'gjb-rc-f1': sampled['gjb-rc-a1'], 'gjb-rc-f2': sampled['gjb-rc-a2'] }),
  }, 6, 20260821);

  return {
    ...actual,
    // App resets run state when the model is opened. Keep the injected result
    // stable so this test can exercise the read-only result gates themselves.
    runStateReducer: (state: ReturnType<typeof actual.createRunState>) => state,
    createRunState: () => {
      const result = structuredClone(base);
      if (injectedResult.mode === 'lineage') result.runId = undefined;
      else result.forecasts['gjb-rc-f1'].trialIndexes = [0, 1, 1, 3, 4, 5];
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

afterEach(() => {
  cleanup();
});

async function openInjectedChart() {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole('button', { name: '打开模型' }));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  return screen.getByRole('dialog', { name: '图表' });
}

function expectNoRangeOutput(chart: HTMLElement) {
  expect(within(chart).queryByRole('region', { name: '确定性范围' })).not.toBeInTheDocument();
  expect(within(chart).queryByText(/闭区间确定性/)).not.toBeInTheDocument();
  expect(chart.querySelector('.certainty-range-marker')).toBeNull();
  expect(chart.querySelector('.certainty-range-band')).toBeNull();
  expect(chart.querySelector('.certainty-range-boundary')).toBeNull();
  expect(chart.querySelector('svg.result-chart')).toBeNull();
}

describe('确定性范围异常结果 UI 门禁', () => {
  it('谱系不完整时不显示控件、概率或 SVG 标记', async () => {
    injectedResult.mode = 'lineage';
    const chart = await openInjectedChart();

    expect(within(chart).getByText('结果谱系不完整')).toBeInTheDocument();
    expectNoRangeOutput(chart);
  });

  it('trialIndexes 重复时不显示控件、概率或 SVG 标记', async () => {
    injectedResult.mode = 'trial-index';
    const chart = await openInjectedChart();

    expect(within(chart).getAllByText(/全局试验映射无效/).length).toBeGreaterThan(0);
    expectNoRangeOutput(chart);
  });
});
