import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  createTaskStreamEvent,
  type TaskApplicationService,
  type TaskServicePrincipal,
  type TaskStreamCursor,
  type TaskStreamEventDto,
} from '../src/platform';

export type TaskSseOptions = {
  pollIntervalMs?: number;
  keepAliveIntervalMs?: number;
  lastEventId?: string;
};

export type TaskSseSnapshot = {
  cursor: TaskStreamCursor;
  event?: TaskStreamEventDto;
  terminal: boolean;
};

/** Reads a convergent task snapshot; missed intermediate events collapse safely. */
export async function readTaskSseSnapshot(
  service: TaskApplicationService,
  principal: TaskServicePrincipal,
  taskId: string,
  lastEventId?: string,
): Promise<TaskSseSnapshot | undefined> {
  const cursor = await service.getStreamCursor(principal, taskId);
  if (!cursor) return undefined;
  const terminal = isTerminal(cursor.task.status);
  if (!cursor.latestEvent || cursor.latestEvent.id === lastEventId) return { cursor, terminal };
  const projected = createTaskStreamEvent(cursor.task, cursor.latestEvent);
  if (!projected.ok) throw new TaskSseProjectionError(projected.error.error.message);
  return { cursor, event: projected.value, terminal };
}

export function formatTaskSseEvent(event: TaskStreamEventDto): string {
  if (!event.eventId.trim() || /[\r\n]/.test(event.eventId)) {
    throw new TaskSseProjectionError('SSE 事件标识包含不安全字符。');
  }
  return `id: ${event.eventId}\nevent: ${event.eventType}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** Opens a long-lived SSE response. Returns false when the task does not exist. */
export async function streamTaskEvents(
  request: IncomingMessage,
  response: ServerResponse,
  service: TaskApplicationService,
  principal: TaskServicePrincipal,
  taskId: string,
  options: TaskSseOptions = {},
): Promise<boolean> {
  const pollIntervalMs = options.pollIntervalMs ?? 500;
  const keepAliveIntervalMs = options.keepAliveIntervalMs ?? 15_000;
  assertInterval(pollIntervalMs, 'pollIntervalMs');
  assertInterval(keepAliveIntervalMs, 'keepAliveIntervalMs');

  let lastEventId = normalizeLastEventId(options.lastEventId);
  let snapshot = await readTaskSseSnapshot(service, principal, taskId, lastEventId);
  if (!snapshot) return false;

  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  await writeChunk(response, 'retry: 3000\n\n');
  let lastWriteAt = Date.now();

  while (!response.destroyed) {
    if (snapshot.event) {
      await writeChunk(response, formatTaskSseEvent(snapshot.event));
      lastEventId = snapshot.event.eventId;
      lastWriteAt = Date.now();
    }
    if (snapshot.terminal) break;

    const waitResult = await waitForPollOrClose(request, pollIntervalMs);
    if (waitResult === 'closed') break;
    snapshot = await readTaskSseSnapshot(service, principal, taskId, lastEventId);
    if (!snapshot) break;
    if (!snapshot.event && Date.now() - lastWriteAt >= keepAliveIntervalMs) {
      await writeChunk(response, ': 任务流心跳\n\n');
      lastWriteAt = Date.now();
    }
  }

  if (!response.destroyed) response.end();
  return true;
}

export class TaskSseProjectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TaskSseProjectionError';
  }
}

function isTerminal(status: TaskStreamCursor['task']['status']): boolean {
  return status === 'cancelled' || status === 'succeeded' || status === 'failed';
}

function normalizeLastEventId(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
}

function assertInterval(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new TaskSseProjectionError(`${field} 必须是大于 0 的安全整数。`);
}

async function writeChunk(response: ServerResponse, chunk: string): Promise<void> {
  if (response.destroyed || response.write(chunk)) return;
  await new Promise<void>((resolve) => {
    const finish = () => {
      response.off('drain', finish);
      response.off('close', finish);
      resolve();
    };
    response.once('drain', finish);
    response.once('close', finish);
  });
}

function waitForPollOrClose(request: IncomingMessage, milliseconds: number): Promise<'poll' | 'closed'> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: 'poll' | 'closed') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.off('close', onClose);
      resolve(result);
    };
    const onClose = () => finish('closed');
    const timer = setTimeout(() => finish('poll'), milliseconds);
    request.once('close', onClose);
  });
}
