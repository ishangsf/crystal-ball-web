import { PlatformDomainError } from './errors';
import type { JsonObject } from './serialization';
import type { SimulationTask } from './task';
import type { SqlQueryPort } from './postgresTaskQueue';

export function taskOwner(metadata?: JsonObject): string | undefined {
  const owner = (metadata?._access as { ownerId?: unknown } | undefined)?.ownerId;
  return typeof owner === 'string' ? owner : undefined;
}
export function assertPendingTaskBudget(tasks: Iterable<SimulationTask>, projectId: string, owner: string | undefined): void {
  if (!owner) return;
  let userCount = 0; let projectCount = 0;
  for (const task of tasks) if (['queued', 'running', 'paused'].includes(task.status)) {
    if (taskOwner(task.metadata) === owner) userCount++;
    if (task.project.id === projectId) projectCount++;
  }
  assertCounts(userCount, projectCount);
}
export async function lockTaskAdmission(database: SqlQueryPort): Promise<void> {
  // One database-wide short transaction lock serializes admission across API replicas.
  await database.query('LOCK TABLE cbw_tasks IN SHARE ROW EXCLUSIVE MODE');
}
export async function assertDatabaseTaskBudget(database: SqlQueryPort, projectId: string, owner: string | undefined): Promise<void> {
  if (!owner) return;
  const result = await database.query<{ user_count: unknown; project_count: unknown }>(`
    SELECT SUM(CASE WHEN task_record->'metadata'->'_access'->>'ownerId' = $2 THEN 1 ELSE 0 END) AS user_count,
           SUM(CASE WHEN project_id = $1 THEN 1 ELSE 0 END) AS project_count
    FROM cbw_tasks WHERE status IN ('queued', 'running', 'paused')
  `, [projectId, owner]);
  if (!result.rows[0]) throw new PlatformDomainError('INVALID_TASK_INPUT', '无法读取任务准入配额。');
  assertCounts(Number(result.rows[0].user_count), Number(result.rows[0].project_count));
}
function assertCounts(userCount: number, projectCount: number): void {
  if (!Number.isSafeInteger(userCount) || !Number.isSafeInteger(projectCount) || userCount < 0 || projectCount < 0 || userCount >= 16 || projectCount >= 64) throw new PlatformDomainError('INVALID_TASK_INPUT', '待处理任务超过用户 16 个或项目 64 个的配额，或配额数据无效。');
}
