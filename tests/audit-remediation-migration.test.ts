import { describe, expect, it } from 'vitest';
import { migrateLegacyProjectAccess, parseAccessMappings } from '../scripts/migrate-project-access';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

describe('历史资源权限升级', () => {
  const mapping = [{ projectId: 'p', ownerId: 'owner', organizationId: 'org', memberIds: ['member'] }];
  function database() {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const port: SqlQueryPort = { async query<T extends Record<string, unknown>>(sql: string, values: unknown[] = []) { calls.push({ sql, values }); return { rows: (sql.startsWith('SELECT') ? [{ project_version: '1' }] : []) as unknown as T[], rowCount: sql.startsWith('SELECT') ? 1 : 0 }; } };
    return { calls, port };
  }
  it('默认仅查询，不修改项目或创建迁移表', async () => {
    const db = database();
    expect(await migrateLegacyProjectAccess(db.port, mapping)).toBe(1);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toContain("NOT (document ? '_access')");
  });
  it('显式应用时锁定准入，只补缺失 ACL 并写迁移记录', async () => {
    const db = database();
    await migrateLegacyProjectAccess(db.port, mapping, true);
    expect(db.calls[0].sql).toContain('LOCK TABLE');
    const update = db.calls.find((call) => call.sql.startsWith('UPDATE'))!;
    expect(update.sql).toContain("NOT (document ? '_access')");
    expect(JSON.parse(update.values[2] as string)).toEqual({ ownerId: 'owner', organizationId: 'org', memberIds: ['member'] });
    expect(db.calls.some((call) => call.sql.startsWith('INSERT INTO cbw_project_access_migrations'))).toBe(true);
  });
  it('拒绝缺失组织、无效成员和重复项目映射', () => {
    expect(() => parseAccessMappings([{ ...mapping[0], organizationId: '' }])).toThrow();
    expect(() => parseAccessMappings([...mapping, ...mapping])).toThrow();
    expect(() => parseAccessMappings([{ ...mapping[0], memberIds: [null] }])).toThrow();
    expect(parseAccessMappings(mapping)).toEqual(mapping);
  });
});
