import { describe, expect, it } from 'vitest';
import { createArchiveFixture } from './fixtures/legacy/archive';
import { createTaskHttpRouter } from '../server/taskHttpRouter';
import { workbooks } from '../src/fixtures';
import { createOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createFormulaRuntime, toWorkbookModel } from '../src/platform/application/modelAudit';
import { runSimulation } from '../src/engine/simulation';
import { hashModelDocument } from '../src/engine/lineage';
import { createBusinessPrediction, parseBusinessContext, parseBusinessPrediction, type BusinessContext } from '../src/platform/businessIntegration';
import { createTaskApiClient } from '../src/platform/client/taskApi';
import type { JsonObject } from '../src/platform/serialization';

const owner = { id: 'owner', roles: ['model_designer'] as const, organizationId: 'org-a' };
const project = { id: 'business-p', version: 'baseline-1' };

function fixture() {
  const book = structuredClone(workbooks[0]);
  const forecast = book.objects.find((item) => item.kind === 'forecast')!;
  const sheetCells = structuredClone(book.sheetCells ?? Object.fromEntries(book.sheets.map((sheet) => [sheet, sheet === book.activeSheet ? book.cells : {}])));
  sheetCells[forecast.sheet][forecast.address] = { value: 10, formula: '=10' };
  book.sheetCells = sheetCells; book.cells = sheetCells[book.activeSheet];
  const runtime = buildRuntimeModel(book, book.cells);
  const document = createOpenModelDocument(book, { sheetCells, objects: book.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) }, new Date(0));
  const context: BusinessContext = {
    schemaVersion: '1.0', project, stage: { id: 'planning', name: '项目策划' }, baseline: { id: 'data-set', version: '3' },
    indicators: [{ id: 'quality', name: '质量目标', forecastId: forecast.id, unit: '缺陷/KLOC', target: { operator: 'lte', value: 10 } }],
    sourceRecords: [{ system: 'host', id: 'measurement-1', version: '2' }],
  };
  return { book, forecast, document, context, data: JSON.parse(JSON.stringify({ document, businessContext: context })) as JsonObject };
}

describe('主平台业务预测合同', () => {
  it('发布→任务→服务端业务结果，保留阶段/基线/来源，重复读取幂等且不受新目标影响', async () => {
    const runtime = await createArchiveFixture({});
    try {
      const { book, data, context } = fixture();
      await runtime.versions.createProjectVersion(owner, { entity: project, data: {}, access: { memberIds: ['analyst'] } });
      const version = await runtime.versions.createModelVersion(owner, { entity: { id: book.id, version: '1' }, project, data });
      const task = await runtime.service.create(owner, { id: 'business-task', project, model: version.entity, requestedTrials: 4, randomSeed: 12 });
      const router = createTaskHttpRouter(runtime.service, runtime.results, runtime.versions);
      const api = createTaskApiClient({ fetchImpl: async (url, init) => {
        const response = await router({ method: init?.method ?? 'GET', pathname: new URL(String(url), 'http://local').pathname, principal: { ...owner, id: 'analyst', roles: ['analyst'] } });
        return new Response(JSON.stringify(response.body), { status: response.status, headers: response.headers });
      } });
      await expect(api.getBusinessResult(task.id)).rejects.toMatchObject({ status: 404 });
      await expect(runtime.runWorkerOnce()).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded' } });
      const prediction = await api.getBusinessResult(task.id);
      expect(prediction.context).toEqual(context);
      expect(prediction.indicators[0]).toMatchObject({ mean: 10, p10: 10, p50: 10, p90: 10, sampleCount: 4, attainedCount: 4, attainmentProbability: 1 });
      expect(prediction.source).toMatchObject({ taskId: task.id, model: version.entity, seed: 12, completedTrials: 4 });
      expect(await api.getBusinessResult(task.id)).toEqual(prediction);
      const changed = structuredClone(data); (changed.businessContext as JsonObject).stage = { id: 'review', name: '阶段评审' };
      await runtime.versions.createModelVersion(owner, { entity: { id: book.id, version: '2' }, project, data: changed });
      expect(await api.getBusinessResult(task.id)).toEqual(prediction);
      expect((await router({ method: 'GET', pathname: `/api/v1/tasks/${task.id}/business-result`, principal: { id: 'stranger', roles: ['analyst'] } })).status).toBe(403);
    } finally { await runtime.close(); }
  });

  it('发布时拒绝跨项目、缺失预测、重复指标和无效区间', async () => {
    const runtime = await createArchiveFixture({});
    try {
      const { book, data } = fixture();
      await runtime.versions.createProjectVersion(owner, { entity: project, data: {} });
      const invalidContexts = [
        { ...(data.businessContext as JsonObject), project: { id: 'another', version: '1' } },
        { ...(data.businessContext as JsonObject), indicators: [{ id: 'x', name: 'x', forecastId: 'missing', unit: '1', target: { operator: 'gte', value: 1 } }] },
      ];
      for (const businessContext of invalidContexts) await expect(runtime.versions.createModelVersion(owner, { entity: { id: book.id, version: 'bad' }, project, data: { ...data, businessContext } })).rejects.toMatchObject({ code: 'INVALID_TASK_INPUT' });
      const { context } = fixture();
      expect(() => parseBusinessContext({ ...context, indicators: [context.indicators[0], context.indicators[0]] })).toThrow('重复');
      expect(() => parseBusinessContext({ ...context, indicators: [{ ...context.indicators[0], target: { operator: 'between', lower: 2, upper: 1 } }] })).toThrow('下限');
    } finally { await runtime.close(); }
  });

  it('达标率包含边界、保留失败边界并验证结果包内容', () => {
    const { book, document, context } = fixture();
    const result = runSimulation(createFormulaRuntime(book, document), 4, 12);
    result.forecasts[context.indicators[0].forecastId].values = [1, 2, 3, 4];
    const base = context.indicators[0];
    context.indicators = [
      { ...base, id: 'below', target: { operator: 'lte', value: 2 } },
      { ...base, id: 'above', target: { operator: 'gte', value: 3 } },
      { ...base, id: 'interval', target: { operator: 'between', lower: 2, upper: 3 } },
    ];
    const task = { id: 't', project, model: { id: book.id, version: '1' }, status: 'succeeded' as const, requestedTrials: 4, completedTrials: 4, errorCount: 0, randomSeed: 12, lineage: { rootTaskId: 't', attempt: 1 }, timestamps: { createdAt: new Date(0).toISOString(), queuedAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), finishedAt: new Date(0).toISOString() } };
    const prediction = createBusinessPrediction(task, document, context, result);
    expect(prediction.indicators.map((item) => item.attainmentProbability)).toEqual([0.5, 0.5, 0.5]);
    expect(parseBusinessPrediction(prediction)).toEqual(prediction);
    expect(prediction.joint?.attainedCount).toBe(0);
    const paired = createBusinessPrediction(task, document, { ...context, indicators:[context.indicators[0],context.indicators[2]] },result);
    expect(paired.joint).toEqual({attainedCount:1,sampleCount:4,attainmentProbability:.25});
    expect(()=>createBusinessPrediction(task,document,context,{...result,samplingVersion:undefined})).toThrow(/待复核/);
    const misaligned=structuredClone(result);
    misaligned.forecasts[base.forecastId].trialIndexes=[0,1,3,2];
    expect(()=>createBusinessPrediction(task,document,context,misaligned)).toThrow(/序号/);
    expect(() => createBusinessPrediction({ ...task, errorCount: 1 }, document, context, result)).toThrow('无计算错误');
    const altered = structuredClone(prediction); altered.indicators[0].mean = 999;
    expect(() => parseBusinessPrediction(altered)).toThrow('校验值');
    const content = structuredClone({ schemaVersion: prediction.schemaVersion, context: prediction.context, source: prediction.source, indicators: prediction.indicators });
    content.indicators[0].attainmentProbability = 2;
    const checksum = hashModelDocument(content);
    expect(() => parseBusinessPrediction({ ...content, checksum, idempotencyKey: `cbw-business:t:${checksum}` })).toThrow('达标比例');
  });

  it('质量模板以宿主模型标识发布后仍校验业务分母', () => {
    const book = structuredClone(workbooks.find((item) => item.id === 'gjb-defect-density-quantification')!);
    const runtime = buildRuntimeModel(book, book.cells);
    const document = createOpenModelDocument(book, { sheetCells: book.sheetCells!, objects: book.objects, assumptionDistributions: Object.fromEntries(runtime.assumptions.map((item) => [item.id, item.distribution])) }, new Date(0));
    document.workbook.sheetCells['项目策划模拟'].C9.value = -1;
    const aliased = toWorkbookModel(document, 'host-unique-quality-model');
    expect(() => createFormulaRuntime(aliased, document).evaluate({})).toThrow('文档页数必须为正数');
  });
});
