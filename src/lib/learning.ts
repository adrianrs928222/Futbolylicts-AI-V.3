import {trainContext,type ContextModel} from './context-model';
import type {Market} from './markets';
import {number} from './model';
import {read,save,madridDay} from './storage';
import {FootballClient} from './api';
export type Forecast={fixtureId:number;kickoff:string;market:Market;raw:number;predicted:number;createdAt:number;outcome?:0|1;settledAt?:number;void?:boolean;contextFeatures?:number[];contextRaw?:number;contextCreatedAt?:number};
export type Calibration={offset:number;train:number;test:number;rawBrier:number;adjustedBrier:number;rawLogLoss:number;adjustedLogLoss:number};
export type Report={settled:number;fixtures:number;brier:number|null;logLoss:number|null;calibratedMarkets:number;contextMarkets?:number};
export type Learning={models:Record<string,Calibration>;contextModels?:Record<string,ContextModel>;report:Report};
export const emptyLearning:Learning={models:{},report:{settled:0,fixtures:0,brier:null,logLoss:null,calibratedMarkets:0}};
const clamp=(p:number)=>Math.max(.001,Math.min(.999,p));
export const adjust=(p:number,offset:number)=>clamp(1/(1+Math.exp(-(Math.log(clamp(p)/(1-clamp(p)))+offset))));
const brier=(p:number,y:number)=>(p-y)**2;
const logloss=(p:number,y:number)=>-y*Math.log(clamp(p))-(1-y)*Math.log(1-clamp(p));
// One observation per fixture and exact market, recorded before kickoff. Fit a
// regularised log-odds intercept on earlier dates; require improvement on a later holdout.
export function train(records:Forecast[]):Learning{
 const unique=new Map<string,Forecast>();for(const r of records){if(r.void||r.outcome===undefined||!Number.isFinite(r.raw)||!Number.isFinite(r.predicted)||r.createdAt>=Date.parse(r.kickoff))continue;const key=r.fixtureId+':'+r.market.id;const prev=unique.get(key);if(!prev||r.createdAt<prev.createdAt)unique.set(key,r);}
 const rows=[...unique.values()].sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));const groups=new Map<string,Forecast[]>();for(const r of rows){const g=groups.get(r.market.id)||[];g.push(r);groups.set(r.market.id,g);}
 const models:Record<string,Calibration>={};
 for(const [key,g] of groups){if(g.length<150)continue;const cutoff=Date.parse(g[Math.floor(g.length*.67)].kickoff);const fit=g.filter(r=>Date.parse(r.kickoff)+4*3600000<cutoff);const test=g.filter(r=>Date.parse(r.kickoff)>=cutoff);if(fit.length<100||test.length<50)continue;
  if(new Set(fit.map(r=>r.kickoff.slice(0,10))).size<10||new Set(test.map(r=>r.kickoff.slice(0,10))).size<5)continue;
  let offset=0;for(let i=0;i<30;i++){let grad=-25*offset,hessian=25;for(const r of fit){const p=adjust(r.raw,offset);grad+=r.outcome!-p;hessian+=p*(1-p);}offset=Math.max(-1,Math.min(1,offset+grad/hessian));}
  const avg=(fn:(r:Forecast)=>number)=>test.reduce((s,r)=>s+fn(r),0)/test.length;
  const rawBrier=avg(r=>brier(r.raw,r.outcome!)),adjustedBrier=avg(r=>brier(adjust(r.raw,offset),r.outcome!));const rawLogLoss=avg(r=>logloss(r.raw,r.outcome!)),adjustedLogLoss=avg(r=>logloss(adjust(r.raw,offset),r.outcome!));
  if(adjustedBrier<rawBrier*.99&&adjustedLogLoss<rawLogLoss*.99)models[key]={offset,train:fit.length,test:test.length,rawBrier,adjustedBrier,rawLogLoss,adjustedLogLoss};
 }
 const contextModels=trainContext(rows);return {models,contextModels,report:{contextMarkets:Object.keys(contextModels).length,settled:rows.length,fixtures:new Set(rows.map(r=>r.fixtureId)).size,brier:rows.length?rows.reduce((s,r)=>s+brier(r.predicted,r.outcome!),0)/rows.length:null,logLoss:rows.length?rows.reduce((s,r)=>s+logloss(r.predicted,r.outcome!),0)/rows.length:null,calibratedMarkets:Object.keys(models).length}};
}
export function outcome(m:Market,f:any,stats?:any[]):0|1|null{
 if(f.fixture?.status?.short!=='FT')return null;
 const value=(side:'home'|'away'):number|null=>{if(!m.metric||m.metric==='goals'){const ft=number(f.score?.fulltime?.[side]),ht=number(f.score?.halftime?.[side]);return m.period==='FT'?ft:m.period==='1H'?ht:ft!==null&&ht!==null&&ft>=ht?ft-ht:null;}
 const t=stats?.find(x=>x.team?.id===f.teams?.[side]?.id);const field=m.period==='FT'?'statistics':m.period==='1H'?'statistics_1h':'statistics_2h';return number(t?.[field]?.find((x:any)=>x.type===(m.metric==='shots'?'Shots on Goal':'Corner Kicks'))?.value);};
 const h=value('home'),a=value('away');if(m.family==='btts'){if(h===null||a===null)return null;return Number((h>0&&a>0)===(m.result==='yes')) as 0|1;}
 if(m.family==='result'){if(h===null||a===null)return null;return Number(m.result!.includes(h>a?'1':h<a?'2':'X')) as 0|1;}
 const v=m.side==='home'?h:m.side==='away'?a:h===null||a===null?null:h+a;return v===null?null:Number(v>=m.min!&&v<=m.max!) as 0|1;
}
// Daily files avoid unbounded writes to a single ledger. Only the worker writes.
export async function recordForecasts(day:string,forecasts:Forecast[]){const old=await read<Forecast[]>('forecasts-'+day)||[];const map=new Map(old.map(r=>[r.fixtureId+':'+r.market.id,r]));for(const r of forecasts){const key=r.fixtureId+':'+r.market.id;if(r.createdAt>=Date.parse(r.kickoff))continue;const prev=map.get(key);if(!prev)map.set(key,r);else if(!prev.contextFeatures&&r.contextFeatures&&!prev.void&&prev.outcome===undefined&&r.contextCreatedAt&&r.contextCreatedAt<Date.parse(r.kickoff))map.set(key,{...prev,contextFeatures:r.contextFeatures,contextRaw:r.contextRaw,contextCreatedAt:r.contextCreatedAt});}await save('forecasts-'+day,[...map.values()]);const days=await read<string[]>('forecast-days')||[];if(!days.includes(day))await save('forecast-days',[...days,day].sort());}
export async function settleAndTrain(api:FootballClient){const days=await read<string[]>('forecast-days')||[];const rows:Forecast[]=[];const now=Date.now();const today=madridDay();
 for(const day of days){const ledger=await read<Forecast[]>('forecasts-'+day)||[];const pending=ledger.filter(r=>r.outcome===undefined&&!r.void&&Date.parse(r.kickoff)+3*3600000<now);if(pending.length&&api.calls<api.limit){try{const fixtures=await api.array('/fixtures',{date:day,timezone:'Europe/Madrid'},day===today?900:21600);const byId=new Map(fixtures.map(f=>[f.fixture?.id,f]));const statsMap=new Map<number,any[]>();for(const r of pending){const f=byId.get(r.fixtureId);if(!f)continue;const status=f.fixture?.status?.short;if(['CANC','ABD','AWD','WO','PST','AET','PEN'].includes(status)){r.void=true;continue;}if(status!=='FT')continue;let stats:any[]|undefined;if(r.market.metric==='corners'||r.market.metric==='shots'){if(!statsMap.has(r.fixtureId)){if(api.calls>=api.limit)continue;try{statsMap.set(r.fixtureId,await api.array('/fixtures/statistics',{fixture:r.fixtureId,half:'true'},2592000));}catch{continue;}}stats=statsMap.get(r.fixtureId);}const y=outcome(r.market,f,stats);if(y!==null){r.outcome=y;r.settledAt=now;}}await save('forecasts-'+day,ledger);}catch(e){console.error('Evaluación de resultados:',e instanceof Error?e.message:'error');}}
 rows.push(...ledger);
 }
 const learning=train(rows);await save('learning',learning);return learning;
}
