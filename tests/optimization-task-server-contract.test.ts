import { describe, expect, it } from 'vitest';
import { parseTaskComputationMetadata } from '../src/platform/httpContract';
import { createTaskApiClient } from '../src/platform/client/taskApi';

const definition = {
  id: 'opt', name: '优化',
  variables: [{ id: 'decision-x', name: 'X', values: [1, 2] }, { id: 'decision-y', name: 'Y', range: { lower: 0, upper: 2, step: 1 } }],
  objective: { forecastId: 'forecast-profit', direction: 'maximize' },
  constraints: [{ forecastId: 'forecast-cost', operator: 'less-than-or-equal', value: 10 }],
} as const;
const metadata = { apiVersion: 'v1', kind: 'optimization', algorithm: 'deterministic-grid', maximumEvaluations: 6, definition } as const;

describe('Optimization task closed HTTP/client contract', () => {
  it('accepts exact recursive definition and binds grid/adaptive work-unit counts', () => {
    expect(parseTaskComputationMetadata(metadata, { requestedTrials: 6, randomSeed: 0 })).toEqual(metadata);
    const adaptive = { ...metadata, algorithm: 'deterministic-adaptive', maximumEvaluations: 19 } as const;
    expect(parseTaskComputationMetadata(adaptive, { requestedTrials: 19, randomSeed: 0 })).toEqual(adaptive);
    expect(() => parseTaskComputationMetadata(metadata, { requestedTrials: 5, randomSeed: 0 })).toThrow(/搜索空间|requestedTrials/);
    expect(() => parseTaskComputationMetadata(adaptive, { requestedTrials: 18, randomSeed: 0 })).toThrow(/maximumEvaluations/);
  });

  it('rejects unknown recursive keys, payload results, invalid budget, and randomness', () => {
    const invalid = [
      { ...metadata, evaluations: [] },
      { ...metadata, best: null },
      { ...metadata, paretoFrontier: [] },
      { ...metadata, definition: { ...definition, extra: true } },
      { ...metadata, definition: { ...definition, variables: [{ ...definition.variables[0], extra: true }, definition.variables[1]] } },
      { ...metadata, definition: { ...definition, objective: { ...definition.objective, extra: true } } },
      { ...metadata, definition: { ...definition, constraints: [{ ...definition.constraints[0], extra: true }] } },
      { ...metadata, maximumEvaluations: 0 },
    ];
    for (const value of invalid) expect(() => parseTaskComputationMetadata(value, { requestedTrials: 6, randomSeed: 0 })).toThrow();
    expect(() => parseTaskComputationMetadata(metadata, { requestedTrials: 6, randomSeed: 1 })).toThrow(/randomSeed/);
  });

  it('不暴露旧计算入口 createOptimizationTask', () => {
    const client = createTaskApiClient();
    expect(client).not.toHaveProperty('createOptimizationTask');
  });

});
