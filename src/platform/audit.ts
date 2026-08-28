import { PlatformDomainError } from './errors';
import { isPlatformRole, type PlatformRole } from './rbac';
import { cloneSerializable, assertJsonObject, type JsonObject } from './serialization';
import { isTaskStatus, type TaskId, type TaskStatus } from './task';

export const TASK_AUDIT_ACTIONS = [
  'task.created',
  'task.status-changed',
  'task.progress-recorded',
  'task.cancelled',
  'task.retry-created',
] as const;
export type TaskAuditAction = (typeof TASK_AUDIT_ACTIONS)[number];

/** Snapshot of the caller identity at the time an event was appended. */
export type AuditActor = {
  id: string;
  displayName?: string;
  roles?: PlatformRole[];
};

/**
 * Immutable-by-contract event. The in-memory log clones on append and query
 * so callers cannot edit historical records by keeping object references.
 */
export type TaskAuditEvent = {
  id: string;
  occurredAt: string;
  action: TaskAuditAction;
  taskId: TaskId;
  rootTaskId: TaskId;
  attempt: number;
  actor?: AuditActor;
  previousStatus?: TaskStatus;
  status?: TaskStatus;
  data?: JsonObject;
};

export type AuditEventQuery = {
  taskId?: TaskId;
  rootTaskId?: TaskId;
  actions?: readonly TaskAuditAction[];
  actorId?: string;
  statuses?: readonly TaskStatus[];
  newestFirst?: boolean;
  limit?: number;
};

/** Database-friendly contract for an append-only audit adapter. */
export interface AuditEventRepository {
  append(event: TaskAuditEvent): Promise<TaskAuditEvent>;
  query(query?: AuditEventQuery): Promise<TaskAuditEvent[]>;
}

/** Pure query helper reusable by in-memory and database-backed adapters. */
export function queryAuditEvents(events: readonly TaskAuditEvent[], query: AuditEventQuery = {}): TaskAuditEvent[] {
  if (query.limit !== undefined && (!Number.isSafeInteger(query.limit) || query.limit < 1)) {
    throw new PlatformDomainError('INVALID_AUDIT_QUERY', '审计查询的 limit 必须是大于 0 的安全整数。');
  }

  const actions = query.actions ? new Set(query.actions) : undefined;
  const statuses = query.statuses ? new Set(query.statuses) : undefined;
  const matched = events.filter((event) => {
    if (query.taskId !== undefined && event.taskId !== query.taskId) return false;
    if (query.rootTaskId !== undefined && event.rootTaskId !== query.rootTaskId) return false;
    if (query.actorId !== undefined && event.actor?.id !== query.actorId) return false;
    if (actions && !actions.has(event.action)) return false;
    if (statuses && !statuses.has(event.status ?? event.previousStatus ?? 'queued')) return false;
    return true;
  });

  if (query.newestFirst) matched.reverse();
  const limited = query.limit === undefined ? matched : matched.slice(0, query.limit);
  return limited.map((event) => cloneSerializable(event));
}

/**
 * A dependency-free, append-only audit implementation. It intentionally has
 * no update or delete operation.
 */
export class InMemoryAuditEventRepository implements AuditEventRepository {
  private readonly events: TaskAuditEvent[] = [];
  private readonly eventIds = new Set<string>();

  async append(event: TaskAuditEvent): Promise<TaskAuditEvent> {
    assertValidTaskAuditEvent(event);
    if (this.eventIds.has(event.id)) {
      throw new PlatformDomainError('DUPLICATE_AUDIT_EVENT', `审计事件“${event.id}”已存在。`);
    }
    const stored = cloneSerializable(event);
    this.events.push(stored);
    this.eventIds.add(stored.id);
    return cloneSerializable(stored);
  }

  async query(query: AuditEventQuery = {}): Promise<TaskAuditEvent[]> {
    return queryAuditEvents(this.events, query);
  }
}

export function assertValidTaskAuditEvent(event: TaskAuditEvent): void {
  assertNonBlankAuditText(event.id, 'audit.id');
  assertNonBlankAuditText(event.occurredAt, 'audit.occurredAt');
  if (Number.isNaN(Date.parse(event.occurredAt))) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', 'audit.occurredAt 必须是有效的 ISO 时间戳。');
  }
  assertNonBlankAuditText(event.taskId, 'audit.taskId');
  assertNonBlankAuditText(event.rootTaskId, 'audit.rootTaskId');
  if (!Number.isSafeInteger(event.attempt) || event.attempt < 1) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', 'audit.attempt 必须是大于 0 的安全整数。');
  }
  if (!(TASK_AUDIT_ACTIONS as readonly string[]).includes(event.action)) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', 'audit.action 不受支持。');
  }
  if (event.previousStatus !== undefined && !isTaskStatus(event.previousStatus)) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', 'audit.previousStatus 不受支持。');
  }
  if (event.status !== undefined && !isTaskStatus(event.status)) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', 'audit.status 不受支持。');
  }
  if (event.actor !== undefined) assertValidAuditActor(event.actor);
  if (event.data !== undefined) assertJsonObject(event.data, 'audit.data');
}

export function assertValidAuditActor(actor: AuditActor): void {
  assertNonBlankAuditText(actor.id, 'audit.actor.id');
  if (actor.displayName !== undefined) assertNonBlankAuditText(actor.displayName, 'audit.actor.displayName');
  if (actor.roles !== undefined && actor.roles.some((role) => !isPlatformRole(role))) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', 'audit.actor.roles 包含不支持的角色。');
  }
}

function assertNonBlankAuditText(value: string, fieldName: string): void {
  if (typeof value !== 'string' || !value.trim()) {
    throw new PlatformDomainError('INVALID_AUDIT_EVENT', `${fieldName} 不能为空。`);
  }
}
