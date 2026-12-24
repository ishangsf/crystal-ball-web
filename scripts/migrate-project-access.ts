import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPostgresDatabaseFromEnvironment } from '../server/db/postgres';
import type { SqlQueryPort } from '../src/platform/postgresTaskQueue';

export type ProjectAccessMapping = { projectId: string; ownerId: string; organizationId: string; memberIds: string[] };

export function parseAccessMappings(value: unknown): ProjectAccessMapping[] {
  if (!Array.isArray(value) || !value.length || value.length > 10000) throw new Error('权限映射必须是 1 至 10000 个项目的数组。');
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || ['projectId', 'ownerId', 'organizationId'].some((key) => typeof item[key] !== 'string' || !item[key].trim() || item[key].length > 200)
      || !Array.isArray(item.memberIds) || item.memberIds.length > 1000 || item.memberIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) || seen.has(item.projectId)) throw new Error('项目权限映射字段无效或项目标识重复。');
    seen.add(item.projectId);
  }
  return value;
}

/** Run inside a transaction when applying. Existing ownership is never overwritten. */
export async function migrateLegacyProjectAccess(database: SqlQueryPort, mappings: ProjectAccessMapping[], apply = false): Promise<number> {
  let affected = 0;
  if (apply) {
    await database.query('LOCK TABLE cbw_project_versions IN SHARE ROW EXCLUSIVE MODE');
    await database.query(`CREATE TABLE IF NOT EXISTS cbw_project_access_migrations (
      project_id TEXT NOT NULL, project_version TEXT NOT NULL, access_document JSONB NOT NULL,
      migrated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP, database_operator TEXT NOT NULL DEFAULT CURRENT_USER,
      PRIMARY KEY (project_id, project_version)
    )`);
  }
  for (const mapping of mappings) {
    const records = await database.query<{ project_version: string }>(`SELECT project_version FROM cbw_project_versions WHERE project_id = $1 AND NOT (document ? '_access')`, [mapping.projectId]);
    affected += records.rows.length;
    if (!apply) continue;
    const access = JSON.stringify({ ownerId: mapping.ownerId, organizationId: mapping.organizationId, memberIds: [...new Set(mapping.memberIds)] });
    for (const record of records.rows) {
      await database.query(`UPDATE cbw_project_versions SET document = document || jsonb_build_object('_access', $3::jsonb), revision = revision + 1, updated_at = CURRENT_TIMESTAMP WHERE project_id = $1 AND project_version = $2 AND NOT (document ? '_access')`, [mapping.projectId, record.project_version, access]);
      await database.query(`INSERT INTO cbw_project_access_migrations(project_id, project_version, access_document) VALUES ($1, $2, $3::jsonb)`, [mapping.projectId, record.project_version, access]);
    }
  }
  return affected;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) throw new Error('用法：pnpm exec tsx scripts/migrate-project-access.ts 映射.json [--apply]；默认只预览。');
  const mappings = parseAccessMappings(JSON.parse(await readFile(path, 'utf8')));
  const database = createPostgresDatabaseFromEnvironment(process.env);
  if (!database) throw new Error('需要配置 CBW_DATABASE_URL。');
  try {
    const apply = process.argv.includes('--apply');
    const count = apply ? await database.runInTransaction((transaction) => migrateLegacyProjectAccess(transaction, mappings, true)) : await migrateLegacyProjectAccess(database, mappings);
    process.stdout.write(`${apply ? '已迁移' : '预览待迁移'} ${count} 个历史项目版本。\n`);
  } finally { await database.close(); }
}
