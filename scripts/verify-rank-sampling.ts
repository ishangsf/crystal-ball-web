import assert from 'node:assert/strict';
import { sampleCorrelatedAssumptions } from '../src/engine/sampling';
import type { DistributionDefinition } from '../src/engine/types';

// Independent average-rank calculation. No product correlation statistic is reused.
function ranks(xs:number[]) {
  const order=xs.map((v,i)=>({v,i})).sort((a,b)=>a.v-b.v);
  const centered:number[]=[];
  for(let i=0;i<xs.length;){
    let end=i+1;
    while(end<xs.length && order[end].v===order[i].v) end++;
    for(let j=i;j<end;j++) centered[order[j].i]=(i+end-xs.length)/2;
    i=end;
  }
  return centered;
}
function rho(x:number[],y:number[]){
  const a=ranks(x),b=ranks(y);
  const dot=(u:number[],v:number[])=>u.reduce((sum,n,i)=>sum+n*v[i],0);
  return dot(a,b)/Math.sqrt(dot(a,a)*dot(b,b));
}
const uniform={type:'uniform',minimum:0,maximum:1} as const;
const definitions:DistributionDefinition[]=[
  uniform,{type:'yes-no',probability:.5},
  {type:'piecewise-uniform-mixture',components:[{minimum:10,maximum:11,weight:1},{minimum:0,maximum:1,weight:1}]},
];
const seeds=[20261214,20261215,20261216,20261217,20261218];
const trials=20000, checks=[];
for(const method of ['monte-carlo','latin-hypercube'] as const) for(const y of definitions) for(const target of [-.8,0,.8]){
  const samples=seeds.map(seed=>{
    const s=sampleCorrelatedAssumptions([{id:'x',name:'x',address:'C5',distribution:uniform},{id:'y',name:'y',address:'C6',distribution:y}],
      trials,seed,method,{ids:['x','y'],matrix:[[1,target],[target,1]],metric:'spearman'});
    const observed=rho(s.x,s.y);
    const high=y.type==='piecewise-uniform-mixture'?5:.5;
    const marginal=s.y.filter(v=>v>high).length/trials;
    const both=s.y.filter((v,i)=>v>high && s.x[i]>.5).length/trials;
    assert(Math.abs(marginal-.5)<.02);
    assert(Math.abs(observed-target)<.05);
    assert(target===0 ? Math.abs(both-.25)<.02 : (both-.25)*target>0);
    return {seed,observed,marginal,both};
  });
  const average=samples.reduce((s,v)=>s+v.observed,0)/seeds.length;
  assert(Math.abs(average-target)<.02);
  checks.push({method,y:y.type,target,average,samples});
}
console.log(JSON.stringify({trials,seeds,checks},null,2));
