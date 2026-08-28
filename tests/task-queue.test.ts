import { describe, expect, it } from 'vitest';
import { InMemoryTaskQueue } from '../src/platform';

function createClock() {
  let current = Date.parse('2026-08-11T00:00:00.000Z');
  return {
    now: () => new Date(current).toISOString(),
    advance: (milliseconds: number) => { current += milliseconds; },
  };
}

function createQueue() {
  const clock = createClock();
  let token = 0;
  return {
    clock,
    queue: new InMemoryTaskQueue({ clock: clock.now, leaseTokenGenerator: () => `lease-${++token}` }),
  };
}

describe('任务队列租约', () => {
  it('幂等入队并按先进先出顺序领取', async () => {
    const { queue } = createQueue();
    const first = await queue.enqueue('task-1');
    const replay = await queue.enqueue('task-1');
    await queue.enqueue('task-2');

    expect(replay).toEqual(first);
    expect((await queue.acquire('worker-1', 1000))?.taskId).toBe('task-1');
    expect((await queue.acquire('worker-2', 1000))?.taskId).toBe('task-2');
    expect(await queue.acquire('worker-3', 1000)).toBeUndefined();
  });

  it('同一任务不能并发领取，超时后可被其他工作节点回收', async () => {
    const { queue, clock } = createQueue();
    await queue.enqueue('task-1');
    const firstLease = await queue.acquire('worker-1', 1000);
    expect(firstLease).toBeDefined();
    expect(await queue.acquire('worker-2', 1000)).toBeUndefined();

    clock.advance(1000);
    const recovered = await queue.acquire('worker-2', 1000);
    expect(recovered).toMatchObject({ taskId: 'task-1', workerId: 'worker-2', token: 'lease-2' });
    await expect(queue.complete(firstLease!)).rejects.toMatchObject({ code: 'QUEUE_LEASE_MISMATCH' });
  });

  it('心跳续租后可完成，完成结果不能再领取或取消', async () => {
    const { queue, clock } = createQueue();
    await queue.enqueue('task-1');
    const lease = await queue.acquire('worker-1', 1000);
    clock.advance(500);
    const renewed = await queue.heartbeat(lease!, 2000);
    expect(Date.parse(renewed.expiresAt) - Date.parse(clock.now())).toBe(2000);

    clock.advance(1500);
    const completed = await queue.complete(renewed);
    expect(completed).toMatchObject({ status: 'completed', completedAt: clock.now() });
    expect(await queue.acquire('worker-2', 1000)).toBeUndefined();
    await expect(queue.cancel('task-1')).rejects.toMatchObject({ code: 'INVALID_QUEUE_JOB_STATE' });
  });

  it('释放可设置延迟时间，取消会使现有租约失效', async () => {
    const { queue, clock } = createQueue();
    await queue.enqueue('task-1');
    const lease = await queue.acquire('worker-1', 1000);
    await queue.release(lease!, { availableAt: '2026-08-11T00:00:10.000Z' });
    expect(await queue.acquire('worker-2', 1000)).toBeUndefined();

    clock.advance(10_000);
    const secondLease = await queue.acquire('worker-2', 1000);
    await queue.cancel('task-1');
    expect((await queue.get('task-1'))?.status).toBe('cancelled');
    await expect(queue.heartbeat(secondLease!, 1000)).rejects.toMatchObject({ code: 'QUEUE_LEASE_MISMATCH' });
  });

  it('拒绝无效输入和过期租约心跳', async () => {
    const { queue, clock } = createQueue();
    await expect(queue.enqueue('')).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    await queue.enqueue('task-1');
    await expect(queue.acquire('', 1000)).rejects.toMatchObject({ code: 'INVALID_QUEUE_INPUT' });
    const lease = await queue.acquire('worker-1', 1000);
    clock.advance(1001);
    await expect(queue.heartbeat(lease!, 1000)).rejects.toMatchObject({ code: 'QUEUE_LEASE_EXPIRED' });
  });
});
