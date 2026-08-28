import {
  PLATFORM_HTTP_API_VERSION,
  PlatformDomainError,
  TaskApplicationService,
  createApiErrorEnvelope,
  createTaskListResponse,
  createTaskQueryResponse,
  createTaskResultResponse,
  type SimulationResultStore,
  type TaskResultResponseDto,
  toApiErrorEnvelope,
  toTaskCancellationInput,
  toTaskCreateInput,
  toTaskRetryCommand,
  validateTaskCancelRequest,
  validateTaskCreateRequest,
  validateTaskListQuery,
  validateTaskRetryRequest,
  type PlatformRole,
  type SimulationTask,
  type TaskServicePrincipal,
  isPlatformRole,
} from '../src/platform';

export type TaskHttpRequest = {
  method: string;
  pathname: string;
  body?: unknown;
  headers?: Record<string, string | undefined>;
  query?: Record<string, string | readonly string[] | undefined>;
  principal?: TaskServicePrincipal;
};

export type TaskHttpResponse = {
  status: number;
  headers: Record<string, string>;
  body: unknown;
};

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export function createTaskHttpRouter(service: TaskApplicationService, results?: SimulationResultStore) {
  return async (request: TaskHttpRequest): Promise<TaskHttpResponse> => {
    try {
      if (request.method === 'GET' && request.pathname === '/health') {
        return json(200, { status: 'healthy', apiVersion: PLATFORM_HTTP_API_VERSION });
      }
      const principal = request.principal ?? readTaskHttpPrincipal(request.headers ?? {});
      if (request.method === 'GET' && request.pathname === '/api/v1/tasks') {
        const validation = validateTaskListQuery(request.query);
        if (!validation.ok) return json(400, validation.error);
        return json(200, createTaskListResponse(await service.list(principal, validation.value)));
      }
      if (request.method === 'POST' && request.pathname === '/api/v1/tasks') {
        const validation = validateTaskCreateRequest(request.body);
        if (!validation.ok) return json(400, validation.error);
        return json(201, createTaskQueryResponse(await service.create(principal, toTaskCreateInput(validation.value))));
      }
      const resultMatch = request.pathname.match(/^\/api\/v1\/tasks\/([^/]+)\/result$/);
      if (resultMatch) {
        if (request.method !== 'GET') {
          return json(405, { apiVersion: PLATFORM_HTTP_API_VERSION, error: { code: 'METHOD_NOT_ALLOWED', chineseCode: '请求方法不支持', message: '该端点不支持当前请求方法。' } });
        }
        if (!results) return json(503, createApiErrorEnvelope('INTERNAL_CONTRACT_ERROR', { message: '当前运行时未配置结果存储。' }));
        const taskId = decodeURIComponent(resultMatch[1]);
        const task = await service.get(principal, taskId);
        if (!task) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND'));
        if (task.status !== 'succeeded') {
          return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '任务尚未成功完成，结果不可用。' }));
        }
        const result = await results.get(taskId);
        if (!result) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '任务结果尚未生成。' }));
        if (!resultMatchesTask(result, task)) {
          return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '任务结果与当前任务谱系不一致，结果不可用。' }));
        }
        return json(200, createTaskResultResponse(result) satisfies TaskResultResponseDto);
      }
      const match = request.pathname.match(/^\/api\/v1\/tasks\/([^/]+)(?:\/(cancel|retry))?$/);
      if (!match) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND', { message: '未找到请求的任务服务端点。' }));
      const taskId = decodeURIComponent(match[1]);
      const action = match[2];
      if (request.method === 'GET' && !action) {
        const loaded = await service.getWithAuditTrail(principal, taskId);
        if (!loaded) return json(404, createApiErrorEnvelope('TASK_NOT_FOUND'));
        return json(200, createTaskQueryResponse(loaded.task, loaded.auditTrail.length ? loaded.auditTrail : undefined));
      }
      if (request.method === 'POST' && action === 'cancel') {
        const validation = validateTaskCancelRequest(request.body);
        if (!validation.ok) return json(400, validation.error);
        return json(200, createTaskQueryResponse(await service.cancel(principal, taskId, toTaskCancellationInput(validation.value))));
      }
      if (request.method === 'POST' && action === 'retry') {
        const validation = validateTaskRetryRequest(request.body);
        if (!validation.ok) return json(400, validation.error);
        return json(201, createTaskQueryResponse(await service.retry(principal, taskId, toTaskRetryCommand(validation.value))));
      }
      return json(405, { apiVersion: PLATFORM_HTTP_API_VERSION, error: { code: 'METHOD_NOT_ALLOWED', chineseCode: '请求方法不支持', message: '该端点不支持当前请求方法。' } });
    } catch (error) {
      const envelope = toApiErrorEnvelope(error);
      const status = envelope.error.code === 'PERMISSION_DENIED' ? 403
        : envelope.error.code === 'TASK_NOT_FOUND' ? 404
          : envelope.error.code === 'TASK_ALREADY_EXISTS' ? 409
            : envelope.error.code === 'INTERNAL_CONTRACT_ERROR' ? 500
              : 400;
      return json(status, envelope);
    }
  };
}

function resultMatchesTask(
  result: TaskResultResponseDto['result'],
  task: SimulationTask,
): boolean {
  return result.taskId === task.id
    && result.model.id === task.model.id
    && result.model.version === task.model.version
    && result.result.modelId === task.model.id
    && result.result.requestedTrials === task.requestedTrials
    && result.result.completedTrials === task.completedTrials
    && result.result.calculationErrors === task.errorCount
    && result.result.seed === task.randomSeed;
}

export function readTaskHttpPrincipal(headers: Record<string, string | undefined>): TaskServicePrincipal {
  const id = headers['x-principal-id']?.trim();
  const roles = headers['x-principal-roles']?.split(',').map((value) => value.trim()).filter(Boolean) as PlatformRole[] | undefined;
  if (!roles?.length || roles.some((role) => !isPlatformRole(role))) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'x-principal-roles 必须包含至少一个受支持角色。');
  }
  const displayName = decodePrincipalName(headers['x-principal-name']);
  return {
    id: id || 'anonymous',
    roles,
    ...(displayName === undefined ? {} : { displayName }),
  };
}

function decodePrincipalName(value: string | undefined): string | undefined {
  const encoded = value?.trim();
  if (!encoded) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'x-principal-name 必须是有效的 UTF-8 百分号编码。');
  }
  if (!decoded.trim() || [...decoded].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127;
  })) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', 'x-principal-name 不能包含控制字符。');
  }
  return decoded.trim();
}

function json(status: number, body: unknown): TaskHttpResponse {
  return { status, headers: JSON_HEADERS, body };
}
