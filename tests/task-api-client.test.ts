import { describe, expect, it, vi } from 'vitest';
import { createTaskApiClient } from '../src/platform/client/taskApi';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('认证任务 API 客户端', () => {
  it('历史读取携带身份，只请求 GET 且不订阅事件', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ apiVersion: 'v1', tasks: [] }));
    const client = createTaskApiClient({ fetchImpl, getAuthHeaders: () => ({ Authorization: 'Bearer valid' }) });
    expect(await client.listTasks()).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe('/api/v1/tasks?newestFirst=true&limit=100');
    expect(init?.method).toBe('GET');
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer valid');
  });

  it('服务不可用时返回可展示的中文错误，不执行任何离线计算回退', async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError('连接被拒绝'); });
    const client = createTaskApiClient({ fetchImpl });

    await expect(client.listTasks())
      .rejects.toMatchObject({ code: 'TASK_API_UNAVAILABLE', retryable: true, message: expect.stringMatching(/无法连接任务服务/) });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('认证失败保持 401/403 诊断，不把权限错误转换为离线成功', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      apiVersion: 'v1',
      error: { code: 'PERMISSION_DENIED', chineseCode: '权限不足', message: '当前身份没有执行该权限。' },
    }, 403));
    const client = createTaskApiClient({ fetchImpl, getAuthHeaders: () => ({ Authorization: 'Bearer expired' }) });

    await expect(client.listTasks())
      .rejects.toMatchObject({ status: 403, code: 'PERMISSION_DENIED', chineseCode: '权限不足', retryable: false });
  });

  it.each(['createTask', 'watchTask', 'streamTaskEvents', 'cancelTask', 'retryTask', 'analyzeTaskScenario', 'analyzeTaskSensitivity'])('计算接口 %s 已移除', name => {
    expect(createTaskApiClient()).not.toHaveProperty(name);
  });

  it('拒绝损坏的历史响应', async () => {
    const client = createTaskApiClient({ fetchImpl: async () => jsonResponse({ apiVersion: 'v9', tasks: [] }) });
    await expect(client.listTasks()).rejects.toMatchObject({ code: 'UNSUPPORTED_API_VERSION' });
  });
});
