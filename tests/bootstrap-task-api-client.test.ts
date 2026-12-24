import { describe, expect, it, vi } from 'vitest';
import { createTaskApiClient } from '../src/platform/client/taskApi';
import { runBootstrap } from '../src/engine/bootstrap';
import { runSimulation } from '../src/engine/simulation';

const runtime = { id: 'm', name: 'm', assumptions: [{ id: 'a', name: 'a', address: 'A1', distribution: { type: 'uniform' as const, minimum: 1, maximum: 2 } }], forecasts: [{ id: 'f', name: 'f', address: 'A2' }], evaluate: (a: Record<string, number>) => ({ f: a.a! * 2 }) };
const source = runSimulation(runtime, 4, 999);
const bootstrap = runBootstrap(source, { sourceKind: 'forecast', sourceSeriesId: 'f', seed: 7, resamples: 4, sampleSize: 4, statistic: 'mean' });
const model = { id: 'm', version: '1' };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('Bootstrap task API client', () => {
  it('不暴露旧计算入口 createBootstrapTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createBootstrapTask');
  });

  it('ordinary/2D/bootstrap getters are isolated, including omitted-kind bootstrap', async () => {
    const record = { contractVersion: 'v1', taskId: 'b', model, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'bootstrap', result: bootstrap };
    const client = createTaskApiClient({ fetchImpl: vi.fn(async () => json({ apiVersion: 'v1', result: record })) });
    await expect(client.getBootstrapResult('b')).resolves.toMatchObject({ computationKind: 'bootstrap' });
    await expect(client.getResult('b')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    await expect(client.getTwoDimensionalResult('b')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    const omitted = createTaskApiClient({ fetchImpl: vi.fn(async () => json({ apiVersion: 'v1', result: { ...record, computationKind: undefined } })) });
    await expect(omitted.getBootstrapResult('b')).rejects.toMatchObject({ code: 'TASK_RESULT_INVALID' });
  });
});
