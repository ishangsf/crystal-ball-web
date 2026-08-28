import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  InMemoryTaskRepository,
  TaskApplicationService,
  createTaskProgressEvent,
  type TaskServicePrincipal,
} from '../src/platform';
import { formatTaskSseEvent, readTaskSseSnapshot, streamTaskEvents } from '../server/taskSse';

const analyst: TaskServicePrincipal = { id: 'analyst-sse', roles: ['analyst'] };
const worker: TaskServicePrincipal = { id: 'worker-sse', roles: ['system_administrator'] };

function createFixture() {
  let milliseconds = Date.parse('2026-08-11T09:00:00.000Z');
  let sequence = 0;
  const repository = new InMemoryTaskRepository({
    clock: () => new Date(milliseconds).toISOString(),
    idGenerator: (kind) => `${kind}-sse-${++sequence}`,
  });
  const service = new TaskApplicationService(repository);
  return {
    repository,
    service,
    tick() { milliseconds += 1_000; },
  };
}

async function createTask(service: TaskApplicationService, id = 'task-sse') {
  return await service.create(analyst, {
    id,
    project: { id: 'project-sse', version: '1' },
    model: { id: 'model-sse', version: '1.3.0' },
    randomSeed: 17,
    requestedTrials: 5,
  });
}

describe('任务 SSE 进度流', () => {
  it('任务读取者无需审计权限即可获得脱敏的初始状态并使用事件游标续传', async () => {
    const fixture = createFixture();
    await createTask(fixture.service);

    const initial = await readTaskSseSnapshot(fixture.service, analyst, 'task-sse');

    expect(initial).toMatchObject({
      terminal: false,
      event: {
        apiVersion: 'v1',
        eventType: 'task.snapshot',
        cause: 'task.created',
        task: { id: 'task-sse', status: 'queued', completedTrials: 0 },
      },
    });
    const resumed = await readTaskSseSnapshot(fixture.service, analyst, 'task-sse', initial?.event?.eventId);
    expect(resumed).toMatchObject({ terminal: false });
    expect(resumed?.event).toBeUndefined();
  });

  it('从进度审计数据生成准确状态，而不是把当前累计值错误回填到历史事件', async () => {
    const fixture = createFixture();
    await createTask(fixture.service);
    fixture.tick();
    await fixture.service.transition(worker, 'task-sse', { toStatus: 'running' });
    fixture.tick();
    await fixture.service.recordProgress(worker, 'task-sse', { completedTrials: 2, errorCount: 1 });
    const [historicalProgress] = await fixture.repository.listAuditEvents({
      taskId: 'task-sse', actions: ['task.progress-recorded'], newestFirst: true, limit: 1,
    });
    fixture.tick();
    const current = await fixture.service.recordProgress(worker, 'task-sse', { completedTrials: 4, errorCount: 1 });

    const historical = createTaskProgressEvent(current, historicalProgress);
    expect(historical).toMatchObject({
      ok: true,
      value: { task: { completedTrials: 2, errorCount: 1 } },
    });

    const latest = await readTaskSseSnapshot(fixture.service, analyst, 'task-sse');
    expect(latest).toMatchObject({
      event: { eventType: 'task.progress', task: { status: 'running', completedTrials: 4, errorCount: 1 } },
      terminal: false,
    });
  });

  it('终态任务发送最终状态事件后标记流可关闭', async () => {
    const fixture = createFixture();
    await createTask(fixture.service, 'task-terminal');
    await fixture.service.transition(worker, 'task-terminal', { toStatus: 'running' });
    await fixture.service.recordProgress(worker, 'task-terminal', { completedTrials: 5, errorCount: 0 });
    await fixture.service.transition(worker, 'task-terminal', { toStatus: 'succeeded' });

    const snapshot = await readTaskSseSnapshot(fixture.service, analyst, 'task-terminal');

    expect(snapshot).toMatchObject({
      terminal: true,
      event: {
        eventType: 'task.snapshot',
        cause: 'task.status-changed',
        task: { status: 'succeeded', completedTrials: 5 },
      },
    });
  });

  it('按 SSE 标准格式输出 JSON，并拒绝可注入换行的事件标识', () => {
    const event = {
      apiVersion: 'v1' as const,
      eventType: 'task.snapshot' as const,
      eventId: 'audit-safe',
      occurredAt: '2026-08-11T09:00:00.000Z',
      cause: 'task.created' as const,
      task: {
        id: 'task-sse',
        lineage: { rootTaskId: 'task-sse', attempt: 1 },
        status: 'queued' as const,
        requestedTrials: 5,
        completedTrials: 0,
        errorCount: 0,
      },
    };

    expect(formatTaskSseEvent(event)).toBe(
      `id: audit-safe\nevent: task.snapshot\ndata: ${JSON.stringify(event)}\n\n`,
    );
    expect(() => formatTaskSseEvent({ ...event, eventId: 'audit\ninjected' })).toThrow('SSE 事件标识包含不安全字符。');
  });

  it('终态任务的实际流响应包含中文安全头、游标和最终数据', async () => {
    const fixture = createFixture();
    await createTask(fixture.service, 'task-stream');
    await fixture.service.transition(worker, 'task-stream', { toStatus: 'running' });
    await fixture.service.recordProgress(worker, 'task-stream', { completedTrials: 5, errorCount: 0 });
    await fixture.service.transition(worker, 'task-stream', { toStatus: 'succeeded' });

    const request = new EventEmitter() as IncomingMessage;
    const responseEmitter = new EventEmitter();
    const chunks: string[] = [];
    let status = 0;
    let headers: Record<string, string> = {};
    let ended = false;
    const response = Object.assign(responseEmitter, {
      destroyed: false,
      writeHead(nextStatus: number, nextHeaders: Record<string, string>) { status = nextStatus; headers = nextHeaders; },
      write(chunk: string) { chunks.push(chunk); return true; },
      end(chunk?: string) { if (chunk) chunks.push(chunk); ended = true; },
    }) as unknown as ServerResponse;

    await expect(streamTaskEvents(request, response, fixture.service, analyst, 'task-stream'))
      .resolves.toBe(true);

    expect(status).toBe(200);
    expect(headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(chunks.join('')).toContain('event: task.snapshot');
    expect(chunks.join('')).toContain('"status":"succeeded"');
    expect(ended).toBe(true);
  });

  it('不存在任务返回 undefined，缺少读取权限返回中文权限错误', async () => {
    const fixture = createFixture();
    await expect(readTaskSseSnapshot(fixture.service, analyst, 'missing')).resolves.toBeUndefined();
    await expect(readTaskSseSnapshot(fixture.service, { id: 'anonymous', roles: [] }, 'missing'))
      .rejects.toThrow('调用方“anonymous”缺少权限“task:read”。');
  });
});
