import {
  PlatformDomainError,
  VersionApplicationService,
  cloneSerializable,
  isJsonValue,
  type JsonObject,
  type TaskServicePrincipal,
  type VersionedEntityReference,
} from '../src/platform';
import { parseOpenModelDocument } from '../src/model/openModel';

export type VersionHttpResult = { status: number; body: unknown };

export async function routeVersionRequest(
  method: string,
  pathname: string,
  query: URLSearchParams,
  body: unknown,
  principal: TaskServicePrincipal,
  service: VersionApplicationService,
): Promise<VersionHttpResult | undefined> {
  const projectCollection = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/versions$/);
  const projectItem = pathname.match(/^\/api\/v1\/projects\/([^/]+)\/versions\/([^/]+)$/);
  const modelCollection = pathname.match(/^\/api\/v1\/models\/([^/]+)\/versions$/);
  const modelItem = pathname.match(/^\/api\/v1\/models\/([^/]+)\/versions\/([^/]+)$/);
  if (!projectCollection && !projectItem && !modelCollection && !modelItem) return undefined;

  try {
    if (projectCollection && method === 'POST') {
      const parsed = parseProjectCreate(decode(projectCollection[1]), body);
      return { status: 201, body: versionEnvelope(await service.createProjectVersion(principal, parsed)) };
    }
    if (projectCollection && method === 'GET') {
      const parsedQuery = parseVersionQuery(decode(projectCollection[1]), query);
      return { status: 200, body: versionListEnvelope(await service.listProjectVersions(principal, parsedQuery)) };
    }
    if (projectItem && method === 'GET') {
      const reference = { id: decode(projectItem[1]), version: decode(projectItem[2]) };
      const record = await service.getProjectVersion(principal, reference);
      return record ? { status: 200, body: versionEnvelope(record) } : notFound('未找到指定项目版本。');
    }
    if (modelCollection && method === 'POST') {
      const parsed = parseModelCreate(decode(modelCollection[1]), body);
      return { status: 201, body: versionEnvelope(await service.createModelVersion(principal, parsed)) };
    }
    if (modelCollection && method === 'GET') {
      const parsedQuery = parseVersionQuery(decode(modelCollection[1]), query);
      return { status: 200, body: versionListEnvelope(await service.listModelVersions(principal, parsedQuery)) };
    }
    if (modelItem && method === 'GET') {
      const reference = { id: decode(modelItem[1]), version: decode(modelItem[2]) };
      const record = await service.getModelVersion(principal, reference);
      return record ? { status: 200, body: versionEnvelope(record) } : notFound('未找到指定模型版本。');
    }
    return { status: 405, body: errorEnvelope('METHOD_NOT_ALLOWED', '请求方法不支持', '该版本端点不支持当前请求方法。') };
  } catch (error) {
    const domain = error instanceof PlatformDomainError ? error : undefined;
    const status = domain?.code === 'PERMISSION_DENIED' ? 403
      : domain?.code === 'TASK_ALREADY_EXISTS' ? 409
        : domain ? 400 : 500;
    return {
      status,
      body: errorEnvelope(
        domain?.code ?? 'INTERNAL_CONTRACT_ERROR',
        status === 403 ? '权限不足' : status === 409 ? '版本已存在' : status === 500 ? '平台合同错误' : '版本输入无效',
        domain?.message ?? '版本服务处理失败。',
      ),
    };
  }
}

function parseProjectCreate(id: string, body: unknown) {
  const record = requireObject(body);
  requireApiVersion(record.apiVersion);
  const version = requireText(record.version, 'version');
  const data = requireJsonObject(record.data, 'data');
  const access = record.access === undefined ? undefined : requireObject(record.access);
  if (access && (!Array.isArray(access.memberIds) || access.memberIds.some((id) => typeof id !== 'string' || !id.trim()))) throw invalid('access.memberIds 必须是用户标识数组。');
  return { entity: { id, version }, data, ...(access ? { access: { memberIds: access.memberIds as string[] } } : {}) };
}

function parseModelCreate(id: string, body: unknown) {
  const record = requireObject(body);
  requireApiVersion(record.apiVersion);
  const version = requireText(record.version, 'version');
  const project = requireReference(record.project, 'project');
  const data = requireJsonObject(record.data, 'data');
  validateOpenModelDataIfPresent(data, version);
  return { entity: { id, version }, project, data };
}

/**
 * Model versions may carry ordinary JSON metadata for backwards-compatible
 * API clients. Whenever the payload has the shape of an open-model document
 * (directly or under the documented wrapper), validate it before persistence.
 * Project versions intentionally do not take this path.
 */
function validateOpenModelDataIfPresent(data: JsonObject, version: string): void {
  const record = data as Record<string, unknown>;
  const candidate = record.document ?? record.openModel ?? data;
  const looksLikeOpenModel = record.document !== undefined
    || record.openModel !== undefined
    || record.schemaVersion !== undefined
    || record.workbook !== undefined
    || record.model !== undefined
    || record.runtime !== undefined
    || record.results !== undefined
    || record.format === 'cbw';
  // Current model versions are the formal server execution contract. Older
  // v1 clients may still store opaque metadata under a legacy version, but
  // anything that advertises 1.4.0 must be a parseable open-model document.
  if (!looksLikeOpenModel && version !== '1.4.0') return;
  try {
    parseOpenModelDocument(JSON.stringify(candidate));
  } catch (error) {
    const detail = error instanceof Error ? error.message : '模型文档校验失败。';
    throw invalid(`模型 data 中的 .cbw.json 开放模型无效：${detail}`);
  }
}

function parseVersionQuery(id: string, query: URLSearchParams) {
  const allowed = new Set(['newestFirst', 'limit']);
  for (const key of query.keys()) if (!allowed.has(key)) throw invalid(`不支持版本查询参数“${key}”。`);
  const newest = query.get('newestFirst');
  const limitText = query.get('limit');
  if (newest !== null && newest !== 'true' && newest !== 'false') throw invalid('newestFirst 只能是 true 或 false。');
  if (limitText !== null && !/^[1-9]\d*$/.test(limitText)) throw invalid('limit 必须是大于 0 的整数。');
  const limit = limitText === null ? undefined : Number(limitText);
  if (limit !== undefined && !Number.isSafeInteger(limit)) throw invalid('limit 必须是大于 0 的安全整数。');
  return { id, ...(newest === null ? {} : { newestFirst: newest === 'true' }), ...(limit === undefined ? {} : { limit }) };
}

function requireObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid('请求体必须是 JSON 对象。');
  return value as Record<string, unknown>;
}

function requireApiVersion(value: unknown): void {
  if (value !== 'v1') throw invalid('仅支持 API 版本 v1。');
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw invalid(`${field} 不能为空。`);
  return value.trim();
}

function requireReference(value: unknown, field: string): VersionedEntityReference {
  const record = requireObject(value);
  return { id: requireText(record.id, `${field}.id`), version: requireText(record.version, `${field}.version`) };
}

function requireJsonObject(value: unknown, field: string): JsonObject {
  if (!isJsonValue(value) || value === null || Array.isArray(value) || typeof value !== 'object') {
    throw invalid(`${field} 必须是可 JSON 序列化的对象。`);
  }
  return cloneSerializable(value as JsonObject);
}

function decode(value: string): string {
  try { return decodeURIComponent(value); } catch { throw invalid('路径中的版本标识不是有效 URI 编码。'); }
}

function versionEnvelope(record: unknown) { return { apiVersion: 'v1', version: cloneSerializable(record) }; }
function versionListEnvelope(records: unknown[]) { return { apiVersion: 'v1', versions: cloneSerializable(records) }; }
function notFound(message: string): VersionHttpResult { return { status: 404, body: errorEnvelope('VERSION_NOT_FOUND', '版本不存在', message) }; }
function errorEnvelope(code: string, chineseCode: string, message: string) { return { apiVersion: 'v1', error: { code, chineseCode, message } }; }
function invalid(message: string) { return new PlatformDomainError('INVALID_TASK_INPUT', message); }
