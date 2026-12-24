import { describe, expect, it, vi } from 'vitest';
import {
createTaskApiClient
} from '../src/platform/client/taskApi';
import type { DecisionTableDefinition } from '../src/engine/decisionTable';

const timestamp = '2026-09-08T00:00:00.000Z';
const model = { id: 'decision-client-model', version: '7' } as const;
const definition: DecisionTableDefinition = {
  id: 'decision-client-definition',
  name: '客户端决策表',
  targetForecastId: 'forecast-profit',
  variables: [{ id: 'decision-x', name: 'X', values: [1, 2] }],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function decisionTableRecord(overrides: Record<string, unknown> = {}) {
  const result = {
    resultVersion: 'decision-table-1.0.0',
    runId: 'decision-client-run',
    modelHash: 'fnv1a64:0123456789abcdef',
    sourceModelId: model.id,
    sourceModelVersion: model.version,
    createdAt: timestamp,
    engineVersion: '0.2.0',
    definition,
    rows: [
      { values: { 'decision-x': 1 }, forecasts: { 'forecast-profit': 10 }, targetValue: 10 },
      { values: { 'decision-x': 2 }, forecasts: { 'forecast-profit': 20 }, targetValue: 20 },
    ],
    totalCombinations: 2,
    ...overrides,
  };
  return {
    contractVersion: 'v1',
    taskId: 'decision-client-task',
    model,
    createdAt: timestamp,
    computationKind: 'decision-table',
    result,
  };
}

function resultResponse(record: unknown) {
  return jsonResponse({ apiVersion: 'v1', result: record });
}

describe('Decision-table task client contract', () => {
  it('不暴露旧计算入口 createDecisionTableTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createDecisionTableTask');
  });

  it('gets a typed decision-table result and keeps the ordinary getter isolated', async () => {
    const fetchImpl = vi.fn(async () => resultResponse(decisionTableRecord()));
    const client = createTaskApiClient({ baseUrl: 'https://tasks.example.test/api/v1', fetchImpl });

    await expect(client.getDecisionTableResult('decision-client-task')).resolves.toMatchObject({
      computationKind: 'decision-table',
      result: { resultVersion: 'decision-table-1.0.0', totalCombinations: 2 },
    });
    const parsed = await client.getDecisionTableResult('decision-client-task');
    expect(parsed.result.rows.map((row) => row.targetValue)).toEqual([10, 20]);
    await expect(client.getResult('decision-client-task')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
    expect(String(fetchImpl.mock.calls[0]![0])).toBe('https://tasks.example.test/api/v1/tasks/decision-client-task/result');
  });

  it('rejects a result of the wrong computation kind', async () => {
    const wrongKind = { ...decisionTableRecord(), computationKind: 'simulation' };
    const fetchImpl = vi.fn(async () => resultResponse(wrongKind));
    const client = createTaskApiClient({ fetchImpl });

    await expect(client.getDecisionTableResult('decision-client-task')).rejects.toMatchObject({ code: 'TASK_RESULT_KIND_MISMATCH' });
  });

  it.each([
    ['wrong result version', { resultVersion: 'decision-table-0.9.0' }],
    ['wrong engine version', { engineVersion: '0.1.0' }],
    ['wrong model hash', { modelHash: 'not-a-hash' }],
    ['wrong combination count', { totalCombinations: 3 }],
    ['missing row', { rows: [{ values: { 'decision-x': 1 }, forecasts: { 'forecast-profit': 10 }, targetValue: 10 }] }],
    ['non-finite target', { rows: [{ values: { 'decision-x': 1 }, forecasts: { 'forecast-profit': Number.NaN }, targetValue: Number.NaN }, decisionTableRecord().result.rows[1]] }],
    ['target mismatch', { rows: [{ values: { 'decision-x': 1 }, forecasts: { 'forecast-profit': 10 }, targetValue: 11 }, decisionTableRecord().result.rows[1]] }],
    ['malformed timestamp', { createdAt: 'not-a-timestamp' }],
  ] as const)('rejects malformed result: %s', async (_label, overrides) => {
    const fetchImpl = vi.fn(async () => resultResponse(decisionTableRecord(overrides)));
    const client = createTaskApiClient({ fetchImpl });
    await expect(client.getDecisionTableResult('decision-client-task')).rejects.toBeTruthy();
  });
});
