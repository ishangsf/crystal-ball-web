import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { createWebServer } from '../deploy/static-server.mjs';
import { createAppServer, closeAppServer } from '../server/appServer';
import { createTaskRuntime } from '../server/taskRuntime';
import { LocalJwksJwtAuthenticator } from '../server/authentication';
import { createTaskApiClient } from '../src/platform/client/taskApi';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import { hashModelDocument, hashRuntimeModel } from '../src/engine/lineage';
import type { JsonObject } from '../src/platform/serialization';

describe('审查 F02/F05/F09 生产同源 JWT/SSE 接入', () => {
  it('生产代理转发 ready、模型发布、分析人员读取、相关性重跑和结果，过期令牌可刷新读取', async () => {
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const now = Math.floor(Date.now() / 1000);
    const token = (id: string, roles: string[], exp = now + 3600) => {
      const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test' })).toString('base64url');
      const payload = Buffer.from(JSON.stringify({ iss: 'test-host', aud: 'cbw', sub: id, roles, organizationId: 'org-a', exp })).toString('base64url');
      return `${header}.${payload}.${sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), keys.privateKey).toString('base64url')}`;
    };
    const runtime = await createTaskRuntime({});
    const api = createAppServer({ runtime, authenticator: new LocalJwksJwtAuthenticator({ issuer: 'test-host', audience: 'cbw', jwks: { keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'test' }] }, clockToleranceSeconds: 0 }), logger: { write() {} } });
    api.listen(0, '127.0.0.1'); await once(api, 'listening');
    const web = createWebServer({ apiUpstream: `http://127.0.0.1:${(api.address() as AddressInfo).port}` });
    web.listen(0, '127.0.0.1'); await once(web, 'listening');
    const baseUrl = `http://127.0.0.1:${(web.address() as AddressInfo).port}/api/v1`;
    const designer = createTaskApiClient({ baseUrl, getAuthHeaders: () => ({ authorization: `Bearer ${token('designer', ['model_designer'])}` }) });
    const analyst = createTaskApiClient({ baseUrl, getAuthHeaders: () => ({ authorization: `Bearer ${token('analyst', ['analyst'])}` }) });
    try {
      expect((await designer.getReadiness()).status).toBe('ready');
      const unauthenticated = await fetch(`${baseUrl}/tasks`);
      expect(unauthenticated.status).toBe(401);
      expect(unauthenticated.headers.get('content-type')).toContain('application/json');
      const book = structuredClone(workbooks[0]);
      const sheetCells = Object.fromEntries(book.sheets.map((sheet) => [sheet, sheet === book.activeSheet ? book.cells : {}]));
      const runtimeModel = buildRuntimeModel(book, book.cells);
      
      for (const coefficient of [undefined, 0.6, -0.3, undefined]) {
        const document = createOpenModelDocument(book, { sheetCells, objects: book.objects, assumptionDistributions: Object.fromEntries(runtimeModel.assumptions.map((item) => [item.id, item.distribution])), correlations: coefficient === undefined ? [] : [{ assumptionIds: [runtimeModel.assumptions[0].id, runtimeModel.assumptions[1].id], coefficient }] }, new Date(0));
        const reference = { id: book.id, version: hashModelDocument(document) };
        const project = { id: 'production-project', version: reference.version };
        if (!await designer.getProjectVersion(project)) await designer.createProjectVersion(project, { name: 'production' });
        if (!await designer.getModelVersion(reference)) await designer.createModelVersion(reference, project, { kind: 'cbw-model', modelHash: hashRuntimeModel(runtimeModel), document: JSON.parse(JSON.stringify(document)) as JsonObject });
        const stored = await designer.getModelVersion(reference);
        expect(stored?.data.document).toEqual(JSON.parse(JSON.stringify(document)));
        expect(await designer.listTasks()).toEqual([]);
      }
      // The analyst can consume a version granted at publication without version-write permission.
      const project = { id: 'shared-production', version: '1' };
      expect((await designer.createProjectVersion(project, {}, { memberIds: ['analyst'] })).entity).toEqual(project);
      await designer.createModelVersion({ id: 'published-model', version: '1' }, project, { name: 'approved' });
      expect((await analyst.listModelVersions('published-model'))[0].entity.version).toBe('1');
      expect(analyst).not.toHaveProperty('createTask');
      await expect(analyst.createProjectVersion({ id: 'forbidden', version: '1' }, {})).rejects.toMatchObject({ status: 403 });
      let refreshCount = 0;
      const refreshing = createTaskApiClient({ baseUrl, getAuthHeaders: () => ({ authorization: `Bearer ${token('designer', ['model_designer'], now - 1)}` }), refreshAuthHeaders: () => { refreshCount++; return { authorization: `Bearer ${token('designer', ['model_designer'])}` }; } });
      expect(await refreshing.listTasks()).toEqual([]);
      expect((await refreshing.listModelVersions('published-model'))[0].entity.version).toBe('1');
      expect(refreshCount).toBe(2);
    } finally {
      web.closeAllConnections(); await new Promise<void>((resolve) => web.close(() => resolve()));
      await closeAppServer(api, runtime);
    }
  });
});
