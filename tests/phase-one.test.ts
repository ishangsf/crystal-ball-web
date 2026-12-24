import { scheduleAttainment, assertDecisionValue } from '../src/model/businessValidation';
import { createOpenModelDocument, parseOpenModelDocument } from '../src/model/openModel';
import { createFormulaRuntime, toWorkbookModel, createOptimizationEvaluator } from '../src/platform/application/modelAudit';
import { correlationFromPairs } from '../src/engine/samplingPlan';
import { describe, expect, it } from 'vitest';
import { inverseSample } from '../src/engine/sampling';
import { runSimulation } from '../src/engine/simulation';
import { spearmanRankCorrelation } from '../src/engine/statistics';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { DistributionDefinition, RuntimeModel } from '../src/engine/types';
const flag={type:'yes-no',probability:0.5} as const;
const mix={type:'piecewise-uniform-mixture' as const,components:[{minimum:10,maximum:11,weight:1},{minimum:0,maximum:1,weight:1}]};
const model=(y:DistributionDefinition):RuntimeModel=>({id:'probe',name:'联合抽样',assumptions:[{id:'x',name:'x',address:'A1',distribution:{type:'uniform',minimum:0,maximum:1}},{id:'y',name:'y',address:'A2',distribution:y}],forecasts:[{id:'z',name:'z',address:'A3'}],evaluate:({x,y})=>({z:x+y})});
const matrix=(r:number)=>({ids:['x','y'],matrix:[[1,r],[r,1]],metric:'spearman' as const});
describe('第一阶段 计算可信度',()=>{
  it('逆分位数单调，重叠区间与录入顺序无关',()=>{
    expect([0.1,0.5,0.9].map(u=>inverseSample(flag,u))).toEqual([0,0,1]);
    const overlap={...mix,components:[{minimum:1,maximum:3,weight:1},{minimum:0,maximum:2,weight:1}]};
    expect([0,.25,.5,.75,1].map(p=>inverseSample(overlap,p))).toEqual([0,1,1.5,2,3]);
    expect(inverseSample(mix,.5)).toBe(1);
  });
  it.each(['monte-carlo','latin-hypercube'] as const)('%s 混合和二元分布正负秩相关',method=>{
    for(const y of [mix,flag]) for(const r of [.8,-.8]){
      const result=runSimulation(model(y),20000,20261214,method,matrix(r));
      expect(result.calculationErrors).toBe(0);
      const {x,y:b}=result.assumptions;
      expect(Math.abs(spearmanRankCorrelation(x.values,b.values)-r)).toBeLessThan(.05);
    }
  });
  it('对不可达秩相关清楚报错',()=>{
    expect(()=>runSimulation(model(flag),100,1,'monte-carlo',matrix(.95))).toThrow(/可达/);
  });
  it('未配置与零矩阵必须逐次一致',()=>{
    const w=workbooks[0],m=buildRuntimeModel(w,w.cells);
    const independent=runSimulation(m,1000,20261214);
    const identity=runSimulation(m,1000,20261214,'monte-carlo',{...matrix(0),ids:m.assumptions.map(x=>x.id)});
    expect(independent.forecasts[m.forecasts[0].id].values.every((v,i)=>v===identity.forecasts[m.forecasts[0].id].values[i])).toBe(true);
  });
  it('拒绝措施有效度超过100%',()=>{
    const w=workbooks.find(w=>w.id==='gjb-defect-density-quantification')!;
    expect(()=>buildRuntimeModel(w,w.cells,{}, {'gjb-dd-d1':1.2}).evaluate({'gjb-dd-a1':18,'gjb-dd-a2':24,'gjb-dd-a3':12})).toThrow(/有效度/);
  });
});

it('按期计数包含边界，缺少承诺工期不出率',()=>{
  expect(scheduleAttainment([350,360,361,390],360)).toEqual({total:4,attained:2,probability:.5});
  expect(scheduleAttainment([350],undefined)).toBeUndefined();
  expect(scheduleAttainment([Number.NaN],360)).toBeUndefined();
});
it('旧相关定义不自动改口径，非退化相关需人工复核',()=>{
  expect(()=>runSimulation(model(flag),10,1,'monte-carlo',{ids:['x','y'],matrix:[[1,.5],[.5,1]]})).toThrow(/复核/);
  expect(correlationFromPairs([{assumptionIds:['y','x'],coefficient:0}])).toBeUndefined();
  expect(correlationFromPairs([{assumptionIds:['y','x'],coefficient:.1}])?.ids).toEqual(['x','y']);
  expect(()=>runSimulation(model({type:'poisson',lambda:1}),10,1,'monte-carlo',matrix(.5))).toThrow(/暂不支持/);
});
it('决策范围及单位在两端、分析和保存重开时一致',()=>{
  const w=structuredClone(workbooks[0]);
  const d=w.objects.find(o=>o.kind==='decision')!;
  const f=w.objects.find(o=>o.kind==='forecast')!;
  f.unit='人日';
  d.decisionDomain={lower:0,upper:1,step:.25};
  w.cells[d.address].value=.5;
  expect(()=>assertDecisionValue(d,.6)).toThrow(/步长/);
  const local=buildRuntimeModel(w,w.cells);
  const session={sheetCells:local.sourceIdentity!.sheetCells,objects:w.objects,assumptionDistributions:Object.fromEntries(local.assumptions.map(a=>[a.id,a.distribution]))};
  const doc=createOpenModelDocument(w,session);
  expect(doc.schemaVersion).toBe('1.5.0');
  expect(()=>parseOpenModelDocument(JSON.stringify({...doc,schemaVersion:'1.4.0'}))).toThrow(/不能降版/);
  const server=createFormulaRuntime(toWorkbookModel(doc),doc);
  const result=runSimulation(server,30,2026);
  expect(result.modelHash).toBe(runSimulation(local,30,2026).modelHash);
  expect(result.forecasts[f.id].unit).toBe('人日');
  const reopened=parseOpenModelDocument(JSON.stringify(createOpenModelDocument(w,{...session,simulationResult:result})));
  expect(reopened.model.objects.find(o=>o.id===d.id)?.decisionDomain).toEqual(d.decisionDomain);
  expect(()=>createOptimizationEvaluator(w,doc)({[d.id]:.1})).toThrow(/步长/);
  expect(()=>createOptimizationEvaluator(w,doc)({[d.id]:.75})).not.toThrow();
});

it.each(['monte-carlo','latin-hypercube'] as const)('%s 调换假设顺序保持逐试验值，保存时核验实际矩阵',method=>{
  const w=structuredClone(workbooks[0]);
  const runtime=buildRuntimeModel(w,w.cells);
  const ids=runtime.assumptions.map(a=>a.id);
  const correlations=[{assumptionIds:[ids[1],ids[0]] as [string,string],coefficient:.6,metric:'spearman' as const}];
  const config=correlationFromPairs(correlations);
  const run=runSimulation(runtime,1000,55,method,config);
  const reversed=runSimulation({...runtime,assumptions:[...runtime.assumptions].reverse()},1000,55,method,config);
  expect(run.forecasts).toEqual(reversed.forecasts);
  expect(run.assumptions).toEqual(reversed.assumptions);
  const doc=createOpenModelDocument(w,{sheetCells:runtime.sourceIdentity!.sheetCells,objects:w.objects,
    assumptionDistributions:Object.fromEntries(runtime.assumptions.map(a=>[a.id,a.distribution])),correlations,simulationResult:run});
  const restored=parseOpenModelDocument(JSON.stringify(doc));
  expect(restored.results.simulation?.correlation?.requestedMatrix).toEqual(config?.matrix);
  restored.results.simulation!.correlation!.requestedMatrix=[[1,.9],[.9,1]];
  expect(()=>parseOpenModelDocument(JSON.stringify(restored))).toThrow(/相关性矩阵/);
});
