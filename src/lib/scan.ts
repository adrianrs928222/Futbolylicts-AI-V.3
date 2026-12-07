import {leaguePriority,preferredOrder} from './leagues';
import {assessRisk,marketReference,RISK_VERSION} from './risk';
import {collectContexts,type ContextInput,type MatchContext} from './context';
import {contextualProbability} from './context-model';
import {FootballClient} from './api';
import {parseMarket,Market} from './markets';
import {observations,predict,lineProfile,Observation} from './model';
import {optimize,Selection,rules,hasValue} from './engine';
import {adjust,emptyLearning,type Learning,type Forecast} from './learning';
const bounded=(name:string,def:number,max:number)=>{const n=Number(process.env[name]);return Number.isInteger(n)&&n>0?Math.min(n,max):def;};
export const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid'}).format(new Date());
type Quote={market:Market;odd:number;bookmaker:string;bookmakerId:number;updated:string};
export async function scan(date:string,learning:Learning=emptyLearning){
 const api=new FootballClient(bounded('API_REQUEST_BUDGET',300,1500));
 const limit=bounded('MAX_FIXTURES',1000,5000),pageLimit=bounded('MAX_ODDS_PAGES',100,200),advancedLimit=bounded('MAX_ADVANCED_FIXTURES',20,40);
 const forecasts:Forecast[]=[];const warnings:string[]=[]; const fixtures=(await api.array('/fixtures',{date,timezone:'Europe/Madrid'},900)).filter(f=>f.fixture?.status?.short==='NS'&&f.fixture.timestamp*1000>Date.now());
 const bttsRaw=new Set<number>(),bttsFresh=new Set<number>(),bttsPrice=new Set<number>(),bttsModeled=new Set<number>(),bttsValue=new Set<number>();
 const pendingIds=new Set(fixtures.map(f=>f.fixture.id as number));
 const oddsMap=new Map<number,Quote[]>();let pages=1,scannedPages=0,unmapped=new Set<string>();
 for(let page=1;page<=Math.min(pages,pageLimit)&&api.calls<api.limit-24;page++){
  const result=await api.page('/odds',{date,timezone:'Europe/Madrid',page},1800);pages=result.paging?.total??1;scannedPages++;
  if(!Array.isArray(result.response))throw Error('Formato de cuotas inválido');
  for(const entry of result.response){const updated=entry.update;const fresh=typeof updated==='string'&&Number.isFinite(Date.parse(updated))&&Date.now()-Date.parse(updated)<6*3600000&&Date.parse(updated)<=Date.now()+60000;
   const id=entry.fixture?.id;if(!id||!pendingIds.has(id))continue;const quotes=oddsMap.get(id)||[];
   for(const book of entry.bookmakers||[]){if(!Number.isInteger(book.id))continue;for(const bet of book.bets||[])for(const val of bet.values||[]){if(typeof bet.name!=='string'||typeof val.value!=='string')continue;const m=parseMarket(bet.name,val.value);if(!m){unmapped.add(bet.name);continue;}const odd=Number(val.odd);if(m.id==='btts:yes'){bttsRaw.add(id);if(fresh){bttsFresh.add(id);if(Number.isFinite(odd)&&odd>=rules.minLegOdd&&odd<=rules.maxLegOdd)bttsPrice.add(id);}}if(!fresh)continue;if(Number.isFinite(odd)&&odd>1&&odd<=1000)quotes.push({market:m,odd,bookmaker:book.name,bookmakerId:book.id,updated});}}
   oddsMap.set(id,quotes);
  }
 }
 if(pages>scannedPages)warnings.push(`Cuotas: ${scannedPages} de ${pages} páginas consultadas.`);
 const quoted=preferredOrder(fixtures.filter(f=>oddsMap.get(f.fixture.id)?.length).sort((a,b)=>oddsMap.get(b.fixture.id)!.length-oddsMap.get(a.fixture.id)!.length),f=>f.league);if(quoted.length>limit)warnings.push(`Límite de ${limit} partidos con cuotas de ${quoted.length} detectados.`);
 let examined=0,skipped=0,advanced=0;const evaluatedFixtures:number[]=[];const picks:Selection[]=[];
 const contextInputs:ContextInput[]=[];let contexts=new Map<number,MatchContext>();
 const advancedQueue:{f:any;h:Observation[];a:Observation[];quotes:Quote[]}[]=[];
 const isAdvanced=(q:Quote)=>q.market.metric==='corners'||q.market.metric==='shots';
 const reserve=quoted.some(f=>oddsMap.get(f.fixture.id)!.some(isAdvanced))?Math.min(advancedLimit*24,Math.floor(Math.max(0,api.limit-api.calls)*.30)):0;
 async function history(f:any,side:'home'|'away'){const team=f.teams[side].id;const rows=await api.array('/fixtures',{team,league:f.league.id,season:f.league.season,last:40,status:'FT'},43200);return {rows,obs:observations(rows.sort((a,b)=>b.fixture.timestamp-a.fixture.timestamp),team,side,Math.min(f.fixture.timestamp,Date.now()/1000))};}
 async function addStats(o:Observation[],team:number){for(const x of o.slice(0,12)){try{const data=await api.array('/fixtures/statistics',{fixture:x.id,half:'true'},2592000);x.stats=data.find(s=>s.team?.id===team);x.opponentStats=data.find(s=>s.team?.id!==team);}catch(e){if(warnings.length<8)warnings.push('Estadísticas avanzadas: '+(e instanceof Error?e.message:'error de datos'));break;}}}
 function evaluate(f:any,h:Observation[],a:Observation[],quotes:Quote[]){
   const ctx=contexts.get(f.fixture.id);const probability=(id:string,raw:number)=>{const cm=ctx&&learning.contextModels?.[id];if(cm&&ctx){return contextualProbability(raw,ctx.features,cm);}const c=learning.models[id];return c?adjust(raw,c.offset):raw;};
   const perMarket=new Map<string,ReturnType<typeof predict>>();const profiles=new Map<string,ReturnType<typeof lineProfile>>();const references=new Map<string,number|undefined>();const best=new Map<string,number>();const unique=new Map<string,Quote>();for(const q of quotes){const key=q.market.id+':'+q.bookmakerId;const old=unique.get(key);if(!old||Date.parse(q.updated)>Date.parse(old.updated)||(q.updated===old.updated&&q.odd>old.odd))unique.set(key,q);}
   for(const q of unique.values())if(q.odd>=rules.minLegOdd&&q.odd<=rules.maxLegOdd)best.set(q.market.id,Math.max(best.get(q.market.id)||0,q.odd));
   for(const q of unique.values()){if(!perMarket.has(q.market.id)){const prediction=predict(q.market,h,a);perMarket.set(q.market.id,prediction);if(prediction){forecasts.push({fixtureId:f.fixture.id,kickoff:f.fixture.date,market:q.market,raw:prediction.p,predicted:probability(q.market.id,prediction.p),createdAt:Date.now(),...(ctx?{contextFeatures:ctx.features,contextRaw:prediction.p,contextCreatedAt:ctx.observedAt}:{})});}}const model=perMarket.get(q.market.id);if(!model)continue;if(q.market.id==='btts:yes'&&q.odd>=rules.minLegOdd)bttsModeled.add(f.fixture.id);const p=probability(q.market.id,model.p);if(!profiles.has(q.market.id))profiles.set(q.market.id,lineProfile(q.market,h,a));if(!references.has(q.market.id))references.set(q.market.id,marketReference(q.market,[...unique.values()]));const profile=profiles.get(q.market.id)??null;const reference=references.get(q.market.id);const conservativeP=assessRisk(p,model.sample,profile,reference);const ev=p*q.odd-1;if(p<.35||q.odd<rules.minLegOdd||q.odd>rules.maxLegOdd)continue;
    if(q.market.id==='btts:yes'&&hasValue({odd:q.odd,probability:p,conservativeP} as Selection))bttsValue.add(f.fixture.id);
    picks.push({fixtureId:f.fixture.id,match:`${f.teams.home.name} – ${f.teams.away.name}`,league:f.league.name,leaguePriority:leaguePriority(f.league),riskVersion:RISK_VERSION,...(profile?{lineProfile:profile}:{}),...(reference!==undefined?{marketReference:reference}:{}),kickoff:f.fixture.date,market:q.market,odd:q.odd,bookmaker:q.bookmaker,bookmakerId:q.bookmakerId,probability:p,conservativeP,fairOdd:1/p,ev,confidence:Math.min(8,Math.round((4+model.sample/5)*10)/10),sample:model.sample,updated:q.updated,bestOdd:best.get(q.market.id)!,...(ctx?{context:{...ctx,adjusted:!!learning.contextModels?.[q.market.id]}}:{})});}
 }
 let cursor=0;
 async function basic(stopAt:number){for(;cursor<Math.min(quoted.length,limit);cursor++){
  if(api.calls+2>stopAt)break;const f=quoted[cursor];
  try{const [hh,aa]=await Promise.all([history(f,'home'),history(f,'away')]);const h=hh.obs,a=aa.obs;if(h.length<8||a.length<8){skipped++;continue;}const quotes=oddsMap.get(f.fixture.id)!;
   contextInputs.push({f,homeRows:hh.rows,awayRows:aa.rows});evaluate(f,h,a,quotes.filter(q=>!isAdvanced(q)));evaluatedFixtures.push(f.fixture.id);const aq=quotes.filter(isAdvanced);if(aq.length)advancedQueue.push({f,h,a,quotes:aq});examined++;
  }catch(e){skipped++;if(warnings.length<8)warnings.push(`${f.teams.home.name}: ${e instanceof Error?e.message:'error de datos'}`);}
 }}
 const contextBudget=Math.min(bounded('CONTEXT_REQUEST_BUDGET',24,100),Math.floor(Math.max(0,api.limit-api.calls)*.20));
 await basic(api.limit-reserve-contextBudget);
 // Reuse team history, enrich an affordable subset and recompute only those fixtures.
 const selected=preferredOrder(contextInputs.slice().sort((a,b)=>a.f.fixture.timestamp-b.f.fixture.timestamp),x=>x.f.league).slice(0,bounded('MAX_CONTEXT_FIXTURES',12,60));
 contexts=await collectContexts(api,selected,date,contextBudget);
 if(contexts.size){for(let i=picks.length-1;i>=0;i--)if(contexts.has(picks[i].fixtureId))picks.splice(i,1);for(let i=forecasts.length-1;i>=0;i--)if(contexts.has(forecasts[i].fixtureId))forecasts.splice(i,1);for(const item of selected){if(!contexts.has(item.f.fixture.id))continue;const f=item.f;bttsValue.delete(f.fixture.id);const before=Math.min(f.fixture.timestamp,Date.now()/1000);evaluate(f,observations(item.homeRows,f.teams.home.id,'home',before),observations(item.awayRows,f.teams.away.id,'away',before),oddsMap.get(f.fixture.id)!.filter(q=>!isAdvanced(q)));}}
 if(contexts.size<examined)warnings.push(`Contexto individual disponible para ${contexts.size} partidos de ${examined} analizados en esta fase.`);
 // Reserve a share for advanced markets after basic coverage; spend any unused
 // budget on further fixtures instead of leaving basic coverage artificially low.
 for(const item of advancedQueue){if(advanced>=advancedLimit||api.calls+24>api.limit)break;advanced++;await Promise.all([addStats(item.h,item.f.teams.home.id),addStats(item.a,item.f.teams.away.id)]);evaluate(item.f,item.h,item.a,item.quotes);}
 await basic(api.limit);
 if(cursor<quoted.length)warnings.push(`Análisis parcial: ${cursor} de ${quoted.length} partidos con cuotas revisados.`);
 if(advanced<advancedQueue.length)warnings.push(`Estadísticas avanzadas: ${advanced} de ${advancedQueue.length} partidos candidatos consultados.`);
 const combos={normal:optimize(picks,'normal'),btts:optimize(picks,'btts'),special:optimize(picks,'special')};
 if(advanced>=advancedLimit)warnings.push('Límite de partidos con estadísticas avanzadas alcanzado.');
 const bestIndividual=new Map<string,Selection>();for(const p of picks){const key=p.fixtureId+':'+p.market.id;const old=bestIndividual.get(key);if(!old||p.odd>old.odd)bestIndividual.set(key,p);}
 return {date,riskVersion:RISK_VERSION,bttsCoverage:{quoted:bttsRaw.size,fresh:bttsFresh.size,priced:bttsPrice.size,modeled:bttsModeled.size,value:bttsValue.size,partial:cursor<quoted.length||scannedPages<pages},pendingFixtureIds:fixtures.map(f=>f.fixture.id as number),forecasts,learning:learning.report,generatedAt:new Date().toISOString(),fixtures:fixtures.length,examined,contextual:contexts.size,skipped,quoted:quoted.length,advanced,requests:api.externalCalls,requestBudget:api.limit,unmapped:[...unmapped].sort(),warnings,selections:[...bestIndividual.values()].sort((a,b)=>b.conservativeP-a.conservativeP||b.ev-a.ev),candidates:picks,evaluatedFixtures,combos,rules,notice:'Modelo estadístico experimental con evaluación progresiva. Los ajustes solo se activan al superar validación cronológica. El margen conservador incorpora muestra, frecuencia histórica y discrepancia de precios cuando existe referencia válida. Es heurístico, no un intervalo de confianza. Probabilidad conjunta bajo independencia entre partidos. Cuotas del proveedor, no confirmadas al contratar. No garantiza aciertos ni ganancias.'};
}
export type Snapshot=Awaited<ReturnType<typeof scan>>;

