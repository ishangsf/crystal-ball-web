import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createTaskRuntime, type TaskRuntime } from '../server/taskRuntime';

const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];
afterEach(async () => { await Promise.all(opened.splice(0).map(({ server, runtime }) => closeAppServer(server, runtime))); });

async function start() {
  const runtime = await createTaskRuntime({});
  const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  opened.push({ server, runtime });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const designerHeaders = { 'content-type': 'application/json', 'x-principal-id': 'designer-http', 'x-principal-roles': 'model_designer' };
const analystHeaders = { 'content-type': 'application/json', 'x-principal-id': 'analyst-http', 'x-principal-roles': 'analyst' };

describe('项目/模型版本 HTTP 闭环', () => {
  it('保存项目与模型版本，拒绝计算任务且版本可重新读取', async () => {
    const base = await start();
    const project = await fetch(`${base}/api/v1/projects/project-http/versions`, {
      method: 'POST', headers: designerHeaders,
      body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-http","analyst-http"] }, apiVersion: 'v1', version: '2026.08', data: { name: '正式项目' } }),
    });
    const model = await fetch(`${base}/api/v1/models/model-http/versions`, {
      method: 'POST', headers: designerHeaders,
      body: JSON.stringify({
        apiVersion: 'v1', version: '1.3.0', project: { id: 'project-http', version: '2026.08' },
        data: { format: '.cbw.json', modelHash: 'sha256:test' },
      }),
    });
    const task = await fetch(`${base}/api/v1/tasks`, {
      method: 'POST', headers: analystHeaders,
      body: JSON.stringify({
        apiVersion: 'v1', id: 'task-http-versioned', project: { id: 'project-http', version: '2026.08' },
        model: { id: 'model-http', version: '1.3.0' }, randomSeed: 20260812, requestedTrials: 100,
      }),
    });

    expect(project.status).toBe(201);
    expect(model.status).toBe(201);
    expect(task.status).toBe(405);
    await expect(task.json()).resolves.toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
    const loaded = await fetch(`${base}/api/v1/models/model-http/versions/1.3.0`, { headers: analystHeaders });
    await expect(loaded.json()).resolves.toMatchObject({ version: { data: { modelHash: 'sha256:test' } } });
  });

  it('拒绝越权写入、重复版本、错误归属和缺失版本任务', async () => {
    const base = await start();
    const denied = await fetch(`${base}/api/v1/projects/project-http/versions`, {
      method: 'POST', headers: analystHeaders, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-http","analyst-http"] }, apiVersion: 'v1', version: '1', data: {} }),
    });
    expect(denied.status).toBe(403);

    await fetch(`${base}/api/v1/projects/project-http/versions`, {
      method: 'POST', headers: designerHeaders, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-http","analyst-http"] }, apiVersion: 'v1', version: '1', data: {} }),
    });
    const duplicate = await fetch(`${base}/api/v1/projects/project-http/versions`, {
      method: 'POST', headers: designerHeaders, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-http","analyst-http"] }, apiVersion: 'v1', version: '1', data: {} }),
    });
    expect(duplicate.status).toBe(409);

    const missing = await fetch(`${base}/api/v1/tasks`, {
      method: 'POST', headers: analystHeaders,
      body: JSON.stringify({
        apiVersion: 'v1', id: 'bad-task', project: { id: 'project-http', version: '1' },
        model: { id: 'missing-model', version: '1' }, randomSeed: 1, requestedTrials: 10,
      }),
    });
    expect(missing.status).toBe(405);
    await expect(missing.json()).resolves.toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
  });
});
