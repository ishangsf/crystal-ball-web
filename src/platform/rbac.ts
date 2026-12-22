export const PLATFORM_ROLES = ['model_designer', 'analyst', 'auditor', 'system_administrator'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const PLATFORM_ROLE_LABELS: Readonly<Record<PlatformRole, string>> = {
  model_designer: '模型设计者',
  analyst: '分析人员',
  auditor: '审核人员',
  system_administrator: '系统管理员',
};

export const PLATFORM_PERMISSIONS = [
  'project:read',
  'project:write',
  'model:read',
  'model:write',
  'task:create',
  'task:read',
  'task:control',
  'audit:read',
  'platform:admin',
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

/** A caller identity supplied by a future authentication adapter. */
export type PlatformPrincipal = {
  id: string;
  roles: readonly PlatformRole[];
  organizationId?: string;
};

const ROLE_PERMISSIONS: Readonly<Record<PlatformRole, readonly PlatformPermission[]>> = {
  model_designer: ['project:read', 'project:write', 'model:read', 'model:write', 'task:create', 'task:read', 'task:control'],
  analyst: ['project:read', 'model:read', 'task:create', 'task:read', 'task:control'],
  auditor: ['project:read', 'model:read', 'task:read', 'audit:read'],
  system_administrator: PLATFORM_PERMISSIONS,
};

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && (PLATFORM_ROLES as readonly string[]).includes(value);
}

export function isPlatformPermission(value: unknown): value is PlatformPermission {
  return typeof value === 'string' && (PLATFORM_PERMISSIONS as readonly string[]).includes(value);
}

/** Returns the union of permissions, in stable declaration order. */
export function permissionsForRoles(roles: readonly PlatformRole[]): PlatformPermission[] {
  const assigned = new Set(roles);
  return PLATFORM_PERMISSIONS.filter((permission) =>
    PLATFORM_ROLES.some((role) => assigned.has(role) && ROLE_PERMISSIONS[role].includes(permission)),
  );
}

/** Minimal RBAC decision point for HTTP, worker, and audit adapters. */
export function hasPermission(principal: Pick<PlatformPrincipal, 'roles'>, permission: PlatformPermission): boolean {
  return permissionsForRoles(principal.roles).includes(permission);
}
