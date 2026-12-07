import {RISK_VERSION} from './risk';
import {scan,today,type Snapshot} from './scan';
import {read,save} from './storage';
import {activeCombos,stillActive} from './active';
import {type Selection} from './engine';
import {FootballClient} from './api';
import {recordForecasts,settleAndTrain,emptyLearning,type Learning} from './learning';
const state=globalThis as typeof globalThis & {__activeTimer?:ReturnType<typeof setInterval>;__activeRunning?:boolean;__activeLastAttempt?:number};
const minutes=()=>{const n=Number(process.env.REFRESH_MINUTES||60);return Number.isFinite(n)?Math.max(30,n):60;};
export async function refresh(){if(state.__activeRunning)return;state.__activeRunning=true;state.__activeLastAttempt=Date.now();const date=today();try{const old=await read<Snapshot>('snapshot-'+date);const budget=Math.max(1,Math.min(30,Number(process.env.EVALUATION_REQUEST_BUDGET)||15));let learning=await read<Learning>('learning')||emptyLearning;try{learning=await settleAndTrain(new FootballClient(budget,'evaluation'));}catch(e){console.error('Evaluación:',e);}const next=await scan(date,learning);await recordForecasts(date,next.forecasts);const pending=new Set(next.pendingFixtureIds);const map=new Map<string,Selection>();for(const p of [...(old?.riskVersion===RISK_VERSION?old.candidates:[]),...next.candidates])if(pending.has(p.fixtureId)&&stillActive(p)){const id=p.fixtureId+':'+p.market.id+':'+p.bookmakerId;const prev=map.get(id);if(!prev||Date.parse(p.updated)>=Date.parse(prev.updated))map.set(id,p);} // For fixtures scanned again, do not resurrect rejected quotes.
 const evaluated=new Set(next.evaluatedFixtures);const current=new Set(next.candidates.map(p=>p.fixtureId+':'+p.market.id+':'+p.bookmakerId));for(const [id,p] of map)if(evaluated.has(p.fixtureId)&&!current.has(id))map.delete(id);
 next.candidates=[...map.values()];next.combos=activeCombos(next.candidates);await save('archive-'+date+'-'+Date.now(),next);await save('snapshot-'+date,next);await save('refresh-status',{at:Date.now(),ok:true});
 }catch(e){console.error('No se pudo actualizar la jornada:',e);await save('refresh-status',{at:Date.now(),ok:false}).catch(()=>{});}finally{state.__activeRunning=false;}}
export async function tick(){if(state.__activeRunning)return;const now=Date.now();const saved=await read<Snapshot>('snapshot-'+today());const last=await read<{at:number;ok:boolean}>('refresh-status');const latest=Math.max(state.__activeLastAttempt||0,last?.at||0);if(!saved||saved.riskVersion!==RISK_VERSION){if(now-latest>=minutes()*60000)await refresh();return;}if(now-Date.parse(saved.generatedAt)>=minutes()*60000&&now-latest>=minutes()*60000)await refresh();}
export function startJobs(){if(state.__activeTimer||process.env.DISABLE_AUTO_REFRESH==='1')return;const run=()=>void tick().catch(e=>console.error('Actualización:',e));state.__activeTimer=setInterval(run,60000);state.__activeTimer.unref?.();run();}
