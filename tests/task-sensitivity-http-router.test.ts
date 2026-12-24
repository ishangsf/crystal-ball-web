import { describe, expect, it, vi } from 'vitest';
import { createTaskHttpRouter } from '../server/taskHttpRouter';
import { InMemoryTaskRepository, InMemorySimulationResultStore, TaskApplicationService } from '../src/platform';

describe('已移除的 sensitivities 接口', () => {
  it.each(['analyst', 'model_designer', 'system_administrator'])('拒绝 %s 对历史任务重新计算，且不读取样本', async role => {
    const service = new TaskApplicationService(new InMemoryTaskRepository());
    const store = new InMemorySimulationResultStore();
    const lookup = vi.spyOn(service, 'get');
    const read = vi.spyOn(store, 'get');
    const router = createTaskHttpRouter(service, store);
    const headers = { 'x-principal-id': 'reader', 'x-principal-roles': role };
    const pathname = '/api/v1/tasks/archive/sensitivities';
    for (const method of ['POST', 'PUT', 'PATCH']) {
      const response = await router({ method, pathname, headers, body: { apiVersion: 'v1' } });
      expect(response).toMatchObject({ status: 405, body: { error: { code: 'METHOD_NOT_ALLOWED' } } });
    }
    expect((await router({ method: 'GET', pathname, headers })).status).toBe(404);
    expect(lookup).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });
});
