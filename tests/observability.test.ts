import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import {
  JsonLineLogger,
  PlatformMetrics,
  beginRequestObservation,
  normalizeRoute,
  readRequestId,
} from '../server/observability';

class MemoryOutput {
  value = '';
  write(chunk: string | Uint8Array): boolean {
    this.value += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }
}

function request(url: string, method = 'GET', requestId?: string): IncomingMessage {
  return Object.assign(new EventEmitter(), {
    url,
    method,
    headers: requestId === undefined ? {} : { 'x-request-id': requestId },
  }) as unknown as IncomingMessage;
}

function response(): ServerResponse & { headers: Record<string, string | number | readonly string[]> } {
  const headers: Record<string, string | number | readonly string[]> = {};
  return Object.assign(new EventEmitter(), {
    headers,
    setHeader(name: string, value: string | number | readonly string[]) { headers[name.toLowerCase()] = value; return this; },
  }) as unknown as ServerResponse & { headers: Record<string, string | number | readonly string[]> };
}

describe('平台可观测性', () => {
  it('只接受安全请求标识并为动态任务路径生成低基数路由', () => {
    expect(readRequestId('trace-20260812:01')).toBe('trace-20260812:01');
    expect(readRequestId('contains space')).toBeUndefined();
    expect(readRequestId('line\nbreak')).toBeUndefined();
    expect(readRequestId('x'.repeat(129))).toBeUndefined();

    expect(normalizeRoute('/api/v1/tasks/task-private-123')).toBe('/api/v1/tasks/:taskId');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/events')).toBe('/api/v1/tasks/:taskId/events');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/cancel')).toBe('/api/v1/tasks/:taskId/cancel');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/retry')).toBe('/api/v1/tasks/:taskId/retry');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/scenarios')).toBe('/api/v1/tasks/:taskId/scenarios');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/sensitivities')).toBe('/api/v1/tasks/:taskId/sensitivities');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/result')).toBe('/api/v1/tasks/:taskId/result');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/result/extra')).toBe('unknown');
    expect(normalizeRoute('/api/v1/tasks/task-private-123/scenarios/extra')).toBe('unknown');
    expect(normalizeRoute('/api/v1/projects/private-project/versions')).toBe('/api/v1/projects/:projectId/versions');
    expect(normalizeRoute('/api/v1/models/private-model/versions/1.3.0')).toBe('/api/v1/models/:modelId/versions/:version');
    expect(normalizeRoute('/untrusted/path')).toBe('unknown');
  });

  it('写入一行安全 JSON 日志，并将同一请求标识返回给调用方', () => {
    const output = new MemoryOutput();
    const logger = new JsonLineLogger(output);
    const metrics = new PlatformMetrics();
    const outgoing = response();
    const observation = beginRequestObservation(
      request('/api/v1/tasks/confidential-task?token=do-not-log', 'GET', 'trace-safe'),
      outgoing,
      logger,
      metrics,
    );

    observation.finish(404, 'TASK_NOT_FOUND');
    observation.finish(500, 'SHOULD_NOT_REPEAT');

    expect(outgoing.headers['x-request-id']).toBe('trace-safe');
    const lines = output.value.trim().split('\n');
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0]);
    expect(record).toMatchObject({
      level: '警告', event: 'http.request.completed', message: 'HTTP 请求处理完成。',
      requestId: 'trace-safe', method: 'GET', route: '/api/v1/tasks/:taskId', status: 404,
      errorCode: 'TASK_NOT_FOUND',
    });
    expect(record.durationMs).toBeGreaterThanOrEqual(0);
    expect(output.value).not.toContain('confidential-task');
    expect(output.value).not.toContain('do-not-log');
  });

  it('生成 Prometheus 文本指标且不包含任务标识、URL 或身份信息', () => {
    const metrics = new PlatformMetrics();
    metrics.requestStarted();
    metrics.requestFinished('POST', '/api/v1/tasks/:taskId/cancel', 200, 12.5);
    metrics.requestStarted();
    metrics.requestFinished('GET', 'unknown', 500, 4);

    const rendered = metrics.render();

    expect(rendered).toContain('# TYPE cbw_http_requests_total counter');
    expect(rendered).toContain('cbw_http_requests_total{method="POST",route="/api/v1/tasks/:taskId/cancel",status="2xx"} 1');
    expect(rendered).toContain('cbw_http_request_duration_milliseconds_sum{method="POST",route="/api/v1/tasks/:taskId/cancel",status="2xx"} 12.5');
    expect(rendered).not.toContain('principal');
    expect(rendered).not.toContain('token');

  });

  it('无效外部请求标识由服务端生成且不会原样回显', () => {
    const output = new MemoryOutput();
    const outgoing = response();
    const observation = beginRequestObservation(
      request('/health', 'GET', 'bad request id'),
      outgoing,
      new JsonLineLogger(output),
      new PlatformMetrics(),
      { requestIdGenerator: () => 'generated-id' },
    );
    observation.finish(200);
    expect(outgoing.headers['x-request-id']).toBe('generated-id');
    expect(output.value).not.toContain('bad request id');
  });
});
