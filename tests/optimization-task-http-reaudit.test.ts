import { seedTask } from './fixtures/legacy/archive';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { createOpenModelDocument } from '../src/model/openModel';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createArchiveFixture, type TaskRuntime } from './fixtures/legacy/archive';
import type { OptimizationResultRecord } from '../src/platform/results';

const project = { id: 'optimization-http-project', version: '1' }; const model = { id: workbooks[0]!.id, version: '1' };
const designer = { 'content-type': 'application/json', 'x-principal-id': 'designer', 'x-principal-roles': 'model_designer' }; const analyst = { 'content-type': 'application/json', 'x-principal-id': 'analyst', 'x-principal-roles': 'analyst' };
const opened: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = []; afterEach(async () => Promise.all(opened.splice(0).map((entry) => closeAppServer(entry.server, entry.runtime))));
async function setup() { const runtime = await createArchiveFixture({ CBW_WORKER_BATCH_SIZE: '1' }); const server = createAppServer({ runtime, authenticator: new TrustedHeaderAuthenticator() }); server.listen(0, '127.0.0.1'); await once(server, 'listening'); opened.push({ server, runtime }); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; const workbook = workbooks[0]!; const engine = buildRuntimeModel(workbook, workbook.cells); const document = createOpenModelDocument(workbook, { sheetCells: Object.fromEntries(workbook.sheets.map((sheet) => [sheet, sheet === workbook.activeSheet ? workbook.cells : {}])), objects: workbook.objects, assumptionDistributions: Object.fromEntries(engine.assumptions.map((item) => [item.id, item.distribution])) }, new Date('2026-08-30T00:00:00.000Z')); await fetch(`${base}/api/v1/projects/${project.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer"] }, apiVersion: 'v1', version: project.version, data: { name: 'p' } }) }); await fetch(`${base}/api/v1/models/${model.id}/versions`, { method: 'POST', headers: designer, body: JSON.stringify({ access: { memberIds: ["analyst","auditor","model_designer","system_administrator","designer"] }, apiVersion: 'v1', version: model.version, project, data: { document } }) }); return { runtime, base }; }
const computation = { apiVersion: 'v1', kind: 'optimization', algorithm: 'deterministic-grid', maximumEvaluations: 3, definition: { id: 'opt', name: 'opt', variables: [{ id: 'gjb-rc-d1', name: 'coverage', values: [0.8, 0.85, 0.9] }], objective: { forecastId: 'gjb-rc-f1', direction: 'minimize' }, constraints: [{ forecastId: 'gjb-rc-f2', operator: 'less-than-or-equal', value: 10 }] } } as const;

describe('Optimization HTTP GET current-version deterministic re-audit', () => {
  it('returns only a succeeded dedicated optimization record and rejects coherent persisted tamper', async () => {
    const app = await setup(); const create = await seedTask(app.runtime, analyst, { apiVersion: 'v1', id: 'optimization-http', project, model, randomSeed: 0, requestedTrials: 3, metadata: { computation } }); expect(create.ok).toBe(true);
    expect((await fetch(`${app.base}/api/v1/tasks/optimization-http/result`, { headers: analyst })).status).not.toBe(200);
    await expect(app.runtime.runWorkerOnce('optimization-http-worker')).resolves.toMatchObject({ status: 'completed', task: { status: 'succeeded' } });
    const response = await fetch(`${app.base}/api/v1/tasks/optimization-http/result`, { headers: analyst }); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ result: { computationKind: 'optimization', result: { resultVersion: 'optimization-2.0.0', definition: computation.definition } } });
    const store = app.runtime.results as unknown as { records: Map<string, OptimizationResultRecord> }; const original = structuredClone(store.records.get('optimization-http')!); const tampered = structuredClone(original); tampered.result.evaluations[0]!.forecasts['gjb-rc-f1']! += 1; tampered.result.evaluations[0]!.objectiveValue += 1; store.records.set('optimization-http', tampered);
    const rejected = await fetch(`${app.base}/api/v1/tasks/optimization-http/result`, { headers: analyst }); expect(rejected.status).toBe(404); expect(await rejected.json()).toMatchObject({ error: { code: 'TASK_NOT_FOUND' } });
  });

  it('does not expose an optimization payload under a failed task or another computation kind', async () => {
    const app = await setup(); await seedTask(app.runtime, analyst, { apiVersion: 'v1', id: 'optimization-failed-http', project, model, randomSeed: 0, requestedTrials: 3, metadata: { computation: { ...computation, definition: { ...computation.definition, variables: [{ id: 'missing-decision', name: 'bad', values: [1, 2, 3] }] } } } }); await app.runtime.runWorkerOnce('failed-worker'); expect((await fetch(`${app.base}/api/v1/tasks/optimization-failed-http/result`, { headers: analyst })).status).not.toBe(200);
  });
});
