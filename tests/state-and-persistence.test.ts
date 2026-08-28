import { describe, expect, it } from 'vitest';

import type { SimulationResult } from '../src/engine/types';
import {
  createInMemoryPlatformPersistence,
  type ModelPersistenceRecord,
  type PersistenceIdempotencyKey,
  type ProjectPersistenceRecord,
  type TaskAuditEvent,
  type TaskPersistenceRecord,
} from '../src/platform';
import {
  addModelObject,
  createProjectState,
  deleteModelObject,
  getSelectedProject,
  projectStateReducer,
  selectProject,
  selectWorksheet,
  upsertProject,
  updateModelObject,
  upsertModelObject,
  type ProjectState,
} from '../src/state/projectState';
import {
  bindRunResult,
  createRunState,
  getRunProgress,
  resetRunState,
  runStateReducer,
} from '../src/state/runState';
import type { ModelObject, WorkbookModel } from '../src/types';

const timestamp = '2026-08-11T00:00:00.000Z';

const assumption: ModelObject = {
  id: 'assumption-1',
  name: '需求量',
  address: 'B2',
  kind: 'assumption',
  sheet: '模型',
};

const project: WorkbookModel = {
  id: 'project-1',
  name: '风险模型',
  file: '风险模型.xlsx',
  category: '测试',
  description: '状态测试项目',
  sheets: ['模型', '摘要'],
  activeSheet: '模型',
  cells: { B2: { value: 100, kind: 'assumption' } },
  objects: [assumption],
};

function createResult(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    engineVersion: '0.2.0',
    samplingMethod: 'latin-hypercube',
    modelId: project.id,
    modelName: project.name,
    seed: 20260811,
    requestedTrials: 10,
    completedTrials: 10,
    calculationErrors: 1,
    durationMs: 12,
    assumptions: {},
    forecasts: {},
    ...overrides,
  };
}

function createPersistence() {
  let transactionSequence = 0;
  return createInMemoryPlatformPersistence({
    clock: () => timestamp,
    transactionIdGenerator: () => `transaction-${++transactionSequence}`,
  });
}

function projectRecord(version = '1'): ProjectPersistenceRecord {
  return {
    contractVersion: 'v1',
    entityType: 'project',
    entity: { id: 'project-1', version },
    revision: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    data: { name: '风险项目', settings: { locale: 'zh-CN' } },
  };
}

function modelRecord(version = '1'): ModelPersistenceRecord {
  return {
    contractVersion: 'v1',
    entityType: 'model',
    entity: { id: 'model-1', version },
    project: { id: 'project-1', version: '1' },
    revision: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    data: { name: '现金流模型', objects: ['assumption-1'] },
  };
}

function taskRecord(revision = 0): TaskPersistenceRecord {
  return {
    contractVersion: 'v1',
    entityType: 'task',
    taskId: 'task-1',
    revision,
    createdAt: timestamp,
    updatedAt: timestamp,
    task: {
      id: 'task-1',
      lineage: { rootTaskId: 'task-1', attempt: 1 },
      project: { id: 'project-1', version: '1' },
      model: { id: 'model-1', version: '1' },
      status: revision === 0 ? 'queued' : 'running',
      randomSeed: 20260811,
      requestedTrials: 10,
      completedTrials: revision === 0 ? 0 : 4,
      errorCount: revision === 0 ? 0 : 1,
      timestamps: {
        createdAt: timestamp,
        queuedAt: timestamp,
        updatedAt: timestamp,
        ...(revision === 0 ? {} : { startedAt: timestamp }),
      },
      metadata: { source: 'test', nested: { retryable: true } },
    },
  };
}

function auditEvent(): TaskAuditEvent {
  return {
    id: 'audit-1',
    occurredAt: timestamp,
    action: 'task.created',
    taskId: 'task-1',
    rootTaskId: 'task-1',
    attempt: 1,
    actor: { id: 'tester', displayName: '测试人员', roles: ['auditor'] },
    status: 'queued',
    data: { source: 'unit-test' },
  };
}

describe('项目状态', () => {
  it('导入项目可新增或替换并原子选择', () => {
    const state = createProjectState([project]);
    const imported = { ...project, id: 'imported', name: '导入模型', file: '导入模型.cbw.json' };
    const added = upsertProject(state, imported, true);

    expect(added.selectedProjectId).toBe(imported.id);
    expect(getSelectedProject(added)?.name).toBe('导入模型');
    const replaced = upsertProject(added, { ...imported, name: '导入模型修订版' });
    expect(replaced.projects.filter((item) => item.id === imported.id)).toHaveLength(1);
    expect(replaced.projects.find((item) => item.id === imported.id)?.name).toBe('导入模型修订版');
  });

  it('工作表选择保存在对应项目并在项目切换后恢复', () => {
    const secondProject = { ...project, id: 'project-2', name: '第二项目' };
    const state = createProjectState([project, secondProject]);
    const changed = selectWorksheet(state, '摘要');
    const second = selectProject(changed, secondProject.id);
    const restored = selectProject(second, project.id);

    expect(getSelectedProject(restored)?.activeSheet).toBe('摘要');
  });

  it('模型对象 upsert 使用统一项目状态且不产生重复标识', () => {
    const state = createProjectState([project]);
    const added = upsertModelObject(state, { ...assumption, id: 'assumption-2', name: '成本率', address: 'B3' });
    const replaced = upsertModelObject(added, { ...assumption, id: 'assumption-2', name: '成本率修订', address: 'B4' });

    expect(getSelectedProject(replaced)?.objects.filter((item) => item.id === 'assumption-2')).toEqual([
      expect.objectContaining({ name: '成本率修订', address: 'B4' }),
    ]);
  });

  it('创建和对象增删改均使用不可变更新，不修改调用方项目定义', () => {
    const state = createProjectState([project]);
    const addedObject: ModelObject = {
      id: 'forecast-1',
      name: '利润',
      address: 'C8',
      kind: 'forecast',
      sheet: '模型',
    };
    const added = addModelObject(state, addedObject);

    expect(added).not.toBe(state);
    expect(added.projects).not.toBe(state.projects);
    expect(getSelectedProject(added)).not.toBe(getSelectedProject(state));
    expect(getSelectedProject(added)?.objects).toHaveLength(2);
    expect(getSelectedProject(state)?.objects).toEqual([assumption]);
    expect(project.objects).toEqual([assumption]);

    const updated = updateModelObject(added, addedObject.id, { name: '净利润', address: 'D8' });
    expect(getSelectedProject(updated)?.objects.find((item) => item.id === addedObject.id)).toMatchObject({
      name: '净利润',
      address: 'D8',
    });
    expect(getSelectedProject(added)?.objects.find((item) => item.id === addedObject.id)?.name).toBe('利润');

    const deleted = deleteModelObject(updated, addedObject.id);
    expect(getSelectedProject(deleted)?.objects).toEqual([assumption]);
    expect(getSelectedProject(updated)?.objects).toHaveLength(2);
  });

  it('选择项目/工作表并返回稳定中文错误，reducer 可清除错误', () => {
    const missingInitial = createProjectState([project], 'missing');
    expect(missingInitial.error).toBe('找不到项目“missing”。');

    const state = createProjectState([project]);
    expect(selectProject(state, 'missing').error).toBe('找不到项目“missing”。');
    expect(selectWorksheet(state, '不存在').error).toBe('工作表“不存在”不属于当前项目。');
    expect(addModelObject(state, { ...assumption }).error).toBe('模型对象标识“assumption-1”已存在。');
    expect(updateModelObject(state, 'missing', { name: '新名称' }).error).toBe('找不到模型对象“missing”。');
    expect(deleteModelObject(state, 'missing').error).toBe('找不到模型对象“missing”。');

    const summary = projectStateReducer(state, { type: 'select-sheet', sheet: '摘要' });
    expect(getSelectedProject(summary)?.activeSheet).toBe('摘要');
    expect(summary.error).toBeNull();
    const cleared = projectStateReducer(selectProject(state, 'missing'), { type: 'clear-error' });
    expect(cleared.error).toBeNull();

    const noSelection: ProjectState = { projects: [project], selectedProjectId: null, error: null };
    expect(addModelObject(noSelection, assumption).error).toBe('请先选择项目。');
  });
});

describe('运行状态', () => {
  it('继续既有批次时保留累计进度和错误数', () => {
    const running = runStateReducer(createRunState(), {
      type: 'start',
      modelId: project.id,
      requestedTrials: 10,
      completedTrials: 4,
      errors: 1,
      seed: 20260811,
      samplingMethod: 'monte-carlo',
      engineVersion: '0.2.0',
    });

    expect(running).toMatchObject({ status: 'running', trial: 4, requestedTrials: 10, errors: 1 });
    expect(getRunProgress(running)).toBe(0.4);
  });

  it('拒绝越界的继续进度和错误数', () => {
    const idle = createRunState();
    const base = {
      type: 'start' as const,
      modelId: project.id,
      requestedTrials: 10,
      seed: 20260811,
      samplingMethod: 'monte-carlo' as const,
      engineVersion: '0.2.0',
    };

    expect(runStateReducer(idle, { ...base, completedTrials: 11 }).transitionError)
      .toBe('初始完成试验数必须介于 0 与请求试验数之间。');
    expect(runStateReducer(idle, { ...base, completedTrials: 2, errors: 3 }).transitionError)
      .toBe('初始错误数必须介于 0 与完成试验数之间。');
  });

  it('支持开始、进度、暂停、继续和完成，并保持前一状态不可变', () => {
    const idle = createRunState();
    const running = runStateReducer(idle, {
      type: 'start',
      modelId: project.id,
      requestedTrials: 10,
      seed: 20260811,
      samplingMethod: 'latin-hypercube',
      engineVersion: '0.2.0',
    });
    expect(running).not.toBe(idle);
    expect(idle.status).toBe('idle');
    expect(running).toMatchObject({ status: 'running', trial: 0, requestedTrials: 10, seed: 20260811 });

    const progressed = runStateReducer(running, { type: 'progress', trial: 4, errors: 1 });
    expect(progressed).toMatchObject({ status: 'running', trial: 4, errors: 1 });
    expect(running.trial).toBe(0);
    expect(getRunProgress(progressed)).toBe(0.4);

    const paused = runStateReducer(progressed, { type: 'pause' });
    const continued = runStateReducer(paused, { type: 'continue' });
    const completed = runStateReducer(continued, { type: 'complete', result: createResult() });
    expect(paused.status).toBe('paused');
    expect(continued.status).toBe('running');
    expect(completed).toMatchObject({ status: 'completed', trial: 10, errors: 1 });
    expect(completed.result).toEqual(createResult());
  });

  it('非法转换、进度和结果绑定返回中文错误且不破坏原运行数据', () => {
    const idle = createRunState();
    expect(runStateReducer(idle, { type: 'pause' }).transitionError).toBe('不能从“空闲”转换为“已暂停”。');
    expect(runStateReducer(idle, { type: 'progress', trial: 1 }).transitionError).toBe('只有运行中的任务可以更新进度。');
    expect(runStateReducer(idle, {
      type: 'start',
      modelId: '',
      requestedTrials: 10,
      seed: 1,
      samplingMethod: 'monte-carlo',
      engineVersion: '0.2.0',
    }).transitionError).toBe('运行模型标识不能为空。');

    const running = runStateReducer(idle, {
      type: 'start',
      modelId: project.id,
      requestedTrials: 10,
      seed: 1,
      samplingMethod: 'monte-carlo',
      engineVersion: '0.2.0',
    });
    expect(runStateReducer(running, { type: 'progress', trial: 11 }).transitionError)
      .toBe('试验进度必须递增且不能超过请求试验数。');
    expect(runStateReducer(running, { type: 'fail', message: '  ' }).transitionError).toBe('失败原因不能为空。');

    const mismatch = bindRunResult(running, createResult({ modelId: 'other-model' }));
    expect(mismatch.transitionError).toBe('计算结果与当前模型不匹配。');
    expect(mismatch.status).toBe('running');
    expect(mismatch.result).toBeNull();

    const incomplete = runStateReducer(running, {
      type: 'complete',
      result: createResult({ completedTrials: 9 }),
    });
    expect(incomplete.transitionError).toBe('完成状态要求全部试验执行完毕。');
    expect(incomplete.status).toBe('running');
  });

  it('绑定结果同步运行元数据，重置清空结果但保留模型定义', () => {
    const result = createResult({ completedTrials: 6, calculationErrors: 2 });
    const bound = bindRunResult(createRunState(), result);
    expect(bound).toMatchObject({
      modelId: project.id,
      trial: 6,
      requestedTrials: 10,
      errors: 2,
      seed: 20260811,
      samplingMethod: 'latin-hypercube',
      engineVersion: '0.2.0',
      result,
    });

    const definitions = { objects: [assumption], distributions: { 'assumption-1': { type: 'normal' } } };
    const reset = resetRunState(definitions);
    expect(reset.runState).toEqual(createRunState());
    expect(reset.definitions).toBe(definitions);
    expect(reset.definitions.objects).toEqual([assumption]);
  });
});

describe('内存持久化版本与任务 revision', () => {
  it('项目和模型版本不可修改，可并存多个版本，读取返回深拷贝', async () => {
    const persistence = createPersistence();
    await persistence.projects.createVersion(projectRecord('1'));
    await persistence.projects.createVersion(projectRecord('2'));
    await persistence.models.createVersion(modelRecord('1'));
    await persistence.models.createVersion(modelRecord('2'));

    expect((await persistence.projects.listVersions({ id: 'project-1' })).map((item) => item.entity.version))
      .toEqual(['1', '2']);
    expect((await persistence.models.listVersions({ id: 'model-1' })).map((item) => item.entity.version))
      .toEqual(['1', '2']);
    await expect(persistence.projects.createVersion(projectRecord('1'))).rejects.toThrow(/已存在且不可修改/);
    await expect(persistence.models.createVersion(modelRecord('1'))).rejects.toThrow(/已存在且不可修改/);

    const loaded = await persistence.projects.get({ id: 'project-1', version: '1' });
    (loaded!.data.settings as { locale: string }).locale = 'mutated';
    expect((await persistence.projects.get({ id: 'project-1', version: '1' }))?.data)
      .toEqual({ name: '风险项目', settings: { locale: 'zh-CN' } });
  });

  it('任务替换要求 revision 递增、期望 revision 匹配且固定合同不变', async () => {
    const persistence = createPersistence();
    expect((await persistence.tasks.insert(taskRecord())).disposition).toBe('created');
    const updated = taskRecord(1);
    expect((await persistence.tasks.replace(updated, { expectedRevision: 0 })).disposition).toBe('updated');
    expect((await persistence.tasks.get('task-1'))?.revision).toBe(1);

    await expect(persistence.tasks.replace({ ...updated, revision: 2 }, { expectedRevision: 0 }))
      .rejects.toThrow('revision 冲突：期望 0，当前为 1。');
    await expect(persistence.tasks.replace({ ...updated, revision: 3 }, { expectedRevision: 1 }))
      .rejects.toThrow('新 revision 必须为 2');
    await expect(persistence.tasks.replace({
      ...updated,
      revision: 2,
      task: { ...updated.task, requestedTrials: 20 },
    }, { expectedRevision: 1 })).rejects.toThrow(/固定运行合同不可修改/);

    const loaded = await persistence.tasks.get('task-1');
    (loaded!.task.metadata!.nested as { retryable: boolean }).retryable = false;
    expect(((await persistence.tasks.get('task-1'))!.task.metadata!.nested as { retryable: boolean }).retryable).toBe(true);
  });
});

describe('内存持久化事务与幂等', () => {
  it('事务提交原子发布写入，异常回滚不泄露暂存数据', async () => {
    const persistence = createPersistence();
    await persistence.transactions.runInTransaction({}, async (transaction) => {
      await persistence.projects.createVersion(projectRecord('1'), { transaction });
      expect(await persistence.projects.get({ id: 'project-1', version: '1' }, { transaction })).toBeDefined();
    });
    expect(await persistence.projects.get({ id: 'project-1', version: '1' })).toBeDefined();

    await expect(persistence.transactions.runInTransaction({}, async (transaction) => {
      await persistence.projects.createVersion(projectRecord('rollback'), { transaction });
      await persistence.models.createVersion(modelRecord('rollback'), { transaction });
      throw new Error('rollback');
    })).rejects.toThrow('rollback');
    expect(await persistence.projects.get({ id: 'project-1', version: 'rollback' })).toBeUndefined();
    expect(await persistence.models.get({ id: 'model-1', version: 'rollback' })).toBeUndefined();
  });

  it('支持幂等预留、完成和写入 replay，并拒绝键复用为不同结果', async () => {
    const persistence = createPersistence();
    const key: PersistenceIdempotencyKey = { scope: 'project', value: 'create-project-v1' };
    const reserved = await persistence.idempotency.reserve(key);
    expect(reserved).toMatchObject({ state: 'reserved', key });
    expect(await persistence.idempotency.reserve(key)).toEqual(reserved);

    const first = await persistence.projects.createVersion(projectRecord('1'), { idempotencyKey: key });
    const replay = await persistence.projects.createVersion(projectRecord('1'), { idempotencyKey: key });
    expect(first.disposition).toBe('created');
    expect(replay).toMatchObject({ disposition: 'replayed', record: first.record });

    const completed = await persistence.idempotency.complete(key, { disposition: 'created', version: '1' });
    expect(completed).toMatchObject({ state: 'completed', result: { disposition: 'created', version: '1' } });
    expect(await persistence.idempotency.complete(key, { version: '1', disposition: 'created' })).toEqual(completed);
    await expect(persistence.idempotency.complete(key, { disposition: 'different' }))
      .rejects.toThrow(/已使用不同结果完成/);
  });
});

describe('内存持久化审计与健康状态', () => {
  it('审计日志只追加、重复拒绝且读取为深拷贝', async () => {
    const persistence = createPersistence();
    const event = auditEvent();
    expect((await persistence.audit.append(event)).disposition).toBe('created');
    await expect(persistence.audit.append(event)).rejects.toMatchObject({ code: 'DUPLICATE_AUDIT_EVENT' });
    await expect(persistence.audit.append({ ...event, id: 'audit-2' }, { expectedRevision: 0 }))
      .rejects.toThrow('只追加审计不支持 expectedRevision。');

    const queried = await persistence.audit.query({ taskId: 'task-1' });
    queried[0].actor!.id = 'mutated';
    queried[0].data!.source = 'mutated';
    const reread = await persistence.audit.query({ taskId: 'task-1' });
    expect(reread[0].actor?.id).toBe('tester');
    expect(reread[0].data).toEqual({ source: 'unit-test' });
  });

  it('健康检查报告 memory/healthy 与实时记录计数', async () => {
    const persistence = createPersistence();
    await persistence.projects.createVersion(projectRecord());
    await persistence.models.createVersion(modelRecord());
    await persistence.tasks.insert(taskRecord());
    await persistence.audit.append(auditEvent());
    await persistence.idempotency.reserve({ scope: 'task', value: 'health-key' });

    const health = await persistence.health.getHealth();
    expect(health).toEqual({
      contractVersion: 'v1',
      backend: 'memory',
      status: 'healthy',
      checkedAt: timestamp,
      details: {
        projects: 1,
        models: 1,
        tasks: 1,
        auditEvents: 1,
        idempotencyKeys: 1,
        activeTransactions: 0,
      },
    });
  });
});
