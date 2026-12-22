import { createServer, type Server } from 'node:http';
import {
  createApiErrorEnvelope,
  isPersistenceHealth,
  PERSISTENCE_CONTRACT_VERSION,
  toApiErrorEnvelope,
  type PersistenceHealth,
  type TaskApplicationService,
} from '../src/platform';
import {
  AuthenticationError,
  authenticationStatus,
  type RequestAuthenticator,
} from './authentication';
import {
  JsonLineLogger,
  PlatformMetrics,
  beginRequestObservation,
  normalizeRoute,
  writeMetrics,
  type StructuredLogger,
} from './observability';
import { createTaskHttpRouter } from './taskHttpRouter';
import type { TaskRuntime } from './taskRuntime';
import { streamTaskEvents } from './taskSse';
import { routeVersionRequest } from './versionHttpRouter';

export type AppServerOptions = {
  runtime: TaskRuntime;
  authenticator: RequestAuthenticator;
  logger?: StructuredLogger;
  metrics?: PlatformMetrics;
  maxBodyBytes?: number;
};

export function createAppServer(options: AppServerOptions): Server {
  const taskService: TaskApplicationService = options.runtime.service;
  const router = createTaskHttpRouter(taskService, options.runtime.results, options.runtime.versions);
  const logger = options.logger ?? new JsonLineLogger();
  const metrics = options.metrics ?? new PlatformMetrics();
  const maxBodyBytes = options.maxBodyBytes ?? 1024 * 1024;

  return createServer(async (request, response) => {
    const observation = beginRequestObservation(request, response, logger, metrics);
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    const normalizedHeaders = Object.fromEntries(Object.entries(request.headers)
      .map(([key, value]) => [key, Array.isArray(value) ? value.join(',') : value]));

    if (request.method === 'GET' && url.pathname === '/metrics') {
      writeMetrics(response, metrics);
      observation.finish(200);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/health') {
      writeJson(response, 200, { status: 'healthy', apiVersion: 'v1' });
      observation.finish(200);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/ready') {
      const persistence = await readPersistenceHealth(options.runtime);
      const ready = persistence.status === 'healthy';
      writeJson(response, ready ? 200 : 503, { status: ready ? 'ready' : 'not-ready', persistence });
      observation.finish(ready ? 200 : 503, ready ? undefined : 'PERSISTENCE_NOT_READY');
      return;
    }

    let principal;
    try {
      principal = await options.authenticator.authenticate(normalizedHeaders);
    } catch (error) {
      const authenticationError = error instanceof AuthenticationError
        ? error
        : new AuthenticationError('AUTHENTICATION_INVALID', '身份认证失败。');
      const status = authenticationStatus(authenticationError);
      writeJson(response, status, authenticationEnvelope(authenticationError), status === 401
        ? { 'www-authenticate': 'Bearer realm="cbw-risk-platform"' }
        : {});
      observation.finish(status, authenticationError.code);
      return;
    }

    const sseMatch = url.pathname.match(/^\/api\/v1\/tasks\/([^/]+)\/events$/);
    if (request.method === 'GET' && sseMatch) {
      metrics.sseOpened();
      try {
        const taskId = decodeURIComponent(sseMatch[1]);
        const handled = await streamTaskEvents(request, response, taskService, principal, taskId, {
          lastEventId: normalizedHeaders['last-event-id'],
        });
        if (!handled) {
          writeJson(response, 404, createApiErrorEnvelope('TASK_NOT_FOUND'));
          observation.finish(404, 'TASK_NOT_FOUND');
        } else {
          observation.finish(response.statusCode || 200);
        }
      } catch (error) {
        const envelope = toApiErrorEnvelope(error);
        const status = httpStatusFor(envelope.error.code);
        if (response.headersSent) {
          if (!response.destroyed) response.end(`event: error\ndata: ${JSON.stringify(envelope)}\n\n`);
        } else writeJson(response, status, envelope);
        observation.finish(status, envelope.error.code);
      } finally {
        metrics.sseClosed();
      }
      return;
    }

    if (url.pathname.startsWith('/api/v1/projects/') || url.pathname.startsWith('/api/v1/models/')) {
      const body = await readJsonBody(request, response, maxBodyBytes, observation);
      if (!body.ok) return;
      const result = await routeVersionRequest(
        request.method ?? 'GET', url.pathname, url.searchParams, body.value,
        principal, options.runtime.versions,
      );
      if (result) {
        writeJson(response, result.status, result.body);
        observation.finish(result.status, readErrorCode(result.body));
        return;
      }
    }

    const bodyChunks: Buffer[] = [];
    let bodyBytes = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bodyBytes += buffer.length;
      if (bodyBytes > maxBodyBytes) {
        writeJson(response, 413, { error: { code: 'PAYLOAD_TOO_LARGE', chineseCode: '请求体过大', message: '请求体不能超过 1 MiB。' } });
        observation.finish(413, 'PAYLOAD_TOO_LARGE');
        return;
      }
      bodyChunks.push(buffer);
    }

    let body: unknown;
    if (bodyChunks.length) {
      try {
        body = JSON.parse(Buffer.concat(bodyChunks).toString('utf8'));
      } catch {
        writeJson(response, 400, { error: { code: 'INVALID_JSON', chineseCode: 'JSON无效', message: '请求体不是有效 JSON。' } });
        observation.finish(400, 'INVALID_JSON');
        return;
      }
    }

    const result = await router({
      method: request.method ?? 'GET', pathname: url.pathname, body,
      headers: normalizedHeaders, query: collectQuery(url.searchParams), principal,
    });
    response.writeHead(result.status, result.headers);
    response.end(JSON.stringify(result.body));
    const errorCode = readErrorCode(result.body);
    if (result.status < 400 && isTaskMutation(request.method ?? '', normalizeRoute(url.pathname))) metrics.taskEventRecorded();
    observation.finish(result.status, errorCode);
  });
}

async function readPersistenceHealth(runtime: TaskRuntime): Promise<PersistenceHealth> {
  try {
    const persistence = await runtime.getHealth();
    if (isPersistenceHealth(persistence)) return persistence;
  } catch {
    // Return the same safe, machine-readable readiness contract for adapter failures.
  }
  return {
    contractVersion: PERSISTENCE_CONTRACT_VERSION,
    backend: 'unknown',
    status: 'unavailable',
    checkedAt: new Date().toISOString(),
    details: { reason: '持久化健康检查失败。' },
  };
}

async function readJsonBody(
  request: import('node:http').IncomingMessage,
  response: import('node:http').ServerResponse,
  maxBodyBytes: number,
  observation: ReturnType<typeof beginRequestObservation>,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  if ((request.method ?? 'GET') === 'GET') return { ok: true, value: undefined };
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maxBodyBytes) {
      writeJson(response, 413, { error: { code: 'PAYLOAD_TOO_LARGE', chineseCode: '请求体过大', message: '请求体不能超过 1 MiB。' } });
      observation.finish(413, 'PAYLOAD_TOO_LARGE');
      return { ok: false };
    }
    chunks.push(buffer);
  }
  if (!chunks.length) return { ok: true, value: undefined };
  try { return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) }; }
  catch {
    writeJson(response, 400, { error: { code: 'INVALID_JSON', chineseCode: 'JSON无效', message: '请求体不是有效 JSON。' } });
    observation.finish(400, 'INVALID_JSON');
    return { ok: false };
  }
}

export async function closeAppServer(server: Server, runtime: TaskRuntime): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await runtime.close();
}

function authenticationEnvelope(error: AuthenticationError) {
  return {
    apiVersion: 'v1',
    error: {
      code: error.code,
      chineseCode: error.code === 'AUTHENTICATION_REQUIRED' ? '需要身份认证'
        : error.code === 'AUTHENTICATION_EXPIRED' ? '身份凭据已过期'
          : error.code === 'AUTHENTICATION_CONFIGURATION_INVALID' ? '认证配置无效'
            : '身份认证失败',
      message: error.message,
    },
  };
}

function writeJson(response: import('node:http').ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  response.end(JSON.stringify(body));
}

function httpStatusFor(code: string): number {
  if (code === 'PERMISSION_DENIED') return 403;
  if (code === 'TASK_NOT_FOUND') return 404;
  if (code === 'TASK_ALREADY_EXISTS') return 409;
  if (code === 'INTERNAL_CONTRACT_ERROR') return 500;
  return 400;
}

function collectQuery(searchParams: URLSearchParams): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of searchParams) {
    const current = query[key];
    if (current === undefined) query[key] = value;
    else if (Array.isArray(current)) current.push(value);
    else query[key] = [current, value];
  }
  return query;
}

function readErrorCode(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function isTaskMutation(method: string, route: string): boolean {
  return method.toUpperCase() === 'POST' && (
    route === '/api/v1/tasks'
    || route === '/api/v1/tasks/:taskId/cancel'
    || route === '/api/v1/tasks/:taskId/retry'
  );
}
