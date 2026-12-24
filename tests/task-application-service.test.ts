import { describe, expect, it } from 'vitest';
import {
  InMemoryTaskRepository,
  InMemoryTaskQueue,
  TaskApplicationService,
  toApiErrorEnvelope,
  type TaskServicePrincipal,
} from '../src/platform';

const designer: TaskServicePrincipal = {
  id: 'designer-1',
  displayName: '模型设计者甲',
  roles: ['model_designer'],
};

const auditor: TaskServicePrincipal = {
  id: 'designer-1',
  roles: ['auditor'],
};

const input = {
  id: 'task-application',
  project: { id: 'project-1', version: '1' },
  model: { id: 'model-1', version: '1.3.0' },
  randomSeed: 20260811,
  requestedTrials: 3,
};

function createService() {
  let sequence = 0;
  return new TaskApplicationService(new InMemoryTaskRepository({
    clock: () => '2026-08-11T00:00:00.000Z',
    idGenerator: (kind) => `${kind}-${++sequence}`,
  }));
}

function createQueuedService() {
  let sequence = 0;
  const queue = new InMemoryTaskQueue({
    clock: () => '2026-08-11T00:00:00.000Z',
    leaseTokenGenerator: () => `lease-${++sequence}`,
  });
  const service = new TaskApplicationService(new InMemoryTaskRepository({
    clock: () => '2026-08-11T00:00:00.000Z',
    idGenerator: (kind) => `${kind}-${++sequence}`,
  }), queue);
  return { service, queue };
}

describe('任务应用服务', () => {
  it('创建、取消和重试与队列状态保持一致', async () => {
    const { service, queue } = createQueuedService();
    const created = await service.create(designer, input);
    expect(await queue.get(created.id)).toMatchObject({ status: 'queued' });

    await service.cancel(designer, created.id, { reason: '用户取消' });
    expect(await queue.get(created.id)).toMatchObject({ status: 'cancelled' });

    const retry = await service.retry(designer, created.id, { id: 'task-application-retry' });
    expect(await queue.get(retry.id)).toMatchObject({ status: 'queued' });
  });

  it('在应用边界执行 RBAC 并把调用方写入审计事件', async () => {
    const service = createService();
    const created = await service.create(designer, input);
    await service.transition(designer, created.id, { toStatus: 'running' });
    await service.recordProgress(designer, created.id, { completedTrials: 3, errorCount: 0 });
    await service.transition(designer, created.id, { toStatus: 'succeeded' });

    const loaded = await service.getWithAuditTrail(auditor, created.id);
    expect(loaded?.task.status).toBe('succeeded');
    expect(loaded?.auditTrail).toHaveLength(4);
    expect(loaded?.auditTrail.every((event) => event.actor?.id === designer.id)).toBe(true);

    await expect(service.create(auditor, { ...input, id: 'forbidden' })).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
    });
  });

  it('仅向具有审计权限的身份返回审计轨迹', async () => {
    const service = createService();
    const created = await service.create(designer, input);

    expect((await service.getWithAuditTrail(designer, created.id))?.auditTrail).toEqual([]);
    expect((await service.getWithAuditTrail(auditor, created.id))?.auditTrail).toHaveLength(1);
  });

  it('取消请求强制使用当前身份作为 requestedBy，并提供稳定 API 错误', async () => {
    const service = createService();
    const created = await service.create(designer, input);
    const cancelled = await service.cancel(designer, created.id, { reason: '用户停止计算' });

    expect(cancelled.cancellation?.requestedBy).toBe(designer.id);
    try {
      await service.cancel(auditor, created.id, { reason: '越权停止' });
    } catch (error) {
      expect(toApiErrorEnvelope(error).error).toMatchObject({
        code: 'PERMISSION_DENIED',
        chineseCode: '权限不足',
      });
    }
  });
});
