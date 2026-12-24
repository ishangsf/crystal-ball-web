import { describe, expect, it, vi } from 'vitest';
import { createTaskApiClient } from '../src/platform/client/taskApi';
import { runTwoDimensionalSimulation } from '../src/engine/twoDimensional';

const model = { id: 'm', name: 'm', assumptions: [
  { id: 'u', name: 'u', address: 'A1', distribution: { type: 'uniform' as const, minimum: 1, maximum: 2 } },
  { id: 'v', name: 'v', address: 'A2', distribution: { type: 'uniform' as const, minimum: 3, maximum: 4 } },
], forecasts: [{ id: 'f', name: 'f', address: 'A3' }], evaluate: (a: Record<string, number>) => ({ f: a.u! + a.v! }) };
const result = runTwoDimensionalSimulation(model, { outerTrials: 2, innerTrials: 2, seed: 999, uncertaintyAssumptionIds: ['u'], variabilityAssumptionIds: ['v'] });
const task = {
  id: 't', lineage: { rootTaskId: 't', attempt: 1 }, project: { id: 'p', version: '1' }, model: { id: 'm', version: '1' },
  randomSeed: 999, requestedTrials: 4, completedTrials: 0, errorCount: 0, status: 'queued',
  timestamps: { createdAt: '2026-08-30T00:00:00.000Z', queuedAt: '2026-08-30T00:00:00.000Z', updatedAt: '2026-08-30T00:00:00.000Z' }, metadata: {},
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('二维任务 API client', () => {
  it('不暴露旧计算入口 createTwoDimensionalTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createTwoDimensionalTask');
  });

  it('普通与二维结果读取严格分离，kind 错误时不回退', async () => {
    const envelope = { apiVersion: 'v1', result: { contractVersion: 'v1', taskId: 't', model: task.model, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'two-dimensional-simulation', result } };
    const fetchImpl = vi.fn(async () => json(envelope));
    const client = createTaskApiClient({ fetchImpl });
    await expect(client.getTwoDimensionalResult('t')).resolves.toMatchObject({ computationKind: 'two-dimensional-simulation', result: { resultVersion: '2d-1.0.0' } });
    await expect(client.getResult('t')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
