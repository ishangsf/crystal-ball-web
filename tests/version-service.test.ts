import { describe, expect, it } from 'vitest';
import {
  TaskApplicationService,
  VersionApplicationService,
  createInMemoryPlatformPersistence,
  InMemoryTaskQueue,
  InMemoryTaskRepository,
  type TaskServicePrincipal,
} from '../src/platform';

const designer: TaskServicePrincipal = { id: 'designer-version', roles: ['model_designer'] };
const analyst: TaskServicePrincipal = { id: 'analyst-version', roles: ['analyst'] };

function fixture() {
  const persistence = createInMemoryPlatformPersistence({ clock: () => '2026-08-12T02:00:00.000Z' });
  const versions = new VersionApplicationService(persistence.projects, persistence.models, () => '2026-08-12T02:00:00.000Z');
  const queue = new InMemoryTaskQueue({ clock: () => '2026-08-12T02:00:00.000Z' });
  const tasks = new TaskApplicationService(new InMemoryTaskRepository({ clock: () => '2026-08-12T02:00:00.000Z' }), queue, versions);
  return { persistence, versions, tasks };
}

describe('项目与模型不可变版本服务', () => {
  it('模型设计者创建项目版本和所属模型版本，并可无损读取', async () => {
    const { versions } = fixture();
    const project = await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] },
      entity: { id: 'project-1', version: '2026.08' }, data: { name: '现金流项目', owner: '风险团队' },
    });
    const model = await versions.createModelVersion(designer, {
      entity: { id: 'model-1', version: '1.3.0' }, project: project.entity,
      data: { format: '.cbw.json', hash: 'sha256:abc' },
    });

    expect(project).toMatchObject({ entityType: 'project', revision: 0, data: { name: '现金流项目' } });
    expect(model).toMatchObject({ entityType: 'model', project: project.entity, data: { format: '.cbw.json' } });
    await expect(versions.getProjectVersion(analyst, project.entity)).resolves.toEqual(project);
    await expect(versions.getModelVersion(analyst, model.entity)).resolves.toEqual(model);
  });

  it('拒绝分析人员写版本、重复版本和不存在的项目引用', async () => {
    const { versions } = fixture();
    await expect(versions.createProjectVersion(analyst, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] },
      entity: { id: 'project-1', version: '1' }, data: {},
    })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] }, entity: { id: 'project-1', version: '1' }, data: {} });
    await expect(versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] }, entity: { id: 'project-1', version: '1' }, data: {} }))
      .rejects.toMatchObject({ code: 'TASK_ALREADY_EXISTS' });
    await expect(versions.createModelVersion(designer, {
      entity: { id: 'model-1', version: '1' }, project: { id: 'missing', version: '1' }, data: {},
    })).rejects.toMatchObject({ message: '模型引用的项目版本“missing@1”不存在。' });
  });

  it('任务创建必须引用存在且归属一致的项目和模型版本', async () => {
    const { versions, tasks } = fixture();
    await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] }, entity: { id: 'project-1', version: '1' }, data: {} });
    await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] }, entity: { id: 'project-2', version: '1' }, data: {} });
    await versions.createModelVersion(designer, {
      entity: { id: 'model-1', version: '1' }, project: { id: 'project-1', version: '1' }, data: {},
    });

    await expect(tasks.create(analyst, {
      id: 'task-valid', project: { id: 'project-1', version: '1' }, model: { id: 'model-1', version: '1' },
      randomSeed: 1, requestedTrials: 10,
    })).resolves.toMatchObject({ status: 'queued' });
    await expect(tasks.create(analyst, {
      id: 'task-missing', project: { id: 'project-1', version: '1' }, model: { id: 'missing', version: '1' },
      randomSeed: 1, requestedTrials: 10,
    })).rejects.toMatchObject({ message: '任务引用的模型版本“missing@1”不存在。' });
    await expect(tasks.create(analyst, {
      id: 'task-wrong-project', project: { id: 'project-2', version: '1' }, model: { id: 'model-1', version: '1' },
      randomSeed: 1, requestedTrials: 10,
    })).rejects.toMatchObject({ message: '模型版本“model-1@1”不属于项目版本“project-2@1”。' });
  });

  it('按时间方向和数量列出不可变版本', async () => {
    let time = Date.parse('2026-08-12T02:00:00.000Z');
    const persistence = createInMemoryPlatformPersistence({ clock: () => new Date(time).toISOString() });
    const versions = new VersionApplicationService(persistence.projects, persistence.models, () => new Date(time).toISOString());
    await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] }, entity: { id: 'project-list', version: '1' }, data: {} });
    time += 1_000;
    await versions.createProjectVersion(designer, { access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer-version","analyst-version"] }, entity: { id: 'project-list', version: '2' }, data: {} });

    await expect(versions.listProjectVersions(analyst, { id: 'project-list', newestFirst: true, limit: 1 }))
      .resolves.toMatchObject([{ entity: { version: '2' } }]);
  });
});
