import { describe, expect, it, vi } from 'vitest';
import { analyzeTornado } from '../src/engine/tornado';
import { runSimulation } from '../src/engine/simulation';
import { createTaskApiClient } from '../src/platform/client/taskApi';

const model = { id: 'model', version: 'v1' };
const runtime = {
  id: 'model', name: 'model',
  assumptions: [{ id: 'a', name: 'A', address: 'A1', distribution: { type: 'uniform' as const, minimum: 1, maximum: 2 } }],
  forecasts: [{ id: 'f', name: 'F', address: 'A2' }],
  evaluate: (values: Record<string, number>) => ({ f: values.a! * 2 }),
};
const source = runSimulation(runtime, 20, 999);
const tornado = analyzeTornado(source, { targetForecastId: 'f', lowPercentile: 0.1, highPercentile: 0.9 });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('Tornado task API client', () => {
  it('不暴露旧计算入口 createTornadoTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createTornadoTask');
  });

  it('isolates tornado from ordinary, 2D, Bootstrap, and Data Analysis getters', async () => {
    const record = { contractVersion: 'v1', taskId: 't', model, createdAt: '2026-08-30T00:00:00.000Z', computationKind: 'tornado', result: tornado };
    const client = createTaskApiClient({ fetchImpl: vi.fn(async () => json({ apiVersion: 'v1', result: record })) });
    await expect(client.getTornadoResult('t')).resolves.toMatchObject({ computationKind: 'tornado' });
    await expect(client.getResult('t')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    await expect(client.getTwoDimensionalResult('t')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    await expect(client.getBootstrapResult('t')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    await expect(client.getDataAnalysisResult('t')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
  });

  it('fails closed when kind is omitted or mismatched', async () => {
    const base = { contractVersion: 'v1', taskId: 't', model, createdAt: '2026-08-30T00:00:00.000Z', result: tornado };
    for (const computationKind of [undefined, 'simulation']) {
      const client = createTaskApiClient({ fetchImpl: vi.fn(async () => json({ apiVersion: 'v1', result: { ...base, computationKind } })) });
      await expect(client.getTornadoResult('t')).rejects.toMatchObject({ code: 'TASK_RESULT_INVALID' });
    }
  });
});
