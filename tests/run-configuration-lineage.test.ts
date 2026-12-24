/** @vitest-environment jsdom */

import './setup';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import App from '../src/App';
import { hasCompleteSimulationLineage } from '../src/engine/lineage';
import { runSimulation } from '../src/engine/simulation';
import type { RuntimeModel, SimulationResult } from '../src/engine/types';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument, type OpenModelDocument } from '../src/model/openModel';
import {
InMemorySimulationResultStore,
InMemoryTaskQueue,
InMemoryTaskRepository,
OpenModelTaskExecutor,
TaskApplicationService,
TaskWorkerApplicationService,
VersionApplicationService,
createInMemoryPlatformPersistence,
type JsonObject,
type TaskServicePrincipal,
} from './fixtures/legacy';
import { workbooks } from '../src/fixtures';

afterEach(() => {
  cleanup();
});

const lineageModel: RuntimeModel = {
  id: 'run-configuration-lineage-model',
  name: '运行配置谱系回归模型',
  assumptions: [{
    id: 'input',
    name: '输入',
    address: 'A1',
    distribution: { type: 'normal', mean: 10, standardDeviation: 2 },
  }],
  forecasts: [{ id: 'output', name: '输出', address: 'B1', unit: '单位' }],
  evaluate: (sampled) => ({ output: sampled.input * 3 + 4 }),
};

const designer: TaskServicePrincipal = { id: 'lineage-designer', roles: ['model_designer'] };
const analyst: TaskServicePrincipal = { id: 'lineage-analyst', roles: ['analyst'] };
const workerPrincipal: TaskServicePrincipal = { id: 'lineage-worker', roles: ['system_administrator'] };

function expectResultConfigurationToMatchResult(result: SimulationResult, useSameRandomNumbers: boolean) {
  expect(result.runConfiguration).toEqual({
    requestedTrials: result.requestedTrials,
    seed: result.seed,
    samplingMethod: result.samplingMethod,
    useSameRandomNumbers,
    percentileDirection: result.percentileDirection,
  });
  expect(result.completedTrials).toBe(result.requestedTrials);
  expect(result.calculationErrors).toBe(0);
  expect(result.assumptions.input.values).toHaveLength(result.completedTrials);
  expect(result.forecasts.output.values).toHaveLength(result.completedTrials);
  result.forecasts.output.values.forEach((value, index) => {
    expect(value).toBeCloseTo(result.assumptions.input.values[index] * 3 + 4, 12);
  });
}

function createDocument(): OpenModelDocument {
  const workbook = workbooks[0];
  const runtime = buildRuntimeModel(workbook, workbook.cells);
  return createOpenModelDocument(workbook, {
    sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])),
    objects: workbook.objects,
    assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])),
  }, new Date('2026-08-14T00:00:00.000Z'));
}

async function createTaskFixture() {
  const persistence = createInMemoryPlatformPersistence();
  const versions = new VersionApplicationService(persistence.projects, persistence.models);
  await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","lineage-designer","lineage-analyst","lineage-worker"] },
    entity: { id: 'lineage-project', version: '1' },
    data: { name: '运行配置谱系项目' },
  });
  await versions.createModelVersion(designer, {
    entity: { id: 'lineage-model', version: '1' },
    project: { id: 'lineage-project', version: '1' },
    data: JSON.parse(JSON.stringify(createDocument())) as JsonObject,
  });
  const queue = new InMemoryTaskQueue();
  const repository = new InMemoryTaskRepository();
  const tasks = new TaskApplicationService(repository, queue, versions);
  const results = new InMemorySimulationResultStore();
  const executor = new OpenModelTaskExecutor(versions, workerPrincipal, { batchSize: 2, heartbeatEveryTrials: 2 });
  const worker = new TaskWorkerApplicationService(tasks, queue, executor, {
    principal: workerPrincipal,
    resultStore: results,
    leaseDurationMs: 30_000,
  });
  return { tasks, worker, results };
}

describe('运行配置与结果谱系', () => {
  it.each([true, false])('sameSequence=%s 时 runConfiguration 与真实结果字段保持一致', (useSameRandomNumbers) => {
    const result = runSimulation(
      lineageModel,
      11,
      20260814,
      'latin-hypercube',
      undefined,
      'above',
      useSameRandomNumbers,
    );

    expectResultConfigurationToMatchResult(result, useSameRandomNumbers);
    expect(result.runConfiguration?.samplingMethod).toBe('latin-hypercube');
    expect(result.runConfiguration?.percentileDirection).toBe('above');
    expect(hasCompleteSimulationLineage(result)).toBe(true);
  });

  it('runConfiguration 与结果字段不一致时拒绝完整谱系', () => {
    const result = runSimulation(lineageModel, 9, 20260814, 'monte-carlo', undefined, 'below', true);
    const inconsistentResults: SimulationResult[] = [
      { ...result, requestedTrials: result.requestedTrials + 1 },
      { ...result, seed: result.seed + 1 },
      { ...result, samplingMethod: 'latin-hypercube' },
      { ...result, percentileDirection: 'above' },
    ];

    expect(hasCompleteSimulationLineage(result)).toBe(true);
    inconsistentResults.forEach((inconsistent) => {
      expect(hasCompleteSimulationLineage(inconsistent)).toBe(false);
    });
  });
});

describe('服务端 sampling.percentileDirection 合同', () => {
  it.each(['below', 'above'] as const)('接受 metadata.sampling.percentileDirection=%s 并持久化到真实结果', async (percentileDirection) => {
    const fixture = await createTaskFixture();
    const task = await fixture.tasks.create(analyst, {
      id: `lineage-percentile-${percentileDirection}`,
      project: { id: 'lineage-project', version: '1' },
      model: { id: 'lineage-model', version: '1' },
      randomSeed: 20260814,
      requestedTrials: 5,
      metadata: { sampling: { percentileDirection } },
    });

    const execution = await fixture.worker.runOnce(workerPrincipal.id);
    const stored = await fixture.results.get(task.id);

    expect(execution).toMatchObject({ status: 'completed', task: { id: task.id, status: 'succeeded' } });
    expect(stored).toBeDefined();
    expect(stored?.result).toMatchObject({
      percentileDirection,
      requestedTrials: task.requestedTrials,
      completedTrials: task.requestedTrials,
      seed: task.randomSeed,
      runConfiguration: {
        requestedTrials: task.requestedTrials,
        seed: task.randomSeed,
        samplingMethod: 'monte-carlo',
        useSameRandomNumbers: true,
        percentileDirection,
      },
    });
    expect(hasCompleteSimulationLineage(stored!.result)).toBe(true);
  });

  it('拒绝非法 metadata.sampling.percentileDirection，且不持久化伪造结果', async () => {
    const fixture = await createTaskFixture();
    const task = await fixture.tasks.create(analyst, {
      id: 'lineage-percentile-invalid',
      project: { id: 'lineage-project', version: '1' },
      model: { id: 'lineage-model', version: '1' },
      randomSeed: 20260814,
      requestedTrials: 5,
      metadata: { sampling: { percentileDirection: 'sideways' } },
    });

    const execution = await fixture.worker.runOnce(workerPrincipal.id);

    expect(execution).toMatchObject({
      status: 'failed',
      task: {
        id: task.id,
        status: 'failed',
        error: {
          code: 'INVALID_TASK_INPUT',
          retryable: false,
          message: 'sampling.percentileDirection 仅支持 below 或 above。',
        },
      },
    });
    await expect(fixture.results.get(task.id)).resolves.toBeUndefined();
  });
});

describe('GFX-005 浏览器结果图谱系', () => {
  it('真实 SVG 暴露当前结果的配置、版本、种子、试验数和错误数', async () => {
    const user = userEvent.setup();
    render(createElement(App));
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /运行偏好/ }));

    const preferences = screen.getByRole('dialog', { name: '运行偏好' });
    const trials = within(preferences).getByRole('spinbutton', { name: '最大试验次数' });
    await user.clear(trials);
    await user.type(trials, '2');
    await user.click(within(preferences).getByRole('tab', { name: '抽样' }));
    await user.click(within(preferences).getByRole('checkbox', { name: '使用相同随机数序列' }));
    await user.click(within(preferences).getByRole('tab', { name: /统计/ }));
    await user.selectOptions(within(preferences).getByRole('combobox', { name: '方向' }), 'Below a value');
    await user.click(within(preferences).getByRole('button', { name: '应用' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));

    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));

    const chart = screen.getByRole('dialog', { name: '图表' });
    const svg = within(chart).getByRole('img', { name: /频率计算结果/ });
    const lineage = within(chart).getByRole('region', { name: '运行结果谱系' });

    const requiredAttributes = [
      'data-run-id',
      'data-model-hash',
      'data-result-version',
      'data-created-at',
      'data-engine-version',
      'data-seed',
      'data-requested-trials',
      'data-completed-trials',
      'data-sampling-method',
      'data-percentile-direction',
      'data-same-random-numbers',
      'data-calculation-errors',
    ];
    requiredAttributes.forEach((attribute) => {
      expect(svg.getAttribute(attribute), attribute).not.toBeNull();
    });

    expect(svg).toHaveAttribute('data-run-id', lineage.getAttribute('data-run-id') as string);
    expect(svg).toHaveAttribute('data-model-hash', lineage.getAttribute('data-model-hash') as string);
    expect(svg).toHaveAttribute('data-result-version', lineage.getAttribute('data-result-version') as string);
    expect(svg).toHaveAttribute('data-created-at', lineage.getAttribute('data-created-at') as string);
    expect(svg).toHaveAttribute('data-requested-trials', '2');
    expect(svg).toHaveAttribute('data-completed-trials', '2');
    expect(svg).toHaveAttribute('data-sampling-method', 'monte-carlo');
    expect(svg).toHaveAttribute('data-percentile-direction', 'below');
    expect(svg).toHaveAttribute('data-same-random-numbers', 'false');
    expect(svg).toHaveAttribute('data-calculation-errors', '0');
    expect(svg).toHaveAttribute('data-run-id', expect.stringMatching(/^run-[0-9a-f]{16}-[0-9a-z]{4}$/));
    expect(svg).toHaveAttribute('data-model-hash', expect.stringMatching(/^fnv1a64:[0-9a-f]{16}$/));
    expect(svg).toHaveAttribute('data-result-version', '1.1.0');
    expect(Number(svg.getAttribute('data-seed'))).toBeGreaterThan(0);
    expect(Number(svg.getAttribute('data-engine-version')?.replaceAll('.', ''))).toBeGreaterThan(0);
  });
});
