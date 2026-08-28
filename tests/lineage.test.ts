/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import App from '../src/App';
import {
  advanceSimulation,
  createSimulationRun,
  runSimulation,
  snapshotSimulation,
} from '../src/engine/simulation';
import {
  hashRuntimeModel,
  SIMULATION_RESULT_VERSION,
} from '../src/engine/lineage';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';
import {
  bindRunResult,
  createRunState,
  resetRunState,
  runStateReducer,
} from '../src/state/runState';

afterEach(() => {
  cleanup();
});

const model: RuntimeModel = {
  id: 'lineage-model',
  name: '谱系回归模型',
  assumptions: [{
    id: 'input',
    name: '输入',
    address: 'A1',
    distribution: { type: 'normal', mean: 10, standardDeviation: 2 },
  }],
  forecasts: [{ id: 'output', name: '输出', address: 'B1', unit: '单位' }],
  evaluate: (sampled) => ({ output: sampled.input * 2 }),
};

function legacyResult(result: SimulationResult): SimulationResult {
  const legacy = { ...result };
  delete legacy.resultVersion;
  delete legacy.runId;
  delete legacy.modelHash;
  delete legacy.createdAt;
  return legacy;
}

describe('仿真结果谱系', () => {
  it('相同模型、配置和种子生成相同模型哈希，但每次真实运行都有唯一 runId', () => {
    const first = runSimulation(model, 24, 999, 'monte-carlo');
    const second = runSimulation({ ...model, assumptions: model.assumptions.map((item) => ({ ...item, distribution: { ...item.distribution } })) }, 24, 999, 'monte-carlo');
    const changedConfig = runSimulation({
      ...model,
      assumptions: [{ ...model.assumptions[0], distribution: { type: 'normal', mean: 11, standardDeviation: 2 } }],
    }, 24, 999, 'monte-carlo');

    expect(first.modelHash).toBe(hashRuntimeModel(model));
    expect(second.modelHash).toBe(first.modelHash);
    expect(changedConfig.modelHash).not.toBe(first.modelHash);
    expect(first.runId).toEqual(expect.stringMatching(/^run-[0-9a-f]+-[0-9a-z]{4}$/));
    expect(second.runId).toEqual(expect.stringMatching(/^run-[0-9a-f]+-[0-9a-z]{4}$/));
    expect(first.runId).not.toBe(second.runId);
    expect(new Set([first.runId, second.runId, changedConfig.runId]).size).toBe(3);
    expect(first.assumptions.input.values).toEqual(second.assumptions.input.values);
    expect(first.forecasts.output.values).toEqual(second.forecasts.output.values);
  });

  it('snapshotSimulation 在部分和完成运行中都保留不可变的结果版本、runId、模型哈希和创建时间', () => {
    const run = createSimulationRun(model, 8, 20260812, 'latin-hypercube');
    const initial = snapshotSimulation(run);
    advanceSimulation(run, 8);
    const completed = snapshotSimulation(run);

    expect(initial).toMatchObject({
      resultVersion: SIMULATION_RESULT_VERSION,
      runId: run.runId,
      modelHash: run.modelHash,
      createdAt: run.createdAt,
      modelId: model.id,
      requestedTrials: 8,
      completedTrials: 0,
      samplingMethod: 'latin-hypercube',
    });
    expect(completed).toMatchObject({
      resultVersion: SIMULATION_RESULT_VERSION,
      runId: initial.runId,
      modelHash: initial.modelHash,
      createdAt: initial.createdAt,
      completedTrials: 8,
    });
    expect(Date.parse(initial.createdAt ?? '')).not.toBeNaN();
    expect(completed.runId).toBe(initial.runId);
    expect(completed.modelHash).toBe(initial.modelHash);
    expect(completed.createdAt).toBe(initial.createdAt);
  });

  it('真实图表只暴露当前结果的谱系元数据', async () => {
    const user = userEvent.setup();
    render(createElement(App));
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

    const chart = screen.getByRole('dialog', { name: '图表' });
    const lineage = within(chart).getByRole('region', { name: '运行结果谱系' });
    const image = within(chart).getByRole('img', { name: /预测 频率计算结果/ });
    const runId = lineage.getAttribute('data-run-id');
    const modelHash = lineage.getAttribute('data-model-hash');
    const resultVersion = lineage.getAttribute('data-result-version');

    expect(runId).toMatch(/^run-[0-9a-f]+-[0-9a-z]{4}$/);
    expect(modelHash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(resultVersion).toBe(SIMULATION_RESULT_VERSION);
    expect(lineage).not.toHaveTextContent('未提供谱系');
    expect(image).toHaveAttribute('data-run-id', runId);
    expect(image).toHaveAttribute('data-model-hash', modelHash);
    expect(image).toHaveAttribute('data-result-version', resultVersion);
    expect(image).toHaveAttribute('data-completed-trials', '2');
  });
});

describe('谱系缺失、失败和重置边界', () => {
  it('旧结果缺少谱系字段时不会被当前仿真快照重新产生', () => {
    const current = runSimulation(model, 4, 7);
    const legacy = legacyResult(current);

    expect(current.resultVersion).toBe(SIMULATION_RESULT_VERSION);
    expect(current.runId).toBeTruthy();
    expect(current.modelHash).toBeTruthy();
    expect(current.createdAt).toBeTruthy();
    expect(legacy.resultVersion).toBeUndefined();
    expect(legacy.runId).toBeUndefined();
    expect(legacy.modelHash).toBeUndefined();
    expect(legacy.createdAt).toBeUndefined();
  });

  it('结果模型不匹配、失败无结果和重置均不会伪装成成功结果', () => {
    const result = runSimulation(model, 4, 7);
    const running = runStateReducer(createRunState(), {
      type: 'start',
      modelId: model.id,
      requestedTrials: result.requestedTrials,
      seed: result.seed,
      samplingMethod: result.samplingMethod,
      engineVersion: result.engineVersion,
    });

    const mismatch = bindRunResult(running, { ...result, modelId: 'different-model' });
    expect(mismatch.status).toBe('running');
    expect(mismatch.result).toBeNull();
    expect(mismatch.transitionError).toBe('计算结果与当前模型不匹配。');

    const failed = runStateReducer(running, { type: 'fail', message: '预测计算失败。' });
    expect(failed.status).toBe('failed');
    expect(failed.result).toBeNull();
    expect(failed.failureMessage).toBe('预测计算失败。');

    const reset = resetRunState({ modelId: model.id, definitions: ['input', 'output'] });
    expect(reset.runState.status).toBe('idle');
    expect(reset.runState.result).toBeNull();
    expect(reset.definitions).toEqual({ modelId: model.id, definitions: ['input', 'output'] });
  });
});
