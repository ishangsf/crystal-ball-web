import type { AuditActor, TaskAuditEvent } from '../audit';
import { PlatformDomainError } from '../errors';
import { isAtomicTaskQueueRepository } from '../inMemoryTaskRepository';
import type {
  CancelTaskCommand,
  CreateTaskCommand,
  RetryTaskCommand,
  TaskProgressCommand,
  TaskQuery,
  TaskRepository,
  TaskStatusTransitionCommand,
} from '../inMemoryTaskRepository';
import { hasPermission, type PlatformPermission, type PlatformPrincipal } from '../rbac';
import type { QueueLease, TaskQueuePort } from '../queue';
import type { SimulationResultStore } from '../results';
import type { SimulationTask, TaskErrorDiagnosticInput, TaskId } from '../task';
import type { VersionReferenceValidator } from './versionService';

export type TaskServicePrincipal = PlatformPrincipal & {
  displayName?: string;
};

export type TaskWithAuditTrail = {
  task: SimulationTask;
  auditTrail: TaskAuditEvent[];
};

export type TaskStreamCursor = {
  task: SimulationTask;
  latestEvent?: TaskAuditEvent;
};

/** Application boundary shared by future HTTP, queue and worker adapters. */
export class TaskApplicationService {
  constructor(
    private readonly repository: TaskRepository,
    private readonly queue?: TaskQueuePort,
    private readonly versionValidator?: VersionReferenceValidator,
    private readonly resultStore?: SimulationResultStore,
  ) {}

  async create(principal: TaskServicePrincipal, command: Omit<CreateTaskCommand, 'actor'>): Promise<SimulationTask> {
    requirePermission(principal, 'task:create');
    await this.versionValidator?.assertTaskReferences(command.project, command.model);
    const task = await this.repository.create({ ...command, actor: toAuditActor(principal) });
    if (!isAtomicTaskQueueRepository(this.repository)) await this.queue?.enqueue(task.id);
    return task;
  }

  async get(principal: TaskServicePrincipal, taskId: TaskId): Promise<SimulationTask | undefined> {
    requirePermission(principal, 'task:read');
    return await this.repository.get(taskId);
  }

  async list(principal: TaskServicePrincipal, query: TaskQuery = {}): Promise<SimulationTask[]> {
    requirePermission(principal, 'task:read');
    return await this.repository.list(query);
  }

  async transition(principal: TaskServicePrincipal, taskId: TaskId, command: Omit<TaskStatusTransitionCommand, 'actor'>): Promise<SimulationTask> {
    requirePermission(principal, 'task:control');
    const task = await this.repository.transition(taskId, { ...command, actor: toAuditActor(principal) });
    await this.deleteNonSuccessResult(task);
    return task;
  }

  async recordProgress(principal: TaskServicePrincipal, taskId: TaskId, command: Omit<TaskProgressCommand, 'actor'>): Promise<SimulationTask> {
    requirePermission(principal, 'task:control');
    return await this.repository.recordProgress(taskId, { ...command, actor: toAuditActor(principal) });
  }

  async cancel(principal: TaskServicePrincipal, taskId: TaskId, command: Omit<CancelTaskCommand, 'actor' | 'requestedBy'>): Promise<SimulationTask> {
    requirePermission(principal, 'task:control');
    const task = await this.repository.cancel(taskId, {
      ...command,
      requestedBy: principal.id,
      actor: toAuditActor(principal),
    });
    await this.deleteNonSuccessResult(task);
    if (!isAtomicTaskQueueRepository(this.repository)) await this.queue?.cancel(taskId);
    return task;
  }

  async retry(principal: TaskServicePrincipal, taskId: TaskId, command: Omit<RetryTaskCommand, 'actor'> = {}): Promise<SimulationTask> {
    requirePermission(principal, 'task:control');
    const source = await this.repository.get(taskId);
    const task = await this.repository.retry(taskId, { ...command, actor: toAuditActor(principal) });
    if (source?.status === 'cancelled' || source?.status === 'failed') await this.deleteResult(source.id);
    if (!isAtomicTaskQueueRepository(this.repository)) await this.queue?.enqueue(task.id);
    return task;
  }

  async completeLeasedExecution(
    principal: TaskServicePrincipal,
    taskId: TaskId,
    lease: QueueLease,
  ): Promise<SimulationTask> {
    requirePermission(principal, 'task:control');
    if (isAtomicTaskQueueRepository(this.repository)) {
      return await this.repository.completeLeasedExecution(taskId, lease, { actor: toAuditActor(principal) });
    }
    const queue = requireQueue(this.queue);
    const task = await this.repository.transition(taskId, { toStatus: 'succeeded', actor: toAuditActor(principal) });
    await queue.complete(lease);
    return task;
  }

  async failLeasedExecution(
    principal: TaskServicePrincipal,
    taskId: TaskId,
    lease: QueueLease,
    error: TaskErrorDiagnosticInput,
  ): Promise<SimulationTask> {
    requirePermission(principal, 'task:control');
    if (isAtomicTaskQueueRepository(this.repository)) {
      const task = await this.repository.failLeasedExecution(taskId, lease, error, { actor: toAuditActor(principal) });
      await this.deleteNonSuccessResult(task);
      return task;
    }
    const queue = requireQueue(this.queue);
    const task = await this.repository.transition(taskId, { toStatus: 'failed', error, actor: toAuditActor(principal) });
    await queue.complete(lease);
    await this.deleteNonSuccessResult(task);
    return task;
  }

  async getWithAuditTrail(principal: TaskServicePrincipal, taskId: TaskId): Promise<TaskWithAuditTrail | undefined> {
    requirePermission(principal, 'task:read');
    const task = await this.repository.get(taskId);
    if (!task) return undefined;
    const auditTrail = hasPermission(principal, 'audit:read')
      ? await this.repository.getAuditTrail(taskId)
      : [];
    return { task, auditTrail };
  }

  /**
   * Returns only the newest audit cursor needed to project a task stream.
   * Task readers may consume the sanitized stream without audit-log access.
   */
  async getStreamCursor(principal: TaskServicePrincipal, taskId: TaskId): Promise<TaskStreamCursor | undefined> {
    requirePermission(principal, 'task:read');
    const task = await this.repository.get(taskId);
    if (!task) return undefined;
    const [latestEvent] = await this.repository.listAuditEvents({ taskId, newestFirst: true, limit: 1 });
    return { task, ...(latestEvent === undefined ? {} : { latestEvent }) };
  }

  private async deleteNonSuccessResult(task: SimulationTask): Promise<void> {
    if (task.status === 'cancelled' || task.status === 'failed') await this.deleteResult(task.id);
  }

  private async deleteResult(taskId: TaskId): Promise<void> {
    await this.resultStore?.delete(taskId);
  }
}

export function requirePermission(principal: PlatformPrincipal, permission: PlatformPermission): void {
  if (!principal || typeof principal.id !== 'string' || !principal.id.trim()) {
    throw new PlatformDomainError('INVALID_TASK_INPUT', '调用方身份不能为空。');
  }
  if (!hasPermission(principal, permission)) {
    throw new PlatformDomainError('PERMISSION_DENIED', `调用方“${principal.id}”缺少权限“${permission}”。`);
  }
}

function toAuditActor(principal: TaskServicePrincipal): AuditActor {
  return {
    id: principal.id,
    ...(principal.displayName === undefined ? {} : { displayName: principal.displayName }),
    roles: [...principal.roles],
  };
}

function requireQueue(queue: TaskQueuePort | undefined): TaskQueuePort {
  if (!queue) throw new PlatformDomainError('INVALID_QUEUE_INPUT', '任务应用服务没有配置队列适配器。');
  return queue;
}
