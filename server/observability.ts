import type { IncomingMessage, ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';

export type LogLevel = '信息' | '警告' | '错误';

export type StructuredLogRecord = {
  time: string;
  level: LogLevel;
  event: string;
  message: string;
  requestId?: string;
  method?: string;
  route?: string;
  status?: number;
  durationMs?: number;
  errorCode?: string;
};

export interface StructuredLogger {
  write(record: StructuredLogRecord): void;
}

export class JsonLineLogger implements StructuredLogger {
  constructor(private readonly output: Pick<NodeJS.WritableStream, 'write'> = process.stdout) {}

  write(record: StructuredLogRecord): void {
    this.output.write(`${JSON.stringify(record)}\n`);
  }
}

type MetricKey = string;

export class PlatformMetrics {
  private readonly requestTotals = new Map<MetricKey, number>();
  private readonly requestDurationMilliseconds = new Map<MetricKey, number>();
  private activeRequests = 0;
  private taskEvents = 0;
  private sseConnections = 0;

  requestStarted(): void {
    this.activeRequests += 1;
  }

  requestFinished(method: string, route: string, status: number, durationMs: number): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    const key = labels({ method: normalizeMethod(method), route: normalizeRoute(route), status: statusClass(status) });
    this.requestTotals.set(key, (this.requestTotals.get(key) ?? 0) + 1);
    this.requestDurationMilliseconds.set(key, (this.requestDurationMilliseconds.get(key) ?? 0) + finiteDuration(durationMs));
  }

  taskEventRecorded(): void {
    this.taskEvents += 1;
  }

  sseOpened(): void {
    this.sseConnections += 1;
  }

  sseClosed(): void {
    this.sseConnections = Math.max(0, this.sseConnections - 1);
  }

  render(): string {
    const lines = [
      '# HELP cbw_http_requests_total HTTP 请求总数。',
      '# TYPE cbw_http_requests_total counter',
      ...metricLines('cbw_http_requests_total', this.requestTotals),
      '# HELP cbw_http_request_duration_milliseconds_sum HTTP 请求累计耗时（毫秒）。',
      '# TYPE cbw_http_request_duration_milliseconds_sum counter',
      ...metricLines('cbw_http_request_duration_milliseconds_sum', this.requestDurationMilliseconds),
      '# HELP cbw_http_active_requests 当前处理中的 HTTP 请求数。',
      '# TYPE cbw_http_active_requests gauge',
      `cbw_http_active_requests ${this.activeRequests}`,
      '# HELP cbw_task_events_total 本进程记录的任务事件数。',
      '# TYPE cbw_task_events_total counter',
      `cbw_task_events_total ${this.taskEvents}`,
      '# HELP cbw_sse_connections 当前 SSE 连接数。',
      '# TYPE cbw_sse_connections gauge',
      `cbw_sse_connections ${this.sseConnections}`,
    ];
    return `${lines.join('\n')}\n`;
  }
}

export type RequestObservation = {
  requestId: string;
  finish(status: number, errorCode?: string): void;
};

export function beginRequestObservation(
  request: IncomingMessage,
  response: ServerResponse,
  logger: StructuredLogger,
  metrics: PlatformMetrics,
  options: { requestIdGenerator?: () => string } = {},
): RequestObservation {
  const startedAt = performance.now();
  const method = normalizeMethod(request.method ?? 'UNKNOWN');
  const route = normalizeRoute(pathnameOf(request.url));
  const requestId = readRequestId(request.headers['x-request-id'])
    ?? (options.requestIdGenerator ?? defaultRequestId)();
  response.setHeader('x-request-id', requestId);
  metrics.requestStarted();
  let finished = false;

  return {
    requestId,
    finish(status, errorCode) {
      if (finished) return;
      finished = true;
      const durationMs = finiteDuration(performance.now() - startedAt);
      metrics.requestFinished(method, route, status, durationMs);
      logger.write({
        time: new Date().toISOString(),
        level: status >= 500 ? '错误' : status >= 400 ? '警告' : '信息',
        event: 'http.request.completed',
        message: 'HTTP 请求处理完成。',
        requestId,
        method,
        route,
        status,
        durationMs,
        ...(errorCode === undefined ? {} : { errorCode }),
      });
    },
  };
}

export function writeMetrics(response: ServerResponse, metrics: PlatformMetrics): void {
  const body = metrics.render();
  response.writeHead(200, {
    'content-type': 'text/plain; version=0.0.4; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(body);
}

export function readRequestId(value: string | string[] | undefined): string | undefined {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || !candidate.trim()) return undefined;
  const normalized = candidate.trim();
  if (normalized.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(normalized)) return undefined;
  return normalized;
}

export function normalizeRoute(pathname: string): string {
  if (pathname === '/health' || pathname === '/ready' || pathname === '/metrics' || pathname === '/api/v1/tasks') return pathname;
  if (/^\/api\/v1\/projects\/[^/]+\/versions$/.test(pathname)) return '/api/v1/projects/:projectId/versions';
  if (/^\/api\/v1\/projects\/[^/]+\/versions\/[^/]+$/.test(pathname)) return '/api/v1/projects/:projectId/versions/:version';
  if (/^\/api\/v1\/models\/[^/]+\/versions$/.test(pathname)) return '/api/v1/models/:modelId/versions';
  if (/^\/api\/v1\/models\/[^/]+\/versions\/[^/]+$/.test(pathname)) return '/api/v1/models/:modelId/versions/:version';
  if (/^\/api\/v1\/tasks\/[^/]+\/events$/.test(pathname)) return '/api/v1/tasks/:taskId/events';
  if (/^\/api\/v1\/tasks\/[^/]+\/cancel$/.test(pathname)) return '/api/v1/tasks/:taskId/cancel';
  if (/^\/api\/v1\/tasks\/[^/]+\/retry$/.test(pathname)) return '/api/v1/tasks/:taskId/retry';
  if (/^\/api\/v1\/tasks\/[^/]+\/scenarios$/.test(pathname)) return '/api/v1/tasks/:taskId/scenarios';
  if (/^\/api\/v1\/tasks\/[^/]+\/sensitivities$/.test(pathname)) return '/api/v1/tasks/:taskId/sensitivities';
  if (/^\/api\/v1\/tasks\/[^/]+\/result$/.test(pathname)) return '/api/v1/tasks/:taskId/result';
  if (/^\/api\/v1\/tasks\/[^/]+$/.test(pathname)) return '/api/v1/tasks/:taskId';
  return 'unknown';
}

function pathnameOf(url: string | undefined): string {
  if (!url) return '/';
  try {
    return new URL(url, 'http://localhost').pathname;
  } catch {
    return '/';
  }
}

function labels(values: Record<string, string>): string {
  return Object.entries(values).map(([key, value]) => `${key}="${escapeLabel(value)}"`).join(',');
}

function metricLines(name: string, metrics: ReadonlyMap<MetricKey, number>): string[] {
  return [...metrics.entries()].sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${name}{${key}} ${value}`);
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function normalizeMethod(method: string): string {
  const normalized = method.toUpperCase();
  return ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'].includes(normalized) ? normalized : 'OTHER';
}

function statusClass(status: number): string {
  return Number.isInteger(status) && status >= 100 && status <= 599 ? `${Math.floor(status / 100)}xx` : 'unknown';
}

function finiteDuration(value: number): number {
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 1_000) / 1_000 : 0;
}

function defaultRequestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `request_${Date.now().toString(36)}`;
}
