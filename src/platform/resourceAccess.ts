import { PlatformDomainError } from './errors';
import { hasPermission, type PlatformPrincipal } from './rbac';
import type { JsonObject } from './serialization';

export function createResourceAccess(principal: PlatformPrincipal, memberIds: unknown = []): JsonObject {
  if (!Array.isArray(memberIds) || memberIds.length > 1000 || memberIds.some((id) => typeof id !== 'string' || !id.trim())) throw new PlatformDomainError('INVALID_TASK_INPUT', 'access.memberIds 必须是最多 1000 个非空用户标识。');
  return { ownerId: principal.id, organizationId: principal.organizationId ?? null, memberIds: [...new Set(memberIds)] };
}

export function canAccessResource(principal: PlatformPrincipal, access: unknown): boolean {
  if (hasPermission(principal, 'platform:admin')) return true;
  if (!access || typeof access !== 'object' || Array.isArray(access)) return false;
  const value = access as JsonObject;
  if (value.organizationId !== null && value.organizationId !== undefined && value.organizationId !== principal.organizationId) return false;
  return value.ownerId === principal.id || (Array.isArray(value.memberIds) && value.memberIds.includes(principal.id));
}

export function requireResourceAccess(principal: PlatformPrincipal, access: unknown): void {
  if (!canAccessResource(principal, access)) throw new PlatformDomainError('PERMISSION_DENIED', '当前用户没有此项目资源的访问权限。');
}

/** Internal ownership metadata is persisted but never accepted from the client. */
export function publicData(data: JsonObject): JsonObject {
  const output = { ...data };
  delete output._access;
  return output;
}
