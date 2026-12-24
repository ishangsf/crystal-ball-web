import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { workbooks } from '../src/fixtures';
import { runSimulation } from '../src/engine/simulation';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import { scheduleAttainment } from '../src/model/businessValidation';
import { InMemoryTaskQueue, InMemoryTaskRepository, InMemorySimulationResultStore, OpenModelTaskExecutor,
  TaskApplicationService, TaskWorkerApplicationService, VersionApplicationService, createInMemoryPlatformPersistence,
  type TaskServicePrincipal } from '../tests/fixtures/legacy';

const principal: TaskServicePrincipal = { id:'phase-one', roles:['system_administrator','analyst','model_designer'] };
const persistence = createInMemoryPlatformPersistence();
const versions = new VersionApplicationService(persistence.projects,persistence.models);
const queue = new InMemoryTaskQueue();
const results = new InMemorySimulationResultStore();
const tasks = new TaskApplicationService(new InMemoryTaskRepository(),queue,versions,results);
const worker = new TaskWorkerApplicationService(tasks,queue,new OpenModelTaskExecutor(versions,principal), {
  principal, resultStore:results, leaseDurationMs:60_000,
});
const project = {id:'phase-one',version:'1'};
await versions.createProjectVersion(principal,{entity:project,data:{name:'第一阶段回归'}});
const checks = [];
const trials=5000, seed=20261214;
for (const w of workbooks) {
  const runtime=buildRuntimeModel(w,w.cells);
  const session={
    objects:w.objects, sheetCells:runtime.sourceIdentity!.sheetCells,
    assumptionDistributions:Object.fromEntries(runtime.assumptions.map(a=>[a.id,a.distribution])),
  };
  const doc=createOpenModelDocument(w,session);
  const model={id:w.id,version:'1'};
  await versions.createModelVersion(principal,{entity:model,project,data:{document:JSON.parse(JSON.stringify(doc))}});
  for (const method of ['monte-carlo','latin-hypercube'] as const) {
    const id=w.id+'-'+method;
    await tasks.create(principal,{id,project,model,requestedTrials:trials,randomSeed:seed,metadata:{sampling:{method}}});
    const outcome=await worker.runOnce(principal.id);
    assert.equal(outcome.status,'completed',JSON.stringify(outcome));
    const remote=(await results.get(id))!.result;
    assert('assumptions' in remote && 'forecasts' in remote && 'samplingMethod' in remote);
    const offline=runSimulation(runtime,trials,seed,method);
    assert.equal(offline.modelHash,remote.modelHash);
    for(const r of [offline,remote]){
      assert.equal(r.completedTrials,trials);
      assert.equal(r.calculationErrors,0);
      const saved=createOpenModelDocument(w,{...session,simulationResult:r});
      const reopened=parseOpenModelDocument(JSON.stringify(saved)).results.simulation!;
      assert.equal(reopened.runId,r.runId);
      for(const series of [...Object.values(r.assumptions),...Object.values(r.forecasts)]){
        assert.equal(series.values.length,trials);
        assert.equal(series.histogram.reduce((n,bin)=>n+bin.count,0),trials);
        const other: import('../src/engine/types').SimulationSeries=(remote.forecasts[series.id] ?? remote.assumptions[series.id])!;
        const copy=(reopened.forecasts[series.id] ?? reopened.assumptions[series.id])!;
        assert.deepEqual(series.values,other.values);
        assert.deepEqual(series.statistics,other.statistics);
        assert.deepEqual(series.trialIndexes,other.trialIndexes);
        assert.deepEqual(series.values,copy.values);
      }
    }
    const hash=createHash('sha256');
    for(const series of [...Object.values(remote.assumptions),...Object.values(remote.forecasts)]) hash.update(JSON.stringify(series.values));
    checks.push({id,seed,trials,modelHash:remote.modelHash,samplingVersion:remote.samplingVersion,
      offline:offline.runId,worker:remote.runId,allSeriesSha256:hash.digest('hex'),
      ...(w.id==='gjb-schedule-risk'?{schedule:scheduleAttainment(remote.forecasts['gjb-sr-f2'].values,w.cells.C9.value)}:{})});
  }
}
console.log(JSON.stringify({modes:['offline-engine','in-memory-worker'],runs:checks.length*2,totalTrials:checks.length*2*trials,checks},null,2));
