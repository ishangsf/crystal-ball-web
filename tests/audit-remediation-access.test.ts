import { describe, expect, it, vi } from 'vitest';
import { createArchiveFixture } from './fixtures/legacy/archive';
import { createTaskHttpRouter } from '../server/taskHttpRouter';
import { type TaskServicePrincipal } from '../src/platform';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import type { JsonObject } from '../src/platform/serialization';

const owner: TaskServicePrincipal = { id: 'owner', roles: ['model_designer'], organizationId: 'org-a' };
const member: TaskServicePrincipal = { id: 'member', roles: ['analyst'], organizationId: 'org-a' };
const stranger: TaskServicePrincipal = { id: 'stranger', roles: ['analyst'], organizationId: 'org-a' };
const otherOrg: TaskServicePrincipal = { ...member, organizationId: 'org-b' };

describe('审查 F03 资源授权与 F11 任务预算', () => {
  it('撤销成员立即覆盖旧项目、模型、任务和流；后续版本继承最新权限', async () => {
    const runtime = await createArchiveFixture({});
    try {
      const project = await runtime.versions.createProjectVersion(owner, { entity: { id: 'revoke', version: 'z' }, data: {}, access: { memberIds: [member.id] } });
      const model = await runtime.versions.createModelVersion(owner, { entity: { id: 'revoke-m', version: '1' }, project: project.entity, data: {} });
      const task = await runtime.service.create(member, { project: project.entity, model: model.entity, requestedTrials: 1, randomSeed: 1 });
      await runtime.versions.createProjectVersion(owner, { entity: { id: 'revoke', version: 'a' }, data: {}, access: { memberIds: [] } });
      await runtime.versions.createProjectVersion(owner, { entity: { id: 'revoke', version: '0' }, data: {} });
      for (const action of [() => runtime.versions.getProjectVersion(member, project.entity), () => runtime.versions.getModelVersion(member, model.entity), () => runtime.service.getStreamCursor(member, task.id), () => runtime.service.retry(member, task.id), () => runtime.service.create(member, { project: project.entity, model: model.entity, requestedTrials: 1, randomSeed: 1 })]) await expect(action()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
      expect(await runtime.service.list(member)).toEqual([]);
      expect(await runtime.versions.listProjectVersions(member, { id: 'revoke' })).toEqual([]);
      expect(await runtime.versions.listModelVersions(member, { id: 'revoke-m' })).toEqual([]);
      await expect(runtime.versions.createProjectVersion({ ...member, roles: ['model_designer'] }, { entity: { id: 'revoke', version: 'resurrect' }, data: {} })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
      const router = createTaskHttpRouter(runtime.service, runtime.results, runtime.versions);
      expect((await router({ method: 'GET', pathname: `/api/v1/tasks/${task.id}/result`, principal: member })).status).toBe(403);
      expect((await runtime.versions.getModelVersion(owner, model.entity))?.entity).toEqual(model.entity);
    } finally { await runtime.close(); }
  });

  it('管理员修改成员保留项目原所有者与组织', async () => {
    const runtime = await createArchiveFixture({});
    try {
      await runtime.versions.createProjectVersion(owner, { entity: { id: 'admin-edit', version: '1' }, data: {} });
      await runtime.versions.createProjectVersion({ id: 'admin', roles: ['system_administrator'], organizationId: 'admin-org' }, { entity: { id: 'admin-edit', version: '2' }, data: {}, access: { memberIds: [member.id] } });
      await expect(runtime.versions.getProjectVersion(owner, { id: 'admin-edit', version: '2' })).resolves.toBeDefined();
      await expect(runtime.versions.getProjectVersion(member, { id: 'admin-edit', version: '1' })).resolves.toBeDefined();
      await expect(runtime.versions.getProjectVersion(otherOrg, { id: 'admin-edit', version: '2' })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    } finally { await runtime.close(); }
  });

  it('并发发布成员变更只接受一个基于相同旧权限的写入', async () => {
    const runtime = await createArchiveFixture({});
    try {
      await runtime.versions.createProjectVersion(owner, { entity: { id: 'race', version: '1' }, data: {} });
      const attempts = await Promise.allSettled(['2', '3'].map((version) => runtime.versions.createProjectVersion(owner, { entity: { id: 'race', version }, data: {}, access: { memberIds: version === '2' ? [member.id] : [] } })));
      expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
      expect(attempts.find((attempt) => attempt.status === 'rejected')).toMatchObject({ reason: { message: expect.stringContaining('并发更新') } });
    } finally { await runtime.close(); }
  });

  it('两个项目并发首次发布同一模型标识时不能绕过归属隔离', async () => {
    const runtime = await createArchiveFixture({});
    try {
      const projects = [{ id: 'race-a', version: '1' }, { id: 'race-b', version: '1' }];
      for (const project of projects) await runtime.versions.createProjectVersion(owner, { entity: project, data: {} });
      const attempts = await Promise.allSettled(projects.map((project, index) => runtime.versions.createModelVersion(owner, { entity: { id: 'global-model', version: String(index) }, project, data: {} })));
      expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
      expect(attempts.find((attempt) => attempt.status === 'rejected')).toMatchObject({ reason: { code: 'PERMISSION_DENIED' } });
    } finally { await runtime.close(); }
  });

  it('项目成员可运行；其他用户和其他组织不能读取、列出、控制或派生资源', async () => {
    const runtime = await createArchiveFixture({});
    try {
      const project = await runtime.versions.createProjectVersion(owner, { entity: { id: 'p', version: '1' }, data: { _access: { ownerId: 'stranger' } }, access: { memberIds: ['member'] } });
      const model = await runtime.versions.createModelVersion(owner, { entity: { id: 'm', version: '1' }, project: project.entity, data: {} });
      const task = await runtime.service.create(member, { id: 't', project: project.entity, model: model.entity, requestedTrials: 3, randomSeed: 1 });
      expect((await runtime.service.get(member, task.id))?.id).toBe('t');
      for (const principal of [stranger, otherOrg]) {
        await expect(runtime.versions.getProjectVersion(principal, project.entity)).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
        await expect(runtime.versions.getModelVersion(principal, model.entity)).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
        expect(await runtime.versions.listModelVersions(principal, { id: 'm' })).toEqual([]);
        expect(await runtime.service.list(principal)).toEqual([]);
        for (const action of [() => runtime.service.get(principal, 't'), () => runtime.service.getStreamCursor(principal, 't'), () => runtime.service.cancel(principal, 't', { reason: '越权' }), () => runtime.service.retry(principal, 't')]) await expect(action()).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
        const router = createTaskHttpRouter(runtime.service, runtime.results, runtime.versions);
        for (const path of ['/api/v1/tasks/t', '/api/v1/tasks/t/result']) expect((await router({ method: 'GET', pathname: path, headers: {}, principal }))?.status).toBe(403);
      }
      await expect(runtime.versions.createProjectVersion({ ...stranger, roles: ['model_designer'] }, { entity: { id: 'p', version: '2' }, data: {} })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
      expect(project.data._access).toBeUndefined();
    } finally { await runtime.close(); }
  });

  it('用户排队上限和试验上限阻止新任务进入队列', async () => {
    const runtime = await createArchiveFixture({});
    try {
      const project = await runtime.versions.createProjectVersion(owner, { entity: { id: 'p', version: '1' }, data: {} });
      const model = await runtime.versions.createModelVersion(owner, { entity: { id: 'm', version: '1' }, project: project.entity, data: {} });
      const input = { project: project.entity, model: model.entity, requestedTrials: 3, randomSeed: 1 };
      await expect(runtime.service.create(owner, { ...input, requestedTrials: 1_000_000_000 })).rejects.toMatchObject({ code: 'INVALID_TASK_INPUT' });
      const submissions = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => runtime.service.create(owner, { ...input, id: `task-${i}` })));
      expect(submissions.filter((result) => result.status === 'fulfilled')).toHaveLength(16);
      await expect(runtime.service.create(owner, { ...input, id: 'too-many' })).rejects.toMatchObject({ message: expect.stringContaining('配额') });
    } finally { await runtime.close(); }
  });

  it('运行时间超过预算时失败，且不持久化部分结果', async () => {
    const runtime = await createArchiveFixture({ CBW_TASK_MAX_EXECUTION_MS: '1' });
    try {
      const book = workbooks[0]; const model = buildRuntimeModel(book, book.cells);
      const document = createOpenModelDocument(book, { sheetCells: Object.fromEntries(book.sheets.map((sheet) => [sheet, sheet === book.activeSheet ? book.cells : {}])), objects: book.objects, assumptionDistributions: Object.fromEntries(model.assumptions.map((item) => [item.id, item.distribution])) });
      const project = await runtime.versions.createProjectVersion(owner, { entity: { id: 'time-p', version: '1' }, data: {} });
      const version = await runtime.versions.createModelVersion(owner, { entity: { id: book.id, version: '1' }, project: project.entity, data: { document: JSON.parse(JSON.stringify(document)) as JsonObject } });
      const task = await runtime.service.create(owner, { id: 'timed-task', project: project.entity, model: version.entity, requestedTrials: 4, randomSeed: 1 });
      const timer = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(100);
      try { await expect(runtime.runWorkerOnce()).resolves.toMatchObject({ status: 'failed', task: { error: { code: 'TASK_EXECUTION_BUDGET_EXCEEDED' } } }); }
      finally { timer.mockRestore(); }
      expect(await runtime.results.get(task.id)).toBeUndefined();
    } finally { await runtime.close(); }
  });
});
