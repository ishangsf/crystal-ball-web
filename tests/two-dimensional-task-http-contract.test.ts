import { describe, expect, it } from 'vitest';
import { parseTaskComputationMetadata, validateTaskCreateRequest } from '../src/platform/httpContract';

const computation = {
  apiVersion: 'v1', kind: 'two-dimensional-simulation', outerTrials: 4, innerTrials: 5, seed: 999,
  uncertaintyAssumptionIds: ['u'], variabilityAssumptionIds: ['v'], stopOnError: false,
} as const;

describe('二维任务 HTTP/config discriminator', () => {
  it('仅接受闭合二维配置，且乘积、种子和分组绑定任务', () => {
    expect(parseTaskComputationMetadata(computation, { requestedTrials: 20, randomSeed: 999 })).toEqual(computation);
    for (const invalid of [
      { ...computation, extra: true },
      { ...computation, innerTrials: 6 },
      { ...computation, seed: 998 },
      { ...computation, variabilityAssumptionIds: ['u'] },
    ]) expect(() => parseTaskComputationMetadata(invalid, { requestedTrials: 20, randomSeed: 999 })).toThrow(/字段集合|等于 requestedTrials|randomSeed|不能重叠/);
  });

  it('普通任务保持普通 discriminator，二维请求错误不会静默降级', () => {
    expect(parseTaskComputationMetadata(undefined, { requestedTrials: 20, randomSeed: 999 })).toEqual({ apiVersion: 'v1', kind: 'simulation' });
    const request = validateTaskCreateRequest({
      apiVersion: 'v1', id: 'task-2d-http', project: { id: 'p', version: '1' }, model: { id: 'm', version: '1' },
      requestedTrials: 20, randomSeed: 999, metadata: { computation },
    });
    expect(request).toMatchObject({ ok: true, value: { metadata: { computation: { kind: 'two-dimensional-simulation' } } } });
    expect(validateTaskCreateRequest({
      apiVersion: 'v1', project: { id: 'p', version: '1' }, model: { id: 'm', version: '1' },
      requestedTrials: 20, randomSeed: 999, metadata: { computation: { ...computation, kind: 'simulation' } },
    })).toMatchObject({ ok: false });
  });
});
