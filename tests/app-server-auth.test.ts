import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthenticationError, TrustedHeaderAuthenticator, type RequestAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { JsonLineLogger, PlatformMetrics } from '../server/observability';
import { createTaskRuntime, type TaskRuntime } from '../server/taskRuntime';

const openServers: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];

afterEach(async () => {
  await Promise.all(openServers.splice(0).map(({ server, runtime }) => closeAppServer(server, runtime)));
});

async function start(authenticator: RequestAuthenticator) {
  const runtime = await createTaskRuntime({});
  let logs = '';
  const logger = new JsonLineLogger({ write(chunk) { logs += String(chunk); return true; } });
  const metrics = new PlatformMetrics();
  const server = createAppServer({ runtime, authenticator, logger, metrics });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  openServers.push({ server, runtime });
  const address = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${address.port}`, logs: () => logs, metrics };
}

describe('HTTP 认证边界', () => {
  it('匿名业务请求返回 401 和 Bearer 质询，健康/就绪/指标保持独立', async () => {
    const authenticator: RequestAuthenticator = {
      mode: 'jwt',
      async authenticate() { throw new AuthenticationError('AUTHENTICATION_REQUIRED', '需要提供 Bearer 访问令牌。'); },
    };
    const app = await start(authenticator);

    const anonymous = await fetch(`${app.baseUrl}/api/v1/tasks`);
    const health = await fetch(`${app.baseUrl}/health`);
    const ready = await fetch(`${app.baseUrl}/ready`);
    const metrics = await fetch(`${app.baseUrl}/metrics`);

    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('www-authenticate')).toContain('Bearer');
    await expect(anonymous.json()).resolves.toMatchObject({ error: { code: 'AUTHENTICATION_REQUIRED', chineseCode: '需要身份认证' } });
    expect(health.status).toBe(200);
    expect(ready.status).toBe(200);
    expect(metrics.status).toBe(200);
    expect(await metrics.text()).toContain('status="4xx"');
  });

  it('历史任务仅可读，旧环境变量不能重新启用计算或订阅', async () => {
    const runtime = await createTaskRuntime({ CBW_WORKER_ENABLED: 'true', CBW_WORKER_BATCH_SIZE: 'invalid' });
    try {
      expect(runtime).not.toHaveProperty('worker');
      expect(runtime).not.toHaveProperty('runWorkerOnce');
      expect(Object.keys(runtime.service).sort()).toEqual(['get', 'getWithAuditTrail', 'list']);
    } finally { await runtime.close(); }

    const app = await start(new TrustedHeaderAuthenticator());
    const headers = { 'x-principal-id': 'reader', 'x-principal-roles': 'model_designer' };
    const url = app.baseUrl + '/api/v1/tasks';
    for (const suffix of ['', '/old/retry', '/old/cancel', '/old/scenarios', '/old/sensitivity', '/old/sensitivities']) {
      const response = await fetch(url + suffix, { method: 'POST', headers });
      expect(response.status).toBe(405);
      expect(await response.json()).toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
    }
    expect((await fetch(url + '/old/events', { headers })).status).toBe(404);
    const response = await fetch(url, { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ tasks: [] });
  });

  it('显式开发头模式也不可创建任务，日志和指标不记录身份值或任务标识', async () => {
    const app = await start(new TrustedHeaderAuthenticator());
    const versionHeaders = {
      'content-type': 'application/json',
      'x-principal-id': 'private-designer',
      'x-principal-roles': 'model_designer',
      'x-principal-name': encodeURIComponent('私有姓名'),
    };
    const projectVersion = await fetch(`${app.baseUrl}/api/v1/projects/project/versions`, {
      method: 'POST', headers: versionHeaders,
      body: JSON.stringify({ apiVersion: 'v1', version: '1', data: { name: '项目' } }),
    });
    const modelVersion = await fetch(`${app.baseUrl}/api/v1/models/model/versions`, {
      method: 'POST', headers: versionHeaders,
      body: JSON.stringify({
        apiVersion: 'v1', version: '1', project: { id: 'project', version: '1' }, data: { name: '模型' },
      }),
    });
    expect(projectVersion.status).toBe(201);
    expect(modelVersion.status).toBe(201);
    const response = await fetch(`${app.baseUrl}/api/v1/tasks`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-principal-id': 'private-designer',
        'x-principal-roles': 'model_designer',
        'x-principal-name': encodeURIComponent('私有姓名'),
        'x-request-id': 'request-safe',
      },
      body: JSON.stringify({
        apiVersion: 'v1', id: 'private-task',
        project: { id: 'project', version: '1' }, model: { id: 'model', version: '1' },
        randomSeed: 9, requestedTrials: 12,
      }),
    });

    expect(response.status).toBe(405);
    expect(response.headers.get('x-request-id')).toBe('request-safe');
    await expect(response.json()).resolves.toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
    const logText = app.logs();
    const metrics = app.metrics.render();
    expect(logText).not.toContain('private-designer');
    expect(logText).not.toContain('私有姓名');
    expect(logText).not.toContain('private-task');
    expect(metrics).not.toContain('private-analyst');
    expect(metrics).not.toContain('private-task');
    expect(metrics).not.toContain('cbw_task_events_total');
  });

  it('认证器内部异常统一返回安全 401，不泄露原始错误', async () => {
    const authenticator: RequestAuthenticator = {
      mode: 'jwt',
      async authenticate() { throw new Error('sensitive identity backend details'); },
    };
    const app = await start(authenticator);

    const response = await fetch(`${app.baseUrl}/api/v1/tasks`);
    const body = await response.text();

    expect(response.status).toBe(401);
    expect(body).toContain('身份认证失败。');
    expect(body).not.toContain('sensitive identity backend details');
    expect(app.logs()).not.toContain('sensitive identity backend details');
  });
});
