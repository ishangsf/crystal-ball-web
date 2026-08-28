import { describe, expect, it } from 'vitest';

import {
  InMemoryTaskRepository,
  PLATFORM_HTTP_API_VERSION,
  PlatformDomainError,
  cloneSerializable,
  createApiErrorEnvelope,
  createTaskProgressEvent,
  createTaskQueryResponse,
  hasPermission,
  permissionsForRoles,
  toApiErrorEnvelope,
  toTaskCancellationInput,
  toTaskCreateInput,
  toTaskRetryCommand,
  type AuditActor,
  type PlatformRole,
  validateTaskCancelRequest,
  validateTaskCreateRequest,
  validateTaskRetryRequest,
} from '../src/platform';

import { sampleLatinHypercube as sampleLhs } from '../src/engine/sampling';
import type { RuntimeAssumption } from '../src/engine/types';

const actor: AuditActor = {
  id: 'alice',
  displayName: 'Alice',
  roles: ['model_designer'],
};

const baseTaskInput = {
  id: 'task-root',
  project: { id: 'project-1', version: '2026.08' },
  model: { id: 'model-1', version: '1.2.0' },
  randomSeed: 20260811,
  requestedTrials: 5,
  metadata: {
    source: 'platform-regression',
    nested: { enabled: true, tags: ['a', 'b'] },
  },
};

function createRepository() {
  let auditSequence = 0;
  return new InMemoryTaskRepository({
    clock: () => '2026-08-11T00:00:00.000Z',
    idGenerator: (kind) => `${kind}-${++auditSequence}`,
  });
}

describe('平台任务生命周期与状态合同', () => {
  it('只允许合同声明的状态迁移，并要求完成全部试验后成功', async () => {
    const repository = createRepository();
    const queued = await repository.create({ ...baseTaskInput, actor });

    expect(queued.status).toBe('queued');
    expect(queued.completedTrials).toBe(0);
    await expect(repository.transition(queued.id, { toStatus: 'succeeded', actor }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_TRANSITION' });

    const running = await repository.transition(queued.id, { toStatus: 'running', actor });
    expect(running.status).toBe('running');
    expect(running.timestamps.startedAt).toBe('2026-08-11T00:00:00.000Z');

    const paused = await repository.transition(queued.id, { toStatus: 'paused', actor });
    expect(paused.status).toBe('paused');
    const resumed = await repository.transition(queued.id, { toStatus: 'running', actor });
    expect(resumed.status).toBe('running');

    await expect(repository.recordProgress(queued.id, { completedTrials: 6, errorCount: 0, actor }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_PROGRESS' });
    await expect(repository.recordProgress(queued.id, { completedTrials: 2, errorCount: 3, actor }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_PROGRESS' });

    const progress = await repository.recordProgress(queued.id, { completedTrials: 5, errorCount: 0, actor });
    expect(progress.completedTrials).toBe(5);
    const succeeded = await repository.transition(queued.id, { toStatus: 'succeeded', actor });
    expect(succeeded.status).toBe('succeeded');
    expect(succeeded.timestamps.finishedAt).toBe('2026-08-11T00:00:00.000Z');

    await expect(repository.transition(queued.id, { toStatus: 'running', actor }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_TRANSITION' });
  });

  it('取消迁移写入原因、终结时间和 task.cancelled 审计事件', async () => {
    const repository = createRepository();
    const task = await repository.create({ ...baseTaskInput, id: 'task-cancel', actor });

    await expect(repository.transition(task.id, { toStatus: 'cancelled', actor }))
      .rejects.toMatchObject({ code: 'INVALID_TASK_TRANSITION' });

    const cancelled = await repository.cancel(task.id, {
      reason: '用户停止计算',
      requestedBy: 'alice',
      details: { source: 'toolbar', retryable: false },
      actor,
    });

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancellation).toMatchObject({
      code: 'CANCELLED',
      reason: '用户停止计算',
      requestedBy: 'alice',
      details: { source: 'toolbar', retryable: false },
    });
    expect(cancelled.timestamps.cancelledAt).toBe(cancelled.timestamps.finishedAt);
    const events = await repository.listAuditEvents({ taskId: task.id });
    expect(events.map((event) => event.action)).toEqual(['task.created', 'task.cancelled']);
    expect(events[1]).toMatchObject({
      actor: { id: 'alice' },
      previousStatus: 'queued',
      status: 'cancelled',
      data: { cancellation: { reason: '用户停止计算' } },
    });
  });
});

describe('重试审计链与不可变读取', () => {
  it('重试保留项目/模型版本，链接父任务，并追加完整审计链', async () => {
    const repository = createRepository();
    const source = await repository.create({ ...baseTaskInput, actor });
    await repository.transition(source.id, { toStatus: 'running', actor });
    await repository.recordProgress(source.id, { completedTrials: source.requestedTrials, errorCount: 0, actor });
    const succeeded = await repository.transition(source.id, { toStatus: 'succeeded', actor });

    const retry = await repository.retry(source.id, {
      id: 'task-retry',
      randomSeed: 7,
      requestedTrials: 3,
      metadata: { retryReason: 'transient worker failure' },
      actor,
    });

    expect(retry).toMatchObject({
      id: 'task-retry',
      status: 'queued',
      randomSeed: 7,
      requestedTrials: 3,
      lineage: { rootTaskId: source.id, parentTaskId: source.id, attempt: 2 },
      project: source.project,
      model: source.model,
      metadata: { retryReason: 'transient worker failure' },
    });
    expect(succeeded.status).toBe('succeeded');
    await expect(repository.retry(retry.id, { actor })).rejects.toMatchObject({ code: 'RETRY_NOT_ALLOWED' });

    const trail = await repository.getAuditTrail(retry.id);
    expect(trail.map((event) => event.action)).toEqual([
      'task.created',
      'task.status-changed',
      'task.progress-recorded',
      'task.status-changed',
      'task.retry-created',
      'task.created',
    ]);
    expect(trail.at(-2)).toMatchObject({
      taskId: source.id,
      rootTaskId: source.id,
      action: 'task.retry-created',
      status: 'succeeded',
      data: { retryTaskId: retry.id },
    });
    expect(trail.at(-1)).toMatchObject({
      taskId: retry.id,
      rootTaskId: source.id,
      attempt: 2,
      data: { retryOfTaskId: source.id },
    });
  });

  it('任务和审计读取均为深拷贝，不能通过返回值篡改存储', async () => {
    const repository = createRepository();
    const created = await repository.create({ ...baseTaskInput, actor });
    const loaded = await repository.get(created.id);
    expect(loaded).toBeDefined();
    (loaded!.metadata!.nested as { enabled: boolean }).enabled = false;
    (loaded!.project as { version: string }).version = 'mutated';

    const reread = await repository.get(created.id);
    expect(reread?.metadata).toEqual(baseTaskInput.metadata);
    expect(reread?.project.version).toBe(baseTaskInput.project.version);

    const events = await repository.listAuditEvents({ taskId: created.id });
    events[0].actor!.id = 'mutated';
    const rereadEvents = await repository.listAuditEvents({ taskId: created.id });
    expect(rereadEvents[0].actor?.id).toBe(actor.id);
  });
});

describe('RBAC 权限合同', () => {
  it('按角色返回稳定去重权限，并隔离控制、写入和审计权限', () => {
    expect(permissionsForRoles(['model_designer'])).toEqual([
      'project:read',
      'project:write',
      'model:read',
      'model:write',
      'task:create',
      'task:read',
      'task:control',
    ]);
    expect(permissionsForRoles(['analyst', 'auditor', 'analyst'])).toEqual([
      'project:read',
      'model:read',
      'task:create',
      'task:read',
      'task:control',
      'audit:read',
    ]);

    expect(hasPermission({ roles: ['analyst'] }, 'task:control')).toBe(true);
    expect(hasPermission({ roles: ['analyst'] }, 'model:write')).toBe(false);
    expect(hasPermission({ roles: ['auditor'] }, 'audit:read')).toBe(true);
    expect(hasPermission({ roles: ['auditor'] }, 'task:control')).toBe(false);
    expect(hasPermission({ roles: ['system_administrator'] }, 'platform:admin')).toBe(true);
    expect(hasPermission({ roles: ['unknown' as PlatformRole] }, 'task:read')).toBe(false);
  });
});

describe('平台序列化边界', () => {
  it('cloneSerializable 返回独立 JSON 深拷贝并拒绝非 JSON 值', () => {
    const original = { nested: { values: [1, { enabled: true }] }, empty: null };
    const copy = cloneSerializable(original);
    copy.nested.values[1].enabled = false;
    expect(original.nested.values[1].enabled).toBe(true);

    expect(() => cloneSerializable(new Date('2026-08-11T00:00:00.000Z'))).toThrow(PlatformDomainError);
    expect(() => cloneSerializable(Number.NaN)).toThrow(PlatformDomainError);
    expect(() => cloneSerializable(undefined)).toThrow(PlatformDomainError);
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(() => cloneSerializable(circular)).toThrow(PlatformDomainError);
  });
});

describe('拉丁超立方抽样回归', () => {
  const assumptions: RuntimeAssumption[] = [
    {
      id: 'uniform',
      name: '均匀边界',
      address: 'A1',
      distribution: { type: 'uniform', minimum: 0, maximum: 1 },
    },
    {
      id: 'discrete',
      name: '离散边界',
      address: 'A2',
      distribution: { type: 'discrete-uniform', minimum: 2, maximum: 8, step: 2 },
    },
    {
      id: 'always-no',
      name: '否边界',
      address: 'A3',
      distribution: { type: 'yes-no', probability: 0 },
    },
    {
      id: 'always-yes',
      name: '是边界',
      address: 'A4',
      distribution: { type: 'yes-no', probability: 1 },
    },
  ];

  it('同一固定种子可复现，且每个连续分层恰好出现一次', () => {
    const first = sampleLhs(assumptions, 32, 20260811);
    const second = sampleLhs(assumptions, 32, 20260811);
    expect(first).toEqual(second);
    expect(first.uniform).toHaveLength(32);

    const stratumCounts = first.uniform.reduce<Record<number, number>>((counts, value) => {
      const stratum = Math.min(31, Math.floor(value * 32));
      counts[stratum] = (counts[stratum] ?? 0) + 1;
      return counts;
    }, {});
    expect(Object.keys(stratumCounts).map(Number).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 32 }, (_, index) => index),
    );
    expect(Object.values(stratumCounts).every((count) => count === 1)).toBe(true);
  });

  it('支持最小试验次数、边界分布参数并拒绝无效参数', () => {
    expect(sampleLhs(assumptions, 0, 1).uniform).toHaveLength(1);
    expect(sampleLhs(assumptions, -3, 1).uniform).toHaveLength(1);
    expect(sampleLhs(assumptions, 2.9, 1).uniform).toHaveLength(2);

    const result = sampleLhs(assumptions, 24, 42);
    expect(result.uniform.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(result.discrete.every((value) => [2, 4, 6, 8].includes(value))).toBe(true);
    expect(result['always-no'].every((value) => value === 0)).toBe(true);
    expect(result['always-yes'].every((value) => value === 1)).toBe(true);

    expect(() => sampleLhs([{
      ...assumptions[0],
      distribution: { type: 'uniform', minimum: 1, maximum: 1 },
    }], 4, 1)).toThrow('均匀分布的最小值必须小于最大值。');
  });
});

describe('HTTP DTO 合同', () => {
  it('接受 v1 创建请求并去除传输版本字段', () => {
    const request = validateTaskCreateRequest({
      apiVersion: PLATFORM_HTTP_API_VERSION,
      id: 'http-task',
      project: { id: 'project-http', version: '2026.08' },
      model: { id: 'model-http', version: '1.2.0' },
      randomSeed: 17,
      requestedTrials: 12,
      metadata: { nested: { source: 'http' } },
    });

    expect(request.ok).toBe(true);
    if (!request.ok) return;
    expect(request.value).toMatchObject({ apiVersion: 'v1', id: 'http-task', requestedTrials: 12 });
    expect(toTaskCreateInput(request.value)).toEqual({
      id: 'http-task',
      project: { id: 'project-http', version: '2026.08' },
      model: { id: 'model-http', version: '1.2.0' },
      randomSeed: 17,
      requestedTrials: 12,
      metadata: { nested: { source: 'http' } },
    });
  });

  it('为创建请求报告缺失字段和不支持的 API 版本', () => {
    const result = validateTaskCreateRequest({
      apiVersion: 'v9',
      project: { id: 'project-http', version: '2026.08' },
      model: { id: 'model-http', version: '1.2.0' },
      randomSeed: 17,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({
      apiVersion: 'v1',
      error: { code: 'REQUEST_VALIDATION_FAILED', chineseCode: '请求字段校验失败' },
    });
    expect(result.error.error.fieldErrors).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'apiVersion', code: '版本不支持' }),
      expect.objectContaining({ field: 'requestedTrials', code: '字段必填' }),
    ]));
  });

  it('校验取消和重试请求，并转换为领域输入', () => {
    const cancel = validateTaskCancelRequest({
      apiVersion: 'v1',
      code: 'USER_STOP',
      reason: '用户停止计算',
      details: { source: 'toolbar' },
    });
    expect(cancel.ok).toBe(true);
    if (!cancel.ok) return;
    expect(toTaskCancellationInput(cancel.value)).toEqual({
      code: 'USER_STOP',
      reason: '用户停止计算',
      details: { source: 'toolbar' },
    });

    const retry = validateTaskRetryRequest({
      apiVersion: 'v1',
      id: 'retry-http',
      randomSeed: 99,
      requestedTrials: 4,
      metadata: { retryReason: 'worker timeout' },
    });
    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(toTaskRetryCommand(retry.value)).toEqual({
      id: 'retry-http',
      randomSeed: 99,
      requestedTrials: 4,
      metadata: { retryReason: 'worker timeout' },
    });
  });

  it('错误信封提供稳定 code 与中文 code，且不泄露未知异常文本', () => {
    expect(toApiErrorEnvelope(new PlatformDomainError('TASK_NOT_FOUND', '任务“missing”不存在。'))).toEqual({
      apiVersion: 'v1',
      error: {
        code: 'TASK_NOT_FOUND',
        chineseCode: '任务不存在',
        message: '任务“missing”不存在。',
      },
    });
    expect(createApiErrorEnvelope('UNSUPPORTED_API_VERSION').error).toMatchObject({
      code: 'UNSUPPORTED_API_VERSION',
      chineseCode: 'API版本不支持',
    });
    expect(toApiErrorEnvelope(new Error('internal-secret'))).toEqual({
      apiVersion: 'v1',
      error: {
        code: 'INTERNAL_CONTRACT_ERROR',
        chineseCode: '平台合同错误',
        message: '平台合同处理失败。',
      },
    });
  });

  it('拒绝 taskId 不匹配的进度事件，并生成匹配任务的进度 DTO', async () => {
    const repository = createRepository();
    const task = await repository.create({ ...baseTaskInput, id: 'http-progress', actor });
    const event = {
      id: 'audit-progress',
      occurredAt: '2026-08-11T00:00:00.000Z',
      action: 'task.progress-recorded' as const,
      taskId: task.id,
      rootTaskId: task.lineage.rootTaskId,
      attempt: task.lineage.attempt,
      status: task.status,
    };

    const mismatched = createTaskProgressEvent(task, { ...event, taskId: 'other-task' });
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) {
      expect(mismatched.error.error).toMatchObject({
        code: 'INVALID_PROGRESS_EVENT',
        chineseCode: '任务进度事件无效',
      });
      expect(mismatched.error.error.fieldErrors).toEqual(expect.arrayContaining([
        expect.objectContaining({ field: 'auditEvent.taskId', code: '字段格式错误' }),
      ]));
    }

    const matching = createTaskProgressEvent(task, event);
    expect(matching.ok).toBe(true);
    if (!matching.ok) return;
    expect(matching.value).toMatchObject({
      apiVersion: 'v1',
      eventType: 'task.progress',
      eventId: 'audit-progress',
      task: { id: task.id, requestedTrials: task.requestedTrials, status: task.status },
    });
  });

  it('查询 DTO 深拷贝任务和审计轨迹，避免响应修改源对象', async () => {
    const repository = createRepository();
    const task = await repository.create({ ...baseTaskInput, id: 'http-query', actor });
    const auditTrail = await repository.listAuditEvents({ taskId: task.id });
    const response = createTaskQueryResponse(task, auditTrail);

    expect(response.apiVersion).toBe('v1');
    expect(response.task).not.toBe(task);
    expect(response.auditTrail).not.toBe(auditTrail);
    (response.task.metadata!.nested as { enabled: boolean }).enabled = false;
    response.auditTrail![0].actor!.id = 'mutated';

    expect((task.metadata!.nested as { enabled: boolean }).enabled).toBe(true);
    expect(auditTrail[0].actor?.id).toBe('alice');
  });
});
