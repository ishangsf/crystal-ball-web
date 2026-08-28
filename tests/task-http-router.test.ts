import { describe, expect, it } from 'vitest';
import { InMemorySimulationResultStore, InMemoryTaskRepository, TaskApplicationService } from '../src/platform';
import { createTaskHttpRouter } from '../server/taskHttpRouter';

const designerHeaders = {
  'x-principal-id': 'designer-1',
  'x-principal-name': '%E6%A8%A1%E5%9E%8B%E8%AE%BE%E8%AE%A1%E8%80%85%E7%94%B2',
  'x-principal-roles': 'model_designer',
};

const auditorHeaders = {
  'x-principal-id': 'auditor-1',
  'x-principal-roles': 'auditor',
};

function createRouter() {
  let sequence = 0;
  const repository = new InMemoryTaskRepository({
    clock: () => '2026-08-11T00:00:00.000Z',
    idGenerator: (kind) => `${kind}-${++sequence}`,
  });
  return createTaskHttpRouter(new TaskApplicationService(repository));
}

function createRouterWithResults() {
  let sequence = 0;
  const repository = new InMemoryTaskRepository({ idGenerator: (kind) => `${kind}-${++sequence}` });
  const results = new InMemorySimulationResultStore();
  const service = new TaskApplicationService(repository);
  return { router: createTaskHttpRouter(service, results), results, service };
}

const createBody = {
  apiVersion: 'v1',
  id: 'http-task',
  project: { id: 'project-1', version: '1' },
  model: { id: 'model-1', version: '1.3.0' },
  randomSeed: 20260811,
  requestedTrials: 100,
};

describe('任务 HTTP 路由', () => {
  it('创建、查询和取消任务并返回统一 v1 DTO', async () => {
    const router = createRouter();
    const created = await router({ method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders, body: createBody });
    expect(created).toMatchObject({ status: 201, body: { apiVersion: 'v1', task: { id: 'http-task', status: 'queued' } } });

    const loaded = await router({ method: 'GET', pathname: '/api/v1/tasks/http-task', headers: auditorHeaders });
    expect(loaded).toMatchObject({ status: 200, body: { task: { id: 'http-task' }, auditTrail: [{ action: 'task.created' }] } });

    const cancelled = await router({
      method: 'POST', pathname: '/api/v1/tasks/http-task/cancel', headers: designerHeaders,
      body: { apiVersion: 'v1', reason: '用户停止计算' },
    });
    expect(cancelled).toMatchObject({ status: 200, body: { task: { status: 'cancelled', cancellation: { requestedBy: 'designer-1' } } } });
  });

  it('阻止越权创建并返回中文权限错误', async () => {
    const response = await createRouter()({ method: 'POST', pathname: '/api/v1/tasks', headers: auditorHeaders, body: createBody });
    expect(response).toMatchObject({ status: 403, body: { error: { code: 'PERMISSION_DENIED', chineseCode: '权限不足' } } });
  });

  it('安全解码 UTF-8 中文身份名称并拒绝控制字符', async () => {
    const router = createRouter();
    await router({ method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders, body: createBody });
    const loaded = await router({ method: 'GET', pathname: '/api/v1/tasks/http-task', headers: auditorHeaders });
    expect(loaded).toMatchObject({
      status: 200,
      body: { auditTrail: [{ actor: { id: 'designer-1', displayName: '模型设计者甲' } }] },
    });

    const invalid = await router({
      method: 'GET', pathname: '/api/v1/tasks',
      headers: { ...auditorHeaders, 'x-principal-name': 'name%0Ainjected' },
    });
    expect(invalid).toMatchObject({
      status: 400,
      body: { error: { code: 'INVALID_TASK_INPUT', message: 'x-principal-name 不能包含控制字符。' } },
    });
  });

  it('校验请求字段、处理未知端点和健康查询', async () => {
    const router = createRouter();
    expect(await router({ method: 'GET', pathname: '/health' })).toEqual(expect.objectContaining({ status: 200, body: { status: 'healthy', apiVersion: 'v1' } }));
    expect(await router({ method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders, body: { apiVersion: 'v9' } })).toMatchObject({ status: 400, body: { error: { code: 'REQUEST_VALIDATION_FAILED' } } });
    expect(await router({ method: 'GET', pathname: '/api/v1/unknown', headers: auditorHeaders })).toMatchObject({ status: 404 });
  });

  it('直接路由调用拒绝缺少或未知身份角色，并返回中文输入诊断', async () => {
    const router = createRouter();
    const missingRoles = await router({
      method: 'GET', pathname: '/api/v1/tasks',
      headers: { 'x-principal-id': 'attacker-without-role' },
    });
    expect(missingRoles).toMatchObject({
      status: 400,
      body: { error: { code: 'INVALID_TASK_INPUT', message: 'x-principal-roles 必须包含至少一个受支持角色。' } },
    });

    const unknownRole = await router({
      method: 'GET', pathname: '/api/v1/tasks',
      headers: { 'x-principal-id': 'attacker-with-root', 'x-principal-roles': 'root' },
    });
    expect(unknownRole).toMatchObject({
      status: 400,
      body: { error: { code: 'INVALID_TASK_INPUT', message: 'x-principal-roles 必须包含至少一个受支持角色。' } },
    });
  });

  it('仅向成功完成的任务按权限读取独立仿真结果', async () => {
    const fixture = createRouterWithResults();
    const created = await fixture.router({ method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders, body: createBody });
    expect(created.status).toBe(201);
    await expect(fixture.router({ method: 'GET', pathname: '/api/v1/tasks/http-task/result', headers: auditorHeaders })).resolves.toMatchObject({ status: 404 });
    await fixture.results.put({
      contractVersion: 'v1', taskId: 'http-task', model: createBody.model,
      createdAt: '2026-08-11T00:00:00.000Z',
      result: {
        engineVersion: '0.1.0', samplingMethod: 'monte-carlo', modelId: 'model-1', modelName: '模型',
        seed: 20260811, requestedTrials: 100, completedTrials: 100, calculationErrors: 0, durationMs: 1,
        assumptions: {}, forecasts: {},
      },
    });
    await expect(fixture.router({ method: 'GET', pathname: '/api/v1/tasks/http-task/result', headers: auditorHeaders })).resolves.toMatchObject({
      status: 404,
      body: { error: { message: '任务尚未成功完成，结果不可用。' } },
    });
    await fixture.service.transition({ id: 'worker-http', roles: ['system_administrator'] }, 'http-task', { toStatus: 'running' });
    await fixture.service.recordProgress({ id: 'worker-http', roles: ['system_administrator'] }, 'http-task', {
      completedTrials: 100,
      errorCount: 0,
    });
    await fixture.service.transition({ id: 'worker-http', roles: ['system_administrator'] }, 'http-task', { toStatus: 'succeeded' });
    await expect(fixture.router({ method: 'GET', pathname: '/api/v1/tasks/http-task/result', headers: auditorHeaders })).resolves.toMatchObject({
      status: 200, body: { result: { taskId: 'http-task', result: { completedTrials: 100 } } },
    });
  });

  it.each([
    ['模型版本', { model: { id: 'model-1', version: 'wrong-version' } }],
    ['结果模型', { result: { modelId: 'wrong-model' } }],
    ['随机种子', { result: { seed: 7 } }],
    ['请求试验数', { result: { requestedTrials: 99 } }],
    ['完成试验数', { result: { completedTrials: 99 } }],
    ['计算错误数', { result: { calculationErrors: 1 } }],
  ])('拒绝与成功任务%s不一致的残留结果', async (_label, mismatch) => {
    const fixture = createRouterWithResults();
    await fixture.router({ method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders, body: createBody });
    await fixture.service.transition({ id: 'worker-http', roles: ['system_administrator'] }, 'http-task', { toStatus: 'running' });
    await fixture.service.recordProgress({ id: 'worker-http', roles: ['system_administrator'] }, 'http-task', {
      completedTrials: 100,
      errorCount: 0,
    });
    await fixture.service.transition({ id: 'worker-http', roles: ['system_administrator'] }, 'http-task', { toStatus: 'succeeded' });
    const baseResult = {
      engineVersion: '0.1.0', samplingMethod: 'monte-carlo' as const, modelId: 'model-1', modelName: '模型',
      seed: 20260811, requestedTrials: 100, completedTrials: 100, calculationErrors: 0, durationMs: 1,
      assumptions: {}, forecasts: {},
    };
    await fixture.results.put({
      contractVersion: 'v1',
      taskId: 'http-task',
      model: { ...createBody.model, ...mismatch.model },
      createdAt: '2026-08-11T00:00:00.000Z',
      result: { ...baseResult, ...mismatch.result },
    });

    await expect(fixture.router({ method: 'GET', pathname: '/api/v1/tasks/http-task/result', headers: auditorHeaders })).resolves.toMatchObject({
      status: 404,
      body: { error: { message: '任务结果与当前任务谱系不一致，结果不可用。' } },
    });
  });

  it('仅允许终态任务重试并保留谱系', async () => {
    const router = createRouter();
    await router({ method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders, body: createBody });
    await router({ method: 'POST', pathname: '/api/v1/tasks/http-task/cancel', headers: designerHeaders, body: { apiVersion: 'v1', reason: '重试前取消' } });
    const retried = await router({ method: 'POST', pathname: '/api/v1/tasks/http-task/retry', headers: designerHeaders, body: { apiVersion: 'v1', id: 'http-task-retry' } });
    expect(retried).toMatchObject({ status: 201, body: { task: { id: 'http-task-retry', lineage: { rootTaskId: 'http-task', parentTaskId: 'http-task', attempt: 2 } } } });
  });

  it('按状态、项目、排序和数量查询任务列表', async () => {
    const router = createRouter();
    await router({
      method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders,
      body: { ...createBody, id: 'list-task-1', project: { id: 'project-list', version: '1' } },
    });
    await router({
      method: 'POST', pathname: '/api/v1/tasks', headers: designerHeaders,
      body: { ...createBody, id: 'list-task-2', project: { id: 'project-list', version: '2' } },
    });
    await router({
      method: 'POST', pathname: '/api/v1/tasks/list-task-2/cancel', headers: designerHeaders,
      body: { apiVersion: 'v1', reason: '用于列表状态筛选' },
    });

    const queued = await router({
      method: 'GET', pathname: '/api/v1/tasks', headers: auditorHeaders,
      query: { projectId: 'project-list', status: ['queued'], newestFirst: 'true', limit: '1' },
    });

    expect(queued).toMatchObject({
      status: 200,
      body: { apiVersion: 'v1', tasks: [{ id: 'list-task-1', status: 'queued' }] },
    });
  });

  it('拒绝未知、重复或越界的任务列表查询参数并返回字段诊断', async () => {
    const response = await createRouter()({
      method: 'GET', pathname: '/api/v1/tasks', headers: auditorHeaders,
      query: { status: 'completed', newestFirst: ['true', 'false'], limit: '0', unknown: 'value' },
    });

    expect(response).toMatchObject({ status: 400, body: { error: { code: 'REQUEST_VALIDATION_FAILED' } } });
    expect((response.body as { error: { fieldErrors: Array<{ field: string }> } }).error.fieldErrors.map((error) => error.field))
      .toEqual(expect.arrayContaining(['status', 'newestFirst', 'limit', 'unknown']));
  });

  it('未知服务异常返回 500 且不泄露数据库或连接信息', async () => {
    class FailingTaskRepository extends InMemoryTaskRepository {
      override async list(): Promise<never> {
        throw new Error('postgres://sensitive-value@database/prod');
      }
    }
    const repository = new FailingTaskRepository();
    const router = createTaskHttpRouter(new TaskApplicationService(repository));

    const response = await router({ method: 'GET', pathname: '/api/v1/tasks', headers: auditorHeaders });

    expect(response).toMatchObject({
      status: 500,
      body: {
        error: {
          code: 'INTERNAL_CONTRACT_ERROR',
          chineseCode: '平台合同错误',
          message: '平台合同处理失败。',
        },
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('sensitive-value');
  });
});
